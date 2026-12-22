# Original arenas. Coordinates in metres (east, south); heights from plaza level.
from pathlib import Path
import json, math, sys
from math import sin,cos,pi
from shapely import box, Polygon, Point, LineString, union_all, get_parts, set_precision, constrained_delaunay_triangles, normalize
from shapely.affinity import rotate,scale
ROOT=Path(__file__).resolve().parents[1]
def r(x,z,w,d):return box(x-w/2,z-d/2,x+w/2,z+d/2)
def soften(poly,n):
    return poly.buffer(-n,quad_segs=4).buffer(n,quad_segs=4)
def hall(x,z,w,d,rad=2):return soften(r(x,z,w,d),min(w*.46,d*.46,rad))
def oval(x,z,w,d,n=7):return scale(Point(x,z).buffer(1,quad_segs=n),w/2,d/2)
def lane(w,*points):return LineString(points).buffer(w/2,quad_segs=4)
def merge(*p):return union_all(p)
def clean(p):return set_precision(p,.005).simplify(.015,preserve_topology=True)
def rings(p):
    def points(r):return [[round(x,4),round(z,4)] for x,z in list(r.coords)[:-1]]
    return [points(p.exterior)]+[points(t) for t in p.interiors]
def parts(p):
    for sub in get_parts(p):
        if sub.geom_type=='Polygon' and sub.area>.0001:yield sub
def prepare_type(dst):
    # Variable fonts otherwise open at their thinnest weight in Blender.
    # Only the final sign outlines travel with the stage.
    import os
    source=Path(os.environ.get('BOMBER_JP_FONT','C:/Windows/Fonts/NotoSansJP-VF.ttf'))
    from fontTools.ttLib import TTFont
    from fontTools.varLib.instancer import instantiateVariableFont
    font=TTFont(source)
    if 'fvar' in font:instantiateVariableFont(font,{'wght':800},inplace=True)
    font.save(dst/'signs.ttf')

def init(key,w,d):
    global scene,spec,keyname,domain
    keyname=key
    domain=r(0,0,w,d)
    scene=dict(id=key,plates=[],shells=[],items=[],risers=[],words=[],features=[])
    spec=dict(size=[w,d],overview=[],shapes=[],ramps=[],sites=[],marks=[],lanes=[],gates=[],doors=[],ladders=[],ducts=[])
def collider(poly,lo,hi,kind):
    for part in parts(poly):
        a,b,c,d=part.bounds
        poly_rings=rings(part)
        if abs((c-a)*(d-b)-part.area)<.00001:poly_rings=[]
        spec['shapes'].append([kind,*[round(v,4) for v in (a,b,c,d,lo,hi)],poly_rings])
def tile(poly,lo,hi,kind):
    # Smaller footprints avoid a map-wide query for every point on the floor.
    a,b,c,d=poly.bounds
    for i in range(math.floor(a/10),math.ceil(c/10)):
        for j in range(math.floor(b/10),math.ceil(d/10)):
            collider(poly.intersection(box(i*10,j*10,i*10+10,j*10+10)),lo,hi,kind)
def plate(poly,y,style,thickness=.22,kind='surface'):
    p=clean(poly)
    if kind:tile(p,y-thickness,y,kind)
    if kind=='surface' and y>0 and keyname!='womb':
        for q in parts(p):spec['overview'].append(['overhead',y,rings(q)])
    triangles=[]
    pitch=1.35 if keyname=='womb' else 2
    if style.endswith(' roof'):pitch*=2
    a,b,c,d=p.bounds
    for i in range(math.floor(a/pitch),math.ceil(c/pitch)):
        for j in range(math.floor(b/pitch),math.ceil(d/pitch)):
            square=box(i*pitch,j*pitch,(i+1)*pitch,(j+1)*pitch)
            if p.contains(square):
                u,v,w,k=rings(square)[0]
                triangles.extend([[u,v,w],[w,k,u]])
            else:
                for q in parts(p.intersection(square)):
                    for tri in get_parts(constrained_delaunay_triangles(q)):
                        triangles.append(rings(tri)[0])
    scene['plates'].append([y,thickness,style,triangles,[rings(q) for q in parts(p)]])
def shell(air,base,h,style,roof=True,cut=None,foot=True):
    air=clean(air)
    back=domain.difference(air)
    tile(back,base,base+h,'envelope')
    if base>=0:
        for q in parts(back):spec['overview'].append(['building',base,rings(q)])
    # Keep one continuous silhouette; no separate boxes at corners.
    for q in parts(air):
        scene['shells'].append([base,h,style,rings(q)])
    if foot:plate(domain if cut is None else domain.difference(cut),base,style)
    if roof:plate(air,base+h+.18,style+' roof',.18,'roof')
