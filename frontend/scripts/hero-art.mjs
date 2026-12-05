// Chụp lớp nền tĩnh của hero (phố, dải thành phố, cụm công trình, trang trí Noel) từ SVG sang WebP 1x + 2x.
// Lý do (2026-12-05): Firefox raster lại SVG hàng nghìn hình bằng CPU mỗi khi lớp hiện ra/đổi opacity ⇒ màn chuyển
// ngày/đêm 4–6 fps. Ảnh vẽ sẵn thì trình duyệt chỉ việc ghép texture.
//
// Chạy tay khi sửa street.ts / skyline.ts / landmarks.ts (không chạy trong build):
//   cd frontend && node scripts/hero-art.mjs
// Cần: Google Chrome (biến CHROME, mặc định google-chrome-stable) + ImageMagick 7 có WebP (`magick`).
// Ra: src/landing/hero/art/<tên>@1x.webp, <tên>@2x.webp (hero.css tham chiếu bằng image-set()).
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { build } from 'esbuild';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const HERO = path.join(ROOT, 'src/landing/hero');
const OUT = path.join(HERO, 'art');
const CHROME = process.env.CHROME || 'google-chrome-stable';
const QUALITY = 82;

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'hero-art-'));
const entry = path.join(tmp, 'entry.ts');
fs.writeFileSync(entry, `export * from ${JSON.stringify(path.join(HERO, 'street'))};\nexport * from ${JSON.stringify(path.join(HERO, 'skyline'))};\n`);
await build({ entryPoints: [entry], bundle: true, format: 'esm', outfile: path.join(tmp, 'art.mjs'), logLevel: 'warning' });
const m = await import(pathToFileURL(path.join(tmp, 'art.mjs')).href);

const st = m.buildStreet();
const [SW, SH] = [m.STREET_W, m.STREET_H];
const LAYERS = [
  { name: 'city-day', w: m.SKY_TILE_W, h: m.SKY_H, svg: m.cityTile(false) },
  { name: 'city-night', w: m.SKY_TILE_W, h: m.SKY_H, svg: m.cityTile(true) },
  { name: 'cluster-day', w: m.CLUSTER_W, h: m.SKY_H, svg: m.landmarkCluster(false) },
  { name: 'cluster-night', w: m.CLUSTER_W, h: m.SKY_H, svg: m.landmarkCluster(true) },
  { name: 'cluster-xmas', w: m.CLUSTER_W, h: m.SKY_H, svg: m.clusterXmas() },
  { name: 'street-day', w: SW, h: SH, svg: st.day },
  { name: 'street-night', w: SW, h: SH, svg: st.night + st.win + st.glow },
  { name: 'street-xmas', w: SW, h: SH, svg: st.xmas },
  { name: 'xmas-lights-a', w: SW, h: SH, svg: st.lights[0] },
  { name: 'xmas-lights-b', w: SW, h: SH, svg: st.lights[1] },
];

// Chữ biển hiệu/băng rôn: Be Vietnam Pro 800 của chính dự án (@fontsource), không để Chrome lấy font hệ thống
const fontDir = path.join(ROOT, 'node_modules/@fontsource/be-vietnam-pro');
const fontCss = fs
  .readFileSync(path.join(fontDir, '800.css'), 'utf8')
  .replace(/url\(\.\/files\//g, `url(${pathToFileURL(path.join(fontDir, 'files')).href}/`);

fs.mkdirSync(OUT, { recursive: true });
const report = [];
for (const L of LAYERS) {
  const html = path.join(tmp, `${L.name}.html`);
  fs.writeFileSync(
    html,
    `<!doctype html><meta charset="utf-8"><style>${fontCss}html,body{margin:0;background:transparent;overflow:hidden}svg{display:block}</style>` +
      `<svg xmlns="http://www.w3.org/2000/svg" width="${L.w}" height="${L.h}" viewBox="0 0 ${L.w} ${L.h}">${L.svg}</svg>`,
  );
  for (const scale of [1, 2]) {
    const png = path.join(tmp, `${L.name}@${scale}x.png`);
    execFileSync(CHROME, [
      '--headless=new',
      '--disable-gpu',
      '--hide-scrollbars',
      '--no-first-run',
      `--user-data-dir=${path.join(tmp, 'profile')}`,
      '--default-background-color=00000000',
      `--force-device-scale-factor=${scale}`,
      `--window-size=${L.w},${L.h}`,
      '--virtual-time-budget=3000',
      `--screenshot=${png}`,
      pathToFileURL(html).href,
    ], { stdio: 'ignore' });
    const webp = path.join(OUT, `${L.name}@${scale}x.webp`);
    execFileSync('magick', [png, '-quality', String(QUALITY), '-define', 'webp:method=6', '-define', 'webp:alpha-quality=90', webp]);
    report.push(`${path.basename(webp).padEnd(26)} ${(fs.statSync(webp).size / 1024).toFixed(0).padStart(4)} KB`);
  }
}
fs.rmSync(tmp, { recursive: true, force: true });
console.log(report.join('\n'));
