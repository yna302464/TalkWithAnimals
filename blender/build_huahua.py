"""用 Blender 后台脚本生成大熊猫"花花"。
运行：blender --background --python build_huahua.py
产出（E:\\New Folder）：
  huahua.blend     工程文件
  huahua.glb       网页用模型（不含毛发）
  render_front.png / render_side.png   带真毛发的 Cycles 渲染图
"""

import math
import os

import bpy

OUT_DIR = r"E:\New Folder"
BLEND_PATH = os.path.join(OUT_DIR, "huahua.blend")
GLB_PATH = os.path.join(OUT_DIR, "huahua.glb")


def reset_scene():
    bpy.ops.wm.read_factory_settings(use_empty=True)


def make_material(name, color, roughness=0.85, sheen=0.0):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (*color, 1.0)
    bsdf.inputs["Roughness"].default_value = roughness
    if "Sheen Weight" in bsdf.inputs:
        bsdf.inputs["Sheen Weight"].default_value = sheen
    elif "Sheen" in bsdf.inputs:
        bsdf.inputs["Sheen"].default_value = sheen
    return mat


def add_sphere(name, radius, location, scale=(1, 1, 1), mat=None, segments=48, rings=32):
    bpy.ops.mesh.primitive_uv_sphere_add(
        segments=segments, ring_count=rings, radius=radius, location=location
    )
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = scale
    bpy.ops.object.shade_smooth()
    if mat:
        obj.data.materials.append(mat)
    return obj


def add_limb(name, radius, stretch_z, location, rotation=(0, 0, 0), mat=None):
    bpy.ops.mesh.primitive_uv_sphere_add(segments=32, ring_count=24, radius=radius, location=location)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = (1, 1, stretch_z)
    obj.rotation_euler = rotation
    bpy.ops.object.shade_smooth()
    if mat:
        obj.data.materials.append(mat)
    return obj


def build_panda():
    mat_white = make_material("FurWhite", (0.94, 0.93, 0.90), roughness=0.9, sheen=0.3)
    mat_black = make_material("FurBlack", (0.028, 0.028, 0.034), roughness=0.88, sheen=0.25)
    mat_eye = make_material("EyeWhite", (1.0, 1.0, 1.0), roughness=0.22)
    mat_pupil = make_material("Pupil", (0.02, 0.02, 0.025), roughness=0.12)
    mat_pink = make_material("InnerEar", (0.84, 0.52, 0.55), roughness=0.8)

    parts = {"white": [], "black": []}

    # 身体：略扁的梨形
    body = add_sphere("Body", 0.82, (0, 0, 0.95), scale=(1.0, 0.88, 1.05), mat=mat_white)
    parts["white"].append(body)

    # 肩背黑色环带（贴着体表，不要外翻）
    band = add_sphere("ShoulderBand", 0.78, (0, 0, 1.42), scale=(1.0, 0.86, 0.22), mat=mat_black)
    parts["black"].append(band)

    # 头
    head = add_sphere("Head", 0.60, (0, -0.02, 2.02), scale=(1.0, 0.95, 0.95), mat=mat_white)
    parts["white"].append(head)

    # 耳朵（露出体表）
    for side in (-1, 1):
        ear = add_sphere(
            f"Ear{side}", 0.20, (0.42 * side, 0.03, 2.46), scale=(1, 0.55, 1), mat=mat_black
        )
        parts["black"].append(ear)
        inner = add_sphere(
            f"EarInner{side}", 0.115, (0.42 * side, -0.06, 2.44), scale=(1, 0.35, 1), mat=mat_pink
        )
        parts["white"].append(inner)

    # 眼斑（黑色斜椭圆，凸出脸面；脸在 -Y 侧）
    for side in (-1, 1):
        patch = add_sphere(
            f"EyePatch{side}", 0.16, (0.21 * side, -0.50, 2.06),
            scale=(1.0, 0.5, 1.35), mat=mat_black
        )
        patch.rotation_euler = (0, 0, math.radians(26 * side))
        parts["black"].append(patch)

    # 眼白 + 瞳孔
    for side in (-1, 1):
        eye = add_sphere(
            f"Eye{side}", 0.05, (0.215 * side, -0.565, 2.08), mat=mat_eye, segments=24, rings=16
        )
        parts["white"].append(eye)
        pupil = add_sphere(
            f"Pupil{side}", 0.028, (0.215 * side, -0.60, 2.082), mat=mat_pupil, segments=20, rings=14
        )
        parts["black"].append(pupil)

    # 鼻子
    nose = add_sphere("Nose", 0.07, (0, -0.575, 1.86), scale=(1.4, 0.85, 0.8), mat=mat_black)
    parts["black"].append(nose)

    # 前肢（垂在身体两侧，稍微外移避免被身体吞掉）
    for side in (-1, 1):
        arm = add_limb(
            f"Arm{side}", 0.17, 1.85, (0.88 * side, -0.06, 1.02),
            rotation=(0, math.radians(12 * side), 0), mat=mat_black
        )
        parts["black"].append(arm)

    # 后肢
    for side in (-1, 1):
        leg = add_limb(
            f"Leg{side}", 0.22, 1.5, (0.44 * side, -0.14, 0.30),
            rotation=(math.radians(-8), 0, 0), mat=mat_black
        )
        parts["black"].append(leg)

    # 爪垫
    for side in (-1, 1):
        pad = add_sphere(
            f"Pad{side}", 0.11, (0.44 * side, -0.32, 0.14), scale=(1.1, 0.6, 0.45), mat=mat_pink
        )
        parts["white"].append(pad)

    return parts


