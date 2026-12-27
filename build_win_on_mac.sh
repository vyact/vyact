#!/bin/bash
set -e
cd "$(dirname "$0")"

IS_CLEAN_BUILD=false
UPDATE_BEFORE_BUILD=false

echo "Select build mode:"
echo "  1) Build current checkout"
echo "  2) Pull latest changes, then build"
echo "  3) Clean build current checkout"
echo "  4) Pull latest changes, then clean build"
read -r -p "Enter a number [1-4]: " BUILD_OPTION

case "$BUILD_OPTION" in
    1) ;;
    2) UPDATE_BEFORE_BUILD=true ;;
    3) IS_CLEAN_BUILD=true ;;
    4) UPDATE_BEFORE_BUILD=true; IS_CLEAN_BUILD=true ;;
    *) echo "Invalid selection."; exit 1 ;;
esac

echo ""
echo "============================================"
echo "  Vyact Windows Build (on macOS)"
echo "============================================"

if $UPDATE_BEFORE_BUILD; then
    echo ""
    echo "[0/5] Git pull..."
    git pull
    echo "[OK] Git pull 완료"
fi

# ── 1. 원본 파일 백업 ─────────────────────────
echo ""
echo "[1/5] 원본 파일 백업..."
BUILD_ROOT="$PWD"
BACKUP_DIR="$(mktemp -d)"
cp "electron/package.json" "$BACKUP_DIR/package.json"
if [ -f "electron/icon.ico" ]; then
    cp "electron/icon.ico" "$BACKUP_DIR/icon.ico"
fi
restore() {
    echo "[RESTORE] Restoring original build files..."
    cp "$BACKUP_DIR/package.json" "$BUILD_ROOT/electron/package.json" || return 1
    if [ -f "$BACKUP_DIR/icon.ico" ]; then
        cp "$BACKUP_DIR/icon.ico" "$BUILD_ROOT/electron/icon.ico" || return 1
    else
        rm -f "$BUILD_ROOT/electron/icon.ico"
    fi
    rm -rf "$BACKUP_DIR"
}
trap restore EXIT

echo "[OK] 백업 완료"

# ── 2. 윈도우 전용 파일 교체 ──────────────────
echo ""
echo "[2/5] 윈도우 전용 파일 적용..."
cp "win/electron/package.json"   "electron/package.json"
cp "win/electron/icon.ico"       "electron/icon.ico"
echo "[OK] 윈도우 파일 적용 완료"

# ── 3. Frontend 빌드 ──────────────────────────
echo ""
echo "[3/5] Frontend build..."
cd frontend
npm ci
npm run build
cd ..
echo "[OK] Frontend build 완료"

# ── 4. Electron 빌드 (--win 크로스 컴파일) ────
echo ""
echo "[4/5] Electron build (Windows target)..."
./scripts/prepare_python_runtime.sh windows
cd electron
rm -rf dist
if $IS_CLEAN_BUILD; then
    rm -rf node_modules
fi
npm install
if [ -z "${CSC_LINK:-}" ]; then
    export CSC_IDENTITY_AUTO_DISCOVERY=false
fi
npm run build   # package.json에 "build": "electron-builder --win" 으로 교체됐으므로 그대로 실행
node -e 'const asar = require("@electron/asar"); const files = asar.listPackage("dist/win-unpacked/resources/app.asar"); if (!files.includes("/elasticsearch-startup.js")) { console.error("[FAIL] Packaged Elasticsearch startup module is missing"); process.exit(1); }'
if [ ! -f "dist/win-unpacked/resources/locales/en/settings.json" ]; then
    echo "[FAIL] Packaged locale resource is missing: locales/en/settings.json"
    exit 1
fi
cd ..
echo "[OK] Electron build 완료"

# ── 5. 결과물 수집 ────────────────────────────
echo ""
echo "[5/5] Collecting artifacts..."
mkdir -p dist
cp electron/dist/*.exe dist/
cp electron/dist/latest.yml dist/
cp electron/dist/*.exe.blockmap dist/

# trap이 EXIT에서 restore 자동 호출

echo ""
echo "============================================"
echo "  Build Complete"
echo "============================================"
echo "  Output: $(pwd)/dist/"
echo ""
ls dist/*.exe 2>/dev/null || echo "  (exe 파일 없음)"
