const TOKEN_KEY = 'tripper_member_token';
const LEGACY_TOKEN_KEY = 'didau_member_token';
const ROOM_CODE_KEY = 'tripper_room_code';
const LEGACY_ROOM_CODE_KEY = 'didau_room_code';
const ROOM_ID_KEY = 'tripper_room_id';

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

  clearAll(): void {
    try {
      const storage = getStorage();
      storage.removeItem(TOKEN_KEY);
      storage.removeItem(LEGACY_TOKEN_KEY);
      storage.removeItem(ROOM_CODE_KEY);
      storage.removeItem(LEGACY_ROOM_CODE_KEY);
      storage.removeItem(ROOM_ID_KEY);
    } catch {
      // Ignored
    }
  },
};
