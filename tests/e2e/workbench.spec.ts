import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { decode, encode } from "fast-png";
import { strFromU8, strToU8, unzipSync, zipSync } from "fflate";
import { GifWriter } from "omggif";
import type { SequenceManifest } from "../../src/engine/types";

const slashUrl = "/#demo=gate-knight-b-slash-native&frame=1";
const walkUrl = "/#demo=gate-knight-b-walk-native&frame=1";
const loadSlash = "加载 B 版骑士 · 右挥斩";
const loadWalk = "加载 B 版骑士 · 正面行走";
// The first-run scenario question is answered for every test except those tagged @first-run.
test.beforeEach(async ({ page }, info) => {
  if (info.tags.includes("@first-run")) return;
  await page.addInitScript(() => localStorage.setItem("sequence-frame-keyer/v1/guide", JSON.stringify({ scenario: "unsure" })));
});
// Native-size assets can take longer to fetch, decode, or buffer on hosted runners, whose speed varies by about half.
const mediaReady = expect.configure({ timeout: 60_000 });

interface PlaybackTrace {
  main: number[];
  result: number[];
  decoded: number;
  keyed: number;
}
type TracedWindow = Window & { keyerTrace?: PlaybackTrace };

async function tracePlayback(page: Page) {
  await page.addInitScript(() => {
    const trace: PlaybackTrace = { main: [], result: [], decoded: 0, keyed: 0 };
    (window as TracedWindow).keyerTrace = trace;
    const draw = CanvasRenderingContext2D.prototype.drawImage;
    CanvasRenderingContext2D.prototype.drawImage = function (...args: unknown[]) {
      Reflect.apply(draw, this, args);
      const recorded = this.canvas.getAttribute("aria-label") === "当前帧预览" ? trace.main
        : this.canvas.getAttribute("aria-hidden") === "true" ? trace.result : null;
      if (!recorded) return;
      const seek = document.querySelector('[role="slider"][aria-label="选帧"]');
      const frame = Number(seek?.getAttribute("aria-valuenow"));
      if (frame && frame !== recorded.at(-1)) recorded.push(frame);
    };
    const post = Worker.prototype.postMessage;
    Worker.prototype.postMessage = function (message: { job?: { kind?: string; settings?: unknown } }, ...args: unknown[]) {
      if (message.job?.kind === "preview") {
        if (message.job.settings === null) trace.decoded++;
        else trace.keyed++;
      }
      Reflect.apply(post, this, [message, ...args]);
    };
  });
}

function playbackTrace(page: Page) {
  return page.evaluate(() => (window as TracedWindow).keyerTrace!);
}

test("非循环播放逐帧绘制完整原尺寸挥斩", async ({ page }) => {
  test.setTimeout(120_000);
  await tracePlayback(page);
  await page.goto(slashUrl);
  await mediaReady(page.getByText(/透明 \d+\.\d%/)).toBeVisible();
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect(page.getByRole("button", { name: "暂停", exact: true })).toBeVisible();
  await mediaReady(page.getByText("56 / 56", { exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "播放", exact: true })).toBeVisible();
  const trace = await playbackTrace(page);
  const order = Array.from({ length: 56 }, (_, i) => i + 1);
  expect(trace.main).toEqual(order);
  expect(trace.result).toEqual(order);
});

test("原图解码连续循环，暂停和切帧不会被旧任务覆盖", async ({ page }) => {
  await tracePlayback(page);
  await page.goto(walkUrl);
  const pick = page.getByRole("button", { name: "从画面取色" });
  await mediaReady(pick).toBeEnabled();
  await page.getByRole("tab", { name: "原图", exact: true }).click();
  await mediaReady(pick).toBeEnabled();
  await page.evaluate(() => {
    const trace = (window as TracedWindow).keyerTrace!;
    trace.main.length = trace.result.length = trace.decoded = trace.keyed = 0;
  });
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect.poll(async () => (await playbackTrace(page)).main.length, { timeout: 15_000 }).toBeGreaterThan(26);
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  const trace = await playbackTrace(page);
  expect(trace.main.slice(0, 27)).toEqual([...Array.from({ length: 26 }, (_, i) => i + 1), 1]);
  expect(trace.result).toEqual([]);
  expect(trace.decoded).toBeGreaterThan(0);
  expect(trace.keyed).toBe(0);
  const seek = page.getByRole("slider", { name: "选帧" });
  const paused = await seek.getAttribute("aria-valuenow");
  const destination = paused === "9" ? 10 : 9;
  await page.getByRole("button", { name: `选第 ${destination} 帧`, exact: true }).click();
  await mediaReady(pick).toBeEnabled();
  await expect.poll(async () => (await playbackTrace(page)).main.at(-1)).toBe(destination);
  expect((await playbackTrace(page)).main.at(-2)).toBe(Number(paused));
});

async function importFiles(page: Page, files: Parameters<ReturnType<Page["getByLabel"]>["setInputFiles"]>[0]) {
  await page.getByRole("button", { name: "导入", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "导入素材" });
  await modal.getByLabel("选择要导入的文件", { exact: true }).setInputFiles(files);
  await modal.getByRole("button", { name: "导入", exact: true }).click();
  return modal;
}

async function saveMedia(page: Page, format: RegExp, scale?: { width: number; height: number; box: boolean }) {
  await page.getByRole("button", { name: "导出", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "导出透明素材" });
  await modal.getByRole("combobox", { name: "导出格式" }).click();
  await page.getByRole("option", { name: format }).click();
  const sizing = modal.getByRole("switch", { name: "抠图后缩放" });
  const checked = await sizing.getAttribute("aria-checked") === "true";
  if (checked !== !!scale) await sizing.click();
  if (scale) {
    await modal.getByLabel("目标宽度").fill(String(scale.width));
    await modal.getByLabel("目标高度").fill(String(scale.height));
    await modal.getByRole("combobox", { name: "缩放算法" }).click();
    await page.getByRole("option", { name: scale.box ? /^BOX/ : /^最近邻/ }).click();
  }
  const event = page.waitForEvent("download");
  await modal.getByRole("button", { name: "下载成品" }).click();
  const dl = await event;
  await expect(modal).toBeHidden();
  return { path: (await dl.path())!, name: dl.suggestedFilename() };
}

