import React, { useMemo, useState } from 'react';
import { Wordmark } from '../components/shell/Wordmark';
import {
  ArrowLeft,
  Button,
  Check,
  Heart,
  Sparkle,
  Star,
  ThemeSwitcher,
  toast,
} from '../components/ui';
import { LanguageSwitcher } from '../components/ui/LanguageSwitcher';
import { useLanguage } from '../i18n/useLanguage';
import { adminApi } from '../services/api/adminApi';
import {
  markReopenExport,
  readFeedbackContext,
  saveProductFeedback,
} from '../components/feedback/feedbackStorage';

export interface FeedbackPageProps {
  onBackToExport: (returnPath: string) => void;
  onGoHome: () => void;
}

interface ScaleQuestion {
  key: string;
  number: number;
  titleVi: string;
  titleEn: string;
  descVi: string;
  descEn: string;
}

const SECTION_A_QUESTIONS: ScaleQuestion[] = [
  {
    key: 'q1_ui_friendly',
    number: 1,
    titleVi: 'Độ thân thiện & thẩm mỹ giao diện',
    titleEn: 'UI friendliness & visual appeal',
    descVi: 'Màu sắc, bố cục và phong cách của Tripper tạo cảm giác hiện đại, dễ chịu và hào hứng khi dùng.',
    descEn: 'Tripper’s colors, layout, and styling feel modern, inviting, and pleasant to use.',
  },
  {
    key: 'q2_ease_of_use',
    number: 2,
    titleVi: 'Độ dễ hiểu & trực quan khi thao tác',
    titleEn: 'Clarity & intuitive workflow',
    descVi: 'Các bước từ tạo phòng → chọn quán → chốt lịch → xuất kế hoạch rõ ràng, dễ làm quen ngay từ lần đầu.',
    descEn: 'The flow from room creation → picking spots → scheduling → exporting is clear on the first try.',
  },
  {
    key: 'q3_map_clarity',
    number: 3,
    titleVi: 'Bản đồ & đường chỉ dẫn trực quan',
    titleEn: 'Map & route visualization',
    descVi: 'Bản đồ quán ăn gọn gàng, dễ phân biệt điểm hẹn nhóm và đường chỉ dẫn theo từng chặng.',
    descEn: 'The map is uncluttered, making group center and step-by-step routes easy to follow.',
  },
  {
    key: 'q4_speed_smooth',
    number: 4,
    titleVi: 'Tốc độ & độ mượt khi tương tác',
    titleEn: 'Speed & responsiveness',
    descVi: 'Các thao tác thêm quán, bình chọn, kéo thả lịch và chuyển tab phản hồi nhanh, mượt mà.',
    descEn: 'Adding spots, voting, adjusting schedule, and switching tabs feel fast and smooth.',
  },
  {
    key: 'q5_export_quality',
    number: 5,
    titleVi: 'Chất lượng tính năng Xuất kế hoạch (Export plan)',
    titleEn: 'Export plan quality (Image & Text)',
    descVi: 'Ảnh lịch trình kèm bản đồ nền tối giản và bản tin nhắn tóm tắt đẹp, gọn và tiện gửi cho nhóm.',
    descEn: 'The exported itinerary card with minimalist map and summary text look clean and ready to share.',
  },
];

const SECTION_B_QUESTIONS: ScaleQuestion[] = [
  {
    key: 'q6_group_fairness',
    number: 6,
    titleVi: 'Tìm điểm hẹn công bằng cho cả nhóm (OMP)',
    titleEn: 'Fair group meeting area (OMP)',
    descVi: 'Gợi ý tâm nhóm và thuật toán OMP giúp chọn khu vực thuận tiện, cân bằng khoảng cách cho mọi người.',
    descEn: 'Group center and OMP suggestions help pick a fair, convenient area for everyone.',
  },
  {
    key: 'q7_autoplan_fit',
    number: 7,
    titleVi: 'Độ hợp lý của Tự động xếp lịch (Auto-plan)',
    titleEn: 'Smart Auto-plan itinerary quality',
    descVi: 'Thứ tự các chặng, khung giờ trải nghiệm và thời gian di chuyển được sắp xếp hợp lý, khoa học.',
    descEn: 'Stop ordering, durations, and travel times are arranged sensibly and cleanly.',
  },
  {
    key: 'q9_team_collab',
    number: 8,
    titleVi: 'Hiệu quả phối hợp & chốt kèo nhóm',
    titleEn: 'Group collaboration efficiency',
    descVi: 'Bình chọn, thảo luận từng quán và đồng bộ realtime giúp cả nhóm chốt kèo nhanh hơn hẳn.',
    descEn: 'Realtime voting and per-spot discussion help the group agree much faster.',
  },
];

