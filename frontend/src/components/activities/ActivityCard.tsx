import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Place } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import { useDiscussionStore } from '../../store/useDiscussionStore';
import { useHistoryStore } from '../../store/useHistoryStore';
import { useRoomStore } from '../../store/useRoomStore';
import { sortActivities, type ActivityItem } from '../../room/activities';
import { formatPriceShort } from '../../room/placeView';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { VoteButtons } from '../voting/VoteButtons';
import {
  ArrowDown,
  ArrowRight,
  ArrowUp,
  CaretDown,
  CaretUp,
  ChatCircleText,
  Check,
  Clock,
  LockSimpleOpen,
  PencilSimple,
  Plus,
  Trash,
} from '../ui/Icon';

export interface ActivityCardProps {
  activity: ActivityItem;
  index: number;
  totalCount: number;
  roomId: string;
  places: readonly Place[];
  currentMemberId?: string;
  isHost: boolean;
  onViewOnMap: (place: Place) => void;
  onLockPlace: (activityId: string, placeId: string) => void;
  onUnlockActivity: (activityId: string) => void;
  onAddPlaceForActivity?: (activityId: string) => void;
  onDeletePlace?: (placeId: string) => void;
  onDeleteActivity?: (activityId: string, placeIds: string[]) => void;
}

