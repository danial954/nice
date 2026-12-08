"""Builds the dense nose template in Blender and exports it for the lab.

Run inside Blender (Scripting tab, or the MCP execute tool):
  exec(open(r"<repo>/tools/lab/nose_relight/blender_template.py").read())
with OBJ_IN = MediaPipe canonical_face_model.obj (Apache-2.0, google-ai-edge/mediapipe,
mediapipe/modules/face_geometry/data/) and OUT_DIR set below (or as globals before exec).

Result
  FaceMP  : the canonical mesh (468 vertices = Face Landmarker indices), metres, Blender axes
            (x = subject's left, -y = towards the camera, z = up)
  FaceHD  : Catmull-Clark level 3 of FaceMP + shape key "Detail" (alar groove, ala bulge, tip
            domes, supratip break) — the generic nose detail MediaPipe does not have.
  <OUT_DIR>/face_hd.npz : verts (N,3) with Detail applied, tris (M,3), canon (468,3), canon_tris
"""
import math
import os

import bpy
import numpy as np

OBJ_IN = globals().get("OBJ_IN") or os.path.join(os.environ["TEMP"], "mpcanon", "canonical_face_model.obj")
OUT_DIR = globals().get("OUT_DIR") or os.path.join(os.environ["TEMP"], "nose")


def ss(e0, e1, x):
    t = min(max((x - e0) / (e1 - e0), 0), 1)
    return t * t * (3 - 2 * t)


def build():
    for n in ("FaceMP", "FaceHD"):
        if n in bpy.data.objects:
            bpy.data.objects.remove(bpy.data.objects[n])
    bpy.ops.object.select_all(action="DESELECT")
    bpy.ops.wm.obj_import(filepath=OBJ_IN, forward_axis="Y", up_axis="Z")
    src = bpy.context.selected_objects[0]
    src.name = "FaceMP"
    for v in src.data.vertices:  # OBJ: cm, y up, z towards the camera
        x, y, z = v.co
        v.co = (x * 0.01, -z * 0.01, y * 0.01)
    src.data.update()

    o = src.copy()
    o.data = src.data.copy()
    o.name = "FaceHD"
    bpy.context.collection.objects.link(o)
    m = o.modifiers.new("sub", "SUBSURF")
    m.levels = m.render_levels = 3
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.modifier_apply(modifier="sub")
    bpy.ops.object.shade_smooth()
    src.hide_set(True)
    src.hide_render = True

    me = o.data
    co = [v.co.copy() for v in me.vertices]
    nrm = [v.normal.copy() for v in me.vertices]

    def surf(x, z):  # front-most surface point at (x, z)
        best = None
        for i, c in enumerate(co):
            if abs(c.x - x) < 0.0012 and abs(c.z - z) < 0.0012 and c.y < -0.03:
                if best is None or c.y < co[best].y:
                    best = i
        return co[best].copy()

    ala = {s: surf(s * 0.0165, -0.0125) for s in (-1, 1)}
    dome = {s: surf(s * 0.0035, -0.0100) for s in (-1, 1)}
    supratip = surf(0, -0.0035)
    o.shape_key_add(name="Basis")
    key = o.shape_key_add(name="Detail")
    for i, c in enumerate(co):
        d = 0.0
        if c.y < -0.035 and -0.03 < c.z < 0.01 and abs(c.x) < 0.03:
            for s in (-1, 1):
                a = ala[s]
                r = math.hypot(c.x - a.x, c.z - a.z)
                w = max(ss(-0.004, 0.0, c.z - a.z), ss(-0.002, 0.003, s * (c.x - a.x)))
                d += 0.0010 * math.exp(-(r / 0.0045) ** 2)
                d -= 0.0011 * w * math.exp(-((r - 0.0064) / 0.0013) ** 2)
                d += 0.0006 * math.exp(-((c - dome[s]).length / 0.0027) ** 2)
            d -= 0.0005 * math.exp(-((c.x - supratip.x) / 0.006) ** 2 - ((c.z - supratip.z) / 0.0035) ** 2)
        key.data[i].co = c + nrm[i] * d
    key.value = 1.0
    return src, o


def export(src, o):
    os.makedirs(OUT_DIR, exist_ok=True)
    key = o.data.shape_keys.key_blocks["Detail"]
    verts = np.array([k.co[:] for k in key.data], np.float32)
    tris = []
    for p in o.data.polygons:
        v = list(p.vertices)
        for j in range(1, len(v) - 1):
            tris.append((v[0], v[j], v[j + 1]))
    canon = np.array([v.co[:] for v in src.data.vertices], np.float32)
    ctris = []
    for p in src.data.polygons:
        v = list(p.vertices)
        for j in range(1, len(v) - 1):
            ctris.append((v[0], v[j], v[j + 1]))
    path = os.path.join(OUT_DIR, "face_hd.npz")
    np.savez_compressed(path, verts=verts, tris=np.array(tris, np.int32), canon=canon,
                        canon_tris=np.array(ctris, np.int32))
    print("exported", path, verts.shape, len(tris))


export(*build())
