import React, { useEffect, useRef, useState } from 'react';
import { FOCUS_PANEL_MIN_WIDTH } from '../../store/useDiscussionStore';

export const RESIZE_HANDLE_WIDTH = 10;

export interface ResizeHandleProps {
  side: 'left' | 'right';
  currentWidth: number;
  minWidth?: number;
  maxWidth: number;
  /** Direction multiplier when dragging right: default 1 for right edge, -1 for left edge. */
  deltaSign?: 1 | -1;
  ariaLabel: string;
  onResize: (nextWidth: number) => void;
  testId?: string;
}

export const ResizeHandle: React.FC<ResizeHandleProps> = ({
  side,
  currentWidth,
  minWidth = FOCUS_PANEL_MIN_WIDTH,
  maxWidth,
  deltaSign,
  ariaLabel,
  onResize,
  testId,
}) => {
  const [dragging, setDragging] = useState(false);
  const startXRef = useRef(0);
  const startWidthRef = useRef(currentWidth);
  const effectiveMax = Math.max(minWidth, maxWidth);
  const sign = deltaSign ?? (side === 'right' ? 1 : -1);

  const clamp = (value: number) => Math.max(minWidth, Math.min(effectiveMax, Math.round(value)));

  useEffect(() => {
    if (!dragging) return;
    const { style } = document.body;
    const previousUserSelect = style.userSelect;
    const previousCursor = style.cursor;
    style.userSelect = 'none';
    style.cursor = 'col-resize';
    return () => {
      style.userSelect = previousUserSelect;
      style.cursor = previousCursor;
    };
  }, [dragging]);

  const handlePointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0 && e.pointerType === 'mouse') return;
    e.preventDefault();
    startXRef.current = e.clientX;
    startWidthRef.current = currentWidth;
    setDragging(true);
    try {
      e.currentTarget.setPointerCapture(e.pointerId);
    } catch {
      // Ignore if pointer capture unsupported in test env
    }
  };

  const handlePointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    const delta = e.clientX - startXRef.current;
    const nextWidth = startWidthRef.current + delta * sign;
    onResize(clamp(nextWidth));
  };

  const endDrag = (e: React.PointerEvent<HTMLDivElement>) => {
    if (!dragging) return;
    setDragging(false);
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
      onResize(clamp(currentWidth + step * sign));
    } else if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onResize(clamp(currentWidth - step * sign));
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
      style={{ width: RESIZE_HANDLE_WIDTH }}
      onPointerDown={handlePointerDown}
      onPointerMove={handlePointerMove}
      onPointerUp={endDrag}
      onPointerCancel={endDrag}
      onLostPointerCapture={endDrag}
      onKeyDown={handleKeyDown}
      className={`group relative z-20 flex h-full shrink-0 cursor-col-resize select-none items-center justify-center touch-none focus:outline-none ${
        dragging ? 'bg-accent/20' : 'hover:bg-surface-2/80'
      }`}
    >
      <span
        className={`h-10 w-0.5 rounded-full transition-colors ${
          dragging
            ? 'bg-accent'
            : 'bg-line group-hover:bg-accent/70 group-focus-visible:bg-accent'
        }`}
        aria-hidden="true"
      />
    </div>
  );
};
