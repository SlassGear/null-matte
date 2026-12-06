import { expect, test, type Page } from "@playwright/test";
import { readFile } from "node:fs/promises";
import { decode, encode } from "fast-png";
import { strFromU8, unzipSync } from "fflate";
import type { SequenceManifest } from "../../src/engine/types";

const slashUrl = "/#demo=gate-knight-b-slash-native&frame=1";
const walkUrl = "/#demo=gate-knight-b-walk-native&frame=1";
const loadSlash = "加载 B 版骑士 · 右挥斩";
const loadWalk = "加载 B 版骑士 · 正面行走";
const bufferedPlaybackTimeout = 25_000;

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
  await tracePlayback(page);
  await page.goto(slashUrl);
  await expect(page.getByText(/透明 \d+\.\d%/)).toBeVisible();
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect(page.getByRole("button", { name: "暂停", exact: true })).toBeVisible();
  await expect(page.getByText("56 / 56", { exact: true })).toBeVisible({ timeout: bufferedPlaybackTimeout });
  await expect(page.getByRole("button", { name: "播放", exact: true })).toBeVisible();
  const trace = await playbackTrace(page);
  const order = Array.from({ length: 56 }, (_, i) => i + 1);
  expect(trace.main).toEqual(order);
  expect(trace.result).toEqual(order);
});

test("原图解码连续循环，暂停和切帧不会被旧任务覆盖", async ({ page }) => {
  await tracePlayback(page);
  await page.goto(walkUrl);
  const pick = page.getByRole("button", { name: "画面取色" });
  await expect(pick).toBeEnabled();
  await page.getByRole("tab", { name: "原图", exact: true }).click();
  await expect(pick).toBeEnabled();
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
  await expect(pick).toBeEnabled();
  await expect.poll(async () => (await playbackTrace(page)).main.at(-1)).toBe(destination);
  expect((await playbackTrace(page)).main.at(-2)).toBe(Number(paused));
});

