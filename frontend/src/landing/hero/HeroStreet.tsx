// Phố Sài Gòn ở đáy hero (trang trí, aria-hidden). Các lớp là ẢNH vẽ sẵn lặp ngang (art/*.webp, sinh từ street.ts bằng
// scripts/hero-art.mjs): phố ngày ở đáy, phố đêm phủ lên chỉ đổi opacity, ráng bình minh là một dải gradient, mùa Noel
// thêm lớp trang trí + 2 nhóm đèn nháy. Đo 2026-12-05: để SVG hàng nghìn hình ở đây thì Firefox raster lại bằng CPU
// mỗi lần lớp đổi opacity (màn chuyển 4–6 fps); ảnh thì chỉ ghép texture.
import React from 'react';

/** Dải phố ôm đáy hero; `children` = lớp xe (Riders) chạy trên lòng đường. */
export const HeroStreet: React.FC<{ dawnRef?: React.Ref<HTMLDivElement>; children?: React.ReactNode }> = ({
  dawnRef,
  children,
}) => (
  <div className="hero-street" aria-hidden="true">
    <div className="hero-st hero-st-day" />
    <div className="hero-st hero-st-night" />
    <div ref={dawnRef} className="hero-st-dawn" />
    <div className="hero-xmas-only hero-st hero-st-xmas" />
    <div className="hero-xmas-only hero-xl-wrap">
      <div className="hero-xl hero-xl-a" style={{ '--d': '1.4s', '--dl': '0s' } as React.CSSProperties} />
      <div className="hero-xl hero-xl-b" style={{ '--d': '1.9s', '--dl': '-0.6s' } as React.CSSProperties} />
    </div>
    {children}
  </div>
);
