/**
 * Rich Chat Codec (100% backward-compatible with plain-text RoomMessage.content).
 * Encodes structured interactive messages (replies, polls, poll votes, reactions,
 * forward, recall, images, member opinions) inside `content` using a compact prefix
 * so everything persists in PostgreSQL and syncs realtime over WebSocket.
 */
import type { ChatMessage, PlaceCategory } from '../types';
import { API_BASE } from '../config';

export const RICH_PREFIX = '[[TRIPPER_V2]]';

export interface ReplyPreview {
  id: string;
  senderName: string;
  snippet: string;
}

export interface PollOption {
  id: string;
  label: string;
}

export type OpinionMood = 'love' | 'thinking' | 'fire' | 'note';

/**
 * Ảnh trong chat. Bản mới: `id` trỏ tới ảnh lưu ở server (GET /api/v1/images/{id}), kèm `w`/`h` để giữ chỗ
 * đúng tỉ lệ và `thumb` (data URL ~24px) hiện mờ trong lúc tải. Bản cũ: `src` là data URL ~220px nằm ngay
 * trong tin nhắn — vẫn đọc được.
 */
export interface ImagePayload {
  t: 'image';
  id?: string;
  src?: string;
  w?: number;
  h?: number;
  thumb?: string;
  caption?: string;
}

export type RichPayload =
  | { t: 'reply'; replyTo: ReplyPreview; text: string }
  | { t: 'poll'; pollId: string; question: string; options: PollOption[] }
  | { t: 'poll_vote'; pollId: string; optionId: string }
  | { t: 'react'; messageId: string; emoji: string }
  | { t: 'recall'; messageId: string }
  | { t: 'forward'; fromVenueName: string; text: string }
  | ImagePayload
  | { t: 'opinion'; noteId?: string; mood: OpinionMood; text: string }
  | { t: 'opinion_edit'; noteId: string; mood: OpinionMood; text: string }
  | { t: 'opinion_delete'; noteId: string }
  | { t: 'moved_notice'; targetVenueId: string; targetVenueName: string; snippet: string; originalId?: string };

const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

// Ảnh kiểu cũ chỉ là data URL raster; chặn mọi thứ khác (vd. javascript:, svg) để không nhúng nội dung lạ.
function isSafeInlineImageSrc(src: string): boolean {
  return /^data:image\/(jpeg|png|webp);base64,/i.test(src);
}

/** URL đầy đủ của ảnh chat đã lưu ở server. */
export function chatImageUrl(id: string): string {
  return `${API_BASE}/api/v1/images/${id}`;
}

/** Ảnh mờ giữ chỗ: chỉ nhận data URL raster, ngược lại bỏ qua. */
export function safeImageThumb(p: ImagePayload): string | undefined {
  return typeof p.thumb === 'string' && isSafeInlineImageSrc(p.thumb) ? p.thumb : undefined;
}

/** Kích thước khai báo trong tin nhắn (chỉ dùng để giữ chỗ đúng tỉ lệ), bỏ qua nếu không hợp lệ. */
export function imagePayloadSize(p: ImagePayload): { w: number; h: number } | null {
  const ok = (n: unknown): n is number => typeof n === 'number' && Number.isFinite(n) && n > 0 && n <= 10000;
  return ok(p.w) && ok(p.h) ? { w: p.w, h: p.h } : null;
}

/** URL để hiển thị ảnh chat (bản mới theo id, bản cũ theo data URL). */
export function imagePayloadSrc(p: ImagePayload): string {
  if (p.id) return chatImageUrl(p.id);
  return p.src ?? '';
}

export function encodeRichPayload(payload: RichPayload): string {
  return `${RICH_PREFIX}${JSON.stringify(payload)}`;
}

