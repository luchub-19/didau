// Con dấu cao su tròn trên vé: vành kép, chữ chạy theo vòng, dải chữ ngang cắt qua vành, mực loang không đều.
// Hiệu ứng mực là filter SVG (mép run + đốm hụt mực + chỗ đậm nhạt) nên không cần ảnh; seed theo mã phòng → mỗi vé
// một vết mực riêng nhưng xuất lại vẫn y hệt.
import React, { useId } from 'react';
import { hashCode } from './ticketCopy';

export interface TicketStampProps {
  /** Đã chốt (mực đỏ) hay bản nháp (mực xanh). */
  done: boolean;
  /** Chữ lớn ở dải giữa: "ĐÃ CHỐT" / "BẢN NHÁP". */
  word: string;
  /** Chữ vòng trên, vd. "TRIPPER ✦ SÀI GÒN". */
  top: string;
  /** Chữ vòng dưới, vd. "CHUYẾN TRP 4BGWPV". */
  bottom: string;
  /** Dòng nhỏ dưới dải giữa (ngày hoặc số chuyến). */
  sub: string;
  /** Hạt giống cho vết mực (thường là mã phòng). */
  seed: string;
}

const BODY_FONT = "'Be Vietnam Pro', system-ui, sans-serif";
const DISPLAY_FONT = "'Bricolage Grotesque', 'Be Vietnam Pro', system-ui, sans-serif";

export const TicketStamp: React.FC<TicketStampProps> = ({ done, word, top, bottom, sub, seed }) => {
  // id trong SVG phải hợp lệ cho url(#…): bỏ ký tự đặc biệt của useId
  const id = `stamp${useId().replace(/[^a-zA-Z0-9]/g, '')}`;
  const s = hashCode(seed) % 97;
  // Chữ dài thì co giãn cho vừa dải giữa thay vì tràn
  const wordLength = Math.min(162, Math.max(110, word.length * 21));
  return (
    <svg viewBox="0 0 200 200" aria-hidden="true" data-testid="trip-card-stamp" data-done={done ? 'true' : 'false'}>
      <defs>
        <filter id={`${id}f`} x="-8%" y="-8%" width="116%" height="116%" colorInterpolationFilters="sRGB">
          <feTurbulence type="fractalNoise" baseFrequency="0.035" numOctaves={2} seed={s} result="warp" />
          <feDisplacementMap in="SourceGraphic" in2="warp" scale={3} xChannelSelector="R" yChannelSelector="G" result="wobble" />
          <feTurbulence type="fractalNoise" baseFrequency="0.85" numOctaves={2} seed={s + 3} result="noise" />
          <feColorMatrix in="noise" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  -5 0 0 0 3.9" result="speck" />
          <feTurbulence type="fractalNoise" baseFrequency="0.011" numOctaves={2} seed={s + 9} result="blot" />
          <feColorMatrix in="blot" type="matrix" values="0 0 0 0 0  0 0 0 0 0  0 0 0 0 0  1.1 0 0 0 0.42" result="press" />
          <feComposite in="wobble" in2="speck" operator="in" result="inked" />
          <feComposite in="inked" in2="press" operator="in" />
        </filter>
        <mask id={`${id}m`}>
          <rect width="200" height="200" fill="#fff" />
          <rect x="0" y="77" width="200" height="46" fill="#000" />
        </mask>
        <path id={`${id}t`} d="M 31 100 A 69 69 0 0 1 169 100" />
        <path id={`${id}b`} d="M 20 100 A 80 80 0 0 0 180 100" />
      </defs>
      <g filter={`url(#${id}f)`} fill="currentColor" stroke="currentColor">
        <g mask={`url(#${id}m)`}>
          <circle cx="100" cy="100" r="94" fill="none" strokeWidth="5.5" />
          <circle cx="100" cy="100" r="86.5" fill="none" strokeWidth="1.6" />
          <circle cx="100" cy="100" r="58" fill="none" strokeWidth="1.8" />
          <text fontFamily={BODY_FONT} fontWeight={800} fontSize="14.5" letterSpacing="2.2" stroke="none">
            <textPath href={`#${id}t`} startOffset="50%" textAnchor="middle">
              {top}
            </textPath>
          </text>
          <text fontFamily={BODY_FONT} fontWeight={800} fontSize="13.5" letterSpacing="2" stroke="none">
            <textPath href={`#${id}b`} startOffset="50%" textAnchor="middle">
              {bottom}
            </textPath>
          </text>
          <text x="13" y="105" fontSize="13" textAnchor="middle" stroke="none">★</text>
          <text x="187" y="105" fontSize="13" textAnchor="middle" stroke="none">★</text>
          <text x="100" y="69" fontSize="12" textAnchor="middle" letterSpacing="3" stroke="none">★ ★ ★</text>
          <text x="100" y="144" fontFamily={BODY_FONT} fontWeight={800} fontSize="12" letterSpacing="1.6" textAnchor="middle" stroke="none">
            {sub}
          </text>
        </g>
        <rect x="3" y="80" width="194" height="40" rx="3" fill="none" strokeWidth="3.2" />
        <rect x="8.5" y="85.5" width="183" height="29" rx="1.5" fill="none" strokeWidth="1.1" />
        <text
          x="100"
          y="111.5"
          fontFamily={DISPLAY_FONT}
          fontWeight={800}
          fontSize={26}
          letterSpacing="1.5"
          textAnchor="middle"
          stroke="none"
          textLength={wordLength}
          lengthAdjust="spacingAndGlyphs"
        >
          {word}
        </text>
      </g>
    </svg>
  );
};
