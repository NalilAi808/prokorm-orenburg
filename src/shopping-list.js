(() => {
  'use strict';
  const settings = JSON.parse(document.querySelector('#store-settings')?.textContent || '{}');
  const listPath = settings.shoppingListPath || '/spisok-pokupok/';
  const catalogue = new Map(JSON.parse(document.querySelector('#shopping-products')?.textContent || '[]').map(p => [p.id, p]));
  const storageKey = 'prokorm-shopping-list-v1';
  const units = { pack: 'упак.', kg: 'кг', piece: 'шт.', ask: 'единицу уточнить' };
  const root = document.querySelector('#shopping-root');
  const track = (name, params) => window.ProKormAnalytics?.track(name, params);
  let canStore = true;
  let statusTimer;
  function number(value, unit) {
    const text = String(value).trim().replace(',', '.');
    if (!/^\d+(?:\.\d{1,3})?$/.test(text)) return null;
    const n = Number(text);
    return n > 0 && n <= 1000000 && (unit === 'kg' || Number.isInteger(n)) ? n : null;
  }
  function read(value) {
    try {
      const data = JSON.parse(value || 'null');
      if (data?.version !== 1 || !Array.isArray(data.items)) return [];
      const found = new Set();
      return data.items.filter(item => {
        if (!item || !catalogue.has(item.id) || found.has(item.id) || !Object.hasOwn(units, item.unit) || number(item.quantity, item.unit) === null) return false;
        found.add(item.id); return true;
      }).slice(0, catalogue.size).map(item => ({ id: item.id, quantity: String(number(item.quantity, item.unit)), unit: item.unit }));
    } catch { return []; }
  }
  let items;
  try { items = read(localStorage.getItem(storageKey)); } catch { items = []; canStore = false; }
  // If persistent storage is unavailable, keep a small internal handoff in the
  // URL fragment. Fragments are not sent to the server or to analytics goals.
  const handoff = new URLSearchParams(location.hash.slice(1)).get('list');
  if (root && handoff) {
    const imported = read(JSON.stringify({ version: 1, items: handoff.split(',').map(row => {
      const [id, unit, quantity] = row.split(':'); return { id, unit, quantity };
    }) }));
    if (imported.length) items = imported;
  }
  const valid = () => items.every(item => number(item.quantity, item.unit) !== null);
  function save() {
    if (!valid()) return;
    try { localStorage.setItem(storageKey, JSON.stringify({ version: 1, items })); } catch { canStore = false; }
  }
  function announce(message) {
    const status = document.querySelector('#shopping-status');
    if (status) {
      status.textContent = message;
      if (typeof window.setTimeout === 'function') {
        window.clearTimeout(statusTimer);
        statusTimer = window.setTimeout(() => { status.textContent = ''; }, 7000);
      }
    }
  }
  function title(product) { return [product.name, product.brand, product.size, product.label].filter(Boolean).join(' · '); }
  function text() {
    if (!items.length) return '';
    return 'Здравствуйте! Прошу рассчитать стоимость и подтвердить наличие:\n\n' + items.map((item, index) => {
      const qty = String(number(item.quantity, item.unit)).replace('.', ',');
      return `${index + 1}. ${title(catalogue.get(item.id))}\n   Количество: ${qty}${item.unit === 'ask' ? ' (единицу уточнить)' : ' ' + units[item.unit]}`;
    }).join('\n') + `\n\nСамовывоз: ${settings.address || 'Оренбург, ул. Берёзка, 22'}.\nПодскажите, пожалуйста, итоговую стоимость и доступность выбранных товаров.`;
  }
  function element(tag, content, attrs = {}) {
    const node = document.createElement(tag);
    if (content) node.textContent = content;
    for (const [key, value] of Object.entries(attrs)) node.setAttribute(key, value);
    return node;
  }
  function contactUrl(messenger, draft) {
    const raw = settings.sellerContacts?.[messenger];
    if (!raw) return null;
    try {
      const url = new URL(raw);
      if (url.protocol !== 'https:' || url.hostname !== (messenger === 'telegram' ? 't.me' : 'max.ru')) return null;
      if (messenger === 'telegram') {
        const filled = new URL(url);
        filled.searchParams.set('text', draft);
        // Compatibility cap for encoded links. Never shorten the shopping list.
        if (filled.href.length <= 7000 && [...draft].length <= 3500) return { href: filled.href, prefilled: true };
      }
      return { href: url.href, prefilled: false };
    } catch { return null; }
  }
  function update() {
    document.querySelector('.header-shopping')?.setAttribute('aria-label', `Список покупок, позиций: ${items.length}`);
    if (!canStore && valid()) {
      const fragment = items.length ? '#list=' + encodeURIComponent(items.map(item => `${item.id}:${item.unit}:${item.quantity}`).join(',')) : '';
      document.querySelectorAll('a').forEach(link => {
        if ((link.getAttribute('href') || '').startsWith(listPath)) link.setAttribute('href', listPath + fragment);
      });
      if (root) {
        const url = new URL(location.href); url.hash = fragment;
        try { history.replaceState(null, '', url.href); } catch { /* Copy remains available. */ }
      }
    }
    document.querySelectorAll('[data-list-count]').forEach(node => { node.textContent = String(items.length); });
    document.querySelectorAll('[data-shopping-add]').forEach(button => {
      const added = items.some(item => item.id === button.dataset.shoppingAdd);
      button.classList.toggle('is-added', added);
      button.textContent = added ? 'Добавить ещё' : 'В список покупок';
    });
    if (!root) return;
    const ok = valid();
    document.querySelector('#shopping-empty').hidden = items.length > 0;
    document.querySelector('#shopping-filled').hidden = items.length === 0;
    document.querySelector('#shopping-copy').disabled = !items.length || !ok;
    document.querySelector('#shopping-validation').hidden = ok;
    document.querySelector('#shopping-storage-note').hidden = canStore;
    const message = document.querySelector('#shopping-message');
    message.value = ok ? text() : '';
    const contacts = document.querySelector('#shopping-contacts');
    contacts.replaceChildren();
    let hasContact = false;
    let needsCopy = false;
    if (ok && items.length) for (const messenger of ['telegram', 'max']) {
      const contact = contactUrl(messenger, message.value);
      if (!contact) continue;
      hasContact = true;
      needsCopy ||= !contact.prefilled;
      const link = element('a', messenger === 'telegram' ? 'Открыть чат в Telegram' : 'Открыть чат в MAX', { href: contact.href, target: '_blank', rel: 'noopener noreferrer', class: 'button button-primary', 'data-list-contact': messenger });
      contacts.append(link);
    }
    document.querySelector('#shopping-contact-pending').hidden = hasContact || Boolean(settings.sellerContacts?.telegram || settings.sellerContacts?.max);
    document.querySelector('#shopping-contact-copy').hidden = !needsCopy;
  }
  function render() {
    if (!root) { update(); return; }
    const list = document.querySelector('#shopping-items');
    list.replaceChildren();
    for (const item of items) {
      const p = catalogue.get(item.id);
      const row = element('li', '', { class: 'shopping-item', 'data-list-item': item.id });
      const info = element('div', '', { class: 'shopping-item-info' });
      info.append(element('h2', p.name), element('p', [p.brand, p.size, p.label].filter(Boolean).join(' · ') || 'Фасовку уточним при расчёте'));
      const fields = element('div', '', { class: 'shopping-quantity' });
      const countLabel = element('label', 'Количество', { for: 'quantity-' + item.id });
      const count = element('input', '', { id: 'quantity-' + item.id, type: 'text', inputmode: 'decimal', value: item.quantity, maxlength: '12', 'data-list-quantity': item.id, 'aria-describedby': 'error-' + item.id });
      count.value = item.quantity;
      countLabel.append(count);
      const unitLabel = element('label', 'Единица', { for: 'unit-' + item.id });
      const select = element('select', '', { id: 'unit-' + item.id, 'data-list-unit': item.id });
      for (const [value, label] of Object.entries(units)) select.append(element('option', label, { value }));
      select.value = item.unit;
      unitLabel.append(select);
      fields.append(countLabel, unitLabel);
      const remove = element('button', 'Убрать', { type: 'button', class: 'text-button shopping-remove', 'data-list-remove': item.id, 'aria-label': 'Убрать из списка: ' + p.name });
      const error = element('p', 'Укажите положительное количество до 1 000 000. Дробное количество доступно для килограммов, до трёх знаков после запятой.', { id: 'error-' + item.id, class: 'shopping-item-error', hidden: '' });
      row.append(info, fields, remove, error); list.append(row);
    }
    update();
  }
  document.addEventListener('click', event => {
    const add = event.target.closest('[data-shopping-add]');
    if (add && catalogue.has(add.dataset.shoppingAdd)) {
      const id = add.dataset.shoppingAdd;
      const current = items.find(item => item.id === id);
      if (current) {
        const n = number(current.quantity, current.unit);
        if (n === null || n + 1 > 1000000) { announce('Проверьте количество в списке покупок.'); return; }
        current.quantity = String(Math.round((n + 1) * 1000) / 1000);
      } else {
        const product = catalogue.get(id);
        items.push({ id, quantity: '1', unit: product.defaultUnit || 'ask' });
      }
      save(); render(); announce('Добавлено в список покупок: ' + catalogue.get(id).name);
      track('list_add', { product_id: id, item_count: items.length });
    }
    const remove = event.target.closest('[data-list-remove]');
    if (remove) {
      const index = items.findIndex(item => item.id === remove.dataset.listRemove);
      if (index < 0) return;
      const id = items[index].id; items.splice(index, 1); save(); render();
      const next = root?.querySelector('[data-list-remove]') || document.querySelector('#shopping-catalog-link');
      next?.focus(); announce('Товар убран из списка.'); track('list_remove', { product_id: id, item_count: items.length });
    }
    const contact = event.target.closest('[data-list-contact]');
    if (contact) track('list_contact_click', { messenger: contact.dataset.listContact, item_count: items.length });
  });
  function change(event) {
    const input = event.target.closest('[data-list-quantity]');
    const select = event.target.closest('[data-list-unit]');
    if (!input && !select) return;
    const item = items.find(item => item.id === (input?.dataset.listQuantity || select?.dataset.listUnit));
    if (!item) return;
    if (input) item.quantity = input.value;
    else if (Object.hasOwn(units, select.value)) item.unit = select.value;
    const quantity = document.querySelector('#quantity-' + item.id);
    const invalid = number(item.quantity, item.unit) === null;
    quantity.setAttribute('aria-invalid', String(invalid));
    document.querySelector('#error-' + item.id).hidden = !invalid;
    save(); update();
  }
  root?.addEventListener('input', change);
  root?.addEventListener('change', change);
  document.querySelector('#shopping-clear')?.addEventListener('click', () => { items = []; save(); render(); announce('Список очищен.'); document.querySelector('#shopping-catalog-link')?.focus(); });
  document.querySelector('#shopping-copy')?.addEventListener('click', async () => {
    if (!items.length || !valid()) return;
    const draft = text();
    try {
      await navigator.clipboard.writeText(draft);
      announce('Список скопирован. Вставьте его в переписку с продавцом.');
      track('list_copy', { item_count: items.length });
    } catch {
      const message = document.querySelector('#shopping-message');
      document.querySelector('#shopping-text-details').open = true;
      message.focus(); message.select();
      announce('Автоматическое копирование недоступно. Текст выделен: скопируйте его вручную.');
    }
  });
  window.addEventListener('storage', event => {
    if (event.key !== storageKey && event.key !== null) return;
    items = read(event.newValue); render();
  });
  if (handoff && root) save();
  render();
  if (root) track('list_open', { item_count: items.length });
})();
