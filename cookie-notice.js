/* Cookie-уведомление ярмарки «4 сезона» — стандартная механика согласия.
   Правило владельца от 14.12.2026 (приказ YARMARKA-COOKIE-DOCS-P0) отменяет правило 08.12.2026
   «плашка при каждой загрузке страницы». Действует обычный порядок:
   - при первом посещении уведомление показывается;
   - «Принять» закрывает его и запоминает выбор в браузере (localStorage, запасной путь — cookie);
   - при обновлении страницы, переходе в другой раздел и повторном посещении не появляется,
     пока выбор сохранён;
   - после очистки данных сайта или в новом браузере появляется снова;
   - если браузерное хранилище недоступно (приватный режим Safari, запрет сторонних данных в iframe,
     настройки конфиденциальности), сайт работает как обычно, а уведомление показывается при каждом
     открытии страницы — без ошибок в консоли.

   Сайт открывается в iframe Tilda T123 (домен mozgikom-commits.github.io внутри 4sezona.online).
   В кросс-доменном кадре localStorage доступен только если пользователь не запретил сторонние данные;
   cookie записывается как SameSite=None; Secure — иначе браузер её не сохранит. Ничего не обходим:
   при запрете браузера согласие просто не запоминается.

   Плашка компактная, в нижней части экрана: position: fixed, в поток страницы не входит, поэтому под
   футером не появляется пустого поля, сайт не затемняется и не блокируется. */

(() => {
  'use strict';

  const TITLE = 'Файлы cookie';
  const TEXT = 'Сайт использует файлы cookie';
  const BUTTON = 'Принять';
  const ID = 'cookie-notice';

  // Один ключ для обоих хранилищ. Версия в имени — чтобы старые записи не мешали новой механике.
  const KEY = 'fair4sezona:cookie-consent:v1';
  const COOKIE = 'fair_cookie_consent';
  const COOKIE_MAX_AGE = 60 * 60 * 24 * 365; // год

  // ── Хранилище ───────────────────────────────────────────────────────────────
  // Каждое обращение обёрнуто: в приватном режиме и при запрете сторонних данных браузер
  // выбрасывает исключение, и без обёртки страница падала бы.
  function storage() {
    try {
      const ls = window.localStorage;
      if (!ls) return null;
      // Проверка записи: в некоторых браузерах объект есть, а запись запрещена.
      ls.setItem('__fair_probe__', '1');
      ls.removeItem('__fair_probe__');
      return ls;
    } catch (_) {
      return null;
    }
  }

  function readCookie() {
    try {
      const pairs = String(document.cookie || '').split(';');
      for (const pair of pairs) {
        const idx = pair.indexOf('=');
        if (idx < 0) continue;
        if (pair.slice(0, idx).trim() === COOKIE) return decodeURIComponent(pair.slice(idx + 1).trim());
      }
    } catch (_) {}
    return null;
  }

  function writeCookie() {
    try {
      document.cookie = COOKIE + '=accepted; max-age=' + COOKIE_MAX_AGE +
        '; path=/; SameSite=None; Secure';
    } catch (_) {}
  }

  function hasConsent() {
    try {
      const ls = storage();
      if (ls && ls.getItem(KEY) === 'accepted') return true;
    } catch (_) {}
    return readCookie() === 'accepted';
  }

  function saveConsent() {
    try {
      const ls = storage();
      if (ls) ls.setItem(KEY, 'accepted');
    } catch (_) {}
    writeCookie();
  }

  // ── Разметка ────────────────────────────────────────────────────────────────
  function build() {
    const root = document.createElement('div');
    root.id = ID;
    root.className = 'cookie-notice';
    // Не модальное окно: сайт остаётся доступным, плашка только внизу экрана.
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', 'cookie-notice-title');
    root.setAttribute('aria-describedby', 'cookie-notice-text');

    const card = document.createElement('div');
    card.className = 'cookie-notice__card';

    const title = document.createElement('p');
    title.className = 'cookie-notice__title';
    title.id = 'cookie-notice-title';
    title.textContent = TITLE;

    const text = document.createElement('p');
    text.className = 'cookie-notice__text';
    text.id = 'cookie-notice-text';
    text.textContent = TEXT;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cookie-notice__button';
    button.textContent = BUTTON;
    // Выбор запоминается в браузере: на следующих страницах и после обновления плашка не появится.
    button.addEventListener('click', () => {
      saveConsent();
      root.remove();
    });

    card.append(title, text, button);
    root.append(card);
    return root;
  }

  function mount() {
    if (hasConsent()) return;                 // согласие уже дано — не показываем
    if (document.getElementById(ID)) return;  // и никаких дублей
    document.body.append(build());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }

  // Одна вкладка — одно уведомление: если пользователь принял его в соседней вкладке, плашка уходит.
  try {
    window.addEventListener('storage', (event) => {
      if (event.key !== KEY || event.newValue !== 'accepted') return;
      const root = document.getElementById(ID);
      if (root) root.remove();
    });
  } catch (_) {}
})();
