import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, CharacterAvatar, Chip, Sheet, Shuffle, TextField, randomSeed, toast } from '../ui';
import { useRoomStore } from '../../store/useRoomStore';
import { useAuthStore } from '../../store/useAuthStore';
import { describeRoomError } from './roomErrors';
import { formatDuration, formatTime, minuteToTimeString, timeStringToMinute } from '../../i18n/format';
import { useLanguage } from '../../i18n/useLanguage';
import { buildCreatePayload, localIsoDate } from '../../room/createRoom';
import { loadProfile, saveProfile } from '../../room/profileMemory';
import type { TieBreakStrategyName } from '../../types';

export interface CreateRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (roomId: string) => void;
}

const FORM_ID = 'create-room-form';

// Khung giờ mặc định của phòng: 17:00–23:00 (CLAUDE.md)
const DEFAULT_START = 1020;
const DEFAULT_END = 1380;

// CR-12 (T-89): 6 quy tắc hoà cũ ẩn khỏi form; phòng mới mặc định `TRAVEL_TIME`. Các kiểu chọn hộ còn ở "Cách khác".
const SHOW_LEGACY_STRATEGIES = false;
const DEFAULT_STRATEGY: TieBreakStrategyName = 'TRAVEL_TIME';

const STRATEGIES: { value: TieBreakStrategyName; key: 'room.create.strategyEarliest' | 'room.create.strategyUpvotes' | 'room.create.strategyCreator' | 'room.create.strategyDiversity' | 'room.create.strategyRandom' }[] = [
  { value: 'EARLIEST_SUBMISSION', key: 'room.create.strategyEarliest' },
  { value: 'MOST_UPVOTES', key: 'room.create.strategyUpvotes' },
  { value: 'CREATOR_PRIORITY', key: 'room.create.strategyCreator' },
  { value: 'CATEGORY_DIVERSITY', key: 'room.create.strategyDiversity' },
  { value: 'RANDOM', key: 'room.create.strategyRandom' },
];

type FieldErrors = Partial<Record<'title' | 'date' | 'nickname' | 'time' | 'form', string>>;

