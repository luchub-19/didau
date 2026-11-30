# Hướng dẫn cài đặt & chạy Tripper Full-stack trên Localhost

Tài liệu này hướng dẫn build và chạy đầy đủ **Database PostgreSQL (`:5432`) + Backend FastAPI (`:8000`) + Frontend Vite (`:5173`)** trên cùng một máy cho cả **Windows (PowerShell)** và **Linux (Bash / Zsh)**.

> **Quy ước quan trọng:**
> - Trên **Windows**, mở **PowerShell** (không dùng CMD cũ) và copy đúng khối lệnh ghi nhãn **`Windows (PowerShell)`**.
> - Trên **Linux**, dùng **Terminal (Bash/Zsh)** và copy đúng khối lệnh ghi nhãn **`Linux (Bash / Zsh)`**. *(Không dán các dòng có `#` vào Zsh vì Zsh mặc định không coi `#` là comment.)*
> - Toàn bộ lệnh mặc định chạy từ thư mục gốc project `Hangout-planner` (trừ khi ghi rõ `cd backend` hoặc `cd frontend`).

---

## Phần 1. Công cụ & thư viện cần chuẩn bị (chỉ làm 1 lần)

### 1.1. Cài công cụ hệ thống

1. **Node.js v20 hoặc v22 LTS** *(đi kèm `npm`)*
   - **Windows (PowerShell):**
     ```powershell
     winget install OpenJS.NodeJS.LTS
     ```
     Đóng mở lại PowerShell rồi kiểm tra `node -v` và `npm -v`.
   - **Linux (Ubuntu/Debian):**
     ```bash
     sudo apt-get update
     sudo apt-get install -y nodejs npm
     node -v && npm -v
     ```

2. **Python (`>=3.11, <3.15`) & Poetry**
   - **Windows (PowerShell):**
     ```powershell
     winget install Python.Python.3.12
     ```
     Đóng mở lại PowerShell, sau đó cài Poetry:
     ```powershell
     pip install poetry
     poetry --version
     ```
   - **Linux (Ubuntu/Debian):**
     ```bash
     python3 --version
     sudo apt-get install -y pipx && pipx install poetry && pipx ensurepath
     ```
     Mở lại terminal rồi kiểm tra `poetry --version`.

