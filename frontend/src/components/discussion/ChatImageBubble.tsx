import React, { useState } from 'react';
import { WarningCircle } from '../ui/Icon';

export interface ChatImageBubbleProps {
  src: string;
  alt: string;
  /** Ảnh mờ ~24px hiện trong lúc tải */
  thumb?: string;
  /** Kích thước thật (nếu tin nhắn có) để giữ chỗ đúng tỉ lệ, khung chat không nhảy khi ảnh tải xong */
  size: { w: number; h: number } | null;
  onOpen: () => void;
  openLabel: string;
  failedLabel: string;
}

const MAX_W = 240;
const MAX_H = 280;

/** Ảnh thu nhỏ trong bong bóng chat; bấm để mở trình xem. */
export const ChatImageBubble: React.FC<ChatImageBubbleProps> = ({
  src,
  alt,
  thumb,
  size,
  onOpen,
  openLabel,
  failedLabel,
}) => {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);

  // Khung hiển thị: vừa trong 240×280, giữ tỉ lệ ảnh thật
  const box = size
    ? (() => {
        const k = Math.min(MAX_W / size.w, MAX_H / size.h, 1);
        return { width: Math.max(80, Math.round(size.w * k)), height: Math.max(60, Math.round(size.h * k)) };
      })()
    : null;

  if (failed) {
    return (
      <div
        className="flex items-center gap-1.5 rounded-xl bg-black/10 px-3 py-6 text-[11px] opacity-80"
        style={box ?? undefined}
      >
        <WarningCircle size={16} aria-hidden="true" />
        {failedLabel}
      </div>
    );
  }

  return (
    <button
      type="button"
      onClick={onOpen}
      aria-label={openLabel}
      className="relative block overflow-hidden rounded-xl cursor-zoom-in focus-visible:outline focus-visible:outline-2 focus-visible:outline-offset-2"
      style={box ?? undefined}
    >
      {thumb && !loaded && (
        <img
          src={thumb}
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full scale-110 object-cover blur-md"
        />
      )}
      <img
        src={src}
        alt={alt}
        loading="lazy"
        decoding="async"
        onLoad={() => setLoaded(true)}
        onError={() => setFailed(true)}
        className={`relative rounded-xl object-cover ${
          box ? 'h-full w-full' : 'max-h-56 max-w-[240px]'
        } ${loaded || !thumb ? 'opacity-100' : 'opacity-0'} transition-opacity duration-200 motion-reduce:transition-none`}
      />
    </button>
  );
};
