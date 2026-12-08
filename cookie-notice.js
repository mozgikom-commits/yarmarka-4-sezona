/* Cookie-уведомление ярмарки «4 сезона» — модальное окно по центру экрана.
   ЖЕЛЕЗНОЕ ПРАВИЛО ВЛАДЕЛЬЦА (приказ 08.12.2026, третья редакция):
   - окно показывается ВСЕГДА при загрузке/открытии КАЖДОЙ страницы сайта;
   - согласие НЕ сохраняется ни в localStorage, ни в cookie — плашка не скрывается на следующих страницах;
   - кнопка «Принять» закрывает окно только на текущей открытой странице;
   - при переходе на любую другую страницу или обновлении страницы окно появляется снова;
   - окно фиксированное (position: fixed; z-index: 99999) по центру экрана, в поток страницы не входит,
     поэтому пустого белого поля под футером не возникает.

   Внутри iframe Tilda T123 `position: fixed` привязывается к вьюпорту кадра — а это и есть видимая
   область окна пользователя, поэтому окно встаёт по центру экрана и не добавляет странице высоты. */

(() => {
  'use strict';

  const TEXT = 'Сайт использует файлы cookie. Все документы, размещённые на сайте, носят ознакомительный характер.';
  const BUTTON = 'Принять';
  const ID = 'cookie-notice';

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
    // Согласие НЕ запоминается: закрываем окно только в текущем документе.
    button.addEventListener('click', () => {
      root.remove();
    });

    card.append(title, text, button);
    root.append(card);
    return root;
  }

  function mount() {
    if (document.getElementById(ID)) return;  // никаких дублей
    const root = build();
    document.body.append(root);
    // Фокус на кнопке: клавиатура и экранные дикторы сразу попадают в окно.
    try { root.querySelector('.cookie-notice__button').focus({ preventScroll: true }); } catch (_) {}
  }

  // Окно показывается всегда: ни localStorage, ни cookie не читаются и не пишутся.
  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
