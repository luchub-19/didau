import React, { useEffect, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useTranslation } from 'react-i18next';
import type { ChatSendPayload, Member, Place } from '../../types';
import { useDiscussionStore } from '../../store/useDiscussionStore';
import { FocusDiscussionPanel } from './FocusDiscussionPanel';

export interface FocusDiscussionModalProps {
  roomId: string;
  places: readonly Place[];
  members: readonly Member[];
  currentMemberId?: string;
  isConnected: boolean;
  typingMember?: { nickname: string; isTyping: boolean } | null;
  zoomTriggerRef?: React.RefObject<HTMLButtonElement>;
  onSendMessage: (payload: ChatSendPayload) => boolean;
  onTyping?: (isTyping: boolean, nickname: string) => void;
  onRetryHistory?: () => void;
}

export const FocusDiscussionModal: React.FC<FocusDiscussionModalProps> = ({
  roomId,
  places,
  members,
  currentMemberId,
  isConnected,
  typingMember,
  zoomTriggerRef,
  onSendMessage,
  onTyping,
  onRetryHistory,
}) => {
  const { t } = useTranslation();
  const isZoomed = useDiscussionStore((s) => s.isZoomed);
  const activeChatVenueId = useDiscussionStore((s) => s.activeChatVenueId);
  const setZoomed = useDiscussionStore((s) => s.setZoomed);
  const dialogRef = useRef<HTMLDivElement | null>(null);

  const activeVenue = places.find((p) => p.id === activeChatVenueId) ?? null;

  useEffect(() => {
    if (!isZoomed || !activeVenue) return;

    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    const triggerEl = zoomTriggerRef?.current;

    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        setZoomed(false);
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    dialogRef.current?.focus();

    return () => {
      document.body.style.overflow = prevOverflow;
      window.removeEventListener('keydown', handleKeyDown);
      // Restore focus to Zoom full button
      triggerEl?.focus();
    };
  }, [isZoomed, activeVenue, setZoomed, zoomTriggerRef]);

  if (!isZoomed || !activeVenue) return null;

  return createPortal(
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-[var(--scrim)] p-3 sheet-backdrop-enter"
      onClick={(e) => {
        if (e.target === e.currentTarget) setZoomed(false);
      }}
      data-testid="focus-discussion-modal-backdrop"
    >
      <div
        ref={dialogRef}
        role="dialog"
        aria-modal="true"
        aria-label={t('workspace.discussion.modalAria', { name: activeVenue.name })}
        tabIndex={-1}
        style={{ width: 'min(1100px, 94vw)', height: 'min(90vh, 900px)' }}
        className="overflow-hidden rounded-card border border-line bg-bg shadow-float dialog-pop-enter focus:outline-none"
      >
        <FocusDiscussionPanel
          roomId={roomId}
          places={places}
          members={members}
          currentMemberId={currentMemberId}
          isConnected={isConnected}
          typingMember={typingMember}
          isModal
          onSendMessage={onSendMessage}
          onTyping={onTyping}
          onRetryHistory={onRetryHistory}
        />
      </div>
    </div>,
    document.body,
  );
};
