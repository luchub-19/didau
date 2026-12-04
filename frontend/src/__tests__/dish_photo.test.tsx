// Ảnh minh hoạ theo món (tầng 3b, docs/PHOTOS.md): đoán món từ tên/cuisine/kind, thứ tự tầng (thương hiệu > minh hoạ >
// bản đồ), nhãn "Minh hoạ" trên thẻ, ghi công ở trang chi tiết, và manifest thật khớp file trong public/dishes.
import { existsSync } from 'node:fs';
import { resolve } from 'node:path';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it } from 'vitest';
import '../i18n';
import i18n from 'i18next';
import { DISH_KEYS, dishKeyFor, dishPhoto, loadDishes, type DishData } from '../dishes/dishes';
import type { BrandData } from '../brands/brands';
import { DiscoveryCard } from '../components/places/DiscoveryCard';
import { PhotoGallery } from '../components/places/PhotoGallery';
import { itemFromPoi } from '../room/discovery';
import { placeThumb } from '../room/placeView';
import type { Poi } from '../types';
import rulesJson from '../dishes/rules.json';
import { vi } from '../i18n/locales/vi';
import { en } from '../i18n/locales/en';

const IMG = (file: string) => ({
  file: `${file}.webp`,
  thumb: `${file}.thumb.webp`,
  author: 'Tác giả',
  license: 'CC BY-SA 4.0',
  license_url: 'https://creativecommons.org/licenses/by-sa/4.0',
  source_url: `https://commons.wikimedia.org/wiki/File:${file}.jpg`,
});

const DISHES: DishData = {
  photos: { pho: [IMG('pho-0')], 'ca-phe': [IMG('ca-phe-0'), IMG('ca-phe-1'), IMG('ca-phe-2')] },
};

const BRANDS: BrandData = {
  brands: {
    'highlands-coffee': {
      file: 'highlands-coffee.webp',
      thumb: 'highlands-coffee.thumb.webp',
      name: 'Highlands Coffee',
      qid: 'Q5759361',
      author: 'A',
      license: 'CC BY-SA 4.0',
    },
  },
};

beforeEach(() => {
  void i18n.changeLanguage('vi');
});

describe('dishKeyFor', () => {
  it('đoán món theo tên có dấu, món cụ thể thắng món chung', () => {
    expect(dishKeyFor({ name: 'Phở Hòa Pasteur' })).toBe('pho');
    expect(dishKeyFor({ name: 'Bún bò Huế Đông Ba' })).toBe('bun-bo');
    expect(dishKeyFor({ name: 'Bún Thịt Nướng Chị Tuyền' })).toBe('bun-thit-nuong');
    expect(dishKeyFor({ name: 'Bánh Mì Huỳnh Hoa' })).toBe('banh-mi');
    expect(dishKeyFor({ name: 'Cơm Tấm Cali' })).toBe('com-tam');
    expect(dishKeyFor({ name: 'Quán Ốc Lá' })).toBe('oc');
    expect(dishKeyFor({ name: 'Nhà Hàng Tiệc Cưới Bạch Kim' })).toBe('tiec-cuoi');
    expect(dishKeyFor({ name: 'Karaoke ICOOL' })).toBe('karaoke');
  });

  it('tên không dấu: so bản bỏ dấu nhưng tránh âm tiết mơ hồ', () => {
    expect(dishKeyFor({ name: 'Pho Hung' })).toBe('pho');
    expect(dishKeyFor({ name: 'Banh Mi 362' })).toBe('banh-mi');
    expect(dishKeyFor({ name: 'Com Tam Thuan Kieu' })).toBe('com-tam');
    // "phố" không phải "phở"; "Cua Hang" là cửa hàng; "De" là chữ tiếng Pháp
    expect(dishKeyFor({ name: 'Goc Pho Cafe' })).toBe('ca-phe');
    expect(dishKeyFor({ name: 'Cua Hang Tien Loi' })).toBeNull();
    expect(dishKeyFor({ name: 'Le Monde De Paris' })).toBeNull();
    // có dấu thì "phố" không khớp "phở"
    expect(dishKeyFor({ name: 'Góc Phố' })).toBeNull();
  });

  it('không có từ khoá → cuisine → kind; quán ăn chung chung → null (giữ bản đồ thu nhỏ)', () => {
    expect(dishKeyFor({ name: 'Sol', cuisine: 'vietnamese;coffee_shop' })).toBe('ca-phe');
    expect(dishKeyFor({ name: 'Juicy', kind: 'tea' })).toBe('tra-sua');
    expect(dishKeyFor({ name: 'Nhà Hàng Gánh', kind: 'restaurant' })).toBeNull();
    expect(dishKeyFor({ name: 'Công viên Tao Đàn', kind: 'park' })).toBeNull();
    expect(dishKeyFor({ name: '' })).toBeNull();
    expect(dishKeyFor(null)).toBeNull();
  });

  it('rules.json và DISH_KEYS khớp nhau một-một, đúng thứ tự', () => {
    expect(rulesJson.rules.map((r) => r.key)).toEqual([...DISH_KEYS]);
  });

  it('mọi khoá món có nhãn ở cả vi + en', () => {
    for (const k of DISH_KEYS) {
      expect(vi.place.dish[k], `vi thiếu place.dish.${k}`).toBeTruthy();
      expect(en.place.dish[k], `en thiếu place.dish.${k}`).toBeTruthy();
    }
  });
});

