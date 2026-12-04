import type {
  ExpressionSpecification,
  FilterSpecification,
  GeoJSONSource,
  Map as MapLibreMap,
  MapMouseEvent,
} from 'maplibre-gl';
import type { Poi, PlaceCategory } from '../../types';
import { viewportSnapshotRegion, type CityGuess } from '../../room/city';
import { useMapStore, type BrandFocus } from '../../store/useMapStore';
import {
  DOT_SIZE,
  ICON_SIZE,
  PIN_H,
  PIN_W,
  poiDotImage,
  poiIconImage,
  poiPinImage,
  registerPoiImages,
} from './poiIcons';

/*
 * Lớp quán của mình (T-101, MAP-POI §4): không gom cụm; ba lớp symbol trên một nguồn GeoJSON.
 *  - poi-dot: quán sắp tới `minzoom` (≤ zoom + 2) → chấm nhỏ không chữ, không chiếm chỗ chữ; từ z14.
 *  - poi-icon: zoom ≥ `minzoom` → vòng màu loại + icon theo kind + tên; chật thì bỏ chữ, quán điểm cao thắng.
 *  - poi-brand: chi nhánh của chuỗi đang xem ("Xem N chi nhánh", T-102) → icon + tên, bỏ qua `minzoom`, icon được
 *    chồng nhau để hiện ĐỦ mọi chi nhánh (chữ vẫn tránh va chạm).
 *  - poi-selected: quán đang chọn → ghim giọt nước, luôn hiện.
 * POI nền của style (lớp `source-layer = poi`) bị ẩn đúng các class mình có dữ liệu thay thế.
 */
export const POI_SOURCE = 'pois';
export const POI_DOT_LAYER = 'poi-dot';
export const POI_ICON_LAYER = 'poi-icon';
export const POI_BRAND_LAYER = 'poi-brand';
export const POI_SELECTED_LAYER = 'poi-selected';
const POI_LAYERS = [POI_SELECTED_LAYER, POI_BRAND_LAYER, POI_ICON_LAYER, POI_DOT_LAYER];

/** Quán thiếu `minzoom` coi như chỉ hiện từ z17. */
const DEFAULT_MINZOOM = 17;
/** Chấm nhỏ chỉ hiện khi zoom đủ sát (≥ z16) và trong 1 mức trước `minzoom` để tránh rối mắt khi zoom ra. */
export const DOT_LEAD_ZOOM = 1;
export const DOT_MIN_ZOOM = 16;
/** Vùng đệm (px) quanh điểm bấm: chấm chỉ 7px, ngón tay to hơn nhiều. */
const HIT_PADDING = 8;
/** Bán kính hình vẽ (px) và độ lệch tâm so với toạ độ quán (ghim neo ở mũi nên tâm đầu ghim nằm cao hơn). */
const HIT_SHAPE: Record<string, { r: number; dy: number }> = {
  [POI_SELECTED_LAYER]: { r: PIN_W / 2, dy: -(PIN_H - PIN_W / 2) },
  [POI_ICON_LAYER]: { r: ICON_SIZE / 2, dy: 0 },
  [POI_BRAND_LAYER]: { r: ICON_SIZE / 2, dy: 0 },
  [POI_DOT_LAYER]: { r: DOT_SIZE / 2, dy: 0 },
};

/**
 * Class/subclass của lớp `poi` (OpenMapTiles, style Liberty của OpenFreeMap) mà dữ liệu của mình thay thế.
 * Đọc từ tile thật 2026-11-15 (Q1, Q3, Thủ Đức, Q7, Tân Bình, Hoàn Kiếm — ghi ở MAP-POI §9). Giữ lại: chợ
 * (`grocery/marketplace`), bệnh viện, trường, tôn giáo, giao thông, khách sạn, ngân hàng, nhà hát, điểm tham quan,
 * sân chơi trẻ em, cửa hàng tiện lợi… làm mốc định hướng.
 */
