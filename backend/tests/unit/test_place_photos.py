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


# ── Mapillary (M1): bộ lọc thuần, không gọi mạng ────────────────────────────────────────────

NOW = 1_800_000_000_000  # ms, cố định để điểm "độ mới" không đổi theo ngày chạy
PLACE = {"name": "Quán thử", "lat": 10.7700, "lng": 106.7000, "category": "FOOD", "external_id": "osm:node/9"}
M_PER_DEG_LAT = 111_320


def _img(dlat_m, dlng_m=0.0, *, compass, id="1", seq="s1", pano=False, thumb="https://x/t.jpg", captured=NOW, creator="alice", quality=0.6, computed=None):
    """Ảnh Mapillary đặt cách quán (dlat_m mét về phía Bắc, dlng_m mét về phía Đông)."""
    import math

    lat = PLACE["lat"] + dlat_m / M_PER_DEG_LAT
    lng = PLACE["lng"] + dlng_m / (M_PER_DEG_LAT * math.cos(math.radians(PLACE["lat"])))
    return {
        "id": id,
        "sequence": seq,
        "geometry": {"type": "Point", "coordinates": [lng, lat]},
        "compass_angle": compass,
        "is_pano": pano,
        "captured_at": captured,
        "creator": {"username": creator},
        "thumb_1024_url": thumb,
        "quality_score": quality,
        **({} if computed is None else {"computed_compass_angle": computed}),
    }


def test_bearing_va_angle_diff(pp):
    assert pp.bearing_deg(0, 0, 1, 0) == pytest.approx(0)
    assert pp.bearing_deg(0, 0, 0, 1) == pytest.approx(90)
    assert pp.bearing_deg(0, 0, -1, 0) == pytest.approx(180)
    assert pp.angle_diff(350, 10) == 20
    assert pp.angle_diff(0, 180) == 180
    assert pp.angle_diff(90, 90) == 0


def test_mly_bbox_bao_quanh_quan(pp):
    w, s, e, n = (float(x) for x in pp.mly_bbox(PLACE["lat"], PLACE["lng"]).split(","))
    assert w < PLACE["lng"] < e and s < PLACE["lat"] < n
    assert (n - s) * M_PER_DEG_LAT == pytest.approx(100, abs=1)  # ±50 m


def test_mly_filter_giu_anh_nhin_ve_quan(pp):
    # ảnh ở 20 m phía Nam quán, quay về Bắc (0°) → nhìn thẳng vào quán
    got = pp.mly_filter(PLACE, [_img(-20, compass=0)], NOW)
    assert len(got) == 1
    assert got[0]["dist"] == pytest.approx(20, abs=0.5)
    assert got[0]["diff"] == pytest.approx(0, abs=1)
    assert got[0]["author"] == "alice"


@pytest.mark.parametrize(
    "image",
    [
        _img(-20, compass=0, pano=True),  # 360° bị loại
        _img(-20, compass=None),  # thiếu hướng
        _img(-20, compass=180),  # quay lưng lại quán
        _img(-20, compass=60),  # lệch 60° > 45°
        _img(-3, compass=0),  # quá gần (< 5 m)
        _img(-80, compass=0),  # quá xa (> 50 m)
        _img(-20, compass=0, thumb=None),  # không có thumb để tải
        {**_img(-20, compass=0), "geometry": None},  # thiếu toạ độ
    ],
)
def test_mly_filter_loai(pp, image):
    assert pp.mly_filter(PLACE, [image], NOW) == []


def test_mly_filter_bien_45_do_va_5_50_m(pp):
    # đúng biên: lệch 40° và cách 6 m / 48 m vẫn giữ
    assert len(pp.mly_filter(PLACE, [_img(-6, compass=40, id="a"), _img(-48, compass=-40 % 360, id="b")], NOW)) == 2


def test_mly_filter_huong_dong_tay(pp):
    # ảnh ở phía Tây quán 25 m, quay về Đông (90°) thì nhìn về quán; quay về Nam (180°) thì không
    assert len(pp.mly_filter(PLACE, [_img(0, -25, compass=90)], NOW)) == 1
    assert pp.mly_filter(PLACE, [_img(0, -25, compass=180)], NOW) == []


