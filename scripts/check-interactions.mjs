// Runtime checks against the built HTML. This does not measure browser layout.
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import vm from 'node:vm';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const app = readFileSync(path.join(root, 'dist/app.js'), 'utf8');
const parser = String.raw`
from html.parser import HTMLParser
import json,sys
class Tree(HTMLParser):
 def __init__(self):
  super().__init__(); self.root={'tag':'document','attrs':{},'children':[]}; self.stack=[self.root]
 def handle_starttag(self,tag,attrs):
  node={'tag':tag,'attrs':dict(attrs),'children':[]}; self.stack[-1]['children'].append(node)
  if tag not in {'area','base','br','col','embed','hr','img','input','link','meta','param','source','track','wbr'}: self.stack.append(node)
 def handle_endtag(self,tag):
  for i in range(len(self.stack)-1,0,-1):
   if self.stack[i]['tag']==tag: self.stack=self.stack[:i]; return
 def handle_startendtag(self,tag,attrs): self.handle_starttag(tag,attrs); self.handle_endtag(tag)
 def handle_data(self,text): self.stack[-1]['children'].append(text)
tree=Tree(); tree.feed(open(sys.argv[1]).read()); print(json.dumps(tree.root))
`;

class Element {
  constructor(node, parent = null) {
    this.tag = node.tag; this.attrs = node.attrs; this.parent = parent;
    this.children = node.children.map((child) => typeof child === 'string' ? child : new Element(child, this));
    this.events = new Map(); this.value = this.attrs.value || '';
    if (this.tag === 'select') {
      const options = this.children.filter((child) => typeof child !== 'string' && child.tag === 'option');
      this.value = (options.find((option) => 'selected' in option.attrs) || options[0])?.attrs.value || '';
    }
    this.dataset = Object.fromEntries(Object.entries(this.attrs).filter(([key]) => key.startsWith('data-')).map(([key, value]) => [key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase()), value]));
    this.classList = {
      contains: (name) => (this.attrs.class || '').split(/\s+/).includes(name),
      toggle: (name, force) => {
        const set = new Set((this.attrs.class || '').split(/\s+/).filter(Boolean));
        const on = force ?? !set.has(name); if (on) set.add(name); else set.delete(name);
        this.attrs.class = [...set].join(' '); return on;
      },
      add: (name) => this.classList.toggle(name, true),
      remove: (name) => this.classList.toggle(name, false)
    };
  }
  get textContent() { return this.children.map((child) => typeof child === 'string' ? child : child.textContent).join(''); }
  set textContent(text) { this.children = [String(text)]; }
  get className() { return this.attrs.class || ''; }
  set className(value) { this.attrs.class = value; }
  get disabled() { return 'disabled' in this.attrs; }
  set disabled(value) { if (value) this.attrs.disabled = ''; else delete this.attrs.disabled; }
  append(...children) { for (const child of children) { if (typeof child !== 'string') child.parent = this; this.children.push(child); } }
  replaceChildren(...children) { this.children = []; this.append(...children); }
  createElement(tag) { return new Element({ tag, attrs: {}, children: [] }); }
  get hidden() { return 'hidden' in this.attrs; }
  set hidden(value) { if (value) this.attrs.hidden = ''; else delete this.attrs.hidden; }
  get open() { return 'open' in this.attrs; }
  set open(value) { if (value) this.attrs.open = ''; else delete this.attrs.open; }
  getAttribute(key) { return this.attrs[key] ?? null; }
  setAttribute(key, value) {
    this.attrs[key] = String(value);
    if (key.startsWith('data-')) this.dataset[key.slice(5).replace(/-([a-z])/g, (_, letter) => letter.toUpperCase())] = String(value);
  }
  matches(selector) {
    if (selector.startsWith('#')) return this.attrs.id === selector.slice(1);
    if (selector.startsWith('.')) return this.classList.contains(selector.slice(1));
    if (/^\[[\w-]+\]$/.test(selector)) return selector.slice(1, -1) in this.attrs;
    return this.tag === selector;
  }
  querySelectorAll(selector) {
    return this.children.flatMap((child) => typeof child === 'string' ? [] : [...(child.matches(selector) ? [child] : []), ...child.querySelectorAll(selector)]);
  }
  querySelector(selector) { return this.querySelectorAll(selector)[0] || null; }
  getElementById(id) { return this.querySelector('#' + id); }
  closest(selector) { return this.matches(selector) ? this : this.parent?.closest(selector) || null; }
  addEventListener(type, fn) { if (!this.events.has(type)) this.events.set(type, []); this.events.get(type).push(fn); }
  async fire(type, properties = {}) {
    const event = { target: this, preventDefault() {}, ...properties };
    for (let node = this; node; node = ['click', 'input', 'change', 'submit'].includes(type) ? node.parent : null) {
      for (const fn of node.events.get(type) || []) await fn(event);
    }
  }
  showModal() { this.open = true; }
  close() { this.open = false; return this.fire('close'); }
  focus() { this.focused = true; }
  select() { this.selected = true; }
  dispatchEvent(event) { return this.fire(event.type, event); }
  scrollIntoView() { this.scrolledIntoView = true; }
}

