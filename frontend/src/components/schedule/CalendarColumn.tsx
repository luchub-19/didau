import React, { Suspense, lazy, useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ConflictAlert, FeasibilityLeg, Member, Place, Room, ScheduleItem } from '../../types';
import {
  DAY_MINUTES,
  DEFAULT_WINDOW,
  MAX_COLUMNS,
  PX_PER_MIN,
  dropSlot,
  findTimeOverlaps,
  fromLinearSlot,
  gridRange,
  isOnCalendarGrid,
  layoutColumns,
  toLinearSlot,
  yAtMinute,
  type CalendarGrid,
  type Slot,
} from '../../room/calendar';
import {
  autoScrollStep,
  calendarChannel,
  keyboardSlot,
  scrollParent,
  useCalendarChannel,
  useCalendarDrag,
  type ExternalCalendarDrag,
} from '../../room/useCalendarDrag';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { useScheduleStore } from '../../store/useScheduleStore';
import { useConflictStore } from '../../store/useConflictStore';
import { useAlgoStore } from '../../store/useAlgoStore';
import {
  dismissKey,
  estimateFeasibility,
  isShortLeg,
  loadDismissed,
  pickLeg,
  planSummary,
  saveDismissed,
  stripVisible,
  toExportPlan,
  type LatLng,
} from '../../room/travel';
import { formatMinutes } from '../../i18n/format';
import { useWorkspaceLayout } from '../shell/workspace';
import { useLanguage, type Language } from '../../i18n/useLanguage';
import { formatTime, formatTimeWindow } from '../../i18n/format';
import { describeConflict } from '../../i18n/serverText';
import { buildInviteUrl } from '../room/shareRoom';
import { RoomShareDialog } from '../room/RoomShareDialog';
import { buildScheduleIcs, downloadIcs, icsFileName } from '../../stage/reveal/actions';
import { Button } from '../ui/Button';
import { Skeleton } from '../ui/Skeleton';
import { toast } from '../ui/toastStore';
import { CalendarBlank, Clock, ImageSquare, Plus, ShareNetwork, Sparkle, WarningCircle } from '../ui/Icon';
import { AutoPlanButton } from './AutoPlanButton';
import { AutoPlanPreview } from './AutoPlanPreview';
import {
  consumeReopenExport,
  hasSubmittedProductFeedback,
  saveFeedbackContext,
} from '../feedback/feedbackStorage';
import { CalendarEvent } from './CalendarEvent';
import { TravelStrip, type TravelNote } from './TravelStrip';

/** Popup ô (T-81): chunk riêng, chỉ tải khi bấm ô đầu tiên. KHÔNG re-export ở `schedule/index.ts` (sẽ gộp lại vào bundle chính). */
const CalendarItemLayer = lazy(() =>
  import('./CalendarItemPopover').then((m) => ({ default: m.CalendarItemLayer })),
);

/** Modal "Xuất kế hoạch" (T-82): chunk riêng (thẻ + html-to-image), chỉ tải khi bấm nút. */
const ExportPlanModal = lazy(() => import('../../stage/card').then((m) => ({ default: m.ExportPlanModal })));

/** `useLayoutEffect` chỉ ở trình duyệt (render tĩnh trong test không cảnh báo). */
const useClientLayoutEffect = typeof window === 'undefined' ? useEffect : useLayoutEffect;

/** Bàn phím: dừng bấm 600 ms thì lưu (DESIGN gđ6 §3). */
const KEYBOARD_SAVE_MS = 600;
/** Khe 2px giữa hai ô liền nhau. */
const EVENT_GAP_PX = 2;
/** Gộp các thay đổi lịch liên tiếp trước khi hỏi lại `GET /schedule/feasibility`. */
const FEASIBILITY_DEBOUNCE_MS = 300;
/** Luật xung đột có dải di chuyển riêng (pastel, không đỏ) → không viền đỏ/đếm ở chip xung đột. */
const TRAVEL_RULE = 'TRAVEL_TIME';

/**
 * Quán đang được kéo từ ngoài lịch. Thường đến từ `calendarChannel` (nguồn kéo T-80); prop `externalDrag` (test,
 * nơi gọi cũ) thắng kênh. Cột chỉ vẽ ô xem trước đã snap khi con trỏ ở phần lưới đang nhìn thấy; prop có
 * `dropped = true` trong lưới → gọi `onExternalDrop(placeId, slot)`.
 */
export type { ExternalCalendarDrag };

export interface CalendarColumnProps {
  roomId: string;
  room?: Room | null;
  items: ScheduleItem[];
  places: Place[];
  members?: Member[];
  isHost?: boolean;
  /** Mặc định đọc `useConflictStore`. */
  conflicts?: ConflictAlert[];
  onOpenAddModal?: () => void;
  /** Thay popup mặc định (test, nơi gọi riêng). Thiếu → `CalendarItemPopover` (xem/sửa giờ + ghi chú, bỏ khỏi lịch). */
  onOpenItem?: (itemId: string, anchorRect: DOMRect) => void;
  externalDrag?: ExternalCalendarDrag | null;
  onExternalDrop?: (placeId: string, slot: Slot) => void;
  /** Giờ hiện tại (test). Thiếu → đồng hồ thật, cập nhật mỗi phút khi tab hiện. */
  now?: Date;
  /** Khay "Chưa xếp lịch" (mobile, T-80): nằm trong đầu cột dính, ngay trên lưới. */
  tray?: React.ReactNode;
}

/** Nhãn giờ ở gutter: VI `18:00`, EN `6 PM`. */
function hourLabel(minute: number, lang: Language): string {
  if (lang !== 'en') return formatTime(minute, 'vi');
  const h = Math.floor(minute / 60) % 24;
  return `${h % 12 === 0 ? 12 : h % 12} ${h < 12 ? 'AM' : 'PM'}`;
}

const pad2 = (n: number) => String(n).padStart(2, '0');
const localIsoDate = (d: Date) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

/** Đồng hồ phút cho nhãn giờ hiện tại: `setInterval` 60 s, dừng khi tab ẩn. Chỉ chạy khi `enabled`. */
function useMinuteClock(enabled: boolean, fixed?: Date): Date {
  const [now, setNow] = useState(() => fixed ?? new Date());
  useEffect(() => {
    if (fixed || !enabled || typeof document === 'undefined') return;
    let id: ReturnType<typeof setInterval> | null = null;
    const start = () => {
      setNow(new Date());
      if (id === null) id = setInterval(() => setNow(new Date()), 60_000);
    };
    const stop = () => {
      if (id !== null) clearInterval(id);
      id = null;
    };
    const onVis = () => (document.hidden ? stop() : start());
    if (!document.hidden) start();
    document.addEventListener('visibilitychange', onVis);
    return () => {
      stop();
      document.removeEventListener('visibilitychange', onVis);
    };
  }, [enabled, fixed]);
  return fixed ?? now;
}

