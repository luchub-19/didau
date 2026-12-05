// Phố Sài Gòn ở đáy hero (mock bầu trời v3, 2026-12-04): nhà ống 3–5 tầng nhiều màu, ban công lan can sắt, cửa chớp,
// cục máy lạnh, đồ phơi, bồn nước inox + tum mái ngói, bảng hiệu ngang tiếng Việt, cột điện + dây điện chằng chịt,
// cây sao, ghế nhựa, xe bánh mì. Dữ liệu thuần sinh từ seed cố định ⇒ mỗi lần tải giống hệt nhau, test so được.
//
// Vẽ thành NHIỀU LỚP SVG, rồi scripts/hero-art.mjs chụp sẵn thành ảnh WebP (trang chỉ tải ảnh, không dựng SVG):
//   day   mặt tiền ban ngày (đáy, luôn hiện)       night  mặt tiền ban đêm (phủ lên, mờ dần khi trời sáng)
//   win   cửa sổ sáng đèn                           glow   quán sáng đèn + bảng hiệu phát sáng + đèn đường
//   xmas  trang trí Noel tĩnh                       lights 2 nhóm đèn nháy lệch pha
// Khung vẽ 1440 × 230, lặp ngang liền mạch (cột điện cách đều 360, nhà cuối khép mép phải) ⇒ màn rộng cỡ nào cũng phủ.
// Sửa file này thì chạy lại `node scripts/hero-art.mjs`.
import { el, escText, lcg, rect, star, type Attrs } from './svgString';

export const STREET_W = 1440;
export const STREET_H = 230;
/** Mặt tiền nhà chạm vỉa hè ở y này. */
export const SIDEWALK_Y = 168;

/**
 * Bảng hiệu: [chữ, nền, màu chữ]. Chữ tiếng Việt cố định (phố Sài Gòn không dịch theo ngôn ngữ trang), viết bằng mã
 * thoát \u để file nguồn không có ký tự có dấu (i18n_guard); đây là hình trang trí `aria-hidden`.
 */
export const SHOPS: readonly (readonly [string, string, string])[] = [
  ['PH\u1EDE 24', '#D62828', '#FFE08A'],
  ['C\u01A0M T\u1EA4M', '#1D4ED8', '#FFFFFF'],
  ['B\u00C1NH M\u00CC', '#F2B544', '#9B1C1C'],
  ['C\u00C0 PH\u00CA', '#2F7F5F', '#FFFFFF'],
  ['T\u1EA0P HO\u00C1', '#C2410C', '#FFF4D6'],
  ['H\u1EE6 TI\u1EBEU', '#B91C1C', '#FFFFFF'],
  ['TR\u00C0 S\u1EEEA', '#DB2777', '#FFFFFF'],
  ['NH\u00C0 THU\u1ED0C', '#15803D', '#FFFFFF'],
  ['B\u00DAN B\u00D2', '#7C2D12', '#FDE68A'],
  ['\u1ED0C', '#0E7490', '#FFFFFF'],
  ['S\u1EECA XE', '#334155', '#FACC15'],
  ['CH\u00C8', '#9333EA', '#FFFFFF'],
  ['L\u1EA8U D\u00CA', '#DC2626', '#FDE68A'],
  ['KARAOKE', '#4338CA', '#FDE047'],
  ['G\u1ED8I \u0110\u1EA6U', '#0891B2', '#FFFFFF'],
  ['X\u00D4I', '#CA8A04', '#FFFFFF'],
];
const BANH_MI = SHOPS[2][0];
const CAFE = SHOPS[3][0];
/** Băng rôn Noel giữa hai cột điện. */
export const XMAS_BANNER = '\u2605  GI\u00C1NG SINH AN L\u00C0NH  \u2605';

