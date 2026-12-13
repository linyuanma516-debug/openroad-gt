#!/usr/bin/env bash
# 构建 OpenRoad GT Windows 便携版
set -e
cd "$(dirname "$0")"

: "${ELECTRON_ZIP:?请设置 ELECTRON_ZIP 为 electron win32-x64 运行时 zip 的路径}"

rm -rf OpenRoadGT-win64 OpenRoadGT-Windows-x64.zip
mkdir -p OpenRoadGT-win64
python3 -c "import zipfile,sys; zipfile.ZipFile(sys.argv[1]).extractall('OpenRoadGT-win64')" "$ELECTRON_ZIP"

mkdir -p OpenRoadGT-win64/resources/app
cp package.json main.js icon.ico OpenRoadGT-win64/resources/app/
cp ../index.html OpenRoadGT-win64/resources/app/game.html

node patch-exe.js OpenRoadGT-win64/electron.exe icon.ico OpenRoadGT-win64/OpenRoadGT.exe
rm -f OpenRoadGT-win64/electron.exe

cat > OpenRoadGT-win64/使用说明.txt <<'TXT'
OpenRoad GT · 自由驾驶赛车
==========================
双击 OpenRoadGT.exe 开玩（自动最大化，F 全屏）。
WASD/方向键驾驶 · 空格手刹 · 鼠标拖动转视角 · C 视角 · Q 画质 · N 昼夜 · H 帮助
绿色便携版，无需安装；首次运行若提示"已保护你的电脑"，点"更多信息 → 仍要运行"。
TXT

python3 - <<'PY'
import zipfile, os
with zipfile.ZipFile('OpenRoadGT-Windows-x64.zip', 'w', zipfile.ZIP_DEFLATED, compresslevel=4) as z:
    for root, dirs, files in os.walk('OpenRoadGT-win64'):
        for f in files:
            p = os.path.join(root, f)
            z.write(p, os.path.relpath(p, ''))
print('zip ok')
PY
echo "完成：OpenRoadGT-Windows-x64.zip"
