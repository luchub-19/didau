// Ảnh minh hoạ theo món / loại quán (tầng 3b, sau ảnh thương hiệu, trước bản đồ thu nhỏ — docs/PHOTOS.md §1).
// KHÔNG phải ảnh của quán: thẻ hiện nhãn "Minh hoạ", trang chi tiết hiện "Ảnh minh hoạ · <món>" + ghi công tác giả/license.
// Manifest `dishes.json` do `scripts/dish_images.py` sinh từ danh sách ảnh Commons đã duyệt tay (`scripts/dish_images.json`).
// Luật khớp nằm ở đây (code, có test) thay vì trong manifest: thứ tự luật quyết định món nào thắng.

import type { PlaceCategory, PoiKind } from '../types';
import rulesJson from './rules.json';

export const DISH_KEYS = [
  'tiec-cuoi',
  'bun-bo',
  'bun-dau',
  'bun-cha',
  'bun-rieu',
  'bun-mam',
  'bun-thit-nuong',
  'com-tam',
  'com-ga',
  'com-nieu',
  'chay',
  'com',
  'banh-mi',
  'pho',
  'hu-tieu',
  'mi-quang',
  'mi-cay',
  'ramen',
  'mi',
  'banh-canh',
  'chao',
  'banh-xeo',
  'banh-cuon',
  'banh-trang',
  'lau',
  'oc',
  'hai-san',
  'bbq',
  'ga-ran',
  'vit',
  'de',
  'bo-ne',
  'nem-nuong',
  'pizza',
  'sushi',
  'burger',
  'han-quoc',
  'dimsum',
  'buffet',
  'bia',
  'che',
  'kem',
  'banh-ngot',
  'tra-sua',
  'sinh-to',
  'ca-phe',
  'tra',
  'cocktail',
  'karaoke',
  'rap-phim',
  'sieu-thi',
  'trung-tam-thuong-mai',
] as const;

/** Khoá món; mỗi khoá phải có nhãn `place.dish.<khoá>` ở cả vi + en (kiểm kiểu ở chỗ gọi `t`). */
export type DishKey = (typeof DISH_KEYS)[number];

export interface DishImage {
  file: string;
  thumb: string;
  author: string;
  license: string;
  license_url?: string | null;
  source_url?: string | null;
}

export interface DishData {
  photos: Record<string, DishImage[]>;
}

export interface DishPhoto {
  /** Khoá món (`pho`, `ca-phe`…); nhãn hiển thị qua i18n `place.dish.<key>`. */
  key: DishKey;
  src: string;
  thumb: string;
  author: string;
  license: string;
  /** Trang tệp trên Commons (hoặc URL license nếu thiếu); dùng cho liên kết ghi công. */
  href: string | null;
}

export interface DishInput {
  name?: string | null;
  category?: PlaceCategory | null;
  cuisine?: string | null;
  kind?: PoiKind | string | null;
  /** Chọn biến thể ảnh ổn định khi một món có nhiều ảnh (quán cạnh nhau không trùng ảnh). */
  external_id?: string | null;
}

interface Rule {
  key: DishKey;
  /** Cụm tiếng Việt CÓ dấu, so với tên giữ dấu; tên toàn ASCII thì so bản bỏ dấu (trừ `ASCII_DENY`). */
  vi?: string[];
  /** Cụm tiếng Anh / tên riêng, luôn so bản bỏ dấu. */
  en?: string[];
}

// Luật đoán món theo tên: `rules.json` (thứ tự = độ ưu tiên, món cụ thể trước món chung). Để ở JSON vì cụm từ khoá có dấu
// tiếng Việt là dữ liệu so khớp, không phải chữ hiển thị (i18n_guard cấm chữ có dấu trong mã nguồn).
const RULES: Rule[] = (rulesJson as { rules: Rule[] }).rules;

/** Tên toàn ASCII ("Quan Com 2000"): các âm tiết này bỏ dấu thì quá mơ hồ ("De", "Com", "Mi", "Cua Hang" = cửa hàng…). */
const ASCII_DENY = new Set(['de', 'com', 'mi', 'my', 'cua', 'ghe', 'che', 'bia', 'bun', 'tra', 'kem', 'chay', 'vit', 'oc']);
/** Tên toàn ASCII: "pho" chỉ tính khi đứng đầu tên ("Pho Hoa"), vì "Goc Pho Cafe" là góc phố. */
const ASCII_AT_START = new Set(['pho']);

const CUISINE: Record<string, DishKey> = {
  pizza: 'pizza',
  burger: 'burger',
  japanese: 'sushi',
  sushi: 'sushi',
  ramen: 'ramen',
  korean: 'han-quoc',
  chicken: 'ga-ran',
  fried_chicken: 'ga-ran',
  seafood: 'hai-san',
  noodle: 'mi',
  hotpot: 'lau',
  barbecue: 'bbq',
  steak_house: 'bo-ne',
  coffee_shop: 'ca-phe',
  coffee: 'ca-phe',
  bubble_tea: 'tra-sua',
  tea: 'tra',
  ice_cream: 'kem',
  juice: 'sinh-to',
  sandwich: 'banh-mi',
  chinese: 'dimsum',
};

