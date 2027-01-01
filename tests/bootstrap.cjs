/* Execute the delivered bootstrap with actual native and JavaScript decoders. */
'use strict';
const path=require('node:path');
const vm=require('node:vm');
const assert=require('node:assert/strict');
const {readRelease}=require('./packed-assets.cjs');
const root=path.resolve(__dirname,'..');

function block(release,id) {
  const found=release.blocks.find(match=>new RegExp('\\bid=["\']'+id+'["\']').test(match[1]));
  assert(found,'Shipping script '+id);
  return found[2];
}

async function check(release,mode,corrupt=false) {
  const nodes=new Map(),urls=new Map(),events=new Map(),injected=[],errors=[];
  const element=id=>{
    const classes=new Set(id==='fatal'?['hidden']:[]);
    const item={id,textContent:'',hidden:false,classList:{add:name=>classes.add(name),remove:name=>classes.delete(name),contains:name=>classes.has(name)}};
    nodes.set(id,item);return item;
  };
  for(const id of ['zero-payload','loadStatus','loading','fatal','fatalMessage','download'])element(id);
  let payload=block(release,'zero-payload');
  if(corrupt){const bytes=Buffer.from(payload.trim(),'base64');bytes[0]^=255;payload=bytes.toString('base64');}
  nodes.get('zero-payload').textContent=payload;
  const document={getElementById:id=>nodes.get(id)||null,
    createElement:tag=>({tagName:tag,textContent:'',id:''}),
    body:{append:script=>injected.push(script.textContent)}};
  let requests=0,counter=0;
  const context=vm.createContext({document,Blob,Response,TextDecoder,TextEncoder,Uint8Array,ArrayBuffer,DataView,atob,
    performance,location:{protocol:'file:'},
    URL:{createObjectURL:blob=>{const id='blob:test/'+(++counter);urls.set(id,blob);return id;},revokeObjectURL:id=>urls.delete(id)},
    fetch:()=>{requests++;throw new Error('Unexpected network request');},
    console:{error:error=>errors.push(String(error)),log(){},warn(){}},
    addEventListener:(name,fn)=>events.set(name,fn),
    DecompressionStream:mode==='native'?DecompressionStream:mode==='native-error'?class{constructor(){throw new Error('Simulated native decoder failure');}}:undefined});
  context.window=context;context.self=context;
  vm.runInContext(block(release,'zero-inflate'),context,{filename:'zero-inflate'});
  vm.runInContext(block(release,'zero-bootstrap'),context,{filename:'zero-bootstrap'});
  const assets=await context.ZERO_ASSETS_READY;
  assert.equal(requests,0,'No bootstrap network requests');
  if(corrupt){
    assert.equal(assets,null);assert.equal(context.ZERO_BOOT_REPORT.state,'failed');
    assert(nodes.get('loading').classList.contains('hidden'));
    assert(!nodes.get('fatal').classList.contains('hidden'));
    assert(nodes.get('fatalMessage').textContent.length>10);
    assert.equal(injected.length,0);assert.equal(urls.size,0);
    return {mode,corrupt:true,errorVisible:true};
  }
  assert.equal(context.ZERO_BOOT_REPORT.state,'ready');
  assert.equal(context.ZERO_BOOT_REPORT.decoder,mode==='native'?'native':'javascript');
  if(mode==='native-error')assert(context.ZERO_BOOT_REPORT.nativeFallback);
  assert.equal(errors.length,0);
  assert.equal(injected.length,1);
  const expectedCode=release.manifest.scripts.map(entry=>release.scripts.get(entry.name)+'\n;').join('\n');
  assert.equal(injected[0],expectedCode,'Exactly the complete runtime was injected');
  assert.equal(nodes.get('zero-payload').textContent,'','Release source string after decoding');
  assert.equal(nodes.get('download').hidden,true,'Offline page hides redundant download link');
  for(const [key,entry] of release.assets){
    let actual=assets;
    for(const part of key.split('.'))actual=actual[part];
    const bytes=key==='environment.sky'?Buffer.from(actual):Buffer.from(await urls.get(actual).arrayBuffer());
    assert.deepEqual(bytes,entry.decodedBytes,'Exact decoded asset '+key);
  }
  const count=urls.size;
  events.get('pagehide')({persisted:true});assert.equal(urls.size,count,'BFCache keeps live assets');
  events.get('pagehide')({persisted:false});assert.equal(urls.size,0,'Unload revokes asset URLs');
  return {mode,decoder:context.ZERO_BOOT_REPORT.decoder,assetsVerified:release.assets.size,
    scriptsVerified:release.scripts.size,externalRequests:requests,blobCleanup:true};
}

(async()=>{
  const release=readRelease(root);assert.equal(release.version,4);
  const cases=[];
  for(const mode of ['native','javascript','native-error'])cases.push(await check(release,mode));
  cases.push(await check(release,'native',true));
  console.log(JSON.stringify({passed:true,test:'Delivered browser bootstrap in DOM fixture',checks:[
    'native gzip decoder','JavaScript gzip fallback','fallback after native failure',
    'complete script injection','every decoded asset byte-identical','offline download link',
    'zero network requests','BFCache-safe Blob cleanup','corrupt package visible error'],cases},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
