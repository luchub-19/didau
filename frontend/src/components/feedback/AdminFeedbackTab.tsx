import React from 'react';
import { Button, Star, Trash, ArrowsClockwise } from '../ui';
import { useLanguage } from '../../i18n/useLanguage';
import type { AdminFeedbackItem, AdminFeedbackSummaryResponse } from '../../services/api/adminApi';

export interface AdminFeedbackTabProps {
  summary: AdminFeedbackSummaryResponse | null;
  loading: boolean;
  onRefresh: () => void;
  onDelete: (item: AdminFeedbackItem) => void;
}

const FRIENDLINESS_LABELS: Record<string, { vi: string; en: string }> = {
  super_friendly: { vi: 'Rất thân thiện, đẹp & hiện đại', en: 'Super friendly, sleek & modern' },
  clean_pleasant: { vi: 'Gọn gàng, màu sắc dễ chịu', en: 'Clean and pleasant to use' },
  approachable: { vi: 'Khá ổn, dễ làm quen', en: 'Nice and approachable' },
  needs_tweaks: { vi: 'Còn chỗ cần tinh chỉnh', en: 'Could use a few tweaks' },
};

const CLARITY_LABELS: Record<string, { vi: string; en: string }> = {
  super_intuitive: { vi: 'Rất trực quan, hiểu ngay lần đầu', en: 'Super intuitive right away' },
  easy_quick: { vi: 'Dễ hiểu sau vài giây thao tác', en: 'Clear after a few seconds' },
  needs_guide: { vi: 'Đôi chỗ cần hướng dẫn rõ hơn', en: 'A few parts could be clearer' },
};

const FEATURE_LABELS: Record<string, { vi: string; en: string }> = {
  map_routes: { vi: 'Bản đồ & chỉ đường theo chặng', en: 'Map & step-by-step routes' },
  group_center: { vi: 'Tìm điểm hẹn công bằng (OMP)', en: 'Fair group-center picks (OMP)' },
  auto_plan: { vi: 'Tự động xếp lịch (Auto-plan)', en: 'Smart Auto-plan itinerary' },
  realtime_chat: { vi: 'Bình chọn & thảo luận realtime', en: 'Realtime voting & spot chat' },
  export_card: { vi: 'Xuất ảnh & lịch trình siêu gọn', en: 'Clean plan card & text export' },
};

const RECOMMEND_LABELS: Record<string, { vi: string; en: string }> = {
  definitely: { vi: 'Chắc chắn có, sẽ rủ bạn bè!', en: "Definitely — I'll share it!" },
  gladly: { vi: 'Rất sẵn lòng dùng lại', en: 'Gladly for next hangout' },
  maybe: { vi: 'Có thể sẽ thử lại', en: 'Maybe next time' },
};

const CRITERIA_LABELS: Record<string, { vi: string; en: string }> = {
  q1_ui_friendly: { vi: '1. Độ thân thiện & thẩm mỹ giao diện', en: '1. UI friendliness & appeal' },
  q2_ease_of_use: { vi: '2. Độ dễ hiểu & trực quan thao tác', en: '2. Clarity & ease of use' },
  q3_map_clarity: { vi: '3. Bản đồ & đường chỉ dẫn trực quan', en: '3. Map & route clarity' },
  q4_speed_smooth: { vi: '4. Tốc độ & độ mượt khi tương tác', en: '4. Speed & smoothness' },
  q5_export_quality: { vi: '5. Chất lượng Export plan', en: '5. Export plan quality' },
  q6_group_fairness: { vi: '6. Điểm hẹn công bằng nhóm (OMP)', en: '6. Fair group center (OMP)' },
  q7_autoplan_fit: { vi: '7. Hợp lý của Auto-plan', en: '7. Auto-plan itinerary fit' },
  q9_team_collab: { vi: '8. Hiệu quả phối hợp nhóm', en: '8. Group collaboration' },
};

function labelOf(
  dict: Record<string, { vi: string; en: string }>,
  key: string,
  isVi: boolean,
): string {
  const entry = dict[key];
  if (!entry) return key;
  return isVi ? entry.vi : entry.en;
}

function formatDateTime(iso: string): string {
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return iso;
  return d.toLocaleString(undefined, {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });
}

