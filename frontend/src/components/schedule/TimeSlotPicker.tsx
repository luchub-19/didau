import React from 'react';
import { useTranslation } from 'react-i18next';
import {
  minuteToTimeString,
  timeStringToMinute,
  formatDuration,
} from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';
import { WarningCircle } from '../ui/Icon';

export interface TimeSlotPickerProps {
  startMinute: number;
  endMinute: number;
  onChange: (start: number, end: number) => void;
  disabled?: boolean;
  label?: string;
  error?: string;
  /** Đánh dấu đỏ cả 2 ô giờ khi nằm ngoài khung giờ hoạt động của phòng. */
  outOfRange?: boolean;
  /** Hiển thị khung giờ cho phép của phòng (VD: "17:00 – 23:00"). */
  windowHint?: string;
  /** Chỉ cho phép giờ kết thúc nhỏ hơn giờ bắt đầu khi phòng có khung giờ qua đêm. */
  allowOvernight?: boolean;
}

export const TimeSlotPicker: React.FC<TimeSlotPickerProps> = ({
  startMinute,
  endMinute,
  onChange,
  disabled = false,
  label,
  error,
  outOfRange = false,
  windowHint,
  allowOvernight = false,
}) => {
  const { t } = useTranslation();
  const { lang: language } = useLanguage();

  const startTimeStr = minuteToTimeString(startMinute);
  const endTimeStr = minuteToTimeString(endMinute);
  const isInvalid = allowOvernight ? startMinute === endMinute : startMinute >= endMinute;
  const duration = isInvalid
    ? 0
    : endMinute > startMinute
      ? endMinute - startMinute
      : endMinute + 1440 - startMinute;

  const resolvedLabel = label ?? t('schedule.timeSlotLabel');

  const handleStartTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.value) return;
    const newStart = timeStringToMinute(e.target.value);
    onChange(newStart, endMinute);
  };

  const handleEndTimeChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.value) return;
    const newEnd = timeStringToMinute(e.target.value);
    onChange(startMinute, newEnd);
  };

  const handlePresetDuration = (minutes: number) => {
    const newEnd = (startMinute + minutes) % 1440;
    onChange(startMinute, newEnd);
  };

  const presetValues = [30, 45, 60, 90, 120];

  return (
    <div className="space-y-2">
      {resolvedLabel && (
        <div className="flex flex-wrap items-center justify-between gap-2">
          <div className="flex items-center gap-2">
            <label className="block text-caption font-semibold text-ink">
              {resolvedLabel}
            </label>
            {windowHint && (
              <span
                className={`text-[11px] font-medium px-2 py-0.5 rounded-chip tabular-nums ${
                  outOfRange
                    ? 'bg-danger-soft text-danger border border-danger/30'
                    : 'bg-surface-2 text-ink-3'
                }`}
              >
                {windowHint}
              </span>
            )}
          </div>
          {!isInvalid && duration > 0 && (
            <span className="text-caption font-medium text-ink-2 bg-surface-2 px-2 py-0.5 rounded-chip tabular-nums">
              {t('schedule.duration', { duration: formatDuration(duration, language, 'short') })}
            </span>
          )}
        </div>
      )}

      <div className="grid grid-cols-2 gap-3 items-center">
        <div>
          <span className="block text-caption font-medium text-ink-3 mb-1">
            {t('schedule.startTime')}
          </span>
          <input
            type="time"
            value={startTimeStr}
            onChange={handleStartTimeChange}
            disabled={disabled}
            className={`w-full px-3 py-2 text-body bg-surface border rounded-input shadow-xs text-ink transition-colors focus:outline-hidden focus:ring-1 disabled:opacity-50 ${
              outOfRange
                ? 'border-danger focus:border-danger focus:ring-danger bg-danger-soft/30'
                : 'border-line focus:border-accent focus:ring-accent'
            }`}
            aria-label={t('schedule.startTime')}
          />
        </div>

        <div>
          <span className="block text-caption font-medium text-ink-3 mb-1">
            {t('schedule.endTime')}
          </span>
          <input
            type="time"
            value={endTimeStr}
            onChange={handleEndTimeChange}
            disabled={disabled}
            className={`w-full px-3 py-2 text-body bg-surface border rounded-input shadow-xs text-ink transition-colors focus:outline-hidden focus:ring-1 disabled:opacity-50 ${
              isInvalid || outOfRange
                ? 'border-danger focus:border-danger focus:ring-danger bg-danger-soft/30'
                : 'border-line focus:border-accent focus:ring-accent'
            }`}
            aria-label={t('schedule.endTime')}
          />
        </div>
      </div>

      {/* Quick duration presets */}
      {!disabled && (
        <div className="flex items-center gap-1.5 pt-1 flex-wrap">
          <span className="text-caption text-ink-3">{t('schedule.presets')}:</span>
          {presetValues.map((mins) => (
            <button
              key={mins}
              type="button"
              onClick={() => handlePresetDuration(mins)}
              className={`px-2.5 py-1 text-caption rounded-chip font-medium pressable ${
                duration === mins
                  ? 'bg-accent text-ink font-semibold shadow-xs'
                  : 'bg-surface-2 text-ink-2 hover:bg-line'
              }`}
            >
              +{mins}{language === 'vi' ? 'p' : 'm'}
            </button>
          ))}
        </div>
      )}

      {isInvalid && (
        <div className="flex items-center gap-1.5 text-caption text-danger font-medium">
          <WarningCircle size={16} className="shrink-0" />
          <span>
            {startMinute === endMinute
              ? t('schedule.equalTime', { start: startTimeStr, end: endTimeStr })
              : t('schedule.invalidTime', { start: startTimeStr, end: endTimeStr })}
          </span>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-1.5 text-caption text-danger">
          <WarningCircle size={16} className="shrink-0" />
          <span>{error}</span>
        </div>
      )}
    </div>
  );
};
