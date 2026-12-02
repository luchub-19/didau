# Số đo ảnh quán từ nguồn mở (T-116)

Chạy 2026-12-02 bằng `scripts/probe_place_photos.py` (seed 20261121, ngẫu nhiên 200). Snapshot `places_hcm.json.gz`. 747 quán duy nhất.

## 1. Tóm tắt

| Nhóm | Số quán | Mapillary có ảnh ≤50 m | Mapillary nhìn về quán | Commons license tự do ≤100 m | Commons khớp tên |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Ngẫu nhiên phân tầng | 200 (đo được 196) | 91.0 % | 65.5 % | 21.9 % | 2.6 % |
| Tuyển chọn T-70 | 38 (đo được 36) | 100.0 % | 100.0 % | 80.6 % | 19.4 % |
| SIGHTSEEING | 509 (đo được 490) | 65.8 % | 44.2 % | 27.1 % | 9.8 % |

Định nghĩa: *nhìn về quán* = `|compass_angle − bearing(ảnh→quán)| ≤ 45°`, ảnh cách quán 5–50 m, không 360°. *Commons tự do* = geosearch ≤ 100 m, license CC0/PD/CC-BY/CC-BY-SA. *Khớp tên* = tên tệp/mô tả chứa ≥ 2 từ (hoặc 1 nếu tên 1 từ) của tên quán.

## 2. Theo loại quán (nhóm ngẫu nhiên)

| Nhóm | Số quán | Mapillary có ảnh ≤50 m | Mapillary nhìn về quán | Commons license tự do ≤100 m | Commons khớp tên |
| :--- | ---: | ---: | ---: | ---: | ---: |
| DRINK | 92 (đo được 90) | 92.4 % | 63.0 % | 17.8 % | 1.1 % |
| ENTERTAINMENT | 2 | 100.0 % | 0.0 % | 50.0 % | 50.0 % |
| FOOD | 105 (đo được 103) | 89.5 % | 68.6 % | 25.2 % | 2.9 % |
| SHOPPING | 1 | 100.0 % | 100.0 % | 0.0 % | 0.0 % |

## 3. Theo quận (nhóm ngẫu nhiên)

| Nhóm | Số quán | Mapillary có ảnh ≤50 m | Mapillary nhìn về quán | Commons license tự do ≤100 m | Commons khớp tên |
| :--- | ---: | ---: | ---: | ---: | ---: |
| TP Thủ Đức | 27 | 96.3 % | 59.3 % | 22.2 % | 3.7 % |
| Q1 | 18 (đo được 16) | 100.0 % | 100.0 % | 68.8 % | 0.0 % |
| Phú Nhuận | 12 | 100.0 % | 100.0 % | 25.0 % | 0.0 % |
| Biên Hòa | 11 | 90.9 % | 18.2 % | 0.0 % | 0.0 % |
| Q5 | 10 | 100.0 % | 100.0 % | 50.0 % | 0.0 % |
| Tân Phú | 9 | 100.0 % | 77.8 % | 0.0 % | 0.0 % |
| Bình Thạnh | 8 | 100.0 % | 100.0 % | 12.5 % | 0.0 % |
| Q3 | 8 (đo được 7) | 100.0 % | 87.5 % | 57.1 % | 28.6 % |
| Gò Vấp | 7 | 85.7 % | 71.4 % | 14.3 % | 0.0 % |
| Q4 | 7 | 85.7 % | 71.4 % | 14.3 % | 0.0 % |
| Q7 | 7 | 85.7 % | 71.4 % | 14.3 % | 0.0 % |
| Thủ Dầu Một | 7 | 100.0 % | 0.0 % | 0.0 % | 0.0 % |
| ? | 6 | 50.0 % | 33.3 % | 0.0 % | 0.0 % |
| Q6 | 6 | 83.3 % | 66.7 % | 50.0 % | 16.7 % |
| Tân Bình | 6 | 100.0 % | 100.0 % | 0.0 % | 0.0 % |
| Q10 | 5 | 100.0 % | 60.0 % | 40.0 % | 0.0 % |
| Q11 | 5 | 100.0 % | 100.0 % | 20.0 % | 0.0 % |
| Củ Chi | 4 | 100.0 % | 25.0 % | 25.0 % | 0.0 % |
| Hóc Môn | 4 | 100.0 % | 75.0 % | 0.0 % | 0.0 % |
| Q12 | 4 | 100.0 % | 100.0 % | 0.0 % | 0.0 % |
| Thuận An | 4 | 75.0 % | 25.0 % | 0.0 % | 0.0 % |
| Bình Tân | 3 | 100.0 % | 33.3 % | 0.0 % | 0.0 % |
| Bình Chánh | 2 | 100.0 % | 50.0 % | 50.0 % | 50.0 % |
| Bến Cát | 2 | 100.0 % | 0.0 % | 0.0 % | 0.0 % |
| Bến Lức | 2 | 0.0 % | 0.0 % | 0.0 % | 0.0 % |
| Long Thành | 2 | 0.0 % | 0.0 % | 0.0 % | 0.0 % |
| Mỹ Tho | 2 | 0.0 % | 0.0 % | 50.0 % | 0.0 % |
| Nhơn Trạch | 2 | 100.0 % | 0.0 % | 0.0 % | 0.0 % |
| Q8 | 2 | 100.0 % | 100.0 % | 0.0 % | 0.0 % |
| Trảng Bom | 2 (đo được 1) | 100.0 % | 100.0 % | 0.0 % | 0.0 % |
| Tân An | 2 | 0.0 % | 0.0 % | 50.0 % | 0.0 % |
| Tân Uyên | 2 | 100.0 % | 0.0 % | 0.0 % | 0.0 % |
| Đức Hòa | 2 | 100.0 % | 50.0 % | 0.0 % | 0.0 % |

## 4. Mật độ Mapillary (nhóm ngẫu nhiên)

Số ảnh trong 50 m: trung vị 148, p90 635, tối đa 1597.

## 5. Gọi mạng

Số lượt gọi (không tính cache): {'mapillary': 2, 'commons': 497}. Lỗi: {'mapillary HTTP 400': 2, 'commons bỏ cuộc sau 4 lần thử': 25}.

## 6. Cách chạy lại

```bash
MAPILLARY_TOKEN=... python3 scripts/probe_place_photos.py
```
Contact sheet HTML sinh ở `--sheet` (mặc định trong cache-dir, không commit).
