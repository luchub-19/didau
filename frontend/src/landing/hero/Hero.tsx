// Hero landing (T-125, PLAN §4.1 dòng 1): tiêu đề 2 dòng nhấn mạnh dòng chính + 2 CTA + "vào lại phòng" ở cột
// trái; cửa sổ phòng mẫu bấm được ở cột phải (> 960px) hoặc dưới chữ (≤ 960px); phố Sài Gòn + bốn bạn hội tụ ôm đáy.
// Sau chữ là bầu trời theo theme (2026-12-04): Tối = đêm sao + trăng, Sáng = ngày mây + mặt trời; đổi theme thì trăng
// lặn/mặt trời mọc, mây bay vào từ hai mép (~2 s). Thỉnh thoảng có sự kiện trên trời (skyShow.ts); mùa Noel có tuyết,
// xe tuần lộc và trang trí phố.
// LCP phải là tiêu đề: bản đồ mini chụp sang canvas 2D (không phải <img>), nạp sau `load` của trang.
import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CaretDown, ClockCounterClockwise } from '../../components/ui/Icon';
import { downgradeMotionTier, type MotionTier } from '../../motion/useMotionTier';
import { MAX_RECENT_ROOMS, type RecentRoomEntry } from '../../services/storage/tokenStorage';
import { HeroSky, type HeroSkyRefs } from './HeroSky';
import { HeroStreet } from './HeroStreet';
import { Riders } from './Riders';
import { RoomWindow } from './RoomWindow';
import { createSkyMotion, probeFps, tierForFps, type SkyMotion } from './skyMotion';
import { createSkyShow, type Sky, type SkyShow } from './skyShow';
import { SKY_MS, SKY_MS_STATIC } from './useSky';
import './hero.css';

export interface HeroProps {
  tier: MotionTier;
  /** Hàng 2 CTA (Tạo phòng / Nhập mã) do LandingPage dựng, vì nó giữ ref cho IntersectionObserver của thanh đỉnh. */
  cta: (className: string, style: React.CSSProperties) => React.ReactNode;
  resumeCode: string | null;
  onResume: () => void;
  /** Danh sách tối đa 6 phòng gần đây của user hiện tại. */
  recentRooms?: RecentRoomEntry[];
  onSelectRoom?: (room: RecentRoomEntry) => void;
  /** Mở sẵn dropdown (dùng cho test SSR). */
  defaultRecentOpen?: boolean;
  /** Trời hiện tại (theo theme, LandingPage quyết qua useSky). */
  sky?: Sky;
  /** Mùa Noel: tuyết, xe tuần lộc, trang trí phố. */
  xmas?: boolean;
}

const useIsoLayoutEffect = typeof window !== 'undefined' ? useLayoutEffect : useEffect;

// Chữ hero "lên theo dòng" một lần lúc tải; --i = bậc trễ theo bước so le 90 ms (landing.css)
const intro = (i: number) => ({ className: 'landing-intro', style: { '--i': i } as React.CSSProperties });