function downloadCsv(summary: AdminFeedbackSummaryResponse, isVi: boolean): void {
  const header = [
    'ID',
    'Created At',
    'Room',
    'Rating',
    'Friendliness',
    'Clarity',
    'Favorite Features',
    'Recommend',
    'Comment',
  ];
  const esc = (v: string | number | null | undefined) => {
    const s = String(v ?? '').replace(/"/g, '""');
    return `"${s}"`;
  };
  const rows = summary.items.map((item) => [
    item.id,
    item.created_at,
    item.room_title || item.room_id || '',
    item.rating,
    labelOf(FRIENDLINESS_LABELS, item.friendliness, isVi),
    labelOf(CLARITY_LABELS, item.clarity, isVi),
    item.favorite_features.map((f) => labelOf(FEATURE_LABELS, f, isVi)).join('; '),
    labelOf(RECOMMEND_LABELS, item.recommend, isVi),
    item.comment,
  ]);
  const csv = '\uFEFF' + [header, ...rows].map((r) => r.map(esc).join(',')).join('\n');
  const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = `tripper-feedback-${new Date().toISOString().slice(0, 10)}.csv`;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

const BreakdownCard: React.FC<{
  title: string;
  rows: { label: string; count: number; pct: number }[];
  barClass?: string;
}> = ({ title, rows, barClass = 'bg-accent' }) => (
  <div className="rounded-card border border-line bg-surface p-4 space-y-3">
    <h3 className="text-sm font-bold text-ink">{title}</h3>
    <div className="space-y-2.5">
      {rows.map((row) => (
        <div key={row.label} className="space-y-1">
          <div className="flex items-center justify-between gap-2 text-caption">
            <span className="truncate text-ink-2">{row.label}</span>
            <span className="shrink-0 font-semibold text-ink tabular-nums">
              {row.count} ({row.pct}%)
            </span>
          </div>
          <div className="h-2 w-full overflow-hidden rounded-full bg-surface-2">
            <div
              className={`h-full rounded-full transition-all ${barClass}`}
              style={{ width: `${Math.min(100, row.pct)}%` }}
            />
          </div>
        </div>
      ))}
    </div>
  </div>
);

export const AdminFeedbackTab: React.FC<AdminFeedbackTabProps> = ({
  summary,
  loading,
  onRefresh,
  onDelete,
}) => {
  const { lang } = useLanguage();
  const isVi = lang === 'vi';

  const total = summary?.total ?? 0;
  const pct = (n: number) => (total > 0 ? Math.round((n / total) * 100) : 0);

  const starRows = [5, 4, 3, 2, 1].map((s) => {
    const count = summary?.rating_counts[String(s)] ?? 0;
    return { label: `${s} ★`, count, pct: pct(count) };
  });

  const friendlinessRows = Object.keys(FRIENDLINESS_LABELS).map((k) => {
    const count = summary?.friendliness_counts[k] ?? 0;
    return { label: labelOf(FRIENDLINESS_LABELS, k, isVi), count, pct: pct(count) };
  });

  const clarityRows = Object.keys(CLARITY_LABELS).map((k) => {
    const count = summary?.clarity_counts[k] ?? 0;
    return { label: labelOf(CLARITY_LABELS, k, isVi), count, pct: pct(count) };
  });

  const featureRows = Object.keys(FEATURE_LABELS)
    .map((k) => {
      const count = summary?.feature_counts[k] ?? 0;
      return { label: labelOf(FEATURE_LABELS, k, isVi), count, pct: pct(count) };
    })
    .sort((a, b) => b.count - a.count);

  return (
    <div className="space-y-6" data-testid="admin-feedback-tab">
      {/* Header actions */}
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <h2 className="text-base font-bold text-ink">
            {isVi ? 'Tổng hợp khảo sát đánh giá sản phẩm' : 'Product feedback summary'}
          </h2>
          <p className="text-caption text-ink-3">
            {isVi
              ? 'Dữ liệu thu thập tự động từ form đánh giá sau khi người dùng bấm Export plan.'
              : 'Collected automatically from the post-Export-plan feedback form.'}
          </p>
        </div>
        <div className="flex items-center gap-2">
          <Button size="md" variant="secondary" onClick={onRefresh} disabled={loading}>
            <ArrowsClockwise size={15} className={loading ? 'animate-spin' : ''} aria-hidden="true" />
            {isVi ? 'Làm mới' : 'Refresh'}
          </Button>
          <Button
            size="md"
            variant="primary"
            disabled={!summary || summary.items.length === 0}
            onClick={() => summary && downloadCsv(summary, isVi)}
          >
            {isVi ? 'Xuất CSV' : 'Export CSV'}
          </Button>
        </div>
      </div>

      {/* 4 KPI cards */}
      <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="text-caption text-ink-3">
            {isVi ? 'Tổng phiếu đánh giá' : 'Total responses'}
          </div>
          <div className="mt-1 text-2xl font-extrabold text-ink tabular-nums">{total}</div>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="text-caption text-ink-3">
            {isVi ? 'Điểm trung bình' : 'Average rating'}
          </div>
          <div className="mt-1 flex items-center gap-1.5 text-2xl font-extrabold text-ink tabular-nums">
            <span>{total > 0 ? summary!.avg_rating.toFixed(2) : '—'}</span>
            <Star size={20} weight="fill" className="text-amber-400" aria-hidden="true" />
            <span className="text-sm font-medium text-ink-3">/ 5</span>
          </div>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="text-caption text-ink-3">
            {isVi ? 'Tỷ lệ đánh giá tích cực (≥ 4★)' : 'Positive ratings (≥ 4★)'}
          </div>
          <div className="mt-1 text-2xl font-extrabold text-accent-text tabular-nums">
            {total > 0 ? `${summary!.positive_rate_pct}%` : '—'}
          </div>
        </div>
        <div className="rounded-card border border-line bg-surface p-4">
          <div className="text-caption text-ink-3">
            {isVi ? 'Sẵn sàng dùng lại / giới thiệu' : 'Would reuse / recommend'}
          </div>
          <div className="mt-1 text-2xl font-extrabold text-accent-text tabular-nums">
            {total > 0 ? `${summary!.recommend_rate_pct}%` : '—'}
          </div>
        </div>
      </div>

      {/* 2x2 Breakdown charts */}
      <div className="grid grid-cols-1 gap-4 lg:grid-cols-2">
        <BreakdownCard
          title={isVi ? 'Phân bố số sao' : 'Star distribution'}
          rows={starRows}
          barClass="bg-amber-400"
        />
        <BreakdownCard
          title={isVi ? 'Độ thân thiện của giao diện' : 'UI friendliness'}
          rows={friendlinessRows}
          barClass="bg-accent"
        />
        <BreakdownCard
          title={isVi ? 'Độ dễ hiểu & dễ thao tác' : 'Clarity & ease of use'}
          rows={clarityRows}
          barClass="bg-sky-400"
        />
        <BreakdownCard
          title={isVi ? 'Tính năng ấn tượng nhất' : 'Most impressive features'}
          rows={featureRows}
          barClass="bg-emerald-400"
        />
      </div>

      {/* Điểm trung bình 8 tiêu chí chi tiết (từ trang đánh giá 12 câu) */}
      {summary?.criteria_averages && Object.keys(summary.criteria_averages).length > 0 && (
        <div className="rounded-card border border-line bg-surface p-4 space-y-3">
          <h3 className="text-sm font-bold text-ink">
            {isVi ? 'Điểm trung bình 8 tiêu chí chi tiết (thang 5)' : 'Average scores across 8 detailed criteria (out of 5)'}
          </h3>
          <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
            {Object.keys(CRITERIA_LABELS).map((k) => {
              const avg = summary.criteria_averages?.[k];
              if (avg == null) return null;
              const widthPct = Math.min(100, Math.round((avg / 5) * 100));
              return (
                <div key={k} className="rounded-field border border-line/70 bg-surface-2/50 p-3 space-y-1.5">
                  <div className="flex items-center justify-between gap-2 text-caption">
                    <span className="truncate font-medium text-ink-2">
                      {labelOf(CRITERIA_LABELS, k, isVi)}
                    </span>
                    <span className="shrink-0 font-bold text-accent-text tabular-nums">
                      {avg.toFixed(2)}/5
                    </span>
                  </div>
                  <div className="h-1.5 w-full overflow-hidden rounded-full bg-surface-2">
                    <div className="h-full rounded-full bg-accent" style={{ width: `${widthPct}%` }} />
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Individual responses table */}
      <div className="overflow-x-auto rounded-card border border-line bg-surface">
        <div className="border-b border-line px-4 py-3 text-sm font-bold text-ink">
          {isVi ? `Chi tiết từng phản hồi (${summary?.items.length ?? 0})` : `Individual responses (${summary?.items.length ?? 0})`}
        </div>
        {!summary || summary.items.length === 0 ? (
          <div className="px-4 py-10 text-center text-sm text-ink-3">
            {isVi
              ? 'Chưa có phiếu đánh giá nào. Hãy thử bấm Export plan trong một phòng và đợi 5 giây để gửi mẫu thử!'
              : 'No feedback responses yet. Click Export plan in a room and wait 5 seconds to submit one!'}
          </div>
        ) : (
          <table className="w-full text-left text-sm">
            <thead className="border-b border-line bg-surface-2 text-caption text-ink-3">
              <tr>
                <th className="px-4 py-2.5 font-semibold">{isVi ? 'Sao' : 'Rating'}</th>
                <th className="px-4 py-2.5 font-semibold">{isVi ? 'Phòng' : 'Room'}</th>
                <th className="px-4 py-2.5 font-semibold">{isVi ? 'Thân thiện & Dễ hiểu' : 'Friendliness & Clarity'}</th>
                <th className="px-4 py-2.5 font-semibold">{isVi ? 'Tính năng thích & Nhận xét' : 'Features & Comment'}</th>
                <th className="px-4 py-2.5 font-semibold">{isVi ? 'Thời gian' : 'Submitted'}</th>
                <th className="px-4 py-2.5 text-right font-semibold">{isVi ? 'Xoá' : 'Delete'}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {summary.items.map((item) => (
                <tr key={item.id} className="align-top hover:bg-surface-2/40">
                  <td className="px-4 py-3 whitespace-nowrap">
                    <span className="inline-flex items-center gap-1 rounded-full bg-amber-400/15 px-2.5 py-0.5 text-xs font-bold text-amber-400 tabular-nums">
                      {item.rating}
                      <Star size={12} weight="fill" aria-hidden="true" />
                    </span>
                  </td>
                  <td className="px-4 py-3 font-medium text-ink">
                    {item.room_title || item.room_id || '—'}
                  </td>
                  <td className="px-4 py-3 text-caption text-ink-2 space-y-1">
                    <div>{labelOf(FRIENDLINESS_LABELS, item.friendliness, isVi)}</div>
                    <div className="text-ink-3">{labelOf(CLARITY_LABELS, item.clarity, isVi)}</div>
                    <div className="text-accent-text font-medium">
                      {labelOf(RECOMMEND_LABELS, item.recommend, isVi)}
                    </div>
                  </td>
                  <td className="px-4 py-3 text-caption space-y-1.5 max-w-md">
                    {item.favorite_features.length > 0 && (
                      <div className="flex flex-wrap gap-1">
                        {item.favorite_features.map((f) => (
                          <span
                            key={f}
                            className="rounded-full border border-line bg-surface-2 px-2 py-0.5 text-[11px] text-ink-2"
                          >
                            {labelOf(FEATURE_LABELS, f, isVi)}
                          </span>
                        ))}
                      </div>
                    )}
                    {item.comment ? (
                      <p className="text-ink italic">&ldquo;{item.comment}&rdquo;</p>
                    ) : (
                      <span className="text-ink-3">—</span>
                    )}
                  </td>
                  <td className="px-4 py-3 text-caption text-ink-3 whitespace-nowrap">
                    {formatDateTime(item.created_at)}
                  </td>
                  <td className="px-4 py-3 text-right whitespace-nowrap">
                    <Button
                      size="md"
                      variant="ghost"
                      onClick={() => onDelete(item)}
                      className="!text-danger hover:!bg-danger-soft"
                      aria-label={isVi ? 'Xoá phản hồi' : 'Delete feedback'}
                    >
                      <Trash size={14} aria-hidden="true" />
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </div>
    </div>
  );
};