export function decodeRichPayload(content: string): RichPayload | null {
  if (!content || !content.startsWith(RICH_PREFIX)) return null;
  try {
    const parsed = JSON.parse(content.slice(RICH_PREFIX.length)) as Partial<RichPayload>;
    if (!parsed || typeof parsed !== 'object' || typeof parsed.t !== 'string') return null;
    switch (parsed.t) {
      case 'reply':
        return typeof parsed.text === 'string' && parsed.replyTo ? (parsed as RichPayload) : null;
      case 'poll':
        return typeof parsed.pollId === 'string' &&
          typeof parsed.question === 'string' &&
          Array.isArray(parsed.options)
          ? (parsed as RichPayload)
          : null;
      case 'poll_vote':
        return typeof parsed.pollId === 'string' && typeof parsed.optionId === 'string'
          ? (parsed as RichPayload)
          : null;
      case 'react':
        return typeof parsed.messageId === 'string' && typeof parsed.emoji === 'string'
          ? (parsed as RichPayload)
          : null;
      case 'recall':
        return typeof parsed.messageId === 'string' ? (parsed as RichPayload) : null;
      case 'forward':
        return typeof parsed.fromVenueName === 'string' && typeof parsed.text === 'string'
          ? (parsed as RichPayload)
          : null;
      case 'image': {
        const img = parsed as Partial<ImagePayload>;
        if (typeof img.id === 'string' && UUID_RE.test(img.id)) return img as ImagePayload;
        return typeof img.src === 'string' && isSafeInlineImageSrc(img.src) ? (img as ImagePayload) : null;
      }
      case 'opinion':
        return typeof parsed.text === 'string' && typeof parsed.mood === 'string'
          ? (parsed as RichPayload)
          : null;
      case 'opinion_edit':
        return typeof parsed.noteId === 'string' &&
          typeof parsed.text === 'string' &&
          typeof parsed.mood === 'string'
          ? (parsed as RichPayload)
          : null;
      case 'opinion_delete':
        return typeof parsed.noteId === 'string' ? (parsed as RichPayload) : null;
      case 'moved_notice':
        return typeof parsed.targetVenueId === 'string' && typeof parsed.targetVenueName === 'string'
          ? (parsed as RichPayload)
          : null;
      default:
        return null;
    }
  } catch {
    return null;
  }
}

export function isHiddenEventMessage(content: string): boolean {
  const rich = decodeRichPayload(content);
  return (
    rich?.t === 'poll_vote' ||
    rich?.t === 'react' ||
    rich?.t === 'recall' ||
    rich?.t === 'opinion_edit' ||
    rich?.t === 'opinion_delete'
  );
}

export function extractVisibleText(content: string): string {
  const rich = decodeRichPayload(content);
  if (!rich) return content;
  if (rich.t === 'reply') return rich.text;
  if (rich.t === 'forward') return rich.text;
  if (rich.t === 'opinion') return rich.text;
  if (rich.t === 'poll') return rich.question;
  if (rich.t === 'image') return rich.caption || '[Ảnh]';
  if (rich.t === 'moved_notice') return rich.snippet;
  return '';
}

export interface AggregatedReaction {
  emoji: string;
  userIds: string[];
}

export interface AggregatedPollState {
  votesByOption: Record<string, string[]>;
  totalVotes: number;
}

export interface MemberOpinionEntry {
  noteId: string;
  messageId: string;
  senderId: string;
  senderName: string;
  mood: OpinionMood;
  text: string;
  createdAt: string;
  edited?: boolean;
}

export interface FoldedVenueChat {
  visibleMessages: ChatMessage[];
  reactionsByMessage: Record<string, AggregatedReaction[]>;
  pollStateById: Record<string, AggregatedPollState>;
  recalledIds: Set<string>;
  opinionsList: MemberOpinionEntry[];
  opinionsByMember: MemberOpinionEntry[];
}

/**
 * Folds raw chronological ChatMessage[] for a venue into:
 * - visibleMessages (excluding hidden react / poll_vote / recall / opinion_edit / opinion_delete events)
 * - reactionsByMessage (toggled per userId + emoji)
 * - pollStateById (latest vote per userId per pollId)
 * - recalledIds (messages unsent by their sender)
 * - opinionsList (all active personal notes & opinions, newest first)
 * - opinionsByMember (latest opinion per member for compact preview strip)
 */
