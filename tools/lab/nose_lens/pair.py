"""Blender: training pairs for the nose lens, with the exact answer.

blender -b --factory-startup -P pair.py -- <heads dir> <out dir> <first seed> <count> [samples] [threads] [style]

Without a style, each pair draws one of the two. One seed = one pair: a head, a random "before" nose (forms.mixed), the operated nose of the same face (forms.operate),
and one camera, light and skin for both. Written per pair: <seed>_before.png, <seed>_after.png (the square around the
nose, SIDE pixels) and <seed>.npz with, for every second pixel of the after picture, where that piece of skin is in the
before picture (`at`, pixels), and whether it can be seen there (`seen`).
Heads: <name>.npz with F (triangles), after (points in cm, tip at (0, 0, 4)), lab (0 skin, 1 eye white, 2 iris, 3 brow, 4 lip)."""
import json
import math
import pathlib
import sys
import time

import bpy
import numpy as np
from mathutils import Vector
from mathutils.bvhtree import BVHTree

sys.path.insert(0, str(pathlib.Path(__file__).resolve().parent))
import forms  # noqa: E402
import looks  # noqa: E402

SIDE = 256
SPAN = 12.6  # cm the square shows, as in square() of pwa/nose/plan.js (0.7 of forehead to chin)
AT = np.array([0.0, 1.2, 2.6])  # middle of the square on the head


def scene(samples, threads):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    s = bpy.context.scene
    s.render.engine = "CYCLES"
    s.cycles.device = "GPU" if any(d.type != "CPU" and d.use for d in bpy.context.preferences.addons["cycles"].preferences.devices) else "CPU"
    s.cycles.samples, s.cycles.use_denoising, s.cycles.max_bounces = samples, True, 4
    if threads:
        s.render.threads_mode, s.render.threads = "FIXED", threads
    s.render.resolution_x = s.render.resolution_y = SIDE
    s.render.use_persistent_data = True
    s.view_settings.view_transform = "Standard"
    w = bpy.data.worlds.new("w")
    s.world = w
    w.use_nodes = True
    return s, next(n for n in w.node_tree.nodes if n.type == "BACKGROUND")


def material():
    m = bpy.data.materials.new("skin")
    m.use_nodes = True
    t = m.node_tree
    b = next(n for n in t.nodes if n.type == "BSDF_PRINCIPLED")
    colour = t.nodes.new("ShaderNodeVertexColor")
    colour.layer_name = "c"
    place = t.nodes.new("ShaderNodeVertexColor")  # places on the "after" head, so that pores and spots move with the skin
    place.layer_name = "p"
    spots, pores = t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeTexNoise")
    spots.inputs["Scale"].default_value, spots.inputs["Detail"].default_value = 14, 5
    pores.inputs["Scale"].default_value, pores.inputs["Detail"].default_value = 160, 3
    mix = t.nodes.new("ShaderNodeHueSaturation")
    span = t.nodes.new("ShaderNodeMapRange")
    span.inputs["From Min"].default_value, span.inputs["From Max"].default_value = 0.3, 0.7
    span.inputs["To Min"].default_value, span.inputs["To Max"].default_value = 0.91, 1.08
    # hair of brows and beard: fine dark spots on the skin, closer together where the share (alpha of "c") is high
    fine, ragged, cover = t.nodes.new("ShaderNodeTexNoise"), t.nodes.new("ShaderNodeMapRange"), t.nodes.new("ShaderNodeMath")
    fine.inputs["Scale"].default_value, fine.inputs["Detail"].default_value = 260, 2
    ragged.inputs["From Min"].default_value, ragged.inputs["From Max"].default_value = 0.35, 0.65
    ragged.inputs["To Min"].default_value, ragged.inputs["To Max"].default_value = 0.55, 1.15
    cover.operation, cover.use_clamp = "MULTIPLY", True
    hair = t.nodes.new("ShaderNodeMix")
    hair.data_type = "RGBA"
    share, under, over = hair.inputs[0], *(i for i in hair.inputs if i.type == "RGBA")
    mixed = next(o for o in hair.outputs if o.type == "RGBA")
    bump = t.nodes.new("ShaderNodeBump")
    bump.inputs["Strength"].default_value, bump.inputs["Distance"].default_value = 0.25, 0.012
    for a, b_ in ((place.outputs[0], spots.inputs[0]), (place.outputs[0], pores.inputs[0]), (spots.outputs[0], span.inputs["Value"]),
                  (span.outputs[0], mix.inputs["Value"]), (colour.outputs[0], mix.inputs["Color"]), (mix.outputs[0], under), (mixed, b.inputs["Base Color"]),
                  (place.outputs[0], fine.inputs[0]), (fine.outputs[0], ragged.inputs["Value"]), (ragged.outputs[0], cover.inputs[0]),
                  (colour.outputs["Alpha"], cover.inputs[1]), (cover.outputs[0], share),
                  (pores.outputs[0], bump.inputs["Height"]), (bump.outputs[0], b.inputs["Normal"])):
        t.links.new(a, b_)
    b.inputs["Subsurface Weight"].default_value = 0.2
    b.inputs["Subsurface Radius"].default_value = (1, .35, .2)
    b.inputs["Subsurface Scale"].default_value = 0.2
    return m, b, over


