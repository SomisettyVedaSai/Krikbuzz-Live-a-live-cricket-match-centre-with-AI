"""Builds frontend/public/models/cricketer.glb from MakeHuman's CC0 base mesh.

Inputs (all CC0 1.0, https://github.com/makehumancommunity/makehuman):
  base.obj, default.mhskel, default_weights.mhw, and the *-male-young targets.
Usage:
  python tools/build_player_mesh.py <dir-with-makehuman-files> frontend/public/models/cricketer.glb

The result is a GENERIC athlete. The three regional face targets are averaged on
purpose so the figure does not resemble any real person.
Needs: numpy scipy fast_simplification pygltflib
"""
import json
import struct
import sys
from pathlib import Path

import fast_simplification
import numpy as np
from scipy.spatial import cKDTree

SRC, OUT = Path(sys.argv[1]), Path(sys.argv[2])
HEIGHT_M = 1.82

# ---------- read mesh ----------
verts, faces, group = [], [], None
for line in open(SRC / "base.obj"):
    if line.startswith("v "):
        verts.append([float(x) for x in line.split()[1:4]])
    elif line.startswith("g "):
        group = line.split()[1]
    elif line.startswith("f ") and group == "body":
        ids = [int(p.split("/")[0]) - 1 for p in line.split()[1:]]
        for k in range(1, len(ids) - 1):
            faces.append([ids[0], ids[k], ids[k + 1]])
V = np.array(verts)
F = np.array(faces)


def apply_target(name, weight):
    for line in open(SRC / f"{name}.target"):
        if line.startswith("#") or not line.strip():
            continue
        i, x, y, z = line.split()
        V[int(i)] += weight * np.array([float(x), float(y), float(z)])


for race in ("caucasian", "african", "asian"):
    apply_target(f"{race}-male-young", 1 / 3)
apply_target("universal-male-young-averagemuscle-averageweight", 0.55)
apply_target("universal-male-young-maxmuscle-averageweight", 0.45)

# ---------- reduced skeleton ----------
skel = json.load(open(SRC / "default.mhskel"))
weights = json.load(open(SRC / "default_weights.mhw"))["weights"]
KEEP = {
    "root": "pelvis", "spine04": "spine", "spine02": "chest", "neck01": "neck", "head": "head",
    "shoulder01.L": "clavL", "upperarm01.L": "armL", "lowerarm01.L": "foreL", "wrist.L": "handL",
    "shoulder01.R": "clavR", "upperarm01.R": "armR", "lowerarm01.R": "foreR", "wrist.R": "handR",
    "upperleg01.L": "thighL", "lowerleg01.L": "shinL", "foot.L": "footL",
    "upperleg01.R": "thighR", "lowerleg01.R": "shinR", "foot.R": "footR",
}
PARENT = {
    "pelvis": None, "spine": "pelvis", "chest": "spine", "neck": "chest", "head": "neck",
    "clavL": "chest", "armL": "clavL", "foreL": "armL", "handL": "foreL",
    "clavR": "chest", "armR": "clavR", "foreR": "armR", "handR": "foreR",
    "thighL": "pelvis", "shinL": "thighL", "footL": "shinL",
    "thighR": "pelvis", "shinR": "thighR", "footR": "shinR",
}
NAMES = list(PARENT)
IDX = {n: i for i, n in enumerate(NAMES)}


def owner(bone):
    while bone not in KEEP:
        bone = skel["bones"][bone]["parent"]
        if bone is None:
            return "pelvis"
    return KEEP[bone]


def joint_pos(name):
    return V[skel["joints"][name]].mean(axis=0)


heads = {}
for mh, short in KEEP.items():
    heads[short] = joint_pos(skel["bones"][mh]["head"])
W = np.zeros((len(V), len(NAMES)))
for bone, pairs in weights.items():
    col = IDX[owner(bone)]
    for vi, w in pairs:
        W[int(vi), col] += w
