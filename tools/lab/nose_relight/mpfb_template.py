"""Builds the nose template (MPFB face, CC0) and exports it as mpfb_face.npz.

The template is the default MakeHuman/MPFB human's face, subdivided twice. Its 468 Face Landmarker
points are found by running MediaPipe on a render of it and ray-casting them onto the mesh, so
the template can be fitted to any photo's landmarks (relight3d.py, the app's TemplateFit).

Three steps (Blender 4.x with the MPFB extension enabled; the lab venv for step 2):

  1. In Blender (Scripting tab or the MCP execute tool):
       STAGE = "render"; exec(open(r"<repo>/tools/lab/nose_relight/mpfb_template.py").read())
     -> creates the human, a skin material, two sun lights and a front camera, renders
        <OUT_DIR>/mpfb_front.png
  2. Repo root, lab venv:
       python -I tools/lab/nose_relight/mpfb_template.py landmarks [<OUT_DIR>]
     -> <OUT_DIR>/mpfb_lm2d.npy (478 x (x px, y px, z))
  3. In Blender:
       STAGE = "export"; exec(open(r"<repo>/tools/lab/nose_relight/mpfb_template.py").read())
     -> <OUT_DIR>/mpfb_face.npz:
          verts (N,3) float32  metres, Blender axes (x = subject's left, -y = towards the camera, z up)
          tris  (M,3) int32    triangulated quads
          quads (Q,4)          the subdivided quads
          canon (468,3) float32 Face Landmarker points on the surface
          vis   (N,) bool      vertex seen from outside (7 ray directions); False = eye sockets,
                               mouth cavity and other inner surfaces, which leak through a splat

OUT_DIR defaults to %TEMP%/nose (set OUT_DIR as a global before exec to change it).
Generated files stay out of git; the app asset is made from the npz by template_asset.py.
"""
import math
import os
import sys

OUT_DIR = globals().get("OUT_DIR") or os.path.join(os.environ.get("TEMP", "/tmp"), "nose")

# render camera (front view of the head; the MPFB default human stands at the origin, eyes ~1.55 m)
CAM_POS = (0.0, -1.3, 1.50)
CAM_LENS_MM, CAM_SENSOR_MM = 135.0, 36.0
RES_X, RES_Y = 1024, 1280

# face crop before subdivision (Blender metres): in front of the ears, chin to brow
CROP_Y_MAX, CROP_Z, CROP_X = -0.06, (1.40, 1.64), 0.085
SUBDIV_LEVELS = 2

# visibility: a vertex is kept if a ray in one of these directions leaves the mesh
VIS_DIRS = [(0, -1, 0), (0.7, -0.7, 0), (-0.7, -0.7, 0), (0, -0.8, -0.6), (1, -0.2, 0), (-1, -0.2, 0),
            (0, -0.8, 0.6)]


def human():
    """The MPFB human of the current scene (MPFB names it "Human", "Human.001", ...)."""
    import bpy

    return next((o for o in bpy.context.scene.objects if o.type == "MESH" and o.name.startswith("Human")), None)


def scene_object(name, data):
    import bpy

    o = bpy.context.scene.objects.get(name)
    if o is None:
        o = bpy.data.objects.new(name, data())
        bpy.context.scene.collection.objects.link(o)
    return o


def stage_render():
    import bpy

    if human() is None:
        bpy.ops.mpfb.create_human()
    h = human()
    mat = bpy.data.materials.get("Skin") or bpy.data.materials.new("Skin")
    mat.use_nodes = True
    bsdf = next(n for n in mat.node_tree.nodes if n.type == "BSDF_PRINCIPLED")
    bsdf.inputs["Base Color"].default_value = (0.8, 0.55, 0.45, 1.0)
    bsdf.inputs["Roughness"].default_value = 0.5
    h.data.materials.clear()
    h.data.materials.append(mat)
    for p in h.data.polygons:
        p.material_index = 0

    for name, energy, rot in (("Key", 3.0, (60, 0, 20)), ("Fill", 1.0, (80, 0, -70))):
        o = scene_object(name, lambda: bpy.data.lights.new(name, "SUN"))
        o.data.energy = energy
        o.rotation_euler = tuple(math.radians(a) for a in rot)

    sc = bpy.context.scene
    if sc.world is None:
        sc.world = bpy.data.worlds.new("World")
    sc.world.use_nodes = True
    bg = next(n for n in sc.world.node_tree.nodes if n.type == "BACKGROUND")
    bg.inputs[0].default_value = (0.051, 0.051, 0.051, 1.0)

    cam = scene_object("LMCam", lambda: bpy.data.cameras.new("LMCam"))
    cam.data.lens, cam.data.sensor_width = CAM_LENS_MM, CAM_SENSOR_MM
    cam.location = CAM_POS
    cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    sc.render.resolution_x, sc.render.resolution_y = RES_X, RES_Y
    sc.render.resolution_percentage = 100
    os.makedirs(OUT_DIR, exist_ok=True)
    sc.render.filepath = os.path.join(OUT_DIR, "mpfb_front.png")
    sc.render.image_settings.file_format = "PNG"
    bpy.ops.render.render(write_still=True)
    print("rendered", sc.render.filepath)


