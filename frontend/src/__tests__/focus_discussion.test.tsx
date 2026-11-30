import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import '../i18n';
import { ResizeHandle } from '../components/discussion/ResizeHandle';
import { clampPanelWidth, useDiscussionStore } from '../store/useDiscussionStore';

describe('FocusDiscussion Store & ResizeHandle (T2.1)', () => {
  beforeEach(() => {
    useDiscussionStore.getState().resetRoom();
    useDiscussionStore.setState({
      loadedRoomId: 'room-1',
      currentUserId: 'm1',
      activeChatVenueId: 'venue-galaxy',
      messagesByVenue: {
        'venue-galaxy': [
          {
            id: 'msg-1',
            roomId: 'room-1',
            targetId: 'venue-galaxy',
            senderId: 'm1',
            senderName: 'Bảo',
            tag: 'booking_time',
            content: 'Suất 17:30 phòng IMAX nhé',
            createdAt: '2026-11-30T10:30:00.000Z',
          },
        ],
        'venue-com-tam': [],
      },
      notesByVenue: {
        'venue-galaxy': {
          venueId: 'venue-galaxy',
          content: 'Gom tiền vé trước 1 tiếng',
          updatedBy: 'm1',
          updatedAt: '2026-11-30T10:20:00.000Z',
        },
        'venue-com-tam': {
          venueId: 'venue-com-tam',
          content: '',
          updatedBy: null,
          updatedAt: null,
        },
      },
    });
  });

  it('lưu đúng lịch sử, ghi chú riêng từng quán và đồng bộ note:updated', () => {
    const store = useDiscussionStore.getState();
    expect(store.notesByVenue['venue-galaxy']?.content).toBe('Gom tiền vé trước 1 tiếng');
    expect(store.notesByVenue['venue-com-tam']?.content).toBe('');

    store.receiveNoteUpdated({
      roomId: 'room-1',
      targetId: 'venue-com-tam',
      content: 'Gọi thêm canh chua nhé',
      updatedBy: 'm2',
      updatedAt: '2026-11-30T10:35:00.000Z',
    });

    const next = useDiscussionStore.getState();
    expect(next.notesByVenue['venue-com-tam']?.content).toBe('Gọi thêm canh chua nhé');
    expect(next.notesByVenue['venue-galaxy']?.content).toBe('Gom tiền vé trước 1 tiếng');
  });

  it('lưu nguyên văn plain text XSS mà không biến đổi hay lỗi state', () => {
    const payload = '<script>alert(1)</script><img src=x onerror=alert(2)>';
    useDiscussionStore.getState().receiveChatMessage({
      id: 'xss-1',
      roomId: 'room-1',
      targetId: 'venue-galaxy',
      senderId: 'm2',
      senderName: 'Khánh',
      tag: null,
      content: payload,
      createdAt: '2026-11-30T10:35:00.000Z',
    });

    const msgs = useDiscussionStore.getState().messagesByVenue['venue-galaxy'];
    expect(msgs[msgs.length - 1].content).toBe(payload);
  });

  it('giữ riêng draft/tag khi đổi quán, không trùng tin nhắn, tính unread chuẩn', () => {
    const store = useDiscussionStore.getState();
    store.setDraft('venue-galaxy', 'Mua combo bắp nước');
    store.setSelectedTag('venue-galaxy', 'food_drink');

    // Chuyển sang Cơm Tấm Mộc
    store.openVenue('venue-com-tam');
    expect(useDiscussionStore.getState().activeChatVenueId).toBe('venue-com-tam');
    expect(useDiscussionStore.getState().draftByVenue['venue-galaxy']).toBe('Mua combo bắp nước');
    expect(useDiscussionStore.getState().selectedTagByVenue['venue-galaxy']).toBe('food_drink');

    // Tin nhắn realtime tới Galaxy (không active) từ người khác -> tăng unread
    store.receiveChatMessage({
      id: 'msg-2',
      roomId: 'room-1',
      targetId: 'venue-galaxy',
      senderId: 'm2',
      senderName: 'Khánh',
      tag: 'parking',
      content: 'Gửi xe hầm B1',
      createdAt: '2026-11-30T10:40:00.000Z',
    });
    // Nhận trùng cùng id -> không nhân đôi
    store.receiveChatMessage({
      id: 'msg-2',
      roomId: 'room-1',
      targetId: 'venue-galaxy',
      senderId: 'm2',
      senderName: 'Khánh',
      tag: 'parking',
      content: 'Gửi xe hầm B1',
      createdAt: '2026-11-30T10:40:00.000Z',
    });

    expect(useDiscussionStore.getState().messagesByVenue['venue-galaxy']).toHaveLength(2);
    expect(useDiscussionStore.getState().unreadCountsByVenue['venue-galaxy']).toBe(1);

    // Mở lại Galaxy -> unread về 0
    store.openVenue('venue-galaxy');
    expect(useDiscussionStore.getState().unreadCountsByVenue['venue-galaxy']).toBe(0);
  });

  it('clampPanelWidth, Zoom full, đóng panel và xử lý xóa quán an toàn', () => {
    expect(clampPanelWidth(100)).toBe(320);
    expect(clampPanelWidth(900)).toBe(680);
    expect(clampPanelWidth(500, 480)).toBe(480);

    const store = useDiscussionStore.getState();
    store.setZoomed(true);
    expect(useDiscussionStore.getState().isZoomed).toBe(true);
    store.setZoomed(false);
    expect(useDiscussionStore.getState().activeChatVenueId).toBe('venue-galaxy');

    // Xóa quán đang active -> đóng panel an toàn
    store.handleVenueRemoved('venue-galaxy');
    expect(useDiscussionStore.getState().activeChatVenueId).toBeNull();
    expect(useDiscussionStore.getState().isZoomed).toBe(false);
  });

  it('ResizeHandle render đúng role separator và aria attributes', () => {
    const html = renderToStaticMarkup(
      <ResizeHandle
        side="left"
        currentWidth={420}
        maxWidth={680}
        ariaLabel="Resize left"
        onResize={vi.fn()}
        testId="focus-resize-left"
      />,
    );
    expect(html).toContain('role="separator"');
    expect(html).toContain('aria-orientation="vertical"');
    expect(html).toContain('aria-valuemin="320"');
    expect(html).toContain('aria-valuemax="680"');
    expect(html).toContain('aria-valuenow="420"');
    expect(html).toContain('cursor-col-resize');
  });
});