def to_scene(P):
    """Head (x side, y up, z forward) to Blender (x side, -y forward, z up)."""
    return np.column_stack([P[:, 0], -P[:, 2], P[:, 1]])


def mesh(P, F, colours, share, places, m):
    me = bpy.data.meshes.new("h")
    me.vertices.add(len(P))
    me.vertices.foreach_set("co", P.astype(np.float32).ravel())
    me.loops.add(F.size)
    me.loops.foreach_set("vertex_index", F.ravel())
    me.polygons.add(len(F))
    me.polygons.foreach_set("loop_start", np.arange(0, F.size, 3, dtype=np.int32))
    me.update(calc_edges=True)
    me.polygons.foreach_set("use_smooth", np.ones(len(F), bool))
    for name, v, one in (("c", colours, share[:, None]), ("p", places / 20 + 0.5, np.ones((len(P), 1)))):
        me.color_attributes.new(name, "FLOAT_COLOR", "POINT").data.foreach_set("color", np.hstack([v, one]).astype(np.float32).ravel())
    me.materials.append(m)
    o = bpy.data.objects.new("h", me)
    bpy.context.scene.collection.objects.link(o)
    return o


def turned(yaw, pitch, roll):
    a, b, c = np.radians([yaw, pitch, roll])
    Y = np.array([[math.cos(a), 0, math.sin(a)], [0, 1, 0], [-math.sin(a), 0, math.cos(a)]])
    X = np.array([[1, 0, 0], [0, math.cos(b), -math.sin(b)], [0, math.sin(b), math.cos(b)]])
    Z = np.array([[math.cos(c), -math.sin(c), 0], [math.sin(c), math.cos(c), 0], [0, 0, 1]])
    return Z @ X @ Y


def cut(z):
    """Only the front of the head matters, and a small mesh is quick."""
    P, F = z["after"].astype(float), z["F"]
    keep = (P[:, 2] > -5) & (P[:, 1] > -9) & (P[:, 1] < 9.5)
    new = np.cumsum(keep) - 1
    return P[keep], new[F[keep[F].all(1)]].astype(np.int32), z["lab"][keep]


