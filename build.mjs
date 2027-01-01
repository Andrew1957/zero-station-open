import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { gzipSync, gunzipSync } from 'node:zlib';
import { createHash } from 'node:crypto';

// One binary pack, without a separate base64 expansion for each resource.
// No npm install, CDN, remote texture, or build-time download is required.
const root = path.dirname(fileURLToPath(import.meta.url));
const read = (name) => fs.readFileSync(path.join(root, name));
const sha256 = (bytes) => createHash('sha256').update(bytes).digest('hex');
const { version: release } = JSON.parse(read('package.json'));
const optimization = JSON.parse(read('docs/asset-optimization.json'));
const runtime = optimization.runtime;
const chunks = [];
let offset = 0;
const add = (name, bytes, extra = {}) => {
  const entry = { name, offset, length: bytes.length, sha256: sha256(bytes), ...extra };
  chunks.push(bytes);
  offset += bytes.length;
  return entry;
};
const scriptNames = [
  'dist/assets/three.min.js',
  'src/vendor/gltf-loader.js',
  'src/vendor/skeleton-utils.js',
  'src/vendor/rgbe-loader.js',
  'src/vendor/qrcode.js',
  'src/relay.js',
  'src/materials.js',
  'src/architecture.js',
  'src/world.js',
  'src/npc.js',
  'src/combat.js',
  'src/operations.js',
  'src/navigation.js',
  'src/batch.js',
  'src/vehicles.js',
  'src/epilogue.js',
  'src/platform.js',
  'src/field.js',
  'src/soundscape.js',
  'src/mission.js',
  'src/terminal.js',
  'src/weapon.js',
  'src/graphics.js',
  'src/software-renderer.js',
  'src/cloud-link.js',
  'src/team-link.js',
  'src/team.js',
  'src/game.js',
];
const scripts = scriptNames.map((name) => add(name, read(name)));
const assets = [];
const config = { surfaces: {}, characters: {}, environment: {} };
function asset(key, spec) {
  if (!spec || !spec.path || !spec.mime) throw new Error('Missing optimized asset: ' + key);
  assets.push(
    add(spec.path, read(spec.path), {
      key,
      mime: spec.mime,
      ...(spec.codec === 'byte-shuffle'
        ? { codec: spec.codec, shuffle: spec.shuffle, decodedSha256: spec.decodedSha256 }
        : {}),
    })
  );
}
for (const [kind, surface] of Object.entries(runtime.surfaces)) {
  config.surfaces[kind] = {
    meters: surface.meters,
    auxCodec: surface.aux.codec,
    auxSize: surface.aux.tileSize,
    auxLayout: surface.aux.layout,
  };
  asset('surfaces.' + kind + '.map', surface.map);
  asset('surfaces.' + kind + '.aux', surface.aux);
}
for (const name of ['harbor', 'squall'])
  asset('audio.' + name, { path: 'assets/audio/' + name + '.mp3', mime: 'audio/mpeg' });
asset('characters.soldier', runtime.characters.soldier);
asset('environment.sky', runtime.environment.sky);
Object.assign(config.environment, {
  encoding: runtime.environment.sky.codec,
  width: runtime.environment.sky.width,
  height: runtime.environment.sky.height,
});
const manifest = { release, version: 4, format: 'ZSP4', config, scripts, assets };
const manifestBytes = Buffer.from(JSON.stringify(manifest));
const header = Buffer.alloc(8);
header.write('ZSP4');
header.writeUInt32LE(manifestBytes.length, 4);
const raw = Buffer.concat([header, manifestBytes, ...chunks]);
const gzip = gzipSync(raw, { level: 9 });
if (!gunzipSync(gzip).equals(raw)) throw new Error('Pack round-trip verification failed');
const packMarkup =
  '<script id="zero-payload" type="application/octet-stream" data-encoding="gzip-base64">' +
  gzip.toString('base64') +
  '</script>';
const license = read('src/vendor/PAKO-LICENSE.txt').toString().replaceAll('*/', '* /');
const qrLicense = read('src/vendor/QRCODE-LICENSE.txt').toString().replaceAll('*/', '* /');
const inflate =
  '/* Pako 1.0.11, MIT and Zlib licenses.\n' +
  license +
  '\n' +
  qrLicense +
  '\n*/\n' +
  read('src/vendor/pako-inflate.min.js');
const bootstrap = read('src/bootstrap.js').toString();
const music = read('assets/audio/tide.mp3');
// Optional shortcut for the offline/LAN build. A hosted game always uses
// the origin it was loaded from, even when this setting is absent.
function lobbyURL(raw) {
  if (!raw) return '';
  const url = new URL(raw);
  if (
    url.protocol !== 'https:' ||
    url.username ||
    url.password ||
    url.pathname !== '/' ||
    url.search ||
    url.hash ||
    !/^https:\/\/[a-z0-9.-]+(:[0-9]+)?\/$/.test(url.href)
  )
    throw Error(
      'STATION_PUBLIC_URL must be an HTTPS origin without credentials, path, query or fragment'
    );
  return url.href;
}
let html = read('src/index.html')
  .toString()
  .replace('__STATION_LOBBY__', lobbyURL(process.env.STATION_PUBLIC_URL))
  .replace('__SCORE__', () => music.toString('base64'));
html = html.replace(
  '/*__STYLES__*/',
  () => read('src/style.css').toString() + '\n' + read('src/team.css')
);
html = html.replace(
  '<!--__PACK__-->',
  () =>
    packMarkup +
    '\n<script id="zero-inflate">' +
    inflate +
    '</script>\n<script id="zero-bootstrap">' +
    bootstrap +
    '</script>'
);
if (/\/\*__[A-Z]+__\*\/|<!--__PACK__-->|__SCORE__/.test(html))
  throw new Error('Unresolved build placeholder');
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
// Online and offline share identical bytes; offline UI is resolved at runtime.
for (const name of ['index.html', 'zero-station-offline.html'])
  fs.writeFileSync(path.join(root, 'dist', name), html);
for (const name of ['station.webmanifest', 'station-180.png', 'station-192.png', 'station-512.png'])
  fs.writeFileSync(path.join(root, 'dist', name), read('src/webapp/' + name));
fs.writeFileSync(
  path.join(root, 'dist', 'station-sw.js'),
  read('src/webapp/station-sw.js')
    .toString()
    .replace('__HTML_SHA__', sha256(Buffer.from(html)))
);
const report = {
  release,
  musicSha256: sha256(music),
  version: 4,
  format: 'ZSP4',
  selfContained: true,
  externalRuntimeRequests: 0,
  networkScope:
    'Offline single player requires no network. Hosted mode can cache static app files. Co-op connects to the chosen room server.',
  payloadElementId: 'zero-payload',
  encoding: 'gzip-base64',
  headerBytes: 8,
  offsetBase: 'immediately after the UTF-8 JSON manifest',
  manifestBytes: manifestBytes.length,
  uncompressedPackBytes: raw.length,
  gzipBytes: gzip.length,
  htmlBytes: Buffer.byteLength(html),
  htmlSha256: sha256(Buffer.from(html)),
  baselineV3HtmlBytes: 14311561,
  reductionPercent: Number(((1 - Buffer.byteLength(html) / 14311561) * 100).toFixed(2)),
  config,
  scripts,
  assets,
};
fs.writeFileSync(path.join(root, 'docs/build-manifest.json'), JSON.stringify(report, null, 2) + '\n');
console.log(
  JSON.stringify({
    htmlBytes: report.htmlBytes,
    gzipBytes: gzip.length,
    reductionPercent: report.reductionPercent,
    selfContained: true,
  })
);
