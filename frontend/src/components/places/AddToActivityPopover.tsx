import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ActivityTargetPicker } from '../activities/ActivityTargetPicker';
import { popoverPosition } from '../../room/discoveryAdd';

export interface AddToActivityPopoverProps {
  /** Nút ＋ đã mở bảng (để canh vị trí + trả focus). */
  anchor: HTMLElement;
  /** Khung `position: relative` chứa bảng — nằm ngoài dải cuộn ngang để không bị cắt. */
  container: HTMLElement;
  placeName: string;
  onSelect: (activityId: string) => void;
  /** `restoreFocus`: Esc → trả focus về nút ＋; bấm ra ngoài / cuộn dải thì không. */
  onClose: (restoreFocus: boolean) => void;
}

/**
 * Bảng nổi "Thêm … vào hoạt động nào?" ngay dưới nút ＋ của thẻ gợi ý: chọn chặng tại chỗ, không cuộn trang về đầu cột.
 * Nằm trong luồng DOM của cột (không portal) nên cuộn dọc cùng thẻ, Sheet vẫn bẫy focus đúng.
 * Đóng: Esc, bấm ra ngoài, cuộn ngang dải (thẻ trôi khỏi nút), đổi cỡ cửa sổ.
 */
export const AddToActivityPopover: React.FC<AddToActivityPopoverProps> = ({
  anchor,
  container,
  placeName,
  onSelect,
  onClose,
}) => {
  const { t } = useTranslation();
  const ref = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ left: number; top: number; up: boolean } | null>(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;

  // Đo một lần khi mở và khi nội dung đổi cỡ (bấm "Chặng mới" làm bảng cao lên) — không theo dõi mỗi khung
  useLayoutEffect(() => {
    const el = ref.current;
    if (!el) return;
    const measure = () => {
      // Thẻ bị gỡ (vd. người khác vừa thêm quán → thẻ thành ✓) thì đóng
      if (!anchor.isConnected) return onCloseRef.current(false);
      setPos(
        popoverPosition(
          anchor.getBoundingClientRect(),
          container.getBoundingClientRect(),
          { width: el.offsetWidth, height: el.offsetHeight },
          window.innerHeight,
        ),
      );
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [anchor, container]);

  // Focus chip đầu tiên, không cuộn trang
  useEffect(() => {
    const first = ref.current?.querySelector<HTMLElement>('button, input');
    first?.focus({ preventScroll: true });
  }, []);

  useEffect(() => {
    const onPointerDown = (e: PointerEvent) => {
      const target = e.target as Node;
      if (ref.current?.contains(target) || anchor.contains(target)) return;
      onCloseRef.current(false);
    };
    // Sự kiện scroll không nổi bọt nhưng đi qua pha capture của tổ tiên: bắt được dải ngang cuộn.
    // Cột dọc là tổ tiên của khung chứa nên cuộn cột không đóng bảng (bảng trôi theo thẻ).
    const onScroll = (e: Event) => {
      if (e.target instanceof Node && ref.current?.contains(e.target)) return;
      onCloseRef.current(false);
    };
    const onResize = () => onCloseRef.current(false);
    document.addEventListener('pointerdown', onPointerDown, true);
    container.addEventListener('scroll', onScroll, { capture: true, passive: true });
    window.addEventListener('resize', onResize, { passive: true });
    return () => {
      document.removeEventListener('pointerdown', onPointerDown, true);
      container.removeEventListener('scroll', onScroll, { capture: true });
      window.removeEventListener('resize', onResize);
    };
  }, [anchor, container]);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      // Chặn để Sheet (nghe Esc trên window) không đóng theo
      e.stopPropagation();
      e.preventDefault();
      onClose(true);
    }
  };

  const label = t('discovery.addTo.title', { name: placeName });

  return (
    <div
      ref={ref}
      id="discovery-add-popover"
      role="dialog"
      aria-label={label}
      data-testid="discovery-add-popover"
      data-up={pos?.up ? 'true' : undefined}
      onKeyDown={onKeyDown}
      // Chưa đo xong thì ẩn (visibility, không opacity) để không nháy ở góc trên
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
      className="absolute z-30 w-[min(288px,100%)] rounded-card border border-line bg-surface p-3 shadow-float"
    >
      <ActivityTargetPicker
        selectedId={null}
        onSelect={onSelect}
        label={label}
        size="lg"
        bare
        testId="discovery-add-picker"
      />
    </div>
  );
};
