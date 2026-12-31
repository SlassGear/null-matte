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
[![License: FSL-1.1-MIT](https://img.shields.io/badge/license-FSL--1.1--MIT-22D3EE.svg)](LICENSE)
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

Null Matte is licensed under the **[Functional Source License, Version 1.1, MIT Future License (`FSL-1.1-MIT`)](LICENSE)**:

- **Free for personal & commercial use**: individuals, indie teams and studios may use it free of charge, and may pass on free copies that keep the copyright notice and the license.
- **No commercial competing use, paid reselling, or hosted substitutes**: for 2 years from each version's release, you may not sell it, repackage or rebrand it as a competing commercial product, or offer it as a paid hosted service.
- **Converts to MIT after 2 years**: each version becomes available under the MIT License on the second anniversary of its release.
- **Your outputs**: SlassGear claims no rights or royalties over what you create.
- **SlassGear visual identity**: the names, logos, animations and machine artwork are not covered by this license, nor by MIT later. They are under [LICENSE-VI.md](LICENSE-VI.md).
- **Third-party components and models** stay under their own licenses, listed in [THIRD_PARTY.md](THIRD_PARTY.md).

**简体中文说明**：本软件采用 **[`FSL-1.1-MIT`](LICENSE)**（功能源许可，2 年后自动转 MIT），以英文许可正文为准。个人、独立团队和公司都可以免费使用，包括商用；保留版权和许可声明即可免费转发。每个版本发布后 2 年内，禁止收费倒卖、套壳竞品和收费托管；满 2 年后该版本自动转为 MIT。SlassGear 对你的产出不主张任何权利；SlassGear 的名称、标志、动画和机体图片（VI）不在本许可范围内，按 [LICENSE-VI.md](LICENSE-VI.md) 使用；第三方组件和 AI 模型各按 [THIRD_PARTY.md](THIRD_PARTY.md) 所列的原许可。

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
