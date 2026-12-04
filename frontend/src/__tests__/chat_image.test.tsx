// Ảnh chat: tin nhắn mang id ảnh lưu ở server (thay data URL ~220px), bản cũ vẫn đọc được, chặn src lạ.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { ChatImageBubble } from '../components/discussion/ChatImageBubble';
import {
  chatImageUrl,
  decodeRichPayload,
  encodeRichPayload,
  extractVisibleText,
  imagePayloadSize,
  imagePayloadSrc,
  safeImageThumb,
  type ImagePayload,
} from '../room/chatCodec';

const ID = '3f2b8c1e-9a4d-4e6f-8b7a-1c2d3e4f5a6b';
const THUMB = 'data:image/jpeg;base64,/9j/AAAA';

const decodeImage = (payload: object): ImagePayload | null => {
  const rich = decodeRichPayload(`[[TRIPPER_V2]]${JSON.stringify(payload)}`);
  return rich?.t === 'image' ? rich : null;
};

describe('image payload', () => {
  it('round-trips the server-stored form', () => {
    const content = encodeRichPayload({ t: 'image', id: ID, w: 1600, h: 1200, thumb: THUMB, caption: 'Menu' });
    const rich = decodeRichPayload(content);
    expect(rich?.t).toBe('image');
    const img = rich as ImagePayload;
    expect(imagePayloadSrc(img)).toBe(chatImageUrl(ID));
    expect(chatImageUrl(ID).endsWith(`/api/v1/images/${ID}`)).toBe(true);
    expect(imagePayloadSize(img)).toEqual({ w: 1600, h: 1200 });
    expect(safeImageThumb(img)).toBe(THUMB);
    expect(extractVisibleText(content)).toBe('Menu');
  });

  it('still reads legacy inline data URL images', () => {
    const img = decodeImage({ t: 'image', src: 'data:image/jpeg;base64,/9j/BBBB' });
    expect(img).not.toBeNull();
    expect(imagePayloadSrc(img!)).toBe('data:image/jpeg;base64,/9j/BBBB');
    expect(imagePayloadSize(img!)).toBeNull();
  });

  it('rejects unsafe or malformed sources', () => {
    expect(decodeImage({ t: 'image', src: 'javascript:alert(1)' })).toBeNull();
    expect(decodeImage({ t: 'image', src: 'data:image/svg+xml;base64,PHN2Zz4=' })).toBeNull();
    expect(decodeImage({ t: 'image', src: 'https://evil.example/x.png' })).toBeNull();
    expect(decodeImage({ t: 'image', id: '../../admin' })).toBeNull();
    expect(decodeImage({ t: 'image' })).toBeNull();
  });

  it('ignores bad thumb and size values', () => {
    const img = decodeImage({ t: 'image', id: ID, w: -5, h: 'x', thumb: 'javascript:1' })!;
    expect(safeImageThumb(img)).toBeUndefined();
    expect(imagePayloadSize(img)).toBeNull();
  });
});

describe('ChatImageBubble', () => {
  const render = (size: { w: number; h: number } | null) =>
    renderToStaticMarkup(
      <ChatImageBubble
        src={chatImageUrl(ID)}
        alt="Ảnh của An"
        thumb={THUMB}
        size={size}
        onOpen={() => undefined}
        openLabel="Mở ảnh"
        failedLabel="Không tải được ảnh"
      />,
    );

  it('reserves a box with the real aspect ratio inside 240×280', () => {
    const html = render({ w: 1600, h: 1200 });
    expect(html).toContain('width:240px');
    expect(html).toContain('height:180px');
    // Ảnh mờ giữ chỗ + ảnh thật, nút có nhãn để mở trình xem
    expect(html).toContain(THUMB);
    expect(html).toContain(`/api/v1/images/${ID}`);
    expect(html).toContain('aria-label="Mở ảnh"');
  });

  it('fits tall photos by height', () => {
    const html = render({ w: 900, h: 1600 });
    expect(html).toContain('height:280px');
    expect(html).toContain('width:158px');
  });

  it('falls back to the legacy size classes without dimensions', () => {
    const html = render(null);
    expect(html).toContain('max-h-56');
    expect(html).not.toContain('width:');
  });
});
