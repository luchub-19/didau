// T-118 (CR-20): ảnh đại diện thương hiệu — tra manifest, thứ tự tầng (tuyển chọn > thương hiệu > bản đồ), ghi công ở
// trang chi tiết, và manifest khớp file trong public/brands. Không có jsdom: kiểm logic thuần + markup tĩnh.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import '../i18n';
import i18n from 'i18next';
import { brandPhoto, loadBrands, type BrandData } from '../brands/brands';
import { PhotoGallery } from '../components/places/PhotoGallery';
import { itemFromPoi } from '../room/discovery';
import { placeThumb } from '../room/placeView';
import type { CuratedData } from '../room/curated';
import type { Poi } from '../types';

const BRANDS: BrandData = {
  brands: {
    kfc: {
      file: 'kfc.webp',
      thumb: 'kfc.thumb.webp',
      name: 'KFC',
      qid: 'Q524757',
      author: 'Harrison Keely',
      license: 'CC BY 4.0',
      license_url: 'https://creativecommons.org/licenses/by/4.0',
      source_url: 'https://commons.wikimedia.org/wiki/File:KFC.jpg',
    },
  },
};

beforeEach(() => {
  void i18n.changeLanguage('vi');
});

describe('brandPhoto', () => {
  it('trả đường dẫn + ghi công; thiếu khoá / chưa nạp / thương hiệu lạ → null', () => {
    const p = brandPhoto('kfc', BRANDS);
    expect(p).toMatchObject({
      src: '/brands/kfc.webp',
      thumb: '/brands/kfc.thumb.webp',
      author: 'Harrison Keely',
      license: 'CC BY 4.0',
      href: 'https://commons.wikimedia.org/wiki/File:KFC.jpg',
    });
    expect(brandPhoto(null, BRANDS)).toBeNull();
    expect(brandPhoto('kfc', null)).toBeNull();
    expect(brandPhoto('highlands', BRANDS)).toBeNull();
  });

  it('không tra nhầm thuộc tính của Object (khoá lấy từ dữ liệu quán)', () => {
    for (const key of ['__proto__', 'constructor', 'toString', 'hasOwnProperty']) {
      expect(brandPhoto(key, BRANDS)).toBeNull();
    }
  });
});

describe('placeThumb: thứ tự tầng', () => {
  const base = { category: 'FOOD' as const, name: 'KFC Nguyễn Huệ', latitude: 10.77, longitude: 106.7, brand_key: 'kfc' };

  it('có ảnh thương hiệu → src là thumb thương hiệu, không cần vẽ bản đồ', () => {
    const t = placeThumb(base, null, BRANDS);
    expect(t.src).toBe('/brands/kfc.thumb.webp');
    expect(t.map).toBeNull();
    expect(t.brand?.name).toBe('KFC');
  });

  it('chưa nạp manifest / quán không có brand_key / thương hiệu không ảnh → rơi xuống bản đồ thu nhỏ', () => {
    for (const t of [
      placeThumb(base, null, null),
      placeThumb({ ...base, brand_key: undefined }, null, BRANDS),
      placeThumb({ ...base, brand_key: 'cong-caphe' }, null, BRANDS),
    ]) {
      expect(t.src).toBeNull();
      expect(t.brand).toBeUndefined();
      expect(t.map).toEqual({ lat: 10.77, lng: 106.7, category: 'FOOD' });
    }
  });

  it('ảnh tuyển chọn thắng ảnh thương hiệu', () => {
    const curated: CuratedData = {
      places: [
        {
          id: 'kfc-q1',
          name: 'KFC Nguyễn Huệ',
          external_id: 'osm:node/1',
          lat: 10.77,
          lng: 106.7,
          category: 'FOOD',
          photos: [{ file: 'kfc-q1-cover.webp', kind: 'cover' }],
        },
      ] as unknown as CuratedData['places'],
      files: new Set(['kfc-q1-cover.webp']),
    };
    const t = placeThumb({ ...base, external_id: 'osm:node/1' }, curated, BRANDS);
    expect(t.src).toBe('/curated/kfc-q1-cover.thumb.webp');
    expect(t.brand).toBeUndefined();
  });
});

describe('thẻ gợi ý + trang chi tiết', () => {
  const poi: Poi = { external_id: 'osm:node/9', name: 'KFC Lê Lợi', category: 'FOOD', lat: 10.77, lng: 106.7, brand_key: 'kfc' };

  it('itemFromPoi lấy ảnh thương hiệu khi chưa có ảnh tuyển chọn', () => {
    const origin = { lat: 10.77, lng: 106.7 };
    expect(itemFromPoi(poi, origin, null, BRANDS).thumb).toBe('/brands/kfc.thumb.webp');
    expect(itemFromPoi(poi, origin, null).thumb).toBeNull();
  });

  it('PhotoGallery: ảnh thương hiệu có chú thích + tác giả + license + liên kết nguồn', () => {
    const photos = [
      {
        src: '/brands/kfc.webp',
        alt: 'Ảnh thương hiệu KFC',
        brand: { name: 'KFC', author: 'Harrison Keely', license: 'CC BY 4.0', href: 'https://commons.wikimedia.org/wiki/File:KFC.jpg' },
      },
    ];
    const html = renderToStaticMarkup(<PhotoGallery photos={photos} category="FOOD" placeName="KFC Lê Lợi" size="panel" />);
    expect(html).toContain('data-testid="brand-credit"');
    expect(html).toContain('Ảnh của thương hiệu KFC');
    expect(html).toContain('Harrison Keely · CC BY 4.0');
    expect(html).toContain('href="https://commons.wikimedia.org/wiki/File:KFC.jpg"');
    expect(html).toContain('rel="noopener noreferrer"');
    void i18n.changeLanguage('en');
    const en = renderToStaticMarkup(<PhotoGallery photos={photos} category="FOOD" placeName="KFC" size="panel" />);
    expect(en).toContain('KFC brand photo');
  });

  it('ảnh quán thường (không brand) không có chú thích thương hiệu', () => {
    const html = renderToStaticMarkup(
      <PhotoGallery photos={[{ src: '/curated/a.webp', alt: 'A' }]} category="FOOD" placeName="X" size="panel" />,
    );
    expect(html).not.toContain('brand-credit');
  });
});

describe('manifest thật', () => {
  it('mỗi thương hiệu có file + thumb trong public/brands và đủ ghi công license tự do', async () => {
    const { brands } = await loadBrands();
    const keys = Object.keys(brands);
    expect(keys.length).toBeGreaterThan(0);
    for (const key of keys) {
      const e = brands[key];
      expect(key).toMatch(/^[a-z0-9]+(-[a-z0-9]+)*$/);
      expect(existsSync(resolve(__dirname, '../../public/brands', e.file)), `${key}: thiếu ${e.file}`).toBe(true);
      expect(existsSync(resolve(__dirname, '../../public/brands', e.thumb)), `${key}: thiếu ${e.thumb}`).toBe(true);
      expect(e.author.length).toBeGreaterThan(0);
      expect(e.license).toMatch(/^(CC0|Public domain|PD|CC[ -]BY)/i);
      expect(e.license).not.toMatch(/NC|ND/);
      expect(e.source_url).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
    }
  });
});
