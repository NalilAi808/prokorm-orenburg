const menuToggle = document.querySelector('.menu-toggle');
const navigation = document.querySelector('#main-nav');
function closeMenu() {
  navigation.classList.remove('is-open');
  menuToggle.setAttribute('aria-expanded', 'false');
  menuToggle.setAttribute('aria-label', 'Открыть меню');
}
menuToggle.addEventListener('click', () => {
  const open = menuToggle.getAttribute('aria-expanded') !== 'true';
  navigation.classList.toggle('is-open', open);
  menuToggle.setAttribute('aria-expanded', String(open));
  menuToggle.setAttribute('aria-label', open ? 'Закрыть меню' : 'Открыть меню');
});
navigation.addEventListener('click', (event) => { if (event.target.closest('a')) closeMenu(); });
document.addEventListener('keydown', (event) => { if (event.key === 'Escape') closeMenu(); });

const search = document.querySelector('#catalog-search');
const clear = document.querySelector('#search-clear');
const filters = [...document.querySelectorAll('[data-filter]')];
const groups = [...document.querySelectorAll('[data-group]')];
const cards = [...document.querySelectorAll('[data-product]')];
const emptyState = document.querySelector('#empty-state');
const resultStatus = document.querySelector('#search-result');
const normalise = (text) => text.toLocaleLowerCase('ru').replace(/ё/g, 'е').replace(/[^\p{L}\p{N}%]+/gu, ' ').trim();
let activeCategory = 'all';
const scopeAnimal = document.querySelector('#catalog-groups')?.dataset.scopeAnimal || 'all';
let activeAnimal = scopeAnimal;
const animalButtons = [...document.querySelectorAll('[data-animal]')];
const animalContext = document.querySelector('#animal-context');
function animalMatches(card) {
  const purpose = card.dataset.animalPurpose?.split(' ') || [];
  const selection = card.dataset.animalSelection?.split(' ') || [];
  return { purpose: purpose.includes(activeAnimal), selection: selection.includes(activeAnimal) };
}
function updateAnimalURL() {
  if (!animalButtons.length) return;
  const url = new URL(location.href);
  if (activeAnimal === 'all') url.searchParams.delete('animal');
  else url.searchParams.set('animal', activeAnimal);
  history.replaceState(null, '', url.pathname + url.search + url.hash);
}
const defaultOpen = new Map(groups.map((g) => [g.dataset.group, g.open]));
function applyFilters() {
  if (!search) return;
  const terms = normalise(search.value).split(/\s+/).filter(Boolean);
  let total = 0;
  let purposeCount = 0;
  let selectionCount = 0;
  for (const group of groups) {
    const categoryMatches = activeCategory === 'all' || group.dataset.group === activeCategory;
    let matches = 0;
    for (const card of group.querySelectorAll('[data-product]')) {
      const text = normalise(card.dataset.search);
      const match = animalMatches(card);
      const visible = categoryMatches && terms.every((term) => text.includes(term)) && (activeAnimal === 'all' || match.purpose || match.selection);
      card.hidden = !visible;
      const note = card.querySelector('.animal-match-note');
      if (note) note.hidden = activeAnimal === 'all' || !match.selection || match.purpose;
      if (visible) { matches++; if (match.purpose) purposeCount++; else if (match.selection) selectionCount++; }
    }
    group.hidden = matches === 0;
    group.querySelector('.group-count').textContent = String(matches);
    if (terms.length || activeCategory !== 'all' || activeAnimal !== 'all') group.open = matches > 0;
    else group.open = defaultOpen.get(group.dataset.group);
    total += matches;
  }
  clear.hidden = !search.value;
  emptyState.hidden = total > 0;
  resultStatus.textContent = `Найдено товаров: ${total}.`;
  for (const filter of filters) {
    const active = filter.dataset.filter === activeCategory;
    filter.classList.toggle('is-active', active);
    filter.setAttribute('aria-pressed', String(active));
  }
  for (const button of animalButtons) {
    const active = button.dataset.animal === activeAnimal;
    button.classList.toggle('is-active', active);
    button.setAttribute('aria-pressed', String(active));
  }
  if (animalContext) {
    animalContext.hidden = activeAnimal === 'all';
    const selected = animalButtons.find((button) => button.dataset.animal === activeAnimal);
    document.querySelector('#animal-context-title').textContent = selected?.textContent || '';
    document.querySelector('#animal-context-note').textContent = selected?.dataset.note || '';
    document.querySelector('#animal-page-link')?.setAttribute('href', selected?.dataset.page || '/dlya-zhivotnyh/');
    document.querySelector('#animal-result').textContent = `С указанным назначением: ${purposeCount}. Для подбора: ${selectionCount}.`;
  }
}
animalButtons.forEach((button) => button.addEventListener('click', () => {
  activeAnimal = button.dataset.animal; activeCategory = 'all'; search.value = '';
  updateAnimalURL(); applyFilters();
}));
filters.forEach((filter) => filter.addEventListener('click', () => { activeCategory = filter.dataset.filter; applyFilters(); }));
search?.addEventListener('input', applyFilters);
clear?.addEventListener('click', () => { search.value = ''; applyFilters(); search.focus(); });
search?.addEventListener('keydown', (event) => { if (event.key === 'Escape') { search.value = ''; applyFilters(); } });
document.querySelector('#reset-search')?.addEventListener('click', () => { activeCategory = 'all'; activeAnimal = scopeAnimal; search.value = ''; updateAnimalURL(); applyFilters(); search.focus(); });