function load(route = '/', options = {}) {
  const url = new URL(route, options.baseUrl || 'http://127.0.0.1:4317');
  const parsed = spawnSync('python3', ['-c', parser, path.join(root, 'dist', url.pathname, 'index.html')], { encoding: 'utf8', maxBuffer: 5_000_000 });
  assert.equal(parsed.status, 0, parsed.stderr);
  const document = new Element(JSON.parse(parsed.stdout));
  document.body = document.querySelector('body');
  document.head = document.querySelector('head');
  if (options.settings) document.querySelector('#store-settings').textContent = JSON.stringify({ ...JSON.parse(document.querySelector('#store-settings').textContent), ...options.settings });
  const window = new Element({ tag: 'window', attrs: {}, children: [] });
  const metrikaCalls = [];
  window.ym = (...args) => { metrikaCalls.push(args); };
  const storage = options.storage || new Map();
  const localStorage = {
    getItem(key) { if (options.storageFails) throw new Error('Storage blocked'); return storage.get(key) || null; },
    setItem(key, value) { if (options.storageFails) throw new Error('Storage blocked'); storage.set(key, value); }
  };
  let copied = '';
  const context = vm.createContext({ document, window, localStorage, location: url, URL, URLSearchParams, CustomEvent: class { constructor(type, fields) { this.type = type; Object.assign(this, fields); } }, navigator: { clipboard: { writeText: async (text) => { if (options.clipboardFails) throw new Error('Clipboard blocked'); copied = text; } } }, history: { replaceState(_state, _unused, next) { url.href = new URL(next, url).href; } }, requestAnimationFrame: (fn) => fn() });
  vm.runInContext(readFileSync(path.join(root, 'dist/analytics.js'), 'utf8'), context, { filename: 'analytics.js' });
  vm.runInContext(app, context, { filename: 'app.js' });
  vm.runInContext(readFileSync(path.join(root, 'dist/shopping-list.js'), 'utf8'), context, { filename: 'shopping-list.js' });
  if (document.querySelector('#feed-calculator')) {
    vm.runInContext(readFileSync(path.join(root, 'dist/feed-math.js'), 'utf8'), context, { filename: 'feed-math.js' });
    vm.runInContext(readFileSync(path.join(root, 'dist/calculator.js'), 'utf8'), context, { filename: 'calculator.js' });
  }
  const one = (selector) => { const node = document.querySelector(selector); assert.ok(node, selector); return node; };
  return {
    document, window, url, one, copied: () => copied, storage, metrikaCalls,
    visible: () => document.querySelectorAll('[data-product]').filter((p) => !p.hidden).map((p) => p.dataset.product),
    animal: (name) => document.querySelectorAll('[data-animal]').find((p) => p.dataset.animal === name).fire('click'),
    category: (name) => document.querySelectorAll('[data-filter]').find((p) => p.dataset.filter === name).fire('click'),
    search: async (text) => { one('#catalog-search').value = text; await one('#catalog-search').fire('input'); }
  };
}

const home = load();
assert.equal(home.visible().length, 51);
await home.animal('rabbits');
assert.deepEqual(home.visible(), ['feed-05', 'feed-12']);
assert.equal(home.url.searchParams.get('animal'), 'rabbits');
assert.equal(home.one('#animal-context').hidden, false);
await home.animal('sheep');
assert.deepEqual(new Set(home.visible()), new Set(['grain-01', 'grain-02', 'grain-03', 'grain-04', 'component-01', 'salt-01', 'salt-03']));
assert.match(home.one('#animal-result').textContent, /С указанным назначением: 0/);
assert.equal(home.one('#product-salt-03').querySelector('.animal-match-note').hidden, false);
await home.animal('pigs');
await home.search('МЕГАМИКС старт');
assert.deepEqual(home.visible(), ['supp-01']);
assert.equal(home.one('#product-supp-01').querySelector('.animal-match-note').hidden, true);
await home.category('grain');
assert.equal(home.visible().length, 0);
assert.equal(home.one('#empty-state').hidden, false);
await home.one('#reset-search').fire('click');
assert.equal(home.visible().length, 51);
assert.equal(home.url.search, '');
assert.equal(home.one('#animal-context').hidden, true);
await home.search('12% со льном');
assert.deepEqual(home.visible(), ['component-02']);
await home.one('#search-clear').fire('click');
assert.equal(home.visible().length, 51);

