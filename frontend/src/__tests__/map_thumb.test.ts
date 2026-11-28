import { describe, expect, it, vi } from 'vitest';
import type { StyleSpecification } from 'maplibre-gl';
import {
  IDLE_DESTROY_MS,
  ThumbQueue,
  thumbKey,
  thumbStyle,
  thumbsEnabled,
  type ThumbJob,
  type ThumbQueueDeps,
  type ThumbRenderer,
} from '../room/mapThumb';
import { mapThumbTarget, placeThumb } from '../room/placeView';

// T-117: bản đồ thu nhỏ — hàng đợi, cache, vòng đời map ẩn (mock renderer, không WebGL)

const job = (over: Partial<ThumbJob> = {}): ThumbJob => ({
  lat: 10.776912,
  lng: 106.700981,
  width: 84,
  height: 84,
  theme: 'light',
  category: 'FOOD',
  dpr: 2,
  ...over,
});

const flush = async () => {
  for (let i = 0; i < 10; i += 1) await Promise.resolve();
};

interface Harness {
  queue: ThumbQueue;
  deps: ThumbQueueDeps;
  renders: ThumbJob[];
  destroyed: number;
  opened: number;
  stored: Map<string, Blob>;
  revoked: string[];
  setHidden(h: boolean): void;
  runTimers(): void;
  timers: Map<number, { cb: () => void; ms: number }>;
  resolveNext(): void;
  failNext(): void;
}

/** Renderer giả: mỗi lần `render` treo tới khi test gọi resolveNext/failNext (kiểm thứ tự từng bước). */
function harness(opts: { openFails?: boolean; storeHits?: Record<string, Blob>; memoryLimit?: number } = {}): Harness {
  const renders: ThumbJob[] = [];
  const waiting: { resolve: (b: Blob) => void; reject: (e: Error) => void }[] = [];
  const stored = new Map<string, Blob>(Object.entries(opts.storeHits ?? {}));
  const revoked: string[] = [];
  const timers = new Map<number, { cb: () => void; ms: number }>();
  let timerId = 0;
  let hidden = false;
  let visCb: () => void = () => undefined;
  let urlId = 0;
  const h = {
    renders,
    destroyed: 0,
    opened: 0,
    stored,
    revoked,
    timers,
  } as unknown as Harness;
  const renderer: ThumbRenderer = {
    render: (j) =>
      new Promise<Blob>((resolve, reject) => {
        renders.push(j);
        waiting.push({ resolve, reject });
      }),
    destroy: () => {
      h.destroyed += 1;
    },
  };
  const deps: ThumbQueueDeps = {
    openRenderer: async () => {
      h.opened += 1;
      if (opts.openFails) throw new Error('no webgl');
      return renderer;
    },
    store: {
      get: async (k) => stored.get(k),
      put: async (k, b) => {
        stored.set(k, b);
      },
    },
    createUrl: () => `blob:${(urlId += 1)}`,
    revokeUrl: (u) => revoked.push(u),
    isHidden: () => hidden,
    onVisibilityChange: (cb) => {
      visCb = cb;
    },
    setTimer: (cb, ms) => {
      timerId += 1;
      timers.set(timerId, { cb, ms });
      return timerId;
    },
    clearTimer: (id) => {
      timers.delete(id as number);
    },
    memoryLimit: opts.memoryLimit,
  };
  h.deps = deps;
  h.queue = new ThumbQueue(deps);
  h.setHidden = (v) => {
    hidden = v;
    visCb();
  };
  h.runTimers = () => {
    const all = [...timers.entries()];
    timers.clear();
    all.forEach(([, t]) => t.cb());
  };
  h.resolveNext = () => waiting.shift()?.resolve(new Blob(['x'], { type: 'image/webp' }));
  h.failNext = () => waiting.shift()?.reject(new Error('idle timeout'));
  return h;
}

