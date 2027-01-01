// 针对 questionHasAnswer 的自测：直接从用户脚本源码中截取函数，用最小 DOM 桩验证“已有答案”判断
import { readFile } from "node:fs/promises";
import assert from "node:assert/strict";

const src = await readFile(new URL("../chaoxing-ai-llm.user.js", import.meta.url), "utf8");
const marker = "answerFieldsOf = (";
const start = src.indexOf(marker);
const end = src.indexOf('  // 由「AI 给出的答案」算出目标选项下标', start);
assert.ok(start > 0 && end > start, "cannot locate questionHasAnswer");
let expr = src.slice(start, end).trim();
if (expr.endsWith(",")) expr = expr.slice(0, -1);

const htmlHelpers = src.slice(src.indexOf("removeHtml = (html)"), src.indexOf(", extractPageContext = "));
const removeHtml = new Function(`const ${htmlHelpers};return removeHtml;`)();
const questionHasAnswer = new Function("removeHtml", `const ${expr};return questionHasAnswer;`)(removeHtml);

function el(tag, props = {}) {
  return {
    tagName: tag.toUpperCase(), ...props,
    closest(sel) { return sel === ".singleQuesId" ? (props.scope || null) : null; },
    contains() { return false; },
  };
}
function timu(list = {}, closest = null) {
  const base = {
    getAttribute() { return null; },
    querySelector(sel) { return (list[sel] && list[sel][0]) || null; },
    querySelectorAll(sel) { return list[sel] || []; },
    closest(sel) { return sel === ".singleQuesId" ? closest : null; },
    contains() { return false; },
  };
  return base;
}
const run = (t, type, win = { UE: undefined }) => questionHasAnswer(t, type, win);

// 选择题：空模型/未勾选 → 未答
const hidden = (...fields) => timu({ 'input[type="hidden"]': fields });
assert.equal(run(hidden({ id: "answer12", value: "" }), "0"), false, "empty choice should be unanswered");
// 隐藏答案域已有值 → 已答
assert.equal(run(hidden({ id: "answer12", value: "A" }), "0"), true);
assert.equal(run(hidden({ name: "answer12", value: "false" }), "3"), true);
for (const value of ["0", "-1", "null", " NULL "]) {
  assert.equal(run(hidden({ id: "answer12", value }), "0"), false, value);
  assert.equal(run(timu({ "textarea, [contenteditable='true']": [el("textarea", { value })] }), "2"), true, value);
}
assert.equal(run(hidden({ id: "answerCount", value: "2" }, { name: "answertype12", value: "3" }), "3"), false);
// 选中样式 → 已答
assert.equal(run(timu({ ".check_answer, .check_answer_dx": [el("span")] }), "1"), true, "check_answer should count as answered");
// 原生勾选 → 已答
assert.equal(run(timu({ "input[type=\"radio\"]:checked, input[type=\"checkbox\"]:checked": [el("input")] }), "3"), true, "checked radio should count as answered");
// 未勾选的 radio（name 以 answer 开头、value 非空）不能被误判为已有答案
const uncheckedRadio = el("input", { id: "answer999", name: "answer999", value: "A", type: "radio" });
const scope = { querySelectorAll: (sel) => (sel.includes("answer") ? [uncheckedRadio] : []) };
assert.equal(run(timu({}, scope), "0"), false, "unchecked radio must not be treated as answered");

// 填空题：textarea 有内容 → 已答；空或占位符 → 未答
assert.equal(run(timu({ "textarea, [contenteditable='true']": [el("textarea", { value: "42" })] }), "2"), true, "textarea value should count as answered");
assert.equal(run(timu({ "textarea, [contenteditable='true']": [el("textarea", { value: "" })] }), "2"), false, "empty textarea should be unanswered");
assert.equal(run(timu({ "textarea, [contenteditable='true']": [el("textarea", { value: "请输入答案" })] }), "2"), false, "placeholder should be unanswered");
for (const value of ["请输入答案...", "请输入答案……", "请在此作答", "<p>未作答&nbsp;</p>", "\u200b请在此作答…"]) {
  assert.equal(run(timu({ "textarea, [contenteditable='true']": [el("textarea", { value })] }), "4"), false, value);
}
// UEditor iframe 内容 → 已答
const frame = { contentDocument: { body: { innerHTML: "<p>已填写的简答</p>" } } };
assert.equal(run(timu({ ".edui-editor iframe, .edui-editor-iframeholder iframe, iframe[src*='ueditor']": [frame] }), "4"), true, "UEditor iframe content should count as answered");
// UEditor 实例内容 → 已答
const ueWin = { UE: { instants: { editor_myEditor: { container: null, iframe: null, getContent: () => "<p>实例里的答案</p>" } } } };
assert.equal(run(timu({ textarea: [{ getAttribute: () => "myEditor", id: "" }] }), "5", ueWin), true, "UEditor instance content should count as answered");
for (const [html, expected] of [
  ['<p><img class="edui-placeholder" src="/icon.png"></p>', false],
  ['<p><img src="/ueditor/themes/default/images/spacer.gif">请在此作答</p>', false],
  ['<p><img src="/template.png">实际答案</p>', true],
  ['<img src="/uploads/answer.png">', true],
]) {
  ueWin.UE.instants.editor_myEditor.getContent = () => html;
  assert.equal(run(timu({ textarea: [{ getAttribute: () => "myEditor" }] }), "4", ueWin), expected, html);
}

console.log("questionHasAnswer tests passed");