describe('dishPhoto', () => {
  it('trả đường dẫn + ghi công; chưa nạp / không đoán được / món chưa có ảnh → null', () => {
    expect(dishPhoto({ name: 'Phở Lệ' }, DISHES)).toMatchObject({
      key: 'pho',
      src: '/dishes/pho-0.webp',
      thumb: '/dishes/pho-0.thumb.webp',
      license: 'CC BY-SA 4.0',
      href: 'https://commons.wikimedia.org/wiki/File:pho-0.jpg',
    });
    expect(dishPhoto({ name: 'Phở Lệ' }, null)).toBeNull();
    expect(dishPhoto({ name: 'Nhà Hàng Gánh' }, DISHES)).toBeNull();
    expect(dishPhoto({ name: 'Bún bò Huế' }, DISHES)).toBeNull();
  });

  it('nhiều biến thể: chọn ổn định theo external_id, và các quán khác nhau trải đều', () => {
    const a = dishPhoto({ name: 'Cafe A', external_id: 'osm:node/1' }, DISHES);
    expect(dishPhoto({ name: 'Cafe A', external_id: 'osm:node/1' }, DISHES)).toEqual(a);
    const seen = new Set(
      Array.from({ length: 30 }, (_, i) => dishPhoto({ name: 'Cafe', external_id: `osm:node/${i}` }, DISHES)?.src),
    );
    expect(seen.size).toBe(3);
  });
});

describe('thứ tự tầng', () => {
  const base = { category: 'DRINK' as const, name: 'Highlands Coffee Lê Lợi', latitude: 10.77, longitude: 106.7 };

  it('thương hiệu (kể cả khớp theo tên) thắng ảnh minh hoạ', () => {
    const t = placeThumb(base, null, BRANDS, DISHES);
    expect(t.src).toBe('/brands/highlands-coffee.thumb.webp');
    expect(t.dish).toBeUndefined();
  });

  it('không thương hiệu → ảnh minh hoạ, không vẽ bản đồ; không đoán được món → bản đồ', () => {
    const t = placeThumb({ ...base, name: 'Cà phê Mộc', external_id: 'osm:node/5' }, null, BRANDS, DISHES);
    expect(t.src).toMatch(/^\/dishes\/ca-phe-\d\.thumb\.webp$/);
    expect(t.dish?.key).toBe('ca-phe');
    expect(t.map).toBeNull();
    const none = placeThumb({ ...base, category: 'FOOD', name: 'Nhà Hàng Gánh' }, null, BRANDS, DISHES);
    expect(none.src).toBeNull();
    expect(none.map).toEqual({ lat: 10.77, lng: 106.7, category: 'FOOD' });
  });

  it('itemFromPoi đánh dấu ảnh minh hoạ; chưa nạp manifest món → như cũ', () => {
    const poi: Poi = { external_id: 'osm:node/9', name: 'Phở Cao Vân', category: 'FOOD', lat: 10.77, lng: 106.7 };
    const origin = { lat: 10.77, lng: 106.7 };
    const it1 = itemFromPoi(poi, origin, null, BRANDS, DISHES);
    expect(it1.thumb).toBe('/dishes/pho-0.thumb.webp');
    expect(it1.illustration).toBe(true);
    const it2 = itemFromPoi(poi, origin, null, BRANDS);
    expect(it2.thumb).toBeNull();
    expect(it2.illustration).toBeUndefined();
  });
});

describe('giao diện', () => {
  it('DiscoveryCard: ảnh minh hoạ có nhãn "Minh hoạ", ảnh thật thì không', () => {
    const props = { name: 'Phở Lệ', category: 'FOOD' as const, meta: '1 km', added: false, onOpen: () => undefined };
    const html = renderToStaticMarkup(<DiscoveryCard {...props} thumb="/dishes/pho-0.thumb.webp" illustration />);
    expect(html).toContain('data-testid="discovery-illustration"');
    expect(html).toContain('Minh hoạ');
    expect(html).toContain('data-thumb="dish"');
    const real = renderToStaticMarkup(<DiscoveryCard {...props} thumb="/curated/a.thumb.webp" />);
    expect(real).not.toContain('discovery-illustration');
  });

  it('PhotoGallery: dải ghi "Ảnh minh hoạ · món" + tác giả + license + link', () => {
    const photos = [
      {
        src: '/dishes/pho-0.webp',
        alt: 'Ảnh minh hoạ món phở',
        dish: { label: 'phở', author: 'Tác giả', license: 'CC BY-SA 4.0', href: 'https://commons.wikimedia.org/wiki/File:pho-0.jpg' },
      },
    ];
    const html = renderToStaticMarkup(<PhotoGallery photos={photos} category="FOOD" placeName="Phở Lệ" size="panel" />);
    expect(html).toContain('data-testid="dish-credit"');
    expect(html).toContain('Ảnh minh hoạ · phở');
    expect(html).toContain('Tác giả · CC BY-SA 4.0');
    expect(html).toContain('href="https://commons.wikimedia.org/wiki/File:pho-0.jpg"');
  });
});

describe('manifest thật', () => {
  it('mỗi khoá là khoá món hợp lệ, có file + thumb trong public/dishes và đủ ghi công license tự do', async () => {
    const { photos } = await loadDishes();
    for (const [key, list] of Object.entries(photos)) {
      expect(DISH_KEYS as readonly string[]).toContain(key);
      for (const e of list) {
        expect(existsSync(resolve(__dirname, '../../public/dishes', e.file)), `${key}: thiếu ${e.file}`).toBe(true);
        expect(existsSync(resolve(__dirname, '../../public/dishes', e.thumb)), `${key}: thiếu ${e.thumb}`).toBe(true);
        expect(e.author.trim()).not.toBe('');
        expect(e.license).toMatch(/^(CC0|Public domain|PD|CC BY)/i);
        expect(e.license).not.toMatch(/NC|ND/);
        expect(e.source_url).toMatch(/^https:\/\/commons\.wikimedia\.org\//);
      }
    }
  });
});
