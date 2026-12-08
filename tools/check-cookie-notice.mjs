#!/usr/bin/env node
/**
 * Проверка cookie-плашки ярмарки «4 сезона» через Chrome DevTools Protocol.
 *
 * Плашка — компактное ПЛАВАЮЩЕЕ уведомление (position: fixed): на компьютере в правом нижнем углу
 * видимой области, на телефоне — у нижнего края. Она не участвует в потоке страницы, поэтому НЕ
 * должна добавлять высоту документа и пустых областей под футером.
 *
 * Что проверяем на КАЖДОЙ странице с документами
 * (index, participants, events, docs-legal, docs-ip, docs-citizens, privacy-policy, public-offer):
 *  - плашка присутствует, текст точный, кнопка «ОК»;
 *  - ровно одна плашка (нет дублей);
 *  - position: fixed и НЕ последний блок body (не секция сайта);
 *  - документ с плашкой имеет ту же высоту, что и без неё (нет пустого места под футером);
 *  - плашка целиком в видимой области и в правом нижнем углу (телефон — у нижнего края);
 *  - при повторном открытии плашка снова на месте (ОК не запоминается);
 *  - ОК скрывает плашку, после перезагрузки она возвращается;
 *  - нет горизонтального переполнения на 1440/1280/768/390/360/320;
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
  [1280, 800, false],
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
  // Плашка плавающая: она законно лежит поверх контента, но не в потоке и не меняет высоту документа.
  out.docHeightWithNotice = document.documentElement.scrollHeight;
  (function () {
    // Высота документа без плашки: плашка вне потока, поэтому высота меняться не должна.
    n.style.display = 'none';
    out.docHeightWithoutNotice = document.documentElement.scrollHeight;
    n.style.display = '';
  })();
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
    out.radius = cs.borderTopLeftRadius;
    const hit = document.elementFromPoint(Math.round(rect.left + rect.width / 2), Math.round(rect.top + rect.height / 2));
    out.topElementAtNotice = hit ? (hit.id || String(hit.className || hit.tagName)) : null;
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
      check(st.position === "fixed", `${tag}: плашка плавающая (position: fixed)`, String(st.position));
      check(st.isLastInBody === false, `${tag}: плашка НЕ секция сайта (не последний блок body)`);
      check(st.docHeightWithNotice === st.docHeightWithoutNotice,
        `${tag}: плашка не добавляет высоту документу`,
        `с плашкой ${st.docHeightWithNotice}, без неё ${st.docHeightWithoutNotice}`);
      const inView = st.rect && st.rect.top >= 0 && st.rect.bottom <= h + 1 && st.rect.width > 0;
      check(inView, `${tag}: плашка целиком в видимой области`, JSON.stringify(st.rect) + ` окно ${w}x${h}`);
      if (w >= 1000) {
        check(st.rect && (w - st.rect.right) <= 24 && (h - st.rect.bottom) <= 24,
          `${tag}: десктоп — правый нижний угол`,
          `отступ справа ${w - st.rect.right}, снизу ${h - st.rect.bottom}`);
      } else if (w < 700) {
        check(st.rect && (h - st.rect.bottom) <= 20,
          `${tag}: телефон — у нижнего края`, `отступ снизу ${h - st.rect.bottom}`);
      }
      check(st.topElementAtNotice === "cookie-notice",
        `${tag}: плашка верхняя в своей точке (кликабельна)`, String(st.topElementAtNotice));
      check(parseFloat(st.radius) >= 10, `${tag}: скруглённые углы`, String(st.radius));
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
