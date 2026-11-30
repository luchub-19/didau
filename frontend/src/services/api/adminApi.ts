import apiClient from './client';
import { authStorage, type AuthUser } from '../storage/authStorage';

export interface AdminLoginResponse {
  token: string;
  username: string;
}

export interface AdminRoomItem {
  id: string;
  code: string;
  title: string;
  city: string;
  status: string;
  event_date: string;
  member_count: number;
  place_count: number;
  vote_count: number;
  message_count: number;
  online_connections: number;
  created_at: string;
  updated_at: string;
}

export interface AdminRoomListResponse {
  total: number;
  items: AdminRoomItem[];
}

export interface AdminRoomDetailResponse {
  id: string;
  code: string;
  title: string;
  description: string | null;
  city: string;
  status: string;
  event_date: string;
  start_minute: number;
  end_minute: number;
  budget_limit: number | null;
  online_connections: number;
  schedule_count: number;
  message_count: number;
  created_at: string;
  updated_at: string;
  members: {
    id: string;
    nickname: string;
    role: string;
    is_active: boolean;
    has_origin: boolean;
    joined_at: string;
  }[];
  places: {
    id: string;
    name: string;
    address: string | null;
    category: string;
    status: string;
    vote_count: number;
    created_at: string;
  }[];
}

export interface AdminDailyTrafficPoint {
  day: string;
  page_views: number;
  api_requests: number;
  rooms_created: number;
}

export interface AdminOverviewResponse {
  totals: {
    rooms: number;
    active_rooms: number;
    users: number;
    active_users: number;
    members: number;
    places: number;
    votes: number;
    messages: number;
    pois: number;
    total_page_views: number;
    total_api_requests: number;
  };
  realtime: {
    active_ws_rooms: number;
    active_ws_connections: number;
    online_rooms: {
      room_id: string;
      code: string | null;
      title: string | null;
      connections: number;
    }[];
  };
  rooms_by_city: Record<string, number>;
  rooms_by_status: Record<string, number>;
  daily_traffic: AdminDailyTrafficPoint[];
  recent_rooms: AdminRoomItem[];
  recent_users: AuthUser[];
  system: {
    app_env: string;
    places_provider: string;
    routing_provider: string;
    db_status: string;
  };
}

export interface AdminUserListResponse {
  total: number;
  items: AuthUser[];
}

export interface AdminUserUpdatePayload {
  username?: string;
  display_name?: string;
  role?: 'USER' | 'ADMIN';
  is_active?: boolean;
  password?: string;
}

export interface AdminCleanupPayload {
  older_than_days: number;
  empty_only: boolean;
  dry_run: boolean;
}

export interface AdminCleanupResponse {
  dry_run: boolean;
  matched_count: number;
  deleted_count: number;
  room_codes: string[];
}

function adminHeaders() {
  const token = authStorage.getAdminToken();
  return token ? { 'X-Admin-Token': token } : {};
}

export const adminApi = {
  async login(username: string, password: string): Promise<AdminLoginResponse> {
    const res = await apiClient.post<AdminLoginResponse>('/admin/login', {
      username,
      password,
    });
    return res.data;
  },

  async getOverview(): Promise<AdminOverviewResponse> {
    const res = await apiClient.get<AdminOverviewResponse>('/admin/overview', {
      headers: adminHeaders(),
    });
    return res.data;
  },

  async listRooms(params?: {
    q?: string;
    city?: string;
    status?: string;
    limit?: number;
    offset?: number;
  }): Promise<AdminRoomListResponse> {
    const res = await apiClient.get<AdminRoomListResponse>('/admin/rooms', {
      params,
      headers: adminHeaders(),
    });
    return res.data;
  },

  async getRoomDetail(roomId: string): Promise<AdminRoomDetailResponse> {
    const res = await apiClient.get<AdminRoomDetailResponse>(`/admin/rooms/${roomId}`, {
      headers: adminHeaders(),
    });
    return res.data;
  },

  async deleteRoom(roomId: string): Promise<void> {
    await apiClient.delete(`/admin/rooms/${roomId}`, {
      headers: adminHeaders(),
    });
  },

  async cleanupRooms(payload: AdminCleanupPayload): Promise<AdminCleanupResponse> {
    const res = await apiClient.post<AdminCleanupResponse>('/admin/rooms/cleanup', payload, {
      headers: adminHeaders(),
    });
    return res.data;
  },

  async listUsers(params?: {
    q?: string;
    is_active?: boolean;
    limit?: number;
    offset?: number;
  }): Promise<AdminUserListResponse> {
    const res = await apiClient.get<AdminUserListResponse>('/admin/users', {
      params,
      headers: adminHeaders(),
    });
    return res.data;
  },

  async updateUser(userId: string, payload: AdminUserUpdatePayload): Promise<AuthUser> {
    const res = await apiClient.patch<AuthUser>(`/admin/users/${userId}`, payload, {
      headers: adminHeaders(),
    });
    return res.data;
  },

  async deleteUser(userId: string): Promise<void> {
    await apiClient.delete(`/admin/users/${userId}`, {
      headers: adminHeaders(),
    });
  },
};
