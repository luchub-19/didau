$ErrorActionPreference = "Stop"

$RootDir = Split-Path -Parent $PSScriptRoot
Set-Location $RootDir

Write-Host ">>> [1/4] Khoi dong Database PostgreSQL (:5432)..." -ForegroundColor Cyan
if (Get-Command docker -ErrorAction SilentlyContinue) {
    docker stop tripper_backend tripper_frontend 2>$null | Out-Null
    docker compose up -d db
    for ($i = 0; $i -lt 30; $i++) {
        docker exec tripper_db pg_isready -U postgres -d tripper 2>$null | Out-Null
        if ($LASTEXITCODE -eq 0) { break }
        Start-Sleep -Seconds 1
    }
} else {
    Write-Host "    (Khong dung Docker - gia dinh PostgreSQL local da chay o localhost:5432/tripper)" -ForegroundColor Yellow
}

Write-Host ">>> [2/4] Chay Alembic migration & kiem tra bang quan (pois)..." -ForegroundColor Cyan
Set-Location (Join-Path $RootDir "backend")
poetry run alembic upgrade head
poetry run python -m app.repositories.poi_repo

if ($env:SEED_DEMO -eq "true" -or $env:SEED_DEMO -eq "1") {
    Write-Host ">>> Dang nap phong mau TRIP08..." -ForegroundColor Cyan
    poetry run python -m app.core.seed
}

Write-Host ">>> [3/4] Khoi dong Backend FastAPI (:8000)..." -ForegroundColor Cyan
$backendProc = Start-Process -FilePath "poetry" `
    -ArgumentList "run", "uvicorn", "app.main:app", "--host", "0.0.0.0", "--port", "8000", "--reload" `
    -WorkingDirectory (Join-Path $RootDir "backend") `
    -NoNewWindow -PassThru

try {
    Write-Host ">>> [4/4] Khoi dong Frontend Vite (:5173)..." -ForegroundColor Cyan
    Write-Host "    Frontend : http://localhost:5173" -ForegroundColor Green
    Write-Host "    Backend  : http://localhost:8000/docs" -ForegroundColor Green
    Write-Host "    Nhan Ctrl + C de dung ca Frontend va Backend." -ForegroundColor Yellow

    Set-Location (Join-Path $RootDir "frontend")
    $env:VITE_ENABLE_MOCK = "false"
    $env:VITE_BACKEND_URL = "http://localhost:8000"
    npm.cmd run dev -- --host 0.0.0.0 --port 5173
} finally {
    if ($backendProc -and -not $backendProc.HasExited) {
        Write-Host "`n>>> Dang dung Backend..." -ForegroundColor Yellow
        Stop-Process -Id $backendProc.Id -Force -ErrorAction SilentlyContinue
    }
}
