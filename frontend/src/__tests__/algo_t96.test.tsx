// T-96 + T1.4: vẽ đường (polyline, RouteLayer, useAlgoRoutes) + OMP đa chặng API + CR-11 privacy
import { describe, it, expect, beforeAll, afterEach, afterAll, beforeEach } from 'vitest';
import { http, HttpResponse, delay } from 'msw';
import i18n from '../i18n';
import { server } from '../mocks/server';
import { resetMockDb } from '../mocks/handlers';
import { MOCK_HOST_TOKEN, MOCK_MEMBER_TOKEN, mockPlaces, mockRoom } from '../mocks/mockData';
import { tokenStorage } from '../services/storage/tokenStorage';
import { splitChain } from '../services/api/algoApi';
import { useAlgoStore } from '../store/useAlgoStore';
import { decodePolyline, encodePolyline } from '../components/algo/polyline';
import { buildRouteFeatures } from '../components/algo/RouteLayer';
import { scheduleRoutesKey, deriveChainSummary } from '../components/algo/useAlgoRoutes';
import type { ChainRoutes, MyRoutes, ScheduleRoutes } from '../types';
import { vi } from '../i18n/locales/vi';
import { en } from '../i18n/locales/en';

beforeAll(async () => {
  await i18n.changeLanguage('vi');
});

beforeEach(() => {
  useAlgoStore.getState().reset();
});

/* ---------- Polyline + lớp đường ---------- */

describe('polyline độ chính xác 6', () => {
  const SAMPLE = '_p~iF~ps|U_ulLnnqC_mqNvxq`@';

  it('giải đúng hệ số: 1e5 → toạ độ mẫu Google, 1e6 (mặc định, Valhalla) → chia 10', () => {
    const p5 = decodePolyline(SAMPLE, 5);
    expect(p5[0][0]).toBeCloseTo(-120.2, 5);
    expect(p5[0][1]).toBeCloseTo(38.5, 5);
    expect(p5[2][1]).toBeCloseTo(43.252, 5);
    const p6 = decodePolyline(SAMPLE);
    expect(p6[0][1]).toBeCloseTo(3.85, 6);
    expect(p6[0][0]).toBeCloseTo(-12.02, 6);
  });

  it('mã hoá ↔ giải mã khép kín ở TP.HCM (sai < 1e-6), chuỗi cụt không ném lỗi', () => {
    const pts: [number, number][] = [[106.682, 10.7626], [106.7018, 10.7781], [106.7218, 10.795]];
    const back = decodePolyline(encodePolyline(pts));
    back.forEach(([lng, lat], i) => {
      expect(Math.abs(lng - pts[i][0])).toBeLessThan(1e-6);
      expect(Math.abs(lat - pts[i][1])).toBeLessThan(1e-6);
    });
    const enc = encodePolyline(pts);
    expect(() => decodePolyline(enc.slice(0, enc.length - 3))).not.toThrow();
    expect(decodePolyline('')).toEqual([]);
  });
});

