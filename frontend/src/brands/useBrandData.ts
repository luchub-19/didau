import { useEffect, useState } from 'react';
import { brandsLoaded, loadBrands, type BrandData } from './brands';

/** Manifest ảnh thương hiệu nạp lười; `enabled = false` thì không tải (không có quán nào mang `brand_key`). */
export function useBrandData(enabled = true): BrandData | null {
  const [data, setData] = useState<BrandData | null>(brandsLoaded);
  useEffect(() => {
    if (data || !enabled) return;
    let alive = true;
    loadBrands()
      .then((d) => alive && setData(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [data, enabled]);
  return data;
}
