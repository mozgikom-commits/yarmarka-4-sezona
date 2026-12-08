#!/usr/bin/env node
/**
 * Проверка cookie-плашки ярмарки «4 сезона» через Chrome DevTools Protocol.
 *
 * Что проверяем на КАЖДОЙ странице с документами
 * (index, participants, events, docs-legal, docs-ip, docs-citizens, privacy-policy, public-offer):
 *  - плашка присутствует, текст точный, кнопка «ОК»;
 *  - ровно одна плашка (нет дублей);
 *  - при повторном открытии плашка снова на месте (ОК не запоминается);
 *  - ОК скрывает плашку, после перезагрузки она возвращается;
 *  - плашка не перекрывает документы/навигацию (в потоке, последний блок);
 *  - нет горизонтального переполнения на 1440/768/390/360/320;
 *  - 0 ошибок JS.
 *
 * Запуск: node tools/check-cookie-notice.mjs [baseUrl]
 * Требует запущенный Chrome с --remote-debugging-port (CDP_PORT, по умолчанию 9336).
 */
const CDP_PORT = Number(process.env.CDP_PORT || 9336);
const BASE = process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:8300";
const TEXT = "Сайт использует файлы cookie. Все документы, размещённые на сайте, носят рекомендательный характер";
const PAGES = [
  "index.html",
  "participants.html",
  "events.html",
  "docs/docs-legal.html",
  "docs/docs-ip.html",
  "docs/docs-citizens.html",
  "docs/privacy-policy.html",
  "docs/public-offer.html",
];
const VIEWPORTS = [
  [1440, 900, false],
  [768, 1024, true],
  [390, 844, true],
  [360, 780, true],
  [320, 700, true],
];

const results = [];
let failed = 0;
const check = (cond, name, detail = "") => {
  if (!cond) failed++;
  results.push(`${cond ? "PASS" : "FAIL"}  ${name}${detail ? "  ← " + detail : ""}`);
};

const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function connect() {
  const tabs = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  const page = tabs.find((t) => t.type === "page");
  if (!page) throw new Error("нет вкладки Chrome");
  const ws = new WebSocket(page.webSocketDebuggerUrl);
  await new Promise((r) => ws.addEventListener("open", r));
  let id = 0;
  const pending = new Map();
  const errors = [];
  ws.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pending.has(m.id)) { pending.get(m.id)(m); pending.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") {
      errors.push((m.params.exceptionDetails?.exception?.description || "error").split("\n")[0]);
    }
  });
  const send = (method, params = {}) => new Promise((r) => {
    const i = ++id;
    pending.set(i, r);
    ws.send(JSON.stringify({ id: i, method, params }));
  });
  const ev = async (expr, awaitP = false) => {
    const r = await send("Runtime.evaluate", { expression: expr, returnByValue: true, awaitPromise: awaitP });
    if (r.result?.exceptionDetails) return "__ERR__" + (r.result.exceptionDetails.exception?.description || "");
    return r.result?.result?.value;
  };
  return { send, ev, errors, close: () => ws.close() };
}

const noticeState = `(() => {
  const all = document.querySelectorAll('#cookie-notice, .cookie-notice');
  const n = document.querySelector('#cookie-notice');
  const out = { count: all.length };
  if (!n) return out;
  const rect = n.getBoundingClientRect();
  const btn = n.querySelector('button');
  const p = n.querySelector('.cookie-notice__text');
  out.text = p ? p.textContent.trim() : '';
  out.button = btn ? btn.textContent.trim() : '';
  out.hidden = n.hidden;
  out.rect = { top: Math.round(rect.top), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) };
  out.viewportW = window.innerWidth;
  out.docW = document.documentElement.scrollWidth;
  out.docH = document.documentElement.scrollHeight;
  const cs = getComputedStyle(n);
  out.position = cs.position;
  out.fontSize = cs.fontSize;
  out.bg = cs.backgroundColor;
  out.color = cs.color;
  // последний блок в body?
  const kids = Array.from(document.body.children);
  out.isLastInBody = kids[kids.length - 1] === n;
  // Не перекрывает ли навигацию и документы:
  // у плашки нет position fixed/sticky и отрицательных отступов, и её прямоугольник
  // не пересекается с другими блоками body (она в потоке, а не поверх контента).
  if (out.rect) {
    out.zIndex = cs.zIndex;
    const body = document.body;
    const siblings = Array.from(body.children).filter((el) => el !== n && el.tagName !== 'SCRIPT' && el.tagName !== 'STYLE');
    let overlaps = 0;
    const detail = [];
    for (const el of siblings) {
      const r2 = el.getBoundingClientRect();
      if (r2.width === 0 || r2.height === 0) continue;
      // Реальное наложение, а не касание по границе (допускаем 1 px на округление).
      const vertical = Math.min(out.rect.bottom, r2.bottom) - Math.max(out.rect.top, r2.top);
      if (vertical > 1) {
        overlaps++;
        detail.push(el.tagName + '.' + (el.className || '').toString().slice(0, 30) + '[' + Math.round(r2.top) + '-' + Math.round(r2.bottom) + ']');
      }
    }
    out.overlapsOtherBlocks = overlaps;
    out.overlapDetail = detail.join(', ');
    out.noticeRange = out.rect.top + '-' + out.rect.bottom;
    out.scrollY = Math.round(window.scrollY);
    out.marginTop = cs.marginTop;
  }
  return out;
})()`;