function sequence(bytes: Buffer) {
  const entries = unzipSync(bytes);
  return { entries, meta: JSON.parse(strFromU8(entries["animation.json"])) as SequenceManifest };
}

const methodRadio = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "抠图方式" }).getByRole("radio", { name, exact: true });
const effectRadio = (page: Page, name: string) =>
  page.getByRole("radiogroup", { name: "效果" }).getByRole("radio", { name, exact: true });
const keyStatus = (page: Page) => page.getByLabel("当前抠图方式");

test("demo → per-frame recipe → transparent PNG ZIP round-trip", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto("/");
  await expect(page).toHaveTitle("Null Matte — 序列帧抠图工坊 | SlassGear");
  await expect(page.getByRole("region", { name: "素材与示例" }).getByRole("button", { name: /^加载 / })).toHaveCount(4);
  await page.getByRole("button", { name: loadSlash, exact: true }).click();
  await mediaReady(page.getByLabel("当前帧预览")).toHaveAttribute("width", "704");
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("height", "576");
  await expect(page.getByText("0 ms / 2333 ms", { exact: true })).toBeVisible();
  await expect(methodRadio(page, "色键")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "保紫")).toHaveAttribute("aria-checked", "true");
  const panel = page.getByRole("button", { name: "微调" });
  await expect(panel).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "选第 2 帧", exact: true }).click();
  await panel.click();
  await page.getByRole("button", { name: "单独调整某一帧" }).click();
  await page.getByRole("button", { name: "给当前帧单独调参" }).click();
  const hue = page.getByRole("slider", { name: "背景容差" });
  await hue.press("ArrowRight");
  await expect(hue).toHaveAttribute("aria-valuenow", "15");
  const out = page.waitForEvent("download");
  await page.getByRole("button", { name: "更多" }).click();
  await page.getByRole("menuitem", { name: "导出配方" }).click();
  const recipe = await out;
  const data = JSON.parse(await readFile((await recipe.path())!, "utf8"));
  expect(data).toMatchObject({ schema: "muxian.recipe/1", settings: { hue: 14 }, overrides: [{ index: 1, settings: { hue: 15 } }] });
  await page.getByRole("button", { name: "恢复使用整段参数" }).click();
  await expect(hue).toHaveAttribute("aria-valuenow", "14");
  await panel.click();
  const imported = await importFiles(page, {
    name: "copy.recipe.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  await expect(imported).toBeHidden();
  await expect(panel).toHaveAttribute("aria-expanded", "false");
  await panel.click();
  await expect(hue).toHaveAttribute("aria-valuenow", "15");
  await page.getByRole("tab", { name: "Alpha", exact: true }).click();
  await expect(page.getByRole("tab", { name: "Alpha", exact: true })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "对照", exact: true }).click();

  const zip = await saveMedia(page, /透明 PNG 序列 ZIP/, { width: 80, height: 48, box: true });
  const { meta, entries } = sequence(await readFile(zip.path));
  expect(meta.size).toEqual([80, 48]);
  expect(meta.frames).toHaveLength(56);
  expect(meta.frames.reduce((n, f) => n + f.duration_ms, 0)).toBe(2333);
  const first = decode(entries[meta.frames[0].path]);
  expect([first.width, first.height, first.channels]).toEqual([80, 48, 4]);
  expect(first.data[3]).toBe(0);
  expect(first.data.some((v, i) => i % 4 === 3 && v === 255)).toBeTruthy();

  const zipImport = await importFiles(page, {
    name: "roundtrip.zip", mimeType: "application/zip", buffer: await readFile(zip.path),
  });
  await mediaReady(zipImport).toBeHidden();
  await expect(page.getByText("80 × 48 px", { exact: true })).toBeVisible();
  await expect(page.getByText("0 ms / 2333 ms", { exact: true })).toBeVisible();
});

test("demo → animated WebP round-trip → another demo", async ({ page }) => {
  test.setTimeout(240_000);
  await page.goto("/");
  await page.getByRole("button", { name: loadSlash, exact: true }).click();
  await mediaReady(page.getByLabel("当前帧预览")).toHaveAttribute("width", "704");
  const webp = await saveMedia(page, /无损 WebP/);
  const bytes = await readFile(webp.path);
  expect(bytes.subarray(8, 12).toString()).toBe("WEBP");
  const roundTrip = await importFiles(page, { name: "roundtrip.webp", mimeType: "image/webp", buffer: bytes });
  await mediaReady(roundTrip).toBeHidden();
  await expect(page.getByText("0 ms / 2333 ms", { exact: true })).toBeVisible();
  await mediaReady(page.getByLabel("当前帧预览")).toHaveAttribute("width", "704");
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("height", "576");
  // A transparent re-import: 自动 keeps its alpha.
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「不去背景」");

  await page.getByRole("button", { name: loadWalk, exact: true }).click();
  await mediaReady(page.getByRole("combobox", { name: "选择素材" })).toContainText("正面行走");
  await expect(page.getByText("1 / 26", { exact: true })).toBeVisible();
  await expect(page.getByText("0 ms / 1083 ms", { exact: true })).toBeVisible();
  await mediaReady(page.getByLabel("当前帧预览")).toHaveAttribute("width", "768");
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("height", "768");
});

test("invalid size does not replace the current clip", async ({ page }) => {
  await page.goto(slashUrl);
  await mediaReady(page.getByLabel("当前帧预览")).toBeVisible();
  const png = (width: number) => Buffer.from(encode({ width, height: 1, channels: 4, data: new Uint8Array(width * 4) }));
  const modal = await importFiles(page, [
    { name: "f1.png", mimeType: "image/png", buffer: png(1) },
    { name: "f2.png", mimeType: "image/png", buffer: png(2) },
  ]);
  await expect(modal.getByRole("alert")).toContainText("素材未替换");
  await page.keyboard.press("Escape");
  await expect(page.getByText("704 × 576 px", { exact: true })).toBeVisible();
});