export function foldVenueMessages(messages: readonly ChatMessage[]): FoldedVenueChat {
  const visibleMessages: ChatMessage[] = [];
  const reactSets: Record<string, Record<string, Set<string>>> = {};
  const pollUserChoice: Record<string, Record<string, string | null>> = {};
  const recalledIds = new Set<string>();
  const notesById = new Map<string, MemberOpinionEntry>();

  for (const msg of messages) {
    const rich = decodeRichPayload(msg.content);
    if (!rich) {
      visibleMessages.push(msg);
      continue;
    }
    if (rich.t === 'react') {
      const byEmoji = (reactSets[rich.messageId] ??= {});
      const users = (byEmoji[rich.emoji] ??= new Set<string>());
      if (users.has(msg.senderId)) {
        users.delete(msg.senderId);
      } else {
        users.add(msg.senderId);
      }
      continue;
    }
    if (rich.t === 'poll_vote') {
      const choices = (pollUserChoice[rich.pollId] ??= {});
      choices[msg.senderId] = choices[msg.senderId] === rich.optionId ? null : rich.optionId;
      continue;
    }
    if (rich.t === 'recall') {
      recalledIds.add(rich.messageId);
      continue;
    }
    if (rich.t === 'opinion_edit') {
      const existing = notesById.get(rich.noteId);
      if (existing && existing.senderId === msg.senderId) {
        existing.mood = rich.mood;
        existing.text = rich.text;
        existing.edited = true;
      }
      continue;
    }
    if (rich.t === 'opinion_delete') {
      const existing = notesById.get(rich.noteId);
      if (existing && existing.senderId === msg.senderId) {
        notesById.delete(rich.noteId);
        recalledIds.add(existing.messageId);
      }
      continue;
    }
    if (rich.t === 'opinion') {
      const noteId = rich.noteId || msg.id;
      notesById.set(noteId, {
        noteId,
        messageId: msg.id,
        senderId: msg.senderId,
        senderName: msg.senderName,
        mood: rich.mood,
        text: rich.text,
        createdAt: msg.createdAt,
      });
    }
    visibleMessages.push(msg);
  }

  // Remove recalled opinions
  for (const [noteId, op] of notesById.entries()) {
    if (recalledIds.has(op.messageId)) {
      notesById.delete(noteId);
    }
  }

  const opinionsList = Array.from(notesById.values()).reverse();
  const latestPerMember = new Map<string, MemberOpinionEntry>();
  for (const op of opinionsList) {
    if (!latestPerMember.has(op.senderId)) {
      latestPerMember.set(op.senderId, op);
    }
  }

  const reactionsByMessage: Record<string, AggregatedReaction[]> = {};
  for (const [msgId, byEmoji] of Object.entries(reactSets)) {
    const list: AggregatedReaction[] = [];
    for (const [emoji, users] of Object.entries(byEmoji)) {
      if (users.size > 0) {
        list.push({ emoji, userIds: Array.from(users) });
      }
    }
    if (list.length > 0) reactionsByMessage[msgId] = list;
  }

  const pollStateById: Record<string, AggregatedPollState> = {};
  for (const [pollId, choices] of Object.entries(pollUserChoice)) {
    const votesByOption: Record<string, string[]> = {};
    let totalVotes = 0;
    for (const [userId, optionId] of Object.entries(choices)) {
      if (!optionId) continue;
      (votesByOption[optionId] ??= []).push(userId);
      totalVotes += 1;
    }
    pollStateById[pollId] = { votesByOption, totalVotes };
  }

  return {
    visibleMessages,
    reactionsByMessage,
    pollStateById,
    recalledIds,
    opinionsList,
    opinionsByMember: Array.from(latestPerMember.values()),
  };
}

/** Extract first URL from text for compact Link Preview card */
const URL_REGEX = /https?:\/\/[^\s<>()]+/i;

export interface LinkPreviewInfo {
  url: string;
  host: string;
  label: string;
  isDirectImage: boolean;
}