await home.one('.menu-toggle').fire('click');
assert.equal(home.one('.menu-toggle').getAttribute('aria-expanded'), 'true');
await home.document.fire('keydown', { key: 'Escape' });
assert.equal(home.one('.menu-toggle').getAttribute('aria-expanded'), 'false');
await home.one('#product-supp-01').querySelector('[data-inquire]').fire('click');
assert.equal(home.one('#product-dialog').open, true);
await home.one('#copy-product').fire('click');
assert.match(home.copied(), /Мегамикс/);
assert.match(home.copied(), /20%/);
await home.one('#product-dialog').close();
assert.equal(home.document.body.classList.contains('modal-open'), false);
await home.one('#open-map').fire('click');
assert.equal(home.one('#map-dialog').open, true);
await home.one('#map-dialog').close();

const bookmarked = load('/?animal=ducks');
assert.deepEqual(new Set(bookmarked.visible()), new Set(['feed-08', 'feed-09', 'grain-01', 'grain-02', 'grain-03', 'grain-04']));
assert.equal(load('/?animal=unknown').visible().length, 51);
assert.deepEqual(load('/?animal=broilers').visible(), ['feed-06', 'feed-07']);
const linked = load('/?animal=cattle#product-component-04');
assert.equal(linked.url.search, '');
assert.equal(linked.one('#product-component-04').querySelector('.product-details').open, true);
assert.equal(linked.one('#product-component-04').closest('details').open, true);
assert.equal(linked.one('#product-component-04').scrolledIntoView, true);

const files = readdirSync(path.join(root, 'dist'), { recursive: true }).filter((file) => file.endsWith('index.html'));
for (const file of files) load('/' + file.replace(/index\.html$/, ''));
const calc = load('/kalkulyator/');
const set = (id, value) => { calc.one('#' + id).value = value; };
const submit = () => calc.one('#feed-calculator').fire('submit');
const method = (name) => calc.document.querySelectorAll('[data-feed-method]').find((b) => b.dataset.feedMethod === name);
const selectAnimal = (name) => calc.document.querySelectorAll('[data-calc-animal]').find((b) => b.dataset.calcAnimal === name).fire('click');
assert.equal(calc.one('#calc-age-field').hidden, false, 'Age-based planning is the default');
assert.equal(calc.one('#calc-rate-field').hidden, true);
await submit();
assert.equal(calc.one('#calc-error').hidden, false, 'Age is required');
await method('manual').fire('click');
assert.equal(calc.one('#calc-age-field').hidden, true);
assert.equal(calc.one('#calc-rate-field').hidden, false);
set('calc-heads', '20'); set('calc-days', '7'); set('calc-rate', '120'); set('calc-bag', '25');
await submit();
assert.equal(calc.one('#calc-total').textContent, '16,8');
assert.equal(calc.one('#calc-daily').textContent, '2,4 кг');
assert.equal(calc.one('#calc-bags').textContent, '1 × 25 кг');
assert.equal(calc.one('#calc-leftover').textContent, '8,2 кг');
set('calc-rate', '120,5');
await calc.one('#calc-rate').fire('input');
assert.equal(calc.one('#calc-result').hidden, true, 'Hide outdated results');
await submit();
assert.equal(calc.one('#calc-total').textContent, '16,87');
set('calc-heads', '100'); set('calc-days', '2'); set('calc-rate', '125');
await submit();
assert.equal(calc.one('#calc-total').textContent, '25');
assert.equal(calc.one('#calc-bags').textContent, '1 × 25 кг');
assert.equal(calc.one('#calc-leftover').textContent, '0 кг');
set('calc-bag', ''); await submit();
assert.equal(calc.one('#calc-bags-row').hidden, true);
assert.equal(calc.one('#calc-result').hidden, false);
for (const [id, bad, good] of [['calc-heads', '1,5', '100'], ['calc-days', '0', '2'], ['calc-rate', '-10', '125'], ['calc-rate', '1e3', '125'], ['calc-bag', '0', '25']]) {
  set(id, bad); await submit();
  assert.equal(calc.one('#calc-error').hidden, false, `Reject ${id}=${bad}`);
  assert.equal(calc.one('#calc-result').hidden, true);
  assert.equal(calc.one('#' + id).getAttribute('aria-invalid'), 'true');
  set(id, good);
}
await calc.one('#calc-reset').fire('click');
assert.equal(calc.one('#calc-rate').value, '');
assert.equal(calc.one('#calc-error').hidden, true);

