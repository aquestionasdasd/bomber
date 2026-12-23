"""Compact quantized REBUILD tiles without moving their silhouettes or smoothing hard edges.

Run once during Blender export. Packed vertex IDs include normals and AO. Collapse a
flat fan only onto an existing vertex, retaining the original boundary and
winding. Do not combine different floor tiles or independently destructible props.
"""
from pathlib import Path
from struct import Struct, pack, unpack_from
from collections import Counter
import argparse
import gzip

VERTEX = Struct('<hhhbbbBBB')


def cross(a, b, c):
    x, y, z = b[0]-a[0], b[1]-a[1], b[2]-a[2]
    u, v, w = c[0]-a[0], c[1]-a[1], c[2]-a[2]
    return y*w-z*v, z*u-x*w, x*v-y*u


def boundary(faces):
    """Cancel opposite directed edges, retaining split vertices at every seam."""
    edges = Counter()
    for tri in faces:
        if tri is None:
            continue
        a,b,c = tri
        for u,v in ((a,b),(b,c),(c,a)):
            if u<v:
                edges[u,v]+=1
            else:
                edges[v,u]-=1
    return {edge:n for edge,n in edges.items() if n}


def compact(vertices, indices):
    points = [VERTEX.unpack(v) for v in vertices]
    faces = []
    incident = [set() for _ in vertices]
    # Track the original colour range of each replaced patch. Successive
    # collapses may never turn a gradual baked-light gradient into one face.
    shades = {}
    for t in indices:
        # Distinct collinear positions can cover a subpixel seam after
        # projection and rasterizer rounding. Only coincident positions
        # project identically. Preserve winding and face multiplicity.
        if len({points[i][:3] for i in t})<3:
            continue
        for i in t:
            incident[i].add(len(faces))
        faces.append(t)

    original_boundary = boundary(faces)

    def reduce_fan(i):
        shared = incident[i]
        if len(shared)<3:
            return False
        center = points[i]
        # Only remove interior vertices. Even collinear boundary segments
        # can round differently from the adjacent tile during rasterization.
        ring = {}
        prev = set()
        for f in shared:
            tri = faces[f]
            k = tri.index(i)
            a,b = tri[k-2],tri[k-1]
            if a in ring or b in prev:
                return False
            ring[a]=(b,f)
            prev.add(b)
        if ring.keys()!=prev:
            return False
        start = min(ring)
        order = []
        at=start
        for _ in ring:
            if at not in ring or at in order:
                return False
            order.append(at)
            at=ring[at][0]
        if at!=start:
            return False
        # An axis-aligned plane has exactly the same depth after decoding
        # to float32. Keep slopes and creases. Limit the linear interpolation
        # error to two levels of the original 8-bit baked channel.
        axis = max(range(3),key=lambda k: abs(center[3+k]))
        for j in order:
            p=points[j]
            if p[axis]!=center[axis] or p[3:6]!=center[3:6]:
                return False
        colors=[points[j][6:] for j in [i,*order]]
        for f in shared:
            if f in shades:
                colors.extend(shades[f])
        low,high=tuple(map(min,zip(*colors))),tuple(map(max,zip(*colors)))
        if any(hi-lo>2 for lo,hi in zip(low,high)):
            return False
        orient = cross(center,points[start],points[ring[start][0]])[axis]
        for a,(b,f) in ring.items():
            if cross(center,points[a],points[b])[axis]*orient<=0:
                return False
        for target in order:
            if not all(cross(points[target],points[a],points[b])[axis]*orient>0
                       for a,(b,f) in ring.items() if target!=a and target!=b):
                continue
            for a,(b,f) in ring.items():
                if target==a or target==b:
                    faces[f]=None
                    incident[a].remove(f)
                    incident[b].remove(f)
                else:
                    faces[f]=(target,a,b)
                    incident[target].add(f)
                    shades[f]=(low,high)
            shared.clear()
            return True
        return False

    # Repeat to a fixed point. Unchanged indices retain the exporter order.
    while sum(reduce_fan(i) for i in range(len(points)) if len(incident[i])>=3):
        pass
    if boundary(faces)!=original_boundary:
        raise ValueError('Architecture simplification changed a tile boundary')
    remap={}
    for i,uses in enumerate(incident):
        if uses:
            remap[i]=len(remap)
    return [vertices[i] for i in remap],[tuple(remap[i] for i in t) for t in faces if t]


def optimize(raw):
    count=unpack_from('<I',raw)[0]
    out=bytearray(raw[:4])
    offset=4
    before=after=0
    for _ in range(count):
        h,n=unpack_from('<II',raw,offset)
        target=h>>23
        v=h&0x7fffff
        offset+=8
        points=[raw[pos:pos+12] for pos in range(offset,offset+12*v,12)]
        offset+=12*v
        triangles=list(Struct('<III').iter_unpack(raw[offset:offset+n*4]))
        offset+=n*4
        before+=len(triangles)
        new,faces=compact(points,triangles)
        if not faces:
            new,faces=points,triangles
        after+=len(faces)
        out.extend(pack('<II',(target<<23)|len(new),len(faces)*3))
        out.extend(b''.join(new))
        out.extend(pack('<%dI'%(len(faces)*3),*(i for t in faces for i in t)))
    assert offset==len(raw)
    return out,before,after


if __name__=='__main__':
    parser=argparse.ArgumentParser(description=__doc__)
    parser.add_argument('source',type=Path,help='directory of original, unoptimized exports')
    parser.add_argument('--output',type=Path,help='separate output directory (default: dry run)')
    args=parser.parse_args()
    if args.output:
        if args.source.resolve()==args.output.resolve():
            parser.error('keep original exports separate')
        args.output.mkdir(parents=True,exist_ok=True)
    for path in sorted(args.source.glob('*.bin')):
        if path.name.count('.')>1:  # ancillary route, PVS and LOD bakes
            continue
        raw=gzip.decompress(path.read_bytes())
        data,before,after=optimize(raw)
        print(path.stem, before, after, f'{100*(1-after/before):.2f}%',len(raw),len(data),flush=True)
        if args.output:
            (args.output/path.name).write_bytes(gzip.compress(data,compresslevel=5,mtime=0))
