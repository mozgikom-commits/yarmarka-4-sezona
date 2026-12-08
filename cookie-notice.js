/* Cookie-плашка ярмарки «4 сезона» (приказ владельца 08.12.2026, переработка 08.12.2026 P0).
   Компактное плавающее уведомление в правом нижнем углу видимой области (на телефоне — у нижнего края).

   Почему плавающее и почему так работает в iframe Tilda:
   сайт открывается в iframe блока T123 на 4сезона.online. Плашка стоит в потоке внутри iframe,
   но `position: fixed` привязывает её к вьюпорту кадра — а вьюпорт кадра и есть видимая область
   окна пользователя. Поэтому плашка не добавляет странице ни пикселя высоты, не создаёт пустых
   областей под футером и не мешает прокрутке: T123 по-прежнему подстраивает iframe по высоте
   документа (yarmarka-height от navigation.js), а сама плашка высоту документа не меняет.
   Сообщать родителю новую высоту из-за плашки НЕ нужно — она в поток не входит.

   Показывается при каждом открытии страницы: localStorage, sessionStorage и cookie не используются.
   «ОК» только закрывает текущую плашку, на новой загрузке (и на каждой странице с документами)
   она появляется снова. */

(() => {
  'use strict';

  const TEXT = 'Сайт использует файлы cookie. Все документы, размещённые на сайте, носят ознакомительный характер';
  const BUTTON = 'ОК';
  const ID = 'cookie-notice';

  function close(notice) {
    notice.hidden = true;
    notice.remove();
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
    button.addEventListener('click', () => close(notice));

    inner.append(text, button);
    notice.append(inner);
    return notice;
  }

  function mount() {
    // Никаких дублей: если плашка уже есть, вторую не создаём.
    if (document.getElementById(ID)) return;
    document.body.append(build());
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', mount, { once: true });
  } else {
    mount();
  }
})();
