"""Minimal Meshy REST helper for the nose library (key from env MESHY_API_KEY, never printed)."""
import json, os, sys, time, urllib.request

BASE = "https://api.meshy.ai/openapi"


def call(method, path, body=None):
    req = urllib.request.Request(
        BASE + path,
        data=None if body is None else json.dumps(body).encode(),
        method=method,
        headers={"Authorization": "Bearer " + os.environ["MESHY_API_KEY"],
                 "Content-Type": "application/json"},
    )
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.loads(r.read())


if __name__ == "__main__":
    print(call("GET", "/v1/balance"))
