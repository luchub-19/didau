// T-125: landing hero. landing/** is scanned by i18n_guard: English test names and comments, copy compared via i18n.t().
import fs from 'fs';
import path from 'path';
import { renderToStaticMarkup } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import '../../../i18n';
import i18n from 'i18next';
import { LandingPage } from '../../LandingPage';
import { Hero } from '../Hero';
import { RoomPanel, type RoomPanelProps } from '../RoomPanel';
import {
  DEMO,
  JOINER,
  PRESENT_AT_START,
  heroReducer,
  initialHero,
  panelModel,
  presentCast,
  type HeroAction,
  type HeroState,
} from '../heroState';
import { ARRIVAL, arrivalEndMs, riderSlots, runArrival, type Animatable, RIDER_W } from '../riderAnimation';
import { SHOPS, STREET_W, XMAS_BANNER, buildStreet } from '../street';
import { createSkyMotion, skyEase, skyKeyframes, tierForFps } from '../skyMotion';
import { SKY_TILE_W, cityTile, clusterAviationLights, clusterXmas, landmarkCluster } from '../skyline';
import { isXmasSeason } from '../useSky';

const noop = () => {};
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/\x22/g, '&quot;').replace(/\x27/g, '&#x27;');
const run = (s: HeroState, ...a: HeroAction[]) => a.reduce(heroReducer, s);

const panel = (state: HeroState, extra: Partial<RoomPanelProps> = {}) =>
  renderToStaticMarkup(
    <RoomPanel
      state={state}
      onToggleVote={noop}
      onLock={noop}
      onUndo={noop}
      onToggleWhy={noop}
      hot={null}
      onHover={noop}
      pop={null}
      {...extra}
    />,
  );

const name = (id: string) => DEMO.places.find((p) => p.id === id)!.name;
const short = (id: string) => DEMO.places.find((p) => p.id === id)!.short;

afterEach(async () => {
  await i18n.changeLanguage('vi');
});

