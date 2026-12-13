#!/usr/bin/env bash
# 在任意主机上构建 OpenRoad GT Android APK
set -e
cd "$(dirname "$0")"

: "${ANDROID_HOME:?请设置 ANDROID_HOME（Android SDK 路径）}"
BT="${ANDROID_BUILD_TOOLS:-$ANDROID_HOME/build-tools/34.0.0}"
AAPT2="${AAPT2:-$BT/aapt2}"
ZIPALIGN="${ZIPALIGN:-$BT/zipalign}"
ANDROID_JAR="$ANDROID_HOME/platforms/android-34/android.jar"
D8_JAR="$BT/lib/d8.jar"
APKSIGNER_JAR="$BT/lib/apksigner.jar"
KS="${KEYSTORE:-openroad.jks}"
KSPASS="${KEYSTORE_PASS:-openroadgt}"

mkdir -p assets build/classes build/dex build/gen dist
cp -f ../index.html assets/index.html

echo "== 1. 编译 Java =="
javac -source 8 -target 8 -encoding UTF-8 -classpath "$ANDROID_JAR" -d build/classes MainActivity.java

echo "== 2. d8 转 dex =="
java -cp "$D8_JAR" com.android.tools.r8.D8 --lib "$ANDROID_JAR" --min-api 23 \
  --output build/dex build/classes/com/openroad/gt/MainActivity.class

echo "== 3. 编译资源 =="
rm -f build/compiled.zip
"$AAPT2" compile --dir res -o build/compiled.zip

echo "== 4. 链接 APK =="
rm -f build/base.apk
"$AAPT2" link -o build/base.apk -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml -A assets \
  --min-sdk-version 23 --target-sdk-version 34 \
  --java build/gen build/compiled.zip

echo "== 5. 加入 classes.dex =="
python3 - <<'PY'
import zipfile
src, dst = 'build/base.apk', 'build/unsigned.apk'
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst, 'w', zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        zi = zipfile.ZipInfo(item.filename, date_time=(2024, 1, 1, 0, 0, 0))
        zi.compress_type = item.compress_type
        zout.writestr(zi, zin.read(item.filename))
    zi = zipfile.ZipInfo('classes.dex', date_time=(2024, 1, 1, 0, 0, 0))
    zi.compress_type = zipfile.ZIP_DEFLATED
    zout.writestr(zi, open('build/dex/classes.dex', 'rb').read())
print('dex added')
PY

echo "== 6. 对齐 =="
"$ZIPALIGN" -p -f 4 build/unsigned.apk build/aligned.apk

echo "== 7. 签名 =="
if [ ! -f "$KS" ]; then
  keytool -genkeypair -v -keystore "$KS" -alias openroad -keyalg RSA -keysize 2048 \
    -validity 10000 -storepass "$KSPASS" -keypass "$KSPASS" \
    -dname "CN=OpenRoad GT, OU=Game, O=OpenRoad, L=Beijing, ST=Beijing, C=CN"
fi
java -jar "$APKSIGNER_JAR" sign --ks "$KS" --ks-pass "pass:$KSPASS" --key-pass "pass:$KSPASS" \
  --min-sdk-version 23 --out dist/OpenRoadGT.apk build/aligned.apk

echo "== 8. 校验 =="
java -jar "$APKSIGNER_JAR" verify --min-sdk-version 23 dist/OpenRoadGT.apk
echo "完成：dist/OpenRoadGT.apk"
