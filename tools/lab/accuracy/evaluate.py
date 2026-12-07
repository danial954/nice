"""Compares predictions with the hand marks and writes a Markdown report (numbers only).

Usage: python -I tools/lab/accuracy/evaluate.py <phase-c folder> [--out report.md]

Errors are Euclidean distances in % of the marked nasion–menton distance of the same photo.
Thresholds come from points.py and were fixed before the first evaluation.
"""
import argparse
import json
import math
import os
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
import numpy as np  # noqa: E402

import points as P  # noqa: E402

METHODS = ["MP", "MPC", "SIL"]


def angle(a, v, b):
    a, v, b = (np.asarray(p, float) for p in (a, v, b))
    u, w = a - v, b - v
    c = u @ w / (np.linalg.norm(u) * np.linalg.norm(w) + 1e-9)
    return math.degrees(math.acos(max(-1.0, min(1.0, c))))


def ref_length(m):
    if m.get("N") and m.get("Me"):
        return float(np.hypot(*(np.asarray(m["N"]) - np.asarray(m["Me"]))))
    return None


def fmt(v, nd=2):
    return "—" if v is None else f"{v:.{nd}f}"


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("root")
    ap.add_argument("--out")
    args = ap.parse_args()
    lab = os.path.join(args.root, "_lab")
    marks_all = json.load(open(os.path.join(lab, "marks.json"), encoding="utf-8"))
    marks, repeat = marks_all["marks"], marks_all.get("repeat", {})
    pred = json.load(open(os.path.join(lab, "predictions.json"), encoding="utf-8"))

    lines = ["# Landmark accuracy lab — report", ""]
    lines += [
        f"Photos with predictions: {len(pred)}; marked: {sum(1 for k in pred if k in marks)}. "
        f"Error = distance in % of the marked N–Me distance (1 % ≈ 1.2 mm).",
        f"Acceptance (fixed in advance): mean ≤ {P.MEAN_LIMIT} %, max ≤ {P.MAX_LIMIT} %, silhouette "
        f"points found on ≥ {int(P.FOUND_LIMIT * 100)} % of profiles; angles mean ≤ {P.ANGLE_MEAN_LIMIT}°, "
        f"max ≤ {P.ANGLE_MAX_LIMIT}°.",
        "",
    ]

    # ---- human repeatability
    rep = []
    for key, m2 in repeat.items():
        m1 = marks.get(key, {})
        ref = ref_length(m1)
        if not ref:
            continue
        for code, p2 in m2.items():
            if p2 and m1.get(code):
                rep.append((code, float(np.hypot(*(np.asarray(p2) - np.asarray(m1[code])))) / ref * 100))
    lines += ["## Human repeatability", ""]
    if rep:
        e = np.array([r[1] for r in rep])
        ok = e.mean() <= P.HUMAN_NOISE_LIMIT
        lines += [
            f"{len(repeat)} photos marked twice, {len(rep)} points: mean {e.mean():.2f} %, "
            f"max {e.max():.2f} % ({'within' if ok else 'ABOVE'} the {P.HUMAN_NOISE_LIMIT} % limit).",
            "",
            "| point | n | mean % | max % |",
            "|---|---|---|---|",
        ]
        for code in sorted({r[0] for r in rep}):
            v = np.array([r[1] for r in rep if r[0] == code])
            lines.append(f"| {code} | {len(v)} | {v.mean():.2f} | {v.max():.2f} |")
    else:
        lines.append("No repeat marks yet.")
    lines.append("")

    # ---- per point
    summary = []
    for view, codes in P.VIEWS.items():
        keys = [k for k in pred if pred[k]["view"] == view and k in marks and ref_length(marks[k])]
        lines += [f"## {view} ({len(keys)} marked photos)", ""]
        if not keys:
            lines += ["No marks.", ""]
            continue
        lines += [
            "| point | method | marked | found | mean % | median % | max % | pass |",
            "|---|---|---|---|---|---|---|---|",
        ]
        for code in codes:
            for meth in METHODS:
                errs, marked = [], 0
                for k in keys:
                    mk = marks[k].get(code)
                    if not mk:
                        continue
                    marked += 1
                    pr = pred[k]["methods"].get(meth, {}).get(code)
                    if pr:
                        errs.append(float(np.hypot(*(np.asarray(pr) - np.asarray(mk)))) / ref_length(marks[k]) * 100)
                if not marked:
                    continue
                e = np.array(errs)
                found = len(e) / marked
                need_found = view == "profile" and code in P.SILHOUETTE
                passed = (
                    len(e) > 0
                    and e.mean() <= P.MEAN_LIMIT
                    and e.max() <= P.MAX_LIMIT
                    and (found >= P.FOUND_LIMIT if need_found else found == 1.0)
                )
                summary.append((view, code, meth, passed, e.mean() if len(e) else None, found))
                lines.append(
                    f"| {code} | {meth} | {marked} | {len(e)} | {fmt(e.mean() if len(e) else None)} | "
                    f"{fmt(float(np.median(e)) if len(e) else None)} | {fmt(e.max() if len(e) else None)} | "
                    f"{'✅' if passed else '❌'} |"
                )
        lines.append("")

        if view == "profile":
            lines += ["### Angles (profile)", "", "| angle | method | n | mean abs ° | max abs ° | pass |", "|---|---|---|---|---|---|"]
            for name, (a, v, b) in P.ANGLES.items():
                for meth in METHODS:
                    d = []
                    for k in keys:
                        mk, pr = marks[k], pred[k]["methods"].get(meth, {})
                        if all(mk.get(c) for c in (a, v, b)) and all(pr.get(c) for c in (a, v, b)):
                            d.append(abs(angle(pr[a], pr[v], pr[b]) - angle(mk[a], mk[v], mk[b])))
                    if d:
                        d = np.array(d)
                        ok = d.mean() <= P.ANGLE_MEAN_LIMIT and d.max() <= P.ANGLE_MAX_LIMIT
                        lines.append(f"| {name} | {meth} | {len(d)} | {d.mean():.1f} | {d.max():.1f} | {'✅' if ok else '❌'} |")
            lines.append("")

    # ---- per photo worst points (for debugging the methods)
    lines += ["## Worst points per method (top 10)", "", "| method | photo | point | error % |", "|---|---|---|---|"]
    for meth in METHODS:
        rows = []
        for k, r in pred.items():
            mk = marks.get(k)
            if not mk or not ref_length(mk):
                continue
            for code, pr in r["methods"].get(meth, {}).items():
                if mk.get(code):
                    rows.append((float(np.hypot(*(np.asarray(pr) - np.asarray(mk[code])))) / ref_length(mk) * 100, k, code))
        for e, k, code in sorted(rows, reverse=True)[:10]:
            lines.append(f"| {meth} | {k} | {code} | {e:.2f} |")
    lines.append("")

    # ---- decision table
    lines += ["## Which method passes, per view and point", "", "| view | point | passing methods | best mean % |", "|---|---|---|---|"]
    for view, codes in P.VIEWS.items():
        for code in codes:
            rows = [s for s in summary if s[0] == view and s[1] == code]
            if not rows:
                continue
            ok = [s[2] for s in rows if s[3]]
            best = min((s for s in rows if s[4] is not None), key=lambda s: s[4], default=None)
            lines.append(f"| {view} | {code} | {', '.join(ok) or 'none'} | {fmt(best[4]) + ' (' + best[2] + ')' if best else '—'} |")

    text = "\n".join(lines) + "\n"
    if args.out:
        os.makedirs(os.path.dirname(os.path.abspath(args.out)), exist_ok=True)
        open(args.out, "w", encoding="utf-8").write(text)
        print("wrote", args.out)
    else:
        sys.stdout.reconfigure(encoding="utf-8")
        print(text)


if __name__ == "__main__":
    main()