def test_mly_daytime_gio_viet_nam(pp):
    def at(h, m=0):  # ms của h:m giờ VN (UTC+7) ngày 2026-12-04
        return (1_796_342_400 + ((h - 7) * 60 + m) * 60) * 1000  # 1 796 342 400 s = 2026-12-04 00:00 UTC

    assert pp.mly_daytime(at(8)) and pp.mly_daytime(at(12)) and pp.mly_daytime(at(16, 59))
    assert not pp.mly_daytime(at(17)) and not pp.mly_daytime(at(7, 59)) and not pp.mly_daytime(at(1)) and not pp.mly_daytime(at(19))
    assert not pp.mly_daytime(None)  # không rõ ngày chụp = loại


def test_mly_filter_chat_luong_va_ban_ngay(pp):
    night = (1_796_342_400 + 18 * 3600) * 1000  # 01:00 giờ VN
    assert pp.mly_filter(PLACE, [_img(-20, compass=0, captured=night)], NOW) == []  # ban đêm
    assert pp.mly_filter(PLACE, [_img(-20, compass=0, quality=0.39)], NOW) == []  # dưới ngưỡng
    assert len(pp.mly_filter(PLACE, [_img(-20, compass=0, quality=0.4)], NOW)) == 1
    assert pp.mly_filter(PLACE, [{**_img(-20, compass=0), "quality_score": None}], NOW) == []  # thiếu điểm = loại
    assert pp.mly_filter(PLACE, [_img(-20, compass=0, captured=None)], NOW) == []


def test_mly_filter_uu_tien_computed_compass(pp):
    # compass_angle ghi quay lưng, computed_compass_angle (đã hiệu chỉnh) nhìn về quán → giữ
    assert len(pp.mly_filter(PLACE, [_img(-20, compass=180, computed=0)], NOW)) == 1
    assert pp.mly_filter(PLACE, [_img(-20, compass=0, computed=180)], NOW) == []


def test_mly_score_thu_tu(pp):
    ideal = pp.mly_score(20, 0, NOW, NOW)
    assert ideal == pytest.approx(1.0)
    assert pp.mly_score(20, 30, NOW, NOW) < ideal  # lệch hướng
    assert pp.mly_score(45, 0, NOW, NOW) < ideal  # xa
    assert pp.mly_score(20, 0, NOW - 10 * 365 * 86400 * 1000, NOW) < ideal  # cũ
    assert pp.mly_score(20, 0, None, NOW) < ideal  # không rõ ngày = coi như cũ
    assert pp.mly_score(20, 0, NOW, NOW, quality=0.5) < ideal  # chất lượng Mapillary thấp hơn
    assert 0 <= pp.mly_score(50, 45, None, NOW) <= 1


def test_mly_pick_xep_diem_mot_anh_moi_chuoi(pp):
    images = [
        _img(-20, compass=30, id="b", seq="s1"),  # kém hơn "a" cùng chuỗi → bị bỏ
        _img(-20, compass=0, id="a", seq="s1"),
        _img(-25, compass=10, id="c", seq="s2"),
        _img(-30, compass=20, id="d", seq="s3"),
    ]
    got = pp.mly_pick(PLACE, images, 3, NOW)
    assert [c["id"] for c in got] == ["a", "c", "d"]
    assert [c["id"] for c in pp.mly_pick(PLACE, images, 2, NOW)] == ["a", "c"]
    assert pp.mly_pick(PLACE, [], 3, NOW) == []


def test_mly_pick_hoa_diem_on_dinh_theo_id(pp):
    images = [_img(-20, compass=0, id="9", seq="x"), _img(-20, compass=0, id="2", seq="y")]
    assert [c["id"] for c in pp.mly_pick(PLACE, images, 2, NOW)] == ["2", "9"]


