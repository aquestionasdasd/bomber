# Blender 4.2+ background job. Each semantic layer remains editable in the .blend.
import bpy, json, sys, struct, gzip, math, runpy
from pathlib import Path
from math import sin,cos,sqrt,pi,hypot,ceil,exp
from mathutils.bvhtree import BVHTree
from collections import defaultdict
from functools import lru_cache
ROOT=Path(__file__).resolve().parents[1]
optimize_architecture=runpy.run_path(str(ROOT/'scripts'/'optimize-architecture.py'))['optimize']
PALETTE=dict(walnut='572b35',ink='24203b',midnight='2b254a',plum='5f254c',slate='435062',market='ced1cb',
             bronze='91634b',rust='b74424',teal='087988',green='137961',gold='d5a054',steel='38465b',metal='425563',
             oak='c1834d',stone='bac1be',cream='d5c5af',tile='8aafb4',white='fff8e9',cyan='16e7ff',amber='ffa62c',pink='ff278f')
@lru_cache(None)
def rgb(s):
    s=PALETTE.get(s,s)
    return tuple((int(s[k:k+2],16)/255)**2.18 for k in (0,2,4))
def tint(c,v=1):
    if isinstance(c,str):c=rgb(c)
    return (c[0]*v,c[1]*v,c[2]*v)
def mix(a,b,q):
    a=tint(a,1-q);b=tint(b,q)
    return tuple(a[i]+b[i] for i in range(3))
def near(a,b,q):return [u+(v-u)*q for u,v in zip(a,b)]
def pairs(p):return zip(p,p[1:]+p[:1])
def at(p,y):return (p[0],y,p[1])
def face(points,c):
    base=len(verts)
    if isinstance(c,list):colors.extend(c)
    else:colors.extend([tint(c)]*len(points))
    verts.extend((x,-z,y) for x,y,z in points)
    faces.append(tuple(range(base,len(verts))))
def panel(a,b,y,Y,c,d=None):
    face([at(a,y),at(b,y),at(b,Y),at(a,Y)],c if d is None else [tint(c),tint(c),tint(d),tint(d)])
def flush(name):
    if not faces:return
    mesh=bpy.data.meshes.new(name)
    mesh.from_pydata(verts,[],faces)
    attr=mesh.color_attributes.new(name='Paint',type='FLOAT_COLOR',domain='POINT')
    attr.data.foreach_set('color',[v for c in colors for v in (*c,1)])
    mesh.materials.append(paint)
    mesh.update()
    ob=bpy.data.objects.new(name,mesh)
    bpy.context.scene.collection.objects.link(ob)
    verts.clear();colors.clear();faces.clear()
@lru_cache(None)
def material(c):
    mat=bpy.data.materials.new('Light '+str(c))
    mat.use_nodes=True
    tree=mat.node_tree
    shader=tree.nodes.new('ShaderNodeEmission')
    if c:
        mat.diffuse_color=(*c,1)
        shader.inputs[0].default_value=(*c,1)
    else:
        attr=tree.nodes.new('ShaderNodeVertexColor')
        attr.layer_name='Paint'
        tree.links.new(attr.outputs[0],shader.inputs[0])
    tree.links.new(shader.outputs[0],tree.nodes.get('Material Output').inputs[0])
    return mat
def lettering(s,x,y,z,size,rot=0,style='white'):
    curve=bpy.data.curves.new(s,'FONT')
    curve.body=s
    curve.size=size
    curve.align_x='CENTER';curve.align_y='CENTER'
    curve.resolution_u=5 if size>=.38 else 3
    if not s.isascii():
        curve.font=jp
        curve.size=size*1.42
    curve.extrude=0
    obj=bpy.data.objects.new(s,curve)
    bpy.context.scene.collection.objects.link(obj)
    obj.location=(x,-z,y)
    obj.rotation_euler=(pi/2,0,-rot*pi/180)
    curve.materials.append(material(tint(style,1.8)))
def circle(x,z,r,n=64,rz=None):
    return [(x+r*cos(2*pi*i/n),z+(rz or r)*sin(2*pi*i/n)) for i in range(n)]
def belt(p,q,y,Y,c):
    for (a,b),(u,v) in zip(pairs(p),pairs(q)):
        face([at(a,y),at(b,y),at(v,Y),at(u,Y)],c)
def disk(p,y,c):
    m=(sum(a for a,b in p)/len(p),sum(b for a,b in p)/len(p))
    for a,b in pairs(p):face([at(m,y),at(a,y),at(b,y)],c)
def ring(x,y,z,r,h,w,c,glow):
    p=circle(x,z,r);q=circle(x,z,r-w)
    belt(p,q,y,y,glow);belt(p,p,y,y+h,c);belt(q,q,y,y+h,c);belt(p,q,y+h,y+h,c)
def fin(a,b,y,Y,c,t):
    # flush vertical reveal set out from the facade
    dx,dz=b[0]-a[0],b[1]-a[1]
    n=t/max(.001,hypot(dx,dz))
    u=(a[0]+dz*n,a[1]-dx*n);v=(b[0]+dz*n,b[1]-dx*n)
    panel(u,v,y,Y,c)
    panel(a,u,y,Y,tint(c,.5));panel(v,b,y,Y,tint(c,.5))
    face([at(a,y),at(b,y),at(v,y),at(u,y)],tint(c,.54))
    face([at(a,Y),at(b,Y),at(v,Y),at(u,Y)],tint(c,1.4))
def outline(p,y,c,w):
    x=sum(a for a,b in p)/len(p);z=sum(b for a,b in p)/len(p)
    v=[(a+(x-a)*w,b+(z-b)*w) for a,b in p]
    belt(p,v,y,y,c)
def occluders(plan):
    v=[];f=[]
    def block(p,y,Y):
        for a,b in pairs(p):
            i=len(v)
            v.extend([at(a,y),at(b,y),at(b,Y),at(a,Y)])
            f.append((i,i+1,i+2,i+3))
    for base,h,style,paths in plan['shells']:
        for p in paths:block(p,base,base+h)
    # Movable shadows must not leave a silhouette baked into the pavement.
    movable=set(plan.get('busItems',[]))
    for i,(base,h,style,p,*rest) in enumerate(plan['items']):
        if i not in movable and h>.1:block(p,base,base+h)
    for y,t,style,tris,paths in plan['plates']:
        for tri in tris:
            i=len(v);v.extend(at(p,y-t/2) for p in tri);f.append((i,i+1,i+2))
    return BVHTree.FromPolygons(v,f)
SAMPLES=[(cos(i*2.4),.2+.18*(i%6),sin(i*2.4)) for i in range(16)]
@lru_cache(None)
def floorlight(x,z,y,style,under):
    pos=(x,y+(-.045 if under else .045),z)
    sky=0
    for u,v,w in SAMPLES:
        d=bvh.ray_cast(pos,(u,-v if under else v,w),5.5)[3]
        sky+=1 if d is None else min(1,d/5.5)
    ao=.12+.88*(sky/len(SAMPLES))**1.28
    night=club or y<-.35
    if under:
        c=dict(womb='201a36',trc='344453',hashimoto='63686e',hirakata='927356')[key]
    elif night:
        c={0:'51313d',4:'313249',8:'343048',12:'2c2944'}.get(int(y),'465365')
    elif key=='trc':
        c='546676' if z>38 else 'dfc29d' if x<0 else '7696a6'
    elif key=='hashimoto':
        c='424e5c' if z>-12 else 'b6b6ad'
    else:
        c='d4b996' if y<1 else 'b58055'
    if style=='paving':c='d8cdbb' if key=='hashimoto' else 'bdbcb2'
    if style in ['green','bronze']:c='89989b'
    if not night and not under:
        shadow=bvh.ray_cast(pos,(-.48,.89,.44),21)[3] is not None
        if key=='hashimoto' and z>-12:
            c=tint(c,.62 if shadow else 1.16)
        else:
            c=mix(c,'3b5674',.22) if shadow else mix(c,'ffda95',.18)
    c=tint(c,ao*(.86+.07*cos(z*.66+x*.24)))
    for k,xx,yy,zz,r,col in lamps:
        if abs(y-yy)>9:continue
        rad=hypot(x-xx,z-zz)
        f=exp(-((rad-r*.76)/(r*.41))**2)
        glow=tint(col,f*ao*(.13 if night else .055))
        c=tuple(a+b for a,b in zip(c,glow))
    return c
def contact_shadow(p):
    # A narrow, sloped contact fringe follows the mesh into its breakable batch.
    # Sample the same static lighting as the paving along its outer edge.
    x=sum(a for a,b in p)/len(p);z=sum(b for a,b in p)/len(p)
    sx=.44/max(abs(a-x) for a,b in p);sz=.44/max(abs(b-z) for a,b in p)
    def point(a,b,u):
        q=(a+(a-x)*(sx*u-.09*(1-u)),b+(b-z)*(sz*u-.09*(1-u)))
        return at(q,.005+.035*(1-u)),tint(floorlight(*q,0,'cream',False),.12+.81*u)
    for a,b in pairs(p):
        n=ceil(math.dist(a,b)/1.45)
        for i in range(n):
            s=near(a,b,i/n);t=near(a,b,(i+1)/n)
            ring=[point(*s,0),point(*t,0),point(*t,1),point(*s,1)]
            face([p for p,c in ring],[c for p,c in ring])
def slab(y,t,style,tris,paths):
    for tri in tris:
        for under,h in [(0,y),(1,y-t)]:
            if under and y<=(-4 if key=='trc' else 0) or not under and style.endswith(' roof'):continue
            face([at(p,h) for p in tri],[floorlight(*p,h,style,under) for p in tri])
    for rings in paths:
        for path in rings:
            for a,b in pairs(path):
                panel(a,b,y-t,y-.055,'steel');panel(a,b,y-.055,y,'bronze' if club else 'white')
    flush(style+' / slab '+str(y))


class Front:
    # A vertical drawing plane fixed to a solid face, with depth ordered in metres.
    def __init__(self,x,y,z,angle,w,h):
        self.x,self.y,self.z=x,y,z
        self.a,self.w,self.h=angle,w,h
        self.dx=cos(angle*pi/180);self.dz=sin(angle*pi/180)
    def pt(self,u,v,d=.015):
        return (self.x+self.dx*u-self.dz*d,self.y+v,self.z+self.dz*u+self.dx*d)
    def card(self,u,v,w,h,c,d=.015):
        self.poly([(u-w/2,v-h/2),(u+w/2,v-h/2),(u+w/2,v+h/2),(u-w/2,v+h/2)],c,d)
    def poly(self,pts,c,d=.015):
        face([self.pt(u,v,d) for u,v in pts],c)
    def word(self,s,u,v,size,c='white',d=.066):
        lettering(s,*self.pt(u,v,d),size,self.a,c)
    def dot(self,x,y,r,c,d=.021,n=18):
        self.poly(circle(x,y,r,n),c,d)
    def pipe(self,x,y,w,h,d,c):
        # A shallow relief with a lit top edge.
        p=self.pt(x-w/2,y-h/2,0);q=self.pt(x+w/2,y+h/2,0)
        fin((q[0],q[2]),(p[0],p[2]),p[1],q[1],c,d)
    def sub(self,x,y,w,h,d=0):
        return Front(*self.pt(x,y,d),self.a,w,h)

def horizontal(x,y,z,w,d,c,angle=0):
    f=Front(x,y,z,angle,w,0)
    face([f.pt(u*w,0,v*d) for u,v in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)]],c)