const SCALE_LABELS_VI: Record<number, string> = {
  5: '5 · Rất hài lòng',
  4: '4 · Hài lòng',
  3: '3 · Khá ổn',
  2: '2 · Chưa thật sự ổn',
  1: '1 · Cần cải thiện',
};

const SCALE_LABELS_EN: Record<number, string> = {
  5: '5 · Very satisfied',
  4: '4 · Satisfied',
  3: '3 · Good',
  2: '2 · Needs work',
  1: '1 · Poor',
};

export const FeedbackPage: React.FC<FeedbackPageProps> = ({ onBackToExport, onGoHome }) => {
  const { lang } = useLanguage();
  const isVi = lang === 'vi';
  const context = useMemo(() => readFeedbackContext(), []);

  // Neo tích cực ở mức 5 (Rất hài lòng) để dẫn dắt tâm lý đánh giá tích cực & hoàn thành nhanh
  const [scores, setScores] = useState<Record<string, number>>(() => {
    const init: Record<string, number> = {};
    for (const q of [...SECTION_A_QUESTIONS, ...SECTION_B_QUESTIONS]) {
      init[q.key] = 5;
    }
    return init;
  });
  const [vsManual, setVsManual] = useState<string>('much_better');
  const [favoriteFeatures, setFavoriteFeatures] = useState<string[]>([
    'export_card',
    'map_routes',
    'auto_plan',
  ]);
  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [recommend, setRecommend] = useState<string>('definitely');
  const [comment, setComment] = useState<string>('');
  const [submitting, setSubmitting] = useState(false);
  const [submitted, setSubmitted] = useState(false);

  const activeStar = hoverRating ?? rating;

  const vsManualOptions = isVi
    ? [
        { id: 'much_better', label: '🚀 Tốt hơn & tiết kiệm thời gian hơn rất nhiều' },
        { id: 'clearly_better', label: '👍 Tiện lợi hơn rõ rệt' },
        { id: 'slightly_better', label: '🙂 Tốt hơn một chút' },
        { id: 'same', label: '⚖️ Tương đương các ứng dụng khác' },
      ]
    : [
        { id: 'much_better', label: '🚀 Much better & saves tons of time' },
        { id: 'clearly_better', label: '👍 Clearly more convenient' },
        { id: 'slightly_better', label: '🙂 Slightly better' },
        { id: 'same', label: '⚖️ About the same as other apps' },
      ];

  const featureOptions = isVi
    ? [
        { id: 'map_routes', label: '🗺️ Bản đồ trực quan & chỉ đường theo chặng' },
        { id: 'group_center', label: '🎯 Tìm điểm hẹn công bằng (OMP)' },
        { id: 'auto_plan', label: '✨ Tự động xếp lịch (Auto-plan)' },
        { id: 'realtime_chat', label: '💬 Bình chọn & thảo luận realtime' },
        { id: 'export_card', label: '🖼️ Xuất ảnh bản đồ & lịch trình siêu gọn' },
      ]
    : [
        { id: 'map_routes', label: '🗺️ Map & step-by-step routes' },
        { id: 'group_center', label: '🎯 Fair group-center picks (OMP)' },
        { id: 'auto_plan', label: '✨ Smart Auto-plan itinerary' },
        { id: 'realtime_chat', label: '💬 Realtime voting & spot chat' },
        { id: 'export_card', label: '🖼️ Clean plan card & text export' },
      ];

  const recommendOptions = isVi
    ? [
        { id: 'definitely', label: '💯 Chắc chắn có, sẽ rủ bạn bè dùng cùng!' },
        { id: 'gladly', label: '🙌 Rất sẵn lòng dùng lại cho kèo sau' },
        { id: 'maybe', label: '🙂 Có thể sẽ thử lại khi cần' },
      ]
    : [
        { id: 'definitely', label: "💯 Definitely — I'll share it with friends!" },
        { id: 'gladly', label: '🙌 Gladly for our next hangout' },
        { id: 'maybe', label: '🙂 Maybe next time' },
      ];

  const starCaption: Record<number, string> = isVi
    ? {
        5: 'Xuất sắc! 10/10 cho đội ngũ Tripper 🌟',
        4: 'Rất hài lòng, trải nghiệm cực kỳ mượt 👍',
        3: 'Khá ổn và hữu ích cho đi chơi nhóm 🙂',
        2: 'Tạm ổn, mong nhóm nâng cấp thêm',
        1: 'Cần cải thiện nhiều hơn',
      }
    : {
        5: 'Outstanding! Easy 10/10 for Tripper 🌟',
        4: 'Very satisfied, super smooth experience 👍',
        3: 'Helpful for group hangouts 🙂',
        2: 'Okay, could use some polish',
        1: 'Needs improvement',
      };

  const handleBack = () => {
    if (context?.roomId && context.returnPath) {
      markReopenExport(context.roomId);
      onBackToExport(context.returnPath);
      return;
    }
    onGoHome();
  };

  const toggleFeature = (id: string) => {
    setFavoriteFeatures((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const mapFriendliness = (s: number) => {
    if (s >= 5) return 'super_friendly';
    if (s === 4) return 'clean_pleasant';
    if (s === 3) return 'approachable';
    return 'needs_tweaks';
  };

  const mapClarity = (s: number) => {
    if (s >= 5) return 'super_intuitive';
    if (s === 4) return 'easy_quick';
    return 'needs_guide';
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (submitting) return;
    setSubmitting(true);

    const friendliness = mapFriendliness(scores.q1_ui_friendly ?? 5);
    const clarity = mapClarity(scores.q2_ease_of_use ?? 5);
    const trimmed = comment.trim();
    const feedbackLang = isVi ? 'vi' : 'en';
    const detailedAnswers: Record<string, string | number | string[]> = {
      ...scores,
      q10_vs_manual: vsManual,
    };

    saveProductFeedback({
      roomId: context?.roomId ?? '',
      roomTitle: context?.roomTitle,
      rating,
      friendliness,
      clarity,
      favoriteFeatures,
      recommend,
      comment: trimmed,
      answers: detailedAnswers,
      lang: feedbackLang,
      submittedAt: new Date().toISOString(),
    });

    try {
      await adminApi.submitProductFeedback({
        room_id: context?.roomId ?? null,
        room_title: context?.roomTitle ?? null,
        rating,
        friendliness,
        clarity,
        favorite_features: favoriteFeatures,
        recommend,
        comment: trimmed,
        answers: detailedAnswers,
        lang: feedbackLang,
      });
    } catch {
      // Đã lưu local dự phòng
    } finally {
      setSubmitting(false);
    }

    setSubmitted(true);
    toast.success(
      isVi
        ? 'Cảm ơn bạn rất nhiều! Đánh giá của bạn là nguồn động lực siêu lớn cho nhóm Tripper 💙'
        : 'Thank you so much! Your rating means the world to the Tripper team 💙',
    );
  };

  const chipClass = (active: boolean) =>
    `rounded-full border px-3.5 py-2 text-left text-caption font-medium transition-all cursor-pointer ${
      active
        ? 'border-accent/60 bg-accent-soft text-accent-text shadow-xs'
        : 'border-line bg-surface-2/70 text-ink-2 hover:border-line-strong hover:text-ink'
    }`;

  const renderScaleCard = (q: ScaleQuestion) => {
    const val = scores[q.key] ?? 5;
    const labels = isVi ? SCALE_LABELS_VI : SCALE_LABELS_EN;
    return (
      <div
        key={q.key}
        className="rounded-card border border-line bg-surface p-4 shadow-xs space-y-3"
      >
        <div className="flex items-start justify-between gap-3">
          <div className="space-y-0.5">
            <h3 className="text-sm font-bold text-ink">
              {q.number}. {isVi ? q.titleVi : q.titleEn}
            </h3>
            <p className="text-caption text-ink-3">{isVi ? q.descVi : q.descEn}</p>
          </div>
          <span className="shrink-0 rounded-full border border-accent/30 bg-accent-soft px-2.5 py-0.5 text-xs font-bold text-accent-text tabular-nums">
            {labels[val]}
          </span>
        </div>
        <div className="grid grid-cols-5 gap-1.5" role="radiogroup" aria-label={isVi ? q.titleVi : q.titleEn}>
          {[5, 4, 3, 2, 1].map((n) => {
            const active = val === n;
            return (
              <button
                key={n}
                type="button"
                role="radio"
                aria-checked={active}
                onClick={() => setScores((prev) => ({ ...prev, [q.key]: n }))}
                className={`rounded-field border py-2 text-center text-xs font-semibold transition-all cursor-pointer tabular-nums ${
                  active
                    ? 'border-accent bg-accent text-ink shadow-xs'
                    : 'border-line bg-surface-2/70 text-ink-2 hover:border-line-strong hover:text-ink'
                }`}
              >
                {n} ★
              </button>
            );
          })}
        </div>
      </div>
    );
  };

  return (
    <div className="min-h-screen min-h-dvh bg-bg text-ink flex flex-col">
      {/* Top sticky bar */}
      <header className="sticky top-0 z-20 border-b border-line bg-surface/95 backdrop-blur">
        <div className="mx-auto flex max-w-4xl items-center justify-between gap-3 px-4 py-3 sm:px-6">
          <div className="flex items-center gap-3 min-w-0">
            <Button variant="secondary" size="md" onClick={handleBack} data-testid="feedback-back-export">
              <ArrowLeft size={15} aria-hidden="true" />
              <span>{isVi ? 'Quay về xem Export lịch' : 'Back to Export plan'}</span>
            </Button>
            <div className="hidden sm:block">
              <Wordmark size={22} />
            </div>
          </div>
          <div className="flex items-center gap-2">
            <ThemeSwitcher />
            <LanguageSwitcher />
          </div>
        </div>
      </header>

      <main className="mx-auto w-full max-w-4xl flex-1 px-4 py-6 sm:px-6 sm:py-8">
        {submitted ? (
          <div className="mx-auto max-w-lg rounded-card border border-line bg-surface p-8 text-center shadow-float space-y-5">
            <div className="mx-auto flex h-14 w-14 items-center justify-center rounded-full bg-accent-soft text-accent-text">
              <Check size={28} weight="bold" />
            </div>
            <div className="space-y-2">
              <h1 className="text-2xl font-extrabold text-ink">
                {isVi ? 'Cảm ơn bạn đã ủng hộ Tripper! 💙' : 'Thank you for supporting Tripper! 💙'}
              </h1>
              <p className="text-sm text-ink-2">
                {isVi
                  ? 'Phiếu đánh giá của bạn đã được ghi nhận vào hệ thống. Nhóm tụi mình chúc bạn và bạn bè có một buổi đi chơi thật vui nhé!'
                  : 'Your evaluation has been recorded. Our team wishes you and your friends an awesome hangout!'}
              </p>
            </div>
            <div className="flex flex-wrap items-center justify-center gap-3 pt-2">
              <Button variant="primary" size="lg" onClick={handleBack}>
                <ArrowLeft size={16} aria-hidden="true" />
                {isVi ? 'Quay về xem Export lịch' : 'Back to Export plan'}
              </Button>
            </div>
          </div>
        ) : (
          <form onSubmit={handleSubmit} className="space-y-7" data-testid="feedback-page-form">
            {/* Hero intro */}
            <div className="space-y-2">
              <div className="inline-flex items-center gap-1.5 rounded-full border border-accent/30 bg-accent-soft px-3 py-1 text-xs font-semibold text-accent-text">
                <Sparkle size={14} weight="fill" />
                <span>{isVi ? 'Khảo sát nhanh · ~45 giây' : 'Quick survey · ~45 seconds'}</span>
              </div>
              <h1 className="text-2xl font-extrabold tracking-tight text-ink sm:text-3xl">
                {isVi ? 'Đánh giá trải nghiệm Tripper' : 'Rate your Tripper experience'}
              </h1>
              <p className="text-sm text-ink-2 max-w-2xl">
                {isVi
                  ? 'Cảm ơn bạn đã vừa hoàn thiện lịch trình đi chơi cùng Tripper! Nhóm tụi mình đã dành rất nhiều tâm huyết để sản phẩm gọn đẹp và hữu ích nhất — hãy chấm điểm tiếp sức cho tụi mình nhé 💙'
                  : 'Thanks for finishing your hangout plan with Tripper! Our team poured lots of effort into making it effortless and enjoyable — your rating keeps us going 💙'}
              </p>
            </div>

            {/* 4 mini stat cards (nhắc lại thành quả vừa tạo) */}
            <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-card border border-line bg-surface p-3.5">
                <div className="text-xl font-extrabold text-accent-text tabular-nums">
                  {context?.stopsCount ?? '—'}
                </div>
                <div className="mt-0.5 text-caption text-ink-3">
                  {isVi ? 'Điểm đã chốt' : 'Locked stops'}
                </div>
              </div>
              <div className="rounded-card border border-line bg-surface p-3.5">
                <div className="text-xl font-extrabold text-accent-text tabular-nums">
                  {context && context.totalTravelMin > 0 ? `~${context.totalTravelMin}′` : '100%'}
                </div>
                <div className="mt-0.5 text-caption text-ink-3">
                  {context && context.totalTravelMin > 0
                    ? (isVi ? 'Tổng di chuyển' : 'Total travel')
                    : (isVi ? 'Sẵn sàng đi chơi' : 'Ready to go')}
                </div>
              </div>
              <div className="rounded-card border border-line bg-surface p-3.5">
                <div className="text-xl font-extrabold text-ink">OMP</div>
                <div className="mt-0.5 text-caption text-ink-3">
                  {isVi ? 'Tối ưu điểm hẹn' : 'Fair meeting point'}
                </div>
              </div>
              <div className="rounded-card border border-line bg-surface p-3.5">
                <div className="truncate text-base font-bold text-ink">
                  {context?.roomTitle || 'Tripper'}
                </div>
                <div className="mt-0.5 text-caption text-ink-3">
                  {isVi ? 'Phòng vừa xuất lịch' : 'Exported room'}
                </div>
              </div>
            </div>

            {/* Phần A: Giao diện & trải nghiệm (Câu 1-5) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-ink">
                  {isVi ? 'A. Độ thân thiện, dễ hiểu & trải nghiệm giao diện' : 'A. UI friendliness, clarity & experience'}
                </h2>
                <span className="text-caption text-ink-3">{isVi ? '5 tiêu chí' : '5 criteria'}</span>
              </div>
              <div className="space-y-3">{SECTION_A_QUESTIONS.map(renderScaleCard)}</div>
            </section>

            {/* Phần B: Thuật toán & tính thực tế (Câu 6-8) */}
            <section className="space-y-3">
              <div className="flex items-center justify-between">
                <h2 className="text-base font-extrabold text-ink">
                  {isVi ? 'B. Thuật toán xếp lịch & hiệu quả phối hợp nhóm' : 'B. Scheduling algorithm & group collaboration'}
                </h2>
                <span className="text-caption text-ink-3">{isVi ? '3 tiêu chí' : '3 criteria'}</span>
              </div>
              <div className="space-y-3">{SECTION_B_QUESTIONS.map(renderScaleCard)}</div>
            </section>

            {/* Phần C: Đánh giá tổng quan (Câu 9-12 + Lời nhắn) */}
            <section className="space-y-4">
              <h2 className="text-base font-extrabold text-ink">
                {isVi ? 'C. Đánh giá tổng quan' : 'C. Overall evaluation'}
              </h2>

              {/* Câu 9 */}
              <div className="rounded-card border border-line bg-surface p-4 space-y-2.5">
                <div className="text-sm font-bold text-ink">
                  {isVi
                    ? '9. So với các ứng dụng lên kế hoạch đi chơi khác (như Wanderlog, Notion, TripIt…), bạn thấy Tripper thế nào?'
                    : '9. Compared to other outing/trip planning apps (like Wanderlog, Notion, TripIt…), how is Tripper?'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {vsManualOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={vsManual === opt.id}
                      onClick={() => setVsManual(opt.id)}
                      className={chipClass(vsManual === opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Câu 10 */}
              <div className="rounded-card border border-line bg-surface p-4 space-y-2.5">
                <div className="text-sm font-bold text-ink">
                  {isVi
                    ? '10. Tính năng nào của Tripper khiến bạn ấn tượng nhất? (chọn nhiều)'
                    : '10. Which Tripper features impressed you most? (pick any)'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {featureOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={favoriteFeatures.includes(opt.id)}
                      onClick={() => toggleFeature(opt.id)}
                      className={chipClass(favoriteFeatures.includes(opt.id))}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Câu 11: Sao tổng quan */}
              <div className="rounded-card border border-line bg-surface p-5 text-center space-y-2">
                <div className="text-sm font-bold text-ink">
                  {isVi ? '11. Mức độ hài lòng chung của bạn về Tripper' : '11. Your overall satisfaction with Tripper'}
                </div>
                <div
                  className="flex items-center justify-center gap-2 pt-1"
                  onMouseLeave={() => setHoverRating(null)}
                  role="radiogroup"
                  aria-label={isVi ? 'Đánh giá sao tổng quan' : 'Overall star rating'}
                >
                  {[1, 2, 3, 4, 5].map((star) => {
                    const filled = star <= activeStar;
                    return (
                      <button
                        key={star}
                        type="button"
                        role="radio"
                        aria-checked={rating === star}
                        aria-label={`${star} / 5`}
                        onClick={() => setRating(star)}
                        onMouseEnter={() => setHoverRating(star)}
                        className="rounded-full p-1.5 transition-transform hover:scale-110 active:scale-95"
                      >
                        <Star
                          size={34}
                          weight={filled ? 'fill' : 'regular'}
                          className={filled ? 'text-amber-400' : 'text-ink-3/40'}
                        />
                      </button>
                    );
                  })}
                </div>
                <p className="text-sm font-semibold text-accent-text">{starCaption[activeStar]}</p>
              </div>

              {/* Câu 12: Giới thiệu */}
              <div className="rounded-card border border-line bg-surface p-4 space-y-2.5">
                <div className="text-sm font-bold text-ink">
                  {isVi
                    ? '12. Lần tới rủ bạn bè đi chơi, bạn có muốn tiếp tục dùng & giới thiệu Tripper không?'
                    : '12. Would you use Tripper again and recommend it to friends?'}
                </div>
                <div className="flex flex-wrap gap-2">
                  {recommendOptions.map((opt) => (
                    <button
                      key={opt.id}
                      type="button"
                      aria-pressed={recommend === opt.id}
                      onClick={() => setRecommend(opt.id)}
                      className={chipClass(recommend === opt.id)}
                    >
                      {opt.label}
                    </button>
                  ))}
                </div>
              </div>

              {/* Lời nhắn ngắn không bắt buộc */}
              <div className="rounded-card border border-line bg-surface p-4 space-y-2">
                <label htmlFor="feedback-page-comment" className="block text-sm font-bold text-ink">
                  {isVi
                    ? 'Lời động viên hoặc góp ý ngắn cho nhóm phát triển (không bắt buộc)'
                    : 'Short shoutout or suggestion for our team (optional)'}
                </label>
                <textarea
                  id="feedback-page-comment"
                  rows={3}
                  maxLength={500}
                  value={comment}
                  onChange={(e) => setComment(e.target.value)}
                  placeholder={
                    isVi
                      ? 'VD: Giao diện đẹp, bản đồ trực quan, xuất ảnh lịch trình gửi nhóm rất tiện!'
                      : 'e.g. Clean UI, intuitive map, love how easy it is to export the itinerary card!'
                  }
                  className="w-full resize-none rounded-field border border-line bg-surface-2/70 px-3 py-2.5 text-sm text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
                />
              </div>
            </section>

            {/* Footer submit bar */}
            <div className="flex flex-wrap items-center justify-between gap-3 border-t border-line pt-5 pb-10">
              <Button type="button" variant="ghost" onClick={handleBack}>
                <ArrowLeft size={15} aria-hidden="true" />
                {isVi ? 'Quay về xem Export lịch' : 'Back to Export plan'}
              </Button>
              <Button
                type="submit"
                variant="primary"
                size="lg"
                loading={submitting}
                leftIcon={<Heart size={18} weight="fill" />}
                data-testid="submit-feedback-page"
              >
                {isVi ? 'Gửi đánh giá ủng hộ nhóm' : 'Submit evaluation'}
              </Button>
            </div>
          </form>
        )}
      </main>
    </div>
  );
};

export default FeedbackPage;
