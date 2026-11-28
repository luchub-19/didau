// Bản đồ thu nhỏ quanh quán (T-117, docs/phase10/PLAN.md §4.2): tầng ảnh đáy, luôn có khi quán có toạ độ.
// Một MapLibre ẩn dùng chung vẽ lần lượt từng ô → blob WebP → object URL; cache bộ nhớ + IndexedDB.
// Map ẩn chỉ tạo khi có việc, huỷ sau 10 s rảnh (giải phóng WebGL context); tab ẩn thì dừng hàng đợi.
// Phần hàng đợi nhận phụ thuộc qua tham số (renderer, kho, URL, visibility) để test bằng node, không cần WebGL.
import { useCallback, useEffect, useState } from 'react';
import type { LayerSpecification, StyleSpecification } from 'maplibre-gl';
import { MAP_STYLE_URL } from '../config';
import { CATEGORY_COLORS } from '../components/map/PoiLayer';
import { getMotionTier } from '../motion/useMotionTier';
import { useTheme, type ResolvedTheme } from '../theme/useTheme';
import type { PlaceCategory } from '../types';

/** Tăng khi đổi style/ghim/zoom để cache cũ không còn trúng. */
export const THUMB_STYLE_VERSION = 2;
/** Zoom 16 ≈ thấy 2–3 dãy phố quanh quán (G1 câu 3 chốt lại). */
export const THUMB_ZOOM = 16;
/** Rảnh bao lâu thì huỷ map ẩn. */
export const IDLE_DESTROY_MS = 10_000;
/** Chờ `idle` tối đa (gạch tải chậm/lỗi) trước khi bỏ ô đó. */
export const RENDER_TIMEOUT_MS = 8_000;
/** Số object URL giữ trong bộ nhớ; quá thì thu hồi cái cũ nhất. */
export const MEMORY_CACHE_LIMIT = 300;
/** Ô trong IndexedDB cũ hơn mức này bị dọn khi mở kho. */
export const STORE_MAX_AGE_MS = 30 * 24 * 3600 * 1000;

export interface ThumbJob {
  lat: number;
  lng: number;
  /** Cỡ CSS px của ô (thẻ 72–84 px, thẻ gợi ý 200×150, trang chi tiết 480×270). */
  width: number;
  height: number;
  theme: ResolvedTheme;
  category: PlaceCategory;
  /** min(devicePixelRatio, 2). */
  dpr: number;
}

/** Khoá cache: toạ độ làm tròn 5 số (~1 m), theme, cỡ, DPR, loại (màu ghim), phiên bản style. */
export function thumbKey(job: ThumbJob): string {
  return [
    `v${THUMB_STYLE_VERSION}`,
    job.lat.toFixed(5),
    job.lng.toFixed(5),
    job.theme,
    `${Math.round(job.width)}x${Math.round(job.height)}@${job.dpr}`,
    job.category,
  ].join('|');
}

// ── Style rút gọn từ liberty ─────────────────────────────────────────────────────────────────────

/** Bỏ: nhãn/POI/biển số (symbol — ô nhỏ không đọc được chữ), toà nhà 3D, ảnh nổi địa hình, ranh giới, mẫu tô. */
const DROP_TYPES = new Set(['symbol', 'fill-extrusion', 'raster', 'hillshade', 'heatmap']);
const DROP_ID = /^(boundary|road_area_pattern)/;
/** Lớp tô bằng ảnh mẫu cần sprite (đã bỏ) → bỏ luôn, kẻo MapLibre báo thiếu ảnh. */
const PATTERN_PROPS = ['fill-pattern', 'line-pattern', 'background-pattern', 'fill-extrusion-pattern'];
const usesPattern = (l: LayerSpecification) => {
  const paint = ('paint' in l && l.paint) || {};
  return PATTERN_PROPS.some((k) => k in paint);
};