test("桌面面板只随“微调”展开，高级参数默认收起、按组显示", async ({ page }) => {
  await page.goto(slashUrl);
  const monitor = page.getByRole("region", { name: "动画监看" });
  const toggle = page.getByRole("button", { name: "微调" });
  const sidebar = page.getByRole("complementary", { name: "微调" });
  const alpha = page.getByRole("tab", { name: "Alpha", exact: true });
  const alphaGroup = sidebar.getByRole("button", { name: "透明度与轮廓" });
  const chromaGroup = sidebar.getByRole("button", { name: "颜色范围与去色边" });
  const black = sidebar.getByRole("slider", { name: "Alpha 黑场" });
  await mediaReady(page.getByLabel("当前帧预览")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const wide = (await monitor.boundingBox())!.width;

  await toggle.click();
  await expect(sidebar.getByRole("slider")).toHaveCount(2);
  await expect(alphaGroup).toHaveAttribute("aria-expanded", "false");
  await expect(chromaGroup).toHaveAttribute("aria-expanded", "false");
  await sidebar.getByRole("button", { name: "说明：背景容差" }).click();
  await expect(page.getByText(/衣服或特效颜色接近背景色时调小/)).toBeVisible();
  await page.keyboard.press("Escape");
  await toggle.click();
  await expect(sidebar).toHaveCount(0);

  await alpha.click();
  await page.getByRole("button", { name: "调透明度" }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  expect((await monitor.boundingBox())!.width).toBeLessThan(wide - 250);
  await expect(alpha).toHaveAttribute("aria-selected", "true");
  await expect(alphaGroup).toBeFocused();
  await expect(alphaGroup).toHaveAttribute("aria-expanded", "true");
  await expect(chromaGroup).toHaveAttribute("aria-expanded", "false");
  await expect(sidebar.getByRole("slider", { name: "边缘羽化" })).toBeInViewport();
  await black.press("Home");
  await black.press("ArrowRight");
  await expect(black).toHaveAttribute("aria-valuenow", "1");
  await expect(effectRadio(page, "保紫")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "保紫")).toContainText("已调整");
  await expect(alphaGroup.locator('[aria-label="已改动"]')).toBeVisible();
  await chromaGroup.click();
  await expect(black).toHaveCount(0);
  await expect(sidebar.getByRole("slider", { name: "最低饱和度" })).toBeVisible();
  await alphaGroup.click();
  await expect(black).toHaveAttribute("aria-valuenow", "1");

  // Clicking the adjusted effect restores it; choosing an effect does not open the panel.
  await toggle.press("Enter");
  await expect(toggle).toBeFocused();
  await expect(sidebar).toHaveCount(0);
  expect((await monitor.boundingBox())!.width).toBe(wide);
  await effectRadio(page, "保紫").click();
  await expect(effectRadio(page, "保紫")).not.toContainText("已调整");
  await effectRadio(page, "宽").click();
  await expect(effectRadio(page, "宽")).toHaveAttribute("aria-checked", "true");
  await expect(methodRadio(page, "色键")).toHaveAttribute("aria-checked", "true");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("button", { name: loadWalk, exact: true }).click();
  await mediaReady(page.getByRole("combobox", { name: "选择素材" })).toContainText("正面行走");
  // The old 绿幕 card is 色键 on a green screen, which has a single effect.
  await expect(methodRadio(page, "色键")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("radiogroup", { name: "效果" })).toHaveCount(0);
  await page.reload();
  await mediaReady(page.getByLabel("当前帧预览")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("窄屏取色时释放画布，取到的颜色直接显示在工具栏", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto("/");
  const rgba = new Uint8Array(24 * 16 * 4);
  for (let y = 0; y < 16; y++) {
    for (let x = 12; x < 24; x++) rgba.set([0, 170, 61, 255], (y * 24 + x) * 4);
  }
  const imported = await importFiles(page, {
    name: "sample.png", mimeType: "image/png", buffer: Buffer.from(encode({ width: 24, height: 16, channels: 4, data: rgba })),
  });
  await expect(imported).toBeHidden();
  const canvas = page.getByLabel("当前帧预览");
  await expect(canvas).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(390);
  const toggle = page.getByRole("button", { name: "微调" });
  const sheet = page.getByRole("dialog", { name: "微调" });
  const quickPick = page.getByRole("group", { name: "抠图工具" }).getByRole("button", { name: "从画面取色" });
  await toggle.press("Enter");
  await expect(sheet.getByRole("slider", { name: "背景容差" })).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(sheet).toBeHidden();

  const box = (await canvas.boundingBox())!;
  await quickPick.click();
  await expect(quickPick).toHaveAttribute("aria-pressed", "true");
  await canvas.click({ position: { x: box.width / 4, y: box.height / 2 } });
  await expect(page.getByText("没有采到不透明像素，请换个位置取色。")).toBeVisible();
  await quickPick.click();
  await canvas.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
  await expect(page.getByLabel("背景色十六进制值")).toHaveValue("#00aa3d");
  await expect(sheet).toBeHidden();
  await page.getByRole("tab", { name: "Alpha", exact: true }).click();
  await page.getByRole("button", { name: "调透明度" }).click();
  const alphaGroup = sheet.getByRole("button", { name: "透明度与轮廓" });
  await expect(alphaGroup).toBeFocused();
  await expect(alphaGroup).toHaveAttribute("aria-expanded", "true");
  await expect(sheet.getByRole("button", { name: "颜色范围与去色边" })).toHaveAttribute("aria-expanded", "false");
  await expect(sheet.getByRole("slider", { name: "边缘羽化" })).toBeInViewport();
});

test("空白页可先选和调节抠图方式，导入后用作整段参数", async ({ page }) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "微调" });
  const hue = page.getByRole("slider", { name: "背景容差" });
  await methodRadio(page, "色键").click();
  await expect(methodRadio(page, "色键")).toHaveAttribute("aria-checked", "true");
  await expect(page.getByRole("button", { name: "从画面取色" })).toBeDisabled();
  await toggle.click();
  await expect(hue).toHaveAttribute("aria-valuenow", "27");
  await hue.press("ArrowRight");
  await expect(hue).toHaveAttribute("aria-valuenow", "28");
  await toggle.click();

  const imported = await importFiles(page, {
    name: "preview.png", mimeType: "image/png",
    buffer: Buffer.from(encode({ width: 1, height: 1, channels: 4, data: new Uint8Array([230, 3, 187, 255]) })),
  });
  await expect(imported).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(hue).toHaveAttribute("aria-valuenow", "28");
  // 色键 on the magenta screen is the wide effect, with the hand-tuned value kept.
  await expect(methodRadio(page, "色键")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "宽")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "宽")).toContainText("已调整");
});

