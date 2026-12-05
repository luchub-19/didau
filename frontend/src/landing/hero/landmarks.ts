// Ba công trình nhận diện Sài Gòn cho đường chân trời hero, vẽ theo ảnh tham chiếu Wikimedia Commons (2026-12-05):
//   Landmark 81  bó ống vuông cao thấp so le thu dần lên đỉnh, vương miện lá thép dọc + chóp kim khung lưới;
//                đêm: vạch LED trắng chạy dọc từng ống.
//   Bitexco      búp sen: mép trái gần thẳng, mép phải phình rồi thu, đỉnh bo lệch phải; mặt kính sọc ngang dày;
//                sân đỗ trực thăng hình đĩa chìa ra bên trái ở ~60% chiều cao.
//   Đức Bà       mặt tiền gạch đỏ cam: 2 tháp chuông vuông (tầng chuông 2 cửa chớp vòm), chóp bát giác xám bạc có cửa mái
//                nhỏ + thánh giá; giữa là đầu hồi tam giác có đồng hồ, cửa sổ hoa hồng, hàng cửa vòm, 3 cổng vòm.
// Mỗi hàm vẽ trong hệ toạ độ riêng: gốc (0, 0) ở chân trái công trình, trục y hướng lên là số âm.
// Trả về chuỗi SVG (không thẻ <svg>), đặt vào đường chân trời bằng <g transform>.
import { el, rect } from './svgString';

/* ================= Landmark 81 ================= */
export const L81 = { w: 64, h: 474 };
/**
 * Các ống (x0, x1, đỉnh theo tỉ lệ chiều cao), trái → phải. Hai ống giữa cao bằng nhau và đỡ trọn vương miện
 * (x 24–41): nếu ống phải thấp hơn thì nửa vương miện treo lơ lửng, nhìn như tháp bị đứt (lỗi 2026-12-05).
 */
const L81_TUBES: readonly [number, number, number][] = [
  [0, 10, 0.36],
  [10, 21, 0.6],
  [21, 32, 0.8],
  [32, 43, 0.8],
  [43, 54, 0.64],
  [54, 64, 0.44],
];

