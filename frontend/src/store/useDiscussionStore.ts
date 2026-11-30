import { create } from 'zustand';
import { discussionApi } from '../services/api/discussionApi';
import type {
  ChatErrorPayload,
  ChatMessage,
  ChatTag,
  NoteUpdatedPayload,
  VenueNoteState,
} from '../types';

export const FOCUS_PANEL_DEFAULT_WIDTH = 420;
export const FOCUS_PANEL_MIN_WIDTH = 320;
export const FOCUS_PANEL_MAX_WIDTH = 680;
export const SEND_COOLDOWN_MS = 1500;

const PANEL_WIDTH_STORAGE_KEY = 'tripper.focus.panelWidth.v1';

function readCursorStorageKey(roomId: string, userId: string): string {
  return `tripper.focus.read.v1.${roomId}.${userId}`;
}

export function clampPanelWidth(width: number, maxWidth = FOCUS_PANEL_MAX_WIDTH): number {
  const upper = Math.max(FOCUS_PANEL_MIN_WIDTH, Math.min(FOCUS_PANEL_MAX_WIDTH, maxWidth));
  if (!Number.isFinite(width)) return Math.min(FOCUS_PANEL_DEFAULT_WIDTH, upper);
  return Math.max(FOCUS_PANEL_MIN_WIDTH, Math.min(upper, Math.round(width)));
}

function loadSavedPanelWidth(): number {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return FOCUS_PANEL_DEFAULT_WIDTH;
    const raw = window.localStorage.getItem(PANEL_WIDTH_STORAGE_KEY);
    if (!raw) return FOCUS_PANEL_DEFAULT_WIDTH;
    const parsed = Number(raw);
    return clampPanelWidth(parsed);
  } catch {
    return FOCUS_PANEL_DEFAULT_WIDTH;
  }
}

function savePanelWidth(width: number): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(PANEL_WIDTH_STORAGE_KEY, String(width));
  } catch {
    // Fallback in-memory when localStorage unavailable
  }
}

function loadReadCursors(roomId: string, userId: string): Record<string, number> {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return {};
    const raw = window.localStorage.getItem(readCursorStorageKey(roomId, userId));
    if (!raw) return {};
    const parsed = JSON.parse(raw) as unknown;
    if (!parsed || typeof parsed !== 'object') return {};
    const out: Record<string, number> = {};
    for (const [k, v] of Object.entries(parsed as Record<string, unknown>)) {
      if (typeof v === 'number' && Number.isFinite(v) && v >= 0) {
        out[k] = v;
      }
    }
    return out;
  } catch {
    return {};
  }
}

function saveReadCursors(roomId: string, userId: string, cursors: Record<string, number>): void {
  try {
    if (typeof window === 'undefined' || !window.localStorage) return;
    window.localStorage.setItem(readCursorStorageKey(roomId, userId), JSON.stringify(cursors));
  } catch {
    // Fallback in-memory
  }
}

function parseTimestampMs(iso: string | null | undefined): number {
  if (!iso) return 0;
  const ms = Date.parse(iso);
  return Number.isNaN(ms) ? 0 : ms;
}

function computeUnreadMap(
  messagesByVenue: Record<string, ChatMessage[]>,
  cursors: Record<string, number>,
  currentUserId: string | null,
  activeChatVenueId: string | null,
): Record<string, number> {
  const unread: Record<string, number> = {};
  for (const [venueId, msgs] of Object.entries(messagesByVenue)) {
    if (venueId === activeChatVenueId) {
      unread[venueId] = 0;
      continue;
    }
    const cursor = cursors[venueId] ?? 0;
    let count = 0;
    for (const msg of msgs) {
      if (currentUserId && msg.senderId === currentUserId) continue;
      if (parseTimestampMs(msg.createdAt) > cursor) count += 1;
    }
    unread[venueId] = Math.max(0, Math.min(count, msgs.length));
  }
  return unread;
}

interface PendingSendMeta {
  venueId: string;
  draft: string;
  tag: ChatTag | null;
}

export interface DiscussionStoreState {
  // FocusDiscussionState (Spec 2.2)
  activeChatVenueId: string | null;
  panelWidth: number;
  isZoomed: boolean;
  unreadCountsByVenue: Record<string, number>;