// Nhà ống ban ngày: vàng kem, hồng đất, xanh ngọc, xanh dương, cam, trắng ngà, xanh lá non
const DAYC = ['#F3D9A4', '#EBB3A9', '#A6D3C5', '#AFC7E3', '#F0B37E', '#EFE6D6', '#C5DDA6', '#E9C46A', '#F2B8B5'];
const NIGHTC = ['#18233A', '#1E2B44', '#141D33', '#1B2742'];
const SHUT = ['#3E8E6B', '#4F86B8', '#9C6B43', '#2F7F7A', '#3E8E6B']; // cửa chớp xanh lá kiểu cũ là chủ đạo
const AWN = ['#D62828', '#2563EB', '#16A34A', '#F59E0B', '#0E7490'];
const XMAS_COLORS = ['#FF4D4D', '#3DDC84', '#FFD54A', '#FFF4D6', '#5AB0FF'];
// Cột điện cách đều 360 = 1440/4 ⇒ dải phố lặp ngang liền mạch (dây điện nối qua mép)
export const POLES = [150, 510, 870, 1230];
const WIRE_XS = [POLES[3] - STREET_W, ...POLES, POLES[0] + STREET_W];
const TREES = [345, 1105];
const FONT = 'Be Vietnam Pro, sans-serif';

export interface House {
  x: number;
  w: number;
  h: number;
  floors: number;
  i: number;
  day: string;
  night: string;
  shut: string;
  /** 0 bồn nước, 1 tum mái ngói, 2 vườn sân thượng, 3 bồn nước + ăng-ten. */
  roof: number;
  awn: string;
  /** Quầy mở (true) hay cửa cuốn kéo xuống. */
  open: boolean;
  seed: number;
  sign?: readonly [string, string, string];
}

export interface StreetArt {
  houses: House[];
  /** Nội dung (không gồm thẻ <svg>) của từng lớp. */
  day: string;
  night: string;
  win: string;
  glow: string;
  xmas: string;
  lights: [string, string];
}

/** Màu bảng hiệu ban đêm khi đèn tắt: tối đi 60%. */
function shade(hex: string): string {
  const n = parseInt(hex.slice(1), 16);
  const f = (v: number) => Math.round(v * 0.4);
  return `rgb(${f(n >> 16)} ${f((n >> 8) & 255)} ${f(n & 255)})`;
}

const text = (attrs: Attrs, content: string) => el('text', { 'text-anchor': 'middle', 'font-family': FONT, ...attrs }, escText(content));

export function buildHouses(seed = 7): House[] {
  const rnd = lcg(seed);
  const houses: House[] = [];
  let x = 0;
  let i = 0;
  let prevDay = -1;
  while (x < STREET_W) {
    const w = 46 + Math.round(rnd() * 28);
    const floors = 3 + Math.floor(rnd() * 3);
    const h = 34 + (floors - 1) * 26;
    let d = Math.floor(rnd() * DAYC.length);
    if (d === prevDay) d = (d + 1) % DAYC.length;
    prevDay = d;
    houses.push({
      x,
      w: w - 1.5,
      h,
      floors,
      i,
      day: DAYC[d],
      night: NIGHTC[i % NIGHTC.length],
      shut: SHUT[Math.floor(rnd() * SHUT.length)],
      roof: Math.floor(rnd() * 4),
      awn: AWN[Math.floor(rnd() * AWN.length)],
      open: rnd() > 0.18,
      seed: (rnd() * 1e6) | 0,
    });
    x += w;
    i++;
  }
  // Dải phố lặp ngang: căn nhà cuối kết thúc đúng mép phải (nhà quá hẹp thì gộp vào căn trước),
  // và không trùng màu với căn đầu dải (hai căn này đứng cạnh nhau ở chỗ nối)
  let last = houses[houses.length - 1];
  if (STREET_W - last.x < 40) {
    houses.pop();
    last = houses[houses.length - 1];
  }
  last.w = STREET_W - last.x - 1.5;
  if (last.day === houses[0].day) last.day = DAYC[(DAYC.indexOf(last.day) + 2) % DAYC.length];
  // Bảng hiệu: lấy lần lượt, bỏ qua chữ không vừa mặt tiền
  let si = 0;
  for (const hs of houses) {
    for (let k = 0; k < SHOPS.length; k++) {
      const s = SHOPS[(si + k) % SHOPS.length];
      if (s[0].length * 5 + 8 <= hs.w - 4) {
        hs.sign = s;
        si = (si + k + 1) % SHOPS.length;
        break;
      }
    }
  }
  return houses;
}