def bus_target():
    # Mesh ownership follows the plan, including labels and trim added in Blender.
    # One ground-level item per bit. Never remove the station shell or deck.
    spec.setdefault('busTargets',[]).append(len(spec['shapes'])-1)
    scene.setdefault('busItems',[]).append(len(scene['items'])-1)
def fixture(model,x,z,w,d,h,style,angle=0,y=0,radius=1,tag=''):
    # Use the same rim for the baked silhouette, overhead map and collision.
    if model in ('speaker','case','container','rack','kiosk','locker','gatehouse','booth','boxoffice','shop','books','bus'):
        radius=min(radius,.43 if model in ('bus','boxoffice','gatehouse','shop') else .21)
    if model=='vehicle':radius=.82
    if model in ('bar','deck','mixer','console','desk','marquee'):radius=min(radius,.82)
    radius=min(radius,w*.46,d*.46)
    poly=clean(rotate(hall(x,z,w,d,radius),angle))
    if model=='vehicle':
        # Stepped collision follows the bonnet and both sloped windshields.
        collider(poly,y,y+h*.565,'cover')
        for low,high,inset in [(.565,.71,.765),(.71,.84,.682),(.84,1,.59)]:
            upper=clean(rotate(hall(x,z,w*inset,d*(.62+.45*inset),.48),angle))
            collider(upper,y+h*low,y+h*high,'cover')
    else:
        collider(poly,y,y+h,'cover')
    scene['items'].append([y,h,style,rings(poly)[0],tag,angle,model,[x,z,w,d,radius]])
    if keyname=='hirakata' and y==0 and model in ('column','grove','terrace','timber','books'):
        bus_target()
def column(x,z,y,h,style='steel',diam=1.1):
    fixture('column',x,z,diam,diam,h,style,0,y,diam/2)
def wall(poly,base,h,style='metal'):
    for q in parts(clean(poly)):
        collider(q,base,base+h,'building')
        scene['items'].append([base,h,style,rings(q)[0],'',0])
        if keyname=='hirakata' and base==0 and style=='pier':bus_target()
def ramp(x,z,w,d,y,rise,direction,axis='z'):
    a,b,c,e=r(x,z,w,d).bounds
    spec['ramps'].append([a,b,c,e,y,rise,direction,axis])
    scene['risers'].append(spec['ramps'][-1])
    return box(a,b,c,e)
def mark(id,name,x,z,y=0,yaw=0):spec['marks'].append([id,name,x,z,y,yaw])
def route(name,*points):spec['lanes'].append([name,points])
def sign(label,x,y,z,size,rot=0,style='white'):scene['words'].append([label,x,y,z,size,rot,style])
def feature(name,*args):scene['features'].append([name,*args])
def spawn(at,ct):
    spec['start']=[at,ct]
    mark('entry','攻撃側',*at)
    mark('ct','守備側',*ct)
def site(id,name,x,z,y,w,d):
    area=clean(hall(x,z,w,d,2.5))
    spec['sites'].append([id,name,x,z,y,rings(area)[0]])
    mark(id.lower(),name,x,z+1.8,y)
    scene['items'].append([y,.018,'outline'+id,rings(area)[0],'',0])
def finish(camera,look):
    spec['camera']=[camera,look]
    dst=ROOT/'public'/'architecture'
    dst.mkdir(parents=True,exist_ok=True)
    (dst/(keyname+'.js')).write_text('// Generated by scripts/rebuild-plans.py\nexport default '+json.dumps(spec,ensure_ascii=False,separators=(',',':'))+';\n',encoding='utf8')
    (Path(sys.argv[1])/(keyname+'.json')).write_text(json.dumps(scene,ensure_ascii=False,separators=(',',':')),encoding='utf8')
    print(keyname,len(spec['shapes']),len(scene['plates']),len(scene['items']))

