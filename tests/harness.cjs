/* Native resource/logic fixture. Renderer calls are mocked: no GPU claims. */
const path = require('node:path');
const vm = require('node:vm');
const assert = require('node:assert/strict');
const { createCanvas, loadImage, Image } = require('@napi-rs/canvas');
const { readRelease, findScript, loadPackedAssets } = require('./packed-assets.cjs');
const root = path.resolve(__dirname, '..');

module.exports.createHarness = async function createHarness(options = {}) {
  const release = readRelease(root);
  let now = 0,
    raf = [],
    consoleErrors = [],
    seed = 8155;
  class El {
    constructor(id = '') {
      this.id = id;
      this.style = {};
      this.dataset = {};
      this.children = [];
      this.events = {};
      this.textContent = '';
      this._classes = new Set();
      this.classList = {
        add: (...a) => a.forEach((x) => this._classes.add(x)),
        remove: (...a) => a.forEach((x) => this._classes.delete(x)),
        contains: (x) => this._classes.has(x),
        toggle: (x, v) => {
          if (v === undefined) v = !this._classes.has(x);
          v ? this._classes.add(x) : this._classes.delete(x);
          return v;
        },
      };
      this.queries = {};
    }
    addEventListener(name, fn) {
      (this.events[name] ||= []).push(fn);
    }
    removeEventListener(name, fn) {
      this.events[name] = (this.events[name] || []).filter((x) => x !== fn);
    }
    dispatch(name, event = {}) {
      event = {
        preventDefault() {},
        button: 0,
        pointerType: 'mouse',
        pointerId: 1,
        clientX: 500,
        clientY: 350,
        movementX: 0,
        movementY: 0,
        repeat: false,
        ...event,
      };
      for (const fn of this.events[name] || []) fn(event);
    }
    replaceChildren(...items) {
      this.children = items;
    }
    append(el) {
      this.children.push(el);
    }
    querySelector(s) {
      return (this.queries[s] ||= new El(this.id + ' ' + s));
    }
    cloneNode() {
      return new El(this.id);
    }
    replaceWith(el) {
      elements.set(this.id, el);
    }
    getContext(kind) {
      if (kind === 'webgl2') return options.software ? null : {};
      this.nativeCanvas ||= createCanvas(
        this.width || (this.id === 'view' ? 640 : 270),
        this.height || (this.id === 'view' ? 360 : 270)
      );
      return this.nativeCanvas.getContext('2d');
    }
    getBoundingClientRect() {
      return { left: 0, top: 0, width: 144, height: 144 };
    }
    setPointerCapture() {}
    focus() {}
    setAttribute(key, value) {
      this[key] = value;
    }
    requestPointerLock() {
      document.pointerLockElement = this;
      document.dispatch('pointerlockchange');
      return Promise.resolve();
    }
  }
  const elements = new Map(),
    html = release.html;
  for (const m of html.matchAll(/<[^>]+\bid="([^"]+)"[^>]*>/g)) {
    const el = new El(m[1]);
    const cls = /class="([^"]+)"/.exec(m[0]);
    if (cls) cls[1].split(/\s+/).forEach((c) => el.classList.add(c));
    elements.set(m[1], el);
  }
  const diffs = ['normal', 'relaxed'].map((x) => {
    const el = new El(x);
    el.dataset.difficulty = x;
    return el;
  });
  const document = new El('document');
  document.body = new El('body');
  document.hidden = false;
  document.pointerLockElement = null;
  document.getElementById = (id) => {
    if (!elements.has(id)) throw new Error('Missing DOM ID ' + id);
    return elements.get(id);
  };
  document.createElement = (tag) => (tag === 'canvas' ? createCanvas(1, 1) : new El(tag));
  document.querySelectorAll = () => diffs;
  document.exitPointerLock = () => {
    document.pointerLockElement = null;
    document.dispatch('pointerlockchange');
  };
  const winEvents = new El('window');
  const saved = options.saved || new Map();
  const math = Object.create(Math);
  math.random = () => (seed = (seed * 1664525 + 1013904223) >>> 0) / 4294967296;
  const offlineFetch = (input, options) => {
    const url = typeof input === 'string' ? input : input.url;
    assert(/^(data:|blob:)/.test(url), 'Unexpected network request: ' + url);
    return fetch(input, options);
  };
  const context = vm.createContext({
    document,
    navigator: { maxTouchPoints: options.touch ? 5 : 0, userAgent: 'Node Native Canvas QA' },
    location: options.location || { protocol: 'https:', search: '' },
    WebSocket: options.WebSocket,
    crypto: globalThis.crypto,
    queueMicrotask,
    setInterval,
    clearInterval,
    innerWidth: options.software ? 640 : 1360,
    innerHeight: options.software ? 360 : 850,
    devicePixelRatio: 1,
    URLSearchParams,
    URL,
    AbortController,
    AbortSignal,
    TextDecoder,
    TextEncoder,
    Image,
    fetch: options.fetch || offlineFetch,
    RTCPeerConnection: options.RTCPeerConnection,
    Blob,
    Request,
    Response,
    Headers,
    DecompressionStream,
    CompressionStream,
    atob,
    btoa,
    ArrayBuffer,
    Uint8Array,
    Uint16Array,
    Uint32Array,
    Int8Array,
    Int16Array,
    Int32Array,
    Float32Array,
    Float64Array,
    DataView,
    ProgressEvent: class {
      constructor(type, opts) {
        this.type = type;
        Object.assign(this, opts);
      }
    },
    createImageBitmap: async (blob) => loadImage(Buffer.from(await blob.arrayBuffer())),
    performance: { now: () => now },
    requestAnimationFrame: (fn) => (raf.push(fn), raf.length),
    setTimeout: options.fetch ? setTimeout : (fn) => {
      fn();
      return 1;
    },
    clearTimeout: options.fetch ? clearTimeout : () => {},
    localStorage: { getItem: (k) => saved.get(k) || null, setItem: (k, v) => saved.set(k, v) },
    Math: math,
    console: {
      log: console.log,
      warn: console.warn,
      error: (...v) => consoleErrors.push(v.map(String).join(' ')),
    },
    addEventListener: (...a) => winEvents.addEventListener(...a),
  });
  context.window = context;
  if (options.cloud) document.getElementById('app').dataset.network = 'cloud';
  context.globalThis = context;
  context.self = context;
  vm.runInContext(findScript(release, root, 'dist/assets/three.min.js'), context);
  class MockRenderer {
    constructor(options) {
      this.isWebGLRenderer = true;
      this.domElement = options.canvas;
      this.shadowMap = {};
      this.info = { render: { calls: 0 } };
      this.debug = {};
      this.capabilities = { maxSamples: 4 };
      this.extensions = { has: () => true };
      this.target = null;
      this.w = 1360;
      this.h = 850;
    }
    setPixelRatio() {}
    setSize(w, h) {
      this.w = w;
      this.h = h;
    }
    clearDepth() {}
    getRenderTarget() {
      return this.target;
    }
    setRenderTarget(t) {
      this.target = t;
    }
    getDrawingBufferSize(v) {
      return v.set(this.w, this.h);
    }
    getContext() {
      return { FRAMEBUFFER: 1, FRAMEBUFFER_COMPLETE: 2, checkFramebufferStatus: () => 2 };
    }
    render(scene, camera) {
      scene.updateMatrixWorld(true);
      camera.updateMatrixWorld(true);
      this.info.render.calls = 0;
    }
  }
  // Native Canvas textures are real. GPU-only prefilter/target operations are mocked.
  class MockPMREM {
    constructor() {}
    fromEquirectangular() {
      return { texture: new context.THREE.Texture(), dispose() {} };
    }
    dispose() {}
  }
  context.THREE = { ...context.THREE, WebGLRenderer: MockRenderer, PMREMGenerator: MockPMREM };
  for (const [name, source] of release.scripts) {
    if (name === 'dist/assets/three.min.js' || name === 'src/game.js') continue;
    vm.runInContext(source, context, { filename: name });
  }
  await loadPackedAssets(context, root, release);
  let game = findScript(release, root, 'src/game.js');
  // Only the VM copy exposes internal test controls. Shipping source is unchanged.
  const startLoop = /lastFrame\s*=\s*performance\.now\(\);\s*requestAnimationFrame\(loop\);/g;
  assert.equal(game.match(startLoop)?.length, 1, 'Unique game test hook');
  game = game.replace(
    startLoop,
    'window.__qa={world,field,mission,profile,combat,scene,weaponModel,graphics,playerPos,keys,input,hurt,collision,friendlyNPCs, get squad(){return squad;}, setAim:(a,b)=>{yaw=a;pitch=b;}, setPosition:(x,z)=>playerPos.set(x,1.68,z), setHP:v=>{hp=v;shield=0;}, counts:()=>({scene:scene.children.length,particles:particles.length,tracers:tracers.length})};$&'
  );
  async function bootGame() {
    await context.ZERO_ASSETS_READY;
    vm.runInContext(game, context, { filename: 'game.js' });
    frame(); // The actual loading RAF starts async init; assets are not bypassed.
    await Promise.all([
      context.loadSurfaceAssets(context.THREE),
      context.loadNPCAssets(context.THREE, { url: context.ZERO_ASSETS.characters.soldier }),
    ]);
    await new Promise((resolve) => setImmediate(resolve));
    frame(2);
    assertState('menu');
    assert.equal(consoleErrors.length, 0);
    assert.equal(snap().npcs, 2);
    assert.equal(snap().assets.surfaces, 4);
    assert.equal(snap().assets.failed, 0);
    assert.equal(snap().assets.sky, true);
    assert(
      context.ZERO_ASSET_REPORT.loaded.every((x) => x.normal && x.roughness),
      'All photographic normal and roughness maps decoded'
    );
    for (const npc of context.__qa.friendlyNPCs) {
      assert(npc.actor.group.userData.dynamicNPC);
      assert(npc.actor.meshes.some((m) => m.isSkinnedMesh));
      assert(
        context.__qa.collision(npc.actor.group.position.x, npc.actor.group.position.z),
        'Friendly actors collide at their feet'
      );
    }
  }
  function frame(n = 1, dt = 1 / 60) {
    for (let i = 0; i < n; i++) {
      now += dt * 1000;
      const current = raf;
      raf = [];
      for (const fn of current) fn(now);
    }
  }
  function snap() {
    if (!context.zeroStation) throw new Error('Initialization failed: ' + consoleErrors.join(' | '));
    return context.zeroStation.snapshot();
  }
  function click(id) {
    const el = elements.get(id);
    assert(el, 'missing ' + id);
    if (el.onclick) el.onclick();
    else el.dispatch('click');
  }
  function down(code) {
    document.dispatch('keydown', { code });
  }
  function up(code) {
    document.dispatch('keyup', { code });
  }
  function assertState(s) {
    assert.equal(snap().state, s);
  }

  return {
    bootGame,
    context,
    elements,
    diffs,
    document,
    winEvents,
    saved,
    frame,
    snap,
    click,
    down,
    up,
    assertState,
    consoleErrors,
    root,
    release,
  };
};
