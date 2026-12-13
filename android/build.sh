#!/bin/bash
# OpenRoad GT · Hulunbuir — offline WebView APK builder
# Reuses the Android SDK already present in this workspace.
set -e
cd "$(dirname "$0")"

SDK=/root/workspace/android-sdk
ANDROID_JAR=$SDK/android.jar
D8_JAR=$SDK/d8.jar
APKSIGNER_JAR=$SDK/apksigner.jar
AAPT2=$SDK/arm64/tools/build-tools/aapt2
ZIPALIGN=$SDK/arm64/tools/build-tools/zipalign
KS=${OPENROAD_KS:-/root/workspace/gta-racing/android/build/openroad.jks}
KSPASS=${OPENROAD_KSPASS:-openroadgt}
OUT=dist/OpenRoadGT-Hulunbuir.apk

need() { [ -e "$1" ] || { echo "missing: $1"; exit 1; }; }
need "$ANDROID_JAR"; need "$D8_JAR"; need "$APKSIGNER_JAR"; need "$AAPT2"; need "$ZIPALIGN"

rm -rf build
mkdir -p build/classes build/dex build/gen build/assets/assets dist

echo "== 1. stage web assets (APK-optimized sizes) =="
python3 prepare_assets.py
du -sh build/assets

echo "== 2. compile Java =="
javac -source 8 -target 8 -encoding UTF-8 -classpath "$ANDROID_JAR" -d build/classes MainActivity.java

echo "== 3. d8 (all classes, including inner classes) =="
jar cf build/classes.jar -C build/classes .
java -cp "$D8_JAR" com.android.tools.r8.D8 --lib "$ANDROID_JAR" --min-api 23 \
  --output build/dex build/classes.jar

echo "== 4. aapt2 compile/link =="
"$AAPT2" compile --dir res -o build/compiled.zip
"$AAPT2" link -o build/base.apk \
  -I "$ANDROID_JAR" \
  --manifest AndroidManifest.xml \
  -A build/assets \
  --min-sdk-version 23 --target-sdk-version 34 \
  --java build/gen \
  build/compiled.zip

echo "== 5. add classes.dex =="
python3 - <<'PY'
import zipfile
src='build/base.apk'; dst='build/unsigned.apk'
with zipfile.ZipFile(src) as zin, zipfile.ZipFile(dst,'w',zipfile.ZIP_DEFLATED) as zout:
    for item in zin.infolist():
        data=zin.read(item.filename)
        zi=zipfile.ZipInfo(item.filename, date_time=(2024,1,1,0,0,0))
        zi.compress_type=item.compress_type
        zout.writestr(zi, data)
    data=open('build/dex/classes.dex','rb').read()
    zi=zipfile.ZipInfo('classes.dex', date_time=(2024,1,1,0,0,0))
    zi.compress_type=zipfile.ZIP_DEFLATED
    zout.writestr(zi, data)
print('dex added')
PY

echo "== 6. align =="
"$ZIPALIGN" -p -f 4 build/unsigned.apk build/aligned.apk

echo "== 7. sign =="
if [ ! -f "$KS" ]; then
  mkdir -p build/keys
  KS="$PWD/build/keys/openroad.jks"
  keytool -genkeypair -v -keystore "$KS" -alias openroad \
    -keyalg RSA -keysize 2048 -validity 10000 -storepass "$KSPASS" -keypass "$KSPASS" \
    -dname "CN=OpenRoad GT, OU=Game, O=OpenRoad, L=Beijing, ST=Beijing, C=CN" >/dev/null
fi
rm -f "$OUT"
java -jar "$APKSIGNER_JAR" sign --ks "$KS" --ks-pass "pass:$KSPASS" --key-pass "pass:$KSPASS" \
  --min-sdk-version 23 --out "$OUT" build/aligned.apk

echo "== 8. verify =="
java -jar "$APKSIGNER_JAR" verify --verbose --min-sdk-version 23 "$OUT" | head -12
ls -lh "$OUT"
echo "APK: $PWD/$OUT"
