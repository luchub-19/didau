"""T-116 — đo độ phủ ảnh quán từ nguồn mở (gđ10, PLAN §4.4). CHẠY TAY, không nằm trong test, gọi mạng thật.

    MAPILLARY_TOKEN=... python3 scripts/probe_place_photos.py [--random 200] [--seed 20261121] [--workers 6]
        [--cache-dir DIR] [--out docs/PHOTOS-PROBE.md] [--sheet DIR/contact-sheet.html] [--no-mapillary] [--no-commons]

Mẫu: `--random` quán ngẫu nhiên phân tầng theo `category` × quận (seed cố định) + 38 quán tuyển chọn T-70 +
mọi quán SIGHTSEEING. Với mỗi quán:
  * Mapillary (cần MAPILLARY_TOKEN; thiếu thì bỏ qua và ghi rõ trong báo cáo): đọc lớp `image` của vector tile z14 (endpoint
    `/images` trả rỗng với client token, xem ghi chú ở phần Mapillary), đếm ảnh trong 50 m, ảnh "nhìn về quán" =
    |compass_angle − bearing(ảnh → quán)| ≤ 45°, cách ≥ 5 m, không 360°.
  * Commons `list=geosearch` bán kính ≤ 100 m + license tự do (CC0/PD/CC-BY/CC-BY-SA) + tên tệp/mô tả khớp tên quán.
Ra: `docs/PHOTOS-PROBE.md` (tóm tắt, phân theo loại/quận) + contact sheet HTML (mặc định ở cache-dir, không commit).
Cache JSON từng truy vấn ở cache-dir nên chạy lại không tốn quota. Chỉ dùng thư viện chuẩn.
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import json
import math
import os
import random
import re
import sys
import time
import unicodedata
import urllib.error
import urllib.parse
import urllib.request
from collections import Counter, defaultdict
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SNAPSHOT = ROOT / "database" / "backend" / "data" / "places_hcm.json.gz"
CURATED = ROOT / "frontend" / "src" / "curated" / "hcm.json"
DEFAULT_OUT = ROOT / "docs" / "PHOTOS-PROBE.md"
DEFAULT_CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "didau-probe-photos"

UA = "HangoutplannerPhotoProbe/1.0 (student project; manual run)"
MAPILLARY_RADIUS_M = 50
MAPILLARY_MIN_DIST_M = 5
MAPILLARY_MAX_ANGLE = 45
COMMONS_RADIUS_M = 100
FREE_LICENSE = re.compile(r"^(cc0|public domain|pd\b|cc[- ]by(?![- ]nc)(?![- ]nd)|cc[- ]by[- ]sa)", re.I)


# --------------------------------------------------------------------------- chung
def fold(text: str) -> str:
    """Bỏ dấu + chữ thường, để khớp tên quán với tên tệp Commons."""
    text = unicodedata.normalize("NFD", text.replace("đ", "d").replace("Đ", "D"))
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def bearing_deg(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dl = math.radians(lng2 - lng1)
    y = math.sin(dl) * math.cos(p2)
    x = math.cos(p1) * math.sin(p2) - math.sin(p1) * math.cos(p2) * math.cos(dl)
    return (math.degrees(math.atan2(y, x)) + 360) % 360


def angle_diff(a: float, b: float) -> float:
    d = abs(a - b) % 360
    return 360 - d if d > 180 else d


class Fetcher:
    """GET JSON có cache đĩa, thử lại khi 429/5xx, giữ nhịp tối thiểu giữa các lần gọi cùng một host."""

    def __init__(self, cache_dir: Path, token: str | None):
        self.dir = cache_dir / "http"
        self.dir.mkdir(parents=True, exist_ok=True)
        self.token = token
        self.calls = Counter()
        self.errors = Counter()

    def get(self, url: str, host: str, headers: dict | None = None) -> dict | None:
        key = hashlib.sha1(url.encode()).hexdigest()
        path = self.dir / f"{key}.json"
        if path.exists():
            return json.loads(path.read_text(encoding="utf-8"))
        hdr = {"User-Agent": UA, "Accept": "application/json", **(headers or {})}
        for attempt in range(4):
            try:
                self.calls[host] += 1
                with urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=30) as resp:
                    data = json.loads(resp.read().decode("utf-8"))
                path.write_text(json.dumps(data, ensure_ascii=False), encoding="utf-8")
                return data
            except urllib.error.HTTPError as exc:
                if exc.code in (429, 500, 502, 503, 504):
                    time.sleep(5 * 2**attempt)
                    continue
                self.errors[f"{host} HTTP {exc.code}"] += 1
                return None
            except Exception as exc:  # mạng chập chờn: tính lỗi, không làm hỏng cả lượt đo
                self.errors[f"{host} {type(exc).__name__}"] += 1
                time.sleep(1)
        self.errors[f"{host} bỏ cuộc sau 4 lần thử"] += 1
        return None


# --------------------------------------------------------------------------- mẫu
def load_places() -> list[dict]:
    with gzip.open(SNAPSHOT, "rt", encoding="utf-8") as fh:
        return json.load(fh)["pois"]


def build_sample(places: list[dict], n_random: int, seed: int) -> list[dict]:
    """200 ngẫu nhiên phân tầng (category × quận, chia theo tỉ lệ, mỗi ô ≥ 1) + tuyển chọn + SIGHTSEEING."""
    rng = random.Random(seed)
    curated = json.loads(CURATED.read_text(encoding="utf-8"))["places"]
    by_ext = {p["external_id"]: p for p in places}
    picked: dict[str, dict] = {}

    def add(p: dict, group: str) -> None:
        cur = picked.get(p["external_id"])
        if cur:
            cur["groups"].add(group)
        else:
            picked[p["external_id"]] = {**p, "groups": {group}}

    for c in curated:
        base = by_ext.get(c["external_id"], {})
        add(
            {
                "external_id": c["external_id"],
                "name": c["name"],
                "category": c["category"],
                "kind": base.get("kind", ""),
                "district": base.get("district") or "?",
                "lat": c["lat"],
                "lng": c["lng"],
                "brand_key": base.get("brand_key"),
            },
            "curated",
        )
    for p in places:
        if p["category"] == "SIGHTSEEING":
            add(p, "sightseeing")

    cells: dict[tuple[str, str], list[dict]] = defaultdict(list)
    for p in places:
        if p["category"] != "SIGHTSEEING":
            cells[(p["category"], p.get("district") or "?")].append(p)
    total = sum(len(v) for v in cells.values())
    # chia theo tỉ lệ bằng phương pháp phần dư lớn nhất: tổng đúng n_random, ô nhỏ có thể được 0
    exact = {k: n_random * len(v) / total for k, v in cells.items()}
    quota = {k: int(x) for k, x in exact.items()}
    for k in sorted(cells, key=lambda x: (quota[x] - exact[x], x))[: n_random - sum(quota.values())]:
        quota[k] += 1
    for k, v in sorted(cells.items()):
        for p in rng.sample(v, min(quota[k], len(v))):
            add(p, "random")
    return list(picked.values())


# --------------------------------------------------------------------------- Mapillary
# Ghi chú (2026-12-02): `GET graph.mapillary.com/images?lat&lng&radius` và `?bbox` trả `{"data":[]}` ở MỌI nơi (kể cả Berlin) với
# client token, nên ta đọc lớp `image` của vector tile công khai z14 (`tiles.mapillary.com/maps/vtp/mly1_public/2/14/x/y`),
# giải mã MVT bằng thư viện chuẩn, rồi lọc theo khoảng cách/góc. Mỗi ô tới ~10 MB: tải một lần, cache trong cache-dir.
TILE_Z = 14
CELL_DEG = 0.0005  # ô lưới ~55 m; tra 3×3 ô quanh quán phủ ≥ 50 m
MARGIN_DEG = 0.0006  # lề khi chọn ô tile cần tải quanh quán (> 50 m)


def _cell(lat: float, lng: float) -> tuple[int, int]:
    return math.floor(lat / CELL_DEG), math.floor(lng / CELL_DEG)


def _tile_xy(lat: float, lng: float) -> tuple[int, int]:
    n = 2**TILE_Z
    x = int((lng + 180) / 360 * n)
    y = int((1 - math.asinh(math.tan(math.radians(lat))) / math.pi) / 2 * n)
    return x, y


def _varint(buf: bytes, pos: int) -> tuple[int, int]:
    shift = result = 0
    while True:
        b = buf[pos]
        pos += 1
        result |= (b & 0x7F) << shift
        if b < 0x80:
            return result, pos
        shift += 7


def _fields(buf: bytes):
    """Duyệt các trường protobuf: (số trường, kiểu dây, giá trị: int hoặc bytes)."""
    pos, end = 0, len(buf)
    while pos < end:
        tag, pos = _varint(buf, pos)
        wire = tag & 7
        if wire == 0:
            val, pos = _varint(buf, pos)
        elif wire == 2:
            ln, pos = _varint(buf, pos)
            val = buf[pos : pos + ln]
            pos += ln
        elif wire == 1:
            val = buf[pos : pos + 8]
            pos += 8
        elif wire == 5:
            val = buf[pos : pos + 4]
            pos += 4
        else:
            raise ValueError(f"wire type {wire}")
        yield tag >> 3, wire, val


def _packed(buf: bytes) -> list[int]:
    out, pos = [], 0
    while pos < len(buf):
        v, pos = _varint(buf, pos)
        out.append(v)
    return out


def _mvt_value(raw: bytes):
    import struct

    for fn, wire, v in _fields(raw):
        if fn == 1:
            return v.decode("utf-8", "replace")
        if fn == 2:
            return struct.unpack("<f", v)[0]
        if fn == 3:
            return struct.unpack("<d", v)[0]
        if fn in (4, 5):
            return v - (1 << 64) if fn == 4 and v >= 1 << 63 else v
        if fn == 6:
            return (v >> 1) ^ -(v & 1)
        if fn == 7:
            return bool(v)
    return None


def decode_image_layer(raw: bytes, x: int, y: int, wanted: frozenset) -> list[list]:
    """Giải mã lớp `image` của một tile Mapillary; chỉ giữ ảnh nằm trong các ô lưới `wanted`.
    Trả [[id, lat, lng, compass_angle, captured_at, is_pano], …]."""
    layer = None
    for fn, wire, v in _fields(raw):
        if fn == 3 and wire == 2:
            name = next((s for f2, w2, s in _fields(v) if f2 == 1), b"")
            if name == b"image":
                layer = v
                break
    if layer is None:
        return []
    keys, vals, feats, extent = [], [], [], 4096
    for fn, wire, v in _fields(layer):
        if fn == 2:
            feats.append(v)
        elif fn == 3:
            keys.append(v.decode())
        elif fn == 4:
            vals.append(v)
        elif fn == 5:
            extent = v
    n = 2**TILE_Z
    out = []
    for fb in feats:
        geom = tags = None
        for fn, wire, v in _fields(fb):
            if fn == 4:
                geom = _packed(v)
            elif fn == 2:
                tags = _packed(v)
        if not geom or len(geom) < 3:
            continue
        px, py = (geom[1] >> 1) ^ -(geom[1] & 1), (geom[2] >> 1) ^ -(geom[2] & 1)
        lng = (x + px / extent) / n * 360 - 180
        lat = math.degrees(math.atan(math.sinh(math.pi - 2 * math.pi * (y + py / extent) / n)))
        if _cell(lat, lng) not in wanted or not tags:
            continue
        props = {keys[tags[i]]: _mvt_value(vals[tags[i + 1]]) for i in range(0, len(tags) - 1, 2)}
        out.append([props.get("id"), lat, lng, props.get("compass_angle"), props.get("captured_at"), bool(props.get("is_pano"))])
    return out


def _decode_job(path: str, x: int, y: int, wanted: frozenset) -> list[list]:
    return decode_image_layer(Path(path).read_bytes(), x, y, wanted)


class MapillaryIndex:
    """Chỉ mục ảnh Mapillary quanh các quán mẫu: tải tile z14 (cache đĩa), giải mã song song, xếp vào lưới ô."""

    def __init__(self, f: Fetcher, sample: list[dict], workers: int):
        self.f = f
        self.dir = f.dir.parent / "mly-tiles"
        self.dir.mkdir(parents=True, exist_ok=True)
        wanted = set()
        tiles = set()
        for p in sample:
            ci, cj = _cell(p["lat"], p["lng"])
            wanted |= {(ci + a, cj + b) for a in (-1, 0, 1) for b in (-1, 0, 1)}
            for dy in (-MARGIN_DEG, MARGIN_DEG):
                for dx in (-MARGIN_DEG, MARGIN_DEG):
                    tiles.add(_tile_xy(p["lat"] + dy, p["lng"] + dx))
        self.wanted = frozenset(wanted)
        self.tiles = sorted(tiles)
        self.grid: dict[tuple[int, int], list] = defaultdict(list)
        self.failed: list[tuple[int, int]] = []
        self._load(workers)

    def _download(self, xy: tuple[int, int]) -> Path | None:
        x, y = xy
        path = self.dir / f"{x}_{y}.pbf"
        if path.exists():
            return path
        url = f"https://tiles.mapillary.com/maps/vtp/mly1_public/2/{TILE_Z}/{x}/{y}?access_token={urllib.parse.quote(self.f.token)}"
        for attempt in range(4):
            try:
                self.f.calls["mapillary-tile"] += 1
                with urllib.request.urlopen(urllib.request.Request(url, headers={"User-Agent": UA}), timeout=120) as resp:
                    path.write_bytes(resp.read())
                return path
            except urllib.error.HTTPError as exc:
                if exc.code in (429, 500, 502, 503, 504):
                    time.sleep(5 * 2**attempt)
                    continue
                self.f.errors[f"mapillary-tile HTTP {exc.code}"] += 1
                return None
            except Exception as exc:
                self.f.errors[f"mapillary-tile {type(exc).__name__}"] += 1
                time.sleep(2)
        self.f.errors["mapillary-tile bỏ cuộc sau 4 lần thử"] += 1
        return None

    def _load(self, workers: int) -> None:
        from concurrent.futures import ProcessPoolExecutor

        print(f"Mapillary: {len(self.tiles)} tile z{TILE_Z} cần tải/giải mã", file=sys.stderr)
        with ThreadPoolExecutor(min(workers, 4)) as ex:
            paths = list(ex.map(self._download, self.tiles))
        jobs = [(p, xy) for p, xy in zip(paths, self.tiles) if p]
        self.failed = [xy for p, xy in zip(paths, self.tiles) if not p]
        # giải mã chạy ở tiến trình con: thuần Python, ~10 MB/tile
        with ProcessPoolExecutor(max(1, min(os.cpu_count() or 2, 6))) as ex:
            futs = [ex.submit(_decode_job, str(p), xy[0], xy[1], self.wanted) for p, xy in jobs]
            for i, fut in enumerate(futs, 1):
                for row in fut.result():
                    self.grid[_cell(row[1], row[2])].append(row)
                if i % 10 == 0:
                    print(f"  giải mã {i}/{len(futs)} tile", file=sys.stderr)

    def near(self, lat: float, lng: float) -> list[list]:
        ci, cj = _cell(lat, lng)
        return [r for a in (-1, 0, 1) for b in (-1, 0, 1) for r in self.grid.get((ci + a, cj + b), ())]


def _mly_thumb(f: Fetcher, image_id) -> str | None:
    """URL thumb có hạn của một ảnh (chỉ để làm contact sheet; không cache lâu dài)."""
    if getattr(f, "thumb_denied", False):
        return None
    data = f.get(f"https://graph.mapillary.com/{image_id}?fields=thumb_256_url", "mapillary", {"Authorization": f"OAuth {f.token}"})
    if data is None:  # client token đọc được tile nhưng bị từ chối khi đọc ảnh theo id (HTTP 400): thôi thử tiếp
        f.thumb_denied = True
    return (data or {}).get("thumb_256_url")


def probe_mapillary(f: Fetcher, idx: MapillaryIndex, p: dict) -> dict:
    in_radius, facing = 0, []
    for image_id, lat, lng, compass, captured, is_pano in idx.near(p["lat"], p["lng"]):
        dist = haversine_m(lat, lng, p["lat"], p["lng"])
        if dist > MAPILLARY_RADIUS_M:
            continue
        in_radius += 1
        if is_pano or compass is None or dist < MAPILLARY_MIN_DIST_M:
            continue
        diff = angle_diff(compass, bearing_deg(lat, lng, p["lat"], p["lng"]))
        if diff <= MAPILLARY_MAX_ANGLE:
            facing.append({"id": image_id, "dist": dist, "diff": diff, "t": captured or 0, "thumb": None})
    facing.sort(key=lambda x: (-(x["t"] or 0) // (365 * 86400 * 1000), x["diff"]))  # mới trước (theo năm), rồi nhìn thẳng
    best = facing[:3]
    for b in best[:2]:
        b["thumb"] = _mly_thumb(f, b["id"])
    return {"ok": True, "in_radius": in_radius, "facing": len(facing), "best": best}


# --------------------------------------------------------------------------- Commons
def _strip(text: str) -> str:
    return html.unescape(re.sub(r"<[^>]+>", "", text or "")).strip()


def probe_commons(f: Fetcher, p: dict) -> dict:
    q = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "list": "geosearch",
            "gscoord": f"{p['lat']}|{p['lng']}",
            "gsradius": COMMONS_RADIUS_M,
            "gsnamespace": 6,
            "gslimit": 20,
        }
    )
    geo = f.get(f"https://commons.wikimedia.org/w/api.php?{q}", "commons")
    if geo is None:
        return {"ok": False}
    hits = geo.get("query", {}).get("geosearch", [])
    if not hits:
        return {"ok": True, "nearby": 0, "free": 0, "named": 0, "best": []}
    titles = "|".join(h["title"] for h in hits)
    q2 = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "prop": "imageinfo",
            "iiprop": "url|extmetadata",
            "iiurlwidth": 320,
            "iiextmetadatafilter": "LicenseShortName|Artist|ImageDescription",
            "titles": titles,
        }
    )
    info = f.get(f"https://commons.wikimedia.org/w/api.php?{q2}", "commons")
    if info is None:
        return {"ok": False}
    dist = {h["title"]: h["dist"] for h in hits}
    name_tokens = {t for t in fold(p["name"]).split() if len(t) > 2}
    free, named = [], []
    for page in info.get("query", {}).get("pages", {}).values():
        ii = (page.get("imageinfo") or [{}])[0]
        meta = ii.get("extmetadata") or {}
        lic = _strip(meta.get("LicenseShortName", {}).get("value", ""))
        if not FREE_LICENSE.match(lic):
            continue
        desc = _strip(meta.get("ImageDescription", {}).get("value", ""))
        entry = {
            "title": page["title"],
            "dist": dist.get(page["title"], 0),
            "license": lic,
            "author": _strip(meta.get("Artist", {}).get("value", ""))[:80],
            "thumb": ii.get("thumburl"),
            "page": ii.get("descriptionurl"),
        }
        free.append(entry)
        hay = set(fold(page["title"] + " " + desc).split())
        if name_tokens and len(name_tokens & hay) >= min(2, len(name_tokens)):
            named.append(entry)
    free.sort(key=lambda e: e["dist"])
    named.sort(key=lambda e: e["dist"])
    return {"ok": True, "nearby": len(hits), "free": len(free), "named": len(named), "best": (named or free)[:3]}


# --------------------------------------------------------------------------- báo cáo
def pct(n: int, d: int) -> str:
    return f"{100 * n / d:.1f} %" if d else "–"


def table(rows: list[tuple], headers: list[str]) -> str:
    out = ["| " + " | ".join(headers) + " |", "| " + " | ".join([":---"] + ["---:"] * (len(headers) - 1)) + " |"]
    out += ["| " + " | ".join(str(c) for c in r) + " |" for r in rows]
    return "\n".join(out)


def summarize(sample: list[dict], res: dict[str, dict], use_map: bool, use_com: bool, f: Fetcher, args) -> str:
    def stat(items: list[dict]) -> tuple:
        n = len(items)
        m = [res[i["external_id"]].get("map") for i in items]
        c = [res[i["external_id"]].get("com") for i in items]
        m_ok = [x for x in m if x and x.get("ok")]
        c_ok = [x for x in c if x and x.get("ok")]
        ok = len(c_ok) if use_com else len(m_ok)
        return (
            f"{n}" if ok == n else f"{n} (đo được {ok})",
            pct(sum(1 for x in m_ok if x["in_radius"] > 0), len(m_ok)) if use_map else "n/a",
            pct(sum(1 for x in m_ok if x["facing"] > 0), len(m_ok)) if use_map else "n/a",
            pct(sum(1 for x in c_ok if x["free"] > 0), len(c_ok)) if use_com else "n/a",
            pct(sum(1 for x in c_ok if x["named"] > 0), len(c_ok)) if use_com else "n/a",
        )

    hdr = ["Nhóm", "Số quán", "Mapillary có ảnh ≤50 m", "Mapillary nhìn về quán", "Commons license tự do ≤100 m", "Commons khớp tên"]
    groups = [
        ("Ngẫu nhiên phân tầng", [s for s in sample if "random" in s["groups"]]),
        ("Tuyển chọn T-70", [s for s in sample if "curated" in s["groups"]]),
        ("SIGHTSEEING", [s for s in sample if "sightseeing" in s["groups"]]),
    ]
    lines = ["# Số đo ảnh quán từ nguồn mở (T-116)", ""]
    lines.append(f"Chạy {time.strftime('%Y-%m-%d')} bằng `scripts/probe_place_photos.py` (seed {args.seed}, ngẫu nhiên {args.random}). "
                 f"Snapshot `places_hcm.json.gz`. {len(sample)} quán duy nhất.")
    lines.append("")
    if not use_map:
        lines += ["> **Mapillary CHƯA đo**: không có `MAPILLARY_TOKEN` (hoặc `--no-mapillary`). Các cột Mapillary là `n/a`; "
                  "câu G1 số 1 chưa trả lời được. Chạy lại với token — cache giữ nguyên kết quả Commons.", ""]
    if not use_com:
        lines += ["> Commons không đo (`--no-commons`).", ""]
    lines += ["## 1. Tóm tắt", "", table([(g, *stat(items)) for g, items in groups], hdr), ""]
    lines += [
        "Định nghĩa: *nhìn về quán* = `|compass_angle − bearing(ảnh→quán)| ≤ 45°`, ảnh cách quán 5–50 m, không 360°. "
        "*Commons tự do* = geosearch ≤ 100 m, license CC0/PD/CC-BY/CC-BY-SA. *Khớp tên* = tên tệp/mô tả chứa ≥ 2 từ (hoặc 1 nếu tên 1 từ) của tên quán.",
        "",
    ]
    rnd = [s for s in sample if "random" in s["groups"]]
    by_cat: dict[str, list[dict]] = defaultdict(list)
    for s in rnd:
        by_cat[s["category"]].append(s)
    lines += ["## 2. Theo loại quán (nhóm ngẫu nhiên)", "", table([(k, *stat(v)) for k, v in sorted(by_cat.items())], hdr), ""]
    by_dist: dict[str, list[dict]] = defaultdict(list)
    for s in rnd:
        by_dist[s.get("district") or "?"].append(s)
    lines += ["## 3. Theo quận (nhóm ngẫu nhiên)", "", table([(k, *stat(v)) for k, v in sorted(by_dist.items(), key=lambda kv: -len(kv[1]))], hdr), ""]
    if use_map:
        counts = [res[s["external_id"]]["map"]["in_radius"] for s in rnd if res[s["external_id"]].get("map", {}).get("ok")]
        if counts:
            counts.sort()
            lines += ["## 4. Mật độ Mapillary (nhóm ngẫu nhiên)", "",
                      f"Số ảnh trong 50 m: trung vị {counts[len(counts) // 2]}, p90 {counts[int(len(counts) * 0.9)]}, tối đa {counts[-1]}.", ""]
    lines += ["## 5. Gọi mạng", "", f"Số lượt gọi (không tính cache): {dict(f.calls)}. Lỗi: {dict(f.errors) or 'không'}.", ""]
    lines += ["## 6. Cách chạy lại", "", "```bash", "MAPILLARY_TOKEN=... python3 scripts/probe_place_photos.py", "```",
              "Contact sheet HTML sinh ở `--sheet` (mặc định trong cache-dir, không commit).", ""]
    return "\n".join(lines)


def contact_sheet(sample: list[dict], res: dict[str, dict], path: Path) -> None:
    cards = []
    for s in sample:
        r = res[s["external_id"]]
        thumbs = []
        for b in (r.get("com") or {}).get("best", []):
            if b.get("thumb"):
                thumbs.append(f'<a href="{html.escape(b["page"] or "")}"><img loading="lazy" src="{html.escape(b["thumb"])}">'
                              f'<small>Commons · {html.escape(b["license"])} · {b["dist"]:.0f} m<br>{html.escape(b["author"])}</small></a>')
        for b in (r.get("map") or {}).get("best", []):
            img = f'<img loading="lazy" src="{html.escape(b["thumb"])}">' if b.get("thumb") else ""
            thumbs.append(f'<a href="https://www.mapillary.com/app/?pKey={b["id"]}">{img}'
                          f'<small>Mapillary · {b["dist"]:.0f} m · lệch {b["diff"]:.0f}° (mở link để xem ảnh)</small></a>')
        if thumbs:
            cards.append(f'<section><h3>{html.escape(s["name"])} <em>{s["category"]} · {html.escape(s.get("district") or "?")} · '
                         f'{",".join(sorted(s["groups"]))}</em></h3><div>{"".join(thumbs)}</div></section>')
    page = ("<!doctype html><meta charset=utf-8><title>Contact sheet T-116</title><style>"
            "body{font:14px system-ui;margin:1rem;background:#111;color:#eee}h3{margin:.8rem 0 .3rem}em{font-weight:400;color:#999}"
            "div{display:flex;gap:8px;flex-wrap:wrap}a{color:#9cf;width:240px;text-decoration:none}img{width:240px;height:160px;object-fit:cover;display:block}"
            "small{color:#aaa}</style>" + f"<h1>{len(cards)} quán có ảnh ứng viên / {len(sample)}</h1>" + "".join(cards))
    path.write_text(page, encoding="utf-8")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("--random", type=int, default=200)
    ap.add_argument("--seed", type=int, default=20261121)
    ap.add_argument("--workers", type=int, default=6)
    ap.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    ap.add_argument("--out", type=Path, default=DEFAULT_OUT)
    ap.add_argument("--sheet", type=Path, default=None)
    ap.add_argument("--no-mapillary", action="store_true")
    ap.add_argument("--no-commons", action="store_true")
    ap.add_argument("--limit", type=int, default=0, help="chỉ đo N quán đầu (thử nhanh)")
    args = ap.parse_args()

    token = os.environ.get("MAPILLARY_TOKEN") or None
    use_map = bool(token) and not args.no_mapillary
    use_com = not args.no_commons
    if not token and not args.no_mapillary:
        print("! Không có MAPILLARY_TOKEN — bỏ qua Mapillary (báo cáo sẽ ghi rõ).", file=sys.stderr)

    sample = build_sample(load_places(), args.random, args.seed)
    if args.limit:
        sample = sample[: args.limit]
    print(f"Mẫu: {len(sample)} quán ({Counter(g for s in sample for g in s['groups'])})", file=sys.stderr)
    args.cache_dir.mkdir(parents=True, exist_ok=True)
    f = Fetcher(args.cache_dir, token)
    idx = MapillaryIndex(f, sample, args.workers) if use_map else None

    def work(p: dict) -> tuple[str, dict]:
        out: dict = {}
        if idx is not None:
            out["map"] = probe_mapillary(f, idx, p)
        if use_com:
            out["com"] = probe_commons(f, p)
        return p["external_id"], out

    res: dict[str, dict] = {}
    with ThreadPoolExecutor(args.workers) as ex:
        for i, (k, v) in enumerate(ex.map(work, sample), 1):
            res[k] = v
            if i % 50 == 0:
                print(f"  {i}/{len(sample)}", file=sys.stderr)

    args.out.parent.mkdir(parents=True, exist_ok=True)
    args.out.write_text(summarize(sample, res, use_map, use_com, f, args), encoding="utf-8")
    sheet = args.sheet or args.cache_dir / "contact-sheet.html"
    contact_sheet(sample, res, sheet)
    print(f"Đã ghi {args.out} và {sheet}", file=sys.stderr)
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
