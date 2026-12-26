"""Makes many pairs with several Blenders in the background, at low priority. Run it again to go on where it stopped.

py -I make_pairs.py <blender> <heads dir> <out dir> <pairs> [--style fancy] [--workers 2] [--threads 2]

A file named STOP in the out dir ends it at once; pairs that were not finished are made again next time. Progress: make.log in the out dir."""
import argparse
import pathlib
import subprocess
import threading
import time

PART = 40  # pairs per Blender: a fresh one now and then keeps memory low
TRIES = 3


def parts(count, size=PART):
    return [(a, min(size, count - a)) for a in range(0, count, size)]


def missing(out, first, count):
    return [s for s in range(first, first + count) if not (out / f"{s}.npz").exists()]


def main():
    p = argparse.ArgumentParser()
    for k in ("blender", "heads", "out"):
        p.add_argument(k)
    p.add_argument("pairs", type=int)
    p.add_argument("--style", default="fancy")
    p.add_argument("--workers", type=int, default=2)
    p.add_argument("--threads", type=int, default=2)
    o = p.parse_args()
    out = pathlib.Path(o.out)
    out.mkdir(parents=True, exist_ok=True)
    script = pathlib.Path(__file__).resolve().with_name("pair.py")
    todo, lock = [q for q in parts(o.pairs) if missing(out, *q)], threading.Lock()

    def say(text):
        with lock, open(out / "make.log", "a", encoding="utf8") as f:
            f.write(time.strftime("%Y-%m-%d %H:%M:%S ") + text + "\n")

    def work(n):
        while True:
            with lock:
                if not todo or (out / "STOP").exists():
                    return
                first, count = todo.pop(0)
            for _ in range(TRIES):
                if not missing(out, first, count) or (out / "STOP").exists():
                    break
                with open(out / f"blender_{n}.log", "w") as log:
                    job = subprocess.Popen([o.blender, "-b", "--factory-startup", "-P", str(script), "--", o.heads, str(out), str(first), str(count),
                                            "32", str(o.threads), o.style], stdout=log, stderr=log,
                                           creationflags=getattr(subprocess, "BELOW_NORMAL_PRIORITY_CLASS", 0) | getattr(subprocess, "CREATE_NO_WINDOW", 0))
                    while job.poll() is None:
                        time.sleep(2)
                        if (out / "STOP").exists():
                            job.terminate()
            left = missing(out, first, count)
            say(f"{first}-{first + count - 1}: " + (f"missing {left}" if left else "done"))

    say(f"start, {len(missing(out, 0, o.pairs))} of {o.pairs} to make")
    crew = [threading.Thread(target=work, args=(n,)) for n in range(o.workers)]
    [t.start() for t in crew]
    [t.join() for t in crew]
    say(f"end, {len(missing(out, 0, o.pairs))} missing")


if __name__ == "__main__":
    main()
