"""T-119 — ảnh thật của ĐÚNG quán từ nguồn mở (gđ10, PLAN §4.4, tầng 2). CHẠY TAY, không nằm trong test, gọi mạng thật.

    python3 scripts/place_photos.py [--regions hcm,hn] [--per-place 2] [--geosearch SIGHTSEEING] [--pace 6] [--dry-run]
        [--refresh] [--cache-dir DIR] [--sheet FILE]
    python3 scripts/place_photos.py --curated-candidates [--max-candidates 6]   # đề xuất ảnh cho 38 quán tuyển chọn

Chỉ Wikimedia Commons (người dùng chốt 2026-11-28: Mapillary để task sau khi có token; trường `via` của manifest để ngỏ).
Nguồn ứng viên cho mỗi quán trong snapshot `places_{hcm,hn}.json.gz`, xếp theo độ tin:
  1. `osm`: phần tử OSM khớp quán (cùng `osm:<type>/<id>` hoặc cùng tên ≤ 80 m) có thẻ `wikimedia_commons=File:…`, `image=`
     trỏ Commons, hoặc `wikidata=Q…` mà mục Wikidata có toạ độ ≤ 500 m (loại Q-id thương hiệu gắn nhầm vào cửa hàng).
  2. `wikidata`: mục Wikidata có toạ độ (P625) + ảnh (P18) trong khung snapshot, nhãn vi/en TRÙNG một đoạn tên quán (bỏ
     dấu, chữ thường; đoạn = phần tách bởi " - ", "|", "(") và cách ≤ 150 m (≤ 60 m với FOOD/DRINK). Khớp lỏng theo từ bị
     loại có chủ ý: quán trong mall sẽ nhận ảnh mall (đo 2026-11-28: 331 khớp lỏng, phần lớn sai).
  3. `geosearch` (TẮT mặc định): Commons `list=geosearch` ≤ 100 m quanh quán thuộc `--geosearch`, tên tệp chứa
     NGUYÊN cụm tên quán (≥ 2 từ, có ≥ 1 từ không chung chung như "công viên", "bảo tàng"). Commons chỉ cho ~6 lượt liền
     rồi trả 429 với client không phải trình duyệt (đo 2026-11-28) ⇒ mỗi quán một lượt, cách nhau `--pace` giây; 509 quán
     SIGHTSEEING ≈ 1 giờ cho vài % quán (PROBE: khớp tên lỏng 8,5 %) nên chỉ bật khi cần.
Mọi tệp qua cùng bộ lọc với ảnh thương hiệu (`brand_images.evaluate_file`): license CC0/PD/CC-BY/CC-BY-SA, JPEG/PNG/WebP,
rộng ≥ 800 px, tên không giống logo/bản đồ. Ghi `frontend/public/place-photos/<sha1(tệp)[:12]>.webp` (≤ 800 px) + `.thumb.webp`
(≤ 320 px) và manifest `frontend/src/curated/open.json` (`places[external_id] = [{file, thumb, author, license, license_url,
source_url, via}]`). Một tệp Commons dùng chung cho mọi quán trỏ tới nó. Contact sheet để mắt người soát ở `--sheet`
(mặc định trong cache-dir, không commit).

`--curated-candidates`: với mỗi quán tuyển chọn còn ô ảnh trống → ứng viên = ảnh tầng 2 của quán + mọi ảnh Commons tự do
≤ 100 m (khớp tên trước, rồi gần trước), tải 1200 px vào `curated-inbox/candidates/<id>/<k>.jpg` + `<k>.json` (ghi công).
Người duyệt một lượt ở `docs/phase5/curated-checklist.html` (tích giữ → lệnh `curated_images.py --keep …`).
"""

from __future__ import annotations

import argparse
import gzip
import hashlib
import html
import json
import math
import os
import re
import shutil
import sys
import unicodedata
import urllib.parse
from collections import Counter, defaultdict
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "scripts"))

from brand_images import BAD_NAME, Fetcher, crop_43, evaluate_file, strip_html  # noqa: E402

