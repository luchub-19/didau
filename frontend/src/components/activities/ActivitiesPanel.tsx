import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Place, SelfMember } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import { ACTIVITY_PRESET_KEYS, sortActivities, type ActivityPresetKey } from '../../room/activities';
import { EmptyState } from '../ui';
import { Check, ListChecks, Plus } from '../ui/Icon';
import { ActivityCard } from './ActivityCard';
import { MultiStageOmpCard } from './MultiStageOmpCard';

export interface ActivitiesPanelProps {
  roomId: string;
  places: readonly Place[];
  members: readonly SelfMember[];
  isHost: boolean;
  onViewOnMap: (place: Place) => void;
  onLockPlace: (activityId: string, placeId: string) => void;
  onUnlockActivity: (activityId: string) => void;
  onLockChain: (assignments: { activityId: string; placeId: string }[]) => void;
}

export const ActivitiesPanel: React.FC<ActivitiesPanelProps> = ({
  roomId,
  places,
  members,
  isHost,
  onViewOnMap,
  onLockPlace,
  onUnlockActivity,
  onLockChain,
}) => {
  const { t } = useTranslation();
  const activities = useActivityStore((s) => s.activities);
  const addActivity = useActivityStore((s) => s.addActivity);
  const [customInput, setCustomInput] = useState('');

  const ordered = useMemo(() => sortActivities(activities), [activities]);
  const existingPresets = useMemo(
    () =>
      new Set(
        ordered
          .filter((a) => !a.customTitle?.trim() && a.presetKey)
          .map((a) => a.presetKey as ActivityPresetKey),
      ),
    [ordered],
  );

  const handleAddPreset = (presetKey: ActivityPresetKey) => {
    addActivity({ presetKey });
  };

  const handleAddCustom = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = customInput.trim();
    if (!clean) return;
    addActivity({ customTitle: clean });
    setCustomInput('');
  };

  return (
    <div className="flex flex-col gap-3.5" data-testid="activities-panel">
      {/* Header */}
      <div>
        <div className="flex items-center gap-2">
          <ListChecks size={18} className="shrink-0 text-accent-text" aria-hidden="true" />
          <h2 className="text-heading font-bold text-ink">{t('workspace.activities.title')}</h2>
        </div>
        <p className="mt-0.5 text-caption text-ink-2">{t('workspace.activities.subtitle')}</p>
      </div>

      {/* Quick Preset Chips + Custom Input */}
      <div className="rounded-card border border-line bg-surface-2/70 p-2.5 space-y-2">
        <div className="flex flex-wrap gap-1.5">
          {ACTIVITY_PRESET_KEYS.map((preset) => {
            const exists = existingPresets.has(preset);
            return (
              <button
                key={preset}
                type="button"
                disabled={exists}
                onClick={() => handleAddPreset(preset)}
                data-testid={`add-preset-${preset}`}
                className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-caption font-medium transition-colors ${
                  exists
                    ? 'border-accent/30 bg-accent-soft/50 text-accent-text cursor-default opacity-80'
                    : 'border-line bg-surface text-ink hover:border-accent-text hover:bg-accent-soft hover:text-accent-text'
                }`}
              >
                {exists ? (
                  <Check size={12} weight="bold" aria-hidden="true" />
                ) : (
                  <Plus size={12} weight="bold" aria-hidden="true" />
                )}
                <span>{t(`workspace.activities.presets.${preset}`)}</span>
              </button>
            );
          })}
        </div>

        <form onSubmit={handleAddCustom} className="flex gap-1.5">
          <input
            type="text"
            value={customInput}
            onChange={(e) => setCustomInput(e.target.value)}
            placeholder={t('workspace.activities.addPlaceholder')}
            className="h-8 min-w-0 flex-1 rounded-field border border-line bg-surface px-2.5 text-caption text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none"
          />
          <button
            type="submit"
            disabled={!customInput.trim()}
            className="inline-flex h-8 shrink-0 items-center rounded-field border border-line bg-surface px-3 text-caption font-semibold text-ink hover:bg-surface-2 disabled:opacity-40"
          >
            {t('workspace.activities.addButton')}
          </button>
        </form>
      </div>

      {/* Multi-Stage OMP + Layered DP Card */}
      <MultiStageOmpCard
        places={places}
        members={members}
        isHost={isHost}
        onLockChain={onLockChain}
        onSelectPlace={onViewOnMap}
      />

      {/* Ordered Activity Cards */}
      {ordered.length === 0 ? (
        <div className="rounded-card border border-dashed border-line bg-surface-2/60 p-4">
          <EmptyState
            icon={<ListChecks size={24} className="text-ink-3" />}
            title={t('workspace.activities.emptyTitle')}
            description={t('workspace.activities.emptyDesc')}
          />
        </div>
      ) : (
        <div className="space-y-3">
          {ordered.map((act, idx) => (
            <ActivityCard
              key={act.id}
              activity={act}
              index={idx}
              totalCount={ordered.length}
              roomId={roomId}
              places={places}
              isHost={isHost}
              onViewOnMap={onViewOnMap}
              onLockPlace={onLockPlace}
              onUnlockActivity={onUnlockActivity}
            />
          ))}
        </div>
      )}
    </div>
  );
};
