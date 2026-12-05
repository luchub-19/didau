// Bộ dựng chuỗi SVG nhỏ cho phố, đường chân trời và mây của hero (hình trang trí, aria-hidden).
// Phố có hàng nghìn hình: dựng thành chuỗi một lần ở cấp module rồi gắn bằng innerHTML, React không phải đối chiếu.
//
// LUẬT HIỆU NĂNG (đo ở mock v3): `opacity` trên từng hình SVG tạo một "effect node" riêng ⇒ hàng trăm paint chunk,
// bước Layerize chiếm ~45% luồng chính mỗi khung. Hình lá dùng fill-/stroke-opacity: cùng kết quả, không tạo effect
// node. Chỉ <svg>/<g> giữ `opacity` thật.

export type Attrs = Record<string, string | number>;

const num = (v: number): string => String(Math.round(v * 100) / 100);

const escAttr = (v: string): string => v.replace(/&/g, '&amp;').replace(/\x22/g, '&quot;').replace(/</g, '&lt;');

export const escText = (v: string): string => v.replace(/&/g, '&amp;').replace(/</g, '&lt;');

/** Một phần tử SVG dạng chuỗi; `children` là chuỗi đã dựng (hoặc mảng chuỗi). */
export function el(tag: string, attrs: Attrs = {}, children: string | readonly string[] = ''): string {
  let a = '';
  for (const k of Object.keys(attrs)) {
    const raw = attrs[k];
    const v = typeof raw === 'number' ? num(raw) : escAttr(raw);
    if (k === 'opacity' && tag !== 'svg' && tag !== 'g') a += ` fill-opacity="${v}" stroke-opacity="${v}"`;
    else a += ` ${k}="${v}"`;
  }
  const inner = typeof children === 'string' ? children : children.join('');
  return `<${tag}${a}>${inner}</${tag}>`;
}

/** Hình chữ nhật (viết tắt dùng nhiều nhất). */
export const rect = (x: number, y: number, w: number, h: number, fill: string, extra: Attrs = {}): string =>
  el('rect', { x, y, width: w, height: h, fill, ...extra });

/** Ngôi sao 5 cánh dạng polygon. */
export function star(cx: number, cy: number, r: number, fill: string, extra: Attrs = {}): string {
  const p: string[] = [];
  for (let k = 0; k < 10; k++) {
    const a = -Math.PI / 2 + (k * Math.PI) / 5;
    const rr = k % 2 ? r * 0.45 : r;
    p.push(`${(cx + rr * Math.cos(a)).toFixed(1)},${(cy + rr * Math.sin(a)).toFixed(1)}`);
  }
  return el('polygon', { points: p.join(' '), fill, ...extra });
}

/** LCG cố định (giống mock) để mỗi lần tải trang vẽ giống hệt nhau và test so được. */
export function lcg(seed: number): () => number {
  let s = seed;
  return () => {
    s = (s * 9301 + 49297) % 233280;
    return s / 233280;
  };
}