def test_mly_meta_ghi_cong(pp):
    c = pp.mly_pick(PLACE, [_img(-20, compass=0, id="123", creator="bob")], 1, NOW)[0]
    meta = pp.mly_meta(c)
    assert meta["author"] == "bob"
    assert meta["license"] == "CC BY-SA 4.0"
    assert meta["license_url"] == "https://creativecommons.org/licenses/by-sa/4.0/"
    assert meta["source_url"] == "https://www.mapillary.com/app/?pKey=123"
    assert meta["via"] == "mapillary" and meta["named"] is False and meta["dist"] == 20
    assert pp.VIA_RANK["mapillary"] > pp.VIA_RANK["geosearch"]  # xếp sau mọi nguồn Commons


def test_source_credit_mapillary_vs_commons(ci):
    mly = {"author": "u", "license": "CC BY-SA 4.0", "license_url": "l", "source_url": "https://www.mapillary.com/app/?pKey=1", "via": "mapillary"}
    com = {"author": "a", "license": "CC0", "license_url": None, "source_url": "https://commons.wikimedia.org/wiki/File:A.jpg", "via": "osm"}
    assert (ci.source_of(mly), ci.source_of(com)) == ("mapillary", "commons")
    assert ci.credit_of(mly) == {"author": "u", "license": "CC BY-SA 4.0", "license_url": "l", "source_url": mly["source_url"], "via": "mapillary"}
    assert "via" not in ci.credit_of(com)  # ảnh Commons giữ nguyên dạng cũ trong hcm.json


def test_checklist_ghi_nhan_anh_duong_pho(tmp_path):
    cl = _load("curated_checklist")
    d = tmp_path / "p1"
    d.mkdir()
    (d / "1.jpg").write_bytes(b"x")
    (d / "1.json").write_text('{"author": "u", "license": "CC BY-SA 4.0", "via": "mapillary", "dist": 12}', encoding="utf-8")
    cl.CANDIDATES = tmp_path
    out = cl.render_candidates({"id": "p1"})
    assert "Mapillary · ảnh đường phố" in out and 'data-k="1"' in out


# ── M3: Mapillary tầng 2 (open-mly.json, định dạng gọn [id, tác giả]) ────────────────────────


def _com(file="c.webp", via="osm"):
    return {"file": file, "thumb": file.replace(".webp", ".thumb.webp"), "author": "a", "license": "CC0", "license_url": "", "source_url": "https://commons.wikimedia.org/wiki/File:C.jpg", "via": via}


def _mly(pp, id="123", creator="bob"):
    return pp.mly_row(pp.mly_pick(PLACE, [_img(-20, compass=0, id=id, creator=creator)], 1, NOW)[0])


def test_mly_row_gon_va_on_dinh(pp):
    assert _mly(pp) == ["123", "bob"]  # chỉ id + tác giả; license/liên kết/tên tệp suy ra từ id ở FE
    assert pp.mly_files("123") == ("mly/123.webp", "mly/123.thumb.webp")
    assert pp.VIA_RANK["mapillary"] > pp.VIA_RANK["geosearch"]


def test_mly_wanted(pp):
    assert pp.mly_wanted([], False, 2, set(), "x")
    assert pp.mly_wanted([_com()], False, 2, set(), "x")  # còn chỗ sau 1 ảnh Commons
    assert not pp.mly_wanted([_com("a.webp"), _com("b.webp")], False, 2, set(), "x")  # đủ ảnh Commons
    assert not pp.mly_wanted([], True, 3, set(), "x")  # đã có Mapillary
    assert not pp.mly_wanted([], False, 2, {"x"}, "x")  # đã loại tay


def test_mly_drop_chi_bo_quan_chi_dinh_va_tep_mo_coi(pp):
    rows = {"a": ["1", "u"], "b": ["1", "u"], "c": ["2", "v"]}  # a, b dùng chung ảnh 1
    out, gone = pp.mly_drop(rows, ["a", "không-có"])
    assert out == {"b": ["1", "u"], "c": ["2", "v"]} and gone == set()  # "b" vẫn trỏ tới ảnh 1
    out, gone = pp.mly_drop(out, ["b", "c"])
    assert out == {} and gone == {"1", "2"}
    assert len(rows) == 3  # không sửa bản gốc