test("画面上直接拖动对照线，手柄可用键盘移动，取色仍可用", async ({ page }) => {
  await page.goto(walkUrl);
  const canvas = page.getByLabel("当前帧预览");
  const slider = page.getByRole("slider", { name: "对照分割线" });
  await mediaReady(canvas).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.2, y, { steps: 4 });
  await expect(slider).toHaveAttribute("aria-valuenow", "20");
  await page.mouse.move(bounds.x + bounds.width + 10, y, { steps: 4 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuenow", "95");
  await slider.focus();
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuenow", "93");
  const result = canvas.locator("..").locator('canvas[aria-hidden="true"]');
  await expect(result).toHaveCSS("clip-path", /93%\)$/);

  await page.getByRole("button", { name: "从画面取色" }).click();
  await canvas.click({ position: { x: bounds.width / 5, y: 6 } });
  await expect(page.getByText(/背景色已设为/)).toBeVisible();
  await expect(slider).toHaveAttribute("aria-valuenow", "93");
});

const magentaPng = (seed: number) => Buffer.from(encode({
  width: 4, height: 4, channels: 4, data: new Uint8Array(Array.from({ length: 16 }, (_, i) => i === 5 ? [seed, 90, 60, 255] : [230, 3, 187, 255]).flat()),
}));

test("H3 输出文件夹：source.json 当作帧清单，其它文件被忽略并说明", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "导入", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "导入素材" });
  const source = {
    schema_version: 1, label: "Gate Knight / E", size: [4, 4], provenance: { loop: false },
    frames: [0, 1, 2].map(i => ({ path: `source/0000${i}.png`, duration: "1/24", index: i })),
  };
  await modal.getByLabel("选择要导入的文件", { exact: true }).setInputFiles([
    { name: "00002.png", mimeType: "image/png", buffer: magentaPng(30) },
    { name: "00000.png", mimeType: "image/png", buffer: magentaPng(10) },
    { name: "00001.png", mimeType: "image/png", buffer: magentaPng(20) },
    { name: "source.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(source)) },
    { name: "notes.txt", mimeType: "text/plain", buffer: Buffer.from("hello") },
  ]);
  const summary = modal.getByLabel("导入内容");
  await expect(summary).toContainText("3 张图片 · 按 source.json 排序，24 fps，不循环");
  await expect(summary).toContainText("素材名：Gate Knight / E");
  await expect(summary).toContainText("notes.txt（不支持的格式）");
  await expect(modal.getByRole("alert")).toHaveCount(0);
  await expect(modal.getByLabel(/帧率/)).toHaveCount(0);
  await modal.getByRole("button", { name: "导入", exact: true }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByText(/已导入 3 帧 · 约 24 fps，不循环（按 source.json） · 忽略 1 个文件/)).toBeVisible();
  await expect(page.getByRole("combobox", { name: "选择素材" })).toContainText("Gate Knight / E");
  await expect(page.getByRole("switch", { name: "循环" })).toHaveAttribute("aria-checked", "false");
  await expect(page.getByText("0 ms / 125 ms", { exact: true })).toBeVisible();
  // Imports start on 自动, which keeps chroma with purple protection on a magenta screen.
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「色键 · 保紫」");
});

// 16×12 magenta GIF, a 4×4 brown square stepping right; delays 80, 80 and 0 ms (plays as 100 ms), loops forever.
function walkGif() {
  const buf = new Uint8Array(4096);
  const writer = new GifWriter(buf, 16, 12, { palette: [0xff00ff, 0x5a3c28, 0xffffff, 0x000000], loop: 0 });
  [2, 6, 10].forEach((left, i) => writer.addFrame(0, 0, 16, 12,
    Array.from({ length: 192 }, (_, p) => p % 16 >= left && p % 16 < left + 4 && p >= 64 && p < 128 ? 1 : 0),
    { delay: [8, 8, 0][i] }));
  return Buffer.from(buf.subarray(0, writer.end()));
}

test("动画 GIF 按原时长和循环导入，抠图后导出逐帧 PNG", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "导入", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "导入素材" });
  await modal.getByLabel("选择要导入的文件", { exact: true })
    .setInputFiles({ name: "walk.gif", mimeType: "image/gif", buffer: walkGif() });
  await expect(modal.getByLabel("导入内容")).toContainText("GIF · walk.gif（动画保留原时长）");
  await expect(modal.getByLabel(/帧率/)).toHaveCount(0);
  await modal.getByRole("button", { name: "导入", exact: true }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByText("已导入 3 帧 · 约 12 fps · GIF 中 1 帧时长过短，按 100 ms 播放（与浏览器一致）。")).toBeVisible();
  await expect(page.getByRole("switch", { name: "循环" })).toHaveAttribute("aria-checked", "true");
  await expect(page.getByText("0 ms / 260 ms", { exact: true })).toBeVisible();
  await expect(page.getByText("16 × 12 px", { exact: true })).toBeVisible();

  const zip = await saveMedia(page, /透明 PNG 序列 ZIP/);
  const { meta, entries } = sequence(await readFile(zip.path));
  expect(meta.size).toEqual([16, 12]);
  expect(meta.frames.map(f => f.duration_ms)).toEqual([80, 80, 100]);
  const last = decode(entries[meta.frames[2].path]);
  const alpha = (x: number, y: number) => last.data[(y * 16 + x) * 4 + 3];
  expect([alpha(0, 0), alpha(11, 5)]).toEqual([0, 255]);
});

