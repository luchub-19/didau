import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, Place, Room } from '../../types';
import { useLanguage } from '../../i18n/useLanguage';
import { formatDistance, formatMoney, formatTime } from '../../i18n/format';
import { cuisineLabel } from '../../i18n/osm';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { CaretLeft, CaretRight, MapPin } from '../ui/Icon';
import { getMotionTier } from '../../motion/useMotionTier';
import { Button } from '../ui/Button';
import { useMapStore } from '../../store/useMapStore';
import { useScheduleStore } from '../../store/useScheduleStore';
import { planBudget } from '../../room/budget';
import { usePresenceStore } from '../../store/usePresenceStore';
import { useAlgoStore } from '../../store/useAlgoStore';
import { centerVisible } from '../../room/groupCenter';
import type { PlaceQuota } from '../../room/placeLimit';
import { useNearbyPois, type NearbyPois } from '../map/NearbySuggestions';
import type { PeerMap } from '../../stage/presence/rules';
import type { GroupCenterResponse, Poi } from '../../types';
import { COLLECTION_CODES, type CollectionCode } from '../../room/curated';
import { useBrandData } from '../../brands/useBrandData';
import { useDishData } from '../../dishes/useDishData';
import { useCuratedData } from '../../room/useCuratedData';
import {
  collectionItems,
  fitsRoomAndBudget,
  findAddedPlace,
  groupNearbyItems,
  groupWatching,
  itemFromCurated,
  itemFromPoi,
  nearbyRailMode,
  nonEmptyCollections,
  remainingBudget,
  type DiscoveryItem,
} from '../../room/discovery';
import { placeThumb } from '../../room/placeView';
import { DiscoveryCard, DiscoveryCardSkeleton } from './DiscoveryCard';
import { railMask } from '../../room/discoveryAdd';

/* ---------- Một dải ---------- */

/** Thẻ đầu/cuối hiện ≥ 95 % thì coi như đã chạm mép dải. */
const EDGE_RATIO = 0.95;

const RailNavButton: React.FC<{ dir: -1 | 1; disabled: boolean; label: string; onClick: () => void }> = ({
  dir,
  disabled,
  label,
  onClick,
}) => (
  <button
    type="button"
    onClick={onClick}
    disabled={disabled}
    aria-label={label}
    title={label}
    data-testid={dir < 0 ? 'rail-prev' : 'rail-next'}
    className="inline-flex h-9 w-9 items-center justify-center rounded-full border border-line bg-surface text-ink transition-colors hover:bg-surface-2 disabled:cursor-default disabled:opacity-40 disabled:hover:bg-surface focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
  >
    {dir < 0 ? <CaretLeft size={18} weight="bold" aria-hidden="true" /> : <CaretRight size={18} weight="bold" aria-hidden="true" />}
  </button>
);

