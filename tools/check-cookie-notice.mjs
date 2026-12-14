#!/usr/bin/env node
/**
 * Проверка cookie-плашки и постоянной информационной плашки ярмарки «4 сезона»
 * через Chrome DevTools Protocol.
 *
 * ПРАВИЛО ВЛАДЕЛЬЦА от 14.12.2026 (приказ YARMARKA-COOKIE-DOCS-P0):
 *  - обычная механика согласия: плашка показывается при первом посещении;
 *  - «Принять» закрывает её и запоминает выбор в браузере;
 *  - после обновления, перехода на другую страницу и повторного открытия плашки нет;
 *  - после очистки данных сайта или в новом браузере плашка появляется снова;
 *  - если браузерное хранилище недоступно, сайт работает без ошибок (плашка просто не запоминается);
 *  - плашка — компактная полоса внизу экрана: без затемнения, без блокировки сайта,
 *    без горизонтальной прокрутки, вне потока страницы (под футером нет пустого поля);
 *  - на главной есть постоянная плашка «Все документы, размещённые на сайте, носят
 *    ознакомительный характер.» — часть страницы, без кнопки закрытия, не зависит от cookie.
 *  - прежнее правило 08.12.2026 «показывать при каждой загрузке» ОТМЕНЕНО владельцем 14.12.2026.
 *
 * Запуск: node tools/check-cookie-notice.mjs [baseUrl]
 * Требует запущенный Chrome с --remote-debugging-port (CDP_PORT, по умолчанию 9336).
 */
const CDP_PORT = Number(process.env.CDP_PORT || 9336);
const BASE = process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:8300";
const TITLE = "Файлы cookie";
const TEXT = "Сайт использует файлы cookie";
const BUTTON = "Принять";
const DOCS_NOTICE = "Все документы, размещённые на сайте, носят ознакомительный характер.";
const STORAGE_KEY = "fair4sezona:cookie-consent:v1";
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
  [430, 932, true],
  [390, 844, true],
  [360, 780, true],
  [320, 700, true],
];
// Ширины смартфона: на них кнопка должна быть крупной (≥44px по высоте).
const PHONE_MAX = 430;