test("阻断提示写明原因，重新选择后旧提示消失", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "导入", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "导入素材" });
  const input = modal.getByLabel("选择要导入的文件", { exact: true });
  const recipe = (name: string) => ({ name, mimeType: "application/json",
    buffer: Buffer.from(JSON.stringify({ schema: "muxian.recipe/1", settings: { hue: 20 } })) });
  await input.setInputFiles([recipe("a.recipe.json"), recipe("b.recipe.json")]);
  await expect(modal.getByRole("alert")).toContainText("一次只能应用一份配方：a.recipe.json、b.recipe.json");
  await expect(modal.getByRole("button", { name: "导入", exact: true })).toBeDisabled();
  await input.setInputFiles([recipe("a.recipe.json")]);
  await expect(modal.getByRole("alert")).toContainText("配方需要配合素材使用");
  await input.setInputFiles([{ name: "x.png", mimeType: "image/png", buffer: magentaPng(1) }]);
  await expect(modal.getByRole("alert")).toHaveCount(0);
  await expect(modal.getByRole("button", { name: "导入", exact: true })).toBeEnabled();
});

test("把文件拖到页面任意位置会打开导入对话框", async ({ page }) => {
  await page.goto("/");
  await expect(page.getByRole("button", { name: /试用示例/ })).toHaveCount(4);
  const bytes = [...magentaPng(5)];
  await page.evaluate(data => {
    const dt = new DataTransfer();
    dt.items.add(new File([new Uint8Array(data)], "drop.png", { type: "image/png" }));
    for (const type of ["dragenter", "dragover", "drop"]) {
      document.querySelector("main")!.dispatchEvent(new DragEvent(type, { dataTransfer: dt, bubbles: true, cancelable: true }));
    }
  }, bytes);
  const modal = page.getByRole("dialog", { name: "导入素材" });
  await expect(modal).toBeVisible();
  await expect(modal.getByLabel("导入内容")).toContainText("1 张图片 · drop.png");
  await modal.getByRole("button", { name: "导入", exact: true }).click();
  await expect(modal).toBeHidden();
  await expect(page.getByText("4 × 4 px", { exact: true })).toBeVisible();
});

test("空白页的示例按钮直接载入示例，洋红示例使用色键 · 保紫", async ({ page }) => {
  await page.goto("/");
  await page.getByRole("button", { name: "试用示例 B 版骑士 · 右挥斩" }).click();
  await mediaReady(page.getByLabel("当前帧预览")).toHaveAttribute("width", "704");
  await expect(page.getByText(/已载入示例 · B 版骑士 · 右挥斩 · 「色键 · 保紫」/)).toBeVisible();
  await expect(effectRadio(page, "保紫")).toHaveAttribute("aria-checked", "true");
});

test("示例按用途分组，插画示例用自动 · 保真保留半透明", async ({ page }) => {
  await page.goto("/");
  const library = page.getByRole("region", { name: "素材与示例" });
  await expect(library.getByRole("group", { name: "像素图 · 硬边" }).getByRole("button")).toHaveCount(2);
  await expect(library.getByRole("group", { name: "插画特效 · 半透明" }).getByRole("button")).toHaveCount(2);
  await library.getByRole("button", { name: "加载 白纱少女 · 纱与烟", exact: true }).click();
  await mediaReady(page.getByLabel("当前帧预览")).toHaveAttribute("width", "1254");
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "保真")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「半透明 · 保真」");
});

interface HostWindow extends Window { hostSent?: unknown[]; hostDeliver?: (message: unknown) => void }
async function fakeHost(page: Page) {
  await page.addInitScript(() => {
    const w = window as HostWindow;
    w.hostSent = [];
    let listener: ((message: unknown) => void) | null = null;
    w.h3studioHost = {
      send: message => w.hostSent!.push(message),
      onMessage: callback => { listener = callback; return () => { listener = null; }; },
    };
    w.hostDeliver = message => listener?.(message);
  });
}
const sentTypes = (page: Page) => page.evaluate(() => (window as HostWindow).hostSent!.map(m => (m as { type: string }).type));
function studioZip() {
  return zipSync({
    "frames/00000.png": magentaPng(10), "frames/00001.png": magentaPng(20),
    "animation.json": strToU8(JSON.stringify({ version: 1, size: [4, 4], loop: false, frames: [
      { path: "frames/00000.png", duration_ms: 83 }, { path: "frames/00001.png", duration_ms: 42 }] })),
    "h3studio.json": strToU8(JSON.stringify({ schema: "h3studio.matting-source", source: "abc" })),
  });
}
async function deliver(page: Page, message: Record<string, unknown>, zip: Uint8Array) {
  await page.evaluate(([m, bytes]) => (window as HostWindow).hostDeliver!({ ...m, zip: new Uint8Array(bytes).buffer }),
    [message, Array.from(zip)] as const);
}

