import React from 'react';
import { useTranslation } from 'react-i18next';
import { Wordmark } from '../../components/shell/Wordmark';
import { SignIn, SignOut, User } from '../../components/ui/Icon';
import { ThemeSwitcher } from '../../components/ui/ThemeSwitcher';
import { LandingButton } from './LandingButton';
import { LandingLangSwitch } from './LandingLangSwitch';
import { useScrolledPast } from './ctaState';

export interface LandingHeaderUser {
  username: string;
  display_name?: string | null;
}

export interface LandingHeaderProps {
  /** Hiện cặp nút "Tạo phòng" + "Nhập mã" trên thanh (khi CTA hero khuất và CTA cuối chưa hiện, xem `showTopCreate`). */
  showCreate: boolean;
  onCreate: () => void;
  onJoin: () => void;
  onSignIn?: () => void;
  currentUser?: LandingHeaderUser | null;
  onSignOut?: () => void;
}

/**
 * Thanh đỉnh landing (PLAN §4.1 mục 0): Wordmark · Tạo phòng · Nhập mã · Đăng nhập (tùy chọn) · Giao diện · VI/EN.
 * Dính đầu trang, trong suốt ở đỉnh, có nền khi `scrollY > 24`. Dưới 440px logo đổi sang ô "T" để các nút
 * + VI/EN vừa 360px; dưới 720px cặp nút "Tạo phòng" và "Nhập mã" trên thanh ẩn để tránh tràn thanh đỉnh (CTA hero/cuối trang vẫn có).
 */
export const LandingHeader: React.FC<LandingHeaderProps> = ({
  showCreate,
  onCreate,
  onJoin,
  onSignIn,
  currentUser,
  onSignOut,
}) => {
  const { t } = useTranslation();
  const scrolled = useScrolledPast(24);

  return (
    <header id="top" className="landing-top" data-scrolled={scrolled}>
      <div className="landing-wrap flex items-center justify-between gap-3 py-3.5">
        <a
          href="#hero"
          aria-label={t('landing.nav.home')}
          className="inline-flex min-h-[44px] shrink-0 items-center rounded-lg"
        >
          <span className="hidden min-[440px]:inline-flex">
            <Wordmark size={26} inkColor="rgb(var(--night-moon))" accentColor="rgb(var(--coral-on-dark))" />
          </span>
          <span className="inline-flex min-[440px]:hidden">
            <Wordmark variant="mark" size={36} />
          </span>
        </a>
        <nav aria-label={t('landing.nav.label')} className="landing-top-actions flex items-center gap-1.5 sm:gap-2">
          <LandingButton
            size="sm"
            data-show={showCreate}
            aria-hidden={!showCreate}
            tabIndex={showCreate ? 0 : -1}
            onClick={onCreate}
            className="landing-top-create max-[720px]:hidden"
          >
            {t('landing.nav.create')}
          </LandingButton>

          <LandingButton
            size="sm"
            variant="ghost"
            data-show={showCreate}
            aria-hidden={!showCreate}
            tabIndex={showCreate ? 0 : -1}
            onClick={onJoin}
            className="landing-top-create max-[720px]:hidden"
          >
            {t('landing.nav.join')}
          </LandingButton>

          {currentUser ? (
            <div
              data-cta="user-pill"
              className="inline-flex min-h-[44px] items-center gap-1.5 rounded-full border border-night-moon/20 bg-night-moon/10 pl-3 pr-1.5 text-[13.5px] font-medium text-night-moon"
            >
              <User size={15} className="shrink-0 text-lamp" aria-hidden="true" />
              <span className="max-w-[110px] truncate">{currentUser.username}</span>
              {onSignOut && (
                <button
                  type="button"
                  onClick={onSignOut}
                  aria-label={t('auth.signOutAria')}
                  title={t('auth.signOut')}
                  className="inline-flex h-8 w-8 items-center justify-center rounded-full text-night-moon-2 transition-colors hover:bg-night-moon/15 hover:text-night-moon"
                >
                  <SignOut size={15} aria-hidden="true" />
                </button>
              )}
            </div>
          ) : (
            onSignIn && (
              <LandingButton
                size="sm"
                variant="ghost"
                data-cta="signin"
                onClick={onSignIn}
                className="gap-1.5 border-night-moon/20 text-night-moon-2 hover:text-night-moon"
              >
                <SignIn size={16} aria-hidden="true" />
                <span>{t('auth.signIn')}</span>
              </LandingButton>
            )
          )}

          <ThemeSwitcher tone="landing" />
          <LandingLangSwitch />
        </nav>
      </div>
    </header>
  );
};
