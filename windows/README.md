# Windows 便携版构建

用 Electron 打包成免安装的便携版（解压即玩），并把车模图标注入 exe。

## 依赖

- Node.js 16+
- Electron Windows x64 运行时 zip（例如 `electron-v22.3.27-win32-x64.zip`，约 92MB）

## 构建

```bash
cd windows
npm i                      # 安装 resedit（纯 JS 的 PE 资源编辑器）
ELECTRON_ZIP=/path/to/electron-v22.3.27-win32-x64.zip bash build.sh
# 产物：OpenRoadGT-Windows-x64.zip 与 OpenRoadGT-win64/OpenRoadGT.exe
```

## 说明

- `main.js`：Electron 主进程，最大化窗口、强制高性能 GPU、加载 `game.html`
- `patch-exe.js`：用 resedit 把 `icon.ico` 注入 exe（图标 + 版本信息），无需 Wine/rcedit
- `icon.ico`：用内置 Ferrari 458 模型渲染生成的图标（16~256 多尺寸）
