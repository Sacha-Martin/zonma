"""
Logo ZonMa en relief, avec les mêmes dégradés que logo2D.svg.

Dans Blender : onglet Scripting > Open > ce fichier > Run Script (▶).
Ou sans interface :  blender -b -P logo-blender.py -- rendu.png

Recrée la scène à chaque lancement (le fichier ouvert est vidé).
"""
import bpy, math, os, sys

# ---------- Réglages ----------
SVG = r"C:\Users\marti\projet-app\design\figma\logo2D.svg"
LARGEUR = 4.0          # largeur du logo dans la scène (m)
EPAISSEUR = 0.10       # profondeur de l'extrusion
ARRONDI = 0.025        # rayon du biseau des bords (bords « silicone »)
RUGOSITE = 0.6         # 0 = brillant, 1 = mat
INCLINAISON = (8, 0, -14)   # rotation du logo en degrés (X, Y, Z) ; (0,0,0) = de face
FOND = "#F2EAED"       # couleur de la lumière ambiante (matière de l'interface)

# Dégradés copiés du SVG (coordonnées SVG, y vers le bas)
DEGRADE_MA = dict(p1=(454, -10.5), p2=(849, -10.5),
                  stops=[(0.0, "#D9567E"), (1.0, "#F6B8CA")])
DEGRADE_ZON = dict(p1=(-8.0, -195.0), p2=(350.094, 263.05),
                   stops=[(0.0, "#131112"), (0.5, "#262124"), (1.0, "#100E0F")])


def lineaire(hexa):
    """Couleur sRGB (#RRGGBB) vers RGBA linéaire, comme l'attend Blender."""
    h = hexa.lstrip("#")
    c = [int(h[i:i + 2], 16) / 255 for i in (0, 2, 4)]
    return [x / 12.92 if x <= 0.04045 else ((x + 0.055) / 1.055) ** 2.4 for x in c] + [1.0]


def materiau(nom, degrade, bbox):
    """Dégradé linéaire SVG reproduit dans l'espace de texture « Generated » de l'objet.
    bbox = (xmin, xmax, ymin, ymax) du tracé en coordonnées SVG."""
    (x1, y1), (x2, y2) = degrade["p1"], degrade["p2"]
    xmin, xmax, ymin, ymax = bbox
    dx, dy = x2 - x1, y2 - y1
    L2 = dx * dx + dy * dy
    # Generated : gx = (x - xmin)/w ; gy = (ymax - y)/h  (Blender a l'axe Y vers le haut)
    w, h = xmax - xmin, ymax - ymin
    # t = ((x-x1)dx + (y-y1)dy)/L2, exprimé en fonction de gx, gy
    a = w * dx / L2
    b = -h * dy / L2
    c = ((xmin - x1) * dx + (ymax - y1) * dy) / L2

    m = bpy.data.materials.new(nom)
    m.use_nodes = True
    nt = m.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = RUGOSITE
    bsdf.inputs["Specular IOR Level"].default_value = 0.2   # moins de voile blanc : couleurs plus franches
    tc = nt.nodes.new("ShaderNodeTexCoord")
    dot = nt.nodes.new("ShaderNodeVectorMath"); dot.operation = "DOT_PRODUCT"
    dot.inputs[1].default_value = (a, b, 0.0)
    add = nt.nodes.new("ShaderNodeMath"); add.operation = "ADD"
    add.inputs[1].default_value = c
    ramp = nt.nodes.new("ShaderNodeValToRGB")
    els = ramp.color_ramp.elements
    for i, (pos, col) in enumerate(degrade["stops"]):
        e = els[i] if i < len(els) else els.new(pos)
        e.position = pos
        e.color = lineaire(col)
    nt.links.new(tc.outputs["Generated"], dot.inputs[0])
    nt.links.new(dot.outputs["Value"], add.inputs[0])
    nt.links.new(add.outputs["Value"], ramp.inputs["Fac"])
    nt.links.new(ramp.outputs["Color"], bsdf.inputs["Base Color"])
    for i, n in enumerate((tc, dot, add, ramp)):
        n.location = (-1100 + i * 250, 300)
    return m


# ---------- Scène vide ----------
bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# ---------- Import du SVG ----------
bpy.ops.import_curve.svg(filepath=SVG)
courbes = [o for o in scene.objects if o.type == "CURVE"]

# Échelle commune : le logo fait LARGEUR de large
for o in courbes:
    o.select_set(True)
bpy.context.view_layer.objects.active = courbes[0]
def bornes(objs):
    xs, ys = [], []
    for o in objs:
        for s in o.data.splines:
            for p in s.bezier_points:
                v = o.matrix_world @ p.co
                xs.append(v.x); ys.append(v.y)
    return min(xs), max(xs), min(ys), max(ys)
