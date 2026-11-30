// T5.4: luồng vào phòng gọn — nhớ biệt danh/nhân vật, khoá mã từ link mời, vào phòng không tải lại trang.
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, it, expect } from 'vitest';
import { loadProfile, saveProfile } from '../room/profileMemory';
import '../i18n';
import { JoinRoomModal } from '../components/room';
import { vi as viLocale } from '../i18n/locales/vi';
import { en } from '../i18n/locales/en';

// Môi trường test (node) không có localStorage: dùng bản giả trong bộ nhớ cho các test lưu/đọc
const memory = new Map<string, string>();
const fakeStorage = {
  getItem: (k: string) => memory.get(k) ?? null,
  setItem: (k: string, v: string) => void memory.set(k, String(v)),
  removeItem: (k: string) => void memory.delete(k),
};
function withFakeStorage(fn: () => void) {
  const g = globalThis as { localStorage?: unknown };
  const had = Object.prototype.hasOwnProperty.call(g, 'localStorage');
  const prev = g.localStorage;
  g.localStorage = fakeStorage;
  try {
    fn();
  } finally {
    memory.clear();
    if (had) g.localStorage = prev;
    else delete g.localStorage;
  }
}

describe('profileMemory', () => {
  it('lưu rồi đọc lại biệt danh + nhân vật (cắt 30 ký tự, bỏ khoảng trắng)', () =>
    withFakeStorage(() => {
      saveProfile({ nickname: '  Khánh  ', seed: 'abc123' });
      expect(loadProfile()).toEqual({ nickname: 'Khánh', seed: 'abc123' });
      saveProfile({ nickname: 'x'.repeat(40), seed: 's' });
      expect(loadProfile()?.nickname).toHaveLength(30);
    }));

  it('dữ liệu hỏng hoặc rỗng ⇒ null, không ném lỗi', () =>
    withFakeStorage(() => {
      fakeStorage.setItem('tripper.profile', '{không phải json');
      expect(loadProfile()).toBeNull();
      fakeStorage.setItem('tripper.profile', JSON.stringify({ nickname: 3, seed: null }));
      expect(loadProfile()).toBeNull();
    }));

  it('không có localStorage vẫn không ném lỗi', () => {
    expect(() => loadProfile()).not.toThrow();
    expect(() => saveProfile({ nickname: 'A', seed: 'b' })).not.toThrow();
  });
});

describe('JoinRoomModal (T5.4)', () => {
  it('mở từ link mời có mã ⇒ mã khoá thành 1 dòng, không còn ô nhập mã', () => {
    const html = renderToStaticMarkup(
      <JoinRoomModal isOpen onClose={() => {}} onSuccess={() => {}} initialCode="trip08" />,
    );
    expect(html).toContain('data-testid="join-code-locked"');
    expect(html).toContain('Mã phòng TRIP08');
    expect(html).toContain(viLocale.room.join.changeCode);
    expect(html).toContain(viLocale.room.join.descFromLink);
    expect(html).not.toContain(viLocale.room.join.codeHint);
  });

  it('mở tay (không có mã) ⇒ vẫn có ô nhập mã', () => {
    const html = renderToStaticMarkup(<JoinRoomModal isOpen onClose={() => {}} onSuccess={() => {}} />);
    expect(html).not.toContain('data-testid="join-code-locked"');
    expect(html).toContain(viLocale.room.join.codeHint);
    expect(html).toContain(viLocale.room.join.desc);
  });

  it('mã từ link không đủ 6 ký tự ⇒ không khoá', () => {
    const html = renderToStaticMarkup(
      <JoinRoomModal isOpen onClose={() => {}} onSuccess={() => {}} initialCode="TRIP" />,
    );
    expect(html).not.toContain('data-testid="join-code-locked"');
  });
});

describe('i18n T5.4', () => {
  it('khoá mới có ở cả vi và en', () => {
    for (const k of ['titleOptional', 'defaultTitle', 'summary', 'change', 'summaryAria'] as const) {
      expect(viLocale.room.create[k]).toBeTruthy();
      expect(en.room.create[k]).toBeTruthy();
    }
    for (const k of ['descFromLink', 'codeFromLink', 'changeCode'] as const) {
      expect(viLocale.room.join[k]).toBeTruthy();
      expect(en.room.join[k]).toBeTruthy();
    }
    expect(viLocale.room.create.defaultTitle).toContain('{{name}}');
    expect(en.room.create.defaultTitle).toContain('{{name}}');
  });
});
