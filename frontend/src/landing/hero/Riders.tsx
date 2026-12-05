// Bốn xe máy hội tụ trên lòng đường phố hero (trang trí, aria-hidden — nằm trong HeroStreet).
// Vị trí đặt bằng style.left sau khi bố cục xong (đo cửa sổ app); resize/font tải xong chỉ đặt lại vị trí,
// không chạy lại. Mở màn chạy một lần mỗi lượt tải trang (cờ cấp module), mức static đứng sẵn.
import React, { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { MotionTier } from '../../motion/useMotionTier';
import { CAST, avatarFor } from '../cast';
import { ARRIVAL, arrival, riderSlots, runArrival } from './riderAnimation';

/**
 * Xe tay ga + người lái (avatar thật của nhân vật làm đầu), khung 112 × 104, đầu xe quay phải.
 * Đèn pha/đèn hậu là nhóm riêng `.hero-rider-lights` chỉ đổi opacity theo data-sky; mũ Noel chỉ hiện mùa Noel.
 */
const RiderArt: React.FC<{ id: string; ride: string; shirt: string; avatar: string }> = ({ id, ride, shirt, avatar }) => (
  <svg className="hero-rider-art" viewBox="0 0 112 104" aria-hidden="true" focusable="false">
    <defs>
      <clipPath id={`hero-hc-${id}`}>
        <circle cx="42" cy="17" r="15" />
      </clipPath>
      <linearGradient id={`hero-beam-${id}`} x1="0" x2="1">
        <stop offset="0" stopColor="#FFF3C4" stopOpacity={0.75} />
        <stop offset="1" stopColor="#FFF3C4" stopOpacity={0} />
      </linearGradient>
    </defs>
    <g className="hero-rider-lights">
      <path d="M98 46 L142 60 L142 86 Z" fill={`url(#hero-beam-${id})`} />
      <circle cx="7" cy="67" r="7" fill="#EF4444" fillOpacity={0.35} />
    </g>
    <ellipse cx="57" cy="101" rx="50" ry="3" fill="#000" fillOpacity={0.22} />
    {[26, 90].map((cx) => (
      <g key={cx}>
        <circle cx={cx} cy="89" r="11.5" fill="#1C2029" />
        <circle cx={cx} cy="89" r="6.5" fill="#A8B0BD" />
        <circle cx={cx} cy="89" r="2.4" fill="#4B5563" />
      </g>
    ))}
    <rect x="10" y="83" width="22" height="4" rx="2" fill="#9CA3AF" />
    <path d="M90 74 L90 89" stroke="#4B5563" strokeWidth={3.2} strokeLinecap="round" />
    {/* thân sau + ốp sườn */}
    <path
      d="M5 74 C5 63 12 57 22 57 L58 57 C62 57 63 61 62 65 L60 77 L42 77 C40 70 33 67 25 70 C18 72 12 76 5 76 Z"
      fill={ride}
    />
    <path d="M14 63 C24 60 44 60 58 61" stroke="#fff" strokeOpacity={0.35} strokeWidth={2} fill="none" strokeLinecap="round" />
    <rect x="4" y="64" width="4" height="6" rx="1.5" fill="#EF4444" />
    <rect x="42" y="74" width="34" height="5" rx="2.5" fill="#2A2F3A" />
    {/* yếm trước: bản rộng, đỉnh bo tròn ôm cổ lái */}
    <path
      d="M68 80 C69 70 73 58 77 47 C78 43 80 40 84 40 L92 40 C95 40 96.5 43 96.5 47 C96.5 58 98.5 68 102.5 77 L99 82 L70 82 Z"
      fill={ride}
    />
    <path d="M80 46 C78.5 58 76.5 70 75 80" stroke="#000" strokeOpacity={0.13} strokeWidth={3} fill="none" strokeLinecap="round" />
    <path d="M93 44 C93.5 56 95.5 66 99 75" stroke="#fff" strokeOpacity={0.3} strokeWidth={1.6} fill="none" strokeLinecap="round" />
    <path d="M80 82 C82 74 98 73 104 81 L100 82.5 C96 78 87 78 84 83 Z" fill={ride} />
    <ellipse cx="96" cy="48" rx="2.6" ry="3.2" fill="#FFF6D6" />
    {/* cổ lái + ốp ghi đông + gương */}
    <path d="M87 40 L85 32" stroke="#2A2F3A" strokeWidth={3.4} strokeLinecap="round" />
    <path d="M76 30.5 C76 27.5 79 26 83 26 L88.5 26 C91 26 92 28.5 90.5 31 L87 33 L79 33 Z" fill={ride} />
    <path d="M72.5 29.5 H77" stroke="#2A2F3A" strokeWidth={4} strokeLinecap="round" />
    <path d="M83 26 L86 18" stroke="#2A2F3A" strokeWidth={1.6} />
    <ellipse cx="86.6" cy="17" rx="2.8" ry="1.9" fill="#64748B" />
    {/* yên + người lái */}
    <path d="M18 57 C18 51 24 50 32 50 L54 50 C59 50 60 54 58 57 Z" fill="#2A2F3A" />
    <path d="M38 52 L60 54" stroke="#334155" strokeWidth={10} strokeLinecap="round" />
    <path d="M60 54 L64 71" stroke="#334155" strokeWidth={8} strokeLinecap="round" />
    <path d="M60 73 H71" stroke="#1F2937" strokeWidth={5} strokeLinecap="round" />
    <path d="M29 53 C26 41 30 31 41 29 C50 28 53 36 51 53 Z" fill={shirt} />
    <path d="M44 35 L60 41 L75 29" stroke={shirt} strokeWidth={6.5} fill="none" strokeLinecap="round" strokeLinejoin="round" />
    <circle cx="75" cy="28.5" r="3.2" fill="#F2C9A0" />
    <circle cx="42" cy="17" r="16.5" fill="#fff" />
    <image href={avatar} x="27" y="2" width="30" height="30" clipPath={`url(#hero-hc-${id})`} />
    <g className="hero-xmas-only">
      <path d="M27 5.5 C29 -6 45 -11 55 -5 C60 -2 63 3 64.5 9 L58 5.5 Z" fill="#D62828" />
      <rect x="25" y="2.5" width="34" height="6.5" rx="3.2" fill="#fff" />
      <circle cx="65" cy="10" r="3.2" fill="#fff" />
    </g>
  </svg>
);

export interface RidersProps {
  /** Cửa sổ phòng mẫu: xe dừng dưới tâm của nó khi màn rộng. */
  anchorRef: React.RefObject<HTMLElement>;
  tier: MotionTier;
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

export const Riders: React.FC<RidersProps> = ({ anchorRef, tier }) => {
  const { t } = useTranslation();
  const layerRef = useRef<HTMLDivElement>(null);
  const riderRefs = useRef<(HTMLDivElement | null)[]>([]);
  // Đã chạy ở lần mount trước (về lại trang chủ) hoặc mức static → nhãn tên hiện ngay
  const [arrived, setArrived] = useState(
    () => tier === 'static' || (arrival.startedAt !== null && performance.now() - arrival.startedAt >= ARRIVAL.tagsAtMs),
  );

  useIsoLayoutEffect(() => {
    const layer = layerRef.current;
    if (!layer) return;
    const place = (): number[] => {
      const base = layer.getBoundingClientRect();
      const a = anchorRef.current?.getBoundingClientRect();
      const slots = riderSlots({
        width: layer.clientWidth,
        anchorCenterX: a && a.width > 0 ? a.left - base.left + a.width / 2 : null,
        viewportWidth: window.innerWidth,
      });
      riderRefs.current.forEach((el, i) => {
        if (el) el.style.left = `${slots[i]}px`;
      });
      return slots;
    };
    const slots = place();

    if (arrival.startedAt === null) {
      const els = riderRefs.current.filter((el): el is HTMLDivElement => el !== null && typeof el.animate === 'function');
      const n = runArrival(els, slots, layer.clientWidth, tier);
      arrival.startedAt = n > 0 ? performance.now() : -Infinity;
    }
    // Nhãn tên hiện khi xe đã dừng; StrictMode chạy effect hai lần nên tính theo mốc bắt đầu, không theo timer cũ
    const left = ARRIVAL.tagsAtMs - (performance.now() - arrival.startedAt);
    let tagTimer: ReturnType<typeof setTimeout> | undefined;
    if (left > 0) tagTimer = setTimeout(() => setArrived(true), left);
    else setArrived(true);

    const onResize = () => place();
    window.addEventListener('resize', onResize);
    const ro = typeof ResizeObserver !== 'undefined' ? new ResizeObserver(onResize) : null;
    if (ro && anchorRef.current) ro.observe(anchorRef.current);
    // Font display tải xong làm cột chữ đổi bề rộng → cửa sổ app dịch → đặt lại chỗ dừng
    let alive = true;
    document.fonts?.ready.then(() => {
      if (alive) place();
    });
    return () => {
      alive = false;
      window.removeEventListener('resize', onResize);
      ro?.disconnect();
      if (tagTimer) clearTimeout(tagTimer);
    };
    // Chỉ chạy lúc mount: đổi mức chuyển động giữa chừng không chạy lại mở màn
  }, []);

  return (
    <div ref={layerRef} className="hero-riders" data-arrived={arrived ? 'true' : 'false'}>
      {CAST.map((c, i) => (
        <div
          key={c.id}
          ref={(el) => {
            riderRefs.current[i] = el;
          }}
          className="hero-rider"
          data-rev={i % 2 === 1 ? 'true' : undefined}
          style={{ '--i': i } as React.CSSProperties}
        >
          <RiderArt id={c.id} ride={c.rideColor} shirt={c.shirtColor} avatar={avatarFor(c.id)} />
          <span className="hero-rider-tag">{t(`landing.cast.${c.id}`)}</span>
        </div>
      ))}
    </div>
  );
};