const productDialog = document.querySelector('#product-dialog');
const mapDialog = document.querySelector('#map-dialog');
const copyProduct = document.querySelector('#copy-product');
let selectedProduct = '';
function showDialog(dialog) { closeMenu(); dialog.showModal(); document.body.classList.add('modal-open'); }
document.querySelector('#catalog-groups')?.addEventListener('click', (event) => {
  const button = event.target.closest('[data-inquire]');
  if (!button) return;
  if (button.getAttribute('href')?.startsWith('tel:')) return;
  if (typeof productDialog.showModal !== 'function') return;
  event.preventDefault();
  const card = cards.find((item) => item.dataset.product === button.dataset.inquire);
  if (!card) return;
  const name = card.querySelector('h3').textContent;
  const details = [card.querySelector('.product-brand')?.textContent, card.querySelector('.product-size')?.textContent, card.querySelector('.product-label')?.textContent].filter(Boolean);
  selectedProduct = [name, ...details].join(' · ');
  document.querySelector('#dialog-title').textContent = name;
  document.querySelector('#dialog-description').textContent = details.join(' · ');
  copyProduct.querySelector('span').textContent = 'Скопировать название';
  document.querySelector('#copy-status').textContent = '';
  showDialog(productDialog);
});
copyProduct.addEventListener('click', async () => {
  try {
    await navigator.clipboard.writeText(selectedProduct);
    copyProduct.querySelector('span').textContent = 'Название скопировано';
    document.querySelector('#copy-status').textContent = 'Название товара скопировано.';
  } catch {
    const range = document.createRange();
    range.selectNodeContents(document.querySelector('#dialog-title'));
    const selection = window.getSelection();
    selection.removeAllRanges(); selection.addRange(range);
    copyProduct.querySelector('span').textContent = 'Скопируйте выделенное название';
    document.querySelector('#copy-status').textContent = 'Название выделено. Скопируйте его вручную.';
  }
});
document.querySelector('#open-map').addEventListener('click', () => showDialog(mapDialog));
for (const dialog of [productDialog, mapDialog]) {
  dialog.addEventListener('click', (event) => {
    if (event.target.closest('[data-close-dialog]')) dialog.close();
    else if (event.target === dialog) {
      const rect = dialog.getBoundingClientRect();
      if (event.clientX < rect.left || event.clientX > rect.right || event.clientY < rect.top || event.clientY > rect.bottom) dialog.close();
    }
  });
  dialog.addEventListener('close', () => {
    if (!productDialog.open && !mapDialog.open) document.body.classList.remove('modal-open');
  });
}
const requestedAnimal = new URLSearchParams(location.search).get('animal');
if (animalButtons.some((button) => button.dataset.animal === requestedAnimal)) activeAnimal = requestedAnimal;
applyFilters();
function revealLinkedProduct() {
  if (!location.hash.startsWith('#product-')) return;
  const card = document.getElementById(location.hash.slice(1));
  if (!card) return;
  if (search) { activeCategory = 'all'; activeAnimal = scopeAnimal; search.value = ''; updateAnimalURL(); applyFilters(); }
  const group = card.closest('details');
  if (group) group.open = true;
  const details = card.querySelector('.product-details');
  if (details) details.open = true;
  requestAnimationFrame(() => card.scrollIntoView({ block: 'center', behavior: 'instant' }));
}
window.addEventListener('hashchange', revealLinkedProduct);
revealLinkedProduct();
