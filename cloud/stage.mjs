// Project-neutral Cloudflare assets. The caller supplies a separate build directory.
// No project identity, QA files or device products belong in the public tree.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
const root = fileURLToPath(new URL('../', import.meta.url));
const dist = path.join(root, 'dist');
const target = process.argv[2] && path.resolve(process.argv[2]);
if (!target || target === root || target === dist)
  throw Error('Provide a separate static assets directory');
fs.mkdirSync(target, { recursive: true });
const read = (name) => fs.readFileSync(path.join(dist, name), 'utf8');
const write = (name, data) => fs.writeFileSync(path.join(target, name), data);
const game = read('index.html')
  .replace('<main id="app">', '<main id="app" data-network="cloud">')
  .replace(
    'name="apple-mobile-web-app-title" content="零号哨站"',
    'name="apple-mobile-web-app-title" content="零号哨站·联机"'
  );
if (!game.includes('data-network="cloud"')) throw Error('Missing game entry');
const hash = createHash('sha256').update(game).digest('hex');
write('index.html', game);
for (const x of [180, 192, 512]) {
  const name = 'station-' + x + '.png';
  fs.copyFileSync(path.join(dist, name), path.join(target, name));
}
write(
  'station.webmanifest',
  JSON.stringify(
    { ...JSON.parse(read('station.webmanifest')), name: '零号哨站·联机', short_name: '零号哨站·联机' },
    null,
    2
  ) + '\n'
);
write(
  'station-sw.js',
  read('station-sw.js').replace(/zero-station-[a-f0-9]{64}/, 'zero-station-' + hash)
);
write('robots.txt', 'User-agent: *\nDisallow: /\n');
console.log('Staged online game, sha256 ' + hash);
