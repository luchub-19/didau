// Hero landing (T-125, PLAN §4.1 dòng 1): tiêu đề 2 dòng nhấn mạnh dòng chính + 2 CTA + "vào lại phòng" ở cột
// trái; cửa sổ phòng mẫu bấm được ở cột phải (> 960px) hoặc dưới chữ (≤ 960px); phố đêm + bốn bạn hội tụ ôm đáy.
// Một khoảnh khắc cho màn này: bốn bạn hội tụ (một lần/lượt tải). Còn lại chỉ phản hồi thao tác.
// LCP phải là tiêu đề: bản đồ mini chụp sang canvas 2D (không phải <img>), nạp sau `load` của trang.
import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MotionTier } from '../../motion/useMotionTier';
import { NightStreet } from './NightStreet';
import { Riders } from './Riders';
import { RoomWindow } from './RoomWindow';
import './hero.css';

export interface HeroProps {
  tier: MotionTier;
  /** Hàng 2 CTA (Tạo phòng / Nhập mã) do LandingPage dựng, vì nó giữ ref cho IntersectionObserver của thanh đỉnh. */
  cta: (className: string, style: React.CSSProperties) => React.ReactNode;
  resumeCode: string | null;
  onResume: () => void;
}

// Chữ hero "lên theo dòng" một lần lúc tải; --i = bậc trễ theo bước so le 90 ms (landing.css)
const intro = (i: number) => ({ className: 'landing-intro', style: { '--i': i } as React.CSSProperties });

export const Hero: React.FC<HeroProps> = ({ tier, cta, resumeCode, onResume }) => {
  const { t } = useTranslation();
  const appRef = useRef<HTMLDivElement>(null);
  // Phố "bật đèn" ở khung hình sau mount để chuyển tiếp chạy; static thì sáng ngay
  const [lit, setLit] = useState(tier === 'static');
  useEffect(() => {
    if (lit) return;
    const id = requestAnimationFrame(() => setLit(true));
    return () => cancelAnimationFrame(id);
  }, [lit]);

  return (
    <section id="hero" aria-labelledby="hero-title" className="hero">
      <div className="landing-wrap hero-grid">
        <div className="hero-copy">
          <h1 id="hero-title" className="landing-h1">
            <span className={`hero-title-main block ${intro(0).className}`} style={intro(0).style}>
              {t('landing.hero.titleA')}
            </span>{' '}
            <span
              className={`hero-title-sub mt-1.5 block text-lamp ${intro(1).className}`}
              style={intro(1).style}
            >
              {t('landing.hero.titleB')}
            </span>
          </h1>
          {cta(intro(2.2).className, intro(2.2).style)}
          {resumeCode ? (
            <p className={`mt-[18px] text-sm text-night-moon-3 ${intro(3).className}`} style={intro(3).style}>
              {t('landing.hero.resume')}{' '}
              <button
                type="button"
                data-cta="resume"
                onClick={onResume}
                className="inline-flex min-h-[44px] items-center rounded text-night-moon-2 underline underline-offset-4 [@media(hover:hover)]:hover:text-night-moon"
              >
                {t('landing.hero.resumeLink', { code: resumeCode })}
              </button>
            </p>
          ) : null}
        </div>
        <RoomWindow ref={appRef} tier={tier} />
      </div>
      <NightStreet lit={lit}>
        <Riders anchorRef={appRef} tier={tier} />
      </NightStreet>
    </section>
  );
};
