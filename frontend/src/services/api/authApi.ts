import apiClient from './client';
import { API_BASE } from '../../config';
import type { AuthUser } from '../storage/authStorage';

export interface RegisterPayload {
  username: string;
  password: string;
  display_name?: string;
}

export interface LoginPayload {
  username: string;
  password: string;
}

export interface AuthResponse {
  user: AuthUser;
  token: string;
}

export interface AuthProvidersResponse {
  google_enabled: boolean;
}

export const authApi = {
  async getProviders(): Promise<AuthProvidersResponse> {
    const res = await apiClient.get<AuthProvidersResponse>('/auth/providers');
    return res.data;
  },

  getGoogleLoginUrl(origin: string): string {
    const base = API_BASE ? `${API_BASE}/api/v1` : '/api/v1';
    return `${base}/auth/google/login?origin=${encodeURIComponent(origin)}`;
  },

  async exchangeGoogleCode(code: string): Promise<AuthResponse> {
    const res = await apiClient.post<AuthResponse>('/auth/google/exchange', { code });
    return res.data;
  },

  async register(payload: RegisterPayload): Promise<AuthResponse> {
    const res = await apiClient.post<AuthResponse>('/auth/register', payload);
    return res.data;
  },

  async login(payload: LoginPayload): Promise<AuthResponse> {
    const res = await apiClient.post<AuthResponse>('/auth/login', payload);
    return res.data;
  },

  async getMe(token: string): Promise<AuthUser> {
    const res = await apiClient.get<AuthUser>('/auth/me', {
      headers: { 'X-User-Token': token },
    });
    return res.data;
  },

  async logout(token: string): Promise<void> {
    await apiClient.post(
      '/auth/logout',
      {},
      {
        headers: { 'X-User-Token': token },
      },
    );
  },

  async trackVisit(): Promise<void> {
    try {
      await apiClient.post('/auth/visit', {});
    } catch {
      // ignore analytics failure
    }
  },
};
