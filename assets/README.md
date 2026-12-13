# assets/ · Hulunbuir GT 资产清单

所有文件都由本地 HTTP 服务同源加载，**运行时不请求任何外网**。
启动：

```bash
cd hulunbuir-gt
python3 -m http.server 8000
# → http://127.0.0.1:8000/
```

`assets/procedural/` 是程序化 fallback；`assets/` 顶层的 `sky_golden.*`、`meadow_*`、`dirt_*` 已按第 0 轮约定替换为 **CC0 Poly Haven 真实资产**（程序化版本仍保留在 `procedural/`）。

---

## 1. 顶层 live 资产

| 文件 | 分辨率 / 通道 | 来源 / 生成方式 | 对应代码 |
|---|---|---|---|
| `sky_golden.hdr` | 2048×1024, RGBE/HDR, 等距柱状 | **CC0 Poly Haven `evening_field` 2K HDRI**（真实云、低太阳、地平线树线） | `js/assets.js` RGBELoader(HalfFloat) → `js/materials.js#M.init` PMREM → `scene.environment` / 车漆；`js/env.js#buildSky` 日间天空 |
| `sky_golden.png` | 2048×1024, RGB8/sRGB | 同一 CC0 HDRI 的 tonemapped 预览降采样，用于 LDR/缺 HDR fallback | `js/assets.js` / `js/materials.js` fallback |
| `sky_night.hdr` | 1024×512, RGBE/HDR | 程序化烘焙（冷月、星空、银河带、暗丘） | `js/assets.js` / `js/materials.js` 夜间 PMREM；`js/env.js` 夜间天空 |
| `meadow_albedo.png` | 2048², RGB8/sRGB | **CC0 Poly Haven `sparse_grass` Diffuse 2K**，转 PNG | `js/materials.js` `M.groundMat`；`js/env.js#buildGround` |
| `meadow_normal.png` | 2048², RGB8/linear | **CC0 Poly Haven `sparse_grass` nor_gl 2K**，转 PNG | 同上 |
| `meadow_rough.png` | 1024², R8/linear | **CC0 Poly Haven `sparse_grass` Rough 2K**，降采样/灰度化 | 同上 |
| `dirt_albedo.png` | 1024², RGB8/sRGB | **CC0 Poly Haven `stony_dirt_path` Diffuse 2K**，降采样转 PNG | `js/materials.js` `M.roadMat` / shoulder；`js/game.js#buildRibbon` |
| `dirt_normal.png` | 1024², RGB8/linear | **CC0 Poly Haven `stony_dirt_path` nor_gl 2K** | 同上 |
| `dirt_rough.png` | 1024², R8/linear | **CC0 Poly Haven `stony_dirt_path` Rough 2K** | 同上 |
| `grass_blades.json` | 3 variants, 7 blades × 3 segments | 程序化 `tools/bake.js#bakeGrass` | `js/env.js#buildGrass` InstancedMesh + `onBeforeCompile` 风场 |
| `cloud_layer.png` | 1024×512, RGBA | 程序化 `bakeAtmosphere`（FBM 积云 + 卷云，alpha） | `js/env.js` 夜间天空 / 云层采样；`js/assets.js` |
| `sun_glow.png` | 512², RGBA | 程序化径向光晕 + 细放射 | 车灯 lens glow、UI/后期参考 |
| `dust.png` | 256², RGBA | 程序化软尘团 | `js/game.js` 车轮扬尘粒子池 |
| `smoke.png` | 256², RGBA | 程序化轮胎烟 | `js/game.js` 漂移/烧胎粒子池 |
| `birch_bark.png` | 512×1024, RGB8 | 程序化白桦干 + 横向皮孔 | `js/materials.js` `M.birchMat`；`js/env.js#buildTrees` |
| `foliage_atlas.png` | 1024², RGBA | 程序化叶簇 + 不规则树冠 alpha mask | `js/materials.js` `M.foliageMat`；`js/env.js#buildTrees` |
| `wood_plank.png` | 1024×512, RGB8 | 程序化木板/木纹 | 栅栏、勒勒车、蒙古包构件、起点木门 |
| `yurt_felt.png` | 512², RGB8 | 程序化毡布织纹/污渍 | `js/env.js#buildYurts` |
| `wool.png` | 512², RGB8 | 程序化羊毛卷曲噪声 | `js/env.js#buildAnimals` |
| `river_normal.png` | 1024², RGB8/linear | 程序化河面细波纹 | `js/materials.js` `M.waterMat`；`js/env.js#buildRiver` |
| `contact_shadow.png` | 512×256, RGBA | 程序化椭圆接触阴影 | `js/game.js` `contactShadow` |
| `cloud_shadow.png` | 512², R8 | 程序化低频云影噪声 | 地面宏观色差 / 云影平面 |
| `dirt_edge_fade.png` | 64×256, R8 | 程序化横向 alpha 渐变 | 土路两侧渐隐肩带 |
| `grass_tuft_card.png` | 512², RGBA | 程序化草簇卡片 | 中远景草 LOD |

## 2. 程序化 fallback

`assets/procedural/` 包含：

- `sky_golden.hdr` / `sky_golden.png`（`bakeSky`）
- `meadow_albedo/normal/rough.png`（`bakeMeadow`）
- `dirt_albedo/normal/rough.png`（`bakeDirt`）

运行：

```bash
node tools/bake.js
```

会重新生成程序化版本；由于顶层 live 文件是 CC0，`tools/bake.js` 默认把这四组写入 `assets/procedural/`，**不会覆盖** CC0 顶层文件。若要把工程完全还原成程序化版本：

```bash
cp assets/procedural/sky_golden.hdr assets/
cp assets/procedural/meadow_* assets/
cp assets/procedural/dirt_* assets/
```

注意：`js/materials.js` 的地面 UV repeat 是按真实 `sparse_grass` 的尺度调的（170），换回程序化纹理时需要重新调 `rep(T.meadowAlbedo, ...)`。

`node tools/bake.js --only grass` 可单独更新 `grass_blades.json`。

## 3. CC0 来源与许可

- **Poly Haven `evening_field`** — HDRI, CC0. https://polyhaven.com/a/evening_field
- **Poly Haven `sparse_grass`** — Diffuse / nor_gl / Rough, CC0. https://polyhaven.com/a/sparse_grass
- **Poly Haven `stony_dirt_path`** — Diffuse / nor_gl / Rough, CC0. https://polyhaven.com/a/stony_dirt_path
- 转换：Pillow 2K JPG → PNG；粗糙度转 8-bit 灰度；天空 tonemapped 预览 → 2048×1024 PNG。
- 其他程序化文件、`three.js r128 / GLTFLoader / DRACOLoader` 与 Ferrari 458 模型的许可见工程根 `index.html` 注释及原模型声明。

> 以上 Poly Haven 资产为 CC0，可随工程自由分发。若需替换为其他来源，文件必须保持同名/同分辨率，且 normal map 使用 OpenGL (+Y) 约定。

## 4. 仍建议 CC0 精修的项（非阻塞）

- `birch_bark.png` / `foliage_atlas.png`：程序化树冠在极近景仍有卡片感，可替换为 Poly Haven 白桦树皮/叶簇 2K PBR（CC0）。
- `grass_tuft_card.png`：可替换为真实干草 alpha 卡片；替换后检查 `M.grassCard` 的 alphaTest/颜色。
- `wool.png` / `yurt_felt.png`：已可用，若需要更真实蒙古包近景可替换 ambientCG 羊毛/毡布 CC0。

当前工程**不需要手动放置任何必填素材**；以上均为可选精修。
