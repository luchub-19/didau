import apiClient from './client';
import type {
  GroupCenterResponse,
  MyRoutes,
  OmpRecommendRequest,
  OmpRecommendResponse,
  ScheduleFeasibility,
  ScheduleRoutes,
} from '../../types';

export const algoApi = {
  /** ALGO-01: tâm nhóm + quán trong 2 km. `available:false` khi <2 người chia sẻ vị trí. */
  async getGroupCenter(roomId: string): Promise<GroupCenterResponse> {
    const res = await apiClient.get<GroupCenterResponse>(`/rooms/${roomId}/group-center`);
    return res.data;
  },

  /** T1.4: gợi ý chuỗi quán đa chặng bằng OMP + Layered DP từ Backend (Valhalla/cache/Haversine). */
  async recommendOmp(roomId: string, payload: OmpRecommendRequest): Promise<OmpRecommendResponse> {
    const res = await apiClient.post<OmpRecommendResponse>(`/rooms/${roomId}/omp/recommend`, payload);
    return res.data;
  },

  /** ALGO-03: tổng khả thi lịch của ngày phòng (chặng, biên, dư/thiếu). Nguồn thật cho dải di chuyển sau khi lưu. */
  async getScheduleFeasibility(roomId: string): Promise<ScheduleFeasibility> {
    const res = await apiClient.get<ScheduleFeasibility>(`/rooms/${roomId}/schedule/feasibility`);
    return res.data;
  },

  /** Mục 37: đường của chính mình nhà ↔ quán. 404 `NO_ORIGIN` khi mình chưa chia sẻ vị trí. */
  async getMyRoutes(roomId: string, placeId: string): Promise<MyRoutes> {
    const res = await apiClient.get<MyRoutes>(`/rooms/${roomId}/routes/me`, { params: { place_id: placeId } });
    return res.data;
  },

  /** Mục 38: đường giữa các mục liên tiếp trên lịch (ngày phòng). */
  async getScheduleRoutes(roomId: string): Promise<ScheduleRoutes> {
    const res = await apiClient.get<ScheduleRoutes>(`/rooms/${roomId}/schedule/routes`);
    return res.data;
  },
};
