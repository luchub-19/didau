// Bầu trời sau hero (trang trí, aria-hidden): 3 lớp gradient đêm/bình minh/ngày, sao (canvas tĩnh + 3 nhóm nhấp
// nháy), trăng và mặt trời, đường chân trời Sài Gòn (ảnh vẽ sẵn), các lớp sự kiện và hai cánh mây.
// Trạng thái cuối theo data-sky (hero.css); màn chuyển của trăng/mặt trời/ráng hồng do skyMotion.ts (Hero tạo).
// Component chỉ dựng DOM một lần.
import React, { useEffect, useRef } from 'react';
import { CLOUDS_LEFT, CLOUDS_RIGHT, cloudSvg, type CloudSpec } from './skyArt';
import { clusterAviationLights } from './skyline';
import { lcg } from './svgString';

// Đèn hàng không đỏ: toạ độ trong cụm 600 × 480 (cùng nguồn với ảnh cụm công trình)
const AVI = clusterAviationLights().map(([x, y]) => ({ left: `${x}px`, top: `${y}px` }));

// Sao tĩnh: vị trí theo tỉ lệ khung, dày ở nửa trên; vẽ vào canvas một lần (và khi đổi cỡ)
const STARS = (() => {
  const rnd = lcg(23);
  return Array.from({ length: 140 }, () => ({
    x: rnd(),
    y: Math.pow(rnd(), 1.4) * 0.78,
    r: rnd() > 0.92 ? 1.5 : 0.5 + rnd() * 0.7,
    a: 0.35 + rnd() * 0.6,
  }));
})();

// 3 nhóm sao nhấp nháy, mỗi nhóm là MỘT lớp đổi opacity (không animate từng sao)
const TWINKLE = (() => {
  const r = lcg(41);
  return [
    [3.1, -0.4],
    [4.3, -2.2],
    [5.6, -1.1],
  ].map(([d, dl]) => ({
    d,
    dl,
    stars: Array.from({ length: 9 }, () => ({ left: (r() * 100).toFixed(1), top: (Math.pow(r(), 1.3) * 70).toFixed(1) })),
  }));
})();

const Cloud: React.FC<{ c: CloudSpec }> = ({ c }) => (
  <div
    className="hero-cloud"
    style={
      {
        left: `${c.left}%`,
        top: `${c.top}%`,
        '--w': `${c.width}px`,
        opacity: c.opacity,
        '--dd': `${c.drift}s`,
        '--ddl': `-${(c.seed % 7) * 3}s`,
        '--amp': `${20 + (c.seed % 30)}px`,
      } as React.CSSProperties
    }
    dangerouslySetInnerHTML={{ __html: cloudSvg(c.seed) }}
  />
);

export interface HeroSkyRefs {
  moon: React.RefObject<HTMLDivElement>;
  sun: React.RefObject<HTMLDivElement>;
  sunLow: React.RefObject<HTMLDivElement>;
  dawn: React.RefObject<HTMLDivElement>;
  fxNight: React.RefObject<HTMLDivElement>;
  fxDay: React.RefObject<HTMLDivElement>;
  fxAll: React.RefObject<HTMLDivElement>;
  fxTop: React.RefObject<HTMLDivElement>;
}

