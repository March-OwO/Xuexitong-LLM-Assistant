// 由 test-browser.mjs 调用。所有跳转、保存和提交均使用本地桩。
import assert from "node:assert/strict";

export async function checkLegacy(page, block) {
  const switchCode = block("  // ===== 切换到学习通旧版", "  // 同时兼容完整接口地址");
  const route = new Function(switchCode + "\nreturn {isOldVersionPage, oldVersionUrl}")();
  for (const host of ["chaoxing.com", "mooc2.school.edu.cn", "mooc2.chaoxing.com.example.org", "school.chaoxing.com"]) {
    assert.equal(route.oldVersionUrl(new URL(`https://${host}/mooc2/work/dowork?courseId=10&clazzid=20`)), null);
  }
  const base = "https://mooc2-ans.chaoxing.com";
  assert.equal(route.oldVersionUrl(new URL(base + "/mooc2/work/dowork?courseId=10")), null);
  assert.equal(route.isOldVersionPage(new URL(base + "/mooc-ans/mooc2/work/dowork?mooc2=0")), false);
  assert.equal(route.isOldVersionPage(new URL(base + "/mooc2-ans/work/doHomeWorkNew?mooc2=1")), true);
  assert.equal(route.isOldVersionPage(new URL(base + "/mycourse/studentstudy")), false);
  assert.equal(route.isOldVersionPage(new URL(base + "/mycourse/studentstudy?mooc2=0")), true);
  assert.equal(route.oldVersionUrl(new URL(base + "/mycourse/studentstudy?mooc2=1&chapterId=1")),
    base + "/mycourse/studentstudy?mooc2=0&chapterId=1");
  const navigation = await page.evaluate(async code => {
    const root = document.implementation.createHTMLDocument();
    root.body.innerHTML = '<div class="questionLi"><input type="radio" checked></div>';
    const actions = [], warnings = [];
    const href = "https://mooc2-ans.chaoxing.com/mooc2/work/dowork?courseId=10&clazzid=20&workId=11&enc=sample";
    const w = { document: root, location: { href }, confirm: m => { warnings.push(m); return true; },
      open: (...args) => actions.push(args), backToOld: () => actions.push("native") };
    w.top = w;
    const ensure = new Function("_unsafeWindow", "setTaskRunning", "ElementPlus",
      code + "\nreturn ensureOldVersionButton")(w, v => actions.push(v), {ElNotification: n => warnings.push(n.message)});
    const button = ensure({async _tempSaveWork(win, ctx) { actions.push(ctx.manual); return "unknown"; }});
    button.click();
    button.click();
    await sleepMs(5);
    const retained = w.location.href === href;
    w.location.href = "https://mooc2-ans.chaoxing.com/mycourse/stu";
    button.click();
    return {retained, actions, warning:warnings.some(m => m.includes("未确认暂存成功"))};
  }, switchCode);
  assert.deepEqual(navigation, {retained:true, warning:true, actions:[false, true,
    ["https://mooc1.chaoxing.com/visit/stucoursemiddle?courseid=10&clazzid=20", "_blank", "noopener,noreferrer"], "native"]});
  console.log("Legacy route / domain / manual fallback checks passed");

  const legacy = await page.evaluate(async () => {
    const root = document.createElement("div");
    document.body.appendChild(root);
    q.remove();
    const question = (id, type, fields) => `<div class="TiMu" data="${id}">
      <input type="hidden" name="answertype${id}" value="${type}">
      <span class="fontLabel">Q${id}</span>${fields}</div>`;
    const choices = (id, type, text, values, initial="") => question(id, type,
      `<input type="hidden" id="answer${id}" value="${initial}"><ul>` +
      text.map((t,i) => `<li><input type="${type===1?"checkbox":"radio"}" name="choice${id}" value="${values[i]}">${t}</li>`).join("") + "</ul>");
    root.innerHTML = choices(1,0,["Apple","B. Banana"],["A","B"]) +
      choices(2,1,["A. Red","B. Blue"],["A","B"]) +
      choices(3,3,["错误","正确"],["false","true"]) +
      choices(4,0,["A. 甲","B. 乙"],["A","B"],"B") +
      question(5,2,'<textarea name="editor5"></textarea>') +
      question(6,4,'<textarea name="editor6"></textarea>') +
      question(7,99,"") + choices(8,0,["A. 甲","B. 乙"],["A","B"]);
    root.addEventListener("change", e => {
      const f = e.target.closest(".TiMu"), id = f.getAttribute("data");
      if (id==="8") return;
      document.getElementById("answer"+id).value = id==="2" ? "A" : e.target.value;
    });
    const responses = ["Apple", ["Red","Blue"], "正确", "乙", "第1空:A<B", "写入失败", "", "甲"];
    const requests = [], synced = [];
    window.UE = {getEditor: name => ({
      ready(cb){ setTimeout(cb, 5); },
      setContent(v){ if (name==="editor5") this.text = v; },
      getContent(){ return this.text || '<p><img src="template.png">请在此作答</p>'; }
    })};
    window.syncAnswer = (id,type) => synced.push(id+":"+type);
    ServerApi.prototype._callAI = async () => { requests.push(window._aiQIdx); return {answer:responses[window._aiQIdx]}; };
    sleep = async () => {};
    await cx.homework(true);
    return {statuses:rows.map(r => r.status), options:rows[0].options, requests, synced,
      saved:document.getElementById("answer4").value, judge:document.getElementById("answer3").value};
  });
  assert.deepEqual(legacy, {
    statuses:["primary","danger","primary","success","primary","danger","danger","danger"],
    options:["Apple","Banana"], requests:[0,1,2,4,5,7], synced:["5:2","6:4"], saved:"B", judge:"true"
  });
  console.log("Legacy homework DOM / partial writes / editor readback checks passed");

  const receipts = await page.evaluate(async () => {
    const original = window.alert;
    const temp = document.createElement("button");
    temp.type = "button";
    temp.id = "tempsave";
    temp.textContent = "暂时保存";
    document.body.append(temp);
    const originalNow = Date.now, originalTimeout = window.setTimeout;
    let now = originalNow(), submitted = 0, saved = 0;
    // 只加速此用例内的轮询和超时。
    Date.now = () => now;
    window.setTimeout = (fn, delay) => { now += delay; return originalTimeout(fn, 0); };
    try {
      window.noSubmit = () => { saved++; };
      btn.click();
      const missing = await cx._tempSaveWork(window, {manual:true});
      btn.click();
      window.noSubmit = () => { saved++; window.alert("保存失败"); };
      const failed = await cx._tempSaveWork(window, {});
      window.noSubmit = () => { saved++; window.alert("保存成功！"); };
      let refills = 0;
      window.btnBlueSubmit = () => {
        submitted++;
        window.alert("保存成功");
        temp.textContent = "未提交成功";
      };
      const uncertain = await cx._submitWork(window, {
        choiceState: () => ({ total: 1, missing: submitted ? [0] : [] }),
        refillChoices: () => { refills++; }
      });
      const noResubmit = submitted === 1 && saved === 2 && refills === 0;
      window.btnBlueSubmit = () => { submitted++; window.alert("提交失败"); };
      const backup = await cx._submitWork(window, {});
      return {missing, failed, uncertain, noResubmit, backup, saved, restored:window.alert===original};
    } finally {
      Date.now = originalNow;
      window.setTimeout = originalTimeout;
    }
  });
  assert.deepEqual(receipts, {missing:"unknown", failed:false, uncertain:"unconfirmed", noResubmit:true,
    backup:"failed-saved", saved:3, restored:true});
  console.log("Save / submission receipts and fallback checks passed");
}
