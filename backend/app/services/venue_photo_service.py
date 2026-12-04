"""Live Venue Photo Resolver (cached in-memory, free, zero API keys required).

Resolves real venue / brand photos for any place in HCM & HN (e.g. Haidilao Hot Pot,
Trung Nguyên E-coffee, Galaxy Cinema, AEON Mall, Chợ Bến Thành, GoGi House, Phúc Long...)
using:
1. Wikipedia (VI + EN) pageimages API (exact venue/brand articles -> crisp real photos)
2. Wikimedia Commons File search API (real uploaded venue/storefront/food photos)
3. Automatic branch-suffix stripping (e.g. "Haidilao Hot Pot Nowzone" -> "Haidilao Hot Pot" -> "Haidilao")
"""

from __future__ import annotations

import logging
import re
import unicodedata
from typing import Any

import httpx

logger = logging.getLogger(__name__)

_CACHE: dict[str, dict[str, str | None]] = {}
_CACHE_MAX = 2000
_TIMEOUT = 4.5
_USER_AGENT = "TripperHangoutPlanner/1.0 (https://github.com/From-haven/Hangout-planner)"

_BAD_EXTENSIONS = (".svg", ".pdf", ".ogg", ".ogv", ".webm", ".tif", ".tiff", ".djvu")
_BAD_TITLE_HINTS = ("logo", "icon", "flag", "map", "locator", "coat of arms", "seal", "diagram")


def _norm_key(name: str) -> str:
    s = unicodedata.normalize("NFD", name.lower())
    s = "".join(ch for ch in s if unicodedata.category(ch) != "Mn")
    s = s.replace("đ", "d")
    return re.sub(r"[^a-z0-9]+", " ", s).strip()


def _candidate_queries(name: str) -> list[str]:
    clean = re.sub(r"\s*[-–—|•(].*$", "", name).strip()
    clean = re.sub(r"\s+", " ", clean)
    queries: list[str] = []
    if name.strip():
        queries.append(name.strip())
    if clean and clean.lower() != name.strip().lower():
        queries.append(clean)

    # Strip common HCM/HN branch & district suffixes (Nowzone, Crescent Mall, Quan 1, Kinh Duong Vuong, etc.)
    words = clean.split()
    if len(words) >= 3:
        queries.append(" ".join(words[:3]))
    if len(words) >= 2:
        queries.append(" ".join(words[:2]))
    if len(words) >= 1 and len(words[0]) >= 4:
        queries.append(words[0])

    # Deduplicate preserving order
    seen: set[str] = set()
    out: list[str] = []
    for q in queries:
        k = q.lower()
        if k not in seen and len(k) >= 3:
            seen.add(k)
            out.append(q)
    return out


def _is_usable_photo_url(url: str, title: str = "") -> bool:
    low_url = url.lower()
    if any(low_url.endswith(ext) or f"{ext}/" in low_url for ext in _BAD_EXTENSIONS):
        return False
    low_title = title.lower()
    if any(bad in low_title for bad in _BAD_TITLE_HINTS):
        return False
    return low_url.startswith(("http://", "https://"))


async def _fetch_wikipedia_photo(client: httpx.AsyncClient, lang: str, query: str) -> dict[str, str | None] | None:
    try:
        resp = await client.get(
            f"https://{lang}.wikipedia.org/w/api.php",
            params={
                "action": "query",
                "generator": "search",
                "gsrsearch": query,
                "gsrlimit": 3,
                "prop": "pageimages",
                "piprop": "thumbnail",
                "pithumbsize": 640,
                "format": "json",
                "origin": "*",
            },
        )
        if resp.status_code != 200:
            return None
        data: dict[str, Any] = resp.json()
        pages = list((data.get("query") or {}).get("pages", {}).values())
        pages.sort(key=lambda p: p.get("index", 99))
        for page in pages:
            thumb = (page.get("thumbnail") or {}).get("source")
            title = str(page.get("title") or "")
            if thumb and _is_usable_photo_url(thumb, title):
                return {
                    "url": thumb,
                    "source": f"Wikipedia ({lang.upper()})",
                    "title": title,
                }
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return None
    return None


async def _fetch_commons_photo(client: httpx.AsyncClient, query: str) -> dict[str, str | None] | None:
    try:
        resp = await client.get(
            "https://commons.wikimedia.org/w/api.php",
            params={
                "action": "query",
                "generator": "search",
                "gsrnamespace": 6,
                "gsrsearch": f"{query} filetype:bitmap",
                "gsrlimit": 5,
                "prop": "imageinfo",
                "iiprop": "url|mime",
                "iiurlwidth": 640,
                "format": "json",
                "origin": "*",
            },
        )
        if resp.status_code != 200:
            return None
        data: dict[str, Any] = resp.json()
        pages = list((data.get("query") or {}).get("pages", {}).values())
        pages.sort(key=lambda p: p.get("index", 99))
        for page in pages:
            title = str(page.get("title") or "")
            info_list = page.get("imageinfo") or []
            if not info_list:
                continue
            info = info_list[0]
            mime = str(info.get("mime") or "").lower()
            if mime not in ("image/jpeg", "image/png", "image/webp"):
                continue
            thumb = info.get("thumburl") or info.get("url")
            if thumb and _is_usable_photo_url(str(thumb), title):
                return {
                    "url": str(thumb),
                    "source": "Wikimedia Commons",
                    "title": title.replace("File:", ""),
                }
    except (httpx.HTTPError, ValueError, KeyError, TypeError):
        return None
    return None


async def resolve_venue_photo(name: str, city: str | None = None) -> dict[str, str | None]:
    """Return {'url': str | None, 'source': str | None, 'title': str | None} with in-memory caching."""
    key = _norm_key(name)
    if not key:
        return {"url": None, "source": None, "title": None}

    if key in _CACHE:
        return _CACHE[key]

    queries = _candidate_queries(name)
    city_hint = "Ho Chi Minh" if city == "HCM" else "Hanoi" if city == "HN" else "Vietnam"
    result: dict[str, str | None] = {"url": None, "source": None, "title": None}

    try:
        async with httpx.AsyncClient(
            timeout=_TIMEOUT,
            headers={"User-Agent": _USER_AGENT},
            follow_redirects=True,
        ) as client:
            # 1. Try Commons directly with venue name (best for real storefronts & food photos)
            for q in queries[:3]:
                hit = await _fetch_commons_photo(client, q)
                if hit:
                    result = hit
                    break

            # 2. Try Wikipedia VI -> EN (best for chains like Haidilao, Trung Nguyên, Galaxy Cinema, AEON Mall)
            if not result["url"]:
                for q in queries[:3]:
                    hit = await _fetch_wikipedia_photo(client, "vi", q)
                    if hit:
                        result = hit
                        break
                    hit = await _fetch_wikipedia_photo(client, "en", q)
                    if hit:
                        result = hit
                        break

            # 3. Last try: core name + city hint on Commons
            if not result["url"] and queries:
                hit = await _fetch_commons_photo(client, f"{queries[-1]} {city_hint}")
                if hit:
                    result = hit
    except (httpx.HTTPError, ValueError, KeyError, TypeError) as exc:
        logger.debug("Venue photo lookup failed for %s: %s", name, exc)

    if len(_CACHE) >= _CACHE_MAX:
        _CACHE.clear()
    _CACHE[key] = result
    return result
