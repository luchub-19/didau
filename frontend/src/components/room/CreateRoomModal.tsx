import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, CaretDown, CharacterAvatar, Chip, Sheet, Shuffle, TextField, randomSeed, toast } from '../ui';
import { useRoomStore } from '../../store/useRoomStore';
import { useAuthStore } from '../../store/useAuthStore';
import { describeRoomError } from './roomErrors';
import { BudgetChips } from './BudgetChips';
import { minuteToTimeString, timeStringToMinute } from '../../i18n/format';
import { SHOW_BUDGET_IN_CREATE, buildCreatePayload, localIsoDate, type BudgetChoice } from '../../room/createRoom';
import { PLACE_LIMIT_CHOICES } from '../../room/placeLimit';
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
  const [showMore, setShowMore] = useState(false);
  const [dateChoice, setDateChoice] = useState<'today' | 'tomorrow' | 'pick'>('tomorrow');
  const [pickedDate, setPickedDate] = useState(() => localIsoDate(2));
  const [budget, setBudget] = useState<BudgetChoice>('none');
  const [city, setCity] = useState('HCM');
  const [startTime, setStartTime] = useState(minuteToTimeString(DEFAULT_START));
  const [endTime, setEndTime] = useState(minuteToTimeString(DEFAULT_END));
  const [customBudget, setCustomBudget] = useState('');
  const [strategy, setStrategy] = useState<TieBreakStrategyName>(DEFAULT_STRATEGY);
  const [description, setDescription] = useState('');
  const [maxPlaces, setMaxPlaces] = useState<number | null>(null);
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
    if (endMinute <= startMinute) next.time = t('room.create.errTime');
    setErrors(next);
    if (Object.keys(next).length > 0) {
      // Lỗi nằm trong phần đang thu gọn thì mở ra cho thấy
      if (next.date || next.time) setShowMore(true);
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
          city,
          budget,
          customBudget,
          strategy,
          description,
          maxPlaces,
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

        {/* Ngày · giờ · thành phố gói thành 1 dòng; bấm Đổi mới mở các ô (mặc định Ngày mai 17:00–23:00) */}
        <button
          type="button"
          onClick={() => setShowMore((v) => !v)}
          aria-expanded={showMore}
          aria-controls="create-room-more"
          aria-label={t('room.create.summaryAria')}
          data-testid="create-summary"
          className="flex w-full min-h-[44px] items-center justify-between gap-3 rounded-field border border-line bg-surface-2 px-3.5 py-2 text-left focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text"
        >
          <span className="min-w-0 truncate text-label font-medium text-ink">
            {t('room.create.summary', {
              day:
                dateChoice === 'today'
                  ? t('room.create.today')
                  : dateChoice === 'tomorrow'
                    ? t('room.create.tomorrow')
                    : pickedDate.split('-').reverse().slice(0, 2).join('/'),
              start: startTime,
              end: endTime,
              city: city === 'HN' ? t('room.create.cityHnShort') : t('room.create.cityHcmShort'),
            })}
          </span>
          <span className="inline-flex shrink-0 items-center gap-1 text-label font-semibold text-accent-text">
            {t('room.create.change')}
            <CaretDown size={16} className={showMore ? 'rotate-180' : ''} aria-hidden="true" />
          </span>
        </button>

        {showMore && (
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
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-label font-semibold text-ink-2">{t('room.create.city')}</legend>
              <div className="flex flex-wrap gap-2">
                <Chip selected={city === 'HCM'} onClick={() => setCity('HCM')}>
                  {t('room.create.cityHcm')}
                </Chip>
                <Chip selected={city === 'HN'} onClick={() => setCity('HN')}>
                  {t('room.create.cityHn')}
                </Chip>
              </div>
            </fieldset>

            {SHOW_BUDGET_IN_CREATE && (
              <fieldset className="space-y-2">
                <legend className="text-label font-semibold text-ink-2">{t('room.create.budget')}</legend>
                <BudgetChips value={budget} onChange={setBudget} />
                {budget === 'custom' && (
                  <TextField
                    label={t('room.create.budgetCustom')}
                    type="number"
                    inputMode="numeric"
                    min="0"
                    step="10000"
                    value={customBudget}
                    onChange={(e) => setCustomBudget(e.target.value)}
                  />
                )}
                <p className="text-caption text-ink-3">{t('room.create.budgetHint')}</p>
              </fieldset>
            )}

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

            <fieldset className="space-y-2" data-testid="create-max-places">
              <legend className="text-label font-semibold text-ink-2">{t('room.create.maxPlaces')}</legend>
              <div className="flex flex-wrap gap-2">
                {PLACE_LIMIT_CHOICES.map((v) => (
                  <Chip key={v ?? 'none'} selected={maxPlaces === v} onClick={() => setMaxPlaces(v)}>
                    {v === null ? t('algo.limit.unlimited') : String(v)}
                  </Chip>
                ))}
              </div>
              <p className="text-caption text-ink-3">{t('room.create.maxPlacesHint')}</p>
            </fieldset>

            <TextField
              as="textarea"
              label={t('room.create.note')}
              rows={2}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
            />
          </div>
        )}

        {errors.form && (
          <p role="alert" className="text-caption text-danger">
            {errors.form}
          </p>
        )}
      </form>
    </Sheet>
  );
};
