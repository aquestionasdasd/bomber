# Run inside Blender 4.2. See art/README.md
import bpy,json,sys,math,struct,base64,hashlib
from pathlib import Path
from mathutils import Vector
from math import pi,sin,cos
root=Path(__file__).resolve().parents[1]
args=sys.argv[sys.argv.index('--')+1:]
def xyz(x,y,z):return (x,-z,y)
def linear(v):return v/12.92 if v<=.04045 else ((v+.055)/1.055)**2.4
def material(hexcode):
    m=bpy.data.materials.get(hexcode)
    if m:return m
    m=bpy.data.materials.new(hexcode)
    m.diffuse_color=(*[linear(int(hexcode[i:i+2],16)/255) for i in (0,2,4)],1)
    m['glow']=hexcode.endswith('+')
    return m
def zone(name,owner=''):
    global layer
    layer=bpy.data.collections.new(name)
    layer['owner']=owner
    bpy.context.scene.collection.children.link(layer)
def obj(name,data,loc=(0,0,0),colour=None):
    o=bpy.data.objects.new(name,data)
    layer.objects.link(o)
    o.location=xyz(*loc)
    if colour:data.materials.append(material(colour))
    return o
def mesh(name,vertices,faces,c):
    data=bpy.data.meshes.new(name)
    data.from_pydata([xyz(*v) for v in vertices],[],faces)
    return obj(name,data,colour=c)
def strip(pts,r,c,closed=False):
    path=bpy.data.curves.new('Bent light','CURVE')
    path.dimensions='3D'
    path.bevel_depth=r
    path.bevel_resolution=0
    path.use_fill_caps=True
    spline=path.splines.new('POLY')
    spline.points.add(len(pts)-1)
    for p,q in zip(spline.points,pts):p.co=(*xyz(*q),1)
    spline.use_cyclic_u=closed
    return obj('Bent light',path,colour=c)
def label(text,x,y,z,size,c):
    font=bpy.data.curves.new(text,'FONT')
    font.body=text
    font.size=size
    font.align_x='CENTER'
    font.align_y='CENTER'
    font.resolution_u=3
    font.space_character=1.17
    o=obj('Wayfinding '+text,font,(x,y,z),c)
    o.rotation_euler.x=pi/2
    return o
def light(x,y,z,w,d,watts,c):
    data=bpy.data.lights.new('Soft box','AREA')
    data.shape='RECTANGLE'
    data.size=w
    data.size_y=d
    data.energy=watts
    data.color=material(c).diffuse_color[:3]
    obj('Key',data,(x,y,z))
def pod(code,x,y,z,w,d,h,c,edge,angle=0,roundness=.8):
    # Loft a family of rounded outlines. Materials follow the continuous
    # perimeter. The longest unbroken profile supplies the gameplay footprint.
    r=min(w,d)*.5*roundness
    profile=[]
    for i,(u,v) in enumerate([(1,1),(-1,1),(-1,-1),(1,-1)]):
        for j in range(5):
            a=pi/2*(i+j/4)
            profile.append((u*(w/2-r)+r*cos(a),v*(d/2-r)+r*sin(a)))
    n=len(profile)
    dark='20243b' if y else '263950'
    rings=[(0,.07,dark),(.08,0,dark),(.16,0,edge),(.19,0,c),(.35*h,0,dark),(.66*h,0,c),
        (h-.24,0,dark),(h-.14,0,edge),(h-.095,0,c),(h-.042,.014,c),(h,.068,dark)]
    pts=[(u*(1-s/w),t,v*(1-s/d)) for t,s,_ in rings for u,v in profile]
    sides=[(i*n+j,(i+1)*n+j,(i+1)*n+(j+1)%n,i*n+(j+1)%n) for i in range(len(rings)-1) for j in range(n)]
    o=mesh(code,pts,sides+[tuple(range(n)),tuple(reversed(range(len(pts)-n,len(pts))))],None)
    o['perimeter']=n
    for t,s,col in rings:o.data.materials.append(material(col))
    for i,f in enumerate(o.data.polygons):f.material_index=i//n
    o.location=xyz(x,y,z)
    o.rotation_euler.z=math.radians(angle)
    size=min(h*.265,max(.12,(w-2*r+.15)/(len(code)*.91)))
    if size>.125:label(code,0,h*.51,d/2+.005,size,'fff5de+').parent=o
    for j in range(11):
        u=(j-5)*.064*w
        if abs(u)>w/2-r:continue
        strip([(u,.51*h,-d/2-.004),(u,(.51+.11*sin(j*1.4))*h+.034,-d/2-.004)],.011,edge).parent=o
