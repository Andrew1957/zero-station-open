/* ZERO STATION — environment lighting and a restrained, linear-light post stack.
   Original implementation; uses the public Three.js r180 API. */
(function () {
  'use strict';

  window.createGraphics = function createGraphics(THREE, renderer, scene, world) {
    const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
    const smooth = (lo, hi, v) => { const t = clamp((v - lo) / (hi - lo), 0, 1); return t * t * (3 - 2 * t); };
    const previousEnvironment = scene.environment;
    const previousEnvironmentIntensity = scene.environmentIntensity;
    const palette = world && world.userData && world.userData.environmentPalette ||
      world && world.root && world.root.userData && world.root.userData.environmentPalette ||
      scene.userData && scene.userData.environmentPalette || {};
    const exposure = clamp(Number(palette.exposure) || 1.02, .6, 1.8);
    const environmentIntensity = clamp(Number(palette.environmentIntensity) || .9, .1, 2);
    const skyRotation = Number(palette.skyRotation) || 0;
    const previousShaderError = renderer.debug && renderer.debug.onShaderError;
    const drawingSize = new THREE.Vector2();
    const settings = {
      high: { scale: 1, ao: .27, bloom: .12 },
      auto: { scale: 1, ao: .23, bloom: .10 },
      low:  { scale: .85, ao: .13, bloom: .07 }
    };
    let quality = 'auto', disposed = false, permanentFailure = false;
    let environmentTarget = null, environmentSource = null, generatingEnvironment = false;
    let environmentFailed = false;
    let hdr = null, bloomA = null, bloomB = null;
    let postScene = null, postCamera = null, quad = null, geometry = null;
    let brightMaterial = null, blurMaterial = null, compositeMaterial = null;
    let width = 0, height = 0;
    const api = {
      environment: previousEnvironment || null,
      enabled: false,
      failed: false,
      usingDirect: true,
      reason: '',
      errors: [],
      render,
      resize,
      setQuality,
      dispose,
      stats: () => ({ enabled: api.enabled, usingDirect: api.usingDirect,
        quality, width, height, bloomWidth: bloomA ? bloomA.width : 0,
        bloomHeight: bloomA ? bloomA.height : 0,
        environment: !!api.environment, photographicSky: !!window.ZERO_ENVIRONMENT,
        exposure, environmentIntensity, failed: api.failed, reason: api.reason })
    };

    function recordError(message) {
      const text = String(message && message.message || message).slice(0, 700);
      if (!api.errors.includes(text)) api.errors.push(text);
      if (api.errors.length > 6) api.errors.shift();
      return text;
    }

    function failPost(message) {
      api.reason = recordError(message);
      api.failed = true;
      api.enabled = false;
      permanentFailure = true;
      api.usingDirect = true;
    }

    function shaderError(gl, program, vertexShader, fragmentShader) {
      let source = '', log = '';
      try {
        source = gl.getShaderSource(fragmentShader) || '';
        log = [gl.getShaderInfoLog(fragmentShader), gl.getShaderInfoLog(vertexShader),
          gl.getProgramInfoLog(program)].filter(Boolean).join(' ');
      } catch (_) {}
      if (source.includes('ZERO_GRAPHICS_POST')) failPost('Post shader: ' + log);
      else if (generatingEnvironment) {
        environmentFailed = true;
        recordError('Environment shader: ' + log);
      }
      if (typeof previousShaderError === 'function') {
        previousShaderError.call(renderer.debug, gl, program, vertexShader, fragmentShader);
      } else if (source.includes('ZERO_GRAPHICS_POST') || generatingEnvironment) {
        console.warn('[graphics] ' + (log || 'shader compilation failed; direct rendering retained'));
      }
    }

    if (renderer.debug) {
      renderer.debug.checkShaderErrors = true;
      renderer.debug.onShaderError = shaderError;
    }
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = exposure;
    renderer.outputColorSpace = THREE.SRGBColorSpace;

    function color(value, fallback) {
      try {
        if (value && value.isColor) return value.clone();
        if (Array.isArray(value)) return new THREE.Color().setRGB(value[0], value[1], value[2], THREE.SRGBColorSpace);
        return new THREE.Color(value === undefined ? fallback : value);
      } catch (_) { return new THREE.Color(fallback); }
    }

    function createEnvironment() {
      if (window.ZERO_SKY_IMAGE) scene.userData.skyImage = window.ZERO_SKY_IMAGE;
      scene.userData.skyRotation = skyRotation;
      if (window.ZERO_ENVIRONMENT && window.ZERO_ENVIRONMENT.isTexture) {
        scene.background = window.ZERO_ENVIRONMENT;
        scene.backgroundBlurriness = 0;
        scene.backgroundIntensity = Number(palette.backgroundIntensity) || 1;
        scene.backgroundRotation.set(0, skyRotation, 0);
        scene.environmentRotation.set(0, skyRotation, 0);
        filterEnvironment(window.ZERO_ENVIRONMENT, false);
        return;
      }
      const top = color(palette.skyTop, '#7298b1');
      const horizon = color(palette.skyHorizon, '#d8d7cd');
      const lower = color(palette.fog, '#a6b3b8');
      const water = color(palette.water, '#527682');
      const sunColor = color(palette.sunColor || palette.key, '#fff0d8');
      const sunDirection = new THREE.Vector3(-.50, .28, -.82).normalize();
      let key = null;
      scene.traverse(object => {
        if (object.isDirectionalLight && (!key || object.intensity > key.intensity)) key = object;
      });
      if (key) {
        const lightPosition = new THREE.Vector3(), targetPosition = new THREE.Vector3();
        key.getWorldPosition(lightPosition);
        if (key.target) key.target.getWorldPosition(targetPosition);
        sunDirection.copy(lightPosition).sub(targetPosition).normalize();
      }
      if (Array.isArray(palette.sunDirection)) sunDirection.fromArray(palette.sunDirection).normalize();
      else if (palette.sunDirection && palette.sunDirection.isVector3) sunDirection.copy(palette.sunDirection).normalize();

      const w = 512, h = 256, data = new Uint16Array(w * h * 4);
      for (let y = 0; y < h; y++) {
        // DataTexture has flipY=false: v=0 is the lower hemisphere in equirectUv().
        const latitude = ((y + .5) / h - .5) * Math.PI;
        const dy = Math.sin(latitude), ring = Math.cos(latitude);
        for (let x = 0; x < w; x++) {
          const azimuth = ((x + .5) / w - .5) * Math.PI * 2;
          const dx = Math.cos(azimuth) * ring, dz = Math.sin(azimuth) * ring;
          const upMix = Math.pow(smooth(0, .84, Math.max(0, dy)), .65);
          const groundMix = smooth(-.01, -.65, dy);
          const horizonBand = Math.exp(-Math.pow(dy / .12, 2));
          const sunDot = clamp(dx * sunDirection.x + dy * sunDirection.y + dz * sunDirection.z, -1, 1);
          // A small HDR solar lobe plus a broader warm sky patch gives polished
          // metal a meaningful highlight without adding a full-screen color wash.
          const solar = 7.5 * Math.exp((sunDot - 1) * 1250) + .48 * Math.exp((sunDot - 1) * 24);
          const cloud = 1 - .055 * Math.sin(azimuth * 5 + dy * 8) * Math.sin(azimuth * 11 - dy * 6);
          const slot = (y * w + x) * 4;
          for (let channel = 0; channel < 3; channel++) {
            const keyName = channel === 0 ? 'r' : channel === 1 ? 'g' : 'b';
            let radiance = horizon[keyName] * (1 - upMix) * .94 + top[keyName] * upMix * 1.55;
            const ground = lower[keyName] * .16 + water[keyName] * .17;
            radiance = radiance * (1 - groundMix) + ground * groundMix;
            radiance = radiance * cloud + horizon[keyName] * horizonBand * .20;
            radiance += sunColor[keyName] * solar;
            data[slot + channel] = THREE.DataUtils.toHalfFloat(clamp(radiance, 0, 32));
          }
          data[slot + 3] = THREE.DataUtils.toHalfFloat(1);
        }
      }
      environmentSource = new THREE.DataTexture(data, w, h, THREE.RGBAFormat, THREE.HalfFloatType);
      environmentSource.name = 'Zero Station · procedural HDR sky';
      environmentSource.mapping = THREE.EquirectangularReflectionMapping;
      environmentSource.colorSpace = THREE.LinearSRGBColorSpace;
      environmentSource.minFilter = environmentSource.magFilter = THREE.LinearFilter;
      environmentSource.wrapS = THREE.RepeatWrapping;
      environmentSource.wrapT = THREE.ClampToEdgeWrapping;
      environmentSource.generateMipmaps = false;
      environmentSource.needsUpdate = true;
      filterEnvironment(environmentSource, true);
    }

    function filterEnvironment(source, ownsSource) {
      const previousTarget = renderer.getRenderTarget();
      let pmrem = null;
      try {
        generatingEnvironment = true;
        pmrem = new THREE.PMREMGenerator(renderer);
        environmentTarget = pmrem.fromEquirectangular(source);
        if (environmentFailed || !environmentTarget || !environmentTarget.texture) throw new Error('Environment prefilter unavailable');
        environmentTarget.texture.name = 'Zero Station · filtered sky reflections';
        api.environment = environmentTarget.texture;
        scene.environment = api.environment;
        scene.environmentIntensity = environmentIntensity;
      } catch (error) {
        recordError(error);
        if (environmentTarget) environmentTarget.dispose();
        environmentTarget = null;
        scene.environment = previousEnvironment;
        api.environment = previousEnvironment || null;
      } finally {
        generatingEnvironment = false;
        if (pmrem) pmrem.dispose();
        if (ownsSource && source) source.dispose();
        environmentSource = null;
        renderer.setRenderTarget(previousTarget);
      }
    }

    const vertexShader = `
      varying vec2 vUv;
      void main() {
        vUv = uv;
        gl_Position = vec4(position.xy, 0.0, 1.0);
      }
    `;

    const brightShader = `
      // ZERO_GRAPHICS_POST bright
      uniform sampler2D tScene;
      uniform vec2 uTexel;
      varying vec2 vUv;
      vec3 bright(vec3 c) {
        float lum = max(c.r, max(c.g, c.b));
        float knee = clamp(lum - 1.45 + 0.45, 0.0, 0.90);
        knee = knee * knee / 1.80001;
        float contribution = max(lum - 1.45, knee) / max(lum, 0.0001);
        return max(c, vec3(0.0)) * contribution;
      }
      void main() {
        vec2 d = uTexel * 0.85;
        vec3 c = bright(texture2D(tScene, vUv + vec2(-d.x, -d.y)).rgb);
        c += bright(texture2D(tScene, vUv + vec2(d.x, -d.y)).rgb);
        c += bright(texture2D(tScene, vUv + vec2(-d.x, d.y)).rgb);
        c += bright(texture2D(tScene, vUv + vec2(d.x, d.y)).rgb);
        gl_FragColor = vec4(c * 0.25, 1.0);
      }
    `;

    const blurShader = `
      // ZERO_GRAPHICS_POST blur
      uniform sampler2D tInput;
      uniform vec2 uDirection;
      varying vec2 vUv;
      void main() {
        vec3 c = texture2D(tInput, vUv).rgb * 0.2270270270;
        c += texture2D(tInput, vUv + uDirection * 1.3846153846).rgb * 0.3162162162;
        c += texture2D(tInput, vUv - uDirection * 1.3846153846).rgb * 0.3162162162;
        c += texture2D(tInput, vUv + uDirection * 3.2307692308).rgb * 0.0702702703;
        c += texture2D(tInput, vUv - uDirection * 3.2307692308).rgb * 0.0702702703;
        gl_FragColor = vec4(c, 1.0);
      }
    `;

    const compositeShader = `
      // ZERO_GRAPHICS_POST composite
      uniform sampler2D tScene;
      uniform sampler2D tDepth;
      uniform sampler2D tBloom;
      uniform mat4 uInverseProjection;
      uniform vec2 uTexel;
      uniform float uProjectionScale;
      uniform float uAoStrength;
      uniform float uBloomStrength;
      varying vec2 vUv;

      vec3 viewPosition(vec2 uv) {
        vec4 p = uInverseProjection * vec4(uv * 2.0 - 1.0, texture2D(tDepth, uv).r * 2.0 - 1.0, 1.0);
        return p.xyz / max(abs(p.w), 0.00001) * sign(p.w);
      }

      float contactOcclusion(float depth) {
        if (depth >= 0.999995 || depth <= 0.00001 || uAoStrength <= 0.0) return 1.0;
        vec3 p = viewPosition(vUv);
        float distanceToEye = -p.z;
        if (distanceToEye > 95.0) return 1.0;
        // Use the nearer-depth one-sided derivatives to avoid screen-edge halos.
        vec3 l = viewPosition(vUv - vec2(uTexel.x, 0.0));
        vec3 r = viewPosition(vUv + vec2(uTexel.x, 0.0));
        vec3 b = viewPosition(vUv - vec2(0.0, uTexel.y));
        vec3 t = viewPosition(vUv + vec2(0.0, uTexel.y));
        vec3 dx = abs(r.z - p.z) < abs(p.z - l.z) ? r - p : p - l;
        vec3 dy = abs(t.z - p.z) < abs(p.z - b.z) ? t - p : p - b;
        vec3 n = cross(dx, dy);
        float nLength = length(n);
        if (nLength < 0.000001) return 1.0;
        n /= nLength;
        if (dot(n, -p) < 0.0) n = -n;
        const float radius = 0.78;
        float radiusPixels = clamp(radius * uProjectionScale / max(distanceToEye, 0.15), 1.5, 20.0);
        float sum = 0.0;
        for (int i = 0; i < 8; i++) {
          float index = float(i);
          float angle = index * 2.3999632297;
          float scale = sqrt((index + 0.5) / 8.0);
          vec2 offset = vec2(cos(angle), sin(angle)) * radiusPixels * scale * uTexel;
          vec2 uv = clamp(vUv + offset, uTexel * 0.5, vec2(1.0) - uTexel * 0.5);
          vec3 delta = viewPosition(uv) - p;
          float distanceToSample = length(delta);
          float directionWeight = max(dot(n, delta) / max(distanceToSample, 0.0001) - 0.10, 0.0);
          float rangeWeight = 1.0 - smoothstep(0.08, radius, distanceToSample);
          sum += directionWeight * rangeWeight;
        }
        float ao = clamp(sum * 0.42, 0.0, 1.0);
        return 1.0 - ao * uAoStrength * (1.0 - smoothstep(55.0, 95.0, distanceToEye));
      }

      void main() {
        vec3 c = max(texture2D(tScene, vUv).rgb, vec3(0.0));
        float ao = contactOcclusion(texture2D(tDepth, vUv).r);
        // AO belongs mainly to ambient light; preserve bright sunlit surfaces.
        float luminance = dot(c, vec3(0.2126, 0.7152, 0.0722));
        c *= mix(ao, 1.0, smoothstep(0.55, 2.5, luminance) * 0.60);
        c += max(texture2D(tBloom, vUv).rgb, vec3(0.0)) * uBloomStrength;
        gl_FragColor = vec4(c, 1.0);
        #include <tonemapping_fragment>
        #include <colorspace_fragment>
      }
    `;

    function makeMaterial(name, fragmentShader, uniforms, toneMapped) {
      return new THREE.ShaderMaterial({ name, vertexShader, fragmentShader, uniforms,
        depthTest: false, depthWrite: false, blending: THREE.NoBlending,
        toneMapped: !!toneMapped });
    }

    function makeColorTarget(w, h, depthBuffer) {
      const target = new THREE.WebGLRenderTarget(w, h, {
        type: THREE.HalfFloatType, format: THREE.RGBAFormat,
        minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter,
        generateMipmaps: false, depthBuffer: !!depthBuffer, stencilBuffer: false,
        samples: 0
      });
      target.texture.colorSpace = THREE.LinearSRGBColorSpace;
      return target;
    }

    function createPost() {
      if (renderer.extensions && !renderer.extensions.has('EXT_color_buffer_float')) {
        api.reason = 'HDR target unavailable; environment lighting and direct rendering remain active';
        permanentFailure = true;
        return;
      }
      hdr = makeColorTarget(4, 4, true);
      // r180 resolves multisampled color and depth attachments before sampling.
      // Two samples retain clean geometry edges without a sharpening/filter pass.
      hdr.samples = Math.min(2, renderer.capabilities && renderer.capabilities.maxSamples || 0);
      hdr.texture.name = 'Zero Station · linear HDR world';
      hdr.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
      hdr.depthTexture.format = THREE.DepthFormat;
      hdr.depthTexture.minFilter = hdr.depthTexture.magFilter = THREE.NearestFilter;
      bloomA = makeColorTarget(1, 1, false);
      bloomB = makeColorTarget(1, 1, false);
      bloomA.texture.name = 'Zero Station · quarter-resolution bloom';
      bloomB.texture.name = 'Zero Station · bloom blur scratch';
      brightMaterial = makeMaterial('Zero Station bright extraction', brightShader, {
        tScene: { value: hdr.texture }, uTexel: { value: new THREE.Vector2() }
      }, false);
      blurMaterial = makeMaterial('Zero Station bloom blur', blurShader, {
        tInput: { value: bloomA.texture }, uDirection: { value: new THREE.Vector2() }
      }, false);
      compositeMaterial = makeMaterial('Zero Station scene composite', compositeShader, {
        tScene: { value: hdr.texture }, tDepth: { value: hdr.depthTexture },
        tBloom: { value: bloomA.texture }, uInverseProjection: { value: new THREE.Matrix4() },
        uTexel: { value: new THREE.Vector2() }, uProjectionScale: { value: 1 },
        uAoStrength: { value: settings.auto.ao }, uBloomStrength: { value: settings.auto.bloom }
      }, true);
      geometry = new THREE.PlaneGeometry(2, 2);
      quad = new THREE.Mesh(geometry, compositeMaterial);
      quad.frustumCulled = false;
      postScene = new THREE.Scene(); postScene.add(quad);
      postCamera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
      api.enabled = true;
      resize();
      // Detect an unsupported attachment immediately, while a direct render is
      // still available. Shader compilation is checked by the hook above.
      const target = renderer.getRenderTarget();
      try {
        const gl = renderer.getContext();
        for (const item of [hdr, bloomA, bloomB]) {
          renderer.setRenderTarget(item);
          if (gl.checkFramebufferStatus(gl.FRAMEBUFFER) !== gl.FRAMEBUFFER_COMPLETE) {
            throw new Error('Post framebuffer incomplete');
          }
        }
      } finally { renderer.setRenderTarget(target); }
    }

    function resize(w, h) {
      if (disposed || !hdr) return;
      renderer.getDrawingBufferSize(drawingSize);
      const rawW = Math.max(1, drawingSize.x || w || 960);
      const rawH = Math.max(1, drawingSize.y || h || 540);
      const scale = settings[quality].scale * Math.min(1, 2560 / rawW, 1800 / rawH);
      const nextW = Math.max(2, Math.round(rawW * scale));
      const nextH = Math.max(2, Math.round(rawH * scale));
      if (nextW === width && nextH === height) return;
      width = nextW; height = nextH;
      hdr.setSize(width, height);
      bloomA.setSize(Math.max(1, Math.ceil(width / 4)), Math.max(1, Math.ceil(height / 4)));
      bloomB.setSize(bloomA.width, bloomA.height);
      brightMaterial.uniforms.uTexel.value.set(1 / width, 1 / height);
      compositeMaterial.uniforms.uTexel.value.set(1 / width, 1 / height);
    }

    function setQuality(name) {
      quality = Object.prototype.hasOwnProperty.call(settings, name) ? name : 'auto';
      // Surface shading and contact with the world survive every quality tier.
      if (renderer.shadowMap) renderer.shadowMap.enabled = true;
      if (compositeMaterial) {
        compositeMaterial.uniforms.uAoStrength.value = settings[quality].ao;
        compositeMaterial.uniforms.uBloomStrength.value = settings[quality].bloom;
      }
      resize();
    }

    function drawPass(target, material) {
      quad.material = material;
      renderer.setRenderTarget(target);
      renderer.render(postScene, postCamera);
      if (!api.enabled) throw new Error(api.reason || 'Post shader unavailable');
    }

    function direct(camera) {
      renderer.setRenderTarget(null);
      renderer.toneMapping = THREE.ACESFilmicToneMapping;
      renderer.toneMappingExposure = exposure;
      renderer.outputColorSpace = THREE.SRGBColorSpace;
      renderer.autoClear = true;
      renderer.render(scene, camera);
      api.usingDirect = true;
    }

    function render(camera, time) {
      if (disposed) return;
      const oldAutoClear = renderer.autoClear;
      if (!api.enabled || permanentFailure) {
        try { direct(camera); } finally { renderer.autoClear = oldAutoClear; }
        return;
      }
      try {
        resize();
        renderer.autoClear = true;
        renderer.toneMapping = THREE.NoToneMapping;
        renderer.setRenderTarget(hdr);
        renderer.render(scene, camera);
        if (!api.enabled) throw new Error(api.reason || 'World render failed');

        drawPass(bloomA, brightMaterial);
        blurMaterial.uniforms.tInput.value = bloomA.texture;
        blurMaterial.uniforms.uDirection.value.set(1 / bloomA.width, 0);
        drawPass(bloomB, blurMaterial);
        blurMaterial.uniforms.tInput.value = bloomB.texture;
        blurMaterial.uniforms.uDirection.value.set(0, 1 / bloomB.height);
        drawPass(bloomA, blurMaterial);

        compositeMaterial.uniforms.uInverseProjection.value.copy(camera.projectionMatrixInverse);
        compositeMaterial.uniforms.uProjectionScale.value = Math.abs(camera.projectionMatrix.elements[5]) * height * .5;
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = exposure;
        renderer.outputColorSpace = THREE.SRGBColorSpace;
        drawPass(null, compositeMaterial);
        api.usingDirect = false;
      } catch (error) {
        failPost(error);
        releasePost();
        direct(camera);
      } finally {
        renderer.setRenderTarget(null);
        renderer.toneMapping = THREE.ACESFilmicToneMapping;
        renderer.toneMappingExposure = exposure;
        renderer.autoClear = oldAutoClear;
      }
    }

    function releasePost() {
      for (const target of [hdr, bloomA, bloomB]) if (target) target.dispose();
      for (const material of [brightMaterial, blurMaterial, compositeMaterial]) if (material) material.dispose();
      if (geometry) geometry.dispose();
      hdr = bloomA = bloomB = null;
      brightMaterial = blurMaterial = compositeMaterial = null;
      geometry = quad = postScene = postCamera = null;
      width = height = 0;
      api.enabled = false;
    }

    function onContextLost() { failPost('Graphics context lost'); }

    function dispose() {
      if (disposed) return;
      disposed = true;
      releasePost();
      if (scene.environment === api.environment) {
        scene.environment = previousEnvironment;
        scene.environmentIntensity = previousEnvironmentIntensity;
      }
      if (environmentTarget) environmentTarget.dispose();
      if (environmentSource) environmentSource.dispose();
      environmentTarget = environmentSource = null;
      api.environment = null;
      if (renderer.debug && renderer.debug.onShaderError === shaderError) renderer.debug.onShaderError = previousShaderError;
      if (renderer.domElement) renderer.domElement.removeEventListener('webglcontextlost', onContextLost);
    }

    if (renderer.domElement) renderer.domElement.addEventListener('webglcontextlost', onContextLost);
    try { createEnvironment(); } catch (error) { recordError(error); }
    try { createPost(); } catch (error) { failPost(error); releasePost(); }
    return api;
  };
})();
