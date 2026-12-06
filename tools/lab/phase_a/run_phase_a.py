"""Phase A pipeline (resumable). Run with:  python -I run_phase_a.py --samples DIR --out DIR [options]

Stages (each skips work whose output file already exists, so a stopped server can resume):
  prep    landmarks, nose crop + mask, geometry warp per style (layer 1)      -> <out>/<sample>/prep
  teach   teacher x method (A: edit original from text, B: refine warped)      -> <out>/<sample>/<teacher>_<method>_<style>.png
  bench   N repeated renders per teacher/method: seconds each, peak VRAM       -> <out>/bench.json
  report  metrics (drift, time), blind-test page + key, markdown report        -> <out>/report.md, blind/

Every result is composited inside the nose mask only; pixels outside are the original (D4/D7).
"""
from __future__ import annotations
import argparse, json, os, random, sys, time, glob, shutil
import numpy as np
from PIL import Image

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import geometry as G  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
EXTS = (".jpg", ".jpeg", ".png", ".webp")


def log(msg):
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def sample_files(d):
    return sorted(p for p in glob.glob(os.path.join(d, "*")) if p.lower().endswith(EXTS))


def sample_name(p):
    return os.path.splitext(os.path.basename(p))[0]


def load_rgb(p):
    from PIL import ImageOps
    return np.asarray(ImageOps.exif_transpose(Image.open(p)).convert("RGB"))


# ------------------------------------------------------------------ prep
def stage_prep(a, cfg):
    lm = G.Landmarker(a.landmarker)
    for p in sample_files(a.samples):
        n = sample_name(p)
        d = os.path.join(a.out, n, "prep")
        meta_path = os.path.join(d, "meta.json")
        if os.path.exists(meta_path):
            continue
        os.makedirs(d, exist_ok=True)
        img = load_rgb(p)
        pts = lm.detect(img)
        if pts is None:
            log(f"{n}: no face found by Face Landmarker (profile?) - skipped")
            json.dump({"error": "no_face"}, open(meta_path, "w"))
            continue
        x0, y0, side = G.crop_box(pts, img.shape)
        mask = G.nose_mask(pts, img.shape)
        yaw = G.yaw_degrees(pts)
        crop = lambda arr: arr[y0:y0 + side, x0:x0 + side]
        Image.fromarray(crop(img)).save(os.path.join(d, "orig.png"))
        Image.fromarray((crop(mask) * 255).astype(np.uint8)).save(os.path.join(d, "mask.png"))
        targets = {}
        for style, vals in cfg["styles"].items():
            warped, tgt = G.warp(img, pts, G.displacements(pts, vals), mask)
            Image.fromarray(crop(warped)).save(os.path.join(d, f"warp_{style}.png"))
            targets[style] = (tgt - [x0, y0]).tolist()
        json.dump({"crop": [x0, y0, side], "yaw": yaw, "iod": G.iod(pts), "targets": targets,
                   "size": list(img.shape[:2])}, open(meta_path, "w"))
        log(f"{n}: prep ok (yaw {yaw:.0f} deg, crop {side}px)")


# ------------------------------------------------------------------ teach
def composite(orig, gen, mask_f):
    m = mask_f[..., None]
    return (gen * m + orig * (1 - m)).astype(np.uint8)


def stage_teach(a, cfg):
    from teachers import TEACHERS, free_gpu, peak_vram_gb, timed
    lm = G.Landmarker(a.landmarker)
    samples = [n for n in map(sample_name, sample_files(a.samples))
               if os.path.exists(os.path.join(a.out, n, "prep", "orig.png"))]
    for tname in a.teachers:
        t = TEACHERS[tname]()
        todo = []
        for n in samples:
            for method in a.methods:
                for style in a.styles:
                    f = os.path.join(a.out, n, f"{tname}_{method}_{style}.png")
                    if not os.path.exists(f):
                        todo.append((n, method, style, f))
        if not todo:
            continue
        log(f"{tname}: loading ({len(todo)} renders to do)")
        t0 = time.perf_counter()
        if not load_teacher(t, a.out):
            continue
        load_s = time.perf_counter() - t0
        log(f"{tname}: loaded in {load_s:.0f}s")
        for n, method, style, f in todo:
            d = os.path.join(a.out, n, "prep")
            meta = json.load(open(os.path.join(d, "meta.json")))
            orig = Image.open(os.path.join(d, "orig.png")).convert("RGB")
            mask = Image.open(os.path.join(d, "mask.png")).convert("L")
            src = orig if method == "A" else Image.open(os.path.join(d, f"warp_{style}.png")).convert("RGB")
            if method == "A":
                prompt = cfg["prompt_a"].format(style=cfg["prompts"][style])
            else:
                prompt = cfg["prompt_b"]
            try:
                gen, secs = timed(t.run, src, mask, prompt, cfg["negative"], method, a.seed)
            except Exception as e:  # out of memory etc: record, keep going
                log(f"{n} {tname}/{method}/{style} FAILED: {e!r}")
                open(f + ".failed", "w").write(repr(e))
                free_gpu()
                continue
            vram = peak_vram_gb()
            out = composite(np.asarray(orig, np.float32), np.asarray(gen.convert("RGB"), np.float32),
                            np.asarray(mask, np.float32) / 255.0)
            Image.fromarray(out).save(f)
            # re-detect landmarks in the result: shape drift vs the geometry target
            pts = lm.detect(out)
            dr = G.drift(pts, np.array(meta["targets"][style]))
            json.dump({"seconds": secs, "vram_gb": vram, "drift_iod": dr,
                       "load_seconds": load_s, "seed": a.seed},
                      open(f[:-4] + ".json", "w"))
            log(f"{n} {tname}/{method}/{style}: {secs:.1f}s, vram {vram:.1f} GB, drift {dr}")
        t.unload()


