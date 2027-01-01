// 针对开始/暂停控制逻辑的自测：截取源码中的控制代码，用最简 DOM/存储桩驱动按钮
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const src = await readFile(new URL("../chaoxing-ai-llm.user.js", import.meta.url), "utf8");
const config = src.slice(src.indexOf("  const getConfig ="), src.indexOf(", useformStore ="));
const getSettings = new Function("_GM_getValue", config + ";return { getConfig, userConfig };");
const settings = getSettings(() => ({ autoAnswer: true }));
assert.equal(settings.getConfig().autoStart, true);
assert.equal(settings.userConfig.flatMap(tab => tab.config).find(c => c.name === "autoStart").value, true);
const start = src.indexOf("  // ===== 任务开始 / 暂停控制 =====");
const end = src.indexOf("  // 同时兼容完整接口地址", start);
assert.ok(start > 0 && end > start, "cannot locate task control block");
const code = src.slice(start, end);

let appended = false;
const btn = {
  id: "", type: "", textContent: "", style: {}, title: "",
  get isConnected() { return appended; },
  setAttribute() {},
  click() { this.onclick(); },
};
const doc = {
  querySelector: () => (appended ? btn : null),
  getElementById: () => (appended ? btn : null),
  createElement: () => btn,
  body: { appendChild: (b) => { appended = true; return b; } },
};
const win = { document: doc };
win.top = win;
const logs = [];
const askStore = { log: (msg) => logs.push(msg) };

const createControl = new Function(
  "getConfig", "_unsafeWindow", "askStoreRef",
  code + "\nreturn { taskControl, ensureTaskControlButton, waitTaskResume, runControlledTask, setTaskRunning };"
);
const autoBtn = { style: {}, isConnected: true, onclick() { assert.fail("stale frame"); } };
const auto = createControl(settings.getConfig, { document: { querySelector: () => autoBtn } }, askStore);
assert.equal(auto.taskControl.running, true);
assert.equal(auto.ensureTaskControlButton().textContent, "⏸ 暂停任务");
autoBtn.onclick();
assert.equal(auto.taskControl.running, false);
const api = createControl(getSettings(() => ({ autoStart: false })).getConfig, win, askStore);
const child = createControl(settings.getConfig, { top: win, document: {} }, askStore);
assert.equal(child.taskControl, api.taskControl);
appended = false;

const tick = (ms = 0) => new Promise((r) => setTimeout(r, ms));

// 关闭自动开始后为暂停/idle，按钮应显示“开始任务”
const b = api.ensureTaskControlButton();
assert.equal(child.ensureTaskControlButton(), b);
assert.equal(api.ensureTaskControlButton(), b);
assert.equal(b.textContent, "▶ 开始任务");
assert.equal(api.taskControl.running, false);
assert.equal(api.taskControl.started, false);

// 未开始时 waitTaskResume 挂起；点击开始后放行并变成“暂停任务”
let first;
const p1 = api.waitTaskResume().then((v) => { first = v; });
await tick(10);
assert.equal(first, undefined, "waitTaskResume must wait before start");
b.click();
await p1;
assert.equal(first, true);
assert.equal(api.taskControl.running, true);
assert.equal(b.textContent, "⏸ 暂停任务");

// 暂停 → “继续任务”；等待中的任务不提前恢复
let second;
b.click();
assert.equal(api.taskControl.running, false);
assert.equal(b.textContent, "▶ 继续任务");
const p2 = api.waitTaskResume().then((v) => { second = v; });
await tick(30);
assert.equal(second, undefined, "waitTaskResume must wait while paused");
b.click();
await p2;
assert.equal(second, true);
assert.equal(b.textContent, "⏸ 暂停任务");

// 暂停期间被“切换章节”中止：等待者返回 false
b.click();
let aborted = false;
const p3 = child.waitTaskResume(() => aborted);
aborted = true;
appended = false;
assert.equal(await p3, false);
assert.ok(appended, "removed button should be recreated");
assert.equal(api.taskControl.running, false);
b.click();

// 一次性任务：点开始 → 执行 → 自动归位为“开始任务”
let runs = 0;
api.setTaskRunning(false);
const loop = api.runControlledTask(async () => { runs++; await tick(5); });
await tick(10);
assert.equal(runs, 0, "task must not run before start");
b.click();
await tick(30);
assert.equal(runs, 1);
assert.equal(api.taskControl.running, false);
assert.equal(api.taskControl.started, false);
assert.equal(b.textContent, "▶ 开始任务");
assert.ok(logs.some((m) => m.includes("本次任务已结束")), "should log completion");
appended = false;
await tick(550);
assert.equal(runs, 1);

// 两层都不能创建按钮：取消后保持暂停，冷却后再询问，确认后只运行一次。
const timers = new Set();
let now = 100, prompts = 0, fallbackRuns = 0;
const noButton = { document: {}, confirm() { return ++prompts > 1; } };
const fallback = new Function("_unsafeWindow", "getConfig", "askStoreRef", "setInterval", "clearInterval", "Date", "console",
  code + "\nreturn { runControlledTask };"
)(noButton, () => ({ autoStart: false }), askStore, fn => { timers.add(fn); return fn; },
  fn => timers.delete(fn), { now: () => now }, { warn() {}, error:console.error });
fallback.runControlledTask(async () => { fallbackRuns++; });
for (let i = 0; i < 48; i++) {
  now += 500;
  for (const fn of [...timers]) fn();
  await tick();
  if (now === 17600) assert.deepEqual([prompts, fallbackRuns], [1, 0]);
}
assert.deepEqual([prompts, fallbackRuns], [2, 1]);

console.log("taskControl tests passed");
process.exit(0);