export const BASEMAP_HIDDEN_POI_CLASSES = [
  'restaurant',
  'fast_food',
  'cafe',
  'bar',
  'beer',
  'ice_cream',
  'bakery',
  'cinema',
  'park',
  'museum',
  'theme_park',
  'water_park',
];
export const BASEMAP_HIDDEN_POI_SUBCLASSES = [
  'mall',
  'department_store',
  'supermarket',
  'coffee',
  'tea',
  'beverages',
  'pastry',
  'gallery',
  'arts_centre',
  'karaoke',
  'karaoke_box',
  'bowling_alley',
  'amusement_arcade',
  'escape_game',
];

/** Điều kiện giữ một POI nền: class/subclass không nằm trong nhóm mình thay thế. */
export const BASEMAP_POI_KEEP_FILTER: ExpressionSpecification = [
  '!',
  [
    'any',
    ['match', ['coalesce', ['get', 'class'], ''], BASEMAP_HIDDEN_POI_CLASSES, true, false],
    ['match', ['coalesce', ['get', 'subclass'], ''], BASEMAP_HIDDEN_POI_SUBCLASSES, true, false],
  ],
];

/** Lớp nền đã gắn điều kiện ẩn + lưu filter gốc để bật lại khi lia sang tỉnh ngoài HCM/HN. */
const hiddenApplied = new WeakMap<MapLibreMap, Set<string>>();
const originalBasemapFilters = new WeakMap<MapLibreMap, Map<string, FilterSpecification | undefined>>();
const loadedSnapshotCity = new WeakMap<MapLibreMap, CityGuess>();

/** Ẩn POI nền nhóm mình thay thế. Trả về id các lớp đã sửa. Style raster dự phòng không có lớp nào. */
export function hideBasemapPois(map: MapLibreMap): string[] {
  const done = hiddenApplied.get(map) ?? new Set<string>();
  hiddenApplied.set(map, done);
  const saved = originalBasemapFilters.get(map) ?? new Map<string, FilterSpecification | undefined>();
  originalBasemapFilters.set(map, saved);
  const changed: string[] = [];
  for (const layer of map.getStyle()?.layers ?? []) {
    if (layer.type !== 'symbol' || layer['source-layer'] !== 'poi' || done.has(layer.id)) continue;
    const orig = (map.getFilter(layer.id) ?? undefined) as FilterSpecification | undefined;
    if (!saved.has(layer.id)) saved.set(layer.id, orig);
    try {
      map.setFilter(
        layer.id,
        (orig ? ['all', orig, BASEMAP_POI_KEEP_FILTER] : BASEMAP_POI_KEEP_FILTER) as FilterSpecification,
      );
      done.add(layer.id);
      changed.push(layer.id);
    } catch (err) {
      console.warn('[PoiLayer] khong an duoc POI nen', layer.id, err);
    }
  }
  return changed;
}

/** Khôi phục POI nền (chỉ gọi khi khung nhìn nằm hoàn toàn ngoài vùng an toàn HCM & HN). */
export function showBasemapPois(map: MapLibreMap): void {
  const done = hiddenApplied.get(map);
  const saved = originalBasemapFilters.get(map);
  if (!done || !saved) return;
  for (const layerId of Array.from(done)) {
    if (!map.getLayer(layerId)) continue;
    try {
      const orig = saved.get(layerId);
      map.setFilter(layerId, orig ?? null);
      done.delete(layerId);
    } catch (err) {
      console.warn('[PoiLayer] khong bat lai duoc POI nen', layerId, err);
    }
  }
}

/** Nạp đúng GeoJSON snapshot HCM hoặc HN khi người dùng lia sang vùng đó. */
export function setPoiSnapshotCity(map: MapLibreMap, city: CityGuess): void {
  if (loadedSnapshotCity.get(map) === city) return;
  const src = map.getSource(POI_SOURCE) as GeoJSONSource | undefined;
  if (!src || typeof src.setData !== 'function') return;
  loadedSnapshotCity.set(map, city);
  src.setData(poiDataUrl(city));
}

const RESTORE_BASEMAP_DEBOUNCE_MS = 900;