// Exact-age planning crosses a feed boundary. Bags belong to each feed.
await selectAnimal('broilers');
assert.equal(calc.one('#calc-age').value, '');
set('calc-heads', '10'); set('calc-age', '14'); set('calc-days', '2'); set('calc-bag', '25');
await submit();
assert.equal(calc.one('#calc-total').textContent, '1,5'); // 10 × (73 + 77) g
assert.equal(calc.one('#calc-bags').textContent, '2 × 25 кг');
assert.equal(calc.one('#calc-leftover').textContent, '48,5 кг');
assert.equal(calc.one('#calc-breakdown').hidden, false);
assert.equal(calc.one('#calc-products').children.length, 2);
assert.equal(calc.one('#calc-day-rows').children.length, 2);
assert.match(calc.one('#calc-summary').textContent, /14–15 дней включительно/);
set('calc-age', '15'); set('calc-days', '1'); await calc.one('#calc-age').fire('input');
assert.equal(calc.one('#calc-breakdown').hidden, true);
await submit();
assert.equal(calc.one('#calc-total').textContent, '0,77', 'Exclude earlier days in the same phase');
assert.equal(calc.one('#calc-products').children.length, 1, 'Replace old phase breakdown');
for (const [age, days, invalidField] of [['42', '2', 'calc-days'], ['43', '1', 'calc-age'], ['0', '1', 'calc-age'], ['1,5', '1', 'calc-age'], ['1', '1,5', 'calc-days']]) {
  set('calc-age', age); set('calc-days', days); await submit();
  assert.equal(calc.one('#calc-error').hidden, false);
  assert.equal(calc.one('#' + invalidField).getAttribute('aria-invalid'), 'true');
  assert.equal(calc.one('#calc-result').hidden, true);
  assert.equal(calc.one('#calc-breakdown').hidden, true);
}
set('calc-age', '42'); set('calc-days', '1'); set('calc-bag', ''); await submit();
assert.equal(calc.one('#calc-total').textContent, '2,18', 'Include the final supported day');
assert.equal(calc.one('#calc-bags-row').hidden, true);

// Both production directions keep their own age bounds.
await selectAnimal('quails');
assert.equal(calc.one('#calc-variant-field-quails').hidden, false);
set('calc-age', '42'); set('calc-days', '2'); await submit();
assert.equal(calc.one('#calc-result').hidden, false, 'Egg program continues after day 42');
set('calc-variant-quails', 'meat'); await calc.one('#calc-variant-quails').fire('change');
assert.equal(calc.one('#calc-age').value, '', 'Clear age when production direction changes');
assert.equal(calc.one('#calc-result').hidden, true);
set('calc-age', '42'); set('calc-days', '2'); await submit();
assert.equal(calc.one('#calc-error').hidden, false, 'Meat program ends on day 42');
set('calc-days', '1'); await submit();
assert.equal(calc.one('#calc-total').textContent, '0,36');

await selectAnimal('turkeys');
set('calc-age', '154'); set('calc-days', '1'); await submit();
assert.equal(calc.one('#calc-total').textContent, '8,03');
set('calc-variant-turkeys', 'female'); await calc.one('#calc-variant-turkeys').fire('change');
set('calc-age', '154'); await submit();
assert.equal(calc.one('#calc-error').hidden, false, 'Female program has its own endpoint');
set('calc-age', '140'); await submit();
assert.equal(calc.one('#calc-total').textContent, '4,04');

// No duck norms for geese; no inferred norms for ruminants.
for (const animal of ['geese', 'cattle', 'goats', 'sheep']) {
  await selectAnimal(animal);
  assert.equal(method('program').disabled, true, animal);
  assert.equal(calc.one('#calc-rate').value, '');
  assert.equal(calc.one('#calc-result').hidden, true);
  await method('program').fire('click');
  assert.equal(method('manual').getAttribute('aria-pressed'), 'true');
  assert.equal(calc.one('#calc-age-field').hidden, true);
}
await selectAnimal('cattle');
assert.equal(calc.one('#calc-unit').value, 'kg');
set('calc-heads', '3'); set('calc-days', '7'); set('calc-rate', '3,5'); set('calc-bag', '25');
await submit();
assert.equal(calc.one('#calc-total').textContent, '73,5');
assert.equal(calc.one('#calc-bags').textContent, '3 × 25 кг');
assert.equal(calc.one('#calc-leftover').textContent, '1,5 кг');
set('calc-variant-cattle', 'calves'); await calc.one('#calc-variant-cattle').fire('change');
assert.equal(calc.one('#calc-rate').value, '', 'Do not inherit a cow rate for calves');
assert.equal(method('program').disabled, true);