describe('buildRouteFeatures', () => {
  const me = { lat: 10.7626, lng: 106.682 };
  const vhm = { lat: 10.7702, lng: 106.6698 };
  const shape = encodePolyline([[106.682, 10.7626], [106.675, 10.766], [106.6698, 10.7702]]);
  const routes = (s: string | null): MyRoutes => ({
    place_id: 'p3',
    to_place: { km: 3.1, minutes: 8, shape: s, source: s ? 'VALHALLA' : 'ESTIMATE' },
    to_home: { km: 3.3, minutes: 8, shape: s, source: s ? 'VALHALLA' : 'ESTIMATE' },
  });
  type F = { geometry: { type: string; coordinates: unknown }; properties: { kind: string; real?: boolean } };
  const feats = (fc: GeoJSON.FeatureCollection) => fc.features as unknown as F[];

  it('có shape: vẽ đi (đậm) + về (nhạt) bằng đường thật, ghim nhà mình một lần', () => {
    const fs = feats(buildRouteFeatures([{ routes: routes(shape), origin: me, place: vhm }], null));
    expect(fs.map((f) => [f.properties.kind, f.properties.real ?? null])).toEqual([
      ['mine-to', true],
      ['mine-home', true],
      ['home', null],
    ]);
    expect((fs[0].geometry.coordinates as number[][]).length).toBe(3);
  });

  it('shape null (ước lượng): một nét đứt thẳng nhà mình → quán, không vẽ chiều về', () => {
    const fs = feats(buildRouteFeatures([{ routes: routes(null), origin: me, place: vhm }], null));
    expect(fs.filter((f) => f.geometry.type === 'LineString').map((f) => [f.properties.kind, f.properties.real])).toEqual([['mine-to', false]]);
    expect(fs[0].geometry.coordinates).toEqual([[me.lng, me.lat], [vhm.lng, vhm.lat]]);
  });

  it('chuỗi đa chặng (K >= 2): nối vòng Nhà -> Quán 1 -> Quán 2 -> Nhà thay vì 2 tia rời từ Nhà', () => {
    const p2 = { lat: 10.785, lng: 106.71 };
    const r = routes(null);
    const fs = feats(
      buildRouteFeatures([], null, {
        origin: me,
        stops: [vhm, p2],
        toFirst: r.to_place,
        legs: [{ km: 3, minutes: 7, shape: null, source: 'ESTIMATE' }],
        fromLast: r.to_home,
      }),
    );
    expect(fs.map((f) => [f.properties.kind, f.properties.real ?? null])).toEqual([
      ['mine-to', false],
      ['mine-leg', false],
      ['mine-home', false],
      ['home', null],
    ]);
    expect(fs[0].geometry.coordinates).toEqual([[me.lng, me.lat], [vhm.lng, vhm.lat]]);
    expect(fs[1].geometry.coordinates).toEqual([[vhm.lng, vhm.lat], [p2.lng, p2.lat]]);
    expect(fs[2].geometry.coordinates).toEqual([[p2.lng, p2.lat], [me.lng, me.lat]]);
  });

  it('luôn vẽ ghim vị trí của chính mình khi đã chia sẻ, kể cả khi chưa có đề xuất OMP', () => {
    const fs = feats(buildRouteFeatures([], null, null, me));
    expect(fs).toEqual([
      {
        type: 'Feature',
        geometry: { type: 'Point', coordinates: [me.lng, me.lat] },
        properties: { kind: 'home' },
      },
    ]);
  });

  describe('vòng K ≥ 2 (mục 41): đường thật cho đoạn quán → quán', () => {
    const p2 = { lat: 10.785, lng: 106.71 };
    const p3 = { lat: 10.79, lng: 106.72 };
    const legShape = encodePolyline([[vhm.lng, vhm.lat], [106.69, 10.775], [p2.lng, p2.lat]]);
    const leg2Shape = encodePolyline([[p2.lng, p2.lat], [106.715, 10.788], [p3.lng, p3.lat]]);
    const real = (s: string | null) => ({ km: 1, minutes: 3, shape: s, source: s ? ('VALHALLA' as const) : ('ESTIMATE' as const) });
    const chainOf = (legShapes: (string | null)[]) => ({
      origin: me,
      stops: [vhm, p2, p3],
      toFirst: real(shape),
      legs: legShapes.map(real),
      fromLast: real(shape),
    });

    it('mọi đoạn có shape ⇒ không feature đường nào real: false', () => {
      const fs = feats(buildRouteFeatures([], null, chainOf([legShape, leg2Shape])));
      const lines = fs.filter((f) => f.geometry.type === 'LineString');
      expect(lines.map((f) => [f.properties.kind, f.properties.real])).toEqual([
        ['mine-to', true],
        ['mine-leg', true],
        ['mine-leg', true],
        ['mine-home', true],
      ]);
      expect(lines.some((f) => f.properties.real === false)).toBe(false);
      // đoạn quán → quán đi theo shape (3 điểm), không phải nét thẳng 2 điểm
      expect((lines[1].geometry.coordinates as number[][]).length).toBe(3);
    });

    it('thiếu shape một đoạn ⇒ đúng một nét đứt thẳng giữa hai quán đó', () => {
      const fs = feats(buildRouteFeatures([], null, chainOf([legShape, null])));
      const dashed = fs.filter((f) => f.geometry.type === 'LineString' && f.properties.real === false);
      expect(dashed).toHaveLength(1);
      expect(dashed[0].properties.kind).toBe('mine-leg');
      expect(dashed[0].geometry.coordinates).toEqual([[p2.lng, p2.lat], [p3.lng, p3.lat]]);
    });

    it('chỉ một quán sau khi gộp trùng liền nhau ⇒ vẫn vẽ đi + về, không đoạn quán → quán', () => {
      const fs = feats(buildRouteFeatures([], null, { origin: me, stops: [vhm], toFirst: real(shape), legs: [], fromLast: real(shape) }));
      expect(fs.map((f) => f.properties.kind)).toEqual(['mine-to', 'mine-home', 'home']);
    });
  });

  it('đường lịch: shape → thật, null → nét thẳng giữa hai quán; thiếu toạ độ thì bỏ', () => {
    const legs: ScheduleRoutes['legs'] = [
      { from_item_id: 'i1', to_item_id: 'i2', km: 1, minutes: 3, shape, source: 'VALHALLA' },
      { from_item_id: 'i2', to_item_id: 'i3', km: 1, minutes: 3, shape: null, source: 'ESTIMATE' },
      { from_item_id: 'i3', to_item_id: 'i9', km: 1, minutes: 3, shape: null, source: 'ESTIMATE' },
    ];
    const itemCoords = new Map([['i1', me], ['i2', vhm], ['i3', { lat: 10.78, lng: 106.7 }]]);
    const fs = feats(buildRouteFeatures([], { legs, itemCoords }));
    expect(fs.map((f) => [f.properties.kind, f.properties.real])).toEqual([['schedule', true], ['schedule', false]]);
  });

  it('scheduleRoutesKey đổi khi giờ / toạ độ quán đổi, bỏ qua mục ngày khác', () => {
    const items = [
      { id: 'i1', place_id: 'a', start_minute: 1080, end_minute: 1140, day_offset: 0 },
      { id: 'i2', place_id: 'b', start_minute: 1200, end_minute: 1260, day_offset: 1 },
    ] as unknown as Parameters<typeof scheduleRoutesKey>[0];
    const ps = [{ id: 'a', latitude: 10.7, longitude: 106.6 }];
    const base = scheduleRoutesKey(items, ps);
    expect(scheduleRoutesKey([{ ...items[0], start_minute: 1090 }, items[1]], ps)).not.toBe(base);
    expect(scheduleRoutesKey(items, [{ id: 'a', latitude: 10.71, longitude: 106.6 }])).not.toBe(base);
    expect(scheduleRoutesKey([items[0], { ...items[1], start_minute: 0 }], ps)).toBe(base);
  });
});