def jacket(f,u,v,w,i,off=.029):
    # Four original sleeve designs printed on the stands and the hanging flags.
    a,b,c,d=[('142154','f56840','ffd464','668de9'),('183949','44dbbc','fed983','d3efdb'),
        ('752748','ff957d','ffe1bc','382040'),('2d2264','9086ff','dfdaff','ff6477')][i%4]
    f.card(u,v,w,w,a,off)
    if i%4 in (0,1):
        f.dot(u+w*.12,v+w*.1,w*.265,b,off+.01)
        for j in range(3):
            f.poly([(u+w*p,v+w*q) for p,q in [(-.5,-.41),(-.5,-.07-j*.12),(-.21+.11*j,.21-j*.14),(.06,-.06-j*.11),(.36,.12-j*.17),(.5,.01-j*.15),(.5,-.41)]],[c,d,a][j],off+.019+j*.009)
    elif i%4==2:
        for k in range(9):
            f.card(u+(.088*k-.35)*w,v,w*.057,w*(.35+.32*sin(k*.81)**2),b if k%3 else c,off+.01)
        f.dot(u,v,.19*w,d,off+.02);f.dot(u,v,.047*w,c,off+.029)
    else:
        for j in range(3):
            f.poly([(u-.45*w,v+(.17-j*.23)*w),(u-.45*w,v+(.35-j*.23)*w),
                    (u+.45*w,v+(.15-j*.23)*w),(u+.45*w,v+(-.035-j*.23)*w)],[c,b,d][j],off+.01)
    f.card(u-.28*w,v+.4*w,.29*w,.035*w,'white',off+.02)
    f.card(u+.28*w,v-.44*w,.29*w,.022*w,'white',off+.02)

def screen(f,u,v,w,h,col,heading):
    f.card(u,v,w,h,'0c1728')
    f.card(u,v+h*.315,w*.95,h*.268,col,.025)
    f.word(heading,u,v+h*.32,min(h*.217,w/len(heading)),d=.055)
    for i in range(4):
        yy=v+h*(.071-.13*i)
        for j,(left,cw) in enumerate([(-.39,.115),(-.232,.145),(.04,.259),(.286,.096),(.409,.048)]):
            f.card(u+left*w,yy,w*cw*(1-.19*((i+j)%3)),.037*h,'ffca6a' if j==1 else 'a3bcca',.027)

def archlight(x,y,z,w,h,col):
    for i in range(3):
        yy=y+h*i/2
        beam((x-w/2,yy,z),(x+w/2,yy,z),.053,col)
    for j in range(18):
        xp=x-w/2+j*w/18
        beam((xp,y+h*(j%2),z),(xp+w/18,y+h*(1-j%2),z),.035,col)

def frame_profile(p,x,y,z,h,bands,top):
    # The outside ring stays coincident with the collision hull. Inset edges
    # break the silhouette at plinths, cushion seams, cornices and canopies.
    def shrink(a,f):return (x+(a[0]-x)*f,z+(a[1]-z)*f)
    for a,b in pairs(p):
        dx,dz=b[0]-a[0],b[1]-a[1]
        l=hypot(dx,dz)
        if l<.001:continue
        q=.787+.21*dz/l-.205*dx/l
        low=0;rim=bands[0][1]
        for t,k,c in bands:
            if c:
                pts=[at(shrink(a,rim),y+low*h),at(shrink(b,rim),y+low*h),at(shrink(b,k),y+t*h),at(shrink(a,k),y+t*h)]
                color=tint(c,q*(1.27 if k<rim else .62 if k>rim else 1))
                face(pts,color)
            low=t;rim=k
    disk([shrink(a,rim) for a in p],y+h,top)

def furniture(y,h,style,p,tag,angle,model='',spec=None):
    if style.startswith('outline'):
        c=tint('amber' if style[-1]=='A' else 'cyan',1.65)
        outline(p,y+.018,c,.024)
        return
    if style=='guide':
        guide_board(y,h,p)
        return
    if style in ('pier','rail','lift'):
        urban_edge(style,y,h,p)
        return
    if not spec:
        x=(min(a for a,b in p)+max(a for a,b in p))/2
        z=(min(b for a,b in p)+max(b for a,b in p))/2
        rail='af8855' if key=='hirakata' else '566577' if not club else 'ca86b2'
        frame_profile(p,x,y,z,h,[(.12,1,'212943'),(.87,1,style),(.92,1,'1c2737'),(1,1,rail)],rail)
        if y>.5 and h>2:disk(p,y,'steel')
        return
    x,z,w,d,r=spec
    if model=='vehicle':
        taxi(x,y,z,w,d,h,p,angle)
        return
    if model=='column':
        # Keep the cap inside the deck instead of coplanar with the walking surface.
        if key in ('hirakata','hashimoto') and h==5:h-=.028
        dark,body,metal=dict(trc=('232f42','47576a','b0bac5'),hashimoto=('3f5262','d2d5c9','0c6c61'),
          hirakata=('563f36','8a6751','c7a36b'))[key]
        frame_profile(p,x,y,z,h,[(.06,1,dark),(.081,1,metal),(.84,.93,body),(.87,.93,metal),(.98,1,body),(1,1,dark)],dark)
        return
    fn={'womb':audio_fixture,'trc':fair_fixture,'hashimoto':station_fixture,'hirakata':garden_fixture}[key]
    bands,top,decorate=fn(model,style,h,tag,x,z)
    frame_profile(p,x,y,z,h,bands,top)
    if w<d:
        w,d=d,w
        angle+=90
    ref=Front(x,y,z,angle,w,h)
    for i in range(4):
        size,depth=(w,d) if i%2==0 else (d,w)
        flat=size-2*r
        if flat<.34:continue
        theta=angle+90*i
        f=Front(*Front(x,y,z,theta,size,h).pt(0,0,depth/2),theta,flat,h)
        decorate(f,i)
    if model in ('grove','terrace','timber'):
        garden_top(ref,w,d,h,model)
    if model=='seat':
        # Partition the velvet seat into four curved, piped cushions.
        base=[near((x,z),a,.84) for a in p]
        for j in range(4):
            ring0=[near((x,z),a,.93-.055*j) for a in base]
            h1=y+h+.019+j*.014
            belt(ring0,[near((x,z),a,.976) for a in ring0],h1,h1+.007,'732444')
        mid=[near((x,z),a,.667) for a in base]
        belt([near((x,z),a,.98) for a in base],mid,y+h,y+h+.075,'90283f')
        belt(mid,[near((x,z),a,.892) for a in mid],y+h+.075,y+h+.095,'ff9089')
        disk([near((x,z),a,.892) for a in mid],y+h+.095,'5e1f45')
    if model in ('mixer','console','stage'):
        for side in (-1,1):
            xx,yy,zz=ref.pt(w*.28*side,h+.019,0)
            disk(circle(xx,zz,.43,24),yy,'101122')
            disk(circle(xx,zz,.22,16),yy+.012,'a195ba')
        for j in range(7):
            a,b,c=ref.pt((j-3)*.13,h+.02,.2*sin(j*1.6))
            horizontal(a,b,c,.092,.23,'cyan' if j%2 else 'pink',angle)

def audio_fixture(model,style,h,tag,x,z):
    coal='121222';iris='3f2c56';gilt='df935e'
    color='ff408a' if x>=0 else '78baff'
    def paint(f,i):
        w=f.w
        if model=='speaker':
            f.pipe(0,h*.5,w*.91,h*.91,.028,'080920')
            if i%2:
                for j in range(13):f.card(0,h*(.19+.05*j),w*.72,.033,'393045',.051)
                f.card(0,h*.58,.31,.195,'111526',.065)
                f.card(0,h*.6,.19,.042,'718699',.08)
                return
            for level,rad in [(.306,.22),(.736,.146)]:
                r=min(h*rad,w*.36)
                for j,c in enumerate(['665e7a','12142b','37364a','232132','10101e','595369']):
                    f.dot(0,h*level,r*[1,.94,.84,.75,.39,.275][j],c,.042+.009*j,24)
            for k in [-1,1]:
                f.card(k*w*.396,h*.49,.024,h*.82,'504759',.05)
                f.card(k*w*.396,h*.89,.055,.036,color,.065)
            f.card(0,h*.55,w*.24,.036,'ad93ba',.055)
        elif model=='seat':
            n=ceil(w/.36)
            for j in range(n):
                f.card(((j+.5)/n-.5)*w,h*.56,.036,h*.5,'341532',.012)
        elif model=='bar':
            f.pipe(0,h*.596,w*.97,h*.61,.045,'190f1c')
            for j in range(2):
                b=h*(.35+.29*j)
                f.pipe(0,b-.036,w,.067,.112,gilt)
                for k in range(int(w/.24)):
                    u=-w/2+.15+k*.24
                    v=.196+.107*sin(k*8.14+j)**2
                    f.card(u,b+v*.5,.14,v,['a64622','158777','9770ac','509cbe'][(k+j)%4],.062)
                    f.card(u,b+v+.046,.065,.104,gilt,.062)
                    f.card(u,b+.123,.142,.067,'fff0bb',.078)
            f.word('M I X   /   B A R',0,h*.157,min(.3,w*.11),'ffe8af')
        elif model=='marquee':
            for j in range(55):
                u=(j/54-.5)*w
                hh=h*(.116+.074*cos(j*.22)+.084*sin(1+j*.18)**2)
                f.pipe(u,h*.276,w/77,hh,.029,mix('542346','d2539a',j/55))
            if i%2==0:
                f.word('W O M B',0,h*.615,.687)
                f.word('S H I B U Y A     /     0 1',0,h*.445,.111,'ffa3bc')
        else:
            for j in range(ceil(w/.15)):
                u=-w*.49+.15*j
                f.pipe(u,h*.45,.061,h*.62,.046,'433354')
            if i%2==0:
                f.pipe(0,h*.54,w*.58,h*.35,.078,'101024')
                f.word(tag,0,h*.54,min(w*.071,.43),'ffe8ed',.105)
            for k in [-1,1]:
                for j in range(7):
                    hh=.075+h*.22*(.5+.5*sin(j*.77))
                    f.card(k*w*(.31+.024*j),h*.32+hh*.5,w*.013,hh,color,.071)
    if model=='speaker':return [(.048,1,coal),(.064,1,'5a536c'),(.919,1,'252436'),(.94,1,coal),(.97,1,'42415a'),(1,.955,coal)],coal,paint
    if model=='seat':return [(.14,.94,'27192b'),(.19,1,gilt),(.46,1,'782746'),(.49,.965,'45182c'),(.54,1,'b13e5e'),(.83,1,'712447'),(1,.88,'ba4267')],'9d3156',paint
    if model=='bar':return [(.07,1,coal),(.3,1,'8a452b'),(.9,1,'381f27'),(.93,1,'ffb462'),(1,.965,'402538')],'ab6c4a',paint
    return [(.085,.98,coal),(.128,1,color),(.75,1,iris),(.84,1,coal),(.865,1,color),(.94,1,'37324e'),(1,.96,'8d6383')],coal,paint

def stage_wave(x,y,z,w,h,col):
    # A programmable-looking ribbon backdrop above the DJ position.
    for j in range(17):
        for k in range(36):
            def pt(i,t):
                u=i/36
                v=.45+.18*sin(2*pi*u+.75+j*.125)+.077*cos(u*3*pi-j*.15)
                return (x+w*(u-.5),y+h*(v+.024*j+t),z+.51*sin(2*pi*u+.05*j))
            face([pt(k,0),pt(k,.01),pt(k+1,.01),pt(k+1,0)],tint(mix(col,'918bff',j/16),1.8))
    if h>4:
        for k in [-1,1]:
            for j in range(4):
                f=Front(x+k*5.6,y+2.37+j*.605,z+.2+.05*(j-2)**2,-k*15,.84,.59)
                f.pipe(0,0,.84,.565,.375,'0c0c1e')
                for i in [-1,1]:f.dot(i*.192,0,.146,'383546',.39)
                f.card(0,-.19,.67,.024,'ad6ee8',.405)
