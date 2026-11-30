import apiClient from './client';

/** Ứng viên toạ độ khi tìm theo địa chỉ (CONTRACTS mục 39, Nominatim/OSM). */
export interface LocateCandidate {
  name: string | null;
  address: string | null;
  latitude: number;
  longitude: number;
}

/** Toạ độ đọc từ link bản đồ (CONTRACTS mục 40); link không có toạ độ → lat/lng = null. */
export interface LocateLinkResult {
  latitude: number | null;
  longitude: number | null;
  name: string | null;
}

export const locateApi = {
  /** Chỉ gọi khi người dùng bấm Tìm (luật Nominatim: không gọi theo từng phím gõ). */
  async searchAddress(roomId: string, q: string, city?: string): Promise<LocateCandidate[]> {
    const res = await apiClient.get<LocateCandidate[]>(`/rooms/${roomId}/locate/search`, {
      params: city ? { q, city } : { q },
    });
    return res.data;
  },

  async resolveLink(roomId: string, url: string): Promise<LocateLinkResult> {
    const res = await apiClient.post<LocateLinkResult>(`/rooms/${roomId}/locate/link`, { url });
    return res.data;
  },
};