try {
  const { send, ev, errors, close } = await connect();
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Network.clearBrowserCache");

  for (const [w, h, mobile] of VIEWPORTS) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    for (const page of PAGES) {
      const url = `${BASE}/${page}`;
      await send("Page.navigate", { url });
      await sleep(900);
      // Плашка — последний блок: прокручиваем к ней напрямую (scrollIntoView
      // перехватывает navigation.js в iframe), иначе elementFromPoint её не видит.
      // window.scrollTo в этом документе не срабатывает, а присваивание scrollY — да.
      await ev("(function(){ window.scrollY = document.documentElement.scrollHeight; })()");
      await sleep(300);
      const st = await ev(noticeState);
      const tag = `${page} @${w}`;
      if (!st || st.__ERR__) { check(false, `${tag}: состояние плашки`, String(st).slice(0, 80)); continue; }
      check(st.count === 1, `${tag}: ровно одна плашка`, "найдено " + st.count);
      check(st.text === TEXT || st.text === TEXT + ".", `${tag}: точный текст`, String(st.text).slice(0, 70));
      check(st.button === "ОК", `${tag}: кнопка «ОК»`, String(st.button));
      check(st.position !== "fixed", `${tag}: плашка в потоке (не fixed)`, String(st.position));
      check(st.isLastInBody === true, `${tag}: плашка последний блок в body`);
      check(st.position === "relative" || st.position === "static",
        `${tag}: плашка не fixed/sticky (не перекрывает контент)`, String(st.position));
      check(st.overlapsOtherBlocks === 0, `${tag}: прямоугольник не пересекается с другими блоками`,
        "пересечений: " + st.overlapsOtherBlocks + " | " + st.overlapDetail + " | плашка " + st.noticeRange + " scrollY " + st.scrollY);
      check(String(st.marginTop) === "0px", `${tag}: нет отрицательных отступов`, String(st.marginTop));
      // Плашка не должна добавлять переполнение: убираем её и сравниваем ширину документа.
      const overflow = await ev(`(() => {
        const before = document.documentElement.scrollWidth;
        const n = document.getElementById('cookie-notice');
        if (n) n.remove();
        const after = document.documentElement.scrollWidth;
        return { before, after };
      })()`);
      check(overflow && overflow.before <= Math.max(overflow.after, w) + 1,
        `${tag}: плашка не добавляет горизонтального переполнения`,
        `с плашкой ${overflow?.before}, без неё ${overflow?.after}, окно ${w}`);
      check(st.fontSize && parseFloat(st.fontSize) >= 12, `${tag}: читаемый размер шрифта`, String(st.fontSize));
    }
  }

  // Поведение ОК и повторное открытие (desktop + mobile)
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    const url = `${BASE}/docs/privacy-policy.html`;
    await send("Page.navigate", { url });
    await sleep(800);
    let st = await ev(noticeState);
    check(st.count === 1, `OK@${w}: плашка показана при открытии`);
    await ev("document.querySelector('#cookie-notice button').click()");
    await sleep(400);
    st = await ev(noticeState);
    check(st.count === 0, `OK@${w}: после «ОК» плашка скрыта`, "count=" + st.count);
    // повторное открытие той же страницы
    await send("Page.navigate", { url });
    await sleep(800);
    st = await ev(noticeState);
    check(st.count === 1 && !st.hidden, `OK@${w}: при повторном открытии плашка снова на месте (ОК не запоминается)`, "count=" + st.count);
    // перезагрузка
    await send("Page.reload", {});
    await sleep(800);
    st = await ev(noticeState);
    check(st.count === 1, `OK@${w}: после перезагрузки плашка на месте`, "count=" + st.count);
    // переход на другую страницу внутри сайта
    await send("Page.navigate", { url: `${BASE}/docs/public-offer.html` });
    await sleep(800);
    st = await ev(noticeState);
    check(st.count === 1, `OK@${w}: на странице оферты плашка есть`, "count=" + st.count);
    // cookie не создано нашей плашкой
    const cookies = await ev("document.cookie");
    check(!/cookie[-_]?notice|accepted/i.test(String(cookies)), `OK@${w}: плашка не ставит cookie`, String(cookies).slice(0, 40) || "(пусто)");
  }

  check(errors.length === 0, "ошибок JS нет", errors.slice(0, 3).join(" | "));
  close();
} catch (e) {
  check(false, "исключение", String(e && e.message ? e.message : e));
}

for (const r of results) console.log(r);
console.log(`\nИТОГ: ${results.length - failed}/${results.length} PASS${failed ? " — ЕСТЬ ПАДЕНИЯ" : ""}`);
process.exit(failed ? 1 : 0);
