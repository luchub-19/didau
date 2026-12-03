import React, { useState, useEffect, useCallback } from 'react';
import { useTranslation } from 'react-i18next';
import type { Place, Room } from '../../types';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { TextField } from '../ui/TextField';
import { toast } from '../ui/toastStore';
import { CategoryIcon } from '../common/CategoryIcon';
import { TimeSlotPicker } from './TimeSlotPicker';
import { WarningCircle, Clock } from '../ui/Icon';
import { useScheduleStore } from '../../store/useScheduleStore';
import { useConflictStore } from '../../store/useConflictStore';
import { useAlgoStore } from '../../store/useAlgoStore';
import { addToCalendarSlot, DAY_MINUTES, fromLinearSlot, toLinearSlot } from '../../room/calendar';
import { formatTime } from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';
import { describeApiError } from '../../i18n/serverText';

export interface AddScheduleItemModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  places: Place[];
  room?: Pick<Room, 'start_minute' | 'end_minute'> | null;
  preselectedPlaceId?: string;
  initialStartMinute?: number;
  initialEndMinute?: number;
  onSuccess?: () => void;
}

export const AddScheduleItemModal: React.FC<AddScheduleItemModalProps> = ({
  isOpen,
  onClose,
  roomId,
  places,
  room,
  preselectedPlaceId,
  initialStartMinute,
  initialEndMinute,
  onSuccess,
}) => {
  const { t } = useTranslation();
  const { lang: language } = useLanguage();
  const addItem = useScheduleStore((s) => s.addItem);
  const fetchSchedule = useScheduleStore((s) => s.fetchSchedule);
  const evaluateConflicts = useConflictStore((s) => s.evaluateConflicts);

  const rawStart = room?.start_minute;
  const rawEnd = room?.end_minute;
  const hasRoomWindow =
    typeof rawStart === 'number' &&
    typeof rawEnd === 'number' &&
    rawStart >= 0 &&
    rawEnd >= 0;
  const roomStart: number = hasRoomWindow ? rawStart : 0;
  const roomEnd: number = hasRoomWindow ? (rawEnd > rawStart ? rawEnd : rawEnd + DAY_MINUTES) : 1439;

  const computeInitialSlot = useCallback(() => {
    if (typeof initialStartMinute === 'number' && typeof initialEndMinute === 'number') {
      return { start_minute: initialStartMinute, end_minute: initialEndMinute };
    }
    if (hasRoomWindow) {
      const roomGrid = {
        start: roomStart,
        end: roomEnd,
        windowStart: roomStart,
        windowEnd: roomEnd,
      };
      const slot = addToCalendarSlot(useScheduleStore.getState().items, roomGrid, 90);
      const norm = fromLinearSlot(slot);
      return { start_minute: norm.start_minute, end_minute: norm.end_minute };
    }
    return { start_minute: 540, end_minute: 630 };
  }, [hasRoomWindow, roomStart, roomEnd, initialStartMinute, initialEndMinute]);

  const [selectedPlaceId, setSelectedPlaceId] = useState<string>(
    () => preselectedPlaceId || (places.length > 0 ? places[0].id : ''),
  );
  const [startMinute, setStartMinute] = useState<number>(() => computeInitialSlot().start_minute);
  const [endMinute, setEndMinute] = useState<number>(() => computeInitialSlot().end_minute);
  const [note, setNote] = useState<string>('');
  const [isSubmitting, setIsSubmitting] = useState<boolean>(false);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  // Khởi tạo hoặc đặt lại giá trị khi form mở
  useEffect(() => {
    if (isOpen) {
      const initialPlaceId =
        preselectedPlaceId || (places.length > 0 ? places[0].id : '');
      const slot = computeInitialSlot();
      setSelectedPlaceId(initialPlaceId);
      setStartMinute(slot.start_minute);
      setEndMinute(slot.end_minute);
      setNote('');
      setErrorMessage(null);
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen, preselectedPlaceId, computeInitialSlot]);

  // Nếu danh sách quán tải về sau khi modal đã mở, tự chọn quán đầu tiên
  useEffect(() => {
    if (isOpen && !selectedPlaceId && places.length > 0) {
      setSelectedPlaceId(preselectedPlaceId || places[0].id);
    }
  }, [isOpen, selectedPlaceId, places, preselectedPlaceId]);

  const selectedPlace = places.find((p) => p.id === selectedPlaceId);

  const isOvernightRoom = hasRoomWindow && roomEnd > DAY_MINUTES;
  const isInvalidTimeOrder = isOvernightRoom
    ? startMinute === endMinute
    : startMinute >= endMinute;

  const itemDayOffset =
    isOvernightRoom && startMinute < roomStart ? 1 : 0;
  const linSlot = toLinearSlot({
    day_offset: itemDayOffset,
    start_minute: startMinute,
    end_minute: endMinute,
  });

  // Chỉ cảnh báo "ngoài khung giờ phòng" khi thứ tự giờ bắt đầu/kết thúc hợp lệ
  const isOutsideRoomWindow =
    hasRoomWindow &&
    !isInvalidTimeOrder &&
    (linSlot.start_minute < roomStart || linSlot.end_minute > roomEnd);

  // Cảnh báo ngay nếu khung giờ nằm ngoài giờ mở cửa của quán
  const isOutsideHours =
    selectedPlace &&
    selectedPlace.open_minute !== undefined &&
    selectedPlace.open_minute !== null &&
    selectedPlace.close_minute !== undefined &&
    selectedPlace.close_minute !== null &&
    (startMinute < selectedPlace.open_minute ||
      endMinute > selectedPlace.close_minute);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isSubmitting) return;
    if (isOutsideRoomWindow) return;
    if (!selectedPlaceId) {
      setErrorMessage(t('schedule.selectPlacePlaceholder'));
      return;
    }
    if (isInvalidTimeOrder) {
      setErrorMessage(
        t('schedule.invalidTime', {
          start: formatTime(startMinute, language),
          end: formatTime(endMinute, language),
        }),
      );
      return;
    }

    setIsSubmitting(true);
    setErrorMessage(null);

    try {
      await addItem(roomId, {
        place_id: selectedPlaceId,
        day_offset: itemDayOffset,
        start_minute: startMinute,
        end_minute: endMinute,
        note: note.trim() || undefined,
      });

      // Luôn đồng bộ lại lịch trình mới nhất, đánh giá xung đột và tính khả thi di chuyển
      await Promise.allSettled([
        fetchSchedule(roomId),
        evaluateConflicts(roomId),
        useAlgoStore.getState().fetchFeasibility(roomId),
      ]);

      toast.success(t('schedule.addSuccess'));
      onSuccess?.();
      onClose();
    } catch (err: unknown) {
      const msg = describeApiError(err, t);
      setErrorMessage(msg);
      toast.error(msg);
    } finally {
      setIsSubmitting(false);
    }
  };

  const isSubmitLocked =
    places.length === 0 || isInvalidTimeOrder || isOutsideRoomWindow;

  const footerContent = (
    <div className="flex items-center justify-end gap-3 w-full">
      <Button
        type="button"
        variant="ghost"
        onClick={onClose}
        disabled={isSubmitting}
      >
        {t('common.cancel')}
      </Button>
      <Button
        type="button"
        variant="primary"
        onClick={handleSubmit}
        loading={isSubmitting}
        disabled={isSubmitLocked}
        data-testid="add-schedule-submit-btn"
      >
        {t('schedule.addItem')}
      </Button>
    </div>
  );

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      centered
      title={t('schedule.addItemTitle')}
      footer={footerContent}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {errorMessage && (
          <div className="p-3 bg-danger-soft border border-danger/30 rounded-card text-caption text-danger font-medium flex items-center gap-2">
            <WarningCircle size={16} weight="fill" className="shrink-0" />
            <span>{errorMessage}</span>
          </div>
        )}

        {/* Chọn quán */}
        <div>
          <label className="block text-caption font-semibold text-ink mb-1.5">
            {t('schedule.selectPlace')} <span className="text-danger">*</span>
          </label>
          {places.length === 0 ? (
            <p className="text-caption text-ink-3 italic p-3 bg-surface-2 rounded-card border border-line">
              {t('schedule.noPlacesAvailable')}
            </p>
          ) : (
            <select
              value={selectedPlaceId}
              onChange={(e) => setSelectedPlaceId(e.target.value)}
              className="w-full px-3 py-2 text-body bg-surface border border-line rounded-input shadow-xs text-ink focus:outline-hidden focus:border-accent focus:ring-1 focus:ring-accent"
            >
              {places.map((place) => {
                const statusTag =
                  place.status === 'ACCEPTED'
                    ? `[${t('schedule.acceptedBadge')}]`
                    : `[${t('schedule.proposedBadge')}]`;
                return (
                  <option key={place.id} value={place.id}>
                    {place.name} ({place.category}) {statusTag}
                  </option>
                );
              })}
            </select>
          )}

          {/* Xem trước quán đã chọn */}
          {selectedPlace && (
            <div className="mt-2.5 p-3 bg-surface-2 border border-line rounded-card flex items-center justify-between gap-2 text-caption text-ink-2">
              <div className="flex items-center gap-2 min-w-0">
                <CategoryIcon category={selectedPlace.category} size="sm" />
                <span className="font-semibold text-ink truncate">
                  {selectedPlace.name}
                </span>
              </div>
              {selectedPlace.open_minute !== undefined &&
                selectedPlace.open_minute !== null &&
                selectedPlace.close_minute !== undefined &&
                selectedPlace.close_minute !== null && (
                  <span className="text-caption text-ink-3 bg-surface px-2 py-0.5 rounded-chip border border-line shrink-0 flex items-center gap-1">
                    <Clock size={12} className="text-ink-3" />
                    <span>
                      {t('schedule.openingHoursBadge', {
                        open: formatTime(selectedPlace.open_minute, language),
                        close: formatTime(selectedPlace.close_minute, language),
                      })}
                    </span>
                  </span>
                )}
            </div>
          )}
        </div>

        {/* Cảnh báo ngay nếu ngoài giờ mở cửa */}
        {isOutsideHours && selectedPlace && (
          <div className="p-3 bg-warning-soft border border-warning/30 rounded-card text-caption text-warning flex items-start gap-2">
            <WarningCircle size={16} weight="fill" className="shrink-0 mt-0.5" />
            <span>
              {t('schedule.outsideOpeningHours', {
                open: formatTime(selectedPlace.open_minute, language),
                close: formatTime(selectedPlace.close_minute, language),
              })}
            </span>
          </div>
        )}

        {/* Bộ chọn khung giờ (luôn thuộc ngày hẹn hiện tại của phòng) */}
        <TimeSlotPicker
          startMinute={startMinute}
          endMinute={endMinute}
          outOfRange={isOutsideRoomWindow}
          allowOvernight={isOvernightRoom}
          windowHint={
            hasRoomWindow
              ? `${formatTime(roomStart, language)} – ${formatTime(roomEnd, language)}`
              : undefined
          }
          onChange={(start, end) => {
            setStartMinute(start);
            setEndMinute(end);
          }}
        />

        {/* Cảnh báo chặn khi khung giờ nằm ngoài thời gian buổi hẹn do Host đặt */}
        {isOutsideRoomWindow && (
          <div
            role="alert"
            data-testid="outside-room-window-warning"
            className="p-3 bg-danger-soft border border-danger/40 rounded-card text-caption text-danger font-medium flex items-start gap-2"
          >
            <WarningCircle size={16} weight="fill" className="shrink-0 mt-0.5" />
            <span>
              {t('schedule.outsideRoomWindow', {
                start: formatTime(roomStart, language),
                end: formatTime(roomEnd, language),
              })}
            </span>
          </div>
        )}

        {/* Ghi chú */}
        <TextField
          label={t('schedule.noteLabel')}
          placeholder={t('schedule.notePlaceholder')}
          value={note}
          onChange={(e) => setNote(e.target.value)}
        />
      </form>
    </Sheet>
  );
};
