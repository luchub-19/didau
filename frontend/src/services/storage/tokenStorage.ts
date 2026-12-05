const TOKEN_KEY = 'tripper_member_token';
const LEGACY_TOKEN_KEY = 'didau_member_token';
const ROOM_CODE_KEY = 'tripper_room_code';
const LEGACY_ROOM_CODE_KEY = 'didau_room_code';
const ROOM_ID_KEY = 'tripper_room_id';
const RECENT_ROOMS_PREFIX = 'tripper_recent_rooms_v1:';
const RECENT_ROOMS_KEYS_INDEX = 'tripper_recent_rooms_keys_v1';

export const MAX_RECENT_ROOMS = 6;

export interface RecentRoomEntry {
  roomId: string;
  roomCode: string;
  roomTitle: string;
  memberToken?: string | null;
  updatedAt: number;
}

function recentKeyFor(userKey?: string | null): string {
  const clean = userKey?.trim();
  return `${RECENT_ROOMS_PREFIX}${clean ? clean : 'guest'}`;
}

const memoryStore = new Map<string, string>();

function getStorage() {
  if (typeof window !== 'undefined' && window.localStorage) {
    return window.localStorage;
  }
  return {
    getItem: (key: string): string | null => memoryStore.get(key) ?? null,
    setItem: (key: string, value: string): void => {
      memoryStore.set(key, value);
    },
    removeItem: (key: string): void => {
      memoryStore.delete(key);
    },
  };
}

