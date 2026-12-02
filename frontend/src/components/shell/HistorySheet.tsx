import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useHistoryStore } from '../../store/useHistoryStore';
import type { HistoryActionType, HistoryEntry } from '../../services/api/historyApi';
import { Avatar, Chip, ClockCounterClockwise, EmptyState, IconButton, Sheet } from '../ui';

type FilterType = 'all' | HistoryActionType;

function formatHistoryTimestamp(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const hh = String(d.getHours()).padStart(2, '0');
  const mm = String(d.getMinutes()).padStart(2, '0');
  const dd = String(d.getDate()).padStart(2, '0');
  const mo = String(d.getMonth() + 1).padStart(2, '0');
  return `${hh}:${mm} · ${dd}/${mo}`;
}

const ACTION_BADGE_STYLE: Record<HistoryActionType, string> = {
  place_deleted: 'bg-danger-soft text-danger border-danger/25',
  activity_reordered: 'bg-accent-soft text-accent-text border-accent/25',
  schedule_changed: 'bg-surface-2 text-ink-2 border-line',
};

export interface HistoryButtonProps {
  roomId: string;
}

export const HistoryButton: React.FC<HistoryButtonProps> = ({ roomId }) => {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [filter, setFilter] = useState<FilterType>('all');
  const entries = useHistoryStore((s) => s.entries);
  const fetchHistory = useHistoryStore((s) => s.fetchHistory);

  const handleOpen = () => {
    setOpen(true);
    void fetchHistory(roomId);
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
        {entries.length > 0 && (
          <span
            aria-hidden="true"
            className="pointer-events-none absolute -top-0.5 -right-0.5 min-w-[16px] h-4 px-1 rounded-full bg-accent text-white text-[10px] font-bold leading-4 text-center tabular-nums"
          >
            {entries.length > 99 ? '99+' : entries.length}
          </span>
        )}
      </div>

      <Sheet
        isOpen={open}
        onClose={() => setOpen(false)}
        title={t('history.title')}
        description={t('history.subtitle')}
      >
        <div className="space-y-3 pb-2" data-testid="room-history-sheet">
          <div className="flex flex-wrap gap-1.5">
            {(['all', 'place_deleted', 'activity_reordered', 'schedule_changed'] as const).map(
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
            <ul className="divide-y divide-line">
              {filtered.map((entry) => {
                const badgeClass =
                  ACTION_BADGE_STYLE[entry.action_type] ?? ACTION_BADGE_STYLE.schedule_changed;
                return (
                  <li key={entry.id} className="py-3 flex items-start gap-3">
                    <Avatar
                      name={entry.actor_nickname}
                      avatarUrl={entry.actor_avatar_url ?? undefined}
                      seed={entry.member_id ?? entry.actor_nickname}
                      size="sm"
                      showTitle={false}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1 space-y-1">
                      <div className="flex flex-wrap items-center justify-between gap-2">
                        <span className="text-label font-semibold text-ink truncate">
                          {entry.actor_nickname}
                        </span>
                        <span className="text-caption text-ink-3 tabular-nums shrink-0">
                          {formatHistoryTimestamp(entry.created_at)}
                        </span>
                      </div>
                      <p className="text-body text-ink-2 break-words">{entry.summary}</p>
                      <span
                        className={`inline-block rounded-full border px-2 py-0.5 text-[11px] font-medium ${badgeClass}`}
                      >
                        {t(`history.filters.${entry.action_type}`)}
                      </span>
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
