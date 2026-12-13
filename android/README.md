# Android 构建

把网页游戏装进 WebView 壳，输出 APK。

## 依赖

- JDK 17
- Android SDK Platform（`android.jar`）
- Android Build-Tools（`aapt2`、`zipalign`、`lib/d8.jar`、`lib/apksigner.jar`）
- Python 3

> 注意：官方 build-tools 的 `aapt2`/`zipalign` 只有 x86_64 版本。若在 ARM64 主机上构建，
> 可使用 `android-sdk-tools` 的 aarch64 静态版（https://github.com/lzhiyong/android-sdk-tools/releases）。

## 构建

```bash
export ANDROID_HOME=/path/to/android-sdk
bash build.sh
# 产物：dist/OpenRoadGT.apk
```

首次构建会自动生成签名密钥 `openroad.jks`（口令 `openroadgt`），也可以用环境变量
`KEYSTORE` / `KEYSTORE_PASS` 指定自己的密钥。

## 说明

- `AndroidManifest.xml`：包名 `com.openroad.gt`，最低 Android 6.0，强制横屏，全屏主题
- `MainActivity.java`：WebView 载入 `assets/index.html?touch=1`（强制触屏模式），
  沉浸式全屏、保持屏幕常亮、返回键退出
- `res/`：应用图标（多尺寸 + 自适应图标）、主题、字符串
- 游戏本体来自仓库根目录的 `index.html`
