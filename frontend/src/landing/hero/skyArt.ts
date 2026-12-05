// Hình vẽ của bầu trời hero (mock bầu trời v3): mây, máy bay, Falcon 9, xe tuần lộc, hộp quà. Đường chân trời Sài Gòn
// là ảnh vẽ sẵn (skyline.ts + landmarks.ts → scripts/hero-art.mjs).
// Tất cả là chuỗi SVG trang trí (aria-hidden), dựng một lần ở cấp module.
import { el, lcg, rect } from './svgString';

/* ================= Mây: hai cánh bay vào từ hai mép ================= */
export interface CloudSpec {
  /** % theo chiều ngang / dọc của hero. */
  left: number;
  top: number;
  width: number;
  seed: number;
  opacity: number;
  /** Chu kỳ trôi (s). */
  drift: number;
}

export const CLOUDS_LEFT: readonly CloudSpec[] = [
  { left: -3, top: 3, width: 210, seed: 3, opacity: 0.95, drift: 46 },
  { left: -4, top: 52, width: 280, seed: 5, opacity: 0.9, drift: 54 },
  { left: 24, top: 60, width: 150, seed: 8, opacity: 0.8, drift: 38 },
  { left: 33, top: 5, width: 120, seed: 13, opacity: 0.7, drift: 34 },
];
export const CLOUDS_RIGHT: readonly CloudSpec[] = [
  { left: 56, top: 3, width: 200, seed: 4, opacity: 0.85, drift: 42 },
  { left: 89, top: 20, width: 230, seed: 9, opacity: 0.95, drift: 50 },
  { left: 86, top: 55, width: 190, seed: 6, opacity: 0.85, drift: 44 },
];

/** Một đám mây bông: dải đáy bo tròn + 4–6 cụm tròn, bóng xanh nhạt lệch xuống dưới. */
export function cloudSvg(seed: number): string {
  const r = lcg(seed);
  const parts: [number, number, number][] = [];
  let x = 30;
  const n = 4 + Math.floor(r() * 3);
  for (let i = 0; i < n; i++) {
    const rad = 18 + r() * 22;
    parts.push([x, 60 - rad * 0.55, rad]);
    x += rad * 1.05;
  }
  const w = Math.round(x + 30);
  const base = (fill: string, dy: number) =>
    rect(18, 48 + dy, w - 36, 22, fill, { rx: 11 }) + parts.map(([cx, cy, rr]) => el('circle', { cx, cy: cy + dy, r: rr, fill })).join('');
  return el('svg', { viewBox: `0 0 ${w} 80` }, base('#DCEAF5', 4) + base('#FFFFFF', 0));
}

/* ================= Sự kiện bầu trời ================= */
export const PLANE_SVG = el('svg', { class: 'hero-plane', viewBox: '0 0 120 44' }, [
  el('path', { d: 'M62 19 L80 5 L87 5 L75 20 Z', fill: '#CBD5E1' }),
  el('path', { d: 'M15 18 L6 2 L15 2 L31 17 Z', fill: '#1D6FB8' }),
  el('path', { d: 'M14 21 L3 28 L10 28 L26 22 Z', fill: '#B6C2D1' }),
  el('path', { d: 'M8 22 C8 18 14 16.5 24 16.5 L98 16.5 C110 16.5 117 19 119 22.5 C117 26 110 27.5 98 27.5 L24 27.5 C14 27.5 8 26 8 22 Z', fill: '#F8FAFC' }),
  el('path', { d: 'M14 25 H104 C110 25 114 25.4 116 25.8 C112 27.2 106 27.5 98 27.5 H24 C18 27.5 15 26.4 14 25 Z', fill: '#DCE3EC' }),
  el('path', { d: 'M24 21.6 H106', stroke: '#1D6FB8', 'stroke-width': 1.3 }),
  ...Array.from({ length: 18 }, (_, i) => rect(30 + i * 4.2, 18.4, 2, 2, '#5B6B80', { rx: 0.8 })),
  el('path', { d: 'M107 19 L114 20.4 L115 22 L107 21.6 Z', fill: '#2B3646' }),
  el('path', { d: 'M57 24 L41 41 L50 41 L77 25 Z', fill: '#E3E9F0' }),
  rect(47, 27.5, 17, 6.5, '#C5CFDA', { rx: 3.2 }),
  el('ellipse', { cx: 63.5, cy: 30.7, rx: 1.6, ry: 3, fill: '#3B4656' }),
]);