W /= np.maximum(W.sum(axis=1, keepdims=True), 1e-9)

# ---------- close the hands a little: open, spread fingers look wrong around a bat or a ball ----------
def curl_fingers(side, degrees):
    J = lambda bone: joint_pos(skel["bones"][bone]["head"])
    wrist = J(f"wrist.{side}")
    palm = np.cross(J(f"finger2-1.{side}") - wrist, J(f"finger5-1.{side}") - wrist)
    palm *= (1 if side == "R" else -1) / np.linalg.norm(palm)
    for finger in range(1, 6):
        for joint in range(1, 4):
            bone = f"finger{finger}-{joint}.{side}"
            pivot, tip = J(bone), joint_pos(skel["bones"][bone]["tail"])
            axis = np.cross(tip - pivot, palm); axis /= np.linalg.norm(axis)
            a = np.radians(degrees * (0.45 if finger == 1 else 1.0) * (0.75 if joint == 1 else 1.0))
            K = np.array([[0, -axis[2], axis[1]], [axis[2], 0, -axis[0]], [-axis[1], axis[0], 0]])
            R = np.eye(3) + np.sin(a) * K + (1 - np.cos(a)) * K @ K
            w = np.zeros(len(V))
            for later in range(joint, 4):
                for vi, x in weights.get(f"finger{finger}-{later}.{side}", []):
                    w[int(vi)] += x
            for jn in [skel["bones"][f"finger{finger}-{l}.{side}"][end] for l in range(joint, 4) for end in ("head", "tail")]:
                w[skel["joints"][jn]] = 1  # move the joint markers too, so the next joint pivots correctly
            for jn in {skel["bones"][bone]["head"]}:
                w[skel["joints"][jn]] = 0
            V[:] = V + np.clip(w, 0, 1)[:, None] * ((V - pivot) @ R.T + pivot - V)


for side in "LR":
    curl_fingers(side, 34)

# ---------- metres, feet on the ground, facing +Z ----------
used = np.unique(F)
lo, hi = V[used].min(axis=0), V[used].max(axis=0)
scale = HEIGHT_M / (hi[1] - lo[1])
offset = np.array([0, lo[1], heads["pelvis"][2]])
V = (V - offset) * scale
heads = {k: (p - offset) * scale for k, p in heads.items()}
crown = V[used][:, 1].max()

remap = -np.ones(len(V), int)
remap[used] = np.arange(len(used))
V, W, F = V[used], W[used], remap[F]


def vertex_normals(v, f):
    n = np.zeros_like(v)
    fn = np.cross(v[f[:, 1]] - v[f[:, 0]], v[f[:, 2]] - v[f[:, 0]])
    for k in range(3):
        np.add.at(n, f[:, k], fn)
    return n / np.maximum(np.linalg.norm(n, axis=1, keepdims=True), 1e-12)


# drop inner geometry (mouth cavity, eye sockets sit inside the head)
N = vertex_normals(V, F)

adj = [set() for _ in range(len(V))]
for a, b, c in F:
    adj[a] |= {b, c}; adj[b] |= {a, c}; adj[c] |= {a, b}


def smooth(field, rounds):
    out = field.copy()
    for _ in range(rounds):
        out = np.array([out[list(s)].mean(axis=0) if s else out[i] for i, s in enumerate(adj)])
    return out


bone_y = {n: heads[n][1] for n in NAMES}
w = lambda *names: W[:, [IDX[n] for n in names]].sum(axis=1)

waist_y = bone_y["pelvis"] + 0.055
arm_w = w("armL", "armR"); fore_w = w("foreL", "foreR"); hand_w = w("handL", "handR")
leg_w = w("thighL", "thighR", "shinL", "shinR"); foot_w = w("footL", "footR")
arm_all = arm_w + fore_w + hand_w

