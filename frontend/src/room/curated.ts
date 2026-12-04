import type { Place } from '../types';

/** Bộ dữ liệu quán tuyển chọn (DESIGN gđ5 §6 tầng 1). Schema + quy trình: `src/curated/README.md`. */
export const COLLECTION_CODES = ['view', 'latenight', 'date', 'cheap', 'local', 'chill'] as const;
export type CollectionCode = (typeof COLLECTION_CODES)[number];

export type PhotoKind = 'cover' | 'dish' | 'view';

/** Ghi công ảnh nguồn mở (Commons/Mapillary): CC-BY/CC-BY-SA bắt buộc hiện tác giả · license · link. */
export interface PhotoCredit {
  author: string;
  license: string;
  license_url?: string | null;
  source_url?: string | null;
  /** `"mapillary"` = ảnh đường phố (M2): dải ghi công đổi nhãn. Nguồn khác (osm/wikidata/geosearch) bỏ qua. */
  via?: string;
}

export interface CuratedPhoto {
  file: string;
  kind: PhotoKind;
  /** `"user"` (người dùng tự có quyền), `"commons"` (ứng viên T-119 đã duyệt) hoặc `"mapillary"` (M2); hai nguồn sau kèm `credit`. */
  source: string;
  credit?: PhotoCredit;
}

export interface CuratedEntry {
  id: string;
  wave: 1 | 2;
  external_id?: string | null;
  name: string;
  address: string;
  lat: number;
  lng: number;
  category: Place['category'];
  price_per_person: number;
  collections: CollectionCode[];
  intro: { vi: string; en: string };
  try: { vi: string[]; en: string[] };
  photos: CuratedPhoto[];
  hours_note?: { vi: string; en: string };
}

/** Ghi công đã gom sẵn cho giao diện: `href` = trang tệp trên Commons (hoặc URL license nếu thiếu). */
export interface CreditView {
  author: string;
  license: string;
  href: string | null;
  /** Chỉ có khi là ảnh đường phố Mapillary. */
  provider?: 'mapillary';
}

export interface CuratedPhotoUrls {
  kind: PhotoKind;
  src: string;
  thumb: string;
  credit?: CreditView;
}

/** Một ảnh tầng 2 (T-119, `scripts/place_photos.py`): ảnh Commons của đúng quán, khoá theo `external_id`. */
export interface OpenPhotoEntry extends PhotoCredit {
  file: string;
  thumb: string;
  /** Nguồn khớp: `osm` (thẻ OSM của quán) · `wikidata` (nhãn trùng tên) · `geosearch` (tên tệp chứa tên quán). */
  via: string;
}

export interface OpenPhotoUrls {
  src: string;
  thumb: string;
  credit: CreditView;
}

export interface CuratedData {
  places: CuratedEntry[];
  /** Tên file ảnh đã xử lý (do `scripts/curated_images.py` sinh); trình duyệt không liệt kê được thư mục. */
  files: ReadonlySet<string>;
  /** Tầng 2 (T-119): `external_id` → ảnh nguồn mở. Thiếu (dữ liệu test cũ) = không có tầng 2. */
  open?: Readonly<Record<string, readonly OpenPhotoEntry[]>>;
  /** Tầng 2 Mapillary (M3, `scripts/place_photos.py --mapillary-tier2`): `external_id` → `[id ảnh, tác giả]`. Gọn để chứa vài chục nghìn quán. */
  openMly?: Readonly<Record<string, readonly [string, string]>>;
}

/** Ảnh Mapillary lưu ở `public/place-photos/mly/<id>.webp`; license luôn CC BY-SA 4.0 nên manifest không nhắc lại. */
export const MAPILLARY_LICENSE = 'CC BY-SA 4.0';

/** Cờ build `VITE_ENABLE_MAPILLARY_PHOTOS=1`; tắt thì `open-mly.json` không được nạp và `openPhotos()` không trả ảnh Mapillary. */
export const MAPILLARY_PHOTOS_ENABLED: boolean = import.meta.env.VITE_ENABLE_MAPILLARY_PHOTOS === '1';

/** Ngưỡng khớp theo tên + toạ độ. */
export const MATCH_RADIUS_M = 50;

let cache: CuratedData | null = null;
let loading: Promise<CuratedData> | null = null;