DATA_DIR = ROOT / "backend" / "app" / "data"
REGIONS = {"hcm": "VN-SG", "hn": "VN-HN"}
PUBLIC = ROOT / "frontend" / "public" / "place-photos"
MANIFEST = ROOT / "frontend" / "src" / "curated" / "open.json"
CURATED = ROOT / "frontend" / "src" / "curated" / "hcm.json"
CANDIDATES = ROOT / "curated-inbox" / "candidates"
DEFAULT_CACHE = Path(os.environ.get("XDG_CACHE_HOME", Path.home() / ".cache")) / "didau-place-photos"

OVERPASS = "https://overpass-api.de/api/interpreter"
COMMONS = "https://commons.wikimedia.org/w/api.php"
SPARQL = "https://query.wikidata.org/sparql"

FETCH_WIDTH = 1200
MAX_SIDE, THUMB_SIDE, QUALITY = 800, 320, 70  # khung chi tiết 500×230 (≤ 1000 px ở DPR 2); 960/q76 ra tới 250 KB/ảnh
OSM_NAME_RADIUS_M = 80
OSM_WIKIDATA_RADIUS_M = 500
WIKIDATA_RADIUS_M = 150
WIKIDATA_RADIUS_EAT_M = 60  # FOOD/DRINK hay nằm cạnh/trong một địa danh cùng tên đường/phường
GEOSEARCH_RADIUS_M = 100
VIA_RANK = {"osm": 0, "wikidata": 1, "geosearch": 2}
# Ngoài logo/biểu tượng (BAD_NAME): bản đồ, sơ đồ, vị trí, thực đơn — không phải ảnh quán; biểu tình/sự kiện — ảnh về sự
# kiện chứ không về nơi chốn
BAD_PLACE_NAME = re.compile(r"\bmap\b|\bmenu\b|thực đơn|biểu tình|protest|demonstration|bản đồ|ban do|sơ đồ|so do|location|locator|diagram|\bplan\b|flag|seal", re.I)
# Từ chung chung: một cụm chỉ gồm các từ này không đủ để coi là tên quán
GENERIC = set(
    "cong vien bao tang nha tho chua den mieu dinh cho quan ca phe cafe coffee tra sua com pho bun banh "
    "khu du lich thanh ho chi minh sai gon saigon tp hcm viet nam vietnam quan huyen phuong duong so "
    "park museum church pagoda temple market shop store mall center centre city district street the of and "
    "hotel restaurant bar cinema theatre theater school".split()
)


# ── Hàm thuần (có test ở backend/tests/unit/test_place_photos.py) ─────────────────────────────


def fold(text: str) -> str:
    """Bỏ dấu + chữ thường + gộp ký tự lạ thành khoảng trắng (giống `normalizeName` ở FE)."""
    text = unicodedata.normalize("NFD", (text or "").replace("đ", "d").replace("Đ", "D"))
    text = "".join(c for c in text if unicodedata.category(c) != "Mn")
    return re.sub(r"[^a-z0-9]+", " ", text.lower()).strip()


def name_segments(name: str) -> list[str]:
    """Tên đã fold + đoạn ĐẦU (trước " - ", "–", "|", "·", "("). Các đoạn sau thường là chi nhánh/vị trí ("Phê La - Hồ
    Con Rùa", "C.Tao - Crescent Mall") nên không dùng để khớp — khớp vào đó là nhận ảnh của địa danh bên cạnh."""
    first = re.split(r"\s+[-–—]\s+|[|·()\[\]]", name or "", maxsplit=1)[0]
    out: list[str] = []
    for p in (name, first):
        f = fold(p)
        if f and f not in out:
            out.append(f)
    return out


def distinctive(phrase: str) -> bool:
    """Cụm có ≥ 2 từ, ≥ 9 ký tự (loại tên phường/đường ngắn như "Tân Định") và ít nhất một từ không chung chung."""
    tokens = phrase.split()
    return len(tokens) >= 2 and len(phrase) >= 9 and any(t not in GENERIC for t in tokens)


def label_match(place_name: str, labels: list[str]) -> bool:
    """Nhãn Wikidata (vi/en) trùng nguyên một đoạn tên quán sau khi fold, và đoạn đó đủ riêng."""
    segs = set(name_segments(place_name))
    for label in labels:
        f = fold(label)
        if f in segs and distinctive(f):
            return True
    return False


