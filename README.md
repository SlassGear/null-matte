<div align="center">

<p>
  <img src="brand/sg-02-cart-256.png" width="128" height="128" alt="SG-02 Null Matte Cartridge" />
  &nbsp;&nbsp;&nbsp;&nbsp;
  <img src="brand/sg-02-unit-256.png" width="128" height="128" alt="SG-02 Null Matte Unit" />
</p>

# SG-02 Null Matte

**Browser-local Sprite Sheet Chroma Key & Matting Tool**  
序列帧抠图工坊 *(formerly `chroma-key-workbench-web`)*

[![CI](https://github.com/SlassGear/null-matte/actions/workflows/ci.yml/badge.svg)](https://github.com/SlassGear/null-matte/actions/workflows/ci.yml)
[![License: free use, no redistribution](https://img.shields.io/badge/license-Free%20use%20%C2%B7%20No%20redistribution-22D3EE.svg)](LICENSE)
[![Live App](https://img.shields.io/badge/Live-slassgear.com%2Fapps%2Fmatting-14171D?labelColor=252A34&color=22D3EE)](https://slassgear.com/apps/matting/)

*Part of the [SlassGear](https://slassgear.com) offline-first toolkit for indie game creators.*

</div>

---

**Null Matte** (`SG-02`) is a browser-local chroma keying and alpha-matting workbench for pixel-art sprite sequences, animated WebP/GIF clips, and semi-transparent illustrations (veils, smoke, splashes, hair). All decoding, matting, preview playback, and export run locally in your browser via Web Workers and `libwebp` WASM — **no uploads, no account, no backend**.

**SG-02 Null Matte（序列帧抠图工坊）** 是一个纯浏览器端运行的逐帧抠图与透明导出工具。原图、配方、Alpha 预览与无损编码全部留在本机完成，既可独立在浏览器中秒开使用，也可作为宿主插件由 **SG-01 Rift Frame** 唤起并无缝回传透明序列帧。

## Preview / 界面预览

| SlassGear Dark Theme (`#14171D` + `#22D3EE`) | Default Light Theme（默认浅色） |
| :---: | :---: |
| ![SG-02 Null Matte — SlassGear Dark Theme](brand/screenshot-slassgear.png) | ![SG-02 Null Matte — Light Theme](brand/screenshot-light.png) |

| Host Mode (`DOCKED · SG-01` 宿主快拆对接) | About Nameplate（SG-02 机体铭牌卡） |
| :---: | :---: |
| ![SG-02 Null Matte — Host Mode Docked with SG-01](brand/screenshot-docked.png) | ![SG-02 Null Matte — About Nameplate](brand/screenshot-about.png) |

## Online Usage / 在线使用

- **Live Web App**：[https://slassgear.com/apps/matting/](https://slassgear.com/apps/matting/)（零安装、零上传，静态页面即开即用）
- **Recommended Browsers**：Desktop Chrome, Edge, or Firefox with Web Worker, WebAssembly, and OffscreenCanvas support.

## Core Features / 核心特性

- **100% Browser-Local & Offline-First**：逐帧色键、反混合与 `libwebp` WASM 无损编码全部在本地 Web Worker 中完成，不上传任何素材。
- **Four Keying Modes（四档抠图方式）**：
  - **自动**：按背景色自动匹配最佳方案，并在工具栏下方写明选了什么。
  - **半透明（保真 / 干净）**：面向插画与特效，保留纱、烟、水花、玻璃与发丝的半透明层次，支持渐变幕布补偿、边缘腐蚀与边缘去色。
  - **色键（硬边 / 保紫 / 宽）**：面向像素画、序列帧动画与卡通描边，轮廓硬朗不发虚，洋红底默认保护紫色披风与描边。
  - **不去背景**：保留已有透明底，仅用于检查、缩放与重新封装导出。
- **Per-Frame Overrides & Portable Recipes**：支持逐帧对比预览（左右拖动对照线、原图 / 结果 / Alpha 视图）、单帧独立参数覆盖，以及 `muxian.recipe/1` 配方 JSON 导入导出（按帧 SHA-256 精确匹配）。
- **Flexible Lossless Export**：支持导出当前帧透明 PNG、带毫秒时序清单（`animation.json`）的透明 PNG 序列 ZIP，以及无损透明动画 WebP；可选抠图后等比缩放（最近邻硬像素 / BOX 区域平均）。
- **Optional SlassGear Dark Theme**：保留默认浅色与深色主题不变，新增可选 **SlassGear 暗色主题**（`#14171D` + `#252A34` + `#22D3EE`）。
- **Seamless SG-01 Host Mode**：支持通过 `#host=h3studio` 与 `h3studio.matting/1` 协议嵌入桌面宿主（**SG-01 Rift Frame** / 原 H3 Character Studio），唤起时顶栏自动点亮 `DOCKED · SG-01` 光学青徽章，抠好后一键回传并短闪确认。

## Workflow & Formats / 使用与文件说明

1. 载入内置示例（像素图骑士两段、插画特效两张），或拖入同尺寸 PNG / JPEG / WebP / GIF 图片、动画 WebP / GIF、PNG 序列文件夹（支持 `source.json`）或序列 ZIP。无时序手动序列按文件名自然排序，默认 24 fps。
2. 工具栏先选抠图方式，再选效果；「对照」视图支持直接在画布上左右拖动分割线对比边缘，「Alpha」视图可直接查看透明度并一键展开透明度参数。
3. 导出前可在「微调」面板调整整段参数或给单帧锁定独立参数，也可通过「我的预设」保存常用配置或用「导出配方」跨设备复用。

### Files & Timing / 文件与时序契约

- **配方 JSON（`muxian.recipe/1`）**：包含整段 `settings` 与按输入帧 SHA-256 匹配的逐帧 `overrides`，向后兼容旧版配方字段。
- **透明 PNG 序列 ZIP**：包含 `frames/*.png` 与 `animation.json`（记录 `version: 1`、`size`、`loop` 与 `frames[{path,duration_ms}]`）。
- **无损动画 WebP**：完整保留透明度与毫秒级时序；需逐帧独立文件时选 PNG ZIP。
- **安全上限**：单批最多 600 帧，单边不超过 8192 px 且单帧总像素不超过 16,777,216，单批总预算 512 MiB。

## Standalone Web vs. Host Mode / 独立模式与宿主模式

- **Standalone Web（独立模式）**：`pnpm build` 产出纯静态 `dist/`（含内置演示示例），通过 HTTP/HTTPS 托管即可使用（不要直接以 `file://` 双击打开）。
- **Host Mode（SG-01 宿主模式）**：**SG-01 Rift Frame**（原 H3 Character Studio）使用 `#host=h3studio` 与协议 `h3studio.matting/1` 唤起工坊并交换 `frames/*.png` + `animation.json` 序列 ZIP（`hello` → `load` → `result` / `cancel`），桌面端经注入的 `window.h3studioHost` 通信，网页嵌入经 `postMessage` 通信且仅回传至原片来源。
  - 运行 `pnpm build:studio` 会在 `output/studio/` 生成不含演示示例的 `matting-web-<version>.zip` 与 `studio-manifest.json`（含版本、协议、大小与 SHA-256），供宿主拉取校验与本地缓存。

## Local Development / 本地开发与构建

Requires **Node.js 24** and **pnpm 11.5.3**.

```sh
pnpm install --frozen-lockfile
pnpm dev
```

Dev server runs at `http://127.0.0.1:18766/`.

```sh
pnpm lint          # ESLint
pnpm test          # Vitest unit tests
pnpm build         # TypeScript check + production static build (dist/)
pnpm build:studio  # Package host bundle (output/studio/)
pnpm exec playwright install chromium firefox
pnpm test:e2e      # Playwright E2E tests across Chromium & Firefox
```

- Ordinary development requires no Python, Docker, or host desktop app.
- Rebuilding the bundled `libwebp` WASM codec uses `pnpm codec:build` (Docker required); toolchain, checksums, and third-party notices live in [THIRD_PARTY.md](THIRD_PARTY.md).
- Contribution guidelines live in [CONTRIBUTING.md](CONTRIBUTING.md).

## License / 许可

Free for personal and commercial use; redistribution, mirroring, repackaging and resale are not allowed. The terms are in the [SlassGear EULA](LICENSE). It applies from v0.5.1; versions up to v0.5.0 were released under MIT and stay under MIT.  
个人和商业使用均免费，禁止二次分发、镜像搬运、重新打包和倒卖，条款见 [SlassGear EULA](LICENSE)。自 v0.5.1 起适用；v0.5.0 及更早版本已按 MIT 发布，仍按 MIT 授权。

Third-party components keep their own licenses, listed in [THIRD_PARTY.md](THIRD_PARTY.md).  
Built-in sample sprites and illustration demos are documented separately in [EXAMPLES.md](EXAMPLES.md) (public demo/verification use only, no commercial use).

---

### More from SlassGear

| Unit | Tool | Description |
| :--- | :--- | :--- |
| **SG-00** | [Magi Dock](https://github.com/SlassGear/magi-dock) | Multi-agent CLI command dock（代理指挥台） |
| **SG-01** | [Rift Frame](https://github.com/SlassGear/rift-frame) | Local pixel-art character sprite workshop（像素角色工坊） |
| **SG-02** | [Null Matte](https://github.com/SlassGear/null-matte) | Browser-local sprite sheet chroma key & matting tool（序列帧抠图工坊） |
| **SG-03** | [Tape Deck](https://github.com/SlassGear/tape-deck) | Local AI music composition deck（本地作曲工坊） |

Explore the full suite at **[slassgear.com](https://slassgear.com)**.
