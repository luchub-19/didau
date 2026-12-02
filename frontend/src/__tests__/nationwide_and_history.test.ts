import { describe, it, expect, beforeEach } from 'vitest';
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
  beforeEach(() => {
    useHistoryStore.getState().reset();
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
  });
});