/**
 * Đồng bộ lớp POI cho cả nước với ưu tiên tuyệt đối KHÔNG TRÙNG ở HCM & HN:
 * - Chạm vùng đệm HCM/HN (~28 km quanh biên): Ẩn POI nền NGAY LẬP TỨC (0 ms) + nạp snapshot tương ứng.
 * - Ra ngoài hoàn toàn cả 2 vùng đệm (Đà Nẵng, Cà Mau...): chờ ổn định 900 ms và kiểm tra lại một lần nữa
 *   trước khi bật lại POI nền.
 */
export function attachNationwidePoiSync(
  map: MapLibreMap,
  initialCity?: string | null,
): () => void {
  loadedSnapshotCity.set(map, (initialCity ?? 'HCM').toLowerCase() === 'hn' ? 'HN' : 'HCM');
  let restoreTimer: ReturnType<typeof setTimeout> | null = null;

  const getRegion = () => {
    const b = map.getBounds();
    return viewportSnapshotRegion({
      west: b.getWest(),
      south: b.getSouth(),
      east: b.getEast(),
      north: b.getNorth(),
    });
  };

  const syncNow = () => {
    const region = getRegion();
    if (region !== null) {
      if (restoreTimer !== null) {
        clearTimeout(restoreTimer);
        restoreTimer = null;
      }
      hideBasemapPois(map);
      setPoiSnapshotCity(map, region);
      return;
    }

    if (restoreTimer !== null) clearTimeout(restoreTimer);
    restoreTimer = setTimeout(() => {
      restoreTimer = null;
      // Kiểm tra lại trước khi mở POI nền — lỡ người dùng vừa lia ngược về HCM/HN thì giữ ẩn.
      const recheck = getRegion();
      if (recheck !== null) {
        hideBasemapPois(map);
        setPoiSnapshotCity(map, recheck);
        return;
      }
      showBasemapPois(map);
    }, RESTORE_BASEMAP_DEBOUNCE_MS);
  };

  syncNow();
  map.on('moveend', syncNow);
  const cleanup = () => {
    if (restoreTimer !== null) {
      clearTimeout(restoreTimer);
      restoreTimer = null;
    }
    map.off('moveend', syncNow);
  };
  map.on('remove', cleanup);
  return cleanup;
}

export function getCssColor(varName: string, fallback: string): string {
  if (typeof window === 'undefined' || typeof document === 'undefined') {
    return fallback;
  }
  const val = getComputedStyle(document.documentElement).getPropertyValue(varName).trim();
  if (!val) return fallback;
  if (/^\d+\s+\d+\s+\d+$/.test(val)) {
    return `rgb(${val})`;
  }
  return val;
}

export const CATEGORY_COLORS: Record<PlaceCategory, string> = {
  FOOD: '#C2410C',
  DRINK: '#047857',
  ENTERTAINMENT: '#7E22CE',
  SIGHTSEEING: '#1D4ED8',
  ACCOMMODATION: '#BE123C',
  SHOPPING: '#0F766E',
  OTHER: '#57534E',
};

export function getDynamicCategoryColors(): Record<PlaceCategory, string> {
  return {
    FOOD: getCssColor('--cat-food', '#C2410C'),
    DRINK: getCssColor('--cat-drink', '#047857'),
    ENTERTAINMENT: getCssColor('--cat-entertainment', '#7E22CE'),
    SIGHTSEEING: getCssColor('--cat-sightseeing', '#1D4ED8'),
    ACCOMMODATION: getCssColor('--cat-accommodation', '#BE123C'),
    SHOPPING: getCssColor('--cat-shopping', '#0F766E'),
    OTHER: getCssColor('--cat-other', '#57534E'),
  };
}

export function buildColorExpression(): ExpressionSpecification {
  const dynamicColors = getDynamicCategoryColors();
  return [
    'match',
    ['get', 'c'],
    ...Object.entries(dynamicColors).flat(),
    dynamicColors.OTHER,
  ] as unknown as ExpressionSpecification;
}

