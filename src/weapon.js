/* ZERO STATION / AR-07: original close-range hard-surface weapon and hands. */
window.createDetailedWeapon = function createDetailedWeapon(THREE, options) {
  'use strict';
  options = options || {};
  const V = THREE.Vector3;
  const scene = new THREE.Scene();
  const camera = new THREE.PerspectiveCamera(58, options.aspect || 16/9, .02, 20);
  if (options.environment) scene.environment = options.environment;
  scene.environmentIntensity = .75;
  scene.add(new THREE.HemisphereLight(0xc7d4d6, 0x263132, 1.45));
  const key = new THREE.DirectionalLight(0xf4d4b2, 2.3); key.position.set(-3,4,1); scene.add(key);
  const edgeLight = new THREE.DirectionalLight(0xa4c7d4, 1.35); edgeLight.position.set(3,1,-3); scene.add(edgeLight);
  const gun = new THREE.Group(); gun.name = 'AR-07 / precision receiver'; scene.add(gun);
  const surfaces = options.surfaces || (window.createSurfaceKit && window.createSurfaceKit(THREE));
  const parts = {};
  let seed = 7307;
  const rand = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
  function material(kind,color,roughness,metalness,repeat=[.8,.8]) {
    const m = surfaces ? surfaces.material(kind,color,{repeat,roughness,metalness,bumpScale:kind==='fabric'?.002:.00055}) : new THREE.MeshStandardMaterial({color,roughness,metalness});
    m.userData.softTexture = true; return m;
  }
  const steel = material('metal','#454c4d',.48,.83).clone();
  const steelEdge = material('metal','#66706f',.41,.88).clone();
  const phosphate = material('painted','#303b3b',.66,.62);
  const darkSteel = material('metal','#1c282b',.57,.76).clone();
  // The shared metal roughness map is a constant .34. Avoid applying that
  // baseline twice: these close-up steels should retain their authored values.
  for(const m of [steel,steelEdge,darkSteel])m.roughnessMap=null;
  const polymer = material('rubber','#3e4840',.87,.06,[1.1,1.1]);
  const graphite = material('rubber','#202b29',.89,.04);
  const rubber = material('rubber','#111c1c',.95,.02);
  const cloth = material('fabric','#46524b',.93,.015,[1.2,1.2]);
  const clothDark = material('fabric','#303f3c',.95,.01,[1.2,1.2]);
  const glove = material('fabric','#465047',.91,.02,[.55,.55]);
  const gloveLeather = material('rubber','#232d2a',.87,.035,[.6,.6]);
  const stitching = new THREE.MeshStandardMaterial({color:0x777d68,roughness:.9});
  const cavity = new THREE.MeshStandardMaterial({color:0x081214,roughness:.94,metalness:.15});
  const fastener = new THREE.MeshStandardMaterial({color:0x75817d,roughness:.37,metalness:.9});
  const copper = new THREE.MeshStandardMaterial({color:0x97764e,roughness:.55,metalness:.8});
  const boxG = new THREE.BoxGeometry(1,1,1);
  const sphereG = new THREE.SphereGeometry(1,12,8);
  function mesh(geometry,mat,parent=gun) {const m=new THREE.Mesh(geometry,mat);m.castShadow=false;m.receiveShadow=false;parent.add(m);return m;}
  function box(parent,x,y,z,w,h,d,mat) {const m=mesh(boxG,mat,parent);m.position.set(x,y,z);m.scale.set(w,h,d);return m;}
  function ellipse(parent,x,y,z,sx,sy,sz,mat) {const m=mesh(sphereG,mat,parent);m.position.set(x,y,z);m.scale.set(sx,sy,sz);return m;}
  function cylinder(parent,from,to,r1,r2,mat,segments=12,open=false) {
    const a=new V(...from),b=new V(...to),dir=b.clone().sub(a);
    const m=mesh(new THREE.CylinderGeometry(r2,r1,dir.length(),segments,1,open),mat,parent);
    m.position.copy(a.add(b).multiplyScalar(.5));m.quaternion.setFromUnitVectors(new V(0,1,0),dir.normalize());return m;
  }
  function sideShape(parent,points,width,mat,bevel=.004,x=0) {
    const shape=new THREE.Shape();points.forEach((p,i)=>i?shape.lineTo(-p[0],p[1]):shape.moveTo(-p[0],p[1]));shape.closePath();
    const geometry=new THREE.ExtrudeGeometry(shape,{depth:width,bevelEnabled:bevel>0,bevelThickness:bevel,bevelSize:bevel,bevelSegments:2,curveSegments:8,steps:1});
    geometry.rotateY(Math.PI/2);geometry.translate(x-width/2,0,0);return mesh(geometry,mat,parent);
  }
  function roundedShape(w,h,r) {
    const s=new THREE.Shape(),x=-w/2,y=-h/2;
    s.moveTo(x+r,y);s.lineTo(x+w-r,y);s.quadraticCurveTo(x+w,y,x+w,y+r);s.lineTo(x+w,y+h-r);s.quadraticCurveTo(x+w,y+h,x+w-r,y+h);s.lineTo(x+r,y+h);s.quadraticCurveTo(x,y+h,x,y+h-r);s.lineTo(x,y+r);s.quadraticCurveTo(x,y,x+r,y);s.closePath();return s;
  }
  function roundBox(parent,x,y,z,w,h,d,r,mat) {
    r=Math.min(r,w*.49,h*.49);
    const g=new THREE.ExtrudeGeometry(roundedShape(w,h,r),{depth:d,bevelEnabled:true,bevelThickness:Math.min(.002,r*.4),bevelSize:Math.min(.002,r*.4),bevelSegments:1,curveSegments:4});
    g.translate(0,0,-d/2);const m=mesh(g,mat,parent);m.position.set(x,y,z);return m;
  }
  function tube(parent,points,r,mat,segments=12) {
    return mesh(new THREE.TubeGeometry(new THREE.CatmullRomCurve3(points.map(p=>new V(...p))),segments,r,7,false),mat,parent);
  }
  function mergeGeometries(geometries) {
    const p=[],n=[],uv=[];
    for(let source of geometries){const g=source.index?source.toNonIndexed():source;const a=g.attributes;for(let i=0;i<a.position.array.length;i++)p.push(a.position.array[i]);for(let i=0;i<a.normal.array.length;i++)n.push(a.normal.array[i]);if(a.uv)for(let i=0;i<a.uv.array.length;i++)uv.push(a.uv.array[i]);if(g!==source)g.dispose();source.dispose();}
    const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(p,3));g.setAttribute('normal',new THREE.Float32BufferAttribute(n,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));return g;
  }
  function batchBoxes(parent,defs,mat){const gs=defs.map(d=>{const g=new THREE.BoxGeometry(d[3],d[4],d[5]);if(d[6])g.rotateX(d[6]);g.translate(d[0],d[1],d[2]);return g;});return mesh(mergeGeometries(gs),mat,parent);}
  function screw(x,y,z,r=.005,parent=gun) {
    cylinder(parent,[x-.002,y,z],[x+.002,y,z],r,r,fastener,8);
    // Recessed straight slot makes each fastening read as manufactured hardware.
    box(parent,x<0?x-.0022:x+.0022,y,z,.0007,r*.36,r*1.35,cavity);
  }
  function decal(text,sub,width,height,base='#263431',size=512) {
    const c=document.createElement('canvas');c.width=size;c.height=Math.round(size*height/width);
    const a=c.getContext('2d');a.clearRect(0,0,c.width,c.height);
    a.fillStyle=base;a.fillRect(0,0,c.width,c.height);
    for(let i=0;i<1400;i++){a.fillStyle=rand()>.5?'rgba(255,255,220,.06)':'rgba(0,0,0,.11)';a.fillRect(rand()*c.width,rand()*c.height,rand()*2+.5,.7);}
    a.fillStyle='#bfc5ad';a.font='600 '+Math.floor(c.height*.37)+'px monospace';a.textBaseline='top';a.fillText(text,c.width*.06,c.height*.12);
    if(sub){a.fillStyle='#909d91';a.font=Math.floor(c.height*.16)+'px monospace';a.fillText(sub,c.width*.06,c.height*.67);}
    const tx=new THREE.CanvasTexture(c);tx.colorSpace=THREE.SRGBColorSpace;tx.anisotropy=4;
    const mat=new THREE.MeshBasicMaterial({map:tx,color:0xffffff,side:THREE.DoubleSide,toneMapped:false});mat.userData.softTexture=true;
    return mat;
  }
  function sidePlane(parent,x,y,z,w,h,mat){const m=mesh(new THREE.PlaneGeometry(w,h),mat,parent);m.rotation.y=x<0?-Math.PI/2:Math.PI/2;m.position.set(x,y,z);return m;}

  // Upper receiver is an eight-sided machined contour, with a distinct lower housing.
  const receiverProfile=[[.245,.037],[.211,.078],[-.237,.078],[-.303,.033],[-.306,-.03],[-.245,-.058],[.202,-.058],[.245,-.025]];
  sideShape(gun,receiverProfile,.139,phosphate,.006);
  sideShape(gun,[[.20,-.045],[-.15,-.045],[-.185,-.082],[-.14,-.12],[-.025,-.12],[.018,-.157],[.13,-.157],[.19,-.104]],.112,polymer,.006);
  sideShape(gun,[[.195,.035],[.18,.058],[-.245,.058],[-.278,.025],[-.271,-.007],[.185,-.007]],.006,steel,.002,-.078);
  // A broad, lightly worn side texture is visible even in a plain Canvas renderer.
  const panelCanvas=document.createElement('canvas');panelCanvas.width=1024;panelCanvas.height=256;
  const pc=panelCanvas.getContext('2d');pc.fillStyle='#36423f';pc.fillRect(0,0,1024,256);
  for(let i=0;i<10500;i++){const v=rand();pc.fillStyle=v>.65?'rgba(178,190,165,.065)':'rgba(5,10,12,.11)';pc.fillRect(rand()*1024,rand()*256,rand()*3+.5,rand()*.8+.4);}
  pc.lineWidth=.6;for(let i=0;i<90;i++){const x=rand()*1024,y=rand()*256;pc.strokeStyle=i%4?'rgba(147,160,140,.20)':'rgba(11,16,17,.7)';pc.beginPath();pc.moveTo(x,y);pc.lineTo(x+rand()*43+3,y+(rand()-.5)*2);pc.stroke();}
  pc.strokeStyle='rgba(188,198,171,.32)';pc.lineWidth=1;pc.strokeRect(3,3,1018,250);
  const panelTexture=new THREE.CanvasTexture(panelCanvas);panelTexture.colorSpace=THREE.SRGBColorSpace;panelTexture.anisotropy=8;
  const panelMat=new THREE.MeshBasicMaterial({map:panelTexture,color:0xffffff,toneMapped:false});panelMat.userData.softTexture=true;
  sidePlane(gun,-.082,.021,-.035,.40,.056,panelMat);
  // Ambidextrous bolt track / ejection opening: dark recess, bright interior rail, sliding bolt.
  roundBox(gun,-.084,.018,.018,.004,.036,.137,.009,cavity);
  parts.bolt=new THREE.Group();parts.bolt.name='short-stroke bolt';gun.add(parts.bolt);
  roundBox(parts.bolt,-.087,.017,.039,.005,.023,.071,.003,steelEdge);
  box(parts.bolt,-.091,.026,.042,.004,.003,.06,darkSteel);
  cylinder(parts.bolt,[-.085,.019,.098],[-.119,.019,.098],.008,.009,steelEdge,10);
  roundBox(parts.bolt,-.124,.019,.098,.025,.018,.018,.004,darkSteel);
  sideShape(gun,[[.111,-.009],[.111,-.021],[-.064,-.021],[-.064,-.010]],.007,darkSteel,.001,-.087);
  sidePlane(gun,-.064,-.087,-.039,.12,.037,decal('AR–07','ZS / 042  / 5.56',.12,.037,'#374238'));
  sidePlane(gun,-.075,.004,-.209,.059,.029,decal('CAUTION','HOT',.059,.029,'#3c473f',256));
  sidePlane(gun,.078,.014,-.054,.20,.051,decal('ZERO STATION','FIELD SYSTEMS / 07',.20,.051,'#35413e'));
  for(const [z,y]of[[.173,.026],[-.227,.024],[.151,-.077],[-.114,-.073]])screw(-.079,y,z,.0058);
  screw(.077,.028,.177,.0055);screw(.077,.025,-.224,.0055);
  cylinder(gun,[-.064,-.068,.125],[-.078,-.068,.125],.013,.013,darkSteel,12);
  const selector=roundBox(gun,-.083,-.059,.116,.014,.011,.042,.004,steelEdge);selector.rotation.x=-.4;
  sidePlane(gun,-.066,-.106,.109,.042,.020,decal('S · F','',.042,.020,'#3b453c',256));
  // Trigger guard has a real cutout and a separate curved trigger.
  const guardShape=new THREE.Shape();guardShape.moveTo(-.016,-.108);guardShape.lineTo(.12,-.108);guardShape.lineTo(.15,-.139);guardShape.lineTo(.128,-.176);guardShape.lineTo(.002,-.176);guardShape.lineTo(-.019,-.155);guardShape.closePath();
  const guardHole=new THREE.Path();guardHole.moveTo(.002,-.124);guardHole.lineTo(.001,-.153);guardHole.lineTo(.015,-.162);guardHole.lineTo(.117,-.162);guardHole.lineTo(.13,-.140);guardHole.lineTo(.11,-.124);guardHole.closePath();guardShape.holes.push(guardHole);
  const guardGeo=new THREE.ExtrudeGeometry(guardShape,{depth:.052,bevelEnabled:true,bevelThickness:.002,bevelSize:.002,bevelSegments:1});guardGeo.rotateY(-Math.PI/2);guardGeo.translate(.026,0,0);mesh(guardGeo,darkSteel);
  parts.trigger=tube(gun,[[0,-.115,.078],[0,-.142,.062],[0,-.155,.079]],.0055,steelEdge,7);

  // Receiver extension and collapsible stock. The cheek-rest and butt-pad are separate forms.
  cylinder(gun,[0,.016,.225],[0,.016,.485],.025,.025,darkSteel,14);
  for(const z of [.263,.293,.323,.353])cylinder(gun,[0,.016,z],[0,.016,z+.007],.0275,.0275,steel,14);
  sideShape(gun,[[.335,.048],[.515,.048],[.586,-.009],[.574,-.143],[.538,-.163],[.44,-.12],[.339,-.046]],.095,graphite,.008);
  sideShape(gun,[[.333,.053],[.491,.053],[.52,.027],[.34,.015]],.104,polymer,.005);
  sideShape(gun,[[.574,.005],[.596,-.005],[.59,-.158],[.568,-.166],[.553,-.137]],.112,rubber,.004);
  const stockLatch=roundBox(gun,0,-.102,.425,.047,.026,.096,.007,darkSteel);stockLatch.rotation.x=.12;
  for(let i=0;i<4;i++)box(gun,0,-.142+i*.03,.591,.09,.005,.0035,graphite);

  // Skeletonised handguard: real open slots reveal a slim barrel beneath.
  cylinder(gun,[0,.005,-.29],[0,.005,-.914],.014,.014,steel,14);
  cylinder(gun,[0,.005,-.31],[0,.005,-.365],.038,.038,darkSteel,12);
  function octagonalRing(z,rOuter,rInner,depth,mat){
    const s=new THREE.Shape(),hole=new THREE.Path();
    for(let i=0;i<8;i++){const a=i*Math.PI/4+Math.PI/8,x=Math.cos(a)*rOuter,y=Math.sin(a)*rOuter;i?s.lineTo(x,y):s.moveTo(x,y);}s.closePath();
    for(let i=7;i>=0;i--){const a=i*Math.PI/4+Math.PI/8,x=Math.cos(a)*rInner,y=Math.sin(a)*rInner;i===7?hole.moveTo(x,y):hole.lineTo(x,y);}hole.closePath();s.holes.push(hole);
    const g=new THREE.ExtrudeGeometry(s,{depth,bevelEnabled:true,bevelThickness:.0015,bevelSize:.0015,bevelSegments:1,curveSegments:2});
    const m=mesh(g,mat);m.position.set(0,.013,z);return m;
  }
  octagonalRing(-.684,.071,.046,.021,steel);octagonalRing(-.352,.071,.043,.022,phosphate);
  const guardRails=[];
  for(const x of [-.052,.052])for(const y of [-.037,.062])guardRails.push([x,y,-.514,.018,.018,.316]);
  for(const x of [-.064,.064]){guardRails.push([x,.057,-.514,.008,.016,.307]);guardRails.push([x,-.031,-.514,.008,.016,.307]);for(let i=0;i<6;i++)guardRails.push([x,.013,-.373-i*.052,.009,.073,.010]);}
  batchBoxes(gun,guardRails,phosphate);
  const vents=[];for(const x of [-.055,.055])for(let i=0;i<5;i++)vents.push([x,.013,-.40-i*.052,.004,.037,.035]);
  // Submerged matte baffles make openings dark without painting holes on a solid block.
  batchBoxes(gun,vents,cavity);
  sideShape(gun,[[-.367,-.041],[-.652,-.041],[-.642,-.065],[-.393,-.073],[-.36,-.058]],.074,polymer,.004);
  const railTeeth=[];for(let i=0;i<29;i++)railTeeth.push([0,.100,-.636+i*.028,.085,.013,.014]);
  box(gun,0,.085,-.233,.068,.015,.858,darkSteel);batchBoxes(gun,railTeeth,steel);
  for(const z of [-.36,-.659])for(const x of [-.071,.071])screw(x,.012,z,.0048);
  // Barrel collar, machined flutes and an open muzzle brake.
  cylinder(gun,[0,.005,-.688],[0,.005,-.733],.024,.024,darkSteel,14);
  cylinder(gun,[0,.005,-.731],[0,.005,-.789],.017,.017,steelEdge,12);
  cylinder(gun,[0,.005,-.784],[0,.005,-.808],.021,.021,darkSteel,12);
  const muzzleBrake=octagonalRing(-.899,.028,.012,.088,darkSteel);muzzleBrake.position.y=.005;
  cylinder(gun,[0,.005,-.91],[0,.005,-.893],.013,.013,cavity,12,true);
  const brakeVents=[];for(const x of [-.028,.028])for(let i=0;i<3;i++)brakeVents.push([x,.005,-.833-i*.021,.001,.014,.011]);batchBoxes(gun,brakeVents,cavity);
  cylinder(gun,[0,.005,-.905],[0,.005,-.899],.029,.029,steelEdge,12,true);

  // Compact collimator: rounded rectangular hood, smoked lens and pin-point reticle.
  parts.sight=new THREE.Group();parts.sight.name='compact collimator';gun.add(parts.sight);
  roundBox(parts.sight,0,.120,-.091,.071,.034,.118,.006,darkSteel);
  const hood=roundedShape(.081,.068,.012),hole=new THREE.Path();
  hole.moveTo(-.029,-.023);hole.lineTo(-.029,.018);hole.quadraticCurveTo(-.029,.024,-.021,.024);hole.lineTo(.022,.024);hole.quadraticCurveTo(.029,.024,.029,.017);hole.lineTo(.029,-.023);hole.closePath();hood.holes.push(hole);
  const hoodGeo=new THREE.ExtrudeGeometry(hood,{depth:.051,bevelEnabled:true,bevelThickness:.003,bevelSize:.003,bevelSegments:2,curveSegments:6});
  const optic=mesh(hoodGeo,phosphate,parts.sight);optic.position.set(0,.174,-.122);
  const lens=new THREE.MeshPhysicalMaterial({color:0x8aaca4,roughness:.12,metalness:.1,transparent:true,opacity:.13,side:THREE.DoubleSide,depthWrite:false});
  const glass=mesh(new THREE.PlaneGeometry(.058,.046),lens,parts.sight);glass.position.set(0,.174,-.092);
  const reticle=mesh(new THREE.CircleGeometry(.0019,10),new THREE.MeshBasicMaterial({color:0xff7950,transparent:true,opacity:.88,depthWrite:false,toneMapped:false}),parts.sight);reticle.position.set(0,.174,-.090);
  cylinder(parts.sight,[.040,.167,-.094],[.053,.167,-.094],.013,.013,darkSteel,12);
  cylinder(parts.sight,[-.034,.127,-.069],[-.044,.127,-.069],.010,.010,fastener,8);
  box(parts.sight,.055,.167,-.094,.001,.003,.015,steelEdge);
  sidePlane(parts.sight,-.047,.126,-.101,.040,.014,decal('07 / R','',.04,.014,'#26312e',256));
  // Low folding front sight complements the optic instead of a glowing decorative ring.
  roundBox(gun,0,.115,-.64,.035,.037,.036,.003,phosphate);
  box(gun,0,.143,-.640,.006,.022,.008,steelEdge);

  // Curved, ribbed polymer magazine with a separate bottom plate.
  parts.magazine=new THREE.Group();parts.magazine.name='curved magazine';gun.add(parts.magazine);
  sideShape(parts.magazine,[[-.161,-.071],[-.062,-.071],[-.061,-.162],[-.092,-.297],[-.127,-.336],[-.227,-.315],[-.208,-.239],[-.177,-.151]],.073,polymer,.006);
  sideShape(parts.magazine,[[-.129,-.337],[-.228,-.316],[-.236,-.327],[-.13,-.351]],.085,graphite,.004);
  const ribs=[];
  for(let i=0;i<3;i++){const z=-.085-i*.025;ribs.push([[z,-.136],[z-.039,-.292],[z-.047,-.292],[z-.009,-.136]]);}
  for(const side of [-1,1])for(const points of ribs)sideShape(parts.magazine,points,.004,graphite,.001,side*.041);
  sidePlane(parts.magazine,-.042,-.193,-.13,.066,.025,decal('30 / 5.56','',.066,.025,'#3c463e',256));
  for(let i=0;i<3;i++)ellipse(parts.magazine,-.044,-.226-i*.023,-.186-i*.008,.0015,.004,.004,cavity);
  // Raked stippled grip with recessed seams, separate heel and a subtle lanyard mount.
  sideShape(gun,[[.131,-.10],[.207,-.109],[.256,-.282],[.234,-.321],[.153,-.292],[.121,-.197]],.083,graphite,.011);
  sideShape(gun,[[.153,-.291],[.235,-.316],[.255,-.286],[.259,-.300],[.24,-.331],[.151,-.309]],.087,rubber,.003);
  for(let i=0;i<5;i++){const y=-.16-i*.022,z=.171+i*.005;const band=box(gun,-.047,y,z,.003,.005,.067,polymer);band.rotation.x=-.24;}
  cylinder(gun,[-.038,-.294,.218],[.038,-.294,.218],.005,.005,darkSteel,8);

  // Rounded gloves follow a natural rifle hold. Fingers are curved, not cuboid gauntlets.
  parts.rightHand=new THREE.Group();parts.rightHand.name='trigger hand';gun.add(parts.rightHand);
  const right=parts.rightHand;
  const palm=ellipse(right,.027,-.202,.212,.061,.069,.059,glove);palm.rotation.x=-.22;palm.rotation.z=.16;
  const pad=ellipse(right,-.010,-.188,.233,.050,.057,.028,gloveLeather);pad.rotation.x=-.22;
  for(let i=0;i<3;i++){
    const y=-.183-i*.029,z=.165+i*.009;
    tube(right,[[.055,y,z+.028],[.005,y+.004,z+.035],[-.043,y,z+.020],[-.047,y-.009,z-.01]],.0125,gloveLeather,10);
    ellipse(right,-.027,y+.005,z+.028,.016,.011,.016,glove);
  }
  tube(right,[[.026,-.155,.18],[-.018,-.139,.147],[-.026,-.137,.107],[-.013,-.149,.077]],.0115,glove,12);
  tube(right,[[.054,-.177,.218],[.060,-.138,.195],[.025,-.124,.167]],.016,gloveLeather,10);
  // Wrist cuff plus a tapered sleeve, with seams and compressed folds.
  cylinder(right,[.032,-.225,.257],[.058,-.282,.322],.046,.054,clothDark,12);
  cylinder(right,[.057,-.274,.314],[.101,-.395,.434],.059,.077,cloth,14);
  const cuff=roundBox(right,.035,-.232,.266,.097,.028,.066,.010,gloveLeather);cuff.rotation.x=-.65;cuff.rotation.z=.1;
  for(let i=0;i<3;i++){
    const p=[.063+i*.012,-.293-i*.035,.334+i*.036];
    const fold=ellipse(right,...p,.061,.015,.067,clothDark);fold.rotation.x=-.70;fold.rotation.z=.14;
  }
  tube(right,[[.004,-.273,.329],[.02,-.32,.378],[.045,-.375,.427]],.0019,stitching,8);

  parts.supportHand=new THREE.Group();parts.supportHand.name='support hand';gun.add(parts.supportHand);
  const left=parts.supportHand;
  const supportPalm=ellipse(left,-.068,-.083,-.491,.047,.042,.079,glove);supportPalm.rotation.z=-.22;
  ellipse(left,-.094,-.068,-.479,.024,.037,.060,gloveLeather);
  for(let i=0;i<4;i++){
    const z=-.548+i*.028;
    tube(left,[[-.085,-.095,z],[-.035,-.108,z],[.018,-.079,z],[.022,-.044,z]],.0105,gloveLeather,10);
    ellipse(left,-.066,-.108,z,.015,.009,.011,glove);
  }
  tube(left,[[-.088,-.042,-.452],[-.075,-.004,-.431],[-.043,.009,-.410]],.0135,glove,10);
  cylinder(left,[-.089,-.104,-.445],[-.127,-.157,-.351],.039,.049,clothDark,12);
  cylinder(left,[-.116,-.146,-.368],[-.253,-.323,-.067],.052,.076,cloth,14);
  const leftCuff=ellipse(left,-.105,-.124,-.413,.050,.021,.057,gloveLeather);leftCuff.rotation.x=-.53;leftCuff.rotation.z=-.42;
  for(let i=0;i<4;i++){
    const fold=ellipse(left,-.138-i*.026,-.177-i*.032,-.316+i*.06,.057+i*.004,.014,.063+i*.004,clothDark);
    fold.rotation.x=-.53;fold.rotation.z=-.42;
  }
  tube(left,[[-.164,-.157,-.338],[-.203,-.210,-.24],[-.26,-.285,-.10]],.002,stitching,12);
  // A tiny fabric label and strap retain believable scale at the near edge of the frame.
  const sleeveLabel=mesh(new THREE.PlaneGeometry(.042,.022),decal('ZS–07','',.042,.022,'#465349',256),left);
  sleeveLabel.position.set(-.178,-.195,-.262);sleeveLabel.rotation.set(-.6,-.4,-.4);

  // Shared modular receiver, three mechanically distinct front ends.
  const scatter = parts.scatter = new THREE.Group();
  const precision = parts.precision = new THREE.Group();
  gun.add(scatter, precision);
  const ochre=material('painted','#bd6931',.64,.46);
  const ice=material('painted','#729797',.52,.43);
  const carbon=new THREE.MeshStandardMaterial({color:0x161c1e,metalness:.8,roughness:.34});
  for (const x of [-.04,.04]) {
    cylinder(scatter,[x,.003,-.62],[x,.003,-.967],.036,.037,darkSteel,16);
    cylinder(scatter,[x,.003,-.965],[x,.003,-.974],.034,.033,cavity,16);
    for (const z of [-.77,-.79,-.81]) cylinder(scatter,[x,.003,z],[x,.003,z-.01],.038,.038,ochre);
    roundBox(scatter,x,.056,-.465,.068,.045,.34,.009,ochre);
    roundBox(scatter,x,.11,-.16,.008,.048,.027,.003,steel);
  }
  for(let i=0;i<7;i++)roundBox(scatter,-.07,.035,-.33-i*.038,.015,.08,.018,.003,carbon);
  for(let i=0;i<5;i++){
    const z=.1-.043*i;
    cylinder(scatter,[-.071,-.039,z],[-.071,.041,z],.016,.016,ochre);
    cylinder(scatter,[-.071,.041,z],[-.071,.053,z],.017,.017,copper);
  }
  cylinder(precision,[0,.005,-.822],[0,.005,-1.22],.039,.039,carbon,18);
  for(let i=0;i<6;i++){
    const z=-.91-i*.042;
    cylinder(precision,[0,.005,z],[0,.005,z-.007],.041,.041,steelEdge,18);
  }
  for(const side of [-1,1])roundBox(precision,.068*side,.023,-.45,.019,.109,.331,.006,ice);
  for(const z of [-.25,-.04])roundBox(precision,0,.133,z,.063,.074,.035,.003,steel);
  cylinder(precision,[0,.174,-.34],[0,.174,.079],.045,.045,carbon,24);
  for(const z of [-.31,-.12,.08]){
    cylinder(precision,[0,.174,z],[0,.174,z-.092],.065,.064,darkSteel,24);
    cylinder(precision,[0,.174,z-.006],[0,.174,z-.012],.066,.066,ice,24);
  }
  cylinder(precision,[0,.174,.08],[0,.174,.081],.055,.055,new THREE.MeshPhysicalMaterial({color:0x274353,roughness:.08,metalness:.58}),24);
  cylinder(precision,[0,.215,-.121],[0,.252,-.121],.031,.031,steel);
  cylinder(precision,[-.04,.174,-.121],[-.08,.174,-.121],.036,.036,steel);
  const casings=Array.from({length:8},()=>{
    const shell=cylinder(scene,[0,0,0],[0,.04,0],.008,.008,copper,8);
    shell.visible=false;
    return {shell,v:new V(),life:0};
  });
  let cursor=0;
  function eject(){
    const c=casings[cursor++%casings.length];
    c.shell.position.copy(gun.position).add(new V(.045,.042,.05));
    c.shell.visible=true;c.life=.48;c.v.set(.78+rand()*.3,1.18+rand()*.4,.22);
  }
  function select(index){
    scatter.visible=index===1;precision.visible=index===2;parts.sight.visible=index===0;
    parts.magazine.scale.y=index===0?1:index===1?.48:.67;
    muzzle.position.z=[-.924,-.99,-1.24][index];
    muzzle.scale.setScalar(index===1?1.75:1);
    for(const c of casings){c.life=0;c.shell.visible=false;}
  }
  // Muzzle burst is deliberately restrained; animation is driven by the game controller.
  const muzzle=new THREE.Group();muzzle.position.set(0,.005,-.924);muzzle.visible=false;gun.add(muzzle);
  const flashMat=new THREE.MeshBasicMaterial({color:0xffe6a6,transparent:true,opacity:.94,depthWrite:false,toneMapped:false,blending:THREE.AdditiveBlending});
  const burst=mesh(new THREE.ConeGeometry(.038,.17,5),flashMat,muzzle);burst.rotation.x=-Math.PI/2;burst.position.z=-.038;
  const flashCore=mesh(new THREE.SphereGeometry(.021,8,5),new THREE.MeshBasicMaterial({color:0xffffdb,toneMapped:false}),muzzle);
  const muzzleLight=new THREE.PointLight(0xffd597,0,2.8);muzzle.add(muzzleLight);
  const framing={hip:[.285,-.245,-.56],ads:[0,-.160,-.48],scale:.92};
  gun.position.fromArray(framing.hip);gun.scale.setScalar(framing.scale);
  gun.userData.framing=framing;
  const rest={mag:parts.magazine.position.clone(),bolt:parts.bolt.position.clone(),right:parts.rightHand.position.clone(),left:parts.supportHand.position.clone()};
  function update(dt,state={}) {
    for(const c of casings)if(c.life>0){
      c.v.y-=6.8*dt;c.shell.position.addScaledVector(c.v,dt);
      c.shell.rotation.x+=dt*14;c.shell.rotation.z+=dt*21;c.life-=dt;
      c.shell.visible=c.life>0;
    }
    const recoil=Math.min(1,Number(state.recoil||state.kick||0)*15);
    parts.bolt.position.z=rest.bolt.z+recoil*.026;
    parts.trigger.rotation.x=-recoil*.12;
    const phase=state.reloading?Math.max(0,Math.min(1,Number(state.reloadProgress)||0)):0;
    parts.magazine.position.y=rest.mag.y-Math.sin(phase*Math.PI)*.16;
    parts.magazine.rotation.x=Math.sin(phase*Math.PI)*.09;
    parts.supportHand.position.y=rest.left.y-Math.sin(phase*Math.PI)*.035;
  }
  scene.updateMatrixWorld(true);
  select(0);
  return {scene,camera,gun,muzzle,muzzleLight,parts,framing,update,select,eject};
};
