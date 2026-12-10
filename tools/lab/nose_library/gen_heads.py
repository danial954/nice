"""Round 1: 8 untextured heads (4 female, 4 male) with refined noses via Meshy text-to-3D.
20 credits each (mesh only, ai_model meshy-7.5) = 160 credits, approved by the owner on Dec 9, 2026.
Outputs go to NICE_OUT (default Documents/Nice-samples/nose_library, never in git)."""
import json, os, pathlib, sys, time, urllib.request
sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
from meshy import call

OUT = pathlib.Path(os.environ.get("NICE_OUT", os.path.expanduser("~/Documents/Nice-samples/nose_library")))
OUT.mkdir(parents=True, exist_ok=True)

BASE = ("Realistic human head and neck of a {g}, bald, neutral relaxed expression, closed mouth, "
        "facing straight forward, plain untextured matte clay surface, anatomically accurate face "
        "with natural eyes, lips and ears. Nose: {n}")
NOSES = {
    "natural": "natural refined nose, straight bridge, softly defined tip, moderate nostril width, balanced projection.",
    "natural2": "gently refined nose, very slight dorsal curve, rounded but not bulbous tip, proportionate to the face.",
    "semi": "refined narrow nose, straight bridge, defined slightly upturned tip, narrow nostrils and narrow alar base.",
    "fancy": "very delicate small nose, slightly concave scooped bridge, clearly defined upturned tip, narrow nostrils, slim columella.",
}
JOBS = [(g, k) for g in ("woman", "man") for k in NOSES]
state_file = OUT / "tasks.json"
state = json.loads(state_file.read_text()) if state_file.exists() else {}

for g, k in JOBS:
    name = f"{g}_{k}"
    if name in state:
        continue
    r = call("POST", "/v2/text-to-3d", {
        "prompt": BASE.format(g=g, n=NOSES[k]), "should_texture": False,
        "ai_model": "meshy-7.5", "target_formats": ["glb"]})
    state[name] = r["result"] if "result" in r else r["id"]
    state_file.write_text(json.dumps(state, indent=1))
    print("started", name, state[name], flush=True)

pending = dict(state)
while pending:
    for name, tid in list(pending.items()):
        t = call("GET", f"/v2/tasks/{tid}")
        if t["status"] == "SUCCEEDED":
            urllib.request.urlretrieve(t["output"]["model_urls"]["glb"], OUT / f"{name}.glb")
            print("done", name, "credits", t.get("consumed_credits"), flush=True)
            del pending[name]
        elif t["status"] in ("FAILED", "CANCELED"):
            print("FAILED", name, t.get("task_error"), flush=True)
            del pending[name]
    if pending:
        time.sleep(10)
print(call("GET", "/v1/balance"))
