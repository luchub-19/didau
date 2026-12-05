import React, { useEffect, useMemo } from 'react';
import { Trans, useTranslation } from 'react-i18next';
import type { OmpMemberTrip, OmpRecommendResponse, Place, SelfMember } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import { useAlgoStore } from '../../store/useAlgoStore';
import { buildOmpStageInputs, resolveActivityTitle, type ActivityItem } from '../../room/activities';
import { Button } from '../ui';
import { Check, Compass, MapPin } from '../ui/Icon';

export interface MultiStageOmpCardProps {
  roomId: string;
  places: readonly Place[];
  members: readonly SelfMember[];
  isHost: boolean;
  onLockChain: (assignments: { activityId: string; placeId: string }[]) => void;
  onSelectPlace?: (place: Place) => void;
  /** Tuỳ chọn cho SSR/unit test (mặc định đọc từ store). */
  activities?: readonly ActivityItem[];
  recommendation?: OmpRecommendResponse | null;
}

const OMP_DEBOUNCE_MS = 250;

export const MultiStageOmpCard: React.FC<MultiStageOmpCardProps> = ({
  roomId,
  places,
  members,
  isHost,
  onLockChain,
  onSelectPlace,
  activities: propActivities,
  recommendation: propRecommendation,
}) => {
  const { t } = useTranslation();
  const storeActivities = useActivityStore((s) => s.activities);

  const storeResult = useAlgoStore((s) => s.ompRecommendation);
  const fetchOmp = useAlgoStore((s) => s.fetchOmpRecommendation);
  const clearOmp = useAlgoStore((s) => s.clearOmpRecommendation);

  const activities = propActivities ?? storeActivities;
  const result = propRecommendation !== undefined ? propRecommendation : storeResult;

  const { stages, hasCompetingStage } = useMemo(
    () => buildOmpStageInputs(activities, places),
    [activities, places],
  );

  // Khoá phụ thuộc vị trí (không lộ toạ độ; chỉ kích hoạt gọi lại khi người chia sẻ hoặc toạ độ mình đổi)
  const originsFingerprint = useMemo(
    () =>
      members
        .filter((m) => m.is_active)
        .map((m) => `${m.id}:${m.has_origin ? 1 : 0}:${m.origin_lat ?? ''},${m.origin_lng ?? ''}`)
        .join('|'),
    [members],
  );

  const stageKey = useMemo(() => JSON.stringify(stages), [stages]);

  useEffect(() => {
    if (!roomId || !hasCompetingStage || stages.length === 0) {
      clearOmp();
      return;
    }
    const timer = setTimeout(() => {
      void fetchOmp(roomId, { stages, fairness_mode: 'balanced' });
    }, OMP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [roomId, stageKey, stages, hasCompetingStage, originsFingerprint, fetchOmp, clearOmp]);

  if (!hasCompetingStage || !result) return null;

  // Phương án 1 (0 thành viên chia sẻ vị trí): nhắc nhẹ, không bịa toạ độ giả
  if (!result.available) {
    if (result.reason !== 'NO_ORIGINS') return null;
    return (
      <section
        data-testid="multi-stage-omp-card"
        className="rounded-card border border-line bg-surface-2/70 p-3.5 flex items-start gap-2.5"
      >
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent-soft text-accent-text">
          <MapPin size={16} weight="duotone" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-label font-bold text-ink">{t('workspace.omp.title')}</h3>
          <p className="mt-0.5 text-caption text-ink-2" data-testid="omp-no-origins-hint">
            {t('workspace.omp.noOriginsHint')}
          </p>
        </div>
      </section>
    );
  }

  const placeById = new Map(places.map((p) => [p.id, p]));
  const actById = new Map(activities.map((a) => [a.id, a]));
  const stops = result.stage_activity_ids
    .map((actId, idx) => {
      const placeId = result.recommended_place_ids[idx];
      const act = actById.get(actId);
      const place = placeById.get(placeId);
      if (!act || !place) return null;
      return { activityId: actId, activity: act, place };
    })
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  if (stops.length === 0) return null;

  const sourceLabel = result.estimated ? t('workspace.omp.sourceEstimate') : t('workspace.omp.sourceReal');
  const farthest = result.member_round_trips.reduce<OmpMemberTrip | null>(
    (longest, member) => !longest || member.minutes > longest.minutes ? member : longest,
    null,
  );

  return (
    <section data-testid="multi-stage-omp-card" className="rounded-xl border border-line bg-surface p-4">
      <header className="flex items-center justify-between gap-2">
        <h3 className="flex items-center gap-2 text-label font-bold text-ink">
          <Compass size={18} className="shrink-0 text-accent-text" aria-hidden="true" />
          {t('workspace.omp.title')}
        </h3>
        <span className="shrink-0 text-caption text-ink-2">{sourceLabel}</span>
      </header>

      <ol className="room-journey-stops my-4 grid gap-1" role="list">
        {stops.map(({ activityId, activity, place }, index) => (
          <li key={activityId} className="relative flex items-center gap-3">
            <span className="room-journey-marker" aria-hidden="true">{index + 1}</span>
            <button type="button" onClick={() => onSelectPlace?.(place)} className="group grid min-h-[44px] min-w-0 content-center text-left">
              <span className="text-caption text-ink-2">{resolveActivityTitle(activity, t)}</span>
              <strong className="room-journey-name break-words text-ink group-hover:text-accent-text">{place.name}</strong>
            </button>
          </li>
        ))}
      </ol>

      <footer className="room-journey-actions border-t border-line pt-2">
        <details className="room-journey-why">
          <summary className="w-fit cursor-pointer py-3 text-caption font-semibold text-accent-text" data-testid="omp-why-toggle">
            {t('workspace.omp.whyToggle')}
          </summary>
          <div className="space-y-2 pb-1 pt-1 text-caption text-ink-2" data-testid="omp-why-panel">
            <p>{t('workspace.omp.whySummary')}</p>
            {farthest && (
              <p>
                <Trans
                  i18nKey="workspace.omp.whyFarthest"
                  values={{ name: farthest.nickname, minutes: farthest.minutes }}
                  components={{ person: <strong className="font-bold text-ink" /> }}
                />
              </p>
            )}
          </div>
        </details>
        {isHost && (
          <Button
            variant="primary"
            size="md"
            className="room-journey-lock rounded-field"
            onClick={() => onLockChain(stops.map(({ activityId, place }) => ({ activityId, placeId: place.id })))}
            leftIcon={<Check size={14} weight="bold" />}
            data-testid="omp-lock-chain"
          >
            {t('workspace.omp.lockChain')}
          </Button>
        )}
      </footer>
    </section>
  );
};
