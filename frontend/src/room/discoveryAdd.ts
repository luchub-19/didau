// Hàm thuần cho thao tác thêm quán từ dải gợi ý (bảng chọn chặng tại thẻ, mép mờ của dải) — tách khỏi component để test.

export interface PopoverRect {
  left: number;
  right: number;
  top: number;
  bottom: number;
  width: number;
}

/** Khoảng cách tối thiểu tới mép khung chứa / màn hình. */
const EDGE = 8;
/** Khe giữa nút ＋ và bảng nổi. */
const GAP = 8;

/**
 * Vị trí bảng nổi so với khung chứa (hàm thuần, có test).
 * Canh mép phải theo nút ＋, kẹp trong bề ngang khung chứa; hiện bên dưới nút, thiếu chỗ trong màn hình thì lật lên trên.
 */
export function popoverPosition(
  anchor: PopoverRect,
  container: Pick<PopoverRect, 'left' | 'top' | 'width'>,
  pop: { width: number; height: number },
  viewportHeight: number,
): { left: number; top: number; up: boolean } {
  const maxLeft = Math.max(0, container.width - pop.width);
  const left = Math.min(Math.max(0, anchor.right - container.left - pop.width), maxLeft);
  const fitsBelow = anchor.bottom + GAP + pop.height <= viewportHeight - EDGE;
  const fitsAbove = anchor.top - GAP - pop.height >= EDGE;
  const up = !fitsBelow && fitsAbove;
  const top = up ? anchor.top - container.top - GAP - pop.height : anchor.bottom - container.top + GAP;
  return { left, top, up };
}

/** Bề rộng mép mờ báo "còn thẻ phía sau". */
const FADE = '32px';

/** Mặt nạ mép mờ theo vị trí cuộn: chỉ mờ phía còn thẻ. Đổi khi chạm đầu/cuối, không đổi theo từng khung cuộn. */
export function railMask(atStart: boolean, atEnd: boolean): string | undefined {
  if (atStart && atEnd) return undefined;
  if (atStart) return `linear-gradient(to left, transparent, #000 ${FADE})`;
  if (atEnd) return `linear-gradient(to right, transparent, #000 ${FADE})`;
  return `linear-gradient(to right, transparent, #000 ${FADE}, #000 calc(100% - ${FADE}), transparent)`;
}

/**
 * Chặng đích khi bấm ＋ mà không cần hỏi: chỉ khi đã chọn chặng ở thanh trên.
 * Giữ luật "chọn hoạt động tường minh" (commit 65beca0): kể cả phòng chỉ có 1 chặng vẫn hỏi.
 * null → phải hỏi (bảng nổi tại thẻ).
 */
export function addTargetFor(
  selectedActivityId: string | null,
  activities: readonly { id: string }[],
): string | null {
  return selectedActivityId && activities.some((a) => a.id === selectedActivityId) ? selectedActivityId : null;
}
