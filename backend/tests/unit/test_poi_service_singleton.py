"""R7: `get_poi_service` chỉ nạp snapshot MỘT lần kể cả khi nhiều luồng gọi cùng lúc (Render free 512 MB bị OOM)."""

import threading
import time
from concurrent.futures import ThreadPoolExecutor

from app.services import poi_service


def test_concurrent_first_calls_build_once(monkeypatch) -> None:
    built: list[int] = []
    lock = threading.Lock()

    class SlowService:
        def __init__(self, data_dir) -> None:
            with lock:
                built.append(1)
            time.sleep(0.05)  # đủ lâu để các luồng khác chen vào nếu không có khoá

    monkeypatch.setattr(poi_service, "PoiService", SlowService)
    poi_service._build_poi_service.cache_clear()
    try:
        with ThreadPoolExecutor(4) as ex:
            got = list(ex.map(lambda _: poi_service.get_poi_service(), range(4)))
        assert len(built) == 1
        assert all(s is got[0] for s in got)
    finally:
        poi_service._build_poi_service.cache_clear()
