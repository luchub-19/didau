// Trạng thái giao diện thuật toán (T-88): tâm nhóm (ALGO-01) + vòng tròn bán kính + nhãn nơi xuất phát của mình + OMP đa chặng (T1.4).
// Toạ độ của chính mình nằm ở `useRoomStore.currentMember`; store này KHÔNG giữ toạ độ ai.
// T-96: thêm đường của chính mình (mục 37) và đường giữa các mục lịch (mục 38) — chỉ polyline của MÌNH và giữa quán.
import { create } from 'zustand';
import { algoApi } from '../services/api/algoApi';
import type {
  ChainRoutes,
  GroupCenterResponse,
  GroupCenterUpdatedPayload,
  MyRoutes,
  OmpRecommendRequest,
  OmpRecommendResponse,
  ScheduleFeasibility,
  ScheduleRoutes,
} from '../types';

interface AlgoState {
  groupCenter: GroupCenterResponse | null;
  /** Vẽ vòng tròn bán kính quanh tâm nhóm trên bản đồ ("Xem quán gần đây"). */
  showRadius: boolean;
  /** Tên nơi mình chọn khi tìm địa điểm (chỉ trong bộ nhớ; tải lại trang thì hiện "Đã chia sẻ"). */
  originLabel: string | null;
  /** T1.4: gợi ý chuỗi quán đa chặng OMP + Layered DP từ backend. Giữ bản cũ tới khi có bản mới. */
  ompRecommendation: OmpRecommendResponse | null;
  ompLoading: boolean;
  ompError: boolean;
  /** ALGO-03: khả thi lịch do backend tính (nguồn thật, có thể là Google). Lỗi → giữ bản cũ, lịch dùng ước lượng. */
  feasibility: ScheduleFeasibility | null;
  /** Đường của mình tới từng quán đề xuất (theo place_id). Chỉ của người gọi (CR-11). */
  myRoutes: Record<string, MyRoutes>;
  /** Vòng nhà → quán 1 → … → quán K → nhà (K ≥ 2, mục 41), kèm danh sách quán ĐÃ gửi để hook biết bản này còn đúng không. */
  myChain: { key: string; routes: ChainRoutes } | null;
  /** Server trả `NO_ORIGIN`: mình chưa chia sẻ vị trí → bản đồ nhắc chia sẻ. */
  myRoutesNoOrigin: boolean;
  /** Đường giữa các mục liên tiếp trên lịch. Lỗi → giữ bản cũ. */
  scheduleRoutes: ScheduleRoutes | null;

  fetchGroupCenter: (roomId: string) => Promise<void>;
  /** WS `GROUP_CENTER_UPDATED`: áp phần tóm tắt ngay, rồi tải lại để có danh sách quán gần tâm. */
  applyGroupCenterUpdate: (roomId: string, payload: GroupCenterUpdatedPayload) => void;
  fetchOmpRecommendation: (roomId: string, payload: OmpRecommendRequest) => Promise<void>;
  clearOmpRecommendation: () => void;
  fetchFeasibility: (roomId: string) => Promise<void>;
  /** Tải lại đường của mình cho đúng tập quán này (bỏ quán không còn trong tập). */
  fetchMyRoutes: (roomId: string, placeIds: readonly string[]) => Promise<void>;
  /** K ≥ 2: một lần gọi cho cả vòng (kể cả đoạn quán → quán). Cùng cờ `myRoutesNoOrigin` với `fetchMyRoutes`. */
  fetchMyChain: (roomId: string, placeIds: readonly string[]) => Promise<void>;
  fetchScheduleRoutes: (roomId: string) => Promise<void>;
  clearMyRoutes: () => void;
  setShowRadius: (show: boolean) => void;
  setOriginLabel: (label: string | null) => void;
  reset: () => void;
}

// Chỉ nhận phản hồi của lần gọi mới nhất (gói trễ không đè dữ liệu mới)
let fetchSeq = 0;
let ompSeq = 0;
let feasSeq = 0;
let mySeq = 0;
let schedSeq = 0;