def test_save_load_mly_rows_moi_quan_mot_dong(pp, tmp_path):
    pp.MLY_MANIFEST = tmp_path / "open-mly.json"
    assert pp.load_mly_rows() == {}
    rows = {"osm:way/2": ["22", "Lê Văn"], "osm:node/1": ["11", 'a"b']}
    pp.save_mly_rows(rows)
    import json

    assert json.loads(pp.MLY_MANIFEST.read_text(encoding="utf-8"))["places"] == rows
    assert pp.load_mly_rows() == rows
    lines = pp.MLY_MANIFEST.read_text(encoding="utf-8").splitlines()
    assert len(lines) == 4 and lines[1].startswith('"osm:node/1"')  # xếp theo khoá, một quán một dòng
    pp.save_mly_rows({})
    assert pp.load_mly_rows() == {}


def test_mapillary_sheet_liet_ke_va_in_lenh(pp, tmp_path):
    pp.PUBLIC = tmp_path / "pub"
    rows = {"osm:way/1": ["123", "bob <x>"]}
    path = tmp_path / "sheet" / "s.html"
    assert pp.mapillary_sheet(rows, {"osm:way/1": {"name": "Chợ <Bến> Thành", "district": "Q1"}}, path) == 1
    page = path.read_text(encoding="utf-8")
    assert 'data-ext="osm:way/1"' in page and "pKey=123" in page
    assert "Chợ &lt;Bến&gt; Thành" in page and "bob &lt;x&gt;" in page and "--mapillary-drop" in page
    assert "../pub/mly/123.thumb.webp" in page  # đường dẫn ảnh tương đối từ trang tới public/place-photos


class _FakeMly:
    def __init__(self, images, denied=False):
        self.images_, self.denied, self.usage = images, denied, 0.0

    def images(self, lat, lng):
        return self.images_


def test_mly_resolve_cac_trang_thai(pp, tmp_path):
    pp.PUBLIC = tmp_path / "pub"
    good = [_img(-20, compass=0, id="7", creator="bob")]
    assert pp.mly_resolve(_FakeMly(good), PLACE, NOW, True) == ("ok", ["7", "bob"])  # dry-run: không ghi gì
    assert not (tmp_path / "pub").exists()
    assert pp.mly_resolve(_FakeMly(None), PLACE, NOW, True) == ("lỗi API", None)
    assert pp.mly_resolve(_FakeMly([_img(-20, compass=180)]), PLACE, NOW, True) == ("không có ảnh đạt", None)  # quay lưng
    assert pp.mly_resolve(_FakeMly(good, denied=True), PLACE, NOW, True) == ("token bị từ chối", None)


def test_mly_resolve_tai_va_ghi_anh(pp, tmp_path, monkeypatch):
    import io

    Image = pytest.importorskip("PIL.Image")  # Pillow chỉ có ở máy chạy script, không nằm trong poetry env của backend
    pp.PUBLIC = tmp_path / "pub"
    buf = io.BytesIO()
    Image.new("RGB", (1024, 768), (200, 30, 30)).save(buf, "JPEG")
    monkeypatch.setattr(pp, "mly_download", lambda url: buf.getvalue())
    assert pp.mly_resolve(_FakeMly([_img(-20, compass=0, id="7")]), PLACE, NOW, False)[0] == "ok"
    assert (tmp_path / "pub" / "mly" / "7.webp").exists() and (tmp_path / "pub" / "mly" / "7.thumb.webp").exists()
    monkeypatch.setattr(pp, "mly_download", lambda url: None)
    assert pp.mly_resolve(_FakeMly([_img(-20, compass=0, id="8")]), PLACE, NOW, False) == ("tải ảnh lỗi", None)
    monkeypatch.setattr(pp, "mly_download", lambda url: b"khong phai anh")
    assert pp.mly_resolve(_FakeMly([_img(-20, compass=0, id="9")]), PLACE, NOW, False) == ("ảnh hỏng", None)


def test_mapillary_note_usage(pp):
    m = pp.Mapillary("t", None)
    m.note_usage('{"call_volume": 12, "cpu_time": 85, "total_time": 3}')
    assert m.usage == 85
    m.note_usage(None)
    m.note_usage("không phải json")
    assert m.usage == 85  # header hỏng không làm mất mức đã biết