/*
 * Nguồn tĩnh cả TP (T-103): `database/frontend/data/places_{hcm,hn}.geojson` (Vite phục vụ tại `/data/`), mỗi điểm chỉ có `id, n(ame), k(ind), c(ategory),
 * z(minzoom), s(core)` — MapLibre tải + cắt tile trong worker, pan/zoom không gọi API. Ảnh icon/ghim/chấm suy từ
 * `k`/`c` bằng biểu thức (trùng khoá với `poiIconKey`: kind nếu có, không thì `c-<CATEGORY>`).
 */
const ICON_KEY: ExpressionSpecification = ['coalesce', ['get', 'k'], ['concat', 'c-', ['get', 'c']]];
const ICON_EXPR: ExpressionSpecification = ['concat', poiIconImage(''), ICON_KEY];
const PIN_EXPR: ExpressionSpecification = ['concat', poiPinImage(''), ICON_KEY];
/** `z` thiếu → chỉ hiện từ z17. */
const MINZOOM_EXPR: ExpressionSpecification = ['coalesce', ['get', 'z'], DEFAULT_MINZOOM];
const DOT_EXPR: ExpressionSpecification = ['concat', poiDotImage('' as PlaceCategory), ['get', 'c']];

/** Địa chỉ file GeoJSON tĩnh của thành phố (`HCM` | `HN`; lạ → HCM). */
export function poiDataUrl(city: string | null | undefined): string {
  const code = (city ?? 'HCM').toLowerCase() === 'hn' ? 'hn' : 'hcm';
  return `${import.meta.env.BASE_URL}data/places_${code}.geojson`;
}

/**
 * Bộ lọc bốn lớp theo quán đang chọn + chi nhánh của chuỗi đang xem + quán xem gần đây.
 * Mỗi quán chỉ vẽ ở một lớp: đang chọn → ghim; chi nhánh hoặc quán vừa xem gần đây → lớp nổi bật (bỏ qua `minzoom`);
 * còn lại theo `minzoom` (icon hoặc chấm khi zoom sát).
 */
export function poiLayerFilters(
  selectedId: string | null,
  brandIds: readonly string[] = [],
  excludeIds: readonly string[] = [],
  recentIds: readonly string[] = [],
): Record<string, FilterSpecification> {
  const id = selectedId ?? '';
  const notSelected: ExpressionSpecification = ['!=', ['get', 'id'], id];
  const inBrand: ExpressionSpecification = ['in', ['get', 'id'], ['literal', [...brandIds]]];
  const inRecent: ExpressionSpecification = ['in', ['get', 'id'], ['literal', [...recentIds]]];
  const inFeatured: ExpressionSpecification = ['any', inBrand, inRecent];
  const notFeatured: ExpressionSpecification = ['!', inFeatured];
  // Quán đã nằm trong phòng: lớp quán của phòng vẽ thay
  const notInRoom: ExpressionSpecification = ['!', ['in', ['get', 'id'], ['literal', [...excludeIds]]]];
  return {
    [POI_ICON_LAYER]: ['all', ['>=', ['zoom'], MINZOOM_EXPR], notSelected, notFeatured, notInRoom],
    [POI_DOT_LAYER]: [
      'all',
      ['>=', ['zoom'], DOT_MIN_ZOOM],
      ['<', ['zoom'], MINZOOM_EXPR],
      ['<=', MINZOOM_EXPR, ['+', ['zoom'], DOT_LEAD_ZOOM]],
      notSelected,
      notFeatured,
      notInRoom,
    ],
    [POI_BRAND_LAYER]: ['all', inFeatured, notSelected, notInRoom],
    [POI_SELECTED_LAYER]: ['==', ['get', 'id'], id],
  };
}

/** Trạng thái lọc của từng map (quán chọn đến từ MapView, chuỗi + quán vừa xem đến từ store — ghép một bộ lọc). */
const layerState = new WeakMap<
  MapLibreMap,
  { selected: string | null; brandIds: string[]; excludeIds: string[]; recentIds: string[] }