def stage_landmarks(out_dir):
    import numpy as np
    from PIL import Image

    sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
    import relight as R

    img = np.asarray(Image.open(os.path.join(out_dir, "mpfb_front.png")).convert("RGB"))
    lm = R.landmarks(img)
    np.save(os.path.join(out_dir, "mpfb_lm2d.npy"), lm)
    print("landmarks", lm.shape)


def stage_export():
    import bmesh
    import bpy
    import numpy as np
    from mathutils import Vector
    from mathutils.bvhtree import BVHTree

    h = human()
    dg = bpy.context.evaluated_depsgraph_get()

    # 1. landmarks: rays from the camera through the landmark pixels (sensor fit = larger side)
    lm = np.load(os.path.join(OUT_DIR, "mpfb_lm2d.npy"))
    bvh = BVHTree.FromObject(h, dg)  # object space = world (the human is at identity)
    cam = Vector(CAM_POS)
    mm_per_px = CAM_SENSOR_MM / max(RES_X, RES_Y)
    canon = np.full((len(lm), 3), np.nan)
    for i, (px, py, _) in enumerate(lm):
        d = Vector(((px - RES_X / 2) * mm_per_px, CAM_LENS_MM, -(py - RES_Y / 2) * mm_per_px)).normalized()
        hit = bvh.ray_cast(cam, d)
        if hit[0] is not None:
            canon[i] = hit[0][:]
        else:  # grazing ray at the face outline: the surface point closest to the ray
            best = None
            for t in np.linspace(1.0, 1.6, 300):
                q = bvh.find_nearest(cam + d * t)[0]
                r = (q - cam) - d * (q - cam).dot(d)
                if best is None or r.length < best[0]:
                    best = (r.length, q)
            canon[i] = best[1][:]
            print("landmark", i, "ray missed; nearest surface point", round(best[0] * 1000, 2), "mm off the ray")

    # 2. face crop, subdivided
    me = bpy.data.meshes.new_from_object(h.evaluated_get(dg))
    old = bpy.context.scene.objects.get("MPFBFace")
    if old is not None:
        bpy.data.objects.remove(old)
    o = bpy.data.objects.new("MPFBFace", me)
    bpy.context.scene.collection.objects.link(o)
    bm = bmesh.new()
    bm.from_mesh(me)
    kill = [v for v in bm.verts
            if not (v.co.y < CROP_Y_MAX and CROP_Z[0] < v.co.z < CROP_Z[1] and abs(v.co.x) < CROP_X)]
    bmesh.ops.delete(bm, geom=kill, context="VERTS")
    bm.to_mesh(me)
    bm.free()
    m = o.modifiers.new("sub", "SUBSURF")
    m.levels = m.render_levels = SUBDIV_LEVELS
    bpy.context.view_layer.objects.active = o
    bpy.ops.object.select_all(action="DESELECT")
    o.select_set(True)
    bpy.ops.object.modifier_apply(modifier="sub")
    bpy.ops.object.shade_smooth()
    h.hide_set(True)

    verts = np.array([v.co[:] for v in o.data.vertices])
    tris = []
    for p in o.data.polygons:
        vv = list(p.vertices)
        for j in range(1, len(vv) - 1):
            tris.append((vv[0], vv[j], vv[j + 1]))
    quads = np.array([p.vertices[:] for p in o.data.polygons if len(p.vertices) == 4])

    # 3. visibility from outside
    dg = bpy.context.evaluated_depsgraph_get()
    bvh = BVHTree.FromObject(o, dg)
    dirs = [Vector(d).normalized() for d in VIS_DIRS]
    vis = np.zeros(len(o.data.vertices), bool)
    for i, v in enumerate(o.data.vertices):
        p = v.co + v.normal * 0.0002
        for d in dirs:
            if d.dot(v.normal) < -0.2:
                continue
            if bvh.ray_cast(p, d, 0.2)[0] is None:
                vis[i] = True
                break

    out = os.path.join(OUT_DIR, "mpfb_face.npz")
    np.savez_compressed(out, verts=verts.astype(np.float32), tris=np.array(tris, np.int32), quads=quads,
                        canon=canon[:468].astype(np.float32), vis=vis)
    print("saved", out, verts.shape, len(tris), "visible", int(vis.sum()))


if __name__ == "__main__" and len(sys.argv) > 1 and sys.argv[1] == "landmarks":
    stage_landmarks(sys.argv[2] if len(sys.argv) > 2 else OUT_DIR)
elif globals().get("STAGE") == "render":
    stage_render()
elif globals().get("STAGE") == "export":
    stage_export()