test("宿主模式：Studio 送来一段原帧，抠好后回传同尺寸透明 PNG ZIP", async ({ page }) => {
  await fakeHost(page);
  await page.goto("/#host=h3studio");
  await expect.poll(() => sentTypes(page)).toEqual(["hello"]);
  const dockBadge = page.locator('[data-slot="host-dock-badge"]');
  await expect(dockBadge).toBeVisible();
  await expect(dockBadge).toContainText("DOCKED · SG-01");
  const hello = await page.evaluate(() => (window as HostWindow).hostSent![0]);
  expect(hello).toMatchObject({ protocol: "h3studio.matting/1", tool: { name: "chroma-key-workbench-web" } });
  await expect(page.getByRole("button", { name: "回传 Studio" })).toHaveCount(0);
  // Messages without the protocol, or with another job shape, are ignored.
  await deliver(page, { type: "load", job_id: "x", label: "wrong" }, studioZip());
  await deliver(page, { protocol: "h3studio.matting/1", type: "load", job_id: "job-1", label: "Raw H3 · Walk · S" }, studioZip());
  await expect(page.getByText("来自 H3 Character Studio · Raw H3 · Walk · S")).toBeVisible();
  await expect(page.getByText("0 ms / 125 ms", { exact: true })).toBeVisible();
  await page.getByRole("button", { name: "回传 Studio" }).click();
  await expect(page.getByText("已回传 Studio。")).toBeVisible();
  await expect(dockBadge).toHaveAttribute("data-flash", "true");
  expect(await sentTypes(page)).toEqual(["hello", "result"]);
  const result = await page.evaluate(() => {
    const m = (window as HostWindow).hostSent![1] as { job_id: string; zip: ArrayBuffer; tool: { name: string }; recipe: { schema: string } };
    return { job: m.job_id, tool: m.tool.name, recipe: m.recipe.schema, zip: Array.from(new Uint8Array(m.zip)) };
  });
  expect(result).toMatchObject({ job: "job-1", tool: "chroma-key-workbench-web", recipe: "muxian.recipe/1" });
  const { meta, entries } = sequence(Buffer.from(result.zip));
  expect(meta).toMatchObject({ size: [4, 4], loop: false });
  expect(meta.frames.map(f => f.duration_ms)).toEqual([83, 42]);
  const first = decode(entries[meta.frames[0].path]);
  expect([first.width, first.height, first.data[3], first.data[5 * 4 + 3]]).toEqual([4, 4, 0, 255]);

  await page.getByRole("button", { name: "放弃" }).click();
  expect(await sentTypes(page)).toEqual(["hello", "result", "cancel"]);
  await expect(page.getByRole("button", { name: "回传 Studio" })).toHaveCount(0);
});

// 64×48 green screen with grey smoke at 40 % (x 6–25, y 6–25) and an opaque yellow block (x 34–53, y 6–25).
function smokePng() {
  const width = 64, height = 48, data = new Uint8Array(width * height * 4);
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    let rgb = [4, 237, 13];
    if (x >= 6 && x < 26 && y >= 6 && y < 26) rgb = rgb.map(v => Math.round(0.4 * 230 + 0.6 * v));
    if (x >= 34 && x < 54 && y >= 6 && y < 26) rgb = [240, 220, 30];
    data.set([...rgb, 255], (y * width + x) * 4);
  }
  return Buffer.from(encode({ width, height, channels: 4, data }));
}
const pixel = (png: ReturnType<typeof decode>, x: number, y: number) =>
  Array.from(png.data.subarray((y * png.width + x) * 4, (y * png.width + x) * 4 + 4));
async function firstFrame(page: Page) {
  const zip = await saveMedia(page, /透明 PNG 序列 ZIP/);
  const { meta, entries } = sequence(await readFile(zip.path));
  return decode(entries[meta.frames[0].path]);
}

for (const viewport of [{ width: 1280, height: 720 }, { width: 1024, height: 768 }]) {
  test(`绿幕素材默认自动选保留半透明，烟雾导出为半透明，边缘腐蚀收缩轮廓（${viewport.width}×${viewport.height}）`, async ({ page }) => {
    await page.setViewportSize(viewport);
    await page.goto("/");
    const imported = await importFiles(page, { name: "smoke.png", mimeType: "image/png", buffer: smokePng() });
    await expect(imported).toBeHidden();
    await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
    await expect(effectRadio(page, "保真")).toHaveAttribute("aria-checked", "true");
    await expect(effectRadio(page, "硬边")).toBeInViewport();
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(viewport.width);

    const sidebar = page.getByRole("complementary", { name: "微调" });
    await page.getByRole("button", { name: "微调" }).click();
    await expect(keyStatus(page)).toContainText("自动 · 保真：选了「半透明 · 保真」");
    await expect(sidebar.getByRole("heading", { name: "微调 · 半透明" })).toBeVisible();
    await expect(sidebar.getByRole("slider")).toHaveCount(2);
    await expect(sidebar.getByRole("slider", { name: "背景容差" })).toHaveAttribute("aria-valuenow", "2.5");
    const erosion = sidebar.getByRole("slider", { name: "边缘腐蚀" });
    await expect(erosion).toHaveAttribute("aria-valuenow", "0");

    const keyed = await firstFrame(page);
    const [r, g, b, a] = pixel(keyed, 15, 15);
    expect(Math.abs(a - 102)).toBeLessThanOrEqual(13);
    expect(g).toBeLessThanOrEqual(Math.max(r, b) + 3);
    expect(Math.min(r, g, b)).toBeGreaterThan(200);
    expect(pixel(keyed, 2, 40)[3]).toBe(0);
    expect(pixel(keyed, 44, 16)).toEqual([240, 220, 30, 255]);
    expect(pixel(keyed, 34, 16)[3]).toBe(255);

    await erosion.press("ArrowRight");
    await erosion.press("ArrowRight");
    await expect(erosion).toHaveAttribute("aria-valuenow", "2");
    await expect(effectRadio(page, "保真")).toContainText("已调整");
    // Erosion replaces the signed edge slider instead of showing the same value twice.
    await sidebar.getByRole("button", { name: "透明度与轮廓" }).click();
    await expect(sidebar.getByRole("slider", { name: "边缘扩张" })).toHaveCount(0);
    const eroded = await firstFrame(page);
    expect([pixel(eroded, 35, 16)[3], pixel(eroded, 36, 16)[3], pixel(eroded, 51, 16)[3], pixel(eroded, 52, 16)[3]])
      .toEqual([0, 255, 255, 0]);
  });
}