const Rail: React.FC<{
  testId: string;
  title: string;
  subtitle?: string;
  /** Dòng nhắc / điều khiển nằm giữa tiêu đề và thẻ (chip chủ đề, nhắc điểm hẹn). */
  header?: React.ReactNode;
  children: React.ReactNode;
}> = ({ testId, title, subtitle, header, children }) => {
  const { t } = useTranslation();
  const listRef = useRef<HTMLUListElement>(null);
  const [edge, setEdge] = useState({ start: true, end: false });
  const count = React.Children.count(children);

  // Theo dõi thẻ đầu + cuối bằng IntersectionObserver (trình duyệt tự tính, không chạy JS mỗi khung cuộn)
  useEffect(() => {
    const list = listRef.current;
    if (!list || typeof IntersectionObserver === 'undefined') return;
    const first = list.firstElementChild;
    const last = list.lastElementChild;
    if (!first || !last) return;
    const io = new IntersectionObserver(
      (entries) => {
        setEdge((prev) => {
          let next = prev;
          for (const e of entries) {
            const done = e.intersectionRatio >= EDGE_RATIO;
            if (e.target === first && next.start !== done) next = { ...next, start: done };
            if (e.target === last && next.end !== done) next = { ...next, end: done };
          }
          return next;
        });
      },
      { root: list, threshold: [0, EDGE_RATIO] },
    );
    io.observe(first);
    if (last !== first) io.observe(last);
    return () => io.disconnect();
  }, [count]);

  const step = (dir: -1 | 1) => {
    const list = listRef.current;
    if (!list) return;
    // Lật gần trọn khung nhìn, chừa một phần thẻ làm mốc để không mất dấu
    list.scrollBy({
      left: dir * Math.max(160, list.clientWidth - 80),
      behavior: getMotionTier() === 'static' ? 'auto' : 'smooth',
    });
  };

  const scrollable = !(edge.start && edge.end);
  const mask = railMask(edge.start, edge.end);

  return (
    <section aria-label={title} data-testid={testId} className="min-w-0">
      <div className="flex items-start justify-between gap-3">
        <div className="min-w-0">
          <h3 className="text-[15px] font-semibold text-ink-2">{title}</h3>
          {subtitle && <p className="mt-0.5 text-caption text-ink-3">{subtitle}</p>}
        </div>
        {/* Nút ‹ › chỉ cho chuột/touchpad; cảm ứng vuốt như cũ */}
        {scrollable && (
          <div className="-my-1.5 hidden shrink-0 gap-1.5 [@media(hover:hover)_and_(pointer:fine)]:flex" data-testid="rail-nav">
            <RailNavButton dir={-1} disabled={edge.start} label={t('discovery.railPrev')} onClick={() => step(-1)} />
            <RailNavButton dir={1} disabled={edge.end} label={t('discovery.railNext')} onClick={() => step(1)} />
          </div>
        )}
      </div>
      {header}
      <ul
        ref={listRef}
        role="list"
        aria-label={t('discovery.railAria', { title })}
        data-edge-start={edge.start ? 'true' : undefined}
        data-edge-end={edge.end ? 'true' : undefined}
        style={mask ? { maskImage: mask, WebkitMaskImage: mask } : undefined}
        className="-mx-4 mt-1.5 flex snap-x scroll-pl-4 gap-3 overflow-x-auto overscroll-x-contain px-4 pb-1 pt-1"
      >
        {React.Children.map(children, (child, i) => (
          <li key={i} className="shrink-0">
            {child}
          </li>
        ))}
      </ul>
    </section>
  );
};

const SkeletonRail: React.FC<{ testId: string; title: string }> = ({ testId, title }) => {
  const { t } = useTranslation();
  return (
    <section aria-label={title} aria-busy="true" data-testid={testId} className="min-w-0">
      <h3 className="text-[15px] font-semibold text-ink-2">{title}</h3>
      <p className="sr-only" role="status">
        {t('discovery.loading')}
      </p>
      <div className="-mx-4 mt-2.5 flex gap-3 overflow-hidden px-4 pb-1">
        <DiscoveryCardSkeleton />
        <DiscoveryCardSkeleton />
        <DiscoveryCardSkeleton />
      </div>
    </section>
  );
};

/* ---------- Bốn dải ---------- */

export interface DiscoveryRailsProps {
  room: Room;
  places: Place[];
  members: Member[];
  currentMemberId?: string;
  isHost: boolean;
  /** Mở trang chi tiết (xem trước) của quán chưa trong danh sách. */
  onOpenItem: (item: DiscoveryItem) => void;
  /** Mở quán đã trong danh sách (dải "Nhóm đang để ý"). */
  onOpenPlace: (place: Place) => void;
  /** Bấm ＋ trên thẻ; `anchor` là nút ＋ (để bảng chọn chặng neo vào). */
  onAddItem: (item: DiscoveryItem, anchor: HTMLElement) => void;
  /** Khoá của thẻ đang mở bảng "Thêm vào hoạt động nào?" (nút ＋ của nó ở trạng thái mở). */
  pendingAddKey?: string | null;
  /** Khoá các thẻ đang gọi API thêm. */
  addingKeys: ReadonlySet<string>;
  /** Host: đặt điểm hẹn ở giữa bản đồ. */
  onSetOrigin?: () => void;
  /** Hạn mức đề xuất của mình (CR-14): đủ thì khoá nút ＋ trên mọi thẻ. */
  quota?: PlaceQuota;
  /** Ghi đè nguồn dữ liệu (test, vì SSR đọc store ở trạng thái đầu); thiếu thì đọc từ store như thường. */
  source?: {
    nearby?: NearbyPois;
    poisById?: Record<string, Poi>;
    peers?: PeerMap;
    groupCenter?: GroupCenterResponse | null;
  };
}