/** Bảng màu tối cho nền bản đồ thu nhỏ (thẻ nằm trên nền theme tối, G1 câu 2). Chỉ là dữ liệu style. */
const DARK = {
  background: '#1c1a19',
  water: '#1f3347',
  green: '#22301f',
  landuse: '#24211f',
  building: '#33302d',
  roadMinor: '#45403b',
  roadMajor: '#5b5146',
  casing: '#2a2624',
  rail: '#3a3633',
};

function darkColor(layer: LayerSpecification): string | null {
  const id = layer.id;
  const src = 'source-layer' in layer ? layer['source-layer'] : undefined;
  if (layer.type === 'background') return DARK.background;
  if (src === 'water' || src === 'waterway') return DARK.water;
  if (src === 'park' || /landcover_(wood|grass|wetland)/.test(id)) return DARK.green;
  if (src === 'landuse' || src === 'landcover' || src === 'aeroway') return DARK.landuse;
  if (src === 'building') return DARK.building;
  if (src === 'transportation') {
    if (/casing/.test(id)) return DARK.casing;
    if (/rail/.test(id)) return DARK.rail;
    if (/motorway|trunk|primary|secondary|tertiary|link/.test(id)) return DARK.roadMajor;
    return DARK.roadMinor;
  }
  return null;
}

/**
 * Style cho map ẩn: giữ đường, nước, công viên, toà nhà (2D); bỏ chữ + sprite + glyphs (không tải font/icon).
 * Theme tối thay màu tô/nét theo nhóm lớp. Hàm thuần — test bằng style giả.
 */
export function thumbStyle(base: StyleSpecification, theme: ResolvedTheme): StyleSpecification {
  const layers = base.layers
    .filter((l) => !DROP_TYPES.has(l.type) && !DROP_ID.test(l.id) && !usesPattern(l))
    .map((l): LayerSpecification => {
      if (theme !== 'dark') return l;
      const color = darkColor(l);
      if (!color) return l;
      const paint = { ...(('paint' in l && l.paint) || {}) } as Record<string, unknown>;
      if (l.type === 'background') paint['background-color'] = color;
      else if (l.type === 'fill') {
        paint['fill-color'] = color;
        delete paint['fill-outline-color'];
        delete paint['fill-pattern'];
      } else if (l.type === 'line') paint['line-color'] = color;
      return { ...l, paint } as LayerSpecification;
    });
  const rasterSources = new Set(
    Object.entries(base.sources)
      .filter(([, s]) => s.type === 'raster' || s.type === 'raster-dem')
      .map(([k]) => k),
  );
  const sources = Object.fromEntries(Object.entries(base.sources).filter(([k]) => !rasterSources.has(k)));
  const rest: StyleSpecification = { ...base };
  delete rest.sprite;
  delete rest.glyphs;
  delete rest.terrain;
  return { ...rest, sources, layers };
}

// ── Hàng đợi ─────────────────────────────────────────────────────────────────────────────────────

export interface ThumbRenderer {
  /** Vẽ một ô (đã có ghim) → blob ảnh. */
  render(job: ThumbJob): Promise<Blob>;
  /** Huỷ map, giải phóng WebGL context. */
  destroy(): void;
}

export interface ThumbStore {
  get(key: string): Promise<Blob | undefined>;
  put(key: string, blob: Blob): Promise<void>;
}

export interface ThumbQueueDeps {
  /** Tạo renderer (map ẩn). Lỗi (không WebGL, style không tải được) → mọi ô về null (icon) cả phiên. */
  openRenderer(): Promise<ThumbRenderer>;
  store: ThumbStore;
  createUrl(blob: Blob): string;
  revokeUrl(url: string): void;
  /** Tab đang ẩn → không vẽ; `onVisible` gọi lại khi tab hiện. */
  isHidden(): boolean;
  onVisibilityChange(cb: () => void): void;
  setTimer(cb: () => void, ms: number): unknown;
  clearTimer(handle: unknown): void;
  memoryLimit?: number;
}

type Listener = (url: string | null) => void;

const now = () => (typeof performance !== 'undefined' ? performance.now() : Date.now());

