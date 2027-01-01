/* ZERO STATION surfaces — scanned photographic assets with procedural fallbacks.
   Geometry owns UV metres; material repeat is never silently scaled a second time. */
(function () {
  'use strict';
  const kits = new WeakMap();
  const photoLibraries = new WeakMap();
  const assetLoads = new WeakMap();
  const canonicalKind = kind => ({asphalt_02:'asphalt',brick_wall_001:'brick',rusty_metal_sheet:'rust'})[kind] || kind;

  // Small world-space variations break up repeated photographs without another image.
  // This augments measured PBR data; it never replaces a character or a building mesh.
  function addProceduralDetail(material) {
    material.customProgramCacheKey = () => 'zero-surface-detail-v4';
    material.onBeforeCompile = shader => {
      shader.vertexShader = shader.vertexShader.replace('#include <common>', '#include <common>\nvarying vec3 vZeroWorldPosition;');
      shader.vertexShader = shader.vertexShader.replace('#include <worldpos_vertex>', `#include <worldpos_vertex>
        vec4 zeroPosition = vec4(transformed, 1.0);
        #ifdef USE_BATCHING
          zeroPosition = batchingMatrix * zeroPosition;
        #endif
        #ifdef USE_INSTANCING
          zeroPosition = instanceMatrix * zeroPosition;
        #endif
        vZeroWorldPosition = (modelMatrix * zeroPosition).xyz;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <common>', `#include <common>
        varying vec3 vZeroWorldPosition;
        float zeroHash(vec2 p) { return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453); }
        float zeroNoise(vec2 p) {
          vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
          return mix(mix(zeroHash(i), zeroHash(i + vec2(1.0, 0.0)), f.x),
            mix(zeroHash(i + vec2(0.0, 1.0)), zeroHash(i + vec2(1.0, 1.0)), f.x), f.y);
        }`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <color_fragment>', `#include <color_fragment>
        vec2 zeroSurfacePoint = vZeroWorldPosition.xz + vZeroWorldPosition.yy * vec2(0.71, 0.43);
        float zeroMacro = zeroNoise(zeroSurfacePoint * 0.19);
        float zeroGrain = zeroNoise(zeroSurfacePoint * 95.0);
        float zeroFootprint = max(length(dFdx(vZeroWorldPosition)), length(dFdy(vZeroWorldPosition)));
        float zeroFineFade = 1.0 - smoothstep(0.006, 0.035, zeroFootprint);
        diffuseColor.rgb *= 0.967 + zeroMacro * 0.06 + (zeroGrain - 0.5) * 0.016 * zeroFineFade;`);
      shader.fragmentShader = shader.fragmentShader.replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>
        roughnessFactor = clamp(roughnessFactor + (zeroMacro - 0.5) * 0.055 + (zeroGrain - 0.5) * 0.025 * zeroFineFade, 0.045, 1.0);`);
    };
  }

  function loadImage(source) {
    return new Promise((resolve,reject) => {
      if(!source || typeof source !== 'string') { reject(new Error('Missing image source')); return; }
      const image = typeof Image !== 'undefined' ? new Image() : document.createElement('img');
      let settled=false;
      const finish=() => { if(settled)return;settled=true;image.onload=image.onerror=null;resolve(image); };
      image.onload=finish;
      image.onerror=() => { if(settled)return;settled=true;reject(new Error('Embedded image did not decode')); };
      image.decoding='async';
      try { image.src=source;if(image.complete&&(image.naturalWidth||image.width)>0)finish(); }
      catch(error) { reject(error); }
    });
  }

  function meanRoughness(image, fallback) {
    if(!image)return fallback;
    try {
      const c=document.createElement('canvas');c.width=c.height=32;
      const cx=c.getContext('2d',{willReadFrequently:true});cx.drawImage(image,0,0,32,32);
      const bytes=cx.getImageData(0,0,32,32).data;let sum=0;
      for(let i=1;i<bytes.length;i+=4)sum+=bytes[i];
      return Math.max(.06,Math.min(1,sum/(1024*255)));
    } catch(_){return fallback;}
  }

  // Four grayscale tiles keep data channels out of WebP chroma subsampling.
  function unpackAuxiliary(image, size) {
    if (!Number.isInteger(size) || size < 1 || size > 2048 || image.width !== size * 4 || image.height !== size) throw new Error('Invalid surface atlas');
    const source = document.createElement('canvas'); source.width = size * 4; source.height = size;
    const sx = source.getContext('2d', { willReadFrequently: true }); sx.drawImage(image, 0, 0);
    const input = sx.getImageData(0, 0, size * 4, size).data;
    const normal = document.createElement('canvas'), roughness = document.createElement('canvas');
    normal.width = normal.height = roughness.width = roughness.height = size;
    const nx = normal.getContext('2d'), rx = roughness.getContext('2d');
    const normals = nx.createImageData(size, size), roughs = rx.createImageData(size, size);
    for (let y = 0; y < size; y++) for (let x = 0; x < size; x++) {
      const p = (y * size * 4 + x) * 4, out = (y * size + x) * 4;
      let a = input[p] / 127.5 - 1, b = input[p + size * 4] / 127.5 - 1, c = input[p + size * 8] / 127.5 - 1;
      const length = Math.hypot(a, b, c) || 1;
      normals.data[out] = Math.round((a / length + 1) * 127.5);
      normals.data[out + 1] = Math.round((b / length + 1) * 127.5);
      normals.data[out + 2] = Math.round((c / length + 1) * 127.5);
      normals.data[out + 3] = 255;
      roughs.data[out] = roughs.data[out + 1] = roughs.data[out + 2] = input[p + size * 12];
      roughs.data[out + 3] = 255;
    }
    nx.putImageData(normals, 0, 0); rx.putImageData(roughs, 0, 0);
    return { normal, roughness };
  }

  function decodeDataURI(uri) {
    const comma=uri.indexOf(',');if(comma<0)throw new Error('Invalid embedded HDR');
    const header=uri.slice(0,comma),payload=uri.slice(comma+1);
    const binary=/;base64/i.test(header)?atob(payload):decodeURIComponent(payload);
    const bytes=new Uint8Array(binary.length);for(let i=0;i<binary.length;i++)bytes[i]=binary.charCodeAt(i);
    return bytes.buffer;
  }

  function buildSkyPreview(THREE, decoded, exposure) {
    const sw=decoded.width,sh=decoded.height,data=decoded.data;
    const half=decoded.type===THREE.HalfFloatType;
    const read=i=>half?THREE.DataUtils.fromHalfFloat(data[i]):data[i];
    const stride=data.length/(sw*sh);
    const w=Math.min(1024,sw),h=Math.max(1,Math.round(sh*w/sw));
    const canvas=document.createElement('canvas');canvas.width=w;canvas.height=h;
    const cx=canvas.getContext('2d'),pixels=cx.createImageData(w,h);
    let peak=0,peakX=0,peakY=0;
    // Solar lobe is located from HDR radiance, not the tone-mapped photograph.
    for(let y=0;y<Math.floor(sh*.49);y++)for(let x=0;x<sw;x++){
      const p=(y*sw+x)*stride,l=read(p)*.2126+read(p+1)*.7152+read(p+2)*.0722;
      if(Number.isFinite(l)&&l>peak){peak=l;peakX=x;peakY=y;}
    }
    const toByte=v=>{v=Math.max(0,Math.min(1,v));return Math.round(255*(v<=.0031308?v*12.92:1.055*Math.pow(v,1/2.4)-.055));};
    const fit=v=>(v*(v+.0245786)-.000090537)/(v*(.983729*v+.432951)+.238081);
    for(let y=0;y<h;y++)for(let x=0;x<w;x++){
      const source=(Math.min(sh-1,Math.floor((y+.5)*sh/h))*sw+Math.min(sw-1,Math.floor((x+.5)*sw/w)))*stride;
      const er=read(source)*exposure/.6,eg=read(source+1)*exposure/.6,eb=read(source+2)*exposure/.6;
      // Exact r180 ACES input/fit/output matrices, followed by the sRGB transfer.
      const r=fit(.59719*er+.35458*eg+.04823*eb);
      const g=fit(.07600*er+.90834*eg+.01566*eb);
      const b=fit(.02840*er+.13383*eg+.83777*eb);
      const out=(y*w+x)*4;
      pixels.data[out]=toByte(1.60475*r-.53108*g-.07367*b);
      pixels.data[out+1]=toByte(-.10208*r+1.10813*g-.00605*b);
      pixels.data[out+2]=toByte(-.00327*r-.07276*g+1.07602*b);
      pixels.data[out+3]=255;
    }
    cx.putImageData(pixels,0,0);
    const latitude=(.5-(peakY+.5)/sh)*Math.PI;
    const longitude=((peakX+.5)/sw-.5)*Math.PI*2;
    const sunDirection=[Math.cos(longitude)*Math.cos(latitude),Math.sin(latitude),Math.sin(longitude)*Math.cos(latitude)];
    return {canvas,metadata:{width:sw,height:sh,previewWidth:w,previewHeight:h,exposure,
      sunDirection,sunElevationDegrees:latitude*180/Math.PI,peakRadiance:peak,skyRotation:0}};
  }

  function decodeDeltaEnvironment(THREE, buffer, settings) {
    const { width, height } = settings;
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || buffer.byteLength !== width * height * 4) throw new Error('Invalid packed sky');
    const rgbe = new Uint8Array(buffer.slice(0));
    for (let y = 0; y < height; y++) {
      const row = y * width * 4;
      for (let i = 4; i < width * 4; i++) rgbe[row + i] = (rgbe[row + i] + rgbe[row + i - 4]) & 255;
    }
    const data = new Uint16Array(width * height * 4);
    // Match HDRLoader r180 exactly, including its 255 scale and half-float clamp.
    for (let i = 0; i < rgbe.length; i += 4) {
      const scale = Math.pow(2, rgbe[i + 3] - 128) / 255;
      for (let c = 0; c < 3; c++) data[i + c] = THREE.DataUtils.toHalfFloat(Math.min(rgbe[i + c] * scale, 65504));
      data[i + 3] = THREE.DataUtils.toHalfFloat(1);
    }
    return { width, height, data, type: THREE.HalfFloatType };
  }

  async function loadEnvironment(THREE, source, report, settings = {}) {
    if(!source)return;
    try {
      const Loader=window.HDRLoader||window.RGBELoader;
      if(!Loader)throw new Error('HDR loader unavailable');
      const buffer = typeof source === 'string' ? decodeDataURI(source) : source;
      const decoded = settings.encoding === 'rgbe-xdelta'
        ? decodeDeltaEnvironment(THREE, buffer, settings)
        : new Loader().setDataType(THREE.HalfFloatType).parse(buffer);
      if(!decoded||!decoded.data||!decoded.width)throw new Error('HDR parse failed');
      const texture=new THREE.DataTexture(decoded.data,decoded.width,decoded.height,THREE.RGBAFormat,decoded.type);
      texture.name='Photographic coastal sky / HDR';texture.mapping=THREE.EquirectangularReflectionMapping;
      texture.colorSpace=THREE.LinearSRGBColorSpace;texture.minFilter=texture.magFilter=THREE.LinearFilter;
      texture.generateMipmaps=false;texture.flipY=true;texture.needsUpdate=true;
      const preview=buildSkyPreview(THREE,decoded,1.02);
      window.ZERO_ENVIRONMENT=texture;window.ZERO_SKY_IMAGE=preview.canvas;window.ZERO_ENVIRONMENT_META=preview.metadata;
      report.environment={loaded:true,width:decoded.width,height:decoded.height,sunElevationDegrees:preview.metadata.sunElevationDegrees};
    } catch(error) { report.environment={loaded:false,error:String(error.message||error)}; }
  }

  window.loadSurfaceAssets = function loadSurfaceAssets(THREE) {
    const input=window.ZERO_ASSETS||{};
    const existing=assetLoads.get(THREE);
    if(existing&&existing.input===input)return existing.promise;
    const promise=(async()=>{
      const library=new Map(),report={loaded:[],failed:[],environment:{loaded:false}};
      const entries=Object.entries(input.surfaces||{});
      const results=await Promise.allSettled(entries.map(async([name,entry])=>{
        const kind=canonicalKind(name);
        const [map, auxiliary] = await Promise.all([loadImage(entry.map), (async () => {
          if (entry.aux) {
            if (entry.auxCodec !== 'normal-rgb-roughness-gray-atlas') throw new Error('Unsupported surface atlas');
            return unpackAuxiliary(await loadImage(entry.aux), entry.auxSize);
          }
          const [normal, roughness] = await Promise.all([entry.normal ? loadImage(entry.normal) : null, entry.roughness ? loadImage(entry.roughness) : null]);
          return { normal, roughness };
        })()]);
        const { normal, roughness } = auxiliary;
        library.set(kind,{map,normal,roughness,meters:Math.max(.1,Number(entry.meters)||2),
          meanRoughness:meanRoughness(roughness,kind==='rust'?.85:.8),normalScale:Number(entry.normalScale)||1,
          photographic:true});
        return {kind,normal:!!normal,roughness:!!roughness,mapSize:[map.width,map.height],normalSize:normal?[normal.width,normal.height]:null,roughnessSize:roughness?[roughness.width,roughness.height]:null};
      }));
      results.forEach((result,i)=>result.status==='fulfilled'?report.loaded.push(result.value):report.failed.push({kind:canonicalKind(entries[i][0]),error:String(result.reason.message||result.reason)}));
      photoLibraries.set(THREE,library);
      if(kits.has(THREE)){kits.get(THREE).disposeCachedMaterials?.();kits.delete(THREE);}
      await loadEnvironment(THREE,input.environment&&input.environment.sky,report,input.environment||{});
      window.ZERO_ASSET_REPORT=report;
      return report;
    })();
    assetLoads.set(THREE,{input,promise});return promise;
  };

  window.createSurfaceKit = function (THREE) {
    if (kits.has(THREE)) return kits.get(THREE);
    const size = 512, sources = new Map(), materials = new Map(), geometries = new Map(), decals = new Map();
    const descriptions = {
      asphalt: { rgb:[87,94,94], rough:.76, metal:0, bump:.045 },
      concrete: { rgb:[172,176,170], rough:.89, metal:0, bump:.045 },
      plaster: { rgb:[210,207,196], rough:.91, metal:0, bump:.018 },
      brick: { rgb:[155,99,74], rough:.86, metal:0, bump:.045 },
      painted: { rgb:[188,191,183], rough:.57, metal:.42, bump:.012 },
      corrugated: { rgb:[174,178,171], rough:.62, metal:.48, bump:.065 },
      metal: { rgb:[164,174,178], rough:.34, metal:.82, bump:.008 },
      rust: { rgb:[163,111,74], rough:.91, metal:.30, bump:.035 },
      rubber: { rgb:[151,157,155], rough:.91, metal:.02, bump:.013 },
      fabric: { rgb:[174,177,165], rough:.97, metal:0, bump:.014 },
      glass: { rgb:[130,151,161], rough:.20, metal:.65, bump:.004 },
      rock: { rgb:[134,145,146], rough:.98, metal:.01, bump:.09 },
      water: { rgb:[146,165,173], rough:.24, metal:.64, bump:.025 }
    };
    const canvas = (w=size,h=size) => { const c=document.createElement('canvas');c.width=w;c.height=h;return c; };
    const hash=(x,y,s)=>{let n=Math.imul(x+374761393,668265263)^Math.imul(y+1442695041,1274126177)^s;n=Math.imul(n^(n>>>13),1274126177);return((n^(n>>>16))>>>0)/4294967295;};
    const smooth=t=>t*t*(3-2*t);
    function noise(x,y,scale,seed){const gx=x/scale,gy=y/scale,ix=Math.floor(gx),iy=Math.floor(gy),tx=smooth(gx-ix),ty=smooth(gy-iy);const a=hash(ix,iy,seed),b=hash(ix+1,iy,seed),c=hash(ix,iy+1,seed),d=hash(ix+1,iy+1,seed);return(a+(b-a)*tx)*(1-ty)+(c+(d-c)*tx)*ty;}
    const texture = (image,color=true) => {const t=image.getContext?new THREE.CanvasTexture(image):new THREE.Texture(image);t.wrapS=t.wrapT=THREE.RepeatWrapping;t.anisotropy=8;t.colorSpace=color?THREE.SRGBColorSpace:THREE.NoColorSpace;t.needsUpdate=true;return t;};
    function photoSource(kind) {
      const library=photoLibraries.get(THREE),entry=library&&(library.get(kind)||kind==='plaster'&&library.get('concrete'));
      if(!entry)return null;
      let image=entry.map;
      if(kind==='plaster'){
        const c=canvas(image.width,image.height),cx=c.getContext('2d');cx.drawImage(image,0,0);cx.fillStyle='rgba(242,238,224,.55)';cx.fillRect(0,0,c.width,c.height);image=c;
      }
      return {map:texture(image),normal:entry.normal?texture(entry.normal,false):null,
        roughness:entry.roughness?texture(entry.roughness,false):null,bump:null,
        photographic:true,meters:entry.meters,meanRoughness:entry.meanRoughness,normalScale:entry.normalScale*(kind==='plaster'?.45:1)};
    }
    function makeSource(kind) {
      if(sources.has(kind))return sources.get(kind);
      const photo=photoSource(kind);if(photo){sources.set(kind,photo);return photo;}
      const p=descriptions[kind]||descriptions.painted, c=canvas(),height=canvas(),rough=canvas();
      const cx=c.getContext('2d'),hx=height.getContext('2d'),rx=rough.getContext('2d');
      const pixels=cx.createImageData(size,size),heights=hx.createImageData(size,size),roughs=rx.createImageData(size,size);
      const seed=Array.from(kind).reduce((s,v)=>s*31+v.charCodeAt(0),7123)|0;
      for(let y=0;y<size;y++)for(let x=0;x<size;x++){
        const i=(y*size+x)*4,n=hash(x,y,seed),broad=noise(x,y,64,seed+1)-.5,grain=(n-.5)*19;
        let base=p.rgb,delta=broad*35+grain,relief=128+broad*35+grain*1.6,r=p.rough*255;
        if(kind==='asphalt'){delta=broad*24+grain*1.6+(n>.975?30:0);relief=100+grain*2.2+(n>.975?45:0);r+=broad*35;}
        if(kind==='corrugated'){const rib=Math.cos(x*Math.PI/16),groove=Math.pow(Math.max(0,-rib),6);delta+=rib*23-groove*26;relief=128+rib*70;r+=groove*25;}
        if(kind==='metal'){delta+=Math.sin(y*2.3)*4+hash(0,y,seed)*7;relief=128+hash(0,y,seed)*13+grain*.25;}
        if(kind==='rust'){delta+=noise(x,y,13,seed+6)*45-22;relief+=noise(x,y,10,seed+9)*65;r+=broad*22;}
        if(kind==='rubber'){const dot=(x%8-4)**2+(y%8-4)**2<5;delta=grain*.5+(dot?-22:0)+broad*8;relief=dot?85:145;}
        if(kind==='fabric'){const weave=Math.sin(x*Math.PI/3)*Math.sin(y*Math.PI/3);delta=grain*.3+weave*18+broad*12;relief=128+weave*45;}
        if(kind==='water'){const wave=Math.sin(y*.27+Math.sin(x*.017)*2)+Math.sin(y*.09+x*.014)*.6;delta=wave*14+grain*.12;relief=128+wave*23;r=60+wave*7;}
        if(kind==='glass'){delta=grain*.12+broad*8;relief=128+grain*.2;r=48+broad*30;}
        if(kind==='brick'){const row=Math.floor(y/64),bx=(x+(row%2)*64)%128,mortar=bx<4||y%64<4;base=mortar?[177,174,157]:p.rgb;delta=mortar?grain*.35:grain+broad*30+(hash(Math.floor((x+(row%2)*64)/128),row,seed)-.5)*29;relief=mortar?75:140+grain;r=mortar?235:220+broad*15;}
        if(kind==='plaster'){delta=broad*13+grain*.4;relief=128+grain*.55;}
        for(let k=0;k<3;k++){pixels.data[i+k]=Math.max(0,Math.min(255,base[k]+delta));heights.data[i+k]=Math.max(0,Math.min(255,relief));roughs.data[i+k]=Math.max(0,Math.min(255,r));}
        pixels.data[i+3]=heights.data[i+3]=roughs.data[i+3]=255;
      }
      cx.putImageData(pixels,0,0);hx.putImageData(heights,0,0);rx.putImageData(roughs,0,0);
      let state=seed>>>0;const rnd=()=>((state=(Math.imul(state,1664525)+1013904223)>>>0)/4294967296);
      if(['painted','corrugated','concrete','metal','glass'].includes(kind)){
        for(let i=0;i<52;i++){
          const x=rnd()*size,y=rnd()*size,w=1+rnd()*9,l=15+rnd()*150;
          const g=cx.createLinearGradient(x,y,x,y+l);g.addColorStop(0,'rgba(32,38,35,.22)');g.addColorStop(1,'rgba(40,44,39,0)');cx.fillStyle=g;cx.fillRect(x,y,w,l);
          if(i%4===0){cx.fillStyle='rgba(161,91,46,.18)';cx.fillRect(x,y,w*.5,l*.43);}
        }
      }
      if(['painted','metal','corrugated'].includes(kind)){
        for(let i=0;i<100;i++){
          const x=rnd()*size,y=rnd()*size,l=2+rnd()*26;cx.lineWidth=.45+rnd();cx.strokeStyle=i%3?'rgba(229,229,212,.36)':'rgba(29,38,37,.42)';
          cx.beginPath();cx.moveTo(x,y);cx.lineTo(x+l,y+(rnd()-.5)*6);cx.stroke();
        }
      }
      if(['concrete','asphalt','rock'].includes(kind)){
        for(let k=0;k<5;k++){
          let x=rnd()*size,y=rnd()*size;cx.beginPath();cx.moveTo(x,y);
          for(let j=0;j<7;j++){x+=(rnd()-.4)*32;y+=rnd()*32;cx.lineTo(x,y);}
          cx.strokeStyle=kind==='asphalt'?'rgba(15,25,27,.44)':'rgba(42,48,43,.26)';cx.lineWidth=.6+rnd()*1.1;cx.stroke();
        }
      }
      if(kind==='concrete'){
        cx.strokeStyle='rgba(27,42,40,.31)';cx.lineWidth=3;cx.strokeRect(1.5,1.5,509,509);
        cx.strokeStyle='rgba(227,229,211,.22)';cx.lineWidth=1;cx.strokeRect(4.5,4.5,503,503);
        for(const x of[25,487])for(const y of[25,487]){cx.fillStyle='rgba(39,48,44,.45)';cx.beginPath();cx.arc(x,y,4,0,Math.PI*2);cx.fill();}
      }
      if(kind==='glass'){
        for(let i=0;i<90;i++){const x=rnd()*size,y=rnd()*size;cx.strokeStyle='rgba(219,232,226,.15)';cx.lineWidth=.8;cx.beginPath();cx.moveTo(x,y);cx.lineTo(x-.7,y+5+rnd()*32);cx.stroke();}
      }
      const value={map:texture(c),bump:texture(height,false),roughness:texture(rough,false),normal:null,photographic:false,meters:2,meanRoughness:p.rough,normalScale:1};sources.set(kind,value);return value;
    }
    function material(kind,tint='#ffffff',opts={}){
      const spec=descriptions[kind]||descriptions.painted,repeat=opts.repeat||[1,1];
      const key=kind+'|'+tint+'|'+JSON.stringify(opts);if(materials.has(key))return materials.get(key);
      const source=makeSource(kind),map=source.map.clone(),bump=source.bump?source.bump.clone():null,roughness=source.roughness?source.roughness.clone():null,normal=source.normal?source.normal.clone():null;
      for(const t of[map,bump,roughness,normal]){if(!t)continue;t.repeat.set(repeat[0],repeat[1]);t.needsUpdate=true;}
      // Roughness maps already contain the physical roughness. A requested target
      // adjusts their measured mean; default factor=1 avoids squaring roughness.
      const roughnessFactor=roughness?(opts.roughness===undefined?1:Math.max(.04,Math.min(2,opts.roughness/Math.max(.06,source.meanRoughness)))):(opts.roughness??spec.rough);
      const m=new THREE.MeshStandardMaterial({color:tint,map,bumpMap:normal?null:bump,normalMap:normal,bumpScale:opts.bumpScale??spec.bump,roughnessMap:roughness,roughness:roughnessFactor,metalness:opts.metalness??spec.metal});
      if(normal)m.normalScale.setScalar(opts.normalScale??source.normalScale??1);
      if(source.photographic)addProceduralDetail(m);
      for(const key of['emissiveIntensity','transparent','opacity','depthWrite','side','polygonOffset','polygonOffsetFactor','polygonOffsetUnits'])if(opts[key]!==undefined)m[key]=opts[key];
      if(opts.emissive)m.emissive.set(opts.emissive);
      m.userData={softTexture:true,surfaceKind:kind,tint,textureTileMeters:source.meters||2,repeat:[...repeat],photographic:!!source.photographic,roughnessFactor};materials.set(key,m);return m;
    }
    function boxGeometry(w,h,d,tile=2){
      const key='b'+[w,h,d,tile].join(',');if(geometries.has(key))return geometries.get(key);
      const g=new THREE.BoxGeometry(w,h,d),uv=g.attributes.uv;
      const repeats=[[d/tile,h/tile],[d/tile,h/tile],[w/tile,d/tile],[w/tile,d/tile],[w/tile,h/tile],[w/tile,h/tile]];
      for(let face=0;face<6;face++)for(let j=0;j<4;j++){const i=face*4+j;uv.setXY(i,uv.getX(i)*repeats[face][0],uv.getY(i)*repeats[face][1]);}
      uv.needsUpdate=true;g.userData.worldUV=true;geometries.set(key,g);return g;
    }
    function planeGeometry(w,h,tile=2){const key='p'+[w,h,tile].join(',');if(geometries.has(key))return geometries.get(key);const g=new THREE.PlaneGeometry(w,h);const uv=g.attributes.uv;for(let i=0;i<uv.count;i++)uv.setXY(i,uv.getX(i)*w/tile,uv.getY(i)*h/tile);uv.needsUpdate=true;g.userData.worldUV=true;geometries.set(key,g);return g;}
    const tileMeters=kind=>makeSource(kind).meters||2;
    function boxMaterial(kind,tint,w,h,d,opts={}) {const tile=tileMeters(kind);return[[d,h],[d,h],[w,d],[w,d],[w,h],[w,h]].map(([a,b])=>material(kind,tint,{...opts,repeat:[a/tile,b/tile]}));}
    function decal(kind){
      if(decals.has(kind))return decals.get(kind);
      const c=canvas(256,256),cx=c.getContext('2d');
      if(kind==='contact'||kind==='glow'){
        const g=cx.createRadialGradient(128,128,kind==='contact'?25:0,128,128,127);
        g.addColorStop(0,kind==='contact'?'rgba(0,6,9,.68)':'rgba(255,249,222,.95)');g.addColorStop(.25,kind==='contact'?'rgba(0,6,9,.48)':'rgba(255,245,212,.35)');g.addColorStop(1,'rgba(0,0,0,0)');cx.fillStyle=g;cx.fillRect(0,0,256,256);
      }else if(kind==='puddle'){
        cx.beginPath();for(let i=0;i<=72;i++){const a=i/72*Math.PI*2,r=96+Math.sin(a*5)*13+Math.cos(a*9)*7;const x=128+Math.cos(a)*r,y=128+Math.sin(a)*r;i?cx.lineTo(x,y):cx.moveTo(x,y);}cx.closePath();
        const g=cx.createLinearGradient(30,20,200,230);g.addColorStop(0,'rgba(126,158,168,.58)');g.addColorStop(.45,'rgba(48,76,87,.32)');g.addColorStop(1,'rgba(25,47,56,.68)');cx.fillStyle=g;cx.fill();cx.strokeStyle='rgba(146,161,154,.13)';cx.lineWidth=2;cx.stroke();cx.clip();
        for(let i=0;i<20;i++){cx.strokeStyle='rgba(178,194,192,.08)';cx.lineWidth=1;cx.beginPath();cx.moveTo(0,40+i*10);cx.bezierCurveTo(80,30+i*10,180,46+i*10,256,35+i*10);cx.stroke();}
      }else if(kind==='reflection'){
        const g=cx.createLinearGradient(0,0,0,256);g.addColorStop(0,'rgba(238,246,236,0)');g.addColorStop(.25,'rgba(238,246,236,.7)');g.addColorStop(1,'rgba(238,246,236,0)');cx.fillStyle=g;
        for(let i=0;i<23;i++){const y=i*11,w=10+Math.sin(i*.9)**2*40;cx.fillRect(128-w/2+(i%3-1)*6,y,w,3+i%4);}
      }else if(kind==='steam'){
        const id=cx.createImageData(256,256);for(let y=0;y<256;y++)for(let x=0;x<256;x++){const i=(y*256+x)*4,fall=Math.max(0,1-Math.hypot((x-128)/125,(y-128)/128)),n=noise(x,y,34,717);id.data[i]=191;id.data[i+1]=210;id.data[i+2]=214;id.data[i+3]=Math.pow(fall,1.5)*Math.max(0,n-.25)*120;}cx.putImageData(id,0,0);
      }else if(kind==='drain'){
        cx.fillStyle='#131e22';cx.fillRect(0,0,256,256);cx.fillStyle='#626e70';cx.fillRect(0,0,256,9);cx.fillRect(0,247,256,9);for(let x=10;x<250;x+=16){cx.fillStyle='#536267';cx.fillRect(x,6,7,244);cx.fillStyle='#7b8582';cx.fillRect(x,6,2,244);}for(const x of[6,246])for(const y of[14,242]){cx.fillStyle='#909a92';cx.beginPath();cx.arc(x,y,3,0,Math.PI*2);cx.fill();}
      }else if(kind==='stain'){
        for(let i=0;i<28;i++){const x=hash(i,2,377)*256,y=hash(i,4,377)*110,r=15+hash(i,1,373)*65;const g=cx.createRadialGradient(x,y,0,x,y,r);g.addColorStop(0,'rgba(18,28,26,.22)');g.addColorStop(1,'rgba(18,28,26,0)');cx.fillStyle=g;cx.fillRect(x-r,y-r,r*2,r*2);}
      }
      const t=texture(c);t.wrapS=t.wrapT=THREE.ClampToEdgeWrapping;decals.set(kind,t);return t;
    }
    const kit={material,boxMaterial,boxGeometry,planeGeometry,decal,tileMeters,texture:kind=>makeSource(kind).map,descriptions};kits.set(THREE,kit);return kit;
  };
})();