export const ActivityCard: React.FC<ActivityCardProps> = ({
  activity,
  index,
  totalCount,
  roomId,
  places,
  currentMemberId,
  isHost,
  onViewOnMap,
  onLockPlace,
  onUnlockActivity,
  onAddPlaceForActivity,
  onDeletePlace,
  onDeleteActivity,
}) => {
  const { t } = useTranslation();
  const activities = useActivityStore((s) => s.activities);
  const notes = useActivityStore((s) => s.notes);
  const renameActivity = useActivityStore((s) => s.renameActivity);
  const setActivityTime = useActivityStore((s) => s.setActivityTime);
  const deleteActivity = useActivityStore((s) => s.deleteActivity);
  const moveActivity = useActivityStore((s) => s.moveActivity);
  const assignPlace = useActivityStore((s) => s.assignPlace);

  const activeChatVenueId = useDiscussionStore((s) => s.activeChatVenueId);
  const unreadCountsByVenue = useDiscussionStore((s) => s.unreadCountsByVenue);
  const openVenueDiscussion = useDiscussionStore((s) => s.openVenue);

  const [isDragOver, setIsDragOver] = useState(false);
  const [editingTitle, setEditingTitle] = useState(false);
  const [titleDraft, setTitleDraft] = useState('');
  const [editingTime, setEditingTime] = useState(false);
  const [timeDraft, setTimeDraft] = useState(activity.optionalTime ?? '');
  const [showBackups, setShowBackups] = useState(false);
  const [moveMenuPlaceId, setMoveMenuPlaceId] = useState<string | null>(null);

  const otherActivities = useMemo(
    () => sortActivities(activities).filter((a) => a.id !== activity.id),
    [activities, activity.id],
  );

  const placeById = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const assignedPlaces = useMemo(
    () => activity.placeIds.map((id) => placeById.get(id)).filter((p): p is Place => Boolean(p)),
    [activity.placeIds, placeById],
  );

  const lockedPlace = activity.lockedPlaceId
    ? assignedPlaces.find((p) => p.id === activity.lockedPlaceId) ?? null
    : null;
  const backupPlaces = lockedPlace
    ? assignedPlaces.filter((p) => p.id !== lockedPlace.id)
    : [];

  const noteCountByPlace = useMemo(() => {
    const map = new Map<string, number>();
    for (const n of notes) {
      map.set(n.placeId, (map.get(n.placeId) ?? 0) + 1);
    }
    return map;
  }, [notes]);

  const title = activity.customTitle?.trim()
    ? activity.customTitle.trim()
    : activity.presetKey
      ? t(`workspace.activities.presets.${activity.presetKey}`)
      : t('workspace.activities.presets.hangout');

  const startEditTitle = () => {
    setTitleDraft(title);
    setEditingTitle(true);
  };

  const commitTitle = () => {
    if (titleDraft.trim() && titleDraft.trim() !== title) {
      renameActivity(activity.id, titleDraft.trim());
    }
    setEditingTitle(false);
  };

  const cloneCurrentActivities = () =>
    useActivityStore.getState().activities.map((a) => ({
      ...a,
      placeIds: [...a.placeIds],
    }));

  const commitTime = () => {
    const clean = timeDraft.trim() ? timeDraft.trim() : null;
    const prev = activity.optionalTime ?? null;
    const beforeActivities = cloneCurrentActivities();
    setActivityTime(activity.id, timeDraft);
    setEditingTime(false);
    if (clean !== prev) {
      const me = useRoomStore.getState().currentMember;
      void useHistoryStore.getState().recordAction(roomId, {
        actionType: 'schedule_changed',
        summary: clean
          ? t('history.entries.activityTimeSet', { title, time: clean })
          : t('history.entries.activityTimeCleared', { title }),
        details: {
          activityId: activity.id,
          title,
          time: clean,
          before_snapshot: { activities: beforeActivities },
        },
        actorNickname: me?.nickname ?? t('place.defaultMember'),
        actorAvatarUrl: me?.avatar_url,
        memberId: me?.id,
      });
    }
  };

  const handleReorder = (nextIdx: number) => {
    const beforeActivities = cloneCurrentActivities();
    moveActivity(index, nextIdx);
    const me = useRoomStore.getState().currentMember;
    void useHistoryStore.getState().recordAction(roomId, {
      actionType: 'activity_reordered',
      summary: t('history.entries.activityReordered', {
        title,
        from: index + 1,
        to: nextIdx + 1,
      }),
      details: {
        activityId: activity.id,
        title,
        from: index + 1,
        to: nextIdx + 1,
        before_snapshot: { activities: beforeActivities },
      },
      actorNickname: me?.nickname ?? t('place.defaultMember'),
      actorAvatarUrl: me?.avatar_url,
      memberId: me?.id,
    });
  };

  return (
    <article
      data-testid="activity-card"
      data-activity-id={activity.id}
      onDragOver={(e) => {
        e.preventDefault();
        e.dataTransfer.dropEffect = 'move';
        if (!isDragOver) setIsDragOver(true);
      }}
      onDragLeave={() => setIsDragOver(false)}
      onDrop={(e) => {
        e.preventDefault();
        setIsDragOver(false);
        const placeId = e.dataTransfer.getData('text/plain');
        if (placeId) {
          assignPlace(placeId, activity.id);
        }
      }}
      className={`rounded-card border p-3.5 space-y-3 transition-colors ${
        isDragOver
          ? 'border-accent bg-accent-soft/40'
          : lockedPlace
            ? 'border-success/35 bg-surface'
            : 'border-line bg-surface'
      }`}
    >
      {/* Header Row */}
      <div className="flex items-start justify-between gap-2">
        <div className="min-w-0 flex-1 space-y-1">
          <div className="flex flex-wrap items-center gap-1.5">
            {editingTitle ? (
              <input
                type="text"
                autoFocus
                value={titleDraft}
                onChange={(e) => setTitleDraft(e.target.value)}
                onBlur={commitTitle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTitle();
                  if (e.key === 'Escape') setEditingTitle(false);
                }}
                className="h-7 rounded-field border border-accent-text bg-surface px-2 text-body font-bold text-ink focus:outline-none"
              />
            ) : (
              <button
                type="button"
                onClick={startEditTitle}
                className="inline-flex items-center gap-1 text-left text-body font-bold text-ink hover:text-accent-text"
              >
                <span>{title}</span>
                <PencilSimple size={13} className="text-ink-3" aria-hidden="true" />
              </button>
            )}

            {lockedPlace && (
              <span className="inline-flex items-center gap-1 rounded-full border border-success/30 bg-success-soft px-2 py-0.5 text-xs font-semibold text-success">
                <Check size={11} weight="bold" aria-hidden="true" />
                <span>{t('workspace.activities.lockedBadge')}</span>
              </span>
            )}
          </div>

          {/* Optional time */}
          {editingTime ? (
            <div className="flex items-center gap-1.5">
              <input
                type="text"
                autoFocus
                value={timeDraft}
                onChange={(e) => setTimeDraft(e.target.value)}
                onBlur={commitTime}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') commitTime();
                  if (e.key === 'Escape') setEditingTime(false);
                }}
                placeholder={t('workspace.activities.timePlaceholder')}
                className="h-7 w-28 rounded-field border border-line bg-surface-2 px-2 text-caption text-ink focus:border-accent-text focus:outline-none"
              />
              {activity.optionalTime && (
                <button
                  type="button"
                  onMouseDown={(e) => {
                    e.preventDefault();
                    const beforeActivities = cloneCurrentActivities();
                    setTimeDraft('');
                    setActivityTime(activity.id, null);
                    setEditingTime(false);
                    const me = useRoomStore.getState().currentMember;
                    void useHistoryStore.getState().recordAction(roomId, {
                      actionType: 'schedule_changed',
                      summary: t('history.entries.activityTimeCleared', { title }),
                      details: {
                        activityId: activity.id,
                        title,
                        time: null,
                        before_snapshot: { activities: beforeActivities },
                      },
                      actorNickname: me?.nickname ?? t('place.defaultMember'),
                      actorAvatarUrl: me?.avatar_url,
                      memberId: me?.id,
                    });
                  }}
                  className="text-[11px] text-ink-3 hover:text-danger"
                >
                  {t('workspace.activities.clearTime')}
                </button>
              )}
            </div>
          ) : (
            <button
              type="button"
              onClick={() => {
                setTimeDraft(activity.optionalTime ?? '');
                setEditingTime(true);
              }}
              className="inline-flex items-center gap-1 text-[11px] font-medium text-ink-3 hover:text-ink"
            >
              <Clock size={12} aria-hidden="true" />
              <span>{activity.optionalTime || t('workspace.activities.addTime')}</span>
            </button>
          )}
        </div>

        {/* Ordering + Delete Controls */}
        <div className="flex shrink-0 items-center gap-0.5">
          <button
            type="button"
            disabled={index === 0}
            aria-label={t('workspace.activities.moveUp')}
            title={t('workspace.activities.moveUp')}
            onClick={() => handleReorder(index - 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-field text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-35"
          >
            <ArrowUp size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            disabled={index === totalCount - 1}
            aria-label={t('workspace.activities.moveDown')}
            title={t('workspace.activities.moveDown')}
            onClick={() => handleReorder(index + 1)}
            className="inline-flex h-7 w-7 items-center justify-center rounded-field text-ink-2 transition-colors hover:bg-surface-2 hover:text-ink disabled:opacity-35"
          >
            <ArrowDown size={14} aria-hidden="true" />
          </button>
          <button
            type="button"
            aria-label={t('workspace.activities.deleteActivity')}
            title={t('workspace.activities.deleteActivity')}
            data-testid="activity-delete-btn"
            onClick={() => {
              if (onDeleteActivity) {
                onDeleteActivity(activity.id, activity.placeIds);
              } else {
                deleteActivity(activity.id);
              }
            }}
            className="inline-flex h-8 items-center gap-1 rounded-field border border-danger/35 bg-danger-soft/75 px-2.5 text-xs font-semibold text-danger transition-all hover:border-danger hover:bg-danger hover:text-white active:scale-95"
          >
            <Trash size={14} weight="bold" aria-hidden="true" />
            <span>{t('workspace.activities.deleteShort')}</span>
          </button>
        </div>
      </div>

      {/* Body: Locked View OR Voting Options */}
      {lockedPlace ? (
        <div className="space-y-2">
          <div
            className={`rounded-field border p-2.5 space-y-2 transition-colors ${
              activeChatVenueId === lockedPlace.id
                ? 'border-accent bg-accent-soft/50'
                : 'border-success/30 bg-success-soft/50'
            }`}
          >
            <div className="flex items-center justify-between gap-2">
              <button
                type="button"
                onClick={() => onViewOnMap(lockedPlace)}
                className="min-w-0 flex-1 text-left"
              >
                <span className="block truncate text-label font-bold text-ink hover:underline">
                  {lockedPlace.name}
                </span>
                <span className="block truncate text-caption text-ink-2">
                  {lockedPlace.address || t((CATEGORY_METADATA[lockedPlace.category] ?? CATEGORY_METADATA.OTHER).labelKey)}
                </span>
              </button>

              {isHost && (
                <button
                  type="button"
                  onClick={() => onUnlockActivity(activity.id)}
                  data-testid="activity-unlock-btn"
                  className="inline-flex shrink-0 items-center gap-1 rounded-full border border-line bg-surface px-2.5 py-1 text-caption font-semibold text-ink transition-colors hover:bg-surface-2"
                >
                  <LockSimpleOpen size={13} aria-hidden="true" />
                  <span>{t('workspace.activities.unlockActivity')}</span>
                </button>
              )}
            </div>

            {(() => {
              const isActive = activeChatVenueId === lockedPlace.id;
              const unread = unreadCountsByVenue[lockedPlace.id] ?? 0;
              return (
                <button
                  type="button"
                  onClick={() => openVenueDiscussion(lockedPlace.id)}
                  aria-label={t('workspace.discussion.ctaAria', { name: lockedPlace.name })}
                  aria-pressed={isActive}
                  data-testid={`venue-discuss-btn-${lockedPlace.id}`}
                  data-active={isActive ? 'true' : 'false'}
                  className={`flex w-full items-center justify-center gap-1.5 rounded-field px-2.5 py-1.5 text-caption font-semibold transition-colors ${
                    isActive
                      ? 'bg-accent text-ink'
                      : 'border border-line bg-surface/80 text-ink-2 hover:border-ink-3/60 hover:text-ink'
                  }`}
                >
                  <ChatCircleText size={14} weight={isActive ? 'fill' : 'regular'} aria-hidden="true" />
                  <span className="truncate">
                    {unread > 0
                      ? t('workspace.discussion.ctaWithCount', { count: unread })
                      : t('workspace.discussion.cta')}
                  </span>
                </button>
              );
            })()}
          </div>

          {backupPlaces.length > 0 && (
            <div>
              <button
                type="button"
                onClick={() => setShowBackups((v) => !v)}
                className="inline-flex items-center gap-1 text-caption font-medium text-ink-2 hover:text-ink"
              >
                {showBackups ? <CaretUp size={13} aria-hidden="true" /> : <CaretDown size={13} aria-hidden="true" />}
                <span>
                  {showBackups
                    ? t('workspace.activities.hideBackups')
                    : t('workspace.activities.showBackups', { count: backupPlaces.length })}
                </span>
              </button>
              {showBackups && (
                <ul className="mt-1.5 space-y-1.5">
                  {backupPlaces.map((bp) => (
                    <li
                      key={bp.id}
                      className="flex items-center justify-between gap-2 rounded-field border border-line bg-surface-2 px-2.5 py-1.5 text-caption"
                    >
                      <button
                        type="button"
                        onClick={() => onViewOnMap(bp)}
                        className="min-w-0 flex-1 truncate text-left font-medium text-ink-2 hover:text-ink"
                      >
                        {bp.name}
                      </button>
                      <span className="shrink-0 tabular-nums text-ink-3">{bp.score}</span>
                    </li>
                  ))}
                </ul>
              )}
            </div>
          )}
        </div>
      ) : assignedPlaces.length === 0 ? (
        <div
          className={`rounded-field border border-dashed px-3 py-4 text-center space-y-2.5 ${
            isDragOver ? 'border-accent bg-accent-soft/30 text-accent-text font-medium' : 'border-line text-ink-2'
          }`}
        >
          <p className="text-caption">
            {isDragOver ? t('workspace.activities.dropHere') : t('workspace.activities.emptyActivityHint')}
          </p>
          {onAddPlaceForActivity && (
            <button
              type="button"
              onClick={() => onAddPlaceForActivity(activity.id)}
              data-testid="activity-add-place-btn"
              className="inline-flex items-center justify-center gap-1 rounded-full border border-line bg-surface-2 px-3 py-1.5 text-caption font-semibold text-ink transition-colors hover:border-ink-3/60 hover:bg-line/60"
            >
              <Plus size={13} weight="bold" aria-hidden="true" />
              <span>{t('workspace.activities.addPlaceToActivity')}</span>
            </button>
          )}
        </div>
      ) : (
        <ul className="space-y-2">
          {assignedPlaces.map((place) => {
            const meta = CATEGORY_METADATA[place.category] ?? CATEGORY_METADATA.OTHER;
            const Icon = meta.IconComponent;
            const nCount = noteCountByPlace.get(place.id) ?? 0;
            const priceText = place.estimated_cost > 0 ? formatPriceShort(place.estimated_cost) : null;

            const isDiscussActive = activeChatVenueId === place.id;
            const unreadCount = unreadCountsByVenue[place.id] ?? 0;

            return (
              <li
                key={place.id}
                draggable
                onDragStart={(e) => {
                  e.dataTransfer.setData('text/plain', place.id);
                  e.dataTransfer.effectAllowed = 'move';
                }}
                data-testid="activity-place-row"
                data-place-id={place.id}
                className={`rounded-field border p-2.5 space-y-2.5 transition-colors ${
                  isDiscussActive
                    ? 'border-accent bg-accent-soft/50'
                    : 'border-line bg-surface-2/60 hover:border-ink-3/50'
                }`}
              >
                {/* Row 1: Full-width venue identity so names stay readable even in 3-column mode */}
                <div className="flex items-start gap-2.5">
                  <button
                    type="button"
                    onClick={() => onViewOnMap(place)}
                    className={`inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-field ${meta.bg} ${meta.text}`}
                    aria-label={t('place.row.open', { name: place.name })}
                  >
                    <Icon size={18} weight="duotone" aria-hidden="true" />
                  </button>

                  <div className="min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => onViewOnMap(place)}
                      className="block w-full truncate text-left text-label font-semibold text-ink transition-colors hover:text-accent-text"
                      title={place.name}
                    >
                      {place.name}
                    </button>
                    <div className="mt-0.5 flex flex-wrap items-center gap-2 text-xs text-ink-2">
                      <span className="truncate">{priceText || t(meta.labelKey)}</span>
                      {nCount > 0 && (
                        <button
                          type="button"
                          onClick={() => onViewOnMap(place)}
                          className="inline-flex items-center gap-0.5 text-ink-2 hover:text-ink tabular-nums"
                        >
                          <ChatCircleText size={11} aria-hidden="true" />
                          <span>{nCount}</span>
                        </button>
                      )}
                    </div>
                  </div>

                  {/* Subtle utility icons on top-right */}
                  <div className="flex shrink-0 items-center gap-0.5">
                    {otherActivities.length > 0 && (
                      <button
                        type="button"
                        title={t('workspace.activities.moveToOtherActivity')}
                        aria-label={t('workspace.activities.moveToOtherActivity')}
                        onClick={() =>
                          setMoveMenuPlaceId((cur) => (cur === place.id ? null : place.id))
                        }
                        data-testid="activity-move-place"
                        className="inline-flex h-7 w-7 items-center justify-center rounded-field text-ink-2 transition-colors hover:bg-surface hover:text-ink"
                      >
                        <ArrowRight size={14} aria-hidden="true" />
                      </button>
                    )}
                    {onDeletePlace && (isHost || place.submitted_by_id === currentMemberId) && (
                      <button
                        type="button"
                        title={t('place.deletePlace')}
                        aria-label={t('place.deletePlace')}
                        onClick={() => onDeletePlace(place.id)}
                        className="inline-flex h-8 items-center gap-1 rounded-field border border-danger/30 bg-danger-soft/65 px-2 text-xs font-semibold text-danger transition-all hover:border-danger hover:bg-danger hover:text-white active:scale-95"
                      >
                        <Trash size={14} weight="bold" aria-hidden="true" />
                        <span>{t('workspace.activities.deleteShort')}</span>
                      </button>
                    )}
                  </div>
                </div>

                {/* Row 2: Clean aligned action bar (Vote · Discuss · Lock) */}
                <div className="flex items-center gap-1.5 pt-0.5">
                  <VoteButtons
                    variant="heart"
                    showDislike
                    roomId={roomId}
                    placeId={place.id}
                    upvotes={place.upvotes ?? 0}
                    downvotes={place.downvotes ?? 0}
                    score={place.score ?? 0}
                    currentUserVote={place.current_user_vote ?? 0}
                  />

                  <button
                    type="button"
                    onClick={() => openVenueDiscussion(place.id)}
                    aria-label={t('workspace.discussion.ctaAria', { name: place.name })}
                    aria-pressed={isDiscussActive}
                    data-testid={`venue-discuss-btn-${place.id}`}
                    data-active={isDiscussActive ? 'true' : 'false'}
                    className={`flex h-8 min-w-0 flex-1 items-center justify-center gap-1.5 rounded-field px-2.5 text-xs font-semibold transition-colors ${
                      isDiscussActive
                        ? 'bg-accent text-ink'
                        : 'border border-line bg-surface text-ink-2 hover:border-ink-3/60 hover:text-ink'
                    }`}
                  >
                    <ChatCircleText
                      size={14}
                      weight={isDiscussActive ? 'fill' : 'regular'}
                      aria-hidden="true"
                      className="shrink-0"
                    />
                    <span className="truncate">
                      {unreadCount > 0
                        ? t('workspace.discussion.ctaWithCount', { count: unreadCount })
                        : t('workspace.discussion.cta')}
                    </span>
                  </button>

                  {isHost && (
                    <button
                      type="button"
                      title={t('workspace.activities.lockPlace')}
                      aria-label={t('workspace.activities.lockPlace')}
                      onClick={() => onLockPlace(activity.id, place.id)}
                      data-testid="activity-lock-place"
                      className="inline-flex h-9 shrink-0 items-center gap-1.5 rounded-field border border-success/45 bg-success-soft px-3 text-xs font-bold text-success shadow-xs transition-all hover:border-success hover:bg-success hover:text-white active:scale-95"
                    >
                      <Check size={14} weight="bold" aria-hidden="true" />
                      <span>{t('workspace.activities.lockShort')}</span>
                    </button>
                  )}
                </div>

                {moveMenuPlaceId === place.id && otherActivities.length > 0 && (
                  <div className="mt-2 flex flex-wrap gap-1.5 border-t border-line/60 pt-2">
                    {otherActivities.map((target) => (
                      <button
                        key={target.id}
                        type="button"
                        onClick={() => {
                          assignPlace(place.id, target.id);
                          setMoveMenuPlaceId(null);
                        }}
                        className="rounded-full border border-line bg-surface px-2.5 py-0.5 text-xs font-medium text-ink transition-colors hover:border-accent-text hover:bg-accent-soft hover:text-accent-text"
                      >
                        →{' '}
                        {target.customTitle?.trim() ||
                          (target.presetKey
                            ? t(`workspace.activities.presets.${target.presetKey}`)
                            : t('workspace.activities.presets.hangout'))}
                      </button>
                    ))}
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}

      {!lockedPlace && assignedPlaces.length > 0 && onAddPlaceForActivity && (
        <button
          type="button"
          onClick={() => onAddPlaceForActivity(activity.id)}
          data-testid="activity-add-place-btn"
          className="inline-flex w-full items-center justify-center gap-1 rounded-field border border-dashed border-line py-1.5 text-caption font-medium text-ink-2 transition-colors hover:border-ink-3/60 hover:text-ink"
        >
          <Plus size={13} weight="bold" aria-hidden="true" />
          <span>{t('workspace.activities.addPlaceToActivity')}</span>
        </button>
      )}
    </article>
  );
};
