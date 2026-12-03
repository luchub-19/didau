import React, { useEffect, useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  canRevertHistoryEntry,
  formatHistoryTimeLabel,
  useHistoryStore,
} from '../../store/useHistoryStore';
import { useRoomStore } from '../../store/useRoomStore';
import { usePlaceStore } from '../../store/usePlaceStore';
import { useScheduleStore } from '../../store/useScheduleStore';
import { useConflictStore } from '../../store/useConflictStore';
import { useAlgoStore } from '../../store/useAlgoStore';
import { useActivityStore } from '../../store/useActivityStore';
import type { HistoryActionType, HistoryEntry } from '../../services/api/historyApi';
import {
  Avatar,
  Chip,
  CircleNotch,
  ClockCounterClockwise,
  EmptyState,
  IconButton,
  Sheet,
  toast,
} from '../ui';

type FilterType = 'all' | HistoryActionType;

const ACTION_BADGE_STYLE: Record<HistoryActionType, string> = {
  place_deleted: 'bg-danger-soft text-danger border-danger/25',
  activity_reordered: 'bg-accent-soft text-accent-text border-accent/25',
  schedule_changed: 'bg-surface-2 text-ink-2 border-line',
  reverted: 'bg-info-soft text-info border-info/30',
};

export interface HistoryButtonProps {
  roomId: string;
}

export const HistoryButton: React.FC<HistoryButtonProps> = ({ roomId }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterType>('all');
  const entries = useHistoryStore((s) => s.entries);
  const unreadCount = useHistoryStore((s) => s.unreadCount);
  const revertingId = useHistoryStore((s) => s.revertingId);
  const fetchHistory = useHistoryStore((s) => s.fetchHistory);
  const markAllRead = useHistoryStore((s) => s.markAllRead);
  const revertAction = useHistoryStore((s) => s.revertAction);

  useEffect(() => {
    if (open && unreadCount > 0) {
      markAllRead(roomId);
    }
  }, [open, unreadCount, roomId, markAllRead]);

  const handleOpen = () => {
    setOpen(true);
    markAllRead(roomId);
    void fetchHistory(roomId);
  };

  const handleRevert = async (entry: HistoryEntry) => {
    if (revertingId) return;
    const me = useRoomStore.getState().currentMember;
    const currentActivities = useActivityStore.getState().activities;

    try {
      const result = await revertAction(roomId, entry, {
        actorNickname: me?.nickname ?? t('place.defaultMember'),
        actorAvatarUrl: me?.avatar_url,
        memberId: me?.id,
        currentActivities,
        onRestoreActivities: (acts) => useActivityStore.getState().restoreActivities(acts),
      });

      const refreshTasks: Promise<unknown>[] = [];
      if (result.placeRestored || result.placeRemovedId) {
        refreshTasks.push(usePlaceStore.getState().fetchPlaces(roomId));
      }
      if (result.scheduleRestored || result.placeRestored || result.placeRemovedId) {
        refreshTasks.push(
          useScheduleStore.getState().fetchSchedule(roomId),
          useConflictStore.getState().evaluateConflicts(roomId),
          useAlgoStore.getState().fetchFeasibility(roomId),
        );
      }
      if (refreshTasks.length > 0) {
        await Promise.allSettled(refreshTasks);
      }

      toast.success(
        t('history.revertSuccess', {
          action: entry.summary,
          time: formatHistoryTimeLabel(entry.created_at),
        }),
      );
    } catch {
      toast.error(t('history.revertError'));
    }
  };

  const filtered = useMemo<HistoryEntry[]>(() => {
    if (filter === 'all') return entries;
    return entries.filter((e) => e.action_type === filter);
  }, [entries, filter]);

  return (
    <>
      <div className="relative inline-flex">
        <IconButton
          icon={<ClockCounterClockwise size={20} />}
          aria-label={t('history.buttonLabel')}
          title={t('history.buttonLabel')}
          onClick={handleOpen}
          data-testid="room-history-btn"
        />
        {unreadCount > 0 && (
          <span
            aria-hidden="true"
            data-testid="room-history-unread"
            className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-accent text-ink text-[10px] font-bold leading-4 text-center tabular-nums"
          >
            {unreadCount > 99 ? '99+' : unreadCount}
          </span>
        )}
      </div>

      <Sheet
        isOpen={open}
        onClose={() => setOpen(false)}
        centered
        title={t('history.title')}
        description={t('history.subtitle')}
      >
        <div className="space-y-3 pb-2" data-testid="room-history-sheet">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'place_deleted', 'activity_reordered', 'schedule_changed', 'reverted'] as const).map(
              (key) => (
                <Chip
                  key={key}
                  selected={filter === key}
                  onClick={() => setFilter(key)}
                >
                  {t(`history.filters.${key}`)}
                </Chip>
              ),
            )}
          </div>

          {filtered.length === 0 ? (
            <EmptyState
              icon={<ClockCounterClockwise size={28} className="text-ink-3" />}
              title={t('history.empty')}
              description={t('history.subtitle')}
            />
          ) : (
            <ul className="space-y-2">
              {filtered.map((entry) => {
                const badgeClass =
                  ACTION_BADGE_STYLE[entry.action_type] ?? ACTION_BADGE_STYLE.schedule_changed;
                const revertible = canRevertHistoryEntry(entry);
                const isReverting = revertingId === entry.id;
                return (
                  <li
                    key={entry.id}
                    data-testid="history-entry-item"
                    className="rounded-card border border-line/70 bg-surface-2/40 p-3 flex items-start gap-3"
                  >
                    <Avatar
                      name={entry.actor_nickname}
                      avatarUrl={entry.actor_avatar_url ?? undefined}
                      seed={entry.member_id ?? entry.actor_nickname}
                      size="sm"
                      showTitle={false}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1.5">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-label font-semibold text-ink truncate">
                          {entry.actor_nickname}
                        </span>
                        <span className="text-caption text-ink-3 tabular-nums shrink-0">
                          {formatHistoryTimeLabel(entry.created_at)}
                        </span>
                      </div>
                      <p className="text-body text-ink-2 break-words">{entry.summary}</p>
                      <div className="flex flex-wrap items-center justify-between gap-2 pt-0.5">
                        <span
                          className={`inline-block rounded-full border px-2 py-0.5 text-xs font-medium ${badgeClass}`}
                        >
                          {t(`history.filters.${entry.action_type}`)}
                        </span>
                        {revertible && (
                          <button
                            type="button"
                            disabled={Boolean(revertingId)}
                            onClick={() => void handleRevert(entry)}
                            title={t('history.revertTitle')}
                            data-testid={`history-revert-btn-${entry.id}`}
                            className="inline-flex items-center gap-1.5 rounded-full border border-accent/35 bg-accent-soft px-2.5 py-1 text-xs font-semibold text-accent-text pressable hover:bg-accent/20 hover:border-accent/60 disabled:opacity-50 disabled:pointer-events-none"
                          >
                            {isReverting ? (
                              <CircleNotch size={13} className="animate-spin shrink-0" aria-hidden="true" />
                            ) : (
                              <ClockCounterClockwise size={13} weight="bold" className="shrink-0" aria-hidden="true" />
                            )}
                            <span>{isReverting ? t('history.reverting') : t('history.revert')}</span>
                          </button>
                        )}
                      </div>
                    </div>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      </Sheet>
    </>
  );
};
