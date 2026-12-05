import apiClient from './client';
import type { ActivityItem } from '../../room/activities';
import type {
  CreateRoomRequest,
  CreateRoomResponse,
  JoinRoomRequest,
  JoinRoomResponse,
  Member,
  Room,
  RoomDetailResponse,
  SelfMember,
  UpdateMyOriginRequest,
  UpdateRoomRequest,
} from '../../types';

export const roomApi = {
  async createRoom(data: CreateRoomRequest): Promise<CreateRoomResponse> {
    const res = await apiClient.post<CreateRoomResponse>('/rooms', data);
    return res.data;
  },

  async joinRoom(data: JoinRoomRequest): Promise<JoinRoomResponse> {
    const res = await apiClient.post<JoinRoomResponse>('/rooms/join', data);
    return res.data;
  },

  async getRoom(roomId: string): Promise<RoomDetailResponse> {
    const res = await apiClient.get<RoomDetailResponse>(`/rooms/${roomId}`);
    return res.data;
  },

  async updateRoom(roomId: string, data: UpdateRoomRequest): Promise<Room> {
    const res = await apiClient.patch<Room>(`/rooms/${roomId}`, data);
    return res.data;
  },

  async getCurrentMember(): Promise<Member> {
    const res = await apiClient.get<Member>('/members/me');
    return res.data;
  },

  /** CR-11: đặt/xoá vị trí xuất phát riêng của mình (cả hai `null` = xoá). Phản hồi có toạ độ CHỈ của chính mình. */
  async updateMyOrigin(roomId: string, data: UpdateMyOriginRequest): Promise<SelfMember> {
    const res = await apiClient.patch<SelfMember>(`/rooms/${roomId}/members/me`, data);
    return res.data;
  },

  /** Rời phòng hẳn và xoá toàn bộ dữ liệu của mình trong phòng trên server. */
  async leaveRoom(roomId: string): Promise<void> {
    await apiClient.delete(`/rooms/${roomId}/members/me`);
  },

  /** Đồng bộ danh sách chặng (activities) của phòng lên server & phát WS tới thành viên khác. */
  async updateActivities(
    roomId: string,
    activities: ActivityItem[],
  ): Promise<{ room_id: string; activities: ActivityItem[] }> {
    const res = await apiClient.put<{ room_id: string; activities: ActivityItem[] }>(
      `/rooms/${roomId}/activities`,
      { activities },
    );
    return res.data;
  },
};
