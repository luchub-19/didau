import React, { useRef, useState } from 'react';
import { FOCUS_PANEL_MAX_WIDTH, FOCUS_PANEL_MIN_WIDTH } from '../../store/useDiscussionStore';

export interface ResizeHandleProps {
  side: 'left' | 'right';
  currentWidth: number;
  minWidth?: number;
  maxWidth: number;
  ariaLabel: string;
  onResize: (nextWidth: number) => void;
  testId?: string;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  side,
  currentWidth,
  minWidth = FOCUS_PANEL_MIN_WIDTH,
  maxWidth,
  ariaLabel,
  onResize,
  testId,
}) => {
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(currentWidth);
  const effectiveMax = Math.max(minWidth, Math.min(FOCUS_PANEL_MAX_WIDTH, maxWidth));

  const clamp = (value: number) => Math.max(minWidth, Math.min(effectiveMax, Math.round(value)));

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    startXRef.current = e.clientX;
    startWidthRef.current = currentWidth;
    setDragging(true);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'col-resize';
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unsupported in test env
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const delta = e.clientX - startXRef.current;
    // Right handle: drag right -> wider; Left handle: drag left -> wider
    const nextWidth = side === 'right' ? startWidthRef.current + delta : startWidthRef.current - delta;
    onResize(clamp(nextWidth));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
    document.body.style.userSelect = '';
    document.body.style.cursor = '';
    try {
      if (e.currentTarget.hasPointerCapture?.(e.pointerId)) {
        e.currentTarget.releasePointerCapture(e.pointerId);
      }
    } catch {
      // Ignore
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLDivElement>) => {
    const step = e.shiftKey ? 24 : 12;
    if (e.key === 'ArrowRight') {
      e.preventDefault();
      const next = side === 'right' ? currentWidth + step : currentWidth - step;
      onResize(clamp(next));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      const next = side === 'right' ? currentWidth - step : currentWidth + step;
      onResize(clamp(next));
    }
  };

  return (
    <div
      role="separator"
      tabIndex={0}
      aria-orientation="vertical"
      aria-label={ariaLabel}
      aria-valuemin={minWidth}
      aria-valuemax={effectiveMax}
      aria-valuenow={currentWidth}
      data-testid={testId ?? `focus-resize-handle-${side}`}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onKeyDown={handleKeyDown}
      className={`group relative z-20 flex h-full w-2.5 shrink-0 cursor-col-resize select-none items-center justify-center touch-none focus:outline-none ${
        dragging ? 'bg-[#FF6B4A]/20' : 'hover:bg-surface-2/80'
      }`}
    >
      <span
        className={`h-10 w-0.5 rounded-full transition-colors ${
          dragging
            ? 'bg-[#FF6B4A]'
            : 'bg-line group-hover:bg-[#FF6B4A]/70 group-focus-visible:bg-[#FF6B4A]'
        }`}
        aria-hidden="true"
      />
    </div>
  );
};
