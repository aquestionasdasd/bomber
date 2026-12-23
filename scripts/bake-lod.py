"""Blender background bake. Read editable scenes and tag detail triangles in
the matching packed export. Geometry used for bullets stays full resolution.
Run blender -b --factory-startup -t 4 --python-exit-code 1 -P scripts/bake-lod.py
"""
import bpy
import gzip
import json
import sys
import struct
from pathlib import Path
from collections import Counter
ROOT = Path(__file__).resolve().parents[1]


def components(scene):
    # Weld by exported coordinates, across object and tile boundaries. Never
    # split a connected ornament or simplify a load-bearing piece of it.
    parent = {}
    fixed = set()
    def root(i):
        while parent[i] != i:
            parent[i] = parent[parent[i]]
            i = parent[i]
        return i

    graph = bpy.context.evaluated_depsgraph_get()
    for src in scene.objects:
        if src.type not in ('MESH', 'FONT', 'CURVE') or src.hide_render:
            continue
        obj = src.evaluated_get(graph)
        mesh = obj.to_mesh()
        mesh.transform(obj.matrix_world)
        locked = src.get('bus_target') or any(w in src.name.lower() for w in (
            ' / slab', ' / envelope', 'stair', 'ladder', 'gate', 'wayfinding', 'road', 'pier'))
        pts = [(round(v.co.x*200), round(v.co.z*200), -round(v.co.y*200)) for v in mesh.vertices]
        for p in pts:
            parent.setdefault(p, p)
        if locked:
            fixed.update(pts)
        for edge in mesh.edges:
            a, b = (root(pts[i]) for i in edge.vertices)
            if a != b:
                parent[a] = b
        obj.to_mesh_clear()
    protected = {root(p) for p in fixed}
    bounds = {}
    for p in parent:
        k = root(p)
        if k in protected:
            continue
        box = bounds.setdefault(k, list(p)*2)
        for j in range(3):
            box[j] = min(box[j], p[j])
            box[j+3] = max(box[j+3], p[j])
    levels = {}
    for k, box in bounds.items():
        span = max(box[j+3]-box[j] for j in range(3))
        level = next((i+1 for i, limit in enumerate((8, 22, 48)) if span <= limit), 0)
        if level:
            # One distance cell for the whole connected piece, even across tiles.
            levels[k] = (level, *((box[i]+box[i+3])//2400 for i in range(3)))
    return {p: levels.get(root(p)) for p in parent}


def bake(name):
    bpy.ops.wm.open_mainfile(filepath=str(ROOT/'art'/'rebuild'/(name+'.blend')), load_ui=False, use_scripts=False)
    scene = bpy.context.scene
    assert scene['arena'] == name
    levels = components(scene)
    folder = ROOT/'public'/'architecture'
    raw = gzip.decompress((folder/(name+'.bin')).read_bytes())
    pos = 4
    result = {}
    zones = {}
    counts = Counter()
    for _ in range(struct.unpack_from('<I', raw)[0]):
        header, n = struct.unpack_from('<II', raw, pos)
        pos += 8
        key = pos
        tags = []
        for _ in range(header & 0x7fffff):
            tags.append(levels.get(struct.unpack_from('<hhh', raw, pos)))
            pos += 12
        runs = []
        for at in range(0, n, 3):
            a,b,c = struct.unpack_from('<III', raw, pos)
            pos += 12
            zone = tags[a] if tags[a] == tags[b] == tags[c] and not header >> 23 else None
            level = zone[0] if zone else 0
            counts[level] += 1
            if not level:
                continue
            index = zones.setdefault(zone, len(zones))
            if runs and runs[-1] == index and runs[-2] == at:
                runs[-2] += 3
            else:
                runs.extend((at, at+3, index))
        if runs:
            result[key] = runs
    assert pos == len(raw)
    h = 0
    for w, in struct.iter_unpack('<I', raw):
        h = (h*31+w) & 0xffffffff
    if h >= 2**31:
        h -= 2**32
    data = json.dumps({'key':f'1/{len(raw)//4}/{h}', 'parts':result,'zones':list(zones)},separators=(',',':')).encode()
    output = folder/(name+'.lod.bin')
    print(name, 'full', sum(counts.values()), 'removed at successive thresholds', dict(counts), flush=True)
    if '--check' in sys.argv:
        assert gzip.decompress(output.read_bytes()) == data
    else:
        output.write_bytes(gzip.compress(data, mtime=0))


for stage in ('womb','trc','hashimoto','hirakata'):
    bake(stage)