interface Pending {
  key: string;
  job: ThumbJob;
  listeners: Set<Listener>;
  /** Đã qua bước tra IndexedDB và nằm trong hàng đợi vẽ. */
  queued: boolean;
}

export interface ThumbQueueStats {
  rendered: number;
  storeHits: number;
  memoryHits: number;
  failed: number;
  mapsCreated: number;
  mapsDestroyed: number;
  /** Tổng/lớn nhất thời gian vẽ một ô (ms, không tính lần tạo map) — để đo T-121. */
  renderMsTotal: number;
  renderMsMax: number;
  /** Thời gian tạo map ẩn gần nhất (tải style + WebGL), ms. */
  openMs: number;
}

export class ThumbQueue {
  private readonly deps: ThumbQueueDeps;
  private readonly memory = new Map<string, string>();
  private readonly pending = new Map<string, Pending>();
  private readonly queue: string[] = [];
  private renderer: ThumbRenderer | null = null;
  private opening: Promise<ThumbRenderer> | null = null;
  private broken = false;
  private running = false;
  private idleTimer: unknown = null;
  readonly stats: ThumbQueueStats = {
    rendered: 0,
    storeHits: 0,
    memoryHits: 0,
    failed: 0,
    mapsCreated: 0,
    mapsDestroyed: 0,
    renderMsTotal: 0,
    renderMsMax: 0,
    openMs: 0,
  };

  constructor(deps: ThumbQueueDeps) {
    this.deps = deps;
    deps.onVisibilityChange(() => {
      if (!deps.isHidden()) void this.pump();
    });
  }

  /** URL đã có trong bộ nhớ (vẽ ngay ở lần render đầu, không nháy icon). */
  peek(job: ThumbJob): string | null {
    return this.memory.get(thumbKey(job)) ?? null;
  }

  /** Map ẩn đang sống không (test + đo). */
  get hasMap(): boolean {
    return this.renderer !== null;
  }

  /**
   * Xin ảnh cho một ô. `cb` nhận URL (hoặc null khi không vẽ được → giữ icon). Trả hàm huỷ: ô rời khung nhìn
   * trước khi tới lượt thì bị bỏ khỏi hàng đợi (thẻ đang thấy luôn được ưu tiên).
   */
  request(job: ThumbJob, cb: Listener): () => void {
    const key = thumbKey(job);
    const hit = this.memory.get(key);
    if (hit) {
      this.stats.memoryHits += 1;
      this.touch(key, hit);
      cb(hit);
      return () => undefined;
    }
    if (this.broken) {
      cb(null);
      return () => undefined;
    }
    let p = this.pending.get(key);
    if (!p) {
      p = { key, job, listeners: new Set(), queued: false };
      this.pending.set(key, p);
      void this.lookup(p);
    }
    p.listeners.add(cb);
    const entry = p;
    return () => {
      entry.listeners.delete(cb);
      if (entry.listeners.size === 0 && this.pending.get(key) === entry) {
        this.pending.delete(key);
        const i = this.queue.indexOf(key);
        if (i >= 0) this.queue.splice(i, 1);
      }
    };
  }

  /** Bước 1: tra IndexedDB (không cần map). Trượt thì vào hàng đợi vẽ. */
  private async lookup(p: Pending): Promise<void> {
    let blob: Blob | undefined;
    try {
      blob = await this.deps.store.get(p.key);
    } catch {
      blob = undefined;
    }
    if (this.pending.get(p.key) !== p) return; // đã huỷ trong lúc chờ
    if (this.broken && !blob) {
      this.pending.delete(p.key);
      p.listeners.forEach((l) => l(null));
      return;
    }
    if (blob) {
      this.stats.storeHits += 1;
      this.finish(p, blob);
      return;
    }
    p.queued = true;
    this.queue.push(p.key);
    void this.pump();
  }