def vault(x,y,z,w,d,arch,c,edge,fold=0):
    # Curved double skin with flared soffit, spines and recessed lights.
    def at(i,j,offset=0):
        u=i/12-1
        return (x+u*w*.5,y+arch*(1-u*u)+fold*sin(j*pi/4+u*2)+offset,z+d*(j/12-.5))
    p=[at(i,j,s) for s in [0,.14] for i in range(25) for j in range(13)]
    fs=[]
    for i in range(24):
        for j in range(12):
            a=i*13+j
            fs+=[(a,a+13,a+14,a+1),(a+325,a+326,a+339,a+338)]
    rim=[13*i for i in range(25)]+list(range(313,325))+[13*i+12 for i in reversed(range(24))]+list(range(11,0,-1))
    for a,b in zip(rim,rim[1:]+rim[:1]):fs.append((b,a,a+325,b+325))
    mesh('Wave shell',p,fs,c)
    for j in [0,2,4,6,8,10,12]:
        strip([at(i,j,-.04) for i in range(25)],.04,edge)
    for i in range(0,25,3):strip([at(i,j,-.06) for j in range(13)],.068,'3c4359')
def womb():
    zone('01 • Sidechain')
    pod('W / 01',-2.04,0,.5,2.7,1.38,1.55,'614456','ffb581+',-24)
    pod('W',2.98,0,-1.1,1.8,1.52,2.28,'365169','6af8ff+',22)
    vault(0,2.85,.12,10,5,.25,'422d44','ffbb79+',.18)
    for x in [-4.3,0,4.3]:light(x,2.66,0,.48,3,68,'ffbd98')
    zone('02 • Resonator')
    pod('A',-3,3.6,-1.18,2.1,2.04,2.43,'514072','ffaf86+',-26,.92)
    pod('A / R',3.65,3.6,2,2.54,1.52,1.26,'35385d','71f0ff+',21)
    for i in range(5):
        r=3+i*.63
        pts=[]
        for j in range(72):
            a=pi*j/36
            pts.append((r*cos(a),11+i*.56+.55*sin(2*a+i*.74),-.45+r*.85*sin(a)))
        strip(pts,.052,['73eaff+','fb98c3+','ffbd86+','bb98ff+','63caff+'][i],True)
        if i==4:
            for x,y,z in pts[::6]:strip([(x,y,z),(x,14.15,z)],.018,'383354')
    # Folded sound reflectors along the two upper atrium walls. Leave the
    # balcony firing slot and the floor perimeter clear.
    for side in [-1,1]:
        for j in range(19):
            z=-6.75+j*.76
            lo=10.86+.45*sin(j*.48)
            x=side*6.94
            p=[(x,lo,z),(x,13.96,z),(x-side*1.14,lo+.28,z+.36),(x-side*.4,13.96,z+.36),(x,lo+.4,z+.72),(x,13.96,z+.72)]
            mesh('Reflector',p,[(0,1,3,2),(2,3,5,4)],'51406c' if j%2 else '283362')
            strip([p[2],p[3]],.022,'bf8dff+' if side>0 else '78c8ff+')
    light(-3.9,9.2,-2,2,3.3,590,'ff89ab')
    light(3.7,9.2,1,2,3.3,640,'58dfff')
    zone('03 • Control')
    for x in (-9.28,9.28):
        pod('VIP',x,7.2,-2.98,1.38,1.88,1.22,'443961','cbaaff+',25 if x<0 else -25)
        light(x,10.28,-2.98,.65,2,80,'a698ff')
    zone('04 • Afterhours')
    pod('B / 1',-1.84,10.8,-14.28,2.26,1.13,1.36,'344067','80f2ff+',-17)
    pod('B',2.86,10.8,-12.7,1.34,1.76,2.34,'4e3c61','ffba84+',12)
    vault(0,13.46,-13.1,8.4,6.6,.26,'342950','ce97ff+',.18)
    light(-2.5,13.16,-13.6,1,3.4,118,'86daff')
    light(2.5,13.16,-13.6,1,3.4,114,'ffad89')