// Swapping units invalidates the result; manual and automatic modes remain independent.
set('calc-heads', '10'); set('calc-days', '7'); set('calc-unit', 'g'); set('calc-rate', '120');
await submit(); assert.equal(calc.one('#calc-total').textContent, '8,4');
set('calc-unit', 'kg'); await calc.one('#calc-unit').fire('change');
assert.equal(calc.one('#calc-result').hidden, true);
set('calc-rate', '0,12'); await submit(); assert.equal(calc.one('#calc-total').textContent, '8,4');
await selectAnimal('ducks');
assert.equal(method('program').disabled, false);
assert.equal(method('program').getAttribute('aria-pressed'), 'true');
assert.equal(calc.one('#calc-variant-field-cattle').hidden, true);
assert.equal(calc.one('#calc-variant-cattle').disabled, true);
assert.equal(calc.one('#calc-rate').value, '');
await method('manual').fire('click'); set('calc-rate', '120'); await submit();
assert.equal(calc.one('#calc-result').hidden, false);
await method('program').fire('click');
assert.equal(calc.one('#calc-result').hidden, true);
await submit(); assert.equal(calc.one('#calc-error').hidden, false, 'A manual rate cannot replace age');

await selectAnimal('pigs'); set('calc-age', '8'); set('calc-days', '1'); await submit();
assert.equal(calc.one('#calc-error').hidden, false, 'Exclude unsupported early piglet ages');
const mixTab = calc.document.querySelectorAll('[data-calculator-mode]').find((b) => b.dataset.calculatorMode === 'mix');
await mixTab.fire('click');
assert.equal(calc.one('#supply-panel').hidden, true);
assert.equal(calc.one('#mix-panel').hidden, false);
assert.equal(mixTab.getAttribute('aria-pressed'), 'true');
await calc.one('#mix-calculator').fire('submit');
assert.equal(calc.one('#mix-error').hidden, false, 'Require a recipe');
for (const [recipe, mass, wheat, barley, bvmk] of [
  ['53431', '25', '12,5 кг', '7,5 кг', '5 кг'],
  ['53432', '60', '27 кг', '24 кг', '9 кг'],
  ['53433', '125', '43,75 кг', '68,75 кг', '12,5 кг']
]) {
  set('mix-recipe', recipe); set('mix-mass', mass); await calc.one('#mix-calculator').fire('submit');
  assert.equal(calc.one('#mix-result').hidden, false);
  assert.equal(calc.one('#mix-wheat').textContent, wheat);
  assert.equal(calc.one('#mix-barley').textContent, barley);
  assert.equal(calc.one('#mix-bvmk').textContent, bvmk);
  assert.equal(calc.one('#mix-total').textContent, mass + ' кг');
}
set('mix-mass', '0'); await calc.one('#mix-calculator').fire('submit');
assert.equal(calc.one('#mix-error').hidden, false);
assert.equal(calc.one('#mix-result').hidden, true);