  private async pump(): Promise<void> {
    if (this.running || this.broken) return;
    if (this.queue.length === 0) {
      this.scheduleDestroy();
      return;
    }
    if (this.deps.isHidden()) return;
    this.running = true;
    this.cancelDestroy();
    try {
      const renderer = await this.ensureRenderer();
      while (this.queue.length > 0 && !this.deps.isHidden()) {
        const key = this.queue.shift() as string;
        const p = this.pending.get(key);
        if (!p) continue;
        try {
          const t0 = now();
          const blob = await renderer.render(p.job);
          const ms = now() - t0;
          this.stats.rendered += 1;
          this.stats.renderMsTotal += ms;
          this.stats.renderMsMax = Math.max(this.stats.renderMsMax, ms);
          void this.deps.store.put(key, blob).catch(() => undefined);
          if (this.pending.get(key) === p) this.finish(p, blob);
          else this.remember(key, this.deps.createUrl(blob));
        } catch {
          this.stats.failed += 1;
          if (this.pending.get(key) === p) {
            this.pending.delete(key);
            p.listeners.forEach((l) => l(null));
          }
        }
      }
    } catch {
      // Không tạo được map (WebGL/style) → cả phiên dùng icon
      this.broken = true;
      const all = [...this.pending.values()];
      this.pending.clear();
      this.queue.length = 0;
      all.forEach((p) => p.listeners.forEach((l) => l(null)));
    } finally {
      this.running = false;
    }
    if (this.queue.length > 0 && !this.deps.isHidden()) void this.pump();
    else if (this.queue.length === 0) this.scheduleDestroy();
  }

  private async ensureRenderer(): Promise<ThumbRenderer> {
    if (this.renderer) return this.renderer;
    if (!this.opening) {
      const t0 = now();
      this.opening = this.deps.openRenderer().then(
        (r) => {
          this.stats.mapsCreated += 1;
          this.stats.openMs = now() - t0;
          this.renderer = r;
          this.opening = null;
          return r;
        },
        (err) => {
          this.opening = null;
          throw err;
        },
      );
    }
    return this.opening;
  }

  private scheduleDestroy(): void {
    if (!this.renderer || this.idleTimer !== null) return;
    this.idleTimer = this.deps.setTimer(() => {
      this.idleTimer = null;
      if (this.running || this.queue.length > 0 || !this.renderer) return;
      this.renderer.destroy();
      this.renderer = null;
      this.stats.mapsDestroyed += 1;
    }, IDLE_DESTROY_MS);
  }

  private cancelDestroy(): void {
    if (this.idleTimer === null) return;
    this.deps.clearTimer(this.idleTimer);
    this.idleTimer = null;
  }

  private finish(p: Pending, blob: Blob): void {
    this.pending.delete(p.key);
    const url = this.deps.createUrl(blob);
    this.remember(p.key, url);
    p.listeners.forEach((l) => l(url));
  }

  private remember(key: string, url: string): void {
    const old = this.memory.get(key);
    if (old && old !== url) this.deps.revokeUrl(old);
    this.memory.delete(key);
    this.memory.set(key, url);
    const limit = this.deps.memoryLimit ?? MEMORY_CACHE_LIMIT;
    while (this.memory.size > limit) {
      const [oldestKey, oldestUrl] = this.memory.entries().next().value as [string, string];
      this.memory.delete(oldestKey);
      this.deps.revokeUrl(oldestUrl);
    }
  }

  /** LRU: dùng lại thì đưa về cuối. */
  private touch(key: string, url: string): void {
    this.memory.delete(key);
    this.memory.set(key, url);
  }
}

// ── Renderer thật: MapLibre ẩn + ghim canvas 2D ──────────────────────────────────────────────────

let baseStylePromise: Promise<StyleSpecification> | null = null;
function loadBaseStyle(): Promise<StyleSpecification> {
  if (!baseStylePromise) {
    baseStylePromise = fetch(MAP_STYLE_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`style ${r.status}`);
        return r.json() as Promise<StyleSpecification>;
      })
      .catch((err) => {
        baseStylePromise = null;
        throw err;
      });
  }
  return baseStylePromise;
}