x0, x1, y0, y1 = bornes(courbes)
k = LARGEUR / (x1 - x0)
for o in courbes:                     # mise à l'échelle des points eux-mêmes (pas de l'objet)
    for sp in o.data.splines:
        for pt in sp.bezier_points:
            pt.co *= k; pt.handle_left *= k; pt.handle_right *= k

# Centrer le logo sur l'origine, sous un parent qui porte l'inclinaison
x0, x1, y0, y1 = bornes(courbes)
pivot = bpy.data.objects.new("Logo", None)
scene.collection.objects.link(pivot)
for o in courbes:
    o.location.x -= (x0 + x1) / 2
    o.location.y -= (y0 + y1) / 2
    o.parent = pivot

# ---------- Relief et matières ----------
for o in courbes:
    d = o.data
    d.dimensions = "2D"
    d.fill_mode = "BOTH"
    d.extrude = EPAISSEUR / 2
    d.bevel_mode = "ROUND"
    d.bevel_depth = ARRONDI
    d.bevel_resolution = 6
    d.resolution_u = 24
    d.use_auto_texspace = True
    d.materials.clear()

# Le tracé le plus à droite est « ma », l'autre « zon ».
# Bornes SVG des deux tracés (lues dans logo2D.svg)
BBOX_MA = (466.9, 835.059, 0.0, 150.0)
BBOX_ZON = (-0.2, 450.803, 0.0, 150.0)
droite = max(courbes, key=lambda o: sum((o.matrix_world @ p.co).x for s in o.data.splines for p in s.bezier_points)
             / max(1, sum(len(s.bezier_points) for s in o.data.splines)))
for o in courbes:
    if o is droite:
        o.name = "ma"; o.data.materials.append(materiau("Rose (ma)", DEGRADE_MA, BBOX_MA))
    else:
        o.name = "zon"; o.data.materials.append(materiau("Noir (zon)", DEGRADE_ZON, BBOX_ZON))

# Debout face à la caméra, puis inclinaison
pivot.rotation_euler = (math.radians(90 + INCLINAISON[0]), math.radians(INCLINAISON[1]), math.radians(INCLINAISON[2]))

# ---------- Lumière : douce, venant d'en haut à gauche (comme l'interface) ----------
def lampe(nom, loc, energie, taille, couleur=(1, 1, 1)):
    l = bpy.data.lights.new(nom, "AREA"); l.energy = energie; l.size = taille; l.color = couleur
    o = bpy.data.objects.new(nom, l); scene.collection.objects.link(o)
    o.location = loc
    cible = o.constraints.new("TRACK_TO"); cible.target = pivot
    return o
lampe("Principale", (-4, -5, 4), 650, 5)
lampe("Reflet", (4, -4, -2), 60, 6)

monde = bpy.data.worlds.new("Monde"); scene.world = monde
monde.use_nodes = True
fond = monde.node_tree.nodes["Background"]
fond.inputs["Color"].default_value = lineaire(FOND)
fond.inputs["Strength"].default_value = 0.3

# ---------- Caméra ----------
cam = bpy.data.objects.new("Camera", bpy.data.cameras.new("Camera"))
scene.collection.objects.link(cam); scene.camera = cam
cam.location = (0, -12, 0); cam.rotation_euler = (math.radians(90), 0, 0)
cam.data.lens = 85
cam.data.type = "ORTHO"; cam.data.ortho_scale = LARGEUR * 1.15

# ---------- Rendu ----------
scene.render.engine = "CYCLES"
scene.cycles.samples = 128
scene.cycles.use_denoising = True
try:
    prefs = bpy.context.preferences.addons["cycles"].preferences
    for t in ("OPTIX", "CUDA"):
        try:
            prefs.compute_device_type = t; prefs.get_devices()
            if any(d.type == t for d in prefs.devices):
                for d in prefs.devices: d.use = d.type == t
                scene.cycles.device = "GPU"; break
        except TypeError:
            pass
except Exception as e:
    print("GPU indisponible, rendu sur le processeur :", e)
scene.render.film_transparent = True
scene.render.resolution_x, scene.render.resolution_y = 2400, 800
scene.render.image_settings.file_format = "PNG"
scene.render.image_settings.color_mode = "RGBA"
scene.view_settings.view_transform = "Standard"   # couleurs fidèles au SVG (pas de filmique)

# Rendu automatique seulement en ligne de commande : blender -b -P logo-blender.py -- sortie.png
if "--" in sys.argv:
    sortie = sys.argv[sys.argv.index("--") + 1]
    scene.render.filepath = os.path.abspath(sortie)
    bpy.ops.render.render(write_still=True)
    print("Rendu écrit :", scene.render.filepath)