async function importFiles(page: Page, files: Parameters<ReturnType<Page["getByLabel"]>["setInputFiles"]>[0]) {
  await page.getByRole("button", { name: "导入", exact: true }).click();
  const modal = page.getByRole("dialog", { name: "导入素材与配方" });
  await modal.getByLabel("选择要导入的文件").setInputFiles(files);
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

test("demo → per-frame recipe → transparent PNG ZIP and animated WebP round-trip", async ({ page }) => {
  test.setTimeout(90_000);
  await page.goto("/");
  await expect(page).toHaveTitle("序列帧抠图工坊");
  await expect(page.getByRole("region", { name: "素材与示例" }).getByRole("button", { name: /^加载 / })).toHaveCount(2);
  await page.getByRole("button", { name: loadSlash, exact: true }).click();
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("width", "704");
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("height", "576");
  await expect(page.getByText("0 ms / 2333 ms", { exact: true })).toBeVisible();
  const panel = page.getByRole("button", { name: "键控参数" });
  await expect(panel).toHaveAttribute("aria-expanded", "false");
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await expect(page.getByRole("button", { name: "选第 1 帧", exact: true })).not.toHaveAttribute("aria-current", "true",
    { timeout: bufferedPlaybackTimeout });
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await page.getByRole("button", { name: "选第 2 帧", exact: true }).click();
  await panel.click();
  await page.getByRole("button", { name: "给当前帧单独调参" }).click();
  const hue = page.getByRole("slider", { name: "色相容差" });
  await hue.press("ArrowRight");
  await expect(hue).toHaveAttribute("aria-valuenow", "25");
  const out = page.waitForEvent("download");
  await page.getByRole("button", { name: "导出配方" }).click();
  const recipe = await out;
  const data = JSON.parse(await readFile((await recipe.path())!, "utf8"));
  expect(data).toMatchObject({ schema: "muxian.recipe/1", settings: { hue: 24 }, overrides: [{ index: 1, settings: { hue: 25 } }] });
  await page.getByRole("button", { name: "恢复整段配方" }).click();
  await expect(hue).toHaveAttribute("aria-valuenow", "24");
  await panel.click();
  const imported = await importFiles(page, {
    name: "copy.recipe.json", mimeType: "application/json", buffer: Buffer.from(JSON.stringify(data)),
  });
  await expect(imported).toBeHidden();
  await expect(panel).toHaveAttribute("aria-expanded", "false");
  await panel.click();
  await expect(hue).toHaveAttribute("aria-valuenow", "25");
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

  const webp = await saveMedia(page, /无损 WebP/);
  const bytes = await readFile(webp.path);
  expect(bytes.subarray(8, 12).toString()).toBe("WEBP");
  const roundTrip = await importFiles(page, { name: "roundtrip.webp", mimeType: "image/webp", buffer: bytes });
  await expect(roundTrip).toBeHidden();
  await expect(page.getByText("0 ms / 2333 ms", { exact: true })).toBeVisible();
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("width", "704");
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("height", "576");
  await expect(page.getByRole("switch", { name: "启用色键" })).toHaveAttribute("aria-checked", "false");

  const zipImport = await importFiles(page, {
    name: "roundtrip.zip", mimeType: "application/zip", buffer: await readFile(zip.path),
  });
  await expect(zipImport).toBeHidden();
  await expect(page.getByText("80 × 48 px", { exact: true })).toBeVisible();
  await expect(page.getByText("0 ms / 2333 ms", { exact: true })).toBeVisible();

  await page.getByRole("button", { name: loadWalk, exact: true }).click();
  await expect(page.getByRole("combobox", { name: "选择素材" })).toContainText("正面行走");
  await expect(page.getByText("1 / 26", { exact: true })).toBeVisible();
  await expect(page.getByText("0 ms / 1083 ms", { exact: true })).toBeVisible();
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("width", "768");
  await expect(page.getByLabel("当前帧预览")).toHaveAttribute("height", "768");
});

test("invalid size does not replace the current clip", async ({ page }) => {
  await page.goto(slashUrl);
  await expect(page.getByLabel("当前帧预览")).toBeVisible();
  const png = (width: number) => Buffer.from(encode({ width, height: 1, channels: 4, data: new Uint8Array(width * 4) }));
  const modal = await importFiles(page, [
    { name: "f1.png", mimeType: "image/png", buffer: png(1) },
    { name: "f2.png", mimeType: "image/png", buffer: png(2) },
  ]);
  await expect(modal.getByRole("alert")).toContainText("素材未替换");
  await page.keyboard.press("Escape");
  await expect(page.getByText("704 × 576 px", { exact: true })).toBeVisible();
});

test("桌面面板只随调参操作展开，高级参数按组显示", async ({ page }) => {
  await page.goto(slashUrl);
  const monitor = page.getByRole("region", { name: "动画监看" });
  const toggle = page.getByRole("button", { name: "键控参数" });
  const sidebar = page.getByRole("complementary", { name: "键控参数" });
  const alpha = page.getByRole("tab", { name: "Alpha", exact: true });
  const alphaGroup = sidebar.getByRole("button", { name: "透明度与形状" });
  const chromaGroup = sidebar.getByRole("button", { name: "色域与去溢色" });
  const black = sidebar.getByRole("slider", { name: "Alpha 黑场" });
  await expect(page.getByLabel("当前帧预览")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  const wide = (await monitor.boundingBox())!.width;
  await alpha.click();
  await expect(sidebar).toHaveCount(0);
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
  await chromaGroup.click();
  await expect(black).toHaveCount(0);
  await expect(sidebar.getByRole("slider", { name: "最低饱和度" })).toBeVisible();
  await alphaGroup.click();
  await expect(black).toHaveAttribute("aria-valuenow", "1");

  await toggle.press("Enter");
  await expect(toggle).toBeFocused();
  await expect(sidebar).toHaveCount(0);
  expect((await monitor.boundingBox())!.width).toBe(wide);
  await page.getByRole("tab", { name: "对照", exact: true }).click();
  await page.getByRole("button", { name: "播放", exact: true }).click();
  await page.getByRole("button", { name: "暂停", exact: true }).click();
  await page.getByRole("button", { name: "选第 2 帧", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  await page.getByRole("combobox", { name: "选择处理预设" }).click();
  await page.getByRole("option", { name: "洋红 · 保紫", exact: true }).click();
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(toggle).toBeFocused();
  await expect(sidebar.getByRole("slider", { name: "色相容差" })).toBeVisible();
  await expect(alphaGroup).toHaveAttribute("aria-expanded", "false");
  await expect(chromaGroup).toHaveAttribute("aria-expanded", "false");
  await chromaGroup.click();
  await page.getByRole("button", { name: loadWalk, exact: true }).click();
  await expect(page.getByRole("combobox", { name: "选择素材" })).toContainText("正面行走");
  await expect(toggle).toHaveAttribute("aria-expanded", "true");
  await expect(chromaGroup).toHaveAttribute("aria-expanded", "false");
  await page.reload();
  await expect(page.getByLabel("当前帧预览")).toBeVisible();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
});

test("窄屏取色时释放画布，仅成功采样后打开 Sheet", async ({ page }) => {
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
  const toggle = page.getByRole("button", { name: "键控参数" });
  const sheet = page.getByRole("dialog", { name: "键控参数" });
  const quickPick = page.getByRole("group", { name: "抠图工具" }).getByRole("button", { name: "画面取色" });
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.press("Enter");
  await expect(sheet.getByRole("slider", { name: "色相容差" })).toBeVisible();
  await sheet.getByRole("button", { name: "画面取色" }).click();
  await expect(sheet).toBeHidden();
  await expect(quickPick).toHaveAttribute("aria-pressed", "true");
  await page.keyboard.press("Escape");
  await expect(quickPick).toHaveAttribute("aria-pressed", "false");
  await expect(toggle).toHaveAttribute("aria-expanded", "false");

  const box = (await canvas.boundingBox())!;
  await quickPick.click();
  await canvas.click({ position: { x: box.width / 4, y: box.height / 2 } });
  await expect(page.getByText("没有采到不透明像素，请换个位置取色。")).toBeVisible();
  await expect(sheet).toBeHidden();
  await quickPick.click();
  await canvas.click({ position: { x: box.width * 0.75, y: box.height / 2 } });
  await expect(sheet.getByLabel("幕布十六进制色值")).toHaveValue("#00aa3d");
  await page.keyboard.press("Escape");
  await expect(toggle).toBeFocused();
  await page.getByRole("tab", { name: "Alpha", exact: true }).click();
  await expect(sheet).toBeHidden();
  await page.getByRole("button", { name: "调透明度" }).click();
  const alphaGroup = sheet.getByRole("button", { name: "透明度与形状" });
  await expect(alphaGroup).toBeFocused();
  await expect(alphaGroup).toHaveAttribute("aria-expanded", "true");
  await expect(sheet.getByRole("button", { name: "色域与去溢色" })).toHaveAttribute("aria-expanded", "false");
  await expect(sheet.getByRole("slider", { name: "边缘羽化" })).toBeInViewport();
});

test("空白页可先选和调节预设，导入后用作整段参数", async ({ page }) => {
  await page.goto("/");
  const toggle = page.getByRole("button", { name: "键控参数" });
  const hue = page.getByRole("slider", { name: "色相容差" });
  await page.getByRole("combobox", { name: "选择处理预设" }).click();
  await page.getByRole("option", { name: "洋红 · 保紫", exact: true }).click();
  await expect(hue).toHaveAttribute("aria-valuenow", "14");
  await expect(page.getByRole("button", { name: "画面取色" })).toBeDisabled();
  await hue.press("ArrowRight");
  await expect(hue).toHaveAttribute("aria-valuenow", "15");
  await toggle.click();

  const imported = await importFiles(page, {
    name: "preview.png", mimeType: "image/png",
    buffer: Buffer.from(encode({ width: 1, height: 1, channels: 4, data: new Uint8Array([230, 3, 187, 255]) })),
  });
  await expect(imported).toBeHidden();
  await expect(toggle).toHaveAttribute("aria-expanded", "false");
  await toggle.click();
  await expect(hue).toHaveAttribute("aria-valuenow", "15");
  await expect(page.getByRole("switch", { name: "启用色键" })).toHaveAttribute("aria-checked", "true");
});

test("画面上直接拖动对照线，底部滑杆和取色仍可用", async ({ page }) => {
  await page.goto(walkUrl);
  const canvas = page.getByLabel("当前帧预览");
  const slider = page.getByRole("slider", { name: "对照分割线" });
  await expect(canvas).toBeVisible();
  const bounds = (await canvas.boundingBox())!;
  const y = bounds.y + bounds.height / 2;
  await page.mouse.move(bounds.x + bounds.width / 2, y);
  await page.mouse.down();
  await page.mouse.move(bounds.x + bounds.width * 0.2, y, { steps: 4 });
  await expect(slider).toHaveAttribute("aria-valuenow", "20");
  await page.mouse.move(bounds.x + bounds.width + 10, y, { steps: 4 });
  await page.mouse.up();
  await expect(slider).toHaveAttribute("aria-valuenow", "95");
  await slider.press("ArrowLeft");
  await expect(slider).toHaveAttribute("aria-valuenow", "94");
  const result = canvas.locator("..").locator('canvas[aria-hidden="true"]');
  await expect(result).toHaveCSS("clip-path", /94%\)$/);

  await page.getByRole("button", { name: "画面取色" }).click();
  await canvas.click({ position: { x: bounds.width / 5, y: 6 } });
  await expect(page.getByRole("button", { name: "键控参数" })).toHaveAttribute("aria-expanded", "true");
  await expect(slider).toHaveAttribute("aria-valuenow", "94");
});