def club():
    init('womb',50,62)
    H=4.2
    # A raked dance hall with a rounded proscenium. The only cross-storey
    # view is the 3F sound desk. The sub hall occupies the north mezzanine.
    void=hall(0,-7,20,16,5)
    runs=[merge(*(r(s*x,9,3,10) for s in (-1,1))) for x in [20,16,20]]
    for level in range(4):
        y=level*H
        south=level%2==0
        if level==0:
            air=merge(hall(0,24,24,11,4),oval(0,10.5,21,16),
                lane(5,(0,20),(-6,16),(-6,12)),lane(5,(0,20),(6,16),(6,12)),
                lane(4,(0,8),(0,2.5)),r(0,2,5,3))
            for s in (-1,1):
                air=air.union(lane(3.9,(s*8,24),(s*15,23),(s*18,17))).union(lane(3.6,(s*8,10),(s*11,14),(s*15,17)))
            fixture('bar',0,11,8.4,4.7,2.15,'walnut',-12,0,2.28,'MIX BAR')
            fixture('marquee',0,21.6,6,2.5,2.78,'plum',0,0,1,'WOMB')
            feature('disc',0,3.61,11,5.6,'amber')
            mark('bar','1F ミックスバー',-5.7,10)
        elif level==1:
            air=merge(hall(0,-7,22,20,6),hall(0,-20,10,8,3),
                lane(4.4,(-17,1),(-12,1),(-7,-4)),
                lane(4.2,(18,1),(13,-1),(13,-10),(8,-12)),
                lane(3.8,(-16,1),(-16,-15),(-8,-20),(0,-20)),
                lane(3.5,(0,-21),(14,-21),(17,-15),(13,-10)))
            # The east approach used to meet the hall along its full length.
            # Return the acoustic lining at the two jambs, leaving a short
            # sightline to the DJ booth before the dance floor opens up.
            air=air.union(box(-14.5,-1.78,-7,2.8)).difference(merge(
                box(-14,-5.72,-9.32,-1.78),box(-11.42,1.68,-8,3.45),
                box(9.37,-10.06,11.32,.53),box(8.7,-16,13.2,-13.6)))
            fixture('mixer',0,-14,9,2.4,2.02,'plum',0,y,1,'MAIN  /  A')
            fixture('speaker',-5.5,-6,3,3.3,2.36,'ink',0,y,.135)
            fixture('seat',5.2,-9,3.6,2.2,1.32,'plum',-32,y,1.02)
            site('A','A / 2F メインフロア',0,-7.5,y,11,9)
            feature('disc',0,11.85,-7,7.9,'cyan')
            feature('organ',0,5.1,-15.6,12,5.8,'pink')
            mark('side','2F バックステージ',-15.5,-12,y)
        elif level==2:
            air=merge(hall(0,23.5,23,11,4),hall(0,11,21,14,5),
                lane(4,(-17,16),(0,11),(17,16)),
                lane(5,(0,23),(0,7),(0,2)),hall(0,3.15,9,5.15,1.1),
                lane(4,(-7,24),(-16,21),(-18,16)),lane(4,(7,24),(16,21),(18,16)))
            fixture('console',0,12,6.6,4.5,2.6,'plum',-14,y,1.8,'CONTROL')
            mark('balcony','3F 音響卓',0,2.55,y)
            # Keep the guard rail above the lip and the doorway below the ceiling.
            wall(r(0,1.105,8,.18),y,.98,'gold')
            air=air.union(void)
            # Slit only above the desk, no other open edges of the atrium.
            feature('disc',0,y+3.45,12,5.3,'pink')
        else:
            air=merge(oval(-2,-16,25,20),hall(-2,-17,20,15,4),
                lane(4.2,(-18,1),(-12,1),(-10,-7),(-7,-12)),
                lane(4,(18,1),(16,-6),(8,-9),(7,-14)),
                lane(3.5,(-17,1),(-18,-19),(-11,-24),(-6,-21)),
                lane(3.6,(16,-5),(16,-20),(11,-25),(2,-23)),
                lane(4,(-7,-7),(0,-3),(8,-9)))
            # The gate alcove is approached from the east leg.
            air=air.union(r(15,-23,6,8))
            # A squared wall on the lounge side of each turn. Rebuild the
            # centre divider instead of leaving the old pointed sliver.
            air=merge(air,hall(-1.1,-5.48,16.69,7.8,2.1),box(5.8,-13.3,9.5,-7.75))
            air=air.difference(merge(
                box(-15,-12.56,-10.44,-9.78),
                box(6.58,-9.82,8.46,-4.57),box(8.87,-20.31,12.86,-13.16),
                hall(-1.55,-6.97,9.82,2.84,.12),
                box(-7.1,-9.84,-5.28,-5.55)))
            fixture('mixer',-2,-22.4,8.2,2.25,1.9,'ink',0,y,.99,'B / AFTERHOURS')
            fixture('speaker',-7.4,-15.5,2.8,4,2.35,'ink',0,y,.135)
            fixture('seat',3.4,-13,2.7,3.8,1.45,'plum',28,y,1.23)
            site('B','B / 4F サブフロア',-2,-16,y,11,9)
            feature('disc',-2,y+3.44,-16,8,'pink')
            feature('organ',-2,y+.18,-23.64,11,3.4,'cyan')
            mark('lounge','4F ラウンジ',14.5,-7,y)
        for s in [-1,1]:
            air=air.union(r(18*s,16.4 if south else 1.6,8,4.8))
            if level<3:
                ramp(s*([20,16,20][level]),9,3,10,y,H,-1 if south else 1)
            x=s*(20 if level!=2 else 16)
            mark('s'+('1' if s<0 else '2')+'-'+str(level+1),str(level+1)+'F '+('西階段' if s<0 else '東階段'),x,16 if south else 2,y)
            # Landing plaques are mounted high on the end walls.
            sign(('S1' if s<0 else 'S2')+'  /  '+str(level+1)+'F',s*18,y+2.91,18.78 if south else -.78,.48,180 if south else 0,'cyan' if s>0 else 'amber')
        cut=runs[level-1] if level else Polygon()
        if level<3:air=air.union(runs[level])
        air=air.union(cut)
        if level==1:void=void.intersection(air)
        if level==2:cut=cut.union(void)
        shell(air,y,H,['walnut','ink','plum','midnight'][level],False,cut)
    plate(domain,16.8,'ink roof',.22,'roof')
    for id,entry,exit in [('lift',[.5,1.5,0],[6.5,11.5,8.4]),('return',[15.5,-26.5,12.6],[.5,-21.5,4.2])]:
        spec['gates'].append([id,entry,exit])
        mark(id,'転送ゲート '+('1F → 3F' if id=='lift' else '4F → 2F'),entry[0],entry[1]+1.3,entry[2])
        feature('gate',*entry,'03' if id=='lift' else '02')
    route('S1 / 西階段',(-5,24),(-15,23),(-20,16))
    route('S2 / 東階段',(5,24),(15,23),(20,16))
    spawn((0,26,0),(0,25,8.4))
    finish([6.2,5.9,.3],[-1,7.75,-11])