# distance down the upper arm, 0 at the shoulder and 1 at the elbow
arm_t = np.zeros(len(V))
for s in "LR":
    a, b = heads["arm" + s], heads["fore" + s]
    t = ((V - a) @ (b - a)) / ((b - a) @ (b - a))
    side = V[:, 0] > 0 if s == "L" else V[:, 0] <= 0
    arm_t[side] = t[side]

shirt = ((arm_all < 0.5) & (V[:, 1] > waist_y - 0.17) & (V[:, 1] < bone_y["neck"] + 0.004) & (leg_w < 0.8)) | (
    (arm_all >= 0.5) & (arm_t < 0.72) & (hand_w < 0.1) & (fore_w < 0.6))
trouser = (V[:, 1] < waist_y + 0.05) & (V[:, 1] > bone_y["footL"] - 0.012) & (arm_all < 0.3)
near_neck = np.hypot(V[:, 0] - heads["neck"][0], V[:, 2] - heads["neck"][2] + 0.01) < 0.078
head_zone = (V[:, 1] > bone_y["neck"] + 0.03) | ((V[:, 1] > bone_y["neck"] - 0.05) & near_neck)

rng = np.random.default_rng(7)
SN = smooth(N, 6)
SN /= np.maximum(np.linalg.norm(SN, axis=1, keepdims=True), 1e-9)


def folds(p, freq, seed):
    r = np.random.default_rng(seed)
    out = np.zeros(len(p))
    for _ in range(6):
        k = r.normal(size=3); k /= np.linalg.norm(k)
        out += np.sin(p @ k * freq * r.uniform(0.7, 1.5) + r.uniform(0, 6.28))
    return out / 6


def region_faces(mask, how="all"):
    m = mask[F]
    return F[m.all(axis=1)] if how == "all" else F[m.any(axis=1)]


def smooth_positions(p, rounds):
    """Laplacian smoothing: turns body relief into cloth."""
    return smooth(p, rounds)


parts = {}

# Shirt: smoothed torso pushed out, looser toward the hem and the sleeve ends
# Heavy smoothing drops body relief; the average shrinkage it causes is added back, also smoothed.
base = smooth_positions(V, 70)
shrink = np.minimum(smooth(np.maximum(((V - base) * SN).sum(axis=1), 0)[:, None], 45)[:, 0], 0.006)
loose = 0.020 + 0.022 * np.clip((bone_y["chest"] - V[:, 1]) / 0.35, 0, 1) + 0.030 * np.clip(arm_t, 0, 1) * (arm_all > 0.3)
collar = np.clip((V[:, 1] - (bone_y["neck"] - 0.09)) / 0.07, 0, 1)
P = base + SN * (shrink + loose * (1 - 0.55 * collar) + 0.0085 * folds(V, 40, 1))[:, None]
parts["shirt"] = (P, region_faces(shirt), 1500)

# Trousers: loose straight cut
base = smooth_positions(V, 12)
drop = np.clip((bone_y["thighL"] - V[:, 1]) / 0.9, 0, 1)
P = base + SN * (0.018 + 0.036 * drop ** 0.7 + 0.009 * folds(V * [1, 0.7, 1], 36, 2))[:, None]
parts["trousers"] = (P, region_faces(trouser), 1300)

# Skin: head + neck + the arms below the sleeve
skin = (head_zone & (arm_all < 0.4)) | ((arm_all >= 0.4) & (arm_t > 0.52))
parts["skin"] = (V, region_faces(skin, "any"), 2400)


def simplify(v, f, target):
    ids = np.unique(f)
    m = -np.ones(len(v), int); m[ids] = np.arange(len(ids))
    v, f = v[ids].astype(np.float32), m[f].astype(np.int64)
    if len(f) > target:
        v, f = fast_simplification.simplify(v, f, target_count=target, agg=2)
    return v, f


# ---------- GLB writer ----------
from pygltflib import (GLTF2, Accessor, Asset, Attributes, Buffer, BufferView, Material, Mesh, Node,
                       PbrMetallicRoughness, Primitive, Scene, Skin)