/* ---------- Store + MSW (CR-15 + T1.4) ---------- */

describe('store + MSW: OMP đa chặng, đường của mình, đường lịch', () => {
  const BASE = `http://localhost/api/v1/rooms/${mockRoom.id}`;
  const HOST_HOME = { lat: 10.7626123, lng: 106.6820456 };
  const GUEST_HOME = { lat: 10.7950789, lng: 106.7218321 };
  const auth = (token: string) => ({ 'X-Member-Token': token, 'Content-Type': 'application/json' });
  const share = async (token: string, o: { lat: number; lng: number }) => {
    const r = await fetch(`${BASE}/members/me`, { method: 'PATCH', headers: auth(token), body: JSON.stringify({ origin_lat: o.lat, origin_lng: o.lng }) });
    expect(r.status).toBe(200);
  };
  const near = (a: [number, number], b: { lat: number; lng: number }) => Math.abs(a[0] - b.lng) < 1e-5 && Math.abs(a[1] - b.lat) < 1e-5;

  beforeAll(() => server.listen({ onUnhandledRequest: 'error' }));
  afterEach(() => {
    server.resetHandlers();
    resetMockDb();
    tokenStorage.clearAll();
  });
  afterAll(() => server.close());

  it('fetchOmpRecommendation: xử lý 0, 1 và >=2 người chia sẻ vị trí; lỗi giữ bản cũ + bật cờ lỗi', async () => {
    tokenStorage.setToken(MOCK_HOST_TOKEN);
    const req = {
      fairness_mode: 'balanced' as const,
      stages: [
        {
          activity_id: 'a1',
          place_ids: mockPlaces.filter((p) => p.latitude != null).slice(0, 2).map((p) => p.id),
          locked_place_id: null,
        },
      ],
    };

    // 0 người chia sẻ vị trí -> NO_ORIGINS
    await useAlgoStore.getState().fetchOmpRecommendation(mockRoom.id, req);
    expect(useAlgoStore.getState().ompRecommendation?.available).toBe(false);
    expect(useAlgoStore.getState().ompRecommendation?.reason).toBe('NO_ORIGINS');

    // 1 người chia sẻ vị trí -> available: true, origin_count: 1
    await share(MOCK_HOST_TOKEN, HOST_HOME);
    await useAlgoStore.getState().fetchOmpRecommendation(mockRoom.id, req);
    expect(useAlgoStore.getState().ompRecommendation?.available).toBe(true);
    expect(useAlgoStore.getState().ompRecommendation?.origin_count).toBe(1);

    // >=2 người chia sẻ vị trí -> full OMP
    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    await useAlgoStore.getState().fetchOmpRecommendation(mockRoom.id, req);
    const st = useAlgoStore.getState();
    expect(st.ompLoading).toBe(false);
    expect(st.ompRecommendation?.origin_count).toBe(2);
    expect(st.ompRecommendation?.recommended_place_ids).toHaveLength(1);

    const old = st.ompRecommendation;
    server.use(http.post('*/api/v1/rooms/:roomId/omp/recommend', () => HttpResponse.json({ detail: 'x' }, { status: 500 })));
    await useAlgoStore.getState().fetchOmpRecommendation(mockRoom.id, req);
    expect(useAlgoStore.getState().ompRecommendation).toBe(old);
    expect(useAlgoStore.getState().ompError).toBe(true);
  });

  it('fetchMyRoutes: chưa chia sẻ → NO_ORIGIN (nhắc chia sẻ); đã chia sẻ → shape bắt đầu ở nhà MÌNH', async () => {
    tokenStorage.setToken(MOCK_MEMBER_TOKEN);
    const placeId = mockPlaces[1].id;
    await useAlgoStore.getState().fetchMyRoutes(mockRoom.id, [placeId]);
    expect(useAlgoStore.getState().myRoutesNoOrigin).toBe(true);
    expect(useAlgoStore.getState().myRoutes).toEqual({});

    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    await useAlgoStore.getState().fetchMyRoutes(mockRoom.id, [placeId]);
    const r = useAlgoStore.getState().myRoutes[placeId];
    expect(useAlgoStore.getState().myRoutesNoOrigin).toBe(false);
    const to = decodePolyline(r.to_place.shape!);
    expect(near(to[0], GUEST_HOME)).toBe(true);
    expect(near(to[to.length - 1], { lat: mockPlaces[1].latitude!, lng: mockPlaces[1].longitude! })).toBe(true);
    const home = decodePolyline(r.to_home.shape!);
    expect(near(home[home.length - 1], GUEST_HOME)).toBe(true);
    useAlgoStore.getState().clearMyRoutes();
    expect(useAlgoStore.getState().myRoutes).toEqual({});
  });

  it('fetchMyChain: NO_ORIGIN nhắc chia sẻ; có vị trí ⇒ nhà MÌNH → q1 → q2 → nhà MÌNH, mọi đoạn có shape nối đúng quán', async () => {
    tokenStorage.setToken(MOCK_MEMBER_TOKEN);
    const [a, b, c] = mockPlaces.filter((p) => p.latitude != null).slice(0, 3);
    const ids = [a.id, b.id, c.id];
    await useAlgoStore.getState().fetchMyChain(mockRoom.id, ids);
    expect(useAlgoStore.getState().myRoutesNoOrigin).toBe(true);
    expect(useAlgoStore.getState().myChain).toBeNull();

    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    await useAlgoStore.getState().fetchMyChain(mockRoom.id, ids);
    const st = useAlgoStore.getState();
    expect(st.myRoutesNoOrigin).toBe(false);
    expect(st.myChain?.key).toBe(ids.join(','));
    const ch = st.myChain!.routes;
    expect(ch.place_ids).toEqual(ids);
    expect(ch.legs.map((l) => [l.from_place_id, l.to_place_id])).toEqual([[a.id, b.id], [b.id, c.id]]);
    expect(ch.legs.every((l) => l.shape !== null)).toBe(true);
    const at = (p: { latitude?: number | null; longitude?: number | null }) => ({ lat: p.latitude!, lng: p.longitude! });
    const to = decodePolyline(ch.to_first.shape!);
    expect(near(to[0], GUEST_HOME)).toBe(true);
    expect(near(to[to.length - 1], at(a))).toBe(true);
    const mid = decodePolyline(ch.legs[0].shape!);
    expect(near(mid[0], at(a))).toBe(true);
    expect(near(mid[mid.length - 1], at(b))).toBe(true);
    const back = decodePolyline(ch.from_last.shape!);
    expect(near(back[back.length - 1], GUEST_HOME)).toBe(true);
  });

  it('fetchMyChain: gửi place_id lặp theo đúng thứ tự, quán trùng liền nhau được gộp trong place_ids', async () => {
    tokenStorage.setToken(MOCK_MEMBER_TOKEN);
    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    const [a, b] = mockPlaces.filter((p) => p.latitude != null);
    let seen: string[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/routes/me/chain')) seen = new URL(request.url).searchParams.getAll('place_id');
    });
    await useAlgoStore.getState().fetchMyChain(mockRoom.id, [b.id, a.id, a.id, b.id]);
    server.events.removeAllListeners();
    expect(seen).toEqual([b.id, a.id, a.id, b.id]);
    const ch = useAlgoStore.getState().myChain!.routes;
    expect(ch.place_ids).toEqual([b.id, a.id, b.id]);
    expect(ch.legs).toHaveLength(2);
  });

  it('fetchMyChain K > 8 (R7): chia khúc ≤ 8 quán gối đầu, ghép thành một vòng liền, không 422', async () => {
    tokenStorage.setToken(MOCK_MEMBER_TOKEN);
    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    const [a, b] = mockPlaces.filter((p) => p.latitude != null);
    const ids = Array.from({ length: 10 }, (_, i) => (i % 2 === 0 ? a.id : b.id)); // a b a b … (không trùng liền nhau)
    const sent: number[] = [];
    server.events.on('request:start', ({ request }) => {
      if (request.url.includes('/routes/me/chain')) sent.push(new URL(request.url).searchParams.getAll('place_id').length);
    });
    await useAlgoStore.getState().fetchMyChain(mockRoom.id, ids);
    server.events.removeAllListeners();
    expect(sent.sort()).toEqual([3, 8]); // [0..7] và [7..9]
    const ch = useAlgoStore.getState().myChain!.routes;
    expect(useAlgoStore.getState().myChain!.key).toBe(ids.join(','));
    expect(ch.place_ids).toEqual(ids);
    expect(ch.legs).toHaveLength(9);
    expect(ch.legs.every((l, i) => l.from_place_id === ids[i] && l.to_place_id === ids[i + 1])).toBe(true);
    expect(splitChain(Array.from({ length: 16 }, (_, i) => String(i))).map((c) => [c[0], c[c.length - 1]])).toEqual([
      ['0', '7'],
      ['7', '14'],
      ['14', '15'],
    ]);
  });

  it('fetchMyChain: đổi danh sách nhanh ⇒ phản hồi cũ (chậm) bị bỏ; lỗi giữ vòng cũ', async () => {
    tokenStorage.setToken(MOCK_MEMBER_TOKEN);
    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    const [a, b, c] = mockPlaces.filter((p) => p.latitude != null);
    const body = (ids: string[]): ChainRoutes => ({
      place_ids: ids,
      to_first: { km: 1, minutes: 1, shape: null, source: 'ESTIMATE' },
      legs: ids.slice(1).map((id, i) => ({ from_place_id: ids[i], to_place_id: id, km: 1, minutes: 1, shape: null, source: 'ESTIMATE' as const })),
      from_last: { km: 1, minutes: 1, shape: null, source: 'ESTIMATE' },
    });
    server.use(
      http.get('*/api/v1/rooms/:roomId/routes/me/chain', async ({ request }) => {
        const ids = new URL(request.url).searchParams.getAll('place_id');
        if (ids[0] === a.id) await delay(60); // lần đầu trả trễ hơn lần sau
        return HttpResponse.json(body(ids));
      }),
    );
    const slow = useAlgoStore.getState().fetchMyChain(mockRoom.id, [a.id, b.id]);
    const fast = useAlgoStore.getState().fetchMyChain(mockRoom.id, [b.id, c.id]);
    await Promise.all([slow, fast]);
    expect(useAlgoStore.getState().myChain?.key).toBe(`${b.id},${c.id}`);

    server.use(http.get('*/api/v1/rooms/:roomId/routes/me/chain', () => HttpResponse.json({ detail: 'x' }, { status: 500 })));
    const before = useAlgoStore.getState().myChain;
    await useAlgoStore.getState().fetchMyChain(mockRoom.id, [a.id, c.id]);
    expect(useAlgoStore.getState().myChain).toBe(before);
    // R7: đang nhắc chia sẻ (NO_ORIGIN) mà lần sau lỗi khác ⇒ tắt nhắc, như fetchMyRoutes
    useAlgoStore.setState({ myRoutesNoOrigin: true });
    await useAlgoStore.getState().fetchMyChain(mockRoom.id, [a.id, c.id]);
    expect(useAlgoStore.getState().myRoutesNoOrigin).toBe(false);
    // clearMyRoutes xoá cả vòng
    useAlgoStore.getState().clearMyRoutes();
    expect(useAlgoStore.getState().myChain).toBeNull();
  });

  it('quét payload (CR-11): omp/recommend / routes/me / schedule/routes không lộ toạ độ người khác', async () => {
    await share(MOCK_HOST_TOKEN, HOST_HOME);
    await share(MOCK_MEMBER_TOKEN, GUEST_HOME);
    const add = await fetch(`${BASE}/schedule`, {
      method: 'POST',
      headers: auth(MOCK_HOST_TOKEN),
      body: JSON.stringify({ place_id: mockPlaces[1].id, day_offset: 0, start_minute: 1200, end_minute: 1260 }),
    });
    expect(add.status).toBe(201);

    const asGuest = async (path: string) => {
      const res = await fetch(`${BASE}${path}`, { headers: auth(MOCK_MEMBER_TOKEN) });
      expect(res.status).toBe(200);
      return res.json();
    };
    const ompRes = await fetch(`${BASE}/omp/recommend`, {
      method: 'POST',
      headers: auth(MOCK_MEMBER_TOKEN),
      body: JSON.stringify({
        fairness_mode: 'balanced',
        stages: [{ activity_id: 'a1', place_ids: mockPlaces.filter((p) => p.latitude != null).slice(0, 2).map((p) => p.id) }],
      }),
    });
    expect(ompRes.status).toBe(200);
    const sugg = await ompRes.json();
    const mine = (await asGuest(`/routes/me?place_id=${mockPlaces[1].id}`)) as MyRoutes;
    const sched = (await asGuest('/schedule/routes')) as ScheduleRoutes;
    expect(sched.legs).toHaveLength(1);
    const two = mockPlaces.filter((p) => p.latitude != null).slice(0, 2);
    const chain = (await asGuest(`/routes/me/chain?place_id=${two[0].id}&place_id=${two[1].id}`)) as ChainRoutes;
    expect(chain.legs).toHaveLength(1);

    const dump = JSON.stringify([sugg, mine, sched, chain]);
    for (const v of [HOST_HOME.lat, HOST_HOME.lng, GUEST_HOME.lat, GUEST_HOME.lng]) {
      expect(dump).not.toContain(String(v));
      expect(dump).not.toContain(v.toFixed(4));
    }
    expect(dump).not.toMatch(/"(lat|lng|latitude|longitude|origin_lat|origin_lng|origin)"/);
    const shapes = [mine.to_place.shape, mine.to_home.shape, ...sched.legs.map((l) => l.shape), chain.to_first.shape, chain.from_last.shape, ...chain.legs.map((l) => l.shape)].filter((x): x is string => !!x);
    expect(shapes.length).toBe(6);
    for (const s of shapes) expect(decodePolyline(s).some((pt) => near(pt, HOST_HOME))).toBe(false);
  });

  it('fetchScheduleRoutes lưu chặng; lỗi giữ bản cũ', async () => {
    tokenStorage.setToken(MOCK_HOST_TOKEN);
    await useAlgoStore.getState().fetchScheduleRoutes(mockRoom.id);
    const first = useAlgoStore.getState().scheduleRoutes;
    expect(first).toEqual({ legs: [], unknown_leg_count: 0 });
    server.use(http.get('*/api/v1/rooms/:roomId/schedule/routes', () => HttpResponse.json({}, { status: 500 })));
    await useAlgoStore.getState().fetchScheduleRoutes(mockRoom.id);
    expect(useAlgoStore.getState().scheduleRoutes).toBe(first);
  });
});

