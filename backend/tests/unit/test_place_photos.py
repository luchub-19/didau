"""T-119: phần logic thuần của `scripts/place_photos.py` (khớp tên chặt, thẻ OSM → tệp Commons, xếp hạng
ứng viên, Wikidata/OSM/geosearch → ứng viên) và `scripts/curated_images.py` (`--keep`, xếp ô). Không gọi
mạng; script thật chạy tay."""

import importlib.util
import sys
from pathlib import Path

import pytest

SCRIPTS = Path(__file__).resolve().parents[3] / "scripts"


def _load(name):
    sys.path.insert(0, str(SCRIPTS))
    spec = importlib.util.spec_from_file_location(name, SCRIPTS / f"{name}.py")
    module = importlib.util.module_from_spec(spec)
    sys.modules[name] = module
    spec.loader.exec_module(module)
    return module


@pytest.fixture(scope="module")
def pp():
    return _load("place_photos")


@pytest.fixture(scope="module")
def ci():
    return _load("curated_images")  # import được cả khi thiếu Pillow (chỉ main() cần)


def _place(name, lat=10.78, lng=106.69, cat="SIGHTSEEING", ext="osm:way/1"):
    return {"name": name, "lat": lat, "lng": lng, "category": cat, "external_id": ext}


# ── khớp tên ────────────────────────────────────────────────────────────────────────────────


def test_fold_bo_dau_va_d(pp):
    assert pp.fold("Công viên Tao Đàn!") == "cong vien tao dan"


def test_name_segments_chi_ca_ten_va_doan_dau(pp):
    assert pp.name_segments("Phê La - Hồ Con Rùa") == ["phe la ho con rua", "phe la"]
    assert pp.name_segments("BanTianYao·Vạn Hạnh Mall") == ["bantianyao van hanh mall", "bantianyao"]
    assert pp.name_segments("Crescent Mall") == ["crescent mall"]


def test_label_match_trung_nguyen_ten(pp):
    assert pp.label_match("Công viên Tao Đàn", ["Công viên Tao Đàn"])
    assert pp.label_match("War Remnants Museum", ["Bảo tàng Chứng tích", "War Remnants Museum"])
    assert pp.label_match(
        "Bảo tàng Lịch sử Thành phố Hồ Chí Minh - History Museum in HCMC",
        ["Bảo tàng Lịch sử Thành phố Hồ Chí Minh"],
    )


@pytest.mark.parametrize(
    "name,label",
    [
        ("Phê La - Hồ Con Rùa", "Hồ Con Rùa"),  # quán đặt tên theo địa danh bên cạnh
        ("C.Tao Chinese Restaurant - Crescent Mall", "Crescent Mall"),  # quán trong mall
        ("Soul Ben Thanh", "Chợ Bến Thành"),  # khớp lỏng theo từ
        ("Tan Dinh", "Tân Định"),  # 1 cụm 2 từ nhưng < 8 ký tự
        ("Công viên", "Công viên"),  # toàn từ chung chung
    ],
)
def test_label_match_loai_khop_long(pp, name, label):
    assert not pp.label_match(name, [label])


def test_phrase_in_can_nguyen_cum_theo_ranh_gioi_tu(pp):
    assert pp.phrase_in("Công viên Tao Đàn", "File:Tao Dan Park Cong vien Tao Dan 2019.jpg")
    assert not pp.phrase_in("Công viên Tao Đàn", "File:Cong vien Le Van Tam.jpg")
    assert not pp.phrase_in("Chùa Ông", "File:Chua Ong Bac.jpg")  # cụm quá ngắn/chung chung


def test_commons_file_tu_the_osm(pp):
    assert pp.commons_file("File:Ben Thanh.jpg") == "Ben Thanh.jpg"
    assert pp.commons_file("https://commons.wikimedia.org/wiki/File:Ben_Thanh%20A.jpg") == "Ben Thanh A.jpg"
    url = "https://upload.wikimedia.org/wikipedia/commons/thumb/a/ab/Tao_Dan.jpg/320px-Tao_Dan.jpg"
    assert pp.commons_file(url) == "Tao Dan.jpg"
    assert pp.commons_file("Category:Ben Thanh Market") is None
    assert pp.commons_file("https://lh3.googleusercontent.com/x.jpg") is None
    assert pp.commons_file("") is None


def test_file_ok_loai_logo_ban_do_menu(pp):
    assert pp.file_ok("Tao Dan Park.jpg")
    for bad in ("KFC logo.png", "Map of District 1.png", "Com Minh Nhat menu page 1.jpg", "x.svg"):
        assert not pp.file_ok(bad)


def test_image_key_on_dinh(pp):
    assert pp.image_key("A.jpg") == pp.image_key("A.jpg")
    assert len(pp.image_key("A.jpg")) == 12 and pp.image_key("A.jpg") != pp.image_key("B.jpg")


def test_rank_candidates_bo_trung_va_uu_tien_osm(pp):
    cands = [
        {"title": "B.jpg", "via": "geosearch", "dist": 5},
        {"title": "A.jpg", "via": "wikidata", "dist": 40},
        {"title": "A.jpg", "via": "osm", "dist": 0},
        {"title": "C.jpg", "via": "wikidata", "dist": 10},
    ]
    got = pp.rank_candidates(cands, 2)
    assert [(c["title"], c["via"]) for c in got] == [("A.jpg", "osm"), ("C.jpg", "wikidata")]


# ── nguồn ứng viên ──────────────────────────────────────────────────────────────────────────