def add_fur(parts):
    """给白/黑部件加毛发粒子系统（只用于 Cycles 渲染，不导出 glb）。"""
    fur_mats = {}
    for key, color in (("white", (0.95, 0.94, 0.91)), ("black", (0.04, 0.04, 0.05))):
        mat = bpy.data.materials.new(f"Hair_{key}")
        mat.use_nodes = True
        nodes = mat.node_tree.nodes
        for node in list(nodes):
            nodes.remove(node)
        hair = nodes.new("ShaderNodeBsdfHairPrincipled")
        out = nodes.new("ShaderNodeOutputMaterial")
        mat.node_tree.links.new(hair.outputs[0], out.inputs[0])
        if "Color" in hair.inputs:
            hair.inputs["Color"].default_value = (*color, 1.0)
        fur_mats[key] = mat

    for key, objs in parts.items():
        for obj in objs:
            mod = obj.modifiers.new("Fur", "PARTICLE_SYSTEM")
            psys = mod.particle_system
            psys.settings = bpy.data.particles.new(f"Fur_{obj.name}")
            settings = psys.settings
            settings.type = "HAIR"
            settings.count = 2600
            settings.hair_length = 0.05 if key == "white" else 0.04
            settings.use_advanced_hair = True
            settings.root_radius = 0.008
            settings.tip_radius = 0.0015
            settings.use_hair_bspline = True
            settings.child_type = "INTERPOLATED"
            settings.rendered_child_count = 5
            settings.child_radius = 0.015
            settings.roughness_endpoint = 0.02
            settings.roughness_1 = 0.02
            obj.data.materials.append(fur_mats[key])


def setup_scene_for_render():
    scene = bpy.context.scene
    scene.render.engine = "CYCLES"
    scene.cycles.device = "CPU"
    scene.cycles.samples = 96
    scene.cycles.use_denoising = True
    scene.render.resolution_x = 800
    scene.render.resolution_y = 800
    # 用 Standard 色彩管理，避免 AgX 把黑色压成灰色
    try:
        scene.view_settings.view_transform = "Standard"
        scene.view_settings.look = "None"
    except Exception:
        pass

    world = bpy.data.worlds.new("World")
    world.use_nodes = True
    world.node_tree.nodes["Background"].inputs[0].default_value = (0.80, 0.87, 0.92, 1)
    world.node_tree.nodes["Background"].inputs[1].default_value = 0.55
    scene.world = world

    bpy.ops.mesh.primitive_plane_add(size=16, location=(0, 0, -0.02))
    ground = bpy.context.active_object
    ground.name = "Ground"
    ground.data.materials.append(make_material("Ground", (0.58, 0.62, 0.58), roughness=0.95))

    bpy.ops.object.camera_add(location=(0, -5.6, 1.75), rotation=(math.radians(85), 0, 0))
    cam = bpy.context.active_object
    cam.data.lens = 55
    scene.camera = cam

    bpy.ops.object.light_add(type="AREA", location=(2.8, -3.2, 4.2))
    key = bpy.context.active_object
    key.data.energy = 700
    key.data.size = 3.5
    key.rotation_euler = (math.radians(45), 0, math.radians(40))

    bpy.ops.object.light_add(type="AREA", location=(-3.2, -2.2, 2.4))
    fill = bpy.context.active_object
    fill.data.energy = 260
    fill.data.size = 4.5
    fill.rotation_euler = (math.radians(70), 0, math.radians(-55))

    bpy.ops.object.light_add(type="AREA", location=(0, 3.2, 3.2))
    rim = bpy.context.active_object
    rim.data.energy = 360
    rim.data.size = 2.5
    rim.rotation_euler = (math.radians(122), 0, 0)

    return cam, scene


def main():
    os.makedirs(OUT_DIR, exist_ok=True)
    reset_scene()
    parts = build_panda()

    # 1) 先导出 glb（没有毛发、相机、灯光）
    bpy.ops.object.select_all(action="SELECT")
    bpy.ops.export_scene.gltf(
        filepath=GLB_PATH,
        export_format="GLB",
        use_selection=False,
        export_apply=True,
        export_cameras=False,
        export_lights=False,
    )
    print(f"[OK] glb -> {GLB_PATH} ({os.path.getsize(GLB_PATH)} bytes)")

    # 2) 加毛发 + 布光，渲染两张
    add_fur(parts)
    cam, scene = setup_scene_for_render()

    scene.render.filepath = os.path.join(OUT_DIR, "render_front.png")
    bpy.ops.render.render(write_still=True)
    print(f"[OK] render -> {scene.render.filepath}")

    cam.location = (4.2, -3.9, 2.0)
    cam.rotation_euler = (math.radians(83), 0, math.radians(47))
    scene.render.filepath = os.path.join(OUT_DIR, "render_side.png")
    bpy.ops.render.render(write_still=True)
    print(f"[OK] render -> {scene.render.filepath}")

    bpy.ops.wm.save_as_mainfile(filepath=BLEND_PATH)
    print(f"[OK] blend -> {BLEND_PATH}")


main()