/** Phần sau chữ: trời, thiên thể, đường chân trời, sự kiện, mây. */
export const HeroSky: React.FC<{ refs: HeroSkyRefs }> = React.memo(({ refs }) => {
  const canvasRef = useRef<HTMLCanvasElement>(null);

  useEffect(() => {
    const cv = canvasRef.current;
    if (!cv) return;
    const draw = () => {
      const ctx = cv.getContext('2d');
      if (!ctx) return;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const w = cv.clientWidth;
      const h = cv.clientHeight;
      cv.width = Math.round(w * dpr);
      cv.height = Math.round(h * dpr);
      ctx.scale(dpr, dpr);
      ctx.fillStyle = '#fff';
      const count = w < 700 ? 60 : STARS.length;
      for (let i = 0; i < count; i++) {
        const s = STARS[i];
        ctx.globalAlpha = s.a;
        ctx.beginPath();
        ctx.arc(s.x * w, s.y * h, s.r, 0, Math.PI * 2);
        ctx.fill();
      }
    };
    draw();
    let t: ReturnType<typeof setTimeout> | undefined;
    const onResize = () => {
      if (t) clearTimeout(t);
      t = setTimeout(draw, 200);
    };
    window.addEventListener('resize', onResize);
    return () => {
      if (t) clearTimeout(t);
      window.removeEventListener('resize', onResize);
    };
  }, []);

  return (
    <>
      <div className="hero-sky" aria-hidden="true">
        <div className="hero-layer hero-sky-night" />
        <div ref={refs.dawn} className="hero-layer hero-sky-dawn" />
        <div className="hero-layer hero-sky-day" />
        <div className="hero-layer hero-night-only">
          <canvas ref={canvasRef} className="hero-stars" />
          {TWINKLE.map((g) => (
            <div key={g.d} className="hero-tw" style={{ '--d': `${g.d}s`, '--dl': `${g.dl}s` } as React.CSSProperties}>
              {g.stars.map((s) => (
                <span key={`${s.left}-${s.top}`} style={{ left: `${s.left}%`, top: `${s.top}%` }} />
              ))}
            </div>
          ))}
        </div>
        <div ref={refs.moon} className="hero-body hero-moon">
          <div className="hero-moon-halo" />
          <svg viewBox="-31 -31 62 62" focusable="false">
            <defs>
              <mask id="hero-crescent">
                <circle r="30" fill="#fff" />
                <circle cx="15" cy="-9" r="27" fill="#000" />
              </mask>
              <radialGradient id="hero-moonfill" cx="35%" cy="35%" r="75%">
                <stop offset="0" stopColor="#FFFBEF" />
                <stop offset="1" stopColor="#E4DCC3" />
              </radialGradient>
            </defs>
            <circle r="30" fill="#F2EEDF" fillOpacity={0.08} />
            <g mask="url(#hero-crescent)">
              <circle r="30" fill="url(#hero-moonfill)" />
              <circle cx="-14" cy="6" r="5" fill="#D6CDB2" fillOpacity={0.55} />
              <circle cx="-6" cy="18" r="3" fill="#D6CDB2" fillOpacity={0.5} />
              <circle cx="-19" cy="-8" r="3.4" fill="#D6CDB2" fillOpacity={0.45} />
            </g>
          </svg>
        </div>
        <div ref={refs.sun} className="hero-body hero-sun">
          <div className="hero-sun-halo" />
          <div className="hero-sun-core" />
          <div ref={refs.sunLow} className="hero-sun-low" />
        </div>
      </div>
      <div className="hero-fx" aria-hidden="true">
        <div ref={refs.fxNight} className="hero-night-only" />
        <div ref={refs.fxDay} className="hero-fx-day" />
        <div ref={refs.fxAll} />
      </div>
      <div className="hero-clouds" aria-hidden="true">
        <div className="hero-wing hero-wing-l">
          {CLOUDS_LEFT.map((c) => (
            <Cloud key={c.seed} c={c} />
          ))}
        </div>
        <div className="hero-wing hero-wing-r">
          {CLOUDS_RIGHT.map((c) => (
            <Cloud key={c.seed} c={c} />
          ))}
        </div>
      </div>
      {/* Đường chân trời đứng TRƯỚC mây: mây bay ngang thân Landmark 81 thì tháp trông như bị đứt khúc */}
      <div className="hero-skyline" aria-hidden="true">
        <div className="hero-sl hero-sl-day">
          <div className="hero-cl" />
        </div>
        <div className="hero-sl hero-sl-night">
          <div className="hero-cl" />
        </div>
        <div className="hero-sl">
          <div className="hero-cl hero-cl-xmas hero-xmas-only" />
          <div className="hero-cl hero-cl-avi">
            {AVI.map((p) => (
              <i key={p.left} style={p} />
            ))}
          </div>
        </div>
      </div>
      <div ref={refs.fxTop} className="hero-fx hero-fx-top" aria-hidden="true" />
    </>
  );
});
HeroSky.displayName = 'HeroSky';
