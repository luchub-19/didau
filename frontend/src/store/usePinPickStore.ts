import { create } from 'zustand';

export interface LatLng {
  lat: number;
  lng: number;
}

export type PinPickOwner = 'place' | 'origin';

/**
 * Ghim vị trí trên bản đồ phòng (dùng chung 1 MapLibre instance):
 * form tạm ẩn đi, bản đồ hiện tâm ngắm cố định ở giữa, người dùng lia bản đồ tới đúng chỗ rồi bấm xác nhận.
 */
interface PinPickState {
  active: boolean;
  /** Ai đang mở chế độ ghim (`'place'` cho form thêm quán, `'origin'` cho nơi xuất phát). */
  owner: PinPickOwner | null;
  /** Điểm bản đồ nhảy tới khi bắt đầu ghim, null = giữ nguyên góc nhìn hiện tại. */
  initial: LatLng | null;
  /** Kết quả vừa ghim, bên mở đọc xong thì gọi `consume`. */
  result: LatLng | null;
  start: (initial?: LatLng | null, owner?: PinPickOwner) => void;
  cancel: () => void;
  confirm: (point: LatLng) => void;
  consume: (expectedOwner?: PinPickOwner) => LatLng | null;
}

export const usePinPickStore = create<PinPickState>((set, get) => ({
  active: false,
  owner: null,
  initial: null,
  result: null,
  start: (initial = null, owner = 'place') => set({ active: true, owner, initial, result: null }),
  cancel: () => set({ active: false, owner: null, initial: null }),
  confirm: (point) => set({ active: false, initial: null, result: point }),
  consume: (expectedOwner) => {
    const { result, owner } = get();
    if (!result) return null;
    if (expectedOwner && owner !== expectedOwner) return null;
    set({ result: null, owner: null });
    return result;
  },
}));
