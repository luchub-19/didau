import apiClient from './client';

export type HistoryActionType =
  | 'place_deleted'
  | 'activity_reordered'
  | 'schedule_changed'
  | 'reverted';

export interface HistoryEntry {
  id: string;
  room_id: string;
  member_id: string | null;
  actor_nickname: string;
  actor_avatar_url: string | null;
  action_type: HistoryActionType;
  summary: string;
  details: Record<string, unknown> | null;
  created_at: string;
}

export interface CreateHistoryPayload {
  action_type: HistoryActionType;
  summary: string;
  details?: Record<string, unknown>;
}

export interface RevertHistoryPayload {
  summary?: string;
  current_activities?: Record<string, unknown>[];
}

export interface RevertHistoryResponse {
  entry: HistoryEntry;
  schedule_restored: boolean;
  place_restored: boolean;
  place_removed_id: string | null;
  restored_activities: Record<string, unknown>[] | null;
}

export const historyApi = {
  async listHistory(roomId: string, limit = 100): Promise<HistoryEntry[]> {
    const res = await apiClient.get<HistoryEntry[]>(`/rooms/${roomId}/history`, {
      params: { limit },
    });
    return res.data;
  },

  async createHistory(roomId: string, data: CreateHistoryPayload): Promise<HistoryEntry> {
    const res = await apiClient.post<HistoryEntry>(`/rooms/${roomId}/history`, data);
    return res.data;
  },

  async revertHistory(
    roomId: string,
    historyId: string,
    data: RevertHistoryPayload = {},
  ): Promise<RevertHistoryResponse> {
    const res = await apiClient.post<RevertHistoryResponse>(
      `/rooms/${roomId}/history/${historyId}/revert`,
      data,
    );
    return res.data;
  },
};
