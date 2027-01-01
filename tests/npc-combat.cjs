/* Real shipped rigged characters and combat; no browser/GPU. */
'use strict';
const assert = require('node:assert/strict');
const {createHarness} = require('./harness.cjs');

(async()=>{
  const {context}=await createHarness();
  const {THREE,loadNPCAssets,createHumanNPC,createCombat}=context;
  const model=await loadNPCAssets(THREE,{url:context.ZERO_ASSETS.characters.soldier});
  for(const name of ['Idle','Walk','Run'])assert(model.animations.includes(name));
  const scene=new THREE.Scene();
  const first=createHumanNPC(THREE,{friendly:true,name:'守卫 01',phase:.1});
  const second=createHumanNPC(THREE,{friendly:false,phase:.5});
  assert(first.meshes.some(mesh=>mesh.material.map?.image?.width>=512),'Real character texture decoded');
  scene.add(first.group,second.group);second.group.position.x=2;
  for(let i=0;i<60;i++)first.update(1/60,{speed:0,aim:1});
  const before=first.parts.bones.LeftLeg.quaternion.clone();
  for(let i=0;i<20;i++)first.update(1/60,{speed:1.6,aim:.7});
  assert(first.parts.bones.LeftLeg.quaternion.angleTo(before)>.01,'Walk animation actually advances');
  assert.notStrictEqual(first.parts.bones.Hips,second.parts.bones.Hips,'Independent clone skeletons');
  for(const npc of [first,second])for(const sphere of npc.getHitSpheres())assert(sphere.center.toArray().every(Number.isFinite));
  for(const npc of [first,second]){scene.remove(npc.group);npc.dispose();}
  const wall=new THREE.Mesh(new THREE.BoxGeometry(6,4,1),new THREE.MeshBasicMaterial());
  wall.position.set(0,2,-4.5);scene.add(wall);scene.updateMatrixWorld(true);
  const world={bounds:{minX:-39,maxX:39,minZ:-42,maxZ:39},
    colliders:[{minX:-3,maxX:3,minZ:-5,maxZ:-4,height:4}],raycastMeshes:[wall],
    spawnPoints:[new THREE.Vector3(-10,0,-20),new THREE.Vector3(10,0,-20),new THREE.Vector3(-20,0,10),new THREE.Vector3(20,0,10)]};
  const player={position:new THREE.Vector3(0,1.68,30),hp:100,alive:true};
  let kills=0,hits=0,damage=0;
  const combat=createCombat(THREE,scene,world,{getPlayer:()=>player,hurt:n=>damage+=n,hit:()=>hits++,killed:()=>kills++});
  combat.reset('normal');assert.equal(combat.getEnemies().length,4);
  assert(combat.getEnemies().every(enemy=>enemy.position.y===0&&enemy.npc&&['guard','assault'].includes(enemy.type)));
  combat.update(.2,.2);scene.updateMatrixWorld(true);
  let enemy=combat.getEnemies()[0];
  const target=enemy.npc.getHitSpheres().find(sphere=>sphere.critical).center.clone();
  const origin=target.clone().add(new THREE.Vector3(0,0,6));
  for(let i=0;i<5&&enemy.alive;i++){
    const hit=combat.fire(origin,target.clone().sub(origin),{damage:30,range:90});
    assert(hit.hit&&hit.critical,'Head hit on actual animated bone sphere');
  }
  assert.equal(kills,1);assert.equal(combat.stats.kills,1);
  for(let i=0;i<160;i++){scene.updateMatrixWorld(true);combat.update(1/60,.2+i/60);}
  enemy=combat.getEnemies()[0];enemy.position.set(0,0,-12);enemy.npc.update(0,{speed:0,aim:1});scene.updateMatrixWorld(true);
  const blocked=combat.fire(new THREE.Vector3(0,1.68,0),new THREE.Vector3(0,0,-1),{damage:28,range:90});
  assert.equal(blocked.hit,false);assert(Math.abs(blocked.point.z+4)<.001,'Solid cover stops shots');
  combat.spawnWave(2);
  for(let i=0;i<600;i++){scene.updateMatrixWorld(true);combat.update(1/60,3+i/60);}
  assert(combat.getEnemies().every(enemy=>enemy.position.y===0&&[enemy.position.x,enemy.position.z,...enemy.npc.getMuzzleWorldPosition().toArray()].every(Number.isFinite)));
  assert(combat.getEnemies().length<=13);combat.clear();assert.equal(scene.children.length,1);
  console.log(JSON.stringify({passed:true,test:'Shipped NPC model and combat',checks:[
    'Idle/Walk/Run available','real walk animation advances','independent clone skeletons',
    'finite bone hit spheres','grounded enemies','critical head hits','kill/death lifecycle',
    'solid cover blocks shots','wave cap','finite animated muzzle positions','actor cleanup'],hits,kills,damage},null,2));
})().catch(error=>{console.error(error);process.exitCode=1;});
