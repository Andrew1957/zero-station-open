/* ZERO STATION · Offline loader for the ZSP4 container. */
(function () {
  'use strict';
  const payload = document.getElementById('zero-payload');
  const objectURLs = [];
  const decoder = new TextDecoder();
  const update = (text) => {
    const el = document.getElementById('loadStatus');
    if (el) el.textContent = text;
  };
  const report = (window.ZERO_BOOT_REPORT = {
    version: 4,
    state: 'loading',
    errors: [],
    externalRequests: 0,
  });
  async function inflate(bytes) {
    if (typeof DecompressionStream === 'function') {
      try {
        const stream = new Blob([bytes]).stream().pipeThrough(new DecompressionStream('gzip'));
        const result = new Uint8Array(await new Response(stream).arrayBuffer());
        report.decoder = 'native';
        return result;
      } catch (error) {
        report.nativeFallback = String(error.message || error);
      }
    }
    if (!window.pako) throw new Error('本地解压组件不可用');
    report.decoder = 'javascript';
    return window.pako.ungzip(bytes);
  }
  window.ZERO_ASSETS_READY = (async () => {
    const started = performance.now();
    if (!payload) throw new Error('游戏数据包缺失');
    update('正在准备海岸场景');
    const binary = atob(payload.textContent.trim());
    const compressed = new Uint8Array(binary.length);
    for (let i = 0; i < binary.length; i++) compressed[i] = binary.charCodeAt(i);
    report.compressedBytes = compressed.length;
    const bytes = await inflate(compressed);
    if (bytes.length < 8 || decoder.decode(bytes.subarray(0, 4)) !== 'ZSP4')
      throw new Error('游戏数据包格式异常');
    const manifestLength = new DataView(bytes.buffer, bytes.byteOffset, bytes.byteLength).getUint32(4, true);
    const dataStart = 8 + manifestLength;
    if (manifestLength > 1048576 || dataStart > bytes.length) throw new Error('游戏数据包不完整');
    const manifest = JSON.parse(decoder.decode(bytes.subarray(8, dataStart)));
    if (manifest.version !== 4 || !Array.isArray(manifest.assets) || !Array.isArray(manifest.scripts))
      throw new Error('游戏版本数据异常');
    function slice(entry) {
      if (
        !Number.isSafeInteger(entry.offset) ||
        !Number.isSafeInteger(entry.length) ||
        entry.offset < 0 ||
        entry.length < 0 ||
        dataStart + entry.offset + entry.length > bytes.length
      )
        throw new Error('资源数据不完整: ' + entry.name);
      return bytes.subarray(dataStart + entry.offset, dataStart + entry.offset + entry.length);
    }
    const assets = manifest.config;
    for (const entry of manifest.assets) {
      const parts = entry.key.split('.');
      if (
        parts.some(
          (part) => !/^[a-zA-Z0-9_]+$/.test(part) || ['__proto__', 'prototype', 'constructor'].includes(part)
        )
      )
        throw new Error('资源名称异常');
      let object = assets;
      for (const part of parts.slice(0, -1)) object = object[part] || (object[part] = {});
      let content = slice(entry);
      if (entry.codec === 'byte-shuffle') {
        const { byteOffset, byteLength, width } = entry.shuffle || {};
        if (
          ![byteOffset, byteLength, width].every(Number.isSafeInteger) ||
          byteOffset < 0 ||
          byteLength < 0 ||
          width !== 4 ||
          byteLength % width ||
          byteOffset + byteLength > content.length
        )
          throw new Error('角色数据不完整');
        const restored = content.slice(),
          count = byteLength / width;
        for (let c = 0; c < width; c++)
          for (let i = 0; i < count; i++)
            restored[byteOffset + i * width + c] = content[byteOffset + c * count + i];
        content = restored;
      }
      if (entry.key === 'environment.sky') object[parts[parts.length - 1]] = content.slice().buffer;
      else {
        const url = URL.createObjectURL(new Blob([content], { type: entry.mime }));
        objectURLs.push(url);
        object[parts[parts.length - 1]] = url;
      }
    }
    window.ZERO_ASSETS = assets;
    report.release = manifest.release;
    window.ZERO_BUILD_INFO = {
      release: manifest.release,
      version: 4,
      format: manifest.format,
      assetCount: manifest.assets.length,
    };
    update('正在准备角色与实景材质');
    const script = document.createElement('script');
    script.id = 'zero-runtime';
    script.textContent = manifest.scripts.map((entry) => decoder.decode(slice(entry)) + '\n;').join('\n');
    document.body.append(script);
    script.textContent = '';
    payload.textContent = '';
    report.readyMs = Math.round(performance.now() - started);
    report.state = 'ready';
    const download = document.getElementById('download');
    if (download && location.protocol === 'file:') download.hidden = true;
    return assets;
  })().catch((error) => {
    report.state = 'failed';
    report.errors.push(String(error.message || error));
    document.getElementById('loading')?.classList.add('hidden');
    document.getElementById('fatal')?.classList.remove('hidden');
    const message = document.getElementById('fatalMessage');
    if (message)
      message.textContent =
        '游戏文件未能完整打开，请重新下载后用 Safari、Chrome 或 Edge 打开。' +
        (error.message ? '（' + error.message + '）' : '');
    console.error(error);
    return null;
  });
  window.addEventListener('pagehide', (event) => {
    if (!event.persisted) {
      for (const url of objectURLs) URL.revokeObjectURL(url);
      objectURLs.length = 0;
    }
  });
})();
