import { apiClient } from './client';
import type { RoomMessagesResponse, VenueNoteState } from '../../types';

export const discussionApi = {
  /**
   * T2.1: Tải toàn bộ lịch sử tin nhắn và ghi chú của các quán trong phòng bằng 1 HTTP request.
   */
  getRoomMessages: async (roomId: string, limit = 150): Promise<RoomMessagesResponse> => {
    const { data } = await apiClient.get<RoomMessagesResponse>(`/rooms/${roomId}/messages`, {
      params: { limit },
    });
    return data;
  },

  /**
   * T2.1: Cập nhật ghi chú chung (tối đa 400 ký tự) cho 1 quán trong phòng.
   */
  updateVenueNote: async (
    roomId: string,
    venueId: string,
    content: string,
  ): Promise<VenueNoteState> => {
    const { data } = await apiClient.patch<VenueNoteState>(
      `/rooms/${roomId}/venues/${venueId}/note`,
      { content },
    );
    return data;
  },
};