>();

function applyFilters(map: MapLibreMap): void {
  const st = layerState.get(map) ?? { selected: null, brandIds: [], excludeIds: [], recentIds: [] };
  const filters = poiLayerFilters(st.selected, st.brandIds, st.excludeIds, st.recentIds);
  for (const layer of POI_LAYERS) {
    if (map.getLayer(layer)) map.setFilter(layer, filters[layer]);
  }
}

/** Khung bao các chi nhánh; null khi không có quán nào. */
export function brandBounds(pois: readonly Pick<Poi, 'lat' | 'lng'>[]): [[number, number], [number, number]] | null {
  if (pois.length === 0) return null;
  let minLng = Infinity;
  let minLat = Infinity;
  let maxLng = -Infinity;
  let maxLat = -Infinity;
  for (const p of pois) {
    minLng = Math.min(minLng, p.lng);
    minLat = Math.min(minLat, p.lat);
    maxLng = Math.max(maxLng, p.lng);
    maxLat = Math.max(maxLat, p.lat);
  }
  return [
    [minLng, minLat],
    [maxLng, maxLat],
  ];
}

/** Đổi chuỗi đang xem: lọc lại các lớp và lia bản đồ bao trọn mọi chi nhánh (T-102). */
export function showBrandOnMap(map: MapLibreMap, focus: BrandFocus | null): void {
  const st = layerState.get(map) ?? { selected: null, brandIds: [], excludeIds: [], recentIds: [] };
  st.brandIds = focus ? focus.pois.map((p) => p.external_id) : [];
  layerState.set(map, st);
  applyFilters(map);
  const bounds = focus ? brandBounds(focus.pois) : null;
  if (!bounds) return;
  const el = map.getContainer();
  const narrow = el.clientWidth < 640;
  const reduce = typeof window !== 'undefined' && window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
  try {
    map.fitBounds(bounds, {
      // Trên: ô tìm nổi trên bản đồ; màn hẹp: danh sách/sheet che nửa dưới
      padding: { top: 120, left: 40, right: 40, bottom: narrow ? Math.round(el.clientHeight * 0.45) : 60 },
      maxZoom: 16,
      duration: reduce ? 0 : 800,
    });
  } catch (err) {
    console.warn('[PoiLayer] khong lia duoc toi chuoi', err);
  }
}

const MAP_COLORS = { category: CATEGORY_COLORS, surface: '#FFFFFF' };

const DARK_CATEGORY_COLORS: Record<PlaceCategory, string> = {
  FOOD: '#FB923C',
  DRINK: '#34D399',
  ENTERTAINMENT: '#C084FC',
  SIGHTSEEING: '#60A5FA',
  ACCOMMODATION: '#FB7185',
  SHOPPING: '#2DD4BF',
  OTHER: '#CBD5E1',
};

const POI_LABEL_LAYERS = [POI_ICON_LAYER, POI_BRAND_LAYER, POI_SELECTED_LAYER] as const;

/** Màu chữ tên quán theo category & theme. */
function mapTextColor(theme: 'light' | 'dark' = 'light'): ExpressionSpecification {
  const palette = theme === 'dark' ? DARK_CATEGORY_COLORS : CATEGORY_COLORS;
  return [
    'match',
    ['get', 'c'],
    ...Object.entries(palette).flat(),
    palette.OTHER,
  ] as unknown as ExpressionSpecification;
}

export interface InstallPoiLayerOptions {
  /** Thành phố của phòng → chọn file GeoJSON tĩnh (mặc định HCM). */
  city?: string | null;
  /** Lớp nằm trên (quán của phòng): bấm trúng lớp này thì nhường, không mở thẻ POI. */
  yieldTo?: string[];
  /** Theme hiện tại để màu chữ/viền quán đúng ngay từ frame đầu. */
  theme?: 'light' | 'dark';
}

