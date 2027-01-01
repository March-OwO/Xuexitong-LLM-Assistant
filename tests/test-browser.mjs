// 离线 Edge DOM 样例：不登录、不请求 AI、不向学习通提交。
// 依赖 Node.js、Playwright 和本机 Microsoft Edge。仓库根目录运行：
// npm install --no-save --package-lock=false playwright
// node tests/test-browser.mjs
import { readFile } from "node:fs/promises";
import { createRequire } from "node:module";
import assert from "node:assert/strict";
import { checkLegacy } from "./legacy-cases.mjs";
const { chromium } = createRequire(import.meta.url)("playwright");
const src = await readFile(new URL("../chaoxing-ai-llm.user.js", import.meta.url), "utf8");
function block(from, to) {
  const start = src.indexOf(from), end = src.indexOf(to, start);
  assert.ok(start >= 0 && end > start, from);
  return src.slice(start, end);
}
const browser = await chromium.launch({ channel: "msedge", headless: true });
try {
  const page = await browser.newPage({ offline: true });
  page.setDefaultTimeout(5000);
  page.on("pageerror", e => console.error(e));
  await page.setContent(`<div id="cx-task-toggle">页面原有元素</div>
    <div class="singleQuesId" data="12">
    <div class="questionLi TiMu"><div class="mark_name"><span>(单选)</span>题干</div>
    <input type="hidden" name="answertype12" value="0">
    <input type="hidden" id="answerCount" value="2"><input type="hidden" name="answerTime" value="15">
    <input type="radio" name="answer12" value="A"><span class="answer_p">甲</span></div>
    <input type="hidden" id="answer13" value="B"><input type="hidden" id="answer12" value=""></div>`);
  await page.addScriptTag({ content: `
    const _unsafeWindow = window, getConfig = () => ({ autoStart: true, thtoken:"mock" }), askStoreRef = null;
    const sleepMs = n => new Promise(r => setTimeout(r, n)), brief = String, fmtSec = String;
    const panelLog = () => {}, decode = () => {};
    ${block("  // ===== 任务开始 / 暂停控制", "  // 同时兼容完整接口地址")}
    const chatUrl = () => "", hostOf = () => "", QTYPE = {};
    ${block("  let defaultConfig = getConfig();", "    // 内部方法：发起单次 AI API 调用")}
    }
    const ${block("getAnswers = (questionData", ", fillAnswer = async")};
    const ${block("waitElementLoaded = (iframeWindow", ", removeHtml = (html)")};
    const ${block("removeHtml = (html)", ", extractPageContext = ")};
    const ${block("cl = (str) => str.replace", ", decode = (iframeWindow)")};
    const ${block("fillAnswer = async", ", useAskStore = ")};
    ${block("  class Cx {", "  const ALLOWED_PATHS")}
    const cx = Object.create(Cx.prototype), rows = [];
    cx.askStore = {task:{work:{}}, reset(){ rows.length = 0 }, log(){}, get:i=>rows[i], insert:q=>rows.push(q)};
    cx.defaultConfig = {answerInterval:0};
    const btn = ensureTaskControlButton(), q = document.querySelector(".questionLi");
    let calls = 0, writes = 0, sleep = async () => {};
    ServerApi.prototype._callAI = async () => { calls++; return {answer:"甲"}; };
  ` });
  const rebound = await page.evaluate(() => {
    let staleClicks = 0;
    btn.onclick = () => staleClicks++;
    ensureTaskControlButton();
    ensureTaskControlButton();
    btn.click();
    const paused = !taskControl.running;
    btn.click();
    return [staleClicks, paused, taskControl.running, document.querySelectorAll("button[data-cx-task-toggle]").length,
      document.getElementById("cx-task-toggle").textContent];
  });
  assert.deepEqual(rebound, [0, true, true, 1, "页面原有元素"]);
  // 子 frame 最后接管顶层按钮，随后离开；顶层必须能在不刷新页面的情况下恢复控制。
  const frame = await page.evaluateHandle(() => document.body.appendChild(document.createElement("iframe")));
  await (await frame.contentFrame()).addScriptTag({ content: `
    const _unsafeWindow = window, getConfig = () => ({ autoStart: false }), askStoreRef = null;
    ${block("  // ===== 任务开始 / 暂停控制", "  // 同时兼容完整接口地址")}
    ensureTaskControlButton();
  ` });
  await frame.evaluate(el => el.remove());
  await page.waitForFunction(() => btn.onclick === toggleTask);
  assert.deepEqual(await page.evaluate(() => {
    btn.click();
    const paused = !taskControl.running;
    btn.click();
    return [paused, taskControl.running];
  }), [true, true]);
  const editorContent = await page.evaluate(() => {
    const root = document.createElement("div");
    root.innerHTML = '<div class="edui-editor"><iframe></iframe></div>';
    document.body.appendChild(root);
    const body = root.querySelector("iframe").contentDocument.body;
    body.innerHTML = '<p><img src="template.png">请输入答案...</p>';
    const placeholder = questionHasAnswer(root, "4", window);
    body.innerHTML = '<p><img src="uploads/answer.png"></p>';
    const uploaded = questionHasAnswer(root, "4", window);
    root.remove();
    return [placeholder, uploaded];
  });
  assert.deepEqual(editorContent, [false, true]);
  const result = await page.evaluate(async () => {
    const detected = () => questionHasAnswer(q, "0", window);
    const flags = [detected(), answerInputOf(q)?.id === "answer12"];
    const radio = q.querySelector("input[type=radio]");
    radio.checked = true;
    flags.push(detected());
    radio.checked = false;
    const model = document.getElementById("answer12");
    model.value = "A";
    flags.push(detected());
    await cx.homework();
    model.value = "";
    sleep = async () => { radio.checked = true; };
    await cx.homework();
    const before = calls;
    radio.checked = false;
    sleep = async () => {};
    ServerApi.prototype._callAI = async () => { calls++; btn.click(); return {answer:"甲"}; };
    // 开跑时已答，暂停期间清空，应按实时内容请求；请求期间重新手填则保留。
    model.value = "A";
    btn.click();
    const pending = cx.homework();
    model.value = "";
    btn.click();
    await sleepMs(20);
    const paused = !taskControl.running && !rows[0].status;
    model.value = "B";
    btn.click();
    await pending;
    return { flags, before, calls, paused, status: rows[0].status, value: model.value };
  });
  assert.deepEqual(result, { flags:[false,true,true,true], before:0, calls:1, paused:true, status:"success", value:"B" });
  const retry = await page.evaluate(async () => {
    let changed = false, attempts = 0;
    ServerApi.prototype._callAI = async () => { attempts++; return {retry:true, is429:true}; };
    sleep = async () => btn.click();
    const call = () => getAnswers({question:"test", type:"0"}, window, () => changed);
    const request = call();
    await sleepMs(25);
    changed = true;
    const [cancelled] = await request;
    btn.click();
    changed = false;
    ServerApi.prototype._callAI = async () => { attempts++; changed = true; return {retry:true}; };
    const [stale] = await call();
    return [attempts, cancelled.noRetry, stale.noRetry];
  });
  assert.deepEqual(retry, [2, true, true]);
  const editor = await page.evaluate(async () => {
    const text = document.createElement("div");
    text.innerHTML = '<textarea name="q12"></textarea>';
    let ready, changed = false;
    const ed = { ready(cb){ ready = cb; }, setContent(v){ writes++; this.value = v; } };
    window.UE = { getEditor: () => ed };
    const fill = () => fillAnswer([{answer:"A<B"}], {type:"4"}, text, window, () => changed);
    const pending = fill();
    btn.click();
    ready();
    await sleepMs(20);
    const during = writes;
    changed = true;
    const aborted = await pending;
    changed = false;
    btn.click();
    const next = fill();
    ready();
    await next;
    return { during, aborted, writes, value:ed.value };
  });
  assert.deepEqual(editor, {during:0, aborted:false, writes:1, value:"A&lt;B"});
  const submission = await page.evaluate(async () => {
    let submits = 0, saves = 0, changed = false;
    const ctx = { aborted: () => changed };
    const original = window.confirm;
    window.noSubmit = () => { saves++; window.alert("保存成功"); };
    window.btnBlueSubmit = () => { submits++; window.alert("提交成功"); };
    btn.click();
    const save = cx._tempSaveWork(window, ctx);
    const submit = cx._submitWork(window, ctx);
    await sleepMs(25);
    const during = [saves, submits];
    changed = true;
    const stopped = await Promise.all([save, submit]);
    changed = false;
    btn.click();
    const saved = await cx._tempSaveWork(window, ctx);
    const sent = await cx._submitWork(window, ctx);
    window.btnBlueSubmit = () => { submits++; btn.click(); };
    const inFlight = cx._submitWork(window, ctx);
    await sleepMs(250);
    changed = true;
    const interrupted = await inFlight;
    btn.click();
    return {during, stopped, saved, sent, saves, submits, interrupted, restored: window.confirm === original};
  });
  assert.deepEqual(submission, {during:[0,0], stopped:["aborted","aborted"], saved:true, sent:true,
    saves:1, submits:2, interrupted:"aborted", restored:true});
  console.log("DOM / homework / AI retry / deferred editor / save / submission checks passed");
  await checkLegacy(page, block);
} finally {
  await browser.close();
}