def booth_ceiling(x,y,z,r,col):
    for i in range(-12,13):
        a=x+r*.071*i
        for j in range(12):
            def pt(k,h):
                return (a,y+.21*cos(i*.43+k*.38)+h,z+r*(k/6-1))
            face([pt(j,-.16),pt(j+1,-.16),pt(j+1,.36),pt(j,.36)],'3b3553')
            glow=tint(mix('8764ff',col,(i+12)/24),2)
            face([pt(j,-.21),pt(j+1,-.21),pt(j+1,-.16),pt(j,-.16)],glow)
            face([pt(j,-.21),pt(j+1,-.21),tuple(v+(.044 if n==0 else 0) for n,v in enumerate(pt(j+1,-.21))),tuple(v+(.044 if n==0 else 0) for n,v in enumerate(pt(j,-.21)))],glow)

def fair_fixture(model,style,h,tag,x,z):
    left=x<0
    color='cf4226' if left else '136988'
    edge='ffb55f' if left else '75e3e4'
    base='162135'
    def paint(f,i):
        w=f.w
        if model=='container':
            count=ceil(w/.42)
            for j in range(count):
                f.pipe(((j+.5)/count-.5)*w,h*.5,.155,h*.857,.06,'19607a')
            if w>4:
                f.pipe(-w*.26,h*.61,2.14,.74,.076,base)
                f.word('B  /  LOAD',-w*.26,h*.61,.31,'white',.104)
            for a in (-1,1):
                f.card(a*.47*w,h*.87,.12,.38,'ffb740',.083)
        elif model in ('case','stage'):
            for j in [-1,1]:
                f.pipe(j*w*.479,h/2,.056,h,.035,'8b9daf')
                f.pipe(j*w*.258,h*.48,.31,.17,.044,'0e1828')
                f.card(j*w*.258,h*.482,.22,.042,'becbd4',.068)
            if w>3:f.word('B-04 / PA' if model=='case' else 'L I V E   B',0,h*.48,min(w*.063,.39),'cad5d7')
            if w>3 and model=='stage':
                for j in range(-8,9):f.card(j*w/18,.29,.11,.13,'73ddec' if j%2 else 'f2e6a3')
        elif model=='boxoffice':
            # Staff windows and letterpress posters on the event entrance.
            if i%2:
                jacket(f,0,h*.5,min(h*.64,w*.85),i)
                return
            f.word('TRC     同人音楽即売会',0,h*.809,1.02)
            f.word('S O U N D    M A R K E T       /       T O K Y O',0,h*.643,.322,'ffd48d')
            for j in range(-3,4):
                u=j*2.84
                f.pipe(u,1.41,2.65,1.64,.049,'243346')
                f.card(u,1.68,2.32,.91,'455e73',.075)
                f.card(u,1.22,2.58,.1,'d8c89b',.085)
                f.card(u,.81,2.4,.31,'c94021' if j<0 else '166783',.07)
                f.word('TICKET   /   0'+str(j+4),u,.81,.18,'white',.094)
        else:
            # Illuminated albums, tabletop singles and folded cloth with a pitch ID.
            desk=model=='desk'
            split=.72 if desk else .385
            n=max(3,round(w/.27))
            for j in range(n):
                u=w*((j+.5)/n-.5)
                f.card(u,h*split*.53,w/n*.4,h*split*.71,tint(color,.74),.017)
            f.pipe(0,h*split,w+.028,.082,.116,'f8dec1')
            if w<1.2:return
            number=('A' if left else 'B')+'-'+str(10+int(abs(x+z))%18)
            if desk:
                if w>2:
                    f.pipe(0,.48,1.85,.45,.04,base)
                    f.word(number+'   '+('VINYL' if x<0 else 'CD'),0,.49,.204,'white',.067)
                for j in range(max(1,int(w/.38))):jacket(f,-w*.5+.214+.38*j,h-.165,.296,j+2)
                return
            f.pipe(0,h*.886,w,h*.205,.054,base)
            if w>2:
                if model=='rack':txt='FES   /   '+number
                elif z>40:txt='HALL  '+number[0]+'    /    '+('VINYL' if left else 'LIVE')
                else:txt=number+'   /   '+('RECORD  BAR' if x<-24 else 'SOUND  BOX')
                f.word(txt,0,h*.883,min(.425,1.38*w/len(txt)),'white',.078)
            size=min(h*.334,w*.74)
            n=max(1,int(w/(size+.125)))
            for j in range(n):
                u=(j+.5)*w/n-w*.5
                jacket(f,u,h*.598,size,j+int(abs(z))+i)
                f.card(u,h*.413,size*.625,.043,'654745',.029)
            if w>2.5:
                f.pipe(-w*.295,h*.195,w*.3,h*.218,.034,base)
                f.word('NEW    EP',-w*.295,h*.197,min(.236,.048*w),'ffdd9b')
                for j in range(4):f.card(w*(.09+j*.108),h*.196,w*.07,h*.144,['ffe1be','8ce1c8','ee776b','f9cb7d'][j],.041)
    if model in ('container','case','stage'):
        c='217394' if model=='container' else '223347'
        return [(.054,1,'9eafbf'),(.69,1,c),(.716,1,'101926'),(.748,1,'9aaab4'),(.93,1,c),(.965,1,'b8c5cb'),(1,.992,base)],base,paint
    if model=='boxoffice':
        return [(.07,1,base),(.57,1,'dcd9c9'),(.604,1,'f06732'),(.93,1,'263750'),(.962,1,'ff9448'),(1,.987,base)],base,paint
    return [(.046,.978,base),(.072,1,'5b4656'),(.72 if model=='desk' else .38,1,color),(.938,1,'ebdcc4'),(.966,1,edge),(1,.98,base)],'bd926b',paint

def hall_rig(x,y,z,r,col):
    n=4 if r>9 else 2
    for i in range(-n,n+1):
        u=x+r*i/(n+.22)
        length=r*.98
        a,b=z-length,z+length
        beam((u,y+.06,a),(u,y+.06,b),.16,'404855')
        for j in [-1,1]:
            p=u+.37*j
            horizontal(p,y-.019,z,.155,length*1.91,'e1f7f8')
            for k in [-1,1]:beam((p,y-.02,z+length*k*.84),(p,8,z+length*k*.84),.035,'34404a')
    for j in (-.7,0,.7):archlight(x,y+.23,z+j*r,2*r,.48,'677887')
def live_wall(x,y,z,w,h,col):
    # Festival stage screen, with concentric sun and an original spectrum.
    f=Front(x,y,z,0,w,h)
    f.pipe(0,h/2,w,h,.098,'101531')
    for i in range(15):
        f.card(0,h*(.5+i/33),w*.96,h/32,mix('ff706d','342358',i/14),.108)
    f.dot(w*.25,h*.66,h*.265,'ffca6a',.117,32)
    for j in range(51):
        u=w*(j-25)/53
        v=h*(.14+.24*sin(j*.36)**2+.15*cos(.87*j)**2)
        f.card(u,v/2+.16,w*.017,v,mix('18519a','6caffd',j/51),.142)
    f.word('NIGHT    SESSION',-1.5,h*.698,.66,'white',.166)
    archlight(x,y+h+.03,z,w+.56,.53,'steel')
    for side in (-1,1):
        beam((x+side*w*.51,.7,z),(x+side*w*.51,7.5,z),.124,'steel')

def taxi(x,y,z,w,d,h,p,angle):
    # Roof and hood are independent lofts. Wheels span both sides of
    # the recessed rocker, rather than being decals on a flat screen.
    dark='111925';c='1f4353' if x<0 else 'f6b033';trim='d4ccac'
    ref=Front(x,y,z,angle,w,h)
    frame_profile(p,x,y,z,h*.553,[(.23,.893,dark),(.34,1,dark),(.677,1,c),(.75,1,trim),(.94,1,c),(1,.969,tint(c,1.18))],c)
    def rim(f,g,rad):
        pts=[]
        for a,b in [(1,1),(-1,1),(-1,-1),(1,-1)]:
            for j in (range(5) if a==b else range(4,-1,-1)):
                t=j*pi/8
                u=a*(w*f*.5-rad+rad*cos(t))
                v=b*(d*g*.5-rad+rad*sin(t))
                xx,_,zz=ref.pt(u,0,v)
                pts.append((xx,zz))
        return pts
    bottom=rim(.821,.97,.46);top=rim(.587,.885,.36)
    belt(bottom,top,y+h*.553,y+h*.945,'152636')
    cap=rim(.552,.821,.366)
    belt(top,cap,y+h*.945,y+h,c)
    disk(cap,y+h,tint(c,1.42))
    for k in range(4):
        a=angle+k*90
        f=Front(x,y,z,a,w,h)
        size=d if k%2 else w
        def glass(u,v,off=.024):
            t=.821-.234*v;s=.97-.085*v
            L=(d*s if k%2 else w*t)*.5-.493
            D=(w*t if k%2 else d*s)*.5
            return f.pt(u*L,(.553+.392*v)*h,D+off)
        for u,t in ([(-.998,.998)] if k%2 else [(-.998,-.052),(.052,.998)]):
            face([glass(u,.047),glass(t,.047),glass(t,.91),glass(u,.91)],'40617a')
            face([glass(u,.525,.043),glass(t,.525,.043),glass(t,.91,.043),glass(u,.91,.043)],'7594a6')
        if k%2:
            p0=f.sub(0,0,d,h,w/2)
            p0.card(0,h*.335,d*.27,h*.198,dark)
            p0.card(0,h*.263,.55,.214,'fff6db',.033)
            for s in (-1,1):
                p0.card(d*.198*s,h*.389,.321,.19,'fef9df' if k==1 else 'e42321',.049)
        else:
            p0=f.sub(0,0,w,h,d/2)
            p0.card(0,h*.313,w*.26,.357,dark)
            p0.word('T A X I',0,h*.317,.19,'ffe3a4')
            for s in (-1,1):
                p0.card(s*w*.158,h*.449,.24,.06,trim)
                u=s*w*.308
                def wheel(j,r,v):return p0.pt(u+r*cos(j*pi/10),.455+r*sin(j*pi/10),v)
                for j in range(20):
                    face([wheel(j,.455,-.361),wheel(j,.455,.064),wheel(j+1,.455,.064),wheel(j+1,.455,-.361)],dark)
                for n,col in enumerate(['0d1420','263645','b9c6bf','3a4d60','a4adb5']):
                    p0.dot(u,.455,.455*[1,.85,.65,.45,.221][n],col,.072+.013*n,20)
            roof=f.sub(0,0,1,h,.203)
            roof.pipe(0,h+.128,.851,.247,.038,'ecb545')
            roof.word('TAXI',0,h+.125,.172,dark,.056)
    horizontal(x,y+h+.25,z,.846,.485,'ffd97e',angle)

