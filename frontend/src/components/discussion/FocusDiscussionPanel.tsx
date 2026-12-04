import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { ChatMessage, ChatSendPayload, Member, Place } from '../../types';
import {
  buildVenueKeywordMap,
  detectContextMismatch,
  emptyMismatchResult,
  fuzzyMatchVenueName,
  normalizeText,
  type ContextMismatchResult,
} from '../../room/contextDetector';
import { mapEmbedUrl } from '../../room/placeView';
import { googleMapsPlaceUrl } from '../../stage/reveal/actions';
import { GOOGLE_MAPS_BROWSER_KEY } from '../../config';
import { VoteButtons } from '../voting/VoteButtons';
import { InternalReviews, reviewKeyFor } from '../reviews';
import {
  CHAT_THEMES,
  EMOJI_PICKER_LIST,
  OPINION_MOODS,
  QUICK_REACTIONS,
  decodeRichPayload,
  encodeRichPayload,
  extractLinkPreview,
  extractMentionedTimeMinute,
  extractVisibleText,
  foldVenueMessages,
  getIcebreakers,
  imagePayloadSize,
  imagePayloadSrc,
  prepareChatImage,
  safeImageThumb,
  type ChatThemeId,
  type ReplyPreview,
} from '../../room/chatCodec';
import { useVenuePhoto } from '../../hooks/useVenuePhoto';
import { discussionApi } from '../../services/api';
import { ImageViewer, type ViewerImage } from './ImageViewer';
import { ChatImageBubble } from './ChatImageBubble';
import { useRoomStore } from '../../store/useRoomStore';
import { useDiscussionStore } from '../../store/useDiscussionStore';
import { useScheduleStore } from '../../store/useScheduleStore';
import { useLanguage } from '../../i18n/useLanguage';
import { CATEGORY_METADATA } from '../common/categoryMetadata';
import { CharacterAvatar } from '../ui/CharacterAvatar';
import { toast } from '../ui/toastStore';
import {
  ArrowRight,
  ArrowUUpLeft,
  ArrowsInSimple,
  ArrowsOutSimple,
  CaretDown,
  ChartBar,
  ChatCircleText,
  Check,
  CircleNotch,
  Clock,
  ImageSquare,
  LinkSimple,
  ListChecks,
  MagnifyingGlass,
  MapPin,
  PaperPlaneTilt,
  PencilSimple,
  Plus,
  PushPin,
  ShareNetwork,
  Trash,
  X,
} from '../ui/Icon';

const MAX_MSG_CHARS = 4000;
const MAX_NOTE_CHARS = 400;
const MISMATCH_DEBOUNCE_MS = 280;
const NEAR_BOTTOM_PX = 80;
const GROUP_WINDOW_MS = 2 * 60 * 1000;
const CHAT_THEME_STORAGE_KEY = 'tripper.chat.theme.v1';
const VOTE_CHART_MODE_KEY = 'tripper.chat.voteChartMode.v1';
type VoteChartMode = 'bar' | 'pie' | 'numbers';

function loadSavedVoteChartMode(): VoteChartMode {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'bar';
    const raw = window.localStorage.getItem(VOTE_CHART_MODE_KEY);
    if (raw === 'bar' || raw === 'pie' || raw === 'numbers') return raw;
  } catch {
    // ignore
  }
  return 'bar';
}

const NAME_PALETTE_DARK = [
  'text-emerald-400',
  'text-sky-400',
  'text-amber-400',
  'text-violet-400',
  'text-rose-400',
  'text-teal-400',
];

const NAME_PALETTE_LIGHT = [
  'text-emerald-700',
  'text-blue-700',
  'text-amber-700',
  'text-purple-700',
  'text-rose-700',
  'text-teal-700',
];

function senderColorClass(seed: string, lightSurface: boolean): string {
  let hash = 0;
  for (let i = 0; i < seed.length; i += 1) {
    hash = (hash * 31 + seed.charCodeAt(i)) | 0;
  }
  const palette = lightSurface ? NAME_PALETTE_LIGHT : NAME_PALETTE_DARK;
  return palette[Math.abs(hash) % palette.length];
}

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

function makeClientId(): string {
  return `tmp-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`;
}

function loadSavedChatTheme(): ChatThemeId {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return 'webui';
    const raw = window.localStorage.getItem(CHAT_THEME_STORAGE_KEY);
    if (raw && raw in CHAT_THEMES) return raw as ChatThemeId;
  } catch {
    // ignore
  }
  return 'webui';
}

export interface FocusDiscussionPanelProps {
  roomId: string;
  places: readonly Place[];
  members: readonly Member[];
  currentMemberId?: string;
  isConnected: boolean;
  typingMember?: { nickname: string; isTyping: boolean } | null;
  isModal?: boolean;
  zoomTriggerRef?: React.RefObject<HTMLButtonElement>;
  onSendMessage: (payload: ChatSendPayload) => boolean;
  onTyping?: (isTyping: boolean, nickname: string) => void;
  onRetryHistory?: () => void;
}

