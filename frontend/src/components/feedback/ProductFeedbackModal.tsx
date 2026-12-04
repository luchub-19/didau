import React, { useState } from 'react';
import { Sheet } from '../ui/Sheet';
import { Button } from '../ui/Button';
import { Sparkle, Star, Heart } from '../ui/Icon';
import { toast } from '../ui/toastStore';
import { useLanguage } from '../../i18n/useLanguage';
import { adminApi } from '../../services/api/adminApi';
import { saveProductFeedback } from './feedbackStorage';

export interface ProductFeedbackModalProps {
  isOpen: boolean;
  onClose: () => void;
  roomId: string;
  roomTitle?: string;
}

export const ProductFeedbackModal: React.FC<ProductFeedbackModalProps> = ({
  isOpen,
  onClose,
  roomId,
  roomTitle,
}) => {
  const { lang } = useLanguage();
  const isVi = lang === 'vi';

  const [rating, setRating] = useState<number>(5);
  const [hoverRating, setHoverRating] = useState<number | null>(null);
  const [friendliness, setFriendliness] = useState<string>('super_friendly');
  const [clarity, setClarity] = useState<string>('super_intuitive');
  const [favoriteFeatures, setFavoriteFeatures] = useState<string[]>(['export_card', 'map_routes']);
  const [recommend, setRecommend] = useState<string>('definitely');
  const [comment, setComment] = useState<string>('');

  const activeStar = hoverRating ?? rating;

  const starCaption: Record<number, string> = isVi
    ? {
        5: 'Quá tuyệt vời! Xứng đáng 10/10 🌟',
        4: 'Rất hài lòng, trải nghiệm mượt mà 👍',
        3: 'Ổn áp, khá hữu ích cho nhóm 🙂',
        2: 'Tạm ổn, mong nhóm nâng cấp thêm',
        1: 'Cần cải thiện nhiều hơn',
      }
    : {
        5: 'Amazing! Easy 10/10 🌟',
        4: 'Really great and smooth 👍',
        3: 'Helpful for group hangouts 🙂',
        2: 'Okay, could use some polish',
        1: 'Needs improvement',
      };

  const friendlinessOptions = isVi
    ? [
        { id: 'super_friendly', label: '✨ Rất thân thiện, đẹp & hiện đại' },
        { id: 'clean_pleasant', label: '👍 Gọn gàng, màu sắc dễ chịu' },
        { id: 'approachable', label: '🙂 Khá ổn, dễ làm quen' },
        { id: 'needs_tweaks', label: '🔧 Còn chỗ cần tinh chỉnh' },
      ]
    : [
        { id: 'super_friendly', label: '✨ Super friendly, sleek & modern' },
        { id: 'clean_pleasant', label: '👍 Clean and pleasant to use' },
        { id: 'approachable', label: '🙂 Nice and approachable' },
        { id: 'needs_tweaks', label: '🔧 Could use a few tweaks' },
      ];

  const clarityOptions = isVi
    ? [
        { id: 'super_intuitive', label: '🚀 Rất trực quan, hiểu ngay lần đầu' },
        { id: 'easy_quick', label: '👌 Dễ hiểu sau vài giây thao tác' },
        { id: 'needs_guide', label: '🤔 Đôi chỗ cần hướng dẫn rõ hơn' },
      ]
    : [
        { id: 'super_intuitive', label: '🚀 Super intuitive right away' },
        { id: 'easy_quick', label: '👌 Clear after a few seconds' },
        { id: 'needs_guide', label: '🤔 A few parts could be clearer' },
      ];

  const featureOptions = isVi
    ? [
        { id: 'map_routes', label: '🗺️ Bản đồ & chỉ đường theo chặng' },
        { id: 'group_center', label: '🎯 Tìm điểm hẹn công bằng (OMP)' },
        { id: 'auto_plan', label: '✨ Tự động xếp lịch (Auto-plan)' },
        { id: 'realtime_chat', label: '💬 Bình chọn & thảo luận realtime' },
        { id: 'export_card', label: '🖼️ Xuất ảnh & lịch trình siêu gọn' },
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
        { id: 'gladly', label: '🙌 Rất sẵn lòng dùng lại kèo sau' },
        { id: 'maybe', label: '🙂 Có thể sẽ thử lại khi cần' },
      ]
    : [
        { id: 'definitely', label: "💯 Definitely — I'll share it with friends!" },
        { id: 'gladly', label: '🙌 Gladly for our next hangout' },
        { id: 'maybe', label: '🙂 Maybe next time' },
      ];

  const toggleFeature = (id: string) => {
    setFavoriteFeatures((prev) =>
      prev.includes(id) ? prev.filter((item) => item !== id) : [...prev, id],
    );
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = comment.trim();
    const feedbackLang = isVi ? 'vi' : 'en';
    saveProductFeedback({
      roomId,
      roomTitle,
      rating,
      friendliness,
      clarity,
      favoriteFeatures,
      recommend,
      comment: trimmed,
      lang: feedbackLang,
      submittedAt: new Date().toISOString(),
    });
    // Gửi lên backend để tổng hợp tập trung tại trang Admin (lỗi mạng vẫn giữ bản lưu local)
    void adminApi
      .submitProductFeedback({
        room_id: roomId,
        room_title: roomTitle ?? null,
        rating,
        friendliness,
        clarity,
        favorite_features: favoriteFeatures,
        recommend,
        comment: trimmed,
        lang: feedbackLang,
      })
      .catch(() => undefined);
    toast.success(
      isVi
        ? 'Cảm ơn bạn rất nhiều! Đánh giá của bạn là động lực siêu lớn cho nhóm Tripper 💙'
        : 'Thank you so much! Your feedback means the world to the Tripper team 💙',
    );
    onClose();
  };

  const chipClass = (active: boolean) =>
    `rounded-full border px-3 py-1.5 text-left text-caption font-medium transition-all cursor-pointer ${
      active
        ? 'border-accent/60 bg-accent-soft text-accent-text shadow-xs'
        : 'border-line bg-surface-2/70 text-ink-2 hover:border-line-strong hover:text-ink'
    }`;

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      className="md:max-w-lg"
      title={
        <span className="flex items-center gap-2">
          <Sparkle size={20} weight="fill" className="text-accent-text" />
          <span>{isVi ? 'Bạn thấy Tripper thế nào?' : 'How was your Tripper experience?'}</span>
        </span>
      }
      description={
        isVi
          ? 'Nhóm tụi mình đã dành nhiều tâm huyết để việc lên kèo đi chơi nhóm gọn gàng và vui hơn. Dành 15 giây chấm điểm tiếp sức cho tụi mình nhé! 💙'
          : 'Our team poured a lot of love into making group hangouts effortless. Take 15 seconds to cheer us on with a quick rating! 💙'
      }
      footer={
        <div className="flex w-full items-center justify-between gap-3">
          <Button variant="ghost" onClick={onClose}>
            {isVi ? 'Để sau' : 'Maybe later'}
          </Button>
          <Button
            variant="primary"
            type="submit"
            form="tripper-product-feedback-form"
            leftIcon={<Heart size={16} weight="fill" />}
            data-testid="submit-product-feedback"
          >
            {isVi ? 'Gửi đánh giá ủng hộ nhóm' : 'Send rating'}
          </Button>
        </div>
      }
    >
      <form
        id="tripper-product-feedback-form"
        onSubmit={handleSubmit}
        className="space-y-4"
        data-testid="product-feedback-form"
      >
        {/* 1. Đánh giá sao tổng quan */}
        <div className="rounded-card border border-line bg-surface-2/70 p-3.5 text-center">
          <div className="text-caption font-semibold text-ink">
            {isVi
              ? '1. Đánh giá chung trải nghiệm lên kèo cùng Tripper'
              : '1. Overall experience planning with Tripper'}
          </div>
          <div
            className="mt-2.5 flex items-center justify-center gap-2"
            onMouseLeave={() => setHoverRating(null)}
            role="radiogroup"
            aria-label={isVi ? 'Đánh giá sao' : 'Star rating'}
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
                  className="rounded-full p-1 transition-transform hover:scale-110 active:scale-95 focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
                >
                  <Star
                    size={28}
                    weight={filled ? 'fill' : 'regular'}
                    className={filled ? 'text-amber-400' : 'text-ink-3/50'}
                  />
                </button>
              );
            })}
          </div>
          <p className="mt-1.5 text-caption font-semibold text-accent-text">
            {starCaption[activeStar]}
          </p>
        </div>

        {/* 2. Độ thân thiện của giao diện */}
        <fieldset className="space-y-2">
          <legend className="text-caption font-semibold text-ink">
            {isVi
              ? '2. Giao diện Tripper có thân thiện, hiện đại và dễ nhìn không?'
              : '2. How friendly, clean, and modern does Tripper feel?'}
          </legend>
          <div className="flex flex-wrap gap-2">
            {friendlinessOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={friendliness === opt.id}
                onClick={() => setFriendliness(opt.id)}
                className={chipClass(friendliness === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </fieldset>

        {/* 3. Độ dễ hiểu & dễ thao tác */}
        <fieldset className="space-y-2">
          <legend className="text-caption font-semibold text-ink">
            {isVi
              ? '3. Quy trình tạo phòng → chọn quán → xếp lịch → xuất kế hoạch có dễ hiểu không?'
              : '3. Was the flow (room → pick spots → schedule → export) easy to follow?'}
          </legend>
          <div className="flex flex-wrap gap-2">
            {clarityOptions.map((opt) => (
              <button
                key={opt.id}
                type="button"
                aria-pressed={clarity === opt.id}
                onClick={() => setClarity(opt.id)}
                className={chipClass(clarity === opt.id)}
              >
                {opt.label}
              </button>
            ))}
          </div>
        </fieldset>

        {/* 4. Tính năng ấn tượng nhất */}
        <fieldset className="space-y-2">
          <legend className="text-caption font-semibold text-ink">
            {isVi
              ? '4. Tính năng nào của Tripper khiến bạn ấn tượng nhất? (chọn nhiều)'
              : '4. Which Tripper features impressed you most? (pick any)'}
          </legend>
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
        </fieldset>

        {/* 5. Mức độ sẵn sàng dùng lại / giới thiệu */}
        <fieldset className="space-y-2">
          <legend className="text-caption font-semibold text-ink">
            {isVi
              ? '5. Lần tới rủ bạn bè đi chơi, bạn có muốn dùng lại hoặc giới thiệu Tripper không?'
              : '5. Would you use Tripper again or recommend it to friends?'}
          </legend>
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
        </fieldset>

        {/* 6. Lời nhắn ngắn (tuỳ chọn) */}
        <div className="space-y-1.5">
          <label htmlFor="product-feedback-comment" className="block text-caption font-semibold text-ink">
            {isVi
              ? '6. Gửi vài lời động viên hoặc góp ý nhỏ cho nhóm (không bắt buộc)'
              : '6. Leave a short shoutout or suggestion for our team (optional)'}
          </label>
          <textarea
            id="product-feedback-comment"
            rows={2}
            maxLength={300}
            value={comment}
            onChange={(e) => setComment(e.target.value)}
            placeholder={
              isVi
                ? 'VD: Giao diện mượt, tính năng xuất ảnh lịch trình rất tiện...'
                : 'e.g. Super clean UI, love the exported itinerary card...'
            }
            className="w-full resize-none rounded-card border border-line bg-surface-2/70 px-3 py-2 text-caption text-ink placeholder:text-ink-3 focus:border-accent focus:outline-none"
          />
        </div>
      </form>
    </Sheet>
  );
};
