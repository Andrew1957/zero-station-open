// Draw the same original Z / coastal signal insignia used in the game menu.
const { createCanvas } = require('@napi-rs/canvas');
const fs = require('node:fs');
const path = require('node:path');
const canvas = createCanvas(1024, 1024);
const c = canvas.getContext('2d');
const sea = c.createLinearGradient(924, 45, 100, 1024);
sea.addColorStop(0, '#245159');
sea.addColorStop(0.62, '#10272d');
sea.addColorStop(1, '#07161e');
c.fillStyle = sea;
c.fillRect(0, 0, 1024, 1024);
c.translate(512, 512);
const arc = (r, a, b, color, width) => {
  c.beginPath();
  c.arc(0, 0, r, a, b);
  c.strokeStyle = color;
  c.lineWidth = width;
  c.stroke();
};
for (let i = 0; i < 9; i++) arc(352 + i * 43, 0, 2 * Math.PI, '#86c6b01f', 2);
for (let i = 0; i < 60; i++) {
  c.rotate(Math.PI / 30);
  c.fillStyle = i % 5 === 4 ? '#a2dcc2' : '#7de0d04d';
  c.fillRect(-3, 387, 6, i % 5 === 4 ? 29 : 9);
}
for (let i = 0; i < 4; i++) {
  arc(351, 0.18, Math.PI / 2 - 0.18, '#7de0d0', 10);
  c.rotate(Math.PI / 2);
}
function shape(points, color) {
  c.beginPath();
  for (const [x, y] of points) c.lineTo(x, y);
  c.closePath();
  c.fillStyle = color;
  c.fill();
}
shape(
  [
    [-219, -219],
    [228, -219],
    [228, -147],
    [-66, 112],
    [227, 112],
    [227, 217],
    [-228, 217],
    [-228, 145],
    [64, -114],
    [-219, -114],
  ],
  '#d2f59b'
);
shape(
  [
    [-35, -320],
    [0, -373],
    [35, -320],
  ],
  '#ffa874'
);
c.fillStyle = '#ffa874';
c.fillRect(125, -35, 71, 70);
fs.writeFileSync(
  path.join(__dirname, '../ios/ZeroStation/Assets.xcassets/AppIcon.appiconset/Station.png'),
  canvas.toBuffer('image/png')
);
for (const size of [180, 192, 512]) {
  const icon = createCanvas(size, size);
  const ctx = icon.getContext('2d');
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(canvas, 0, 0, size, size);
  fs.writeFileSync(
    path.join(__dirname, '../src/webapp/station-' + size + '.png'),
    icon.toBuffer('image/png')
  );
}