/** Ghim giọt nước màu loại (giống bảng màu `PoiLayer`), mũi ghim đúng tâm ô. */
export function drawPin(ctx: CanvasRenderingContext2D, cx: number, cy: number, scale: number, color: string): void {
  const r = 7 * scale;
  const h = 20 * scale;
  ctx.save();
  ctx.beginPath();
  ctx.moveTo(cx, cy);
  ctx.bezierCurveTo(cx - r * 0.4, cy - h * 0.45, cx - r, cy - h + r * 1.1, cx - r, cy - h + r);
  ctx.arc(cx, cy - h + r, r, Math.PI, 0);
  ctx.bezierCurveTo(cx + r, cy - h + r * 1.1, cx + r * 0.4, cy - h * 0.45, cx, cy);
  ctx.closePath();
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 3 * scale;
  ctx.shadowOffsetY = 1 * scale;
  ctx.fillStyle = color;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.lineWidth = 2 * scale;
  ctx.strokeStyle = '#ffffff';
  ctx.stroke();
  ctx.beginPath();
  ctx.arc(cx, cy - h + r, r * 0.38, 0, Math.PI * 2);
  ctx.fillStyle = '#ffffff';
  ctx.fill();
  ctx.restore();
}

/** Ô nhỏ thì ghim nhỏ lại để không che hết phố. */
const pinScale = (cssW: number, cssH: number) => (Math.min(cssW, cssH) < 120 ? 1 : 1.2);

async function openMapRenderer(): Promise<ThumbRenderer> {
  const [maplibre, base] = await Promise.all([import('maplibre-gl'), loadBaseStyle()]);
  const styles: Partial<Record<ResolvedTheme, StyleSpecification>> = {};
  const styleFor = (theme: ResolvedTheme) => (styles[theme] ??= thumbStyle(base, theme));

  const container = document.createElement('div');
  container.setAttribute('aria-hidden', 'true');
  container.dataset.testid = 'map-thumb-renderer';
  // Ngoài màn hình nhưng vẫn trong DOM (MapLibre cần kích thước thật); không nhận con trỏ
  Object.assign(container.style, {
    position: 'fixed',
    left: '-10000px',
    top: '0',
    width: '84px',
    height: '84px',
    pointerEvents: 'none',
    opacity: '0',
    contain: 'strict',
  });
  document.body.appendChild(container);

  let theme: ResolvedTheme = 'light';
  let dpr = 1;
  let map: import('maplibre-gl').Map;
  try {
    map = new maplibre.Map({
      container,
      style: styleFor(theme),
      center: [106.7, 10.77],
      zoom: THUMB_ZOOM,
      interactive: false,
      attributionControl: false,
      preserveDrawingBuffer: true,
      fadeDuration: 0,
      pixelRatio: dpr,
      trackResize: false,
      renderWorldCopies: false,
    });
  } catch (err) {
    container.remove();
    throw err;
  }
  await new Promise<void>((resolve, reject) => {
    const t = setTimeout(() => reject(new Error('style timeout')), RENDER_TIMEOUT_MS);
    map.once('load', () => {
      clearTimeout(t);
      resolve();
    });
    map.once('error', (e) => {
      // Lỗi gạch lẻ không làm hỏng renderer; chỉ lỗi trước `load` (style/WebGL) mới tính
      if (!map.loaded()) {
        clearTimeout(t);
        reject(e.error ?? new Error('map error'));
      }
    });
  }).catch((err) => {
    map.remove();
    container.remove();
    throw err;
  });

  const waitIdle = () =>
    new Promise<void>((resolve, reject) => {
      const t = setTimeout(() => reject(new Error('idle timeout')), RENDER_TIMEOUT_MS);
      map.once('idle', () => {
        clearTimeout(t);
        resolve();
      });
      map.triggerRepaint();
    });

  return {
    async render(job) {
      if (job.theme !== theme) {
        theme = job.theme;
        map.setStyle(styleFor(theme), { diff: true });
      }
      if (job.dpr !== dpr) {
        dpr = job.dpr;
        map.setPixelRatio(dpr);
      }
      const w = `${Math.round(job.width)}px`;
      const h = `${Math.round(job.height)}px`;
      if (container.style.width !== w || container.style.height !== h) {
        container.style.width = w;
        container.style.height = h;
        map.resize();
      }
      map.jumpTo({ center: [job.lng, job.lat], zoom: THUMB_ZOOM, bearing: 0, pitch: 0 });
      await waitIdle();
      const src = map.getCanvas();
      const out = document.createElement('canvas');
      out.width = src.width;
      out.height = src.height;
      const ctx = out.getContext('2d');
      if (!ctx) throw new Error('2d context');
      ctx.drawImage(src, 0, 0);
      drawPin(
        ctx,
        out.width / 2,
        out.height / 2,
        pinScale(job.width, job.height) * dpr,
        CATEGORY_COLORS[job.category] ?? CATEGORY_COLORS.OTHER,
      );
      return new Promise<Blob>((resolve, reject) =>
        out.toBlob((b) => (b ? resolve(b) : reject(new Error('toBlob'))), 'image/webp', 0.82),
      );
    },
    destroy() {
      map.remove();
      container.remove();
    },
  };
}

