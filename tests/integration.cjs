/* Real input, collision, mission and actor regression using shipped assets. */
const assert = require('node:assert/strict');
const { createHarness } = require('./harness.cjs');
(async () => {
const { bootGame, context, elements, diffs, document, winEvents, saved,
  frame, snap, click, down, up, assertState, consoleErrors } = await createHarness();
await bootGame();
click('help');assert(!elements.get('helpScreen').classList.contains('hidden'));click('closeHelp');assertState('menu');
click('start');assertState('playing');const q=context.__qa;frame(4);
assert.equal(snap().npcs,2);assert.equal(snap().enemies,4);for(const e of q.combat.getEnemies()){assert(['guard','assault'].includes(e.type));assert.equal(e.position.y,0);assert.equal(e.bodyY,1.22);assert(e.group.userData.dynamicNPC);}
assert(q.weaponModel&&q.weaponModel.parts.magazine);assert(q.graphics);assert.equal(q.graphics.errors.length,0);assert(q.graphics.stats().enabled);
const initial=snap().position;down('KeyW');frame(30);up('KeyW');assert(snap().position.z<initial.z-2);
elements.get('view').dispatch('pointerdown');frame(12);document.dispatch('pointerup');assert(snap().ammo<30);assert(snap().stats.shots>0);
down('KeyR');up('KeyR');assert(snap().reloading);frame(42);assert(q.weaponModel.parts.magazine.position.y<-.12);frame(48);assert(!snap().reloading);assert.equal(snap().ammo,30);assert.equal(q.weaponModel.parts.magazine.position.y,0);
down('Escape');assertState('paused');const frozen=snap().elapsed;frame(60);assert.equal(snap().elapsed,frozen);
click('pauseHelp');click('closeHelp');assertState('paused');click('resume');assertState('playing');
down('KeyQ');up('KeyQ');const dashStart=snap().position.z;frame(14);assert(snap().position.z<dashStart-3);
// Return and restart prove cleanup and fresh HUD state through UI handlers.
click('pause');click('exitMenu');assertState('menu');assert.equal(snap().enemies,0);const clean=q.counts();
diffs[1].dispatch('click');click('start');frame(3);assert.equal(snap().difficulty,'relaxed');
// Reachability on the shipping map, respecting the same collision method plus margin.
function safe(x,z){if(q.collision(x,z))return false;for(const npc of q.friendlyNPCs){const p=npc.spot;if(Math.abs(x-p.x)<.9&&Math.abs(z-p.z)<(npc.index===1?2.15:.9))return false;}for(const [dx,dz]of [[.1,0],[-.1,0],[0,.1],[0,-.1]])if(q.collision(x+dx,z+dz))return false;return true;}
function bfs(tx,tz){
  const s=snap().position,sx=Math.round(s.x),sz=Math.round(s.z),key=(x,z)=>x+','+z;
  const queue=[[sx,sz]], parent=new Map([[key(sx,sz),null]]);let end=null;
  for(let i=0;i<queue.length;i++){const [x,z]=queue[i];if(x===tx&&z===tz){end=[x,z];break;}for(const[dx,dz]of[[0,-1],[-1,0],[1,0],[0,1]]){const nx=x+dx,nz=z+dz,k=key(nx,nz);if(!parent.has(k)&&safe(nx,nz)&&safe(x+dx*.5,z+dz*.5)){parent.set(k,[x,z]);queue.push([nx,nz]);}}}
  assert(end,'No traversable path to '+tx+','+tz);const path=[];for(let a=end;a;a=parent.get(key(...a)))path.push(a);return path.reverse();
}
function walkPath(path){
  for(const [x,z]of path){let guard=0;while(Math.hypot(snap().position.x-x,snap().position.z-z)>.075){if(snap().state==='won')return;assertState('playing');const s=snap(),dx=x-s.position.x,dz=z-s.position.z;const target=Math.atan2(-dx,-dz),delta=Math.atan2(Math.sin(target-s.yaw),Math.cos(target-s.yaw));document.dispatch('pointermove',{movementX:-delta/.0021,movementY:0});down('KeyW');frame();assert(++guard<65,'Stuck at '+x+','+z);}up('KeyW');}
}
const legs=[];
for(const [index,target]of [[0,[-24,-2]],[1,[23,-7]],[2,[0,-26]]]){
  const path=bfs(...target);legs.push(path.length);walkPath(path);down('KeyE');frame(150);up('KeyE');assert.equal(snap().captured,index+1);assert.equal(snap().ammo,30);
}
assert.equal(elements.get('objective').textContent,'返回绿色撤离区');walkPath(bfs(0,29));frame();assertState('won');assert.equal(snap().captured,3);assert(saved.has('zero-best'));
const won=snap();click('again');assertState('playing');assert.equal(snap().captured,0);assert.equal(snap().stats.shots,0);assert.equal(snap().hp,100);
q.setHP(1);q.hurt(100);assertState('lost');click('again');assertState('playing');assert.equal(snap().hp,100);assert.equal(snap().ammo,30);frame(4);
click('pause');click('exitMenu');assertState('menu');assert.equal(q.counts().scene,clean.scene);assert.equal(q.counts().particles,0);assert.equal(q.counts().tracers,0);
assert.equal(consoleErrors.length,0);assert.equal(snap().errors.length,0);
assert.equal(q.graphics.errors.length,0);
console.log(JSON.stringify({passed:true,test:'Actual input handlers and RAF with real Three/Canvas textures; GPU calls mocked, no browser',checks:['async real GLB, twelve photographic maps, and HDR initialization','two animated friendly actors with collision','grounded human enemies','materials/weapon/graphics initialization','menu/help','start','keyboard movement','pointer firing','reload and magazine animation','pause freezes time','resume','dash','return menu cleanup','difficulty','walk actual collision-respecting paths to three relays','hold E captures','return extraction victory','best score','restart','death','restart cleanup'],legs,won,graphics:q.graphics.stats(),cleanFinal:q.counts()},null,2));

})().catch(error => { console.error(error); process.exitCode = 1; });
