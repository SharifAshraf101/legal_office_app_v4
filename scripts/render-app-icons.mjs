// Regenerates the system's icon PNGs from the master drawing.
// Source of truth: public/icons/app-icon-master.png (four petals over the
// scales, on white, square). To change the icon, replace that file and run:
//   node scripts/render-app-icons.mjs
// To take a new master out of a picture, pass it with the square to keep:
//   node scripts/render-app-icons.mjs <picture> <left> <top> <side>
import sharp from 'sharp';
import path from 'node:path';

const ICONS = path.join(process.cwd(), 'public', 'icons');
const MASTER = path.join(ICONS, 'app-icon-master.png');

const [picture, left, top, side] = process.argv.slice(2);
if (picture) {
  const pad = Math.round(Number(side) * 0.09);
  await sharp(picture)
    .extract({ left: Number(left), top: Number(top), width: Number(side), height: Number(side) })
    .flatten({ background: '#ffffff' })
    // a white margin, so the drawing stays inside the circle Android cuts launcher icons to
    .extend({ top: pad, bottom: pad, left: pad, right: pad, background: '#ffffff' })
    .resize(1024, 1024)
    .png({ compressionLevel: 9 })
    .toFile(MASTER);
}

const render = (size, out) =>
  sharp(MASTER).resize(size, size).png({ compressionLevel: 9 }).toFile(path.join(ICONS, out));

await Promise.all([
  render(512, 'app-icon-512.png'),
  render(192, 'app-icon-192.png'),
  render(180, 'apple-touch-icon.png'),
  render(32, 'favicon-32.png'),
  render(16, 'favicon-16.png'),
]);

console.log('rendered:', ['app-icon-512', 'app-icon-192', 'apple-touch-icon', 'favicon-32', 'favicon-16'].join(', '));
