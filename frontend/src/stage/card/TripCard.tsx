// Thẻ "vé đi chơi" xuất PNG (docs/EXPORT-CARD.md): vé máy bay giấy có vân, dấu mực, cuống vé xé được.
// Hai khung: chat 4:5 (540×675) và story 9:16 (540×960); hai bảng màu ĐỘC LẬP với giao diện app
// ("Sài Gòn nắng" / "Sài Gòn đêm", đổi ngay trong modal). Mọi con số trên vé là dữ liệu thật — chữ chơi chữ chỉ ở nhãn.
import React, { useMemo } from 'react';
import { useTranslation } from 'react-i18next';
import type { Member, Place, Room, ScheduleItem } from '../../types';
import { formatDistance, formatTime } from '../../i18n/format';
import type { Language } from '../../i18n/useLanguage';
import { Moped, NotePencil } from '../../components/ui/Icon';
import { Wordmark } from '../../components/shell/Wordmark';
import { characterDataUri, resolveAvatarSeed } from '../../components/ui/characterAvatarUtils';
import { limitList, shortAddress, sortPlanItems } from './planText';
import type { PlanLeg } from './planText';
import { routeSketch } from './routeSketch';
import type { QrPath } from './qr';
import { TicketStamp } from './TicketStamp';
import {
  MAX_STOPS,
  bigTime,
  isFinalStatus,
  orderPassengers,
  seatLabel,
  stampDate,
  stopDensity,
  ticketDate,
  ticketPuns,
  type CardFormat,
} from './ticketCopy';
import { CARD_SIZE, PERF_Y, STORY_TITLE_EXTRA, mapSpec, maxStopsFor, titleStyle } from './ticketLayout';
import streetDay from '../../landing/hero/art/street-day@2x.webp';
import streetNight from '../../landing/hero/art/street-night@2x.webp';
import clusterDay from '../../landing/hero/art/cluster-day@2x.webp';
import clusterNight from '../../landing/hero/art/cluster-night@2x.webp';
import grainTex from './art/grain.webp';
import fibersTex from './art/fibers.webp';
import mottleTex from './art/mottle.webp';
import './ticket.css';

export type CardPalette = 'light' | 'dark';
export type { CardFormat };

/** Hành khách tối đa có ô riêng; dư thì ô cuối thành "+N". */
export const MAX_CARD_AVATARS = 6;
/** Giữ tên cũ cho nơi gọi/test: số điểm tối đa của khung chat. */
export const MAX_CARD_STOPS = MAX_STOPS.post;

export interface TripCardProps {
  room: Pick<Room, 'title' | 'event_date' | 'start_minute' | 'end_minute' | 'code'> & Partial<Pick<Room, 'status' | 'city'>>;
  items: readonly ScheduleItem[];
  places: readonly Pick<Place, 'id' | 'category' | 'latitude' | 'longitude'>[];
  members: readonly (Pick<Member, 'id' | 'nickname' | 'avatar_url'> & Partial<Pick<Member, 'role' | 'joined_at' | 'is_active'>>)[];
  palette: CardPalette;
  lang: Language;
  /** Khung ảnh: chat 4:5 (mặc định) hoặc story 9:16. */
  format?: CardFormat;
  /** Mã QR tới link phòng (modal tính bằng `qrPath`); thiếu thì bỏ QR. */
  qr?: QrPath | null;
  /** Ảnh bản đồ nền (data URL) đã vẽ tuyến + ghim, đúng khung `mapSpec(format, …)`. */
  mapImage?: string | null;
  legs?: readonly PlanLeg[];
}

// Hoa văn chống giả kiểu vé thật: các sóng sin lệch pha đan nhau, rất mờ, nằm sau dải giờ lớn
function guillochePaths(width: number, height: number): string[] {
  const out: string[] = [];
  for (let k = 0; k < 9; k += 1) {
    let d = '';
    for (let x = 0; x <= width; x += 4) {
      const y = height / 2 + Math.sin(x / 38 + k * 0.7) * (height * 0.32) * Math.cos(x / 170 + k * 0.35) + (k - 4) * 2.2;
      d += `${x ? 'L' : 'M'}${x} ${y.toFixed(1)}`;
    }
    out.push(d);
  }
  return out;
}
const GUIL_W = 520;
const GUIL_POST = guillochePaths(GUIL_W, 96);
const GUIL_STORY = guillochePaths(GUIL_W, 92);