3. **PostgreSQL 15+ (chọn 1 trong 2 cách)**
   - **Khuyên dùng — Docker + Docker Compose** *(chỉ dùng để bật nhanh DB Postgres, khỏi phải cài tay)*:
     - **Windows:** Cài **Docker Desktop for Windows** (giữ mặc định WSL 2). Nhớ mở Docker Desktop chờ báo **Engine running** trước khi chạy lệnh.
     - **Linux (Ubuntu/Debian):**
       ```bash
       sudo apt-get update
       sudo apt-get install -y docker.io docker-compose-v2
       sudo systemctl enable --now docker
       sudo usermod -aG docker "$USER"
       ```
       Đăng xuất đăng nhập lại (hoặc chạy `newgrp docker`).
   - **Hoặc cài PostgreSQL trực tiếp trên máy (không cần Docker):**
     - **Windows:** Cài PostgreSQL 15/16 từ [postgresql.org](https://www.postgresql.org/download/windows/) với password user `postgres` là `postgres`, sau đó tạo database tên `tripper`.
     - **Linux (Ubuntu/Debian):**
       ```bash
       sudo apt-get update && sudo apt-get install -y postgresql postgresql-contrib
       sudo systemctl enable --now postgresql
       sudo -u postgres psql -c "ALTER USER postgres WITH PASSWORD 'postgres';"
       sudo -u postgres psql -c "CREATE DATABASE tripper;"
       ```

### 1.2. Cài thư viện cho Backend & Frontend

Chạy 1 lần sau khi `git clone` hoặc `git pull` có thay đổi dependency (giống nhau trên Windows & Linux):

- **Backend:**
  ```bash
  cd backend
  poetry install
  ```
- **Frontend:**
  ```bash
  cd frontend
  npm install
  ```
  *(Trên Windows PowerShell, nếu bị chặn `npm.ps1`, dùng `npm.cmd install`.)*

---

## Phần 2. Chạy tay Full-stack (Database + Backend + Frontend)

> **Lưu ý bắt buộc trước khi chạy (lần đầu hoặc sau khi `git pull`):**
> - **Cài thư viện trước:** Đảm bảo bạn đã chạy **Mục 1.2** (`cd backend && poetry install` và `cd frontend && npm install`).
> - **Khi nào cần `build` trước khi chạy:**
>   - Chạy **chế độ Dev** (`npm run dev` hoặc `./scripts/dev.sh`): **không** cần `npm run build` trước (Vite tự biên dịch trực tiếp).
>   - Chạy **chế độ Production Preview** (`npm run preview`): **bắt buộc** chạy `npm run build` trước (xem Bước 3 bên dưới).
>   - Chạy bằng **Docker Compose**: **bắt buộc** dùng cờ `--build` (`docker compose up --build`) để build lại image mới.
> - Nếu trước đó bạn có bật container backend/frontend bằng Docker, hãy dừng trước (`docker stop tripper_backend tripper_frontend`) để tránh đụng cổng `8000` và `5173`.

### Bước 1 — Bật Database PostgreSQL (`:5432`)

Chạy ở thư mục gốc `Hangout-planner` *(bỏ qua bước này nếu bạn cài PostgreSQL trực tiếp trên máy)*:

```bash
docker compose up -d db
```

---

### Bước 2 — Chạy Backend FastAPI (`:8000`) — **Terminal 1**

Di chuyển vào `backend/`, chạy migration (`database/backend/alembic/`), nạp bảng quán (`database/backend/data/` → ~70.000 quán HCM & HN) và bật Uvicorn:

- **Windows (PowerShell) & Linux (Bash / Zsh) giống nhau:**
  ```bash
  cd backend
  poetry run alembic upgrade head
  poetry run python -m app.repositories.poi_repo
  poetry run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload
  ```
- *(Tuỳ chọn)* Nếu muốn nạp thêm phòng mẫu **`TRIP08`**, chạy thêm dòng này trước lệnh `uvicorn`:
  ```bash
  poetry run python -m app.core.seed
  ```
- *(Từ lần chạy thứ 2 trở đi, khi DB đã migrate và nạp quán xong, bạn chỉ cần chạy dòng cuối `poetry run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload`.)*

Kiểm tra nhanh Backend: mở `http://localhost:8000/docs` hoặc gọi `http://localhost:8000/health` (trả `{"status":"ok"}`).

---

### Bước 3 — Build / chạy Frontend (`:5173` hoặc `:4173`) — **Terminal 2**

Mở một terminal mới tại thư mục gốc `Hangout-planner`:

#### Chế độ Dev (có Hot Reload — khuyên dùng khi code/test, cổng `5173`)

- **Windows (PowerShell):** *(dùng `npm.cmd` nếu PowerShell chặn `npm.ps1`)*
  ```powershell
  cd frontend
  $env:VITE_ENABLE_MOCK="false"
  $env:VITE_BACKEND_URL="http://localhost:8000"
  npm.cmd run dev
  ```
- **Linux (Bash / Zsh):**
  ```bash
  cd frontend && VITE_ENABLE_MOCK=false VITE_BACKEND_URL=http://localhost:8000 npm run dev
  ```

Truy cập: **`http://localhost:5173`** *(Vite tự proxy `/api`, `/ws` sang `:8000` và phục vụ `/data/places_*.geojson` từ `database/frontend/data/`)*.

#### Chế độ Build Production thật rồi chạy bản `dist/` (cổng `4173`)

Khi chạy bản build preview ở cổng `4173`, ở **Terminal 1 (Backend)** cần cho phép thêm origin `:4173`:
- **Windows (PowerShell):** `$env:ALLOWED_ORIGINS="http://localhost:5173,http://localhost:4173"` rồi chạy `uvicorn`.
- **Linux (Bash / Zsh):** `ALLOWED_ORIGINS=http://localhost:5173,http://localhost:4173 poetry run uvicorn app.main:app --host 0.0.0.0 --port 8000 --reload`.

Sau đó build và preview ở **Terminal 2**:
- **Windows (PowerShell):**
  ```powershell
  cd frontend
  $env:VITE_ENABLE_MOCK="false"
  $env:VITE_API_URL="http://localhost:8000"
  npm.cmd run build
  npm.cmd run preview -- --host 0.0.0.0 --port 4173
  ```
- **Linux (Bash / Zsh):**
  ```bash
  cd frontend
  VITE_ENABLE_MOCK=false VITE_API_URL=http://localhost:8000 npm run build
  npm run preview -- --host 0.0.0.0 --port 4173
  ```

Truy cập: **`http://localhost:4173`** *(lệnh `npm run build` tự copy `database/frontend/data/places_*.geojson` sang `frontend/dist/data/`)*.

- **Dừng server:** Nhấn `Ctrl + C` ở cả 2 terminal; tắt DB Docker bằng `docker compose stop db`.

---

## Phần 3. Chạy kiểm thử (Test & Lint)

- **Frontend** *(trên Windows PowerShell dùng `npm.cmd` nếu bị chặn `npm.ps1`)*:
  ```bash
  cd frontend
  npm run lint
  npm test
  npm run build
  ```
- **Backend** *(cần bật PostgreSQL ở `:5432` cho các test tích hợp)*:
  ```bash
  cd backend
  poetry run ruff check .
  poetry run pytest
  ```

---

## Phần 4. Lỗi thường gặp & cách xử lý nhanh

| Lỗi | Nguyên nhân | Cách khắc phục |
| :--- | :--- | :--- |
| `[Errno 98] Address already in use` / `port is already allocated` | Container Docker hoặc tiến trình cũ đang chiếm cổng `5432` / `8000` / `5173` | Chạy `docker stop tripper_backend tripper_frontend` (hoặc `docker compose down`) rồi chạy lại. |
| `ENOENT ... Hangout-planner/package.json` | Chạy `npm run dev` ở thư mục gốc thay vì trong `frontend/` | Chạy `cd frontend` trước rồi mới chạy `npm run dev`. |
| Zsh báo `zsh: number expected` hoặc `no such user: 70.000` | Copy dán cả dòng comment `# ...` vào Zsh | Chỉ copy đúng các dòng lệnh bên trong khung code (không dán kèm dòng `#`). |
| PowerShell báo `The term 'VITE_ENABLE_MOCK=false' is not recognized` | Copy nhầm lệnh Linux vào Windows PowerShell | Dùng cú pháp `$env:VITE_ENABLE_MOCK="false"` ở dòng riêng như mục Windows. |
| `Cannot connect to the Docker daemon` | **Windows:** chưa mở Docker Desktop.<br>**Linux:** dịch vụ chưa chạy hoặc user chưa vào nhóm `docker`. | **Windows:** mở Docker Desktop.<br>**Linux:** chạy `sudo systemctl start docker` và `newgrp docker`. |
| Biến môi trường PowerShell bị "dính" sang lần chạy khác | `$env:...` tồn tại suốt phiên cửa sổ PowerShell đó | Mở cửa sổ PowerShell mới hoặc xoá biến: `Remove-Item Env:VITE_ENABLE_MOCK`, `Remove-Item Env:VITE_BACKEND_URL`. |

---

## Phần 5. Option chạy hết bằng 1 lệnh duy nhất

Nếu bạn muốn gõ **đúng 1 lệnh ở thư mục gốc `Hangout-planner`** để tự động bật cả **PostgreSQL + Migrate + Nạp quán + Backend + Frontend**, chọn 1 trong 2 cách sau:

### Cách A — 1 lệnh chạy trực tiếp trên máy (nhanh, có Hot Reload)

*(Yêu cầu đã cài thư viện ở **Mục 1.2** — `poetry install` & `npm install` — ít nhất 1 lầPostgreSQLn trước đó.)*

Tự động bật DB (`:5432`), migrate, nạp bảng quán, bật Backend (`:8000`) và Frontend (`:5173`); nhấn **`Ctrl + C`** sẽ tự động tắt gọn cả Backend và Frontend.

- **Linux (Bash / Zsh):**
  ```bash
  ./scripts/dev.sh
  ```
  *(Muốn nạp kèm phòng mẫu `TRIP08`: `SEED_DEMO=true ./scripts/dev.sh`)*

- **Windows (PowerShell):**
  ```powershell
  powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1
  ```
  *(Muốn nạp kèm phòng mẫu `TRIP08`: `$env:SEED_DEMO="true"; powershell -ExecutionPolicy Bypass -File .\scripts\dev.ps1`)*

### Cách B — 1 lệnh bằng Docker Compose (không cần cài Node hay Python)

*(Luôn dùng `--build` ở lần đầu hoặc sau khi `git pull` / sửa code để build lại image mới nhất trước khi chạy.)*

- **Linux (Bash / Zsh) & Windows (PowerShell):**
  ```bash
  docker compose up --build
  ```
  - Dừng và dọn container: `docker compose down`
  - Dừng và **xoá sạch dữ liệu PostgreSQL** để tạo lại từ đầu: `docker compose down -v`
