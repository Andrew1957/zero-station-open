/* ZERO STATION — original procedural environment. No external assets. */
(function () {
  'use strict';
  window.createWorld = function (THREE, scene) {
    const V = THREE.Vector3;
    const surfaceKit = window.createSurfaceKit(THREE);
    const root = new THREE.Group();
    root.name = 'ZERO STATION · environment';
    scene.add(root);
    const colliders = [], raycastMeshes = [], animated = [], steam = [], warningLights = [];
    let seed = 718213;
    const random = () => ((seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296);
    const mats = {};
    function material(name, color, roughness = .7, metalness = .12, emission, intensity = 1) {
      const kind = ({ivory:'concrete',teal:'painted',charcoal:'painted',edge:'metal',rust:'rust',amber:'painted',glass:'glass',rubber:'rubber',white:'painted',yellow:'painted',rock:'rock',distantRock:'rock',road:'asphalt',grass:'fabric',ground:'asphalt'})[name] || 'painted';
      const m = surfaceKit.material(kind,color,{roughness,metalness});
      if (emission) { m.emissive = new THREE.Color(emission); m.emissiveIntensity = intensity; }
      mats[name] = m; return m;
    }
    const ivory = material('ivory', '#dfe3dc', .76, .10);
    const teal = material('teal', '#4d7379', .53, .45);
    const charcoal = material('charcoal', '#263e49', .49, .6);
    const edge = material('edge', '#9aaaae', .39, .78);
    const rust = material('rust', '#c0a18a', .79, .32);
    const amber = material('amber', '#e7b161', .4, .35, '#d78238', .4);
    const luminous = material('luminous', '#dedbc7', .42, .25, '#9b845b', .12);
    const glass = material('glass', '#193a45', .25, .7, '#32717b', .42);
    const rubber = material('rubber', '#11262a', .91, .02);
    const white = material('white', '#e8e0c8', .65, .08, '#9c9c83', .1);
    const yellow = material('yellow', '#d3b96d', .81, .05);
    const rockMat = material('rock', '#49666a', .94, .03);
    const darkRock = material('distantRock', '#304e5c', 1, 0);
    const waterMat = surfaceKit.material('water','#496b7c',{roughness:.23,metalness:.64});
    const boxGeo = new THREE.BoxGeometry(1, 1, 1);
    const cylinderGeo = new THREE.CylinderGeometry(1, 1, 1, 12);
    const planeGeo = new THREE.PlaneGeometry(1, 1);
    function box(parent, x, y, z, w, h, d, mat, shadow = true) {
      const m = new THREE.Mesh(mat.userData?.softTexture ? surfaceKit.boxGeometry(w,h,d,surfaceKit.tileMeters?.(mat.userData?.surfaceKind)||2) : boxGeo, mat); m.position.set(x, y, z);
      if(!mat.userData?.softTexture)m.scale.set(w,h,d);
      m.castShadow = shadow; m.receiveShadow = true; parent.add(m); return m;
    }
    function cylinder(parent, x, y, z, r, h, mat, sides) {
      const m = new THREE.Mesh(sides ? new THREE.CylinderGeometry(1, 1, 1, sides) : cylinderGeo, mat);
      m.position.set(x, y, z); m.scale.set(r, h, r); m.castShadow = true; m.receiveShadow = true; parent.add(m); return m;
    }
    function plane(parent, x, y, z, w, h, mat, horizontal = false) {
      const tiled=mat.userData?.surfaceKind;
      const m = new THREE.Mesh(tiled ? surfaceKit.planeGeometry(w,h,surfaceKit.tileMeters?.(tiled)||2) : planeGeo, mat); m.position.set(x, y, z);if(!tiled)m.scale.set(w,h,1);
      if (horizontal) m.rotation.x = -Math.PI / 2;
      m.receiveShadow = true; parent.add(m); return m;
    }
    function collider(x, z, w, d, h, mesh) {
      colliders.push({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, height: h });
      if (mesh) raycastMeshes.push(mesh);
    }
    function torus(parent, x, y, z, r, tube, mat, horizontal = false, arc = Math.PI * 2) {
      const m = new THREE.Mesh(new THREE.TorusGeometry(r, tube, 6, Math.max(24, Math.round(r * 10)), arc), mat);
      m.position.set(x, y, z); if (horizontal) m.rotation.x = Math.PI / 2; parent.add(m); return m;
    }
    function chamferedBlock(x, y, z, w, h, d, cut, mat) {
      const a = w / 2, b = d / 2, s = new THREE.Shape();
      s.moveTo(-a + cut, -b); s.lineTo(a - cut, -b); s.lineTo(a, -b + cut); s.lineTo(a, b - cut);
      s.lineTo(a - cut, b); s.lineTo(-a + cut, b); s.lineTo(-a, b - cut); s.lineTo(-a, -b + cut); s.closePath();
      const geometry=new THREE.ExtrudeGeometry(s,{depth:h,bevelEnabled:false});
      if(mat.userData?.softTexture){const uv=geometry.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)/2,uv.getY(i)/2);uv.needsUpdate=true;}
      const m = new THREE.Mesh(geometry, mat);
      m.rotation.x = -Math.PI / 2; m.position.set(x, y, z); m.castShadow = true; m.receiveShadow = true; root.add(m); return m;
    }
    function label(text, sub, fg = '#d5e7db', bg = '#1c3439', width = 512, height = 160) {
      const c = document.createElement('canvas'); c.width = width; c.height = height;
      const cx = c.getContext('2d'); cx.fillStyle = bg; cx.fillRect(0, 0, width, height);
      cx.fillStyle = fg; cx.fillRect(20, 20, 5, height - 40);
      cx.font = '700 72px Arial, sans-serif'; cx.textBaseline = 'top'; cx.fillText(text, 46, 16);
      cx.font = '18px Arial, sans-serif'; cx.fillStyle = '#8bada9'; cx.fillText(sub || 'ZERO STATION / 07', 48, 108);
      const tex = new THREE.CanvasTexture(c); tex.colorSpace = THREE.SRGBColorSpace;
      cx.globalCompositeOperation='destination-out';for(let i=0;i<210;i++)cx.fillRect(random()*width,random()*height,1+random()*7,.4+random());cx.globalCompositeOperation='source-over';
      tex.anisotropy = 4;const mat=new THREE.MeshStandardMaterial({ map: tex, side: THREE.DoubleSide,roughness:.7,metalness:.18 });mat.userData={softTexture:true,decal:true};return mat;
    }
    function groundMark(text, x, z, w, h) {
      const c = document.createElement('canvas'); c.width = 512; c.height = 256; const cx = c.getContext('2d');
      cx.font = '800 116px Arial'; cx.textAlign = 'center'; cx.textBaseline = 'middle'; cx.fillStyle = '#d8d7b5'; cx.fillText(text, 256, 128);
      cx.globalCompositeOperation='destination-out';for(let i=0;i<300;i++)cx.fillRect(random()*512,random()*256,2+random()*16,1+random()*3);
      const tx = new THREE.CanvasTexture(c); tx.colorSpace = THREE.SRGBColorSpace;
      const mat=new THREE.MeshBasicMaterial({map:tx,transparent:true,opacity:.51,depthWrite:false,toneMapped:false});mat.userData={softTexture:true,decal:true};
      return plane(root,x,.032,z,w,h,mat,true);
    }
    function pipe(x1, y1, z1, x2, y2, z2, r, mat) {
      const a = new V(x1, y1, z1), b = new V(x2, y2, z2), direction = b.clone().sub(a);
      const m = new THREE.Mesh(cylinderGeo, mat); m.position.copy(a.add(b).multiplyScalar(.5));
      m.quaternion.setFromUnitVectors(new V(0, 1, 0), direction.clone().normalize()); m.scale.set(r, direction.length(), r);
      m.castShadow = true; m.receiveShadow = true; root.add(m); return m;
    }
    function decal(kind,x,z,w,d,tint='#ffffff',opacity=1){
      const mat=new THREE.MeshBasicMaterial({map:surfaceKit.decal(kind),color:tint,transparent:true,opacity,depthWrite:false,polygonOffset:true,polygonOffsetFactor:-2});
      mat.userData={softTexture:true,decal:true};
      const m=plane(root,x,kind==='contact'?.022:kind==='puddle'?.038:.049,z,w,d,mat,true);m.renderOrder=kind==='contact'?1:2;return m;
    }
    function contact(x,z,w,d,opacity=.85){return decal('contact',x,z,w+2,d+2,'#ffffff',opacity);}
    function glow(parent,x,y,z,color='#ffbd83',scale=2,opacity=.46){
      const mat=new THREE.SpriteMaterial({map:surfaceKit.decal('glow'),color,transparent:true,opacity,depthWrite:false,blending:THREE.AdditiveBlending});
      const s=new THREE.Sprite(mat);s.position.set(x,y,z);s.scale.set(scale,scale,1);parent.add(s);return s;
    }
    function spar(x1,y1,z1,x2,y2,z2,width,mat){
      const a=new V(x1,y1,z1),b=new V(x2,y2,z2),delta=b.clone().sub(a),mid=a.add(b).multiplyScalar(.5);
      const m=box(root,mid.x,mid.y,mid.z,width,delta.length(),width,mat,false);m.quaternion.setFromUnitVectors(new V(0,1,0),delta.normalize());return m;
    }
    function cable(points,r=.035){const curve=new THREE.CatmullRomCurve3(points.map(p=>new V(...p)));const m=new THREE.Mesh(new THREE.TubeGeometry(curve,24,r,5,false),rubber);root.add(m);return m;}
    function lamp(x,y,z,w=1.2,color='#ffc58c'){
      box(root,x,y,z,w,.2,.32,charcoal,false);const face=plane(root,x,y-.035,z+.17,w*.83,.09,new THREE.MeshBasicMaterial({color}));
      glow(root,x,y,z+.23,color,w*2.7,.32);
      if(w>1){const light=new THREE.PointLight(color,6,13,2);light.position.set(x,y-.2,z+.5);root.add(light);}
      return face;
    }
    function ventSteam(x,y,z,scale=2.5){
      for(let i=0;i<3;i++){const mat=new THREE.SpriteMaterial({map:surfaceKit.decal('steam'),color:'#b2c8d3',transparent:true,opacity:.27,depthWrite:false});const sprite=new THREE.Sprite(mat);sprite.position.set(x,y+i*.7,z);sprite.scale.set(scale,scale*1.5,1);root.add(sprite);steam.push({sprite,x,y,z,phase:i*2.1,scale});}
    }

    // The same real panorama drives visible sky, reflections and key-light direction.
    const sunDirection=new V(...(window.ZERO_ENVIRONMENT_META?.sunDirection||[-.524,.786,.328])).normalize();
    scene.fog=new THREE.FogExp2('#a6b3b8',.004);
    scene.userData.environmentPalette={skyTop:'#7298b1',skyHorizon:'#d8d7cd',fog:'#a6b3b8',water:'#527682',key:'#fff0d8',sunColor:'#fff0d8',sunDirection:sunDirection.toArray(),exposure:1.02,environmentIntensity:.9};
    scene.userData.skyImage=window.ZERO_SKY_IMAGE||null;
    if(window.ZERO_ENVIRONMENT){scene.background=window.ZERO_ENVIRONMENT;scene.backgroundIntensity=1;scene.backgroundBlurriness=.015;}
    else{
      scene.background=new THREE.Color('#9aafbb');
      const sky=new THREE.Mesh(new THREE.SphereGeometry(500,24,16),new THREE.ShaderMaterial({side:THREE.BackSide,depthWrite:false,fog:false,
        vertexShader:'varying vec3 p;void main(){p=position;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.0);}',
        fragmentShader:'varying vec3 p;void main(){float h=normalize(p).y;float n=sin(p.x*.019+p.z*.011)*sin(p.z*.016-p.x*.012);vec3 c=mix(vec3(.66,.69,.67),vec3(.28,.43,.56),smoothstep(-.04,.8,h));c+=vec3(.09)*smoothstep(.1,.75,n)*(1.-smoothstep(.4,.9,h));gl_FragColor=vec4(c,1.);\n#include <tonemapping_fragment>\n#include <colorspace_fragment>\n}'
      }));root.add(sky);
    }
    const hemi=new THREE.HemisphereLight('#c6d8e3','#68716b',1.1);scene.add(hemi);
    const sunlight=new THREE.DirectionalLight('#fff0d8',2.8);sunlight.position.copy(sunDirection).multiplyScalar(75);sunlight.castShadow=true;
    sunlight.shadow.mapSize.set(1024,1024);Object.assign(sunlight.shadow.camera,{left:-55,right:55,top:60,bottom:-55,near:1,far:170});
    sunlight.shadow.normalBias=.025;sunlight.shadow.bias=-.0003;scene.add(sunlight);
    const fill=new THREE.DirectionalLight('#c6d8df',.4);fill.position.set(35,25,35);scene.add(fill);
    const sea=plane(root,0,-1.45,0,500,500,waterMat,true);sea.userData.environmentWater=true;sea.receiveShadow=false;
    function coastline(zOffset,seedOffset){
      const vertices=[],uv=[],indices=[],nx=52,nz=13;
      for(let z=0;z<=nz;z++)for(let x=0;x<=nx;x++){
        const px=-230+x*460/nx,pz=zOffset-z*95/nz;
        const ridge=10+Math.sin(px*.021+seedOffset)*8+Math.sin(px*.053)*4+Math.cos(px*.093+z*.7)*2;
        const slope=Math.sin(Math.min(1,z/nz*1.9)*Math.PI*.57);
        vertices.push(px,Math.max(-1,ridge*slope+Math.sin(x*1.4+z*.8)*1.2-2),pz-zOffset);uv.push(px/12,pz/12);
        if(z<nz&&x<nx){const i=z*(nx+1)+x;indices.push(i,i+nx+1,i+1,i+1,i+nx+1,i+nx+2);}
      }
      const g=new THREE.BufferGeometry();g.setAttribute('position',new THREE.Float32BufferAttribute(vertices,3));g.setAttribute('uv',new THREE.Float32BufferAttribute(uv,2));g.setIndex(indices);g.computeVertexNormals();
      const m=new THREE.Mesh(g,darkRock);m.position.z=zOffset;root.add(m);
    }
    coastline(-120,0);coastline(-185,2.4);
    box(root,0,.2,-90,235,2.5,9,ivory,false);
    for(let i=0;i<13;i++){
      const x=-106+i*17,z=-101-random()*12,h=6+random()*15;
      box(root,x,h/2,z,10+random()*7,h,11+random()*8,charcoal,false);
      if(i%3===0){pipe(x,h,z,x,h+7,z,.1,edge);const s=glow(root,x,h+7,z,'#f6b986',1.8,.6);warningLights.push(s);}
    }
    function crane(x,z,h,dir){
      for(const side of[-1,1]){spar(x+side*3,0,z-2,x+side*1.4,h,z,.48,teal);spar(x+side*3,0,z+2,x+side*1.4,h,z,.48,teal);}
      box(root,x,h,z,4.2,1.4,4,teal,false);
      spar(x,h+.4,z,x+dir*22,h+5,z,.5,rust);spar(x,h+2,z,x+dir*22,h+6.3,z,.35,rust);
      for(let i=0;i<6;i++)spar(x+dir*i*3.7,h+2+i*.7,z,x+dir*(i+1)*3.7,h+.4+(i+1)*.78,z,.13,edge);
      pipe(x+dir*19,h+5,z,x+dir*19,h-12,z,.035,rubber);box(root,x+dir*19,h-12,z,.7,.4,.8,charcoal,false);
      const warning=glow(root,x+dir*22,h+6,z,'#ffb27e',2.2,.65);warningLights.push(warning);
    }
    crane(-61,-78,31,1);crane(57,-77,37,-1);crane(97,-102,29,-1);

    // Entire combat space is flat and all collision shapes agree with the visible cover.
    const concrete=surfaceKit.material('asphalt','#e6e9e7',{roughness:.58,metalness:.16,bumpScale:.055});
    const deck = box(root, 0, -.8, -2, 84, 1.6, 90, concrete); deck.castShadow = false;
    const road=surfaceKit.material('asphalt','#d4dbdc',{roughness:.52,metalness:.18,bumpScale:.045});
    plane(root, 0, .015, -1, 12, 77, road, true);
    plane(root, -15, .016, 5, 31, 8, road, true);
    plane(root, 15, .016, -9, 31, 8, road, true);
    for (let i = 0; i < 12; i++) {
      plane(root, -5.45, .025, -34 + i * 6, .13, 3.1, yellow, true);
      plane(root, 5.45, .025, -34 + i * 6, .13, 3.1, yellow, true);
    }
    groundMark('07', 0, 21, 5.5, 3.2);
    groundMark('NORTH', 0, -19, 5.2, 1.8);
    // Uneven water film, road repairs, inset drainage and reflected work lights.
    for(const [x,z,w,d,turn] of [[-3,26,8,4,.3],[5,18,7,3,-.4],[-2,12,4,7,.1],[4,2,7,3,.7],[-4,-10,5,4,-.2],[3,-23,8,4,.4],[-22,3,9,5,.3],[23,-6,6,5,-.7],[-10,26,8,3,.3],[14,22,7,4,-.5]]){
      const puddle=decal('puddle',x,z,w,d,'#b4c5ce',.75);puddle.rotation.z=turn;
    }
    for(const [x,z] of [[-6,21],[6,8],[-6,-6],[6,-23],[-22,-1],[24,-5]]){
      const m=new THREE.MeshBasicMaterial({map:surfaceKit.decal('drain'),color:'#a6b6be'});m.userData={softTexture:true,decal:true};
      plane(root,x,.028,z,1.7,.58,m,true);contact(x,z,1.7,.58,.4);
    }
    for(const [x,z,w,d,c]of[[-11,18,2,8,'#d8ae80'],[9,3,1.8,7,'#b7d7dd'],[-11,-12,2,7,'#e0b184'],[25,-14,2,8,'#cddad9']])decal('reflection',x,z,w,d,c,.52);
    for (const x of [-40.6, 40.6]) {
      box(root, x, .33, -2, .7, .66, 88, ivory);
      box(root, x, 1.5, -2, .12, .12, 88, edge, false);
      for (const z of [-40, -26, -12, 2, 16, 30, 40]) box(root, x, .9, z, .16, 1.8, .16, charcoal);
    }
    box(root, 0, .35, -46, 82, .7, 1, ivory); box(root, 0, .35, 42, 82, .7, 1, ivory);
    for (const z of [-33, -20, -7, 6, 19]) {
      for (const x of [-6.4, 6.4]) {
        const pole = box(root, x, .52, z, .32, 1.04, .42, charcoal);
        box(root, x, 1.04, z, .35, .11, .46, luminous, false);
      }
    }

    const architecture=window.createArchitecture(THREE,root,surfaceKit,{collider,contact,lamp,occluder:mesh=>raycastMeshes.push(mesh)});
    architecture.warehouse({x:-28,z:-25,w:17,d:15,h:6.15,label:'COASTAL MAINTENANCE  /  BAY 01'});
    architecture.office({x:28,z:-30,w:16,d:15,label:'OPERATIONS'});
    architecture.serviceShed({x:-30,z:23,w:14,d:13,h:4.15,label:'PORT SERVICES  /  07'});
    architecture.serviceShed({x:32,z:21,w:12,d:12,h:3.9,label:'REPAIRS  /  03'});
    architecture.serviceShed({x:-4,z:-38,w:7,d:5,h:3.15,label:'RADIO CONTROL'});
    architecture.radioMast({x:6,z:-38.5});

    // Service bridge keeps the central approach open and creates strong depth.
    for (const x of [-13, 13]) {
      const foot = box(root, x, 2.65, -16, .65, 5.3, .85, charcoal); collider(x, -16, .65, .85, 5.3, foot);
    }
    const bridge = box(root, 0, 5.3, -16, 26.6, .65, 1.3, teal); raycastMeshes.push(bridge);
    box(root, 0, 5.65, -15.32, 26.6, .14, .12, ivory);
    pipe(-14, 6.2, -16, 14, 6.2, -16, .18, amber);
    for (const x of [-9, -3, 3, 9]) box(root, x, 5.97, -16, .10, 1, .1, edge, false);
    for(const z of[-16.65,-15.35]){
      box(root,0,6.8,z,26.7,.12,.12,edge,false);
      for(let x=-12;x<=12;x+=4){box(root,x,6.1,z,.10,1.4,.10,edge,false);if(x<12)spar(x,5.55,z,x+4,6.76,z,.075,edge);}
    }
    lamp(-10,5.08,-15.2,1.5);lamp(10,5.08,-15.2,1.5);
    cable([[-13,6.5,-16],[-4,5.1,-15.4],[6,4.8,-15.8],[13,6.5,-16]],.055);
    cable([[-26,8.8,-18],[-18,7.3,-11],[-9,6.6,-9],[2,8,-15]],.047);

    const rivets=[];
    function crate(x, z, w, d, h, mat = rust, text = 'ZS') {
      const shell=surfaceKit.material('corrugated',mat===rust?'#bd7955':mat===teal?'#52777a':'#a8b4b0',{roughness:.55,metalness:.52,bumpScale:.07});
      const body = box(root, x, h / 2, z, w, h, d, shell); collider(x, z, w, d, h, body);contact(x,z,w,d,.9);
      box(root, x, h + .035, z, w + .1, .14, d + .1, charcoal);
      for (const a of [-1, 1]) {
        for(const b of[-1,1])box(root,x+a*(w/2-.07),h/2,z+b*(d/2+.015),.17,h+.12,.17,mat);
        box(root,x,.13,z+a*(d/2+.04),w,.2,.16,charcoal,false);
        for(const y of[.18,h*.5,h-.15])rivets.push([x+a*(w/2-.07),y,z+d/2+.112]);
      }
      for(let i=-w/2+.52;i<w/2-.3;i+=.78)box(root,x+i,h/2,z+d/2+.035,.095,h-.25,.08,shell,false);
      box(root,x,h/2,z+d/2+.09,.045,h-.23,.12,charcoal,false);
      for(const side of[-1,1]){
        box(root,x+side*w*.24,h*.5,z+d/2+.145,.055,h*.78,.07,edge,false);
        box(root,x+side*w*.24,h*.42,z+d/2+.20,.24,.06,.07,edge,false);
        box(root,x+side*w*.24,h*.75,z+d/2+.18,.17,.09,.10,rust,false);
      }
      plane(root,x-w*.21,h*.79,z+d/2+.18,Math.min(2,w*.4),Math.min(.6,h*.24),label(text,'MAX GROSS  30 480 KG','#d8cfb3',mat===rust?'#724c37':'#25434a'));
      const warning=plane(root,x+w*.30,h*.25,z+d/2+.183,.46,.34,label('!','', '#e9c26f','#353d38',128,100));
      return body;
    }
    crate(-15, 14, 8, 3.8, 3.2, rust, 'C-17');
    crate(22, 11, 8.5, 3.6, 3.0, teal, 'C-08');
    crate(-9, 5, 3.1, 3.3, 1.9, ivory, '07');
    crate(9.3, -5, 3.6, 3.5, 2.2, rust, '04');
    crate(-13.8, -9.5, 4.3, 3.4, 2.0, teal, '09');
    crate(18.2, -17.2, 3.2, 2.8, 2.3, ivory, '02');
    crate(-13.3, -29, 4, 3.2, 2.3, rust, '11');
    crate(8.3, -26, 3.1, 3.4, 1.8, teal, '12');
    // Ground-level foreground layers: battered barriers, drums and cable reels.
    for(const [x,z]of[[-7.4,23],[12.6,16],[-18.8,-2]]){
      const barrier=box(root,x,.53,z,2.3,1.06,.52,ivory);collider(x,z,2.3,.52,1.06,barrier);contact(x,z,2.3,.52,.85);
      plane(root,x,.65,z+.267,2.05,.26,surfaceKit.material('painted','#b99a57',{roughness:.72}));
      for(let i=-.85;i<1;i+=.42){const stripe=plane(root,x+i,.65,z+.272,.16,.27,charcoal);stripe.rotation.z=-.45;}
    }
    for(const [x,z]of[[-21,18],[-22.15,18.3],[27,15],[-17,-26]]){
      const barrel=cylinder(root,x,.69,z,.43,1.38,teal,16);collider(x,z,.86,.86,1.38,barrel);contact(x,z,.86,.86,.8);
      for(const y of[.15,.73,1.26])torus(root,x,y,z,.435,.026,edge,true);
      cylinder(root,x,1.39,z,.41,.035,charcoal,16);
      plane(root,x,.8,z+.434,.46,.28,label('07','FUEL / SERVICE','#b9b89e','#2a4144',256,120));
    }
    for(let i=0;i<24;i++){
      const x=(i%2?1:-1)*(6.4+random()*4.5),z=-30+random()*62;
      const scrap=box(root,x,.037,z,.13+random()*.43,.028,.12+random()*.32,i%3?edge:rust,false);scrap.rotation.y=random()*Math.PI;
    }
    cable([[-23.6,.09,-3],[-21,.09,1],[-19,.09,8],[-19.3,.09,15]],.045);
    cable([[22.8,.09,-8],[26,.09,-4],[27,.09,2],[29,.09,5]],.05);
    cable([[-7.8,1.4,24],[-8,1.0,22],[-10,.11,20],[-13,.09,18]],.055);
    for(const x of[9.8,17.8]){
      const post=box(root,x,2.6,22,.20,5.2,.25,teal);collider(x,22,.20,.25,5.2,post);
    }
    box(root,13.8,5.18,22,8.4,.24,.38,teal);spar(9.8,4.15,22,11.1,5.12,22,.15,edge);spar(17.8,4.15,22,16.5,5.12,22,.15,edge);
    lamp(13.8,5.06,22.2,1.7);cable([[9.8,5.0,22],[13.8,4.55,22.1],[17.8,5.0,22]],.025);
    decal('reflection',13.8,23,1.7,8,'#edb788',.62);
    // A low generator creates optional cover without hiding the far ring.
    const generator = cylinder(root, 0, 1.05, -3, 1.8, 2.1, charcoal, 12); collider(0, -3, 3.4, 3.4, 2.1, generator);
    contact(0,-3,3.8,3.8,.95);
    cylinder(root, 0, 2.15, -3, 1.95, .22, ivory, 12);
    torus(root, 0, 1.7, -3, 1.82, .06, luminous, true);
    for (const x of [-1.1, 0, 1.1]) pipe(x, 2.4, -3.5, x, 2.4, -2.4, .11, edge);

    // Side tanks and a few coastal plants add scale and break the rectilinear forms.
    for (const [x, z] of [[-36, -9], [35, -10], [-35, 5]]) {
      const tank = cylinder(root, x, 2, z, 1.8, 4, ivory, 16); collider(x, z, 3.6, 3.6, 4, tank);
      torus(root, x, 3.5, z, 1.82, .13, edge, true); torus(root, x, .5, z, 1.82, .13, edge, true);
      cylinder(root, x, 4.16, z, 1.5, .32, teal, 16); pipe(x, 4.4, z, x, 5.5, z, .2, charcoal);
    }
    const grassGeo = new THREE.ConeGeometry(.32, 1.3, 4);
    const grassMat = material('grass', '#657e64', 1, 0);
    for (let i = 0; i < 22; i++) {
      const side = i % 2 ? 1 : -1, x = side * (37.5 + random() * 1.2), z = -40 + random() * 80;
      const stone = new THREE.Mesh(new THREE.DodecahedronGeometry(.3 + random() * .55, 0), rockMat); stone.position.set(x, .15, z); stone.scale.y = .7; root.add(stone);
      if (i % 2 === 0) {
        const grass = new THREE.Mesh(grassGeo, grassMat); grass.position.set(x - side * .3, .5, z + .7); grass.rotation.z = side * .16; root.add(grass);
      }
    }

    function relay(id,name,x,z){
      const group=new THREE.Group();group.position.set(x,0,z);root.add(group);contact(x,z,1.8,1.3,.8);
      const cabinetMat=surfaceKit.material('painted','#a8af9f',{roughness:.58,metalness:.48});
      const indicator=new THREE.MeshStandardMaterial({color:'#a27d3c',emissive:'#b9802a',emissiveIntensity:.3,roughness:.28,metalness:.25});
      box(group,0,.09,0,1.58,.18,1.12,ivory,false);
      const body=box(group,0,1.05,0,1.18,1.78,.70,cabinetMat);collider(x,z,1.18,.70,1.94,body);
      box(group,0,1.05,.374,1.06,1.65,.045,charcoal,false);
      box(group,0,1.06,.404,.97,1.56,.03,cabinetMat,false);
      for(const y of[.56,1.52])box(group,-.48,y,.43,.055,.18,.06,edge,false);
      box(group,.36,1.08,.445,.035,.20,.055,edge,false);
      plane(group,-.21,1.45,.425,.36,.21,glass);
      const led=cylinder(group,.34,1.62,.438,.045,.025,indicator,12);led.rotation.x=Math.PI/2;
      plane(group,0,.78,.428,.55,.33,label('!','ELECTRICAL','#e8cd76','#424a45',256,160));
      plane(group,0,1.85,.37,.86,.15,label('LINK '+name,'PORT CONTROL','#deddd0','#36454a',512,140));
      box(group,0,1.98,0,1.26,.08,.78,edge,false);
      const aerial=cylinder(group,-.42,2.45,-.18,.019,.88,edge,8);
      box(group,-.42,2.02,-.18,.09,.12,.09,rubber,false);
      for(let i=0;i<5;i++)box(group,-.29+i*.145,.36,.429,.085,.025,.015,charcoal,false);
      let active=false;
      const obj={id,name,position:new V(x,0,z),group,
        setActive(value){active=!!value;indicator.color.set(active?'#74ac62':'#a27d3c');indicator.emissive.set(active?'#709e53':'#b9802a');},
        update(dt,time){indicator.emissiveIntensity=active?.55:.22+Math.max(0,Math.sin(time*2+id))*.15;}
      };animated.push(obj);return obj;
    }
    const relays = [relay(0, 'A', -24, -5), relay(1, 'B', 23, -10), relay(2, 'C', 0, -29)];
    for (const [x, z, name] of [[-24, -1, 'A'], [23, -6, 'B'], [0, -25, 'C']]) groundMark(name, x, z, 2.8, 2.3);

    const landing=new THREE.Group();landing.position.set(0,0,31);root.add(landing);
    const landingPaint=new THREE.MeshStandardMaterial({color:'#d5d5bc',roughness:.93,metalness:0});
    const landingMat=new THREE.MeshStandardMaterial({color:'#b09c58',emissive:'#806b31',emissiveIntensity:.05,roughness:.5});
    torus(landing,0,.032,0,3.65,.034,landingPaint,true);
    for(let i=0;i<8;i++){const a=i*Math.PI/4;box(landing,Math.sin(a)*3.9,.055,Math.cos(a)*3.9,.16,.10,.16,landingMat,false);}
    groundMark('H',0,31,3.2,3.1);
    let extractionActive=false;
    const extraction={position:new V(0,0,31),radius:3.6,group:landing,
      setActive(v){extractionActive=!!v;landingMat.color.set(v?'#99b77c':'#b09c58');landingMat.emissive.set(v?'#89aa63':'#806b31');landingMat.emissiveIntensity=v?.65:.05;}
    };

    if(rivets.length){
      const bolts=new THREE.InstancedMesh(new THREE.CylinderGeometry(.032,.032,.027,6),edge,rivets.length),matrix=new THREE.Matrix4();
      const q=new THREE.Quaternion().setFromAxisAngle(new V(1,0,0),Math.PI/2);
      rivets.forEach((p,i)=>{matrix.compose(new V(...p),q,new V(1,1,1));bolts.setMatrixAt(i,matrix);});bolts.instanceMatrix.needsUpdate=true;root.add(bolts);
    }
    const rainCount=1600,rainPositions=new Float32Array(rainCount*6),rainSeeds=[];
    for(let i=0;i<rainCount;i++)rainSeeds.push([random()*88-44,random()*24,random()*88-44]);
    const rainGeo=new THREE.BufferGeometry();rainGeo.setAttribute('position',new THREE.BufferAttribute(rainPositions,3));
    const rain=new THREE.LineSegments(rainGeo,new THREE.LineBasicMaterial({color:'#a2becb',transparent:true,opacity:.21,depthWrite:false}));rain.frustumCulled=false;scene.add(rain);
    rain.visible=false;
    const weatherProfiles={
      rig: ['#234266',.013,'#92bbff',1.1,.075,.58,1.28],
      day: ['#a6b3b8',.004,'#fff0d8',2.8,1,.9,1.1],
      title: ['#ebb781',.012,'#ffca8a',4.1,.82,.95,1.26],
      mist: ['#c8d6db',.018,'#ffdaac',3.1,.84,.92,1.25],
      rain: ['#708897',.021,'#b0d8ed',1.13,.31,.62,1.32],
      shore: ['#ffbd95',.0078,'#ffd8a6',3.9,.86,1.08,1.53],
      dawn: ['#e7a079',.014,'#ffb064',4.6,.69,.94,1.35]
    };
    let storm=false;
    function weather(name,software){
      const [fog,density,sun,strength,sky,env,ambient]=weatherProfiles[name];
      scene.fog.color.set(fog);scene.fog.density=density;
      sunlight.color.set(sun);sunlight.intensity=strength;
      hemi.intensity=ambient;
      scene.backgroundIntensity=sky;scene.environmentIntensity=env;
      storm=name==='rain';rain.visible=storm;
      rainGeo.setDrawRange(0,software?340:rainCount*2);
      if(name==='title'||name==='dawn'||name==='shore')sunlight.position.set(-43,39,31);
      else sunlight.position.copy(sunDirection).multiplyScalar(75);
    }
    root.updateMatrixWorld(true);
    return {
      weather,
      root, bounds: { minX: -39, maxX: 39, minZ: -42, maxZ: 39 }, spawn: { x: 0, z: 30, yaw: 0 },
      colliders, raycastMeshes, relays, extraction, surfaceKit,
      titleCamera:{position:[4,1.8,31],target:[-7,3,-14]},
      npcSpots:[{x:-3.1,z:24,yaw:.35,name:'港区技师'},{x:3.1,z:23,yaw:-.45,name:'值班员'}],
      npcPatrolPoints:[new V(-4,0,15),new V(4,0,9),new V(-4,0,2)],
      spawnPoints: [new V(-31, 0, 10), new V(31, 0, 1), new V(-12, 0, -35), new V(13, 0, -35), new V(-30, 0, -13), new V(29, 0, -17), new V(-9, 0, 24), new V(12, 0, 21)],
      update(dt, time) {
        waterMat.map.offset.y=time*.003;
        for (const a of animated) a.update(dt, time);
        if(storm)for(let i=0;i<rainCount;i++){
          const p=rainSeeds[i],y=((p[1]-time*14)%24+24)%24,k=i*6;
          rainPositions[k]=p[0];rainPositions[k+1]=y;rainPositions[k+2]=p[2];rainPositions[k+3]=p[0]-.10;rainPositions[k+4]=y-.78;rainPositions[k+5]=p[2]+.04;
        }
        if(storm)rainGeo.attributes.position.needsUpdate=true;
        for(const s of steam){const f=(time*.22+s.phase)%3;s.sprite.position.set(s.x+Math.sin(time*.4+s.phase)*.25,s.y+f*.9,s.z+.18*f);s.sprite.scale.set(s.scale*(.7+f*.3),s.scale*(1+f*.35),1);s.sprite.material.opacity=Math.sin(f/3*Math.PI)*.23;}
        warningLights.forEach((s,i)=>s.material.opacity=.28+Math.max(0,Math.sin(time*1.7+i))*.35);
        if(extractionActive)landingMat.emissiveIntensity=.65+Math.sin(time*2)*.12;
      },
      reset() { for (const r of relays) r.setActive(false); extraction.setActive(false); }
    };
  };
})();