/* ---------- useAlgoRoutes: vòng K ≥ 2 + cờ ước lượng ---------- */

describe('deriveChainSummary (mục 41)', () => {
  const [a, b] = mockPlaces.filter((p) => p.latitude != null);
  const leg = (shape: string | null) => ({ km: 1, minutes: 5, shape, source: shape ? ('VALHALLA' as const) : ('ESTIMATE' as const) });
  const SHAPE = encodePolyline([[106.68, 10.76], [106.7, 10.78]]);
  const setup = (legShape: string | null, key = `${a.id},${b.id}`) => {
    useAlgoStore.setState({
      ompRecommendation: { available: true, estimated: false, recommended_place_ids: [a.id, b.id], member_round_trips: [] } as unknown as ReturnType<typeof useAlgoStore.getState>['ompRecommendation'],
      myChain: {
        key,
        routes: {
          place_ids: [a.id, b.id],
          to_first: leg(SHAPE),
          legs: [{ from_place_id: a.id, to_place_id: b.id, ...leg(legShape) }],
          from_last: leg(SHAPE),
        },
      },
    });
  };
  const readHook = (): { chain: ReturnType<typeof deriveChainSummary> } => ({
    chain: deriveChainSummary({
      myOrigin: { lat: 10.76, lng: 106.68 },
      recommendedIds: [a.id, b.id],
      places: [a, b],
      myChain: useAlgoStore.getState().myChain,
      me: { id: 'me' },
      omp: useAlgoStore.getState().ompRecommendation,
    }),
  });
  afterEach(() => {
    useAlgoStore.getState().reset();
  });

  it('mọi đoạn có shape ⇒ estimated = false và tổng phút = đi + giữa + về', () => {
    setup(SHAPE);
    const view = readHook();
    expect(view.chain?.estimated).toBe(false);
    expect(view.chain?.totalMinutes).toBe(15);
    expect(view.chain?.legs).toHaveLength(1);
  });

  it('chỉ đoạn quán → quán thiếu shape ⇒ estimated = true (chip "ước lượng")', () => {
    setup(null);
    const view = readHook();
    expect(view.chain?.estimated).toBe(true);
  });

  it('vòng của đề xuất cũ (key lệch) không được dùng', () => {
    setup(SHAPE, `${b.id},${a.id}`);
    const view = readHook();
    expect(view.chain).toBeNull();
  });
});

