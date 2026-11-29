import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useActivityStore } from '../../store/useActivityStore';
import { useRoomStore } from '../../store/useRoomStore';
import { CharacterAvatar } from '../ui/CharacterAvatar';
import { ChatCircleText, PaperPlaneTilt, Trash } from '../ui/Icon';
import { toast } from '../ui/toastStore';

export interface PlaceNotesSectionProps {
  placeId: string;
}

function formatNoteTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

export const PlaceNotesSection: React.FC<PlaceNotesSectionProps> = ({ placeId }) => {
  const { t } = useTranslation();
  const allNotes = useActivityStore((s) => s.notes);
  const addNote = useActivityStore((s) => s.addNote);
  const deleteNote = useActivityStore((s) => s.deleteNote);
  const currentMember = useRoomStore((s) => s.currentMember);

  const notes = useMemo(() => allNotes.filter((n) => n.placeId === placeId), [allNotes, placeId]);
  const [draft, setDraft] = useState('');

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    const clean = draft.trim();
    if (!clean) return;
    if (clean.length > 400) {
      toast.error(t('workspace.notes.tooLong'));
      return;
    }
    addNote({
      placeId,
      memberId: currentMember?.id ?? 'local-user',
      nickname: currentMember?.nickname ?? t('member.you'),
      avatarUrl: currentMember?.avatar_url,
      content: clean,
    });
    setDraft('');
  };

  return (
    <section
      className="my-3 rounded-card border border-line bg-surface-2 p-3.5 space-y-2.5"
      data-testid="place-notes-section"
    >
      <div className="flex items-center justify-between gap-2">
        <span className="flex items-center gap-1.5 text-label font-semibold text-ink">
          <ChatCircleText size={16} className="text-ink-2" aria-hidden="true" />
          <span>{t('workspace.notes.title')}</span>
        </span>
        <span className="text-caption font-medium text-ink-3 tabular-nums">
          {notes.length > 0 ? t('workspace.notes.count', { count: notes.length }) : ''}
        </span>
      </div>

      {notes.length === 0 ? (
        <p className="text-caption text-ink-3">{t('workspace.notes.empty')}</p>
      ) : (
        <ul className="space-y-2 max-h-48 overflow-y-auto pr-1">
          {notes.map((n) => {
            const isOwn = currentMember ? n.memberId === currentMember.id : n.memberId === 'local-user';
            return (
              <li
                key={n.id}
                className="flex items-start gap-2 rounded-field border border-line bg-surface px-2.5 py-2"
              >
                <CharacterAvatar
                  avatarUrl={n.avatarUrl}
                  fallbackSeed={n.memberId}
                  name={n.nickname}
                  size={24}
                  className="mt-0.5 shrink-0"
                />
                <div className="min-w-0 flex-1">
                  <div className="flex items-baseline justify-between gap-2">
                    <span className="truncate text-caption font-semibold text-ink">{n.nickname}</span>
                    <span className="shrink-0 text-[11px] text-ink-3 tabular-nums">
                      {formatNoteTime(n.createdAt)}
                    </span>
                  </div>
                  <p className="mt-0.5 break-words text-label text-ink-2">{n.content}</p>
                </div>
                {isOwn && (
                  <button
                    type="button"
                    aria-label={t('workspace.notes.delete')}
                    onClick={() => deleteNote(n.id)}
                    className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-field text-ink-3 hover:bg-danger-soft hover:text-danger"
                  >
                    <Trash size={14} aria-hidden="true" />
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      )}

      <form onSubmit={submit} className="flex items-center gap-2 pt-1">
        <input
          type="text"
          value={draft}
          onChange={(e) => setDraft(e.target.value)}
          maxLength={400}
          placeholder={t('workspace.notes.placeholder')}
          data-testid="place-note-input"
          className="h-9 min-w-0 flex-1 rounded-field border border-line bg-surface px-3 text-label text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none"
        />
        <button
          type="submit"
          disabled={!draft.trim()}
          aria-label={t('workspace.notes.send')}
          data-testid="place-note-send"
          className="inline-flex h-9 shrink-0 items-center gap-1 rounded-field bg-accent px-3 text-label font-semibold text-ink transition-colors hover:bg-accent-hover disabled:opacity-40"
        >
          <PaperPlaneTilt size={15} aria-hidden="true" />
          <span>{t('workspace.notes.send')}</span>
        </button>
      </form>
    </section>
  );
};