// ── Kho IndexedDB (hỏng thì chỉ mất cache) ───────────────────────────────────────────────────────

const DB_NAME = 'didau-map-thumbs';
const DB_STORE = 'thumbs';

export function createIdbStore(idb: IDBFactory | undefined = globalThis.indexedDB): ThumbStore {
  let dbPromise: Promise<IDBDatabase | null> | null = null;
  const open = (): Promise<IDBDatabase | null> => {
    if (!dbPromise) {
      dbPromise = new Promise((resolve) => {
        try {
          if (!idb) return resolve(null);
          const req = idb.open(DB_NAME, 1);
          req.onupgradeneeded = () => req.result.createObjectStore(DB_STORE);
          req.onsuccess = () => {
            const db = req.result;
            prune(db);
            resolve(db);
          };
          req.onerror = () => resolve(null);
          req.onblocked = () => resolve(null);
        } catch {
          resolve(null);
        }
      });
    }
    return dbPromise;
  };
  // Dọn ô quá hạn một lần mỗi phiên (style đổi phiên bản cũng để lại ô cũ)
  const prune = (db: IDBDatabase) => {
    try {
      const cutoff = Date.now() - STORE_MAX_AGE_MS;
      const cur = db.transaction(DB_STORE, 'readwrite').objectStore(DB_STORE).openCursor();
      cur.onsuccess = () => {
        const c = cur.result;
        if (!c) return;
        const v = c.value as { t?: number; v?: number };
        if (!v || (v.t ?? 0) < cutoff || v.v !== THUMB_STYLE_VERSION) c.delete();
        c.continue();
      };
    } catch {
      // bỏ qua
    }
  };
  return {
    async get(key) {
      const db = await open();
      if (!db) return undefined;
      return new Promise((resolve) => {
        try {
          const req = db.transaction(DB_STORE, 'readonly').objectStore(DB_STORE).get(key);
          req.onsuccess = () => resolve((req.result as { blob?: Blob } | undefined)?.blob);
          req.onerror = () => resolve(undefined);
        } catch {
          resolve(undefined);
        }
      });
    },
    async put(key, blob) {
      const db = await open();
      if (!db) return;
      await new Promise<void>((resolve) => {
        try {
          const tx = db.transaction(DB_STORE, 'readwrite');
          tx.objectStore(DB_STORE).put({ blob, t: Date.now(), v: THUMB_STYLE_VERSION }, key);
          tx.oncomplete = () => resolve();
          tx.onerror = () => resolve();
          tx.onabort = () => resolve();
        } catch {
          resolve();
        }
      });
    },
  };
}

// ── Bản dùng chung trong trình duyệt + hook ──────────────────────────────────────────────────────

let shared: ThumbQueue | null = null;

