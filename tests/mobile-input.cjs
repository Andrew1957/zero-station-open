/* Real input, collision, mission and actor regression using shipped assets. */
const assert = require('node:assert/strict');
const { createHarness } = require('./harness.cjs');
(async () => {
const { bootGame, context, elements, diffs, document, winEvents, saved,
  frame, snap, click, down, up, assertState, consoleErrors } = await createHarness({touch:true});
await bootGame();assert(document.body.classList.contains('touch'));assert.equal(snap().npcs,2);
click('start');frame(3);assertState('playing');assert.equal(document.pointerLockElement,null);
const q=context.__qa, view=elements.get('view'), joy=elements.get('joystick');
view.dispatch('pointerdown',{pointerType:'touch',pointerId:8,clientX:800,clientY:400});
document.dispatch('pointermove',{pointerType:'touch',pointerId:8,clientX:850,clientY:430});
assert(Math.abs(snap().yaw+.21)<.001);assert(Math.abs(snap().pitch+.126)<.001);
document.dispatch('pointerup',{pointerType:'touch',pointerId:8});
const start=snap().position;
joy.dispatch('pointerdown',{pointerType:'touch',pointerId:9,clientX:72,clientY:0});frame(45);
joy.dispatch('pointerup',{pointerType:'touch',pointerId:9});assert(Math.hypot(snap().position.x-start.x,snap().position.z-start.z)>3.5);
const frozen=snap().position;frame(10);assert(Math.hypot(snap().position.x-frozen.x,snap().position.z-frozen.z)<.001);
elements.get('touchFire').dispatch('pointerdown',{pointerType:'touch',pointerId:10});frame(10);
elements.get('touchFire').dispatch('pointerup',{pointerType:'touch',pointerId:10});assert(snap().ammo<30);
const ammo=snap().ammo;frame(10);assert.equal(snap().ammo,ammo);
click('touchReload');assert(snap().reloading);frame(90);assert.equal(snap().ammo,30);
const before=snap().position;click('touchDash');frame(14);assert(Math.hypot(snap().position.x-before.x,snap().position.z-before.z)>3);
q.setPosition(-24,-2);elements.get('touchInteract').dispatch('pointerdown',{pointerType:'touch',pointerId:11});frame(150);
elements.get('touchInteract').dispatch('pointerup',{pointerType:'touch',pointerId:11});assert.equal(snap().captured,1);
document.hidden=true;document.dispatch('visibilitychange');assertState('paused');document.hidden=false;click('resume');assertState('playing');
elements.get('touchFire').dispatch('pointerdown',{pointerType:'touch',pointerId:12});elements.get('touchFire').dispatch('lostpointercapture',{pointerType:'touch',pointerId:12});assert.equal(q.input.fire,false);
// Pause while controls are held; resuming must not preserve movement or fire.
joy.dispatch('pointerdown',{pointerType:'touch',pointerId:13,clientX:72,clientY:0});
elements.get('touchFire').dispatch('pointerdown',{pointerType:'touch',pointerId:14});
elements.get('touchInteract').dispatch('pointerdown',{pointerType:'touch',pointerId:15});
winEvents.dispatch('blur');assertState('paused');assert.equal(q.input.joyX,0);assert.equal(q.input.joyY,0);assert.equal(q.input.fire,false);assert.equal(q.input.interact,false);
click('resume');const afterResume=snap();frame(15);assert.equal(snap().ammo,afterResume.ammo);assert(Math.hypot(snap().position.x-afterResume.position.x,snap().position.z-afterResume.position.z)<.001);
assert.equal(consoleErrors.length,0);assert.equal(snap().errors.length,0);
console.log(JSON.stringify({passed:true,test:'Touch handlers in VM, no browser/GPU',checks:['async real asset initialization','two friendly human actors','touch mode','no pointer lock','drag look','joystick movement and release','hold fire and release','reload','dash','hold interact','visibility pause and resume','lost pointer capture release','pause clears held controls'],snapshot:snap()},null,2));
})().catch(error => { console.error(error); process.exitCode = 1; });
