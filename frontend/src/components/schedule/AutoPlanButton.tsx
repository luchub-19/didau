import React from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, Place } from '../../types';
import { Button } from '../ui/Button';
import { Sparkle } from '../ui/Icon';

export interface AutoPlanButtonProps {
  roomId: string;
  places: Place[];
  members?: Member[];
  isHost?: boolean;
  allOnlineVoted?: boolean;
  onOpenPreview: () => void;
  className?: string;
  variant?: 'primary' | 'secondary' | 'outline';
  size?: 'sm' | 'md' | 'lg';
  label?: string;
  hideWhenNotEligible?: boolean;
}

/**
 * Kiểm tra điều kiện tự động lên lịch:
 * - Phòng có ≥ 1 quán ACCEPTED
 * - HOẶC khi mọi thành viên online đã vote
 */
// eslint-disable-next-line react-refresh/only-export-components
export function shouldShowAutoPlanButton(
  places: Place[],
  members: Member[] = [],
  allOnlineVoted?: boolean,
): boolean {
  if (!places || places.length === 0) return false;
  if (places.some((p) => p.status === 'ACCEPTED')) return true;
  if (allOnlineVoted) return true;

  if (members.length > 0) {
    const activeMembers = members.filter((m) => m.is_active);
    const totalVotes = places.reduce(
      (sum, p) => sum + (p.upvotes || 0) + (p.downvotes || 0),
      0,
    );
    if (activeMembers.length > 0 && totalVotes >= activeMembers.length) {
      return true;
    }
  }

  return false;
}

export const AutoPlanButton: React.FC<AutoPlanButtonProps> = ({
  places,
  members = [],
  allOnlineVoted,
  onOpenPreview,
  className,
  variant = 'primary',
  size = 'sm',
  label,
  hideWhenNotEligible = false,
}) => {
  const { t } = useTranslation();
  const isEligible = shouldShowAutoPlanButton(places, members, allOnlineVoted);
  const resolvedLabel = label ?? t('autoplan.button');

  if (!isEligible && hideWhenNotEligible) {
    return null;
  }

  const buttonSize: 'md' | 'lg' = size === 'lg' ? 'lg' : 'md';

  if (!isEligible) {
    return (
      <div className="flex flex-col items-start gap-1">
        <Button
          variant="secondary"
          size={buttonSize}
          className={className}
          disabled
          data-testid="auto-plan-button"
          leftIcon={<Sparkle size={16} />}
        >
          {resolvedLabel}
        </Button>
        <p className="text-caption text-ink-3 max-w-xs leading-normal">
          {t('autoplan.notEligibleHint')}
        </p>
      </div>
    );
  }

  return (
    <Button
      variant={variant === 'primary' ? 'primary' : 'secondary'}
      size={buttonSize}
      className={className}
      onClick={onOpenPreview}
      data-testid="auto-plan-button"
      leftIcon={<Sparkle size={16} weight="fill" />}
    >
      {resolvedLabel}
    </Button>
  );
};