export function getThumbQueue(): ThumbQueue {
  if (!shared) {
    shared = new ThumbQueue({
      openRenderer: openMapRenderer,
      store: createIdbStore(),
      createUrl: (b) => URL.createObjectURL(b),
      revokeUrl: (u) => URL.revokeObjectURL(u),
      isHidden: () => typeof document !== 'undefined' && document.visibilityState === 'hidden',
      onVisibilityChange: (cb) => document.addEventListener('visibilitychange', cb),
      setTimer: (cb, ms) => setTimeout(cb, ms),
      clearTimer: (h) => clearTimeout(h as ReturnType<typeof setTimeout>),
    });
    // Để đo T-121 từ console/CDP
    (window as unknown as { __mapThumbs?: ThumbQueue }).__mapThumbs = shared;
  }
  return shared;
}

export interface ThumbEnv {
  webgl: boolean;
  saveData: boolean;
  tier: 'full' | 'lite' | 'static';
}

/**
 * Có vẽ bản đồ thu nhỏ không (PLAN §4.1 tầng 5): không khi máy yếu (`lite`), bật tiết kiệm dữ liệu, hoặc không có
 * WebGL. `static` do reduced-motion vẫn vẽ (ảnh tĩnh, không phải chuyển động).
 */
export function thumbsEnabled(env: ThumbEnv): boolean {
  return env.webgl && !env.saveData && env.tier !== 'lite';
}

let enabledCache: boolean | null = null;
function detectEnabled(): boolean {
  if (enabledCache !== null) return enabledCache;
  if (typeof document === 'undefined') return false;
  let webgl = false;
  try {
    const c = document.createElement('canvas');
    webgl = Boolean(c.getContext('webgl2') || c.getContext('webgl'));
  } catch {
    webgl = false;
  }
  const conn = (navigator as Navigator & { connection?: { saveData?: boolean } }).connection;
  enabledCache = thumbsEnabled({ webgl, saveData: Boolean(conn?.saveData), tier: getMotionTier() });
  return enabledCache;
}

export interface MapThumbTarget {
  lat: number;
  lng: number;
  category: PlaceCategory;
}

/**
 * Ảnh bản đồ thu nhỏ cho một ô. Chỉ xin khi ô vào khung nhìn (IntersectionObserver, lề 200 px) và huỷ khi rời đi;
 * trả `src` null trong lúc chờ/không vẽ được (thẻ giữ icon loại). `target` null = quán đã có ảnh thật / thiếu toạ độ.
 */
export function useMapThumb(
  target: MapThumbTarget | null,
  size: { width: number; height: number },
): { ref: (el: Element | null) => void; src: string | null } {
  const { resolvedTheme } = useTheme();
  const [el, setEl] = useState<Element | null>(null);
  const [visible, setVisible] = useState(false);
  const [src, setSrc] = useState<string | null>(null);
  const ref = useCallback((node: Element | null) => setEl(node), []);

  const lat = target?.lat;
  const lng = target?.lng;
  const category = target?.category;
  const { width, height } = size;

  useEffect(() => {
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') {
      setVisible(true);
      return;
    }
    const io = new IntersectionObserver((entries) => setVisible(entries.some((e) => e.isIntersecting)), {
      rootMargin: '200px',
    });
    io.observe(el);
    return () => io.disconnect();
  }, [el]);

  useEffect(() => {
    if (lat == null || lng == null || !category || !detectEnabled()) {
      setSrc(null);
      return;
    }
    const job: ThumbJob = {
      lat,
      lng,
      width,
      height,
      theme: resolvedTheme,
      category,
      dpr: Math.min(2, Math.max(1, Math.round((window.devicePixelRatio || 1) * 2) / 2)),
    };
    const queue = getThumbQueue();
    const now = queue.peek(job);
    if (now) {
      setSrc(now);
      return;
    }
    // Đổi quán/theme mà chưa có ảnh mới: về icon (ảnh cũ là của quán/theme khác)
    setSrc(null);
    if (!visible) return;
    let alive = true;
    const cancel = queue.request(job, (url) => alive && setSrc(url));
    return () => {
      alive = false;
      cancel();
    };
  }, [lat, lng, category, width, height, resolvedTheme, visible]);

  return { ref, src };
}
