/* Cookie-плашка ярмарки «4 сезона» (приказ владельца 08.12.2026).
   Плашка встроена в поток страницы (не fixed): сайт открывается в iframe Tilda T123,
   который подстраивает высоту по postMessage. Position:fixed внутри iframe обрезал бы
   документы и навигацию — поэтому плашка идёт последним блоком и не перекрывает их.
   Показывается при каждом открытии страницы: ОК ничего не запоминает, cookie не ставим. */

(() => {
  'use strict';

  const TEXT = 'Сайт использует файлы cookie. Все документы, размещённые на сайте, носят рекомендательный характер';
  const BUTTON = 'ОК';
  const ID = 'cookie-notice';
  let heightFrame = 0;

  // Сообщаем родительскому iframe фактическую высоту: плашка добавляет строку внизу,
  // иначе Tilda T123 обрежет её край.
  function reportHeight() {
    if (window.parent === window) return;
    if (heightFrame) cancelAnimationFrame(heightFrame);
    heightFrame = requestAnimationFrame(() => {
      heightFrame = 0;
      const height = Math.ceil(Math.max(
        document.documentElement.scrollHeight,
        document.body ? document.body.scrollHeight : 0
      ));
      window.parent.postMessage({ type: 'yarmarka-height', height }, '*');
    });
  }

  function build() {
    const notice = document.createElement('aside');
    notice.id = ID;
    notice.className = 'cookie-notice';
    notice.setAttribute('role', 'note');
    notice.setAttribute('aria-label', 'Уведомление об использовании cookie');

    const inner = document.createElement('div');
    inner.className = 'cookie-notice__inner';

    const text = document.createElement('p');
    text.className = 'cookie-notice__text';
    text.textContent = TEXT + '.';

    const button = document.createElement('button');
    button.type = 'button';
    button.className = 'cookie-notice__button';
    button.textContent = BUTTON;
    button.addEventListener('click', () => {
      notice.hidden = true;
      notice.remove();
      reportHeight();
    });

    inner.append(text, button);
    notice.append(inner);
    return notice;
  }

  function mount() {
    // Никаких дублей: если плашка уже есть, вторую не создаём.
    if (document.getElementById(ID)) return;
    // Одного раза за загрузку достаточно, но повторный вызов mount безопасен.
    const notice = build();
    document.body.append(notice);
    reportHeight();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }

  // Высота после подгрузки шрифтов/картинок и при изменении ширины.
  window.addEventListener('load', reportHeight);
  window.addEventListener('resize', () => {
    if (document.getElementById(ID)) reportHeight();
  });
})();