def phrase_in(place_name: str, text: str) -> bool:
    """Tên tệp/mô tả Commons chứa NGUYÊN cụm tên quán (đoạn đủ riêng), theo ranh giới từ."""
    hay = f" {fold(text)} "
    return any(distinctive(s) and f" {s} " in hay for s in name_segments(place_name))


def haversine_m(lat1: float, lng1: float, lat2: float, lng2: float) -> float:
    r = 6371000.0
    p1, p2 = math.radians(lat1), math.radians(lat2)
    dp, dl = p2 - p1, math.radians(lng2 - lng1)
    a = math.sin(dp / 2) ** 2 + math.cos(p1) * math.cos(p2) * math.sin(dl / 2) ** 2
    return 2 * r * math.asin(math.sqrt(a))


def commons_file(value: str) -> str | None:
    """Thẻ OSM `wikimedia_commons`/`image` → tên tệp Commons (không tiền tố "File:"); Category/URL khác → None."""
    v = (value or "").strip()
    if not v:
        return None
    if v.lower().startswith("file:"):
        return v[5:].strip() or None
    m = re.match(r"https?://commons\.(?:m\.)?wikimedia\.org/wiki/(?:File|Tập_tin):(.+)$", v, re.I)
    if m:
        return urllib.parse.unquote(m.group(1)).replace("_", " ").strip() or None
    m = re.match(r"https?://upload\.wikimedia\.org/wikipedia/commons/(?:thumb/)?[0-9a-f]/[0-9a-f]{2}/([^/]+)", v, re.I)
    if m:
        return urllib.parse.unquote(m.group(1)).replace("_", " ").strip() or None
    return None


def file_ok(title: str) -> bool:
    return not (BAD_NAME.search(title) or BAD_PLACE_NAME.search(title))


def image_key(title: str) -> str:
    """Tên tệp đầu ra ổn định theo tên tệp Commons (một tệp dùng chung cho mọi quán)."""
    return hashlib.sha1(title.encode("utf-8")).hexdigest()[:12]


def rank_candidates(cands: list[dict], per_place: int) -> list[dict]:
    """Bỏ trùng tệp, xếp osm > wikidata > geosearch rồi gần trước, lấy tối đa `per_place`."""
    best: dict[str, dict] = {}
    for c in cands:
        cur = best.get(c["title"])
        key = (VIA_RANK[c["via"]], c.get("dist", 0))
        if cur is None or key < (VIA_RANK[cur["via"]], cur.get("dist", 0)):
            best[c["title"]] = c
    return sorted(best.values(), key=lambda c: (VIA_RANK[c["via"]], c.get("dist", 0)))[:per_place]


class Grid:
    """Chỉ mục ô ~1 km cho tìm quán gần một toạ độ."""

    def __init__(self, places: list[dict]):
        self.cells: dict[tuple[int, int], list[dict]] = defaultdict(list)
        for p in places:
            self.cells[self._cell(p["lat"], p["lng"])].append(p)

    @staticmethod
    def _cell(lat: float, lng: float) -> tuple[int, int]:
        return int(math.floor(lat * 100)), int(math.floor(lng * 100))

    def near(self, lat: float, lng: float, radius_m: float) -> list[tuple[float, dict]]:
        cy, cx = self._cell(lat, lng)
        out = []
        for dy in (-1, 0, 1):
            for dx in (-1, 0, 1):
                for p in self.cells.get((cy + dy, cx + dx), []):
                    d = haversine_m(lat, lng, p["lat"], p["lng"])
                    if d <= radius_m:
                        out.append((d, p))
        return sorted(out, key=lambda x: x[0])


def wikidata_candidates(items: list[dict], grid: Grid) -> dict[str, list[dict]]:
    """Mục Wikidata (qid, lat, lng, labels, images) → external_id → ứng viên `wikidata`."""
    out: dict[str, list[dict]] = defaultdict(list)
    for it in items:
        for d, p in grid.near(it["lat"], it["lng"], WIKIDATA_RADIUS_M):
            limit = WIKIDATA_RADIUS_EAT_M if p["category"] in ("FOOD", "DRINK") else WIKIDATA_RADIUS_M
            if d <= limit and label_match(p["name"], it["labels"]):
                out[p["external_id"]] += [
                    {"title": t, "via": "wikidata", "dist": round(d), "qid": it["qid"]} for t in it["images"]
                ]
    return out


