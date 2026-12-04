import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Button, CharacterAvatar, Sheet, Shuffle, TextField, avatarUrlFor, randomSeed } from '../ui';
import { useRoomStore } from '../../store/useRoomStore';
import { useAuthStore } from '../../store/useAuthStore';
import { describeRoomError, normalizeRoomCode } from './roomErrors';
import { loadProfile, saveProfile } from '../../room/profileMemory';

export interface JoinRoomModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSuccess: (roomId: string, code: string) => void;
  initialCode?: string;
}

const FORM_ID = 'join-room-form';

export const JoinRoomModal: React.FC<JoinRoomModalProps> = ({
  isOpen,
  onClose,
  onSuccess,
  initialCode = '',
}) => {
  const { t } = useTranslation();
  const joinRoom = useRoomStore((s) => s.joinRoom);
  const isLoading = useRoomStore((s) => s.isLoading);
  const authUser = useAuthStore((s) => s.user) ?? useAuthStore.getState().user;

  // T5.4: nhớ biệt danh + nhân vật lần trước trên máy này; nếu đã Sign in thì ưu tiên gợi ý username
  const [saved] = useState(loadProfile);
  const [roomCode, setRoomCode] = useState(normalizeRoomCode(initialCode));
  const [nickname, setNickname] = useState(() => authUser?.username ?? saved?.nickname ?? '');
  // Nhân vật chọn trước khi vào phòng; vào rồi chưa đổi được (BACKEND-NOTES #3)
  const [seed, setSeed] = useState(() => saved?.seed || randomSeed());
  const [codeError, setCodeError] = useState<string | null>(null);
  const [nicknameError, setNicknameError] = useState<string | null>(null);
  // Mã đến từ link mời/"Tiếp tục phòng" đủ 6 ký tự ⇒ khoá thành 1 dòng, chỉ còn ô biệt danh
  const [codeLocked, setCodeLocked] = useState(() => normalizeRoomCode(initialCode).length === 6);
  const nicknameRef = useRef<HTMLInputElement>(null);
  const codeRef = useRef<HTMLInputElement>(null);

  // Mở lại sheet với mã khác (ví dụ chạm "Tiếp tục phòng") thì điền lại mã & gợi ý username nếu đã đăng nhập
  useEffect(() => {
    if (isOpen) {
      const code = normalizeRoomCode(initialCode);
      setRoomCode(code);
      setCodeLocked(code.length === 6);
      if (authUser?.username) {
        setNickname(authUser.username);
      }
    }
  }, [isOpen, initialCode, authUser?.username]);

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (isLoading) return;
    setCodeError(null);
    setNicknameError(null);

    const cleanCode = normalizeRoomCode(roomCode);
    if (cleanCode.length !== 6) {
      setCodeError(t('room.join.errCode'));
      return;
    }
    if (!nickname.trim()) {
      setNicknameError(t('room.join.errNickname'));
      return;
    }

    try {
      const res = await joinRoom({
        room_code: cleanCode,
        nickname: nickname.trim(),
        avatar_url: avatarUrlFor(seed),
      });
      saveProfile({ nickname, seed });
      onClose();
      onSuccess(res.room.id, res.room.code);
    } catch (err: unknown) {
      const code = (err as { code?: string } | null)?.code;
      const message = describeRoomError(err, t, 'room.join.errGeneric');
      // Biệt danh trùng báo ở ô biệt danh, còn lại báo ở ô mã
      if (code === 'NICKNAME_TAKEN') setNicknameError(message);
      else {
        // Lỗi về mã ⇒ mở ô mã ra cho sửa
        setCodeLocked(false);
        setCodeError(message);
      }
    }
  };

  return (
    <Sheet
      isOpen={isOpen}
      onClose={onClose}
      title={t('room.join.title')}
      description={codeLocked ? t('room.join.descFromLink') : t('room.join.desc')}
      initialFocusRef={codeLocked ? nicknameRef : codeRef}
      footer={
        <>
          <Button variant="ghost" onClick={onClose} disabled={isLoading}>
            {t('common.cancel')}
          </Button>
          <Button type="submit" form={FORM_ID} loading={isLoading}>
            {t('room.join.submit')}
          </Button>
        </>
      }
    >
      <form id={FORM_ID} onSubmit={handleSubmit} className="space-y-4 pb-2" noValidate>
        {codeLocked ? (
          <div
            className="flex min-h-[44px] items-center justify-between gap-3 rounded-field border border-line bg-surface-2 px-3.5 py-2"
            data-testid="join-code-locked"
          >
            <span className="text-label font-semibold text-ink tabular-nums">
              {t('room.join.codeFromLink', { code: roomCode })}
            </span>
            <button
              type="button"
              onClick={() => {
                setCodeLocked(false);
                setTimeout(() => codeRef.current?.focus(), 0);
              }}
              className="text-label font-semibold text-accent-text hover:underline cursor-pointer"
            >
              {t('room.join.changeCode')}
            </button>
          </div>
        ) : (
          <TextField
            ref={codeRef}
            label={t('room.join.codeLabel')}
            hint={t('room.join.codeHint')}
            error={codeError}
            value={roomCode}
            onChange={(e) => setRoomCode(normalizeRoomCode(e.target.value))}
            autoCapitalize="characters"
            autoComplete="off"
            spellCheck={false}
            inputMode="text"
            required
          />
        )}
        {/* T5.4: chạm nhân vật để đổi (như form tạo phòng) */}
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
              label={t('room.join.nicknameLabel')}
              placeholder={t('room.join.nicknamePlaceholder')}
              hint={authUser ? t('auth.prefillHint') : undefined}
              error={nicknameError}
              value={nickname}
              onChange={(e) => setNickname(e.target.value)}
              maxLength={30}
              autoComplete="nickname"
              enterKeyHint="go"
              required
            />
          </div>
        </div>
      </form>
    </Sheet>
  );
};
