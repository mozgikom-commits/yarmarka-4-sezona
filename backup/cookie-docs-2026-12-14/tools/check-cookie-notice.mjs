#!/usr/bin/env node
/**
 * Проверка cookie-плашки ярмарки «4 сезона» через Chrome DevTools Protocol.
 *
 * ЖЕЛЕЗНОЕ ПРАВИЛО ВЛАДЕЛЬЦА (приказ 08.12.2026, третья редакция):
 *  - плашка появляется ВСЕГДА при загрузке/открытии КАЖДОЙ страницы сайта;
 *  - согласие НЕ сохраняется (нет localStorage, нет cookie) — на следующих страницах плашка снова есть;
 *  - «Принять» закрывает окно только на текущей странице;
 *  - при переходе на другую страницу или обновлении плашка появляется снова;
 *  - плашка — фиксированное модальное окно по центру экрана (position: fixed; z-index: 99999);
 *  - окно вне потока: высота документа с плашкой и без неё одинакова (под футером нет пустого поля).
 *
 * Запуск: node tools/check-cookie-notice.mjs [baseUrl]
 * Требует запущенный Chrome с --remote-debugging-port (CDP_PORT, по умолчанию 9336).
 */
const CDP_PORT = Number(process.env.CDP_PORT || 9336);
const BASE = process.argv[2] || process.env.BASE_URL || "http://127.0.0.1:8300";
const TEXT = "Сайт использует файлы cookie. Все документы, размещённые на сайте, носят ознакомительный характер.";
const BUTTON = "Принять";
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
  const p = n.querySelector('.cookie-notice__text');
  out.text = p ? p.textContent.trim() : '';
  out.button = btn ? btn.textContent.trim() : '';
  out.hidden = n.hidden;
  out.rect = { top: Math.round(rect.top), bottom: Math.round(rect.bottom), width: Math.round(rect.width), height: Math.round(rect.height) };
  out.cardRect = cardRect ? { top: Math.round(cardRect.top), bottom: Math.round(cardRect.bottom), left: Math.round(cardRect.left), right: Math.round(cardRect.right), width: Math.round(cardRect.width), height: Math.round(cardRect.height) } : null;
  out.viewportW = window.innerWidth;
  out.viewportH = window.innerHeight;
  out.docW = document.documentElement.scrollWidth;
  const cs = getComputedStyle(n);
  out.position = cs.position;
  out.zIndex = cs.zIndex;
  out.inset = [cs.top, cs.right, cs.bottom, cs.left].join(' ');
  out.alignItems = cs.alignItems;
  out.justifyContent = cs.justifyContent;
  // Окно вне потока: высота документа с плашкой и без неё должна совпадать.
  out.docHeightWithNotice = document.documentElement.scrollHeight;
  n.style.display = 'none';
  out.docHeightWithoutNotice = document.documentElement.scrollHeight;
  n.style.display = '';
  // Центрирование карточки в видимой области.
  if (cardRect) {
    out.cardCenterOffsetX = Math.abs((cardRect.left + cardRect.right) / 2 - window.innerWidth / 2);
    out.cardCenterOffsetY = Math.abs((cardRect.top + cardRect.bottom) / 2 - window.innerHeight / 2);
  }
  return out;
})()`;

const visibleText = `(() => {
  const clone = document.body.cloneNode(true);
  clone.querySelectorAll('script,style,#cookie-notice,.cookie-notice').forEach((el) => el.remove());
  return clone.innerText.replace(/\\s+/g, ' ').trim();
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
      await sleep(1600);
      const st = await ev(noticeState);
      const tag = `${page} @${w}`;
      if (!st || st.__ERR__) { check(false, `${tag}: состояние плашки`, String(st).slice(0, 80)); continue; }
      check(st.count === 1, `${tag}: плашка показана при загрузке (ровно одна)`, "найдено " + st.count);
      check(st.text === TEXT, `${tag}: точный текст`, String(st.text).slice(0, 70));
      check(st.button === BUTTON, `${tag}: кнопка «${BUTTON}»`, String(st.button));
      check(st.position === "fixed", `${tag}: плашка фиксированная (position: fixed)`, String(st.position));
      check(st.zIndex === "99999", `${tag}: z-index 99999`, String(st.zIndex));
      check(st.docHeightWithNotice === st.docHeightWithoutNotice,
        `${tag}: под футером нет пустого поля (высота не меняется)`,
        `с плашкой ${st.docHeightWithNotice}, без неё ${st.docHeightWithoutNotice}`);
      const inView = st.rect && st.rect.top <= 0 + 1 && st.rect.bottom >= h - 1 && st.rect.width >= w - 1;
      check(inView, `${tag}: окно накрывает видимую область`, JSON.stringify(st.rect) + ` окно ${w}x${h}`);
      const centered = st.cardCenterOffsetX !== undefined && st.cardCenterOffsetX <= 2 && st.cardCenterOffsetY <= 2;
      check(centered, `${tag}: карточка по центру экрана`,
        `смещение X ${st.cardCenterOffsetX?.toFixed(1)} Y ${st.cardCenterOffsetY?.toFixed(1)}`);
      const cardFits = st.cardRect && st.cardRect.left >= 0 && st.cardRect.right <= w + 1;
      check(cardFits, `${tag}: карточка целиком по ширине экрана`, JSON.stringify(st.cardRect));

      // Технический мусор в видимом тексте страницы
      const txt = await ev(visibleText);
      const found = typeof txt === "string" ? JUNK.filter((j) => txt.toLowerCase().includes(j.toLowerCase())) : ["<нет текста>"];
      check(found.length === 0, `${tag}: нет технического мусора на странице`, found.join(", "));
    }
  }

  // Правило «плашка всегда, согласие не запоминается» (компьютер + телефон)
  await send("Emulation.setDeviceMetricsOverride", { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false });
  for (const [w, h, mobile] of [[1440, 900, false], [390, 844, true]]) {
    await send("Emulation.setDeviceMetricsOverride", { width: w, height: h, deviceScaleFactor: 1, mobile });
    const url = `${BASE}/docs/privacy-policy.html`;
    await send("Page.navigate", { url });
    await sleep(800);
    let st = await ev(noticeState);
    check(st.count === 1, `ПРАВИЛО@${w}: при открытии страницы плашка есть`, "count=" + st.count);

    await ev("document.querySelector('#cookie-notice button').click()");
    await sleep(400);
    st = await ev(noticeState);
    check(st.count === 0, `ПРАВИЛО@${w}: «${BUTTON}» закрывает окно на текущей странице`, "count=" + st.count);

    // Переход на другую страницу -> плашка снова
    await send("Page.navigate", { url: `${BASE}/docs/public-offer.html` });
    await sleep(800);
    st = await ev(noticeState);
    check(st.count === 1, `ПРАВИЛО@${w}: на ДРУГОЙ странице плашка появилась снова`, "count=" + st.count);

    // Обновление страницы -> плашка снова
    await ev("document.querySelector('#cookie-notice button').click()");
    await sleep(300);
    await send("Page.reload", {});
    await sleep(1600);
    st = await ev(noticeState);
    check(st.count === 1, `ПРАВИЛО@${w}: после ОБНОВЛЕНИЯ страницы плашка снова на месте`, "count=" + st.count);

    // Возврат на первую страницу -> плашка снова
    await send("Page.navigate", { url });
    await sleep(800);
    st = await ev(noticeState);
    check(st.count === 1, `ПРАВИЛО@${w}: при возврате на исходную страницу плашка есть`, "count=" + st.count);

    // Согласие нигде не сохраняется
    const store = await ev(`(() => {
      let ls = null;
      try { ls = localStorage.getItem('fair4sezona:cookie-consent'); } catch (e) { ls = '(недоступно)'; }
      return { ls, cookie: document.cookie };
    })()`);
    check(!store || store.ls === null, `ПРАВИЛО@${w}: localStorage не хранит согласие`, JSON.stringify(store?.ls));
    check(!store || !/fair_cookie_consent|accepted/i.test(String(store.cookie)),
      `ПРАВИЛО@${w}: плашка не ставит cookie согласия`, String(store?.cookie).slice(0, 60) || "(пусто)");
  }

  check(errors.length === 0, "ошибок JS нет", errors.slice(0, 3).join(" | "));
  close();
} catch (e) {
  check(false, "исключение", String(e && e.message ? e.message : e));
}

for (const r of results) console.log(r);
console.log(`\nИТОГ: ${results.length - failed}/${results.length} PASS${failed ? " — ЕСТЬ ПАДЕНИЯ" : ""}`);
process.exit(failed ? 1 : 0);