def station_fixture(model,style,h,tag,x,z):
    green='0c784f'
    dark='152535'
    silver='b0bdc1'
    color=green if x<0 else '1e5880'
    def paint(f,i):
        w=f.w
        if model=='bus':
            # Continuous glazed band and painted waist, with real wheel profiles.
            if i%2==0:
                n=9
                for j in range(n):
                    u=w*((j+.5)/n-.5)
                    f.card(u,h*.672,w/n-.056,h*.322,'3d5664',.021)
                    f.card(u,h*.75,w/n-.056,h*.16,'658092',.033)
                    f.card(u,h*.711,w/n-.056,.042,'233849',.044)
                    if j%3==0:
                        f.poly([(u-w/n*.47,h*.51),(u-.16*w/n,h*.51),(u+.24*w/n,h*.831),(u-.084*w/n,h*.831)],'8699a8',.05)
                for j in (-1,1):
                    u=j*w*.41
                    for k,c in enumerate([dark,'0a111c','778799','283947','8294a0']):
                        f.dot(u,h*.178,h*(.177-.036*k),c,.054+.011*k,24)
                    f.card(j*w*.24,h*.394,.27,.048,'e3dfcb',.072)
                    f.card(j*w*.324,h*.213,w*.096,.051,'acbcc2',.09)
                for j in (-.296,.243):
                    for k in [-1,1]:
                        u=w*j+k*.419
                        f.pipe(u,h*.472,.825,h*.762,.038,dark)
                        f.card(u,h*.562,.698,h*.497,'52687d',.065)
                        f.card(u,h*.176,.701,.167,'e9b140',.063)
                f.word('橋本駅　北口',0,h*.337,.382,'16374a')
                f.word('H A S H I M O T O    B U S',0,h*.251,.178,dark)
            else:
                f.card(0,h*.722,w*.89,h*.29,'24394c',.021)
                f.card(0,h*.785,w*.88,h*.145,'5c798d',.034)
                f.word('03   NORTH',0,h*.797,.286,'ffcf7b')
                for k in (-1,1):
                    f.card(k*w*.38,h*.306,w*.144,.174,'fcdd9c' if i==1 else 'ff5a32',.044)
                f.card(0,h*.204,.62,.261,green,.031)
                for j in range(4):f.card(0,h*(.294+j*.042),w*.46,.037,dark,.043)
            return
        if model=='locker':
            n=max(2,round(w/.686))
            for j in range(n):
                u=w*((j+.5)/n-.5)
                for k in range(3):
                    v=h*(.215+.293*k)
                    f.card(u,v,w/n-.029,h*.273,'8cb7b3' if j%6 else 'dfcf99',.021)
                    f.card(u+w/n*.28,v,.092,.171,dark,.033)
                    f.card(u,v+.169,w/n*.4,.043,'496876',.033)
        elif model=='counter':
            for j in range(max(1,int(w/.83))):
                u=-w/2+.413+.83*j
                f.pipe(u,.69,.691,.87,.04,'496373')
                f.card(u,.77,.375,.264,'93d0e0',.057)
                f.card(u,.485,.314,.11,green,.056)
        elif model=='gatehouse':
            if i%2==0:
                f.word('JR    きっぷ     /    TICKETS',0,h*.853,.39)
            n=max(1,round(w/1.32))
            for j in range(n):
                u=w*((j+.5)/n-.5)
                f.card(u,h*.445,w/n*.934,1.77,'e0dfd9')
                f.pipe(u,1.35,w/n*.76,1,.043,dark)
                f.card(u,1.528,w/n*.57,.416,'76cad8',.056)
                f.card(u,1.06,w/n*.49,.118,green,.056)
                f.card(u,.658,w/n*.54,.129,'425564',.022)
        elif w>1.45:
            if x>40:
                for j in range(3):
                    u=w*(j-1)*.304
                    f.card(u,h*.46,w*.285,h*.64,'274456')
                    for k in range(4):
                        v=h*(.244+.129*k)
                        f.card(u,v,w*.265,.062,'d9cca5',.025)
                        for n in range(4):f.card(u+w*.052*(n-1.5),v+.141,w*.031,.203,['d8c39a','c58361','6482c1','fed693'][n],.028)
                f.word('C O F F E E',0,h*.882,.284,'ffe89a')
            else:screen(f,0,h*.52,w*.944,h*.788,'22465e','DEPARTURES')
    if model=='bus':
        paintwork='efe7cb'
        return [(.132,.899,dark),(.179,.982,dark),(.203,1,'aabbad'),(.37,1,paintwork),(.431,1,'1f887e'),(.468,1,'e6c24e'),(.878,1,dark),(.909,1,paintwork),(.99,.924,paintwork),(1,.883,silver)],silver,paint
    if model=='shop':color='653c35' if x>40 else '1d486b'
    return [(.074,.99,dark),(.112,1,silver),(.746,1,'657a87' if model=='locker' else 'c1c2b8'),(.939,1,color),(.957,1,silver),(1,.98,dark)],silver,paint

def garden_fixture(model,style,h,tag,x,z):
    claret='913d2d'
    ash='b8804a'
    pine='264a42'
    def paint(f,i):
        w=f.w
        if model=='books':
            # Fluted shelves and glass bands below the reading room eaves.
            for j in range(4):
                b=h*(j*.185+.109)
                f.pipe(0,b,w,.064,.054,'d09b61')
                n=max(4,int(w/.14))
                for k in range(n):
                    u=w*((k+.5)/n-.5)
                    t=h*(.084+.068*cos(j*28.1+k*71.6)**2)
                    c=['b89060','455045','ebcc8c','b35735','e6e3c6','507775','757864'][(k*31+j*19+k*j)%7]
                    f.card(u,b+t*.5+.026,.887*w/n,t,c,.035)
            for k in [-.46,0,.46]:f.pipe(w*k,h*.47,.055,h*.747,.062,'845437')
            if not i%2:f.word('BOOKS   +   CAFE',0,h*.904,min(.245,w*.105),'ffeacb')
        else:
            n=max(4,round(w/.22))
            for k in range(n):
                u=w*((k+.5)/n-.5)
                f.pipe(u,h*.479,.623*w/n,h*.622,.032,'975938' if k%3 else 'ae7144')
            if i%2==0 and w>2.2:
                f.pipe(0,h*.555,w*.605,h*.296,.068,pine)
                text='BUS    /    SOUTH' if model=='grove' else 'K E I H A N' if z<15 else 'C A F E'
                f.word(text,0,h*.558,min(h*.196,.84*w/len(text)),'ffedbb',.09)
    if model=='books':
        return [(.06,1,'563725'),(.83,1,'382b21'),(.965,1,pine),(1,.97,ash)],ash,paint
    return [(.056,.94,'482e24'),(.11,1,'c78a50'),(.79,1,'653824'),(.85,1,ash),(.895,.94,'4b3024'),(.932,1,'d4ae7c'),(1,1,'ace0bf' if model=='grove' else 'bc9151')],'4f572f',paint

def foliage(x,y,z,w,h,d,seed):
    # Folded low-poly clumps, lit from above; no alpha sorting or per-leaf meshes.
    n=8
    mid=[(x+w*cos(i*pi/4)*(.874+.123*sin(i+seed)),y+h*(.42+.19*cos(i*7+seed)),z+d*sin(i*pi/4)) for i in range(n)]
    for i,(a,b) in enumerate(pairs(mid)):
        c=['427034','678e39','92aa42','32693e','6b9a33'][(seed+i*11)%5]
        face([a,b,(x+.08*w,y+h,z)],c)
        face([b,a,(x,y,z)],tint(c,.43))
def garden_top(f,w,d,h,model):
    for j in range(ceil(w*1.5)):
        for k in [-1,1]:
            a,b,c=f.pt((j+.5-ceil(w*1.5)/2)*.58,h-.03,k*.226*d)
            u=.145 if model=='timber' else .413
            foliage(a,b,c,.424,u*(1+.37*cos(j*5+k)),min(d*.21,.47),j+19*k)
    if model=='grove':
        # Trees grow from the central island, above the vehicle lane.
        for i in [-1,1]:
            u,v,w=f.pt(i*6.55,h,0)
            for j in range(4):
                a=2.4*j+i
                b=(u+.75*cos(a),v+2.14+.492*j,w+1.42*sin(a))
                beam((u,v,w),b,.127,'5f4638')
                foliage(b[0],b[1]-.23,b[2],1.49,1.396,1.514,5*i+j)