test("切换抠图方式时参数随方式变化，配方记住半透明和调整", async ({ page }) => {
  await page.goto("/");
  await expect(await importFiles(page, { name: "smoke.png", mimeType: "image/png", buffer: smokePng() })).toBeHidden();
  const sidebar = page.getByRole("complementary", { name: "微调" });
  await page.getByRole("button", { name: "微调" }).click();

  await methodRadio(page, "色键").click();
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "false");
  await expect(keyStatus(page)).toContainText("色键：硬边，给像素图");
  await expect(sidebar.getByRole("slider", { name: "过渡柔度" })).toBeVisible();
  await expect(sidebar.getByRole("slider", { name: "边缘腐蚀" })).toHaveCount(0);

  await methodRadio(page, "半透明").click();
  await expect(effectRadio(page, "保真")).toHaveAttribute("aria-checked", "true");
  const tolerance = sidebar.getByRole("slider", { name: "背景容差" });
  await tolerance.press("ArrowRight");
  await expect(tolerance).toHaveAttribute("aria-valuenow", "3");
  await sidebar.getByRole("button", { name: "颜色与边缘" }).click();
  for (const name of ["边缘去色", "实心阈值", "溢色平衡", "渐变幕布"]) await expect(sidebar.getByRole("slider", { name })).toBeVisible();
  await expect(sidebar.getByRole("slider", { name: "边缘去色" })).toHaveAttribute("aria-valuenow", "0");
  await expect(sidebar.getByRole("slider", { name: "最低饱和度" })).toHaveCount(0);
  // Picking the active method again keeps its tuning.
  await methodRadio(page, "半透明").click();
  await expect(tolerance).toHaveAttribute("aria-valuenow", "3");

  const out = page.waitForEvent("download");
  await page.getByRole("button", { name: "更多" }).click();
  await page.getByRole("menuitem", { name: "导出配方" }).click();
  const data = JSON.parse(await readFile((await (await out).path())!, "utf8"));
  expect(data).toMatchObject({ preset: "unmix", settings: { mode: "unmix", tolerance: 3, balance: 30, screenRadius: 24, decolor: 0 } });

  await methodRadio(page, "色键").click();
  await expect(sidebar.getByRole("slider", { name: "过渡柔度" })).toBeVisible();
  await page.getByRole("button", { name: "微调" }).click();
  await expect(sidebar).toHaveCount(0);
  await expect(await importFiles(page, {
    name: "smoke.recipe.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  })).toBeHidden();
  await expect(methodRadio(page, "半透明")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "保真")).toContainText("已调整");
  await page.getByRole("button", { name: "微调" }).click();
  await expect(sidebar.getByRole("slider", { name: "背景容差" })).toHaveAttribute("aria-valuenow", "3");
  await expect(sidebar.getByRole("slider", { name: "边缘腐蚀" })).toBeVisible();
});

// 64×32 green screen: an opaque blue block with a 3 px half-covered blue fringe on its right.
function fringePng() {
  const width = 64, height = 32, data = new Uint8Array(width * height * 4);
  const blue = [60, 110, 230], screen = [18, 200, 28];
  for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) {
    const a = x >= 4 && x < 16 && y >= 4 && y < 28 ? 1 : x >= 16 && x < 19 && y >= 4 && y < 28 ? 0.5 : 0;
    data.set([...screen.map((v, c) => Math.round(a * blue[c] + (1 - a) * v)), 255], (y * width + x) * 4);
  }
  return Buffer.from(encode({ width, height, channels: 4, data }));
}

test("干净把主体旁的半透明边缘压成灰色，我的预设保存方式和参数", async ({ page }) => {
  await page.goto("/");
  await expect(await importFiles(page, { name: "fringe.png", mimeType: "image/png", buffer: fringePng() })).toBeHidden();
  const spread = (p: number[]) => Math.max(...p.slice(0, 3)) - Math.min(...p.slice(0, 3));
  const faithful = pixel(await firstFrame(page), 17, 16);

  await effectRadio(page, "干净").click();
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「半透明 · 干净」");
  const clean = pixel(await firstFrame(page), 17, 16);
  expect(clean[3]).toBe(faithful[3]);
  expect(spread(clean)).toBeLessThan(spread(faithful) * 0.6);
  await page.getByRole("button", { name: "微调" }).click();
  const sidebar = page.getByRole("complementary", { name: "微调" });
  await sidebar.getByRole("button", { name: "颜色与边缘" }).click();
  await expect(sidebar.getByRole("slider", { name: "边缘去色" })).toHaveAttribute("aria-valuenow", "70");

  await page.getByRole("button", { name: "我的预设" }).click();
  await page.getByRole("menuitem", { name: "把当前设置存为预设…" }).click();
  const dialog = page.getByRole("dialog", { name: "保存为我的预设" });
  await dialog.getByRole("textbox", { name: "预设名称" }).fill("干净边");
  await dialog.getByRole("button", { name: "保存" }).click();
  await expect(keyStatus(page)).toContainText("我的预设 · 干净边");
  await expect(methodRadio(page, "半透明")).toHaveAttribute("aria-checked", "true");

  await methodRadio(page, "色键").click();
  await page.getByRole("button", { name: "我的预设" }).click();
  await page.getByRole("menuitem", { name: /干净边/ }).click();
  await expect(methodRadio(page, "半透明")).toHaveAttribute("aria-checked", "true");
  await expect(sidebar.getByRole("slider", { name: "边缘去色" })).toHaveAttribute("aria-valuenow", "70");
});

test("第一次打开问使用场景，按场景推荐自动方式，之后不再问", { tag: "@first-run" }, async ({ page }) => {
  await page.goto("/");
  const wizard = page.getByRole("dialog", { name: "你主要抠什么素材？" });
  await expect(wizard).toBeVisible();
  await expect(wizard.getByRole("button", { name: "使用推荐" })).toBeDisabled();
  await wizard.getByRole("radio", { name: /像素风/ }).click();
  await expect(wizard.getByText(/推荐「自动 · 硬边」/)).toBeVisible();
  // Clicking outside is not an answer.
  await page.mouse.click(5, 5);
  await expect(wizard).toBeVisible();
  await wizard.getByRole("button", { name: "使用推荐" }).click();
  await expect(wizard).toBeHidden();

  await expect(await importFiles(page, { name: "smoke.png", mimeType: "image/png", buffer: smokePng() })).toBeHidden();
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "硬边")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「色键」");
  const sidebar = page.getByRole("complementary", { name: "微调" });
  await page.getByRole("button", { name: "微调" }).click();
  await expect(sidebar.getByRole("slider", { name: "过渡柔度" })).toBeVisible();
  await page.getByRole("button", { name: "微调" }).click();

  // The guide explains each method and changes the scenario; an untouched clip follows it.
  await page.getByRole("button", { name: "怎么选" }).click();
  const guide = page.getByRole("dialog", { name: "抠图方式怎么选" });
  await expect(guide.getByText("纱、烟、水花、玻璃、发丝保留半透明，背景亮度不均也能抠匀。")).toBeVisible();
  await expect(guide.getByRole("radio", { name: /像素风/ })).toHaveAttribute("aria-checked", "true");
  await guide.getByRole("radio", { name: /插画、特效/ }).click();
  await page.keyboard.press("Escape");
  await expect(guide).toBeHidden();
  await expect(effectRadio(page, "保真")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「半透明 · 保真」");

  await page.reload();
  await expect(page.getByRole("button", { name: "导入", exact: true })).toBeVisible();
  await expect(wizard).toHaveCount(0);
});