def load_teacher(t, out_dir) -> bool:
    """Loads a teacher; on failure (OOM, gated repo, missing weights) logs it, writes
    <out>/<teacher>.load_failed and returns False so the other teachers still run."""
    from teachers import free_gpu
    try:
        t.load()
        return True
    except Exception as e:
        log(f"{t.name}: LOAD FAILED: {e!r} - skipped")
        open(os.path.join(out_dir, f"{t.name}.load_failed"), "w").write(repr(e))
        t.pipe = None
        free_gpu()
        return False


# ------------------------------------------------------------------ bench
def stage_bench(a, cfg):
    from teachers import TEACHERS, peak_vram_gb, timed
    names = [n for n in map(sample_name, sample_files(a.samples))
             if os.path.exists(os.path.join(a.out, n, "prep", "orig.png"))]
    if not names:
        log("bench: no prepared sample")
        return
    n = names[0]
    d = os.path.join(a.out, n, "prep")
    orig = Image.open(os.path.join(d, "orig.png")).convert("RGB")
    mask = Image.open(os.path.join(d, "mask.png")).convert("L")
    warped = Image.open(os.path.join(d, "warp_natural.png")).convert("RGB")
    res = {}
    for tname in a.teachers:
        t = TEACHERS[tname]()
        if not load_teacher(t, a.out):
            continue
        t.run(warped, mask, cfg["prompt_b"], cfg["negative"], "B", 0)  # warm-up, not counted
        for method, src in (("A", orig), ("B", warped)):
            times, vram = [], 0.0
            for i in range(a.bench):
                prompt = cfg["prompt_a"].format(style=cfg["prompts"]["natural"]) if method == "A" else cfg["prompt_b"]
                _, s = timed(t.run, src, mask, prompt, cfg["negative"], method, 100 + i)
                times.append(s)
                vram = max(vram, peak_vram_gb())
            mean = float(np.mean(times))
            per_h = 3600 / mean
            res[f"{tname}_{method}"] = {"runs": len(times), "mean_s": mean, "renders_per_hour": per_h,
                                        "peak_vram_gb": vram, "toman_per_hour": a.toman_per_hour,
                                        "toman_per_render": a.toman_per_hour / per_h}
            log(f"bench {tname}/{method}: {mean:.1f}s -> {per_h:.0f}/h, "
                f"{a.toman_per_hour / per_h:.0f} Toman/render")
        t.unload()
    json.dump(res, open(os.path.join(a.out, "bench.json"), "w"), indent=1)


# ------------------------------------------------------------------ report
def stage_report(a, cfg):
    blind = os.path.join(a.out, "blind")
    os.makedirs(blind, exist_ok=True)
    rnd = random.Random(2026)
    rows, key, md = [], {}, ["# Phase A report\n"]
    bench = os.path.join(a.out, "bench.json")
    if os.path.exists(bench):
        md.append(f"## Throughput (server price {a.toman_per_hour:,.0f} Toman/h)\n\n"
                  "| run | mean s | renders/h | peak VRAM GB | Toman/render |\n|---|---|---|---|---|")
        for k, v in json.load(open(bench)).items():
            md.append(f"| {k} | {v['mean_s']:.1f} | {v['renders_per_hour']:.0f} | {v['peak_vram_gb']:.1f} "
                      f"| {a.toman_per_hour / v['renders_per_hour']:.0f} |")
        md.append("")
    failed = sorted(glob.glob(os.path.join(a.out, "*.load_failed")))
    if failed:
        md.append("## Teachers that failed to load\n")
        md += [f"- {os.path.basename(p)[:-12]}: {open(p).read()[:300]}" for p in failed]
        md.append("")
    md.append("## Per render\n\n| sample | teacher | method | style | s | VRAM GB | drift (iod) |\n|---|---|---|---|---|---|---|")
    for pj in sorted(glob.glob(os.path.join(a.out, "*", "*_*_*.json"))):
        base = os.path.basename(pj)[:-5]
        n = os.path.basename(os.path.dirname(pj))
        # names: <teacher>_<A|B>_<style>, teacher/style may contain "_"
        for tn in ("qwen_edit", "flux_schnell"):
            if base.startswith(tn + "_"):
                rest = base[len(tn) + 1:]
                method, style = rest.split("_", 1)
                m = json.load(open(pj))
                dr = "n/a" if m["drift_iod"] is None else f"{m['drift_iod']:.3f}"
                md.append(f"| {n} | {tn} | {method} | {style} | {m['seconds']:.1f} | {m['vram_gb']:.1f} | {dr} |")
                rows.append((n, tn, method, style, base))
    # blind test: for each sample+style, show the original and two shuffled candidates
    cells = []
    sets = {}
    for n, tn, method, style, base in rows:
        sets.setdefault((n, style), []).append((f"{tn}/{method}", os.path.join(a.out, n, base + ".png")))
    # control: the geometry warp alone (no AI). If it wins, the teacher adds nothing.
    for (n, style), cands in sets.items():
        warp_png = os.path.join(a.out, n, "prep", f"warp_{style}.png")
        if os.path.exists(warp_png):
            cands.append(("warp_only", warp_png))
    for (n, style), cands in sorted(sets.items()):
        if len(cands) < 2:
            continue
        rnd.shuffle(cands)
        ids = []
        for i, (label, path) in enumerate(cands):
            cid = f"{n}_{style}_{i}"
            shutil.copy(path, os.path.join(blind, cid + ".png"))
            key[cid] = label
            ids.append(cid)
        shutil.copy(os.path.join(a.out, n, "prep", "orig.png"), os.path.join(blind, f"{n}_orig.png"))
        cells.append({"sample": n, "style": style, "orig": f"{n}_orig.png", "cands": [c + ".png" for c in ids], "ids": ids})
    json.dump(key, open(os.path.join(a.out, "blind_key.json"), "w"), indent=1)  # keep out of the page
    html = BLIND_HTML.replace("__CELLS__", json.dumps(cells))
    open(os.path.join(blind, "index.html"), "w", encoding="utf-8").write(html)
    open(os.path.join(a.out, "report.md"), "w", encoding="utf-8").write("\n".join(md) + "\n")
    log(f"report: {len(rows)} renders, {len(cells)} blind-test sets -> {a.out}/report.md, blind/index.html")