/**
 * Loại quán (snapshot `kind`) khi tên không gợi món. Cố ý KHÔNG có `restaurant`/`eatery`/`park`/`museum`/`play`:
 * một ảnh món chung chung cho quán không rõ món, hay ảnh công viên khác, dễ gây hiểu nhầm hơn bản đồ thu nhỏ.
 */
const KIND: Record<string, DishKey> = {
  cafe: 'ca-phe',
  tea: 'tra-sua',
  bar: 'cocktail',
  dessert: 'che',
  bakery: 'banh-ngot',
  fast_food: 'burger',
  karaoke: 'karaoke',
  cinema: 'rap-phim',
  supermarket: 'sieu-thi',
  mall: 'trung-tam-thuong-mai',
};

/** Chữ thường, GIỮ dấu (NFC), chỉ chữ/số, bọc khoảng trắng hai đầu để so theo ranh giới từ. */
function keepMarks(s: string): string {
  const t = s.normalize('NFC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
  return ` ${t} `;
}

/** Chữ thường, bỏ dấu, đ → d, chỉ a-z0-9. */
function fold(s: string): string {
  const t = s
    .toLowerCase()
    .replace(/\u0111/g, 'd') // đ
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
  return ` ${t} `;
}

const has = (hay: string, pat: string) => hay.includes(` ${pat} `);

function asciiMatch(folded: string, pat: string): boolean {
  if (ASCII_DENY.has(pat)) return false;
  if (ASCII_AT_START.has(pat)) return new RegExp(`^ (quan |tiem )?${pat} `).test(folded);
  return has(folded, pat);
}

// Chuẩn hoá luật một lần (cụm có dấu + bản bỏ dấu)
const COMPILED = RULES.map((r) => ({
  key: r.key,
  vi: (r.vi ?? []).map((v) => ({ marked: keepMarks(v).trim(), folded: fold(v).trim() })),
  en: (r.en ?? []).map((e) => fold(e).trim()),
}));

/** Khoá món của một quán, hoặc `null` (khi đó thẻ dùng bản đồ thu nhỏ như cũ). Theo thứ tự: tên → `cuisine` → `kind`. */
export function dishKeyFor(input: DishInput | null | undefined): DishKey | null {
  if (!input) return null;
  const name = input.name ?? '';
  if (name.trim()) {
    const marked = keepMarks(name);
    const folded = fold(name);
    // eslint-disable-next-line no-control-regex
    const asciiOnly = /^[\x00-\x7f]*$/.test(name);
    for (const r of COMPILED) {
      // Tên toàn ASCII chỉ so bản bỏ dấu (có chặn âm tiết mơ hồ) — kể cả cụm vốn không dấu như "cua", "kem"
      if (r.vi.some((v) => (asciiOnly ? asciiMatch(folded, v.folded) : has(marked, v.marked)))) return r.key;
      if (r.en.some((e) => has(folded, e))) return r.key;
    }
  }
  for (const c of (input.cuisine ?? '').split(';')) {
    const k = CUISINE[c.trim()];
    if (k) return k;
  }
  return (input.kind && KIND[input.kind]) || null;
}

let cache: DishData | null = null;
let loading: Promise<DishData> | null = null;

/** Nạp bằng import động → JSON thành chunk riêng, chỉ tải khi có thẻ quán cần ảnh. */
export function loadDishes(): Promise<DishData> {
  if (cache) return Promise.resolve(cache);
  loading ??= import('./dishes.json').then((m) => {
    cache = { photos: (m.default as unknown as DishData).photos ?? {} };
    return cache;
  });
  return loading;
}

/** Dữ liệu đã nạp, hoặc `null` nếu `loadDishes()` chưa xong. */
export function dishesLoaded(): DishData | null {
  return cache;
}

/** Băm chuỗi ổn định (FNV-1a 32 bit) để chọn biến thể ảnh. */
function hash(s: string): number {
  let h = 0x811c9dc5;
  for (let i = 0; i < s.length; i++) {
    h ^= s.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return h >>> 0;
}

/** Ảnh minh hoạ cho quán; `null` khi không đoán được món, món chưa có ảnh, hoặc manifest chưa nạp. */
export function dishPhoto(input: DishInput | null | undefined, data: DishData | null = cache): DishPhoto | null {
  if (!data || !input) return null;
  const key = dishKeyFor(input);
  if (!key) return null;
  const list = Object.prototype.hasOwnProperty.call(data.photos, key) ? data.photos[key] : undefined;
  if (!list || list.length === 0) return null;
  const pick = list[list.length === 1 ? 0 : hash(input.external_id || input.name || key) % list.length];
  return {
    key,
    src: `/dishes/${pick.file}`,
    thumb: `/dishes/${pick.thumb}`,
    author: pick.author,
    license: pick.license,
    href: pick.source_url || pick.license_url || null,
  };
}
