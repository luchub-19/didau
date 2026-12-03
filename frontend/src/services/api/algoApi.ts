import apiClient from './client';
import type {
  ChainRoutes,
  GroupCenterResponse,
  MyRoutes,
  OmpRecommendRequest,
  OmpRecommendResponse,
  ScheduleFeasibility,
  ScheduleRoutes,
} from '../../types';

/** Trần quán mỗi lần gọi mục 41 (backend trả 422 nếu quá). */
export const CHAIN_MAX_PLACES = 8;

/** Chia vòng dài thành các khúc ≤ `max` quán, khúc sau bắt đầu bằng quán cuối của khúc trước (để không mất đoạn nối). */
export function splitChain(placeIds: readonly string[], max = CHAIN_MAX_PLACES): string[][] {
  if (placeIds.length <= max) return [[...placeIds]];
  const chunks: string[][] = [];
  for (let start = 0; start < placeIds.length - 1; start += max - 1) {
    chunks.push(placeIds.slice(start, start + max));
  }
  return chunks;
}

/** Ghép phản hồi các khúc: nhà → quán đầu của khúc 1, các đoạn quán → quán nối liền, quán cuối của khúc cuối → nhà. */
export function mergeChainChunks(parts: readonly ChainRoutes[]): ChainRoutes {
  const [first] = parts;
  return {
    place_ids: parts.flatMap((p, i) => (i === 0 ? p.place_ids : p.place_ids.slice(1))),
    to_first: first.to_first,
    legs: parts.flatMap((p) => p.legs),
    from_last: parts[parts.length - 1].from_last,
  };
}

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

  /** Mục 41: vòng nhà mình → quán 1 → … → quán K → nhà mình (đúng thứ tự). 404 `NO_ORIGIN` khi chưa chia sẻ vị trí.
   *  K > 8 (OMP không giới hạn số hoạt động): gọi song song từng khúc ≤ 8 quán gối đầu nhau rồi ghép (R7). */
  async getMyChainRoutes(roomId: string, placeIds: readonly string[]): Promise<ChainRoutes> {
    const one = async (ids: readonly string[]) => {
      // `place_id` lặp lại nhiều lần (không phải `place_id[]`) nên dùng URLSearchParams
      const params = new URLSearchParams();
      for (const id of ids) params.append('place_id', id);
      const res = await apiClient.get<ChainRoutes>(`/rooms/${roomId}/routes/me/chain`, { params });
      return res.data;
    };
    const chunks = splitChain(placeIds);
    if (chunks.length === 1) return one(chunks[0]);
    return mergeChainChunks(await Promise.all(chunks.map(one)));
  },

  /** Mục 38: đường giữa các mục liên tiếp trên lịch (ngày phòng). */
  async getScheduleRoutes(roomId: string): Promise<ScheduleRoutes> {
    const res = await apiClient.get<ScheduleRoutes>(`/rooms/${roomId}/schedule/routes`);
    return res.data;
  },
};