export const Hero: React.FC<HeroProps> = ({
  tier,
  cta,
  resumeCode,
  onResume,
  recentRooms,
  onSelectRoom,
  defaultRecentOpen = false,
  sky = 'night',
  xmas = false,
}) => {
  const { t } = useTranslation();
  const appRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [recentOpen, setRecentOpen] = useState(defaultRecentOpen);
  const heroRef = useRef<HTMLElement>(null);
  const snowRef = useRef<HTMLDivElement>(null);
  const fxNight = useRef<HTMLDivElement>(null);
  const fxDay = useRef<HTMLDivElement>(null);
  const fxAll = useRef<HTMLDivElement>(null);
  const fxTop = useRef<HTMLDivElement>(null);
  const moon = useRef<HTMLDivElement>(null);
  const sun = useRef<HTMLDivElement>(null);
  const sunLow = useRef<HTMLDivElement>(null);
  const dawn = useRef<HTMLDivElement>(null);
  const streetDawn = useRef<HTMLDivElement>(null);
  const skyRefs = useMemo<HeroSkyRefs>(() => ({ moon, sun, sunLow, dawn, fxNight, fxDay, fxAll, fxTop }), []);
  const motionRef = useRef<SkyMotion | null>(null);
  const prevSky = useRef(sky);
  const showRef = useRef<SkyShow | null>(null);
  // Trạng thái lúc mount (đổi sau đó đi qua setSky/setTier/setXmas, không dựng lại)
  const startRef = useRef({ sky, tier, xmas });

  // Sự kiện bầu trời + tuyết: tạo một lần khi mount; trời/mức/mùa đổi thì báo cho nó
  useEffect(() => {
    const hero = heroRef.current;
    const [n, d, a, t, sn] = [fxNight.current, fxDay.current, fxAll.current, fxTop.current, snowRef.current];
    if (!hero || !n || !d || !a || !t || !sn || typeof hero.animate !== 'function') return;
    const show = createSkyShow({ hero, fxNight: n, fxDay: d, fxAll: a, fxTop: t, snow: sn }, startRef.current);
    showRef.current = show;
    // Bảng thử khi dev: window.__heroSky.fire('falcon' | 'santa' | ...)
    if (import.meta.env.DEV) (window as unknown as { __heroSky?: SkyShow }).__heroSky = show;
    return () => {
      show.destroy();
      showRef.current = null;
    };
  }, []);
  useEffect(() => showRef.current?.setSky(sky), [sky]);

  // Màn chuyển ngày/đêm của trăng/mặt trời/ráng hồng (skyMotion.ts): chạy trong layout effect để cùng khung với
  // data-sky mới (không có khung nào hiện trạng thái cuối trước khi animation bắt đầu)
  useIsoLayoutEffect(() => {
    const [mo, su, sl, da, sd] = [moon.current, sun.current, sunLow.current, dawn.current, streetDawn.current];
    if (!mo || !su || !sl || !da || !sd) return;
    const motion = createSkyMotion({ moon: mo, sun: su, sunLow: sl, skyDawn: da, streetDawn: sd });
    motionRef.current = motion;
    return () => {
      motion.destroy();
      motionRef.current = null;
    };
  }, []);
  useIsoLayoutEffect(() => {
    if (prevSky.current === sky) return;
    prevSky.current = sky;
    const still = tier === 'static';
    const ms = still ? SKY_MS_STATIC : SKY_MS;
    motionRef.current?.go(sky, ms, still);
    // Máy không theo kịp (thường là Firefox không có WebRender phần cứng) ⇒ tự hạ mức, không bao giờ nâng lại
    if (tier === 'static') return;
    return probeFps(ms, (fps) => {
      const to = tierForFps(fps, 'transition');
      if (to) downgradeMotionTier(to, `hero sky transition ${fps} fps`);
    });
  }, [sky, tier]);

  // Đo thêm một lần lúc đứng yên (sau khi chữ/xe đã vào chỗ): tuyết, mây trôi, sao nhấp nháy chạy liên tục
  useEffect(() => {
    if (startRef.current.tier !== 'full') return;
    let stop = () => {};
    const id = setTimeout(() => {
      stop = probeFps(2000, (fps) => {
        const to = tierForFps(fps, 'idle');
        if (to) downgradeMotionTier(to, `hero idle ${fps} fps`);
      });
    }, 4000);
    return () => {
      clearTimeout(id);
      stop();
    };
  }, []);
  useEffect(() => showRef.current?.setTier(tier), [tier]);
  useEffect(() => showRef.current?.setXmas(xmas), [xmas]);

  // Hợp nhất danh sách phòng gần đây (tối đa 6); tương thích ngược nếu chỉ truyền `resumeCode`
  const rooms = useMemo<RecentRoomEntry[]>(() => {
    if (recentRooms && recentRooms.length > 0) {
      return recentRooms.slice(0, MAX_RECENT_ROOMS);
    }
    if (resumeCode) {
      return [
        {
          roomId: '',
          roomCode: resumeCode,
          roomTitle: '',
          updatedAt: 0,
        },
      ];
    }
    return [];
  }, [recentRooms, resumeCode]);

  // Đóng dropdown khi bấm ra ngoài hoặc nhấn Esc
  useEffect(() => {
    if (!recentOpen) return;
    const onPointerDown = (e: PointerEvent) => {
      if (dropdownRef.current && !dropdownRef.current.contains(e.target as Node)) {
        setRecentOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setRecentOpen(false);
    };
    document.addEventListener('pointerdown', onPointerDown);
    document.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('pointerdown', onPointerDown);
      document.removeEventListener('keydown', onKeyDown);
    };
  }, [recentOpen]);

  const handlePickRoom = (room: RecentRoomEntry) => {
    setRecentOpen(false);
    if (onSelectRoom) {
      onSelectRoom(room);
    } else {
      onResume();
    }
  };

  return (
    <section
      ref={heroRef}
      id="hero"
      aria-labelledby="hero-title"
      className="hero"
      data-xmas={xmas ? 'true' : undefined}
    >
      <HeroSky refs={skyRefs} />
      <div className="landing-wrap hero-grid" data-recent-open={recentOpen ? 'true' : undefined}>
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
          {rooms.length > 0 ? (
            <div
              ref={dropdownRef}
              className={`relative mt-5 block min-[601px]:inline-block ${intro(3).className}`}
              style={intro(3).style}
            >
              <button
                type="button"
                data-cta="resume"
                data-testid="recent-rooms-trigger"
                aria-haspopup="menu"
                aria-expanded={recentOpen}
                onClick={() => setRecentOpen((v) => !v)}
                className="inline-flex min-h-[42px] items-center gap-2.5 rounded-full border border-night-moon/20 bg-night-moon/[0.06] px-4 py-2 text-sm font-medium text-night-moon transition-colors hover:border-night-moon/35 hover:bg-night-moon/12 focus-visible:outline focus-visible:outline-2 focus-visible:outline-lamp"
              >
                <ClockCounterClockwise size={16} className="shrink-0 text-lamp" aria-hidden="true" />
                <span>{t('landing.hero.recentRooms')}</span>
                <span className="inline-flex h-5 min-w-[20px] items-center justify-center rounded-full bg-lamp/20 px-1.5 text-xs font-semibold text-lamp tabular-nums">
                  {rooms.length}
                </span>
                <CaretDown
                  size={14}
                  className={`shrink-0 text-night-moon-2 transition-transform duration-200 ${
                    recentOpen ? 'rotate-180' : ''
                  }`}
                  aria-hidden="true"
                />
              </button>

              {recentOpen && (
                <div
                  role="menu"
                  aria-label={t('landing.hero.recentRooms')}
                  data-testid="recent-rooms-dropdown"
                  className="relative z-40 mt-2 w-80 max-w-full overflow-hidden rounded-2xl border border-night-moon/15 bg-night p-1.5 shadow-2xl min-[601px]:absolute min-[601px]:left-0 min-[601px]:top-full min-[601px]:max-w-[calc(100vw-2rem)]"
                >
                  <div className="flex items-center justify-between px-3 py-1.5 text-[11px] font-semibold uppercase tracking-wider text-night-moon-3">
                    <span>{t('landing.hero.recentRooms')}</span>
                    <span className="tabular-nums">
                      {rooms.length}/{MAX_RECENT_ROOMS}
                    </span>
                  </div>
                  <ul className="space-y-0.5">
                    {rooms.map((room) => {
                      const title = room.roomTitle.trim() || t('landing.hero.recentRoomUntitled');
                      return (
                        <li key={room.roomId || room.roomCode}>
                          <button
                            type="button"
                            role="menuitem"
                            data-testid={`recent-room-item-${room.roomCode}`}
                            onClick={() => handlePickRoom(room)}
                            className="group flex w-full items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition-colors hover:bg-night-moon/10 focus-visible:bg-night-moon/10 focus-visible:outline-none"
                          >
                            <span className="flex min-w-0 flex-1 items-baseline gap-1.5 text-sm text-night-moon">
                              <span className="min-w-0 truncate font-semibold">{title}</span>
                              <span className="text-night-moon-3" aria-hidden="true">–</span>
                              <span className="shrink-0 font-mono text-xs font-semibold tracking-wider text-lamp">
                                {room.roomCode}
                              </span>
                            </span>
                            <ArrowRight
                              size={14}
                              className="shrink-0 text-night-moon-3 transition-transform group-hover:translate-x-0.5 group-hover:text-night-moon"
                              aria-hidden="true"
                            />
                          </button>
                        </li>
                      );
                    })}
                  </ul>
                </div>
              )}
            </div>
          ) : null}
        </div>
        <RoomWindow ref={appRef} tier={tier} />
      </div>
      <HeroStreet dawnRef={streetDawn}>
        <Riders anchorRef={appRef} tier={tier} />
      </HeroStreet>
      <div ref={snowRef} className="hero-snow hero-xmas-only" aria-hidden="true" />
    </section>
  );
};