def osm_candidates(elements: list[dict], by_id: dict[str, dict], grid: Grid, items_by_qid: dict[str, dict]):
    """Phần tử Overpass có thẻ ảnh → external_id → ứng viên `osm`."""
    out: dict[str, list[dict]] = defaultdict(list)
    for el in elements:
        tags = el.get("tags") or {}
        lat = el.get("lat", (el.get("center") or {}).get("lat"))
        lng = el.get("lon", (el.get("center") or {}).get("lon"))
        place = by_id.get(f"osm:{el.get('type')}/{el.get('id')}")
        if place is None and lat is not None:
            name = fold(tags.get("name", ""))
            place = next((p for _, p in grid.near(lat, lng, OSM_NAME_RADIUS_M) if fold(p["name"]) == name), None)
        if place is None:
            continue
        titles = [t for t in (commons_file(tags.get("wikimedia_commons", "")), commons_file(tags.get("image", ""))) if t]
        item = items_by_qid.get((tags.get("wikidata") or "").strip())
        if item and haversine_m(item["lat"], item["lng"], place["lat"], place["lng"]) <= OSM_WIKIDATA_RADIUS_M:
            titles += item["images"]
        if titles:
            out[place["external_id"]] += [{"title": t, "via": "osm", "dist": 0} for t in titles]
    return out


def geosearch_pick(place: dict, hits: list[dict], named_only: bool = True) -> list[dict]:
    """Kết quả geosearch (title, dist, desc) → ứng viên `geosearch`; `named_only=False` (ứng viên tuyển chọn) giữ cả ảnh
    không khớp tên, khớp tên xếp trước."""
    out = []
    for h in hits:
        title = h["title"].removeprefix("File:")
        if not file_ok(title):
            continue
        named = phrase_in(place["name"], f"{title} {h.get('desc', '')}")
        if named or not named_only:
            out.append({"title": title, "via": "geosearch", "dist": round(h.get("dist", 0)), "named": named})
    return sorted(out, key=lambda c: (not c["named"], c["dist"]))


def parse_sparql(rows: list[dict]) -> list[dict]:
    """Dòng SPARQL (item, coord, image, vi?, en?) → mục gộp theo Q-id."""
    items: dict[str, dict] = {}
    for r in rows:
        qid = r["item"]["value"].rsplit("/", 1)[-1]
        m = re.match(r"Point\(([-\d.eE]+) ([-\d.eE]+)\)", r.get("coord", {}).get("value", ""))
        if not m:
            continue
        it = items.setdefault(qid, {"qid": qid, "lng": float(m[1]), "lat": float(m[2]), "labels": [], "images": []})
        for k in ("vi", "en"):
            v = (r.get(k) or {}).get("value")
            if v and v not in it["labels"]:
                it["labels"].append(v)
        img = urllib.parse.unquote(r["image"]["value"].rsplit("/", 1)[-1]).replace("_", " ")
        if img not in it["images"]:
            it["images"].append(img)
    return list(items.values())


# ── Mạng ───────────────────────────────────────────────────────────────────────────────────────


def bbox(places: list[dict], margin: float = 0.02) -> tuple[float, float, float, float]:
    lats = [p["lat"] for p in places]
    lngs = [p["lng"] for p in places]
    return min(lats) - margin, min(lngs) - margin, max(lats) + margin, max(lngs) + margin


def sparql_items(f: Fetcher, box: tuple[float, float, float, float]) -> list[dict]:
    s, w, n, e = box
    q = (
        "SELECT ?item ?coord ?image (SAMPLE(?lv) AS ?vi) (SAMPLE(?le) AS ?en) WHERE { SERVICE wikibase:box { "
        f'?item wdt:P625 ?coord . bd:serviceParam wikibase:cornerSouthWest "Point({w:.3f} {s:.3f})"^^geo:wktLiteral . '
        f'bd:serviceParam wikibase:cornerNorthEast "Point({e:.3f} {n:.3f})"^^geo:wktLiteral . }} '
        "?item wdt:P18 ?image . "
        'OPTIONAL { ?item rdfs:label ?lv FILTER(LANG(?lv)="vi") } OPTIONAL { ?item rdfs:label ?le FILTER(LANG(?le)="en") } '
        "} GROUP BY ?item ?coord ?image"
    )
    data = f.json(f"{SPARQL}?{urllib.parse.urlencode({'query': q, 'format': 'json'})}")
    if data is None:
        print("  SPARQL lỗi — bỏ nguồn wikidata cho vùng này", file=sys.stderr)
        return []
    return parse_sparql(data["results"]["bindings"])


