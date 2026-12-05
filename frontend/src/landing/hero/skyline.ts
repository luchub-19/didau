// Đường chân trời Sài Gòn sau dãy phố (2026-12-05), tách làm hai phần để không phải co giãn theo bề rộng màn hình:
//   cityTile   dải thành phố phía xa 1440 × 480, lặp ngang liền mạch (toà nào vắt qua mép phải được vẽ lại ở mép trái);
//              hai lớp: xa (mờ sương) và gần (chung cư kiểu Vinhomes có lưới cửa sổ, nóc có bồn nước/ăng-ten/sân trực thăng).
//   landmarks  cụm công trình nhận diện 600 × 480: Landmark 81 + mấy toà Vinhomes Central Park quanh nó, Nhà thờ Đức Bà,
//              Bitexco. Cụm được neo theo cột nội dung (hero.css), không theo mép màn hình.
// Đáy (y = 480) bị dãy phố che từ khoảng y 280–330 trở xuống, nên phần đáng nhìn của mọi toà nằm phía trên mức đó.
import {
  AVIATION,
  BITEXCO,
  CATHEDRAL,
  L81,
  bitexco,
  bitexcoLights,
  cathedral,
  cathedralLights,
  cathedralXmasPoints,
  landmark81,
  landmark81Lights,
} from './landmarks';
import { el, lcg, rect } from './svgString';

export const SKY_TILE_W = 1440;
export const SKY_H = 480;
export const CLUSTER_W = 600;

interface Tower {
  x: number;
  w: number;
  top: number;
  /** 0 nóc phẳng, 1 bồn nước, 2 ăng-ten, 3 vương miện bậc, 4 sân trực thăng. */
  roof: number;
  seed: number;
}

function towers(seed: number, n: number, minW: number, maxW: number, minTop: number, maxTop: number): Tower[] {
  const r = lcg(seed);
  const out: Tower[] = [];
  let x = r() * 40;
  for (let i = 0; i < n && x < SKY_TILE_W; i++) {
    const w = minW + r() * (maxW - minW);
    out.push({ x, w, top: minTop + r() * (maxTop - minTop), roof: Math.floor(r() * 5), seed: (r() * 1e6) | 0 });
    x += w + 6 + r() * 40;
  }
  return out;
}

const FAR = towers(31, 40, 26, 58, 196, 262);
const MID = towers(57, 40, 34, 70, 232, 300);

function roofTop(t: Tower, night: boolean, col: string): string {
  const o: string[] = [];
  const cx = t.x + t.w / 2;
  if (t.roof === 1) o.push(rect(t.x + t.w * 0.2, t.top - 7, t.w * 0.3, 7, col), rect(t.x + t.w * 0.6, t.top - 5, 6, 5, night ? '#2A3550' : '#DCE3EA'));
  if (t.roof === 2) o.push(rect(cx - 0.6, t.top - 22, 1.2, 22, col), rect(cx - 4, t.top - 14, 8, 1, col));
  if (t.roof === 3) o.push(rect(t.x + 4, t.top - 8, t.w - 8, 8, col), rect(t.x + 9, t.top - 15, t.w - 18, 7, col));
  if (t.roof === 4) o.push(rect(t.x + 3, t.top - 3, t.w - 6, 3, col), el('circle', { cx, cy: t.top - 3, r: Math.min(9, t.w / 3), fill: night ? '#2A3550' : '#C9D3DC' }));
  return o.join('');
}

/** Một toà + bản sao ở mép đối diện nếu nó vắt qua mép dải (để dải lặp liền mạch). */
function wrapped(t: Tower, draw: (t: Tower) => string): string {
  let s = draw(t);
  if (t.x + t.w > SKY_TILE_W) s += draw({ ...t, x: t.x - SKY_TILE_W });
  return s;
}

/** Dải thành phố phía xa (ngày hoặc đêm). */
export function cityTile(night: boolean): string {
  const P = night ? 'n' : 'd';
  const o: string[] = [];
  o.push(
    el('defs', {}, [
      el('pattern', { id: `city-win-${P}`, width: 6, height: 7, patternUnits: 'userSpaceOnUse' }, rect(1.5, 2, 3, 3, night ? '#0C1222' : '#E9F0F6', { opacity: night ? 0.9 : 0.55 })),
      el('pattern', { id: `city-bal-${P}`, width: 7, height: 6, patternUnits: 'userSpaceOnUse' }, [
        rect(0, 0, 7, 1.2, night ? '#0A0F1C' : '#F3F6F9', { opacity: night ? 0.8 : 0.6 }),
        rect(1.5, 2, 4, 3, night ? '#0C1222' : '#7F9AB3', { opacity: night ? 0.9 : 0.45 }),
      ]),
    ]),
  );
  // Lớp xa: mờ sương, ít chi tiết
  const farC = night ? '#141D35' : '#BCCBDA';
  const farE = night ? '#1B2747' : '#CFDBE6';
  for (const t of FAR) {
    o.push(
      wrapped(t, (u) =>
        rect(u.x, u.top, u.w, SKY_H - u.top, farC) +
        rect(u.x + u.w - 4, u.top, 4, SKY_H - u.top, farE, { opacity: 0.7 }) +
        rect(u.x + 3, u.top + 6, u.w - 7, SKY_H - u.top - 6, `url(#city-win-${P})`, { opacity: 0.6 }) +
        roofTop(u, night, farC),
      ),
    );
  }
  // Lớp gần: chung cư có ban công + lưới cửa, đổ bóng một bên
  const PAL = night ? ['#19233F', '#1C2846', '#172038'] : ['#A9BDD0', '#B8C7D6', '#9DB3C9'];
  for (const t of MID) {
    const r = lcg(t.seed);
    const c = PAL[Math.floor(r() * PAL.length)];
    const bal = r() > 0.45;
    o.push(
      wrapped(t, (u) =>
        rect(u.x, u.top, u.w, SKY_H - u.top, c) +
        rect(u.x, u.top, u.w * 0.38, SKY_H - u.top, '#000', { opacity: night ? 0.18 : 0.08 }) +
        rect(u.x + 3, u.top + 5, u.w - 6, SKY_H - u.top - 5, `url(#city-${bal ? 'bal' : 'win'}-${P})`) +
        rect(u.x, u.top - 1.5, u.w, 2.5, night ? '#24315A' : '#D7E1EA') +
        roofTop(u, night, c),
      ),
    );
  }
  if (night) {
    // cửa sổ sáng đèn rải rác (vàng ấm + trắng lạnh)
    const r = lcg(97);
    for (const t of [...FAR, ...MID]) {
      for (let y = t.top + 8; y < 330; y += 7) {
        for (let xx = t.x + 4; xx < t.x + t.w - 5; xx += 6) {
          if (r() > 0.78) {
            const c = r() > 0.3 ? '#F7D78A' : '#CFE3FF';
            o.push(wrapped({ ...t, x: xx, w: 2.4 }, (u) => rect(u.x, y, 2.4, 2.8, c, { opacity: 0.8 })));
          }
        }
      }
    }
  }
  return o.join('');
}