export const FALCON_SVG = el('svg', { viewBox: '0 0 16 120' }, [
  el('path', { d: 'M8 1 C11.2 5 11.6 10 11.6 17 L4.4 17 C4.4 10 4.8 5 8 1 Z', fill: '#F8FAFC' }),
  el('path', { d: 'M8 1 C9.6 5 10 10 10 17 L11.6 17 C11.6 10 11.2 5 8 1 Z', fill: '#D5DCE5' }),
  rect(4.6, 17, 6.8, 22, '#F1F5F9'),
  rect(9.8, 17, 1.6, 22, '#D5DCE5'),
  rect(4.6, 39, 6.8, 7, '#141821'),
  rect(2.4, 40, 2.2, 3.4, '#2A2F3A'),
  rect(11.4, 40, 2.2, 3.4, '#2A2F3A'),
  rect(4.6, 46, 6.8, 61, '#F8FAFC'),
  rect(9.8, 46, 1.6, 61, '#D5DCE5'),
  rect(4.6, 90, 1.3, 17, '#1F2430'),
  rect(10.1, 90, 1.3, 17, '#1F2430'),
  rect(4, 107, 8, 3.5, '#2A2F3A', { rx: 0.8 }),
  el('path', { d: 'M5 110.5 L4.2 114 H11.8 L11 110.5 Z', fill: '#6B7280' }),
]);

/** Tuần lộc (dx = vị trí theo trục x trong xe); Rudolph có mũi đỏ phát sáng ban đêm. */
function reindeer(dx: number, rudolph: boolean): string {
  const c = '#8B5A2B';
  const d = '#6B4423';
  return el('g', {}, [
    el('path', { d: `M${dx + 10} 50 L${dx + 2} 56 L${dx - 3} 55 M${dx + 13} 51 L${dx + 7} 60 M${dx + 30} 50 L${dx + 38} 57 L${dx + 43} 55 M${dx + 27} 51 L${dx + 33} 60`, stroke: d, 'stroke-width': 2.3, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }),
    el('ellipse', { cx: dx + 20, cy: 46, rx: 15, ry: 7, fill: c }),
    el('ellipse', { cx: dx + 21, cy: 49.5, rx: 10, ry: 3, fill: '#C08A5A' }),
    el('path', { d: `M${dx + 6} 41 C${dx + 15} 44 ${dx + 26} 44 ${dx + 33} 41`, stroke: '#D62828', 'stroke-width': 2.2, fill: 'none' }),
    el('circle', { cx: dx + 15, cy: 43.3, r: 1.3, fill: '#F5C451' }),
    el('circle', { cx: dx + 22, cy: 43.8, r: 1.3, fill: '#F5C451' }),
    el('circle', { cx: dx + 5, cy: 43, r: 2.3, fill: '#F5F5F4' }),
    el('path', { d: `M${dx + 30} 45 L${dx + 37} 31 L${dx + 42} 33 L${dx + 36} 47 Z`, fill: c }),
    el('ellipse', { cx: dx + 42.5, cy: 30, rx: 6.5, ry: 4, fill: c, transform: `rotate(12 ${dx + 42.5} 30)` }),
    el('path', { d: `M${dx + 38} 27 L${dx + 35} 19 M${dx + 36} 22 L${dx + 32} 20 M${dx + 35.5} 19.5 L${dx + 37} 15 M${dx + 41} 26 L${dx + 42} 17 M${dx + 41.6} 20 L${dx + 45} 18`, stroke: d, 'stroke-width': 1.4, 'stroke-linecap': 'round', fill: 'none' }),
    el('path', { d: `M${dx + 37} 27 L${dx + 34} 25 L${dx + 37.5} 25.5 Z`, fill: d }),
    el('circle', { cx: dx + 43, cy: 28.6, r: 0.9, fill: '#111' }),
    rudolph
      ? el('circle', { class: 'hero-rudolph', cx: dx + 49, cy: 31.6, r: 5.5, fill: '#FF3B3B' }) + el('circle', { cx: dx + 49, cy: 31.6, r: 2.2, fill: '#FF2D2D' })
      : el('circle', { cx: dx + 48.6, cy: 31.4, r: 1.6, fill: '#2B1A10' }),
  ]);
}

