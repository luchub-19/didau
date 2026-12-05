import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useActivityStore } from '../../store/useActivityStore';
import {
  ACTIVITY_PRESET_KEYS,
  resolveActivityTitle,
  sortActivities,
  type ActivityPresetKey,
} from '../../room/activities';
import { Check, Plus, X } from '../ui/Icon';

export interface ActivityTargetPickerProps {
  selectedId: string | null;
  onSelect: (activityId: string) => void;
  label?: string;
  hint?: string | null;
  error?: string | null;
  compact?: boolean;
  highlight?: boolean;
  onCancelHighlight?: () => void;
  testId?: string;
  /** `lg`: chip cao 40px dễ bấm bằng chuột (bảng nổi "Thêm vào hoạt động nào?" trên thẻ quán). */
  size?: 'md' | 'lg';
  /** Bỏ khung viền/nền ngoài (khi nằm trong bảng nổi đã có khung). */
  bare?: boolean;
}

/**
 * Bo chon hoat dong dich (chon chang co san hoac tao nhanh chang moi) khi them quan.
 */
export const ActivityTargetPicker: React.FC<ActivityTargetPickerProps> = ({
  selectedId,
  onSelect,
  label,
  hint,
  error,
  compact = false,
  highlight = false,
  onCancelHighlight,
  testId = 'activity-target-picker',
  size = 'md',
  bare = false,
}) => {
  const lg = size === 'lg';
  // Cỡ chip: md giữ như cũ; lg đủ to để nhắm bằng chuột (định luật Fitts)
  const chipSize = lg ? 'min-h-[40px] px-3.5 text-label' : 'px-2.5 py-1 text-xs';
  const presetSize = lg ? 'min-h-[36px] px-3 text-[13px]' : 'px-2.5 py-1 text-xs';
  const fieldSize = lg ? 'h-10 text-[14px]' : 'h-8 text-xs';
  const { t } = useTranslation();
  const activities = useActivityStore((s) => s.activities);
  const addActivity = useActivityStore((s) => s.addActivity);

  const ordered = useMemo(() => sortActivities(activities), [activities]);
  const [creating, setCreating] = useState(false);
  const [customTitle, setCustomTitle] = useState('');

  const existingPresets = useMemo(
    () =>
      new Set(
        ordered
          .filter((a) => !a.customTitle?.trim() && a.presetKey)
          .map((a) => a.presetKey as ActivityPresetKey),
      ),
    [ordered],
  );

  const availablePresets = useMemo(
    () => ACTIVITY_PRESET_KEYS.filter((k) => !existingPresets.has(k)),
    [existingPresets],
  );

  const showCreator = creating || ordered.length === 0;

  const handleCreatePreset = (presetKey: ActivityPresetKey) => {
    const created = addActivity({ presetKey });
    onSelect(created.id);
    setCreating(false);
  };

  const handleCreateCustom = (e?: React.FormEvent) => {
    e?.preventDefault();
    const clean = customTitle.trim();
    if (!clean) return;
    const created = addActivity({ customTitle: clean });
    setCustomTitle('');
    setCreating(false);
    onSelect(created.id);
  };

  const handleCustomKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (e.key === 'Enter') {
      e.preventDefault();
      e.stopPropagation();
      handleCreateCustom();
    }
  };

  return (
    <div
      data-testid={testId}
      className={
        bare
          ? 'space-y-2.5'
          : `rounded-card border transition-colors ${compact ? 'p-2.5 space-y-2' : 'p-3 space-y-2.5'} ${
              highlight || error ? 'border-accent bg-accent-soft/45' : 'border-line bg-surface-2/60'
            }`
      }
    >
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <p className="text-caption font-semibold text-ink">
            {label ?? t('workspace.activities.pickActivityLabel')}
          </p>
          {hint && <p className="mt-0.5 text-xs text-ink-2">{hint}</p>}
        </div>
        {highlight && onCancelHighlight && (
          <button
            type="button"
            onClick={onCancelHighlight}
            aria-label={t('common.close')}
            className="inline-flex h-6 w-6 shrink-0 items-center justify-center rounded-field text-ink-2 hover:bg-surface hover:text-ink"
          >
            <X size={13} aria-hidden="true" />
          </button>
        )}
      </div>

      {/* Existing activity chips */}
      <div className={`flex flex-wrap items-center ${lg ? 'gap-2' : 'gap-1.5'}`} role="radiogroup" aria-label={label ?? t('workspace.activities.pickActivityLabel')}>
        {ordered.map((act) => {
          const active = selectedId === act.id;
          const title = resolveActivityTitle(act, t);
          return (
            <button
              key={act.id}
              type="button"
              role="radio"
              aria-checked={active}
              data-testid={`activity-pick-chip-${act.id}`}
              onClick={() => onSelect(act.id)}
              className={`inline-flex items-center gap-1 rounded-full border ${chipSize} font-medium transition-colors ${
                active
                  ? 'border-accent bg-accent-soft text-accent-text font-semibold'
                  : 'border-line bg-surface text-ink hover:border-ink-3/60 hover:bg-surface-2'
              }`}
            >
              {active && <Check size={12} weight="bold" aria-hidden="true" />}
              <span>{title}</span>
            </button>
          );
        })}

        {ordered.length > 0 && (
          <button
            type="button"
            onClick={() => setCreating((v) => !v)}
            data-testid="activity-pick-new-toggle"
            className={`inline-flex items-center gap-1 rounded-full border border-dashed border-line bg-transparent ${chipSize} font-medium text-ink-2 transition-colors hover:border-ink-3/60 hover:text-ink`}
          >
            <Plus size={12} weight="bold" aria-hidden="true" />
            <span>{t('workspace.activities.newActivityTrigger')}</span>
          </button>
        )}
      </div>

      {/* Inline quick-create presets + custom input */}
      {showCreator && (
        <div className="space-y-2 border-t border-line/60 pt-2">
          {availablePresets.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {availablePresets.map((preset) => (
                <button
                  key={preset}
                  type="button"
                  onClick={() => handleCreatePreset(preset)}
                  data-testid={`activity-pick-preset-${preset}`}
                  className={`inline-flex items-center gap-1 rounded-full border border-line bg-surface ${presetSize} font-medium text-ink transition-colors hover:border-accent-text hover:bg-accent-soft hover:text-accent-text`}
                >
                  <Plus size={11} weight="bold" aria-hidden="true" />
                  <span>{t(`workspace.activities.presets.${preset}`)}</span>
                </button>
              ))}
            </div>
          )}

          <div className="flex gap-1.5">
            <input
              type="text"
              value={customTitle}
              onChange={(e) => setCustomTitle(e.target.value)}
              onKeyDown={handleCustomKeyDown}
              placeholder={t('workspace.activities.addPlaceholder')}
              data-testid="activity-pick-custom-input"
              className={`${fieldSize} min-w-0 flex-1 rounded-field border border-line bg-surface px-2.5 text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none`}
            />
            <button
              type="button"
              disabled={!customTitle.trim()}
              onClick={() => handleCreateCustom()}
              data-testid="activity-pick-custom-add"
              className={`inline-flex ${fieldSize} shrink-0 items-center rounded-field border border-line bg-surface px-3 font-semibold text-ink transition-colors hover:bg-surface-2 disabled:opacity-40`}
            >
              {t('workspace.activities.addButton')}
            </button>
          </div>
        </div>
      )}

      {error && (
        <p role="alert" className="text-xs font-medium text-danger" data-testid="activity-pick-error">
          {error}
        </p>
      )}
    </div>
  );
};