describe('T-125: sample room, integrated reducer + panel', () => {
  it('starts tied 3/3/3: tie card proposes pizza, saves 14 minutes, Lock + Why are there, hearts enabled', () => {
    const s = initialHero();
    const html = panel(s);
    expect(html).toContain(esc(i18n.t('landing.room.tieTitle', { n: 3, votes: 3 })));
    expect(html).toContain(esc(i18n.t('landing.room.suggest', { name: name('pizza') })));
    expect(html).toContain(esc(i18n.t('landing.room.saves', { min: 14 })));
    expect(html).toContain(`data-lock="pizza"`);
    expect(html).toContain('aria-controls="hero-why"');
    expect(html).toContain('aria-expanded="false"');
    expect(html.match(/data-vote="/g)).toHaveLength(3);
    expect(html.match(/aria-pressed="false"/g)).toHaveLength(3);
    expect(html).not.toMatch(/<button[^>]*data-vote[^>]*disabled/);
    // the Suggested tag sits on the proposed place only
    expect(html.match(new RegExp(esc(i18n.t('landing.room.proposed')), 'g'))).toHaveLength(1);
  });

  it('a heart breaks the tie into a leading card; removing it ties again', () => {
    const s1 = run(initialHero(), { type: 'vote', placeId: 'haidilao' });
    const lead = panel(s1);
    expect(lead).toContain(esc(i18n.t('landing.room.leadTitle', { name: name('haidilao') })));
    expect(lead).toContain(esc(i18n.t('landing.room.leadSub', { votes: 4 })));
    expect(lead).toContain(`data-lock="haidilao"`);
    expect(lead).toMatch(/data-vote="haidilao" aria-pressed="true" aria-label="[^"]+"/);
    expect(lead).toContain(esc(i18n.t('landing.room.voteRemove', { name: name('haidilao') })));
    expect(lead).not.toContain(esc(i18n.t('landing.room.proposed')));

    const s2 = run(s1, { type: 'unvote', placeId: 'haidilao' });
    expect(panelModel(s2).view.kind).toBe('tie');
    expect(panel(s2)).toContain(esc(i18n.t('landing.room.tieTitle', { n: 3, votes: 3 })));
  });

  it('lock: locked card with stamp + Start over, every heart disabled, other places faded', () => {
    const s = run(initialHero(), { type: 'toggleWhy' }, { type: 'lock', placeId: 'pizza' });
    expect(s.room.why).toBe(false);
    const html = panel(s);
    expect(html).toContain('hero-stamp');
    expect(html).toContain(esc(i18n.t('landing.room.locked')));
    expect(html).toContain(esc(i18n.t('landing.room.lockedSub', { host: i18n.t('landing.cast.cat') })));
    expect(html).toContain('data-undo="true"');
    expect(html.match(/<button[^>]*data-vote="[^"]+"[^>]*disabled=""/g)).toHaveLength(3);
    expect(html.match(/data-tone="faded"/g)).toHaveLength(2);
    expect(html).toContain('data-id="pizza" data-tone="hot"');
    // hearts after lock change nothing
    expect(run(s, { type: 'vote', placeId: 'dookki' })).toBe(s);
  });

  it('start over returns to the opening tie and clears the viewer hearts', () => {
    const s = run(
      initialHero(),
      { type: 'vote', placeId: 'dookki' },
      { type: 'lock', placeId: 'dookki' },
      { type: 'undo' },
    );
    expect(s.room.locked).toBeNull();
    expect(s.room.mine).toEqual({});
    expect(s.room.votes).toEqual({ pizza: 3, haidilao: 3, dookki: 3 });
    const html = panel(s);
    expect(html).toContain(`data-lock="pizza"`);
    expect(html).not.toContain('disabled=""');
  });

  it('Why? opens in place with one bar per tied place, best bar marked', () => {
    const s = run(initialHero(), { type: 'toggleWhy' });
    const html = panel(s);
    expect(html).toContain('aria-expanded="true"');
    expect(html).toContain('id="hero-why" class="hero-why" data-open="true"');
    expect(html.match(/class="hero-mini"/g)).toHaveLength(3);
    expect(html.match(/data-best="true"/g)).toHaveLength(1);
    expect(html).toContain(esc(i18n.t('landing.hero.minutes', { min: 60 })));
    expect(html).toContain(short('dookki'));
  });
});

describe('T-125: presence (the fourth friend joins once)', () => {
  it('3 present at start; join adds bunny once with a toast; repeated join is a no-op', () => {
    const s0 = initialHero();
    expect(presentCast(s0)).toEqual(['cat', 'bear', 'fox']);
    expect(PRESENT_AT_START).toBe(3);
    const s1 = heroReducer(s0, { type: 'join' });
    expect(s1.joined).toBe(true);
    expect(s1.toast).toBe(true);
    expect(presentCast(s1)).toEqual(['cat', 'bear', 'fox', JOINER]);
    expect(JOINER).toBe('bunny');
    const s2 = heroReducer(s1, { type: 'toastDone' });
    expect(s2.toast).toBe(false);
    const s3 = heroReducer(s2, { type: 'join' });
    expect(s3).toBe(s2);
    expect(presentCast(s3).filter((id) => id === 'bunny')).toHaveLength(1);
  });

  it('room actions keep presence; presence actions keep the room', () => {
    const s = run(initialHero(), { type: 'join' }, { type: 'vote', placeId: 'pizza' }, { type: 'toastDone' });
    expect(s.joined).toBe(true);
    expect(s.room.votes.pizza).toBe(4);
  });
});

describe('T-125: four friends converge (riders)', () => {
  const fakeEls = () => {
    const calls: [Keyframe[], KeyframeAnimationOptions][] = [];
    const els: Animatable[] = [0, 1, 2, 3].map(() => ({
      animate: vi.fn((k: Keyframe[], o: KeyframeAnimationOptions) => {
        calls.push([k, o]);
        return {};
      }),
    }));
    return { els, calls };
  };

  it('static tier never calls animate (riders stand at their stops)', () => {
    const { els } = fakeEls();
    expect(runArrival(els, [100, 200, 300, 400], 1440, 'static')).toBe(0);
    for (const el of els) expect(el.animate).not.toHaveBeenCalled();
  });

  it('full tier: one animation per rider, 1500-1860 ms, stagger 90 ms, alternate sides, fill backwards', () => {
    const { els, calls } = fakeEls();
    const slots = [500, 620, 740, 860];
    expect(runArrival(els, slots, 1440, 'full')).toBe(4);
    expect(calls.map(([, o]) => o.duration)).toEqual([1500, 1620, 1740, 1860]);
    expect(calls.map(([, o]) => o.delay)).toEqual([300, 390, 480, 570]);
    for (const [k, o] of calls) {
      expect(o.easing).toBe(ARRIVAL.easing);
      expect(o.fill).toBe('backwards');
      expect(k[1].transform).toBe('translateX(0)');
    }
    // even riders come from beyond the left edge, odd ones from beyond the right
    expect(calls[0][0][0].transform).toBe(`translateX(${-(500 + ARRIVAL.offscreenPx)}px)`);
    expect(calls[1][0][0].transform).toBe(`translateX(${1440 - 620 + ARRIVAL.offscreenPx}px)`);
    expect(arrivalEndMs()).toBe(2430);
    expect(ARRIVAL.tagsAtMs).toBeLessThanOrEqual(arrivalEndMs());
  });

  it('stops under the app window on wide screens, centered on narrow ones', () => {
    const wide = riderSlots({ width: 1440, anchorCenterX: 1000, viewportWidth: 1440 });
    expect(wide).toEqual([1000 - 186 - RIDER_W / 2, 1000 - 62 - RIDER_W / 2, 1000 + 62 - RIDER_W / 2, 1000 + 186 - RIDER_W / 2]);
    const narrow = riderSlots({ width: 390, anchorCenterX: 300, viewportWidth: 390 });
    const centers = narrow.map((l) => l + RIDER_W / 2);
    expect((centers[1] + centers[2]) / 2).toBeCloseTo(195, 0);
    // all 4 riders still fit a 360px screen
    const tiny = riderSlots({ width: 360, anchorCenterX: null, viewportWidth: 360 });
    expect(tiny[0]).toBeGreaterThanOrEqual(-RIDER_W / 2);
    expect(tiny[3] + RIDER_W).toBeLessThanOrEqual(360 + RIDER_W / 2);
  });
});

describe('Saigon street + day/night sky', () => {
  it('is deterministic from the fixed seed', () => {
    expect(buildStreet()).toEqual(buildStreet());
    expect(buildStreet(7).day).not.toEqual(buildStreet(8).day);
  });

  it('tube houses cover the whole street, most carry a Vietnamese shop sign that fits the facade', () => {
    const { houses } = buildStreet();
    expect(houses[0].x).toBeLessThanOrEqual(0);
    const last = houses[houses.length - 1];
    // seamless horizontal tile: the last house closes the strip at the right edge (1.5px gap like every house)
    expect(last.x + last.w).toBe(STREET_W - 1.5);
    for (const h of houses) {
      expect(h.floors).toBeGreaterThanOrEqual(3);
      expect(h.floors).toBeLessThanOrEqual(5);
      if (h.sign) expect(h.sign[0].length * 5 + 8).toBeLessThanOrEqual(h.w - 4);
    }
    const signed = houses.filter((h) => h.sign);
    expect(signed.length).toBeGreaterThan(houses.length * 0.6);
    expect(new Set(signed.map((h) => h.sign![0])).size).toBeGreaterThanOrEqual(10);
    for (const h of signed) expect(SHOPS).toContain(h.sign);
  });

  it('every layer has content; Christmas banner sits on its own layer', () => {
    const s = buildStreet();
    for (const k of ['day', 'night', 'win', 'glow', 'xmas'] as const) expect(s[k].length).toBeGreaterThan(100);
    expect(s.lights[0].length).toBeGreaterThan(100);
    expect(s.lights[1].length).toBeGreaterThan(100);
    expect(s.xmas).toContain(XMAS_BANNER);
    expect(s.day).not.toContain(XMAS_BANNER);
  });

  it('city tile + landmark cluster: deterministic, night adds lit windows, Christmas lights sit on their own layer', () => {
    expect(cityTile(true)).toEqual(cityTile(true));
    expect(cityTile(true).length).toBeGreaterThan(cityTile(false).length);
    // towers crossing the right edge are drawn again at the left edge so the strip repeats seamlessly
    expect(cityTile(false)).toMatch(new RegExp(`<rect x="-\\d`));
    expect(SKY_TILE_W).toBe(STREET_W);
    expect(landmarkCluster(false)).not.toEqual(landmarkCluster(true));
    expect(clusterXmas().length).toBeGreaterThan(100);
    for (const [x, y] of clusterAviationLights()) {
      expect(x).toBeGreaterThan(0);
      expect(x).toBeLessThan(600);
      expect(y).toBeGreaterThanOrEqual(0);
    }
  });

  it('perf rule: the hero never animates a CSS custom property and every raster layer it uses is on disk', () => {
    // Firefox runs custom-property animations on the main thread (moon jumped at 4-6 fps); big SVG layers are
    // rasterized on the CPU, so the static scene ships as pre-rendered WebP (scripts/hero-art.mjs)
    const css = fs.readFileSync(path.resolve(__dirname, '../hero.css'), 'utf8');
    expect(css).not.toMatch(/var\(--day\)|transition:\s*--/);
    const urls = [...css.matchAll(/url\('\.\/(art\/[^']+)'\)/g)].map((m) => m[1]);
    expect(urls.length).toBeGreaterThanOrEqual(20);
    for (const u of urls) expect(fs.existsSync(path.resolve(__dirname, '..', u)), u).toBe(true);
  });

  it('Christmas season: Dec 1 through Jan 1, overridable with ?xmas=on|off', () => {
    expect(isXmasSeason(new Date(2026, 11, 1))).toBe(true);
    expect(isXmasSeason(new Date(2026, 11, 31))).toBe(true);
    expect(isXmasSeason(new Date(2027, 0, 1))).toBe(true);
    expect(isXmasSeason(new Date(2027, 0, 2))).toBe(false);
    expect(isXmasSeason(new Date(2026, 10, 30))).toBe(false);
    expect(isXmasSeason(new Date(2026, 6, 1), '?xmas=on')).toBe(true);
    expect(isXmasSeason(new Date(2026, 11, 24), '?xmas=off')).toBe(false);
  });

  it('sun and moon travel left to right on an arc and set behind the roofs; dawn glows only mid-transition', () => {
    expect(skyEase(0)).toBeCloseTo(0, 3);
    expect(skyEase(1)).toBeCloseTo(1, 3);
    expect(skyEase(0.44)).toBeGreaterThan(0.45);
    expect(skyEase(0.44)).toBeLessThan(0.55);
    const geo = { hx: 150, hy: 470 };
    const xy = (k: Keyframe) => String(k.transform).match(/-?[\d.]+/g)!.map(Number);
    const toDay = skyKeyframes('day', geo, false);
    const last = (a: Keyframe[]) => a[a.length - 1];
    expect(toDay.moon[0]).toMatchObject({ opacity: 1, offset: 0 });
    expect(xy(last(toDay.moon))[0]).toBeGreaterThan(0); // the moon sets to the right
    expect(xy(last(toDay.moon))[1]).toBeGreaterThan(400); // below the roofs
    expect(last(toDay.moon).opacity).toBe(0);
    expect(xy(toDay.sun[0])[0]).toBeLessThan(0); // the sun rises from the left
    expect(last(toDay.sun)).toMatchObject({ opacity: 1, offset: 1 });
    const toNight = skyKeyframes('night', geo, false);
    expect(xy(toNight.moon[0])[0]).toBeLessThan(0); // the moon rises from the left
    expect(xy(last(toNight.sun))[0]).toBeGreaterThan(0);
    const dawn = toDay.skyDawn.map((k) => Number(k.opacity));
    expect(dawn[0]).toBeCloseTo(0, 5);
    expect(dawn[dawn.length - 1]).toBeCloseTo(0, 5);
    expect(Math.max(...dawn)).toBeGreaterThan(0.9);
    // reduced motion: fade only, no travel
    expect(skyKeyframes('day', geo, true).moon.every((k) => k.transform === 'none')).toBe(true);
  });

  it('a flip before the transition ends reverses the running animations instead of jumping', () => {
    const made: { reverse: ReturnType<typeof vi.fn>; cancel: ReturnType<typeof vi.fn>; playState: string }[] = [];
    const el = () =>
      ({
        animate: vi.fn(() => {
          const a = { reverse: vi.fn(), cancel: vi.fn(), playState: 'running' };
          made.push(a);
          return a;
        }),
      }) as unknown as HTMLElement;
    const els = { moon: el(), sun: el(), sunLow: el(), skyDawn: el(), streetDawn: el() };
    const m = createSkyMotion(els);
    m.go('day', 2000, false);
    expect(made).toHaveLength(5);
    m.go('night', 2000, false);
    expect(made).toHaveLength(5);
    for (const a of made) expect(a.reverse).toHaveBeenCalledTimes(1);
    // once finished, a new flip starts fresh animations
    for (const a of made) a.playState = 'finished';
    m.go('day', 2000, false);
    expect(made).toHaveLength(10);
    m.destroy();
  });

  it('slow machines step down by measured frame rate (never up)', () => {
    expect(tierForFps(58, 'transition')).toBeNull();
    expect(tierForFps(18, 'transition')).toBe('lite');
    expect(tierForFps(6, 'transition')).toBe('static');
    expect(tierForFps(45, 'idle')).toBeNull();
    expect(tierForFps(20, 'idle')).toBe('lite');
  });
});

describe('T-125: hero markup', () => {
  it('hero section: h1 with emphasized main title and smaller subtitle, CTA slot, sample room group, decorative street with 4 riders', () => {
    const html = renderToStaticMarkup(
      <Hero tier="full" cta={() => <div data-cta="create" />} resumeCode={null} onResume={noop} />,
    );
    expect(html).toContain('<section id="hero" aria-labelledby="hero-title"');
    expect(html).toContain(esc(i18n.t('landing.hero.titleA')));
    expect(html).toContain(esc(i18n.t('landing.hero.titleB')));
    expect(html).toContain('hero-title-main');
    expect(html).toContain('hero-title-sub');
    expect(html).toContain(`role="group" aria-label="${esc(i18n.t('landing.hero.roomLabel'))}"`);
    expect(html).toContain(`aria-label="${esc(i18n.t('landing.room.online', { n: 3 }))}"`);
    expect(html).toContain('<div class="hero-street" aria-hidden="true">');
    // day/night sky behind the copy, decorative
    expect(html).toContain('<div class="hero-sky" aria-hidden="true"');
    expect(html).toContain('hero-moon');
    expect(html).toContain('hero-sun');
    expect(html.match(/class="hero-rider"/g)).toHaveLength(4);
    for (const id of ['cat', 'bear', 'fox', 'bunny'] as const) {
      expect(html).toContain(`<span class="hero-rider-tag">${esc(i18n.t(`landing.cast.${id}`))}</span>`);
    }
    // the street and skyline are pre-rendered images, not inline SVG
    expect(html).toContain('hero-st hero-st-day');
    expect(html).toContain('hero-sl hero-sl-night');
    // Christmas decorations are hidden outside the season
    expect(html).not.toContain('data-xmas');
    // the mini map is decorative for screen readers; the panel is the interactive part
    expect(html).toContain('class="hero-map" aria-hidden="true"');
    // never shows the real demo room code (T-124: only a saved code is shown)
    expect(html).not.toContain('NN64S8');
  });

  it('static tier: name tags shown at once', () => {
    const html = renderToStaticMarkup(
      <Hero tier="static" cta={() => null} resumeCode={null} onResume={noop} />,
    );
    expect(html).toContain('data-arrived="true"');
  });

  it('Christmas season marks the hero so snow, hats and street decorations show', () => {
    const html = renderToStaticMarkup(
      <Hero tier="full" cta={() => null} resumeCode={null} onResume={noop} xmas />,
    );
    expect(html).toContain('data-xmas="true"');
    expect(html).toContain('hero-snow hero-xmas-only');
    expect(html.match(/class="hero-xmas-only"/g)?.length).toBeGreaterThanOrEqual(4);
  });

  it('landing root carries the sky for the page-wide day/night colors', () => {
    const html = renderToStaticMarkup(<LandingPage onCreate={noop} onJoin={noop} resumeCode={null} onResume={noop} />);
    expect(html).toMatch(/class="landing [^"]*" data-tier="[a-z]+" data-sky="(day|night)" data-ink="(day|night)"/);
    expect(html).toContain('<div class="hero-sky" aria-hidden="true">');
    // no transition on the first frame: the page opens on the right sky
    expect(html).not.toContain('data-sky-anim');
  });

  it('EN copy inside the sample room', async () => {
    await i18n.changeLanguage('en');
    const html = renderToStaticMarkup(<LandingPage onCreate={noop} onJoin={noop} resumeCode={null} onResume={noop} />);
    expect(html).toContain('Sample room');
    expect(html).toContain(esc(i18n.t('landing.room.tieTitle', { n: 3, votes: 3 })));
    expect(html).toContain('farthest person saves 14');
    expect(html).toContain('Lock in ' + esc(short('pizza')));
  });

  it('the app window forces the light palette even when the app theme is dark', () => {
    const css = fs.readFileSync(path.resolve(__dirname, '../hero.css'), 'utf8');
    const block = css.slice(css.indexOf('.hero-app {'), css.indexOf('}', css.indexOf('.hero-app {')));
    expect(block).toContain('color-scheme: light');
    expect(block).toContain('--color-bg: 241 245 249;');
    expect(block).toContain('--color-ink: 15 23 42;');
    expect(block).toContain('--color-accent-text: 15 118 110;');
    // heart and lock buttons have 44px touch targets
    expect(css).toMatch(/\.hero-heart \{[^}]*min-width: 44px;[^}]*min-height: 44px;/);
    expect(css).toMatch(/\.hero-chot \{[^}]*min-height: 44px;/);
  });
});