export function extractLinkPreview(text: string): LinkPreviewInfo | null {
  const m = text.match(URL_REGEX);
  if (!m) return null;
  const raw = m[0].replace(/[.,!?;:]+$/, '');
  try {
    const u = new URL(raw);
    const host = u.hostname.replace(/^www\./, '');
    const isDirectImage = /\.(png|jpe?g|gif|webp)(\?.*)?$/i.test(u.pathname);
    let label = host;
    if (host.includes('google.com') || host.includes('goo.gl')) label = 'Google Maps';
    else if (host.includes('tiktok.com')) label = 'TikTok';
    else if (host.includes('facebook.com') || host.includes('fb.')) label = 'Facebook';
    else if (host.includes('instagram.com')) label = 'Instagram';
    else if (host.includes('shopeefood') || host.includes('foody')) label = 'ShopeeFood / Foody';
    return { url: raw, host, label, isDirectImage };
  } catch {
    return null;
  }
}

/** Detect explicit time mention like "19:30", "18h30", "20h" -> minutes from midnight */
const TIME_REGEX = /\b([01]?\d|2[0-3])\s*(?::|h|g)\s*([0-5]\d)?\b/i;

export function extractMentionedTimeMinute(text: string): { minute: number; label: string } | null {
  const m = text.match(TIME_REGEX);
  if (!m) return null;
  const hour = Number(m[1]);
  const min = m[2] ? Number(m[2]) : 0;
  if (hour < 6 && !m[0].includes(':')) return null;
  const minute = hour * 60 + min;
  if (minute < 0 || minute >= 1440) return null;
  const label = `${String(hour).padStart(2, '0')}:${String(min).padStart(2, '0')}`;
  return { minute, label };
}

/** Cạnh dài tối đa của ảnh chat sau khi thu nhỏ ở trình duyệt (đủ đọc chữ trên menu khi phóng to). */
export const CHAT_IMAGE_MAX_DIM = 1600;
/** Ảnh gốc lớn hơn mức này thì từ chối luôn, khỏi giải mã (ảnh điện thoại thường 3–8 MB). */
export const CHAT_IMAGE_MAX_SOURCE_BYTES = 25 * 1024 * 1024;
const CHAT_IMAGE_QUALITY = 0.85;
const THUMB_DIM = 24;

export interface PreparedChatImage {
  blob: Blob;
  w: number;
  h: number;
  thumb: string;
}

function loadImageFromFile(file: File): Promise<HTMLImageElement> {
  return new Promise((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      URL.revokeObjectURL(url);
      resolve(img);
    };
    img.onerror = () => {
      URL.revokeObjectURL(url);
      reject(new Error('DECODE_FAILED'));
    };
    img.src = url;
  });
}

function canvasToBlob(canvas: HTMLCanvasElement, type: string, quality: number): Promise<Blob | null> {
  return new Promise((resolve) => canvas.toBlob(resolve, type, quality));
}

/**
 * Thu ảnh về cạnh dài ≤ 1600px rồi mã hoá WebP (lùi JPEG nếu trình duyệt không mã hoá được WebP, vd. Safari cũ).
 * Vẽ lại qua canvas nên metadata EXIF (GPS) bị bỏ. Kèm `thumb` ~24px để hiện mờ trong lúc tải ảnh thật.
 */
export async function prepareChatImage(file: File): Promise<PreparedChatImage> {
  if (file.size > CHAT_IMAGE_MAX_SOURCE_BYTES) throw new Error('SOURCE_TOO_LARGE');
  const img = await loadImageFromFile(file);
  const srcW = img.naturalWidth || img.width;
  const srcH = img.naturalHeight || img.height;
  if (!srcW || !srcH) throw new Error('DECODE_FAILED');

  const scale = Math.min(1, CHAT_IMAGE_MAX_DIM / Math.max(srcW, srcH));
  const w = Math.max(1, Math.round(srcW * scale));
  const h = Math.max(1, Math.round(srcH * scale));
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext('2d');
  if (!ctx) throw new Error('CANVAS_UNAVAILABLE');
  // Nền trắng cho ảnh PNG trong suốt (JPEG không có kênh alpha)
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, w, h);
  ctx.imageSmoothingQuality = 'high';
  ctx.drawImage(img, 0, 0, w, h);

  let blob = await canvasToBlob(canvas, 'image/webp', CHAT_IMAGE_QUALITY);
  if (!blob || blob.type !== 'image/webp') {
    blob = await canvasToBlob(canvas, 'image/jpeg', CHAT_IMAGE_QUALITY);
  }
  if (!blob) throw new Error('ENCODE_FAILED');

  const tScale = THUMB_DIM / Math.max(w, h);
  const thumbCanvas = document.createElement('canvas');
  thumbCanvas.width = Math.max(1, Math.round(w * tScale));
  thumbCanvas.height = Math.max(1, Math.round(h * tScale));
  thumbCanvas.getContext('2d')?.drawImage(canvas, 0, 0, thumbCanvas.width, thumbCanvas.height);
  const thumb = thumbCanvas.toDataURL('image/jpeg', 0.6);

  return { blob, w, h, thumb };
}