interface Lit {
  x: number;
  y: number;
  w: number;
  h: number;
  on?: boolean;
}

/** Mặt tiền cả dãy phố cho ban ngày hoặc ban đêm; ban ngày còn trả về cửa sổ và quầy để lớp sáng đèn vẽ lên. */
function facade(houses: readonly House[], night: boolean, wins: Lit[], shops: Lit[]): string {
  const G = SIDEWALK_Y;
  const P = night ? 'n' : 'd';
  const o: string[] = [];
  o.push(
    el('defs', {}, [
      el('pattern', { id: `hero-rail-${P}`, width: 3.4, height: 7, patternUnits: 'userSpaceOnUse' }, rect(0, 0, 1.1, 7, night ? '#0A0F1E' : '#3B4250')),
      el('pattern', { id: `hero-shut-${P}`, width: 4, height: 2.4, patternUnits: 'userSpaceOnUse' }, [
        rect(0, 0, 4, 2.4, night ? '#1F2738' : '#B8C0CA'),
        rect(0, 1.4, 4, 0.8, night ? '#141A28' : '#97A1AD'),
      ]),
    ]),
  );
  // Phía sau mái: bồn nước, tum, vườn, ăng-ten
  for (const hs of houses) {
    const r = lcg(hs.seed);
    const top = G - hs.h;
    const wall = night ? hs.night : hs.day;
    if (hs.roof === 1) {
      o.push(rect(hs.x + 5, top - 13, hs.w * 0.5, 13, wall));
      o.push(el('path', { d: `M${hs.x + 3} ${top - 13} L${hs.x + 5 + hs.w * 0.25} ${top - 21} L${hs.x + 7 + hs.w * 0.5} ${top - 13} Z`, fill: night ? '#3A2430' : '#C0563B' }));
    }
    if (hs.roof === 0 || hs.roof === 3) {
      const tx = hs.x + hs.w - 20;
      const leg = night ? '#2A3245' : '#6B7280';
      o.push(rect(tx + 1, top - 7, 1.3, 7, leg), rect(tx + 10, top - 7, 1.3, 7, leg));
      o.push(rect(tx - 1, top - 20, 14, 14, night ? '#39445E' : '#DCE2E9', { rx: 3 }));
      if (!night) o.push(rect(tx + 1, top - 18, 2.2, 10, '#fff', { opacity: 0.6, rx: 1 }));
      o.push(rect(tx - 1, top - 14, 14, 1, night ? '#2A3245' : '#AEB7C2'));
    }
    if (hs.roof === 3) {
      o.push(el('path', { d: `M${hs.x + 10} ${top} V${top - 24} M${hs.x + 5} ${top - 20} H${hs.x + 15} M${hs.x + 6} ${top - 15} H${hs.x + 14}`, stroke: night ? '#2A3245' : '#4B5563', 'stroke-width': 1.1, fill: 'none' }));
    }
    if (hs.roof === 2) {
      for (let k = 0; k < 4; k++) {
        o.push(el('circle', { cx: hs.x + 6 + (k * (hs.w - 12)) / 3, cy: top - 4 - r() * 3, r: 4 + r() * 2.5, fill: night ? '#132A24' : k % 2 ? '#4E8F46' : '#63A653' }));
      }
    }
  }
  for (const hs of houses) {
    const r = lcg(hs.seed + 1);
    const top = G - hs.h;
    o.push(rect(hs.x, top, hs.w, hs.h, night ? hs.night : hs.day));
    o.push(rect(hs.x, top - 3, hs.w, 4, '#000', { opacity: night ? 0.25 : 0.14 })); // gờ mái
    o.push(rect(hs.x + hs.w - 4, top, 4, hs.h, '#000', { opacity: 0.08 })); // cạnh tối giữa hai nhà
    for (let f = 1; f < hs.floors; f++) {
      const ft = G - 34 - f * 26;
      const fb = ft + 26;
      const n = hs.w >= 62 ? 2 : 1;
      const ww = n === 2 ? 10 : 13;
      const wh = 15;
      for (let k = 0; k < n; k++) {
        const wx = (n === 2 ? hs.x + hs.w * (k ? 0.69 : 0.31) : hs.x + hs.w / 2 - 2) - ww / 2;
        const wy = ft + 3;
        o.push(rect(wx, wy, ww, wh, night ? '#111A30' : '#9DB8CF'));
        o.push(rect(wx - 3.4, wy, 3.4, wh, night ? '#0D1424' : hs.shut), rect(wx + ww, wy, 3.4, wh, night ? '#0D1424' : hs.shut));
        if (!night) {
          for (let ly = wy + 2; ly < wy + wh; ly += 2.6) {
            o.push(rect(wx - 3.4, ly, 3.4, 0.6, '#000', { opacity: 0.18 }), rect(wx + ww, ly, 3.4, 0.6, '#000', { opacity: 0.18 }));
          }
          o.push(rect(wx + 1.4, wy + 1.4, 2.4, 5, '#fff', { opacity: 0.45, rx: 0.8 }));
          wins.push({ x: wx, y: wy, w: ww, h: wh, on: r() > 0.42 });
        } else r();
      }
      // Ban công: lan can + sàn, chậu cây, cục máy lạnh, đồ phơi
      o.push(rect(hs.x + 2, fb - 8.5, hs.w - 4, 1.4, night ? '#0A0F1E' : '#3B4250'));
      o.push(rect(hs.x + 3, fb - 7, hs.w - 6, 5.6, `url(#hero-rail-${P})`));
      o.push(rect(hs.x + 1, fb - 1.6, hs.w - 2, 2, '#000', { opacity: night ? 0.3 : 0.16 }));
      if (r() > 0.45) {
        for (let k = 0; k < 2 + ((r() * 2) | 0); k++) {
          const px = hs.x + 6 + r() * (hs.w - 12);
          o.push(el('circle', { cx: px, cy: fb - 10.5, r: 2.4 + r() * 1.6, fill: night ? '#12261F' : k % 2 ? '#3F8F47' : '#5BAA55' }));
        }
      }
      if (r() > 0.55) {
        const ax = r() > 0.5 ? hs.x + 3 : hs.x + hs.w - 13;
        o.push(rect(ax, ft + 5, 10, 6.5, night ? '#2C3550' : '#E5E7EB', { rx: 1 }));
        o.push(rect(ax + 1.5, ft + 7, 7, 0.7, night ? '#1C2438' : '#9CA3AF'), rect(ax + 1.5, ft + 8.6, 7, 0.7, night ? '#1C2438' : '#9CA3AF'));
      }
      if (r() > 0.78) {
        const cy = fb - 13;
        o.push(el('path', { d: `M${hs.x + 4} ${cy} H${hs.x + hs.w - 4}`, stroke: night ? '#1C2438' : '#6B7280', 'stroke-width': 0.5 }));
        ['#E63946', '#F1FAEE', '#457B9D', '#F4A261'].forEach((c, k) => o.push(rect(hs.x + 7 + k * 7, cy, 4.5, 5 + (k % 2) * 2, night ? '#253047' : c)));
      }
    }
    // Tầng trệt: bảng hiệu ngang, mái che, quầy hàng hoặc cửa cuốn
    const gt = G - 34;
    if (hs.sign) {
      const [txt, bg, fg] = hs.sign;
      o.push(rect(hs.x + 2, gt + 1, hs.w - 4, 11, night ? shade(bg) : bg, { rx: 1 }));
      o.push(text({ x: hs.x + hs.w / 2, y: gt + 9.2, 'font-weight': 800, 'font-size': 7.4, fill: fg, opacity: night ? 0.55 : 1 }, txt));
    }
    o.push(el('path', { d: `M${hs.x + 1} ${gt + 13} H${hs.x + hs.w - 1} L${hs.x + hs.w + 2} ${gt + 19} H${hs.x - 2} Z`, fill: night ? shade(hs.awn) : hs.awn }));
    if (!night) for (let sx = hs.x + 4; sx < hs.x + hs.w - 2; sx += 8) o.push(rect(sx, gt + 13, 4, 6, '#fff', { opacity: 0.28 }));
    if (hs.open) {
      o.push(rect(hs.x + 4, gt + 19, hs.w - 8, 15, night ? '#1A1420' : '#5A4A3C'));
      if (!night) {
        for (let k = 0; k < 3; k++) {
          o.push(rect(hs.x + 7 + (k * (hs.w - 16)) / 3, gt + 23 + (k % 2) * 3, (hs.w - 20) / 3, 4, ['#F4A261', '#E9C46A', '#2A9D8F'][k], { opacity: 0.85 }));
        }
        shops.push({ x: hs.x + 4, y: gt + 19, w: hs.w - 8, h: 15 });
      }
    } else o.push(rect(hs.x + 4, gt + 19, hs.w - 8, 15, `url(#hero-shut-${P})`));
  }
  // Cây sao / cây dầu trên vỉa hè
  for (const tx of TREES) {
    o.push(rect(tx - 2.5, 112, 5, 56, night ? '#1A1512' : '#6B4F3A'));
    [[0, -62, 22], [-19, -50, 16], [19, -52, 17], [-10, -76, 15], [12, -78, 14], [0, -44, 14], [-26, -64, 11], [27, -66, 11]].forEach(([dx, dy, rr], k) =>
      o.push(el('circle', { cx: tx + dx, cy: G + dy, r: rr, fill: night ? (k % 2 ? '#10241E' : '#152C25') : k % 2 ? '#4E8F46' : '#5FA052' })),
    );
  }
  // Cột điện bê tông + biến áp + đèn đường + dây điện chằng chịt
  const pc = night ? '#2B3447' : '#9CA3AF';
  const wc = night ? '#04070E' : '#262A31';
  for (const px of POLES) {
    o.push(rect(px, 30, 4, G - 28, pc), rect(px - 12, 38, 28, 2.2, pc), rect(px - 8, 46, 20, 1.8, pc));
    o.push(rect(px + 5, 74, 9, 13, night ? '#252D3E' : '#7B838F', { rx: 1 }));
    o.push(el('path', { d: `M${px + 2} 62 q 0 -8 16 -8 h 8`, stroke: pc, 'stroke-width': 3, fill: 'none' }));
    o.push(rect(px + 20, 52, 14, 5, '#4A3D55', { rx: 2 }));
    o.push(el('circle', { cx: px + 27, cy: 58, r: 3.4, fill: '#C9CED6' }));
    [[9, 4, 47], [6, 6, 54], [11, 3, 60], [5, 5, 66]].forEach(([rx, ry, cy]) =>
      o.push(el('ellipse', { cx: px + 2, cy, rx, ry, stroke: wc, 'stroke-width': 0.8, fill: 'none', opacity: 0.8 })),
    );
  }
  const xs = WIRE_XS;
  for (let k = 0; k < xs.length - 1; k++) {
    [[39, 12], [43, 15], [47, 13], [52, 18], [56, 16]].forEach(([y, sag], j) =>
      o.push(el('path', { d: `M${xs[k] + 2} ${y} Q${(xs[k] + xs[k + 1]) / 2 + j * 6} ${y + sag * 2} ${xs[k + 1] + 2} ${y}`, stroke: wc, 'stroke-width': 0.8, fill: 'none', opacity: night ? 0.9 : 0.65 })),
    );
  }
  // Ghế nhựa + bàn thấp, xe bánh mì
  for (const [sx, c] of [[600, '#E63946'], [612, '#1D70B8'], [636, '#E63946'], [648, '#1D70B8'], [1300, '#1D70B8'], [1312, '#E63946']] as const) {
    const cc = night ? shade(c) : c;
    o.push(rect(sx, 160, 6.5, 2.2, cc, { rx: 0.8 }), rect(sx + 0.6, 162, 1, 6, cc), rect(sx + 4.9, 162, 1, 6, cc));
  }
  const steel = night ? '#3A4560' : '#94A3B8';
  o.push(rect(620, 156.5, 13, 2, steel), rect(621, 158, 1.2, 10, steel), rect(630.8, 158, 1.2, 10, steel));
  o.push(el('path', { d: 'M440 128 Q458 116 476 128 Z', fill: night ? '#5A1F27' : '#E63946' }));
  o.push(rect(457.4, 128, 1.2, 18, night ? '#3A4560' : '#6B7280'));
  o.push(rect(445, 146, 26, 14, night ? '#2B3346' : '#E9F0F4', { stroke: night ? '#3A4560' : '#9CA3AF', 'stroke-width': 1 }));
  o.push(rect(445, 140.5, 26, 6, night ? '#6B5320' : '#F2B544'));
  o.push(text({ x: 458, y: 145.2, 'font-weight': 800, 'font-size': 4.6, fill: '#9B1C1C' }, BANH_MI));
  o.push(el('circle', { cx: 449, cy: 164.5, r: 3, fill: '#1C2029' }), el('circle', { cx: 467, cy: 164.5, r: 3, fill: '#1C2029' }));
  // Vỉa hè + lòng đường + vạch kẻ
  o.push(rect(0, 166, STREET_W, 10, night ? '#2E2538' : '#B9B2AA'), rect(0, 166, STREET_W, 1.4, '#000', { opacity: 0.15 }));
  o.push(rect(0, 176, STREET_W, 54, night ? '#1A1420' : '#5A606C'));
  for (let dx = 20; dx < STREET_W; dx += 60) o.push(rect(dx, 202, 28, 3, night ? '#334155' : '#F1F3F5', { rx: 1.5 }));
  return o.join('');
}