export function landmark81(night: boolean, id: string): string {
  const { h } = L81;
  const o: string[] = [];
  o.push(
    el('defs', {}, [
      el('linearGradient', { id: `${id}-glass`, x1: 0, y1: 0, x2: 0, y2: 1 }, [
        el('stop', { offset: 0, 'stop-color': night ? '#1E2A48' : '#9DB6CE' }),
        el('stop', { offset: 0.55, 'stop-color': night ? '#151F38' : '#6F8EAD' }),
        el('stop', { offset: 1, 'stop-color': night ? '#111A30' : '#4D6A88' }),
      ]),
      // khung kính: vạch đứng mảnh mỗi 3 đơn vị
      el('pattern', { id: `${id}-mull`, width: 3, height: 8, patternUnits: 'userSpaceOnUse' }, [
        rect(0, 0, 0.6, 8, night ? '#0A0F1E' : '#4C6782', { opacity: night ? 0.7 : 0.35 }),
        rect(0, 7.4, 3, 0.6, night ? '#0A0F1E' : '#4C6782', { opacity: night ? 0.5 : 0.2 }),
      ]),
    ]),
  );
  L81_TUBES.forEach(([x0, x1, f], i) => {
    const top = -h * f;
    const w = x1 - x0;
    o.push(rect(x0, top, w, -top, `url(#${id}-glass)`));
    // ống lẻ sáng hơn một chút để thấy rõ "bó"
    if (i % 2) o.push(rect(x0, top, w, -top, night ? '#000' : '#fff', { opacity: night ? 0.14 : 0.2 }));
    else o.push(rect(x0 + w * 0.55, top, w * 0.45, -top, '#0B1830', { opacity: night ? 0.15 : 0.16 }));
    o.push(rect(x0, top, w, -top, `url(#${id}-mull)`));
    o.push(rect(x0, top, 0.9, -top, night ? '#2B3A5E' : '#DCE7F1', { opacity: 0.8 })); // mép sáng
    o.push(rect(x1 - 0.8, top, 0.8, -top, '#000', { opacity: 0.22 })); // khe tối giữa hai ống
    o.push(rect(x0, top - 1.2, w, 1.6, night ? '#2B3A5E' : '#E6EEF5')); // nắp ống
    // tầng lánh nạn: dải tối ngang
    for (let y = -96; y > top + 10; y -= 96) o.push(rect(x0, y, w, 1.6, night ? '#070B16' : '#3E566F', { opacity: 0.55 }));
  });
  // Vương miện: khối hẹp có lá thép dọc dày, rồi chóp kim khung lưới
  const cTop = -h * 0.86;
  const c0 = -h * 0.8;
  o.push(rect(24, cTop, 17, c0 - cTop, night ? '#1B2747' : '#A9BED2'));
  for (let x = 25; x < 41; x += 2) o.push(rect(x, cTop, 0.8, c0 - cTop, night ? '#3A4D7A' : '#E8F0F7', { opacity: 0.9 }));
  o.push(rect(26.5, cTop - 8, 12, 8, night ? '#1B2747' : '#B7C9DA'));
  o.push(rect(29.5, -h, 6, h + cTop - 8, night ? '#202C4E' : '#C9D6E2'));
  for (let y = -h + 3; y < cTop - 8; y += 4) o.push(rect(29.5, y, 6, 0.7, night ? '#0D1426' : '#7F95AB'));
  o.push(rect(29.5, -h, 0.8, h + cTop - 8, night ? '#0D1426' : '#7F95AB'), rect(34.7, -h, 0.8, h + cTop - 8, night ? '#0D1426' : '#7F95AB'));
  return o.join('');
}

/** Đèn LED đêm của Landmark 81 (lớp đêm, vẽ đè lên thân). */
export function landmark81Lights(): string {
  const { h } = L81;
  const o: string[] = [];
  for (const [x0, x1, f] of L81_TUBES) {
    const top = -h * f;
    // vạch LED dọc suốt thân ống (chạy tới chân: cắt ngắn từng ống thì đáy lởm chởm khi phố không che hết)
    for (let x = x0 + 0.6; x < x1 - 0.8; x += 2.6) {
      o.push(rect(x, top, 0.8, -top, '#E8F1FF', { opacity: 0.7 }));
    }
    o.push(rect(x0, top - 1, x1 - x0, 1.4, '#F4F8FF', { opacity: 0.9 }));
  }
  const cTop = -h * 0.86;
  for (let x = 25; x < 41; x += 2) o.push(rect(x, cTop, 0.8, h * 0.06, '#F4F8FF', { opacity: 0.95 }));
  for (let y = -h + 3; y < cTop - 8; y += 4) o.push(rect(29.5, y, 6, 0.8, '#F4F8FF', { opacity: 0.9 }));
  return o.join('');
}

/* ================= Bitexco Financial Tower ================= */
export const BITEXCO = { w: 46, h: 360, padY: 0.56 };
const BTX_PATH =
  'M1 0 L0 -190 C-1 -262 6 -320 18 -348 C22 -358 30 -360 34 -350 C43 -318 48 -262 47 -196 L45 0 Z';

