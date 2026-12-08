/* Cookie-уведомление ярмарки «4 сезона» — модальное окно по центру экрана.
   Приказ владельца 08.12.2026 (вторая редакция):
   - окно НЕ участвует в потоке страницы: высота сайта заканчивается по нижнему краю футера;
   - тёмный полупрозрачный фон на весь экран, крупная карточка по центру;
   - кнопка «Принять» сохраняет согласие и полностью скрывает окно, чтобы оно больше не появлялось.

   Внутри iframe Tilda T123 `position: fixed` привязывается к вьюпорту кадра — а это и есть видимая
   область окна пользователя, поэтому окно встаёт по центру экрана и не добавляет странице высоты.
   Высоту родительскому iframe сообщать не нужно: документ не меняется. */

(() => {
  'use strict';

  const TEXT = 'Сайт использует файлы cookie. Все документы, размещённые на сайте, носят ознакомительный характер.';
  const BUTTON = 'Принять';
  const ID = 'cookie-notice';
  const STORE_KEY = 'fair4sezona:cookie-consent';
  const COOKIE_NAME = 'fair_cookie_consent';
  const COOKIE_DAYS = 365;

  // ── Согласие: localStorage + cookie (если localStorage недоступен) ──────────
  function readCookie(name) {
    try {
      return document.cookie.split('; ').some((part) => part.startsWith(name + '='));
    } catch (_) {
      return false;
    }
  }

  function hasConsent() {
    try {
      if (localStorage.getItem(STORE_KEY) === 'accepted') return true;
    } catch (_) { /* приватный режим — проверяем cookie */ }
    return readCookie(COOKIE_NAME);
  }

  function saveConsent() {
    try {
      localStorage.setItem(STORE_KEY, 'accepted');
    } catch (_) { /* не критично: ниже ставим cookie */ }
    try {
      const secure = location.protocol === 'https:' ? '; Secure' : '';
      const expires = new Date(Date.now() + COOKIE_DAYS * 864e5).toUTCString();
      document.cookie = COOKIE_NAME + '=accepted; Path=/; Max-Age=' + (COOKIE_DAYS * 86400)
        + '; Expires=' + expires + '; SameSite=Lax' + secure;
    } catch (_) { /* остаётся только localStorage */ }
  }

  // ── Разметка ────────────────────────────────────────────────────────────────
  function build() {
    const root = document.createElement('div');
    root.id = ID;
    root.className = 'cookie-notice';
    root.setAttribute('role', 'dialog');
    root.setAttribute('aria-modal', 'true');
    root.setAttribute('aria-labelledby', 'cookie-notice-title');
    root.setAttribute('aria-describedby', 'cookie-notice-text');

    const card = document.createElement('div');
    card.className = 'cookie-notice__card';

    const title = document.createElement('p');
    title.className = 'cookie-notice__title';
    title.id = 'cookie-notice-title';
    title.textContent = 'Файлы cookie';

    const text = document.createElement('p');
    text.className = 'cookie-notice__text';
    text.id = 'cookie-notice-text';
    text.textContent = TEXT;

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cookie-notice__button';
    button.textContent = BUTTON;
    button.addEventListener('click', () => {
      saveConsent();
      root.remove();
    });

    card.append(title, text, button);
    root.append(card);
    return root;
  }

  function mount() {
    if (hasConsent()) return;                 // согласие уже дано — окно не показываем
    if (document.getElementById(ID)) return;  // никаких дублей
    const root = build();
    document.body.append(root);
    // Фокус на кнопке: клавиатура и экранные дикторы сразу попадают в окно.
    try { root.querySelector('.cookie-notice__button').focus({ preventScroll: true }); } catch (_) {}
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