/* ---------- i18n ---------- */

describe('i18n algo.route / algo.why / workspace.omp', () => {
  const keys = (o: Record<string, unknown>, prefix = ''): string[] =>
    Object.entries(o).flatMap(([k, v]) =>
      typeof v === 'object' && v !== null ? keys(v as Record<string, unknown>, `${prefix}${k}.`) : [`${prefix}${k}`],
    );

  for (const group of ['route', 'why'] as const) {
    it(`${group}: đủ khoá ở VI và EN, không chuỗi rỗng, cùng biến nội suy`, () => {
      const vg = vi.algo[group] as unknown as Record<string, string>;
      const eg = en.algo[group] as unknown as Record<string, string>;
      const vk = keys(vg).sort();
      expect(keys(eg).sort()).toEqual(vk);
      for (const k of vk) {
        expect(vg[k].length).toBeGreaterThan(0);
        expect(eg[k].length).toBeGreaterThan(0);
        const vars = (x: string) => (x.match(/{{\w+}}/g) ?? []).sort().join();
        expect(vars(eg[k])).toBe(vars(vg[k]));
      }
    });
  }

  it('workspace.omp đủ khoá ở VI và EN', () => {
    const vk = keys(vi.workspace.omp as unknown as Record<string, unknown>).sort();
    const ek = keys(en.workspace.omp as unknown as Record<string, unknown>).sort();
    expect(ek).toEqual(vk);
  });
});