export const DiscoveryRails: React.FC<DiscoveryRailsProps> = ({
  room,
  places,
  members,
  currentMemberId,
  isHost,
  onOpenItem,
  onOpenPlace,
  onAddItem,
  addingKeys,
  onSetOrigin,
  quota,
  pendingAddKey = null,
  source,
}) => {
  const { t } = useTranslation();
  const lang = useLanguage().lang;
  const data = useCuratedData();
  const brands = useBrandData();
  const dishes = useDishData();
  const storePois = useMapStore((s) => s.poisById);
  const storePeers = usePresenceStore((s) => s.peers);
  const storeNearby = useNearbyPois(room);
  const poisById = source?.poisById ?? storePois;
  const peers = source?.peers ?? storePeers;
  const nearby = source?.nearby ?? storeNearby;
  const storeCenter = useAlgoStore((s) => s.groupCenter);
  const groupCenter = source && 'groupCenter' in source ? source.groupCenter : storeCenter;
  // ≥2 người chia sẻ vị trí → dải 1 đổi thành "Gần cả nhóm" và mọi khoảng cách tính từ tâm nhóm
  const centerPoint = centerVisible(groupCenter) ? groupCenter.center : null;
  const mode = nearbyRailMode(centerPoint !== null, nearby.hasOrigin);
  const refOrigin = centerPoint ?? nearby.origin;
  const [collection, setCollection] = useState<CollectionCode | null>(null);
  // Phần ngân sách đã dùng cho các quán trong lịch (0 khi chưa có lịch, vd. giai đoạn ①)
  const scheduleItems = useScheduleStore((s) => s.items);
  const spentOnPlan = useMemo(() => planBudget({ schedule: scheduleItems, places }).spent, [scheduleItems, places]);

  const metaFor = (it: DiscoveryItem): string => {
    const parts: string[] = [];
    if (it.distanceKm != null && mode !== 'city') parts.push(formatDistance(it.distanceKm, lang));
    if (it.priceVnd) parts.push(formatMoney(it.priceVnd, lang));
    const cuisine = cuisineLabel(it.poi.cuisine, lang);
    if (cuisine) parts.push(cuisine);
    return parts.join(' · ') || t((CATEGORY_METADATA[it.category] ?? CATEGORY_METADATA.OTHER).labelKey);
  };

  const renderItem = (it: DiscoveryItem) => (
    <DiscoveryCard
      key={it.key}
      name={it.name}
      category={it.category}
      thumb={it.thumb}
      illustration={it.illustration}
      lat={it.lat}
      lng={it.lng}
      city={room.city}
      meta={metaFor(it)}
      added={findAddedPlace(it.poi, places) !== null}
      adding={addingKeys.has(it.key)}
      onOpen={() => onOpenItem(it)}
      onAdd={(anchor) => onAddItem(it, anchor)}
      addExpanded={pendingAddKey === it.key}
      addLockedReason={quota?.reached ? t('algo.limit.reached', { limit: quota.limit }) : undefined}
    />
  );

  // Dải 1 — gần điểm hẹn
  const nearbyItems = useMemo(
    () =>
      centerPoint && groupCenter
        ? groupNearbyItems(groupCenter.nearby_pois, centerPoint, data, undefined, brands, dishes)
        : nearby.pois.map((p) => itemFromPoi(p, nearby.origin, data, brands, dishes)),
    [centerPoint, groupCenter, nearby.pois, nearby.origin, data, brands, dishes],
  );

  // Dải 2 — bộ sưu tập (chip chủ đề)
  const collections = useMemo(() => nonEmptyCollections(COLLECTION_CODES, data), [data]);
  const activeCollection = collection && collections.includes(collection) ? collection : (collections[0] ?? null);
  const collectionList = useMemo(
    () =>
      activeCollection ? collectionItems(activeCollection, refOrigin, data, poisById, undefined, brands, dishes) : [],
    [activeCollection, refOrigin, data, poisById, brands, dishes],
  );

  // Dải 3 — hợp giờ và ngân sách (quán tuyển chọn + quán đã tải từ bản đồ)
  const fitsList = useMemo(() => {
    if (!data) return [];
    const byKey = new Map<string, DiscoveryItem>();
    for (const e of data.places) {
      const it = itemFromCurated(e, refOrigin, data, poisById, brands, dishes);
      byKey.set(it.key, it);
    }
    for (const it of nearbyItems) if (!byKey.has(it.key)) byKey.set(it.key, it);
    return fitsRoomAndBudget([...byKey.values()], room, undefined, spentOnPlan);
  }, [data, refOrigin, poisById, nearbyItems, room, spentOnPlan, brands, dishes]);

  // Dải 4 — nhóm đang để ý
  const watching = useMemo(
    () => groupWatching(peers, currentMemberId, places, members),
    [peers, currentMemberId, places, members],
  );

  const budget = remainingBudget(room, spentOnPlan);
  const range = `${formatTime(room.start_minute ?? 1020, lang)}–${formatTime(room.end_minute ?? 1380, lang)}`;

  return (
    <div className="space-y-6" data-testid="discovery-rails">
      {/* 1. Gần điểm hẹn */}
      {mode !== 'group' && nearby.status === 'pending' ? (
        <SkeletonRail testId="rail-nearby" title={t('discovery.rail.nearby')} />
      ) : nearbyItems.length > 0 ? (
        <Rail
          testId="rail-nearby"
          title={
            mode === 'group'
              ? t('discovery.rail.nearbyGroup')
              : mode === 'meeting'
                ? t('discovery.rail.nearby')
                : t('discovery.rail.nearbyCity')
          }
          header={
            mode === 'city' && (
              <div className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1" data-testid="origin-hint">
                <p className="text-[14px] text-ink-2">
                  {isHost ? t('discovery.originHint') : t('discovery.originHintGuest')}
                </p>
                {isHost && onSetOrigin && (
                  <Button variant="secondary" onClick={onSetOrigin} leftIcon={<MapPin size={16} />}>
                    {t('discovery.setOrigin')}
                  </Button>
                )}
              </div>
            )
          }
        >
          {nearbyItems.map(renderItem)}
        </Rail>
      ) : null}

      {/* 2. Bộ sưu tập (chờ chunk tuyển chọn → skeleton) */}
      {!data && <SkeletonRail testId="rail-collections" title={t('discovery.rail.collections')} />}
      {data && collectionList.length > 0 && (
        <Rail
          testId="rail-collections"
          title={t('discovery.rail.collections')}
          header={
            <div
              role="group"
              aria-label={t('discovery.collectionsAria')}
              className="-mx-4 mt-2 flex gap-2 overflow-x-auto px-4 pb-0.5"
            >
              {collections.map((code) => (
                <button
                  key={code}
                  type="button"
                  aria-pressed={code === activeCollection}
                  onClick={() => setCollection(code)}
                  className={`inline-flex min-h-[44px] shrink-0 items-center rounded-full border px-4 text-label font-semibold transition-colors focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text ${
                    code === activeCollection
                      ? 'border-accent/40 bg-accent-soft text-accent-text'
                      : 'border-line bg-surface text-ink-2 hover:bg-surface-2'
                  }`}
                >
                  {t(`curated.collection.${code}`)}
                </button>
              ))}
            </div>
          }
        >
          {collectionList.map(renderItem)}
        </Rail>
      )}

      {/* 3. Hợp giờ và ngân sách */}
      {fitsList.length > 0 && (
        <Rail
          testId="rail-fits"
          title={t('discovery.rail.fits')}
          subtitle={
            budget !== null
              ? t('discovery.fitsDescBudget', { range, budget: formatMoney(budget, lang) })
              : t('discovery.fitsDesc', { range })
          }
        >
          {fitsList.map(renderItem)}
        </Rail>
      )}

      {/* 4. Nhóm đang để ý — chỉ khi có ≥2 người online và có quán đang được xem */}
      {watching.items.length > 0 && (
        <Rail testId="rail-watching" title={t('discovery.rail.watching')}>
          {watching.items.map((w) => {
            const th = placeThumb(w.place, data, brands, dishes);
            return (
              <DiscoveryCard
                key={w.place.id}
                name={w.place.name}
                category={w.place.category}
                thumb={th.src}
                illustration={Boolean(th.dish)}
                lat={w.place.latitude}
                lng={w.place.longitude}
                city={room.city}
                meta={w.place.address || t((CATEGORY_METADATA[w.place.category] ?? CATEGORY_METADATA.OTHER).labelKey)}
                added
                onOpen={() => onOpenPlace(w.place)}
                viewers={w.shown}
                extraViewers={w.extra}
              />
            );
          })}
        </Rail>
      )}
    </div>
  );
};
