import React, { useEffect, useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { FairnessMode, OmpRecommendResponse, Place, SelfMember } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import { useAlgoStore } from '../../store/useAlgoStore';
import { buildOmpStageInputs, type ActivityItem } from '../../room/activities';
import { Button } from '../ui';
import { ArrowRight, Check, Compass, MapPin } from '../ui/Icon';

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
  fairnessMode?: FairnessMode;
}

const MODES = [
  { id: 'minsum' as FairnessMode, labelKey: 'workspace.omp.modeMinSum' },
  { id: 'balanced' as FairnessMode, labelKey: 'workspace.omp.modeBalanced' },
  { id: 'minmax' as FairnessMode, labelKey: 'workspace.omp.modeMinMax' },
] as const;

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
  fairnessMode: propFairnessMode,
}) => {
  const { t } = useTranslation();
  const storeActivities = useActivityStore((s) => s.activities);
  const storeFairnessMode = useActivityStore((s) => s.fairnessMode);
  const setFairnessMode = useActivityStore((s) => s.setFairnessMode);

  const storeResult = useAlgoStore((s) => s.ompRecommendation);
  const fetchOmp = useAlgoStore((s) => s.fetchOmpRecommendation);
  const clearOmp = useAlgoStore((s) => s.clearOmpRecommendation);

  const activities = propActivities ?? storeActivities;
  const fairnessMode = propFairnessMode ?? storeFairnessMode;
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
      void fetchOmp(roomId, { stages, fairness_mode: fairnessMode });
    }, OMP_DEBOUNCE_MS);
    return () => clearTimeout(timer);
  }, [roomId, stageKey, stages, hasCompetingStage, fairnessMode, originsFingerprint, fetchOmp, clearOmp]);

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

  const isMultiOrigin = result.origin_count >= 2;
  const sourceLabel = result.estimated ? t('workspace.omp.sourceEstimate') : t('workspace.omp.sourceReal');

  return (
    <section
      data-testid="multi-stage-omp-card"
      className="rounded-card border border-accent/30 bg-accent-soft/35 p-3 space-y-2.5"
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-full bg-accent text-ink">
          <Compass size={15} weight="fill" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2">
            <h3 className="text-label font-semibold text-ink">{t('workspace.omp.title')}</h3>
            <span className="shrink-0 rounded-full bg-surface px-2 py-0.5 text-xs font-medium text-ink-2 border border-line">
              {sourceLabel}
            </span>
          </div>
        </div>
      </div>

      {/* 3 Fairness Mode Tabs (khi >= 2 người chia sẻ vị trí) */}
      {isMultiOrigin && (
        <div className="grid grid-cols-3 gap-1 rounded-field border border-line bg-surface p-1" role="tablist">
          {MODES.map((m) => {
            const active = fairnessMode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                role="tab"
                aria-selected={active}
                onClick={() => setFairnessMode(m.id)}
                data-testid={`omp-mode-${m.id}`}
                className={`rounded-lg px-2 py-1.5 text-xs font-semibold transition-colors ${
                  active
                    ? 'bg-accent text-ink'
                    : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
                }`}
              >
                {t(m.labelKey)}
              </button>
            );
          })}
        </div>
      )}

      {/* Recommended Stop Chain */}
      <div className="rounded-field border border-line bg-surface p-2.5 space-y-2">
        <div className="flex flex-wrap items-center gap-1.5">
          {stops.map((s, idx) => (
            <React.Fragment key={s.activityId}>
              <button
                type="button"
                onClick={() => onSelectPlace?.(s.place)}
                className="inline-flex items-center gap-1 rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-caption font-semibold text-accent-text hover:bg-accent hover:text-ink transition-colors"
              >
                <span className="text-[10px] opacity-75">
                  {s.activity.customTitle?.trim() ||
                    (s.activity.presetKey
                      ? t(`workspace.activities.presets.${s.activity.presetKey}`)
                      : t('workspace.activities.presets.hangout'))}
                  :
                </span>
                <span className="truncate max-w-[140px]">{s.place.name}</span>
              </button>
              {idx < stops.length - 1 && (
                <ArrowRight size={12} className="shrink-0 text-ink-3" aria-hidden="true" />
              )}
            </React.Fragment>
          ))}
        </div>

        <p className="text-caption font-medium text-ink-2" data-testid="omp-fairness-summary">
          {t('workspace.omp.optimizedForMembers', { count: result.origin_count })}
        </p>
      </div>

      {/* Lock CTA */}
      {isHost && (
        <div className="flex justify-end">
          <Button
            variant="primary"
            size="md"
            onClick={() =>
              onLockChain(stops.map((s) => ({ activityId: s.activityId, placeId: s.place.id })))
            }
            leftIcon={<Check size={14} weight="bold" />}
            data-testid="omp-lock-chain"
          >
            {t('workspace.omp.lockChain')}
          </Button>
        </div>
      )}
    </section>
  );
};