def overpass_elements(f: Fetcher, iso: str) -> list[dict]:
    q = (
        f'[out:json][timeout:240];area["ISO3166-2"="{iso}"]->.a;'
        '(nwr(area.a)["name"]["wikidata"];nwr(area.a)["name"]["wikimedia_commons"];nwr(area.a)["name"]["image"];);'
        "out tags center;"
    )
    data = f.json(OVERPASS, urllib.parse.urlencode({"data": q}).encode())
    if data is None:
        print(f"  Overpass lỗi cho {iso} — bỏ nguồn osm cho vùng này", file=sys.stderr)
        return []
    return data.get("elements", [])


PACE = {"s": 6.0, "last": 0.0}


def geosearch(f: Fetcher, lat: float, lng: float) -> list[dict] | None:
    """`list=geosearch` (nhẹ: chỉ tên tệp + khoảng cách). Bản `generator=geosearch` kèm `extmetadata` bị Commons trả 429 liên
    tục (~5 lượt/phút, đo 2026-11-28) nên khớp tên chỉ dựa vào tên tệp; `imageinfo` chỉ gọi cho tệp đã khớp."""
    q = urllib.parse.urlencode(
        {
            "action": "query",
            "format": "json",
            "list": "geosearch",
            "gscoord": f"{lat}|{lng}",
            "gsradius": GEOSEARCH_RADIUS_M,
            "gsnamespace": 6,
            "gslimit": 50,
        }
    )
    url = f"{COMMONS}?{q}"
    if not (f.dir / f"{hashlib.sha1(url.encode()).hexdigest()}.json").exists():  # chỉ giãn nhịp khi thật sự gọi mạng
        import time

        time.sleep(max(0.0, PACE["last"] + PACE["s"] - time.monotonic()))
        PACE["last"] = time.monotonic()
    data = f.json(url)
    if data is None:
        return None
    return [{"title": h["title"], "dist": h.get("dist", 0)} for h in (data.get("query") or {}).get("geosearch", [])]


def commons_infos(f: Fetcher, titles: list[str]) -> dict[str, dict]:
    """Tên tệp → trang Commons có `imageinfo` (gọi gộp 40 tệp/lượt)."""
    out: dict[str, dict] = {}
    for i in range(0, len(titles), 40):
        batch = titles[i : i + 40]
        q = urllib.parse.urlencode(
            {
                "action": "query",
                "format": "json",
                "prop": "imageinfo",
                "titles": "|".join(f"File:{t}" for t in batch),
                "iiprop": "url|size|mime|extmetadata",
                "iiurlwidth": FETCH_WIDTH,
                "iiextmetadatafilter": "LicenseShortName|LicenseUrl|Artist|NonFree",
            }
        )
        data = f.json(f"{COMMONS}?{q}") or {}
        query = data.get("query") or {}
        alias = {n["to"]: n["from"] for n in query.get("normalized", [])}
        for page in (query.get("pages") or {}).values():
            title = alias.get(page.get("title"), page.get("title", "")).removeprefix("File:")
            if "missing" not in page:
                out[title] = page
                out[page.get("title", "").removeprefix("File:")] = page
    return out


# ── Ghi ảnh ─────────────────────────────────────────────────────────────────────────────────────


def write_images(raw: bytes, key: str) -> None:
    import io

    from PIL import Image, ImageOps

    img = crop_43(ImageOps.exif_transpose(Image.open(io.BytesIO(raw))).convert("RGB"))
    big = img.copy()
    big.thumbnail((MAX_SIDE, MAX_SIDE))
    thumb = img.copy()
    thumb.thumbnail((THUMB_SIDE, THUMB_SIDE))
    PUBLIC.mkdir(parents=True, exist_ok=True)
    big.save(PUBLIC / f"{key}.webp", "WEBP", quality=QUALITY)
    thumb.save(PUBLIC / f"{key}.thumb.webp", "WEBP", quality=QUALITY)


