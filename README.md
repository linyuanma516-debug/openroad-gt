# OpenRoad GT 🏎️

**单文件网页赛车游戏 · 第三人称自由驾驶 · 内置 Ferrari 458 Italia 模型**

一款无需安装、完全离线的 3D 赛车游戏：单 HTML 文件（内嵌 three.js、GLTFLoader、Draco 解码器与 Ferrari 458 模型），支持键盘 + 触屏操作，可打包为 Android APK 与 Windows 便携版。

![游戏图标](screenshots/icon.png)

## 在线试玩

▶️ **https://linyuanma516-debug.github.io/openroad-gt/**（部署 GitHub Pages 后自动可用）

## 下载

| 平台 | 文件 | 说明 |
|------|------|------|
| 🌐 网页 | `index.html` | 双击即玩，无需联网 |
| 📱 Android | `OpenRoadGT-Android.apk` | Android 6.0+，横屏全屏，触屏操作 |
| 💻 Windows | `OpenRoadGT-Windows-x64.zip` | 解压后双击 `OpenRoadGT.exe`，Win10/11 64 位 |

> 下载地址见仓库 [Releases](../../releases) 页面。

## 截图

| 前 3/4 视角 | 尾部视角 |
|---|---|
| ![](screenshots/car-front34.png) | ![](screenshots/car-rear34.png) |

## 玩法与操作

自由驾驶，没有关卡与排名：在环形赛道上随便跑，也能开进草地、树林，无任何障碍物、无强制归位。

| 操作 | 键鼠 | 触屏 |
|------|------|------|
| 油门 | `W` / `↑` | 右下「油门」 |
| 刹车 / 倒车 | `S` / `↓` | 右下「刹车」 |
| 转向 | `A` `D` / `←` `→` | 左下 ◀ ▶ |
| 手刹漂移 | `空格` | 「手刹」 |
| 旋转视角 | 鼠标拖动 | 空白处拖动 |
| 视角远近 | 滚轮 | — |
| 切换视角 | `C` | 「视角」 |
| 复位到赛道 | `R` | 「复位」 |
| 车漆颜色 | `P` | — |
| 白天 / 夜晚 | `N` | — |
| 画质档位 | `Q` | — |
| 声音开关 | `M` | — |
| 全屏 | `F` | — |
| 帮助 | `H` | — |

## 特性

- 🚗 **真实车模**：Ferrari 458 Italia（Draco 压缩 GLB，内嵌于 HTML）
- 💡 **电影级渲染**：ACES 色调映射、PBR 清漆车漆、环境反射、昼夜切换、车灯体积光
- 🏁 **自由驾驶**：环形赛道、可越野、无墙无强制归位、胎印/烟雾/漂移手感
- 🎮 **多端支持**：网页 / Android（WebView）/ Windows（Electron）
- 📴 **完全离线**：所有资源内嵌，无需服务器与网络

## 项目结构

```
index.html          # 游戏本体（单文件，含 three.js 与车模）
android/            # Android 工程（WebView 壳 + 图标资源 + 构建脚本）
windows/            # Windows 工程（Electron 壳 + exe 图标注入脚本）
screenshots/        # 截图
NOTICE.md           # 第三方资源与商标声明
LICENSE             # MIT
```

## 构建

### 网页版
直接用浏览器打开 `index.html` 即可。

### Android APK
需要 JDK 17、Android SDK（`android.jar`、`d8.jar`、`apksigner.jar`）以及 `aapt2`、`zipalign`：

```bash
cd android
ANDROID_HOME=/path/to/android-sdk bash build.sh
```

详细说明见 [android/README.md](android/README.md)。

### Windows 便携版
需要 Node.js 与 Electron Windows 运行时（约 92MB）：

```bash
cd windows
bash build.sh            # 下载/解压 Electron 并注入车模图标
```

详细说明见 [windows/README.md](windows/README.md)。

## 授权

- 本项目代码：MIT（见 [LICENSE](LICENSE)）
- 内置 three.js / GLTFLoader / DRACOLoader / Draco 解码器：MIT
- Ferrari 458 Italia 模型：来自 three.js 示例（作者 vicent091036），仅用于演示，详见 [NOTICE.md](NOTICE.md)

> 「Ferrari」「法拉利」为 Ferrari S.p.A. 的商标，本项目为爱好者作品，与 Ferrari 官方无关。
