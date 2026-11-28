// T-119: ảnh nguồn mở của đúng quán (tầng 2, Commons) — tra theo external_id, thứ tự tầng (tuyển chọn > nguồn mở >
// thương hiệu > bản đồ), ghi công trong PhotoGallery, ảnh tuyển chọn lấy từ Commons cũng có ghi công, manifest khớp file.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import '../i18n';
import i18n from 'i18next';
import type { BrandData } from '../brands/brands';
import { PhotoGallery } from '../components/places/PhotoGallery';
import { curatedPhotos, loadCurated, openPhotos, type CuratedData } from '../room/curated';
import { itemFromPoi } from '../room/discovery';
import { placeThumb } from '../room/placeView';
import type { Poi } from '../types';

const OPEN_ENTRY = {
  file: 'abc123.webp',
  thumb: 'abc123.thumb.webp',
  author: 'Ai Đó',
  license: 'CC BY-SA 4.0',
  license_url: 'https://creativecommons.org/licenses/by-sa/4.0',
  source_url: 'https://commons.wikimedia.org/wiki/File:Tao_Dan_Park.jpg',
  via: 'osm',
};

const DATA: CuratedData = { places: [], files: new Set(), open: { 'osm:way/7': [OPEN_ENTRY] } };

const BRANDS: BrandData = {
  brands: {
    kfc: {
      file: 'kfc.webp',
      thumb: 'kfc.thumb.webp',
      name: 'KFC',
      qid: 'Q524757',
      author: 'X',
      license: 'CC BY 4.0',
      source_url: 'https://commons.wikimedia.org/wiki/File:KFC.jpg',
    },
  },
};

beforeEach(() => {
  void i18n.changeLanguage('vi');
});

describe('openPhotos', () => {
  it('tra theo external_id → đường dẫn public/place-photos + ghi công (href = trang Commons)', () => {
    expect(openPhotos('osm:way/7', DATA)).toEqual([
      {
        src: '/place-photos/abc123.webp',
        thumb: '/place-photos/abc123.thumb.webp',
        credit: { author: 'Ai Đó', license: 'CC BY-SA 4.0', href: OPEN_ENTRY.source_url },
      },
    ]);
  });

  it('thiếu id / chưa nạp / dữ liệu cũ không có `open` / khoá lạ của Object → []', () => {
    expect(openPhotos(null, DATA)).toEqual([]);
    expect(openPhotos('osm:way/7', null)).toEqual([]);
    expect(openPhotos('osm:way/7', { places: [], files: new Set() })).toEqual([]);
    for (const key of ['__proto__', 'constructor', 'toString']) expect(openPhotos(key, DATA)).toEqual([]);
  });

  it('thiếu source_url → href lùi về URL license', () => {
    const d: CuratedData = { ...DATA, open: { a: [{ ...OPEN_ENTRY, source_url: null }] } };
    expect(openPhotos('a', d)[0].credit.href).toBe(OPEN_ENTRY.license_url);
  });
});

describe('placeThumb: tầng 2 nằm giữa tuyển chọn và thương hiệu', () => {
  const base = {
    category: 'SIGHTSEEING' as const,
    name: 'Công viên Tao Đàn',
    external_id: 'osm:way/7',
    latitude: 10.77,
    longitude: 106.69,
  };

  it('có ảnh nguồn mở → src thumb, open = true, không vẽ bản đồ', () => {
    const t = placeThumb(base, DATA, null);
    expect(t.src).toBe('/place-photos/abc123.thumb.webp');
    expect(t.open).toBe(true);
    expect(t.map).toBeNull();
  });

  it('nguồn mở thắng ảnh thương hiệu; không có thì xuống thương hiệu rồi bản đồ', () => {
    const branded = { ...base, brand_key: 'kfc' };
    expect(placeThumb(branded, DATA, BRANDS).src).toBe('/place-photos/abc123.thumb.webp');
    expect(placeThumb(branded, DATA, BRANDS).brand).toBeUndefined();
    const other = { ...branded, external_id: 'osm:node/1' };
    expect(placeThumb(other, DATA, BRANDS).src).toBe('/brands/kfc.thumb.webp');
    const none = placeThumb({ ...base, external_id: 'osm:node/1' }, DATA, null);
    expect(none.src).toBeNull();
    expect(none.open).toBeUndefined();
    expect(none.map).not.toBeNull();
  });

  it('ảnh tuyển chọn thắng ảnh nguồn mở', () => {
    const d: CuratedData = {
      ...DATA,
      places: [
        { id: 'tao-dan', name: 'Công viên Tao Đàn', external_id: 'osm:way/7', lat: 10.77, lng: 106.69, category: 'SIGHTSEEING', photos: [{ file: 'tao-dan-1.webp', kind: 'cover', source: 'user' }] },
      ] as unknown as CuratedData['places'],
      files: new Set(['tao-dan-1.webp']),
    };
    const t = placeThumb(base, d, null);
    expect(t.src).toBe('/curated/tao-dan-1.thumb.webp');
    expect(t.open).toBeUndefined();
  });

  it('itemFromPoi (thẻ gợi ý) cũng lấy ảnh nguồn mở trước ảnh thương hiệu', () => {
    const poi: Poi = { external_id: 'osm:way/7', name: 'Công viên Tao Đàn', category: 'SIGHTSEEING', lat: 10.77, lng: 106.69, brand_key: 'kfc' };
    expect(itemFromPoi(poi, { lat: 10.77, lng: 106.7 }, DATA, BRANDS).thumb).toBe('/place-photos/abc123.thumb.webp');
  });
});

