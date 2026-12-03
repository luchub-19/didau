import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { viewportSnapshotRegion } from '../room/city';
import { useHistoryStore } from '../store/useHistoryStore';
import type { HistoryEntry } from '../services/api/historyApi';

describe('viewportSnapshotRegion (chống trùng quán tuyệt đối quanh HCM & HN)', () => {
  it('trong TP.HCM → HCM', () => {
    expect(
      viewportSnapshotRegion({
        west: 106.65,
        south: 10.75,
        east: 106.72,
        north: 10.80,
      }),
    ).toBe('HCM');
  });

  it('chạm biên vùng đệm an toàn HCM (ngoài rìa ~20 km) vẫn trả HCM để không bao giờ trùng', () => {
    // HCM buffered: minLng 106.05, maxLng 107.35, minLat 10.05, maxLat 11.45
    expect(
      viewportSnapshotRegion({
        west: 105.90,
        south: 10.00,
        east: 106.12,
        north: 10.20,
      }),
    ).toBe('HCM');
  });

  it('trong Hà Nội và rìa vùng đệm HN → HN', () => {
    expect(
      viewportSnapshotRegion({
        west: 105.80,
        south: 21.00,
        east: 105.88,
        north: 21.05,
      }),
    ).toBe('HN');
  });

  it('khung nhìn Cà Mau / Đà Nẵng hoàn toàn ngoài 2 vùng đệm → null', () => {
    // Cà Mau
    expect(
      viewportSnapshotRegion({
        west: 105.10,
        south: 9.14,
        east: 105.20,
        north: 9.21,
      }),
    ).toBeNull();
    // Đà Nẵng
    expect(
      viewportSnapshotRegion({
        west: 108.15,
        south: 16.02,
        east: 108.25,
        north: 16.10,
      }),
    ).toBeNull();
  });

  it('toạ độ NaN → null an toàn', () => {
    expect(
      viewportSnapshotRegion({
        west: NaN,
        south: 10.7,
        east: 106.8,
        north: 10.8,
      }),
    ).toBeNull();
  });
});