/* ---------- Cụm công trình ---------- */
/** Vị trí (gốc = chân trái) và tỉ lệ của từng công trình trong cụm 600 × 480. */
export const CLUSTER = {
  l81: { x: 52, y: SKY_H, s: 1 },
  cathedral: { x: 214, y: 374, s: 0.86 },
  bitexco: { x: 448, y: SKY_H, s: 1 },
} as const;
/** Chung cư Vinhomes Central Park quanh Landmark 81. */
const VINHOMES: readonly [number, number, number][] = [
  [0, 40, 238],
  [128, 34, 226],
  [164, 28, 258],
];

const place = (p: { x: number; y: number; s: number }, inner: string) =>
  el('g', { transform: `translate(${p.x} ${p.y}) scale(${p.s})` }, inner);

export function landmarkCluster(night: boolean): string {
  const P = night ? 'n' : 'd';
  const o: string[] = [];
  o.push(
    el('defs', {}, [
      el('pattern', { id: `vh-${P}`, width: 6, height: 6, patternUnits: 'userSpaceOnUse' }, [
        rect(0, 0, 6, 1, night ? '#0A0F1C' : '#F1F5F8', { opacity: night ? 0.8 : 0.7 }),
        rect(1.2, 1.8, 3.6, 3, night ? '#0C1222' : '#6F8AA4', { opacity: night ? 0.9 : 0.5 }),
      ]),
    ]),
  );
  for (const [x, w, top] of VINHOMES) {
    o.push(rect(x, top, w, SKY_H - top, night ? '#1A2440' : '#AFC2D4'));
    o.push(rect(x + 3, top + 6, w - 6, SKY_H - top - 6, `url(#vh-${P})`));
    o.push(rect(x, top, w * 0.35, SKY_H - top, '#000', { opacity: night ? 0.2 : 0.1 }));
    o.push(rect(x + w * 0.25, top - 10, w * 0.5, 10, night ? '#1A2440' : '#AFC2D4'), rect(x + w * 0.5 - 0.6, top - 22, 1.2, 12, night ? '#1A2440' : '#8DA2B6'));
  }
  if (night) {
    const r = lcg(13);
    for (const [x, w, top] of VINHOMES) {
      for (let y = top + 8; y < 330; y += 6) for (let xx = x + 4; xx < x + w - 4; xx += 6) if (r() > 0.72) o.push(rect(xx, y, 2.4, 2.6, '#F7D78A', { opacity: 0.85 }));
    }
  }
  o.push(place(CLUSTER.l81, landmark81(night, `l81-${P}`) + (night ? landmark81Lights() : '')));
  o.push(place(CLUSTER.bitexco, bitexco(night, `btx-${P}`) + (night ? bitexcoLights(`btx-${P}`) : '')));
  o.push(place(CLUSTER.cathedral, cathedral(night) + (night ? cathedralLights() : '')));
  return o.join('');
}

/** Mùa Noel: dây đèn dọc mép chóp hai tháp chuông + mép đầu hồi Nhà thờ (lớp phủ trong suốt, cả ngày lẫn đêm). */
export function clusterXmas(): string {
  const p = CLUSTER.cathedral;
  return el(
    'g',
    { transform: `translate(${p.x} ${p.y}) scale(${p.s})` },
    cathedralXmasPoints()
      .map(([x, y], k) => el('circle', { cx: x, cy: y, r: 3, fill: '#FFE08A', opacity: 0.3 }) + el('circle', { cx: x, cy: y, r: 1.3, fill: k % 3 ? '#FFE08A' : '#FF6B6B' }))
      .join(''),
  );
}

/** Toạ độ đèn hàng không đỏ trong cụm (cho lớp nhấp nháy). */
export function clusterAviationLights(): [number, number][] {
  const at = (p: { x: number; y: number; s: number }, [lx, ly]: readonly [number, number]): [number, number] => [p.x + lx * p.s, p.y + ly * p.s];
  return [at(CLUSTER.l81, AVIATION.l81), at(CLUSTER.bitexco, AVIATION.bitexco)];
}

export const LANDMARK_SIZES = { L81, BITEXCO, CATHEDRAL };
