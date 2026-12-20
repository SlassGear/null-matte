# 序列帧抠图工坊

![序列帧抠图工坊](brand/banner.png)

一个在浏览器里逐帧处理色键的 Web 工具。原图、配方、Alpha 预览和导出计算都留在本机。无需客户端、账号、模型或后端。

## 启动

使用 Node.js 24 和 pnpm 11.5.3。

```sh
pnpm install --frozen-lockfile
pnpm dev
```

开发入口是 http://127.0.0.1:18766/。运行 `pnpm build` 可生成静态 `dist/`，`pnpm preview` 可本地预览构建。静态托管须通过 HTTP 或 HTTPS 提供页面、WASM 和示例文件，不要直接双击 HTML。建议使用支持 Web Worker、WebAssembly 和 OffscreenCanvas 的桌面 Chrome、Edge 或 Firefox。

## 一次完整操作

1. 载入一个示例（像素图骑士两段、插画特效两张），或选择同尺寸 PNG/JPEG/WebP/GIF 图片、动画 WebP / GIF、PNG 序列 ZIP。无时序的手动序列以文件名自然排序，默认 24 fps。
2. 参数栏默认收起。未载入素材也可以先选抠图方式和调整参数，下次载入会应用到整段。同批导入的配方 JSON 优先。应用预设或取色成功后展开基础参数。「对照」支持直接在画面上左右拖动，底部滑杆也可用。切到「Alpha」只查看结果，点「调透明度」才展开对应高级参数。
3. 工具栏先选抠图方式，再选效果：「自动」按背景色挑选；「半透明」给插画、特效用，纱、烟、水花、发丝保留半透明，背景亮度不均也能抠匀；「色键」是硬边，给像素图、序列帧、卡通描边用；「不去背景」给已经透明的素材。半透明的效果有「保真」（发梢保留原本颜色）和「干净」（主体旁的半透明边缘压成暗灰，放到任何背景都没有色边）；自动另有「硬边 · 像素图」；色键在洋红底可选「保紫」或「宽」。导入的素材默认用「自动 · 保真」，工具栏下方写明选了什么。第一次打开会问一次使用场景，选「像素风、硬边」时自动默认用硬边，之后可在「怎么选」里修改。「我的预设」保存方式和全部参数。半透明的基础参数是背景容差和边缘腐蚀（把轮廓往里收几个像素，去掉残留的背景边或深色描边）。
4. 默认参数作用于整段。选「给当前帧单独调参」可以独立修改，应用整段预设时不会覆盖已锁定的帧。
5. 导出当前帧透明 PNG、带时序的 PNG ZIP 或无损透明 WebP。默认保留原尺寸。如果启用抠图后缩放，整段使用相同比例与透明补边，可选 BOX 或最近邻。
6. 用「导出配方」保存参数和单帧覆盖。换设备时重新导入素材和配方。只有帧内容匹配时才恢复对应单帧覆盖，未匹配的覆盖会提示跳过。

播放前会准备原尺寸预览帧。「原图」只解码，不计算色键。处理稍慢时画面和帧号会一起等待，暂停可取消缓冲。切帧、取色或更改配方时会暂停播放。

只自动保存配方和自定义预设，不自动保存素材。可重导入结果 ZIP，但它不包含可恢复的原工程。首版不导入 MP4 或 APNG。

### 文件与时序

- 配方兼容旧工具的 `muxian.recipe/1`。包含整段 `settings` 及逐帧 `overrides`，后者按输入帧文件 SHA-256 对照。`settings.mode` 是 `chroma`（色键）或 `unmix`（半透明），没有 `mode` 的旧配方按色键处理；`settings.decolor` 是半透明的边缘去色（0–100，缺省 0）；`preset` 记录起始的方式和效果（如 `auto`、`unmix-clean`、`chroma`），旧文件里的 `green`、`yellow`、`magenta` 读作 `chroma`。旧版本会忽略这些字段。
- PNG ZIP 内有 `frames/*.png` 及 `animation.json`。清单记录 `version: 1`、`size`、`loop` 与按顺序排列的 `frames[{path,duration_ms}]`。
- WebP 保留透明度和毫秒时序。编码器可以合并相邻的完全相同帧，合并前后有效时长相同。需要逐帧文件时选 PNG ZIP。
- 每次可处理至多 600 帧，画布单边不超过 8192 px 且总像素不超过 16,777,216。批次及 ZIP 帧有 512 MiB 的安全预算。

## 在 H3 Character Studio 中使用

Studio 用 `#host=h3studio` 打开工坊，通过消息协议 `h3studio.matting/1` 交换一段原帧：工坊先发 `hello`，Studio 发 `load`（PNG 序列 ZIP），用户抠好后点「回传 Studio」，工坊回传 `result`（同尺寸透明 PNG 序列 ZIP、配方和工具版本）；点「放弃」回传 `cancel`。两个 ZIP 都是上面的 `frames/*.png` + `animation.json` 格式。Studio 的桌面窗口通过注入的 `window.h3studioHost` 通信，网页嵌入时改用 `postMessage`，结果只发回送来原帧的来源。

`pnpm build:studio` 在 `output/studio/` 生成 `matting-web-<版本>.zip` 和 `studio-manifest.json`（版本、协议、大小、SHA-256）。ZIP 不含网站示例。两者随网站发布到 `/apps/matting/`，Studio 读清单后校验并缓存，工坊更新不需要重新打包 Studio。

## 开发

```sh
pnpm lint
pnpm test
pnpm build
pnpm exec playwright install chromium firefox
pnpm test:e2e
```

普通开发不需要 Python、Docker 或 H3 Studio。重制内置示例用 `python3 scripts/prepare-demos.py`（需要 Pillow 和同级 Studio 的对应源序列；两张插画示例的 PNG 本身就是源文件，脚本原样保留）。重建 WebP WASM 用 `pnpm codec:build`，仅这一步需要 Docker 和官方源码下载。工具链、校验和与许可见 [第三方说明](THIRD_PARTY.md)。贡献流程见 [CONTRIBUTING.md](CONTRIBUTING.md)。

代码采用 MIT，内置角色样片的来源和用途单列在 [EXAMPLES.md](EXAMPLES.md)。
