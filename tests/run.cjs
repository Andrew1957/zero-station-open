/* Runs substantive release regressions and records the exact verified HTML. */
'use strict';
const fs = require('node:fs');
const path = require('node:path');
const crypto = require('node:crypto');
const { spawnSync } = require('node:child_process');
const root = path.resolve(__dirname, '..');
const filename = path.join(root, 'dist/zero-station-offline.html');
const bytes = fs.readFileSync(filename);
const results = [];
for (const file of [
  'bootstrap.cjs',
  'webapp.cjs',
  'resource-integrity.cjs',
  'npc-combat.cjs',
  'rooms.cjs',
  'cloud-api.cjs',
  'cloud-party.cjs',
  'cloud-play.cjs',
  'squad.cjs',
  'mobile-input.cjs',
  'integration.cjs',
  'campaign.cjs',
  'campaign.cjs --normal',
  'expeditions.cjs',
  'boundaries.cjs',
  'progress.cjs',
  'compatibility.cjs',
]) {
  const [script, ...args] = file.split(' ');
  const started = Date.now();
  const result = spawnSync(process.execPath, [path.join(__dirname, script), ...args], {
    cwd: root,
    encoding: 'utf8',
    timeout: 480000,
  });
  if (result.status !== 0) {
    process.stderr.write(result.stderr || result.stdout || String(result.error));
    process.stderr.write('\nFAILED: ' + file + '\n');
    process.exit(1);
  }
  const parsed = JSON.parse(result.stdout);
  if (parsed.passed !== true) throw new Error(file + ' did not report success');
  results.push({ file, durationSeconds: Math.round((Date.now() - started) / 100) / 10, ...parsed });
  console.log('PASS ' + file + ' (' + results.at(-1).durationSeconds + ' s)');
}
const record = {
  formatVersion: 1,
  release: 'Build 07',
  passed: true,
  artifact: 'dist/zero-station-offline.html',
  bytes: bytes.length,
  sha256: crypto.createHash('sha256').update(bytes).digest('hex'),
  environment: { node: process.version, canvas: require('@napi-rs/canvas/package.json').version },
  scope:
    'Actual packed scripts/assets run in Node VM with native image decoding and real gameplay. WebGL calls are mocked. The compatibility case executes the Canvas2D software renderer.',
  limitations: [
    'Does not compile GPU shaders or measure browser frame rate.',
    'Bootstrap decoding is executed in a DOM fixture with real native/pako decompressors. Actual browser rendering requires separate verification.',
    'Pixel preservation checks apply to model geometry/animation and decoded HDR. Color textures are lossy; normal/roughness textures are resampled to 512 and compressed.',
  ],
  results,
};
fs.writeFileSync(path.join(root, 'docs/verification.json'), JSON.stringify(record, null, 2) + '\n');
console.log('All release regressions passed. Saved docs/verification.json.');