def market():
    init('trc',112,134)
    fore=merge(hall(0,53,102,23,7),hall(0,43,86,12,5))
    # Left wing has a serpentine public entrance, right wing a freight lock.
    west=merge(hall(-30,-28,34,27,7),hall(-30,-10,13,16,3.5),
       lane(8,(-38,48),(-38,29),(-23,19),(-23,8),(-36,3),(-36,-6),(-30,-9)),
       lane(6.5,(-38,-6),(-43,-6),(-43,-23)))
    east=merge(oval(29,-26,35,31),hall(30,-10,15,12,4),
       lane(8.5,(36,47),(39,31),(23,24),(23,9),(34,1),(34,-11)),
       lane(6,(25,-9),(21,-12),(21,-20)))
    center=merge(hall(0,28,16,23,4),oval(0,2,24,27),lane(8,(0,45),(0,32),(4,22),(-3,12),(0,4)),
       lane(7,(0,0),(-4,-14),(3,-26),(0,-44)))
    cross=merge(lane(5.5,(-29,22),(0,22),(26,22)),
       lane(6,(-27,-24),(-16,-17),(-3,-17)),lane(6,(0,-21),(13,-21),(21,-25)))
    north=merge(hall(0,-54,26,15,5),lane(8,(-32,-34),(-28,-49),(-8,-53),(0,-53),(0,-39)),
       lane(7,(0,-55),(21,-55),(34,-45),(34,-33)))
    duct=merge(lane(3.4,(-36,4),(-44,4),(-48,1),(-48,-12),(-43,-12)),r(-44,-12,5,5))
    service=merge(lane(5,(36,33),(47,33),(47,16)),lane(5,(40,-32),(47,-32),(47,-22)))
    air=clean(merge(fore,west,east,center,cross,north,duct,service))
    # Underground load-in tunnel. Both ramps sit entirely inside their shafts.
    down=ramp(47,22,4,10,-4,4,1)
    up=ramp(47,-21,4,10,-4,4,-1)
    sub=merge(lane(5,(47,17),(47,11),(40,5),(40,-8),(47,-13),(47,-16)),down,up)
    air=merge(air,up,down)
    # Offset the two thresholds. The return on the west hides the gallery
    # and the one on the east hides the freight exit. Keep the links usable.
    air=air.difference(merge(
        box(-37.2,-19.2,-31.64,-13.5),box(-25.25,-16.26,-21,-12.6),
        box(-21.35,-25.5,-16,-20.42),
        box(22,-18.26,25.02,-12.19),box(31.88,-17.52,44,-12.85),
        box(10.27,-26,18.46,-22.29)))
    shell(sub,-4,4,'slate',False)
    shell(air,0,8,'market',False,down.union(up))
    plate(domain.difference(fore),8.2,'market roof',.2,'roof')
    # A ladder outside the narrow part of the duct leads to a real gallery.
    plate(r(-43,-22,7,17),3.6,'bronze')
    wall(r(-43,-13.58,7,.16).difference(r(-44,-13.58,3,1)),3.6,1,'steel')
    wall(r(-39.6,-18.5,.2,10),3.6,1,'steel')
    wall(r(-48,-5.5,3.45,7),1.35,2.25,'steel')
    spec['ducts'].append([-49.71,-9,-46.29,-2,0])
    spec['ladders'].append(['L1',-44,-12.8,3.6,-44,-14.5])
    feature('ladder',-44,-12.91,3.6)
    # Roll-up shutters across the two side connectors.
    for i,x in enumerate([-14,14]):
        spec['doors'].append(['S'+str(i+1),x,22,5.5])
        wall(r(x,22,.45,5.5),2.9,5.1,'steel')
    fixture('boxoffice',0,49,24,5.4,4.15,'teal',0,0,2.3,'SOUND    MARKET')
    for s in (-1,1):
        color='amber' if s<0 else 'cyan'
        fixture('booth',26*s,51+s*3,11,3.35,2.75,'rust' if s<0 else 'teal',s*24,0,1.5,'V I N Y L')
        feature('arch',s*37,40,11,6,6,color)
        feature('banner',s*37,5.25,41.5,'HALL    '+('A' if s<0 else 'B'),color)
        column(40*s,48,0,5,'steel',1.2)
        for j in range(2):fixture('case',(25.91 if s<0 else 26.16)*s,12+j*4,2.24,2,1.42,'rust' if s<0 else 'teal',0,0,.06)
    feature('arch',0,40,18,6.9,6,'amber')
    feature('banner',0,6,42,'T R C    /    0 3','white')
    # Listening islands on the tangents of two differently shaped halls.
    fixture('booth',-36,-25.7,3.2,6.6,2.6,'rust',0,0,1.35,'A')
    fixture('booth',-23,-32,7,3.3,2.78,'teal',23,0,1.1,'RECORDS')
    fixture('desk',-30,-37,6.3,2.3,1.3,'oak',0,0,1,'AUDIO')
    fixture('desk',-26.36,-22.3,5,2.5,1.32,'rust',0)
    fixture('case',22,-31,4,5,2.15,'teal',20)
    fixture('container',35,-24.25,3.85,7,2.87,'plum',0)
    fixture('case',27.3,-21.75,5,2.4,1.27,'teal',0)
    fixture('stage',29,-36,11,3.4,1.25,'ink',0,0,1.6,'LIVE    B')
    feature('live',29,.6,-38,12,5.85,'cyan')
    feature('rig',29,6.9,-26,12,'cyan')
    feature('arch',-30,-28,29,6.85,21,'amber')
    feature('banner',-30,5.1,-34,'A   /   RECORD  FAIR','amber')
    feature('banner',29,5.3,-33,'B   /   LIVE  SHOW','cyan')
    for x,z in [(-1,32),(-2,19),(3,7),(-4,-3)]:fixture('rack',x,z,6,2.6,2.52,'teal',23 if x>0 else -26)
    feature('rig',0,6.45,2,8,'amber')
    site('A','A / レコード市',-30,-28,0,17,14)
    site('B','B / ライブホール',29,-26,0,17,14)
    spawn((0,59,0),(0,-56,0))
    for p in [('a-vestibule','西前室',-30,-10),('b-vestibule','東前室',31,-7),('mid','下MID',0,1),('upper-mid','上MID',2,-26),('stage','ライブ前',29,-32),('backstage','楽屋側',30,-47),('heaven','A ギャラリー',-43,-20,3.6),('basement','地下搬入路',40,0,-4),('duct-a','ダクト手前',-48,0)]:mark(*p)
    route('西口',(-16,58),(-36,48),(-38,30),(-23,19))
    route('総合受付',(14,57),(15,43),(0,40),(3,32))
    route('東搬入口',(22,60),(37,46),(39,31),(23,24))
    finish([-19,1.75,60],[-35,3.3,40])

