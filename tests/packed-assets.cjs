/* Read the shipping release, never a test-specific source-asset copy. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const zlib = require('node:zlib');
const crypto = require('node:crypto');
const assert = require('node:assert/strict');

function readRelease(root) {
  const filename = path.join(root, 'dist/zero-station-offline.html');
  const html = fs.readFileSync(filename, 'utf8');
  const blocks = [...html.matchAll(/<script\b([^>]*)>([\s\S]*?)<\/script\s*>/gi)];
  assert(!blocks.some(match => /\bsrc\s*=/i.test(match[1])), 'Offline game must not load external scripts');
  const payload = blocks.find(match => /\bid\s*=\s*["']zero-payload["']/i.test(match[1]));
  if (!payload) return {version:3,html,blocks,filename,scripts:new Map()};
  assert(/data-encoding\s*=\s*["']gzip-base64["']/.test(payload[1]));
  const bytes = zlib.gunzipSync(Buffer.from(payload[2].trim(),'base64'));
  assert.equal(bytes.subarray(0,4).toString('ascii'),'ZSP4');
  const manifestLength = bytes.readUInt32LE(4);
  assert(manifestLength>0 && manifestLength<=bytes.length-8,'Manifest bounds');
  const manifest = JSON.parse(bytes.subarray(8,8+manifestLength).toString('utf8'));
  assert.equal(manifest.version,4);
  const data = bytes.subarray(8+manifestLength), ranges=[];
  function segment(entry) {
    assert(Number.isSafeInteger(entry.offset) && Number.isSafeInteger(entry.length));
    assert(entry.offset>=0 && entry.length>0 && entry.offset+entry.length<=data.length);
    ranges.push([entry.offset,entry.offset+entry.length]);
    return data.subarray(entry.offset,entry.offset+entry.length);
  }
  const scripts = new Map(manifest.scripts.map(entry=>[entry.name,segment(entry).toString('utf8')]));
  assert.equal(scripts.size,manifest.scripts.length,'Unique packaged script names');
  const assets = new Map(manifest.assets.map(entry=>[entry.key,{...entry,bytes:segment(entry)}]));
  assert.equal(assets.size,manifest.assets.length,'Unique packaged asset keys');
  for(const asset of assets.values()){
    assert.equal(crypto.createHash('sha256').update(asset.bytes).digest('hex'),asset.sha256,'Packed asset hash '+asset.key);
    asset.decodedBytes=asset.bytes;
    if(asset.codec==='byte-shuffle'){
      const {byteOffset,byteLength,width}=asset.shuffle;
      assert(Number.isSafeInteger(byteOffset)&&Number.isSafeInteger(byteLength)&&Number.isSafeInteger(width));
      assert(byteOffset>=0&&byteLength>0&&width>0&&byteLength%width===0&&byteOffset+byteLength<=asset.bytes.length);
      const output=Buffer.from(asset.bytes),count=byteLength/width;
      for(let i=0;i<count;i++)for(let component=0;component<width;component++){
        output[byteOffset+i*width+component]=asset.bytes[byteOffset+component*count+i];
      }
      assert.equal(crypto.createHash('sha256').update(output).digest('hex'),asset.decodedSha256,'Decoded asset hash '+asset.key);
      asset.decodedBytes=output;
    }
  }
  ranges.sort((a,b)=>a[0]-b[0]);
  for(let i=1;i<ranges.length;i++)assert(ranges[i][0]>=ranges[i-1][1],'Non-overlapping package records');
  return {version:4,html,blocks,filename,scripts,assets,manifest};
}

function findScript(release,root,relativePath) {
  if(release.version===3)return fs.readFileSync(path.join(root,relativePath),'utf8');
  const basename=path.basename(relativePath);
  const found=[...release.scripts].filter(([name])=>name===relativePath||name.endsWith('/'+basename)||name===basename);
  assert.equal(found.length,1,'One packaged script for '+relativePath);
  return found[0][1];
}

async function loadPackedAssets(context,root,release=readRelease(root)) {
  if(release.version===3){
    const block=release.blocks.find(match=>/^\s*window\.ZERO_ASSETS\s*=/.test(match[2]));
    assert(block,'Archived inline asset block');
    vm.runInContext(block[2],context,{filename:release.filename+'#assets'});
  }else{
    const config=JSON.parse(JSON.stringify(release.manifest.config));
    for(const [key,entry] of release.assets){
      const parts=key.split('.');let object=config;
      for(const part of parts.slice(0,-1))object=object[part]||=(Object.create(null));
      const value=key==='environment.sky'
        ? Uint8Array.from(entry.decodedBytes).buffer
        : 'data:'+entry.mime+';base64,'+entry.decodedBytes.toString('base64');
      object[parts.at(-1)]=value;
    }
    context.ZERO_ASSETS=config;
    context.ZERO_ASSETS_READY=Promise.resolve(config);
  }
  await context.ZERO_ASSETS_READY;
  assert(context.ZERO_ASSETS?.characters?.soldier,'Packed character missing');
  assert(context.ZERO_ASSETS?.environment?.sky,'Packed environment missing');
  assert.equal(Object.keys(context.ZERO_ASSETS.surfaces).length,4);
  return context.ZERO_ASSETS;
}

module.exports={readRelease,findScript,loadPackedAssets};