def load_places(regions: list[str]) -> dict[str, list[dict]]:
    out = {}
    for region in regions:
        path = DATA_DIR / f"places_{region}.json.gz"
        if path.exists():
            with gzip.open(path, "rt", encoding="utf-8") as fh:
                out[region] = json.load(fh)["pois"]
    return out


def contact_sheet(rows: list[tuple[dict, list[dict]]], path: Path) -> None:
    cards = []
    for place, photos in rows:
        imgs = "".join(
            f'<figure><img src="{html.escape(p["preview"])}" loading="lazy"><figcaption>{html.escape(p["via"])} · '
            f'{p.get("dist", 0)} m · {html.escape(p["license"])}<br>{html.escape(p["title"][:60])}</figcaption></figure>'
            for p in photos
        )
        cards.append(
            f'<section><h3>{html.escape(place["name"])} <small>{place["category"]} · '
            f'{html.escape(place.get("district") or "")}</small></h3><div class="row">{imgs}</div></section>'
        )
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(
        "<!doctype html><meta charset=utf-8><title>T-119 contact sheet</title><style>"
        "body{font:14px system-ui;margin:16px;background:#111;color:#eee}.row{display:flex;gap:8px;flex-wrap:wrap}"
        "figure{margin:0;width:240px}img{width:240px;height:180px;object-fit:cover}figcaption{font-size:11px;color:#aaa}"
        "h3{margin:16px 0 6px}small{color:#888;font-weight:normal}</style>"
        f"<h1>Ảnh tầng 2 ({len(rows)} quán)</h1>{''.join(cards)}",
        encoding="utf-8",
    )


# ── Chạy ────────────────────────────────────────────────────────────────────────────────────────


def gather(f: Fetcher, places: list[dict], iso: str, geo_cats: set[str], per_place: int) -> dict[str, list[dict]]:
    """Toàn bộ ứng viên đã xếp hạng cho một vùng (chưa kiểm license)."""
    by_id = {p["external_id"]: p for p in places}
    grid = Grid(places)
    items = sparql_items(f, bbox(places))
    print(f"  Wikidata: {len(items)} mục có toạ độ + ảnh trong khung")
    cands: dict[str, list[dict]] = defaultdict(list)
    for k, v in wikidata_candidates(items, grid).items():
        cands[k] += v
    elements = overpass_elements(f, iso)
    print(f"  OSM: {len(elements)} phần tử có thẻ wikidata/wikimedia_commons/image")
    for k, v in osm_candidates(elements, by_id, grid, {it["qid"]: it for it in items}).items():
        cands[k] += v
    targets = [p for p in places if p["category"] in geo_cats]
    print(f"  Commons geosearch: {len(targets)} quán ({', '.join(sorted(geo_cats)) or 'không'})")
    for i, p in enumerate(targets, 1):
        hits = geosearch(f, p["lat"], p["lng"])
        if hits:
            cands[p["external_id"]] += geosearch_pick(p, hits)
        if i % 100 == 0:
            print(f"    … {i}/{len(targets)}")
    return {k: rank_candidates(v, per_place * 3) for k, v in cands.items() if v}


def resolve(f: Fetcher, cands: dict[str, list[dict]], per_place: int, reasons: Counter) -> dict[str, list[dict]]:
    """Kiểm license/kích thước từng tệp; giữ tối đa `per_place` tệp đạt cho mỗi quán."""
    titles = sorted({c["title"] for v in cands.values() for c in v})
    infos = commons_infos(f, titles)
    verdict: dict[str, tuple[dict | None, str]] = {}
    for t in titles:
        page = infos.get(t)
        if not file_ok(t):
            verdict[t] = (None, "tên tệp giống logo/bản đồ")
        else:
            verdict[t] = evaluate_file(t, page) if page else (None, "không có trên Commons")
    out: dict[str, list[dict]] = {}
    for ext, v in cands.items():
        kept = []
        for c in v:
            entry, why = verdict[c["title"]]
            if entry is None:
                reasons[why.split(" ")[0] if why.startswith(("license", "định dạng", "rộng")) else why] += 1
                continue
            kept.append({**c, **entry})
            if len(kept) >= per_place:
                break
        if kept:
            out[ext] = kept
    return out


