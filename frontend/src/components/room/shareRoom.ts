import { toast } from '../ui';
import { buildRoomPath, isRoomCode } from '../../room/roomLink';

/** Link mời ưu tiên đường dẫn theo mã phòng; giữ đường dẫn theo ID cho mã cũ. */
export function buildInviteUrl(roomId: string, code: string): string {
  const origin = typeof window === 'undefined' ? '' : window.location?.origin ?? '';
  const path = buildRoomPath(roomId, code);
  if (!isRoomCode(code)) {
    return `${origin}${path}?${new URLSearchParams({ code })}`;
  }
  return `${origin}${path}`;
}

/** Sao chép văn bản vào clipboard và báo kết quả bằng toast. */
export async function copyText(text: string, okMessage: string, failMessage: string): Promise<boolean> {
  try {
    if (typeof navigator !== 'undefined' && navigator.clipboard) {
      await navigator.clipboard.writeText(text);
      toast.success(okMessage);
      return true;
    }
  } catch {
    // Thử cách sao chép phù hợp với trang HTTP chạy trong mạng nội bộ.
  }

  if (typeof document !== 'undefined' && typeof document.execCommand === 'function') {
    const previousFocus = document.activeElement;
    const field = document.createElement('textarea');
    field.value = text;
    field.readOnly = true;
    field.style.cssText = 'position:fixed;top:0;left:0;opacity:0;pointer-events:none';
    document.body.appendChild(field);
    try {
      field.select();
      if (document.execCommand('copy')) {
        toast.success(okMessage);
        return true;
      }
    } catch {
      // Giữ link trong hộp thoại để có thể sao chép thủ công.
    } finally {
      field.remove();
      if (previousFocus instanceof HTMLElement) previousFocus.focus({ preventScroll: true });
    }
  }

  toast.error(failMessage);
  return false;
}