blob = bytearray(); views = []; accessors = []


def add(arr, comp, typ, target=None, minmax=False):
    while len(blob) % 4:
        blob.append(0)
    views.append(BufferView(buffer=0, byteOffset=len(blob), byteLength=arr.nbytes, target=target))
    blob.extend(arr.tobytes())
    acc = Accessor(bufferView=len(views) - 1, componentType=comp, count=len(arr), type=typ)
    if minmax:
        acc.min, acc.max = arr.min(axis=0).tolist(), arr.max(axis=0).tolist()
    accessors.append(acc)
    return len(accessors) - 1


COL = {"shirt": [0.12, 0.3, 0.62, 1], "trousers": [0.12, 0.3, 0.62, 1], "skin": [0.62, 0.42, 0.3, 1]}
prims, materials, stats = [], [], {}
tree = cKDTree(V)
hair_line = bone_y["head"] + 0.062
for name, (P, f, target) in parts.items():
    v2, f2 = simplify(P, f, target)
    n2 = vertex_normals(v2.astype(float), f2)
    d, near = tree.query(v2, k=4)
    k = 1 / np.maximum(d, 1e-4); k /= k.sum(axis=1, keepdims=True)
    w2 = (W[near] * k[:, :, None]).sum(axis=1)
    top = np.argsort(-w2, axis=1)[:, :4]
    tw = np.take_along_axis(w2, top, axis=1); tw /= tw.sum(axis=1, keepdims=True)
    attrs = Attributes(
        POSITION=add(v2.astype(np.float32), 5126, "VEC3", 34962, True),
        NORMAL=add(n2.astype(np.float32), 5126, "VEC3", 34962),
        JOINTS_0=add(top.astype(np.uint8), 5121, "VEC4", 34962),
        WEIGHTS_0=add(tw.astype(np.float32), 5126, "VEC4", 34962),
    )
    materials.append(Material(name=name, pbrMetallicRoughness=PbrMetallicRoughness(baseColorFactor=COL[name], metallicFactor=0, roughnessFactor=0.85)))
    prims.append(Primitive(attributes=attrs, indices=add(f2.astype(np.uint16).reshape(-1), 5123, "SCALAR", 34963), material=len(materials) - 1))
    stats[name] = (len(v2), len(f2))

nodes = []
for n in NAMES:
    p = PARENT[n]
    t = heads[n] - (heads[p] if p else 0)
    nodes.append(Node(name=n, translation=[float(x) for x in t], children=[]))
for n in NAMES:
    if PARENT[n]:
        nodes[IDX[PARENT[n]]].children.append(IDX[n])
ibm = np.tile(np.eye(4, dtype=np.float32), (len(NAMES), 1, 1))
for n in NAMES:
    ibm[IDX[n], 3, :3] = -heads[n]  # column-major translation
skin_acc = add(ibm.astype(np.float32).reshape(-1, 16), 5126, "MAT4")
nodes.append(Node(name="cricketer", mesh=0, skin=0))
gltf = GLTF2(
    asset=Asset(version="2.0", generator="krikbuzz tools/build_player_mesh.py", copyright="Derived from MakeHuman base mesh, CC0 1.0"),
    scene=0, scenes=[Scene(nodes=[0, len(nodes) - 1])], nodes=nodes,
    meshes=[Mesh(name="cricketer", primitives=prims)], materials=materials,
    skins=[Skin(inverseBindMatrices=skin_acc, joints=list(range(len(NAMES))), skeleton=0)],
    accessors=accessors, bufferViews=views, buffers=[Buffer(byteLength=len(blob))],
)
gltf.set_binary_blob(bytes(blob))
OUT.parent.mkdir(parents=True, exist_ok=True)
gltf.save_binary(str(OUT))
print(stats, "crown", round(float(crown), 3), "bytes", OUT.stat().st_size)
