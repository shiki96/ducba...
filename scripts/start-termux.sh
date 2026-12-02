#!/data/data/com.termux/files/usr/bin/bash
set -e

echo "=== DucBa Snap · Khoi dong tren Samsung A73 (Termux) ==="

if ! command -v node >/dev/null 2>&1; then
  echo "Dang cai Node.js..."
  pkg update -y && pkg install -y nodejs
fi

if command -v termux-wake-lock >/dev/null 2>&1; then
  termux-wake-lock || true
fi

if [ ! -d "node_modules" ]; then
  echo "Dang cai thu vien (chi lan dau)..."
  npm install --no-audit --no-fund
fi

if [ ! -d "client/dist" ]; then
  echo "Dang build giao dien PWA..."
  npm run build
fi

echo ""
echo "Hay bat Phat Wi-Fi (Hotspot) tren Samsung A73!"
echo "Sau do mo Chrome va truy cap: http://localhost:3456"
echo ""
npm start