const multi = load('/kalkulyator/?manufacturer=glazovskiy&animal=broilers');
const put = (id, value) => { multi.one('#' + id).value = value; };
const calculate = () => multi.one('#feed-calculator').fire('submit');
const choose = (attribute, value) => multi.document.querySelectorAll('[' + attribute + ']').find((b) => b.getAttribute(attribute) === value).fire('click');
assert.equal(multi.one('#calc-program').value, 'glazovskiy-broilers-industrial-1-40', 'Manufacturer deep link');
assert.match(multi.one('#calc-scope').textContent, /171 г/);
put('calc-heads', '30'); put('calc-age', '1'); put('calc-days', '40'); put('calc-bag', '25'); await calculate();
assert.equal(multi.one('#calc-total').textContent, '128,4');
assert.equal(multi.one('#calc-bags').textContent, '8 × 25 кг');
assert.equal(multi.one('#calc-leftover').textContent, '71,6 кг');
assert.equal(multi.one('#calc-products').children.length, 5);
await choose('data-calc-animal', 'hens');
assert.equal(multi.one('#calc-age').value, '');
assert.equal(multi.one('#calc-days').value, '1', 'Change days to one whole week explicitly');
assert.match(multi.one('#calc-days-label').textContent, /недель/);
put('calc-program', 'glazovskiy-hens-start-layer-5-15'); await multi.one('#calc-program').fire('change');
put('calc-heads', '50'); put('calc-age', '5'); put('calc-days', '5'); await calculate();
assert.equal(multi.one('#calc-total').textContent, '80,5');
assert.match(multi.one('#calc-summary').textContent, /35 дн/);
assert.equal(multi.one('#calc-day-rows').children.length, 5, 'Weekly rows remain weekly');
assert.match(multi.one('#calc-source').getAttribute('href'), /kombi-korm.ru/);
await choose('data-feed-maker', 'mega');
assert.equal(multi.one('#calc-program').value, 'hen');
assert.equal(multi.one('#calc-days').value, '7');
assert.equal(multi.one('#calc-result').hidden, true);
assert.equal(multi.one('#calc-breakdown').hidden, true);
assert.match(multi.one('#calc-source').getAttribute('href'), /megakorm.ru/);
await choose('data-feed-maker', 'ramenskiy');
assert.equal(multi.one('#calc-program').value, '', 'Never reuse another manufacturer program');
assert.equal(multi.one('#calc-rate-field').hidden, false, 'Unsupported species uses own consumption');
await choose('data-calc-animal', 'quails');
assert.equal(multi.one('#calc-variant-quails').value, 'mixed');
assert.equal(multi.one('#calc-days').value, '1');
put('calc-heads', '20'); put('calc-age', '4'); put('calc-days', '2'); put('calc-bag', '25'); await calculate();
assert.equal(multi.one('#calc-error').hidden, true);
assert.equal(multi.one('#calc-total').textContent, '3,5–6,58');
assert.equal(multi.one('#calc-bags').textContent, '2 × 25 кг');
assert.equal(multi.one('#calc-leftover').textContent, '43,42–46,5 кг');
assert.match(multi.one('#calc-bags-label').textContent, /верхнюю/);
assert.match(multi.one('#calc-source').getAttribute('href'), /shema_kormleniya_perepel_2026.pdf/);
await choose('data-calc-animal', 'turkeys');
assert.equal(multi.one('#calc-variant-turkeys').value, 'young');
put('calc-age', '8'); put('calc-days', '2'); await calculate();
assert.equal(multi.one('#calc-total').textContent, '35,98–37,24');
assert.equal(multi.one('#calc-bags').textContent, '3 × 25 кг');
put('calc-variant-turkeys', 'layers'); await multi.one('#calc-variant-turkeys').fire('change');
assert.equal(multi.one('#calc-age-field').hidden, true, 'Do not invent an age for adult laying turkeys');
assert.equal(multi.one('#calc-age').disabled, true);
assert.equal(multi.one('#calc-days').value, '7');
put('calc-heads', '10'); put('calc-days', '30'); await calculate();
assert.equal(multi.one('#calc-total').textContent, '81–90');
assert.equal(multi.one('#calc-leftover').textContent, '10–19 кг');
assert.equal(multi.one('#calc-day-rows').children.length, 30);
await multi.one('#calc-reset').fire('click');
assert.equal(multi.one('#calc-heads').focused, true, 'Reset focuses a visible field for an ageless program');
await choose('data-calc-animal', 'rabbits');
put('calc-age', '90'); put('calc-days', '2'); await calculate();
assert.equal(multi.one('#calc-error').hidden, false);
put('calc-program', 'ramenskiy_rabbit_to120'); await multi.one('#calc-program').fire('change');
put('calc-age', '90'); put('calc-days', '31'); await calculate();
assert.equal(multi.one('#calc-total').textContent, '31–46,5');
assert.equal(multi.one('#calc-products').children.length, 1, 'Do not add both alternative rabbit plans');
put('calc-days', '32'); await multi.one('#calc-days').fire('input'); await calculate();
assert.equal(multi.one('#calc-error').hidden, false);
assert.equal(multi.one('#calc-result').hidden, true);
assert.equal(load('/kalkulyator/?manufacturer=ramenskiy').one('#calc-variant-turkeys').value, 'young');
assert.equal(load('/kalkulyator/?manufacturer=invalid').one('#calc-program').value, 'hen');
// New purchase flow: preserved across real page changes, without invented prices.
const shared = new Map();
const listKey = 'prokorm-shopping-list-v1';
const cataloguePage = load('/', { storage: shared });
await cataloguePage.one('#product-feed-02').querySelector('[data-shopping-add]').fire('click');
await cataloguePage.one('#product-feed-02').querySelector('[data-shopping-add]').fire('click');
await cataloguePage.one('#product-grain-01').querySelector('[data-shopping-add]').fire('click');
assert.equal(cataloguePage.one('[data-list-count]').textContent, '2', 'Count distinct list positions');
assert.equal(cataloguePage.one('#product-feed-02').querySelector('[data-shopping-add]').textContent, 'Добавить ещё');
const order = load('/spisok-pokupok/', { storage: shared });
assert.equal(order.one('#shopping-empty').hidden, true);
assert.equal(order.one('#quantity-feed-02').value, '2');
assert.equal(order.one('#unit-feed-02').value, 'pack');
assert.equal(order.one('#unit-grain-01').value, 'ask', 'Unknown package does not become a known bag');
order.one('#unit-grain-01').value = 'kg'; await order.one('#unit-grain-01').fire('change');
order.one('#quantity-grain-01').value = '12,5'; await order.one('#quantity-grain-01').fire('input');
await order.one('#shopping-copy').fire('click');
assert.match(order.copied(), /Мегакорм · 25 кг/);
assert.match(order.copied(), /Количество: 2 упак\./);
assert.match(order.copied(), /Количество: 12,5 кг/);
assert.ok(order.copied().includes('Пшеница'));
assert.equal(order.one('#shopping-contacts').children.length, 0, 'Do not send shopping requests to the news channel');
assert.equal(order.one('#shopping-contact-pending').hidden, false);
assert.equal(order.window.ProKormAnalytics.recent.filter(e => e.name === 'list_copy').length, 1);
order.one('#quantity-feed-02').value = '1,5'; await order.one('#quantity-feed-02').fire('input');
assert.equal(order.one('#shopping-copy').disabled, true, 'Whole packages must be whole numbers');
assert.equal(order.one('#quantity-feed-02').getAttribute('aria-invalid'), 'true');
const previousCopy = order.copied(); await order.one('#shopping-copy').fire('click'); assert.equal(order.copied(), previousCopy);
order.one('#quantity-feed-02').value = '-1'; await order.one('#quantity-feed-02').fire('input');
assert.equal(order.one('#shopping-validation').hidden, false);
order.one('#quantity-feed-02').value = '4'; await order.one('#quantity-feed-02').fire('input');
assert.equal(order.one('#shopping-copy').disabled, false);
const restored = load('/spisok-pokupok/', { storage: shared });
assert.equal(restored.one('#quantity-feed-02').value, '4');
assert.equal(restored.one('#quantity-grain-01').value, '12.5');
await restored.one('[data-list-remove]').fire('click');
assert.equal(restored.one('[data-list-count]').textContent, '1');
await restored.one('#shopping-clear').fire('click');
assert.equal(load('/spisok-pokupok/', { storage: shared }).one('#shopping-filled').hidden, true);

