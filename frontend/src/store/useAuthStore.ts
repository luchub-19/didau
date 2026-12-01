import { create } from 'zustand';
import { authApi, type LoginPayload, type RegisterPayload } from '../services/api/authApi';
import { authStorage, type AuthUser } from '../services/storage/authStorage';

interface AuthState {
  user: AuthUser | null;
  token: string | null;
  isLoading: boolean;
  initialized: boolean;
  hydrate: () => Promise<void>;
  applySession: (token: string, user: AuthUser) => void;
  login: (payload: LoginPayload) => Promise<AuthUser>;
  register: (payload: RegisterPayload) => Promise<AuthUser>;
  exchangeGoogleCode: (code: string) => Promise<AuthUser>;
  logout: () => Promise<void>;
}

export const useAuthStore = create<AuthState>((set, get) => ({
  user: authStorage.getCachedUser(),
  token: authStorage.getUserToken(),
  isLoading: false,
  initialized: false,

  applySession: (token, user) => {
    authStorage.setUserSession(token, user);
    set({ user, token, isLoading: false, initialized: true });
  },

  hydrate: async () => {
    const token = authStorage.getUserToken();
    if (!token) {
      set({ user: null, token: null, initialized: true });
      return;
    }
    try {
      const user = await authApi.getMe(token);
      authStorage.setUserSession(token, user);
      set({ user, token, initialized: true });
    } catch (err: unknown) {
      const status = (err as { status?: number } | null)?.status;
      if (status === 401 || status === 403) {
        authStorage.clearUserSession();
        set({ user: null, token: null, initialized: true });
      } else {
        set({ initialized: true });
      }
    }
  },

  login: async (payload) => {
    set({ isLoading: true });
    try {
      const res = await authApi.login(payload);
      authStorage.setUserSession(res.token, res.user);
      set({ user: res.user, token: res.token, isLoading: false, initialized: true });
      return res.user;
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  register: async (payload) => {
    set({ isLoading: true });
    try {
      const res = await authApi.register(payload);
      authStorage.setUserSession(res.token, res.user);
      set({ user: res.user, token: res.token, isLoading: false, initialized: true });
      return res.user;
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  exchangeGoogleCode: async (code) => {
    set({ isLoading: true });
    try {
      const res = await authApi.exchangeGoogleCode(code);
      authStorage.setUserSession(res.token, res.user);
      set({ user: res.user, token: res.token, isLoading: false, initialized: true });
      return res.user;
    } catch (err) {
      set({ isLoading: false });
      throw err;
    }
  },

  logout: async () => {
    const token = get().token;
    authStorage.clearUserSession();
    set({ user: null, token: null });
    if (token) {
      try {
        await authApi.logout(token);
      } catch {
        // ignore network errors on logout
      }
    }
  },
}));