describe('thumbKey', () => {
  it('làm tròn toạ độ 5 số và tách theo theme/cỡ/DPR/loại', () => {
    expect(thumbKey(job())).toBe(thumbKey(job({ lat: 10.7769124, lng: 106.7009811 })));
    const base = thumbKey(job());
    expect(thumbKey(job({ theme: 'dark' }))).not.toBe(base);
    expect(thumbKey(job({ width: 200, height: 150 }))).not.toBe(base);
    expect(thumbKey(job({ dpr: 1 }))).not.toBe(base);
    expect(thumbKey(job({ category: 'DRINK' }))).not.toBe(base);
    expect(base).toMatch(/^v\d+\|10\.77691\|106\.70098\|light\|84x84@2\|FOOD$/);
  });
});

describe('thumbStyle', () => {
  const base = {
    version: 8,
    sprite: 'https://x/sprite',
    glyphs: 'https://x/{fontstack}/{range}.pbf',
    sources: {
      openmaptiles: { type: 'vector', url: 'https://x/tiles' },
      ne2_shaded: { type: 'raster', tiles: ['https://x/{z}'] },
    },
    layers: [
      { id: 'background', type: 'background', paint: { 'background-color': '#f8f4f0' } },
      { id: 'natural_earth', type: 'raster', source: 'ne2_shaded' },
      { id: 'park', type: 'fill', source: 'openmaptiles', 'source-layer': 'park', paint: { 'fill-color': '#d8e8c8', 'fill-outline-color': '#0f0' } },
      { id: 'water', type: 'fill', source: 'openmaptiles', 'source-layer': 'water', paint: { 'fill-color': '#9ebdff' } },
      { id: 'road_minor', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#fff' } },
      { id: 'road_minor_casing', type: 'line', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'line-color': '#ccc' } },
      { id: 'road_area_pattern', type: 'fill', source: 'openmaptiles', 'source-layer': 'transportation', paint: { 'fill-pattern': 'p' } },
      { id: 'landuse_residential', type: 'fill', source: 'openmaptiles', 'source-layer': 'landuse', paint: { 'fill-pattern': 'brownfield' } },
      { id: 'building', type: 'fill', source: 'openmaptiles', 'source-layer': 'building', paint: { 'fill-color': '#ddd' } },
      { id: 'building-3d', type: 'fill-extrusion', source: 'openmaptiles', 'source-layer': 'building' },
      { id: 'boundary_2', type: 'line', source: 'openmaptiles', 'source-layer': 'boundary' },
      { id: 'poi_r1', type: 'symbol', source: 'openmaptiles', 'source-layer': 'poi' },
      { id: 'label_city', type: 'symbol', source: 'openmaptiles', 'source-layer': 'place' },
    ],
  } as unknown as StyleSpecification;

  it('bỏ chữ, POI, toà nhà 3D, raster, ranh giới, lớp tô ảnh mẫu, sprite/glyphs', () => {
    const s = thumbStyle(base, 'light');
    expect(s.layers.map((l) => l.id)).toEqual(['background', 'park', 'water', 'road_minor', 'road_minor_casing', 'building']);
    expect(s.sprite).toBeUndefined();
    expect(s.glyphs).toBeUndefined();
    expect(Object.keys(s.sources)).toEqual(['openmaptiles']);
    // Theme sáng giữ nguyên màu liberty, không đụng style gốc
    expect((s.layers[0] as unknown as { paint: Record<string, string> }).paint['background-color']).toBe('#f8f4f0');
    expect(base.layers).toHaveLength(13);
  });

  it('theme tối đổi màu nền, nước, công viên, đường, toà nhà', () => {
    const s = thumbStyle(base, 'dark');
    const paint = (id: string) => (s.layers.find((l) => l.id === id) as unknown as { paint: Record<string, string> }).paint;
    expect(paint('background')['background-color']).not.toBe('#f8f4f0');
    expect(paint('water')['fill-color']).not.toBe('#9ebdff');
    expect(paint('park')['fill-color']).not.toBe('#d8e8c8');
    expect(paint('park')['fill-outline-color']).toBeUndefined();
    expect(paint('road_minor')['line-color']).not.toBe('#fff');
    expect(paint('road_minor_casing')['line-color']).not.toBe(paint('road_minor')['line-color']);
    expect(paint('building')['fill-color']).not.toBe('#ddd');
  });
});