  // DiscussionDataState (Spec 2.2)
  messagesByVenue: Record<string, ChatMessage[]>;
  notesByVenue: Record<string, VenueNoteState>;
  isHistoryLoading: boolean;
  historyError: string | null;
  draftByVenue: Record<string, string>;
  selectedTagByVenue: Record<string, ChatTag | null>;
  isSending: boolean;
  sendCooldownUntil: number | null;

  // Internal lifecycle metadata
  loadedRoomId: string | null;
  currentUserId: string | null;
  lastReadAtByVenue: Record<string, number>;
  lastSendError: { code: string; message: string } | null;
  pendingSends: Record<string, PendingSendMeta>;
  isSavingNoteByVenue: Record<string, boolean>;

  // Actions
  initRoomHistory: (roomId: string, userId: string | null, force?: boolean) => Promise<void>;
  openVenue: (venueId: string) => void;
  closePanel: () => void;
  setZoomed: (zoomed: boolean) => void;
  setPanelWidth: (width: number, maxWidth?: number) => void;
  setDraft: (venueId: string, text: string) => void;
  setSelectedTag: (venueId: string, tag: ChatTag | null) => void;
  markSendStarted: (venueId: string, clientMessageId: string, draft: string, tag: ChatTag | null) => void;
  receiveChatMessage: (msg: ChatMessage) => void;
  receiveNoteUpdated: (payload: NoteUpdatedPayload) => void;
  handleChatError: (payload: ChatErrorPayload) => void;
  saveVenueNote: (roomId: string, venueId: string, content: string) => Promise<boolean>;
  handleVenueRemoved: (venueId: string) => void;
  syncReadCursorsFromStorage: () => void;
  clearSendError: () => void;
  resetRoom: () => void;
}