BLIND_HTML = """<!doctype html><html lang="fa" dir="rtl"><meta charset="utf-8"><title>Phase A blind test</title>
<style>body{font-family:Tahoma,sans-serif;background:#111;color:#eee;margin:16px}
.set{border-top:1px solid #444;padding:12px 0}.row{display:flex;gap:8px;flex-wrap:wrap}
figure{margin:0;text-align:center}img{height:320px;border-radius:6px}
button{margin:4px;padding:6px 14px;font-size:15px}button.sel{background:#c9785f}</style>
<h2>تست کور: کدام بینی واقعی‌تر و طبیعی‌تر است؟</h2>
<p>برای هر ردیف یک گزینه را انتخاب کنید (یا «هیچ‌کدام»). در پایان «خروجی» را بزنید و فایل JSON را به Claude بدهید.</p>
<div id=app></div><button onclick="exp()">خروجی</button><pre id=out></pre>
<script>const cells=__CELLS__;const pick={};
const app=document.getElementById('app');
cells.forEach(c=>{const k=c.sample+'|'+c.style;const d=document.createElement('div');d.className='set';
d.innerHTML='<b>'+c.sample+' — '+c.style+'</b><div class=row><figure><img src="'+c.orig+'"><figcaption>اصلی</figcaption></figure>'+
c.cands.map((f,i)=>'<figure><img src="'+f+'"><figcaption>'+'ABCDEF'[i]+'</figcaption></figure>').join('')+'</div>'+
c.ids.map((id,i)=>'<button data-k="'+k+'" data-id="'+id+'">'+'ABCDEF'[i]+'</button>').join('')+'<button data-k="'+k+'" data-id="none">هیچ‌کدام</button>';
app.appendChild(d)});
app.onclick=e=>{if(e.target.dataset.id){pick[e.target.dataset.k]=e.target.dataset.id;
[...e.target.parentNode.querySelectorAll('button')].forEach(b=>b.classList.toggle('sel',b===e.target))}};
function exp(){document.getElementById('out').textContent=JSON.stringify(pick,null,1)}</script></html>"""


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--samples", required=True)
    ap.add_argument("--out", required=True)
    ap.add_argument("--landmarker", default=os.path.join(HERE, "face_landmarker.task"))
    ap.add_argument("--stages", default="prep,teach,bench,report")
    ap.add_argument("--teachers", default="qwen_edit,flux_schnell")
    ap.add_argument("--methods", default="A,B")
    ap.add_argument("--styles", default="natural,semi_fantasy,fantasy")
    ap.add_argument("--bench", type=int, default=5, help="repeated renders per teacher/method")
    ap.add_argument("--seed", type=int, default=7)
    ap.add_argument("--toman-per-hour", type=float, default=92850,
                    help="server price for the cost column (RTX 4090 16c/32GB; 3090 32GB plan: 72850)")
    a = ap.parse_args()
    for f in ("teachers", "methods", "styles", "stages"):
        setattr(a, f, getattr(a, f).split(","))
    cfg = G.load_styles(os.path.join(HERE, "styles.json"))
    os.makedirs(a.out, exist_ok=True)
    for s in a.stages:
        log(f"== stage {s}")
        globals()["stage_" + s](a, cfg)


if __name__ == "__main__":
    main()
