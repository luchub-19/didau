import { useEffect, useState } from 'react';
import { dishesLoaded, loadDishes, type DishData } from './dishes';

/** Manifest ảnh minh hoạ món nạp lười; `enabled = false` thì không tải. */
export function useDishData(enabled = true): DishData | null {
  const [data, setData] = useState<DishData | null>(dishesLoaded);
  useEffect(() => {
    if (data || !enabled) return;
    let alive = true;
    loadDishes()
      .then((d) => alive && setData(d))
      .catch(() => undefined);
    return () => {
      alive = false;
    };
  }, [data, enabled]);
  return data;
}