def main():
    heads, out, first, count, *more = sys.argv[sys.argv.index("--") + 1:]
    samples, threads = (int(v) for v in (more + ["32", "0"][len(more):])[:2])
    styles = more[2:3] or ["natural", "fancy"]
    out = pathlib.Path(out)
    out.mkdir(parents=True, exist_ok=True)
    files = sorted(pathlib.Path(heads).glob("*.npz"))
    s, sky = scene(samples, threads)
    m, bsdf, hair = material()
    cam = bpy.data.cameras.new("c")
    eye = bpy.data.objects.new("c", cam)
    s.collection.objects.link(eye)
    s.camera, cam.lens_unit, cam.clip_end = eye, "FOV", 500
    eye.rotation_euler = (math.pi / 2, 0, 0)
    have, made = None, []
    for seed in range(int(first), int(first) + int(count)):
        if (out / f"{seed}.npz").exists():
            continue
        t0 = time.time()
        rng = np.random.default_rng(seed)
        # neighbouring seeds share a head: reading it and shaping its operated nose are the slow parts
        file = files[(seed // 8) % len(files)]
        if have != file:
            z = np.load(file)
            P, F, lab = cut(z)
            who = "woman" if json.loads(str(z["who"])) == "woman" else "man"
            after, base, have = {k: forms.operate(P, who, k)[0] for k in styles}, forms.ground(P), file
        style = str(rng.choice(styles))
        amounts = forms.mixed(rng)
        shapes = {"before": forms.change(P, base, **amounts), "after": after[style]}
        far = rng.uniform(28, 60)
        yaw, pitch, roll = np.clip(rng.normal(0, 16, 1), -38, 38)[0], rng.uniform(-14, 12), rng.uniform(-8, 8)
        R = turned(yaw, pitch, roll)
        middle = R @ AT
        # camera on the axis -y of Blender, looking at the middle of the square
        eye.location = (middle[0], -middle[2] - far, middle[1])
        cam.angle = 2 * math.atan(SPAN / 2 / far)
        colours, share, tone, grown = looks.paint(shapes["after"], F, lab, who, rng)
        hair.default_value = (*tone, 1)
        bsdf.inputs["Roughness"].default_value = rng.uniform(0.32, 0.6)
        sky.inputs[0].default_value = (*rng.uniform(0.75, 1, 3), 1)
        sky.inputs[1].default_value = rng.uniform(0.25, 0.9)
        lamps = []
        for power, size in ((rng.uniform(9e3, 3e4), rng.uniform(5, 40)), (rng.uniform(0, 8e3), 30)):
            l = bpy.data.lights.new("l", "AREA")
            l.energy, l.size, l.color = power, size, rng.uniform(0.82, 1, 3)
            o = bpy.data.objects.new("l", l)
            s.collection.objects.link(o)
            side, up = rng.uniform(-75, 75), rng.uniform(-5, 65)
            o.location = 58 * np.array([math.sin(math.radians(side)) * math.cos(math.radians(up)), -math.cos(math.radians(side)) * math.cos(math.radians(up)), math.sin(math.radians(up))])
            o.rotation_euler = (-Vector(o.location)).to_track_quat("-Z", "Y").to_euler()
            lamps.append(o)
        world, trees = {}, {}
        for k, Q in shapes.items():
            world[k] = to_scene(Q @ R.T)
            o = mesh(world[k], F, colours, share, shapes["after"], m)
            s.render.filepath = str(out / f"{seed}_{k}.png")
            bpy.ops.render.render(write_still=True)
            trees[k] = BVHTree.FromPolygons(world[k].tolist(), F.tolist()) if k == "before" else BVHTree.FromObject(o, bpy.context.evaluated_depsgraph_get())
            me = o.data
            bpy.data.objects.remove(o)
            bpy.data.meshes.remove(me)
        for o in lamps:
            l = o.data
            bpy.data.objects.remove(o)
            bpy.data.lights.remove(l)
        # the exact answer, for every second pixel of the after picture
        n, half = SIDE // 2, SPAN / 2 / far
        at, seen, origin = np.zeros((n, n, 2), np.float32), np.zeros((n, n), np.uint8), Vector(eye.location)
        e = np.array(eye.location)
        for j in range(n):
            for i in range(n):
                u, v = (i + 0.5) / n * 2 - 1, 1 - (j + 0.5) / n * 2
                hit, _, f, _ = trees["after"].ray_cast(origin, Vector((u * half, 1, v * half)).normalized())
                at[j, i] = (2 * i + 1, 2 * j + 1)
                if f is None:
                    continue
                a, b, c = world["after"][F[f]]
                N = np.cross(b - a, c - a)
                p, d = np.array(hit), N @ N
                w = np.array([np.cross(c - b, p - b) @ N, np.cross(a - c, p - c) @ N, np.cross(b - a, p - a) @ N]) / max(d, 1e-12)
                q = w @ world["before"][F[f]]
                way = q - e
                at[j, i] = ((way[0] / way[1] / half + 1) * SIDE / 2, (1 - way[2] / way[1] / half) * SIDE / 2)
                long = float(np.linalg.norm(way))
                first_hit = trees["before"].ray_cast(origin, Vector(way / long))
                seen[j, i] = first_hit[3] is None or first_hit[3] > long - 0.08
        part = out / f"{seed}.part"  # renamed when complete: a pair with an .npz is a finished pair
        with open(part, "wb") as f:
            np.savez_compressed(f, at=at, seen=seen, info=json.dumps(dict(
            head=file.stem, who=who, style=style, beard=grown, amounts={k: round(float(v), 3) for k, v in amounts.items()}, yaw=float(yaw), pitch=float(pitch), far=float(far))))
        part.replace(out / f"{seed}.npz")
        print("pair", seed, file.stem, style, round(time.time() - t0, 1), flush=True)


main()
