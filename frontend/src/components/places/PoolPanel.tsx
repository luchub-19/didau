import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, Place, Room } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import {
  ACTIVITY_PRESET_KEYS,
  poolPlaces,
  sortActivities,
  type ActivityPresetKey,
} from '../../room/activities';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { formatPriceShort } from '../../room/placeView';
import { Button, EmptyState, Sheet } from '../ui';
import { ChatCircleText, Compass, Plus, Trash, Tray } from '../ui/Icon';
import { GatherPanel } from './GatherPanel';

export interface PoolPanelProps {
  room?: Room | null;
  places: Place[];
  members?: Member[];
  currentMemberId?: string;
  isHost?: boolean;
  onOriginChange?: (lat: number, lng: number) => void;
  onOpenAddModal: () => void;
  onDeletePlace: (placeId: string) => void;
  onViewOnMap: (place: Place) => void;
  onSwitchToMap?: () => void;
}

export const PoolPanel: React.FC<PoolPanelProps> = ({
  room,
  places,
  members = [],
  currentMemberId,
  isHost = false,
  onOriginChange,
  onOpenAddModal,
  onDeletePlace,
  onViewOnMap,
  onSwitchToMap,
}) => {
  const { t } = useTranslation();
  const activities = useActivityStore((s) => s.activities);
  const notes = useActivityStore((s) => s.notes);
  const addActivity = useActivityStore((s) => s.addActivity);
  const assignPlace = useActivityStore((s) => s.assignPlace);

  const [browseOpen, setBrowseOpen] = useState(false);
  const [assignMenuPlaceId, setAssignMenuPlaceId] = useState<string | null>(null);

  const orderedActivities = useMemo(() => sortActivities(activities), [activities]);
  const unusedPresets = useMemo(
    () =>
      ACTIVITY_PRESET_KEYS.filter(
        (preset) => !orderedActivities.some((a) => !a.customTitle?.trim() && a.presetKey === preset),
      ),
    [orderedActivities],
  );
  const pool = useMemo(() => poolPlaces(places, activities), [places, activities]);

  const noteCountByPlace = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.placeId, (map.get(n.placeId) ?? 0) + 1);
    }
    return map;
  }, [notes]);

  const handleAssignPresetAndMove = (placeId: string, presetKey: ActivityPresetKey) => {
    const created = addActivity({ presetKey });
    assignPlace(placeId, created.id);
    setAssignMenuPlaceId(null);
  };

  return (
    <div className="flex flex-col gap-3" data-testid="pool-panel">
      {/* Header + Quick actions */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-2">
            <Tray size={18} className="shrink-0 text-accent-text" aria-hidden="true" />
            <h2 className="text-heading font-bold text-ink truncate">{t('workspace.pool.title')}</h2>
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-caption font-semibold text-ink-2 tabular-nums">
              {pool.length}
            </span>
          </div>
          <p className="mt-0.5 text-caption text-ink-2">{t('workspace.pool.subtitle')}</p>
        </div>
      </div>

      <div className="flex flex-wrap gap-2">
        <Button
          variant="primary"
          size="md"
          className="flex-1 whitespace-nowrap px-3 text-xs"
          onClick={onOpenAddModal}
          leftIcon={<Plus size={15} weight="bold" />}
          data-testid="pool-add-btn"
        >
          {t('workspace.pool.addPlace')}
        </Button>
        {room && (
          <Button
            variant="secondary"
            size="md"
            className="flex-1 whitespace-nowrap px-3 text-xs"
            onClick={() => setBrowseOpen(true)}
            leftIcon={<Compass size={15} />}
            data-testid="pool-browse-btn"
          >
            {t('workspace.pool.browseNearby')}
          </Button>
        )}
      </div>

      {pool.length > 0 && (
        <p className="text-[11px] text-ink-3">{t('workspace.pool.dragHint')}</p>
      )}

      {/* List of unassigned places */}
      {pool.length === 0 ? (
        <div className="rounded-card border border-dashed border-line bg-surface-2/60 p-4">
          <EmptyState
            icon={<Tray size={24} className="text-ink-3" />}
            title={t('workspace.pool.emptyTitle')}
            description={t('workspace.pool.emptyDesc')}
          />
        </div>
      ) : (
        <ul className="space-y-2.5">
          {pool.map((place) => {
            const meta = CATEGORY_METADATA[place.category] ?? CATEGORY_METADATA.OTHER;
            const Icon = meta.IconComponent;
            const nCount = noteCountByPlace.get(place.id) ?? 0;
            const canDelete = isHost || (currentMemberId && place.submitted_by_id === currentMemberId);
            const menuOpen = assignMenuPlaceId === place.id;
            const priceText = place.estimated_cost > 0 ? formatPriceShort(place.estimated_cost) : null;

            return (
              <li
                key={place.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', place.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                data-testid="pool-place-card"
                data-place-id={place.id}
                className="rounded-card border border-line bg-surface p-3 shadow-sm transition-colors hover:border-ink-3/50 cursor-grab active:cursor-grabbing"
              >
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onViewOnMap(place)}
                    className={`mt-0.5 inline-flex h-10 w-10 shrink-0 items-center justify-center rounded-field ${meta.bg} ${meta.text}`}
                    aria-label={t('place.row.open', { name: place.name })}
                  >
                    <Icon size={20} weight="duotone" aria-hidden="true" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onViewOnMap(place)}
                      className="block w-full text-left text-label font-bold text-ink hover:text-accent-text line-clamp-2"
                    >
                      {place.name}
                    </button>
                    <p className="mt-0.5 line-clamp-1 text-caption text-ink-2">
                      {[place.address, priceText].filter(Boolean).join(' · ') || t(meta.labelKey)}
                    </p>
                    <div className="mt-2 flex flex-wrap items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => setAssignMenuPlaceId(menuOpen ? null : place.id)}
                        data-testid="pool-move-trigger"
                        className="inline-flex items-center gap-1 rounded-full border border-accent/40 bg-accent-soft px-2.5 py-1 text-caption font-semibold text-accent-text hover:bg-accent hover:text-ink transition-colors"
                      >
                        <Plus size={12} weight="bold" aria-hidden="true" />
                        <span>{t('workspace.pool.moveToActivity')}</span>
                      </button>

                      {nCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onViewOnMap(place)}
                          className="inline-flex items-center gap-1 rounded-full border border-line bg-surface-2 px-2 py-1 text-[11px] font-medium text-ink-2 tabular-nums hover:text-ink"
                        >
                          <ChatCircleText size={12} aria-hidden="true" />
                          <span>{nCount}</span>
                        </button>
                      )}

                      {canDelete && (
                        <button
                          type="button"
                          aria-label={t('place.deletePlace')}
                          onClick={() => onDeletePlace(place.id)}
                          className="ml-auto inline-flex h-7 w-7 items-center justify-center rounded-field text-ink-3 hover:bg-danger-soft hover:text-danger"
                        >
                          <Trash size={14} aria-hidden="true" />
                        </button>
                      )}
                    </div>
                  </div>
                </div>

                {/* Inline Activity Picker */}
                {menuOpen && (
                  <div className="mt-2.5 rounded-field border border-line bg-surface-2 p-2 space-y-1.5">
                    {orderedActivities.length > 0 ? (
                      <div className="flex flex-wrap gap-1.5">
                        {orderedActivities.map((act) => (
                          <button
                            key={act.id}
                            type="button"
                            onClick={() => {
                              assignPlace(place.id, act.id);
                              setAssignMenuPlaceId(null);
                            }}
                            className="rounded-full border border-line bg-surface px-2.5 py-1 text-caption font-medium text-ink hover:border-accent-text hover:bg-accent-soft hover:text-accent-text"
                          >
                            +{' '}
                            {act.customTitle?.trim() ||
                              (act.presetKey
                                ? t(`workspace.activities.presets.${act.presetKey}`)
                                : t('workspace.activities.presets.hangout'))}
                          </button>
                        ))}
                      </div>
                    ) : (
                      <p className="text-[11px] text-ink-2">{t('workspace.pool.noActivitiesYet')}</p>
                    )}

                    {unusedPresets.length > 0 && (
                      <div className="border-t border-line/60 pt-1.5">
                        <span className="block text-[11px] font-medium text-ink-3 mb-1">
                          {t('workspace.pool.createAndMove')}:
                        </span>
                        <div className="flex flex-wrap gap-1">
                          {unusedPresets.map((preset) => (
                            <button
                              key={preset}
                              type="button"
                              onClick={() => handleAssignPresetAndMove(place.id, preset)}
                              className="rounded-full border border-dashed border-line bg-surface px-2 py-0.5 text-[11px] text-ink-2 hover:border-accent-text hover:text-ink"
                            >
                              + {t(`workspace.activities.presets.${preset}`)}
                            </button>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {room && (
        <Sheet isOpen={browseOpen} onClose={() => setBrowseOpen(false)} title={t('workspace.pool.browseNearby')}>
          <GatherPanel
            room={room}
            places={places}
            members={members}
            currentMemberId={currentMemberId}
            isHost={isHost}
            onOpenPlace={(p) => {
              setBrowseOpen(false);
              onViewOnMap(p);
            }}
            onOpenAddModal={() => {
              setBrowseOpen(false);
              onOpenAddModal();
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
        </Sheet>
      )}
    </div>
  );
};