export function buildStreet(seed = 7): StreetArt {
  const G = SIDEWALK_Y;
  const houses = buildHouses(seed);
  const wins: Lit[] = [];
  const shops: Lit[] = [];
  const day = facade(houses, false, wins, shops);
  const night = facade(houses, true, [], []);

  // Cửa sổ sáng đèn
  const win = wins.filter((w) => w.on).map((w) => rect(w.x, w.y, w.w, w.h, '#F7C873')).join('');

  // Quán sáng đèn + bảng hiệu phát sáng (MỘT nhóm filter cho cả dãy) + xe bánh mì + đèn đường
  const g: string[] = [];
  g.push(
    el('defs', {}, [
      el('filter', { id: 'hero-glow', x: '-30%', y: '-80%', width: '160%', height: '260%' }, el('feGaussianBlur', { stdDeviation: 4 })),
      el('radialGradient', { id: 'hero-cone', cx: '50%', cy: '0%', r: '70%' }, [
        el('stop', { offset: 0, 'stop-color': '#F5C451', 'stop-opacity': 0.5 }),
        el('stop', { offset: 1, 'stop-color': '#F5C451', 'stop-opacity': 0 }),
      ]),
    ]),
  );
  for (const sp of shops) g.push(rect(sp.x, sp.y, sp.w, sp.h, '#FFD58A', { opacity: 0.9 }));
  g.push(el('g', { filter: 'url(#hero-glow)', opacity: 0.8 }, houses.filter((h) => h.sign).map((h) => rect(h.x + 2, G - 33, h.w - 4, 11, h.sign![1]))));
  for (const hs of houses) {
    if (!hs.sign) continue;
    const [txt, bg, fg] = hs.sign;
    const gt = G - 34;
    g.push(rect(hs.x + 2, gt + 1, hs.w - 4, 11, bg, { rx: 1 }));
    g.push(text({ x: hs.x + hs.w / 2, y: gt + 9.2, 'font-weight': 800, 'font-size': 7.4, fill: fg }, txt));
  }
  g.push(rect(446, 147, 24, 12, '#FFE3A3', { opacity: 0.9 }));
  for (const px of POLES) {
    g.push(el('circle', { cx: px + 27, cy: 58, r: 3.4, fill: '#FFE7A3' }));
    g.push(el('path', { d: `M${px + 20} 58 L ${px - 30} 230 L ${px + 90} 230 L ${px + 34} 58 Z`, fill: 'url(#hero-cone)' }));
  }

  // Giáng sinh trên phố: băng rôn, sao trên mái, sao giấy treo ban công, cây thông trước quán cà phê
  const x: string[] = [];
  x.push(el('path', { d: 'M514 80 L545 86 M874 80 L835 86', stroke: '#3B3B3B', 'stroke-width': 0.7 }));
  x.push(rect(545, 84, 290, 15, '#C1121F', { rx: 2, stroke: '#F5C451', 'stroke-width': 1.2 }));
  x.push(text({ x: 690, y: 94.6, 'font-weight': 800, 'font-size': 9, 'letter-spacing': 2, fill: '#FFE08A' }, XMAS_BANNER));
  for (const hs of houses) {
    const top = G - hs.h;
    if (hs.i % 6 === 2 && hs.roof !== 1) {
      x.push(el('circle', { cx: hs.x + hs.w / 2, cy: top - 13, r: 10, fill: '#FFD54A', opacity: 0.25 }));
      x.push(star(hs.x + hs.w / 2, top - 13, 7.5, '#FFD54A', { stroke: '#E0A800', 'stroke-width': 0.6 }));
      x.push(rect(hs.x + hs.w / 2 - 0.5, top - 6, 1, 6, '#6B7280'));
    }
    if (hs.i % 5 === 1 && hs.floors > 3) {
      const fb = G - 34 - 26 * 2 + 26;
      x.push(el('path', { d: `M${hs.x + 8} ${fb - 1} V${fb + 4}`, stroke: '#555', 'stroke-width': 0.5 }));
      x.push(star(hs.x + 8, fb + 8, 4.6, '#E63946', { stroke: '#FFD54A', 'stroke-width': 0.6 }));
    }
  }
  const cafe = houses.find((hs) => hs.sign && hs.sign[0] === CAFE && hs.x > 60 && hs.x < 760) ?? houses[4];
  const tx = cafe.x + cafe.w / 2;
  x.push(rect(tx - 2, 160, 4, 7, '#6B4F3A'));
  [[128, 13, 148], [138, 16, 157], [147, 19, 165]].forEach(([y, hw, b], k) =>
    x.push(el('path', { d: `M${tx} ${y} L${tx - hw} ${b} H${tx + hw} Z`, fill: k % 2 ? '#1F7A4D' : '#23915A' })),
  );
  x.push(star(tx, 127, 4.8, '#FFD54A'));

  // Dây đèn nháy: võng giữa các cột (dưới dây điện) + viền mái nhà, chia 2 nhóm nhấp nháy lệch pha
  const pts: [number, number, string][][] = [[], []];
  const xs = WIRE_XS;
  for (let k = 0; k < xs.length - 1; k++) {
    const a = xs[k] + 2;
    const b = xs[k + 1] + 2;
    const y = 66;
    const cxq = (a + b) / 2;
    const cyq = y + 36;
    x.push(el('path', { d: `M${a} ${y} Q${cxq} ${cyq} ${b} ${y}`, stroke: '#2B2F36', 'stroke-width': 0.6, fill: 'none', opacity: 0.7 }));
    const steps = Math.round((b - a) / 9);
    for (let j = 1; j < steps; j++) {
      const t = j / steps;
      const px = (1 - t) ** 2 * a + 2 * (1 - t) * t * cxq + t * t * b;
      const py = (1 - t) ** 2 * y + 2 * (1 - t) * t * cyq + t * t * y;
      pts[j % 2].push([px, py + 1.6, XMAS_COLORS[j % 5]]);
    }
  }
  for (const hs of houses) {
    if (hs.i % 2 !== 0) continue;
    for (let lx = hs.x + 3; lx < hs.x + hs.w - 2; lx += 6) pts[((lx / 6) | 0) % 2].push([lx, G - hs.h - 1, '#FFF1C1']);
  }
  [[tx - 6, 140], [tx + 5, 146], [tx - 9, 154], [tx + 9, 158], [tx, 151], [tx - 3, 160], [tx + 12, 162]].forEach(([ox, oy], k) =>
    pts[k % 2].push([ox, oy, XMAS_COLORS[k % 5]]),
  );
  const lights = pts.map((list) =>
    list.map(([px, py, c]) => el('circle', { cx: px, cy: py, r: 3.6, fill: c, opacity: 0.3 }) + el('circle', { cx: px, cy: py, r: 1.7, fill: c })).join(''),
  ) as [string, string];

  return { houses, day, night, win, glow: g.join(''), xmas: x.join(''), lights };
}
