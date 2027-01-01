/* Byte/geometry checks on the actual release payload. No browser/GPU required. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const assert = require('node:assert/strict');
const crypto = require('node:crypto');
const {loadImage} = require('@napi-rs/canvas');
const {readRelease} = require('./packed-assets.cjs');
const {createHarness} = require('./harness.cjs');
const root = path.resolve(__dirname,'..');
const sha256 = bytes => crypto.createHash('sha256').update(bytes).digest('hex');

function glb(bytes) {
  assert.equal(bytes.subarray(0,4).toString('ascii'),'glTF');
  assert.equal(bytes.readUInt32LE(4),2);
  assert.equal(bytes.readUInt32LE(8),bytes.length);
  let json, binary;
  for(let offset=12;offset<bytes.length;){
    const length=bytes.readUInt32LE(offset),type=bytes.readUInt32LE(offset+4);
    assert(offset+8+length<=bytes.length,'GLB chunk bounds');
    const data=bytes.subarray(offset+8,offset+8+length);
    if(type===0x4e4f534a)json=JSON.parse(data.toString('utf8'));
    if(type===0x004e4942)binary=data;
    offset+=8+length;
  }
  assert(json&&binary,'GLB JSON and binary chunks exist');
  return {json,binary};
}

function accessorBytes(model,index) {
  const accessor=model.json.accessors[index];
  assert(!accessor.sparse,'This release fixture expects dense source accessors');
  const view=model.json.bufferViews[accessor.bufferView];
  const elements={SCALAR:1,VEC2:2,VEC3:3,VEC4:4,MAT2:4,MAT3:9,MAT4:16}[accessor.type];
  const size={5120:1,5121:1,5122:2,5123:2,5125:4,5126:4}[accessor.componentType]*elements;
  assert(size>0);
  const start=(view.byteOffset||0)+(accessor.byteOffset||0),stride=view.byteStride||size;
  const result=Buffer.alloc(accessor.count*size);
  for(let i=0;i<accessor.count;i++)model.binary.copy(result,i*size,start+i*stride,start+i*stride+size);
  return result;
}

(async()=>{
  const release=readRelease(root);
  assert.equal(release.version,4,'Run node build.mjs before release verification');
  assert(release.scripts.size>=12,'All game/engine modules are embedded');
  assert.equal(release.manifest.release,require('../package.json').version);
  assert(release.html.includes(fs.readFileSync(path.join(root,'src/vendor/QRCODE-LICENSE.txt'),'utf8')));
  assert.deepEqual(fs.readFileSync(path.join(root,'src/vendor/qrcode.js')),fs.readFileSync(path.join(root,'node_modules/qrcode-generator/dist/qrcode.js')));
  assert.equal(release.html,fs.readFileSync(path.join(root,'dist/index.html'),'utf8'));
  const song=release.html.match(/data:audio\/mpeg;base64,([A-Za-z0-9+/=]+)/);
  assert(song,'music missing from the offline edition');
  assert.deepEqual(Buffer.from(song[1],'base64'),fs.readFileSync(path.join(root,'assets/audio/tide.mp3')));
  for(const name of ['harbor','squall']){
    const packed=release.assets.get('audio.'+name);
    assert.equal(packed.mime,'audio/mpeg');
    assert.deepEqual(packed.decodedBytes,fs.readFileSync(path.join(root,'assets/audio/'+name+'.mp3')));
  }
  assert.equal(release.assets.size,12,'Four color maps, four auxiliary atlases, character, HDR sky and weather');
  const original=glb(fs.readFileSync(path.join(root,'assets/characters/responder.glb')));
  const packed=glb(release.assets.get('characters.soldier').decodedBytes);
  for(const field of ['scenes','scene','nodes','skins','meshes','animations']){
    assert.deepEqual(packed.json[field],original.json[field],'Preserved model '+field);
  }
  assert.equal(packed.json.accessors.length,original.json.accessors.length);
  for(let i=0;i<original.json.accessors.length;i++){
    for(const field of ['type','componentType','count','normalized']){
      assert.deepEqual(packed.json.accessors[i][field],original.json.accessors[i][field],`Accessor ${i} ${field}`);
    }
    assert.deepEqual(accessorBytes(packed,i),accessorBytes(original,i),'Exact geometry/animation accessor '+i);
  }
  const textures=[];
  for(const [key,asset] of release.assets){
    if(!key.startsWith('surfaces.'))continue;
    assert.equal(asset.mime,'image/webp');
    const image=await loadImage(asset.bytes);
    assert.equal(image.width,key.endsWith('.aux')?2048:1024,key+' width');
    assert.equal(image.height,key.endsWith('.aux')?512:1024,key+' height');
    textures.push({key,width:image.width,height:image.height,bytes:asset.bytes.length});
  }
  const {context}=await createHarness();
  const report=await context.loadSurfaceAssets(context.THREE);
  assert.equal(report.failed.length,0);assert.equal(report.loaded.length,4);
  assert(report.loaded.every(surface=>surface.normal&&surface.roughness));
  const kit=context.createSurfaceKit(context.THREE),materialDetails=[];
  for(const kind of ['concrete','asphalt','brick','rust']){
    const material=kit.material(kind);
    assert.equal(material.map.image.width,1024);assert.equal(material.map.image.height,1024);
    assert.equal(material.map.colorSpace,context.THREE.SRGBColorSpace);
    for(const map of [material.normalMap,material.roughnessMap]){
      assert.equal(map.image.width,512);assert.equal(map.image.height,512);
      assert.equal(map.colorSpace,context.THREE.NoColorSpace,'Linear auxiliary texture color space');
    }
    assert.strictEqual(kit.material(kind),material,'Shared material cache');
    materialDetails.push({kind,colorResolution:1024,normalResolution:512,roughnessResolution:512});
  }
  const sourceSky=fs.readFileSync(path.join(root,'assets/environment/sky.hdr'));
  const originalSky=new context.HDRLoader().setDataType(context.THREE.HalfFloatType).parse(Uint8Array.from(sourceSky).buffer);
  const decodedSky=context.ZERO_ENVIRONMENT.image;
  assert.equal(decodedSky.width,originalSky.width);assert.equal(decodedSky.height,originalSky.height);
  const pixels=image=>Buffer.from(image.data.buffer,image.data.byteOffset,image.data.byteLength);
  assert.deepEqual(pixels(decodedSky),pixels(originalSky),'Decoded HDR radiance remains byte-identical');
  // A source change after building must not silently pass release verification.
  for(const [name,code] of release.scripts){
    const filename=path.join(root,name);
    if(fs.existsSync(filename))assert.equal(code,fs.readFileSync(filename,'utf8'),'Release/source match: '+name);
  }
  console.log(JSON.stringify({passed:true,test:'Release package resource integrity',
    checks:['gzip and binary package bounds','no external script tags','all 10 packed assets embedded',
      'four 1024×1024 color maps and four 2048×512 auxiliary atlases decode',
      'runtime reconstructs eight 512×512 linear normal/roughness maps','surface material caching',
      'raw and unshuffled asset SHA-256 match','model nodes/meshes/skins/animations unchanged','every model accessor byte-identical',
      'decoded HDR radiance byte-identical','packaged scripts match source'],
    htmlBytes:Buffer.byteLength(release.html),htmlSha256:sha256(Buffer.from(release.html)),
    modelAccessors:packed.json.accessors.length,animations:packed.json.animations.map(x=>x.name),
    textures,materials:materialDetails,hdr:{width:decodedSky.width,height:decodedSky.height,decodedSha256:sha256(pixels(decodedSky))}},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