def concourse(p,stairs,doors=()):
    # An unbroken curb on the open edges. Cut each stair mouth from the
    # same perimeter used by rendering, collision and the overhead map.
    p=clean(p)
    plate(p,5,'paving',.41)
    cuts=[ramp(x,z,w,d,0,5,way,axis) for x,z,w,d,way,axis in stairs]
    openings=merge(*cuts,*doors).buffer(.4,join_style='mitre')
    rim=clean(p.difference(p.buffer(-.225,join_style='mitre')).difference(openings))
    # Split closed rings into strips so no collider drops an inner contour.
    for q in parts(rim):
        if q.interiors:
            x0,z0,x1,z1=q.bounds
            for left,right in [(x0-1,(x0+x1)/2),((x0+x1)/2,x1+1)]:
                wall(q.intersection(box(left,z0-1,right,z1+1)),5,1.08,'rail')
        else:wall(q,5,1.08,'rail')
    for poly in cuts:
        assert p.intersection(poly).area<.001
        assert p.boundary.intersection(poly).length>=4.8
    return p

def station():
    # Track axis runs east/west. JR at the south lip, AEON to the north
    # west, the chamfered end of mewe to the east. West is screen left.
    init('hashimoto',126,138)
    entry=merge(hall(0,53,39,25,3),hall(0,40,60,15,3))
    forecourt=hall(-1,6,97,48,6)
    west=merge(lane(9,(-24,40),(-38,35),(-53,24),(-53,0),(-42,-5)),
        lane(7,(-46,2),(-53,-13),(-48,-25),(-33,-25),(-32,-11)))
    east=merge(lane(10,(21,40),(34,35),(34,22)),lane(7,(33,35),(53,25),(53,2),(41,-6)),
        lane(8,(53,7),(54,-19),(39,-21),(34,-16)))
    north=merge(hall(0,-51,29,19,4),lane(9,(-48,-23),(-48,-36),(-27,-46),(-7,-48),(22,-46),(37,-30),(37,-9)),
        lane(8,(-25,-25),(-18,-25),(-18,-42)),lane(10,(-12,-13),(-12,-33),(-2,-40),(0,-49)),
        lane(7,(0,-43),(0,-28),(12,-21),(12,-11)),lane(8,(12,-22),(21,-26),(34,-22)))
    # A sheltered return past the north shops. The two solid blocks break
    # sight between the rotary and the loading street.
    air=merge(forecourt,entry,west,east,north,r(0,27,20,20),r(34,27,12,18),r(31,-22,9,32))
    shell(air,0,10.5,'stone',False)
    plate(merge(r(0,54,44,30),r(0,37,56,12),r(53,12,13,42),r(-47,-29,19,17)),10.7,'stone roof',.2,'roof')
    # Flared, continuous north exit loop, with a large open bus well.
    hoop=hall(-13,2,54,35,9).difference(hall(-13,2,39,20,5.5))
    elevated=merge(hoop,r(0,20,17,16),r(-37,15,7,6),r(-12,-14,7,6),
        r(-23,-15.75,9,4.5),r(44,-5,7,7),r(19,15,21,8),hall(33,1,26,35,5),r(34,19,8,8),r(31,-16,8,6))
    concourse(elevated,[(0,34,8,12,-1,'z'),(-46.5,15,12,6,1,'x'),
        (-12,-23,7,12,1,'z'),(34,29,7,12,-1,'z'),(31,-25,7,12,1,'z')],[r(-23,-18,9,1),r(47.5,-5,1,7)])
    for x,z in [(-36,8.6),(-34,-11),(-16,-12),(-1,-12),(10,-4),(10,10),(-23,16),
        (-7,19),(6,24),(18,15),(27,12),(43,10),(24,-10),(43,-10),(32,-14)]:
        column(x,z,0,5,'steel',1.42)
    for x,z,w,d in [(-39,23,1.62,7),(-19,20,2,10),(-33,14,1.85,6),(-21,-4,1.6,8),(24,19,2,9),
                    (43,13,8,1.91),(7,-13,2,10),(-39,-17,9,2)]:
        wall(r(x,z,w,d),0,4.58,'pier')
    for x,z,w,d in [(6.6,18,1.45,7.95),(21,13.25,1.38,4.4),(39,-9,6.5,1.47),(25.3,15.6,1.75,6),(39.6,11,5.5,1.6)]:
        wall(r(x,z,w,d),5,3.4,'pier')
    plate(r(0,34,30,13),10.36,'stone roof',.51,'roof')
    # Uprights carry the JR canopy down to the station frontage.
    for x in (-12,12):
        column(x,29,0,10.29,'steel',1.24)
        column(x,39,0,10.29,'steel',1.24)
    # Pair the JR headhouse with the lower arcade. These flank the stairs.
    for x in (-22,9):
        column(x,29,0,10.38,'steel',1.58)
    # The lift tower masks the opening between the two opposite ramps.
    wall(hall(1,2,4.8,5.4,.49),0,9.3,'lift')
    fixture('bus',-14,7.4,14.7,3.36,3.37,'green',0)
    fixture('bus',-13,-5.8,13.6,3.28,3.37,'green',0)
    fixture('counter',-11,1,8,2.2,1.28,'green')
    fixture('counter',-16.75,1,2.66,2.72,1.28,'green')
    collider(oval(-16.75,1,.28,.28),1.28,9.2,'building')
    fixture('vehicle',-24,24,6.7,3.4,2.36,'green',-12)
    fixture('vehicle',15,23,6.7,3.4,2.36,'green',-18)
    fixture('vehicle',21,-1,6.7,3.4,2.36,'green',-66)
    fixture('vehicle',-38,36,6.7,3.4,2.12,'green',23)
    fixture('gatehouse',0,47,9,3,2.86,'green')
    fixture('locker',-17,37,3.1,7.5,2.62,'teal',-23)
    fixture('shop',18,37,6.5,3.5,2.65,'teal',17)
    fixture('locker',-38,-3,3.6,7.4,2.48,'green',-16)
    fixture('counter',-26,-8,6.34,2.67,1.35,'green',-23)
    fixture('shop',-29,3.2,6.4,3.1,2.66,'rust',0)
    fixture('shop',-31,-13,5.1,2.6,2.44,'teal',0,5)
    fixture('counter',-19,16,5.3,2.25,1.23,'green',0,5)
    fixture('shop',-3.8,19,4.42,2.66,2.45,'green',0,5)
    fixture('counter',9.6,14,3.5,2.43,1.32,'green',0,5)
    fixture('shop',10,2,3.63,2.8,2.36,'teal',12,5)
    fixture('shop',28,7,7.1,3.06,2.58,'green',0,5)
    fixture('counter',37.5,3,5.8,2.57,1.36,'rust',16,5)
    fixture('locker',29,-6.9,5,2.9,2.4,'teal',0,5)
    fixture('shop',42,-5.9,4.88,4.4,2.65,'rust',0,5)
    fixture('locker',35,1,4.2,7,2.49,'teal',0)
    fixture('shop',-2,-36,6.6,3,2.75,'teal',-17)
    fixture('vehicle',18,-45.75,6.7,3.4,2.11,'green',7)
    spawn((0,58,0),(3,-47,0))
    site('A','A / 北口バス乗り場',-31,-3,0,18,15)
    site('B','B / ミウィ前',33,0,5,19,16)
    mark('bridge','北口デッキ',-12,16,5)
    mark('taxi','タクシー乗り場',-13,23)
    mark('west','西階段下',-54,15)
    mark('east','ミウィ南階段',34,18,5)
    mark('aeon','イオン側',-20,-12,5)
    mark('jr','JR北口',0,23,5,3.14)
    mark('lift','バス島',-4,2)
    route('西バス通り',(-11,53),(-12,41),(-30,38),(-42,32),(-51,22))
    route('北口デッキ',(-9,51),(-7,42),(0,41),(0,27,5),(0,15,5))
    route('ミウィ連絡口',(12,53),(11,41),(26,39),(34,36),(34,21,5))
    finish([-25,6.67,16],[-5,7.8,1])

