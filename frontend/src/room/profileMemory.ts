// T5.4: nhớ biệt danh + nhân vật trên máy này để lần sau tạo/vào phòng không phải gõ lại.
// Chỉ là tiện ích theo máy: localStorage hỏng/bị chặn thì coi như chưa lưu, form vẫn chạy bình thường.

const KEY = 'tripper.profile';
const MAX_NICKNAME = 30;

export interface SavedProfile {
  nickname: string;
  seed: string;
}

export function loadProfile(): SavedProfile | null {
  try {
    const raw = localStorage.getItem(KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<SavedProfile>;
    const nickname = typeof parsed.nickname === 'string' ? parsed.nickname.trim().slice(0, MAX_NICKNAME) : '';
    const seed = typeof parsed.seed === 'string' ? parsed.seed : '';
    if (!nickname && !seed) return null;
    return { nickname, seed };
  } catch {
    return null;
  }
}

export function saveProfile(profile: SavedProfile): void {
  try {
    localStorage.setItem(
      KEY,
      JSON.stringify({ nickname: profile.nickname.trim().slice(0, MAX_NICKNAME), seed: profile.seed }),
    );
  } catch {
    // Không lưu được (chế độ riêng tư…) thì bỏ qua
  }
}
