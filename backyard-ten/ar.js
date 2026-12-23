// The AR view: camera picture behind, painted zones and 3D characters in front, turned by the phone's motion sensors.
// Units are metres and the world is the map: x is map right, -z is map up, the lens is 1.45 m above flat ground.
// Two ways to follow the phone:
//  - WebXR (Chrome on ARCore Android phones): the phone tracks the real ground. The player puts the grid down once and it stays put.
//  - Elsewhere: tilt sensors, compass and GPS. Good enough to look around, but the lines can slide.
// Each character stays inside its own zone, wherever you point the camera.
const AR=(()=>{
const T=THREE,PI=Math.PI,mats={};
const mat=(c,o=1)=>mats[c+o]??=new T.MeshStandardMaterial({color:c,roughness:.65,transparent:o<1,opacity:o,side:o<1?T.DoubleSide:T.FrontSide});
const put=(g,geo,c,x,y,z,s=[1,1,1],r=[0,0,0],o=1)=>{const m=new T.Mesh(geo,mat(c,o));m.position.set(x,y,z);m.scale.set(...s);m.rotation.set(...r);m.castShadow=true;g.add(m);return m};
const S1=new T.SphereGeometry(1,28,20);
const ball=(g,c,x,y,z,a,b=a,d=a,r,o)=>put(g,S1,c,x,y,z,[a,b,d],r,o);
const cyl=(g,c,x,y,z,top,bot,h,r,o)=>put(g,new T.CylinderGeometry(top,bot,h,28),c,x,y,z,[1,1,1],r,o);
const box=(g,c,x,y,z,a,b,d,r)=>put(g,new T.BoxGeometry(a,b,d),c,x,y,z,[1,1,1],r);
const ring=(g,c,x,y,z,R,t,r,arc=PI*2)=>put(g,new T.TorusGeometry(R,t,10,32,arc),c,x,y,z,[1,1,1],r);
const tube=(g,c,pts,t)=>put(g,new T.TubeGeometry(new T.CatmullRomCurve3(pts.map(p=>new T.Vector3(...p))),16,t,10),c,0,0,0);
const group=(p,x,y,z)=>{const g=new T.Group();g.position.set(x,y,z);p.add(g);return g};
const eyes=(a,g,dx,y,z,r,c='#161616')=>{for(const s of dx?[-1,1]:[0]){const e=group(g,s*dx,y,z);ball(e,'#ffffff',0,0,0,r);ball(e,c,-s*r*.12,0,r*.6,r*.58);ball(e,'#ffffff',r*.2,r*.28,r*1.08,r*.16);a.eyes.push(e)}};
const smile=(g,y,z,R,c='#161616')=>ring(g,c,0,y,z,R,R*.14,[-.15,0,PI],PI);
const leg=(a,x,h,r,c,f=c,z=0)=>{const g=group(a.root,x,h,z);cyl(g,c,0,-h*.45,0,r,r*.9,h*.9);ball(g,f,0,-h+r*.75,r*.6,r*1.35,r*.75,r*2);a.legs.push(g)};
const arm=(a,s,x,y,len,r,c,hand=c,out=.4)=>{const g=group(a.body,s*x,y,0);g.rotation.z=s*out;ball(g,c,0,0,0,r);cyl(g,c,0,-len/2,0,r,r*.85,len);ball(g,hand,0,-len,0,r*1.45);a.arms.push({g,s,out});return g};
const star=(g,c,x,y,z,R,r)=>{const s=new T.Shape();for(let i=0;i<10;i++){const q=i%2?R*.45:R,t=i*PI/5;s[i?'lineTo':'moveTo'](Math.sin(t)*q,Math.cos(t)*q)}return put(g,new T.ExtrudeGeometry(s,{depth:.025,bevelEnabled:false}),c,x,y,z,[1,1,1],r)};

const make=[
a=>{const b=a.body;leg(a,-.13,.24,.085,'#2459a1','#4a2d18');leg(a,.13,.24,.085,'#2459a1','#4a2d18');
 cyl(b,'#2f6fc4',0,.43,0,.2,.31,.5);ball(b,'#2f6fc4',0,.23,0,.31,.1,.31);ring(b,'#5b3a21',0,.36,0,.29,.035,[PI/2,0,0]);box(b,'#ffd23f',0,.36,.31,.1,.09,.04);
 arm(a,-1,.23,.6,.27,.07,'#2f6fc4','#f6bd95');arm(a,1,.23,.6,.27,.07,'#2f6fc4','#f6bd95');
 ball(b,'#f6bd95',0,.82,0,.25);put(b,new T.ConeGeometry(.23,.48,28),'#ffffff',0,.58,.14,[1,1,.6],[PI+.12,0,0]);ball(b,'#ffffff',-.1,.74,.2,.12,.07,.07);ball(b,'#ffffff',.1,.74,.2,.12,.07,.07);
 ball(b,'#ee9670',0,.81,.26,.065);eyes(a,b,.09,.88,.21,.045);put(b,new T.ConeGeometry(.29,.55,32),'#e8473f',0,1.2,-.03,[1,1,1],[-.12,0,0]);ring(b,'#bd302f',0,.94,0,.27,.035,[PI/2-.12,0,0])},
a=>{const b=a.body;leg(a,-.15,.28,.065,'#59666d','#333d42');leg(a,.15,.28,.065,'#59666d','#333d42');
 box(b,'#f08a24',0,.5,0,.58,.46,.38);box(b,'#fff4dc',-.05,.53,.195,.3,.19,.02);box(b,'#e8473f',-.12,.53,.21,.08,.025,.01);box(b,'#e8473f',-.05,.55,.21,.025,.12,.01);box(b,'#e8473f',.03,.53,.21,.08,.025,.01);box(b,'#59666d',0,.5,-.24,.36,.3,.12);
 arm(a,-1,.34,.64,.32,.05,'#59666d','#333d42');arm(a,1,.34,.64,.32,.05,'#59666d','#333d42');cyl(b,'#59666d',0,.77,0,.08,.08,.12);
 box(b,'#dfe7ea',0,1,0,.66,.4,.42);box(b,'#1f3038',0,1.01,.215,.54,.28,.02);for(const s of[-1,1]){const e=group(b,s*.13,1.04,.225);ball(e,'#6ff2e2',0,0,0,.055,.055,.02);a.eyes.push(e);cyl(b,'#f08a24',s*.36,1,0,.08,.08,.07,[0,0,PI/2])}
 smile(b,.97,.232,.06,'#6ff2e2');cyl(b,'#59666d',0,1.28,0,.015,.015,.17);ball(b,'#e8473f',0,1.38,0,.055)},
a=>{const b=a.body;leg(a,-.17,.24,.11,'#a3203a');leg(a,.17,.24,.11,'#a3203a');
 ball(b,'#d93a55',0,.5,0,.33,.38,.31);ball(b,'#ffd98a',0,.47,.08,.25,.31,.26);arm(a,-1,.27,.62,.2,.06,'#a3203a');arm(a,1,.27,.62,.2,.06,'#a3203a');
 tube(b,'#a3203a',[[0,.32,-.2],[0,.18,-.5],[.12,.25,-.72],[.2,.5,-.8]],.075);put(b,new T.ConeGeometry(.13,.2,4),'#ff9d3b',.21,.58,-.81);
 for(let i=0;i<5;i++)put(b,new T.ConeGeometry(.06,.14,4),'#ff9d3b',0,1.28-i*.19,-.22-Math.sin(i*.8)*.1,[1,1,1],[-.7-i*.2,0,0]);
 for(const s of[-1,1]){const w=group(b,s*.16,.68,-.24),h=new T.Shape();h.moveTo(0,0);h.quadraticCurveTo(.25,.5,.72,.42);h.quadraticCurveTo(.58,.3,.6,.12);h.quadraticCurveTo(.42,.18,.36,-.02);h.quadraticCurveTo(.2,.08,0,-.12);put(w,new T.ExtrudeGeometry(h,{depth:.025,bevelEnabled:false}),'#ff9d3b',0,0,0,[1,1,1],[0,s<0?PI:0,0]);a.wings.push({g:w,s,v:5,amp:.35});put(b,new T.ConeGeometry(.06,.24,16),'#ffe9c2',s*.17,1.3,-.03,[1,1,1],[-.2,0,-s*.35]);ball(b,'#5a1a24',s*.07,.96,.46,.022)}
 ball(b,'#d93a55',0,1.02,.03,.29,.26,.27);ball(b,'#ee6b7d',0,.92,.23,.21,.13,.23);eyes(a,b,.13,1.1,.24,.075);smile(b,.88,.42,.08)},
a=>{const b=a.body;a.hover=.16;const p=[[.34,0],[.35,.2],[.33,.5],[.3,.72],[.22,.88],[.1,.97],[0,.99]].map(q=>new T.Vector2(...q)),sm=new T.SplineCurve(p).getPoints(40).map(q=>new T.Vector2(Math.max(0,q.x),q.y));
 put(b,new T.LatheGeometry(sm,36),'#f3f1ff',0,.1,0,[1,1,1],[0,0,0],.88);for(let i=0;i<9;i++){const t=i*PI*2/9;put(b,new T.ConeGeometry(.12,.2,16),'#e2dcff',Math.sin(t)*.24,.02,Math.cos(t)*.24,[1,1,1],[PI,0,0],.88)}
 arm(a,-1,.27,.62,.2,.07,'#e2dcff','#f3f1ff',1.1);arm(a,1,.27,.62,.2,.07,'#e2dcff','#f3f1ff',1.1);
 for(const s of[-1,1]){const e=group(b,s*.11,.8,.295);ball(e,'#2b2550',0,0,0,.05,.075,.04);ball(e,'#ffffff',.015,.03,.035,.015);a.eyes.push(e);ball(b,'#ffb9cf',s*.2,.68,.265,.05,.035,.02)}ball(b,'#2b2550',0,.63,.31,.05,.065,.03);ball(b,'#ff8fa8',0,.6,.33,.03,.025,.02)},
a=>{const b=a.body;for(let i=0;i<8;i++){const t=(i+.5)*PI/4,g=group(a.root,Math.sin(t)*.15,.34,Math.cos(t)*.15),q=group(g,0,0,0);q.rotation.y=t;tube(q,i%2?'#a8399d':'#cf54c0',[[0,.04,0],[0,-.05,.18],[0,-.26,.27],[0,-.28,.42],[0,-.17,.52]],.062);ball(q,i%2?'#a8399d':'#cf54c0',0,-.17,.52,.062);a.legs.push(g)}
 ball(b,'#cf54c0',0,.72,-.04,.37,.43,.36);ball(b,'#cf54c0',0,.42,0,.28,.18,.27);ball(b,'#eb8be0',-.16,.99,.16,.08,.05,.05,[0,0,.5]);ball(b,'#a8399d',.2,.95,-.22,.09,.06,.09);ball(b,'#a8399d',-.12,.92,-.3,.07,.06,.06);eyes(a,b,.15,.66,.27,.095);smile(b,.52,.27,.08);for(const s of[-1,1])ball(b,'#ff9fb8',s*.26,.52,.19,.045,.035,.03)},
a=>{const b=a.body;leg(a,-.2,.28,.14,'#cbe2f0','#79b9dd');leg(a,.2,.28,.14,'#cbe2f0','#79b9dd');ball(b,'#f6fbff',0,.66,0,.42,.5,.36);
 for(let i=0;i<14;i++){const t=i*PI*2/14;put(b,new T.ConeGeometry(.12,.24,8),'#e3f0f8',Math.sin(t)*.31,.32,Math.cos(t)*.26,[1,1,1],[PI,0,0])}
 arm(a,-1,.38,.82,.42,.12,'#e3f0f8','#79b9dd');arm(a,1,.38,.82,.42,.12,'#e3f0f8','#79b9dd');ball(b,'#f6fbff',0,1.15,0,.33,.32,.3);ball(b,'#79b9dd',0,1.13,.14,.25,.22,.19);eyes(a,b,.09,1.19,.29,.06);
 ball(b,'#1d4468',0,1.04,.31,.1,.05,.03);for(const s of[-1,1]){put(b,new T.ConeGeometry(.02,.05,8),'#ffffff',s*.05,1.055,.34,[1,1,1],[PI,0,0]);tube(b,'#51606e',[[s*.22,1.35,0],[s*.36,1.44,0],[s*.38,1.6,.02]],.045)}
 ring(b,'#e8473f',0,.9,.01,.33,.08,[PI/2,0,0]);box(b,'#c23230',.17,.72,.36,.13,.34,.05,[-.1,0,0])},
a=>{const b=a.body;leg(a,-.13,.22,.09,'#3aa34d');leg(a,.13,.22,.09,'#3aa34d');ball(b,'#5ed16a',0,.58,0,.3,.45,.28);ball(b,'#b7f5a6',-.12,.42,.24,.05,.05,.02);ball(b,'#b7f5a6',.08,.33,.23,.035,.035,.02);
 arm(a,-1,.26,.62,.28,.05,'#5ed16a','#3aa34d',.7);arm(a,1,.26,.62,.28,.05,'#5ed16a','#3aa34d',.7);ball(b,'#3a1448',0,.68,.21,.17,.09,.09);ball(b,'#ff7f9e',0,.64,.26,.08,.03,.05);for(const s of[-1,1])box(b,'#ffffff',s*.07,.745,.275,.045,.045,.02);
 for(const[x,h]of[[-.24,1.25],[0,1.36],[.24,1.25]]){tube(b,'#3aa34d',[[x*.4,.98,0],[x*.8,1.1,0],[x,h,0]],.022);const e=group(b,x,h,0);eyes(a,e,0,0,.01,.09)}},
a=>{const b=a.body;leg(a,-.12,.2,.08,'#2f7d47','#5b3218');leg(a,.12,.2,.08,'#2f7d47','#5b3218');cyl(b,'#4db36c',0,.56,0,.25,.25,.72);ball(b,'#4db36c',0,.92,0,.25);ball(b,'#4db36c',0,.21,0,.25,.09,.25);
 for(let i=0;i<10;i++){const t=i*PI/5+.3;for(const y of[.35,.55])put(b,new T.ConeGeometry(.012,.07,6),'#fff4c9',Math.sin(t)*.27,y,Math.cos(t)*.27,[1,1,1],[PI/2,0,-t])}
 for(const s of[-1,1]){const g=group(b,s*.23,.55,0);tube(g,'#3f9b5b',[[0,0,0],[s*.2,-.02,0],[s*.25,.08,0],[s*.25,.27,0]],.075);ball(g,'#3f9b5b',s*.25,.27,0,.075);a.arms.push({g,s,out:0,up:1})}
 cyl(b,'#8a5426',0,1.03,0,.44,.44,.03);cyl(b,'#b9753a',0,1.16,0,.17,.25,.26);ball(b,'#b9753a',0,1.29,0,.17,.05,.17);cyl(b,'#e8473f',0,1.08,0,.245,.255,.06);eyes(a,b,.09,.89,.21,.055);
 for(const s of[-1,1])ball(b,'#5b3218',s*.075,.78,.25,.1,.035,.04,[0,0,-s*.35]);star(b,'#ffd23f',.08,.52,.245,.085,[0,.3,0])},
a=>{const b=a.body;leg(a,-.11,.14,.05,'#f08a24');leg(a,.11,.14,.05,'#f08a24');ball(b,'#a86b3c',0,.5,0,.35,.43,.31);ball(b,'#f2d5a4',0,.42,.09,.25,.31,.25);for(const[x,y]of[[-.09,.48],[.09,.48],[0,.38],[-.09,.28],[.09,.28]])ring(b,'#c58f55',x,y,.33,.04,.01,[.1,0,PI],PI);
 for(const s of[-1,1]){const g=group(b,s*.32,.68,0);ball(g,'#75441f',s*.02,-.2,-.02,.07,.27,.18);a.arms.push({g,s,out:.12});ball(b,'#f2d5a4',s*.13,.83,.2,.15,.15,.08);ring(b,'#ffd23f',s*.13,.83,.29,.115,.014,[0,0,0])}
 eyes(a,b,.13,.83,.225,.092);put(b,new T.ConeGeometry(.05,.13,4),'#f08a24',0,.75,.31,[1,1,1],[PI-.5,0,0]);cyl(b,'#5140a8',0,.95,-.01,.43,.43,.03,[-.08,0,0]);put(b,new T.ConeGeometry(.27,.55,32),'#6a56cc',0,1.21,-.04,[1,1,1],[-.14,0,0]);ring(b,'#ffd23f',0,.985,-.01,.26,.02,[PI/2-.1,0,0]);star(b,'#ffe89a',0,1.11,.15,.07,[-.55,0,0])},
a=>{const b=a.body;a.hover=.38;ball(b,'#ffc928',0,.36,-.06,.24,.32,.24,[.3,0,0]);ring(b,'#3b2412',0,.4,-.05,.215,.045,[PI/2+.3,0,0]);ring(b,'#3b2412',0,.23,-.1,.185,.045,[PI/2+.3,0,0]);put(b,new T.ConeGeometry(.04,.14,12),'#3b2412',0,.03,-.17,[1,1,1],[PI+.3,0,0]);
 arm(a,-1,.19,.5,.17,.03,'#3b2412');arm(a,1,.19,.5,.17,.03,'#3b2412');for(const s of[-1,1]){const w=group(b,s*.1,.55,-.2);ball(w,'#dff7ff',s*.3,.1,0,.3,.15,.02,[0,0,s*.35],.65);ball(w,'#dff7ff',s*.22,-.1,0,.2,.1,.02,[0,0,-s*.25],.65);a.wings.push({g:w,s,v:45,amp:.5});tube(b,'#3b2412',[[s*.09,1.06,.04],[s*.14,1.24,.08],[s*.25,1.28,.12]],.016);ball(b,'#3b2412',s*.25,1.28,.12,.04);ball(b,'#ff9d7a',s*.19,.76,.21,.04,.03,.02)}
 ball(b,'#ffd64f',0,.84,0,.29);eyes(a,b,.11,.87,.24,.08);smile(b,.76,.275,.06);cyl(b,'#e0529c',0,1.13,0,.16,.14,.08);for(let i=0;i<6;i++){const t=i*PI/3;put(b,new T.ConeGeometry(.05,.13,4),'#e0529c',Math.sin(t)*.13,1.22,Math.cos(t)*.13);ball(b,'#ffffff',Math.sin(t)*.13,1.3,Math.cos(t)*.13,.02)}}
];
const build=k=>{const a={k,root:new T.Group(),legs:[],arms:[],wings:[],eyes:[],hover:0,phase:0,amp:0};a.body=group(a.root,0,0,0);make[k](a);return a};

let R,scene,world,cam,sun,floor,grid,gridKey='',video,actor=null,old=[],stream=null,last=0,hop=0,onSpot=()=>{};
let yaw=0,pitch=-.2,turn=0,dev=null,base=0,off=null,rel=false,norths=0;
const me=new T.Vector3(); // the player, in map coordinates
const UP=new T.Vector3(0,1,0),V=new T.Vector3(),Q=new T.Quaternion(),E=new T.Euler();
const init=(canvas,v,spot)=>{video=v;onSpot=spot;R=new T.WebGLRenderer({canvas,alpha:true,antialias:true});R.xr.enabled=true;R.xr.setReferenceSpaceType('local');R.shadowMap.enabled=true;R.shadowMap.type=T.PCFSoftShadowMap;
 scene=new T.Scene();world=new T.Group();scene.add(world);cam=new T.PerspectiveCamera(60,1,.1,200);cam.position.y=1.45;scene.add(new T.HemisphereLight('#ffffff','#a59a86',2));
 sun=new T.DirectionalLight('#fff3dc',2.4);sun.position.set(-4,8,4);sun.castShadow=true;sun.shadow.mapSize.set(1024,1024);Object.assign(sun.shadow.camera,{left:-8,right:8,top:8,bottom:-8});sun.shadow.normalBias=.03;world.add(sun,sun.target);
 floor=new T.Mesh(new T.PlaneGeometry(40,40),new T.ShadowMaterial({opacity:.35,depthWrite:false}));floor.rotation.x=-PI/2;floor.receiveShadow=true;floor.renderOrder=5;world.add(floor);grid=new T.Group();world.add(grid);
 new ResizeObserver(size).observe(canvas.parentElement)};
const size=()=>{if(R.xr.isPresenting)return;const p=R.domElement.parentElement,w=p.clientWidth||1,h=p.clientHeight||1;R.setPixelRatio(Math.min(2,devicePixelRatio||1));R.setSize(w,h,false);cam.aspect=w/h;cam.fov=w>h?48:60;cam.updateProjectionMatrix()};
// Heading of the view: 0 is straight ahead (-z), growing to the right
const heading=q=>{V.set(0,0,-1).applyQuaternion(q);if(Math.abs(V.y)>.95)V.set(0,V.y<0?1:-1,0).applyQuaternion(q);return Math.atan2(V.x,-V.z)};
const wrap=a=>Math.atan2(Math.sin(a),Math.cos(a));
const pose=e=>{const r=PI/180,o=(screen.orientation?.angle??self.orientation??0)*r;
 return new T.Quaternion().setFromEuler(E.set(e.beta*r,e.alpha*r,-e.gamma*r,'YXZ')).multiply(new T.Quaternion(-Math.SQRT1_2,0,0,Math.SQRT1_2)).multiply(new T.Quaternion().setFromAxisAngle(new T.Vector3(0,0,1),-o))};
// off turns the gyro's own zero into true compass bearings: smooth gyro for looking, slow compass for north
const north=v=>{if(norths++>240)return;off=off===null?v:off+wrap(v-off)*.015};
const onTurn=e=>{if(e.alpha===null||e.beta===null)return;const q=pose(e);
 if(!rel){rel=true;off=null;base=heading(q)}
 dev=q;
 if(e.absolute)off=0;
 // iPhone: the compass follows the top edge of the phone, so it only means something while that edge isn't pointing at the sky
 else if(e.webkitCompassHeading>=0&&!(e.webkitCompassAccuracy<0)&&e.beta>-60&&e.beta<(off===null?82:70))north((e.webkitCompassHeading+e.alpha)*PI/180)};
const onNorth=e=>{if(e.alpha===null||e.beta===null)return;const q=pose(e);if(!rel){dev=q;off=0}else if(dev)north(heading(q)-heading(dev))};
const deaf=()=>{removeEventListener('deviceorientation',onTurn);removeEventListener('deviceorientationabsolute',onNorth);dev=null;off=null;rel=false;norths=0};
const sensors=async()=>{deaf();yaw=0;
 try{const ask=self.DeviceOrientationEvent?.requestPermission;if(ask&&await ask.call(DeviceOrientationEvent)!=='granted')console.info('motion not granted')}catch{}
 addEventListener('deviceorientation',onTurn);addEventListener('deviceorientationabsolute',onNorth);return true};
const camera=async()=>{if(stream?.active)return true;
 try{stream=await navigator.mediaDevices.getUserMedia({audio:false,video:{facingMode:{ideal:'environment'},width:{ideal:1280},height:{ideal:720}}});video.srcObject=stream;await video.play();return true}
 catch{stream?.getTracks().forEach(t=>t.stop());stream=null;return false}};
const stop=()=>{stream?.getTracks().forEach(t=>t.stop());stream=null;if(video)video.srcObject=null;deaf()};
const leave=()=>{if(actor){actor.bye=.35;old.push(actor);actor=null}};
// Where the player stands and which bearing the map's top points to
const place=(x,y,t)=>{turn=t*PI/180;me.set(x,0,-y);if(!xr)cam.position.set(x,1.45,-y);floor.position.set(x,0,-y);sun.target.position.set(x,0,-y);sun.position.set(x-4,8,4-y)};
const flat=(w,h,m,x,z,o)=>{const q=new T.Mesh(new T.PlaneGeometry(w,h),m);q.rotation.x=-PI/2;q.position.set(x,0,z);q.renderOrder=o;grid.add(q);return q};
const paint=(c,o=1,map=null)=>new T.MeshBasicMaterial({color:c,transparent:true,opacity:o,map,depthWrite:false});
const digits=[];
const digit=n=>{if(digits[n])return digits[n];const c=document.createElement('canvas');c.width=c.height=256;const g=c.getContext('2d');g.font='200px "Lilita One",Impact,sans-serif';g.textAlign='center';g.textBaseline='middle';g.lineJoin='round';g.lineWidth=26;g.strokeStyle='#1b1b1b';g.strokeText(n,128,138);g.fillStyle='#fff';g.fillText(n,128,138);return digits[n]=new T.CanvasTexture(c)};
let glow;
const fade=()=>{if(glow)return glow;const c=document.createElement('canvas');c.width=4;c.height=64;const g=c.getContext('2d'),l=g.createLinearGradient(0,0,0,64);l.addColorStop(0,'#fff0');l.addColorStop(1,'#fff');g.fillStyle=l;g.fillRect(0,0,4,64);return glow=new T.CanvasTexture(c)};
// colours: one per zone, always shown; cur: the zone the player is in, drawn wider and taller
const zones=(cols,colours,cur)=>{const key=[cols,colours,cur].join();if(key===gridKey)return;gridKey=key;
 grid.traverse(o=>{o.geometry?.dispose();o.material?.dispose()});grid.clear();
 const rows=10/cols,W=cols*10,H=rows*10,dark=paint('#101010',.8);
 colours.forEach((c,i)=>{const x=(i%cols+.5)*10-W/2,z=(Math.floor(i/cols)+.5)*10-H/2,on=i===cur,w=on?.75:.45,e=4.95-w/2,line=paint(c),wall=paint(c,.75,fade()),h=on?.8:.5;wall.side=T.DoubleSide;
  flat(9.9,9.9,paint(c,on?.26:.15),x,z,0);flat(3.4,3.4,paint('#ffffff',1,digit(i+1)),x,z,4);
  for(const s of[-1,1]){flat(w+.16,9.9,dark,x+s*(e-.08),z,1);flat(9.9,w+.16,dark,x,z+s*(e-.08),1);flat(w,9.9,line,x+s*e,z,2);flat(9.9,w,line,x,z+s*e,2);
   for(const side of[0,1]){const q=new T.Mesh(new T.PlaneGeometry(e*2,h),wall);q.position.set(x+(side?s*e:0),h/2,z+(side?0:s*e));q.rotation.y=side?PI/2:0;q.renderOrder=6;grid.add(q)}}})};
const inView=(p,m=1)=>{V.set(p.x,.6,p.z).applyMatrix4(world.matrixWorld).project(cam);return V.z<1&&Math.abs(V.x)<m&&V.y>-1&&V.y<(m<1?.6:1)};
const near=(a,b)=>{const p=me,x=b.x-a.x,z=b.z-a.z,l=x*x+z*z||1,k=Math.max(0,Math.min(1,((p.x-a.x)*x+(p.z-a.z)*z)/l));return Math.hypot(a.x+x*k-p.x,a.z+z*k-p.z)};
const spotIn=b=>new T.Vector3(b[0]+(Math.random()-.5)*7.6,0,-b[1]+(Math.random()-.5)*7.6);
// Arrive somewhere in the zone that the camera isn't pointing at
const spawn=(k,home,known)=>{leave();aimCam(1);let best,score=-1;
 for(let i=0;i<40;i++){const p=spotIn(home),d=Math.hypot(p.x-me.x,p.z-me.z),v=(inView(p,1.4)?0:20)+Math.min(d,3.5);if(v>score){score=v;best=p}}
 actor=build(k);actor.home=home;actor.known=known;actor.root.position.copy(best);actor.root.rotation.y=Math.random()*6;actor.age=0;actor.wait=.5;actor.look=0;world.add(actor.root)};
const wander=()=>{const p=actor.root.position;let best,score=-1;for(let i=0;i<14;i++){const g=spotIn(actor.home),d=near(p,g);if(d>1.7){actor.goal=g;return}if(d>score){score=d;best=g}}actor.goal=best};
const face=(a,x,z,dt)=>{let d=Math.atan2(x,z)-a.root.rotation.y;d=Math.atan2(Math.sin(d),Math.cos(d));a.root.rotation.y+=d*Math.min(1,dt*7)};
const aimCam=k=>{if(xr)return;if(dev){Q.setFromAxisAngle(UP,(off===null?base:turn-off)-yaw).multiply(dev);cam.quaternion.slerp(Q,k||.8)}else cam.quaternion.setFromEuler(E.set(pitch,-yaw,0,'YXZ'));cam.updateMatrixWorld()};
// ---------- WebXR: the phone's own ground tracking ----------
let xr=null;
const canLock=async()=>!!(navigator.xr&&await navigator.xr.isSessionSupported('immersive-ar').catch(()=>false));
const enterXR=async(root,ended)=>{
 const session=await navigator.xr.requestSession('immersive-ar',{optionalFeatures:['hit-test','local-floor','dom-overlay'],domOverlay:{root}});
 xr={session,locked:false,found:false,lost:true,wait:0,y:0,h0:0,ox:0,oz:0,spots:[],from:null,rise:null,hits:null,ground:null};
 session.addEventListener('end',()=>{leave();xr=null;world.position.set(0,0,0);world.rotation.set(0,0,0);world.visible=true;world.updateMatrixWorld(true);setTimeout(()=>{size();ended()})});
 try{await R.xr.setSession(session)}catch(e){await session.end().catch(()=>{});throw e}
 world.visible=false;
 R.xr.getReferenceSpace().addEventListener?.('reset',()=>{if(xr)unlock()});
 try{xr.hits=await session.requestHitTestSource({space:await session.requestReferenceSpace('viewer')})}catch(e){console.warn('No hit test',e)}
 try{const g=await session.requestReferenceSpace('local-floor');if(xr)xr.ground=g}catch(e){console.warn('No local-floor',e)}};
const lock=()=>{if(xr?.found&&!xr.lost)xr.locked=true;return!!xr?.locked};
const unlock=()=>{if(xr){leave();xr.locked=false}};
const M=new T.Matrix4(),N=new T.Vector3(),P=new T.Vector3();
// Height of level ground under the middle of the screen, or null
const groundAt=(fr,ref)=>{let y=null;if(xr.hits)for(const h of fr.getHitTestResults(xr.hits)){const q=h.getPose(ref);if(!q)continue;M.fromArray(q.transform.matrix);N.setFromMatrixColumn(M,1);P.setFromMatrixPosition(M);
  const drop=cam.position.y-P.y;if(N.y>.85&&drop>.5&&drop<3&&Math.hypot(P.x-cam.position.x,P.z-cam.position.z)<5&&(y===null||P.y<y))y=P.y}return y};
// Reads where the phone really is. Returns the player's map position, or null until the grid has been put down.
// ahead: metres from the player to the middle of the grid while aiming; t: extra turn in degrees
const track=(fr,dt,ahead,t)=>{if(!xr||!fr)return null;const ref=R.xr.getReferenceSpace(),v=ref&&fr.getViewerPose(ref);xr.lost=!v||v.emulatedPosition;if(!v)return null;
 const a=v.transform,w=v.views[0];cam.matrix.fromArray(a.matrix);cam.matrix.decompose(cam.position,cam.quaternion,cam.scale);cam.updateMatrixWorld(true);cam.projectionMatrix.fromArray(w.projectionMatrix);cam.projectionMatrixInverse.copy(cam.projectionMatrix).invert();
 const y=groundAt(fr,ref);
 if(!xr.locked){xr.wait+=dt;
  if(y!==null){xr.y=xr.found?xr.y+(y-xr.y)*.25:y;xr.found=true}
  else if(!xr.found&&xr.wait>4){const g=xr.ground&&fr.getPose(xr.ground,ref)?.transform.position.y,d=cam.position.y-g;xr.y=d>.7&&d<2.2?g:cam.position.y-1.4;xr.found=true}
  xr.h0=heading(cam.quaternion);xr.ox=cam.position.x+Math.sin(xr.h0)*ahead;xr.oz=cam.position.z-Math.cos(xr.h0)*ahead;xr.from=cam.position.clone();xr.spots=[];xr.rise=null}
 else{
  // Sloping land: only the height follows, slowly, and only while walking. Direction and position never change.
  if(y!==null&&Math.abs(y-xr.y)<.8){xr.spots.push(y);if(xr.spots.length>45)xr.spots.shift()}
  if(Math.hypot(cam.position.x-xr.from.x,cam.position.z-xr.from.z)>2){xr.from.copy(cam.position);if(xr.spots.length>20){const m=[...xr.spots].sort((a,b)=>a-b)[xr.spots.length>>1];if(Math.abs(m-xr.y)>.08)xr.rise=m}xr.spots=[]}
  if(xr.rise!==null){const d=xr.rise-xr.y,s=.2*dt;if(Math.abs(d)<=s){xr.y=xr.rise;xr.rise=null}else xr.y+=Math.sign(d)*s}}
 world.visible=xr.found;world.position.set(xr.ox,xr.y,xr.oz);world.rotation.set(0,-(xr.h0+t*PI/180),0);world.updateMatrixWorld(true);
 if(!xr.locked)return null;P.copy(cam.position);world.worldToLocal(P);return[P.x,-P.z]};
const move=(a,t,dt)=>{let walking=0;const p=a.root.position;
 if(a===actor){a.age+=dt;
  a.look=inView(p,.85)?a.look+dt:0;if(!a.known&&a.look>.35){a.known=true;a.goal=null;a.wait=3.2;a.wave=2.4;onSpot(a.k)}
  if(a.goal){const x=a.goal.x-p.x,z=a.goal.z-p.z,l=Math.hypot(x,z),s=.85*dt;face(a,x,z,dt);if(l<=s){a.goal=null;a.wait=1+Math.random()*2.2}else{p.x+=x/l*s;p.z+=z/l*s;walking=1}}
  else{if(a.known)face(a,me.x-p.x,me.z-p.z,dt);if((a.wait-=dt)<=0)wander()}
 }
 a.wave=Math.max(0,(a.wave||0)-dt);a.amp+=(walking-a.amp)*Math.min(1,dt*8);a.phase+=dt*9;
 const f=a.phase,m=a.amp,j=hop>0&&a===actor?Math.sin((1-hop/.55)*PI)*.35:0;
 a.legs.forEach((g,i)=>{g.rotation.x=Math.sin(f+i*PI)*.6*m+(a.legs.length>2?Math.sin(t*2+i)*.06:0)});
 a.arms.forEach(({g,s,out,up})=>{const w=a.wave>0&&s>0;g.rotation.x=w?0:Math.sin(f+(s>0?0:PI))*.45*m*(up?.4:1);g.rotation.z=s*out+(w?(up?.25*Math.sin(t*11):2.1-out+.35*Math.sin(t*11)):0)});
 a.wings.forEach(({g,s,v,amp})=>g.rotation.y=s*Math.sin(t*v)*amp);
 a.body.position.y=Math.abs(Math.sin(f))*.045*m+Math.sin(t*2.2)*.008+(a.hover?a.hover+Math.sin(t*2.4)*.05:0);a.body.rotation.z=Math.sin(f)*.06*m;p.y=j;
 const blink=t%3.7<.13?.1:1;a.eyes.forEach(e=>e.scale.y=blink);
 const g=a.bye!==undefined?Math.max(.001,a.bye/.35):Math.min(1,a.age/.45);a.root.scale.setScalar(a.bye!==undefined?g:g*(1+.35*Math.sin(g*PI)))};
const free=a=>{world.remove(a.root);a.root.traverse(o=>{if(o.geometry&&o.geometry!==S1)o.geometry.dispose()})};
const frame=ms=>{const t=ms/1000,dt=Math.min(.05,Math.max(0,t-last));last=t;hop=Math.max(0,hop-dt);aimCam();
 if(actor)move(actor,t,dt);old=old.filter(a=>{a.bye-=dt;if(a.bye<=0){free(a);return false}move(a,t,dt);return true});R.render(scene,cam)};
const drag=(dx,dy)=>{if(xr)return;const h=R.domElement.clientHeight||1,k=cam.fov*PI/180/h;yaw-=dx*k;if(!dev)pitch=Math.max(-.9,Math.min(.6,pitch+dy*k))};
const ray=new T.Raycaster();
const hit=(x,y)=>{if(!actor)return false;const b=R.domElement.getBoundingClientRect();ray.setFromCamera(new T.Vector2((x-b.left)/b.width*2-1,1-(y-b.top)/b.height*2),cam);return ray.ray.intersectsBox(new T.Box3().setFromObject(actor.root))};
return{init,canLock,enterXR,track,lock,unlock,leaveXR:()=>xr?.session.end().catch(()=>{}),loop:f=>R.setAnimationLoop(f),get xr(){return xr},get world(){return world},sensors,camera,stop,spawn,leave,place,zones,frame,drag,hit,build,jump:()=>{hop=.55},get heading(){return wrap(heading(cam.quaternion)+world.rotation.y)},get bearing(){return((heading(cam.quaternion)+world.rotation.y+turn)*180/PI+1080)%360},get live(){return!!stream},get moving(){return!!dev},get compass(){return off!==null},get seen(){return!!actor&&inView(actor.root.position)},get where(){return actor&&actor.root.position.toArray()}}
})();