export type ChatThemeId = 'webui' | 'dark' | 'light';

export interface ChatThemeConfig {
  id: ChatThemeId;
  labelVi: string;
  labelEn: string;
  swatch: string;
  panelBg: string;
  headerBg: string;
  feedBg: string;
  composerAreaBg: string;
  composerPillBg: string;
  textPrimary: string;
  textMuted: string;
  borderClass: string;
  ownBubble: string;
  otherBubble: string;
  recalledBubble: string;
  pollCard: string;
  subBarBg: string;
}

export const CHAT_THEMES: Record<ChatThemeId, ChatThemeConfig> = {
  webui: {
    id: 'webui',
    labelVi: 'Web UI',
    labelEn: 'Web UI',
    swatch: '#0f766e',
    panelBg: 'bg-surface text-ink',
    headerBg: 'bg-surface/95 border-line',
    feedBg: 'bg-bg/40',
    composerAreaBg: 'bg-surface border-line',
    composerPillBg: 'bg-surface-2 border-line text-ink',
    textPrimary: 'text-ink',
    textMuted: 'text-ink-3',
    borderClass: 'border-line',
    ownBubble: 'bg-teal-700 text-white shadow-sm',
    otherBubble: 'bg-surface-2 text-ink border border-line',
    recalledBubble: 'border border-dashed border-line bg-surface-2/50 text-ink-3 italic',
    pollCard: 'border-teal-600/40 bg-surface-2 text-ink',
    subBarBg: 'bg-surface-2/60 border-line/70',
  },
  dark: {
    id: 'dark',
    labelVi: 'Tối',
    labelEn: 'Dark',
    swatch: '#4f46e5',
    panelBg: 'bg-[#0b1120] text-slate-100',
    headerBg: 'bg-[#0f172a] border-slate-800',
    feedBg: 'bg-[radial-gradient(ellipse_at_top,_#1e1b4b_0%,_#0b1120_65%)]',
    composerAreaBg: 'bg-[#0f172a] border-slate-800',
    composerPillBg: 'bg-slate-800/90 border-slate-700 text-slate-100',
    textPrimary: 'text-slate-100',
    textMuted: 'text-slate-400',
    borderClass: 'border-slate-800',
    ownBubble: 'bg-indigo-600 text-white shadow-md shadow-indigo-950/40',
    otherBubble: 'bg-slate-800 text-slate-100 border border-slate-700/80',
    recalledBubble: 'border border-dashed border-slate-700 bg-slate-900/50 text-slate-400 italic',
    pollCard: 'border-indigo-500/40 bg-slate-900/90 text-slate-100',
    subBarBg: 'bg-slate-900/80 border-slate-800',
  },
  light: {
    id: 'light',
    labelVi: 'Sáng',
    labelEn: 'Light',
    swatch: '#2563eb',
    panelBg: 'bg-white text-slate-900',
    headerBg: 'bg-white border-slate-200',
    feedBg: 'bg-slate-50',
    composerAreaBg: 'bg-white border-slate-200',
    composerPillBg: 'bg-slate-100 border-slate-300 text-slate-900',
    textPrimary: 'text-slate-900',
    textMuted: 'text-slate-500',
    borderClass: 'border-slate-200',
    ownBubble: 'bg-blue-600 text-white shadow-sm',
    otherBubble: 'bg-white text-slate-900 border border-slate-200 shadow-xs',
    recalledBubble: 'border border-dashed border-slate-300 bg-slate-100 text-slate-500 italic',
    pollCard: 'border-blue-300 bg-white text-slate-900 shadow-xs',
    subBarBg: 'bg-slate-100/80 border-slate-200',
  },
};

