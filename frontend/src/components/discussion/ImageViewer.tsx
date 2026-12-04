import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ArrowRight,
  CircleNotch,
  MagnifyingGlassMinus,
  MagnifyingGlassPlus,
  WarningCircle,
  X,
} from '../ui/Icon';

export interface ViewerImage {
  /** Khoá ổn định (id tin nhắn) để giữ đúng ảnh khi danh sách đổi do tin mới tới */
  key: string;
  src: string;
  /** Ảnh mờ giữ chỗ trong lúc tải */
  thumb?: string;
  alt: string;
  caption?: string;
  senderName?: string;
}

/** Nhãn hiển thị (chỗ gọi truyền theo ngôn ngữ hiện tại) */
export interface ImageViewerLabels {
  dialog: string;
  close: string;
  zoomIn: string;
  zoomOut: string;
  prev: string;
  next: string;
  loadFailed: string;
}

export interface ImageViewerProps {
  images: ViewerImage[];
  index: number;
  onIndexChange: (index: number) => void;
  onClose: () => void;
  labels: ImageViewerLabels;
}

const MIN_SCALE = 1;
const MAX_SCALE = 5;
const DOUBLE_TAP_SCALE = 2.5;
const SWIPE_NAV_PX = 60;
const SWIPE_CLOSE_PX = 110;
const TAP_SLOP_PX = 8;
const DOUBLE_TAP_MS = 280;

interface Transform {
  scale: number;
  x: number;
  y: number;
}

const IDENTITY: Transform = { scale: 1, x: 0, y: 0 };

const clamp = (v: number, lo: number, hi: number) => Math.min(hi, Math.max(lo, v));

/**
 * Trình xem ảnh toàn màn hình cho chat: phóng to (lăn chuột, chụm 2 ngón, bấm đúp, nút +/−), kéo khi đã phóng,
 * vuốt ngang để chuyển ảnh, vuốt xuống để đóng; phím Esc/←/→/+/−/0.
 * Gắn thẳng vào document.body để không bị khung modal (overflow-hidden, transform) cắt.
 */