describe('useHistoryStore (chỉ ghi xóa địa điểm, đổi thứ tự chặng, đổi lịch + khử trùng realtime)', () => {
  const g = globalThis as unknown as { window?: unknown };
  const hadWindow = Object.prototype.hasOwnProperty.call(g, 'window');
  const prevWindow = g.window;

  beforeEach(() => {
    const store = new Map<string, string>();
    g.window = {
      localStorage: {
        getItem: (k: string) => store.get(k) ?? null,
        setItem: (k: string, v: string) => store.set(k, v),
        removeItem: (k: string) => store.delete(k),
        clear: () => store.clear(),
      },
    };
    useHistoryStore.getState().reset();
  });

  afterEach(() => {
    if (hadWindow) g.window = prevWindow;
    else delete g.window;
  });

  it('ghi lạc quan và thay thế mượt khi nhận sự kiện realtime từ server', async () => {
    const roomId = 'room-history-test';
    await useHistoryStore.getState().recordAction(roomId, {
      actionType: 'place_deleted',
      summary: 'Đã xóa quán "Quán Bụi"',
      actorNickname: 'Sơn',
      memberId: 'mem-1',
    });
    expect(useHistoryStore.getState().entries).toHaveLength(1);
    expect(useHistoryStore.getState().entries[0].action_type).toBe('place_deleted');

    // Realtime broadcast cùng action về -> khử trùng thay bản local-* bằng bản server thật
    const serverEntry: HistoryEntry = {
      id: 'srv-101',
      room_id: roomId,
      member_id: 'mem-1',
      actor_nickname: 'Sơn',
      actor_avatar_url: null,
      action_type: 'place_deleted',
      summary: 'Đã xóa quán "Quán Bụi"',
      details: null,
      created_at: new Date().toISOString(),
    };
    useHistoryStore.getState().receiveRealtimeEntry(serverEntry);
    const list = useHistoryStore.getState().entries;
    expect(list).toHaveLength(1);
    expect(list[0].id).toBe('srv-101');
  });

  it('nhận đa dạng cả 3 loại action: xóa quán, đổi thứ tự chặng, đổi lịch', () => {
    const now = new Date().toISOString();
    useHistoryStore.getState().receiveRealtimeEntry({
      id: 'h-1',
      room_id: 'r1',
      member_id: 'm1',
      actor_nickname: 'An',
      actor_avatar_url: null,
      action_type: 'activity_reordered',
      summary: 'Đổi chặng "Ăn tối" từ vị trí 2 → 1',
      details: null,
      created_at: now,
    });
    useHistoryStore.getState().receiveRealtimeEntry({
      id: 'h-2',
      room_id: 'r1',
      member_id: 'm2',
      actor_nickname: 'Bình',
      actor_avatar_url: null,
      action_type: 'schedule_changed',
      summary: 'Thêm "Cà Phê 3T" vào lịch (18:00–19:00)',
      details: null,
      created_at: now,
    });
    expect(useHistoryStore.getState().entries.map((e) => e.id)).toContain('h-1');
    expect(useHistoryStore.getState().entries.map((e) => e.id)).toContain('h-2');
    expect(useHistoryStore.getState().unreadCount).toBe(2);
  });

  it('markAllRead xóa badge về 0 và khử trùng bản local-* đã xem vẫn giữ unreadCount = 0', async () => {
    const roomId = 'room-unread-dedup';
    await useHistoryStore.getState().recordAction(roomId, {
      actionType: 'place_deleted',
      summary: 'Đã xóa quán "Phở Hòa"',
      actorNickname: 'An',
      memberId: 'mem-1',
    });
    expect(useHistoryStore.getState().unreadCount).toBe(1);

    useHistoryStore.getState().markAllRead(roomId);
    expect(useHistoryStore.getState().unreadCount).toBe(0);

    // Server phát broadcast cho chính thao tác vừa xem -> thay ID local-* nhưng vẫn đã xem
    useHistoryStore.getState().receiveRealtimeEntry({
      id: 'srv-202',
      room_id: roomId,
      member_id: 'mem-1',
      actor_nickname: 'An',
      actor_avatar_url: null,
      action_type: 'place_deleted',
      summary: 'Đã xóa quán "Phở Hòa"',
      details: null,
      created_at: new Date().toISOString(),
    });
    expect(useHistoryStore.getState().entries[0].id).toBe('srv-202');
    expect(useHistoryStore.getState().unreadCount).toBe(0);
  });

  it('giữ nguyên trạng thái đã xem khi tải lại phòng và chỉ tăng khi có mục mới', async () => {
    const roomId = 'room-unread-reload';
    const now = new Date().toISOString();
    useHistoryStore.getState().receiveRealtimeEntry({
      id: 'srv-1',
      room_id: roomId,
      member_id: 'm1',
      actor_nickname: 'An',
      actor_avatar_url: null,
      action_type: 'schedule_changed',
      summary: 'Đặt giờ "Laha Cafe"',
      details: null,
      created_at: now,
    });
    expect(useHistoryStore.getState().unreadCount).toBe(1);

    useHistoryStore.getState().markAllRead(roomId);
    expect(useHistoryStore.getState().unreadCount).toBe(0);

    // Giả lập mở lại phòng: reset store trong RAM rồi đọc lại cache từ localStorage
    useHistoryStore.getState().reset();
    await useHistoryStore.getState().fetchHistory(roomId);
    expect(useHistoryStore.getState().entries).toHaveLength(1);
    expect(useHistoryStore.getState().unreadCount).toBe(0);

    // Có thao tác mới tới -> badge tăng lên 1
    useHistoryStore.getState().receiveRealtimeEntry({
      id: 'srv-2',
      room_id: roomId,
      member_id: 'm2',
      actor_nickname: 'Bình',
      actor_avatar_url: null,
      action_type: 'activity_reordered',
      summary: 'Đổi chặng "Cafe" từ vị trí 2 → 1',
      details: null,
      created_at: new Date().toISOString(),
    });
    expect(useHistoryStore.getState().unreadCount).toBe(1);
  });
});