test("跳过向导也不再问；Studio 和示例链接直接打开，不弹向导", { tag: "@first-run" }, async ({ page }) => {
  await page.goto(walkUrl);
  await mediaReady(page.getByLabel("当前帧预览")).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);
  // Only the hash differs, so reload to start the app again in host mode.
  await page.goto("/#host=h3studio");
  await page.reload();
  await expect(page.getByRole("button", { name: "导入", exact: true })).toBeVisible();
  await expect(page.getByRole("dialog")).toHaveCount(0);

  await page.goto("/");
  await page.reload();
  const wizard = page.getByRole("dialog", { name: "你主要抠什么素材？" });
  await expect(wizard).toBeVisible();
  await wizard.getByRole("button", { name: "跳过" }).click();
  await expect(wizard).toBeHidden();
  await page.reload();
  await expect(page.getByRole("button", { name: "导入", exact: true })).toBeVisible();
  await expect(wizard).toHaveCount(0);
});

test("先选了自动再改使用场景，载入后用新场景的自动", async ({ page }) => {
  await page.goto("/");
  await methodRadio(page, "自动").click();
  await page.getByRole("button", { name: "怎么选" }).click();
  await page.getByRole("dialog", { name: "抠图方式怎么选" }).getByRole("radio", { name: /像素风/ }).click();
  await page.keyboard.press("Escape");
  await expect(effectRadio(page, "硬边")).toHaveAttribute("aria-checked", "true");
  await expect(await importFiles(page, { name: "smoke.png", mimeType: "image/png", buffer: smokePng() })).toBeHidden();
  await expect(methodRadio(page, "自动")).toHaveAttribute("aria-checked", "true");
  await expect(effectRadio(page, "硬边")).toHaveAttribute("aria-checked", "true");
  await expect(keyStatus(page)).toContainText("选了「色键」");
});

/** Endless brand animations on the page; without a GPU they slow playback and export down. */
const brandLoops = () => document.getAnimations().filter((animation) => {
  const effect = animation.effect as KeyframeEffect | null;
  return effect?.getTiming().iterations === Infinity && !!effect.target?.closest(".sgvi");
}).length;

test("播放和导出时品牌动画不循环，空闲后恢复", async ({ page }) => {
  test.setTimeout(120_000);
  await page.goto(walkUrl);
  await mediaReady(page.getByText(/透明 \d+\.\d%/)).toBeVisible();
  await expect.poll(() => page.evaluate(brandLoops)).toBeGreaterThan(0);
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect(page.getByRole("button", { name: "暂停", exact: true })).toBeVisible();
  expect(await page.evaluate(brandLoops)).toBe(0);
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await expect.poll(() => page.evaluate(brandLoops)).toBeGreaterThan(0);

  const working = page.waitForFunction(`document.querySelector('[data-slot="work-progress"] .sg-loading') && { loops: (${brandLoops})() }`);
  await saveMedia(page, /无损 WebP/);
  expect(await (await working).jsonValue()).toEqual({ loops: 0 });
  await expect.poll(() => page.evaluate(brandLoops)).toBeGreaterThan(0);
});

test("SG-02 Null Matte 顶栏铭牌、About 机体卡与可选 SlassGear 暗色主题", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle("Null Matte — 序列帧抠图工坊 | SlassGear");
  // No fake initial loading overlay and no host docked badge in standalone web mode.
  await expect(page.locator('[data-slot="work-progress"]')).toHaveCount(0);
  await expect(page.locator('[data-slot="host-dock-badge"]')).toHaveCount(0);

  // Header dynamic micro-cartridge lockup + [SG-02] trigger opens the About nameplate card.
  const brandButton = page.getByRole("button", { name: "关于 SG-02 Null Matte" });
  await expect(brandButton).toBeVisible();
  await expect(brandButton.getByRole("img", { name: "Null Matte" })).toBeVisible();
  await expect(brandButton).toContainText("[SG-02]");
  await brandButton.click();

  const about = page.getByRole("dialog", { name: /SG-02 Null Matte/ });
  await expect(about).toBeVisible();
  await expect(about.getByRole("img", { name: /^SG-02 Null Matte/ })).toBeVisible();
  // The machine draws itself once the nameplate has loaded.
  await expect(about.locator(".sg-mech path").first()).toBeAttached();
  await expect(about).toContainText("Free EULA · Offline-First");
  await expect(about).toContainText("Magi Dock");
  await expect(about).toContainText("Rift Frame");
  await expect(about).toContainText("Tape Deck");
  await expect(about).toContainText("Beat Cel");
  await page.keyboard.press("Escape");
  await expect(about).toBeHidden();

  // Default theme stays light; optional SlassGear dark theme uses #14171D + #22D3EE and persists.
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await page.getByRole("button", { name: "切换主题" }).click();
  await page.getByRole("menuitem", { name: "SlassGear 暗色" }).click();
  await expect(page.locator("html")).toHaveClass(/dark/);
  await expect(page.locator("html")).toHaveAttribute("data-theme", "slassgear");
  await expect(page.locator("body")).toHaveCSS("background-color", "rgb(20, 23, 29)");

  await page.reload();
  await expect(page.locator("html")).toHaveAttribute("data-theme", "slassgear");
  await page.getByRole("button", { name: "切换主题" }).click();
  await page.getByRole("menuitem", { name: "浅色（默认）" }).click();
  await expect(page.locator("html")).not.toHaveClass(/dark/);
  await expect(page.locator("html")).not.toHaveAttribute("data-theme", "slassgear");
});