def trc():
    zone('Entrance • Record market')
    for s in [-1,1]:
        x=s*27
        a=s<0
        c='ff975e+' if a else '69f8fc+'
        ink='c2513d' if a else '147b89'
        pod('HALL   '+('A' if a else 'B'),x,0,53.4 if a else 55.5,10,3.8,4.15,ink,c,-s*24)
        pod('TICKETS',x+s*10.4,0,48.4,4.35,3,2.18,'435266',c,s*18)
        pod('INFO',s*12.4,0,60.8,5.4,1.65,1.46,ink,c,s*31)
        vault(x,3.54,54,15,9,.62,ink,c,.48)
    zone('Lobby • Split')
    pod('PICK UP',-2.9,0,23,5.3,2.25,2.58,'336871','91f3df+',26)
    pod('MID',3.25,0,16,4.7,2,2.02,'406578','8cefff+',-23)
    light(0,5.4,21,3,4,330,'bcefff')
    zone('A • Pressing plant')
    pod('A / 03',-24.4,0,-29.55,3.85,3,2.52,'b15039','ffc181+',32)
    pod('VINYL',-32,0,-21.4,3.27,2.43,1.23,'296674','86ebec+',-19)
    vault(-28,5.91,-26.44,22,17,1.08,'8e6454','ffcb86+',.58)
    light(-28,5.29,-26.44,7,3.2,1130,'ffd59c')
    zone('B • Listening lounge')
    pod('B / 07',36.16,0,-28,3.32,4.2,2.68,'22607a','86eaff+',-27)
    pod('ON AIR',28,0,-20,4.75,2.42,1.37,'a14b40','ffb686+',23)
    vault(32.6,5.1,-23,23,16,.79,'255471','78e6ff+',.42)
    light(32.6,4.58,-23,7,3.2,1240,'92e1ff')

def bracket(x,y,z,targets,edge):
    # A forked support springs from within the solid volume of the pier.
    for (tx,ty,tz) in targets:
        pts=[]
        for step in range(9):
            t=step/8
            u=t*t*(3-2*t)
            pts.append((x+(tx-x)*u,y+(ty-y)*t,z+(tz-z)*u))
        strip(pts,.123,'afc1bd')
        strip([(u,v-.013,w+.103) for u,v,w in pts],.022,edge)

def stations(city):
    if city=='hashimoto':
        zone('South • Bus exchange')
        pod('01   WEST',-6,0,60,7.2,2.3,4.14,'237369','ffda85+',21)
        pod('02   EAST',6.6,0,56,8.2,2.55,4.14,'37556c','8ae9ff+',-19)
        pod('NORTH',1.3,0,47.2,4.1,3.1,1.36,'b55343','ffcc83+',29)
        pod('EXPRESS',10,0,35.5,4.4,4.6,2.73,'287779','8ceacc+',-12)
        for x,z in [(-6,60),(6.6,56)]:
            vault(x,3.33,z,12.4,8,.69,'317372','ffde94+',.31)
            for s in [-1,1]:
                yaw=.366 if x<0 else -.332
                tx=x+s*2.2*cos(yaw)
                tz=z-s*2.2*sin(yaw)
                bracket(tx,3.85,tz,[(tx,4.15,tz),(x+s*3,3.96,z+.5)],'ffefbd+')
    else:
        zone('South deck • Pavilion','South_pedestrian_deck')
        for x,z in [(6.15,63.2),(9.85,50.6)]:
            pod('K',x,6.4,z,2.28,4,4.2,'268679','ffca60+',0,.97)
            # Match the underside elevation of the swept roof at the anchors.
            points=[]
            for dx in [-1.48,0,1.48]:
                for dz in [-1.55,1.55]:
                    a=dx/3.02
                    h=10.33+.93*(1-a*a)+.3*sin(((z+dz-56)/20+.5)*pi*3+a*2)
                    points.append((8+dx,h+.02,z+dz))
            bracket(x,10.4,z,points,'ffe5a1+')
        vault(8,10.33,56,6.04,20,.93,'1b595f','ffda8c+',.3)
        zone('Central • Shutters','Station_upper_floor')
        pod('CENTRAL',10,6.4,-2,6.6,2.65,2.76,'216476','7ff1ff+',-22)
        pod('EXIT',18.8,6.4,2.5,4.9,2.4,1.37,'b45434','ffc168+',20)
        pod('B / 01',28.4,6.4,8.73,2.75,4,2.32,'296c66','ffdd76+',-25)
        pod('B / 02',39.3,6.4,1.8,4.47,2.23,1.46,'33546d','8deeff+',29)
        zone('Station square • Kiosk','Rotary_furniture')
        pod('INFORMATION',-37.1,0,18.94,4.9,2.76,2.78,'24566c','83edff+',-15)
        pod('A / 01',-11.1,0,26.4,5.4,2.18,1.39,'246859','ffdc84+',23)

