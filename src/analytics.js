(() => {
  'use strict';
  const config = JSON.parse(document.querySelector('#store-settings')?.textContent || '{}');
  const settings = config.analytics || {};
  const counterId = settings.counterId;
  const enabled = settings.enabled === true && config.published === true &&
    Number.isSafeInteger(counterId) && counterId > 0 && location.protocol === 'https:' &&
    location.hostname === settings.productionHost;
  const allowed = new Set(['phone_click', 'contacts_open', 'map_open', 'route_click', 'product_inquiry', 'product_open', 'animal_select', 'channel_click', 'list_open', 'list_add', 'list_remove', 'list_copy', 'list_contact_click']);
  const allowedKeys = new Set(['product_id', 'animal_id', 'placement', 'item_count', 'messenger']);
  const recent = [];
  function track(name, params = {}) {
    if (!allowed.has(name)) return;
    const safe = Object.fromEntries(Object.entries(params).filter(([key, value]) => allowedKeys.has(key) &&
      (typeof value === 'number' && Number.isFinite(value) || typeof value === 'string' && /^[a-z0-9_-]{1,60}$/i.test(value))));
    const event = { name, params: safe, page: location.pathname };
    recent.push(event);
    if (recent.length > 100) recent.shift();
    if (typeof CustomEvent === 'function') window.dispatchEvent(new CustomEvent('prokorm:analytics', { detail: event }));
    if (enabled && typeof window.ym === 'function') window.ym(counterId, 'reachGoal', name, safe);
  }
  window.ProKormAnalytics = { track, recent, enabled };
  if (enabled) {
    window.ym = window.ym || function () { (window.ym.a = window.ym.a || []).push(arguments); };
    window.ym.l = Date.now();
    const tag = document.createElement('script');
    tag.async = true;
    tag.src = 'https://mc.yandex.ru/metrika/tag.js';
    document.head.append(tag);
    window.ym(counterId, 'init', { clickmap: false, trackLinks: false, accurateTrackBounce: true, webvisor: false });
  }
  document.addEventListener('click', (event) => {
    const target = event.target;
    const inquiry = target.closest('[data-inquire]');
    if (inquiry) { track('product_inquiry', { product_id: inquiry.dataset.inquire }); return; }
    const animal = target.closest('[data-animal]');
    if (animal) track('animal_select', { animal_id: animal.dataset.animal });
    const heroAnimal = target.closest('[data-animal-select]');
    if (heroAnimal) track('animal_select', { animal_id: heroAnimal.dataset.animalSelect, placement: 'home_hero' });
    if (target.closest('#open-map')) track('map_open');
    const link = target.closest('a');
    if (!link) return;
    const href = link.getAttribute('href') || '';
    if (href.startsWith('tel:')) track('phone_click', { placement: link.closest('#product-dialog') ? 'product_dialog' : link.closest('#shopping-root') ? 'shopping_list' : 'page' });
    else if (href === config.mapUrl) track('route_click');
    else if (href === '#contacts') track('contacts_open');
    else if (link.dataset.channel) track('channel_click', { messenger: link.dataset.channel });
  });
  document.querySelectorAll('.product-details').forEach((details) => details.addEventListener('toggle', () => {
    if (details.open) track('product_open', { product_id: details.closest('[data-product]')?.dataset.product });
  }));
})();
