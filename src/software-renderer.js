/* CPU perspective rasterizer for environments without WebGL.
   Shared Three scenes and skinned geometry; perspective UVs, smooth lighting,
   mip-filtered textures, a depth buffer and one ImageData write per pass. */
(function () {
  'use strict';
  window.createSoftwareRenderer = function (THREE, options) {
    const canvas = options.canvas;
    // Keep both passes on ordinary CPU-backed 2D surfaces. A desynchronized
    // opaque canvas may lose its first pass in GPU-disabled browser hosts.
    const mainContext = canvas.getContext('2d', { alpha: false, desynchronized: false, willReadFrequently: true });
    if (!mainContext) throw new Error('Canvas 2D unavailable');
    let ctx = mainContext;
    const geometryCache = new WeakMap(), sourcePixels = new WeakMap();
    const animatedCache = new WeakMap(), shadowCache = new WeakMap();
    let frameImage = null, depthBuffer = null, materialStates = new Map(), fogLookup = null;
    let skyRecord=null,skyColumns=null;
    const pointPool=[],polygonPool=[],screenPool=[],commandPool=[];
    let pointCursor=0,polygonCursor=0,screenCursor=0,commandCursor=0;
    function point(x,y,z,u,v,l){const p=pointPool[pointCursor]||(pointPool[pointCursor]={x:0,y:0,z:0,u:0,v:0,l:1});pointCursor++;p.x=x;p.y=y;p.z=z;p.u=u;p.v=v;p.l=l;return p;}
    function polygon(){const a=polygonPool[polygonCursor]||(polygonPool[polygonCursor]=[]);polygonCursor++;a.length=0;return a;}
    function screen(){const a=screenPool[screenCursor]||(screenPool[screenCursor]=[]);screenCursor++;a.length=0;return a;}
    function meshCommand(xy,points,state,depth,order){const c=commandPool[commandCursor]||(commandPool[commandCursor]={kind:0,xy:null,points:null,state:null,depth:0,order:0});commandCursor++;c.xy=xy;c.points=points;c.state=state;c.depth=depth;c.order=order;commands.push(c);}

    const outputTable = new Uint8Array(4097);
    for (let i=0;i<outputTable.length;i++) { const n=i/4096; outputTable[i]=Math.round(255*(n<=.0031308?n*12.92:1.055*Math.pow(n,1/2.4)-.055)); }
    const skinPoint = new THREE.Vector3(), skinNormal = new THREE.Vector3(), skinPart = new THREE.Vector3();
    const skinMatrix = new THREE.Matrix4(), bindNormal = new THREE.Matrix3(), unbindNormal = new THREE.Matrix3();
    let lightDirection = new THREE.Vector3(-.48,.76,.44), keyStrength=.7, ambientStrength=.37;
    const linearTable=Array.from({length:256},(_,i)=>{const n=i/255;return n<=.04045?n/12.92:Math.pow((n+.055)/1.055,2.4);});
    const matrix = new THREE.Matrix4(), normalMatrix = new THREE.Matrix3();
    const cameraPosition = new THREE.Vector3(), cameraDirection = new THREE.Vector3();
    let width = 960, height = 540, logicalWidth = 960, logicalHeight = 540, pixelRatio = 1;
    let near = .06, far = 900, fx = 640, fy = 640, centerX = 480, centerY = 270;
    let commands = [], fog = null, palette = null;
    const clamp = (n, a, b) => Math.min(b, Math.max(a, n));

    // Images are shared by cloned Three maps. Cache decoded pixels by image,
    // not by material id; this avoids hundreds of duplicate native canvases.
    function pixelsForImage(image) {
      if (!image || !image.width || !image.height) return null;
      let record=sourcePixels.get(image); if(record)return record;
      const limit=image.width===1536&&image.height===1536?1024:512;
      const scale=Math.min(1,limit/Math.max(image.width,image.height));
      const w=Math.max(1,Math.round(image.width*scale)),h=Math.max(1,Math.round(image.height*scale));
      const c=document.createElement('canvas');c.width=w;c.height=h;
      const context=c.getContext('2d',{willReadFrequently:true});context.drawImage(image,0,0,w,h);
      const pixels=context.getImageData(0,0,w,h).data;
      let hasAlpha=false;for(let i=3;i<pixels.length;i+=4)if(pixels[i]!==255){hasAlpha=true;break;}
      const levels=[{width:w,height:h,data:pixels}];
      let previous=levels[0];
      while(previous.width>1||previous.height>1){
        const nw=Math.max(1,previous.width>>1),nh=Math.max(1,previous.height>>1),next=new Uint8ClampedArray(nw*nh*4),a=previous.data;
        for(let y=0;y<nh;y++)for(let x=0;x<nw;x++){
          const x0=Math.min(previous.width-1,x*2),x1=Math.min(previous.width-1,x0+1),y0=Math.min(previous.height-1,y*2),y1=Math.min(previous.height-1,y0+1);
          const i0=(y0*previous.width+x0)*4,i1=(y0*previous.width+x1)*4,i2=(y1*previous.width+x0)*4,i3=(y1*previous.width+x1)*4,o=(y*nw+x)*4;
          if(hasAlpha){const total=a[i0+3]+a[i1+3]+a[i2+3]+a[i3+3];next[o+3]=total*.25;if(total>0)for(let k=0;k<3;k++)next[o+k]=(a[i0+k]*a[i0+3]+a[i1+k]*a[i1+3]+a[i2+k]*a[i2+3]+a[i3+k]*a[i3+3])/total;}
          else {for(let k=0;k<3;k++)next[o+k]=(a[i0+k]+a[i1+k]+a[i2+k]+a[i3+k])*.25;next[o+3]=255;}
        }
        previous={width:nw,height:nh,data:next};levels.push(previous);
      }
      record={levels,width:w,height:h,hasAlpha};sourcePixels.set(image,record);return record;
    }

    function stateFor(material) {
      let state=materialStates.get(material);if(state)return state;
      const c=material.color||{r:.15,g:.25,b:.24},e=material.emissive,emission=e?Math.min(1.7,material.emissiveIntensity||0)*.46:0,map=material.map;
      if(map&&map.matrixAutoUpdate)map.updateMatrix();
      const texture=map&&pixelsForImage(map.image);
      state={texture,uvMatrix:map?map.matrix.elements:null,flipY:map?map.flipY!==false:false,
        wrapS:map?map.wrapS:THREE.ClampToEdgeWrapping,wrapT:map?map.wrapT:THREE.ClampToEdgeWrapping,
        r:c.r,g:c.g,b:c.b,er:e?e.r*emission:0,eg:e?e.g*emission:0,eb:e?e.b*emission:0,
        opacity:clamp(material.opacity==null?1:material.opacity,0,1),alphaTest:material.alphaTest||0,
        transparent:!!material.transparent||material.blending===THREE.AdditiveBlending,
        additive:material.blending===THREE.AdditiveBlending,depthTest:material.depthTest!==false,
        depthWrite:material.depthWrite!==false,bias:material.polygonOffset?Math.max(0,-material.polygonOffsetFactor)*.000015+Math.max(0,-material.polygonOffsetUnits)*.000002:0,
        fog:!!fog&&material.fog!==false,
        unlit:!!(material.isMeshBasicMaterial||material.isSpriteMaterial||material.isPointsMaterial||material.isLineBasicMaterial)};
      materialStates.set(material,state);return state;
    }

    // Broad storm-cloud structure is generated once, independently of graphics acceleration.
    const cloudCanvas=document.createElement('canvas');cloudCanvas.width=768;cloudCanvas.height=256;
    const cloudCtx=cloudCanvas.getContext('2d'),cloudData=cloudCtx.createImageData(768,256);
    const hash=(x,y)=>{let n=(x*374761393+y*668265263)|0;n=(n^(n>>>13))*1274126177;return((n^(n>>>16))>>>0)/4294967295;};
    const noise=(x,y)=>{let ix=Math.floor(x),iy=Math.floor(y),fx=x-ix,fy=y-iy;fx=fx*fx*(3-2*fx);fy=fy*fy*(3-2*fy);return(hash(ix,iy)*(1-fx)+hash(ix+1,iy)*fx)*(1-fy)+(hash(ix,iy+1)*(1-fx)+hash(ix+1,iy+1)*fx)*fy;};
    for(let y=0;y<256;y++)for(let x=0;x<768;x++){
      const n=noise(x/110,y/42)*.58+noise(x/48,y/21)*.27+noise(x/19,y/9)*.15;
      const p=(y*768+x)*4;cloudData.data[p]=10;cloudData.data[p+1]=20;cloudData.data[p+2]=26;
      cloudData.data[p+3]=Math.round(clamp((n-.35)*180,0,85)*(1-y/315));
    }
    cloudCtx.putImageData(cloudData,0,0);

    function geometryData(geometry) {
      let data = geometryCache.get(geometry);
      if (data) return data;
      const attr = geometry.attributes.position;
      if (!attr) return null;
      const a = new Float32Array(attr.count*3), index = geometry.index && geometry.index.array;
      for(let i=0;i<attr.count;i++){a[i*3]=attr.getX(i);a[i*3+1]=attr.getY(i);a[i*3+2]=attr.getZ(i);}
      const count = index ? index.length : attr.count;
      const uvAttr=geometry.attributes.uv,normalAttr=geometry.attributes.normal;
      const uv=uvAttr?new Float32Array(attr.count*2):null,normals=normalAttr?new Float32Array(attr.count*3):null;
      for(let i=0;i<attr.count;i++){if(uv){uv[i*2]=uvAttr.getX(i);uv[i*2+1]=uvAttr.getY(i);}if(normals){normals[i*3]=normalAttr.getX(i);normals[i*3+1]=normalAttr.getY(i);normals[i*3+2]=normalAttr.getZ(i);}}
      const polygons = [];
      const quads = (geometry.type === 'BoxGeometry' && count === 36) || (geometry.type === 'PlaneGeometry' && count === 6);
      const step = quads ? 6 : 3;
      for (let k = 0; k < count; k += step) {
        const ids = quads ? [index[k], index[k + 1], index[k + 4], index[k + 2]] : [index ? index[k] : k, index ? index[k + 1] : k + 1, index ? index[k + 2] : k + 2];
        const i = ids[0] * 3, j = ids[1] * 3, l = ids[2] * 3;
        const ax = a[j] - a[i], ay = a[j + 1] - a[i + 1], az = a[j + 2] - a[i + 2];
        const bx = a[l] - a[i], by = a[l + 1] - a[i + 1], bz = a[l + 2] - a[i + 2];
        let nx = ay * bz - az * by, ny = az * bx - ax * bz, nz = ax * by - ay * bx;
        const len = Math.hypot(nx, ny, nz) || 1; nx /= len; ny /= len; nz /= len;
        let materialIndex = 0;
        for (const group of geometry.groups) if (k >= group.start && k < group.start + group.count) { materialIndex = group.materialIndex; break; }
        polygons.push({ ids, nx, ny, nz, materialIndex });
      }
      if (!geometry.boundingSphere) geometry.computeBoundingSphere();
      data = { positions: a, normals, uv, polygons, views: new Float32Array(a.length), sphere: geometry.boundingSphere };
      geometryCache.set(geometry, data); return data;
    }

    function clipNear(points) {
      const out = polygon();
      for (let i = 0; i < points.length; i++) {
        const a = points[i], b = points[(i + 1) % points.length], aIn = a.z <= -near, bIn = b.z <= -near;
        if (aIn) out.push(a);
        if (aIn !== bIn) {
          const t = (-near - a.z) / (b.z - a.z);
          out.push(point(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,-near,a.u+(b.u-a.u)*t,a.v+(b.v-a.v)*t,a.l+(b.l-a.l)*t));
        }
      }
      return out;
    }

    function clipFrustum(points) {
      const horizontal=centerX/fx,vertical=centerY/fy;
      let outside=0,common=15;
      for(const p of points){let mask=0;if(p.x<p.z*horizontal)mask|=1;if(p.x>-p.z*horizontal)mask|=2;if(p.y<p.z*vertical)mask|=4;if(p.y>-p.z*vertical)mask|=8;outside|=mask;common&=mask;}
      // Most mesh faces are fully inside. Avoid four temporary arrays and
      // four closures per face; only crossed planes need actual clipping.
      if(!outside)return points;if(common)return polygon();
      for(let plane=0;plane<4;plane++){
        if(!(outside&(1<<plane)))continue;
        const out=polygon();if(points.length<3)return out;
        const horizontalPlane=plane<2,sign=(plane&1)?-1:1,scale=horizontalPlane?horizontal:vertical;
        for(let i=0;i<points.length;i++){
          const a=points[i],b=points[(i+1)%points.length],da=-a.z*scale+sign*(horizontalPlane?a.x:a.y),db=-b.z*scale+sign*(horizontalPlane?b.x:b.y);
          if(da>=0)out.push(a);
          if((da>=0)!==(db>=0)){const t=da/(da-db);out.push(point(a.x+(b.x-a.x)*t,a.y+(b.y-a.y)*t,a.z+(b.z-a.z)*t,a.u+(b.u-a.u)*t,a.v+(b.v-a.v)*t,a.l+(b.l-a.l)*t));}
        }
        points=out;
      }
      return points;
    }

    function photographicBackground(camera,sky){
      if(!skyRecord||skyRecord.image!==sky){const c=sky.getContext?sky:document.createElement('canvas');if(c!==sky){c.width=sky.width;c.height=sky.height;c.getContext('2d').drawImage(sky,0,0);}skyRecord={image:sky,width:c.width,height:c.height,pixels:c.getContext('2d',{willReadFrequently:true}).getImageData(0,0,c.width,c.height).data};}
      if(!frameImage)frameImage=mainContext.createImageData(width,height);
      if(!skyColumns||skyColumns.length!==width*3)skyColumns=new Float32Array(width*3);
      camera.getWorldDirection(cameraDirection);
      const pitch=Math.asin(clamp(cameraDirection.y,-.99,.99)),vFov=camera.fov*Math.PI/180,hFov=2*Math.atan(Math.tan(vFov/2)*camera.aspect),yaw=Math.atan2(cameraDirection.z,cameraDirection.x);
      const sw=skyRecord.width*hFov/(Math.PI*2),sh=skyRecord.height*vFov/Math.PI,sy=clamp(skyRecord.height*(.5-pitch/Math.PI)-sh/2,0,skyRecord.height-sh),sx=skyRecord.width*(.5+yaw/(Math.PI*2))-sw/2;
      const source=skyRecord.pixels,output=frameImage.data,stride=skyRecord.width*4;
      for(let x=0;x<width;x++){const tx=sx+(x+.5)*sw/width-.5,base=Math.floor(tx),x0=((base%skyRecord.width)+skyRecord.width)%skyRecord.width;skyColumns[x*3]=x0*4;skyColumns[x*3+1]=(x0+1===skyRecord.width?0:x0+1)*4;skyColumns[x*3+2]=tx-base;}
      for(let y=0;y<height;y++){const ty=sy+(y+.5)*sh/height-.5,base=Math.floor(ty),y0=clamp(base,0,skyRecord.height-1)*stride,y1=clamp(base+1,0,skyRecord.height-1)*stride,wy=ty-base;let out=y*width*4;
        for(let x=0;x<width;x++,out+=4){const x0=skyColumns[x*3],x1=skyColumns[x*3+1],wx=skyColumns[x*3+2],a=y0+x0,b=y0+x1,c=y1+x0,d=y1+x1;for(let k=0;k<3;k++){const top=source[a+k]+(source[b+k]-source[a+k])*wx,bottom=source[c+k]+(source[d+k]-source[c+k])*wx;output[out+k]=top+(bottom-top)*wy;}output[out+3]=255;}
      }
      return true;
    }

    function background(camera) {
      if(window.ZERO_SKY_IMAGE)return photographicBackground(camera,window.ZERO_SKY_IMAGE);
      camera.getWorldDirection(cameraDirection);
      const pitch = Math.asin(clamp(cameraDirection.y, -.99, .99));
      const horizon = clamp(height * .5 + Math.tan(pitch) * fy, height * -.6, height * 1.6);
      const gradient = ctx.createLinearGradient(0, 0, 0, height);
      gradient.addColorStop(0, palette?.skyTop || '#152933');
      gradient.addColorStop(clamp(horizon / height * .78, .04, .84), palette?.skyMid || '#38545d');
      gradient.addColorStop(clamp(horizon / height, .08, .94), palette?.skyHorizon || '#78868a');
      gradient.addColorStop(clamp(horizon / height + .045, .1, .97), palette?.water || '#213a42');
      gradient.addColorStop(1, '#12252c');
      ctx.globalAlpha = 1; ctx.globalCompositeOperation = 'source-over'; ctx.fillStyle = gradient; ctx.fillRect(0, 0, width, height);
      const sky=window.ZERO_SKY_IMAGE;
      if(sky){
        const vFov=camera.fov*Math.PI/180,hFov=2*Math.atan(Math.tan(vFov/2)*camera.aspect),yaw=Math.atan2(cameraDirection.z,cameraDirection.x);
        const sw=sky.width*hFov/(Math.PI*2),sh=sky.height*vFov/Math.PI,sy=clamp(sky.height*(.5-pitch/Math.PI)-sh/2,0,sky.height-sh),sx=((sky.width*(.5+yaw/(2*Math.PI))-sw/2)%sky.width+sky.width)%sky.width;
        const first=Math.min(sw,sky.width-sx);ctx.drawImage(sky,sx,sy,first,sh,0,0,width*first/sw,height);
        if(first<sw)ctx.drawImage(sky,0,sy,sw-first,sh,width*first/sw,0,width*(sw-first)/sw,height);
      }else ctx.drawImage(cloudCanvas,0,0,width,Math.max(height*.55,horizon+30));
      return false;
    }

    function groundShadow(scene) {
      if(!scene.fog)return null;
      const cacheKey=scene.userData.platform?scene.userData:scene;
      if(shadowCache.has(cacheKey))return shadowCache.get(cacheKey);
      const shadowCanvas=document.createElement('canvas');shadowCanvas.width=1536;shadowCanvas.height=1536;
      const sc=shadowCanvas.getContext('2d'),dir=lightDirection.clone();
      if(dir.y<.2)dir.y=.2;
      const vx=new THREE.Vector3(),points=[],xmin=-42,zmin=-47,xsize=84,zsize=90;
      const cross=(a,b,c)=>(b[0]-a[0])*(c[1]-a[1])-(b[1]-a[1])*(c[0]-a[0]);
      const hull=p=>{p.sort((a,b)=>a[0]-b[0]||a[1]-b[1]);const lower=[],upper=[];for(const q of p){while(lower.length>1&&cross(lower[lower.length-2],lower[lower.length-1],q)<=0)lower.pop();lower.push(q);}for(let i=p.length-1;i>=0;i--){const q=p[i];while(upper.length>1&&cross(upper[upper.length-2],upper[upper.length-1],q)<=0)upper.pop();upper.push(q);}lower.pop();upper.pop();return lower.concat(upper);};
      sc.beginPath();
      scene.traverseVisible(o=>{
        if(!o.isMesh||!o.castShadow||o.isSkinnedMesh||o.isInstancedMesh||o.material?.transparent||o.material?.isShaderMaterial||!o.geometry?.attributes?.position)return;
        for(let ancestor=o;ancestor;ancestor=ancestor.parent)if(ancestor.userData?.dynamicNPC)return;
        const m=o.matrixWorld.elements;if(Math.abs(m[12])>48||Math.abs(m[14])>50)return;
        if(!o.geometry.boundingBox)o.geometry.computeBoundingBox();const b=o.geometry.boundingBox;
        const span=b.getSize(new THREE.Vector3()).multiply(o.getWorldScale(new THREE.Vector3()));
        if(Math.max(span.x,span.y,span.z)<.35)return;
        points.length=0;
        for(const x of[b.min.x,b.max.x])for(const y of[b.min.y,b.max.y])for(const z of[b.min.z,b.max.z]){
          vx.set(x,y,z).applyMatrix4(o.matrixWorld);if(vx.y<-.05||vx.y>40)continue;
          points.push([(vx.x-dir.x*vx.y/dir.y-xmin)/xsize*1536,(vx.z-dir.z*vx.y/dir.y-zmin)/zsize*1536]);
        }
        if(points.length<3)return;const poly=hull(points.slice());for(let i=0;i<poly.length;i++){const p=poly[i];i?sc.lineTo(...p):sc.moveTo(...p);}sc.closePath();
      });
      sc.fillStyle='rgba(15,27,35,.31)';sc.shadowColor='rgba(15,27,35,.12)';sc.shadowBlur=5;sc.fill();
      const tex=new THREE.CanvasTexture(shadowCanvas),mat=new THREE.MeshBasicMaterial({map:tex,transparent:true,depthWrite:false,opacity:1});mat.userData.decal=true;
      const mesh=new THREE.Mesh(new THREE.PlaneGeometry(xsize,zsize),mat);mesh.position.set(0,.021,-2);mesh.rotation.x=-Math.PI/2;mesh.updateMatrixWorld(true);
      shadowCache.set(cacheKey,mesh);return mesh;
    }

    function collectMesh(object, camera, instanceMatrix) {
      const geometry=object.geometry;
      if(!geometry||!geometry.attributes.position||!object.material||object.material.isShaderMaterial)return;
      const materials=Array.isArray(object.material)?object.material:null,primary=materials?materials[0]:object.material;
      if(!primary||primary.visible===false||primary.opacity<.004)return;
      const worldMatrix=instanceMatrix||object.matrixWorld;
      matrix.multiplyMatrices(camera.matrixWorldInverse,worldMatrix);
      const me=matrix.elements,we=worldMatrix.elements,data=geometryData(geometry);if(!data)return;
      const sphere=data.sphere,sc=sphere.center;
      const cx=me[0]*sc.x+me[4]*sc.y+me[8]*sc.z+me[12],cy=me[1]*sc.x+me[5]*sc.y+me[9]*sc.z+me[13],cz=me[2]*sc.x+me[6]*sc.y+me[10]*sc.z+me[14];
      const maxScale=Math.max(Math.hypot(we[0],we[1],we[2]),Math.hypot(we[4],we[5],we[6]),Math.hypot(we[8],we[9],we[10]));
      const radius=sphere.radius*maxScale*(object.isSkinnedMesh?1.2:1);
      if(-cz+radius<near||-cz-radius>far||Math.abs(cx)-radius>(-cz+radius)*centerX/fx||Math.abs(cy)-radius>(-cz+radius)*centerY/fy)return;
      if(geometry.type==='SphereGeometry'&&radius>8&&-cz>90&&primary.isMeshBasicMaterial){
        if(cz>=-near)return;commands.push({kind:1,x:centerX+cx*fx/-cz,y:centerY-cy*fy/-cz,r:radius*fy/-cz,depth:-cz,state:stateFor(primary),order:object.renderOrder||0});return;
      }
      let source=data.positions,normals=data.normals;const view=data.views;
      if(object.isSkinnedMesh){
        object.skeleton.update();
        let animated=animatedCache.get(object);if(!animated){animated={positions:new Float32Array(source.length),normals:new Float32Array(source.length)};animatedCache.set(object,animated);}
        const indices=geometry.attributes.skinIndex,weights=geometry.attributes.skinWeight;
        bindNormal.setFromMatrix4(object.bindMatrix);unbindNormal.setFromMatrix4(object.bindMatrixInverse);
        for(let i=0;i<geometry.attributes.position.count;i++){
          object.getVertexPosition(i,skinPoint);skinPoint.toArray(animated.positions,i*3);
          if(normals&&indices&&weights){
            skinNormal.fromArray(normals,i*3).applyMatrix3(bindNormal);skinPoint.set(0,0,0);
            for(let k=0;k<4;k++){const w=weights.getComponent(i,k);if(w===0)continue;const bone=indices.getComponent(i,k);skinMatrix.fromArray(object.skeleton.boneMatrices,bone*16);const e=skinMatrix.elements;skinPart.set(e[0]*skinNormal.x+e[4]*skinNormal.y+e[8]*skinNormal.z,e[1]*skinNormal.x+e[5]*skinNormal.y+e[9]*skinNormal.z,e[2]*skinNormal.x+e[6]*skinNormal.y+e[10]*skinNormal.z);skinPoint.addScaledVector(skinPart,w);}
            skinPoint.applyMatrix3(unbindNormal).normalize().toArray(animated.normals,i*3);
          }
        }
        source=animated.positions;if(normals)normals=animated.normals;
      }
      normalMatrix.getNormalMatrix(worldMatrix);const ne=normalMatrix.elements;
      if(!data.lightFront){data.lightFront=new Float32Array(source.length/3);data.lightBack=new Float32Array(source.length/3);}
      const front=data.lightFront,back=data.lightBack;
      for(let i=0;i<source.length;i+=3){
        const x=source[i],y=source[i+1],z=source[i+2];
        view[i]=me[0]*x+me[4]*y+me[8]*z+me[12];view[i+1]=me[1]*x+me[5]*y+me[9]*z+me[13];view[i+2]=me[2]*x+me[6]*y+me[10]*z+me[14];
        if(normals){let nx=ne[0]*normals[i]+ne[3]*normals[i+1]+ne[6]*normals[i+2],ny=ne[1]*normals[i]+ne[4]*normals[i+1]+ne[7]*normals[i+2],nz=ne[2]*normals[i]+ne[5]*normals[i+1]+ne[8]*normals[i+2];const len=Math.hypot(nx,ny,nz)||1;nx/=len;ny/=len;nz/=len;const dot=nx*lightDirection.x+ny*lightDirection.y+nz*lightDirection.z;front[i/3]=ambientStrength+keyStrength*Math.max(0,dot)+.1*Math.max(0,ny);back[i/3]=ambientStrength+keyStrength*Math.max(0,-dot)+.1*Math.max(0,-ny);}
      }
      for(const face of data.polygons){
        const mat=materials?materials[face.materialIndex]||primary:primary;if(!mat||mat.visible===false||mat.opacity<.004)continue;
        const a=face.ids[0]*3,b=face.ids[1]*3,c=face.ids[2]*3;
        const ux=view[b]-view[a],uy=view[b+1]-view[a+1],uz=view[b+2]-view[a+2],vx=view[c]-view[a],vy=view[c+1]-view[a+1],vz=view[c+2]-view[a+2];
        const facing=(uy*vz-uz*vy)*view[a]+(uz*vx-ux*vz)*view[a+1]+(ux*vy-uy*vx)*view[a+2],isBack=facing>=0;
        if((mat.side===THREE.FrontSide&&isBack)||(mat.side===THREE.BackSide&&!isBack))continue;
        const state=stateFor(mat),lights=isBack?back:front;let faceLight=1;
        if(!state.unlit&&(!normals||mat.flatShading)){
          let nx=ne[0]*face.nx+ne[3]*face.ny+ne[6]*face.nz,ny=ne[1]*face.nx+ne[4]*face.ny+ne[7]*face.nz,nz=ne[2]*face.nx+ne[5]*face.ny+ne[8]*face.nz;
          const len=(Math.hypot(nx,ny,nz)||1)*(isBack?-1:1);nx/=len;ny/=len;nz/=len;faceLight=ambientStrength+keyStrength*Math.max(0,nx*lightDirection.x+ny*lightDirection.y+nz*lightDirection.z)+.1*Math.max(0,ny);
        }
        let points=polygon(),allOut=true,anyOut=false,distance=0;const uvMatrix=state.uvMatrix;
        for(const id of face.ids){
          const k=id*3,z=view[k+2];if(z<=-near)allOut=false;else anyOut=true;distance-=z;
          let u=data.uv?data.uv[id*2]:0,v=data.uv?data.uv[id*2+1]:0;
          if(uvMatrix){const tu=uvMatrix[0]*u+uvMatrix[3]*v+uvMatrix[6];v=uvMatrix[1]*u+uvMatrix[4]*v+uvMatrix[7];u=tu;if(state.flipY)v=1-v;}
          points.push(point(view[k],view[k+1],z,u,v,state.unlit?1:normals&&!mat.flatShading?lights[id]:faceLight));
        }
        if(allOut)continue;distance/=points.length;if(anyOut)points=clipNear(points);points=clipFrustum(points);if(points.length<3)continue;
        const xy=screen();let area=0;
        for(const p of points)xy.push(centerX+p.x*fx/-p.z,centerY-p.y*fy/-p.z);
        for(let i=1;i<points.length-1;i++)area+=(xy[i*2]-xy[0])*(xy[i*2+3]-xy[1])-(xy[i*2+1]-xy[1])*(xy[i*2+2]-xy[0]);
        if(Math.abs(area)<.015)continue;
        meshCommand(xy,points,state,distance,object.renderOrder||0);
      }
    }

    function collectSprite(object,camera){
      const mat=object.material;if(!mat||mat.opacity<.004)return;
      matrix.multiplyMatrices(camera.matrixWorldInverse,object.matrixWorld);const e=matrix.elements,z=e[14];if(z>=-near)return;
      const x=centerX+e[12]*fx/-z,y=centerY-e[13]*fy/-z,w=Math.hypot(e[0],e[1],e[2])*fx/-z,h=Math.hypot(e[4],e[5],e[6])*fy/-z;
      if(x+w<0||x-w>width||y+h<0||y-h>height)return;
      const state=stateFor(mat),angle=mat.rotation||0,cs=Math.cos(angle),sn=Math.sin(angle),xy=screen(),points=polygon();
      for(const [u,v]of[[0,0],[1,0],[1,1],[0,1]]){
        const px=(u-(object.center?.x??.5))*w,py=(v-(1-(object.center?.y??.5)))*h;xy.push(x+px*cs-py*sn,y+px*sn+py*cs);
        points.push(point(0,0,z,u,v,1));
      }
      meshCommand(xy,points,state,-z,object.renderOrder||0);
    }

    function collectPoints(object,camera){
      const mat=object.material,attr=object.geometry?.attributes.position;if(!mat||!attr||mat.opacity<.004)return;
      matrix.multiplyMatrices(camera.matrixWorldInverse,object.matrixWorld);const e=matrix.elements,a=attr.array,state=stateFor(mat);
      for(let i=0;i<a.length;i+=3){const z=e[2]*a[i]+e[6]*a[i+1]+e[10]*a[i+2]+e[14];if(z>=-near||-z>100)continue;const x=centerX+(e[0]*a[i]+e[4]*a[i+1]+e[8]*a[i+2]+e[12])*fx/-z,y=centerY-(e[1]*a[i]+e[5]*a[i+1]+e[9]*a[i+2]+e[13])*fy/-z;if(x<0||x>width||y<0||y>height)continue;commands.push({kind:1,x,y,r:clamp(mat.size*fy/-z*.5,.35,4),depth:-z,state,order:object.renderOrder||0});}
    }

    function collectLines(object,camera){
      const mat=object.material,attr=object.geometry?.attributes.position;if(!mat||!attr||mat.opacity<.004)return;
      matrix.multiplyMatrices(camera.matrixWorldInverse,object.matrixWorld);const e=matrix.elements,a=attr.array,step=object.isLineSegments?6:3,state=stateFor(mat);
      for(let i=0;i<a.length-3;i+=step){let p=[];for(const j of[i,i+3])p.push({x:e[0]*a[j]+e[4]*a[j+1]+e[8]*a[j+2]+e[12],y:e[1]*a[j]+e[5]*a[j+1]+e[9]*a[j+2]+e[13],z:e[2]*a[j]+e[6]*a[j+1]+e[10]*a[j+2]+e[14]});if(p[0].z>=-near||p[1].z>=-near)continue;const xy=p.flatMap(v=>[centerX+v.x*fx/-v.z,centerY-v.y*fy/-v.z]);if(Math.max(xy[0],xy[2])<0||Math.min(xy[0],xy[2])>width||Math.max(xy[1],xy[3])<0||Math.min(xy[1],xy[3])>height)continue;commands.push({kind:3,xy,points:p,depth:-(p[0].z+p[1].z)/2,state,lineWidth:mat.linewidth||.7,order:object.renderOrder||0});}
    }

    function rasterTriangle(command, ia, ib, ic) {
      const xy=command.xy,points=command.points,state=command.state;
      let ax=xy[ia*2],ay=xy[ia*2+1],bx=xy[ib*2],by=xy[ib*2+1],cx=xy[ic*2],cy=xy[ic*2+1];
      let area=(bx-ax)*(cy-ay)-(by-ay)*(cx-ax);
      if(Math.abs(area)<.00001)return;
      if(area<0){let t=ib;ib=ic;ic=t;t=bx;bx=cx;cx=t;t=by;by=cy;cy=t;area=-area;}
      const minX=Math.max(0,Math.ceil(Math.min(ax,bx,cx)-.5)),maxX=Math.min(width-1,Math.floor(Math.max(ax,bx,cx)-.5));
      const minY=Math.max(0,Math.ceil(Math.min(ay,by,cy)-.5)),maxY=Math.min(height-1,Math.floor(Math.max(ay,by,cy)-.5));
      if(minX>maxX||minY>maxY)return;
      const pa=points[ia],pb=points[ib],pc=points[ic],qa=-1/pa.z,qb=-1/pb.z,qc=-1/pc.z;
      const au=pa.u*qa,bu=pb.u*qb,cu=pc.u*qc,av=pa.v*qa,bv=pb.v*qb,cv=pc.v*qc,al=pa.l*qa,bl=pb.l*qb,cl=pc.l*qc;
      const a0=by-cy,b0=cx-bx,c0=bx*cy-by*cx,a1=cy-ay,b1=ax-cx,c1=cx*ay-cy*ax,a2=ay-by,b2=bx-ax,c2=ax*by-ay*bx,invArea=1/area;
      const edge0=(cy<by||(cy===by&&cx>bx))?-.0000001:.0000001;
      const edge1=(ay<cy||(ay===cy&&ax>cx))?-.0000001:.0000001;
      const edge2=(by<ay||(by===ay&&bx>ax))?-.0000001:.0000001;
      const qdx=(a0*qa+a1*qb+a2*qc)*invArea,qdy=(b0*qa+b1*qb+b2*qc)*invArea;
      const udx=(a0*au+a1*bu+a2*cu)*invArea,udy=(b0*au+b1*bu+b2*cu)*invArea;
      const vdx=(a0*av+a1*bv+a2*cv)*invArea,vdy=(b0*av+b1*bv+b2*cv)*invArea;
      const ldx=(a0*al+a1*bl+a2*cl)*invArea,ldy=(b0*al+b1*bl+b2*cl)*invArea;
      const px=minX+.5,py=minY+.5;
      let rowE0=a0*px+b0*py+c0,rowE1=a1*px+b1*py+c1,rowE2=a2*px+b2*py+c2;
      let rowQ=(rowE0*qa+rowE1*qb+rowE2*qc)*invArea,rowU=(rowE0*au+rowE1*bu+rowE2*cu)*invArea,rowV=(rowE0*av+rowE1*bv+rowE2*cv)*invArea,rowL=(rowE0*al+rowE1*bl+rowE2*cl)*invArea;
      const output=frameImage.data,texture=state.texture,levels=texture&&texture.levels;
      const baseWidth=texture?texture.width:1,baseHeight=texture?texture.height:1;
      const repeatS=state.wrapS===THREE.RepeatWrapping,repeatT=state.wrapT===THREE.RepeatWrapping,mirrorS=state.wrapS===THREE.MirroredRepeatWrapping,mirrorT=state.wrapT===THREE.MirroredRepeatWrapping;
      const alphaTexture=!!(texture&&texture.hasAlpha&&(state.transparent||state.alphaTest>0));
      const applyFog=state.fog&&fogLookup,fr=fog?fog.color.r:0,fg=fog?fog.color.g:0,fb=fog?fog.color.b:0;
      const writeDepth=state.depthWrite,testDepth=state.depthTest,bias=1+state.bias,opacity=state.opacity;
      for(let y=minY;y<=maxY;y++){
        let e0=rowE0,e1=rowE1,e2=rowE2,q=rowQ,uOverQ=rowU,vOverQ=rowV,lOverQ=rowL,index=y*width+minX,nextMipX=-1;
        let level=levels&&levels[0],tw=level?level.width:1,th=level?level.height:1,pixels=level&&level.data;
        for(let x=minX;x<=maxX;x++,index++,e0+=a0,e1+=a1,e2+=a2,q+=qdx,uOverQ+=udx,vOverQ+=vdx,lOverQ+=ldx){
          if(e0<edge0||e1<edge1||e2<edge2||q<=0||testDepth&&q*bias<=depthBuffer[index])continue;
          const distance=1/q,light=state.unlit?1:lOverQ*distance;
          let r=state.r*light+state.er,g=state.g*light+state.eg,b=state.b*light+state.eb,alpha=opacity;
          if(texture){
            if(x>=nextMipX){
              // A mip choice for each short screen span follows perspective
              // minification without evaluating logarithms for every fragment.
              const mq=Math.max(.000001,q+qdx*3),mu=uOverQ+udx*3,mv=vOverQ+vdx*3,invQ2=1/(mq*mq);
              const rho=Math.max(Math.abs(udx*mq-mu*qdx)*baseWidth,Math.abs(vdx*mq-mv*qdx)*baseHeight,Math.abs(udy*mq-mu*qdy)*baseWidth,Math.abs(vdy*mq-mv*qdy)*baseHeight)*invQ2;
              const mip=Math.min(levels.length-1,Math.max(0,Math.floor(Math.log2(Math.max(1,rho)))));
              level=levels[mip];tw=level.width;th=level.height;pixels=level.data;nextMipX=(x|7)+1;
            }
            let u=uOverQ*distance,v=vOverQ*distance;
            if(repeatS)u-=Math.floor(u);else if(mirrorS){const n=Math.floor(u);u-=n;if(n&1)u=1-u;}else u=clamp(u,0,1);
            if(repeatT)v-=Math.floor(v);else if(mirrorT){const n=Math.floor(v);v-=n;if(n&1)v=1-v;}else v=clamp(v,0,1);
            const tx=u*tw-.5,ty=v*th-.5;let x0=Math.floor(tx),y0=Math.floor(ty),x1=x0+1,y1=y0+1;
            const wx=tx-x0,wy=ty-y0,w00=(1-wx)*(1-wy),w10=wx*(1-wy),w01=(1-wx)*wy,w11=wx*wy;
            if(repeatS){if(x0<0)x0=tw-1;if(x1>=tw)x1=0;}else{x0=clamp(x0,0,tw-1);x1=clamp(x1,0,tw-1);}
            if(repeatT){if(y0<0)y0=th-1;if(y1>=th)y1=0;}else{y0=clamp(y0,0,th-1);y1=clamp(y1,0,th-1);}
            const i00=(y0*tw+x0)*4,i10=(y0*tw+x1)*4,i01=(y1*tw+x0)*4,i11=(y1*tw+x1)*4;
            let w0=w00,w1=w10,w2=w01,w3=w11;
            if(alphaTexture){
              const a0=pixels[i00+3]*w00,a1=pixels[i10+3]*w10,a2=pixels[i01+3]*w01,a3=pixels[i11+3]*w11,total=a0+a1+a2+a3;
              alpha*=total/255;if(alpha<=.002||alpha<state.alphaTest)continue;
              const inv=1/Math.max(.00001,total);w0=a0*inv;w1=a1*inv;w2=a2*inv;w3=a3*inv;
            }
            r=(linearTable[pixels[i00]]*w0+linearTable[pixels[i10]]*w1+linearTable[pixels[i01]]*w2+linearTable[pixels[i11]]*w3)*state.r*light+state.er;
            g=(linearTable[pixels[i00+1]]*w0+linearTable[pixels[i10+1]]*w1+linearTable[pixels[i01+1]]*w2+linearTable[pixels[i11+1]]*w3)*state.g*light+state.eg;
            b=(linearTable[pixels[i00+2]]*w0+linearTable[pixels[i10+2]]*w1+linearTable[pixels[i01+2]]*w2+linearTable[pixels[i11+2]]*w3)*state.b*light+state.eb;
          }
          if(alpha<=.002||alpha<state.alphaTest)continue;
          if(applyFog){const mix=fogLookup[Math.min(fogLookup.length-1,(distance*4)|0)];r+=(fr-r)*mix;g+=(fg-g)*mix;b+=(fb-b)*mix;}
          const out=index*4;
          if(state.additive){r=r*alpha+linearTable[output[out]];g=g*alpha+linearTable[output[out+1]];b=b*alpha+linearTable[output[out+2]];}
          else if(alpha<.999){const inverse=1-alpha;r=r*alpha+linearTable[output[out]]*inverse;g=g*alpha+linearTable[output[out+1]]*inverse;b=b*alpha+linearTable[output[out+2]]*inverse;}
          output[out]=outputTable[clamp((r*4096+.5)|0,0,4096)];output[out+1]=outputTable[clamp((g*4096+.5)|0,0,4096)];output[out+2]=outputTable[clamp((b*4096+.5)|0,0,4096)];output[out+3]=255;
          if(writeDepth)depthBuffer[index]=q*bias;
        }
        rowE0+=b0;rowE1+=b1;rowE2+=b2;rowQ+=qdy;rowU+=udy;rowV+=vdy;rowL+=ldy;
      }
    }

    function paintSimple(index,q,state,coverage){
      if(index<0||index>=depthBuffer.length||state.depthTest&&q*(1+state.bias)<=depthBuffer[index])return;
      const alpha=state.opacity*coverage;if(alpha<=.002||alpha<state.alphaTest)return;
      let r=state.r+state.er,g=state.g+state.eg,b=state.b+state.eb;
      if(state.fog&&fogLookup){const mix=fogLookup[Math.min(fogLookup.length-1,(4/q)|0)];r+=(fog.color.r-r)*mix;g+=(fog.color.g-g)*mix;b+=(fog.color.b-b)*mix;}
      const output=frameImage.data,out=index*4;
      if(state.additive){r=r*alpha+linearTable[output[out]];g=g*alpha+linearTable[output[out+1]];b=b*alpha+linearTable[output[out+2]];}
      else if(alpha<.999){r=r*alpha+linearTable[output[out]]*(1-alpha);g=g*alpha+linearTable[output[out+1]]*(1-alpha);b=b*alpha+linearTable[output[out+2]]*(1-alpha);}
      output[out]=outputTable[clamp((r*4096+.5)|0,0,4096)];output[out+1]=outputTable[clamp((g*4096+.5)|0,0,4096)];output[out+2]=outputTable[clamp((b*4096+.5)|0,0,4096)];output[out+3]=255;
      if(state.depthWrite)depthBuffer[index]=q*(1+state.bias);
    }

    function rasterCircle(c){
      const r=Math.max(.5,c.r),minX=Math.max(0,Math.floor(c.x-r)),maxX=Math.min(width-1,Math.ceil(c.x+r)),minY=Math.max(0,Math.floor(c.y-r)),maxY=Math.min(height-1,Math.ceil(c.y+r)),q=1/c.depth;
      for(let y=minY;y<=maxY;y++)for(let x=minX;x<=maxX;x++){const coverage=clamp(r+.5-Math.hypot(x+.5-c.x,y+.5-c.y),0,1);if(coverage>0)paintSimple(y*width+x,q,c.state,coverage);}
    }

    function rasterLine(c){
      let ax=c.xy[0],ay=c.xy[1],bx=c.xy[2],by=c.xy[3],dx=bx-ax,dy=by-ay,t0=0,t1=1;
      const clip=(p,q)=>{if(p===0)return q>=0;const r=q/p;if(p<0){if(r>t1)return false;if(r>t0)t0=r;}else{if(r<t0)return false;if(r<t1)t1=r;}return true;};
      if(!clip(-dx,ax)||!clip(dx,width-1-ax)||!clip(-dy,ay)||!clip(dy,height-1-ay))return;
      bx=ax+dx*t1;by=ay+dy*t1;ax+=dx*t0;ay+=dy*t0;dx=bx-ax;dy=by-ay;
      const steps=Math.max(1,Math.ceil(Math.max(Math.abs(dx),Math.abs(dy)))),q0=-1/c.points[0].z,q1=-1/c.points[1].z;
      for(let i=0;i<=steps;i++){const t=i/steps,x=Math.round(ax+dx*t),y=Math.round(ay+dy*t),q=q0+(q1-q0)*(t0+(t1-t0)*t);if(x>=0&&x<width&&y>=0&&y<height)paintSimple(y*width+x,q,c.state,Math.min(1,c.lineWidth));}
    }


    const renderer = {
      isSoftwareRenderer: true, domElement: canvas, autoClear: true,
      shadowMap: { enabled: false, type: THREE.PCFSoftShadowMap }, info: { render: { calls: 0, triangles: 0 } },
      setPixelRatio(value) { pixelRatio = clamp(Number(value) || 1, .5, 1); },
      setSize(w, h, updateStyle) {
        logicalWidth = Math.max(1, w); logicalHeight = Math.max(1, h);
        const scale = Math.min(pixelRatio, 1000 / logicalWidth, 700 / logicalHeight);
        width = Math.max(1, Math.round(logicalWidth * scale)); height = Math.max(1, Math.round(logicalHeight * scale));
        canvas.width = width; canvas.height = height;
        frameImage=null;depthBuffer=new Float32Array(width*height);
        if (updateStyle !== false) { canvas.style.width = w + 'px'; canvas.style.height = h + 'px'; }
      },
      getPixelRatio() { return pixelRatio; },
      getSize(target) { return target.set(logicalWidth, logicalHeight); },
      getDrawingBufferSize(target) { return target.set(width, height); },
      clearDepth() { if(depthBuffer)depthBuffer.fill(0); }, dispose() { frameImage=null;depthBuffer=null;commands=[]; },
      render(scene, camera) {
        const startTime=performance.now();
        const isOverlay = !renderer.autoClear;
        let pixelsReady=isOverlay&&!!frameImage;
        ctx=mainContext;ctx.setTransform(1,0,0,1,0,0);ctx.globalAlpha=1;ctx.globalCompositeOperation='source-over';
        scene.updateMatrixWorld(true); camera.updateMatrixWorld(true); camera.matrixWorldInverse.copy(camera.matrixWorld).invert();
        camera.getWorldPosition(cameraPosition); near = Math.max(.015, camera.near); far = camera.far;
        centerX = width / 2; centerY = height / 2; fx = camera.projectionMatrix.elements[0] * centerX; fy = camera.projectionMatrix.elements[5] * centerY;
        fog=scene.fog;commands.length=0;materialStates.clear();pointCursor=polygonCursor=screenCursor=commandCursor=0;
        if(!isOverlay)palette=scene.userData?.environmentPalette||null;
        let strongest=0;
        scene.traverseVisible(o=>{if(o.isDirectionalLight&&o.intensity>strongest){strongest=o.intensity;o.getWorldPosition(lightDirection);lightDirection.sub(o.target.getWorldPosition(new THREE.Vector3())).normalize();}});
        keyStrength=isOverlay?.72:.74;ambientStrength=isOverlay?.4:.39;
        if (renderer.autoClear) { pixelsReady=background(camera); renderer.info.render.calls = 0; renderer.info.render.triangles = 0; }
        if(!isOverlay){const shadow=groundShadow(scene);if(shadow)collectMesh(shadow,camera);}
        scene.traverseVisible(object => {
          if (object.isInstancedMesh) {
            const local=new THREE.Matrix4(),combined=new THREE.Matrix4();
            for(let i=0;i<object.count;i++){object.getMatrixAt(i,local);combined.multiplyMatrices(object.matrixWorld,local);collectMesh(object,camera,combined);}
          }
          else if (object.isMesh) collectMesh(object, camera);
          else if (object.isSprite) collectSprite(object, camera);
          else if (object.isPoints) collectPoints(object, camera);
          else if (object.isLine) collectLines(object,camera);
        });
        const collectionEnd=performance.now();
        if(!pixelsReady||!frameImage)frameImage=mainContext.getImageData(0,0,width,height);
        if(!depthBuffer||depthBuffer.length!==width*height)depthBuffer=new Float32Array(width*height);else depthBuffer.fill(0);
        fogLookup=null;
        if(fog){fogLookup=new Float32Array(Math.ceil(far*4)+1);for(let i=0;i<fogLookup.length;i++){const d=i*.25;fogLookup[i]=fog.isFogExp2?1-Math.exp(-fog.density*fog.density*d*d):clamp((d-fog.near)/(fog.far-fog.near),0,1);}}
        // Opaque front-to-back gives early depth rejection. Transparent and
        // screen overlays retain back-to-front ordering and alpha blending.
        const group=c=>!c.state.depthTest?2:c.state.transparent?1:0;
        commands.sort((a,b)=>group(a)-group(b)||(group(a)===0?a.depth-b.depth:(a.order-b.order||b.depth-a.depth)));
        const rasterStart=performance.now();
        for(const command of commands){
          if(command.kind===0){for(let i=1;i<command.points.length-1;i++)rasterTriangle(command,0,i,i+1);renderer.info.render.triangles+=command.points.length-2;}
          else if(command.kind===1)rasterCircle(command);
          else if(command.kind===3)rasterLine(command);
          renderer.info.render.calls++;
        }
        mainContext.putImageData(frameImage,0,0);
        const elapsedMs=Math.round(performance.now()-startTime);
        renderer.info.render[isOverlay?'overlayTiming':'worldTiming']={collectMs:Math.round(collectionEnd-startTime),rasterMs:Math.round(performance.now()-rasterStart),totalMs:elapsedMs};
        renderer.info.render.timeMs=isOverlay?(renderer.info.render.worldTiming?.totalMs||0)+elapsedMs:elapsedMs;

      }
    };
    return renderer;
  };
})();
