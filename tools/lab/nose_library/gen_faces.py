"""Round 2: more faces for the training pairs of the nose lens. 12 heads, 20 credits each (mesh only), within the
owner's remaining Meshy credits (Dec 25, 2026). Eight different faces with a refined nose, four with a nose that is
hard to change, to check the made-up "before" noses of tools/lab/nose_lens/forms.py against.
Outputs go to NICE_OUT/faces (never in git)."""
import json, os, pathlib, subprocess, sys, time
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from meshy import call

OUT = pathlib.Path(os.environ.get("NICE_OUT", os.path.expanduser("~/Documents/Nice-samples/nose_library"))) / "faces"
OUT.mkdir(parents=True, exist_ok=True)
KEEP = 100  # credits never touched
BASE = ("Realistic human head and neck of {f}, bald, neutral relaxed expression, closed mouth, open eyes, facing straight "
        "forward, plain untextured matte clay surface, smooth skin, anatomically accurate face. Nose: {n}")
FINE = "refined narrow nose after rhinoplasty, straight smooth bridge of even width, small defined tip, narrow nostrils."
FACES = {
    "w_round": ("a 25 year old woman with a round full face", FINE),
    "w_long": ("a 30 year old Iranian woman with a long oval face and high cheekbones", FINE),
    "w_asian": ("a 28 year old Filipino woman with a broad face", FINE),
    "w_old": ("a 55 year old woman with mild wrinkles", FINE),
    "m_square": ("a 30 year old Iranian man with a square strong jaw", FINE),
    "m_slim": ("a 24 year old man with a slim narrow face", FINE),
    "m_heavy": ("a 40 year old heavy man with full cheeks", FINE),
    "m_asian": ("a 28 year old Filipino man with a broad face", FINE),
    "x_flat": ("a 30 year old Filipino man", "low flat nasal bridge, wide flared nostrils, broad rounded fleshy tip."),
    "x_greek": ("a 30 year old man", "very high nose root level with the forehead, one straight line from forehead to tip without any dip, strong bridge."),
    "x_big": ("a 45 year old Middle Eastern man", "very large long hooked nose with a big hump on the bridge and a drooping heavy tip."),
    "x_bent": ("a 35 year old man", "crooked broken nose, bridge clearly bent sideways to one side, asymmetric."),
}
state_file = OUT / "tasks.json"
state = json.loads(state_file.read_text()) if state_file.exists() else {}
for name, (f, n) in FACES.items():
    if name in state:
        continue
    if call("GET", "/v1/balance")["balance"] < KEEP + 20:
        print("credit limit reached before", name); break
    r = call("POST", "/v2/text-to-3d", {"prompt": BASE.format(f=f, n=n), "should_texture": False,
                                       "ai_model": "meshy-7.5", "target_formats": ["glb"]})
    state[name] = r["result"] if "result" in r else r["id"]
    state_file.write_text(json.dumps(state, indent=1)); print("started", name, flush=True)
pending = {k: v for k, v in state.items() if not (OUT / f"{k}.glb").exists()}
while pending:
    for name, tid in list(pending.items()):
        t = call("GET", f"/v2/tasks/{tid}")
        if t["status"] == "SUCCEEDED":
            part = OUT / f"{name}.part"
            # the line breaks off often: go on where it stopped, next round if it still fails
            if subprocess.run(["curl", "-sSfL", "-C", "-", "--retry", "5", "--retry-all-errors", "-o", str(part),
                               t["output"]["model_urls"]["glb"]]).returncode:
                continue
            part.replace(OUT / f"{name}.glb")
            print("got", name, flush=True); del pending[name]
        elif t["status"] in ("FAILED", "CANCELED", "EXPIRED"):
            print("failed", name, t.get("task_error"), flush=True); del pending[name]
    time.sleep(10)
print("balance", call("GET", "/v1/balance")["balance"])
