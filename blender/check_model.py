"""检查外部 glb：打印尺寸/面数，并从两个方向渲染小图，用于确认朝向。
用法：blender --background --python check_model.py -- "E:\\New Folder\\panda-light.glb"
"""

import math
import os
import sys

import bpy

argv = sys.argv[sys.argv.index("--") + 1:] if "--" in sys.argv else []
GLB = argv[0] if argv else r"E:\New Folder\panda-light.glb"
OUT = r"E:\New Folder"

bpy.ops.wm.read_factory_settings(use_empty=True)
bpy.ops.import_scene.gltf(filepath=GLB)

objs = [o for o in bpy.context.scene.objects if o.type == "MESH"]
total_tris = 0
for o in objs:
    o.data.calc_loop_triangles()
    total_tris += len(o.data.loop_triangles)
print(f"[INFO] meshes={len(objs)} tris={total_tris}")
print(f"[INFO] materials={[m.name for m in bpy.data.materials]}")
print(f"[INFO] images={[(i.name, tuple(i.size)) for i in bpy.data.images if i.size[0]]}")

# 整体包围盒
xs, ys, zs = [], [], []
for o in objs:
    for corner in o.bound_box:
        w = o.matrix_world @ __import__("mathutils").Vector(corner)
        xs.append(w.x)
        ys.append(w.y)
        zs.append(w.z)
size = (max(xs) - min(xs), max(ys) - min(ys), max(zs) - min(zs))
center = ((max(xs) + min(xs)) / 2, (max(ys) + min(ys)) / 2, (max(zs) + min(zs)) / 2)
print(f"[INFO] size={tuple(round(s, 3) for s in size)} center={tuple(round(c, 3) for c in center)}")

scene = bpy.context.scene
scene.render.engine = "CYCLES"
scene.cycles.device = "CPU"
scene.cycles.samples = 32
scene.cycles.use_denoising = True
scene.render.resolution_x = 600
scene.render.resolution_y = 600
try:
    scene.view_settings.view_transform = "Standard"
except Exception:
    pass

world = bpy.data.worlds.new("W")
world.use_nodes = True
world.node_tree.nodes["Background"].inputs[0].default_value = (0.78, 0.85, 0.92, 1)
world.node_tree.nodes["Background"].inputs[1].default_value = 0.8
scene.world = world

bpy.ops.object.light_add(type="AREA", location=(center[0] + 2, center[1] - 2, center[2] + 3))
key = bpy.context.active_object
key.data.energy = 500
key.data.size = 4

dist = max(size) * 1.9
bpy.ops.object.camera_add()
cam = bpy.context.active_object
cam.data.lens = 50
scene.camera = cam


def shoot(name, loc, rot):
    cam.location = loc
    cam.rotation_euler = rot
    scene.render.filepath = os.path.join(OUT, name)
    bpy.ops.render.render(write_still=True)
    print(f"[OK] {scene.render.filepath}")


# 从 -Y 方向看（对应 three.js 的 +Z 正面）
shoot("check_front.png", (center[0], center[1] - dist, center[2] + size[2] * 0.1), (math.radians(90), 0, 0))
# 从 +X 方向看（侧面，判断头朝哪）
shoot("check_right.png", (center[0] + dist, center[1], center[2] + size[2] * 0.1), (math.radians(90), 0, math.radians(90)))
