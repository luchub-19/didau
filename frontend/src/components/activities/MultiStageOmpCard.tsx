import React, { useMemo, useState } from 'react';
import { useTranslation } from 'react-i18next';
import type { Place, SelfMember } from '../../types';
import { useActivityStore } from '../../store/useActivityStore';
import {
  solveActivitiesDp,
  type FairnessMode,
} from '../../room/activities';
import { Button } from '../ui';
import { ArrowRight, CaretDown, CaretUp, Check, Sparkle } from '../ui/Icon';

export interface MultiStageOmpCardProps {
  places: readonly Place[];
  members: readonly SelfMember[];
  isHost: boolean;
  onLockChain: (assignments: { activityId: string; placeId: string }[]) => void;
  onSelectPlace?: (place: Place) => void;
}

const MODES = [
  { id: 'minsum' as FairnessMode, labelKey: 'workspace.omp.modeMinSum' },
  { id: 'balanced' as FairnessMode, labelKey: 'workspace.omp.modeBalanced' },
  { id: 'minmax' as FairnessMode, labelKey: 'workspace.omp.modeMinMax' },
] as const;

export const MultiStageOmpCard: React.FC<MultiStageOmpCardProps> = ({
  places,
  members,
  isHost,
  onLockChain,
  onSelectPlace,
}) => {
  const { t } = useTranslation();
  const activities = useActivityStore((s) => s.activities);
  const fairnessMode = useActivityStore((s) => s.fairnessMode);
  const setFairnessMode = useActivityStore((s) => s.setFairnessMode);
  const [whyOpen, setWhyOpen] = useState(false);

  const result = useMemo(
    () => solveActivitiesDp(activities, places, members, fairnessMode),
    [activities, places, members, fairnessMode],
  );

  if (!result) return null;

  const placeById = new Map(places.map((p) => [p.id, p]));
  const actById = new Map(activities.map((a) => [a.id, a]));
  const stops = result.stageActivityIds
    .map((actId, idx) => {
      const placeId = result.recommendedPlaceIds[idx];
      const act = actById.get(actId);
      const place = placeById.get(placeId);
      if (!act || !place) return null;
      return { activityId: actId, activity: act, place };
    })
    .filter((s): s is NonNullable<typeof s> => Boolean(s));

  if (stops.length === 0) return null;

  return (
    <section
      data-testid="multi-stage-omp-card"
      className="rounded-card border border-accent/35 bg-accent-soft/45 p-3.5 space-y-3"
    >
      <div className="flex items-start gap-2.5">
        <span className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-accent text-ink">
          <Sparkle size={16} weight="fill" aria-hidden="true" />
        </span>
        <div className="min-w-0 flex-1">
          <h3 className="text-label font-bold text-ink">{t('workspace.omp.title')}</h3>
          <p className="mt-0.5 text-caption text-ink-2">{t('workspace.omp.subtitle')}</p>
        </div>
      </div>

      {/* 3 Fairness Mode Tabs */}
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
              className={`rounded-[8px] px-2 py-1.5 text-[11px] font-semibold transition-colors ${
                active
                  ? 'bg-accent text-ink shadow-sm'
                  : 'text-ink-2 hover:bg-surface-2 hover:text-ink'
              }`}
            >
              {t(m.labelKey)}
            </button>
          );
        })}
      </div>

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

        <div className="flex flex-wrap items-center justify-between gap-2 text-caption text-ink-2">
          <span className="font-medium text-ink tabular-nums">
            {t('workspace.omp.farthestSummary', { minutes: result.maxMinutes })}
            {result.savedMinutesVsMinSum > 0 && (
              <span className="ml-1.5 text-success font-semibold">
                · {t('workspace.omp.savedSummary', { minutes: result.savedMinutesVsMinSum })}
              </span>
            )}
          </span>
          {result.prunedCombinations > 0 && (
            <span className="rounded-full bg-surface-2 px-2 py-0.5 text-[11px] text-ink-3 tabular-nums">
              {t('workspace.omp.prunedSummary', { count: result.prunedCombinations })}
            </span>
          )}
        </div>
      </div>

      {/* Why details + Lock CTA */}
      <div className="flex flex-wrap items-center justify-between gap-2">
        <button
          type="button"
          onClick={() => setWhyOpen((v) => !v)}
          data-testid="omp-why-toggle"
          className="inline-flex items-center gap-1 text-caption font-semibold text-accent-text hover:underline"
        >
          <span>{whyOpen ? t('workspace.omp.whyHide') : t('workspace.omp.whyToggle')}</span>
          {whyOpen ? <CaretUp size={13} aria-hidden="true" /> : <CaretDown size={13} aria-hidden="true" />}
        </button>

        {isHost && (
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
        )}
      </div>

      {whyOpen && (
        <div className="rounded-field border border-line bg-surface p-2.5 space-y-2 text-caption" data-testid="omp-why-panel">
          <p className="font-semibold text-ink">{t('workspace.omp.memberBreakdown')}</p>
          <ul className="space-y-1.5">
            {result.memberRoundTrips.map((m) => (
              <li key={m.memberId} className="flex items-center justify-between gap-2 text-ink-2">
                <span className="truncate font-medium text-ink">{m.nickname}</span>
                <span className="shrink-0 tabular-nums">
                  {m.minutes}&apos; · {m.km} km
                </span>
              </li>
            ))}
          </ul>
          {result.usedFallbackOrigins && (
            <p className="text-[11px] text-ink-3">{t('workspace.omp.estimatedNote')}</p>
          )}
        </div>
      )}
    </section>
  );
};