const corrupt = new Map([[listKey, '{invalid']]);
assert.equal(load('/spisok-pokupok/', { storage: corrupt }).one('#shopping-empty').hidden, false);
const unsafe = new Map([[listKey, JSON.stringify({ version: 1, items: [
  { id: 'feed-02', quantity: 2, unit: 'pack' }, { id: 'feed-02', quantity: 5, unit: 'pack' },
  { id: '<script>', quantity: 1, unit: 'pack' }, { id: 'grain-01', quantity: -3, unit: 'kg' },
  { id: 'grain-02', quantity: 1, unit: '__proto__' }
] })]]);
const sanitised = load('/spisok-pokupok/', { storage: unsafe });
assert.equal(sanitised.one('[data-list-count]').textContent, '1');
const manualCopy = load('/spisok-pokupok/', { storage: unsafe, clipboardFails: true });
await manualCopy.one('#shopping-copy').fire('click');
assert.equal(manualCopy.one('#shopping-text-details').open, true);
assert.equal(manualCopy.one('#shopping-message').selected, true);
assert.equal(manualCopy.window.ProKormAnalytics.recent.some(e => e.name === 'list_copy'), false, 'A failed copy is not a successful goal');
const noStorage = load('/', { storageFails: true });
await noStorage.one('#product-feed-02').querySelector('[data-shopping-add]').fire('click');
assert.equal(noStorage.one('[data-list-count]').textContent, '1', 'Adding works when browser persistence is blocked');
const handoffUrl = noStorage.one('.header-shopping').getAttribute('href');
assert.ok(handoffUrl.includes('#list='));
const handoffPage = load(handoffUrl, { storageFails: true });
assert.equal(handoffPage.one('#shopping-empty').hidden, true, 'Blocked storage still permits navigation to the list');
await handoffPage.one('#shopping-copy').fire('click');
assert.match(handoffPage.copied(), /Мегакорм · 25 кг/);
assert.equal(handoffPage.one('#shopping-storage-note').hidden, false);

// A GitHub Pages project prefix must survive navigation when storage is blocked.
const pagesSettings = { shoppingListPath: '/review-site/spisok-pokupok/' };
const pagesHome = load('/', { storageFails: true, settings: pagesSettings });
pagesHome.one('.header-shopping').setAttribute('href', pagesSettings.shoppingListPath);
await pagesHome.one('#product-feed-02').querySelector('[data-shopping-add]').fire('click');
const pagesHandoff = pagesHome.one('.header-shopping').getAttribute('href');
assert.ok(pagesHandoff.startsWith('/review-site/spisok-pokupok/#list='), 'Keep the repository prefix in the shopping handoff');
const pagesList = load('/spisok-pokupok/' + new URL(pagesHandoff, 'https://example.github.io').hash, { storageFails: true, settings: pagesSettings });
await pagesList.one('#shopping-copy').fire('click');
assert.match(pagesList.copied(), /Мегакорм · 25 кг/);