export const FocusDiscussionPanel: React.FC<FocusDiscussionPanelProps> = ({
  roomId,
  places,
  members,
  currentMemberId,
  isConnected,
  typingMember = null,
  isModal = false,
  zoomTriggerRef,
  onSendMessage,
  onTyping,
  onRetryHistory,
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const isVi = lang === 'vi';

  const activeChatVenueId = useDiscussionStore((s) => s.activeChatVenueId);
  const messagesByVenue = useDiscussionStore((s) => s.messagesByVenue);
  const notesByVenue = useDiscussionStore((s) => s.notesByVenue);
  const draftByVenue = useDiscussionStore((s) => s.draftByVenue);
  const unreadCountsByVenue = useDiscussionStore((s) => s.unreadCountsByVenue);
  const isHistoryLoading = useDiscussionStore((s) => s.isHistoryLoading);
  const historyError = useDiscussionStore((s) => s.historyError);
  const sendCooldownUntil = useDiscussionStore((s) => s.sendCooldownUntil);
  const lastSendError = useDiscussionStore((s) => s.lastSendError);
  const isSavingNoteByVenue = useDiscussionStore((s) => s.isSavingNoteByVenue);

  const openVenue = useDiscussionStore((s) => s.openVenue);
  const closePanel = useDiscussionStore((s) => s.closePanel);
  const setZoomed = useDiscussionStore((s) => s.setZoomed);
  const setDraft = useDiscussionStore((s) => s.setDraft);
  const markSendStarted = useDiscussionStore((s) => s.markSendStarted);
  const saveVenueNote = useDiscussionStore((s) => s.saveVenueNote);

  const scheduleItems = useScheduleStore((s) => s.items);
  const moveScheduleItems = useScheduleStore((s) => s.moveItems);

  const activeVenue = useMemo(
    () => places.find((p) => p.id === activeChatVenueId) ?? null,
    [places, activeChatVenueId],
  );

  const currentMember = useMemo(
    () => members.find((m) => m.id === currentMemberId) ?? null,
    [members, currentMemberId],
  );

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

  // Chat Theme (Web UI / Tối / Sáng)
  const [chatThemeId, setChatThemeId] = useState<ChatThemeId>(() => loadSavedChatTheme());
  const [themeMenuOpen, setThemeMenuOpen] = useState(false);
  const [voteChartMode, setVoteChartMode] = useState<VoteChartMode>(() => loadSavedVoteChartMode());
  const theme = CHAT_THEMES[chatThemeId] ?? CHAT_THEMES.webui;
  const isLightChatSurface = chatThemeId === 'light';

  const handleSelectVoteChartMode = (mode: VoteChartMode) => {
    setVoteChartMode(mode);
    try {
      window.localStorage.setItem(VOTE_CHART_MODE_KEY, mode);
    } catch {
      // ignore
    }
  };

  const handleSelectChatTheme = (id: ChatThemeId) => {
    setChatThemeId(id);
    setThemeMenuOpen(false);
    try {
      window.localStorage.setItem(CHAT_THEME_STORAGE_KEY, id);
    } catch {
      // ignore
    }
  };

  // Pinned Note state
  const [isEditingNote, setIsEditingNote] = useState(false);
  const [noteDraft, setNoteDraft] = useState('');
  const [noteError, setNoteError] = useState<string | null>(null);

  // Interactive composer & feed states
  const [replyTo, setReplyTo] = useState<ReplyPreview | null>(null);
  const [dismissedMismatchDraft, setDismissedMismatchDraft] = useState<string | null>(null);
  const [emojiOpen, setEmojiOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [pollQuestion, setPollQuestion] = useState('');
  const [pollOptions, setPollOptions] = useState<string[]>(['', '']);
  const [activePanelTab, setActivePanelTab] = useState<'chat' | 'notes'>('chat');
  const [forwardMenuMsgId, setForwardMenuMsgId] = useState<string | null>(null);
  const [mentionQuery, setMentionQuery] = useState<{ trigger: '@' | '#'; term: string; startIdx: number } | null>(null);
  // Ảnh đang mở trong trình xem: khoá = id tin nhắn (ảnh link thì thêm hậu tố ':link')
  const [viewerKey, setViewerKey] = useState<string | null>(null);
  const [uploadingImage, setUploadingImage] = useState(false);

  // Searchable Venue Switcher Dropdown (replaces horizontal scrolling pills)
  const [venueSwitcherOpen, setVenueSwitcherOpen] = useState(false);
  const [venueSearchQuery, setVenueSearchQuery] = useState('');
  const venueSwitcherRef = useRef<HTMLDivElement | null>(null);

  // Unified 4-tier real venue cover photo (curated -> openPhotos -> brandPhoto/byName -> live Wikimedia/Wikipedia)
  const roomCity = useRoomStore((s) => s.room?.city);
  const { src: venueCoverPhoto } = useVenuePhoto(activeVenue, roomCity);
  const [coverPhotoFailed, setCoverPhotoFailed] = useState(false);

  useEffect(() => {
    if (!venueSwitcherOpen) return;
    const handleOutside = (e: MouseEvent) => {
      if (venueSwitcherRef.current && !venueSwitcherRef.current.contains(e.target as Node)) {
        setVenueSwitcherOpen(false);
      }
    };
    document.addEventListener('mousedown', handleOutside);
    return () => document.removeEventListener('mousedown', handleOutside);
  }, [venueSwitcherOpen]);

  const textareaRef = useRef<HTMLTextAreaElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const typingStopTimerRef = useRef<number | null>(null);

  const activeNote = activeVenue ? notesByVenue[activeVenue.id] : undefined;
  const isSavingNote = activeVenue ? Boolean(isSavingNoteByVenue[activeVenue.id]) : false;

  useEffect(() => {
    setIsEditingNote(false);
    setNoteError(null);
    setReplyTo(null);
    setDismissedMismatchDraft(null);
    setEmojiOpen(false);
    setPollOpen(false);
    setForwardMenuMsgId(null);
    setMentionQuery(null);
    setThemeMenuOpen(false);
    setVenueSwitcherOpen(false);
    setVenueSearchQuery('');
    setCoverPhotoFailed(false);
  }, [activeChatVenueId]);

  const startEditingNote = () => {
    setNoteDraft(activeNote?.content ?? '');
    setNoteError(null);
    setIsEditingNote(true);
  };

  const handleSaveNote = async (explicitContent?: string) => {
    if (!activeVenue) return;
    const raw = explicitContent !== undefined ? explicitContent : noteDraft;
    const clean = sliceUnicode(raw.trim(), MAX_NOTE_CHARS);
    const ok = await saveVenueNote(roomId, activeVenue.id, clean);
    if (ok) {
      setIsEditingNote(false);
      setNoteError(null);
      if (explicitContent !== undefined) {
        toast.success(isVi ? 'Đã ghim tin nhắn lên đầu khung chat' : 'Pinned message to top');
      }
    } else {
      setNoteError(t('workspace.discussion.pinnedNoteSaveError'));
    }
  };

  const handleClearNote = async (silent = false) => {
    if (!activeVenue) return;
    const ok = await saveVenueNote(roomId, activeVenue.id, '');
    if (ok) {
      setIsEditingNote(false);
      setNoteError(null);
      if (!silent) {
        toast.info(isVi ? 'Đã tắt ghim trên cùng' : 'Unpinned message');
      }
    } else {
      setNoteError(t('workspace.discussion.pinnedNoteSaveError'));
    }
  };

  const handleTogglePinMessage = async (text: string) => {
    const clean = sliceUnicode(text.trim(), MAX_NOTE_CHARS);
    if (!clean) return;
    const currentlyPinned = (activeNote?.content ?? '').trim();
    if (currentlyPinned && currentlyPinned === clean) {
      await handleClearNote(false);
    } else {
      await handleSaveNote(clean);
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
      if (now >= sendCooldownUntil) window.clearInterval(interval);
    }, 150);
    return () => window.clearInterval(interval);
  }, [sendCooldownUntil]);

  const cooldownRemainingMs = sendCooldownUntil ? Math.max(0, sendCooldownUntil - nowTick) : 0;

  const draft = activeVenue ? (draftByVenue[activeVenue.id] ?? '') : '';
  const draftLen = unicodeLength(draft);

  // Smart Context Mismatch Detector (Comparison vs Mismatch)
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

  // Fold raw messages into visible messages + reactions + polls + recalled + member opinions
  const rawMessages: ChatMessage[] = useMemo(
    () => (activeVenue ? (messagesByVenue[activeVenue.id] ?? []) : []),
    [activeVenue, messagesByVenue],
  );

  const folded = useMemo(() => foldVenueMessages(rawMessages), [rawMessages]);

  // Mọi ảnh trong cuộc thảo luận của quán đang mở (ảnh gửi lên + ảnh dán bằng link), theo thứ tự thời gian
  const viewerImages = useMemo<ViewerImage[]>(() => {
    const list: ViewerImage[] = [];
    for (const msg of folded.visibleMessages) {
      if (folded.recalledIds.has(msg.id)) continue;
      const rich = decodeRichPayload(msg.content);
      if (rich?.t === 'image') {
        const src = imagePayloadSrc(rich);
        if (src) {
          list.push({
            key: msg.id,
            src,
            thumb: safeImageThumb(rich),
            alt: rich.caption || (isVi ? `Ảnh của ${msg.senderName}` : `Photo from ${msg.senderName}`),
            caption: rich.caption,
            senderName: msg.senderName,
          });
        }
        continue;
      }
      if (rich?.t === 'poll' || rich?.t === 'moved_notice') continue;
      const preview = extractLinkPreview(extractVisibleText(msg.content));
      if (preview?.isDirectImage) {
        list.push({
          key: `${msg.id}:link`,
          src: preview.url,
          alt: preview.label,
          senderName: msg.senderName,
        });
      }
    }
    return list;
  }, [folded, isVi]);
  const viewerIndex = viewerKey ? viewerImages.findIndex((img) => img.key === viewerKey) : -1;

  // Smart scroll
  const feedRef = useRef<HTMLDivElement | null>(null);
  const scrollPosByVenueRef = useRef<Record<string, number>>({});
  const initializedVenueRef = useRef<Set<string>>(new Set());
  const [showNewMsgJump, setShowNewMsgJump] = useState(false);
  const prevMsgCountRef = useRef<number>(folded.visibleMessages.length);

  useEffect(() => {
    if (!activeVenue || !feedRef.current) return;
    const el = feedRef.current;
    setShowNewMsgJump(false);
    if (
      initializedVenueRef.current.has(activeVenue.id) &&
      scrollPosByVenueRef.current[activeVenue.id] !== undefined
    ) {
      el.scrollTop = scrollPosByVenueRef.current[activeVenue.id];
    } else {
      el.scrollTop = el.scrollHeight;
      initializedVenueRef.current.add(activeVenue.id);
    }
    prevMsgCountRef.current = folded.visibleMessages.length;
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [activeVenue?.id]);

  useEffect(() => {
    if (!activeVenue || !feedRef.current) return;
    const el = feedRef.current;
    if (folded.visibleMessages.length > prevMsgCountRef.current) {
      const lastMsg = folded.visibleMessages[folded.visibleMessages.length - 1];
      const isOwn = Boolean(currentMemberId && lastMsg?.senderId === currentMemberId);
      const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
      if (isOwn || distanceFromBottom <= NEAR_BOTTOM_PX) {
        el.scrollTop = el.scrollHeight;
        setShowNewMsgJump(false);
      } else {
        setShowNewMsgJump(true);
      }
    }
    prevMsgCountRef.current = folded.visibleMessages.length;
  }, [folded.visibleMessages, activeVenue, currentMemberId]);

  const handleFeedScroll = () => {
    if (!activeVenue || !feedRef.current) return;
    const el = feedRef.current;
    scrollPosByVenueRef.current[activeVenue.id] = el.scrollTop;
    const distanceFromBottom = el.scrollHeight - el.scrollTop - el.clientHeight;
    if (distanceFromBottom <= NEAR_BOTTOM_PX && showNewMsgJump) {
      setShowNewMsgJump(false);
    }
  };

  // Mention candidates when typing @ or #
  const mentionItems = useMemo(() => {
    if (!mentionQuery || !activeVenue) return [];
    const term = normalizeText(mentionQuery.term);
    const results: { kind: 'member' | 'venue'; id: string; label: string; insert: string }[] = [];

    if (mentionQuery.trigger === '@') {
      for (const m of members) {
        if (!term || normalizeText(m.nickname).includes(term)) {
          results.push({
            kind: 'member',
            id: m.id,
            label: m.nickname,
            insert: `@${m.nickname} `,
          });
        }
      }
    }
    for (const p of places) {
      if (p.id === activeVenue.id) continue;
      if (!term || fuzzyMatchVenueName(mentionQuery.term, p.name) > 0) {
        results.push({
          kind: 'venue',
          id: p.id,
          label: p.name,
          insert: `#${p.name} `,
        });
      }
    }
    return results.slice(0, 6);
  }, [mentionQuery, members, places, activeVenue]);

  // Filtered venues for searchable header switcher dropdown
  const filteredSwitcherVenues = useMemo(() => {
    const q = venueSearchQuery.trim();
    if (!q) return places;
    return [...places]
      .map((p) => ({ place: p, score: fuzzyMatchVenueName(q, p.name) }))
      .filter((item) => item.score > 0)
      .sort((a, b) => b.score - a.score)
      .map((item) => item.place);
  }, [places, venueSearchQuery]);

  const venueEmbedUrl = useMemo(() => {
    if (!activeVenue || !GOOGLE_MAPS_BROWSER_KEY) return null;
    return mapEmbedUrl(
      GOOGLE_MAPS_BROWSER_KEY,
      {
        name: activeVenue.name,
        address: activeVenue.address,
        latitude: activeVenue.latitude,
        longitude: activeVenue.longitude,
        google_place_id: activeVenue.google_place_id,
      },
      lang,
    );
  }, [activeVenue, lang]);

  const totalOtherUnread = useMemo(() => {
    if (!activeVenue) return 0;
    let sum = 0;
    for (const p of places) {
      if (p.id === activeVenue.id) continue;
      sum += unreadCountsByVenue[p.id] ?? 0;
    }
    return sum;
  }, [places, activeVenue, unreadCountsByVenue]);

  const activeReviewKey = useMemo(
    () => (activeVenue ? reviewKeyFor(activeVenue, null) : null),
    [activeVenue],
  );

  if (!activeVenue) return null;

  const cinemaMode = isCinemaVenue(activeVenue);
  const activeMeta = CATEGORY_METADATA[activeVenue.category] ?? CATEGORY_METADATA.OTHER;
  const activeScheduleItem = scheduleItems.find((it) => it.place_id === activeVenue.id) ?? null;

  // Thanh thao tác của tin nhắn: chọn canh giữa/trên/dưới theo chỗ trống trong khung chat. Ghi thẳng
  // data-tb lên hàng (không setState) để rê chuột không render lại cả danh sách.
  const placeMsgToolbar = (e: React.SyntheticEvent<HTMLElement>) => {
    const row = e.currentTarget;
    const bar = row.querySelector<HTMLElement>('[data-msg-toolbar]');
    const anchor = row.querySelector<HTMLElement>('[data-msg-anchor]');
    const feed = feedRef.current;
    if (!bar || !anchor || !feed) return;
    const a = anchor.getBoundingClientRect();
    const f = feed.getBoundingClientRect();
    const half = bar.offsetHeight / 2;
    const center = a.top + a.height / 2;
    row.dataset.tb = center - half < f.top + 4 ? 'top' : center + half > f.bottom - 4 ? 'bottom' : 'center';
    // Tin dài: rìa đối diện còn ít chỗ → lấn thêm vào bong bóng thay vì tràn ra ngoài khung chat
    // (tràn sẽ sinh thanh cuộn ngang). Đặt thẳng --tw-translate-x để cộng với dịch dọc của Tailwind.
    const overlap = 8;
    const minX = f.left + 4;
    const maxX = f.left + feed.clientWidth - 4;
    const barW = bar.offsetWidth;
    const isOwnRow = row.dataset.own === '1';
    const shift = isOwnRow
      ? Math.max(0, minX - (a.left + overlap - barW))
      : -Math.max(0, a.right - overlap + barW - maxX);
    bar.style.setProperty('--tw-translate-x', `${Math.round(shift)}px`);
  };

  // Bấm một nút trên thanh (react, trả lời, ghim…) xong thì ẩn thanh tới khi chuột rời tin nhắn, như Telegram.
  // Bỏ focus nút vừa bấm, nếu không focus-within giữ thanh hiện mãi.
  const dismissMsgToolbar = (e: React.MouseEvent<HTMLElement>) => {
    const bar = e.currentTarget;
    const row = bar.closest<HTMLElement>('[data-msg-row]');
    if (row) row.dataset.tbhide = '1';
    if (document.activeElement instanceof HTMLElement && bar.contains(document.activeElement)) {
      document.activeElement.blur();
    }
  };

  const sendRawToVenue = (targetVenueId: string, content: string): boolean => {
    return onSendMessage({
      targetId: targetVenueId,
      clientMessageId: makeClientId(),
      tag: null,
      content,
    });
  };

  const hasDraft = draft.trim().length > 0;
  const canSend = Boolean(activeVenue) && hasDraft && draftLen <= MAX_MSG_CHARS && cooldownRemainingMs <= 0;

  const handleSubmitMessage = () => {
    if (!canSend || !activeVenue) return;
    const trimmed = draft.trim();
    if (!trimmed) return;

    const finalContent = replyTo
      ? encodeRichPayload({ t: 'reply', replyTo, text: trimmed })
      : trimmed;

    const clientMessageId = makeClientId();
    markSendStarted(activeVenue.id, clientMessageId, draft, null);
    const sent = onSendMessage({
      targetId: activeVenue.id,
      clientMessageId,
      tag: null,
      content: finalContent,
    });
    if (sent) {
      setReplyTo(null);
      setDismissedMismatchDraft(null);
      setEmojiOpen(false);
      setMentionQuery(null);
      if (onTyping && currentMember) onTyping(false, currentMember.nickname);
    } else {
      useDiscussionStore.getState().handleChatError({
        code: 'CONNECTION_LOST',
        message: isVi ? 'Mất kết nối, chưa gửi được tin nhắn.' : 'Connection lost, message not sent.',
        clientMessageId,
      });
    }
  };

  const handleQuickThumb = () => {
    if (cooldownRemainingMs > 0) return;
    sendRawToVenue(activeVenue.id, '👍');
  };

  const handleSendIcebreaker = (text: string) => {
    sendRawToVenue(activeVenue.id, text);
  };

  // Chuyển sang quán khác CHỈ mang theo bản nháp — KHÔNG tự động gửi liền
  const handleSwitchCarryDraft = (targetVenueId: string, targetVenueName: string) => {
    const trimmed = draft.trim();
    if (trimmed) {
      setDraft(activeVenue.id, '');
      setDraft(targetVenueId, trimmed);
    }
    setReplyTo(null);
    setDismissedMismatchDraft(null);
    openVenue(targetVenueId);
    toast.info(
      isVi
        ? `Đã chuyển sang "${targetVenueName}" kèm nội dung đang soạn`
        : `Switched to "${targetVenueName}" with your draft`,
    );
    window.setTimeout(() => textareaRef.current?.focus(), 60);
  };

  const handleCreateComparisonPoll = (otherVenueName: string) => {
    const pollId = `poll-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const question = isVi
      ? `Cả nhóm chọn ${activeVenue.name} hay ${otherVenueName}?`
      : `Should we pick ${activeVenue.name} or ${otherVenueName}?`;
    const payload = encodeRichPayload({
      t: 'poll',
      pollId,
      question,
      options: [
        { id: 'opt-1', label: activeVenue.name },
        { id: 'opt-2', label: otherVenueName },
      ],
    });
    setDraft(activeVenue.id, '');
    sendRawToVenue(activeVenue.id, payload);
    toast.success(isVi ? 'Đã tạo bình chọn so sánh 2 quán!' : 'Created comparison poll!');
  };

  const handleCreatePoll = (e: React.FormEvent) => {
    e.preventDefault();
    const q = pollQuestion.trim();
    const opts = pollOptions
      .map((o) => o.trim())
      .filter(Boolean)
      .map((label, idx) => ({ id: `opt-${idx + 1}`, label }));
    if (!q || opts.length < 2) return;
    const pollId = `poll-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`;
    const payload = encodeRichPayload({ t: 'poll', pollId, question: q, options: opts });
    if (sendRawToVenue(activeVenue.id, payload)) {
      setPollOpen(false);
      setPollQuestion('');
      setPollOptions(['', '']);
    }
  };

  const handleToggleReaction = (messageId: string, emoji: string) => {
    sendRawToVenue(activeVenue.id, encodeRichPayload({ t: 'react', messageId, emoji }));
  };

  const handleVotePoll = (pollId: string, optionId: string) => {
    sendRawToVenue(activeVenue.id, encodeRichPayload({ t: 'poll_vote', pollId, optionId }));
  };

  // Chuyển tiếp tin nhắn (giữ nguyên tin gốc, gửi bản chuyển tiếp sang quán đích)
  const handleForwardMessage = (msg: ChatMessage, targetVenue: Place) => {
    const text = extractVisibleText(msg.content);
    if (!text) return;
    const forwardPayload = encodeRichPayload({
      t: 'forward',
      fromVenueName: activeVenue.name,
      text,
    });
    sendRawToVenue(targetVenue.id, forwardPayload);
    setForwardMenuMsgId(null);
    toast.success(
      isVi
        ? `Đã chuyển tiếp tin nhắn sang "${targetVenue.name}"`
        : `Forwarded message to "${targetVenue.name}"`,
    );
  };

  // Thu hồi tin nhắn của chính mình (đồng bộ realtime)
  const handleRecallMessage = (msg: ChatMessage) => {
    const text = extractVisibleText(msg.content).trim();
    sendRawToVenue(activeVenue.id, encodeRichPayload({ t: 'recall', messageId: msg.id }));
    // Nếu tin bị thu hồi cũng đang được ghim thì tự tắt ghim luôn
    if (text && (activeNote?.content ?? '').trim() === sliceUnicode(text, MAX_NOTE_CHARS)) {
      void handleClearNote(true);
    }
    toast.info(isVi ? 'Đã thu hồi tin nhắn' : 'Message unsent');
  };

  // Gửi ảnh (từ nút chọn ảnh hoặc Ctrl+V dán ảnh): thu về ≤1600px ở trình duyệt, tải lên server,
  // tin nhắn chỉ mang id + kích thước + ảnh mờ ~24px (ảnh base64 cũ trong tin nhắn chỉ còn ~220px, không xem được).
  const handleImageFile = async (file: File) => {
    if (!file.type.startsWith('image/')) {
      toast.error(isVi ? 'Vui lòng chọn tệp hình ảnh hợp lệ' : 'Please pick a valid image file');
      return;
    }
    const venueId = activeVenue.id;
    setUploadingImage(true);
    try {
      const prepared = await prepareChatImage(file);
      const { id } = await discussionApi.uploadChatImage(roomId, prepared.blob);
      const caption = draft.trim() || undefined;
      const base = { t: 'image' as const, id, w: prepared.w, h: prepared.h, caption };
      let payload = encodeRichPayload({ ...base, thumb: prepared.thumb });
      // Chú thích dài: bỏ ảnh mờ cho vừa giới hạn tin nhắn
      if (payload.length > MAX_MSG_CHARS) payload = encodeRichPayload(base);
      if (sendRawToVenue(venueId, payload) && caption) {
        setDraft(venueId, '');
      }
    } catch (err) {
      const code = (err as { code?: string; message?: string })?.code ?? (err as Error)?.message;
      toast.error(
        code === 'SOURCE_TOO_LARGE' || code === 'IMAGE_TOO_LARGE'
          ? isVi
            ? 'Ảnh quá lớn (tối đa 25 MB).'
            : 'Image is too large (max 25 MB).'
          : code === 'IMAGE_LIMIT_REACHED'
            ? isVi
              ? 'Phòng đã đủ 100 ảnh, không gửi thêm được.'
              : 'This room has reached its 100-photo limit.'
            : code === 'DECODE_FAILED'
              ? isVi
                ? 'Không đọc được ảnh này. Hãy thử ảnh JPEG hoặc PNG.'
                : 'Could not read this image. Try a JPEG or PNG.'
              : isVi
                ? 'Gửi ảnh thất bại, thử lại sau nhé.'
                : 'Could not send the image. Please try again.',
      );
    } finally {
      setUploadingImage(false);
    }
  };

  const handleApplyTimeToSchedule = async (startMinute: number, timeLabel: string) => {
    if (!activeScheduleItem) return;
    const duration = Math.max(30, activeScheduleItem.end_minute - activeScheduleItem.start_minute);
    const endMinute = Math.min(1439, startMinute + duration);
    try {
      await moveScheduleItems(roomId, [
        {
          id: activeScheduleItem.id,
          start_minute: startMinute,
          end_minute: endMinute,
        },
      ]);
      toast.success(
        isVi
          ? `Đã cập nhật giờ của ${activeVenue.name} sang ${timeLabel}`
          : `Updated ${activeVenue.name} start time to ${timeLabel}`,
      );
    } catch {
      toast.error(isVi ? 'Không thể cập nhật giờ lịch trình' : 'Failed to update schedule time');
    }
  };

  const handleDraftChange = (val: string) => {
    setDraft(activeVenue.id, val);
    setDismissedMismatchDraft(null);

    if (onTyping && currentMember) {
      onTyping(val.trim().length > 0, currentMember.nickname);
      if (typingStopTimerRef.current) window.clearTimeout(typingStopTimerRef.current);
      typingStopTimerRef.current = window.setTimeout(() => {
        onTyping(false, currentMember.nickname);
      }, 2400);
    }

    const cursor = textareaRef.current?.selectionStart ?? val.length;
    const beforeCursor = val.slice(0, cursor);
    const match = beforeCursor.match(/(^|\s)([@#])([^\s@#]{0,24})$/);
    if (match) {
      setMentionQuery({
        trigger: match[2] as '@' | '#',
        term: match[3],
        startIdx: cursor - match[3].length - 1,
      });
    } else {
      setMentionQuery(null);
    }
  };

  const insertMention = (insertText: string) => {
    if (!mentionQuery) return;
    const cursor = textareaRef.current?.selectionStart ?? draft.length;
    const next = draft.slice(0, mentionQuery.startIdx) + insertText + draft.slice(cursor);
    setDraft(activeVenue.id, next);
    setMentionQuery(null);
    window.setTimeout(() => textareaRef.current?.focus(), 0);
  };

  const renderRichText = (text: string, isOwn: boolean) => {
    const otherVenuesSorted = [...places]
      .filter((p) => p.id !== activeVenue.id)
      .sort((a, b) => b.name.length - a.name.length);

    const tokens = text.split(/(#[^\s,.!?]+(?:\s+[^\s,.!?]+)?|@[^\s,.!?]+)/g);
    return tokens.map((part, idx) => {
      if (part.startsWith('#')) {
        const clean = part.slice(1).toLowerCase();
        const matchedVenue = otherVenuesSorted.find(
          (v) =>
            v.name.toLowerCase() === clean ||
            clean.startsWith(v.name.toLowerCase()) ||
            v.name.toLowerCase().startsWith(clean),
        );
        if (matchedVenue) {
          return (
            <button
              key={idx}
              type="button"
              onClick={() => openVenue(matchedVenue.id)}
              className={`mx-0.5 inline-flex items-center gap-0.5 rounded-full px-2 py-0.5 text-[11px] font-bold transition-transform hover:scale-105 cursor-pointer ${
                isOwn
                  ? 'bg-white/20 text-white hover:bg-white/30'
                  : 'bg-teal-600/15 text-teal-500 hover:bg-teal-600/25'
              }`}
              title={isVi ? `Mở thảo luận ${matchedVenue.name}` : `Open ${matchedVenue.name} discussion`}
            >
              <span>#{matchedVenue.name}</span>
            </button>
          );
        }
      }
      if (part.startsWith('@') && part.length > 1) {
        return (
          <span
            key={idx}
            className={`mx-0.5 inline-block rounded px-1 font-bold ${
              isOwn ? 'bg-white/20 text-white' : 'bg-sky-500/15 text-sky-500'
            }`}
          >
            {part}
          </span>
        );
      }
      return <React.Fragment key={idx}>{part}</React.Fragment>;
    });
  };

  const otherVenues = places.filter((p) => p.id !== activeVenue.id);
  const showSmartBanner =
    mismatchResult.matchedOtherVenues.length > 0 && dismissedMismatchDraft !== draft;
  const primaryMismatchVenue = mismatchResult.matchedOtherVenues[0] ?? null;
  const icebreakers = getIcebreakers(activeVenue.category, cinemaMode);

  const otherSeenMembers = members.filter((m) => m.id !== currentMemberId).slice(0, 4);
  const showTyping =
    Boolean(typingMember?.isTyping) &&
    typingMember?.nickname &&
    typingMember.nickname !== currentMember?.nickname;

  const pinnedTextClean = (activeNote?.content ?? '').trim();

  return (
    <div
      className={`flex h-full min-h-0 flex-col transition-colors duration-200 ${theme.panelBg}`}
      data-testid="focus-discussion-panel"
      data-chat-theme={chatThemeId}
    >
      {/* 1. Compact Header + Searchable Venue Switcher Dropdown + Chat Theme Picker */}
      <header className={`shrink-0 border-b px-3.5 pt-3 pb-2.5 space-y-2 ${theme.headerBg}`}>
        <div className="flex items-center justify-between gap-2">
          {/* Clickable Venue Title -> Opens Searchable Venue Switcher Dropdown */}
          <div ref={venueSwitcherRef} className="relative min-w-0 flex-1">
            <button
              type="button"
              onClick={() => {
                if (places.length > 1) {
                  setVenueSwitcherOpen((v) => !v);
                  setThemeMenuOpen(false);
                }
              }}
              data-testid="chat-venue-switcher-btn"
              className={`group flex max-w-full items-center gap-2 rounded-xl p-1 -m-1 text-left transition-colors ${
                places.length > 1 ? 'hover:bg-black/5 cursor-pointer' : 'cursor-default'
              }`}
            >
              <span
                className={`inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg ${activeMeta.bg} ${activeMeta.text}`}
              >
                <activeMeta.IconComponent size={17} weight="duotone" aria-hidden="true" />
              </span>
              <div className="min-w-0 flex-1">
                <div className="flex items-center gap-1.5">
                  <h2 className={`truncate text-body font-bold ${theme.textPrimary}`} title={activeVenue.name}>
                    {activeVenue.name}
                  </h2>
                  <span
                    className={`inline-block h-2 w-2 shrink-0 rounded-full ${
                      isConnected ? 'bg-emerald-500 animate-pulse' : 'bg-amber-500'
                    }`}
                    title={isConnected ? 'Online' : isVi ? 'Đang kết nối lại...' : 'Reconnecting...'}
                  />
                  {places.length > 1 && (
                    <span className={`inline-flex shrink-0 items-center gap-1 rounded-full border px-1.5 py-0.5 text-[10px] font-bold ${theme.borderClass} ${theme.textMuted}`}>
                      <CaretDown size={11} weight="bold" />
                      {totalOtherUnread > 0 && (
                        <span className="inline-flex h-3.5 min-w-[14px] items-center justify-center rounded-full bg-rose-600 px-1 text-[9px] font-bold text-white">
                          {totalOtherUnread > 99 ? '99+' : totalOtherUnread}
                        </span>
                      )}
                    </span>
                  )}
                </div>
                <p className={`truncate text-[11px] ${theme.textMuted}`}>
                  {t(activeMeta.labelKey)} · ❤️ {activeVenue.upvotes ?? 0} · 👎 {activeVenue.downvotes ?? 0} ·{' '}
                  {activeVenue.status === 'ACCEPTED'
                    ? t('workspace.activities.lockedBadge')
                    : isVi
                      ? 'Đang chọn'
                      : 'Voting'}
                </p>
              </div>
            </button>

            {/* Searchable Dropdown List of All Room Venues */}
            {venueSwitcherOpen && places.length > 1 && (
              <div
                data-testid="chat-venue-switcher-menu"
                className="absolute left-0 top-12 z-30 w-72 max-w-[85vw] rounded-2xl border border-line bg-surface p-2 text-ink shadow-xl space-y-2"
              >
                <div className="flex items-center gap-1.5 rounded-xl border border-line bg-surface-2 px-2.5 py-1.5">
                  <MagnifyingGlass size={14} className="shrink-0 text-ink-3" />
                  <input
                    type="text"
                    value={venueSearchQuery}
                    onChange={(e) => setVenueSearchQuery(e.target.value)}
                    placeholder={
                      isVi ? 'Tìm quán để chuyển thảo luận...' : 'Search venues to switch...'
                    }
                    className="w-full bg-transparent text-xs text-ink placeholder:text-ink-3 focus:outline-none"
                    autoFocus
                  />
                  {venueSearchQuery && (
                    <button
                      type="button"
                      onClick={() => setVenueSearchQuery('')}
                      className="text-ink-3 hover:text-ink cursor-pointer"
                    >
                      <X size={12} />
                    </button>
                  )}
                </div>

                <div className="max-h-60 overflow-y-auto space-y-0.5">
                  {filteredSwitcherVenues.length === 0 ? (
                    <p className="px-2 py-3 text-center text-xs text-ink-3">
                      {isVi ? 'Không tìm thấy quán phù hợp' : 'No matching venues'}
                    </p>
                  ) : (
                    filteredSwitcherVenues.map((p) => {
                      const isActive = p.id === activeVenue.id;
                      const unread = unreadCountsByVenue[p.id] ?? 0;
                      const pMeta = CATEGORY_METADATA[p.category] ?? CATEGORY_METADATA.OTHER;
                      const PIcon = pMeta.IconComponent;
                      return (
                        <button
                          key={p.id}
                          type="button"
                          onClick={() => {
                            openVenue(p.id);
                            setVenueSwitcherOpen(false);
                            setVenueSearchQuery('');
                          }}
                          className={`flex w-full items-center gap-2 rounded-xl px-2 py-1.5 text-left transition-colors cursor-pointer ${
                            isActive
                              ? 'bg-accent-soft text-accent-text font-bold'
                              : 'text-ink hover:bg-surface-2'
                          }`}
                        >
                          <span
                            className={`inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg ${pMeta.bg} ${pMeta.text}`}
                          >
                            <PIcon size={15} weight="duotone" />
                          </span>
                          <div className="min-w-0 flex-1">
                            <p className="truncate text-xs font-semibold">{p.name}</p>
                            <p className="truncate text-[10px] text-ink-3">
                              {t(pMeta.labelKey)} · ❤️ {p.upvotes ?? 0} · 👎 {p.downvotes ?? 0}
                            </p>
                          </div>
                          {unread > 0 && !isActive && (
                            <span className="inline-flex h-4 min-w-[16px] shrink-0 items-center justify-center rounded-full bg-rose-600 px-1 text-[10px] font-bold text-white">
                              {unread > 99 ? '99+' : unread}
                            </span>
                          )}
                          {isActive && <Check size={14} weight="bold" className="shrink-0" />}
                        </button>
                      );
                    })
                  )}
                </div>
              </div>
            )}
          </div>

          <div className="relative flex shrink-0 items-center gap-1">
            {/* Chat Theme Switcher (Tối / Sáng / Classic / Web UI) */}
            <button
              type="button"
              onClick={() => setThemeMenuOpen((v) => !v)}
              title={isVi ? 'Đổi chủ đề khung chat' : 'Change chat theme'}
              data-testid="chat-theme-btn"
              className={`inline-flex h-8 items-center gap-1.5 rounded-full border px-2.5 text-[11px] font-semibold transition-colors cursor-pointer ${theme.borderClass} ${theme.textPrimary} hover:opacity-85`}
            >
              <span
                className="inline-block h-3 w-3 rounded-full ring-1 ring-white/40"
                style={{ backgroundColor: theme.swatch }}
              />
              <span className="hidden sm:inline">{isVi ? theme.labelVi : theme.labelEn}</span>
            </button>

            {themeMenuOpen && (
              <div
                data-testid="chat-theme-menu"
                className="absolute right-0 top-10 z-30 w-44 rounded-card border border-line bg-surface p-1.5 text-ink shadow-xl"
              >
                <p className="px-2 py-1 text-[10px] font-bold uppercase tracking-wide text-ink-3">
                  {isVi ? 'Chủ đề khung chat' : 'Chat theme'}
                </p>
                {(Object.keys(CHAT_THEMES) as ChatThemeId[]).map((id) => {
                  const cfg = CHAT_THEMES[id];
                  const active = id === chatThemeId;
                  return (
                    <button
                      key={id}
                      type="button"
                      onClick={() => handleSelectChatTheme(id)}
                      className={`flex w-full items-center justify-between rounded-field px-2.5 py-1.5 text-xs font-semibold transition-colors cursor-pointer ${
                        active ? 'bg-accent-soft text-accent-text' : 'text-ink hover:bg-surface-2'
                      }`}
                    >
                      <span className="inline-flex items-center gap-2">
                        <span
                          className="h-3.5 w-3.5 rounded-full border border-black/15"
                          style={{ backgroundColor: cfg.swatch }}
                        />
                        <span>{isVi ? cfg.labelVi : cfg.labelEn}</span>
                      </span>
                      {active && <Check size={13} weight="bold" />}
                    </button>
                  );
                })}
              </div>
            )}

            {isModal ? (
              <button
                type="button"
                onClick={() => setZoomed(false)}
                aria-label={isVi ? 'Thu gọn' : 'Exit full screen'}
                title={isVi ? 'Thu gọn' : 'Exit full screen'}
                data-testid="focus-zoom-exit-btn"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer ${theme.borderClass} ${theme.textMuted} hover:opacity-80`}
              >
                <ArrowsInSimple size={15} aria-hidden="true" />
              </button>
            ) : (
              <button
                ref={zoomTriggerRef}
                type="button"
                onClick={() => setZoomed(true)}
                aria-label={t('workspace.discussion.zoomFull')}
                title={t('workspace.discussion.zoomFull')}
                data-testid="focus-zoom-btn"
                className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer ${theme.borderClass} ${theme.textMuted} hover:opacity-80`}
              >
                <ArrowsOutSimple size={15} aria-hidden="true" />
              </button>
            )}
            <button
              type="button"
              onClick={closePanel}
              aria-label={t('workspace.discussion.close')}
              title={t('workspace.discussion.close')}
              data-testid="focus-close-btn"
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full border transition-colors cursor-pointer ${theme.borderClass} ${theme.textMuted} hover:opacity-80`}
            >
              <X size={15} aria-hidden="true" />
            </button>
          </div>
        </div>

        {/* 2-Tab Bar: 💬 Thảo luận | 📝 Ghi chú & Ý kiến */}
        <div
          className={`grid grid-cols-2 gap-1 rounded-xl border p-1 ${theme.borderClass} bg-black/5`}
          role="tablist"
          aria-label={isVi ? 'Chế độ xem thảo luận' : 'Discussion view mode'}
        >
          <button
            type="button"
            role="tab"
            aria-selected={activePanelTab === 'chat'}
            data-testid="chat-tab-discussion"
            onClick={() => setActivePanelTab('chat')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all cursor-pointer ${
              activePanelTab === 'chat' ? 'text-white shadow-xs' : `${theme.textMuted} hover:opacity-85`
            }`}
            style={activePanelTab === 'chat' ? { backgroundColor: theme.swatch } : undefined}
          >
            <ChatCircleText size={14} weight={activePanelTab === 'chat' ? 'fill' : 'regular'} />
            <span>{isVi ? 'Thảo luận' : 'Discussion'}</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={activePanelTab === 'notes'}
            data-testid="chat-tab-notes"
            onClick={() => setActivePanelTab('notes')}
            className={`inline-flex items-center justify-center gap-1.5 rounded-lg py-1.5 text-xs font-bold transition-all cursor-pointer ${
              activePanelTab === 'notes' ? 'text-white shadow-xs' : `${theme.textMuted} hover:opacity-85`
            }`}
            style={activePanelTab === 'notes' ? { backgroundColor: theme.swatch } : undefined}
          >
            <ListChecks size={14} weight="bold" />
            <span>{isVi ? 'Đánh giá & Bình chọn' : 'Reviews & Votes'}</span>
          </button>
        </div>
      </header>

      {/* 2. Collapsible Pinned Decision + Integrated Member Opinions Strip */}
      <div className={`shrink-0 space-y-1.5 border-b px-3.5 py-2 ${theme.subBarBg}`}>
        {/* Pinned Note (Compact 1-line when empty, expanded when pinned) */}
        <div
          data-testid="focus-pinned-note"
          className={`rounded-field border transition-all ${
            pinnedTextClean || isEditingNote
              ? 'border-amber-500/45 bg-amber-500/12 px-2.5 py-1.5'
              : `border-dashed ${theme.borderClass} px-2.5 py-1 hover:border-amber-500/50`
          }`}
        >
          {isEditingNote ? (
            <div className="space-y-1.5">
              <div className="flex items-center justify-between text-[11px] font-bold text-amber-500">
                <span className="inline-flex items-center gap-1">
                  <PushPin size={12} weight="fill" aria-hidden="true" />
                  <span>{isVi ? 'GHIM LƯU Ý NHÓM' : 'PINNED NOTE'}</span>
                </span>
                <span className={`tabular-nums ${theme.textMuted}`}>
                  {unicodeLength(noteDraft)}/{MAX_NOTE_CHARS}
                </span>
              </div>
              <textarea
                rows={2}
                value={noteDraft}
                onChange={(e) => setNoteDraft(sliceUnicode(e.target.value, MAX_NOTE_CHARS))}
                placeholder={t('workspace.discussion.pinnedNotePlaceholder')}
                className={`w-full resize-none rounded-field border px-2.5 py-1.5 text-caption focus:outline-none ${theme.composerPillBg}`}
                autoFocus
              />
              {noteError && <p className="text-[11px] text-rose-500">{noteError}</p>}
              <div className="flex items-center justify-end gap-1.5">
                {pinnedTextClean && (
                  <button
                    type="button"
                    disabled={isSavingNote}
                    onClick={() => void handleClearNote(false)}
                    className="mr-auto text-[11px] font-semibold text-rose-500 hover:underline cursor-pointer"
                  >
                    {isVi ? 'Bỏ ghim' : 'Unpin'}
                  </button>
                )}
                <button
                  type="button"
                  disabled={isSavingNote}
                  onClick={() => setIsEditingNote(false)}
                  className={`rounded-field px-2 py-1 text-[11px] font-semibold ${theme.textMuted} hover:opacity-80 cursor-pointer`}
                >
                  {t('common.cancel')}
                </button>
                <button
                  type="button"
                  disabled={isSavingNote}
                  onClick={() => void handleSaveNote()}
                  className="inline-flex items-center gap-1 rounded-field px-2.5 py-1 text-[11px] font-bold text-white disabled:opacity-50 cursor-pointer"
                  style={{ backgroundColor: theme.swatch }}
                >
                  <Check size={12} weight="bold" aria-hidden="true" />
                  <span>{t('common.save')}</span>
                </button>
              </div>
            </div>
          ) : pinnedTextClean ? (
            <div className="flex items-start justify-between gap-2">
              <div className="min-w-0 flex-1">
                <p className="inline-flex items-center gap-1 text-[10px] font-bold uppercase tracking-wide text-amber-500">
                  <PushPin size={11} weight="fill" aria-hidden="true" />
                  <span>{isVi ? 'Đã ghim' : 'Pinned'}</span>
                </p>
                <p className={`mt-0.5 whitespace-pre-wrap break-words text-caption font-medium ${theme.textPrimary}`}>
                  {pinnedTextClean}
                </p>
              </div>
              <div className="flex shrink-0 items-center gap-0.5">
                <button
                  type="button"
                  onClick={startEditingNote}
                  title={t('common.edit')}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-field text-amber-500 hover:bg-amber-500/20 cursor-pointer"
                >
                  <PencilSimple size={13} aria-hidden="true" />
                </button>
                <button
                  type="button"
                  onClick={() => void handleClearNote(false)}
                  title={isVi ? 'Tắt ghim' : 'Unpin'}
                  className="inline-flex h-6 w-6 items-center justify-center rounded-field text-amber-500 hover:bg-rose-500/20 hover:text-rose-500 cursor-pointer"
                >
                  <X size={13} aria-hidden="true" />
                </button>
              </div>
            </div>
          ) : (
            <button
              type="button"
              onClick={startEditingNote}
              className={`flex w-full items-center gap-1.5 text-left text-[11px] font-medium transition-colors cursor-pointer ${theme.textMuted} hover:opacity-90`}
            >
              <PushPin size={12} className="shrink-0 text-amber-500" aria-hidden="true" />
              <span className="truncate">
                {isVi ? 'Ghim lưu ý chung cho quán này...' : 'Pin a shared note for this place...'}
              </span>
            </button>
          )}
        </div>

      </div>

      {/* 3. Main Body: Tab Đánh giá & Bình chọn OR Tab Thảo luận */}
      {activePanelTab === 'notes' ? (
        <div
          data-testid="chat-notes-tab-body"
          className={`flex-1 min-h-0 overflow-y-auto px-3.5 py-3 space-y-3 ${theme.feedBg}`}
        >
          {/* 1. Interactive 3-Mode Group Vote Chart (Bar / Pie / Numbers) synced with ActivityCard & PlaceDetail */}
          {(() => {
            const likes = activeVenue.upvotes ?? 0;
            const dislikes = activeVenue.downvotes ?? 0;
            const total = likes + dislikes;
            const likePct = total > 0 ? Math.round((likes / total) * 100) : 0;
            const dislikePct = total > 0 ? 100 - likePct : 0;
            const radius = 32;
            const circumference = 2 * Math.PI * radius;
            const likeDash = total > 0 ? (likes / total) * circumference : 0;
            const dislikeDash = total > 0 ? (dislikes / total) * circumference : 0;

            return (
              <div
                data-testid="chat-notes-vote-sync"
                className={`rounded-2xl border p-3.5 space-y-3 ${theme.pollCard}`}
              >
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <p className="text-xs font-bold">
                      {isVi ? 'Bình chọn của nhóm' : 'Group votes'}
                    </p>
                    <p className={`text-[11px] tabular-nums ${theme.textMuted}`}>
                      {total > 0
                        ? isVi
                          ? `${total} lượt bình chọn`
                          : `${total} total votes`
                        : isVi
                          ? 'Chưa có lượt bình chọn nào'
                          : 'No votes yet'}
                    </p>
                  </div>

                  {/* 3-Mode Chart Switcher: Bar / Pie / Numbers */}
                  <div
                    className={`inline-flex items-center rounded-lg border p-0.5 text-[10px] font-bold ${theme.borderClass} bg-black/5`}
                    role="group"
                    aria-label={isVi ? 'Kiểu hiển thị đồ thị bình chọn' : 'Vote chart style'}
                  >
                    {(
                      [
                        { id: 'bar', label: isVi ? 'Cột' : 'Bar' },
                        { id: 'pie', label: isVi ? 'Tròn' : 'Pie' },
                        { id: 'numbers', label: isVi ? 'Số liệu' : 'Stats' },
                      ] as const
                    ).map((m) => {
                      const active = voteChartMode === m.id;
                      return (
                        <button
                          key={m.id}
                          type="button"
                          onClick={() => handleSelectVoteChartMode(m.id)}
                          className={`rounded-md px-2 py-1 transition-all cursor-pointer ${
                            active ? 'text-white shadow-xs' : `${theme.textMuted} hover:opacity-85`
                          }`}
                          style={active ? { backgroundColor: theme.swatch } : undefined}
                        >
                          {m.label}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Chart Visualization */}
                {voteChartMode === 'bar' && (
                  <div className="space-y-2">
                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-emerald-500">
                          ❤️ {isVi ? 'Muốn đi' : 'Want to go'}
                        </span>
                        <span className="font-bold tabular-nums">
                          {likes} <span className={`font-normal ${theme.textMuted}`}>({likePct}%)</span>
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/10">
                        <div
                          className="h-full rounded-full bg-emerald-500 transition-all duration-300"
                          style={{ width: `${likePct}%` }}
                        />
                      </div>
                    </div>

                    <div className="space-y-1">
                      <div className="flex items-center justify-between text-xs">
                        <span className="font-semibold text-rose-500">
                          👎 {isVi ? 'Không chọn' : 'Pass'}
                        </span>
                        <span className="font-bold tabular-nums">
                          {dislikes} <span className={`font-normal ${theme.textMuted}`}>({dislikePct}%)</span>
                        </span>
                      </div>
                      <div className="h-2.5 w-full overflow-hidden rounded-full bg-black/10">
                        <div
                          className="h-full rounded-full bg-rose-500 transition-all duration-300"
                          style={{ width: `${dislikePct}%` }}
                        />
                      </div>
                    </div>
                  </div>
                )}

                {voteChartMode === 'pie' && (
                  <div className="flex items-center justify-around gap-4 py-1">
                    <div className="relative h-24 w-24 shrink-0">
                      <svg viewBox="0 0 84 84" className="h-full w-full -rotate-90">
                        <circle
                          cx="42"
                          cy="42"
                          r={radius}
                          fill="none"
                          stroke="currentColor"
                          strokeOpacity="0.12"
                          strokeWidth="12"
                        />
                        {total > 0 && (
                          <>
                            <circle
                              cx="42"
                              cy="42"
                              r={radius}
                              fill="none"
                              stroke="#10b981"
                              strokeWidth="12"
                              strokeDasharray={`${likeDash} ${circumference}`}
                              strokeLinecap="butt"
                            />
                            <circle
                              cx="42"
                              cy="42"
                              r={radius}
                              fill="none"
                              stroke="#f43f5e"
                              strokeWidth="12"
                              strokeDasharray={`${dislikeDash} ${circumference}`}
                              strokeDashoffset={-likeDash}
                              strokeLinecap="butt"
                            />
                          </>
                        )}
                      </svg>
                      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center">
                        <span className="text-sm font-extrabold tabular-nums">{total}</span>
                        <span className={`text-[9px] uppercase ${theme.textMuted}`}>vote</span>
                      </div>
                    </div>
                    <div className="space-y-2 text-xs">
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-emerald-500" />
                        <span className="font-semibold">{isVi ? 'Muốn đi:' : 'Like:'}</span>
                        <span className="font-bold tabular-nums">
                          {likes} ({likePct}%)
                        </span>
                      </div>
                      <div className="flex items-center gap-2">
                        <span className="h-2.5 w-2.5 rounded-full bg-rose-500" />
                        <span className="font-semibold">{isVi ? 'Không chọn:' : 'Pass:'}</span>
                        <span className="font-bold tabular-nums">
                          {dislikes} ({dislikePct}%)
                        </span>
                      </div>
                    </div>
                  </div>
                )}

                {voteChartMode === 'numbers' && (
                  <div className="grid grid-cols-3 gap-2 text-center">
                    <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/10 px-2 py-2">
                      <p className="text-[10px] font-semibold text-emerald-500">
                        ❤️ {isVi ? 'Muốn đi' : 'Like'}
                      </p>
                      <p className="mt-0.5 text-base font-extrabold tabular-nums">{likes}</p>
                    </div>
                    <div className="rounded-xl border border-rose-500/25 bg-rose-500/10 px-2 py-2">
                      <p className="text-[10px] font-semibold text-rose-500">
                        👎 {isVi ? 'Không' : 'Pass'}
                      </p>
                      <p className="mt-0.5 text-base font-extrabold tabular-nums">{dislikes}</p>
                    </div>
                    <div className={`rounded-xl border px-2 py-2 ${theme.borderClass} bg-black/5`}>
                      <p className={`text-[10px] font-semibold ${theme.textMuted}`}>
                        {isVi ? 'Tỉ lệ ủng hộ' : 'Approval'}
                      </p>
                      <p className="mt-0.5 text-base font-extrabold tabular-nums">{likePct}%</p>
                    </div>
                  </div>
                )}

                {/* Synced Interactive Like / Dislike Buttons */}
                <div className={`flex items-center justify-between border-t pt-2.5 ${theme.borderClass}`}>
                  <span className={`text-[11px] font-medium ${theme.textMuted}`}>
                    {isVi ? 'Bình chọn của bạn:' : 'Your vote:'}
                  </span>
                  <VoteButtons
                    variant="heart"
                    roomId={roomId}
                    placeId={activeVenue.id}
                    upvotes={likes}
                    downvotes={dislikes}
                    score={activeVenue.score ?? 0}
                    currentUserVote={activeVenue.current_user_vote ?? 0}
                  />
                </div>
              </div>
            );
          })()}

          {/* 2. Live 2-Way Synced Friend Star Reviews (1 editable review per user, synced with PlaceDetail) */}
          {activeReviewKey && (
            <div data-testid="chat-notes-reviews-sync">
              <InternalReviews key={activeReviewKey} externalKey={activeReviewKey} />
            </div>
          )}
        </div>
      ) : (
      <>
      <div
        ref={feedRef}
        onScroll={handleFeedScroll}
        className={`relative flex-1 min-h-0 overflow-y-auto overflow-x-hidden px-3.5 py-3 space-y-1.5 ${theme.feedBg}`}
      >
        {isHistoryLoading && folded.visibleMessages.length === 0 ? (
          <div className={`space-y-3 py-6 text-center text-caption ${theme.textMuted}`}>
            {t('workspace.discussion.loadingFeed')}
          </div>
        ) : historyError ? (
          <div className="rounded-card border border-rose-500/35 bg-rose-500/10 p-3 text-center space-y-2">
            <p className="text-caption text-rose-500">{historyError}</p>
            {onRetryHistory && (
              <button
                type="button"
                onClick={onRetryHistory}
                className="rounded-field bg-surface px-3 py-1 text-caption font-semibold text-ink hover:bg-surface-2"
              >
                {t('common.retry')}
              </button>
            )}
          </div>
        ) : folded.visibleMessages.length === 0 ? (
          /* Centered Venue Cover Photo Frame (no sparkle logo!) + Icebreakers */
          <div className="flex h-full flex-col items-center justify-center px-2 py-4 text-center">
            <div
              data-testid="chat-venue-cover"
              className={`relative mb-3 w-full max-w-[270px] aspect-[16/10] overflow-hidden rounded-2xl border shadow-sm ${theme.borderClass}`}
            >
              {venueCoverPhoto && !coverPhotoFailed ? (
                <img
                  src={venueCoverPhoto}
                  alt={activeVenue.name}
                  loading="lazy"
                  onError={() => setCoverPhotoFailed(true)}
                  className="h-full w-full object-cover"
                />
              ) : venueEmbedUrl ? (
                <iframe
                  title={activeVenue.name}
                  src={venueEmbedUrl}
                  loading="lazy"
                  referrerPolicy="no-referrer-when-downgrade"
                  className="h-full w-full border-0"
                />
              ) : (
                <div
                  className={`flex h-full w-full flex-col items-center justify-center gap-1.5 px-4 text-center ${
                    isLightChatSurface
                      ? 'bg-gradient-to-br from-slate-100 to-slate-200/80 text-slate-600'
                      : 'bg-gradient-to-br from-slate-800/90 to-slate-900 text-slate-300'
                  }`}
                >
                  <ImageSquare size={32} weight="duotone" className="opacity-65" aria-hidden="true" />
                  <span className="text-xs font-semibold">
                    {isVi ? 'Chưa có ảnh chụp cho quán này' : 'No venue photo available yet'}
                  </span>
                  <span className="text-[10px] opacity-70">
                    {isVi ? 'Bạn có thể xem ảnh trực tiếp trên Google Maps' : 'View photos directly on Google Maps'}
                  </span>
                </div>
              )}
              <a
                href={googleMapsPlaceUrl(activeVenue)}
                target="_blank"
                rel="noopener noreferrer"
                className="absolute bottom-2 right-2 inline-flex items-center gap-1 rounded-full bg-black/65 px-2.5 py-1 text-[10px] font-semibold text-white backdrop-blur-sm transition-colors hover:bg-black/80"
              >
                <MapPin size={11} weight="fill" />
                <span>{isVi ? 'Ảnh trên Google Maps ↗' : 'Photos on Google Maps ↗'}</span>
              </a>
            </div>
            <p className={`text-body font-bold ${theme.textPrimary}`}>
              {isVi
                ? `Cả nhóm nghĩ sao về ${activeVenue.name}?`
                : `What does everyone think about ${activeVenue.name}?`}
            </p>
            <p className={`mt-1 text-caption ${theme.textMuted}`}>
              {isVi
                ? 'Chọn nhanh một câu gợi ý bên dưới, gửi ảnh hoặc tạo bình chọn 1 chạm!'
                : 'Pick a quick starter below, share a photo, or launch a 1-tap poll!'}
            </p>

            <div className="mt-4 grid w-full max-w-sm grid-cols-1 gap-2">
              {icebreakers.map((ib, idx) => {
                const text = isVi ? ib.labelVi : ib.labelEn;
                return (
                  <button
                    key={idx}
                    type="button"
                    onClick={() => handleSendIcebreaker(`${ib.emoji} ${text}`)}
                    className={`flex items-center gap-2.5 rounded-card border px-3 py-2 text-left text-caption font-medium transition-all hover:-translate-y-0.5 active:scale-98 cursor-pointer ${theme.otherBubble}`}
                  >
                    <span className="text-base leading-none">{ib.emoji}</span>
                    <span className="flex-1">{text}</span>
                    <PaperPlaneTilt size={13} className="shrink-0 opacity-60" />
                  </button>
                );
              })}
            </div>
          </div>
        ) : (
          folded.visibleMessages.map((msg, idx) => {
            const rich = decodeRichPayload(msg.content);
            const isRecalled = folded.recalledIds.has(msg.id);

            // Legacy moved notice
            if (rich?.t === 'moved_notice') {
              return (
                <div
                  key={msg.id}
                  className={`my-1 flex items-center justify-center gap-1.5 rounded-full border px-3 py-1 text-[11px] ${theme.borderClass} ${theme.textMuted}`}
                >
                  <span>
                    <strong>{msg.senderName}</strong>{' '}
                    {isVi
                      ? `đã chuyển 1 tin nhắn sang "${rich.targetVenueName}"`
                      : `moved a message to "${rich.targetVenueName}"`}
                  </span>
                  <button
                    type="button"
                    onClick={() => openVenue(rich.targetVenueId)}
                    className="inline-flex items-center gap-0.5 font-bold underline cursor-pointer"
                  >
                    <span>{isVi ? 'Xem' : 'View'}</span>
                    <ArrowRight size={11} />
                  </button>
                </div>
              );
            }

            const isOwn = Boolean(currentMemberId && msg.senderId === currentMemberId);
            const prevMsg = idx > 0 ? folded.visibleMessages[idx - 1] : null;
            const prevRich = prevMsg ? decodeRichPayload(prevMsg.content) : null;
            const isGroupedWithPrev =
              Boolean(prevMsg) &&
              prevRich?.t !== 'moved_notice' &&
              prevMsg?.senderId === msg.senderId &&
              Math.abs(Date.parse(msg.createdAt) - Date.parse(prevMsg.createdAt)) <= GROUP_WINDOW_MS;

            const senderMember = memberMap.get(msg.senderId);
            const visibleText = extractVisibleText(msg.content);
            const isCurrentlyPinned =
              !isRecalled && Boolean(pinnedTextClean) && pinnedTextClean === sliceUnicode(visibleText.trim(), MAX_NOTE_CHARS);
            const linkPreview =
              isRecalled || rich?.t === 'poll' || rich?.t === 'image'
                ? null
                : extractLinkPreview(visibleText);
            const timeMention =
              isRecalled || rich?.t === 'poll' || rich?.t === 'image'
                ? null
                : extractMentionedTimeMinute(visibleText);
            const msgReactions = isRecalled ? [] : (folded.reactionsByMessage[msg.id] ?? []);
            const isBigThumb = !isRecalled && !rich && visibleText.trim() === '👍';

            return (
              <div
                key={msg.id}
                data-msg-row
                data-own={isOwn ? '1' : undefined}
                onMouseEnter={placeMsgToolbar}
                onFocus={placeMsgToolbar}
                onMouseLeave={(e) => {
                  delete e.currentTarget.dataset.tbhide;
                }}
                className={`group relative flex items-end gap-2 ${
                  isOwn ? 'flex-row-reverse' : 'flex-row'
                } ${isGroupedWithPrev ? '!mt-2' : '!mt-3'}`}
              >
                {!isOwn && (
                  <div className="w-7 shrink-0">
                    {!isGroupedWithPrev && (
                      <CharacterAvatar
                        name={msg.senderName}
                        avatarUrl={senderMember?.avatar_url}
                        fallbackSeed={msg.senderId}
                        size={28}
                      />
                    )}
                  </div>
                )}

                <div className={`flex max-w-[82%] flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                  {!isGroupedWithPrev && (
                    <div
                      className={`mb-0.5 flex items-center gap-1.5 px-1 text-[11px] ${
                        isOwn ? 'flex-row-reverse' : 'flex-row'
                      }`}
                    >
                      {!isOwn && (
                        <span className={`font-bold ${senderColorClass(msg.senderId, isLightChatSurface)}`}>
                          {msg.senderName}
                        </span>
                      )}
                      <span className={`tabular-nums ${theme.textMuted}`}>
                        {formatMessageTime(msg.createdAt)}
                      </span>
                    </div>
                  )}

                  {/* Forward target venue picker */}
                  {forwardMenuMsgId === msg.id && otherVenues.length > 0 && (
                    <div className="mb-1.5 flex flex-wrap items-center gap-1 rounded-card border border-line bg-surface p-2 text-[11px] text-ink shadow-md">
                      <span className="font-semibold text-ink-2">
                        {isVi ? 'Chuyển tiếp đến:' : 'Forward to:'}
                      </span>
                      {otherVenues.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          onClick={() => handleForwardMessage(msg, v)}
                          className="rounded-full border border-line bg-surface-2 px-2 py-0.5 font-semibold text-ink hover:border-accent-text hover:bg-accent-soft hover:text-accent-text cursor-pointer"
                        >
                          ↪ {v.name}
                        </button>
                      ))}
                    </div>
                  )}

                  <div data-msg-anchor className={`relative flex max-w-full flex-col ${isOwn ? 'items-end' : 'items-start'}`}>
                    {/* Message Content Body */}
                    {isRecalled ? (
                      <div className={`rounded-2xl px-3 py-1.5 text-xs ${theme.recalledBubble}`}>
                        {isVi
                          ? `${msg.senderName} đã thu hồi một tin nhắn`
                          : `${msg.senderName} unsent a message`}
                      </div>
                    ) : isBigThumb ? (
                      <div className="px-1 py-0.5 text-3xl leading-none select-none">👍</div>
                    ) : rich?.t === 'poll' ? (
                      <div className={`w-full min-w-[230px] max-w-[300px] rounded-2xl border p-3 space-y-2 ${theme.pollCard}`}>
                        <div className="flex items-start gap-1.5">
                          <ChartBar size={15} weight="fill" className="mt-0.5 shrink-0" style={{ color: theme.swatch }} />
                          <p className="text-caption font-bold leading-snug">{rich.question}</p>
                        </div>
                        <div className="space-y-1.5">
                          {rich.options.map((opt) => {
                            const pollState = folded.pollStateById[rich.pollId];
                            const voters = pollState?.votesByOption[opt.id] ?? [];
                            const total = pollState?.totalVotes ?? 0;
                            const pct = total > 0 ? Math.round((voters.length / total) * 100) : 0;
                            const votedByMe = Boolean(currentMemberId && voters.includes(currentMemberId));

                            return (
                              <button
                                key={opt.id}
                                type="button"
                                onClick={() => handleVotePoll(rich.pollId, opt.id)}
                                className={`relative w-full overflow-hidden rounded-field border px-2.5 py-1.5 text-left transition-all cursor-pointer ${
                                  votedByMe
                                    ? 'border-current font-bold'
                                    : `${theme.borderClass} hover:opacity-90`
                                }`}
                              >
                                <div
                                  className="pointer-events-none absolute inset-y-0 left-0 opacity-20 transition-all duration-300"
                                  style={{ width: `${pct}%`, backgroundColor: theme.swatch }}
                                />
                                <div className="relative flex items-center justify-between gap-2 text-caption">
                                  <span className="truncate font-semibold">
                                    {votedByMe ? '✓ ' : ''}
                                    {opt.label}
                                  </span>
                                  <span className="shrink-0 text-[11px] font-bold tabular-nums opacity-80">
                                    {voters.length} ({pct}%)
                                  </span>
                                </div>
                              </button>
                            );
                          })}
                        </div>
                        <p className={`text-[10px] tabular-nums ${theme.textMuted}`}>
                          {(folded.pollStateById[rich.pollId]?.totalVotes ?? 0)}{' '}
                          {isVi ? 'lượt bình chọn · Bấm để chọn' : 'votes · Tap to vote'}
                        </p>
                      </div>
                    ) : rich?.t === 'image' ? (
                      <div
                        className={`overflow-hidden rounded-2xl p-1.5 ${
                          isOwn ? theme.ownBubble : theme.otherBubble
                        }`}
                      >
                        <ChatImageBubble
                          src={imagePayloadSrc(rich)}
                          alt={rich.caption || (isVi ? `Ảnh của ${msg.senderName}` : `Photo from ${msg.senderName}`)}
                          thumb={safeImageThumb(rich)}
                          size={imagePayloadSize(rich)}
                          onOpen={() => setViewerKey(msg.id)}
                          openLabel={isVi ? 'Mở ảnh' : 'Open photo'}
                          failedLabel={isVi ? 'Không tải được ảnh' : 'Image unavailable'}
                        />
                        {rich.caption && (
                          <p className="mt-1.5 px-1.5 pb-0.5 text-caption whitespace-pre-wrap break-words">
                            {renderRichText(rich.caption, isOwn)}
                          </p>
                        )}
                      </div>
                    ) : (
                      <div
                        className={`rounded-2xl px-3.5 py-2 text-caption leading-relaxed transition-all ${
                          isOwn
                            ? `${theme.ownBubble} ${isGroupedWithPrev ? 'rounded-tr-md' : 'rounded-br-md'}`
                            : `${theme.otherBubble} ${isGroupedWithPrev ? 'rounded-tl-md' : 'rounded-bl-md'}`
                        }`}
                      >
                        {/* Forwarded Header */}
                        {rich?.t === 'forward' && (
                          <p className={`mb-1 flex items-center gap-1 text-[10px] font-semibold ${isOwn ? 'text-white/80' : theme.textMuted}`}>
                            <ShareNetwork size={11} />
                            <span>
                              {isVi
                                ? `Chuyển tiếp từ ${rich.fromVenueName}`
                                : `Forwarded from ${rich.fromVenueName}`}
                            </span>
                          </p>
                        )}

                        {/* Personal Opinion Badge */}
                        {rich?.t === 'opinion' && (
                          <div className="mb-1 flex items-center gap-1.5">
                            <span
                              className={`inline-flex items-center gap-1 rounded-full px-2 py-0.5 text-[10px] font-bold ${
                                isOwn
                                  ? 'bg-white/20 text-white'
                                  : OPINION_MOODS[rich.mood].badgeClass
                              }`}
                            >
                              <span>{OPINION_MOODS[rich.mood].emoji}</span>
                              <span>
                                {isVi ? 'Ý kiến:' : 'Opinion:'}{' '}
                                {isVi ? OPINION_MOODS[rich.mood].labelVi : OPINION_MOODS[rich.mood].labelEn}
                              </span>
                            </span>
                          </div>
                        )}

                        {/* Quoted Reply Preview */}
                        {rich?.t === 'reply' && (
                          <div
                            className={`mb-1.5 rounded-lg border-l-2 px-2 py-1 text-[11px] ${
                              isOwn
                                ? 'border-white/60 bg-black/15 text-white/90'
                                : 'border-current/40 bg-black/5 opacity-85'
                            }`}
                          >
                            <p className="font-bold">{rich.replyTo.senderName}</p>
                            <p className="truncate opacity-85">{rich.replyTo.snippet}</p>
                          </div>
                        )}

                        {/* Main Text */}
                        <p className="whitespace-pre-wrap break-words font-normal">
                          {renderRichText(visibleText, isOwn)}
                        </p>

                        {/* Direct Image URL Preview OR Compact Link Preview */}
                        {linkPreview && (
                          linkPreview.isDirectImage ? (
                            <button
                              type="button"
                              onClick={() => setViewerKey(`${msg.id}:link`)}
                              className="mt-2 block overflow-hidden rounded-xl cursor-zoom-in"
                            >
                              <img
                                src={linkPreview.url}
                                alt={linkPreview.label}
                                className="max-h-52 max-w-[230px] rounded-xl object-cover"
                              />
                            </button>
                          ) : (
                            <a
                              href={linkPreview.url}
                              target="_blank"
                              rel="noopener noreferrer"
                              className={`mt-2 flex items-center gap-2 rounded-field border px-2.5 py-1.5 text-[11px] font-semibold transition-colors ${
                                isOwn
                                  ? 'border-white/25 bg-black/15 text-white hover:bg-black/25'
                                  : `${theme.borderClass} bg-black/5 hover:opacity-85`
                              }`}
                            >
                              <LinkSimple size={14} className="shrink-0" />
                              <span className="truncate">{linkPreview.label}</span>
                              <span className="ml-auto shrink-0 opacity-70">↗</span>
                            </a>
                          )
                        )}

                        {/* Message-to-Schedule Time Suggestion Chip */}
                        {timeMention && activeScheduleItem && (
                          <button
                            type="button"
                            onClick={() => void handleApplyTimeToSchedule(timeMention.minute, timeMention.label)}
                            className={`mt-2 inline-flex items-center gap-1 rounded-full border px-2.5 py-0.5 text-[11px] font-semibold transition-all active:scale-95 cursor-pointer ${
                              isOwn
                                ? 'border-white/30 bg-white/15 text-white hover:bg-white/25'
                                : `${theme.borderClass} bg-black/5 hover:opacity-85`
                            }`}
                          >
                            <Clock size={12} weight="bold" />
                            <span>
                              {isVi
                                ? `Áp giờ ${timeMention.label} vào lịch?`
                                : `Set schedule to ${timeMention.label}?`}
                            </span>
                          </button>
                        )}
                      </div>
                    )}

                    {/* Thanh thao tác khi rê chuột: khối dọc 2 cột (emoji | trả lời·chuyển·ghim·thu hồi) ở rìa đối diện
                        bong bóng (phía giữa khung chat), đè nhẹ lên mép bên — không che chữ/ảnh/react của chính tin đó,
                        không chiếm chỗ trong luồng. Mặc định canh giữa bong bóng; `placeMsgToolbar` đổi sang canh
                        trên/dưới khi sát mép khung chat. Bấm xong thì ẩn (`dismissMsgToolbar`) tới khi chuột rời tin;
                        lúc ẩn khung vẫn giữ con trỏ (nút thì không bấm được) để tin bên dưới không bật thanh của nó. */}
                    {!isRecalled && (
                      <div
                        data-msg-toolbar
                        onClick={dismissMsgToolbar}
                        className={`pointer-events-none absolute top-1/2 z-20 flex -translate-y-1/2 scale-90 items-stretch gap-0.5 rounded-2xl border border-line bg-surface p-1 text-ink opacity-0 shadow-float transition duration-150 ease-out motion-reduce:transition-none group-hover:pointer-events-auto group-hover:scale-100 group-hover:opacity-100 group-hover:delay-75 focus-within:pointer-events-auto focus-within:scale-100 focus-within:opacity-100 group-data-[tb=top]:top-0 group-data-[tb=top]:translate-y-0 group-data-[tb=bottom]:top-auto group-data-[tb=bottom]:bottom-0 group-data-[tb=bottom]:translate-y-0 group-data-[tbhide]:!scale-90 group-data-[tbhide]:!opacity-0 group-data-[tbhide]:[&_button]:pointer-events-none ${
                          isOwn ? 'right-full -mr-2 origin-right flex-row-reverse' : 'left-full -ml-2 origin-left flex-row'
                        }`}
                      >
                        <div className="flex flex-col gap-0.5">
                        {QUICK_REACTIONS.slice(0, 5).map((emoji) => (
                          <button
                            key={emoji}
                            type="button"
                            onClick={() => handleToggleReaction(msg.id, emoji)}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-sm transition-transform hover:scale-125 hover:bg-surface-2 cursor-pointer"
                            title={emoji}
                          >
                            {emoji}
                          </button>
                        ))}
                        </div>
                        <span className="my-1 w-px self-stretch bg-line" aria-hidden="true" />
                        <div className="flex flex-col justify-center gap-0.5">
                        <button
                          type="button"
                          onClick={() => {
                            setReplyTo({
                              id: msg.id,
                              senderName: msg.senderName,
                              snippet: visibleText.slice(0, 70),
                            });
                            textareaRef.current?.focus();
                          }}
                          title={isVi ? 'Trả lời' : 'Reply'}
                          className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-2 hover:bg-surface-2 hover:text-ink cursor-pointer"
                        >
                          <ArrowUUpLeft size={13} />
                        </button>
                        {otherVenues.length > 0 && rich?.t !== 'poll' && rich?.t !== 'image' && (
                          <button
                            type="button"
                            onClick={() =>
                              setForwardMenuMsgId((cur) => (cur === msg.id ? null : msg.id))
                            }
                            title={isVi ? 'Chuyển tiếp tin nhắn' : 'Forward message'}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-2 hover:bg-accent-soft hover:text-accent-text cursor-pointer"
                          >
                            <ShareNetwork size={13} />
                          </button>
                        )}
                        {rich?.t !== 'image' && (
                          <button
                            type="button"
                            onClick={() => void handleTogglePinMessage(visibleText)}
                            title={
                              isCurrentlyPinned
                                ? isVi
                                  ? 'Bỏ ghim trên cùng'
                                  : 'Unpin message'
                                : isVi
                                  ? 'Ghim lên đầu khung chat'
                                  : 'Pin to top'
                            }
                            className={`inline-flex h-6 w-6 items-center justify-center rounded-full transition-colors cursor-pointer ${
                              isCurrentlyPinned
                                ? 'bg-amber-500/20 text-amber-500 hover:bg-amber-500/30'
                                : 'text-ink-2 hover:bg-amber-500/15 hover:text-amber-500'
                            }`}
                          >
                            <PushPin size={13} weight={isCurrentlyPinned ? 'fill' : 'regular'} />
                          </button>
                        )}
                        {isOwn && (
                          <button
                            type="button"
                            onClick={() => handleRecallMessage(msg)}
                            title={isVi ? 'Thu hồi tin nhắn' : 'Unsend message'}
                            className="inline-flex h-6 w-6 items-center justify-center rounded-full text-ink-2 hover:bg-rose-500/20 hover:text-rose-500 cursor-pointer"
                          >
                            <Trash size={13} />
                          </button>
                        )}
                        </div>
                      </div>
                    )}
                  </div>

                  {/* Reaction Pills Row */}
                  {msgReactions.length > 0 && (
                    <div className="mt-1 flex flex-wrap gap-1 px-1">
                      {msgReactions.map((r) => {
                        const mine = Boolean(currentMemberId && r.userIds.includes(currentMemberId));
                        return (
                          <button
                            key={r.emoji}
                            type="button"
                            onClick={() => handleToggleReaction(msg.id, r.emoji)}
                            className={`inline-flex items-center gap-1 rounded-full border px-1.5 py-0.5 text-[11px] font-semibold transition-transform hover:scale-110 active:scale-95 cursor-pointer ${
                              mine
                                ? 'border-transparent text-white shadow-xs'
                                : `${theme.otherBubble}`
                            }`}
                            style={mine ? { backgroundColor: theme.swatch } : undefined}
                          >
                            <span>{r.emoji}</span>
                            <span className="tabular-nums">{r.userIds.length}</span>
                          </button>
                        );
                      })}
                    </div>
                  )}
                </div>
              </div>
            );
          })
        )}

        {/* Live Typing Indicator */}
        {showTyping && (
          <div className={`flex items-center gap-2 pt-1 text-[11px] ${theme.textMuted}`}>
            <span className="inline-flex gap-0.5">
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.2s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current [animation-delay:-0.1s]" />
              <span className="h-1.5 w-1.5 animate-bounce rounded-full bg-current" />
            </span>
            <span>
              <strong>{typingMember?.nickname}</strong> {isVi ? 'đang nhập...' : 'is typing...'}
            </span>
          </div>
        )}

        {folded.visibleMessages.length > 0 && otherSeenMembers.length > 0 && (
          <div className={`flex items-center justify-end gap-1 pt-1 text-[10px] ${theme.textMuted}`}>
            <span>{isVi ? 'Trong phòng:' : 'In room:'}</span>
            <div className="flex -space-x-1">
              {otherSeenMembers.map((m) => (
                <div key={m.id} title={m.nickname} className="rounded-full ring-1 ring-black/15">
                  <CharacterAvatar name={m.nickname} avatarUrl={m.avatar_url} fallbackSeed={m.id} size={20} />
                </div>
              ))}
            </div>
          </div>
        )}

        {showNewMsgJump && (
          <button
            type="button"
            onClick={() => {
              if (feedRef.current) feedRef.current.scrollTop = feedRef.current.scrollHeight;
              setShowNewMsgJump(false);
            }}
            className="sticky bottom-2 left-1/2 -translate-x-1/2 rounded-full px-3 py-1 text-caption font-bold text-white shadow-float cursor-pointer"
            style={{ backgroundColor: theme.swatch }}
          >
            ↓ {t('workspace.discussion.newMessagesJump')}
          </button>
        )}
      </div>

      {/* 4. Smart Context Banner, Poll/Opinion Creators, Mentions & Messenger-Style Composer */}
      <div className={`shrink-0 border-t px-3 py-2.5 space-y-2 ${theme.composerAreaBg}`}>
        {/* Smart Context Guard: Comparison vs Mismatch (Carries draft ONLY, never auto-sends!) */}
        {showSmartBanner && primaryMismatchVenue && (
          <div
            data-testid="focus-mismatch-banner"
            className={`rounded-card border p-2.5 text-caption space-y-2 ${
              mismatchResult.isComparison
                ? 'border-sky-500/40 bg-sky-500/10'
                : 'border-amber-500/45 bg-amber-500/12'
            }`}
          >
            {mismatchResult.isComparison ? (
              <div className="flex flex-wrap items-center justify-between gap-2">
                <span className="text-xs font-medium">
                  ⚖️{' '}
                  {isVi
                    ? `Đang so sánh với ${primaryMismatchVenue.name}`
                    : `Comparing with ${primaryMismatchVenue.name}`}
                </span>
                <button
                  type="button"
                  onClick={() => handleCreateComparisonPoll(primaryMismatchVenue.name)}
                  className="inline-flex items-center gap-1 rounded-full px-2.5 py-1 text-[11px] font-bold text-white cursor-pointer"
                  style={{ backgroundColor: theme.swatch }}
                >
                  <ChartBar size={12} weight="fill" />
                  <span>{isVi ? 'Tạo bình chọn 2 quán?' : 'Create 2-place poll?'}</span>
                </button>
              </div>
            ) : (
              <>
                <p className="text-xs font-medium">
                  💡{' '}
                  {isVi
                    ? `Bạn đang nhắc tới "${primaryMismatchVenue.name}" trong phòng "${activeVenue.name}".`
                    : `You mentioned "${primaryMismatchVenue.name}" while inside "${activeVenue.name}".`}
                </p>
                <div className="flex flex-wrap items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      handleSwitchCarryDraft(primaryMismatchVenue.id, primaryMismatchVenue.name)
                    }
                    className="inline-flex items-center gap-1 rounded-full px-3 py-1 text-[11px] font-bold text-white shadow-xs cursor-pointer"
                    style={{ backgroundColor: theme.swatch }}
                  >
                    <ArrowRight size={12} weight="bold" />
                    <span>
                      {isVi
                        ? `Chuyển sang ${primaryMismatchVenue.name}`
                        : `Switch to ${primaryMismatchVenue.name}`}
                    </span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setDismissedMismatchDraft(draft)}
                    className={`rounded-full border px-2.5 py-1 text-[11px] font-semibold cursor-pointer ${theme.borderClass} ${theme.textMuted}`}
                  >
                    {isVi ? `Ở lại ${activeVenue.name}` : `Stay in ${activeVenue.name}`}
                  </button>
                </div>
              </>
            )}
          </div>
        )}

        {/* Inline Poll Creator */}
        {pollOpen && (
          <form
            onSubmit={handleCreatePoll}
            className={`rounded-card border p-2.5 space-y-2 ${theme.pollCard}`}
          >
            <div className="flex items-center justify-between">
              <span className="inline-flex items-center gap-1 text-xs font-bold">
                <ChartBar size={14} weight="fill" style={{ color: theme.swatch }} />
                <span>{isVi ? 'Tạo bình chọn nhanh' : 'Create quick poll'}</span>
              </span>
              <button type="button" onClick={() => setPollOpen(false)} className={theme.textMuted}>
                <X size={14} />
              </button>
            </div>
            <input
              type="text"
              value={pollQuestion}
              onChange={(e) => setPollQuestion(e.target.value)}
              placeholder={isVi ? 'VD: Gọi lẩu Thái hay lẩu Nấm?' : 'e.g. Spicy or Mushroom hotpot?'}
              className={`h-8 w-full rounded-field border px-2.5 text-caption focus:outline-none ${theme.composerPillBg}`}
              autoFocus
            />
            <div className="space-y-1.5">
              {pollOptions.map((opt, idx) => (
                <input
                  key={idx}
                  type="text"
                  value={opt}
                  onChange={(e) => {
                    const next = [...pollOptions];
                    next[idx] = e.target.value;
                    setPollOptions(next);
                  }}
                  placeholder={`${isVi ? 'Lựa chọn' : 'Option'} ${idx + 1}`}
                  className={`h-7 w-full rounded-field border px-2.5 text-caption focus:outline-none ${theme.composerPillBg}`}
                />
              ))}
            </div>
            <div className="flex items-center justify-between gap-2">
              {pollOptions.length < 4 ? (
                <button
                  type="button"
                  onClick={() => setPollOptions((prev) => [...prev, ''])}
                  className="inline-flex items-center gap-1 text-[11px] font-semibold hover:underline cursor-pointer"
                  style={{ color: theme.swatch }}
                >
                  <Plus size={12} weight="bold" />
                  <span>{isVi ? 'Thêm lựa chọn' : 'Add option'}</span>
                </button>
              ) : (
                <span />
              )}
              <button
                type="submit"
                disabled={!pollQuestion.trim() || pollOptions.filter((o) => o.trim()).length < 2}
                className="rounded-full px-3 py-1 text-xs font-bold text-white disabled:opacity-40 cursor-pointer"
                style={{ backgroundColor: theme.swatch }}
              >
                {isVi ? 'Tạo poll' : 'Post poll'}
              </button>
            </div>
          </form>
        )}

        {/* Emoji Picker Popover */}
        {emojiOpen && (
          <div className="grid grid-cols-8 gap-1 rounded-card border border-line bg-surface p-2 text-ink shadow-float">
            {EMOJI_PICKER_LIST.map((em) => (
              <button
                key={em}
                type="button"
                onClick={() => {
                  handleDraftChange(draft + em);
                  textareaRef.current?.focus();
                }}
                className="inline-flex h-8 w-8 items-center justify-center rounded-field text-base transition-transform hover:scale-125 hover:bg-surface-2 cursor-pointer"
              >
                {em}
              </button>
            ))}
          </div>
        )}

        {/* @Member / #Venue Mention Autocomplete */}
        {mentionItems.length > 0 && (
          <div className="rounded-card border border-line bg-surface p-1.5 text-ink shadow-float">
            <p className="px-2 py-0.5 text-[10px] font-bold uppercase text-ink-3">
              {isVi ? 'Nhắc thành viên (@) hoặc quán khác (#)' : 'Mention member (@) or venue (#)'}
            </p>
            <ul className="space-y-0.5">
              {mentionItems.map((item) => (
                <li key={`${item.kind}-${item.id}`}>
                  <button
                    type="button"
                    onClick={() => insertMention(item.insert)}
                    className="flex w-full items-center justify-between rounded-field px-2 py-1 text-left text-caption font-medium text-ink hover:bg-accent-soft hover:text-accent-text cursor-pointer"
                  >
                    <span>
                      {item.kind === 'member' ? '@' : '#'}
                      {item.label}
                    </span>
                    <span className="text-[10px] text-ink-3">
                      {item.kind === 'member'
                        ? isVi
                          ? 'Thành viên'
                          : 'Member'
                        : isVi
                          ? 'Quán'
                          : 'Venue'}
                    </span>
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}

        {/* Active Reply Quote Bar */}
        {replyTo && (
          <div className={`flex items-center justify-between gap-2 rounded-field border-l-2 px-2.5 py-1.5 text-[11px] ${theme.otherBubble}`}>
            <div className="min-w-0 flex-1">
              <span className="font-bold">
                {isVi ? `Đang trả lời ${replyTo.senderName}` : `Replying to ${replyTo.senderName}`}
              </span>
              <p className="truncate opacity-80">{replyTo.snippet}</p>
            </div>
            <button type="button" onClick={() => setReplyTo(null)} className="opacity-70 hover:opacity-100">
              <X size={13} />
            </button>
          </div>
        )}

        {lastSendError && (
          <p className="text-[11px] font-medium text-rose-500">{lastSendError.message}</p>
        )}

        {/* Hidden Image File Input */}
        <input
          ref={fileInputRef}
          type="file"
          accept="image/*"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            if (file) void handleImageFile(file);
            e.target.value = '';
          }}
        />

        {/* Messenger-Style Composer Bar: [Image][Poll][Opinion]  [  Aa ...  😊 ]  [👍 / SendIcon] */}
        <div className="flex items-end gap-1.5">
          {/* Left Quick Action Icons */}
          <div className="flex shrink-0 items-center gap-0.5 pb-1">
            <button
              type="button"
              disabled={uploadingImage}
              onClick={() => fileInputRef.current?.click()}
              title={uploadingImage ? (isVi ? 'Đang gửi ảnh…' : 'Sending photo…') : isVi ? 'Gửi ảnh' : 'Send photo'}
              aria-label={uploadingImage ? (isVi ? 'Đang gửi ảnh' : 'Sending photo') : isVi ? 'Gửi ảnh' : 'Send photo'}
              aria-busy={uploadingImage}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer disabled:cursor-wait disabled:opacity-60 ${theme.textMuted} hover:bg-black/10`}
            >
              {uploadingImage ? (
                <CircleNotch size={18} weight="bold" className="animate-spin" aria-hidden="true" />
              ) : (
                <ImageSquare size={18} weight="bold" />
              )}
            </button>
            <button
              type="button"
              onClick={() => {
                setPollOpen((v) => !v);
                setEmojiOpen(false);
              }}
              title={isVi ? 'Tạo bình chọn nhanh' : 'Create quick poll'}
              className={`inline-flex h-8 w-8 items-center justify-center rounded-full transition-colors cursor-pointer ${
                pollOpen ? 'text-white' : `${theme.textMuted} hover:bg-black/10`
              }`}
              style={pollOpen ? { backgroundColor: theme.swatch } : undefined}
            >
              <ChartBar size={17} weight="bold" />
            </button>
          </div>

          {/* Center Pill Input with Inline Emoji Picker Icon */}
          <div className={`flex flex-1 items-end gap-1 rounded-full border px-3 py-1 transition-all ${theme.composerPillBg}`}>
            <textarea
              ref={textareaRef}
              rows={1}
              data-testid="focus-chat-input"
              value={draft}
              onChange={(e) => handleDraftChange(e.target.value)}
              onPaste={(e) => {
                const items = e.clipboardData?.items;
                if (!items) return;
                for (let i = 0; i < items.length; i += 1) {
                  if (items[i].type.startsWith('image/')) {
                    const file = items[i].getAsFile();
                    if (file) {
                      e.preventDefault();
                      void handleImageFile(file);
                    }
                    break;
                  }
                }
              }}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !e.shiftKey) {
                  e.preventDefault();
                  handleSubmitMessage();
                }
              }}
              placeholder="Aa"
              className="max-h-24 min-h-[30px] flex-1 resize-none bg-transparent py-1 text-caption placeholder:opacity-55 focus:outline-none"
            />
            <button
              type="button"
              onClick={() => {
                setEmojiOpen((v) => !v);
                setPollOpen(false);
              }}
              title="Emoji"
              className="mb-0.5 inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full text-base transition-transform hover:scale-110 cursor-pointer"
            >
              😊
            </button>
          </div>

          {/* Right Corner: Messenger-style Quick 👍 when empty, Send Arrow Icon when typing */}
          {hasDraft ? (
            <button
              type="button"
              data-testid="focus-chat-send"
              disabled={!canSend}
              onClick={handleSubmitMessage}
              aria-label={t('workspace.discussion.send')}
              title={t('workspace.discussion.send')}
              className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-white shadow-sm transition-transform hover:scale-105 active:scale-95 disabled:opacity-40 cursor-pointer"
              style={{ backgroundColor: theme.swatch }}
            >
              <PaperPlaneTilt size={17} weight="fill" aria-hidden="true" />
            </button>
          ) : (
            <button
              type="button"
              data-testid="focus-chat-quick-emoji"
              disabled={cooldownRemainingMs > 0}
              onClick={handleQuickThumb}
              aria-label="👍"
              title={isVi ? 'Gửi nhanh 👍' : 'Send 👍'}
              className="mb-0.5 inline-flex h-9 w-9 shrink-0 items-center justify-center rounded-full text-xl transition-transform hover:scale-115 active:scale-90 disabled:opacity-40 cursor-pointer"
            >
              👍
            </button>
          )}
        </div>
      </div>
      </>
      )}

      {/* Trình xem ảnh toàn màn hình (phóng to, kéo, ←/→ trong chat của quán này) */}
      {viewerIndex >= 0 && (
        <ImageViewer
          images={viewerImages}
          index={viewerIndex}
          onIndexChange={(i) => setViewerKey(viewerImages[i]?.key ?? null)}
          onClose={() => setViewerKey(null)}
          labels={
            isVi
              ? {
                  dialog: 'Xem ảnh',
                  close: 'Đóng',
                  zoomIn: 'Phóng to',
                  zoomOut: 'Thu nhỏ',
                  prev: 'Ảnh trước',
                  next: 'Ảnh sau',
                  loadFailed: 'Không tải được ảnh',
                }
              : {
                  dialog: 'Image viewer',
                  close: 'Close',
                  zoomIn: 'Zoom in',
                  zoomOut: 'Zoom out',
                  prev: 'Previous image',
                  next: 'Next image',
                  loadFailed: 'Could not load image',
                }
          }
        />
      )}
    </div>
  );
};
