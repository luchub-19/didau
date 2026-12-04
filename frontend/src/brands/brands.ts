// Ảnh đại diện thương hiệu (gđ10 T-118, PLAN §4.3): manifest do `scripts/brand_images.py` sinh ra, nạp lười như bộ tuyển chọn.
// Ảnh nằm ở `public/brands/`; mỗi ảnh có tác giả + license (CC0/PD/CC-BY/CC-BY-SA) và PHẢI hiện ghi công ở trang chi tiết.

export interface BrandEntry {
  file: string;
  thumb: string;
  name: string;
  /** Q-id Wikidata; null khi ảnh được chọn tay (`brand_wikidata.json` mục `file`). */
  qid?: string | null;
  author: string;
  license: string;
  license_url?: string | null;
  source_url?: string | null;
}

export interface BrandData {
  brands: Record<string, BrandEntry>;
}

export interface BrandPhoto {
  src: string;
  thumb: string;
  name: string;
  author: string;
  license: string;
  /** Trang tệp trên Commons (hoặc URL license nếu thiếu); dùng cho liên kết ghi công. */
  href: string | null;
}

let cache: BrandData | null = null;
let loading: Promise<BrandData> | null = null;

/** Nạp bằng import động → JSON thành chunk riêng, chỉ tải khi có quán mang `brand_key`. */
export function loadBrands(): Promise<BrandData> {
  if (cache) return Promise.resolve(cache);
  loading ??= import('./brands.json').then((m) => {
    cache = { brands: (m.default as unknown as BrandData).brands ?? {} };
    return cache;
  });
  return loading;
}

/** Dữ liệu đã nạp, hoặc `null` nếu `loadBrands()` chưa xong. */
export function brandsLoaded(): BrandData | null {
  return cache;
}

/** Chuẩn hoá chữ không dấu, chữ thường, chỉ giữ chữ và số để so khớp tên thương hiệu. */
function foldBrandText(text: string): string {
  return text
    .replace(/đ/g, 'd')
    .replace(/Đ/g, 'D')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/**
 * Suy đoán `brand_key` từ tên quán theo ranh giới từ (khi quán thêm thủ công thiếu `brand_key`).
 * Ưu tiên tên thương hiệu khớp dài nhất; bỏ qua ứng viên < 3 ký tự để tránh trùng nhầm.
 */
export function matchBrandKeyByName(
  name: string | null | undefined,
  data: BrandData | null = cache,
): string | null {
  if (!name || !data) return null;
  const foldedName = foldBrandText(name);
  if (!foldedName) return null;

  let bestKey: string | null = null;
  let bestLen = 0;

  for (const [key, entry] of Object.entries(data.brands)) {
    const candidates = [foldBrandText(entry.name), foldBrandText(key.replace(/-/g, ' '))];
    for (const cand of candidates) {
      if (cand.length < 3) continue;
      const matched =
        foldedName === cand ||
        foldedName.startsWith(`${cand} `) ||
        foldedName.endsWith(` ${cand}`) ||
        foldedName.includes(` ${cand} `);
      if (matched && cand.length > bestLen) {
        bestLen = cand.length;
        bestKey = key;
      }
    }
  }

  return bestKey;
}

/** Ảnh của thương hiệu `brandKey`; `null` nếu thiếu khoá, chưa nạp, hoặc thương hiệu không có ảnh hợp lệ. */
export function brandPhoto(brandKey: string | null | undefined, data: BrandData | null = cache): BrandPhoto | null {
  if (!brandKey || !data) return null;
  const e = Object.prototype.hasOwnProperty.call(data.brands, brandKey) ? data.brands[brandKey] : undefined;
  if (!e) return null;
  return {
    src: `/brands/${e.file}`,
    thumb: `/brands/${e.thumb}`,
    name: e.name,
    author: e.author,
    license: e.license,
    href: e.source_url || e.license_url || null,
  };
}

function normBrandText(s: string): string {
  return s
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/đ/g, 'd')
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

/** Khớp ảnh thương hiệu theo tên quán kể cả khi quán tự thêm không có `brand_key` (VD: "Pizza Hut", "KFC", "Highlands Coffee"). */
export function brandPhotoByName(placeName: string | null | undefined, data: BrandData | null = cache): BrandPhoto | null {
  if (!placeName || !data) return null;
  const normName = normBrandText(placeName);
  if (!normName) return null;
  for (const [key, entry] of Object.entries(data.brands)) {
    const normBrand = normBrandText(entry.name || key.replace(/-/g, ' '));
    if (normBrand.length >= 3 && (normName.includes(normBrand) || normBrand.includes(normName))) {
      return brandPhoto(key, data);
    }
  }
  return null;
}