def acoustic_wall(a,b,y,h,style,k,f,sign):
    col={'walnut':'ff9354','ink':'52d4f7','plum':'ff4185','midnight':'cc72ff'}[style]
    c=tint(style,k)
    panel(a,b,y,y+.17,'131329')
    panel(a,b,y+.17,y+.217,tint(col,1.94))
    panel(a,b,y+.217,y+.98,tint(c,.33),tint(c,.89))
    panel(a,b,y+.98,y+1.046,'b28159' if y<1 else '574868')
    panel(a,b,y+1.046,y+2.94,tint(c,.52),tint(c,1.32))
    panel(a,b,y+2.94,y+3.07,'12142a')
    panel(a,b,y+3.07,y+3.14,tint(col,2.5))
    panel(a,b,y+3.14,y+h,c,'0b0d17')
    if f.w<.86:return
    n=ceil(f.w/.61)
    for j in range(n):
        x=((j+.5)/n-.5)*f.w
        w=f.w/n-.026
        if style=='walnut':
            f.pipe(x,1.969,.035,1.83,.047,'814239')
            if j%5==1:f.pipe(x,2.34,.047,.79,.07,tint(col,2))
        else:
            apex=f.pt(x,1.78+.27*sin(j*2.52),.086)
            points=[f.pt(x+i*w,1.996+.91*t,.014) for i,t in [(-.5,-1),(.5,-1),(.5,1),(-.5,1)]]
            for i,(p,q) in enumerate(pairs(points)):
                face([p,q,apex],tint(c,[.62,.94,1.75,1.3][i]))
            if j%6==2:f.pipe(x-w/2,2.15,.039,1.56,.087,tint(col,2))
    if f.w>4.38 and sign%4==0:
        f.pipe(0,2.04,1.14,1.75,.098,'16132d')
        jacket(f,0,2.22,.915,sign//4,.117)
        f.word('W O M B',0,1.47,.14,'eee2e5',.14)

def fair_wall(a,b,y,h,style,k,f,j):
    hallA=f.x<0
    inside=f.z<39
    service=y<0 or abs(f.x)>45 and f.z<34
    band='b64c2d' if hallA else '1a6d86'
    light='f4b343' if hallA else '629bbb'
    dark='344150'
    base=tint('7c8991' if service else 'ddd3be' if hallA else 'adbfc8',k)
    top=y+h
    panel(a,b,y,y+.185,dark)
    panel(a,b,y+.185,y+.44,band)
    panel(a,b,y+.44,y+2.38,tint(base,.64),base)
    panel(a,b,y+2.38,y+2.58,band)
    panel(a,b,y+2.58,y+2.652,light)
    panel(a,b,y+2.652,y+3.38,base)
    panel(a,b,y+3.38,y+3.48,dark)
    if service:
        panel(a,b,y+3.48,top,'4e5964','253343')
    else:
        panel(a,b,y+3.48,top-2.48,tint(band,.82) if inside else '213650',dark if inside else '639ab8')
        panel(a,b,top-2.48,top-2.28,'233246')
        panel(a,b,top-2.28,top,tint(base,.82),tint(base,.39))
    if f.w<1.1:return
    n=ceil(f.w/3.48)
    for i in range(n):
        u=f.w*((i+.5)/n-.5)
        w=f.w/n
        f.pipe(u-w*.48,h*.5,.07,h-.18,.073,'566572')
        if service:
            for r in range(4):
                f.pipe(u-w*.155+.12*r,1.62,.045,1.32,.04,'4a5561')
            f.pipe(u,2.99,w*.68,.113,.149,'f6eee7')
            continue
        if j%3 and inside and w>=2:
            jacket(f,u,1.482,1.347,i+j)
            f.card(u,4.5,w*.64,.058,light)
        if not inside:
            for r in (-.19,.19):f.pipe(u+w*r,4.51,.091,1.98,.14,dark)
        f.pipe(u,6.77,w*.84,.255,.04,'46535b')
        f.pipe(u,3.221,w*.44,.073,.084,'fef7ec')
    if inside and f.w>4.9:
        text=('A     /     WEST' if hallA else 'B     /     EAST') if abs(f.x)>=12.5 else 'TRC    /    MID'
        f.word(text,0,4.48,.563,'fff0cc',.08)
    if f.w>3.7:
        fin(a,b,y+3.412,y+3.54,'252e40',.17)
        fin(a,b,top-2.51,top-2.28,'44505a',.236)

def rail_wall(a,b,y,h,style,k,f,j):
    # Differentiated shopfront, concourse and taxi apron elevations.
    west=f.x<0
    street=f.z>-14
    c=tint('e4d7bd' if west else 'b4cad5',k)
    glass=tint('42667c' if west else '426388',k)
    awning=['134a44','a3503a','755332','27506c','227668'][j%5]
    panel(a,b,0,.24,'374956')
    panel(a,b,.24,2.84,'182d3a',glass)
    panel(a,b,2.84,3.73,awning)
    panel(a,b,3.73,4.24,c)
    for i in range(2):
        btm=4.24+2.57*i
        panel(a,b,btm,btm+1.83,tint(glass,.76),mix(glass,'c3ddfd',.39))
        panel(a,b,btm+1.83,btm+2,'374658')
        panel(a,b,btm+2,btm+2.57,tint(c,.64),c)
    panel(a,b,9.38,10.5,tint(c,.51),c)
    if f.w<.91:return
    n=ceil(f.w/2.57)
    for i in range(n):
        u=f.w*((i+.5)/n-.5)
        w=f.w/n
        f.pipe(u-w*.472,1.54,.085,2.6,.081,'7a838a')
        f.pipe(u-w*.472,6.58,.066,4.69,.096,'526271')
        if w>1.44:
            f.card(u,1.04,w*.83,.053,'e3eddf')
            f.card(u,1.786,w*.8,.91,'668391')
            f.card(u-w*.146,1.52,w*.032,2.46,'334b56',.024)
            for p in (5.14,7.68):
                f.poly([(u-w*.41,p-.87),(u-w*.15,p-.87),(u+w*.36,p+.85),(u+w*.11,p+.85)],tint('8baabc',k),.026)
    if f.w>1.35:
        fin(a,b,2.767,2.88,tint(awning,.68),.308)
        fin(a,b,3.74,3.88,'b7b6a2',.268)
    if f.w>4.3:
        txt=['BOOKS','CAFE','BAKERY','STATION   MALL','MARKET'][j%5] if street else 'NORTH    STREET'
        f.word(txt,0,3.31,.42,'fff8d2')
        for k in range(n):
            u=f.w*((k+.5)/n-.5)
            if (j+k)%3==0:f.card(u,1.61,.66,.88,'aecbbd',.046)
            if (j+k)%3==1:f.card(u,1.56,.641,.96,'c17a42',.046)

def terrace_wall(a,b,y,h,style,k,f,j):
    base=tint('cda681',k);frame='4a3834';dark='302c28'
    panel(a,b,y,.39,'70574c')
    panel(a,b,.39,3.35,tint('5a463b',k),base)
    panel(a,b,3.35,3.77,frame)
    for i in range(3):
        lo=3.77+i*3.0767
        panel(a,b,lo,lo+.33,'342827')
        panel(a,b,lo+.33,lo+2.53,tint('415456',k),mix('819ca0',base,.176))
        panel(a,b,lo+2.53,lo+3.0767,base,'685140')
    if f.w<.85:return
    n=ceil(f.w/3.9)
    for i in range(n):
        w=f.w/n
        u=w*((i+.5)/n-.5)
        f.pipe(u-w*.463,1.9,.104,3.45,.078,'693f28')
        if (i+j)%3==0:
            f.card(u,1.82,w*.78,2.5,'242d2e')
            f.card(u,1.93,w*.72,2.15,'537176',.028)
            f.card(u,1.83,.079,2.44,'281f1a',.041)
        else:
            for t in range(6):
                f.pipe(u+(t-2.5)*.137*w,1.84,w*.06,2.693,.046,'9a6139')
        for r in range(3):
            lo=3.77+r*3.0767
            f.pipe(u-w*.46,lo+1.5,.133,3,.203,frame)
            f.pipe(u,lo+1.46,.073,2.16,.102,'795336')
            f.pipe(u,lo+1.04,w*.915,.054,.19,'a49a88')
            if (i+j+r)%4==0 and w>1.77:
                for l in range(3):
                    xx,yy,zz=f.pt(u+w*(l-1)*.273,lo+.208,.27)
                    foliage(xx,yy,zz,.47,.57,.47,l+i*3)
    for r in range(3):
        fin(a,b,3.77+r*3.0767,4.13+r*3.0767,'67412d',.52 if r%2 else .31)
    if f.w>6.02:
        f.word(['K E I H A N','H I R A K A T A','C A F E'][j%3],0,3.56,.29,'ffe5bb',.133)

def facade(y,h,style,paths):
    decorator=dict(womb=acoustic_wall,trc=fair_wall,hashimoto=rail_wall,hirakata=terrace_wall)[key]
    for hole,path in enumerate(paths):
        if (sum(a[0]*b[1]-a[1]*b[0] for a,b in pairs(path))>0)!=(hole>0):path=path[::-1]
        for j,(a,b) in enumerate(pairs(path)):
            dx,dz=b[0]-a[0],b[1]-a[1]
            length=hypot(dx,dz)
            if length<.001:continue
            f=Front((a[0]+b[0])/2,y,(a[1]+b[1])/2,math.degrees(math.atan2(-dz,-dx)),length,h)
            decorator(a,b,y,h,style,.76-.23*dz/length-.13*dx/length,f,j)
    flush(style+' / envelope '+str(y))

def stair(a,b,c,d,y,rise,direction,axis):
    n=ceil(rise/.17)
    def end(f,t):
        if direction<0:f=1-f
        u,v=(f,t) if axis=='x' else (t,f)
        return (a+(c-a)*u,b+(d-b)*v)
    for i in range(n):
        u=(i+.12)/n;v=(i+1)/n
        lo=y+rise*i/n;hi=lo+rise/n
        panel(end(i/n,0),end(i/n,1),lo,hi,'30334e' if i%2 else '414563',tint('cyan' if club else 'white',.37) if i%4==0 else '34475d')
        for j,k,col in [(i/n,u,tint('amber' if i%4==0 else 'white',1.34)),(u,v,'667281')]:
            face([at(end(j,0),hi),at(end(j,1),hi),at(end(k,1),hi),at(end(k,0),hi)],col)
        for t in [0,1]:
            panel(end(i/n,t),end(v,t),y,hi-.135,'14223a','steel')
            panel(end(i/n,t),end(v,t),hi-.135,hi-.08,'gold')
            panel(end(i/n,t),end(v,t),hi-.08,hi,'steel')
    panel(end(1,0),end(1,1),y,y+rise-.22,'steel')

def arch(x,z,w,y,d,col):
    if key=='trc' and z<0:
        for j in range(-3,4):
            a=z+j*d/6
            archlight(x,y-.28,a,w,.632,'464356')
            for s in [-1,1]:
                beam((x+s*w*.45,y-.19,a),(x+s*w*.45,8,a),.067,'4d4952')
                horizontal(x,y-.367,a+s*.22,w*.96,.22,'ffedb3')
        for i in range(-4,5):
            xx=x+i*3.25
            beam((xx,y+.44,z-d/2),(xx,y+.44,z+d/2),.15,'806b66')
            horizontal(xx,y+.72,z,3.15,d,'c29b82' if i%2 else 'decdaa')
        return
    for j in range(-4,4):
        def pt(a,b,h=0):
            u=a/4
            rise=1.45-abs(u)*2.05 if w>20 else .82*abs(u)
            return (x+u*w*.5,y+rise+h,z+d*b*.5)
        face([pt(j,-1),pt(j,1),pt(j+1,1),pt(j+1,-1)],'b34a25' if j%2 else 'e96b31')
        for s in [-1,1]:
            face([pt(j,s),pt(j+1,s),pt(j+1,s,-.314),pt(j,s,-.314)],'193948')
            face([pt(j,s,-.314),pt(j+1,s,-.314),pt(j+1,s,-.4),pt(j,s,-.4)],'eae0bd')
        for k in [-1,-.5,0,.5,1]:
            beam(pt(j,k,-.16),pt(j+1,k,-.16),.083,'a8bfc6')
        if j%2==0:beam(pt(j,-1,-.21),pt(j,1,-.21),.091,'fff4ca')

def disc(x,y,z,r,col):
    if y>14:
        booth_ceiling(x,y,z,r,col)
        return
    light=tint(col,2.4)
    for j in range(4):
        q=r*(1-j*.195)
        ring(x,y+j*.105,z,q,.18,.15 if j else .39,'263044',light if j%2==0 else 'white')
    for j in range(36):
        a=j*pi/18
        u,v=cos(a),sin(a)
        def pt(rad,t,h):return (x+u*rad-v*t,h,z+v*rad+u*t)
        a0=r*(.36 if not club else .21)
        face([pt(a0,-.058,y+.53),pt(r,-.058,y+.14),pt(r,.058,y+.14),pt(a0,.058,y+.53)],'steel')
        if j%3==0:
            panel((x+u*r,z+v*r),(x+u*(r-.06),z+v*(r-.06)),y+.16,y+(.55 if club else 1.52),'steel')
    if z<0:
        # mirrored central pendant and two sine-wave luminous ribbons
        for j in range(16):
            for i in range(32):
                def sphere(s,t):
                    a=s*pi/16;b=t*pi/16
                    return (x+1.32*sin(b)*cos(a),y-1.08+1.32*cos(b),z+1.32*sin(b)*sin(a))
                color=['cyan','plum','eab2dd','pink','white','567998','steel','252256'][(i*31+j*17+i*j*7)%8]
                face([sphere(i,j),sphere(i,j+1),sphere(i+1,j+1),sphere(i+1,j)],tint(color,.65+.4*sin(i+j)))
        for j in range(2):
            for i in range(120):
                def path(k,t):
                    a=k*pi/60;rad=r*(.69+j*.18)
                    return (x+cos(a)*rad,y-.84+t+.44*sin(a*3+j*pi),z+sin(a)*rad)
                face([path(i,0),path(i,.087),path(i+1,.087),path(i+1,0)],light if j else tint('pink',2.3))

def banner(x,y,z,tag,col):
    w=max(len(tag)*(.23 if tag.isascii() else .462),2.35)
    a=(x-w,z);b=(x+w,z)
    fin(a,b,y-.58,y+.57,'182237',.11)
    fin(a,b,y-.69,y-.58,tint(col,1.9),.109)
    for side in [-1,1]:
        lettering(tag,x,y,z+(.028 if side>0 else -.14),.64,0 if side>0 else 180,col)
    for s in [-1,1]:
        u=x+s*(w-.28)
        panel((u,z),(u+.057,z),y+.57,8,'steel')
def gate(x,z,y,label):
    col='cyan' if label=='03' else 'pink'
    for j in range(3):
        for i in range(48):
            def pt(k,r):
                a=pi*k/24
                return (x+cos(a)*r,y+1.47+sin(a)*r,z-.54+j*.135)
            q=1.44-.145*j
            face([pt(i,q),pt(i+1,q),pt(i+1,q-.084),pt(i,q-.084)],tint(col,2) if j!=1 else 'white')
    lettering('UP   /   03' if label=='03' else 'DOWN   /   02',x,y+3.2,z-.48,.45,0,col)
    ring(x,y+.015,z,1.38,.025,.11,'steel',tint(col,2))
def road(x,z,rx,rz):
    def arc(u,f,h):
        return (x+(rx+f)*cos(u),h,z+(rz+f)*sin(u))
    for i in range(144):
        for w,d,c,t in [(-2.35,2.35,'4f5963',.009),(-2.24,-2.12,'white',.02),(2.12,2.24,'white',.02),(-.057,.057,'gold',.02)]:
            if w==-.057 and i%4>=2:continue
            a=i*pi/72;b=(i+1)*pi/72
            face([arc(a,w,t),arc(a,d,t),arc(b,d,t),arc(b,w,t)],c)
def ladder(x,z,h):
    for s in [-1,1]:
        a=x+s*.67
        fin((a-.07,z),(a+.07,z),0,h+.89,'gold',.082)
    for i in range(12):fin((x-.63,z),(x+.63,z),i*.31+.11,i*.31+.18,'steel',.07)
def beam(a,b,w,c):
    # structural members with an octagonal profile in game coordinates
    from mathutils import Vector
    a,b=Vector(a),Vector(b)
    d=(b-a).normalized()
    u=d.cross(Vector((0,1,0) if abs(d.y)<.9 else (1,0,0))).normalized()
    v=d.cross(u)
    def axis(k):return (cos(k*pi*.25)*u+sin(k*pi*.25)*v)*w
    for k in range(8):
        p,q=axis(k),axis(k+1)
        face([a+p,b+p,b+q,a+q],tint(c,.81+.29*cos(k*pi*.25)))
def bands(x,y,z,r,inner,n,gap,c):
    for j in range(n):
        a=2*pi*j/n;b=2*pi*(j+1-gap)/n
        def pt(t,w):return (x+cos(t)*w,y,z+sin(t)*w)
        face([pt(a,inner),pt(b,inner),pt(b,r),pt(a,r)],c)

def district():
    if key=='trc':
        for x,z,w in [(-37,40,11),(37,40,11),(0,40,18)]:
            for s in [-1,1]:
                for k in [-1,1]:
                    yy=6.85 if z<0 else (6.9 if x==0 else 6)
                    end=(x+s*.49*w,yy-min(w*.158,3.15)*.61,z+k*(9 if z<0 else 2.39))
                    beam(end,(end[0],8 if k<0 or z<0 else yy+.09,end[2]-.85*k),.1,'steel')
        for x in [-30,29]:
            col='rust' if x<0 else 'teal'
            for j in [-1,1]:
                u=x+9.15*j;z=-30
                fin((u-1.25,z),(u+1.25,z),3.24,5.98,col,.075)
                lettering('A' if x<0 else 'B',u,5.05,z+.03,1.78)
                lettering('MUSIC   FAIR',u,4.13,z+.03,.28)
                beam((u,5.98,z),(u,7.92,z),.041,'steel')
                for k in range(-8,9):
                    a=u+k*.121
                    panel((a,z+.027),(a+.062,z+.027),3.44,3.75+.13*sin(k*1.07),'white')
        for s in [-1,1]:
            for j in range(12):
                x=s*(13.83+j*1.69)
                z=56.3-(j/11)**2*9.6
                face([(x-.34,.016,z+.43),(x+.34,.016,z),(x+.34,.016,z-.49),(x-.34,.016,z-.06)],'rust' if s<0 else 'teal')
        for a in range(8):
            t=pi*a/4
            x,z=29+11.85*cos(t),-26+11.85*sin(t)
            beam((x,6.99,z),(x,8,z),.09,'steel')
    if club:
        for x,y,z in [(0,4.2,-7),(-2,12.6,-16),(0,0,11)]:
            for j in range(4):
                r=(6.35 if y else 5.6)+.22*j
                bands(x,y+.015,z,r,r-.095,80,.28 if j%2 else 0,'703a6a' if j!=2 else '9d749d')
        for s in [-1,1]:
            for j in range(4):
                for i in range(8):
                    z=(15.08 if j%2==0 else 1.65)+.22*i
                    x=18*s
                    c='cyan' if s>0 else 'amber'
                    face([(x-1.39,j*4.2+.012,z),(x+1.39,j*4.2+.012,z),(x+1.39,j*4.2+.012,z+.046),(x-1.39,j*4.2+.012,z+.046)],c)
    flush('Landmarks and wayfinding')


def skyline():
    if club:return
    # Buildings are beyond the playable boundary, with no fill below the
    # station roofline. Opposing lanes keep their authored silhouettes.
    r={'trc':74,'hashimoto':79,'hirakata':86}[key]
    for i in range(18):
        u=i*pi/9
        x=r*sin(u)*1.24;z=r*cos(u)*1.24
        h=(15+14*sin(i*89.2)**2 if key=='trc' else 17+25*cos(34.64*i)**2)
        w=12+14*cos(i*.84)**2
        if key=='trc' and i%4==0:
            for k in [-1,1]:
                beam((x+2*k,7,z),(x+1*k,h+9,z),.52,'b45c39')
            beam((x-9,h+5,z),(x+19,h+5,z),.563,'d0794c')
            beam((x+17,h+5,z),(x+17,h-3,z),.104,'5a6271')
            beam((x-8,h+5,z),(x,h+10,z),.22,'a44a34')
            beam((x,h+10,z),(x+17,h+5,z),.22,'a44a34')
            continue
        t=math.degrees(math.atan2(x,-z))
        base=Front(x,0,z,t+19,w,h)
        c=['a2b3bf','a6b0b4','c7beb4','95a4ac'][i%4]
        for j in range(4):
            length=w if not j%2 else 13
            theta=t+19+j*90
            v=Front(*Front(x,0,z,theta,w,h).pt(0,0,6.5 if not j%2 else w/2),theta,length,h)
            v.card(0,h/2+3,length,h-6,tint(c,.79 if j%2 else 1))
            for k in range(int((h-7)/3.15)):
                y=h-1.95-k*3.15
                v.card(0,y,length-.54,1.72,'5a7689',.054)
                v.card(0,y+.5,length-.54,.47,'728da6',.068)
            for k in (-.381,-.138,.13,.378):
                v.card(length*k,h/2+3,.248 if i%3 else .62,h-6.02,c,.088)
            if i%3==1:v.card(0,h-.488,length,.421,'744839',.038)
        horizontal(x,h,z,w,13,'858c92',t+19)
    flush('Distant city')

def identity():
    if key=='hashimoto':north_exit()
    if key=='hirakata':south_exit()
    if key=='trc':
        # The exterior identity is visible over the ticket counter.
        f=Front(0,0,47.08,0,19,6)
        f.pipe(0,5.319,15.35,2.237,.16,'193344')
        f.card(0,4.358,15.35,.148,'dc562b',.209)
        f.word('T R C',0,5.633,1.38,'fff5d9',.207)
        f.word('I N D E P E N D E N T    M U S I C    F A I R',0,4.83,.233,'ffba76',.217)
        for k in [-1,1]:
            for j in range(13):
                u=k*(3+j*.327)
                v=.44+.94*cos(.734*j)**2
                f.card(u,5.38,.205,v,mix('ff7138','ffcc84',j/12),.21)
        for x in [-30,29]:
            # Short runs of directional floor tape keep suggested lanes separate
            # from the solid yellow and blue plant perimeter.
            for d in [-1,1]:
                for j in range(7):
                    horizontal(x+d*10,.012,-34+j*2.2,.26,1.243,'c06744' if x<0 else '335d72')
    flush('Station fittings and exhibition guides')

# The guard, the edge of its slab and each stair landing use a single plan.
# A concave curb cannot be filled with a radial fan, use Blender tessellation.
def urban_edge(style,y,h,p):
    warm=key=='hirakata'
    brick='b68053' if warm else 'b7a889'
    accent='186452' if warm else '147672'
    rail=style=='rail'
    face([at(a,y+h) for a in p],'d6d3c2' if rail else 'a1ada6')
    for a,b in pairs(p):
        w=hypot(b[0]-a[0],b[1]-a[1])
        if w<.001:continue
        f=Front((a[0]+b[0])/2,y,(a[1]+b[1])/2,math.degrees(math.atan2(b[1]-a[1],b[0]-a[0])),w,h)
        k=.81+.17*f.dx-.13*f.dz
        if rail:
            panel(a,b,y,y+.147,'505558')
            panel(a,b,y+.147,y+.946,tint('677982' if warm else '8c8e82',k),tint('b1c5c7' if warm else 'c9b795',k))
            panel(a,b,y+.946,y+h,'404951','d3d2c6')
            if w<.54:continue
            n=ceil(w/1.9)
            for j in range(n):
                u=w*(j/n-.5)
                if warm:
                    for s in [0,1]:
                        f.poly([(u,.17),(u+.106,.17),(u+w/n,.944),(u+w/n-.105,.944)],'c7cabe',.016 if s else -.016)
                else:
                    for s in [-1,1]:f.card(u,.54,.075,.79,'505c61',s*.016)
            continue
        panel(a,b,y,y+.27,'434a51')
        panel(a,b,y+.27,y+1.51,tint(brick,k))
        panel(a,b,y+1.51,y+1.67,accent)
        panel(a,b,y+1.67,y+h-.27,tint('cee0dd' if style=='lift' else 'daced0' if warm else 'cbd2cb',k*.84),tint(brick,k*1.13))
        panel(a,b,y+h-.27,y+h,'49555a')
        if w<.6:continue
        for off in [-.019,.019]:
            for s in [-1,1]:
                f.card((w/2-.086)*s,h/2,.094,h-.02,'464854',off)
                f.card((w/2-.085)*s,1.59,.109,.16,'ffe298',off*1.45)
            if w>2.2:
                n=ceil(w/1.54)
                for j in range(1,n):f.card(w*(j/n-.5),h*.5,.021,h*.87,'636660',off)
                f.card(0,h*.71,w*.78,.64,accent,off*1.57)
                if off>0:
                    g=f if sum(u[0]*v[1]-v[0]*u[1] for u,v in pairs(p))<0 else Front(f.x,y,f.z,f.a+180,w,h)
                    label=('S O U T H' if warm else 'N O R T H') if f.x<0 else ('K E I H A N' if warm else 'M E W E')
                    if style=='lift':label='EV'
                    g.word(label,0,h*.71,min(w*.073,.377),'edeada',.053)

def block(x,y,z,w,h,d,c,angle=0):
    f=Front(x,y,z,angle,w,h)
    p=[(u,v) for u,_,v in (f.pt(i*w,0,j*d) for i,j in [(-.5,-.5),(.5,-.5),(.5,.5),(-.5,.5)])]
    face([at(a,y) for a in p],tint(c,.61))
    face([at(a,y+h) for a in p],tint(c,1.2))
    for j,(a,b) in enumerate(pairs(p)):panel(a,b,y,y+h,tint(c,[.8,.69,1,.9][j]))

def wayboard(x,y,z,angle,w,top,main,sub,color):
    f=Front(x,y,z,angle,w,1.6)
    f.pipe(0,0,w,1.584,.114,color)
    f.card(0,-.696,w,.108,'edc655',.126)
    f.word(main,0,.209,.702,'fff6e0',.135)
    f.word(sub,0,-.377,.242,'ffdd9b',.143)
    for i in [-.38,.38]:beam(f.pt(i*w,.74),f.pt(i*w,top-y),.053,'55606a')

def window_row(f,v,width,height,n,glass,post,depth=.1):
    # Glass reflects the sky near the transom, alternating deep and pale bays.
    pitch=width/n
    for j in range(n):
        x=(j+.5-n/2)*pitch
        f.card(x,v,pitch+.01,height,tint(glass,.78+.19*cos(1.78*j)),depth)
        f.card(x,v+.227*height,pitch,height*.458,mix(glass,'b0d3d8',.46),depth+.023)
        f.card(x-pitch*.492,v,.068,height,post,depth+.048)
        if j%4==2:
            f.poly([(x-pitch*.475,v-.31*height),(x-pitch*.22,v-.31*height),
                (x+pitch*.475,v+.46*height),(x+pitch*.22,v+.46*height)],mix(glass,'e2fbff',.4),depth+.032)

def guide_board(y,h,p):
    x=sum(a for a,b in p)/len(p)
    z=sum(b for a,b in p)/len(p)
    w=max(a for a,b in p)-min(a for a,b in p)
    frame_profile(p,x,y,z,h,[(.09,1,'2d3835'),(.92,1,'435253'),(1,1,'365e57')],'d3c9b2')
    for angle in [0,180]:
        f=Front(x,y,z,angle,w,h).sub(0,0,w,h,.582)
        f.card(0,1.05,w-.29,1.49,'e1dfce',.021)
        f.word('枚方市駅',0,2.02,.255,'fffdec',.049)
        for j in range(3):
            f.card((j-1)*.498,1.09,.21,1.07,'c0b89c',.041)
            f.card(0,.67+.391*j,w-.38,.105,'aaa589',.055)
        f.card(.24,1.05,.093,1.182,'218267',.074)
        f.card(0,1.16,w-.36,.077,'218267',.092)
        f.dot(.24,1.16,.151,'de6328',.108)
        f.dot(.24,1.16,.068,'fffdea',.13)

def north_exit():
    # Looking from mewe towards the west end: the lift cap, station shops
    # to the left, cream retail frontage to the right, towers on the skyline.
    block(-27,10.47,-26,32,13.2,15.7,'ddcdb0')
    f=Front(-27,0,-18.13,0,32,27)
    for j in range(3):
        v=12+j*4.37
        window_row(f,v+1,29,2.23,17,'406657','2a3436',.37)
        f.pipe(0,v-.314,31.52,.272,.58,'a48f7d')
    block(-21,23.59,-23,11,5.2,6.95,'ad205f')
    f.word('AEON',6,26.17,2.67,'fff7fd',-1.29)
    Front(-15.45,0,-23,-90,7,5).word('AEON',0,26.17,1.89,'fff7fd')
    f=Front(-22.38,0,-17.52,0,9.93,11)
    f.pipe(0,7.62,9.91,5.25,.11,'d9b48c')
    window_row(f,6.86,9.5,3.64,6,'19404c','b7a584',.156)
    f.pipe(0,9.25,9.9,1.246,.584,'9e295b')
    f.word('AEON',0,9.29,1.11,'white',.622)
    # A long row of tinted windows below a setback, pink vertical sign.
    block(55,10.43,2,14.87,16.4,32,'cad1d2')
    f=Front(47.54,0,2,90,32,26)
    for j in range(4):
        window_row(f,12.66+j*3.52,31.62,2.58,17,'355070','6c7584',.16)
        f.pipe(0,11.13+j*3.52,32,.418,.418,'8e9eac')
    f.pipe(0,23.76,17.5,4.83,.666,'9d293c')
    f.word('mewe',0,24.05,4.12,'white',.732)
    f.word('H   A   S   H   I   M   O   T   O',0,22.081,.485,'ffddae',.743)
    f=Front(47.42,0,-4.71,90,8.92,10)
    f.pipe(0,7.71,8.76,5.42,.46,'384851')
    window_row(f,6.91,8.52,3.62,7,'285063','becbcf',.49)
    f.pipe(0,9.32,9.12,1.29,1.12,'9e293e')
    f.word('B     /     ミウィ橋本',0,9.29,.626,'white',1.154)
    # Station headhouse and the pier from the concourse to the north loop.
    block(-10,10.28,35.34,50,8,14,'b07a50')
    for x in (-21.99,9):
        block(x,9.764,33,2.15,.56,10.52,'7a573a')
    f=Front(-10,0,28.29,180,50,19)
    for v in (12.33,15.93):
        window_row(f,v,48,1.98,23,'3a474c','8c6748',.125)
        f.pipe(0,v-1.16,49,.237,.391,'754632')
    f.pipe(-10,13.34,14.2,4.8,.77,'58493f')
    f.word('橋本駅',-10,13.86,1.74,'fff6df',.824)
    f.word('H A S H I M O T O    /    JR',-10,12.32,.417,'ffdc81',.826)
    wayboard(0,8.68,28.27,180,10.2,10.2,'JR    北口','YOKOHAMA   /   SAGAMI','196048')
    wayboard(0,6.06,40.62,0,11.24,10.55,'橋本駅　北口','A   BUS   /   NORTH EXIT   /   B   mewe','135b46')
    for s in [-1,1]:
        screen(Front(9.4*s,0,40.68,0,6,4),0,6.2,6.11,2.346,'166558' if s<0 else '275090','DEPARTURES')
        for a in [-1,1]:beam((9.4*s+a*2,7.33,40.68),(9.4*s+a*2,10.55,40.68),.063,'metal')
    for x in [-13,-7,0,7,13]:
        block(x,9.43,34,.418,.44,12.92,'b6ab92')
        for i in [-1,1]:
            horizontal(x+.53*i,9.811,34,.154,12.14,'fff0b5')
    for x in [-6.1,6.1]:
        horizontal(x,.016,52,.38,22.98,'eac052')
    for x,z in [(-12,-12),(-16,16),(16,15)]:horizontal(x,5.014,z,7.65,.32,'f1c65a')
    # Transit island and glazed pyramid above the lift.
    cap=[(-1.77,-1.05),(3.77,-1.05),(3.77,5.05),(-1.77,5.05)]
    block(1,9.25,2,5.67,.366,6.34,'60574b')
    for i,(a,b) in enumerate(pairs(cap)):
        face([at(a,9.61),at(b,9.61),(1,13.74,2)],['5499ac','84bbbd','83c5c8','497b7e'][i])
        beam(at(a,9.62),(1,13.76,2),.052,'365362')
    for a in [0,90,180,270]:
        f=Front(1,0,2,a,5,9).sub(0,0,4,4,2.764 if a%180==0 else 2.46)
        f.dot(0,7.25,1.48,'454234',.03,32)
        f.dot(0,7.25,1.32,'ffedc3',.076,32)
        for j in range(12):
            t=pi*j/6
            f.dot(sin(t)*1.125,7.25+cos(t)*1.125,.066,'242832',.109,8)
        for angle,l in [(2.35,.77),(.48,1.03)]:
            beam(f.pt(0,7.25,.14),f.pt(l*sin(angle),7.25+l*cos(angle),.14),.054,'232734')
        f.card(0,3.18,3.6,.964,'194567',.135)
        f.word('BUS   /   A',0,3.18,.531,'fffde1',.178)
    # A single evergreen in the island planter is visible through the opening.
    beam((-16.75,1.19,1),(-16.75,9.22,1),.265,'493527')
    for j in range(8):
        y=3+j*1.126
        w=2.05-.196*j
        foliage(-16.75,y,1,w,2.539,w,j+9)
    for x in [-60,-72]:
        radius=6.3
        for j in range(15 if x==-60 else 17):
            y=10.4+3.05*j
            for k,v in enumerate([.06,2.64]):
                p=circle(x,1,6.89 if k else radius,14)
                belt(p,p,y+v,y+(3.11 if k else 2.64),'e4e5dc' if k else '5d737c')
            for k in range(14):
                t=pi*k/7
                xx,zz=x+radius*cos(t),1+radius*sin(t)
                beam((xx,y,zz),(xx,y+2.74,zz),.29,'d3d3c9')
        disk(p,y+3.11,'aebfc8')
    # Slender edge-lit bus-stop canopies supported off the slab.
    for j,x in enumerate([-32,-22,-5,12,26,39]):
        z=15 if x!=-5 else -12
        for k in (-1,1):block(x+k*2.35,4.429,z,.176,.169,3.92,'333b3e')
        block(x,4.213,z,6.12,.233,.52,'535860')
        horizontal(x,4.19,z,5.84,.31,'ffe19e')
    for z in (-8.56,10.33):
        for n in range(9):horizontal(-13+n*1.87-7,.023,z,1.17,.107,'fff2c4')
    for j in range(10):
        horizontal(-9,.025,21.71+j*.716,5,.326,'e5e4da')
        horizontal(18,.025,-3+j*.716,3.92,.326,'e5e4da')
    wayboard(-31,3.61,10.68,0,7.33,4.64,'A   北口バス','01   /   02    BUS TERMINAL','0e4b4f')
    flush('North rotary / headhouse, retail and clock')

def books_facade(f,n):
    # Folded projecting reading rooms, broad white reveals, roof planting.
    w=f.w
    f.pipe(0,11.89,w,23.74,.15,'243237')
    for j in range(5):
        v=2.16+j*4.75
        window_row(f,v,w-.164,4.21,n,'33474c','93a5a2',.212)
        f.pipe(0,v+2.196,w,.264,.306,'a9b9b7')
    for j in range(n):
        f.card(w*((j+.5)/n-.5),5.11,.043,9.73,'85989d',.286)
    for i in [-1,1]:
        u=w*i*.226
        for j in range(2):
            v=12.38+6.22*j+i*1.361
            span=w*(.471 if j else .381)
            dep=1.03+((i+2*j+2)%4)*.43
            f.pipe(u,v,span,5.35,dep,'d1d4cd')
            f.card(u,v,span-.328,4.78,'283538',dep+.017)
            window_row(f.sub(u,v,span,4.7,dep+.03),0,span-.504,4.43,max(3,n//2),'22393c','607474',.016)
            for s in (-1,1):f.card(u+s*(span/2-.19),v,.265,5.35,'bac9cb',dep+.147)
            f.card(u,v-2.46,span,.458,'c7ccc9',dep+.15)
            for l in range(6):
                x,y,z=f.pt(u+span*(l-2.5)*.127,v+2.61,dep*.81)
                foliage(x,y,z,.55,.83,.464,l+j*3)
    f.pipe(0,23.8,w,.374,.61,'c9d6d4')
    for j in range(n):
        x,y,z=f.pt(w*((j+.5)/n-.5),24,-.38)
        foliage(x,y,z,.76,.96,.76,j*5)
    if w>14:
        f.pipe(0,8.513,9,1.718,.57,'222829')
        f.word('枚方 T-SITE',0,8.6,.916,'f3f4ed',.619)
        f.pipe(0,5.179,13,.51,1.96,'a8b6b7')

def south_exit():
    # The public footbridge faces the gap between the two older and newer
    # south-square retail buildings, with two moving buses passing underneath.
    block(14,12.97,51.5,19.93,10.84,10.96,'394442')
    books_facade(Front(14,0,45.72,180,20.48,24),16)
    books_facade(Front(3.67,0,51.5,90,11.06,24),9)
    books_facade(Front(14,0,57.38,0,20.44,24),15)
    block(-25.5,12.95,51.5,14.8,6.24,10.88,'856b52')
    for f in [Front(-25.5,0,45.64,180,14.95,20),Front(-17.67,0,51.5,-90,11.1,20)]:
        f.pipe(0,9.66,f.w,19.31,.22,'876948')
        for i in range(5):
            window_row(f,i*3.53+1.78,f.w-.34,2.256,10,'625e51','856f58',.274)
        for i in range(12):f.pipe(f.w*((i+.5)/12-.5),9.13,.172,17.56,.442,'b39367')
        f.pipe(0,18.424,f.w,1.47,.662,'ab502a')
        f.word('ひらかたサンプラザ',0,18.473,1.044,'fff1c0',.7)
        f.pipe(0,4.28,f.w,.46,.91,'acaa92')
    flush('South plaza / T-SITE and Sun Plaza')
    # Two trackbeds fork east towards the main line and Katano line.
    # These are the upper silhouette of the station, outside the combat floor.
    for z,s,heading in [(-17,-1,-17),(-4,1,24)]:
        block(-32,12.98,z,106,1.36,9,'9d9991')
        end=21
        a=math.radians(heading)
        for j in range(6):
            u=(j+.5)*12.8
            x=end+u*cos(a);v=z+u*sin(a)
            block(x,13.07,v,12.89,1.46,7.6,'a1a098',heading)
            block(x,14.54,v,12.89,.38,7.94,'4e5050',heading)
            if s>0 and j<3:
                block(x,14.95,v,12.51,3.5,3.548,'dedec9',heading)
                for t in [heading,heading+180]:
                    f=Front(x,14.95,v,t,12,3.4).sub(0,0,12,3.4,1.776)
                    f.card(0,.54,12.51,1.09,'17674e')
                    f.card(0,1.19,12.51,.174,'8baf38')
                    window_row(f,2.31,11.87,1.46,11,'202d37','4a6056',.028)
                    for k in [-4,0,4]:
                        f.card(k,1.53,1.45,2.86,'a8b7af',.105)
                        for u in (-.344,.344):
                            f.card(k+u,2.114,.49,1.116,'36474a',.125)
                        f.card(k,1.53,.056,2.86,'324944',.143)
                block(x,18.44,v,9.6,.289,1.85,'627475',heading)
            beam((x,14.46,v-3.71),(x,20.42,v-3.71),.096,'5c5d62')
            beam((x,20.42,v-3.71),(x,20.42,v+3.71),.096,'5c5d62')
    # Flared caps and crossbeams on the two rows of viaduct supports.
    for x,z in [(48,11),(30,5.9),(-26,1.45)]:
        block(x,12.35,z,3.84,.85,4.81,'7d817e')
        for s in [-1,1]:
            beam((x,10.58,z),(x+1.55*s,12.56,z),.236,'707577')
    for x in [-21,22,46]:
        block(x,11.92,-9.68,2.34,1.12,23.09,'9b9e96')
    block(39,10.73,4.18,37.88,3.79,1.764,'59544a')
    # Station fascia, skylit central ticket lobby, white mall fins on the east.
    block(-4,10.15,1.03,48,5.56,4.88,'e2dfcc')
    f=Front(-4,0,3.52,0,48,16)
    window_row(f,13.35,47.96,3.39,29,'394e51','829a9d',.067)
    f.pipe(0,11.197,48,1.51,.24,'295444')
    f.pipe(0,10.54,48,.168,.35,'c6d73e')
    f.pipe(-3,13.15,17,4.76,.73,'23393a')
    f.word('枚方市駅',-3,13.84,1.87,'fffbe8',.762)
    f.word('K E I H A N      H I R A K A T A S H I',-3,12.15,.451,'ceeaa8',.785)
    for x in range(-24,21,5):block(x,10.19,-9,1.18,2.795,21,'939b97')
    for j in range(6):
        horizontal(-3,12.89,-17+j*3,47,.19,'fff5c1')
    wayboard(-7,8.721,3.71,0,9.15,10.64,'中央改札','CENTRAL  GATE','25483e')
    wayboard(-7,8.721,-3.6,180,8,13.05,'南口  /  T-SITE','SOUTH    EXIT','3f5543')
    wayboard(15,8.775,-11,90,7.62,13.1,'東改札','EAST   GATE    /    B','176c63')
    wayboard(35,8.812,2.64,0,9.21,13.52,'B    枚方モール','EAST    GATE','214858')
    wayboard(-32,3.61,2.35,0,7,12.97,'A   南口','SOUTH   /   BUS','1f4e3d')
    # The east gate is recessed into a glazed, stepped wedge.
    block(39,12.96,-8,37.92,1.78,26.1,'cdc8b5')
    for j in range(14):
        x=21+j*2.68
        block(x,10.63,3.7+j*.11,1.4,4.745,.53,'f2f0df',-18)
    f=Front(39,0,5.75,0,37,5)
    f.pipe(0,13.005,13.24,3.32,.195,'f3f2e7')
    f.word('H I R A K A T A     M A L L',0,13.05,.796,'984034',.231)
    for x in [-15,-3,29,43]:
        for z in [-3,-12]:
            block(x,4.436,z,5.2,.191,.492,'595b53')
            horizontal(x,4.416,z,5.08,.32,'ffe8ac')
    for j in range(5):
        x=25+j*5
        block(x,11.24,-10,.8,1.77,24,'acb1a6')
        horizontal(x,11.18,-10,.22,21.4,'fff6d7')
    for x in [-9.43,-4.57]:
        horizontal(x,5.014,23.6,.294,36.45,'e7c052')
    for x in [-10.82,-3.18]:
        for z in (14,24,35):
            beam((x,6.068,z),(x,9.48,z),.079,'707778')
            u=x+(.41 if x<-7 else -.41)
            beam((x,9.48,z),(u,9.72,z),.084,'969a95')
            horizontal(u,9.62,z,.49,.245,'fff8c2')
    # Roof-mounted signage and colour-coded lane edging are kept off the sightlines.
    for x in (-34, -28):
        for j in range(7):horizontal(x,.017,6+j*.76,3.12,.364,'f5ebc8')
    for z in [-16,-6]:
        for j in range(5):
            x=32+j*1.85
            horizontal(x,5.021,z,1.168,.115,'ecbf6d')
    # Shallow glazed wedge over the south landing.
    for i in (-1,1):
        for j in range(4):
            def p(k,d):return (-7+k*i*1.66,11.77-.851*k,45.44+d*2.27)
            face([p(j,-1),p(j,1),p(j+1,1),p(j+1,-1)],'6c9396' if j%2 else '99b3b0')
            for d in [-1,1]:beam(p(j,d),p(j+1,d),.093,'bbbcba')
    for x in (-13.55,-.45):
        for z in (43.25,47.66):beam((x,5,z),(x,8.52,z),.132,'a6aa9f')
    for x in [-20,6]:
        for j in range(6):horizontal(x,.026,37+j*.86,3.33,.42,'dfe6d8')
    flush('Keihan / elevated tracks and pedestrian deck')

def build(data):
    global paint,colors,verts,faces,club,key,lamps,bvh,jp
    bpy.ops.wm.read_factory_settings(use_empty=True)
    key=data['id'];club=key=='womb'
    bpy.context.scene['arena']=key
    material.cache_clear();floorlight.cache_clear()
    # Convert local Japanese type to outlines, so the .blend is portable.
    font=(Path(job)/'signs.ttf').resolve()
    jp=bpy.data.fonts.load(str(font))
    paint=material(None)
    verts=[];colors=[];faces=[]
    lamps=[p for p in data['features'] if p[0] in ('disc','rig')]
    bvh=occluders(data)
    for v in data['plates']:slab(*v)
    for v in data['shells']:facade(*v)
    # Keep each breakable prop (including separate text outlines) in one batch.
    targets={item:i+1 for i,item in enumerate(data.get('busItems',[]))}
    for i,v in enumerate(data['items']):
        if i in targets:
            before=set(bpy.context.scene.objects)
            contact_shadow(v[3])
        furniture(*v);flush((v[6] if len(v)>6 else v[2])+' / '+v[4])
        if i in targets:
            for obj in set(bpy.context.scene.objects)-before:obj['bus_target']=targets[i]
    for v in data['risers']:stair(*v);flush('Stairs')
    district();skyline();identity()
    for v in data['words']:lettering(*v)
    features=dict(disc=disc,arch=arch,organ=stage_wave,live=live_wall,rig=hall_rig,banner=banner,gate=gate,ladder=ladder,road=road)
    for kind,*args in data['features']:
        features[kind](*args)
        flush(kind.title())
    outlines=[o for o in bpy.context.scene.objects if o.type=='FONT' and o.data.font==jp]
    if outlines:
        for obj in outlines:obj.select_set(True)
        bpy.context.view_layer.objects.active=outlines[0]
        bpy.ops.object.convert(target='MESH')
        bpy.ops.object.select_all(action='DESELECT')
    bpy.data.fonts.remove(jp)
    for screen in bpy.data.screens:
        for area in screen.areas:
            if area.type=='VIEW_3D':
                view=area.spaces.active
                view.shading.color_type='VERTEX';view.shading.light='FLAT'
                view.region_3d.view_distance=54
    bpy.context.preferences.filepaths.save_version=0
    folder=ROOT/'art'/'rebuild';folder.mkdir(exist_ok=True,parents=True)
    bpy.ops.wm.save_as_mainfile(filepath=str(folder/(key+'.blend')),compress=True)

def export():
    scene=bpy.context.scene
    name=scene['arena']
    groups=defaultdict(lambda:({},[]))
    graph=bpy.context.evaluated_depsgraph_get()
    pack=struct.Struct('<hhhbbbBBB').pack
    for source in scene.objects:
        if source.hide_render or source.type not in ('MESH','FONT','CURVE'):continue
        obj=source.evaluated_get(graph)
        mesh=obj.to_mesh()
        mesh.transform(obj.matrix_world)
        mesh.calc_loop_triangles()
        col=mesh.color_attributes.get('Paint')
        base=mesh.materials[0].diffuse_color if mesh.materials and mesh.materials[0] else (.5,.5,.5,1)
        pts=[]
        for v in mesh.vertices:
            x,z,y=v.co
            c=col.data[v.index].color if col else base
            pts.append((round(x*200),round(y*200),-round(z*200),*(min(255,round(160*sqrt(max(0,ch)))) for ch in c[:3])))
        skyline_mesh=source.name=='Distant city'
        target=source.get('bus_target',0)
        for tri in mesh.loop_triangles:
            indices=[pts[i] for i in tri.vertices]
            x,y,z=indices[0][:3]
            key=('sky',x<0,z<0) if skyline_mesh else (x//4800,z//4800,(y+10)//840 if name=='womb' else 0)
            buf,out=groups[target if target else key]
            nx,nz,ny=tri.normal
            n=(round(127*nx),round(127*ny),-round(127*nz))
            for x,y,z,r,g,b in indices:
                p=pack(x,y,z,*n,r,g,b)
                out.append(buf.setdefault(p,len(buf)))
        obj.to_mesh_clear()
    blob=bytearray(struct.pack('<I',len(groups)))
    # High nine bits of the vertex count store a 1-based bus target (0 = static).
    for key,(buf,out) in groups.items():
        target=key if isinstance(key,int) else 0
        assert 0<=target<=256 and len(buf)<1<<23
        blob.extend(struct.pack('<II',(target<<23)|len(buf),len(out)))
        blob.extend(b''.join(buf))
        blob.extend(struct.pack('<%dI'%len(out),*out))
    # Simplify once, after quantization and light baking, per original tile.
    blob,before,after=optimize_architecture(blob)
    data=gzip.compress(blob,compresslevel=5,mtime=0)
    (ROOT/'public'/'architecture'/(name+'.bin')).write_bytes(data)
    print(name,len(groups),'batches',before,'->',after,'triangles',len(data),'bytes',flush=True)

job,*names=sys.argv[sys.argv.index('--')+1:]
if job=='export':
    export()
else:
    for name in names:
        build(json.loads((Path(job)/(name+'.json')).read_text(encoding='utf8')))
        export()
