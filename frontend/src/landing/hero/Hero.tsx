// Hero landing (T-125, PLAN §4.1 dòng 1): tiêu đề 2 dòng nhấn mạnh dòng chính + 2 CTA + "vào lại phòng" ở cột
// trái; cửa sổ phòng mẫu bấm được ở cột phải (> 960px) hoặc dưới chữ (≤ 960px); phố đêm + bốn bạn hội tụ ôm đáy.
// Một khoảnh khắc cho màn này: bốn bạn hội tụ (một lần/lượt tải). Còn lại chỉ phản hồi thao tác.
// LCP phải là tiêu đề: bản đồ mini chụp sang canvas 2D (không phải <img>), nạp sau `load` của trang.
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { ArrowRight, CaretDown, ClockCounterClockwise } from '../../components/ui/Icon';
import type { MotionTier } from '../../motion/useMotionTier';
import { MAX_RECENT_ROOMS, type RecentRoomEntry } from '../../services/storage/tokenStorage';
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
  /** Danh sách tối đa 6 phòng gần đây của user hiện tại. */
  recentRooms?: RecentRoomEntry[];
  onSelectRoom?: (room: RecentRoomEntry) => void;
  /** Mở sẵn dropdown (dùng cho test SSR). */
  defaultRecentOpen?: boolean;
}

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
}) => {
  const { t } = useTranslation();
  const appRef = useRef<HTMLDivElement>(null);
  const dropdownRef = useRef<HTMLDivElement>(null);
  const [recentOpen, setRecentOpen] = useState(defaultRecentOpen);
  // Phố "bật đèn" ở khung hình sau mount để chuyển tiếp chạy; static thì sáng ngay
  const [lit, setLit] = useState(tier === 'static');
  useEffect(() => {
    if (lit) return;
    const id = requestAnimationFrame(() => setLit(true));
    return () => cancelAnimationFrame(id);
  }, [lit]);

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
          {rooms.length > 0 ? (
            <div
              ref={dropdownRef}
              className={`relative mt-5 inline-block ${intro(3).className}`}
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
                  className="absolute left-0 top-full z-40 mt-2 w-80 max-w-[calc(100vw-2rem)] overflow-hidden rounded-2xl border border-night-moon/15 bg-night/95 p-1.5 shadow-2xl backdrop-blur-md"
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
                            <span className="min-w-0 flex-1 truncate text-sm text-night-moon">
                              <span className="font-semibold">{title}</span>
                              <span className="mx-1.5 text-night-moon-3" aria-hidden="true">–</span>
                              <span className="font-mono text-xs font-semibold tracking-wider text-lamp">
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
      <NightStreet lit={lit}>
        <Riders anchorRef={appRef} tier={tier} />
      </NightStreet>
    </section>
  );
};
