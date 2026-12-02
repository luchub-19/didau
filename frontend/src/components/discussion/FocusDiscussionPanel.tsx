import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChatMessage, ChatSendPayload, ChatTag, Member, Place } from '../../types';
import {
  buildVenueKeywordMap,
  detectContextMismatch,
  emptyMismatchResult,
  type ContextMismatchResult,
} from '../../room/contextDetector';
import { useDiscussionStore } from '../../store/useDiscussionStore';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { CharacterAvatar } from '../ui/CharacterAvatar';
import {
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretDown,
  ChatCircleText,
  Check,
  Clock,
  CurrencyCircleDollar,
  FilmSlate,
  ForkKnife,
  Moped,
  PaperPlaneTilt,
  PencilSimple,
  PushPin,
  WarningCircle,
  X,
} from '../ui/Icon';

const MAX_MSG_CHARS = 4000;
const MAX_NOTE_CHARS = 400;
const MISMATCH_DEBOUNCE_MS = 300;
const NEAR_BOTTOM_PX = 80;

const TAG_ORDER: readonly ChatTag[] = [
  'food_drink',
  'parking',
  'price_promo',
  'booking_time',
  'warning',
];

const TAG_STYLES: Record<
  ChatTag,
  { Icon: typeof ForkKnife; badgeClass: string; chipActiveClass: string }
> = {
  food_drink: {
    Icon: ForkKnife,
    badgeClass: 'bg-cat-food-soft text-cat-food border-cat-food/25',
    chipActiveClass: 'border-cat-food bg-cat-food-soft text-cat-food font-semibold',
  },
  parking: {
    Icon: Moped,
    badgeClass: 'bg-info-soft text-info border-info/25',
    chipActiveClass: 'border-info bg-info-soft text-info font-semibold',
  },
  price_promo: {
    Icon: CurrencyCircleDollar,
    badgeClass: 'bg-success-soft text-success border-success/25',
    chipActiveClass: 'border-success bg-success-soft text-success font-semibold',
  },
  booking_time: {
    Icon: Clock,
    badgeClass: 'bg-cat-entertainment-soft text-cat-entertainment border-cat-entertainment/25',
    chipActiveClass: 'border-cat-entertainment bg-cat-entertainment-soft text-cat-entertainment font-semibold',
  },
  warning: {
    Icon: WarningCircle,
    badgeClass: 'bg-danger-soft text-danger border-danger/25',
    chipActiveClass: 'border-danger bg-danger-soft text-danger font-semibold',
  },
};

function unicodeLength(str: string): number {
  return Array.from(str).length;
}

function sliceUnicode(str: string, max: number): string {
  const chars = Array.from(str);
  return chars.length <= max ? str : chars.slice(0, max).join('');
}

function formatMessageTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
}

function isCinemaVenue(place: Place): boolean {
  if (place.category === 'ENTERTAINMENT') return true;
  const lower = place.name.toLowerCase();
  return lower.includes('cinema') || lower.includes('cgv') || lower.includes('lotte') || lower.includes('bhd');
}

export interface FocusDiscussionPanelProps {
  roomId: string;
  places: readonly Place[];
  members: readonly Member[];
  currentMemberId?: string;
  isConnected: boolean;
  isModal?: boolean;
  zoomTriggerRef?: React.RefObject<HTMLButtonElement>;
  onSendMessage: (payload: ChatSendPayload) => boolean;
  onRetryHistory?: () => void;
}