describe('ThumbQueue', () => {
  it('vẽ lần lượt theo thứ tự xin (FIFO), một map cho cả loạt', async () => {
    const h = harness();
    const got: (string | null)[] = [];
    h.queue.request(job({ lat: 1 }), (u) => got.push(u));
    h.queue.request(job({ lat: 2 }), (u) => got.push(u));
    h.queue.request(job({ lat: 3 }), (u) => got.push(u));
    await flush();
    expect(h.opened).toBe(1);
    expect(h.renders.map((j) => j.lat)).toEqual([1]);
    h.resolveNext();
    await flush();
    h.resolveNext();
    await flush();
    h.resolveNext();
    await flush();
    expect(h.renders.map((j) => j.lat)).toEqual([1, 2, 3]);
    expect(got).toEqual(['blob:1', 'blob:2', 'blob:3']);
    expect(h.queue.stats).toMatchObject({ rendered: 3, mapsCreated: 1 });
    expect(h.stored.size).toBe(3);
  });

  it('cùng khoá xin hai lần chỉ vẽ một lần; lần sau trúng bộ nhớ ngay (đồng bộ)', async () => {
    const h = harness();
    const a = vi.fn();
    const b = vi.fn();
    h.queue.request(job(), a);
    h.queue.request(job(), b);
    await flush();
    h.resolveNext();
    await flush();
    expect(h.renders).toHaveLength(1);
    expect(a).toHaveBeenCalledWith('blob:1');
    expect(b).toHaveBeenCalledWith('blob:1');
    const c = vi.fn();
    h.queue.request(job(), c);
    expect(c).toHaveBeenCalledWith('blob:1');
    expect(h.queue.peek(job())).toBe('blob:1');
    expect(h.queue.stats.memoryHits).toBe(1);
  });

  it('trúng IndexedDB thì không tạo map', async () => {
    const h = harness({ storeHits: { [thumbKey(job())]: new Blob(['cached']) } });
    const cb = vi.fn();
    h.queue.request(job(), cb);
    await flush();
    expect(cb).toHaveBeenCalledWith('blob:1');
    expect(h.opened).toBe(0);
    expect(h.queue.stats.storeHits).toBe(1);
    expect(h.queue.hasMap).toBe(false);
  });

  it('ô rời khung nhìn trước khi tới lượt bị bỏ khỏi hàng đợi', async () => {
    const h = harness();
    h.queue.request(job({ lat: 1 }), () => undefined);
    const cancel2 = h.queue.request(job({ lat: 2 }), () => undefined);
    h.queue.request(job({ lat: 3 }), () => undefined);
    await flush();
    cancel2();
    h.resolveNext();
    await flush();
    h.resolveNext();
    await flush();
    expect(h.renders.map((j) => j.lat)).toEqual([1, 3]);
  });

  it('huỷ map sau 10 s rảnh, việc mới thì tạo lại; có việc thì không huỷ', async () => {
    const h = harness();
    h.queue.request(job({ lat: 1 }), () => undefined);
    await flush();
    expect(h.timers.size).toBe(0); // đang vẽ: chưa hẹn huỷ
    h.resolveNext();
    await flush();
    expect([...h.timers.values()].map((t) => t.ms)).toEqual([IDLE_DESTROY_MS]);
    h.runTimers();
    expect(h.destroyed).toBe(1);
    expect(h.queue.hasMap).toBe(false);

    h.queue.request(job({ lat: 2 }), () => undefined);
    await flush();
    expect(h.opened).toBe(2);
    expect(h.queue.stats).toMatchObject({ mapsCreated: 2, mapsDestroyed: 1 });
    // Việc mới tới trong lúc chờ huỷ → huỷ hẹn
    h.resolveNext();
    await flush();
    expect(h.timers.size).toBe(1);
    h.queue.request(job({ lat: 3 }), () => undefined);
    await flush();
    expect(h.timers.size).toBe(0);
    expect(h.destroyed).toBe(1);
  });

  it('tab ẩn thì dừng, hiện lại thì vẽ tiếp', async () => {
    const h = harness();
    h.setHidden(true);
    const cb = vi.fn();
    h.queue.request(job(), cb);
    await flush();
    expect(h.opened).toBe(0);
    expect(h.renders).toHaveLength(0);
    h.setHidden(false);
    await flush();
    expect(h.renders).toHaveLength(1);
    h.resolveNext();
    await flush();
    expect(cb).toHaveBeenCalledWith('blob:1');
  });

  it('không tạo được map (WebGL/style) → mọi ô về null, không thử lại cả phiên', async () => {
    const h = harness({ openFails: true });
    const a = vi.fn();
    const b = vi.fn();
    h.queue.request(job({ lat: 1 }), a);
    h.queue.request(job({ lat: 2 }), b);
    await flush();
    expect(a).toHaveBeenCalledWith(null);
    expect(b).toHaveBeenCalledWith(null);
    const c = vi.fn();
    h.queue.request(job({ lat: 3 }), c);
    expect(c).toHaveBeenCalledWith(null);
    expect(h.opened).toBe(1);
  });

  it('một ô lỗi (hết giờ chờ gạch) chỉ ô đó về null, hàng đợi chạy tiếp', async () => {
    const h = harness();
    const a = vi.fn();
    const b = vi.fn();
    h.queue.request(job({ lat: 1 }), a);
    h.queue.request(job({ lat: 2 }), b);
    await flush();
    h.failNext();
    await flush();
    h.resolveNext();
    await flush();
    expect(a).toHaveBeenCalledWith(null);
    expect(b).toHaveBeenCalledWith('blob:1');
    expect(h.queue.stats.failed).toBe(1);
  });

  it('bộ nhớ có trần: quá thì thu hồi object URL cũ nhất', async () => {
    const h = harness({ memoryLimit: 2 });
    for (const lat of [1, 2, 3]) {
      h.queue.request(job({ lat }), () => undefined);
      await flush();
      h.resolveNext();
      await flush();
    }
    expect(h.revoked).toEqual(['blob:1']);
    expect(h.queue.peek(job({ lat: 1 }))).toBeNull();
    expect(h.queue.peek(job({ lat: 3 }))).toBe('blob:3');
  });

  it('kho IndexedDB lỗi thì chỉ mất cache, vẫn vẽ', async () => {
    const h = harness();
    h.deps.store.get = async () => {
      throw new Error('idb hỏng');
    };
    const cb = vi.fn();
    h.queue.request(job(), cb);
    await flush();
    h.resolveNext();
    await flush();
    expect(cb).toHaveBeenCalledWith('blob:1');
  });
});

