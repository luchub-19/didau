import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { AutoPlanPreviewResponse, Place } from '../../types';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { toast } from '../ui/toastStore';
import { CategoryIcon } from '../common/CategoryIcon';
import {
  Clock,
  WarningCircle,
  Sparkle,
  CircleNotch,
} from '../ui/Icon';
import { useScheduleStore } from '../../store/useScheduleStore';
import { useRoomStore } from '../../store/useRoomStore';
import { formatTime, formatDuration } from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';
import {
  describeDropReason,
  describeApiError,
} from '../../i18n/serverText';

export interface AutoPlanPreviewProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  places: Place[];
  isHost?: boolean;
  preview?: AutoPlanPreviewResponse | null;
  onApplySuccess?: () => void;
}

export const AutoPlanPreview: React.FC<AutoPlanPreviewProps> = ({
  isOpen,
  onClose,
  roomId,
  places,
  isHost = false,
  preview: propPreview,
  onApplySuccess,
}) => {
  const { t } = useTranslation();
  const { lang: language } = useLanguage();

  const storePreview = useScheduleStore((s) => s.autoPlanPreview);
  const preview = propPreview !== undefined ? propPreview : storePreview;
  const isAutoPlanLoading = useScheduleStore((s) => s.isAutoPlanLoading);
  const durationOverrides = useScheduleStore((s) => s.durationOverrides);
  const setDurationOverride = useScheduleStore((s) => s.setDurationOverride);
  const previewAutoPlan = useScheduleStore((s) => s.previewAutoPlan);
  const applyAutoPlan = useScheduleStore((s) => s.applyAutoPlan);

  const room = useRoomStore((s) => s.room);
  const [isApplying, setIsApplying] = useState(false);
  const lastAlertKeyRef = useRef<string | null>(null);
  const overflowToastIdRef = useRef<string | null>(null);
  const prevOverflowRef = useRef(false);
  const slotRefs = useRef<Record<string, HTMLDivElement | null>>({});

  const roomEnd = useMemo(() => {
    if (room?.end_minute == null) return null;
    const start = room.start_minute ?? 0;
    return room.end_minute <= start ? room.end_minute + 1440 : room.end_minute;
  }, [room?.start_minute, room?.end_minute]);

  const placeMap = useMemo(() => {
    return new Map<string, Place>(places.map((p) => [p.id, p]));
  }, [places]);

  // Tính toán REALTIME khung giờ & tự động dãn các quán phía sau ngay khi người dùng bấm - / + thời lượng
  const computedSlots = useMemo(() => {
    if (!preview || preview.slots.length === 0) return [];
    const out: typeof preview.slots = [];
    for (let i = 0; i < preview.slots.length; i += 1) {
      const slot = preview.slots[i];
      const origDuration = Math.max(15, slot.end_minute - slot.start_minute);
      const dur = durationOverrides[slot.place_id] ?? origDuration;
      if (i === 0) {
        const start = slot.start_minute;
        out.push({ ...slot, start_minute: start, end_minute: start + dur });
      } else {
        const prevOrig = preview.slots[i - 1];
        const prevComputed = out[i - 1];
        const origGap = Math.max(slot.travel_from_prev_min ?? 0, slot.start_minute - prevOrig.end_minute);
        const start = prevComputed.end_minute + origGap;
        out.push({ ...slot, start_minute: start, end_minute: start + dur });
      }
    }
    return out;
  }, [preview, durationOverrides]);

  const violatingIds = useMemo(() => {
    if (roomEnd == null) return new Set<string>();
    return new Set(
      computedSlots.filter((s) => s.end_minute > roomEnd).map((s) => s.place_id),
    );
  }, [computedSlots, roomEnd]);

  const firstViolatingId = useMemo(
    () =>
      roomEnd == null
        ? null
        : (computedSlots.find((s) => s.end_minute > roomEnd)?.place_id ?? null),
    [computedSlots, roomEnd],
  );

  // Đồng bộ cảnh báo lên hệ thống Toast trên cùng:
  // - Vượt khung giờ hẹn của phòng → toast ĐỎ (error) + tự cuộn tới chặng vi phạm; khi chỉnh về hợp lệ → tự tắt toast.
  useEffect(() => {
    if (!isOpen || !preview || computedSlots.length === 0) {
      lastAlertKeyRef.current = null;
      prevOverflowRef.current = false;
      if (overflowToastIdRef.current) {
        toast.dismiss(overflowToastIdRef.current);
        overflowToastIdRef.current = null;
      }
      return;
    }
    const isVi = language === 'vi';
    let hasTravelShortage = false;
    for (let i = 1; i < computedSlots.length; i += 1) {
      const gap = computedSlots[i].start_minute - computedSlots[i - 1].end_minute;
      const needed = computedSlots[i].travel_from_prev_min ?? 0;
      if (needed > 0 && gap < needed) {
        hasTravelShortage = true;
        break;
      }
    }
    const lastEnd = computedSlots[computedSlots.length - 1].end_minute;
    const hasWindowOverflow = roomEnd != null && lastEnd > roomEnd;

    // Xử lý riêng toast ĐỎ + auto-scroll khi vượt time range của host
    if (hasWindowOverflow) {
      if (overflowToastIdRef.current) {
        toast.dismiss(overflowToastIdRef.current);
      }
      overflowToastIdRef.current = toast.error(
        isVi
          ? `Lịch trình kết thúc lúc ${formatTime(lastEnd, language)}, vượt quá khung giờ hẹn — không đi kịp hết các quán.`
          : `Schedule ends at ${formatTime(lastEnd, language)}, exceeding the room time window.`,
      );
      if (!prevOverflowRef.current && firstViolatingId) {
        slotRefs.current[firstViolatingId]?.scrollIntoView({
          behavior: 'smooth',
          block: 'center',
        });
      }
    } else if (overflowToastIdRef.current) {
      toast.dismiss(overflowToastIdRef.current);
      overflowToastIdRef.current = null;
    }
    prevOverflowRef.current = hasWindowOverflow;

    const alertKey = `${hasTravelShortage ? 'T' : ''}-${preview.dropped.length}-${preview.used_fallback ? 'F' : ''}`;
    if (alertKey === lastAlertKeyRef.current) return;
    lastAlertKeyRef.current = alertKey;

    if (hasTravelShortage) {
      toast.warning(
        isVi
          ? 'Không kịp thời gian di chuyển giữa các quán — hãy tăng khoảng nghỉ hoặc xếp lại lịch.'
          : 'Not enough travel time between stops — adjust durations or recalculate.',
      );
    }
    if (preview.used_fallback) {
      toast.info(t('autoplan.fallbackNotice'));
    }
  }, [isOpen, preview, computedSlots, roomEnd, firstViolatingId, language, t]);

  useEffect(() => {
    return () => {
      if (overflowToastIdRef.current) {
        toast.dismiss(overflowToastIdRef.current);
        overflowToastIdRef.current = null;
      }
    };
  }, []);

  if (!isOpen) return null;

  const handleApply = async () => {
    if (!preview) return;
    setIsApplying(true);

    try {
      await applyAutoPlan(roomId, {
        plan_hash: preview.plan_hash,
        slots: computedSlots,
      });
      toast.success(t('autoplan.applySuccess'));
      onApplySuccess?.();
      onClose();
    } catch (err: unknown) {
      const axiosErr = err as {
        response?: { status?: number; data?: { error?: { code?: string; message?: string } } };
        status?: number;
        message?: string;
      };

      const is409 =
        axiosErr?.response?.status === 409 ||
        axiosErr?.status === 409 ||
        axiosErr?.response?.data?.error?.code === 'STALE_PLAN' ||
        Boolean(axiosErr?.message?.includes('409')) ||
        Boolean(axiosErr?.message?.includes('STALE_PLAN'));

      if (is409) {
        toast.warning(t('autoplan.staleWarning'));
        try {
          await previewAutoPlan(roomId, {
            duration_overrides: durationOverrides,
          });
          toast.info(t('autoplan.staleShort'));
        } catch {
          toast.error(t('autoplan.staleError'));
        }
      } else {
        toast.error(describeApiError(err, t));
      }
    } finally {
      setIsApplying(false);
    }
  };

  const footerContent = (
    <div className="flex items-center justify-between w-full">
      <Button variant="ghost" onClick={onClose}>
        {t('autoplan.cancel')}
      </Button>

      <div className="flex items-center gap-2">
        {isHost ? (
          <Button
            variant="primary"
            onClick={handleApply}
            disabled={isApplying || isAutoPlanLoading || !preview}
            loading={isApplying}
            data-testid="apply-auto-plan-btn"
          >
            {isApplying ? t('autoplan.applying') : t('autoplan.apply')}
          </Button>
        ) : (
          <div
            className="text-caption text-warning font-semibold bg-warning-soft px-3 py-1.5 rounded-chip border border-warning/20"
            data-testid="waiting-for-host-notice"
          >
            {t('autoplan.waitingForHost')}
          </div>
        )}
      </div>
    </div>
  );

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={
        <span className="flex items-center gap-2">
          <Sparkle size={20} weight="fill" className="text-accent-text" />
          <span>{t('autoplan.previewTitle')}</span>
        </span>
      }
      description={t('autoplan.previewDescription')}
      footer={footerContent}
    >
      <div className="space-y-5">
        {/* Bảng thống kê tổng quan */}
        {preview && (
          <div className="grid grid-cols-2 divide-x divide-line/80 rounded-card border border-line bg-surface-2/80 py-3 text-center">
            <div className="px-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-ink-3">
                {t('autoplan.summaryPlaces')}
              </div>
              <div className="mt-0.5 text-base font-bold text-ink">
                {t('autoplan.placesCount', { count: preview.slots.length })}
              </div>
            </div>
            <div className="px-3">
              <div className="text-[11px] font-medium uppercase tracking-wider text-ink-3">
                {t('autoplan.summaryTravel')}
              </div>
              <div className="mt-0.5 text-base font-bold text-ink tabular-nums">
                ~{formatDuration(preview.total_travel_min, language, 'short')}
              </div>
            </div>
          </div>
        )}

        {/* Trạng thái đang tính toán */}
        {isAutoPlanLoading && !preview && (
          <div className="flex items-center justify-center gap-2 py-8 text-center text-caption text-ink-3">
            <CircleNotch size={18} className="animate-spin text-ink-3" />
            <span>{t('autoplan.calculatingInitial')}</span>
          </div>
        )}

        {/* Danh sách các slot trong lịch nháp */}
        {preview && preview.slots.length > 0 && (
          <div className="space-y-3">
            <div className="text-xs font-semibold uppercase tracking-wider text-ink-3">
              {t('autoplan.detailedRoute')}
            </div>

            <div>
              {computedSlots.map((slot, index) => {
                const place = placeMap.get(slot.place_id);
                const duration = slot.end_minute - slot.start_minute;
                const currentOverride =
                  durationOverrides[slot.place_id] ?? duration;
                const isOverflow = violatingIds.has(slot.place_id);

                return (
                  <div
                    key={slot.place_id}
                    ref={(el) => {
                      slotRefs.current[slot.place_id] = el;
                    }}
                    className="slot-stagger"
                    style={{ animationDelay: `${Math.min(index * 35, 260)}ms` }}
                  >
                    {/* Thanh nối thời gian di chuyển giữa các chặng */}
                    {index > 0 && (
                      <div className="flex items-center gap-2.5 py-2 pl-5">
                        <span className="h-4 w-px bg-line" aria-hidden="true" />
                        {slot.travel_from_prev_min > 0 && (
                          <span className="inline-flex items-center gap-1.5 rounded-full border border-line/70 bg-surface-2/80 px-2.5 py-0.5 text-xs font-medium text-ink-2">
                            <Clock size={13} className="shrink-0 text-ink-3" />
                            <span>
                              {t('autoplan.travelFromPrev', {
                                minutes: slot.travel_from_prev_min,
                              })}
                            </span>
                          </span>
                        )}
                      </div>
                    )}

                    <div
                      className={`rounded-card border p-3.5 shadow-xs transition-colors ${
                        isOverflow
                          ? 'border-danger/70 bg-danger-soft/35 ring-1 ring-danger/30'
                          : 'border-line bg-surface hover:border-line-strong/80'
                      }`}
                      data-testid={`slot-${slot.place_id}`}
                      data-overflow={isOverflow ? 'true' : undefined}
                    >
                      {/* Hàng tiêu đề: số thứ tự + tên quán + khung giờ */}
                      <div className="flex items-start justify-between gap-3">
                        <div className="flex min-w-0 items-start gap-2.5">
                          <span
                            className={`mt-0.5 flex h-6 w-6 shrink-0 items-center justify-center rounded-full border text-xs font-bold tabular-nums ${
                              isOverflow
                                ? 'border-danger/50 bg-danger-soft text-danger'
                                : 'border-accent/25 bg-accent-soft text-accent-text'
                            }`}
                          >
                            {index + 1}
                          </span>
                          <div className="min-w-0 space-y-1">
                            <div className="truncate text-[15px] font-bold leading-snug text-ink">
                              {place?.name || slot.place_id}
                            </div>
                            <CategoryIcon category={place?.category ?? 'OTHER'} size="sm" />
                          </div>
                        </div>
                        <div
                          className={`shrink-0 rounded-full border px-2.5 py-1 text-xs tabular-nums transition-colors ${
                            isOverflow
                              ? 'border-danger/60 bg-danger-soft font-bold text-danger'
                              : 'border-line/70 bg-surface-2 font-semibold text-ink'
                          }`}
                        >
                          {formatTime(slot.start_minute, language)} –{' '}
                          {formatTime(slot.end_minute, language)}
                        </div>
                      </div>

                      {/* Chỉnh sửa thời lượng */}
                      <div className="mt-3 flex items-center justify-between border-t border-line/70 pt-2.5 text-caption text-ink-2">
                        <span>{t('autoplan.experienceDuration')}</span>
                        <div className="inline-flex items-center gap-1 rounded-full border border-line/80 bg-surface-2 p-0.5">
                          <button
                            type="button"
                            className="flex h-8 w-8 items-center justify-center rounded-full text-body font-bold text-ink transition-colors hover:bg-line/70 active:scale-95"
                            onClick={() =>
                              setDurationOverride(
                                slot.place_id,
                                Math.max(15, currentOverride - 15),
                              )
                            }
                            aria-label="-15m"
                          >
                            -
                          </button>
                          <span
                            className="w-12 text-center text-xs font-bold text-ink tabular-nums"
                            data-testid={`duration-${slot.place_id}`}
                          >
                            {currentOverride}{language === 'vi' ? 'p' : 'm'}
                          </span>
                          <button
                            type="button"
                            className="flex h-8 w-8 items-center justify-center rounded-full text-body font-bold text-ink transition-colors hover:bg-line/70 active:scale-95"
                            onClick={() =>
                              setDurationOverride(
                                slot.place_id,
                                Math.min(360, currentOverride + 15),
                              )
                            }
                            aria-label="+15m"
                          >
                            +
                          </button>
                        </div>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Danh sách các quán bị loại */}
        {preview && preview.dropped.length > 0 && (
          <div
            className="bg-danger-soft border border-danger/20 rounded-card p-3 space-y-2"
            data-testid="dropped-places-section"
          >
            <div className="text-caption font-bold text-danger flex items-center gap-1.5">
              <WarningCircle size={16} weight="fill" />
              <span>
                {t('autoplan.droppedSection', {
                  count: preview.dropped.length,
                })}
              </span>
            </div>
            <div className="space-y-1.5">
              {preview.dropped.map((d) => {
                const place = placeMap.get(d.place_id);
                const dropReason = describeDropReason(d, t);
                return (
                  <div
                    key={d.place_id}
                    className="text-caption text-danger flex items-start justify-between gap-2 bg-surface/80 p-2.5 rounded-card border border-danger/10"
                  >
                    <span className="font-semibold text-ink">
                      {place?.name || d.place_id}
                    </span>
                    {dropReason && (
                      <span className="text-danger italic text-caption text-right">
                        {dropReason}
                      </span>
                    )}
                  </div>
                );
              })}
            </div>
          </div>
        )}
      </div>
    </Sheet>
  );
};
