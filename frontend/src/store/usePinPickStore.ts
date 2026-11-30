import { create } from 'zustand';

export interface LatLng {
  lat: number;
  lng: number;
}

/**
 * Ghim vị trí quán tự thêm trên bản đồ phòng (T4.2). Form thêm quán ẩn đi, bản đồ hiện tâm ngắm cố định:
 * người dùng kéo bản đồ cho tâm trùng quán rồi bấm "Ghim ở đây". Không thêm bản đồ thứ 2 (giữ 1 WebGL context).
 */
interface PinPickState {
  active: boolean;
  /** Điểm bản đồ nhảy tới khi bắt đầu ghim (vị trí đã có của quán), null = giữ nguyên. */
  initial: LatLng | null;
  /** Kết quả vừa ghim, form đọc xong thì gọi `consume`. */
  result: LatLng | null;
  start: (initial?: LatLng | null) => void;
  cancel: () => void;
  confirm: (point: LatLng) => void;
  consume: () => LatLng | null;
}

export const usePinPickStore = create<PinPickState>((set, get) => ({
  active: false,
  initial: null,
  result: null,
  start: (initial = null) => set({ active: true, initial, result: null }),
  cancel: () => set({ active: false, initial: null }),
  confirm: (point) => set({ active: false, initial: null, result: point }),
  consume: () => {
    const r = get().result;
    if (r) set({ result: null });
    return r;
  },
}));