export const FocusDiscussionPanel: React.FC<FocusDiscussionPanelProps> = ({
  roomId,
  places,
  members,
  currentMemberId,
  isConnected,
  isModal = false,
  zoomTriggerRef,
  onSendMessage,
  onRetryHistory,
}) => {
  const { t } = useTranslation();

  const activeChatVenueId = useDiscussionStore((s) => s.activeChatVenueId);
  const messagesByVenue = useDiscussionStore((s) => s.messagesByVenue);
  const notesByVenue = useDiscussionStore((s) => s.notesByVenue);
  const draftByVenue = useDiscussionStore((s) => s.draftByVenue);
  const selectedTagByVenue = useDiscussionStore((s) => s.selectedTagByVenue);
  const isHistoryLoading = useDiscussionStore((s) => s.isHistoryLoading);
  const historyError = useDiscussionStore((s) => s.historyError);
  const sendCooldownUntil = useDiscussionStore((s) => s.sendCooldownUntil);
  const lastSendError = useDiscussionStore((s) => s.lastSendError);
  const isSavingNoteByVenue = useDiscussionStore((s) => s.isSavingNoteByVenue);

  const openVenue = useDiscussionStore((s) => s.openVenue);
  const closePanel = useDiscussionStore((s) => s.closePanel);
  const setZoomed = useDiscussionStore((s) => s.setZoomed);
  const setDraft = useDiscussionStore((s) => s.setDraft);
  const setSelectedTag = useDiscussionStore((s) => s.setSelectedTag);
  const markSendStarted = useDiscussionStore((s) => s.markSendStarted);
  const saveVenueNote = useDiscussionStore((s) => s.saveVenueNote);

  const activeVenue = useMemo(
    () => places.find((p) => p.id === activeChatVenueId) ?? null,
    [places, activeChatVenueId],
  );

  // Build Keyword Map 1 lan khi danh sach quan thay doi (Spec 3.5)
  const roomKeywordMap = useMemo(
    () =>
      buildVenueKeywordMap(
        places.map((p) => ({
          id: p.id,
          name: p.name,
          category: p.category,
        })),
      ),
    [places],
  );

  const memberMap = useMemo(() => {
    const map = new Map<string, Member>();
    for (const m of members) map.set(m.id, m);
    return map;
  }, [members]);

  // Switch venue dropdown
  const [switchOpen, setSwitchOpen] = useState(false);
  const switchRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (!switchOpen) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (switchRef.current && !switchRef.current.contains(e.target as Node)) {
        setSwitchOpen(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [switchOpen]);

  // Pinned Note editing state
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  const activeNote = activeVenue ? notesByVenue[activeVenue.id] : undefined;
  const isSavingNote = activeVenue ? Boolean(isSavingNoteByVenue[activeVenue.id]) : false;

  useEffect(() => {
    setIsEditingNote(false);
    setNoteError(null);
    setSwitchOpen(false);
  }, [activeChatVenueId]);

  const startEditingNote = () => {
    setNoteDraft(activeNote?.content ?? '');
    setNoteError(null);
    setIsEditingNote(true);
  };

  const handleSaveNote = async () => {
    if (!activeVenue) return;
    const clean = sliceUnicode(noteDraft, MAX_NOTE_CHARS);
    const ok = await saveVenueNote(roomId, activeVenue.id, clean);
    if (ok) {
      setIsEditingNote(false);
      setNoteError(null);
    } else {
      setNoteError(t('workspace.discussion.pinnedNoteSaveError'));
    }
  };

  const handleClearNote = async () => {
    if (!activeVenue) return;
    const ok = await saveVenueNote(roomId, activeVenue.id, '');
    if (ok) {
      setIsEditingNote(false);
      setNoteError(null);
    } else {
      setNoteError(t('workspace.discussion.pinnedNoteSaveError'));
    }
  };

  // Cooldown ticker
  const [nowTick, setNowTick] = useState(() => Date.now());
  useEffect(() => {
    if (!sendCooldownUntil) return;
    const remaining = sendCooldownUntil - Date.now();
    if (remaining <= 0) return;
    setNowTick(Date.now());
    const interval = window.setInterval(() => {
      const now = Date.now();
      setNowTick(now);
      if (now >= sendCooldownUntil) {
        window.clearInterval(interval);
      }
    }, 150);
    return () => window.clearInterval(interval);
  }, [sendCooldownUntil]);

  const cooldownRemainingMs = sendCooldownUntil ? Math.max(0, sendCooldownUntil - nowTick) : 0;

  // Draft & Tag for active venue
  const draft = activeVenue ? (draftByVenue[activeVenue.id] ?? '') : '';
  const selectedTag = activeVenue ? (selectedTagByVenue[activeVenue.id] ?? null) : null;
  const draftLen = unicodeLength(draft);

  // Context Mismatch Detector with 300ms debounce & stale-venue guard (Spec 3.8)
  const [mismatchResult, setMismatchResult] = useState<ContextMismatchResult>(emptyMismatchResult);
  const activeVenueIdRef = useRef<string | null>(activeChatVenueId);
  activeVenueIdRef.current = activeChatVenueId;

  useEffect(() => {
    setMismatchResult(emptyMismatchResult());
    if (!activeChatVenueId || !draft.trim()) return;
    const targetVenueId = activeChatVenueId;
    const timer = window.setTimeout(() => {
      if (activeVenueIdRef.current !== targetVenueId) return;
      const result = detectContextMismatch(draft, targetVenueId, roomKeywordMap);
      setMismatchResult(result);
    }, MISMATCH_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, activeChatVenueId, roomKeywordMap]);

  // Smart scroll & per-venue scroll position preservation (Spec 2.3 & 2.9)
  const feedRef = useRef<HTMLDivElement | null>(null);
  const scrollPosByVenueRef = useRef<Record<string, number>>({});
  const initializedVenueRef = useRef<Set<string>>(new Set());
  const [showNewMsgJump, setShowNewMsgJump] = useState(false);

  const messages: ChatMessage[] = useMemo(
    () => (activeVenue ? (messagesByVenue[activeVenue.id] ?? []) : []),
    [activeVenue, messagesByVenue],
  );
  const prevMsgCountRef = useRef<number>(messages.length);

  // Restore scroll position or scroll to bottom on first open of venue
  useEffect(() => {
    if (!activeVenue || !feedRef.current) return;
    const el = feedRef.current;
    setShowNewMsgJump(false);
    if (initializedVenueRef.current.has(activeVenue.id) && scrollPosByVenueRef.current[activeVenue.id] !== undefined) {
      el.scrollTop = scrollPosByVenueRef.current[activeVenue.id];
    } else {
      el.scrollTop = el.scrollHeight;
      initializedVenueRef.current.add(activeVenue.id);
    }
    prevMsgCountRef.current = messages.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVenue?.id]);

  // Smart auto-scroll when new messages arrive
  useEffect(() => {
    if (!activeVenue || !feedRef.current) return;
    const el = feedRef.current;
    if (messages.length > prevMsgCountRef.current) {
      const lastMsg = messages[messages.length - 1];
      const isOwn = Boolean(currentMemberId && lastMsg?.senderId === currentMemberId);
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (isOwn || distanceFromBottom <= NEAR_BOTTOM_PX) {
        el.scrollTop = el.scrollHeight;
        setShowNewMsgJump(false);
      } else {
        setShowNewMsgJump(true);
      }
    }
    prevMsgCountRef.current = messages.length;
  }, [messages, activeVenue, currentMemberId]);

  const handleFeedScroll = () => {
    if (!activeVenue || !feedRef.current) return;
    const el = feedRef.current;
    scrollPosByVenueRef.current[activeVenue.id] = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom <= NEAR_BOTTOM_PX && showNewMsgJump) {
      setShowNewMsgJump(false);
    }
  };

  if (!activeVenue) return null;

  const cinemaMode = isCinemaVenue(activeVenue);

  const getTagLabel = (tag: ChatTag): string => {
    if (tag === 'food_drink' && cinemaMode) return t('workspace.discussion.tags.food_drink_cinema');
    if (tag === 'booking_time' && cinemaMode) return t('workspace.discussion.tags.booking_time_cinema');
    return t(`workspace.discussion.tags.${tag}`);
  };

  const renderTagIcon = (tag: ChatTag) => {
    const TagIcon = tag === 'food_drink' && cinemaMode ? FilmSlate : TAG_STYLES[tag].Icon;
    return <TagIcon size={12} className="shrink-0" aria-hidden />;
  };

  const canSend =
    Boolean(activeVenue) &&
    draft.trim().length > 0 &&
    draftLen <= MAX_MSG_CHARS &&
    cooldownRemainingMs <= 0;

  const handleSubmitMessage = () => {
    if (!canSend || !activeVenue) return;
    const trimmed = draft.trim();
    if (!trimmed) return;
    const clientMessageId = `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
    markSendStarted(activeVenue.id, clientMessageId, draft, selectedTag);
    const sent = onSendMessage({
      targetId: activeVenue.id,
      clientMessageId,
      tag: selectedTag,
      content: trimmed,
    });
    if (!sent) {
      useDiscussionStore.getState().handleChatError({
        code: 'INTERNAL_ERROR',
        message: t('workspace.discussion.errorFeed'),
        clientMessageId,
      });
    }
  };

  const handleRetryHistory = () => {
    if (onRetryHistory) {
      onRetryHistory();
    } else {
      void useDiscussionStore.getState().initRoomHistory(roomId, currentMemberId ?? null, true);
    }
  };

  const handleDraftChange = (value: string) => {
    const clamped = sliceUnicode(value, MAX_MSG_CHARS);
    setDraft(activeVenue.id, clamped);
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLTextAreaElement>) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSubmitMessage();
    }
  };

  // Build subtitle parts dynamically without ever showing "undefined"
  const subtitleParts: string[] = [];
  const catMeta = CATEGORY_METADATA[activeVenue.category] ?? CATEGORY_METADATA.OTHER;
  subtitleParts.push(t(catMeta.labelKey));
  if (activeVenue.estimated_cost && activeVenue.estimated_cost > 0) {
    subtitleParts.push(`~${Math.round(activeVenue.estimated_cost / 1000)}k`);
  }
  const voteCount = Math.max(0, activeVenue.upvotes ?? 0);
  subtitleParts.push(t('workspace.discussion.votesCount', { count: voteCount }));
  subtitleParts.push(
    activeVenue.status === 'ACCEPTED'
      ? t('workspace.discussion.statusLocked')
      : t('workspace.discussion.statusSelected'),
  );

  const noteAuthorName = activeNote?.updatedBy
    ? (memberMap.get(activeNote.updatedBy)?.nickname ?? null)
    : null;

  const matchedVenues = mismatchResult.matchedOtherVenues;
  const visibleMultiNames = matchedVenues.slice(0, 3).map((v) => v.name).join(', ');
  const extraMultiCount = Math.max(0, matchedVenues.length - 3);

  return (
    <div
      className="flex h-full min-h-0 flex-col bg-bg text-ink"
      aria-label={t('workspace.discussion.panelAria', { name: activeVenue.name })}
      data-testid={isModal ? 'focus-discussion-modal-content' : 'focus-discussion-panel'}
    >
      {/* Header neo ngu canh — 2 dong gon gang, giu du chieu rong cho ten quan */}
      <header className="shrink-0 border-b border-line bg-surface px-3.5 py-2.5 space-y-1.5">
        <div className="flex items-center justify-between gap-2">
          <div className="flex min-w-0 flex-1 items-center gap-1.5">
            <ChatCircleText size={16} className="shrink-0 text-accent-text" aria-hidden="true" />
            <h2
              className="truncate text-label font-semibold text-ink"
              title={activeVenue.name}
              data-testid="focus-panel-title"
            >
              {activeVenue.name}
            </h2>
            {isConnected && (
              <span className="h-2 w-2 shrink-0 rounded-full bg-success" aria-hidden="true" />
            )}
          </div>

          <div className="flex shrink-0 items-center gap-1">
            {isModal ? (
              <button
                type="button"
                onClick={() => setZoomed(false)}
                data-testid="focus-exit-zoom-btn"
                aria-label={t('workspace.discussion.exitZoom')}
                title={t('workspace.discussion.exitZoom')}
                className="inline-flex h-7 items-center gap-1 rounded-field border border-line bg-surface-2 px-2 text-xs font-medium text-ink transition-colors hover:bg-line/70"
              >
                <ArrowsInSimple size={13} aria-hidden="true" />
                <span>{t('workspace.discussion.exitZoom')}</span>
              </button>
            ) : (
              <>
                <button
                  ref={zoomTriggerRef}
                  type="button"
                  onClick={() => setZoomed(true)}
                  data-testid="focus-zoom-btn"
                  aria-label={t('workspace.discussion.zoomFull')}
                  title={t('workspace.discussion.zoomFull')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-field border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-line/70 hover:text-ink"
                >
                  <ArrowsOutSimple size={14} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={closePanel}
                  data-testid="focus-close-btn"
                  aria-label={t('workspace.discussion.close')}
                  title={t('workspace.discussion.close')}
                  className="inline-flex h-7 w-7 items-center justify-center rounded-field border border-line bg-surface-2 text-ink-2 transition-colors hover:bg-line/70 hover:text-ink"
                >
                  <X size={14} aria-hidden="true" />
                </button>
              </>
            )}
          </div>
        </div>

        {/* Row 2: Subtitle on left + Switch venue on right */}
        <div className="flex items-center justify-between gap-2">
          <p className="min-w-0 flex-1 truncate text-xs text-ink-2" data-testid="focus-panel-subtitle">
            {subtitleParts.join(' · ')}
          </p>

          <div className="relative shrink-0" ref={switchRef}>
            <button
              type="button"
              onClick={() => setSwitchOpen((v) => !v)}
              aria-expanded={switchOpen}
              aria-label={t('workspace.discussion.switchVenueAria')}
              data-testid="focus-switch-venue-btn"
              className="inline-flex h-6 items-center gap-1 rounded-field border border-line bg-surface-2 px-2 text-xs font-medium text-ink transition-colors hover:border-ink-3/60 hover:bg-line/60"
            >
              <span>{t('workspace.discussion.switchVenue')}</span>
              <CaretDown size={11} aria-hidden="true" />
            </button>

            {switchOpen && (
              <div
                role="listbox"
                data-testid="focus-switch-venue-menu"
                className="absolute right-0 top-full z-30 mt-1 max-h-60 w-60 overflow-y-auto rounded-card border border-line bg-surface p-1 shadow-float"
              >
                {places.map((p) => {
                  const isCurrent = p.id === activeVenue.id;
                  return (
                    <button
                      key={p.id}
                      type="button"
                      role="option"
                      aria-selected={isCurrent}
                      onClick={() => {
                        openVenue(p.id);
                        setSwitchOpen(false);
                      }}
                      className={`flex w-full items-center justify-between gap-2 rounded-field px-2.5 py-1.5 text-left text-caption transition-colors ${
                        isCurrent
                          ? 'bg-accent-soft font-semibold text-accent-text'
                          : 'text-ink hover:bg-surface-2'
                      }`}
                    >
                      <span className="truncate">{p.name}</span>
                      {isCurrent && <Check size={13} className="shrink-0" aria-hidden="true" />}
                    </button>
                  );
                })}
              </div>
            )}
          </div>
        </div>
      </header>

      {/* Body with subtle 180ms transition keyed by venue */}
      <div
        key={activeVenue.id}
        className="flex min-h-0 flex-1 flex-col transition-opacity duration-200"
      >
        {/* Pinned Note (400 chars) */}
        <section
          className="shrink-0 border-b border-line px-3.5 py-2.5"
          data-testid="focus-pinned-note"
        >
          <div className="rounded-card border border-warning/30 bg-warning-soft p-2.5">
            <div className="flex items-center justify-between gap-2">
              <div className="flex items-center gap-1.5 text-xs font-semibold text-warning">
                <PushPin size={13} weight="fill" aria-hidden="true" />
                <span>{t('workspace.discussion.pinnedNoteTitle')}</span>
              </div>
              {!isEditingNote && (
                <div className="flex items-center gap-1">
                  <button
                    type="button"
                    onClick={startEditingNote}
                    aria-label={t('workspace.discussion.pinnedNoteEdit')}
                    data-testid="focus-note-edit-btn"
                    className="inline-flex h-6 w-6 items-center justify-center rounded-field text-warning transition-colors hover:bg-warning/15"
                  >
                    <PencilSimple size={13} aria-hidden="true" />
                  </button>
                  {activeNote?.content && (
                    <button
                      type="button"
                      onClick={handleClearNote}
                      disabled={isSavingNote}
                      aria-label={t('workspace.discussion.pinnedNoteClear')}
                      data-testid="focus-note-clear-btn"
                      className="inline-flex h-6 w-6 items-center justify-center rounded-field text-warning transition-colors hover:bg-warning/15 disabled:opacity-40"
                    >
                      <X size={13} aria-hidden="true" />
                    </button>
                  )}
                </div>
              )}
            </div>

            {isEditingNote ? (
              <div className="mt-2 space-y-2">
                <textarea
                  value={noteDraft}
                  onChange={(e) => setNoteDraft(sliceUnicode(e.target.value, MAX_NOTE_CHARS))}
                  rows={2}
                  placeholder={t('workspace.discussion.pinnedNotePlaceholder')}
                  data-testid="focus-note-textarea"
                  className="w-full resize-none rounded-field border border-warning/40 bg-surface px-2.5 py-1.5 text-caption text-ink placeholder:text-ink-3 focus:border-warning focus:outline-none"
                />
                {noteError && <p className="text-xs text-danger">{noteError}</p>}
                <div className="flex items-center justify-between gap-2">
                  <span className="text-xs text-ink-3 tabular-nums">
                    {unicodeLength(noteDraft)}/{MAX_NOTE_CHARS}
                  </span>
                  <div className="flex items-center gap-1.5">
                    <button
                      type="button"
                      onClick={() => setIsEditingNote(false)}
                      disabled={isSavingNote}
                      className="rounded-field border border-line bg-surface px-2.5 py-1 text-caption font-medium text-ink-2 transition-colors hover:text-ink"
                    >
                      {t('workspace.discussion.pinnedNoteCancel')}
                    </button>
                    <button
                      type="button"
                      onClick={handleSaveNote}
                      disabled={isSavingNote}
                      data-testid="focus-note-save-btn"
                      className="rounded-field bg-accent px-2.5 py-1 text-caption font-semibold text-ink transition-colors hover:bg-accent-hover disabled:opacity-50"
                    >
                      {isSavingNote
                        ? t('workspace.discussion.pinnedNoteSaving')
                        : t('workspace.discussion.pinnedNoteSave')}
                    </button>
                  </div>
                </div>
              </div>
            ) : (
              <button
                type="button"
                onClick={startEditingNote}
                className="mt-1.5 block w-full text-left"
                data-testid="focus-note-display"
              >
                {activeNote?.content ? (
                  <>
                    <p className="whitespace-pre-wrap break-words text-caption font-medium text-ink">
                      {activeNote.content}
                    </p>
                    {noteAuthorName && (
                      <p className="mt-0.5 text-xs text-ink-2">
                        {t('workspace.discussion.pinnedNoteBy', { name: noteAuthorName })}
                      </p>
                    )}
                  </>
                ) : (
                  <p className="text-caption text-ink-2 hover:text-ink">
                    {t('workspace.discussion.pinnedNoteEmpty')}
                  </p>
                )}
              </button>
            )}
          </div>

          {/* 5 Quick-tags */}
          <div className="mt-2.5 flex flex-wrap gap-1.5" data-testid="focus-quick-tags">
            {TAG_ORDER.map((tag) => {
              const active = selectedTag === tag;
              return (
                <button
                  key={tag}
                  type="button"
                  aria-pressed={active}
                  onClick={() => setSelectedTag(activeVenue.id, active ? null : tag)}
                  data-testid={`focus-tag-${tag}`}
                  className={`inline-flex items-center gap-1 rounded-full border px-2.5 py-1 text-xs font-medium transition-colors ${
                    active
                      ? TAG_STYLES[tag].chipActiveClass
                      : 'border-line bg-surface-2 text-ink-2 hover:border-ink-3/60 hover:text-ink'
                  }`}
                >
                  {renderTagIcon(tag)}
                  <span>{getTagLabel(tag)}</span>
                </button>
              );
            })}
          </div>
        </section>

        {/* Chat Feed */}
        <div className="relative flex min-h-0 flex-1 flex-col">
          <div
            ref={feedRef}
            onScroll={handleFeedScroll}
            data-testid="focus-chat-feed"
            className="min-h-0 flex-1 overflow-y-auto overscroll-contain px-3.5 py-3 space-y-3"
          >
            {isHistoryLoading && messages.length === 0 ? (
              <div className="space-y-3 py-4" data-testid="focus-feed-loading">
                <div className="h-12 w-3/4 animate-pulse rounded-card bg-surface-2" />
                <div className="h-12 w-2/3 animate-pulse rounded-card bg-surface-2" />
                <p className="text-center text-caption text-ink-3">
                  {t('workspace.discussion.loadingFeed')}
                </p>
              </div>
            ) : historyError && messages.length === 0 ? (
              <div
                className="flex flex-col items-center justify-center gap-2 py-8 text-center"
                data-testid="focus-feed-error"
              >
                <p className="text-caption text-danger">{t('workspace.discussion.errorFeed')}</p>
                <button
                  type="button"
                  onClick={handleRetryHistory}
                  className="rounded-field border border-line bg-surface px-3 py-1 text-caption font-semibold text-ink transition-colors hover:bg-surface-2"
                >
                  {t('workspace.discussion.retry')}
                </button>
              </div>
            ) : messages.length === 0 ? (
              <div
                className="flex h-full min-h-[140px] flex-col items-center justify-center px-4 text-center"
                data-testid="focus-feed-empty"
              >
                <ChatCircleText size={28} className="mb-2 text-ink-3" aria-hidden="true" />
                <p className="max-w-[260px] text-caption text-ink-3">
                  {t('workspace.discussion.emptyFeed')}
                </p>
              </div>
            ) : (
              messages.map((msg) => {
                const senderMember = memberMap.get(msg.senderId);
                return (
                  <div
                    key={msg.id}
                    className="flex items-start gap-2.5"
                    data-testid="focus-chat-message"
                  >
                    <CharacterAvatar
                      avatarUrl={senderMember?.avatar_url}
                      fallbackSeed={msg.senderId}
                      name={msg.senderName}
                      size={28}
                      className="mt-0.5 shrink-0"
                    />
                    <div className="min-w-0 flex-1">
                      <div className="flex items-baseline gap-2">
                        <span className="truncate text-caption font-semibold text-ink">
                          {msg.senderName}
                        </span>
                        <span className="shrink-0 text-xs text-ink-3 tabular-nums">
                          {formatMessageTime(msg.createdAt)}
                        </span>
                      </div>
                      <div className="mt-1 rounded-card border border-line/70 bg-surface-2 px-3 py-2">
                        {msg.tag && TAG_STYLES[msg.tag] && (
                          <span
                            className={`mb-1 inline-flex items-center gap-1 rounded-full border px-2 py-0.5 text-xs font-medium ${TAG_STYLES[msg.tag].badgeClass}`}
                          >
                            {renderTagIcon(msg.tag)}
                            <span>{getTagLabel(msg.tag)}</span>
                          </span>
                        )}
                        <p className="whitespace-pre-wrap break-words text-caption text-ink">
                          {msg.content}
                        </p>
                      </div>
                    </div>
                  </div>
                );
              })
            )}
          </div>

          {showNewMsgJump && (
            <button
              type="button"
              onClick={() => {
                if (feedRef.current) {
                  feedRef.current.scrollTop = feedRef.current.scrollHeight;
                }
                setShowNewMsgJump(false);
              }}
              className="absolute bottom-2 left-1/2 -translate-x-1/2 rounded-full bg-accent px-3 py-1 text-xs font-semibold text-ink shadow-float transition-colors hover:bg-accent-hover"
            >
              {t('workspace.discussion.newMessagesJump')}
            </button>
          )}
        </div>

        {/* Context Mismatch Soft Suggestion (Spec 3.9 — never disables Send) */}
        {matchedVenues.length === 1 && (
          <div
            data-testid="focus-mismatch-single"
            className="mx-3.5 mb-2 flex flex-wrap items-center justify-between gap-2 rounded-field border border-warning/35 bg-warning-soft px-2.5 py-1.5 text-caption"
          >
            <span className="text-ink-2">
              {t('workspace.discussion.mismatchSingleLead')}{' '}
              <strong className="text-ink">{matchedVenues[0].name}</strong>?
            </span>
            <button
              type="button"
              onClick={() => openVenue(matchedVenues[0].id)}
              data-testid="focus-mismatch-switch-btn"
              className="rounded-field border border-accent/30 bg-accent-soft px-2 py-0.5 text-xs font-semibold text-accent-text transition-colors hover:bg-accent/20"
            >
              {t('workspace.discussion.mismatchSingleAction', { name: matchedVenues[0].name })}
            </button>
          </div>
        )}

        {matchedVenues.length >= 2 && (
          <div
            data-testid="focus-mismatch-multi"
            className="mx-3.5 mb-2 space-y-1.5 rounded-field border border-warning/35 bg-warning-soft px-2.5 py-2 text-caption"
          >
            <p className="text-ink-2">
              {t('workspace.discussion.mismatchMultiLead', {
                names:
                  extraMultiCount > 0
                    ? `${visibleMultiNames} ${t('workspace.discussion.mismatchMoreCount', { count: extraMultiCount })}`
                    : visibleMultiNames,
              })}
            </p>
            <div className="flex flex-wrap gap-1.5">
              {matchedVenues.map((v) => (
                <button
                  key={v.id}
                  type="button"
                  onClick={() => openVenue(v.id)}
                  data-testid={`focus-mismatch-switch-${v.id}`}
                  className="rounded-full border border-accent/35 bg-accent-soft px-2.5 py-0.5 text-xs font-semibold text-accent-text transition-colors hover:bg-accent/20"
                >
                  {v.name}
                </button>
              ))}
            </div>
          </div>
        )}

        {/* Composer (4000 chars, text-only, Enter sends, Shift+Enter newline) */}
        <footer className="shrink-0 border-t border-line bg-surface px-3.5 py-2.5">
          {lastSendError && (
            <p className="mb-1.5 text-xs text-danger" data-testid="focus-send-error">
              {lastSendError.message}
            </p>
          )}
          <div className="flex items-end gap-2">
            <textarea
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onKeyDown={handleKeyDown}
              rows={2}
              placeholder={t('workspace.discussion.composerPlaceholder')}
              data-testid="focus-composer-input"
              className="min-h-[44px] max-h-28 min-w-0 flex-1 resize-none rounded-field border border-line bg-bg px-3 py-2 text-caption text-ink placeholder:text-ink-3 focus:border-accent-text focus:outline-none"
            />
            <button
              type="button"
              disabled={!canSend}
              onClick={handleSubmitMessage}
              data-testid="focus-composer-send"
              className="inline-flex h-10 shrink-0 items-center gap-1.5 rounded-field bg-accent px-3.5 text-caption font-semibold text-ink pressable hover:bg-accent-hover disabled:cursor-not-allowed disabled:opacity-40"
            >
              <PaperPlaneTilt size={14} weight="fill" aria-hidden="true" />
              <span>
                {cooldownRemainingMs > 0
                  ? t('workspace.discussion.cooldownHint', {
                      seconds: (cooldownRemainingMs / 1000).toFixed(1),
                    })
                  : t('workspace.discussion.send')}
              </span>
            </button>
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 text-xs text-ink-3">
            <span className="truncate">
              {t('workspace.discussion.composerHelper', { name: activeVenue.name })}
            </span>
            <span
              className={`shrink-0 tabular-nums ${draftLen >= MAX_MSG_CHARS ? 'font-semibold text-accent-text' : ''}`}
              data-testid="focus-composer-counter"
            >
              {draftLen}/{MAX_MSG_CHARS}
            </span>
          </div>
        </footer>
      </div>
    </div>
  );
};
