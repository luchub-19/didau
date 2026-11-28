"""T-118: phần logic thuần của `scripts/brand_images.py` (lọc license/tệp, chọn P18, bỏ phiếu Q-id, chọn thương hiệu,
cắt 4:3). Không gọi mạng; script thật chạy tay."""

import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPT = Path(__file__).resolve().parents[3] / "scripts" / "brand_images.py"


@pytest.fixture(scope="module")
def bi():
    spec = importlib.util.spec_from_file_location("brand_images", SCRIPT)
    module = importlib.util.module_from_spec(spec)
    sys.modules["brand_images"] = module
    spec.loader.exec_module(module)
    return module


def _info(mime="image/jpeg", width=1600, lic="CC BY-SA 4.0", non_free="", artist="<a href='x'>Ai đó</a>"):
    return {
        "imageinfo": [
            {
                "mime": mime,
                "width": width,
                "thumburl": "https://upload.wikimedia.org/t.jpg",
                "descriptionurl": "https://commons.wikimedia.org/wiki/File:X.jpg",
                "extmetadata": {
                    "LicenseShortName": {"value": lic},
                    "NonFree": {"value": non_free},
                    "Artist": {"value": artist},
                    "LicenseUrl": {"value": "https://creativecommons.org/licenses/by-sa/4.0"},
                },
            }
        ]
    }


@pytest.mark.parametrize(
    "lic", ["CC0", "Public domain", "CC BY 4.0", "CC BY-SA 3.0", "CC-BY-SA-2.0", "PD-self"]
)
def test_license_ok_accepts_free(bi, lic: str) -> None:
    assert bi.license_ok(lic)


@pytest.mark.parametrize(
    "lic", ["CC BY-NC 4.0", "CC BY-ND 2.0", "CC BY-NC-SA 3.0", "GFDL", "Fair use", "", "All rights reserved"]
)
def test_license_ok_rejects_restricted(bi, lic: str) -> None:
    assert not bi.license_ok(lic)


def test_license_ok_rejects_non_free_flag(bi) -> None:
    assert not bi.license_ok("CC BY 4.0", "true")


def test_evaluate_file_accepts_and_strips_credit(bi) -> None:
    entry, why = bi.evaluate_file("KFC Murphy.jpg", _info())
    assert why == ""
    assert entry["author"] == "Ai đó"  # bỏ thẻ HTML
    assert entry["license"] == "CC BY-SA 4.0"
    assert entry["download"] == "https://upload.wikimedia.org/t.jpg"
    assert entry["source_url"].startswith("https://commons.wikimedia.org/")


@pytest.mark.parametrize(
    ("title", "info", "needle"),
    [
        ("Highlands Coffee logo.png", _info(), "logo"),
        ("Brand.svg", _info(), "logo"),
        ("Shop.jpg", _info(mime="image/svg+xml"), "định dạng"),
        ("Shop.jpg", _info(mime="image/gif"), "định dạng"),
        ("Shop.jpg", _info(width=640), "rộng"),
        ("Shop.jpg", _info(lic="CC BY-NC 4.0"), "license"),
        ("Shop.jpg", _info(non_free="true"), "license"),
    ],
)
def test_evaluate_file_rejects(bi, title: str, info: dict, needle: str) -> None:
    entry, why = bi.evaluate_file(title, info)
    assert entry is None and needle in why


def test_evaluate_file_without_artist_credits_commons(bi) -> None:
    entry, _ = bi.evaluate_file("Shop.jpg", _info(artist=""))
    assert entry["author"] == "Wikimedia Commons"


def test_pick_p18_prefers_preferred_and_drops_deprecated(bi) -> None:
    def claim(value, rank="normal"):
        return {"rank": rank, "mainsnak": {"datavalue": {"value": value}}}

    claims = [claim("a.jpg"), claim("old.jpg", "deprecated"), claim("best.jpg", "preferred"), claim({"x": 1})]
    assert bi.pick_p18(claims) == ["best.jpg", "a.jpg"]
    assert bi.pick_p18([]) == []


def test_vote_qids_majority_and_ignores_bad(bi) -> None:
    bk = lambda s: s.lower().replace(" ", "-") if s else None  # noqa: E731
    els = [
        {"tags": {"brand": "Phuc Long", "brand:wikidata": "Q1"}},
        {"tags": {"brand": "Phuc Long", "brand:wikidata": "Q1"}},
        {"tags": {"brand": "Phuc Long", "brand:wikidata": "Q2"}},
        {"tags": {"brand": "KFC", "brand:wikidata": "not-a-qid"}},
        {"tags": {"brand:wikidata": "Q3"}},
    ]
    assert bi.vote_qids(els, bk) == {"phuc-long": "Q1"}


def test_brands_from_places_threshold_and_name(bi) -> None:
    places = (
        [{"brand_key": "kfc", "brand": "KFC"}] * 3
        + [{"brand_key": "kfc", "brand": "K.F.C"}]
        + [{"brand_key": "solo", "brand": "Solo"}] * 2
        + [{"name": "no brand"}]
    )
    assert bi.brands_from_places(places, 3) == {"kfc": {"name": "KFC", "count": 4}}
    assert set(bi.brands_from_places(places, 2)) == {"kfc", "solo"}


def test_crop_43_ratio(bi) -> None:
    Image = pytest.importorskip("PIL.Image")
    for size in [(1600, 600), (600, 1600), (1200, 900)]:
        w, h = bi.crop_43(Image.new("RGB", size)).size
        assert abs(w / h - 4 / 3) < 0.01