export function installPoiLayer(
  map: MapLibreMap,
  onSelect: (externalId: string) => void,
  options: InstallPoiLayerOptions = {},
): void {
  hideBasemapPois(map);
  const theme = options.theme ?? 'light';
  const colors = MAP_COLORS;
  registerPoiImages(map, colors);

  map.addSource(POI_SOURCE, { type: 'geojson', data: poiDataUrl(options.city) });
  const filters = poiLayerFilters(null);
  const textColor = mapTextColor(theme);
  const haloColor = theme === 'dark' ? '#0F172A' : colors.surface;

  map.addLayer({
    id: POI_DOT_LAYER,
    type: 'symbol',
    source: POI_SOURCE,
    minzoom: DOT_MIN_ZOOM,
    filter: filters[POI_DOT_LAYER],
    layout: {
      'symbol-sort-key': ['-', 0, ['get', 's']],
      'icon-image': DOT_EXPR,
      'icon-padding': 4,
      'icon-allow-overlap': false,
      'icon-ignore-placement': false,
    },
  });

  map.addLayer({
    id: POI_ICON_LAYER,
    type: 'symbol',
    source: POI_SOURCE,
    filter: filters[POI_ICON_LAYER],
    layout: {
      'symbol-sort-key': ['-', 0, ['get', 's']],
      'icon-image': ICON_EXPR,
      // Zoom ra xa: khoảng đệm lớn → chỉ giữ các quán trọng điểm điểm cao; zoom sát mới hiện chi tiết dần
      'icon-padding': ['interpolate', ['linear'], ['zoom'], 12, 28, 13, 24, 14, 18, 15, 11, 16, 4, 17, 1],
      'text-field': ['get', 'n'],
      'text-font': ['Noto Sans Bold'],
      'text-size': ['step', ['zoom'], 12, 16, 13],
      'text-max-width': 8,
      'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
      'text-radial-offset': 1.05,
      'text-justify': 'auto',
      'text-padding': ['interpolate', ['linear'], ['zoom'], 12, 8, 14, 6, 15, 4, 16, 2],
      'text-optional': true,
    },
    paint: {
      'text-color': textColor,
      'text-halo-color': haloColor,
      'text-halo-width': 1.5,
    },
  });

  map.addLayer({
    id: POI_BRAND_LAYER,
    type: 'symbol',
    source: POI_SOURCE,
    filter: filters[POI_BRAND_LAYER],
    layout: {
      'symbol-sort-key': ['-', 0, ['get', 's']],
      'icon-image': ICON_EXPR,
      'icon-allow-overlap': true,
      'text-field': ['get', 'n'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 12,
      'text-max-width': 8,
      'text-variable-anchor': ['left', 'right', 'top', 'bottom'],
      'text-radial-offset': 1.05,
      'text-justify': 'auto',
      'text-padding': 2,
      'text-optional': true,
    },
    paint: {
      'text-color': textColor,
      'text-halo-color': haloColor,
      'text-halo-width': 1.5,
    },
  });

  map.addLayer({
    id: POI_SELECTED_LAYER,
    type: 'symbol',
    source: POI_SOURCE,
    filter: filters[POI_SELECTED_LAYER],
    layout: {
      'icon-image': PIN_EXPR,
      'icon-anchor': 'bottom',
      'icon-allow-overlap': true,
      'text-field': ['get', 'n'],
      'text-font': ['Noto Sans Bold'],
      'text-size': 14,
      'text-max-width': 10,
      'text-anchor': 'left',
      // Tên bên phải đầu ghim (ghim 30×38, neo ở mũi)
      'text-offset': [1.15, -1.35],
      'text-allow-overlap': true,
    },
    paint: {
      'text-color': textColor,
      'text-halo-color': haloColor,
      'text-halo-width': 2,
    },
  });

  const yieldTo = options.yieldTo ?? [];
  const hitAt = (e: MapMouseEvent): string | undefined => {
    const layers = POI_LAYERS.filter((l) => map.getLayer(l));
    if (layers.length === 0) return undefined;
    const { x, y } = e.point;
    const box: [[number, number], [number, number]] = [
      [x - HIT_PADDING, y - HIT_PADDING],
      [x + HIT_PADDING, y + HIT_PADDING],
    ];
    const hits = map.queryRenderedFeatures(box, { layers });
    if (hits.length === 0) return undefined;
    // Chọn hình gần điểm bấm nhất tính tới MÉP hình (icon to thắng chấm khi bấm trúng icon, nhưng bấm sát chấm
    // cạnh một icon thì ra chấm); hoà thì ghim > icon > chấm
    const rank = (layer: string) => POI_LAYERS.indexOf(layer);
    const gap = (f: (typeof hits)[number]) => {
      const [lng, lat] = (f.geometry as GeoJSON.Point).coordinates;
      const p = map.project([lng, lat]);
      const shape = HIT_SHAPE[f.layer.id] ?? { r: 0, dy: 0 };
      return Math.max(0, Math.hypot(p.x - x, p.y + shape.dy - y) - shape.r);
    };
    hits.sort((a, b) => gap(a) - gap(b) || rank(a.layer.id) - rank(b.layer.id));
    return hits[0].properties?.id as string | undefined;
  };

  map.on('click', (e) => {
    const above = yieldTo.filter((l) => map.getLayer(l));
    if (above.length > 0 && map.queryRenderedFeatures(e.point, { layers: above }).length > 0) return;
    const id = hitAt(e);
    if (id) onSelect(id);
  });

  // Chuỗi đang xem & quán vừa xem nằm trong store; lớp tự theo dõi để không cần nối qua MapView
  let lastFocus = useMapStore.getState().brandFocus;
  let lastRecent = useMapStore.getState().recentPoiIds;
  layerState.set(map, { selected: null, brandIds: [], excludeIds: [], recentIds: [...lastRecent] });
  if (lastFocus) showBrandOnMap(map, lastFocus);
  else if (lastRecent.length > 0) applyFilters(map);
  const unsubscribe = useMapStore.subscribe((state) => {
    if (state.brandFocus !== lastFocus) {
      lastFocus = state.brandFocus;
      showBrandOnMap(map, lastFocus);
    }
    if (state.recentPoiIds !== lastRecent) {
      lastRecent = state.recentPoiIds;
      const st = layerState.get(map) ?? { selected: null, brandIds: [], excludeIds: [], recentIds: [] };
      st.recentIds = [...lastRecent];
      layerState.set(map, st);
      applyFilters(map);
    }
  });
  map.on('remove', unsubscribe);

  let hovering = false;
  map.on('mousemove', (e) => {
    const over = hitAt(e) !== undefined;
    if (over === hovering) return;
    hovering = over;
    map.getCanvas().style.cursor = over ? 'pointer' : '';
  });
}

/** Quán đã nằm trong phòng thì lớp quán nền bỏ qua (lớp quán của phòng vẽ thay); lọc phía GPU, không đụng nguồn. */
export function setRoomExcluded(map: MapLibreMap, ids: ReadonlySet<string>): void {
  const st = layerState.get(map) ?? { selected: null, brandIds: [], excludeIds: [], recentIds: [] };
  st.excludeIds = [...ids];
  layerState.set(map, st);
  applyFilters(map);
}

export function highlightPoi(map: MapLibreMap, externalId: string | null): void {
  const st = layerState.get(map) ?? { selected: null, brandIds: [], excludeIds: [], recentIds: [] };
  st.selected = externalId;
  layerState.set(map, st);
  applyFilters(map);
}

/** Cập nhật màu chữ và viền halo tên quán khi đổi theme sáng/tối. */
export function updatePoiLayerTheme(map: MapLibreMap, theme: 'light' | 'dark' = 'light'): void {
  const textColor = mapTextColor(theme);
  const haloColor = theme === 'dark' ? '#0F172A' : '#FFFFFF';
  for (const layerId of POI_LABEL_LAYERS) {
    if (!map.getLayer(layerId)) continue;
    map.setPaintProperty(layerId, 'text-color', textColor);
    map.setPaintProperty(layerId, 'text-halo-color', haloColor);
  }
}