describe('ghi công', () => {
  it('curatedPhotos mang credit khi ảnh tuyển chọn lấy từ Commons (source = commons)', () => {
    const entry = {
      id: 'x',
      photos: [
        { file: 'x-1.webp', kind: 'cover', source: 'commons', credit: { author: 'A', license: 'CC0', source_url: 'https://commons.wikimedia.org/wiki/File:A.jpg' } },
        { file: 'x-2.webp', kind: 'dish', source: 'user' },
      ],
    } as unknown as CuratedData['places'][number];
    const got = curatedPhotos(entry, { places: [entry], files: new Set(['x-1.webp', 'x-2.webp']) });
    expect(got[0].credit).toEqual({ author: 'A', license: 'CC0', href: 'https://commons.wikimedia.org/wiki/File:A.jpg' });
    expect(got[1].credit).toBeUndefined();
  });

  it('PhotoGallery: dải "Ảnh: tác giả · license" có liên kết, không có nhãn thương hiệu; EN dịch đúng', () => {
    const photos = [
      { src: '/place-photos/abc123.webp', alt: 'Ảnh Công viên Tao Đàn trên Wikimedia Commons', credit: { author: 'Ai Đó', license: 'CC BY-SA 4.0', href: OPEN_ENTRY.source_url } },
      { src: '/place-photos/def.webp', alt: 'B', credit: { author: 'B', license: 'CC0', href: null } },
    ];
    const html = renderToStaticMarkup(<PhotoGallery photos={photos} category="SIGHTSEEING" placeName="Tao Đàn" size="panel" />);
    expect(html).toContain('data-testid="photo-credit"');
    expect(html).toContain('Ảnh: Ai Đó · CC BY-SA 4.0');
    expect(html).toContain(`href="${OPEN_ENTRY.source_url}"`);
    expect(html).not.toContain('brand-credit');
    // có dải ghi công → "1/N" nhấc lên trên dải
    expect(html).toContain('bottom-10');
    void i18n.changeLanguage('en');
    const en = renderToStaticMarkup(<PhotoGallery photos={photos} category="SIGHTSEEING" placeName="Tao Dan" size="panel" />);
    expect(en).toContain('Photo: Ai Đó · CC BY-SA 4.0');
  });

  it('ảnh không ghi công → không có dải, "1/N" ở chỗ cũ', () => {
    const html = renderToStaticMarkup(
      <PhotoGallery photos={[{ src: '/a.webp', alt: 'A' }, { src: '/b.webp', alt: 'B' }]} category="FOOD" placeName="X" size="panel" />,
    );
    expect(html).not.toContain('photo-credit');
    expect(html).toContain('bottom-3');
  });
});

describe('manifest thật (open.json)', () => {
  it('mỗi ảnh có file + thumb trong public/place-photos, license tự do, nguồn Commons, via hợp lệ', async () => {
    const { open } = await loadCurated();
    const lists = Object.entries(open ?? {});
    for (const [ext, list] of lists) {
      expect(ext).toMatch(/^(osm|ovt):/);
      expect(list.length).toBeGreaterThan(0);
      for (const e of list) {
        expect(existsSync(resolve(__dirname, '../../public/place-photos', e.file)), `${ext}: thiếu ${e.file}`).toBe(true);
        expect(existsSync(resolve(__dirname, '../../public/place-photos', e.thumb)), `${ext}: thiếu ${e.thumb}`).toBe(true);
        expect(e.author.length).toBeGreaterThan(0);
        expect(e.license).toMatch(/^(CC0|Public domain|PD|CC[ -]BY)/i);
        expect(e.license).not.toMatch(/NC|ND/);
        expect(e.source_url).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
        expect(['osm', 'wikidata', 'geosearch']).toContain(e.via);
      }
    }
  });
});