def run_tier2(args, f: Fetcher) -> int:
    regions = load_places(args.regions)
    manifest = {"version": 1, "places": {}}
    if MANIFEST.exists() and not args.refresh:
        manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))
    kept: dict[str, list[dict]] = manifest["places"]
    reasons: Counter = Counter()
    sheet_rows = []
    total = 0
    for region, places in regions.items():
        total += len(places)
        print(f"[{region}] {len(places)} quán")
        cands = gather(f, places, REGIONS[region], set(args.geosearch), args.per_place)
        found = resolve(f, cands, args.per_place, reasons)
        by_id = {p["external_id"]: p for p in places}
        print(f"  → {len(found)} quán có ảnh hợp lệ (ứng viên {len(cands)} quán)")
        for ext, photos in found.items():
            entries = []
            for ph in photos:
                key = image_key(ph["title"])
                if not args.dry_run and not (PUBLIC / f"{key}.webp").exists():
                    raw = f.blob(ph["download"])
                    if raw is None:
                        reasons["tải ảnh lỗi"] += 1
                        continue
                    write_images(raw, key)
                entries.append(
                    {
                        "file": f"{key}.webp",
                        "thumb": f"{key}.thumb.webp",
                        "author": ph["author"],
                        "license": ph["license"],
                        "license_url": ph["license_url"],
                        "source_url": ph["source_url"],
                        "via": ph["via"],
                    }
                )
            if entries:
                kept[ext] = entries
                sheet_rows.append((by_id[ext], [{**ph, "preview": ph["download"]} for ph in photos]))

    if not args.dry_run:
        MANIFEST.write_text(
            json.dumps({"version": 1, "places": dict(sorted(kept.items()))}, ensure_ascii=False, indent=1) + "\n",
            encoding="utf-8",
        )
        used = {e[k] for v in kept.values() for e in v for k in ("file", "thumb")}
        for orphan in sorted(PUBLIC.glob("*.webp")) if PUBLIC.is_dir() else []:
            if orphan.name not in used:  # ảnh do chính script này sinh nhưng manifest không còn trỏ tới
                orphan.unlink()
                print(f"  xoá ảnh mồ côi {orphan.name}")
    sheet = args.sheet or (args.cache_dir / "contact-sheet.html")
    contact_sheet(sorted(sheet_rows, key=lambda r: r[0]["category"]), sheet)

    via = Counter(e[0]["via"] for e in kept.values())
    size = sum(p.stat().st_size for p in PUBLIC.glob("*.webp")) if PUBLIC.is_dir() else 0
    print(
        f"\n{'(dry-run) ' if args.dry_run else ''}manifest {len(kept)} quán / {total} ({len(kept) / max(1, total):.2%}); "
        f"ảnh đầu theo nguồn: {dict(via)}; public/place-photos {size / 1e6:.1f} MB; contact sheet: {sheet}"
    )
    if reasons:
        print("loại: " + "; ".join(f"{k} {v}" for k, v in reasons.most_common()))
    if f.errors:
        print("lỗi mạng: " + "; ".join(f"{k} {v}" for k, v in f.errors.items()), file=sys.stderr)
    return 0


