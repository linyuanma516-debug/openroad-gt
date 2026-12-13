# OpenRoad GT · 呼伦贝尔金色黄昏 🏎️🌾

**单文件/多文件网页赛车游戏 · 第三人称自由驾驶 · 法拉利 458 · 草原金色黄昏场景**

在原版「单文件赛车」基础上重做的**呼伦贝尔草原金色时刻**版本：真实 PBR 草甸与土路贴图、HDR 日落天空、白桦林、蒙古包、河湾、羊马、草簇、云影，配合 SSAO / Bloom / FXAA 后处理与自适应帧率控制。

![图标](screenshots/icon.png)

## 玩法

自由驾驶，无墙无强制归位，可开进草原随意驰骋。

| 操作 | 键鼠 |
|------|------|
| 油门 / 刹车倒车 | `W` `S` / `↑` `↓` |
| 转向 | `A` `D` / `←` `→` |
| 手刹漂移 | `空格` |
| 旋转视角 / 缩放 | 鼠标拖动 / 滚轮 |
| 切换视角 | `C` |
| 车漆 / 昼夜 / 画质 | `P` / `N` / `Q` |
| 复位 / 静音 / 帮助 / 全屏 | `R` / `M` / `H` / `F` |

手机触屏：左下 ◀ ▶ 转向，右下油门/刹车/手刹，空白处拖动转视角。

## 两种运行方式

### 1. 直接打开（推荐，无需服务器）

从 [Releases](../../releases) 下载：

- `OpenRoadGT-Desktop-*.html`（约 52MB）→ 电脑双击即玩
- `OpenRoadGT-Mobile-*.html`（约 24MB）→ 手机浏览器打开即可玩
- `OpenRoadGT-Android-*.apk`（约 16MB）→ Android 6.0+ 安装即玩
- `OpenRoadGT-Windows-x64.zip`（约 193MB）→ 解压双击 `OpenRoadGT.exe`

### 2. 源码运行（需要本地 HTTP）

```bash
python3 -m http.server 8000
# 电脑：http://127.0.0.1:8000/index.html
# 手机：http://127.0.0.1:8000/mobile.html
```

> 源码版贴图/HDR/草叶数据是外部文件，浏览器 `file://` 会被安全策略拦截，必须走本地 HTTP。

## 项目结构

```
index.html      电脑端入口（HUD/CSS + 内联 three r128/GLTFLoader/DRACOLoader）
mobile.html     手机触屏入口（强制触控 UI、默认中画质）
js/game.js      主逻辑、赛道、车、输入、计时、相机、粒子池、主循环
js/env.js       草原环境：HDR 天空、地面、丘陵、河湾、树、蒙古包、羊马、草、云影
js/assets.js    本地资产加载 + 内联 RGBELoader + canvas fallback
js/materials.js 车漆/玻璃/金属/碳纤 + PMREM + 草地/土路/水/植被材质
js/post.js      r128 兼容 composer、SSAO、可调 mip Bloom、调色/眩光 pass
js/perf.js      rAF 自适应控制器 + ?perf=1 叠加层
tools/bake.js   无依赖 Node 烘焙器（PNG/RGBE/草叶 JSON）
assets/         HDR、PBR 贴图、草叶数据（详见 assets/README.md）
android/        Android 工程（WebView 壳 + 构建脚本）
```

## 调试参数

- `?perf=1`：FPS/帧时/目标/降级档位/pass 叠加层
- `?ssao=0|1`、`?bloom=0|1`、`?fxaa=0|1`：后处理开关
- `?quality=0|1|2`、`?night=1`、`?hud=0`、`?auto=1`、`?drift=1`

## 素材与授权

- three.js r128 / GLTFLoader / DRACOLoader / Draco：MIT
- Ferrari 458 Italia 模型：vicent091036（three.js 示例），仅演示用途
- 天空/草地/土路 PBR 与 HDR：Poly Haven **CC0**，详见 `assets/README.md`
- 本项目代码：MIT（见 [LICENSE](LICENSE)）

> 「Ferrari」为 Ferrari S.p.A. 商标；本项目为爱好者作品，与官方无关。详见 [NOTICE.md](NOTICE.md)。