export const ImageViewer: React.FC<ImageViewerProps> = ({ images, index, onIndexChange, onClose, labels }) => {
  const count = images.length;
  const current = images[index];

  const [t, setT] = useState<Transform>(IDENTITY);
  const [gesturing, setGesturing] = useState(false);
  const [swipeDy, setSwipeDy] = useState(0);
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  const stageRef = useRef<HTMLDivElement>(null);
  const imgRef = useRef<HTMLImageElement>(null);
  const rootRef = useRef<HTMLDivElement>(null);
  const closeBtnRef = useRef<HTMLButtonElement>(null);
  const tRef = useRef(t);
  tRef.current = t;

  // Trạng thái cử chỉ (không cần re-render)
  const pointers = useRef(new Map<number, { x: number; y: number }>());
  const gesture = useRef<{
    startX: number;
    startY: number;
    startT: Transform;
    moved: boolean;
    pinchDist: number;
    pinchMid: { x: number; y: number };
    onBackdrop: boolean;
  } | null>(null);
  const lastTap = useRef<{ time: number; x: number; y: number } | null>(null);

  const hasPrev = index > 0;
  const hasNext = index < count - 1;

  const goPrev = useCallback(() => {
    if (index > 0) onIndexChange(index - 1);
  }, [index, onIndexChange]);
  const goNext = useCallback(() => {
    if (index < count - 1) onIndexChange(index + 1);
  }, [index, count, onIndexChange]);

  // Đổi ảnh: về khung vừa màn hình, chờ tải lại
  useLayoutEffect(() => {
    setT(IDENTITY);
    setSwipeDy(0);
    setFailed(false);
    const img = imgRef.current;
    setLoaded(Boolean(img && img.complete && img.naturalWidth > 0));
  }, [current?.src]);

  // Tải trước ảnh kề bên để bấm next/back không phải chờ
  useEffect(() => {
    for (const i of [index - 1, index + 1]) {
      const src = images[i]?.src;
      if (src) {
        const pre = new Image();
        pre.src = src;
      }
    }
  }, [index, images]);

  /** Giới hạn kéo để mép ảnh không trôi vào giữa màn hình. */
  const clampPan = useCallback((next: Transform): Transform => {
    const stage = stageRef.current;
    const img = imgRef.current;
    if (!stage || !img) return next;
    const maxX = Math.max(0, (img.offsetWidth * next.scale - stage.clientWidth) / 2);
    const maxY = Math.max(0, (img.offsetHeight * next.scale - stage.clientHeight) / 2);
    return { scale: next.scale, x: clamp(next.x, -maxX, maxX), y: clamp(next.y, -maxY, maxY) };
  }, []);

  /** Phóng tới `scale` mà giữ nguyên điểm (clientX, clientY) dưới ngón tay/con trỏ. */
  const zoomAt = useCallback(
    (scale: number, clientX?: number, clientY?: number, from: Transform = tRef.current) => {
      const stage = stageRef.current;
      const s2 = clamp(scale, MIN_SCALE, MAX_SCALE);
      if (s2 === MIN_SCALE) return IDENTITY;
      if (!stage || clientX === undefined || clientY === undefined) {
        return clampPan({ scale: s2, x: from.x * (s2 / from.scale), y: from.y * (s2 / from.scale) });
      }
      const rect = stage.getBoundingClientRect();
      const px = clientX - (rect.left + rect.width / 2);
      const py = clientY - (rect.top + rect.height / 2);
      const k = s2 / from.scale;
      return clampPan({ scale: s2, x: px - (px - from.x) * k, y: py - (py - from.y) * k });
    },
    [clampPan],
  );

  const zoomBy = (factor: number) => setT(zoomAt(tRef.current.scale * factor));

  // Phím tắt. Bắt ở pha capture + chặn lan để Esc không đóng luôn khung chat phóng to phía sau.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      let handled = true;
      if (e.key === 'Escape') onClose();
      else if (e.key === 'ArrowLeft') goPrev();
      else if (e.key === 'ArrowRight') goNext();
      else if (e.key === '+' || e.key === '=') setT(zoomAt(tRef.current.scale * 1.5));
      else if (e.key === '-' || e.key === '_') setT(zoomAt(tRef.current.scale / 1.5));
      else if (e.key === '0') setT(IDENTITY);
      else if (e.key === 'Tab') {
        // Giữ focus trong trình xem
        const focusables = rootRef.current?.querySelectorAll<HTMLElement>('button:not([disabled])');
        if (focusables && focusables.length > 0) {
          const list = Array.from(focusables);
          const at = list.indexOf(document.activeElement as HTMLElement);
          const nextAt = e.shiftKey ? (at <= 0 ? list.length - 1 : at - 1) : (at + 1) % list.length;
          list[nextAt].focus();
        }
      } else handled = false;
      if (handled) {
        e.preventDefault();
        e.stopImmediatePropagation();
      }
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onClose, goPrev, goNext, zoomAt]);

  // Khoá cuộn trang phía sau; trả focus về chỗ cũ khi đóng
  useEffect(() => {
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const prevFocus = document.activeElement as HTMLElement | null;
    closeBtnRef.current?.focus();
    return () => {
      document.body.style.overflow = prevOverflow;
      prevFocus?.focus?.();
    };
  }, []);

  // Lăn chuột / chụm 2 ngón trên touchpad (ctrl+wheel) để phóng. Cần listener non-passive để chặn cuộn trang.
  useEffect(() => {
    const stage = stageRef.current;
    if (!stage) return;
    const onWheel = (e: WheelEvent) => {
      e.preventDefault();
      const unit = e.deltaMode === 1 ? 16 : 1;
      const factor = Math.exp(-e.deltaY * unit * (e.ctrlKey ? 0.01 : 0.0015));
      setT(zoomAt(tRef.current.scale * factor, e.clientX, e.clientY));
    };
    stage.addEventListener('wheel', onWheel, { passive: false });
    return () => stage.removeEventListener('wheel', onWheel);
  }, [zoomAt]);

  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    // Nút điều khiển tự xử lý click
    if ((e.target as HTMLElement).closest('button')) return;
    e.currentTarget.setPointerCapture(e.pointerId);
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const pts = Array.from(pointers.current.values());
    const onBackdrop = !(e.target as HTMLElement).closest('[data-viewer-image]');
    if (pts.length === 1) {
      gesture.current = {
        startX: e.clientX,
        startY: e.clientY,
        startT: tRef.current,
        moved: false,
        pinchDist: 0,
        pinchMid: { x: e.clientX, y: e.clientY },
        onBackdrop,
      };
    } else if (pts.length === 2 && gesture.current) {
      const [a, b] = pts;
      gesture.current.pinchDist = Math.hypot(a.x - b.x, a.y - b.y);
      gesture.current.pinchMid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      gesture.current.startT = tRef.current;
      gesture.current.moved = true;
      setSwipeDy(0);
    }
    setGesturing(true);
  };

  const onPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId) || !gesture.current) return;
    pointers.current.set(e.pointerId, { x: e.clientX, y: e.clientY });
    const g = gesture.current;
    const pts = Array.from(pointers.current.values());

    if (pts.length >= 2 && g.pinchDist > 0) {
      const [a, b] = pts;
      const dist = Math.hypot(a.x - b.x, a.y - b.y);
      const mid = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const zoomed = zoomAt(g.startT.scale * (dist / g.pinchDist), g.pinchMid.x, g.pinchMid.y, g.startT);
      // Kéo theo trung điểm hai ngón
      setT(clampPan({ ...zoomed, x: zoomed.x + (mid.x - g.pinchMid.x), y: zoomed.y + (mid.y - g.pinchMid.y) }));
      return;
    }

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;
    if (!g.moved && Math.hypot(dx, dy) > TAP_SLOP_PX) g.moved = true;
    if (!g.moved) return;

    if (g.startT.scale > 1) {
      setT(clampPan({ scale: g.startT.scale, x: g.startT.x + dx, y: g.startT.y + dy }));
    } else if (Math.abs(dy) > Math.abs(dx) && dy > 0) {
      // Vuốt xuống để đóng: ảnh trượt theo tay
      setSwipeDy(dy);
    } else {
      setSwipeDy(0);
    }
  };

  const onPointerUp = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!pointers.current.has(e.pointerId)) return;
    pointers.current.delete(e.pointerId);
    const g = gesture.current;
    if (pointers.current.size > 0) {
      // Còn một ngón sau khi chụm: tiếp tục kéo từ vị trí hiện tại
      const [p] = Array.from(pointers.current.values());
      if (g) {
        g.startX = p.x;
        g.startY = p.y;
        g.startT = tRef.current;
        g.pinchDist = 0;
      }
      return;
    }
    setGesturing(false);
    gesture.current = null;
    if (!g) return;

    const dx = e.clientX - g.startX;
    const dy = e.clientY - g.startY;

    if (!g.moved) {
      if (e.pointerType === 'mouse') {
        // Chuột: bấm ảnh = phóng/thu tại điểm bấm; bấm nền = đóng (đang phóng thì trả về vừa khung)
        if (g.onBackdrop) {
          if (tRef.current.scale > 1) setT(IDENTITY);
          else onClose();
        } else {
          setT(tRef.current.scale > 1 ? IDENTITY : zoomAt(DOUBLE_TAP_SCALE, e.clientX, e.clientY));
        }
        return;
      }
      // Cảm ứng: chạm đúp vào ảnh để phóng, chạm nền để đóng
      const now = performance.now();
      const prev = lastTap.current;
      if (prev && now - prev.time < DOUBLE_TAP_MS && Math.hypot(e.clientX - prev.x, e.clientY - prev.y) < 30) {
        // Bấm đúp: phóng tới điểm bấm hoặc trả về vừa khung
        lastTap.current = null;
        setT(tRef.current.scale > 1 ? IDENTITY : zoomAt(DOUBLE_TAP_SCALE, e.clientX, e.clientY));
        return;
      }
      lastTap.current = { time: now, x: e.clientX, y: e.clientY };
      // Bấm vào nền (ngoài ảnh) khi chưa phóng: đóng, chờ qua ngưỡng bấm đúp
      if (g.onBackdrop && tRef.current.scale === 1) {
        window.setTimeout(() => {
          if (lastTap.current?.time === now) onClose();
        }, DOUBLE_TAP_MS);
      }
      return;
    }

    if (g.startT.scale === 1) {
      if (Math.abs(dx) > Math.abs(dy) && Math.abs(dx) > SWIPE_NAV_PX) {
        if (dx < 0) goNext();
        else goPrev();
      } else if (dy > SWIPE_CLOSE_PX && Math.abs(dy) > Math.abs(dx)) {
        onClose();
        return;
      }
    }
    setSwipeDy(0);
  };

  const onPointerCancel = (e: React.PointerEvent<HTMLDivElement>) => {
    pointers.current.delete(e.pointerId);
    if (pointers.current.size === 0) {
      gesture.current = null;
      setGesturing(false);
      setSwipeDy(0);
    }
  };

  if (!current) return null;

  const zoomed = t.scale > 1;
  const backdropAlpha = swipeDy > 0 ? Math.max(0.35, 0.95 - swipeDy / 600) : 0.95;
  const ctrlBtn =
    'flex h-10 w-10 items-center justify-center rounded-full bg-white/10 text-white backdrop-blur-sm transition-colors hover:bg-white/20 focus-visible:outline focus-visible:outline-2 focus-visible:outline-white disabled:opacity-30 disabled:hover:bg-white/10';

  return createPortal(
    <div
      ref={rootRef}
      role="dialog"
      aria-modal="true"
      aria-label={labels.dialog}
      data-testid="chat-image-viewer"
      className="fixed inset-0 z-[70] flex select-none flex-col text-white"
      style={{ backgroundColor: `rgba(0,0,0,${backdropAlpha})` }}
    >
      {/* Thanh trên: bộ đếm + phóng/thu + đóng */}
      <div className="relative z-10 flex items-center justify-between gap-2 px-3 py-3 sm:px-4">
        <span className="min-w-0 truncate text-caption font-semibold tabular-nums text-white/90" aria-live="polite">
          {count > 1 ? `${index + 1} / ${count}` : ''}
          {current.senderName ? (
            <span className="ml-2 font-normal text-white/80">{current.senderName}</span>
          ) : null}
        </span>
        <div className="flex shrink-0 items-center gap-2">
          <button
            type="button"
            className={ctrlBtn}
            onClick={() => zoomBy(1 / 1.5)}
            disabled={!zoomed}
            aria-label={labels.zoomOut}
            title={`${labels.zoomOut} (−)`}
          >
            <MagnifyingGlassMinus size={20} weight="bold" aria-hidden="true" />
          </button>
          <button
            type="button"
            className={ctrlBtn}
            onClick={() => zoomBy(1.5)}
            disabled={t.scale >= MAX_SCALE}
            aria-label={labels.zoomIn}
            title={`${labels.zoomIn} (+)`}
          >
            <MagnifyingGlassPlus size={20} weight="bold" aria-hidden="true" />
          </button>
          <button
            ref={closeBtnRef}
            type="button"
            className={ctrlBtn}
            onClick={onClose}
            aria-label={labels.close}
            title={`${labels.close} (Esc)`}
            data-testid="chat-image-viewer-close"
          >
            <X size={20} weight="bold" aria-hidden="true" />
          </button>
        </div>
      </div>

      {/* Sân khấu ảnh: mọi cử chỉ bắt ở đây */}
      <div
        ref={stageRef}
        className={`relative flex min-h-0 flex-1 items-center justify-center overflow-hidden ${
          zoomed ? (gesturing ? 'cursor-grabbing' : 'cursor-grab') : ''
        }`}
        style={{ touchAction: 'none' }}
        onPointerDown={onPointerDown}
        onPointerMove={onPointerMove}
        onPointerUp={onPointerUp}
        onPointerCancel={onPointerCancel}
      >
        <div
          className={`flex h-full w-full items-center justify-center px-2 sm:px-16 ${
            gesturing ? '' : 'transition-transform duration-200 ease-out motion-reduce:transition-none'
          }`}
          style={{
            transform: `translate3d(${t.x}px, ${t.y + swipeDy}px, 0) scale(${t.scale})`,
          }}
        >
          <div
            data-viewer-image
            className={`relative max-h-full max-w-full ${zoomed ? '' : 'cursor-zoom-in'}`}
          >
            {current.thumb && !loaded && !failed && (
              <img
                src={current.thumb}
                alt=""
                aria-hidden="true"
                className="absolute inset-0 h-full w-full scale-105 object-contain blur-lg"
                draggable={false}
              />
            )}
            {failed ? (
              <div className="flex flex-col items-center gap-2 rounded-2xl bg-white/10 px-6 py-8 text-caption text-white/90">
                <WarningCircle size={28} aria-hidden="true" />
                {labels.loadFailed}
              </div>
            ) : (
              <img
                key={current.src}
                ref={imgRef}
                src={current.src}
                alt={current.alt}
                draggable={false}
                onLoad={() => setLoaded(true)}
                onError={() => setFailed(true)}
                className={`relative block max-h-[calc(100dvh-9rem)] max-w-full object-contain transition-opacity duration-200 motion-reduce:transition-none ${
                  loaded ? 'opacity-100' : 'opacity-0'
                }`}
                style={{ minWidth: loaded ? undefined : '40vmin', minHeight: loaded ? undefined : '40vmin' }}
              />
            )}
            {!loaded && !failed && (
              <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                <CircleNotch size={28} className="animate-spin text-white/80" aria-hidden="true" />
              </div>
            )}
          </div>
        </div>

        {/* Nút trước/sau (ẩn khi chỉ có 1 ảnh) */}
        {count > 1 && (
          <>
            <button
              type="button"
              className={`${ctrlBtn} absolute left-2 top-1/2 hidden -translate-y-1/2 sm:flex sm:h-11 sm:w-11`}
              onClick={goPrev}
              disabled={!hasPrev}
              aria-label={labels.prev}
              title={`${labels.prev} (←)`}
              data-testid="chat-image-viewer-prev"
            >
              <ArrowLeft size={20} weight="bold" aria-hidden="true" />
            </button>
            <button
              type="button"
              className={`${ctrlBtn} absolute right-2 top-1/2 hidden -translate-y-1/2 sm:flex sm:h-11 sm:w-11`}
              onClick={goNext}
              disabled={!hasNext}
              aria-label={labels.next}
              title={`${labels.next} (→)`}
              data-testid="chat-image-viewer-next"
            >
              <ArrowRight size={20} weight="bold" aria-hidden="true" />
            </button>
          </>
        )}
      </div>

      {/* Chú thích + nút trước/sau cho màn hẹp */}
      <div className="relative z-10 flex min-h-[3.5rem] items-center gap-2 px-3 pb-[max(0.75rem,env(safe-area-inset-bottom))] pt-2 sm:px-4">
        {count > 1 && (
          <button
            type="button"
            className={`${ctrlBtn} sm:hidden`}
            onClick={goPrev}
            disabled={!hasPrev}
            aria-label={labels.prev}
          >
            <ArrowLeft size={18} weight="bold" aria-hidden="true" />
          </button>
        )}
        <p className="line-clamp-2 min-w-0 flex-1 whitespace-pre-wrap break-words text-center text-caption text-white/90">
          {current.caption ?? ''}
        </p>
        {count > 1 && (
          <button
            type="button"
            className={`${ctrlBtn} sm:hidden`}
            onClick={goNext}
            disabled={!hasNext}
            aria-label={labels.next}
          >
            <ArrowRight size={18} weight="bold" aria-hidden="true" />
          </button>
        )}
      </div>
    </div>,
    document.body,
  );
};
