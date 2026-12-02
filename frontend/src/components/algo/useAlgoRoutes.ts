// Nối store ↔ API cho lớp đường (T-96): đường của mình tới quán đề xuất đang hiệu lực + đường giữa các mục lịch.
import { useEffect, useMemo } from 'react';
import { useAlgoStore } from '../../store/useAlgoStore';
import { usePlaceStore } from '../../store/usePlaceStore';
import { useRoomStore } from '../../store/useRoomStore';
import { useScheduleStore } from '../../store/useScheduleStore';
import type { LatLng, MyRoutes, Place, ScheduleItem } from '../../types';
import type { MyRouteInput, RecommendedChainInput, ScheduleRouteInput } from './RouteLayer';

/** Lịch cần ≥ 2 mục ở ngày phòng mới có đường giữa quán (§5.5, cùng phạm vi mục 38). */
export const MIN_SCHEDULE_ITEMS = 2;

const coordOf = (p: Pick<Place, 'latitude' | 'longitude'> | undefined): LatLng | null =>
  p && p.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;

export const dayItems = (items: readonly ScheduleItem[]) => items.filter((i) => i.day_offset === 0);

/** Chữ ký lịch: đổi giờ / thứ tự / quán của mục → tải lại; kèm toạ độ quán (PLACE_UPDATED đổi toạ độ). */
export function scheduleRoutesKey(items: readonly ScheduleItem[], places: readonly Pick<Place, 'id' | 'latitude' | 'longitude'>[]): string {
  const byId = new Map(places.map((p) => [p.id, p]));
  return JSON.stringify(
    dayItems(items).map((i) => [i.id, i.place_id, i.start_minute, i.end_minute, byId.get(i.place_id)?.latitude ?? null, byId.get(i.place_id)?.longitude ?? null]),
  );
}

export interface RecommendedChainSummary extends RecommendedChainInput {
  key: string;
  stopNames: string[];
  totalMinutes: number;
  toMinutes: number;
  backMinutes: number;
  estimated: boolean;
}

export interface AlgoRoutesView {
  /** Quán đề xuất còn hiệu lực từ OMP + Layered DP đa chặng. */
  recommendedIds: string[];
  /** Dành cho trường hợp 1 chặng (K = 1). */
  mine: (MyRouteInput & { name: string })[];
  /** Chuỗi nối tiếp Nhà mình -> Quán 1 -> ... -> Quán K -> Nhà mình khi K >= 2. */
  chain: RecommendedChainSummary | null;
  schedule: ScheduleRouteInput | null;
  /** Có đề xuất mà mình chưa chia sẻ vị trí → nhắc chia sẻ. */
  needShare: boolean;
}

