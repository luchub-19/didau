import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, Place, Room, SelfMember } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import {
  ACTIVITY_PRESET_KEYS,
  poolPlaces,
  sortActivities,
  type ActivityPresetKey,
} from '../../room/activities';
import { GatherPanel } from '../places/GatherPanel';
import { Button, EmptyState, Sheet } from '../ui';
import { Check, Compass, ListChecks, Plus, Trash } from '../ui/Icon';
import { ActivityCard } from './ActivityCard';
import { MultiStageOmpCard } from './MultiStageOmpCard';

export interface ActivitiesPanelProps {
  roomId: string;
  room?: Room | null;
  places: readonly Place[];
  members: readonly SelfMember[];
  currentMemberId?: string;
  isHost: boolean;
  onOriginChange?: (lat: number, lng: number) => void;
  onOpenAddModal?: (targetActivityId?: string | null) => void;
  onDeletePlace?: (placeId: string) => void;
  onDeleteActivity?: (activityId: string, placeIds: string[]) => void;
  onViewOnMap: (place: Place) => void;
  onSwitchToMap?: () => void;
  onLockPlace: (activityId: string, placeId: string) => void;
  onUnlockActivity: (activityId: string) => void;
  onLockChain: (assignments: { activityId: string; placeId: string }[]) => void;
}