export const CreateRoomModal: React.FC<CreateRoomModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
}) => {
  const { t } = useTranslation();
  const { lang } = useLanguage();
  const createRoom = useRoomStore((s) => s.createRoom);
  const isLoading = useRoomStore((s) => s.isLoading);
  const authUser = useAuthStore((s) => s.user) ?? useAuthStore.getState().user;

  // T5.4: nhớ biệt danh + nhân vật lần trước trên máy này; nếu đã Sign in thì ưu tiên gợi ý username
  const [saved] = useState(loadProfile);
  const nicknameRef = useRef<HTMLInputElement>(null);
  const [title, setTitle] = useState('');
  const [nickname, setNickname] = useState(() => authUser?.username ?? saved?.nickname ?? '');

  useEffect(() => {
    if (isOpen && authUser?.username) {
      setNickname(authUser.username);
    }
  }, [isOpen, authUser?.username]);
  const [seed, setSeed] = useState(() => saved?.seed || randomSeed());
  const [dateChoice, setDateChoice] = useState<'today' | 'tomorrow' | 'pick'>('tomorrow');
  const [pickedDate, setPickedDate] = useState(() => localIsoDate(2));
  const [startTime, setStartTime] = useState(minuteToTimeString(DEFAULT_START));
  const [endTime, setEndTime] = useState(minuteToTimeString(DEFAULT_END));
  const [strategy, setStrategy] = useState<TieBreakStrategyName>(DEFAULT_STRATEGY);
  const [errors, setErrors] = useState<FieldErrors>({});

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;

    const next: FieldErrors = {};
    const eventDate =
      dateChoice === 'today' ? localIsoDate(0) : dateChoice === 'tomorrow' ? localIsoDate(1) : pickedDate;
    const startMinute = timeStringToMinute(startTime);
    const endMinute = timeStringToMinute(endTime);
    if (!nickname.trim()) next.nickname = t('room.create.errNickname');
    if (!eventDate) next.date = t('room.create.errDate');
    setErrors(next);
    if (Object.keys(next).length > 0) {
      return;
    }
    // T5.4: tên phòng không bắt buộc — trống thì "Kèo của <biệt danh>"
    const finalTitle = (title.trim() || t('room.create.defaultTitle', { name: nickname.trim() })).slice(0, 100);

    try {
      const res = await createRoom(
        buildCreatePayload({
          title: finalTitle,
          nickname,
          avatarSeed: seed,
          eventDate,
          startMinute,
          endMinute,
          city: 'HCM',
          budget: 'none',
          customBudget: '',
          strategy,
          description: '',
          maxPlaces: null,
        }),
      );

      saveProfile({ nickname, seed });
      onClose();
      toast.success(t('room.create.success'));
      onSuccess(res.room.id);
    } catch (err: unknown) {
      setErrors({ form: describeRoomError(err, t, 'room.create.errGeneric') });
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('room.create.title')}
      description={t('room.create.desc')}
      initialFocusRef={nicknameRef}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isLoading}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} loading={isLoading}>
            {t('room.create.submit')}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4 pb-2" noValidate>
        {/* T5.4: chạm nhân vật để đổi, không còn nút riêng chiếm 1 hàng */}
        <div className="flex items-end gap-3">
          <button
            type="button"
            onClick={() => setSeed(randomSeed())}
            disabled={isLoading}
            aria-label={t('avatar.reroll')}
            title={t('avatar.reroll')}
            className="relative shrink-0 rounded-full pressable focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text focus-visible:outline-offset-2"
          >
            <CharacterAvatar fallbackSeed={seed} name={t('avatar.preview')} size={56} />
            <span className="absolute -bottom-1 -right-1 inline-flex h-6 w-6 items-center justify-center rounded-full border border-line bg-surface text-ink-2 shadow-float">
              <Shuffle size={14} aria-hidden="true" />
            </span>
          </button>
          <div className="min-w-0 flex-1">
            <TextField
              ref={nicknameRef}
              label={t('room.create.nicknameLabel')}
              placeholder={t('room.create.nicknamePlaceholder')}
              hint={authUser ? t('auth.prefillHint') : undefined}
              error={errors.nickname}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={30}
              autoComplete="nickname"
              enterKeyHint="go"
              required
            />
          </div>
        </div>

        <TextField
          label={t('room.create.titleOptional')}
          placeholder={
            nickname.trim()
              ? t('room.create.defaultTitle', { name: nickname.trim() })
              : t('room.create.titlePlaceholder')
          }
          error={errors.title}
          value={title}
          onChange={(e) => setTitle(e.target.value)}
          maxLength={100}
          enterKeyHint="go"
        />

        <div id="create-room-more" className="space-y-4">
          <fieldset className="space-y-2">
            <legend className="text-label font-semibold text-ink-2">{t('room.create.when')}</legend>
            <div className="flex flex-wrap gap-2">
              <Chip selected={dateChoice === 'today'} onClick={() => setDateChoice('today')}>
                {t('room.create.today')}
              </Chip>
              <Chip selected={dateChoice === 'tomorrow'} onClick={() => setDateChoice('tomorrow')}>
                {t('room.create.tomorrow')}
              </Chip>
              <Chip selected={dateChoice === 'pick'} onClick={() => setDateChoice('pick')}>
                {t('room.create.pickDate')}
              </Chip>
            </div>
            {dateChoice === 'pick' && (
              <TextField
                label={t('room.create.date')}
                type="date"
                error={errors.date}
                value={pickedDate}
                min={localIsoDate(0)}
                onChange={(e) => setPickedDate(e.target.value)}
              />
            )}
            <div className="grid grid-cols-2 gap-3">
              <TextField
                label={t('room.create.startTime')}
                type="time"
                value={startTime}
                onChange={(e) => setStartTime(e.target.value)}
              />
              <TextField
                label={t('room.create.endTime')}
                type="time"
                error={errors.time}
                value={endTime}
                onChange={(e) => setEndTime(e.target.value)}
              />
            </div>
            {(() => {
              const s = timeStringToMinute(startTime);
              const e = timeStringToMinute(endTime);
              if (e > s) return null;
              const hint =
                e === s
                  ? t('room.create.fullDayHint', { end: formatTime(e, lang) })
                  : t('room.create.overnightHint', {
                      end: formatTime(e, lang),
                      duration: formatDuration(e + 1440 - s, lang, 'short'),
                    });
              return (
                <p className="text-caption text-accent-text font-medium" data-testid="create-room-overnight-hint">
                  {hint}
                </p>
              );
            })()}
          </fieldset>

          {SHOW_LEGACY_STRATEGIES && (
            <TextField
              as="select"
              label={t('room.create.strategy')}
              hint={t('room.create.strategyHint')}
              value={strategy}
              onChange={(e) => setStrategy(e.target.value as TieBreakStrategyName)}
            >
              {STRATEGIES.map((s) => (
                <option key={s.value} value={s.value}>
                  {t(s.key)}
                </option>
              ))}
            </TextField>
          )}
        </div>

        {errors.form && (
          <p role="alert" className="text-caption text-danger">
            {errors.form}
          </p>
        )}
      </form>
    </Sheet>
  );
};