export function bitexco(night: boolean, id: string): string {
  const { h, padY } = BITEXCO;
  const pad = -h * padY;
  const o: string[] = [];
  o.push(
    el('defs', {}, [
      el('clipPath', { id: `${id}-clip` }, el('path', { d: BTX_PATH })),
      el('linearGradient', { id: `${id}-side`, x1: 0, y1: 0, x2: 1, y2: 0 }, [
        el('stop', { offset: 0, 'stop-color': night ? '#121C34' : '#6F8DAB' }),
        el('stop', { offset: 0.55, 'stop-color': night ? '#1A2747' : '#A7BED3' }),
        el('stop', { offset: 1, 'stop-color': night ? '#223159' : '#CBDAE7' }),
      ]),
    ]),
  );
  // sân đỗ trực thăng phía sau thân (phần đĩa khuất), vẽ trước
  o.push(el('ellipse', { cx: -5, cy: pad + 3.4, rx: 20, ry: 4.8, fill: night ? '#0E1528' : '#4F6378' }));
  const body: string[] = [rect(-4, -h - 4, 56, h + 4, `url(#${id}-side)`)];
  // sọc ngang từng tầng
  for (let y = -6; y > -h; y -= 4.2) body.push(rect(-4, y, 56, 0.8, night ? '#0A1122' : '#E4ECF3', { opacity: night ? 0.8 : 0.55 }));
  // đường nối dọc (mặt cong lệch sáng/tối)
  body.push(rect(15, -h, 3.2, h, '#000', { opacity: night ? 0.25 : 0.12 }));
  o.push(el('g', { 'clip-path': `url(#${id}-clip)` }, body));
  // mặt đĩa sân đỗ trực thăng + vành
  o.push(el('ellipse', { cx: -5, cy: pad, rx: 20, ry: 4.4, fill: night ? '#2A3658' : '#D5DEE7' }));
  o.push(el('ellipse', { cx: -5, cy: pad, rx: 20, ry: 4.4, fill: 'none', stroke: night ? '#3B4A70' : '#8B9DB0', 'stroke-width': 0.8 }));
  o.push(el('path', { d: `M-25 ${pad} Q-24 ${pad + 7} -5 ${pad + 8.2} Q14 ${pad + 7} 15 ${pad} Z`, fill: night ? '#0E1528' : '#5D7189', opacity: 0.85 }));
  return o.join('');
}

export function bitexcoLights(id: string): string {
  const { h, padY } = BITEXCO;
  const pad = -h * padY;
  const o: string[] = [];
  const bands: string[] = [];
  for (let y = -30; y > -h + 10; y -= 12.6) bands.push(rect(-4, y, 56, 0.9, '#9FD8FF', { opacity: 0.35 }));
  o.push(el('g', { 'clip-path': `url(#${id}-clip)` }, bands));
  o.push(el('path', { d: BTX_PATH, fill: 'none', stroke: '#7DD3FC', 'stroke-width': 1.1, opacity: 0.7 }));
  for (let k = 0; k < 9; k++) {
    const a = (k / 8) * Math.PI;
    o.push(el('circle', { cx: -5 - 19 * Math.cos(a), cy: pad + 4.2 * Math.sin(a), r: 0.9, fill: '#FFD27A' }));
  }
  return o.join('');
}

/* ================= Nhà thờ Đức Bà ================= */
export const CATHEDRAL = { w: 150, h: 276 };
/** Tháp chuông: x trái, bề rộng; mặt tiền giữa giữa hai tháp. */
const TW = 40;
const TOWERS = [0, CATHEDRAL.w - TW];
const CORNICE = -168; // đỉnh thân tháp (gờ đỡ chóp)
const SPIRE_TOP = -262;

function archWin(x: number, y: number, w: number, hh: number, fill: string): string {
  // cửa vòm bán nguyệt: (x, y) = góc dưới trái
  const r = w / 2;
  return el('path', { d: `M${x} ${y} V${y - hh + r} A${r} ${r} 0 0 1 ${x + w} ${y - hh + r} V${y} Z`, fill });
}