export const useDiscussionStore = create<DiscussionStoreState>((set, get) => ({
  activeChatVenueId: null,
  panelWidth: loadSavedPanelWidth(),
  isZoomed: false,
  unreadCountsByVenue: {},

  messagesByVenue: {},
  notesByVenue: {},
  isHistoryLoading: false,
  historyError: null,
  draftByVenue: {},
  selectedTagByVenue: {},
  isSending: false,
  sendCooldownUntil: null,

  loadedRoomId: null,
  currentUserId: null,
  lastReadAtByVenue: {},
  lastSendError: null,
  pendingSends: {},
  isSavingNoteByVenue: {},

  initRoomHistory: async (roomId, userId, force = false) => {
    const state = get();
    if (!force && state.loadedRoomId === roomId && !state.historyError) {
      if (userId && state.currentUserId !== userId) {
        set({ currentUserId: userId });
      }
      return;
    }

    const isSwitchingRoom = state.loadedRoomId !== null && state.loadedRoomId !== roomId;
    set({
      isHistoryLoading: true,
      historyError: null,
      loadedRoomId: roomId,
      currentUserId: userId,
      ...(isSwitchingRoom
        ? {
            activeChatVenueId: null,
            isZoomed: false,
            messagesByVenue: {},
            notesByVenue: {},
            unreadCountsByVenue: {},
            draftByVenue: {},
            selectedTagByVenue: {},
            pendingSends: {},
            lastSendError: null,
          }
        : {}),
    });

    try {
      const response = await discussionApi.getRoomMessages(roomId, 150);
      const grouped: Record<string, ChatMessage[]> = {};
      for (const msg of response.messages) {
        if (!grouped[msg.targetId]) grouped[msg.targetId] = [];
        grouped[msg.targetId].push(msg);
      }

      // Ensure notes map keys also exist in grouped map
      for (const vid of Object.keys(response.notesByVenue)) {
        if (!grouped[vid]) grouped[vid] = [];
      }

      const nowMs = Date.now();
      const savedCursors = userId ? loadReadCursors(roomId, userId) : {};
      const nextCursors: Record<string, number> = { ...savedCursors };
      let cursorsDirty = false;

      // Baseline rule (Spec 2.10): venues without a saved cursor get baseline at first load time
      // so old history is not marked unread on initial visit; realtime messages arriving after count.
      for (const vid of Object.keys(grouped)) {
        if (nextCursors[vid] === undefined) {
          const latestMsgMs = grouped[vid].reduce(
            (max, m) => Math.max(max, parseTimestampMs(m.createdAt)),
            0,
          );
          nextCursors[vid] = Math.max(nowMs, latestMsgMs);
          cursorsDirty = true;
        }
      }
      if (cursorsDirty && userId) {
        saveReadCursors(roomId, userId, nextCursors);
      }

      const activeId = get().activeChatVenueId;
      const unread = computeUnreadMap(grouped, nextCursors, userId, activeId);

      set({
        messagesByVenue: grouped,
        notesByVenue: response.notesByVenue,
        lastReadAtByVenue: nextCursors,
        unreadCountsByVenue: unread,
        isHistoryLoading: false,
        historyError: null,
      });
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to load discussion history';
      set({
        isHistoryLoading: false,
        historyError: message,
      });
    }
  },

  openVenue: (venueId) => {
    const state = get();
    const msgs = state.messagesByVenue[venueId] ?? [];
    const latestMs = msgs.reduce((max, m) => Math.max(max, parseTimestampMs(m.createdAt)), 0);
    const cursor = Math.max(Date.now(), latestMs);
    const nextCursors = { ...state.lastReadAtByVenue, [venueId]: cursor };

    if (state.loadedRoomId && state.currentUserId) {
      saveReadCursors(state.loadedRoomId, state.currentUserId, nextCursors);
    }

    set({
      activeChatVenueId: venueId,
      lastReadAtByVenue: nextCursors,
      unreadCountsByVenue: {
        ...state.unreadCountsByVenue,
        [venueId]: 0,
      },
      lastSendError: null,
    });
  },

  closePanel: () => {
    set({ activeChatVenueId: null, isZoomed: false });
  },

  setZoomed: (zoomed) => {
    set({ isZoomed: zoomed });
  },

  setPanelWidth: (width, maxWidth) => {
    const clamped = clampPanelWidth(width, maxWidth);
    savePanelWidth(clamped);
    set({ panelWidth: clamped });
  },

  setDraft: (venueId, text) => {
    set((s) => ({
      draftByVenue: { ...s.draftByVenue, [venueId]: text },
    }));
  },

  setSelectedTag: (venueId, tag) => {
    set((s) => ({
      selectedTagByVenue: { ...s.selectedTagByVenue, [venueId]: tag },
    }));
  },

  markSendStarted: (venueId, clientMessageId, draft, tag) => {
    const cooldownUntil = Date.now() + SEND_COOLDOWN_MS;
    set((s) => ({
      isSending: true,
      sendCooldownUntil: cooldownUntil,
      lastSendError: null,
      pendingSends: {
        ...s.pendingSends,
        [clientMessageId]: { venueId, draft, tag },
      },
    }));
  },

  receiveChatMessage: (msg) => {
    set((s) => {
      const existing = s.messagesByVenue[msg.targetId] ?? [];
      // Deduplicate by id or clientMessageId
      const isDuplicate = existing.some(
        (m) => m.id === msg.id || (msg.clientMessageId && m.clientMessageId === msg.clientMessageId),
      );
      const nextList = isDuplicate ? existing : [...existing, msg];

      const isFromSelf = Boolean(s.currentUserId && msg.senderId === s.currentUserId);
      const isPendingAck = Boolean(msg.clientMessageId && s.pendingSends[msg.clientMessageId]);
      const nextPending = { ...s.pendingSends };
      const nextDrafts = { ...s.draftByVenue };
      const nextTags = { ...s.selectedTagByVenue };

      if (msg.clientMessageId && nextPending[msg.clientMessageId]) {
        delete nextPending[msg.clientMessageId];
        // Clear draft & tag on server confirmation
        nextDrafts[msg.targetId] = '';
        nextTags[msg.targetId] = null;
      }

      const isActiveOpen = s.activeChatVenueId === msg.targetId;
      const nextCursors = { ...s.lastReadAtByVenue };
      const nextUnread = { ...s.unreadCountsByVenue };

      if (isActiveOpen) {
        const msgMs = Math.max(Date.now(), parseTimestampMs(msg.createdAt));
        nextCursors[msg.targetId] = msgMs;
        nextUnread[msg.targetId] = 0;
        if (s.loadedRoomId && s.currentUserId) {
          saveReadCursors(s.loadedRoomId, s.currentUserId, nextCursors);
        }
      } else if (!isFromSelf && !isDuplicate) {
        const prev = nextUnread[msg.targetId] ?? 0;
        nextUnread[msg.targetId] = Math.min(prev + 1, nextList.length);
      }

      return {
        messagesByVenue: {
          ...s.messagesByVenue,
          [msg.targetId]: nextList,
        },
        lastReadAtByVenue: nextCursors,
        unreadCountsByVenue: nextUnread,
        pendingSends: nextPending,
        draftByVenue: nextDrafts,
        selectedTagByVenue: nextTags,
        isSending: isPendingAck ? false : s.isSending,
        lastSendError: isPendingAck ? null : s.lastSendError,
      };
    });
  },

  receiveNoteUpdated: (payload) => {
    set((s) => ({
      notesByVenue: {
        ...s.notesByVenue,
        [payload.targetId]: {
          roomId: payload.roomId,
          venueId: payload.targetId,
          content: payload.content,
          updatedBy: payload.updatedBy,
          updatedAt: payload.updatedAt,
        },
      },
    }));
  },

  handleChatError: (payload) => {
    set((s) => {
      const nextPending = { ...s.pendingSends };
      if (payload.clientMessageId && nextPending[payload.clientMessageId]) {
        delete nextPending[payload.clientMessageId];
      }
      const nextCooldown =
        payload.retryAfterMs && payload.retryAfterMs > 0
          ? Date.now() + payload.retryAfterMs
          : s.sendCooldownUntil;

      return {
        isSending: false,
        pendingSends: nextPending,
        sendCooldownUntil: nextCooldown,
        lastSendError: { code: payload.code, message: payload.message },
      };
    });
  },

  saveVenueNote: async (roomId, venueId, content) => {
    const prevNote = get().notesByVenue[venueId];
    set((s) => ({
      isSavingNoteByVenue: { ...s.isSavingNoteByVenue, [venueId]: true },
      notesByVenue: {
        ...s.notesByVenue,
        [venueId]: {
          roomId,
          venueId,
          content: content.trim(),
          updatedBy: s.currentUserId,
          updatedAt: new Date().toISOString(),
        },
      },
    }));

    try {
      const saved = await discussionApi.updateVenueNote(roomId, venueId, content);
      set((s) => ({
        isSavingNoteByVenue: { ...s.isSavingNoteByVenue, [venueId]: false },
        notesByVenue: {
          ...s.notesByVenue,
          [venueId]: saved,
        },
      }));
      return true;
    } catch {
      // Rollback optimistic update on failure
      set((s) => ({
        isSavingNoteByVenue: { ...s.isSavingNoteByVenue, [venueId]: false },
        notesByVenue: {
          ...s.notesByVenue,
          [venueId]: prevNote ?? {
            venueId,
            content: '',
            updatedBy: null,
            updatedAt: null,
          },
        },
      }));
      return false;
    }
  },

  handleVenueRemoved: (venueId) => {
    set((s) => {
      const isRemovingActive = s.activeChatVenueId === venueId;
      return {
        activeChatVenueId: isRemovingActive ? null : s.activeChatVenueId,
        isZoomed: isRemovingActive ? false : s.isZoomed,
      };
    });
  },

  syncReadCursorsFromStorage: () => {
    const s = get();
    if (!s.loadedRoomId || !s.currentUserId) return;
    const cursors = loadReadCursors(s.loadedRoomId, s.currentUserId);
    const unread = computeUnreadMap(
      s.messagesByVenue,
      cursors,
      s.currentUserId,
      s.activeChatVenueId,
    );
    set({
      lastReadAtByVenue: cursors,
      unreadCountsByVenue: unread,
    });
  },

  clearSendError: () => set({ lastSendError: null }),

  resetRoom: () =>
    set({
      activeChatVenueId: null,
      isZoomed: false,
      unreadCountsByVenue: {},
      messagesByVenue: {},
      notesByVenue: {},
      isHistoryLoading: false,
      historyError: null,
      draftByVenue: {},
      selectedTagByVenue: {},
      isSending: false,
      sendCooldownUntil: null,
      loadedRoomId: null,
      lastReadAtByVenue: {},
      lastSendError: null,
      pendingSends: {},
      isSavingNoteByVenue: {},
    }),
}));