export const useAlgoStore = create<AlgoState>((set, get) => ({
  groupCenter: null,
  showRadius: false,
  originLabel: null,
  ompRecommendation: null,
  ompLoading: false,
  ompError: false,
  feasibility: null,
  myRoutes: {},
  myChain: null,
  myRoutesNoOrigin: false,
  scheduleRoutes: null,

  fetchGroupCenter: async (roomId) => {
    const seq = ++fetchSeq;
    try {
      const data = await algoApi.getGroupCenter(roomId);
      if (seq !== fetchSeq) return;
      set({ groupCenter: data, showRadius: data.available ? get().showRadius : false });
    } catch {
      // Tâm nhóm là phần phụ: lỗi mạng thì giữ dữ liệu cũ, widget không chen vào bằng thông báo lỗi
    }
  },

  applyGroupCenterUpdate: (roomId, payload) => {
    if (!payload.available || !payload.center) {
      fetchSeq++;
      set({
        groupCenter: { available: false, center: null, area_label: null, member_count: payload.member_count, nearby_pois: [] },
        showRadius: false,
      });
      return;
    }
    const prev = get().groupCenter;
    set({
      groupCenter: {
        available: true,
        center: payload.center,
        area_label: payload.area_label ?? null,
        member_count: payload.member_count,
        nearby_pois: prev?.nearby_pois ?? [],
      },
    });
    void get().fetchGroupCenter(roomId);
  },

  fetchOmpRecommendation: async (roomId, payload) => {
    const seq = ++ompSeq;
    set({ ompLoading: true });
    try {
      const data = await algoApi.recommendOmp(roomId, payload);
      if (seq !== ompSeq) return;
      set({ ompRecommendation: data, ompLoading: false, ompError: false });
    } catch {
      if (seq !== ompSeq) return;
      set({ ompLoading: false, ompError: true });
    }
  },

  clearOmpRecommendation: () => {
    ompSeq++;
    set({ ompRecommendation: null, ompLoading: false, ompError: false });
  },

  fetchFeasibility: async (roomId) => {
    const seq = ++feasSeq;
    try {
      const data = await algoApi.getScheduleFeasibility(roomId);
      if (seq !== feasSeq) return;
      set({ feasibility: data });
    } catch {
      // Dải di chuyển vẫn có số ước lượng tại chỗ; không chen thông báo lỗi vào lịch
    }
  },

  fetchMyRoutes: async (roomId, placeIds) => {
    const seq = ++mySeq;
    if (placeIds.length === 0) {
      set({ myRoutes: {}, myRoutesNoOrigin: false });
      return;
    }
    const results = await Promise.allSettled(placeIds.map((id) => algoApi.getMyRoutes(roomId, id)));
    if (seq !== mySeq) return;
    const prev = get().myRoutes;
    const next: Record<string, MyRoutes> = {};
    let noOrigin = false;
    results.forEach((r, i) => {
      const id = placeIds[i];
      if (r.status === 'fulfilled') next[id] = r.value;
      else if ((r.reason as { code?: string } | null)?.code === 'NO_ORIGIN') noOrigin = true;
      // Lỗi khác (mạng, quán thiếu toạ độ): giữ đường cũ của quán đó nếu có
      else if (prev[id]) next[id] = prev[id];
    });
    set({ myRoutes: noOrigin ? {} : next, myRoutesNoOrigin: noOrigin });
  },

  fetchMyChain: async (roomId, placeIds) => {
    // Dùng chung `mySeq` với fetchMyRoutes: đổi K từ 1 ↔ ≥ 2 thì phản hồi của bên kia bị bỏ
    const seq = ++mySeq;
    if (placeIds.length === 0) {
      set({ myChain: null, myRoutesNoOrigin: false });
      return;
    }
    const key = placeIds.join(',');
    try {
      const routes = await algoApi.getMyChainRoutes(roomId, placeIds);
      if (seq !== mySeq) return;
      set({ myChain: { key, routes }, myRoutesNoOrigin: false });
    } catch (err) {
      if (seq !== mySeq) return;
      if ((err as { code?: string } | null)?.code === 'NO_ORIGIN') set({ myChain: null, myRoutesNoOrigin: true });
      // Lỗi khác (mạng, quán thiếu toạ độ): giữ vòng cũ; hook bỏ qua nếu `key` không còn khớp đề xuất.
      // Tắt cờ NO_ORIGIN như fetchMyRoutes — không thì vừa chia sẻ vị trí mà gặp lỗi mạng vẫn bị nhắc chia sẻ (R7)
      else set({ myRoutesNoOrigin: false });
    }
  },

  fetchScheduleRoutes: async (roomId) => {
    const seq = ++schedSeq;
    try {
      const data = await algoApi.getScheduleRoutes(roomId);
      if (seq !== schedSeq) return;
      set({ scheduleRoutes: data });
    } catch {
      // Bản đồ vẫn có ghim quán; đường giữa quán là phần phụ
    }
  },

  clearMyRoutes: () => {
    mySeq++;
    set({ myRoutes: {}, myChain: null, myRoutesNoOrigin: false });
  },

  setShowRadius: (showRadius) => set({ showRadius }),
  setOriginLabel: (originLabel) => set({ originLabel }),
  reset: () => {
    fetchSeq++;
    ompSeq++;
    feasSeq++;
    mySeq++;
    schedSeq++;
    set({
      groupCenter: null,
      showRadius: false,
      originLabel: null,
      ompRecommendation: null,
      ompLoading: false,
      ompError: false,
      feasibility: null,
      myRoutes: {},
      myChain: null,
      myRoutesNoOrigin: false,
      scheduleRoutes: null,
    });
  },
}));