def test_wikidata_candidates_khop_ten_va_khoang_cach(pp):
    park = _place("Công viên Tao Đàn", ext="osm:way/1")
    cafe = _place("Công viên Tao Đàn", lat=10.7806, cat="DRINK", ext="ovt:2")  # ~67 m, FOOD/DRINK ≤ 60 m
    far = _place("Công viên Tao Đàn", lat=10.782, ext="ovt:3")  # ~220 m
    grid = pp.Grid([park, cafe, far])
    items = [{"qid": "Q1", "lat": 10.78, "lng": 106.69, "labels": ["Công viên Tao Đàn"], "images": ["T.jpg"]}]
    got = pp.wikidata_candidates(items, grid)
    assert set(got) == {"osm:way/1"}
    assert got["osm:way/1"][0] == {"title": "T.jpg", "via": "wikidata", "dist": 0, "qid": "Q1"}


def test_osm_candidates_theo_id_ten_va_loai_qid_thuong_hieu(pp):
    a = _place("Vạn Hạnh Mall", ext="osm:way/10")
    b = _place("Diamond Plaza", lat=10.781, ext="ovt:b")
    c = _place("Bách Hóa XANH", lat=10.79, ext="osm:node/30")
    by_id = {p["external_id"]: p for p in (a, b, c)}
    elements = [
        {"type": "way", "id": 10, "tags": {"name": "Vạn Hạnh Mall", "wikimedia_commons": "File:VHM.jpg"}},
        # khớp theo tên ≤ 80 m (snapshot giữ id Overture)
        {"type": "node", "id": 20, "lat": 10.7811, "lon": 106.69,
         "tags": {"name": "Diamond Plaza", "wikidata": "Q5"}},
        # Q-id thương hiệu: mục Wikidata nằm xa (trụ sở) → không lấy ảnh
        {"type": "node", "id": 30, "lat": 10.79, "lon": 106.69,
         "tags": {"name": "Bách Hóa XANH", "wikidata": "Q9"}},
        {"type": "node", "id": 40, "lat": 10.0, "lon": 106.0, "tags": {"name": "Không khớp", "image": "File:Z.jpg"}},
    ]
    items = {
        "Q5": {"qid": "Q5", "lat": 10.781, "lng": 106.69, "images": ["DP.jpg"]},
        "Q9": {"qid": "Q9", "lat": 10.85, "lng": 106.75, "images": ["BHX hq.jpg"]},
    }
    got = pp.osm_candidates(elements, by_id, pp.Grid([a, b, c]), items)
    assert {k: [x["title"] for x in v] for k, v in got.items()} == {
        "osm:way/10": ["VHM.jpg"],
        "ovt:b": ["DP.jpg"],
    }


def test_geosearch_pick(pp):
    p = _place("Công viên Tao Đàn")
    hits = [
        {"title": "File:Tao Dan Park.jpg", "dist": 30, "desc": "Công viên Tao Đàn buổi sáng"},
        {"title": "File:Street near park.jpg", "dist": 10, "desc": ""},
        {"title": "File:Map of Tao Dan Park.png", "dist": 5, "desc": "Công viên Tao Đàn"},
    ]
    named = pp.geosearch_pick(p, hits)
    assert [c["title"] for c in named] == ["Tao Dan Park.jpg"]
    every = pp.geosearch_pick(p, hits, named_only=False)
    assert [c["title"] for c in every] == ["Tao Dan Park.jpg", "Street near park.jpg"]  # khớp tên trước


def test_parse_sparql_gop_theo_qid(pp):
    rows = [
        {"item": {"value": "http://www.wikidata.org/entity/Q1"}, "coord": {"value": "Point(106.69 10.78)"},
         "image": {"value": "http://commons.wikimedia.org/wiki/Special:FilePath/Tao%20Dan_Park.jpg"},
         "vi": {"value": "Công viên Tao Đàn"}},
        {"item": {"value": "http://www.wikidata.org/entity/Q1"}, "coord": {"value": "Point(106.69 10.78)"},
         "image": {"value": "http://commons.wikimedia.org/wiki/Special:FilePath/B.jpg"},
         "en": {"value": "Tao Dan Park"}},
        {"item": {"value": "http://www.wikidata.org/entity/Q2"}, "coord": {"value": "bad"},
         "image": {"value": "x/C.jpg"}},
    ]
    got = pp.parse_sparql(rows)
    assert got == [{"qid": "Q1", "lat": 10.78, "lng": 106.69, "labels": ["Công viên Tao Đàn", "Tao Dan Park"],
                    "images": ["Tao Dan Park.jpg", "B.jpg"]}]


# ── curated_images --keep ───────────────────────────────────────────────────────────────────


def test_parse_keep(ci):
    assert ci.parse_keep(["a=1,3", "b=2", "a=3,4"]) == {"a": [1, 3, 4], "b": [2]}
    for bad in ("a", "=1", "a="):
        with pytest.raises(ValueError):
            ci.parse_keep([bad])


def test_assign_slots_bia_truoc_bo_o_da_co(ci):
    photos = [
        {"file": "x-1.webp", "kind": "dish"},
        {"file": "x-2.webp", "kind": "cover"},
        {"file": "x-3.webp", "kind": "view"},
    ]
    assert ci.assign_slots(photos, set(), [5, 2, 9, 7]) == [(1, 5), (0, 2), (2, 9)]
    assert ci.assign_slots(photos, {"x-2.webp"}, [4]) == [(0, 4)]
    assert ci.assign_slots(photos, {"x-1.webp", "x-2.webp", "x-3.webp"}, [1]) == []
