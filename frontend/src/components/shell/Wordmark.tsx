import React from 'react';
import '@fontsource/bricolage-grotesque/latin-800.css';
import logoTripper from '../../assets/logo-tripper.png';

/** Tên thương hiệu cố định (không dịch): nhãn cho trình đọc màn hình của logo chữ. */
export const BRAND_NAME = 'Tripper';

export interface WordmarkProps {
  /**
   * 'full': biểu tượng logo chữ T trong suốt + chữ "Tripper".
   * 'mark': chỉ biểu tượng logo chữ T — cho chỗ hẹp (thanh trên trong phòng, mobile).
   */
  variant?: 'full' | 'mark';
  /** Cỡ chữ "Tripper" (px) với 'full'; cạnh khung logo (px) với 'mark'. */
  size?: number;
  /**
   * Màu CSS viết thẳng (dùng trong thẻ PNG, nơi palette đổi độc lập với trang).
   * Bỏ trống thì lấy token trang: `text-ink`.
   */
  inkColor?: string;
  accentColor?: string;
  className?: string;
}

const DISPLAY_FONT = "'Bricolage Grotesque', 'Be Vietnam Pro', system-ui, sans-serif";

/** Logo & chữ thương hiệu Tripper. Phần tử ngoài mang `role="img"` + `aria-label={BRAND_NAME}`. */
export const Wordmark: React.FC<WordmarkProps> = ({
  variant = 'full',
  size,
  inkColor,
  className = '',
}) => {
  if (variant === 'mark') {
    const side = size ?? 32;
    return (
      <span
        role="img"
        aria-label={BRAND_NAME}
        className={`inline-flex shrink-0 items-center justify-center ${className}`}
        style={{ width: side, height: side }}
      >
        <img
          src={logoTripper}
          alt=""
          aria-hidden="true"
          className="h-full w-full object-contain select-none"
        />
      </span>
    );
  }

  const top = size ?? 26;
  const markSize = Math.round(top * 1.18);
  const gap = Math.max(6, Math.round(top * 0.28));
  return (
    <span
      role="img"
      aria-label={BRAND_NAME}
      className={`inline-flex items-center ${className}`}
      style={{ gap }}
    >
      <img
        src={logoTripper}
        alt=""
        aria-hidden="true"
        style={{ width: markSize, height: markSize, objectFit: 'contain' }}
        className="shrink-0 select-none"
      />
      <span
        aria-hidden="true"
        className={inkColor ? undefined : 'text-ink'}
        style={{
          fontFamily: DISPLAY_FONT,
          fontWeight: 800,
          fontSize: top,
          lineHeight: 1,
          letterSpacing: '-0.025em',
          color: inkColor,
        }}
      >
        Tripper
      </span>
    </span>
  );
};