// Текст, которого на страницах быть не должно (технический мусор).
const JUNK = [
  "из резервной копии",
  "резервной копии Tilda",
  "Tilda.",
  "Полный текст исходной",
  "lorem ipsum",
  "TODO",
  "FIXME",
  "заглушка",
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
  const card = n.querySelector('.cookie-notice__card');
  const cardRect = card ? card.getBoundingClientRect() : null;
  const btn = n.querySelector('button');
  const title = n.querySelector('.cookie-notice__title');
  const p = n.querySelector('.cookie-notice__text');
  out.title = title ? title.textContent.trim() : '';
  out.text = p ? p.textContent.trim() : '';
  out.button = btn ? btn.textContent.trim() : '';
  out.hidden = n.hidden;
  out.rect = { top: Math.round(rect.top), bottom: Math.round(rect.bottom), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), height: Math.round(rect.height) };
  out.btnRect = btn ? (() => { const b = btn.getBoundingClientRect(); return { w: Math.round(b.width), h: Math.round(b.height) }; })() : null;
  out.cardRect = cardRect ? { top: Math.round(cardRect.top), bottom: Math.round(cardRect.bottom), left: Math.round(cardRect.left), right: Math.round(cardRect.right), width: Math.round(cardRect.width), height: Math.round(cardRect.height) } : null;
  out.viewportW = window.innerWidth;
  out.viewportH = window.innerHeight;
  out.docW = document.documentElement.scrollWidth;
  const cs = getComputedStyle(n);
  out.position = cs.position;
  out.zIndex = cs.zIndex;
  out.bg = cs.backgroundColor;
  // Затемнение: фон плашки не должен накрывать весь экран (нет полноэкранной подложки).
  out.fullScreen = rect.top <= 0 && rect.height >= window.innerHeight - 1;
  out.pointerEvents = cs.pointerEvents;
  // Окно вне потока: высота документа с плашкой и без неё должна совпадать.
  out.docHeightWithNotice = document.documentElement.scrollHeight;
  n.style.display = 'none';
  out.docHeightWithoutNotice = document.documentElement.scrollHeight;
  n.style.display = '';
  // Карточка не должна вылезать за экран по горизонтали.
  out.cardOverflowsX = !!cardRect && (cardRect.left < -1 || cardRect.right > window.innerWidth + 1);
  out.buttonInCard = !!cardRect && !!btn && (() => { const b = btn.getBoundingClientRect(); return b.left >= cardRect.left - 1 && b.right <= cardRect.right + 1; })();
  return out;
})()`;

const docsNoticeState = `(() => {
  const all = [...document.querySelectorAll('.docs-notice')];
  const n = all[0];
  const out = { count: all.length };
  if (!n) return out;
  const rect = n.getBoundingClientRect();
  out.text = n.textContent.replace(/\\s+/g, ' ').trim();
  out.hasButton = !!n.querySelector('button, a[role="button"], [onclick]');
  out.rect = { top: Math.round(rect.top), bottom: Math.round(rect.bottom), left: Math.round(rect.left), right: Math.round(rect.right), width: Math.round(rect.width), height: Math.round(rect.height) };
  const cs = getComputedStyle(n);
  out.display = cs.display;
  out.visibility = cs.visibility;
  out.opacity = cs.opacity;
  out.position = cs.position;
  out.overflowsX = rect.left < -1 || rect.right > window.innerWidth + 1;
  out.textFits = n.scrollWidth <= n.clientWidth + 1;
  return out;
})()`;

const visibleText = `(() => {
  const clone = document.body.cloneNode(true);
  clone.querySelectorAll('script,style,#cookie-notice,.cookie-notice').forEach((el) => el.remove());
  return clone.innerText.replace(/\\s+/g, ' ').trim();
})()`;

const clearStorage = `(() => {
  try { localStorage.removeItem('${STORAGE_KEY}'); } catch (e) {}
  try { document.cookie = 'fair_cookie_consent=; max-age=0; path=/'; } catch (e) {}
  return true;
})()`;

const open = async (send, url, wait = 1500) => {
  await send("Page.navigate", { url });
  await sleep(wait);
};

try {
  const { send, ev, errors, close } = await connect();
  await send("Runtime.enable");
  await send("Page.enable");
  await send("Network.enable");
  await send("Network.clearBrowserCache");

  // ── 1. Первое посещение на всех страницах и ширинах ──────────────────────────
  for (const [w, h, mobile] of VIEWPORTS) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    for (const page of PAGES) {
      await open(send, `${BASE}/${page}`);
      await ev(clearStorage);            // «чистый браузер» перед каждой страницей
      await send("Page.reload", {});
      await sleep(1500);
      const st = await ev(noticeState);
      const tag = `${page} @${w}`;
      if (!st || st.__ERR__) { check(false, `${tag}: состояние плашки`, String(st).slice(0, 80)); continue; }
      check(st.count === 1, `${tag}: плашка показана при первом посещении (ровно одна)`, "найдено " + st.count);
      if (st.count !== 1) continue;
      check(st.title === TITLE, `${tag}: заголовок «${TITLE}»`, String(st.title));
      check(st.text === TEXT, `${tag}: точный текст «${TEXT}»`, String(st.text));
      check(st.button === BUTTON, `${tag}: кнопка «${BUTTON}»`, String(st.button));
      check(!/ознакомительный/i.test(st.text), `${tag}: фраза об ознакомительном характере из cookie-плашки убрана`, String(st.text).slice(0, 60));
      check(st.position === "fixed", `${tag}: плашка фиксированная (position: fixed)`, String(st.position));
      check(st.fullScreen === false, `${tag}: нет полноэкранного затемнения`, `высота плашки ${st.rect.height} при экране ${st.viewportH}`);
      check(st.rect.bottom >= h - 1 && st.rect.top > 0, `${tag}: плашка в нижней части экрана`, JSON.stringify(st.rect));
      check(st.rect.width >= w - 1, `${tag}: плашка во всю ширину экрана`, JSON.stringify(st.rect));
      check(st.docHeightWithNotice === st.docHeightWithoutNotice,
        `${tag}: под футером нет пустого поля (высота не меняется)`,
        `с плашкой ${st.docHeightWithNotice}, без неё ${st.docHeightWithoutNotice}`);
      check(st.cardOverflowsX === false, `${tag}: нет горизонтальной прокрутки из-за плашки`, JSON.stringify(st.cardRect));
      check(st.buttonInCard === true, `${tag}: кнопка внутри плашки`, JSON.stringify(st.btnRect));
      if (w <= PHONE_MAX) {
        check(st.btnRect && st.btnRect.h >= 44, `${tag}: кнопка удобна для смартфона (высота ≥44px)`, JSON.stringify(st.btnRect));
      }
      // Плашка не блокирует сайт: под ней остаётся доступная область страницы.
      check(st.rect.height < h * 0.4, `${tag}: плашка не закрывает большую часть экрана`,
        `${Math.round((st.rect.height / h) * 100)}% высоты`);

      // Технический мусор в видимом тексте страницы
      const txt = await ev(visibleText);
      const found = typeof txt === "string" ? JUNK.filter((j) => txt.toLowerCase().includes(j.toLowerCase())) : ["<нет текста>"];
      check(found.length === 0, `${tag}: нет технического мусора на странице`, found.join(", "));
    }
  }

  // ── 2. Согласие запоминается: компьютер и телефон ────────────────────────────
  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    const home = `${BASE}/index.html`;
    const other = `${BASE}/docs/privacy-policy.html`;

    // Чистый браузер
    await open(send, home);
    await ev(clearStorage);
    await send("Page.reload", {});
    await sleep(1500);
    let st = await ev(noticeState);
    check(st.count === 1, `СОГЛАСИЕ@${w}: 1. в чистом браузере плашка появилась`, "count=" + st.count);

    // Принять
    await ev("document.querySelector('#cookie-notice button').click()");
    await sleep(400);
    st = await ev(noticeState);
    check(st.count === 0, `СОГЛАСИЕ@${w}: 2. «${BUTTON}» закрывает плашку`, "count=" + st.count);

    // Выбор сохранён
    const store = await ev(`(() => {
      let ls = null;
      try { ls = localStorage.getItem('${STORAGE_KEY}'); } catch (e) { ls = '(недоступно)'; }
      return { ls, cookie: document.cookie };
    })()`);
    check(store && store.ls === "accepted", `СОГЛАСИЕ@${w}: выбор сохранён в браузере`, JSON.stringify(store?.ls));

    // Обновление
    await send("Page.reload", {});
    await sleep(1600);
    st = await ev(noticeState);
    check(st.count === 0, `СОГЛАСИЕ@${w}: 3. после обновления плашки нет`, "count=" + st.count);

    // Другой раздел
    await open(send, other);
    st = await ev(noticeState);
    check(st.count === 0, `СОГЛАСИЕ@${w}: 4. в другом разделе плашки нет`, "count=" + st.count);

    // Возврат на главную
    await open(send, home);
    st = await ev(noticeState);
    check(st.count === 0, `СОГЛАСИЕ@${w}: 5. при возврате на главную плашки нет`, "count=" + st.count);

    // Повторное открытие сайта (полная перезагрузка документа с сервера)
    await open(send, `${BASE}/index.html?again=1`);
    st = await ev(noticeState);
    check(st.count === 0, `СОГЛАСИЕ@${w}: 6. при повторном открытии сайта плашки нет`, "count=" + st.count);

    // Дублей нет
    const dupes = await ev("document.querySelectorAll('.cookie-notice').length");
    check(dupes === 0, `СОГЛАСИЕ@${w}: 8. дублирующихся плашек нет`, "найдено " + dupes);

    // Новый браузер = пустое хранилище
    await ev(clearStorage);
    await send("Page.reload", {});
    await sleep(1600);
    st = await ev(noticeState);
    check(st.count === 1, `СОГЛАСИЕ@${w}: 7. после очистки данных сайта плашка снова появилась`, "count=" + st.count);

    // Постоянная плашка о документах
    const dn = await ev(docsNoticeState);
    check(dn.count === 1, `ДОКУМЕНТЫ@${w}: плашка на главной есть (ровно одна)`, "найдено " + dn.count);
    if (dn.count === 1) {
      check(dn.text === DOCS_NOTICE, `ДОКУМЕНТЫ@${w}: текст дословно`, String(dn.text));
      check(dn.hasButton === false, `ДОКУМЕНТЫ@${w}: нет кнопки закрытия`, "есть кнопка");
      check(dn.display !== "none" && dn.visibility !== "hidden" && dn.opacity !== "0",
        `ДОКУМЕНТЫ@${w}: отображается после принятия cookie`, `${dn.display}/${dn.visibility}/${dn.opacity}`);
      check(dn.position !== "fixed", `ДОКУМЕНТЫ@${w}: это часть страницы, а не всплывающее окно`, String(dn.position));
      check(dn.overflowsX === false && dn.textFits === true, `ДОКУМЕНТЫ@${w}: текст не обрезан и не вылезает за экран`, JSON.stringify(dn.rect));
    }
    await send("Page.reload", {});
    await sleep(1600);
    const dn2 = await ev(docsNoticeState);
    check(dn2.count === 1 && dn2.text === DOCS_NOTICE, `ДОКУМЕНТЫ@${w}: отображается после обновления страницы`, "count=" + dn2.count);
  }

  // ── 3. Хранилище недоступно: сайт работает без ошибок ────────────────────────
  // Отдельная вкладка: доступ к localStorage перекрывается ДО загрузки страницы,
  // как в приватном режиме Safari и при запрете сторонних данных в iframe Tilda.
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  const target = await send("Target.createTarget", { url: "about:blank" });
  const tab = await (await fetch(`http://127.0.0.1:${CDP_PORT}/json`)).json();
  const tabPage = tab.find((t) => t.id === target.result.targetId) || tab.find((t) => t.type === "page" && t.url === "about:blank");
  const ws2 = new WebSocket(tabPage.webSocketDebuggerUrl);
  await new Promise((r) => ws2.addEventListener("open", r));
  let id2 = 0;
  const pend2 = new Map();
  const errors2 = [];
  ws2.addEventListener("message", (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend2.has(m.id)) { pend2.get(m.id)(m); pend2.delete(m.id); }
    else if (m.method === "Runtime.exceptionThrown") {
      errors2.push((m.params.exceptionDetails?.exception?.description || "error").split("\n")[0]);
    }
  });
  const send2 = (method, params = {}) => new Promise((r) => {
    const i = ++id2;
    pend2.set(i, r);
    ws2.send(JSON.stringify({ id: i, method, params }));
  });
  const ev2 = async (expr) => {
    const r = await send2("Runtime.evaluate", { expression: expr, returnByValue: true });
    if (r.result?.exceptionDetails) return "__ERR__" + (r.result.exceptionDetails.exception?.description || "");
    return r.result?.result?.value;
  };
  await send2("Runtime.enable");
  await send2("Page.enable");
  await send2("Page.addScriptToEvaluateOnNewDocument", {
    source: `Object.defineProperty(window, 'localStorage', { configurable: true, get() { throw new Error('SecurityError: доступ к хранилищу запрещён'); } });`,
  });
  await send2("Page.navigate", { url: `${BASE}/index.html` });
  await sleep(2200);
  const stNo = await ev2(noticeState);
  check(stNo && stNo.count === 1, "ХРАНИЛИЩЕ: при запрете localStorage плашка показана", "count=" + (stNo && stNo.count));
  check(stNo && stNo.text === TEXT, "ХРАНИЛИЩЕ: текст плашки на месте", String(stNo && stNo.text).slice(0, 50));
  check(errors2.length === 0, "ХРАНИЛИЩЕ: при запрете localStorage нет ошибок JS", errors2.slice(0, 2).join(" | "));
  const dn3 = await ev2(docsNoticeState);
  check(dn3 && dn3.count === 1, "ХРАНИЛИЩЕ: плашка о документах тоже на месте", "count=" + (dn3 && dn3.count));
  try { await send2("Target.closeTarget", { targetId: target.result.targetId }); } catch (_) {}
  try { ws2.close(); } catch (_) {}

  check(errors.length === 0, "ошибок JS нет", errors.slice(0, 3).join(" | "));
  close();
} catch (e) {
  check(false, "исключение", String(e && e.message ? e.message : e));
}

for (const r of results) console.log(r);
console.log(`\nИТОГ: ${results.length - failed}/${results.length} PASS${failed ? " — ЕСТЬ ПАДЕНИЯ" : ""}`);
process.exit(failed ? 1 : 0);