export function cathedral(night: boolean): string {
  const { w } = CATHEDRAL;
  // đêm: nhà thờ được rọi đèn vàng ấm (như ảnh thật), không chìm vào trời
  const brick = night ? '#6A3426' : '#C4653F';
  const brickDk = night ? '#4E2419' : '#A4502F';
  const trim = night ? '#B98A5E' : '#EBCB9E';
  const hole = night ? '#1A0E0C' : '#5B2618';
  const slate = night ? '#59607A' : '#A9B1BC';
  const slateDk = night ? '#3A3F55' : '#7F8895';
  const o: string[] = [];
  // thân giữa + đầu hồi
  const mid0 = TW;
  const mid1 = w - TW;
  const gableBase = -118;
  o.push(rect(mid0, gableBase, mid1 - mid0, -gableBase, brick));
  o.push(el('path', { d: `M${mid0} ${gableBase} L${w / 2} ${gableBase - 26} L${mid1} ${gableBase} Z`, fill: brick }));
  o.push(el('path', { d: `M${mid0 - 2} ${gableBase + 1} L${w / 2} ${gableBase - 28} L${mid1 + 2} ${gableBase + 1}`, fill: 'none', stroke: trim, 'stroke-width': 2 }));
  o.push(el('path', { d: `M${w / 2} ${gableBase - 28} V${gableBase - 40} M${w / 2 - 4.5} ${gableBase - 35} H${w / 2 + 4.5}`, stroke: slateDk, 'stroke-width': 1.8 }));
  // đồng hồ dưới đỉnh hồi
  o.push(el('circle', { cx: w / 2, cy: gableBase - 9, r: 5.2, fill: trim }));
  o.push(el('circle', { cx: w / 2, cy: gableBase - 9, r: 4, fill: night ? '#E9E2CF' : '#F7F3EA' }));
  o.push(el('path', { d: `M${w / 2} ${gableBase - 9} V${gableBase - 12} M${w / 2} ${gableBase - 9} H${w / 2 + 2.2}`, stroke: '#333', 'stroke-width': 0.6 }));
  // cửa sổ hoa hồng
  const rc = { x: w / 2, y: -88, r: 15 };
  o.push(el('circle', { cx: rc.x, cy: rc.y, r: rc.r + 2.4, fill: trim }));
  o.push(el('circle', { cx: rc.x, cy: rc.y, r: rc.r, fill: hole }));
  for (let k = 0; k < 8; k++) {
    const a = (k * Math.PI) / 4;
    o.push(el('circle', { cx: rc.x + Math.cos(a) * rc.r * 0.62, cy: rc.y + Math.sin(a) * rc.r * 0.62, r: 3.2, fill: night ? '#3B2C2A' : '#B8A27E', opacity: 0.85 }));
  }
  o.push(el('circle', { cx: rc.x, cy: rc.y, r: 3.4, fill: night ? '#3B2C2A' : '#B8A27E' }));
  // hàng cửa vòm + gờ ngang + 3 cổng
  o.push(rect(mid0, -64, mid1 - mid0, 2.4, trim));
  for (let k = 0; k < 3; k++) o.push(archWin(w / 2 - 22.5 + k * 18, -38, 9, 22, hole));
  o.push(rect(mid0, -34, mid1 - mid0, 2.4, trim));
  o.push(archWin(w / 2 - 11, 0, 22, 28, hole));
  // hai tháp chuông
  for (const tx of TOWERS) {
    o.push(rect(tx, CORNICE, TW, -CORNICE, brick));
    o.push(rect(tx, CORNICE, 3, -CORNICE, brickDk), rect(tx + TW - 3, CORNICE, 3, -CORNICE, brickDk)); // trụ góc
    // gờ ngang các tầng
    for (const y of [-34, -64, -96, -128]) o.push(rect(tx - 1, y, TW + 2, 2.4, trim));
    o.push(rect(tx - 3, CORNICE - 3, TW + 6, 4.5, trim)); // gờ đỉnh tháp
    // tầng chuông: 2 cửa chớp vòm cao
    for (const dx of [10, 23]) {
      o.push(archWin(tx + dx, -132, 7, 30, hole));
      if (!night) for (let y = -134; y > -158; y -= 3) o.push(rect(tx + dx + 0.8, y, 5.4, 0.8, '#7A6A5E', { opacity: 0.8 }));
    }
    // tầng dưới: ô tròn + cửa vòm đôi + cổng
    o.push(el('circle', { cx: tx + TW / 2, cy: -112, r: 4.2, fill: trim }), el('circle', { cx: tx + TW / 2, cy: -112, r: 2.8, fill: hole }));
    for (const dx of [11, 22]) o.push(archWin(tx + dx, -70, 7, 22, hole));
    o.push(archWin(tx + 11, 0, 18, 24, hole));
    // chóp bát giác xám bạc: thân chóp + mặt tối bên phải + cửa mái nhỏ + chóp góc
    const cx = tx + TW / 2;
    o.push(rect(tx + 2, CORNICE - 9, TW - 4, 7, slateDk)); // chân chóp
    o.push(el('path', { d: `M${tx + 5} ${CORNICE - 9} L${cx} ${SPIRE_TOP} L${tx + TW - 5} ${CORNICE - 9} Z`, fill: slate }));
    o.push(el('path', { d: `M${cx} ${SPIRE_TOP} L${tx + TW - 5} ${CORNICE - 9} L${cx + 3} ${CORNICE - 9} Z`, fill: slateDk }));
    o.push(el('path', { d: `M${cx - 4} ${CORNICE - 22} L${cx} ${CORNICE - 32} L${cx + 4} ${CORNICE - 22} Z`, fill: slateDk }));
    o.push(rect(cx - 1.6, CORNICE - 22, 3.2, 5, hole));
    for (const px of [tx + 1, tx + TW - 4]) o.push(el('path', { d: `M${px} ${CORNICE - 2} L${px + 1.5} ${CORNICE - 16} L${px + 3} ${CORNICE - 2} Z`, fill: slateDk }));
    o.push(el('path', { d: `M${cx} ${SPIRE_TOP} V${SPIRE_TOP - 12} M${cx - 4} ${SPIRE_TOP - 8} H${cx + 4}`, stroke: slateDk, 'stroke-width': 1.6 }));
  }
  return o.join('');
}