export const QUICK_REACTIONS = ['❤️', '👍', '🤤', '😂', '🔥', '👎'] as const;
export const EMOJI_PICKER_LIST = [
  '😄', '😂', '🥰', '🤤', '😋', '🔥', '👍', '👏',
  '❤️', '💯', '🎉', '✨', '🍜', '🍔', '🍕', '🧋',
  '☕', '🍻', '🎬', '🎤', '🚗', '🛵', '⏰', '💸',
] as const;

export const OPINION_MOODS: Record<
  OpinionMood,
  { emoji: string; labelVi: string; labelEn: string; badgeClass: string }
> = {
  love: {
    emoji: '👍',
    labelVi: 'Rất thích',
    labelEn: 'Love it',
    badgeClass: 'bg-emerald-600/15 text-emerald-500 border-emerald-500/35',
  },
  fire: {
    emoji: '🔥',
    labelVi: 'Chốt luôn',
    labelEn: 'Must go',
    badgeClass: 'bg-amber-500/15 text-amber-500 border-amber-500/35',
  },
  thinking: {
    emoji: '🤔',
    labelVi: 'Cân nhắc',
    labelEn: 'Maybe',
    badgeClass: 'bg-sky-500/15 text-sky-500 border-sky-500/35',
  },
  note: {
    emoji: '📝',
    labelVi: 'Lưu ý',
    labelEn: 'Note',
    badgeClass: 'bg-violet-500/15 text-violet-400 border-violet-500/35',
  },
};

export interface IcebreakerItem {
  emoji: string;
  labelVi: string;
  labelEn: string;
}

export function getIcebreakers(category: PlaceCategory, isCinema: boolean): IcebreakerItem[] {
  if (isCinema) {
    return [
      { emoji: '🎬', labelVi: 'Xem phim gì & suất mấy giờ hợp lý?', labelEn: 'Which movie & showtime works best?' },
      { emoji: '🍿', labelVi: 'Ai đặt vé chung cho ngồi gần nhau?', labelEn: 'Who wants to book tickets together?' },
      { emoji: '💸', labelVi: 'Có mã giảm giá hay ưu đãi thành viên không?', labelEn: 'Any promo codes or discounts?' },
      { emoji: '🛵', labelVi: 'Gửi xe ở rạp có tiện không?', labelEn: 'Is parking convenient at the cinema?' },
    ];
  }
  if (category === 'DRINK') {
    return [
      { emoji: '🧋', labelVi: 'Quán này có món nước nào signature ngon?', labelEn: 'What are the signature drinks here?' },
      { emoji: '💸', labelVi: 'Giá nước tầm bao nhiêu một người?', labelEn: 'Roughly how much per person?' },
      { emoji: '⏰', labelVi: 'Ngồi trong nhà máy lạnh hay ngoài trời?', labelEn: 'Indoor AC or outdoor seating?' },
      { emoji: '🛵', labelVi: 'Chỗ gửi xe ở đây có rộng không?', labelEn: 'Is parking easy here?' },
    ];
  }
  return [
    { emoji: '🍲', labelVi: 'Gọi món gì ngon ở quán này?', labelEn: 'What dishes should we order here?' },
    { emoji: '💸', labelVi: 'Ước tính khoảng bao nhiêu/người?', labelEn: 'Roughly how much per person?' },
    { emoji: '⏰', labelVi: 'Mấy giờ đi đỡ đông, có cần đặt bàn trước không?', labelEn: 'Best time to go? Do we need a reservation?' },
    { emoji: '🛵', labelVi: 'Chỗ gửi xe ở đây thế nào?', labelEn: 'How is parking at this place?' },
  ];
}
