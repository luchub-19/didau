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

export interface LocateSearchOptions {
  city?: string;
  lat?: number;
  lng?: number;
}

export const locateApi = {
  /** Chỉ gọi khi người dùng bấm Tìm (luật Nominatim: không gọi theo từng phím gõ). */
  async searchAddress(
    roomId: string,
    q: string,
    cityOrOpts?: string | LocateSearchOptions,
  ): Promise<LocateCandidate[]> {
    const opts: LocateSearchOptions =
      typeof cityOrOpts === 'string' ? { city: cityOrOpts } : (cityOrOpts ?? {});
    const params: Record<string, string | number> = { q };
    if (opts.city) params.city = opts.city;
    if (opts.lat != null && opts.lng != null) {
      params.lat = opts.lat;
      params.lng = opts.lng;
    }
    const res = await apiClient.get<LocateCandidate[]>(`/rooms/${roomId}/locate/search`, {
      params,
    });
    return res.data;
  },

  async resolveLink(roomId: string, url: string): Promise<LocateLinkResult> {
    const res = await apiClient.post<LocateLinkResult>(`/rooms/${roomId}/locate/link`, { url });
    return res.data;
  },
};