export const ActivitiesPanel: React.FC<ActivitiesPanelProps> = ({
  roomId,
  room,
  places,
  members,
  currentMemberId,
  isHost,
  onOriginChange,
  onOpenAddModal,
  onDeletePlace,
  onDeleteActivity,
  onViewOnMap,
  onSwitchToMap,
  onLockPlace,
  onUnlockActivity,
  onLockChain,
}) => {
  const { t } = useTranslation();
  const activities = useActivityStore((s) => s.activities);
  const addActivity = useActivityStore((s) => s.addActivity);
  const assignPlace = useActivityStore((s) => s.assignPlace);
  const [customInput, setCustomInput] = useState('');
  const [browseOpen, setBrowseOpen] = useState(false);

  const ordered = useMemo(() => sortActivities(activities), [activities]);
  const unassigned = useMemo(() => poolPlaces(places, activities), [places, activities]);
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
      {/* Header + Integrated Place Actions */}
      <div className="room-activities-heading">
        <div className="flex flex-wrap items-center gap-2">
          <ListChecks size={18} className="shrink-0" aria-hidden="true" />
          <h2>{t('workspace.activities.title')}</h2>
          {places.length > 0 && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption font-semibold text-ink-2 tabular-nums">
              {t('workspace.pool.count', { count: places.length })}
            </span>
          )}
        </div>
        <p className="mt-2 max-w-[35ch] text-caption">{t('workspace.activities.subtitle')}</p>
      </div>

      {(onOpenAddModal || room) && (
        <div className="flex flex-wrap gap-2">
          {onOpenAddModal && (
            <Button
              variant="primary"
              size="md"
              className="min-h-[44px] flex-1 whitespace-nowrap !rounded-field px-3 text-xs"
              onClick={() => onOpenAddModal(null)}
              leftIcon={<Plus size={15} weight="bold" />}
              data-testid="pool-add-btn"
            >
              {t('workspace.pool.addPlace')}
            </Button>
          )}
          {room && (
            <Button
              variant="secondary"
              size="md"
              className="min-h-[44px] flex-1 whitespace-nowrap !rounded-field px-3 text-xs"
              onClick={() => setBrowseOpen(true)}
              leftIcon={<Compass size={15} />}
              data-testid="pool-browse-btn"
            >
              {t('workspace.pool.browseNearby')}
            </Button>
          )}
        </div>
      )}

      {/* Quick Preset Chips + Custom Input */}
      <div className="space-y-2 border-t border-line pt-3">
        <div className="room-activity-presets flex flex-wrap gap-1.5">
          {ACTIVITY_PRESET_KEYS.map((preset) => {
            const exists = existingPresets.has(preset);
            return (
              <button
                key={preset}
                type="button"
                disabled={exists}
                onClick={() => handleAddPreset(preset)}
                data-testid={`add-preset-${preset}`}
                className={`inline-flex shrink-0 items-center gap-1 rounded-md border px-2.5 py-1 text-caption font-medium transition-colors ${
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
        roomId={roomId}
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
              currentMemberId={currentMemberId}
              isHost={isHost}
              onViewOnMap={onViewOnMap}
              onLockPlace={onLockPlace}
              onUnlockActivity={onUnlockActivity}
              onAddPlaceForActivity={onOpenAddModal ? (id) => onOpenAddModal(id) : undefined}
              onDeletePlace={onDeletePlace}
              onDeleteActivity={onDeleteActivity}
            />
          ))}
        </div>
      )}

      {/* Compact Unassigned Tray (only shown when user deleted an Activity leaving unassigned spots) */}
      {unassigned.length > 0 && (
        <div
          data-testid="unassigned-places-tray"
          className="rounded-card border border-dashed border-line bg-surface-2/60 p-3 space-y-2"
        >
          <div className="flex items-center justify-between gap-2">
            <span className="text-caption font-semibold text-ink">
              {t('workspace.activities.unassignedTitle')} ({unassigned.length})
            </span>
          </div>
          <p className="text-[11px] text-ink-3">{t('workspace.activities.unassignedHint')}</p>
          <ul className="space-y-1.5">
            {unassigned.map((place) => (
              <li
                key={place.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', place.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                className="rounded-field border border-line bg-surface p-2 space-y-1.5"
              >
                <div className="flex items-center justify-between gap-2">
                  <button
                    type="button"
                    onClick={() => onViewOnMap(place)}
                    className="min-w-0 flex-1 truncate text-left text-caption font-semibold text-ink hover:text-accent-text"
                  >
                    {place.name}
                  </button>
                  {onDeletePlace && (isHost || place.submitted_by_id === currentMemberId) && (
                    <button
                      type="button"
                      aria-label={t('place.deletePlace')}
                      onClick={() => onDeletePlace(place.id)}
                      className="inline-flex h-7 items-center gap-1 shrink-0 rounded-field border border-danger/30 bg-danger-soft/65 px-2 text-xs font-semibold text-danger transition-all hover:border-danger hover:bg-danger hover:text-white active:scale-95"
                    >
                      <Trash size={13} weight="bold" aria-hidden="true" />
                      <span>{t('workspace.activities.deleteShort')}</span>
                    </button>
                  )}
                </div>
                {ordered.length > 0 && (
                  <div className="flex flex-wrap gap-1">
                    {ordered.map((act) => (
                      <button
                        key={act.id}
                        type="button"
                        onClick={() => assignPlace(place.id, act.id)}
                        className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] font-medium text-ink hover:border-accent-text hover:bg-accent-soft hover:text-accent-text"
                      >
                        +{' '}
                        {act.customTitle?.trim() ||
                          (act.presetKey
                            ? t(`workspace.activities.presets.${act.presetKey}`)
                            : t('workspace.activities.presets.hangout'))}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            ))}
          </ul>
        </div>
      )}

      {room && (
        <Sheet isOpen={browseOpen} onClose={() => setBrowseOpen(false)} title={t('workspace.pool.browseNearby')}>
          {browseOpen && (
            <GatherPanel
              room={room}
              places={[...places]}
              members={[...members] as Member[]}
              currentMemberId={currentMemberId}
              isHost={isHost}
              onOpenPlace={(p) => {
                setBrowseOpen(false);
                onViewOnMap(p);
              }}
              onOpenAddModal={() => {
                setBrowseOpen(false);
                onOpenAddModal?.(null);
              }}
              onOriginChange={onOriginChange}
              variant="sheet"
              onNavigate={() => {
                setBrowseOpen(false);
                onSwitchToMap?.();
              }}
              onSwitchToMap={() => {
                setBrowseOpen(false);
                onSwitchToMap?.();
              }}
            />
          )}
        </Sheet>
      )}
    </div>
  );
};