/** Ông già Noel trên xe trượt đầy quà, 3 tuần lộc kéo (Rudolph dẫn đầu). */
export const SLEIGH_SVG = el('svg', { class: 'hero-sleigh-svg', viewBox: '0 -14 300 96' }, [
  el('path', { d: 'M100 38 C125 34 140 40 180 44 M100 38 C140 32 180 38 226 44 M100 38 C150 30 220 36 272 44', stroke: '#F5C451', 'stroke-width': 0.9, fill: 'none', opacity: 0.9 }),
  reindeer(150, false),
  reindeer(196, false),
  reindeer(242, true),
  el('path', { d: 'M14 34 C9 18 22 5 34 10 C40 3 54 6 51 20 L53 34 Z', fill: '#A0522D' }),
  rect(17, 8, 14, 14, '#2A9D8F'),
  el('path', { d: 'M24 8 V22 M17 15 H31', stroke: '#F5C451', 'stroke-width': 2 }),
  rect(33, 2, 13, 17, '#3A86FF'),
  el('path', { d: 'M39.5 2 V19 M33 10 H46', stroke: '#fff', 'stroke-width': 2 }),
  rect(25, -6, 11, 10, '#FFBE0B', { transform: 'rotate(-10 30 0)' }),
  el('path', { d: 'M30.5 -6 V4', stroke: '#D62828', 'stroke-width': 2, transform: 'rotate(-10 30 0)' }),
  rect(44, 12, 10, 11, '#8338EC'),
  el('path', { d: 'M49 12 V23', stroke: '#FFBE0B', 'stroke-width': 1.6 }),
  el('path', { d: 'M8 74 C30 78 92 78 116 72 C122 70 124 64 119 62', stroke: '#F5C451', 'stroke-width': 3, fill: 'none', 'stroke-linecap': 'round' }),
  el('path', { d: 'M30 64 V76 M90 64 L92 76', stroke: '#F5C451', 'stroke-width': 2 }),
  el('path', { d: 'M12 44 C10 58 20 66 38 66 L98 66 C108 66 114 60 114 50 L114 44 C106 48 98 48 92 42 L84 42 L80 34 L28 34 C18 34 13 38 12 44 Z', fill: '#C1121F' }),
  el('path', { d: 'M12 44 C6 40 6 32 14 32', stroke: '#F5C451', 'stroke-width': 2.4, fill: 'none', 'stroke-linecap': 'round' }),
  el('path', { d: 'M20 58 C40 62 80 62 106 56', stroke: '#F5C451', 'stroke-width': 1.6, fill: 'none' }),
  el('path', { d: 'M64 42 C62 26 70 18 80 18 C90 18 96 26 94 42 Z', fill: '#D62828' }),
  rect(63, 38, 32, 5, '#fff', { rx: 2.5 }),
  rect(64, 31, 30, 3.2, '#1F1F1F'),
  rect(77, 30.5, 4.2, 4.2, 'none', { stroke: '#F5C451', 'stroke-width': 1 }),
  el('path', { d: 'M88 25 L98 33 L101 37', stroke: '#D62828', 'stroke-width': 6, 'stroke-linecap': 'round', 'stroke-linejoin': 'round', fill: 'none' }),
  el('circle', { cx: 101.5, cy: 37.5, r: 3.2, fill: '#1F2937' }),
  el('circle', { cx: 80, cy: 12.5, r: 6.5, fill: '#F6C9A8' }),
  el('circle', { cx: 84.6, cy: 13.3, r: 1.6, fill: '#E89A7A' }),
  el('circle', { cx: 82, cy: 10.6, r: 0.8, fill: '#111' }),
  el('path', { d: 'M72.5 13 C72.5 25 87 27 89.5 15 C86 18.5 76 18.5 72.5 13 Z', fill: '#fff' }),
  el('path', { d: 'M73 8.5 C74 -1 86 -4 92 2 C95 5 96.5 9 95.5 12.5 L90 8.5 Z', fill: '#D62828' }),
  rect(72, 6.5, 18, 5, '#fff', { rx: 2.5 }),
  el('circle', { cx: 95.8, cy: 13.5, r: 2.7, fill: '#fff' }),
]);

/** Hộp quà đeo dù thả xuống mái nhà. */
export const giftSvg = (box: string): string =>
  el('svg', { viewBox: '0 0 22 34', width: 22, height: 34 }, [
    el('path', { d: 'M1 11 C1 3 21 3 21 11 Z', fill: '#E63946' }),
    el('path', { d: 'M6 11 C6 6 11 4 11 4 C11 4 16 6 16 11 Z', fill: '#fff', opacity: 0.85 }),
    el('path', { d: 'M1.5 11 L8 23 M20.5 11 L14 23 M11 11 V23', stroke: '#9CA3AF', 'stroke-width': 0.6 }),
    rect(6, 22, 10, 10, box),
    el('path', { d: 'M11 22 V32 M6 27 H16', stroke: '#F5C451', 'stroke-width': 1.6 }),
  ]);