export const tokenStorage = {
  getToken(): string | null {
    try {
      const storage = getStorage();
      return storage.getItem(TOKEN_KEY) ?? storage.getItem(LEGACY_TOKEN_KEY);
    } catch {
      return null;
    }
  },

  setToken(token: string): void {
    try {
      getStorage().setItem(TOKEN_KEY, token);
    } catch {
      // Ignored
    }
  },

  clearToken(): void {
    try {
      const storage = getStorage();
      storage.removeItem(TOKEN_KEY);
      storage.removeItem(LEGACY_TOKEN_KEY);
    } catch {
      // Ignored
    }
  },

  hasToken(): boolean {
    return !!this.getToken();
  },

  getRoomCode(): string | null {
    try {
      const storage = getStorage();
      return storage.getItem(ROOM_CODE_KEY) ?? storage.getItem(LEGACY_ROOM_CODE_KEY);
    } catch {
      return null;
    }
  },

  setRoomCode(code: string): void {
    try {
      getStorage().setItem(ROOM_CODE_KEY, code);
    } catch {
      // Ignored
    }
  },

  getRoomId(): string | null {
    try {
      return getStorage().getItem(ROOM_ID_KEY);
    } catch {
      return null;
    }
  },

  setRoomId(roomId: string): void {
    try {
      getStorage().setItem(ROOM_ID_KEY, roomId);
    } catch {
      // Ignored
    }
  },

  /** Lấy tối đa 6 phòng gần đây nhất của từng tài khoản (hoặc `'guest'` nếu chưa đăng nhập). */
  getRecentRooms(userKey?: string | null): RecentRoomEntry[] {
    try {
      const storage = getStorage();
      const raw = storage.getItem(recentKeyFor(userKey));
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) {
          return parsed
            .filter(
              (item): item is RecentRoomEntry =>
                item != null &&
                typeof item === 'object' &&
                typeof item.roomCode === 'string' &&
                item.roomCode.trim().length > 0,
            )
            .sort((a, b) => (b.updatedAt ?? 0) - (a.updatedAt ?? 0))
            .slice(0, MAX_RECENT_ROOMS);
        }
      }
      // Tương thích ngược với phòng lưu đơn lẻ cũ (chỉ dùng cho guest hoặc khi chưa có danh sách)
      if (!userKey) {
        const legacyCode = this.getRoomCode();
        if (legacyCode) {
          return [
            {
              roomId: this.getRoomId() ?? '',
              roomCode: legacyCode,
              roomTitle: '',
              memberToken: this.getToken(),
              updatedAt: 0,
            },
          ];
        }
      }
      return [];
    } catch {
      return [];
    }
  },

  /** Ghi một phòng vào danh sách gần đây của user (tối đa 6 phòng, mới nhất lên đầu). */
  addRecentRoom(
    entry: Omit<RecentRoomEntry, 'updatedAt'>,
    userKey?: string | null,
  ): RecentRoomEntry[] {
    const cleanCode = entry.roomCode.trim().toUpperCase();
    if (!cleanCode) return this.getRecentRooms(userKey);
    try {
      const storage = getStorage();
      const key = recentKeyFor(userKey);
      const current = this.getRecentRooms(userKey).filter(
        (r) =>
          (entry.roomId ? r.roomId !== entry.roomId : true) &&
          r.roomCode.toUpperCase() !== cleanCode,
      );
      const next: RecentRoomEntry[] = [
        {
          roomId: entry.roomId,
          roomCode: cleanCode,
          roomTitle: entry.roomTitle.trim(),
          memberToken: entry.memberToken ?? this.getToken(),
          updatedAt: Date.now(),
        },
        ...current,
      ].slice(0, MAX_RECENT_ROOMS);
      storage.setItem(key, JSON.stringify(next));

      // Theo dõi danh sách key đã lưu để `clearAll()` dọn sạch khi reset
      const rawIdx = storage.getItem(RECENT_ROOMS_KEYS_INDEX);
      const idx: string[] = rawIdx ? (JSON.parse(rawIdx) as string[]) : [];
      if (!idx.includes(key)) {
        idx.push(key);
        storage.setItem(RECENT_ROOMS_KEYS_INDEX, JSON.stringify(idx));
      }
      return next;
    } catch {
      return [];
    }
  },

  removeRecentRoom(roomIdOrCode: string, userKey?: string | null): RecentRoomEntry[] {
    try {
      const storage = getStorage();
      const key = recentKeyFor(userKey);
      const target = roomIdOrCode.trim().toUpperCase();
      const next = this.getRecentRooms(userKey).filter(
        (r) => r.roomId !== roomIdOrCode && r.roomCode.toUpperCase() !== target,
      );
      storage.setItem(key, JSON.stringify(next));
      return next;
    } catch {
      return [];
    }
  },

  /** Xoá phiên phòng hiện tại và gỡ phòng khỏi danh sách gần đây (giữ nguyên các phòng khác). */
  clearCurrentRoom(roomId?: string, roomCode?: string, userKey?: string | null): void {
    try {
      const storage = getStorage();
      storage.removeItem(TOKEN_KEY);
      storage.removeItem(LEGACY_TOKEN_KEY);
      storage.removeItem(ROOM_CODE_KEY);
      storage.removeItem(LEGACY_ROOM_CODE_KEY);
      storage.removeItem(ROOM_ID_KEY);
      if (roomId) {
        this.removeRecentRoom(roomId, userKey);
        if (userKey) this.removeRecentRoom(roomId, null);
      }
      if (roomCode) {
        this.removeRecentRoom(roomCode, userKey);
        if (userKey) this.removeRecentRoom(roomCode, null);
      }
    } catch {
      // Ignored
    }
  },

  clearAll(): void {
    try {
      const storage = getStorage();
      storage.removeItem(TOKEN_KEY);
      storage.removeItem(LEGACY_TOKEN_KEY);
      storage.removeItem(ROOM_CODE_KEY);
      storage.removeItem(LEGACY_ROOM_CODE_KEY);
      storage.removeItem(ROOM_ID_KEY);
      const rawIdx = storage.getItem(RECENT_ROOMS_KEYS_INDEX);
      if (rawIdx) {
        const keys = JSON.parse(rawIdx) as string[];
        for (const k of keys) storage.removeItem(k);
        storage.removeItem(RECENT_ROOMS_KEYS_INDEX);
      }
      storage.removeItem(recentKeyFor(null));
    } catch {
      // Ignored
    }
  },
};