// Fixture-only future contacts: prefill a seller, never the supplied news channel.
const contactFixture = { sellerContacts: { telegram: 'https://t.me/test_seller_fixture', max: 'https://max.ru/test_seller_fixture' } };
const contactList = load('/spisok-pokupok/', { storage: unsafe, settings: contactFixture });
const contactLinks = contactList.document.querySelectorAll('[data-list-contact]');
assert.equal(contactLinks.length, 2);
const telegramLink = contactLinks.find(link => link.dataset.listContact === 'telegram');
assert.match(new URL(telegramLink.getAttribute('href')).searchParams.get('text'), /Мегакорм · 25 кг/);
assert.equal(contactList.one('#shopping-contact-copy').hidden, false, 'MAX uses copy then open without an undocumented text parameter');
await telegramLink.fire('click');
assert.equal(contactList.window.ProKormAnalytics.recent.some(e => e.name === 'list_contact_click'), true);
const allProductIds = JSON.parse(cataloguePage.one('#shopping-products').textContent).map(p => p.id);
const longList = load('/spisok-pokupok/', { settings: contactFixture, storage: new Map([[listKey, JSON.stringify({ version: 1, items: allProductIds.map(id => ({ id, quantity: 100, unit: 'ask' })) })]]) });
const longLink = longList.document.querySelectorAll('[data-list-contact]').find(link => link.dataset.listContact === 'telegram');
assert.equal(new URL(longLink.getAttribute('href')).searchParams.has('text'), false, 'Do not truncate a long list into a URL');
await longList.one('#shopping-copy').fire('click');
assert.match(longList.copied(), /51\./, 'The full list remains available for copying');

// Every animal landing page has working category/search filters within its scope.
const animalPages = JSON.parse(readFileSync(path.join(root, 'content/animal-pages.json'), 'utf8'));
const catalogData = JSON.parse(readFileSync(path.join(root, 'content/catalog.json'), 'utf8')).flatMap(g => g.products);
for (const page of animalPages) {
  const scoped = load('/dlya-zhivotnyh/' + page.slug + '/');
  const expected = catalogData.filter(p => p.animalPurpose.includes(page.animalId) || p.animalSelection.includes(page.animalId)).map(p => p.id);
  assert.deepEqual(scoped.visible(), expected);
  await scoped.search('__нет_такого_товара__');
  assert.equal(scoped.visible().length, 0);
  await scoped.one('#reset-search').fire('click');
  assert.deepEqual(scoped.visible(), expected, 'Reset preserves the animal scope');
  for (const card of scoped.document.querySelectorAll('[data-product]')) {
    const p = catalogData.find(p => p.id === card.dataset.product);
    assert.equal(card.querySelector('.animal-match-note').hidden, !p.animalSelection.includes(page.animalId) || p.animalPurpose.includes(page.animalId));
  }
}
await cataloguePage.animal('rabbits');
assert.equal(cataloguePage.one('#animal-page-link').getAttribute('href'), '/dlya-zhivotnyh/kroliki/');
assert.equal(load('/kalkulyator/?manufacturer=glazovskiy&animal=geese').one('#calc-program').value, 'glazovskiy-geese-industrial-1-8');

// No external analytics on drafts, localhost, or an unexpected host.
const publicHost = 'prokorm-orenburg.flamy56.chatgpt.site';
const activeConfig = { published: true, analytics: { enabled: true, counterId: 123456, productionHost: publicHost } };
for (const [baseUrl, settings] of [
  ['http://127.0.0.1:4317', activeConfig],
  ['https://preview.invalid', activeConfig],
  ['https://' + publicHost, { ...activeConfig, published: false }],
  ['https://' + publicHost, { ...activeConfig, analytics: { ...activeConfig.analytics, counterId: null } }]
]) {
  const inactive = load('/', { baseUrl, settings });
  await inactive.one('.header-phone').fire('click');
  assert.equal(inactive.window.ProKormAnalytics.enabled, false);
  assert.equal(inactive.metrikaCalls.length, 0);
  assert.equal(inactive.document.head.children.some(node => node?.src?.includes('mc.yandex.ru')), false);
}
const tracked = load('/', { baseUrl: 'https://' + publicHost, settings: activeConfig });
assert.equal(tracked.window.ProKormAnalytics.enabled, true);
await tracked.one('#product-feed-02').querySelector('[data-inquire]').fire('click');
assert.equal(tracked.metrikaCalls.filter(call => call[1] === 'reachGoal' && call[2] === 'product_inquiry').length, 1);
assert.equal(tracked.metrikaCalls.filter(call => call[1] === 'reachGoal' && call[2] === 'phone_click').length, 0, 'A product inquiry modal is not a phone click');
await tracked.one('#product-dialog').querySelector('a').fire('click');
assert.equal(tracked.metrikaCalls.filter(call => call[1] === 'reachGoal' && call[2] === 'phone_click').length, 1);
tracked.window.ProKormAnalytics.track('list_copy', { item_count: 1, message: 'private shopping text', telephone: 'private number' });
assert.deepEqual(Object.keys(tracked.metrikaCalls.at(-1)[3]), ['item_count'], 'Analytics excludes message text and personal contacts');
console.log(`PASS: ${files.length} pages, animal filters, persistent shopping list, validation, clipboard fallback, future contact links and analytics gates; existing calculator interactions. Browser layout was not measured.`);