/** Vạch kẻ và nhãn giờ của lưới. */
function gridMarks(grid: CalendarGrid) {
  const hours: number[] = [];
  const halves: number[] = [];
  for (let m = Math.ceil(grid.start / 30) * 30; m <= grid.end; m += 30) (m % 60 === 0 ? hours : halves).push(m);
  return { hours, halves };
}

export const CalendarColumn: React.FC<CalendarColumnProps> = ({
  roomId,
  room = null,
  items,
  places,
  members = [],
  isHost = false,
  conflicts: propConflicts,
  onOpenAddModal,
  onOpenItem,
  externalDrag = null,
  onExternalDrop,
  now: fixedNow,
  tray,
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const layout = useWorkspaceLayout();

  const moveItems = useScheduleStore((s) => s.moveItems);
  const fetchSchedule = useScheduleStore((s) => s.fetchSchedule);
  const previewAutoPlan = useScheduleStore((s) => s.previewAutoPlan);
  const isLoading = useScheduleStore((s) => s.isLoading);
  const storeConflicts = useConflictStore((s) => s.conflicts);
  const evaluateConflicts = useConflictStore((s) => s.evaluateConflicts);
  const conflicts = propConflicts ?? storeConflicts;

  const [isPreviewOpen, setIsPreviewOpen] = useState(false);
  // `undefined` = chưa mở lần nào (chưa tải chunk); sau đó giữ mount để Sheet chạy hoạt ảnh đóng
  const [exportOpen, setExportOpen] = useState<boolean | undefined>(undefined);
  const feedbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const feedbackTriggeredRef = useRef(false);

  // Khi quay về từ trang đánh giá → tự mở lại modal Export plan cho người dùng xem tiếp
  useEffect(() => {
    if (consumeReopenExport(roomId)) {
      feedbackTriggeredRef.current = true;
      setExportOpen(true);
    }
  }, [roomId]);
  const [openCluster, setOpenCluster] = useState<number | null>(null);
  // Popup ô: `undefined` = chưa mở lần nào (chưa tải chunk); `null` = đóng nhưng lớp còn sống (thanh Hoàn tác)
  const [popup, setPopup] = useState<{ id: string; rect: DOMRect | null } | null | undefined>(undefined);
  const [announce, setAnnounce] = useState('');
  // Hiệu ứng nháy đỏ nổi bật ngắn khi bấm "Jump to conflict" (chạy lại được mỗi lần bấm)
  const [conflictHighlight, setConflictHighlight] = useState(false);
  const conflictFlashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const conflictFlashRaf = useRef<number | null>(null);
  // Bản nháp bàn phím (↑/↓): lưu sau 600 ms không bấm
  const [kbDraft, setKbDraft] = useState<{ id: string; slot: Slot } | null>(null);
  const kbTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const kbRef = useRef(kbDraft);
  kbRef.current = kbDraft;
  const refocusId = useRef<string | null>(null);
  const gridRef = useRef<HTMLDivElement>(null);
  const headerRef = useRef<HTMLDivElement>(null);
  const channelDrag = useCalendarChannel((s) => s.drag);
  const pendingDrops = useCalendarChannel((s) => s.pending);
  const focusId = useCalendarChannel((s) => s.focusId);
  // Tăng khi khung cuộn trôi trong lúc kéo từ ngoài (ô xem trước tính lại theo vị trí lưới mới)
  const [scrollTick, setScrollTick] = useState(0);

  const placeMap = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const roomWindow = {
    start_minute: room?.start_minute ?? DEFAULT_WINDOW.start,
    end_minute: room?.end_minute ?? DEFAULT_WINDOW.end,
  };
  const grid = useMemo(
    () => gridRange(roomWindow, items),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [roomWindow.start_minute, roomWindow.end_minute, items],
  );
  const firstDay = useMemo(
    () =>
      items
        .filter((i) => isOnCalendarGrid(i, grid))
        .map((i) => ({ ...i, day_offset: 0, ...toLinearSlot(i) })),
    [items, grid],
  );
  const otherDays = items.length - firstDay.length;
  const range = (s: Slot) =>
    t('calendar.range', { start: formatTime(s.start_minute, lang), end: formatTime(s.end_minute, lang) });

  // Phát hiện trùng giờ tức thời ngay trên client (ngay cả khi server chưa trả conflict mới)
  const timeOverlaps = useMemo(() => findTimeOverlaps(items), [items]);

  // Xung đột theo mục: câu mô tả của mọi xung đột chứa mục (ô chỉ báo icon, popup hiện đầy đủ)
  const itemConflicts = useMemo(() => {
    const map = new Map<string, { messages: string[] }>();
    for (const c of conflicts) {
      if (c.entity_type !== 'SCHEDULE' || !Array.isArray(c.entity_ids) || c.rule_code === TRAVEL_RULE) continue;
      const text = describeConflict(c, { scheduleItems: items, places }, t);
      for (const id of c.entity_ids) {
        const e = map.get(id) ?? { messages: [] };
        e.messages.push(text);
        map.set(id, e);
      }
    }
    for (const id of timeOverlaps.itemIds) {
      if (!map.has(id)) {
        map.set(id, { messages: [t('conflict.generic.TIME_OVERLAP')] });
      }
    }
    return map;
  }, [conflicts, items, places, t, timeOverlaps]);
  // Chỉ đếm xung đột còn chạm mục đang có (xung đột cũ của mục đã xoá chờ đánh giá lại thì bỏ qua)
  const scheduleConflictCount = useMemo(() => {
    const ids = new Set(items.map((i) => i.id));
    return conflicts.filter(
      (c) => c.entity_type === 'SCHEDULE' && c.rule_code !== TRAVEL_RULE && c.entity_ids?.some((id) => ids.has(id)),
    ).length;
  }, [conflicts, items]);
  const effectiveConflictCount = Math.max(scheduleConflictCount, timeOverlaps.pairCount);
  const hasBlockingConflict = effectiveConflictCount > 0;

  const commit = useCallback(
    async (id: string, slot: Slot) => {
      const name = items.find((i) => i.id === id)?.place_name ?? '';
      setAnnounce(t('calendar.moved', { name, range: range(slot) }));
      const normalized = fromLinearSlot(slot);
      try {
        await moveItems(roomId, [{ id, ...normalized }]);
        void evaluateConflicts(roomId).catch(() => {});
      } catch {
        toast.error(t('calendar.saveFailed'));
      }
    },
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [items, moveItems, evaluateConflicts, roomId, t, lang],
  );

  const { drag, selectedId, onPointerDown, consumeClick, clearSelection, slotAtClientY, isInsideGrid } =
    useCalendarDrag({ grid, gridRef, pxPerMin: PX_PER_MIN, onCommit: (id, slot) => void commit(id, slot) });
  const dragging = drag?.active ? drag : null;

  // Kéo từ ngoài (T-80): chỗ thả = phần lưới đang nhìn thấy (trừ khung cuộn và đầu cột dính đè lên lưới)
  const resolveDrop = useCallback(
    (clientX: number, clientY: number, duration?: number): Slot | null => {
      const el = gridRef.current;
      if (!el || !isInsideGrid(clientX, clientY)) return null;
      const sc = scrollParent(el);
      if (sc && sc !== document.scrollingElement) {
        const r = sc.getBoundingClientRect();
        if (clientY < r.top || clientY > r.bottom) return null;
      }
      const head = headerRef.current?.getBoundingClientRect();
      if (head && clientY <= head.bottom && clientY >= head.top) return null;
      const m = slotAtClientY(clientY);
      return m === null ? null : dropSlot(m, grid, duration);
    },
    [isInsideGrid, slotAtClientY, grid],
  );
  useEffect(() => calendarChannel.registerDropTarget(resolveDrop), [resolveDrop]);

  const extDrag = externalDrag ?? channelDrag;
  const external = useMemo(() => {
    if (!extDrag) return null;
    const slot = resolveDrop(extDrag.clientX, extDrag.clientY, extDrag.duration);
    return slot ? { ...extDrag, slot } : null;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [extDrag, resolveDrop, scrollTick]);
  useEffect(() => {
    if (externalDrag?.dropped && external) onExternalDrop?.(external.placeId, external.slot);
  }, [externalDrag, external, onExternalDrop]);

  // Kéo từ ngoài sát mép trên/dưới khung cuộn của cột → cuộn tự động (rAF), như kéo trong lịch
  const extActive = channelDrag !== null;
  useEffect(() => {
    if (!extActive) return;
    let raf = 0;
    const loop = () => {
      const d = calendarChannel.get().drag;
      const sc = scrollParent(gridRef.current);
      if (d && sc && sc !== document.scrollingElement) {
        const r = sc.getBoundingClientRect();
        const top = Math.max(r.top, headerRef.current?.getBoundingClientRect().bottom ?? r.top);
        if (d.clientX >= r.left && d.clientX <= r.right && d.clientY >= top - 8 && d.clientY <= r.bottom) {
          const step = autoScrollStep(d.clientY, top, r.bottom);
          if (step !== 0) {
            const before = sc.scrollTop;
            sc.scrollTop = before + step;
            if (sc.scrollTop !== before) setScrollTick((n) => n + 1);
          }
        }
      }
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [extActive]);

  // Bố cục cột: ô đang kéo/sửa bằng phím giữ chỗ cũ (cập nhật từ xa tới ô đang kéo bị hoãn tới khi thả)
  const layoutItems = useMemo(
    () =>
      firstDay.map((i) =>
        dragging && i.id === dragging.id ? { ...i, ...dragging.origin } : kbDraft?.id === i.id ? { ...i, ...kbDraft.slot } : i,
      ),
    [firstDay, dragging, kbDraft],
  );
  const columns = useMemo(() => layoutColumns(layoutItems), [layoutItems]);
  const itemById = useMemo(() => new Map(layoutItems.map((i) => [i.id, i])), [layoutItems]);

  // ── Dải di chuyển (ALGO-03, T-90) ──
  // Giờ "đang thấy": bản nháp kéo/bàn phím thay giờ thật → dải tính lại tức thì bằng ước lượng (`room/travel.ts`)
  const liveItems = useMemo(
    () =>
      firstDay.map((i) =>
        dragging && i.id === dragging.id ? { ...i, ...dragging.preview } : kbDraft?.id === i.id ? { ...i, ...kbDraft.slot } : i,
      ),
    [firstDay, dragging, kbDraft],
  );
  const serverFeasibility = useAlgoStore((s) => s.feasibility);
  const fetchFeasibility = useAlgoStore((s) => s.fetchFeasibility);
  const travel = useMemo(() => {
    const coordOf = (it: { id: string }): LatLng | null => {
      const placeId = liveItems.find((x) => x.id === it.id)?.place_id;
      const p = placeId ? placeMap.get(placeId) : undefined;
      return p && p.latitude != null && p.longitude != null ? { lat: p.latitude, lng: p.longitude } : null;
    };
    const local = estimateFeasibility({
      items: liveItems,
      coordOf,
      eventDate: room?.event_date,
      window: roomWindow,
    });
    // Số backend (có thể Google) cho cặp đã lưu đúng khe hiện tại; còn lại là ước lượng tức thì
    const legs = local.legs.map((l) => pickLeg(l, serverFeasibility));
    const durations = local.required_total_min - local.legs.reduce((a, l) => a + l.eta_min + l.margin_min + l.buffer_min, 0);
    const required = durations + legs.reduce((a, l) => a + l.eta_min + l.margin_min + l.buffer_min, 0);
    return { legs, bufferTotal: local.window_min - required, estimated: legs.some((l) => l.source === 'ESTIMATE') };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [liveItems, placeMap, room?.event_date, roomWindow.start_minute, roomWindow.end_minute, serverFeasibility]);

  // Hỏi lại backend khi giờ/quán/khung/ngày đổi (sau PUT, tin SCHEDULE_UPDATED/ROOM_UPDATED làm `items`/`room` đổi)
  const feasKey = useMemo(() => {
    const sig = firstDay
      .map((i) => `${i.id}@${i.place_id}:${i.start_minute}-${i.end_minute}:${i.order_index}`)
      .sort()
      .join('|');
    const coords = firstDay
      .map((i) => {
        const p = placeMap.get(i.place_id);
        return `${i.place_id}:${p?.latitude ?? ''},${p?.longitude ?? ''}`;
      })
      .sort()
      .join('|');
    return `${sig}#${coords}#${roomWindow.start_minute}-${roomWindow.end_minute}#${room?.event_date ?? ''}`;
  }, [firstDay, placeMap, roomWindow.start_minute, roomWindow.end_minute, room?.event_date]);
  const pairCount = Math.max(0, firstDay.length - 1);
  useEffect(() => {
    if (pairCount === 0) return;
    const id = setTimeout(() => void fetchFeasibility(roomId), FEASIBILITY_DEBOUNCE_MS);
    return () => clearTimeout(id);
  }, [feasKey, pairCount, roomId, fetchFeasibility]);

  // "Bỏ qua" theo người xem (localStorage); khoá có slack nên số liệu đổi thì cảnh báo tự hiện lại
  const [dismissed, setDismissed] = useState<Set<string>>(() => loadDismissed(roomId));
  useEffect(() => setDismissed(loadDismissed(roomId)), [roomId]);
  const dismissLeg = (leg: FeasibilityLeg) => {
    setDismissed((cur) => saveDismissed(roomId, cur, dismissKey(leg)));
    setAnnounce(t('algo.travel.dismissed'));
    // Popover/Sheet "Vì sao?" gỡ cùng dải: trả focus về ô đích để bàn phím không rơi về đầu trang
    requestAnimationFrame(() =>
      gridRef.current?.querySelector<HTMLElement>(`[data-event-id="${leg.to_item_id}"]`)?.focus({ preventScroll: true }),
    );
  };
  const summary = planSummary({ buffer_total_min: travel.bufferTotal }, travel.legs, dismissed);
  const nameOfItem = (id: string) => liveItems.find((i) => i.id === id)?.place_name ?? '';
  const travelNotes = useMemo(() => {
    const map = new Map<string, TravelNote[]>();
    for (const leg of travel.legs) {
      if (!isShortLeg(leg) || dismissed.has(dismissKey(leg))) continue;
      const fromName = liveItems.find((i) => i.id === leg.from_item_id)?.place_name ?? '';
      const toName = liveItems.find((i) => i.id === leg.to_item_id)?.place_name ?? '';
      map.set(leg.from_item_id, [...(map.get(leg.from_item_id) ?? []), { leg, fromName, toName, direction: 'out' }]);
      map.set(leg.to_item_id, [...(map.get(leg.to_item_id) ?? []), { leg, fromName, toName, direction: 'in' }]);
    }
    return map;
  }, [travel.legs, dismissed, liveItems]);
  // Xuất kế hoạch (T-82): dòng 🛵 + 💡/⚠️ lấy cùng số với lịch
  const exportPlan = useMemo(
    () => toExportPlan(travel.legs, { buffer_total_min: travel.bufferTotal }),
    [travel.legs, travel.bufferTotal],
  );

  // Chuyển sang trang đánh giá (/feedback) sau ~5s kể từ khi bấm "Export plan" (một lần / nếu chưa gửi)
  useEffect(() => {
    if (
      !exportOpen ||
      hasBlockingConflict ||
      feedbackTriggeredRef.current ||
      hasSubmittedProductFeedback()
    ) {
      return;
    }
    if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    feedbackTimerRef.current = setTimeout(() => {
      feedbackTimerRef.current = null;
      if (hasSubmittedProductFeedback() || typeof window === 'undefined') return;
      feedbackTriggeredRef.current = true;
      const totalTravelMin = Math.round(
        exportPlan.legs.reduce((sum, l) => sum + (l.minutes || 0), 0),
      );
      saveFeedbackContext({
        roomId,
        roomCode: room?.code,
        roomTitle: room?.title,
        returnPath: window.location.pathname + window.location.search + window.location.hash,
        stopsCount: items.length,
        totalTravelMin,
      });
      window.history.pushState(null, '', '/feedback');
      window.dispatchEvent(new PopStateEvent('popstate'));
    }, 5000);
  }, [exportOpen, hasBlockingConflict, roomId, room?.code, room?.title, items.length, exportPlan.legs]);

  useEffect(() => {
    return () => {
      if (feedbackTimerRef.current) clearTimeout(feedbackTimerRef.current);
    };
  }, []);

  // Bàn phím đổi thứ tự DOM (sắp theo giờ) → trình duyệt có thể rơi focus khi ô bị dời chỗ: trả về đúng ô
  useClientLayoutEffect(() => {
    const id = refocusId.current;
    if (!id) return;
    const active = document.activeElement;
    if (active && active !== document.body) return;
    gridRef.current?.querySelector<HTMLElement>(`[data-event-id="${id}"]`)?.focus();
  }, [items, kbDraft]);

  useEffect(
    () => () => {
      if (kbTimer.current) clearTimeout(kbTimer.current);
      if (conflictFlashTimer.current) clearTimeout(conflictFlashTimer.current);
      if (conflictFlashRaf.current !== null) cancelAnimationFrame(conflictFlashRaf.current);
    },
    [],
  );

  // "Thêm vào lịch" từ menu cột trái: focus ô mới khi nó có mặt trên lưới (không tự mở popup)
  useEffect(() => {
    if (!focusId) return;
    const el = gridRef.current?.querySelector<HTMLElement>(`[data-event-id="${focusId}"]`);
    if (!el) return;
    calendarChannel.set({ focusId: null });
    el.scrollIntoView?.({ block: 'nearest' });
    el.focus();
  }, [focusId, items]);

  const flushKeyboard = () => {
    if (kbTimer.current) clearTimeout(kbTimer.current);
    kbTimer.current = null;
    const d = kbRef.current;
    if (!d) return;
    // Giữ ý định trả focus thêm một nhịp cho lượt `items` từ server
    setTimeout(() => {
      if (refocusId.current === d.id) refocusId.current = null;
    }, 1500);
    const cur = items.find((i) => i.id === d.id);
    setKbDraft(null);
    if (cur && (cur.start_minute !== d.slot.start_minute || cur.end_minute !== d.slot.end_minute)) {
      void commit(d.id, d.slot);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLElement>, item: ScheduleItem) => {
    const draft = kbRef.current;
    if (e.key === 'Escape' && draft?.id === item.id) {
      e.preventDefault();
      e.stopPropagation();
      if (kbTimer.current) clearTimeout(kbTimer.current);
      setKbDraft(null);
      setAnnounce(t('calendar.cancelled'));
      return;
    }
    const base = draft?.id === item.id ? draft.slot : { start_minute: item.start_minute, end_minute: item.end_minute };
    const next = keyboardSlot(base, e.key, e.shiftKey, grid);
    if (!next) return;
    e.preventDefault();
    if (draft && draft.id !== item.id) flushKeyboard();
    refocusId.current = item.id;
    setKbDraft({ id: item.id, slot: next });
    setAnnounce(range(next));
    if (kbTimer.current) clearTimeout(kbTimer.current);
    kbTimer.current = setTimeout(flushKeyboard, KEYBOARD_SAVE_MS);
  };

  const getAnchor = useCallback(
    (id: string) => gridRef.current?.querySelector<HTMLElement>(`[data-event-id="${id}"]`)?.getBoundingClientRect() ?? null,
    [],
  );
  const closePopup = useCallback((restoreFocusId?: string) => {
    setPopup(null);
    if (restoreFocusId) {
      const focusCell = () => {
        const cell = gridRef.current?.querySelector<HTMLElement>(`[data-event-id="${restoreFocusId}"]`);
        // Đã mở popup khác trong lúc chờ → để popup đó giữ focus
        if (document.querySelector('[data-testid="calendar-popover"]')) return;
        if (cell && document.activeElement !== cell) cell.focus({ preventScroll: true });
      };
      requestAnimationFrame(focusCell);
      // Sheet (<1024) có hiệu ứng thoát rồi tự trả focus về phần tử đã mở nó → đặt lại sau khi nó gỡ
      window.setTimeout(focusCell, 400);
    }
  }, []);
  // Bấm lại ô đang mở thì đóng; bấm ô khác thì thay nội dung (một popup một lúc)
  const openItem = (item: ScheduleItem, el: HTMLElement) => {
    if (onOpenItem) onOpenItem(item.id, el.getBoundingClientRect());
    else if (popup?.id === item.id) closePopup(item.id);
    else setPopup({ id: item.id, rect: el.getBoundingClientRect() });
  };

  const handleOpenAutoPlan = async () => {
    try {
      // Ưu tiên truyền thời lượng (duration) hiện có trên lịch của ngày đầu để Re-plan giữ nguyên thời lượng người dùng đã chọn
      const existingDurations: Record<string, number> = {};
      for (const it of items) {
        if ((it.day_offset ?? 0) === 0 && it.end_minute > it.start_minute) {
          existingDurations[it.place_id] = Math.max(15, Math.min(480, it.end_minute - it.start_minute));
        }
      }
      const currentOverrides = useScheduleStore.getState().durationOverrides;
      const mergedOverrides = { ...existingDurations, ...currentOverrides };
      await previewAutoPlan(
        roomId,
        Object.keys(mergedOverrides).length > 0 ? { duration_overrides: mergedOverrides } : undefined,
      );
    } catch (err) {
      console.error('Failed to load auto plan preview:', err);
    } finally {
      setIsPreviewOpen(true);
    }
  };

  const handleAddToCalendar = () => {
    if (!room) return;
    const ics = buildScheduleIcs({ room, items, places, url: buildInviteUrl(room.id, room.code) });
    downloadIcs(ics, icsFileName(room.title));
  };
  const focusFirstConflict = () => {
    const el = gridRef.current?.querySelector<HTMLElement>('[data-conflict="true"]');
    if (el) {
      el.scrollIntoView?.({ behavior: 'smooth', block: 'center' });
      el.focus?.({ preventScroll: true });
    }
    if (conflictFlashTimer.current) clearTimeout(conflictFlashTimer.current);
    if (conflictFlashRaf.current !== null) cancelAnimationFrame(conflictFlashRaf.current);
    // Reset 1 frame để bấm liên tục nhiều lần vẫn phát lại trọn vẹn hiệu ứng nổi bật
    setConflictHighlight(false);
    conflictFlashRaf.current = requestAnimationFrame(() => {
      setConflictHighlight(true);
      conflictFlashRaf.current = null;
      conflictFlashTimer.current = setTimeout(() => {
        setConflictHighlight(false);
        conflictFlashTimer.current = null;
      }, 1900);
    });
  };

  const hasItems = items.length > 0;
  const windowText = formatTimeWindow(grid.windowStart, grid.windowEnd, lang);
  const title =
    grid.windowStart >= DEFAULT_WINDOW.start
      ? t('calendar.titleEvening', { range: windowText })
      : t('calendar.titleDay', { range: windowText });
  const heightPx = (grid.end - grid.start) * PX_PER_MIN;
  const { hours, halves } = gridMarks(grid);
  const y = (m: number) => yAtMinute(m, grid.start);

  const showNow = Boolean(room?.event_date) && localIsoDate(fixedNow ?? new Date()) === room?.event_date;
  const now = useMinuteClock(showNow, fixedNow);
  const nowMinuteRaw = now.getHours() * 60 + now.getMinutes();
  const isOvernightWindow = grid.windowEnd > 1440;
  const nowLinear =
    isOvernightWindow && nowMinuteRaw < grid.windowStart
      ? nowMinuteRaw + 1440
      : nowMinuteRaw;
  // Chỉ hiện đường kẻ real-time khi giờ hiện tại thật sự nằm trong khung giờ hẹn của phòng
  const nowVisible =
    showNow && nowLinear >= grid.windowStart && nowLinear <= grid.windowEnd;
  const nowLabel = formatTime(nowMinuteRaw, lang);

  // Ô tràn (cụm > 3 cột) gom theo cụm thành một nút "+N"
  const overflow = new Map<number, ScheduleItem[]>();
  for (const c of columns) {
    if (!c.overflow) continue;
    const it = itemById.get(c.id);
    if (it) overflow.set(c.cluster, [...(overflow.get(c.cluster) ?? []), it]);
  }

  return (
    <section
      data-testid="calendar-column"
      aria-label={t('calendar.region')}
      className="relative flex h-full min-h-0 flex-col [@media(max-height:600px)]:overflow-y-auto [@media(max-height:600px)]:overscroll-contain"
    >
      {/* Đầu cột cố định: tiêu đề + khung giờ + dự phòng trên 1 hàng gọn, chip xung đột */}
      <div ref={headerRef} className="shrink-0 z-content space-y-1.5 border-b border-line/60 bg-surface px-4 py-2">
        <div className="flex flex-wrap items-center justify-between gap-x-3 gap-y-1">
          <div className="flex flex-wrap items-center gap-x-2.5 gap-y-1 min-w-0">
            <h3 className="text-body font-semibold leading-tight text-ink tabular-nums" data-testid="calendar-title">
              {title}
            </h3>
            {summary && (
              <p
                data-testid="calendar-feasibility"
                data-kind={summary.kind}
                className={`inline-flex min-h-[24px] items-center gap-1 rounded-field px-2 py-0.5 text-caption font-semibold tabular-nums ${
                  summary.kind === 'spare' ? 'text-ink-2' : 'bg-warning-soft text-ink'
                }`}
              >
                {summary.kind === 'spare' ? (
                  <Clock size={13} aria-hidden="true" className="shrink-0 text-ink-3" />
                ) : (
                  <WarningCircle size={13} weight="fill" aria-hidden="true" className="shrink-0 text-warning" />
                )}
                <span>
                  {summary.kind === 'short'
                    ? t('algo.travel.sumShort', { count: summary.count })
                    : summary.kind === 'over'
                      ? t('algo.travel.sumOver', { minutes: formatMinutes(summary.minutes, lang) })
                      : t('algo.travel.sumSpare', { minutes: formatMinutes(summary.minutes, lang) })}
                  {travel.estimated && <span className="font-normal text-ink-2"> {t('algo.travel.estimated')}</span>}
                </span>
              </p>
            )}
          </div>
          {effectiveConflictCount > 0 && (
            <button
              type="button"
              onClick={focusFirstConflict}
              data-testid="calendar-conflicts"
              className="inline-flex min-h-[32px] items-center gap-1.5 rounded-chip px-2.5 text-caption font-semibold text-danger hover:bg-danger-soft"
            >
              <WarningCircle size={15} weight="fill" aria-hidden="true" />
              {t('calendar.conflicts', { count: effectiveConflictCount })}
            </button>
          )}
        </div>
        {hasBlockingConflict && (
          <div
            role="alert"
            data-testid="calendar-conflict-banner"
            className="rounded-card border border-danger/40 bg-danger-soft p-3 text-caption text-danger"
          >
            <div className="flex items-start gap-2">
              <WarningCircle size={16} weight="fill" aria-hidden="true" className="mt-0.5 shrink-0" />
              <div className="min-w-0 flex-1 space-y-1">
                <p className="font-semibold text-danger">{t('calendar.conflictBannerTitle')}</p>
                <p className="text-danger/90">
                  {timeOverlaps.overlappingNames.length > 0
                    ? t('calendar.conflictBannerOverlap', {
                        names: timeOverlaps.overlappingNames.join(', '),
                      })
                    : t('calendar.conflictBannerGeneric', { count: effectiveConflictCount })}
                </p>
                <div className="flex flex-wrap items-center gap-2 pt-1">
                  <button
                    type="button"
                    onClick={focusFirstConflict}
                    className="inline-flex items-center gap-1 rounded-chip border border-danger/30 bg-surface px-2.5 py-1 text-caption font-semibold text-danger transition-colors hover:bg-danger/10"
                  >
                    {t('calendar.conflictBannerAction')}
                  </button>
                  {isHost && (
                    <button
                      type="button"
                      onClick={() => void handleOpenAutoPlan()}
                      className="inline-flex items-center gap-1 rounded-chip border border-accent/40 bg-accent/15 px-2.5 py-1 text-caption font-semibold text-ink transition-colors hover:bg-accent/25"
                    >
                      <Sparkle size={13} aria-hidden="true" />
                      {t(room ? 'plan.reoptimizeShort' : 'schedule.reoptimize')}
                    </button>
                  )}
                </div>
              </div>
            </div>
          </div>
        )}
        {tray}
      </div>

      <div
        data-testid="calendar-scroll"
        className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-4 pt-3 pb-4 [@media(max-height:600px)]:flex-none [@media(max-height:600px)]:overflow-visible"
      >
        {isLoading && !hasItems && pendingDrops.length === 0 ? (
          <div className="space-y-3" data-testid="calendar-loading">
            <Skeleton className="h-16 w-full rounded-field" />
            <Skeleton className="h-24 w-full rounded-field" />
            <Skeleton className="h-16 w-full rounded-field" />
          </div>
        ) : (
          <div>
            <div
              ref={gridRef}
            data-testid="calendar-grid"
            data-grid-start={grid.start}
            data-grid-end={grid.end}
            role="group"
            aria-label={t('calendar.gridLabel')}
            aria-describedby="calendar-kbd-hint"
            // "Vì sao?" của dải di chuyển mở trong lưới: nâng lưới lên trên đầu/chân cột dính khi đang mở
            className="relative isolate has-[[role=dialog]]:z-sheet"
            style={{ height: heightPx }}
            onPointerDown={(e) => {
              if (selectedId && !(e.target as HTMLElement).closest('[data-event-id]')) clearSelection();
            }}
          >
            {/* Ngoài khung giờ của phòng: sọc chéo nhạt */}
            {grid.start < grid.windowStart && (
              <div
                data-testid="calendar-outside"
                className="cal-outside absolute left-12 right-0 top-0"
                style={{ height: y(grid.windowStart) }}
              >
                <span className="ml-1 text-caption text-ink-3">{t('calendar.outside')}</span>
              </div>
            )}
            {grid.end > grid.windowEnd && (
              <div
                data-testid="calendar-outside"
                className="cal-outside absolute bottom-0 left-12 right-0 flex items-end"
                style={{ top: y(grid.windowEnd) }}
              >
                <span className="mb-0.5 ml-1 text-caption text-ink-3">{t('calendar.outside')}</span>
              </div>
            )}

            {/* Kẻ giờ (liền) và nửa giờ (đứt, 50%) + nhãn giờ ở gutter 48px */}
            {hours.map((m) => {
              const isMidnight = m === DAY_MINUTES;
              return (
                <div key={`h${m}`} aria-hidden="true" className="absolute inset-x-0" style={{ top: y(m) }}>
                  {isMidnight ? (
                    <span className="absolute left-0 right-[calc(100%-3rem)] -translate-y-1/2 flex justify-end">
                      <span className="inline-flex items-center rounded-full border border-accent/50 bg-accent-soft px-1.5 py-0.5 text-[10px] font-semibold leading-none text-accent-text tabular-nums">
                        {hourLabel(m, lang)}
                      </span>
                    </span>
                  ) : (
                    <span className="absolute left-0 w-11 -translate-y-1/2 pr-1 text-right text-caption leading-none text-ink-3 tabular-nums">
                      {hourLabel(m, lang)}
                    </span>
                  )}
                  <span
                    className={`absolute left-12 right-0 border-t ${
                      isMidnight ? 'border-accent/50' : 'border-line'
                    }`}
                  />
                  {isMidnight && (
                    <span
                      data-testid="calendar-next-day-divider"
                      className="absolute right-1 -translate-y-1/2 rounded-full border border-accent/50 bg-accent-soft px-2 py-0.5 text-[10px] font-semibold leading-none text-accent-text"
                    >
                      {t('calendar.nextDayDivider')}
                    </span>
                  )}
                </div>
              );
            })}
            {halves.map((m) => (
              <span
                key={`m${m}`}
                aria-hidden="true"
                className="absolute left-12 right-0 border-t border-dashed border-line/50"
                style={{ top: y(m) }}
              />
            ))}

            {/* Lớp ô quán */}
            <div className="absolute inset-y-0 left-12 right-0">
              {columns.map((c) => {
                if (c.overflow) return null;
                const it = itemById.get(c.id);
                if (!it) return null;
                const isDragged = dragging?.id === it.id;
                const shown = isDragged ? dragging.preview : { start_minute: it.start_minute, end_minute: it.end_minute };
                const leftPct = (c.col / c.cols) * 100;
                const widthPct = 100 / c.cols;
                const top = y(it.start_minute);
                const height = Math.max(
                  (shown.end_minute - shown.start_minute) * PX_PER_MIN - EVENT_GAP_PX,
                  8,
                );
                const place = placeMap.get(it.place_id);
                const conflict = itemConflicts.get(it.id) ?? null;
                return (
                  <React.Fragment key={it.id}>
                    {isDragged && (
                      <CalendarEvent
                        ghost
                        item={it}
                        category={place?.category}
                        slot={dragging.origin}
                        top={top}
                        height={(dragging.origin.end_minute - dragging.origin.start_minute) * PX_PER_MIN - EVENT_GAP_PX}
                        leftPct={leftPct}
                        widthPct={widthPct}
                      />
                    )}
                    <CalendarEvent
                      item={it}
                      category={place?.category}
                      slot={shown}
                      top={top}
                      height={height}
                      leftPct={leftPct}
                      widthPct={widthPct}
                      offsetY={isDragged ? (shown.start_minute - it.start_minute) * PX_PER_MIN : 0}
                      conflict={conflict}
                      highlightConflict={conflictHighlight}
                      dragging={isDragged}
                      dragOutside={isDragged && dragging.outside}
                      selected={selectedId === it.id}
                      draggable
                      onPointerDown={(e, mode) => {
                        const src = items.find((i) => i.id === it.id) ?? it;
                        onPointerDown(e, it.id, { start_minute: src.start_minute, end_minute: src.end_minute }, mode);
                      }}
                      onClick={(e) => {
                        if (consumeClick(it.id)) return;
                        if (selectedId === it.id) return;
                        openItem(it, e.currentTarget);
                      }}
                      onKeyDown={(e) => handleKeyDown(e, it)}
                    />
                  </React.Fragment>
                );
              })}

              {[...overflow.entries()].map(([cluster, list]) => {
                const s = Math.min(...list.map((i) => i.start_minute));
                const e = Math.max(...list.map((i) => i.end_minute));
                const isOpen = openCluster === cluster;
                const leftPct = ((MAX_COLUMNS - 1) / MAX_COLUMNS) * 100;
                return (
                  <div
                    key={`more${cluster}`}
                    className="absolute"
                    style={{ top: y(s), left: `${leftPct}%`, width: `calc(${100 / MAX_COLUMNS}% - 2px)` }}
                  >
                    <button
                      type="button"
                      data-testid="calendar-more"
                      aria-expanded={isOpen}
                      aria-label={t('calendar.moreLabel', { count: list.length })}
                      onClick={() => setOpenCluster(isOpen ? null : cluster)}
                      onKeyDown={(ev) => {
                        if (ev.key === 'Escape' && isOpen) {
                          ev.stopPropagation();
                          setOpenCluster(null);
                        }
                      }}
                      className="flex w-full items-start justify-center rounded-field bg-surface-2 pt-1 text-caption font-semibold text-ink-2 hover:bg-line"
                      style={{ height: Math.max((e - s) * PX_PER_MIN - EVENT_GAP_PX, 24) }}
                    >
                      {t('calendar.more', { count: list.length })}
                    </button>
                    {isOpen && (
                      <ul className="absolute right-0 top-full z-content mt-1 w-56 rounded-field bg-surface p-1 shadow-float">
                        {list.map((it) => (
                          <li key={it.id}>
                            <button
                              type="button"
                              className="flex min-h-[44px] w-full flex-col justify-center rounded-field px-3 text-left hover:bg-surface-2"
                              onClick={(ev) => {
                                setOpenCluster(null);
                                openItem(it, ev.currentTarget);
                              }}
                            >
                              <span className="truncate text-label font-semibold text-ink">{it.place_name}</span>
                              <span className="text-caption tabular-nums text-ink-2">{range(it)}</span>
                            </button>
                          </li>
                        ))}
                      </ul>
                    )}
                  </div>
                );
              })}

              {/* Dải di chuyển giữa hai ô liên tiếp (khe ≥ 0, khác chỗ); thiếu giờ → pastel + "Vì sao?" */}
              {travel.legs.map((leg) => {
                if (!stripVisible(leg)) return null;
                const from = liveItems.find((i) => i.id === leg.from_item_id);
                if (!from) return null;
                const top = y(from.end_minute);
                return (
                  <TravelStrip
                    key={`${leg.from_item_id}>${leg.to_item_id}`}
                    leg={leg}
                    fromName={nameOfItem(leg.from_item_id)}
                    toName={nameOfItem(leg.to_item_id)}
                    top={top}
                    pxPerMin={PX_PER_MIN}
                    dismissed={dismissed.has(dismissKey(leg))}
                    onDismiss={() => dismissLeg(leg)}
                    openUp={top > heightPx / 2}
                  />
                );
              })}

              {/* Ô vừa thả đang chờ POST: skeleton tại chỗ, đúng giờ thả */}
              {pendingDrops.map((p) => (
                <div
                  key={`pending-${p.placeId}`}
                  data-testid="calendar-pending"
                  aria-busy="true"
                  className="pointer-events-none absolute inset-x-0 overflow-hidden rounded-field bg-surface-2 px-2 py-1"
                  style={{
                    top: y(p.slot.start_minute),
                    height: (p.slot.end_minute - p.slot.start_minute) * PX_PER_MIN - EVENT_GAP_PX,
                  }}
                >
                  <Skeleton className="absolute inset-0 rounded-field" />
                  <span className="relative block truncate text-label font-semibold text-ink-2">{p.name}</span>
                  <span className="relative block text-caption tabular-nums text-ink-3">{t('calendar.adding')}</span>
                </div>
              ))}

              {/* Ô xem trước khi kéo quán từ ngoài vào (T-80) */}
              {external && (
                <div
                  aria-hidden="true"
                  data-testid="calendar-drop-preview"
                  className="pointer-events-none absolute inset-x-0 rounded-field border border-dashed border-accent bg-accent-soft/70 px-2 py-1"
                  style={{
                    top: y(external.slot.start_minute),
                    height: (external.slot.end_minute - external.slot.start_minute) * PX_PER_MIN - EVENT_GAP_PX,
                  }}
                >
                  <span className="block truncate text-label font-semibold text-ink">{external.name}</span>
                  <span className="block text-caption tabular-nums text-ink-2">{range(external.slot)}</span>
                </div>
              )}
            </div>

            {/* Nhãn giờ hiện tại (pill hiển thị đúng giờ kèm chấm live + đường mảnh mờ dịu, chỉ hiện khi nằm trong khung giờ hẹn) */}
            {nowVisible && (
              <div
                data-testid="calendar-now"
                aria-hidden="true"
                className="pointer-events-none absolute inset-x-0 z-content flex items-center -translate-y-1/2"
                style={{ top: y(nowLinear) }}
              >
                <span className="inline-flex items-center gap-1 rounded-full bg-info px-1.5 py-0.5 text-[10px] font-bold leading-none text-white shadow-sm tabular-nums ring-2 ring-surface">
                  <span className="h-1.5 w-1.5 rounded-full bg-white/95 animate-pulse" />
                  <span>{nowLabel}</span>
                </span>
                <span className="h-px flex-1 bg-gradient-to-r from-info/65 via-info/30 to-transparent" />
              </div>
            )}

            {/* Lịch trống: lưới vẫn vẽ đủ, gợi ý ở giữa */}
            {!hasItems && !external && pendingDrops.length === 0 && (
              <div
                data-testid="calendar-empty"
                className="pointer-events-none absolute inset-y-0 left-12 right-0 flex flex-col items-center justify-center gap-2 px-6 text-center"
              >
                <CalendarBlank size={24} className="text-ink-3" aria-hidden="true" />
                <p className="max-w-[16rem] text-caption leading-normal text-ink-3">
                  {layout === 'mobile' ? t('calendar.emptyHintMobile') : t('calendar.emptyHintDesktop')}
                </p>
              </div>
            )}
          </div>

          <p id="calendar-kbd-hint" className="sr-only">
            {t('calendar.keyboardHint')}
          </p>
          <p className="sr-only" aria-live="polite" data-testid="calendar-live">
            {announce}
          </p>

          {otherDays > 0 && (
            <p data-testid="calendar-other-days" className="mt-3 text-caption text-ink-2">
              {t('calendar.otherDays', { count: otherDays })}
            </p>
          )}

          {/* Tạm tới T-80 (kéo từ cột trái): thêm quán bằng form cũ */}
          {onOpenAddModal && (
            <Button
              variant="ghost"
              className="mt-2 w-full"
              onClick={onOpenAddModal}
              data-testid="calendar-add"
              leftIcon={<Plus size={16} weight="bold" />}
            >
              {t('calendar.addPlace')}
            </Button>
          )}
          </div>
        )}
      </div>

      {/* Chân cột cố định đáy (§6): bước ④ gửi kế hoạch; bước ③ (lịch trống) xếp lịch tự động */}
      <div
        data-testid={hasItems ? 'plan-footer' : 'plan-footer-empty'}
        className="shrink-0 z-content space-y-2 border-t border-line bg-surface px-4 pb-4 pt-3"
      >
        {hasItems ? (
          <>
            {room && (
              <div>
                <Button
                  variant="primary"
                  className="w-full"
                  disabled={hasBlockingConflict}
                  aria-describedby={hasBlockingConflict ? 'export-conflict-hint' : undefined}
                  onClick={() => {
                    if (!hasBlockingConflict) setExportOpen(true);
                  }}
                  data-testid="export-plan-btn"
                  leftIcon={<ImageSquare size={18} weight="bold" />}
                >
                  {t('export.button')}
                </Button>
                {hasBlockingConflict && (
                  <p
                    id="export-conflict-hint"
                    data-testid="export-conflict-hint"
                    className="mt-1 text-center text-caption font-medium text-danger"
                  >
                    {t('export.conflictHint')}
                  </p>
                )}
              </div>
            )}
            <div className={`grid gap-2 ${room ? 'grid-cols-3' : 'grid-cols-1'}`}>
              {room && (
                <RoomShareDialog roomId={room.id} code={room.code} title={room.title}>
                  {(open) => (
                    <Button
                      variant="secondary"
                      onClick={open}
                      aria-haspopup="dialog"
                      data-testid="send-plan-btn"
                      className="px-2"
                      leftIcon={<ShareNetwork size={16} aria-hidden="true" />}
                    >
                      {t('plan.sendLink')}
                    </Button>
                  )}
                </RoomShareDialog>
              )}
              {room && (
                <Button
                  variant="secondary"
                  disabled={hasBlockingConflict}
                  aria-describedby={hasBlockingConflict ? 'export-conflict-hint' : undefined}
                  onClick={() => {
                    if (!hasBlockingConflict) handleAddToCalendar();
                  }}
                  data-testid="add-to-calendar-btn"
                  className="px-2"
                  leftIcon={<CalendarBlank size={16} />}
                >
                  {t('plan.calendarShort')}
                </Button>
              )}
              <Button
                variant="secondary"
                onClick={handleOpenAutoPlan}
                data-testid="reoptimize-schedule-btn"
                leftIcon={<Sparkle size={16} />}
                className="px-2"
              >
                {t(room ? 'plan.reoptimizeShort' : 'schedule.reoptimize')}
              </Button>
            </div>
          </>
        ) : (
          <AutoPlanButton
            roomId={roomId}
            places={places}
            members={members}
            isHost={isHost}
            onOpenPreview={handleOpenAutoPlan}
            label={t('calendar.autoPlan')}
            className="w-full"
          />
        )}
        {!hasItems && room && (
          <div>
            <Button
              variant="ghost"
              className="w-full"
              disabled
              aria-describedby="export-empty-hint"
              data-testid="export-plan-btn-locked"
              leftIcon={<ImageSquare size={18} />}
            >
              {t('export.button')}
            </Button>
            <p id="export-empty-hint" className="mt-1 text-center text-caption text-ink-2">
              {t('export.emptyHint')}
            </p>
          </div>
        )}
      </div>

      {popup !== undefined && (
        <Suspense fallback={null}>
          <CalendarItemLayer
            roomId={roomId}
            room={room}
            items={items}
            places={places}
            members={members}
            itemConflicts={itemConflicts}
            travelNotes={travelNotes}
            popup={popup}
            getAnchor={getAnchor}
            onClose={closePopup}
          />
        </Suspense>
      )}

      {exportOpen !== undefined && room && (
        <Suspense fallback={null}>
          <ExportPlanModal
            isOpen={Boolean(exportOpen && !hasBlockingConflict)}
            onClose={() => setExportOpen(false)}
            room={room}
            items={items}
            places={places}
            members={members}
            legs={exportPlan.legs}
            feasibility={exportPlan.feasibility}
          />
        </Suspense>
      )}

      {channelDrag && typeof document !== 'undefined' && createPortal(<DragGhost drag={channelDrag} />, document.body)}

      <AutoPlanPreview
        isOpen={isPreviewOpen}
        onClose={() => setIsPreviewOpen(false)}
        roomId={roomId}
        places={places}
        isHost={isHost}
        onApplySuccess={() => {
          void Promise.allSettled([
            fetchSchedule(roomId),
            evaluateConflicts(roomId),
            useAlgoStore.getState().fetchFeasibility(roomId),
          ]);
        }}
      />
    </section>
  );
};

/** Bóng kéo: chip gọn (ảnh nhỏ + tên) theo con trỏ, portal ra `body`, không nhận con trỏ. */
const DragGhost: React.FC<{ drag: ExternalCalendarDrag }> = ({ drag }) => {
  const meta = (drag.category && CATEGORY_METADATA[drag.category]) || CATEGORY_METADATA.OTHER;
  const Icon = meta.IconComponent;
  return (
    <div
      aria-hidden="true"
      data-testid="calendar-drag-ghost"
      className="pointer-events-none fixed left-0 top-0 z-toast flex max-w-[14rem] items-center gap-2 rounded-chip bg-surface py-1 pl-1 pr-3 shadow-float"
      style={{ transform: `translate3d(${drag.clientX + 12}px, ${drag.clientY + 12}px, 0)` }}
    >
      <span className={`flex h-8 w-8 shrink-0 items-center justify-center overflow-hidden rounded-full ${meta.bg} ${meta.text}`}>
        {drag.photo ? <img src={drag.photo} alt="" className="h-full w-full object-cover" /> : <Icon size={16} weight="duotone" />}
      </span>
      <span className="truncate text-label font-semibold text-ink">{drag.name}</span>
    </div>
  );
};