describe('bật/tắt + tầng ảnh', () => {
  it('tắt khi không WebGL, tiết kiệm dữ liệu hoặc máy yếu; reduced-motion vẫn vẽ', () => {
    expect(thumbsEnabled({ webgl: true, saveData: false, tier: 'full' })).toBe(true);
    expect(thumbsEnabled({ webgl: true, saveData: false, tier: 'static' })).toBe(true);
    expect(thumbsEnabled({ webgl: false, saveData: false, tier: 'full' })).toBe(false);
    expect(thumbsEnabled({ webgl: true, saveData: true, tier: 'full' })).toBe(false);
    expect(thumbsEnabled({ webgl: true, saveData: false, tier: 'lite' })).toBe(false);
  });

  it('placeThumb: chưa có ảnh thật mà có toạ độ → bản đồ thu nhỏ; thiếu/0,0 → không', () => {
    expect(placeThumb({ category: 'DRINK', latitude: 10.77, longitude: 106.7 }).map).toEqual({
      lat: 10.77,
      lng: 106.7,
      category: 'DRINK',
    });
    expect(placeThumb({ category: 'DRINK', latitude: null, longitude: 106.7 }).map).toBeNull();
    expect(mapThumbTarget(null, 'FOOD', 0, 0)).toBeNull();
    expect(mapThumbTarget('/curated/a.thumb.webp', 'FOOD', 10.7, 106.7)).toBeNull();
    expect(mapThumbTarget(null, 'FOOD', Number.NaN, 106.7)).toBeNull();
  });
});