def run_curated(args, f: Fetcher) -> int:
    """Ứng viên cho quán tuyển chọn còn ô trống → curated-inbox/candidates/<id>/."""
    from curated_checklist import PUBLIC as CURATED_PUBLIC
    from curated_checklist import OUT, load, render

    entries = load()
    open_manifest = json.loads(MANIFEST.read_text(encoding="utf-8"))["places"] if MANIFEST.exists() else {}
    reasons: Counter = Counter()
    total = 0
    for e in entries:
        if all((CURATED_PUBLIC / p["file"]).exists() for p in e["photos"]):
            continue
        used = {(p.get("credit") or {}).get("source_url") for p in e["photos"]}
        place = {"name": e["name"], "lat": e["lat"], "lng": e["lng"], "category": e["category"]}
        cands = []
        for o in open_manifest.get(e.get("external_id") or "", []):
            title = urllib.parse.unquote(o["source_url"].rsplit("File:", 1)[-1]).replace("_", " ")
            cands.append({"title": title, "via": o["via"], "dist": 0, "named": True})
        hits = geosearch(f, e["lat"], e["lng"]) or []
        cands += geosearch_pick(place, hits, named_only=False)
        seen, ordered = set(), []
        for c in cands:
            if c["title"] not in seen:
                seen.add(c["title"])
                ordered.append(c)
        infos = commons_infos(f, [c["title"] for c in ordered])
        out_dir = CANDIDATES / e["id"]
        if out_dir.exists():
            shutil.rmtree(out_dir)  # thư mục do chính script này sinh (gitignore), dựng lại cho khớp lượt mới
        k = named = 0
        for c in ordered:
            page = infos.get(c["title"])
            entry, why = evaluate_file(c["title"], page) if page else (None, "không có trên Commons")
            if entry is None or entry["source_url"] in used:
                reasons[(why or "đã dùng").split(" ")[0]] += 1
                continue
            raw = None if args.dry_run else f.blob(entry["download"])
            if not args.dry_run and raw is None:
                reasons["tải ảnh lỗi"] += 1
                continue
            k += 1
            named += c["named"]
            if not args.dry_run:
                out_dir.mkdir(parents=True, exist_ok=True)
                (out_dir / f"{k}.jpg").write_bytes(raw)
                meta = {key: entry[key] for key in ("author", "license", "license_url", "source_url")}
                meta.update({"title": c["title"], "via": c["via"], "dist": c["dist"], "named": c["named"]})
                (out_dir / f"{k}.json").write_text(json.dumps(meta, ensure_ascii=False, indent=1), encoding="utf-8")
            if k >= args.max_candidates:
                break
        total += k
        print(f"  {e['id']:32s} {k} ứng viên ({named} khớp tên)")
    if not args.dry_run:
        OUT.write_text(render(entries), encoding="utf-8")
    print(f"\n{'(dry-run) ' if args.dry_run else ''}{total} ứng viên → {CANDIDATES.relative_to(ROOT)}; "
          f"duyệt ở {OUT.relative_to(ROOT)}")
    if reasons:
        print("loại: " + "; ".join(f"{k} {v}" for k, v in reasons.most_common()))
    return 0


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.splitlines()[0])
    ap.add_argument("--regions", default="hcm,hn", type=lambda s: [r for r in s.split(",") if r in REGIONS])
    ap.add_argument("--per-place", type=int, default=2, help="số ảnh tối đa mỗi quán (trang chi tiết)")
    ap.add_argument("--geosearch", default="", type=lambda s: [c for c in s.split(",") if c],
                    help="loại quán chạy Commons geosearch (1 lượt/quán, chậm vì 429), vd SIGHTSEEING; rỗng = tắt")
    ap.add_argument("--pace", type=float, default=6.0, help="giây giữa hai lượt geosearch (Commons giới hạn rất chặt)")
    ap.add_argument("--curated-candidates", action="store_true", help="đề xuất ảnh cho quán tuyển chọn")
    ap.add_argument("--max-candidates", type=int, default=6)
    ap.add_argument("--dry-run", action="store_true", help="không tải ảnh, không ghi manifest")
    ap.add_argument("--refresh", action="store_true", help="dựng lại manifest từ đầu (mặc định gộp vào bản cũ)")
    ap.add_argument("--cache-dir", type=Path, default=DEFAULT_CACHE)
    ap.add_argument("--sheet", type=Path, help="đường dẫn contact sheet HTML")
    args = ap.parse_args()
    try:
        import PIL  # noqa: F401
    except ImportError:
        print("Thiếu Pillow: sudo pacman -S python-pillow (hoặc venv + pip install pillow)", file=sys.stderr)
        return 1
    PACE["s"] = args.pace
    f = Fetcher(args.cache_dir)
    return run_curated(args, f) if args.curated_candidates else run_tier2(args, f)


if __name__ == "__main__":
    sys.exit(main())