/** Nạp bằng import động → JSON thành chunk riêng, không nằm trong entry bundle. */
export function loadCurated(): Promise<CuratedData> {
  if (cache) return Promise.resolve(cache);
  loading ??= Promise.all([
    import('../curated/hcm.json'),
    import('../curated/photos.json'),
    import('../curated/open.json'),
    // Ảnh Mapillary là backup (2026-12-04: chất lượng chưa đủ để trình bày) ⇒ chỉ nạp khi bật cờ, mặc định không đưa lên giao diện
    MAPILLARY_PHOTOS_ENABLED ? import('../curated/open-mly.json') : Promise.resolve(null),
  ]).then(([hcm, photos, open, openMly]) => {
    cache = {
      places: (hcm.default as unknown as { places: CuratedEntry[] }).places,
      files: new Set((photos.default as { files: string[] }).files),
      open: (open.default as unknown as { places?: Record<string, OpenPhotoEntry[]> }).places ?? {},
      openMly: (openMly?.default as unknown as { places?: Record<string, [string, string]> } | undefined)?.places ?? {},
    };
    return cache;
  });
  return loading;
}

/** Dữ liệu đã nạp, hoặc `null` nếu `loadCurated()` chưa xong. */
export function curatedLoaded(): CuratedData | null {
  return cache;
}

export function normalizeName(s: string): string {
  return s
    .normalize('NFD')
    .replace(/[̀-ͯ]/g, '')
    .replace(/\u0111/gi, 'd')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, ' ')
    .trim();
}

export function distanceM(aLat: number, aLng: number, bLat: number, bLng: number): number {
  const R = 6371000;
  const rad = (d: number) => (d * Math.PI) / 180;
  const dLat = rad(bLat - aLat);
  const dLng = rad(bLng - aLng);
  const h =
    Math.sin(dLat / 2) ** 2 + Math.cos(rad(aLat)) * Math.cos(rad(bLat)) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

type MatchInput = Pick<Place, 'name'> &
  Partial<Pick<Place, 'external_id' | 'latitude' | 'longitude'>>;

/** Khớp `external_id` trước; không có thì tên chuẩn hoá (bỏ dấu, chữ thường) + toạ độ ≤ 50 m. */
export function findCurated(place: MatchInput, data: CuratedData | null = cache): CuratedEntry | null {
  if (!data) return null;
  if (place.external_id) {
    const byId = data.places.find((e) => e.external_id === place.external_id);
    if (byId) return byId;
  }
  if (place.latitude == null || place.longitude == null) return null;
  const name = normalizeName(place.name);
  if (!name) return null;
  for (const e of data.places) {
    if (normalizeName(e.name) !== name) continue;
    if (distanceM(place.latitude, place.longitude, e.lat, e.lng) <= MATCH_RADIUS_M) return e;
  }
  return null;
}

export function curatedByCollection(
  code: CollectionCode,
  data: CuratedData | null = cache,
): CuratedEntry[] {
  return data ? data.places.filter((e) => e.collections.includes(code)) : [];
}

export function thumbFile(file: string): string {
  return file.replace(/\.webp$/, '.thumb.webp');
}

export function creditView(c: PhotoCredit): CreditView {
  const out: CreditView = { author: c.author, license: c.license, href: c.source_url || c.license_url || null };
  if (c.via === 'mapillary') out.provider = 'mapillary';
  return out;
}

/** Chỉ trả ảnh có trong manifest (file thật tồn tại); thiếu thì bỏ, tầng dưới lo. Ảnh Commons đã duyệt kèm ghi công. */
export function curatedPhotos(entry: CuratedEntry, data: CuratedData | null = cache): CuratedPhotoUrls[] {
  if (!data) return [];
  return entry.photos
    .filter((p) => data.files.has(p.file))
    .map((p) => {
      const out: CuratedPhotoUrls = { kind: p.kind, src: `/curated/${p.file}`, thumb: `/curated/${thumbFile(p.file)}` };
      if (p.credit) out.credit = creditView(p.credit);
      return out;
    });
}

/** Tầng 2 (T-119): ảnh nguồn mở của đúng quán theo `external_id`; chưa nạp/không có → []. Ảnh Commons trước, ảnh đường phố Mapillary sau. */
export function openPhotos(externalId: string | null | undefined, data: CuratedData | null = cache): OpenPhotoUrls[] {
  if (!externalId || !data) return [];
  const has = (o: object | undefined) => !!o && Object.prototype.hasOwnProperty.call(o, externalId);
  const commons = (has(data.open) ? data.open?.[externalId] : undefined) ?? [];
  const out: OpenPhotoUrls[] = commons.map((e) => ({
    src: `/place-photos/${e.file}`,
    thumb: `/place-photos/${e.thumb}`,
    credit: creditView(e),
  }));
  const mly = has(data.openMly) ? data.openMly?.[externalId] : undefined;
  if (mly) {
    const [id, author] = mly;
    out.push({
      src: `/place-photos/mly/${id}.webp`,
      thumb: `/place-photos/mly/${id}.thumb.webp`,
      credit: { author, license: MAPILLARY_LICENSE, href: `https://www.mapillary.com/app/?pKey=${id}`, provider: 'mapillary' },
    });
  }
  return out;
}