/** Cửa sổ sáng đèn của nhà thờ ban đêm. */
export function cathedralLights(): string {
  const { w } = CATHEDRAL;
  const lit = '#F7C873';
  const o: string[] = [el('circle', { cx: w / 2, cy: -88, r: 13, fill: '#E8A04E', opacity: 0.55 })];
  for (let k = 0; k < 3; k++) o.push(archWin(w / 2 - 21.5 + k * 18, -39, 7, 19, lit));
  for (const tx of TOWERS) for (const dx of [11, 22]) o.push(archWin(tx + dx + 0.8, -71, 5.4, 19, lit));
  o.push(el('circle', { cx: w / 2, cy: -127, r: 4, fill: '#FFF3C4', opacity: 0.9 }));
  return o.join('');
}

/** Toạ độ dây đèn Noel viền mái chóp + đầu hồi (hệ toạ độ riêng của nhà thờ). */
export function cathedralXmasPoints(): [number, number][] {
  const { w } = CATHEDRAL;
  const pts: [number, number][] = [];
  for (const tx of TOWERS) {
    const cx = tx + TW / 2;
    for (let t = 0; t <= 1.0001; t += 1 / 9) {
      pts.push([tx + 5 + (cx - tx - 5) * t, CORNICE - 9 + (SPIRE_TOP - CORNICE + 9) * t]);
      pts.push([tx + TW - 5 - (tx + TW - 5 - cx) * t, CORNICE - 9 + (SPIRE_TOP - CORNICE + 9) * t]);
    }
  }
  for (let t = 0; t <= 1.0001; t += 1 / 6) {
    pts.push([TW + (w / 2 - TW) * t, -118 - 26 * t], [w - TW - (w / 2 - TW) * t, -118 - 26 * t]);
  }
  return pts;
}

/** Đỉnh có đèn hàng không đỏ (hệ toạ độ riêng của từng công trình). */
export const AVIATION = { l81: [32.5, -L81.h] as const, bitexco: [26, -358] as const };