def keihan():
    # Plan relative to the railway. Facing the station, the T-SITE wing is
    # on the right, Sun Plaza on the left. The lines diverge past East Gate.
    init('hirakata',128,152)
    south=merge(hall(-3,62,59,23,4),hall(-7,32,57,38,6),r(-8,51,24,17))
    plaza=hall(-4,4,100,30,4)
    west=merge(hall(-38,-4,31,32,4),lane(9,(-25,63),(-40,53),(-40,37),(-51,27),(-51,4)),
        lane(7,(-43,25),(-33,20),(-32,6)))
    east=merge(lane(10,(19,63),(37,54),(37,39),(24,30),(24,16)),
        lane(8,(36,47),(51,38),(51,11),(42,4)),lane(8,(27,30),(14,29)),lane(10,(26,61),(29,48),(29,27),(35,19)))
    hub=hall(0,-13,105,24,3)
    north=merge(hall(0,-53,32,17,3),lane(10,(-43,-11),(-43,-32),(-25,-44),(-6,-47),(5,-51),(39,-39),(39,-18)),
        lane(8,(0,-52),(0,-35),(-10,-26),(-10,-21)),
        lane(7,(-32,-20),(-27,-35),(-16,-35),(-15,-45)),r(28,-31,15,24),r(0,-30,11,18))
    air=merge(south,west,east,plaza,hub,north,r(-7,52,11,19),r(47,1,11,10))
    # The two real corners of the south plaza frame the bridge. Its
    # bookshop and department-store fronts have separate shop entrances.
    air=air.difference(merge(box(4,46,24,57),box(-33,46,-18,57)))
    shell(air,0,13,'cream',False)
    plate(merge(r(0,-10,115,25),r(-42,37,17,22),r(44,46,25,13)),13.22,'cream roof',.22,'roof')
    # Railway level / central gates / footbridge / street. Keep the ground
    # clear under the pedestrian span so both buses pass in both directions.
    elevated=merge(r(-7,24,8,42),r(-7,45,19,7),r(0,48,8,4),r(-7,46,12,7),
        r(-7,50,8,2),r(-7,0,8,12),hall(-9,-9,28,18,2),
        r(0,-18,8,7),r(11,-11,20,9),hall(34,-10,33,26,2),
        r(28,-23,8,4),r(36,4,8,6),r(-20,-2,6,14))
    concourse(elevated,[(-7,57,8,12,-1,'z'),(-20,11,6,12,-1,'z'),
        (36,13,8,12,-1,'z'),(0,-27.5,8,12,1,'z'),(28,-31,8,12,1,'z')],[r(4,48,1,4)])
    for x,z in [(-10,26),(-4,26),(48,11),(30,5.9),(-26,1.45),(-10,6),(-4,6),(-11,45),(-3,45),
         (-21,-14),(-21,-2),(2,-16),(3.91,-6),(16,-14),(16,-8),
         (22,0),(46,0),(22,-20),(46,-20),(35,4)]:
        column(x,z,0,13 if (x,z) in [(48,11),(30,5.9),(-26,1.45)] else 5,'green',1.41)
    for x,z in [(-21,0),(-21,-14),(2,-16),(3,-6),(22,0),(46,0),(22,-20),(46,-20)]:
        column(x,z,5,8,'green',1.18)
    for x in (-13.55,-.45):
        for z in (43.25,47.66):collider(oval(x,z,.265,.265),5,8.52,'building')
    # Opaque vertical returns at the central and east gates cover one
    # entrance while approaching the next, above and below the rails.
    for x,z,w,d in [(-13,-6,8,1.16),(1.65,-8,1.4,6),(19,-14,1.65,6.4),(40,-1,6.5,1.2)]:
        wall(r(x,z,w,d),5,5.4,'pier')
    for x,z,w,d in [(-23,-11,2,11),(-40,8,11,2),(-9,-7,11,2),(7,3,3,12),
                    (25,-8,3,10),(40,-11,12,2),(17,15,7,2),(53,24,3.5,1.8),(-38,37,1.5,7)]:
        wall(r(x,z,w,d),0,4.7,'pier')
    fixture('books',-12,45,5,2.5,2.67,'green',0,5)
    fixture('timber',-3.1,46,4.7,2.15,1.24,'oak',0,5,.16)
    fixture('books',-1,-13,4.7,2.15,2.52,'green',0,5)
    fixture('timber',-15,-11,5,2.9,1.35,'oak',0,5,.18)
    fixture('books',26,-8,3.8,6,2.53,'green',0,5)
    fixture('terrace',39,-15,6.3,3.28,2.32,'green',0,5,.21)
    fixture('timber',39,-6,6,2.5,1.28,'oak',0,5,.19)
    wall(r(-4.54,30,2.46,1.13),5,2.38,'guide')
    wall(r(-9.49,14.5,2.36,1.13),5,2.38,'guide')
    fixture('grove',-7,30,16,4,2.37,'green',0,0,1.52,'ROTARY')
    fixture('terrace',-9,48,6.25,2.8,2.48,'green',0,0,.23)
    fixture('terrace',36,44,5,3,2.25,'green',0,0,.21)
    fixture('terrace',-5,11,7.5,2.76,2.24,'green',0,0,.22)
    fixture('timber',-30,1,5,2.8,1.31,'oak',0,0,.15)
    fixture('terrace',-41,-6,3,8,2.21,'oak',0,0,.17)
    fixture('timber',-32,-10,6.3,2.6,1.36,'oak',0,0,.19)
    fixture('terrace',-36,-21,7.24,3.4,2.78,'green',0,0,.24)
    fixture('terrace',-20,-35.3,6.55,2.72,2.42,'green',0,0,.22)
    fixture('timber',10,-17,5.8,2.51,1.31,'oak',0,0,.21)
    fixture('books',12,61,8,2.7,2.44,'green')
    fixture('books',-19,62,6,3.8,2.52,'green')
    spec['busLoop']=[-7,30,19,10]
    feature('road',*spec['busLoop'])
    spawn((0,65,0),(0,-53,0))
    site('A','A / 南口バス通り',-35,-4,0,17,15)
    site('B','B / 枚方モール前',34,-11,5,19,16)
    mark('bridge','南口歩道橋',-7,22,5,3.14)
    mark('rotary','南口ロータリー',-30,23)
    mark('south-stop','南口バス停',-10.8,17.4,0,math.pi)
    mark('mid','高架下',0,0)
    mark('sky','中央改札',-7,-2,5)
    mark('east','東改札',12,-11,5,1.57)
    mark('books','T-SITE前',-7,44,5)
    mark('north','北口広場',-16,-40)
    route('西バス通り',(-13,66),(-31,60),(-41,49),(-41,37),(-50,27))
    route('南口歩道橋',(-7,64),(-7,50,5),(-9,33,5),(-9,15,5))
    route('交野線沿い',(21,66),(28,56),(28,38),(27,30),(29,23),(36,20))
    finish([-7,6.67,17],[-2,9.4,46])

if __name__=='__main__':
    Path(sys.argv[1]).mkdir(parents=True,exist_ok=True)
    prepare_type(Path(sys.argv[1]))
    plans=dict(womb=club,trc=market,hashimoto=station,hirakata=keihan)
    for arena in sys.argv[2:] or plans:plans[arena]()