export function useAlgoRoutes(roomId: string | undefined): AlgoRoutesView {
  const omp = useAlgoStore((s) => s.ompRecommendation);
  const myRoutes = useAlgoStore((s) => s.myRoutes);
  const noOrigin = useAlgoStore((s) => s.myRoutesNoOrigin);
  const scheduleRoutes = useAlgoStore((s) => s.scheduleRoutes);
  const places = usePlaceStore((s) => s.places);
  const items = useScheduleStore((s) => s.items);
  const me = useRoomStore((s) => s.currentMember);

  const recommendedIds = useMemo(() => {
    if (!omp?.available) return [];
    const byId = new Map(places.map((p) => [p.id, p]));
    return omp.recommended_place_ids.filter((id) => {
      const p = byId.get(id);
      return Boolean(p && p.status !== 'REJECTED' && coordOf(p));
    });
  }, [omp, places]);
  const routeFetchIds = useMemo(() => {
    if (recommendedIds.length === 0) return [];
    if (recommendedIds.length === 1) return [recommendedIds[0]];
    const first = recommendedIds[0];
    const last = recommendedIds[recommendedIds.length - 1];
    return first === last ? [first] : [first, last];
  }, [recommendedIds]);
  const recKey = routeFetchIds.join(',');
  const myOrigin = useMemo<LatLng | null>(
    () => (me?.has_origin && me.origin_lat != null && me.origin_lng != null ? { lat: me.origin_lat, lng: me.origin_lng } : null),
    [me?.has_origin, me?.origin_lat, me?.origin_lng],
  );
  const originKey = myOrigin ? `${myOrigin.lat},${myOrigin.lng}` : '';

  // Đường của mình: chỉ cần chặng đầu (tới quán 1) và chặng cuối (về từ quán K)
  useEffect(() => {
    if (!roomId) return;
    const st = useAlgoStore.getState();
    if (!originKey || !recKey) {
      st.clearMyRoutes();
      return;
    }
    const timer = setTimeout(() => void st.fetchMyRoutes(roomId, recKey.split(',')), 150);
    return () => clearTimeout(timer);
  }, [roomId, recKey, originKey]);

  // Đường giữa các mục lịch
  const sKey = useMemo(() => scheduleRoutesKey(items, places), [items, places]);
  const enoughItems = dayItems(items).length >= MIN_SCHEDULE_ITEMS;
  useEffect(() => {
    if (!roomId || !enoughItems) return;
    const timer = setTimeout(() => void useAlgoStore.getState().fetchScheduleRoutes(roomId), 300);
    return () => clearTimeout(timer);
  }, [roomId, sKey, enoughItems]);

  const mine = useMemo(() => {
    if (!myOrigin || recommendedIds.length !== 1) return [];
    const byId = new Map(places.map((p) => [p.id, p]));
    const id = recommendedIds[0];
    const r: MyRoutes | undefined = myRoutes[id];
    const p = byId.get(id);
    return r && p ? [{ routes: r, origin: myOrigin, place: coordOf(p), name: p.name }] : [];
  }, [recommendedIds, myRoutes, myOrigin, places]);

  const chain = useMemo<RecommendedChainSummary | null>(() => {
    if (!myOrigin || recommendedIds.length < 2) return null;
    const byId = new Map(places.map((p) => [p.id, p]));
    const firstId = recommendedIds[0];
    const lastId = recommendedIds[recommendedIds.length - 1];
    const firstRoute = myRoutes[firstId];
    const lastRoute = myRoutes[lastId];
    if (!firstRoute || !lastRoute) return null;

    const stops: LatLng[] = [];
    const stopNames: string[] = [];
    for (const id of recommendedIds) {
      const p = byId.get(id);
      const coord = coordOf(p);
      if (!p || !coord) return null;
      stops.push(coord);
      stopNames.push(p.name);
    }

    const toFirst = firstRoute.to_place;
    const fromLast = lastRoute.to_home;
    const myTrip = me ? omp?.member_round_trips.find((m) => m.member_id === me.id) : undefined;
    const totalMinutes = myTrip?.minutes ?? toFirst.minutes + fromLast.minutes;

    return {
      key: recommendedIds.join('>'),
      origin: myOrigin,
      stops,
      stopNames,
      toFirst,
      fromLast,
      toMinutes: toFirst.minutes,
      backMinutes: fromLast.minutes,
      totalMinutes,
      estimated: Boolean(omp?.estimated || !toFirst.shape || !fromLast.shape),
    };
  }, [myOrigin, recommendedIds, places, myRoutes, me, omp]);

  const schedule = useMemo<ScheduleRouteInput | null>(() => {
    if (!enoughItems || !scheduleRoutes) return null;
    const byId = new Map(places.map((p) => [p.id, p]));
    const itemCoords = new Map<string, LatLng>();
    for (const i of dayItems(items)) {
      const c = coordOf(byId.get(i.place_id));
      if (c) itemCoords.set(i.id, c);
    }
    // Chỉ giữ chặng mà cả hai mục còn trên lịch (bản cũ trong lúc chờ tải lại)
    const legs = scheduleRoutes.legs.filter((l) => itemCoords.has(l.from_item_id) && itemCoords.has(l.to_item_id));
    return { legs, itemCoords };
  }, [enoughItems, scheduleRoutes, items, places]);

  return {
    recommendedIds,
    mine,
    chain,
    schedule,
    needShare: recommendedIds.length > 0 && (!myOrigin || noOrigin),
  };
}