def campus():
    # Distant massing, outside the playable rectangle. One display batch,
    # no physics. Close the horizon at the dockland side of the market.
    zone('Waterfront • Exhibition district')
    def span(name,pts,c):
        mesh(name,pts,[tuple(range(len(pts)))],c)
    def ribbon(A,B,base,top,c):
        x,z=A
        X,Z=B
        span('Curtain wall',[(x,base,z),(X,base,Z),(X,top,Z),(x,top,z)],c)
    def tower(x,z,w,d,stories,c,facet=.6):
        outline=[(x-w,z-d),(x+w-facet,z-d),(x+w,z-d+facet),(x+w,z+d-facet),(x+w-facet,z+d),(x-w+facet,z+d),(x-w,z+d-facet)]
        height=4.1*stories
        for a,b in zip(outline,outline[1:]+outline[:1]):
            for i in range(stories):
                h=i*4.1
                ribbon(a,b,h,h+.69,'89a3a6')
                ribbon(a,b,h+.69,h+3.55,c if i%4 else '7293a1')
                ribbon(a,b,h+3.55,h+4.1,'e7dfce')
            ribbon(a,b,height,height+.6,'d8ccba')
            L=math.dist(a,b)
            for j in range(max(1,int(L/3.6))):
                u=j/max(1,int(L/3.6))
                X,Z=a[0]*(1-u)+b[0]*u,a[1]*(1-u)+b[1]*u
                strip([(X,0,Z),(X,height+.5,Z)],.17,'ccdbd9')
        span('Penthouse',[(u,height+.58,v) for u,v in outline],'b6c9c6')
    for s in [-1,1]:
        for j in range(6):
            tower(s*(76+3*(j%2)),62-26*j,12,10,[5,7,5,8,4,6][j],['658895','537988','749eaf'][j%3],4)
    for j in range(6):
        tower(-72+j*29,-90,12,10,[7,10,5,8,6,12][j],'74929b',4.2)
    for j in range(4):
        tower(-57+j*38,89,16,8,5+j%2,'7e9d9c',1.9)
    for s in [-1,1]:
        # A continuous curved monorail viaduct along the outer wall.
        def track(t):return s*(62+4*cos(t*.085))
        for i in range(32):
            a,b=65-i*4,61-i*4
            for k,l,c in [(8,8.8,'49707a'),(8.8,10,'e6d9c9'),(10,10.27,'ee7145'),(10.27,10.66,'e8ded0')]:
                ribbon((track(a),a),(track(b),b),k,l,c)
            if i%4==1:strip([(track(a),0,a),(track(a),8.6,a)],.74,'bfc4bb')
    for x,z in [(-53,-79),(46,-80),(69,22),(-66,31)]:
        for s in [-1,1]:
            strip([(x+s*3,0,z),(x+s,31,z),(x,39,z)],.23,'d96848')
            strip([(x,38,z),(x+s*12,30,z)],.11,'927f73')
        strip([(x-16,30,z),(x+15,30,z)],.55,'ee7249')
        strip([(x-16,31,z),(x+15,31,z)],.17,'fff3cf')
        for j in range(10):
            strip([(x-15+j*3,30,z),(x-13.5+j*3,31,z),(x-12+j*3,30,z)],.11,'eee9cf')