const CITY_KEY = { HCM: 'export.ticket.city.HCM', HN: 'export.ticket.city.HN' } as const;

export const TripCard = React.forwardRef<HTMLDivElement, TripCardProps>(function TripCard(
  { room, items, places, members, palette, lang, format = 'post', qr = null, mapImage = null, legs = [] },
  ref,
) {
  const { t } = useTranslation();
  const story = format === 'story';
  const night = palette === 'dark';
  const sorted = useMemo(() => sortPlanItems(items), [items]);
  const placeOf = useMemo(() => new Map(places.map((p) => [p.id, p])), [places]);
  const ts = titleStyle(room.title, format);
  const { shown, extra } = limitList(sorted, maxStopsFor(format, room.title));
  // Story tiêu đề 2 dòng mất chỗ → danh sách gọn thêm một bậc
  const density = stopDensity(shown.length + (story && ts.lines === 2 ? 1 : 0));

  const first = sorted[0];
  const last = sorted[sorted.length - 1];
  const multi = sorted.length > 1;
  const { width, height } = CARD_SIZE[format];
  const spec = mapSpec(format, multi);

  // Chặng giữa hai mục liền nhau trong toàn bộ lịch (tổng phút đi xe là số thật, không bịa)
  const legAfter = new Map(legs.map((l) => [l.fromId, l]));
  const nextOf = new Map(sorted.slice(0, -1).map((it, i) => [it.id, sorted[i + 1].id]));
  const travelMinutes = legs
    .filter((l) => nextOf.get(l.fromId) === l.toId)
    .reduce((sum, l) => sum + Math.max(1, Math.round(l.minutes)), 0);

  const passengers = orderPassengers(members);
  const host = passengers.find((m) => m.role === 'HOST');
  const firstCategory = first ? placeOf.get(first.place_id)?.category ?? null : null;
  const puns = ticketPuns({ code: room.code, hostName: host?.nickname, firstCategory }, t);
  const done = isFinalStatus(room.status);
  const city = t(room.city === 'HN' ? CITY_KEY.HN : CITY_KEY.HCM);
  const perf = PERF_Y[format] + (story && ts.lines === 2 ? STORY_TITLE_EXTRA : 0);

  const startT = bigTime(first?.start_minute ?? room.start_minute ?? 1020, lang);
  const endT = bigTime(last?.end_minute ?? room.end_minute ?? 1380, lang);
  const caption = !multi
    ? t('export.ticket.oneStop')
    : travelMinutes > 0
      ? t('export.ticket.stopsTravel', { count: sorted.length, minutes: travelMinutes })
      : t('export.ticket.stops', { count: sorted.length });

  // Phác thảo SVG dự phòng khi chưa dựng được ảnh bản đồ (thiếu WebGL/mạng)
  const sketch = multi
    ? routeSketch(
        shown.map((i) => {
          const p = placeOf.get(i.place_id);
          return { lat: p?.latitude, lng: p?.longitude };
        }),
        spec.width,
        spec.height,
        18,
      )
    : null;

  const paxShown = passengers.length > MAX_CARD_AVATARS ? passengers.slice(0, MAX_CARD_AVATARS - 1) : passengers;
  const paxExtra = passengers.length - paxShown.length;

  const stops = (
    <ol className={`tk-stops tk-${density}`} data-testid="trip-card-stops">
      {shown.map((item, i) => {
        const next = shown[i + 1];
        const leg = legAfter.get(item.id);
        const addr = shortAddress(item.place_address);
        return (
          <React.Fragment key={item.id}>
            <li className="tk-stop">
              {next && <span className="tk-join" aria-hidden="true" />}
              <span className="tk-n">{i + 1}</span>
              <div style={{ minWidth: 0 }}>
                <div className="tk-tm">
                  {formatTime(item.start_minute, lang)} – {formatTime(item.end_minute, lang)}
                </div>
                <div className="tk-nm">{item.place_name}</div>
                {addr && <div className="tk-ad">{addr}</div>}
                {item.note && (
                  <div className="tk-nt">
                    <NotePencil weight="fill" aria-hidden="true" />
                    <span>{item.note}</span>
                  </div>
                )}
              </div>
            </li>
            {next && leg && leg.toId === next.id && (
              <li className="tk-leg" data-testid="trip-card-leg">
                <span className="tk-rail" aria-hidden="true" />
                <span className="tk-lg">
                  <Moped weight="fill" aria-hidden="true" />
                  {t('export.card.leg', { minutes: Math.max(1, Math.round(leg.minutes)) })}
                  {leg.km != null && leg.km > 0 ? ` · ${formatDistance(leg.km, lang)}` : ''}
                  {leg.estimated ? ` ${t('export.text.estimated')}` : ''}
                </span>
              </li>
            )}
          </React.Fragment>
        );
      })}
    </ol>
  );
  const more = extra > 0 && (
    <p className="tk-more" data-testid="trip-card-more">
      {t('export.card.more', { count: extra })}
    </p>
  );

  const map = mapImage ? (
    <div className="tk-map" data-testid="trip-card-map" style={{ width: story ? undefined : spec.width, height: spec.height }}>
      <img src={mapImage} alt={t('export.card.routeLabel')} />
    </div>
  ) : sketch ? (
    <div className="tk-map" style={{ height: spec.height }}>
      <svg
        className="tk-sketch"
        data-testid="trip-card-sketch"
        viewBox={`0 0 ${sketch.width} ${sketch.height}`}
        preserveAspectRatio="xMidYMid meet"
        role="img"
        aria-label={t('export.card.routeLabel')}
      >
        <polyline points={sketch.points} fill="none" stroke="var(--tk-accent)" strokeWidth={2.6} strokeLinecap="round" strokeLinejoin="round" strokeDasharray="2 6" />
        {sketch.nodes.map((n) => (
          <g key={n.index}>
            <circle cx={n.x} cy={n.y} r={10} fill="var(--tk-accent)" stroke="var(--tk-paper)" strokeWidth={2} />
            <text x={n.x} y={n.y + 4} textAnchor="middle" fontSize={11} fontWeight={800} fill="var(--tk-on-accent)">
              {n.index + 1}
            </text>
          </g>
        ))}
      </svg>
    </div>
  ) : null;

  const pax = (
    <div className="tk-pax" data-testid="trip-card-passengers">
      {paxShown.map((m, i) => (
        <div className="tk-px" key={m.id}>
          <span className="tk-avw">
            <img src={characterDataUri(resolveAvatarSeed(m.avatar_url, m.id))} alt="" width={28} height={28} />
            {m.role === 'HOST' && <i className="tk-crown">★</i>}
          </span>
          <div style={{ minWidth: 0 }}>
            <div className="tk-pn">{m.nickname}</div>
            <span className="tk-seat">{t('export.ticket.seat', { seat: seatLabel(i) })}</span>
          </div>
        </div>
      ))}
      {paxExtra > 0 && <div className="tk-pmore">+{paxExtra}</div>}
    </div>
  );
  const paxLabel = (
    <div className="tk-lab">
      <span>{t('export.ticket.passengers', { count: passengers.length })}</span>
    </div>
  );
  const qrSvg = qr && (
    <div className="tk-qr" data-testid="trip-card-qr">
      <svg viewBox={`0 0 ${qr.size} ${qr.size}`} shapeRendering="crispEdges" aria-hidden="true">
        <path d={qr.d} fill="currentColor" />
      </svg>
    </div>
  );
  const qrText = (
    <div className="tk-qrtx">
      <b>{t('export.ticket.scan')}</b>
      {t('export.ticket.code', { code: room.code })}
    </div>
  );

  return (
    <div
      ref={ref}
      data-testid="trip-card"
      data-palette={palette}
      data-format={format}
      lang={lang}
      className={`tk tk-${story ? 'story' : 'post'} tk-${night ? 'night' : 'day'}`}
      style={{ width, height }}
    >
      <div className="tk-bg">
        {story && (
          <>
            <div className="tk-city" style={{ backgroundImage: `url(${night ? clusterNight : clusterDay})` }} />
            <div className="tk-street" style={{ backgroundImage: `url(${night ? streetNight : streetDay})` }} />
          </>
        )}
      </div>

      <div className="tk-wrap">
        <div className="tk-shadow" />
        <div className="tk-ticket" style={{ ['--tk-perf' as string]: `${perf}px` } as React.CSSProperties}>
          <div className="tk-stubbg" />
          <div
            className="tk-tex tk-tex-under"
            style={{ background: `url(${fibersTex}) 0 0 / 300px 300px, url(${mottleTex}) center / cover` }}
          />
          <div className="tk-fold" />
          <svg
            className="tk-guil"
            style={{ top: story ? 120 : ts.band ? 150 : 96, height: story ? 92 : 96 }}
            viewBox={`0 0 ${GUIL_W} ${story ? 92 : 96}`}
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <g fill="none" stroke="currentColor" strokeWidth={0.7}>
              {(story ? GUIL_STORY : GUIL_POST).map((d, i) => (
                <path key={i} d={d} />
              ))}
            </g>
          </svg>

          {!story && ts.band && (
            <div className="tk-band" style={{ backgroundImage: `url(${night ? streetNight : streetDay})` }}>
              <div className="tk-band-fade" />
            </div>
          )}

          <div className="tk-pass" style={!story && !ts.band ? { paddingTop: 20 } : undefined}>
            <div className="tk-head">
              <Wordmark size={17} inkColor="var(--tk-ink)" />
              <div className="tk-kind">
                <b>{t('export.ticket.kind')}</b>
                <span>{t('export.ticket.flight', { code: room.code })}</span>
              </div>
            </div>
            <h3
              className="tk-title"
              data-testid="trip-card-title"
              style={{ fontSize: ts.size, WebkitLineClamp: ts.lines }}
            >
              {room.title}
            </h3>
            <div className="tk-route">
              <div className="tk-end">
                <div className="tk-t">
                  {startT.main}
                  {startT.suffix && <small>{startT.suffix}</small>}
                </div>
                <div className="tk-p">{first?.place_name}</div>
              </div>
              <div className="tk-mid">
                <span className="tk-dots-x" />
                <span className="tk-dot-a" />
                <span className="tk-dot-b" />
                <Moped weight="fill" aria-hidden="true" />
                <span className="tk-cap">{caption}</span>
              </div>
              <div className="tk-end tk-r">
                <div className="tk-t">
                  {endT.main}
                  {endT.suffix && <small>{endT.suffix}</small>}
                </div>
                <div className="tk-p">{multi ? last?.place_name : t('export.ticket.homeTime')}</div>
              </div>
            </div>
            <div className="tk-grid">
              <div>
                <div className="tk-l">{t('export.ticket.date')}</div>
                <div className="tk-v">{ticketDate(room.event_date, lang) || '—'}</div>
              </div>
              <div>
                <div className="tk-l">{t('export.ticket.gate')}</div>
                <div className="tk-v">{puns.gate}</div>
              </div>
              <div>
                <div className="tk-l">{t('export.ticket.class')}</div>
                <div className="tk-v">{puns.cls}</div>
              </div>
              <div>
                <div className="tk-l">{t('export.ticket.baggage')}</div>
                <div className="tk-v">{puns.bag}</div>
              </div>
            </div>
          </div>

          {story ? (
            <div className="tk-stub">
              <div className="tk-lab">
                <span>{t('export.ticket.mapLabel')}</span>
              </div>
              <div className="tk-maprow" style={{ height: spec.height }}>
                <div className="tk-qrcol">
                  {qrSvg}
                  {qr && qrText}
                </div>
                {map ?? <div />}
              </div>
              <div className="tk-lab">
                <span>{t('export.ticket.itinerary')}</span>
              </div>
              {stops}
              {more}
              <div className="tk-bottom">
                {paxLabel}
                {pax}
              </div>
            </div>
          ) : (
            <div className="tk-stub">
              <div style={{ minWidth: 0 }}>
                <div className="tk-lab">
                  <span>{t('export.ticket.itinerary')}</span>
                </div>
                {stops}
                {more}
                {!multi && map && <div style={{ marginTop: 14 }}>{map}</div>}
              </div>
              <div className={`tk-side${multi ? '' : ' tk-nomap'}`}>
                {multi && map}
                <div>
                  {paxLabel}
                  {pax}
                </div>
                {qr && (
                  <div className="tk-qrrow">
                    {qrSvg}
                    {qrText}
                  </div>
                )}
              </div>
            </div>
          )}

          <div className={`tk-stamp${done ? '' : ' tk-draft'}`}>
            <TicketStamp
              done={done}
              word={t(done ? 'export.ticket.stamp.done' : 'export.ticket.stamp.draft')}
              top={t('export.ticket.stamp.top', { city })}
              bottom={done ? t('export.ticket.flight', { code: room.code }) : t('export.ticket.stamp.notFinal')}
              sub={done ? stampDate(room.event_date) : `TRP ${room.code}`}
              seed={room.code}
            />
          </div>

          <div className="tk-tex tk-tex-over" style={{ backgroundImage: `url(${grainTex})` }} />
          <div className="tk-tex tk-sheen" />
        </div>
      </div>
    </div>
  );
});
