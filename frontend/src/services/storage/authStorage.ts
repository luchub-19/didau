export interface AuthUser {
  id: string;
  username: string;
  display_name: string | null;
  email?: string | null;
  avatar_url?: string | null;
  auth_provider?: string;
  role: string;
  is_active: boolean;
  created_at: string;
  updated_at: string;
  last_login_at: string | null;
}

const USER_TOKEN_KEY = 'tripper_user_token';
const USER_PROFILE_KEY = 'tripper_user_profile';
const ADMIN_TOKEN_KEY = 'tripper_admin_token';
const ADMIN_USERNAME_KEY = 'tripper_admin_username';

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

export const authStorage = {
  getUserToken(): string | null {
    try {
      return getStorage().getItem(USER_TOKEN_KEY);
    } catch {
      return null;
    }
  },

  setUserSession(token: string, user: AuthUser): void {
    try {
      const storage = getStorage();
      storage.setItem(USER_TOKEN_KEY, token);
      storage.setItem(USER_PROFILE_KEY, JSON.stringify(user));
    } catch {
      // ignore storage errors
    }
  },

  getCachedUser(): AuthUser | null {
    try {
      const raw = getStorage().getItem(USER_PROFILE_KEY);
      if (!raw) return null;
      return JSON.parse(raw) as AuthUser;
    } catch {
      return null;
    }
  },

  clearUserSession(): void {
    try {
      const storage = getStorage();
      storage.removeItem(USER_TOKEN_KEY);
      storage.removeItem(USER_PROFILE_KEY);
    } catch {
      // ignore
    }
  },

  getAdminToken(): string | null {
    try {
      return getStorage().getItem(ADMIN_TOKEN_KEY);
    } catch {
      return null;
    }
  },

  getAdminUsername(): string | null {
    try {
      return getStorage().getItem(ADMIN_USERNAME_KEY);
    } catch {
      return null;
    }
  },

  setAdminSession(token: string, username: string): void {
    try {
      const storage = getStorage();
      storage.setItem(ADMIN_TOKEN_KEY, token);
      storage.setItem(ADMIN_USERNAME_KEY, username);
    } catch {
      // ignore
    }
  },

  clearAdminSession(): void {
    try {
      const storage = getStorage();
      storage.removeItem(ADMIN_TOKEN_KEY);
      storage.removeItem(ADMIN_USERNAME_KEY);
    } catch {
      // ignore
    }
  },
};
