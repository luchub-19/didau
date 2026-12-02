import React, { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { useTheme, type Theme } from '../../theme/useTheme';
import { CaretDown, Check, Monitor, Moon, Sun } from './Icon';

export interface ThemeSwitcherProps {
  /** 'app' dùng token giao diện phòng; 'landing' hoà hợp với thanh đỉnh trang giới thiệu. */
  tone?: 'app' | 'landing';
  className?: string;
}

const OPTIONS: readonly { value: Theme; labelKey: 'theme.light' | 'theme.dark' | 'theme.system'; Icon: typeof Sun }[] = [
  { value: 'light', labelKey: 'theme.light', Icon: Sun },
  { value: 'dark', labelKey: 'theme.dark', Icon: Moon },
  { value: 'system', labelKey: 'theme.system', Icon: Monitor },
];

/**
 * Nút chọn giao diện (Sáng / Tối / Theo máy) gọn, trang trọng ở góc trên trang.
 */
export const ThemeSwitcher: React.FC<ThemeSwitcherProps> = ({ tone = 'app', className = '' }) => {
  const { t } = useTranslation();
  const { theme, setTheme } = useTheme();
  const [open, setOpen] = useState(false);
  const rootRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!open) return;
    const onPointerDown = (e: MouseEvent) => {
      if (rootRef.current && !rootRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') setOpen(false);
    };
    document.addEventListener('mousedown', onPointerDown);
    window.addEventListener('keydown', onKeyDown);
    return () => {
      document.removeEventListener('mousedown', onPointerDown);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open]);

  const current = OPTIONS.find((o) => o.value === theme) ?? OPTIONS[2];
  const CurrentIcon = current.Icon;

  const triggerTone =
    tone === 'landing'
      ? 'h-10 rounded-full border border-night-line bg-night-2/90 px-3 text-night-moon hover:bg-night-3 hover:border-night-moon-3/50'
      : 'h-9 rounded-full border border-line bg-surface-2 px-2.5 sm:px-3 text-ink hover:bg-line/70 hover:border-accent/40';

  const menuTone =
    tone === 'landing'
      ? 'border-night-line bg-night-2 text-night-moon shadow-float'
      : 'border-line bg-surface text-ink shadow-float';

  const itemInactiveTone =
    tone === 'landing'
      ? 'text-night-moon-2 hover:bg-night-3 hover:text-night-moon'
      : 'text-ink-2 hover:bg-surface-2 hover:text-ink';

  const itemActiveTone =
    tone === 'landing'
      ? 'bg-night-3 text-night-moon font-semibold'
      : 'bg-accent-soft text-accent-text font-semibold';

  return (
    <div ref={rootRef} className={`relative inline-flex ${className}`}>
      <button
        type="button"
        onClick={() => setOpen((v) => !v)}
        aria-haspopup="menu"
        aria-expanded={open}
        aria-label={`${t('group.theme')}: ${t(current.labelKey)}`}
        title={`${t('group.theme')}: ${t(current.labelKey)}`}
        data-testid={`theme-switcher-${tone}`}
        data-theme-value={theme}
        className={`inline-flex items-center gap-1.5 text-caption font-semibold pressable focus-visible:outline focus-visible:outline-2 focus-visible:outline-accent-text focus-visible:outline-offset-2 ${triggerTone}`}
      >
        <CurrentIcon size={16} weight="duotone" aria-hidden="true" className="shrink-0" />
        <span className="hidden sm:inline">{t(current.labelKey)}</span>
        <CaretDown
          size={12}
          aria-hidden="true"
          className={`shrink-0 opacity-70 transition-transform duration-200 ${open ? 'rotate-180' : ''}`}
        />
      </button>

      {open && (
        <div
          role="menu"
          aria-label={t('group.theme')}
          data-testid="theme-switcher-menu"
          className={`absolute right-0 top-full z-sheet mt-2 w-40 rounded-card border p-1.5 dialog-pop-enter ${menuTone}`}
        >
          {OPTIONS.map(({ value, labelKey, Icon }) => {
            const selected = theme === value;
            return (
              <button
                key={value}
                type="button"
                role="menuitemradio"
                aria-checked={selected}
                data-testid={`theme-option-${value}`}
                onClick={() => {
                  setTheme(value);
                  setOpen(false);
                }}
                className={`flex w-full items-center justify-between gap-2 rounded-field px-2.5 py-2 text-left text-caption transition-colors ${
                  selected ? itemActiveTone : itemInactiveTone
                }`}
              >
                <span className="inline-flex items-center gap-2">
                  <Icon size={15} weight={selected ? 'fill' : 'regular'} aria-hidden="true" />
                  <span>{t(labelKey)}</span>
                </span>
                {selected && <Check size={14} weight="bold" aria-hidden="true" />}
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
};