def template(city,folder):
    bpy.ops.wm.read_factory_settings(use_empty=True)
    bpy.context.scene['stage']=city
    file=folder/(city+'.json')
    if file.exists() and city in ('womb','trc'):
        zone('Reference • Existing venue')
        layer['reference']=True
        layer.hide_select=True
        for o in json.loads(file.read_text(encoding='utf8'))['objects']:
            if not o['selected']:continue
            p=o['position']
            mesh(o['name'],[p[i:i+3] for i in range(0,len(p),3)],[(i,i+1,i+2) for i in range(0,len(p)//3,3)],None)
        layer.hide_render=True
    if city=='womb':womb()
    elif city=='trc':trc()
    elif city=='campus':campus()
    else:stations(city)
    bpy.context.view_layer.update()
    art=root/'art'
    art.mkdir(exist_ok=True)
    bpy.context.preferences.filepaths.save_version=0
    bpy.ops.wm.save_as_mainfile(filepath=str(art/(city+'.blend')),compress=True)

def export():
    scene=bpy.context.scene
    city=scene['stage']
    dg=bpy.context.evaluated_depsgraph_get()
    data={'zones':[],'lights':[]}
    for layer in scene.collection.children:
        if layer.get('reference'):continue
        spans=[]
        raw=bytearray()
        indices=[]
        found={}
        for src in layer.objects:
            if src.hide_render:continue
            if src.type=='LIGHT':
                loc=src.matrix_world.translation
                lamp=src.data
                data['lights'].append(dict(position=[loc.x,loc.z,-loc.y],width=lamp.size,depth=lamp.size_y,energy=lamp.energy,color=list(lamp.color)))
                continue
            o=src.evaluated_get(dg)
            geo=o.to_mesh()
            if not geo:continue
            M=o.matrix_world
            if src.get('perimeter'):
                n=src['perimeter']
                pts=[M@v.co for v in geo.vertices]
                snap=lambda a:round(a*256)/256
                spans.append([src.name,snap(min(p.z for p in pts)),snap(max(p.z for p in pts)),[[snap(p.x),snap(-p.y)] for p in pts[n:2*n]]])
            normal=M.to_3x3().inverted().transposed()
            geo.calc_loop_triangles()
            for tri in geo.loop_triangles:
                mat=geo.materials[tri.material_index]
                rgb=[int(round(255*math.sqrt(max(0,min(1,c))))) for c in mat.diffuse_color[:3]]
                for i in tri.loops:
                    pt=M@geo.vertices[geo.loops[i].vertex_index].co
                    n=(normal@geo.corner_normals[i].vector).normalized()
                    vertex=struct.pack('<hhhbbbBBBB',*[round(v*256) for v in (pt.x,pt.z,-pt.y)],
                       *[round(v*127) for v in (n.x,n.z,-n.y)],*rgb,int(bool(mat.get('glow'))))
                    if vertex not in found:
                        found[vertex]=len(found)
                        raw.extend(vertex)
                    indices.append(found[vertex])
            o.to_mesh_clear()
        raw.extend(struct.pack('<%dH'%len(indices),*indices))
        data['zones'].append(dict(name=layer.name,owner=layer.get('owner',''),spans=spans,count=len(found),mesh=base64.b64encode(raw).decode()))
    payload=json.dumps(data,separators=(',',':'))
    data['revision']=hashlib.sha256(payload.encode()).hexdigest()[:16]
    dst=root/'public'/'studio'
    dst.mkdir(exist_ok=True)
    (dst/(city+'.js')).write_text('// Exported from art/'+city+'.blend by stage-studio.py\nexport default '+json.dumps(data,separators=(',',':'))+';\n',encoding='utf8')
    print(city,data['revision'],len(payload))

if args[0]=='seed':
    for name in args[2:]:
        template(name,Path(args[1]))
        export()
elif args[0]=='export':export()
