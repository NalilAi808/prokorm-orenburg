import { readFile, writeFile, cp, mkdir, rm } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import '../src/feed-math.js';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const readJSON = async (name) => JSON.parse(await readFile(path.join(root, 'content', name), 'utf8'));
const [site, groups, pages, homeFaq, animals, brands, guides, calculator, feeding, guideTopics, animalPages] = await Promise.all(['site.json', 'catalog.json', 'pages.json', 'faq.json', 'animals.json', 'brands.json', 'guides.json', 'calculator.json', 'feeding.json', 'guide-topics.json', 'animal-pages.json'].map(readJSON));
const origin = new URL(site.origin).origin;
if (site.indexable && (!site.launchReady || !site.publicAccessConfirmed || !site.phoneConfirmed)) {
  throw new Error('Before indexing, confirm launchReady, publicAccessConfirmed and phoneConfirmed in content/site.json.');
}
const products = groups.flatMap((group) => group.products.map((product) => ({ ...product, groupId: group.id, groupName: group.name })));
if (new Set(products.map((p) => p.id)).size !== products.length) throw new Error('Duplicate product IDs');
if (new Set(pages.map((p) => p.slug)).size !== pages.length) throw new Error('Duplicate page slugs');
for (const page of pages) {
  if (!/^[a-z0-9-]+$/.test(page.slug) || page.groups.some((id) => !groups.some((group) => group.id === id))) throw new Error(`Invalid category page: ${page.slug}`);
  if (page.related.some((slug) => !pages.some((p) => p.slug === slug))) throw new Error(`Missing related page: ${page.slug}`);
}
const esc = (value) => String(value ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const json = (value) => JSON.stringify(value, null, 2).replace(/</g, '\\u003c');
const icon = (name) => `<svg class="icon" aria-hidden="true"><use href="#i-${name}"></use></svg>`;
const pagePath = (page) => `/catalog/${page.slug}/`;
const pageProducts = (page) => products.filter((p) => page.groups.includes(p.groupId));
const productPath = (p) => `/tovary/${p.id}/`;
const brandPath = (b) => `/brands/${b.slug}/`;
const guidePath = (g) => `/pamyatki/${g.slug}/`;
const animalPath = (a) => `/dlya-zhivotnyh/${a.slug}/`;
const animalProducts = (a) => products.filter(p => p.animalPurpose.includes(a.animalId) || p.animalSelection.includes(a.animalId));
const productBrand = (p) => brands.find((b) => b.catalogBrands.includes(p.brand));
const guideBySlug = (slug) => guides.find((g) => g.slug === slug);
for (const list of [animals, brands, guides, guideTopics, animalPages]) {
  if (new Set(list.map((v) => v.slug || v.id)).size !== list.length) throw new Error('Duplicate content identifier');
  for (const item of list) if (!/^[a-z0-9-]+$/.test(item.slug || item.id)) throw new Error('Invalid content identifier');
}
if (animalPages.length !== animals.length || new Set(animalPages.map(a => a.animalId)).size !== animals.length) throw new Error('Animal pages must cover every animal once');
for (const a of animalPages) {
  if (!animals.some(item => item.id === a.animalId) || a.guideSlugs.some(slug => !guideBySlug(slug))) throw new Error('Unknown animal page relationship');
  if (a.calculatorAnimalId && !feeding.groups.some(g => g.id === a.calculatorAnimalId)) throw new Error('Unknown animal calculator');
}
for (const url of [site.telegramUrl, site.maxUrl, ...Object.values(site.sellerContacts || {})].filter(Boolean)) {
  const parsed = new URL(url);
  if (parsed.protocol !== 'https:' || !['t.me', 'max.ru'].includes(parsed.hostname)) throw new Error('Use confirmed HTTPS messenger links');
}
if (site.sellerContacts?.telegram && site.sellerContacts.telegram === site.telegramUrl) throw new Error('A news channel is not a seller contact');
for (const [messenger, url] of Object.entries(site.sellerContacts || {}).filter(([, url]) => url)) {
  if (new URL(url).hostname !== (messenger === 'telegram' ? 't.me' : 'max.ru')) throw new Error('Seller link belongs to the wrong messenger');
}
if (site.analytics?.counterId !== null && site.analytics?.counterId !== undefined && (!Number.isSafeInteger(site.analytics.counterId) || site.analytics.counterId <= 0)) throw new Error('Invalid Metrika counter ID');
for (const product of products) {
  if (!product.description || !product.facts?.length || !product.checkBeforeBuying?.length) throw new Error(`Missing product details: ${product.id}`);
  for (const id of [...product.animalPurpose, ...product.animalSelection]) if (!animals.some((a) => a.id === id)) throw new Error(`Unknown animal: ${id}`);
  for (const slug of product.guideSlugs) if (!guideBySlug(slug)) throw new Error(`Unknown guide: ${slug}`);
}
for (const guide of guides) {
  if (!guideTopics.some((topic) => topic.id === guide.topic)) throw new Error(`Unknown guide topic: ${guide.slug}`);
  for (const id of guide.relatedProductIds) if (!products.some((p) => p.id === id)) throw new Error(`Unknown related product: ${id}`);
  for (const slug of guide.relatedGuideSlugs) if (!guideBySlug(slug)) throw new Error(`Unknown related guide: ${slug}`);
  if (!guide.sources?.length || !guide.sections?.length) throw new Error(`Incomplete guide: ${guide.slug}`);
}
for (const b of brands) for (const slug of b.guideSlugs) if (!guideBySlug(slug)) throw new Error(`Unknown brand guide: ${slug}`);
for (const recipe of calculator.recipes) {
  if (![recipe.wheat, recipe.barley, recipe.bvmk].every((v) => Number.isFinite(v) && v > 0) || recipe.wheat + recipe.barley + recipe.bvmk !== 100) throw new Error(`Invalid recipe shares: ${recipe.id}`);
}
if (new Set(feeding.groups.map((g) => g.id)).size !== feeding.groups.length || new Set(feeding.profiles.map((p) => p.id)).size !== feeding.profiles.length || new Set(feeding.manufacturers.map((m) => m.id)).size !== feeding.manufacturers.length) throw new Error('Duplicate feeding identifier');
for (const profile of feeding.profiles) {
  globalThis.ProKormFeed.validateProfile(profile);
  const group = feeding.groups.find((g) => g.id === profile.animalId);
  if (!group || !feeding.manufacturers.some((m) => m.id === profile.manufacturerId)) throw new Error(`Invalid program binding: ${profile.id}`);
  if (profile.variantId && !group.variants?.some((v) => v.id === profile.variantId && (!v.manufacturers || v.manufacturers.includes(profile.manufacturerId)))) throw new Error(`Invalid program variant: ${profile.id}`);
}
const feedingCoverage = (p) => {
  const b = globalThis.ProKormFeed.bounds(p);
  if (b.unit === 'none') return 'взрослая группа, период в днях';
  return `${b.max === null ? 'от ' + b.min : b.min + '–' + b.max} ${b.unit === 'week' ? 'нед.' : 'дней'}`;
};
const brand = `<a href="/" class="brand" aria-label="Про.Корм, на главную"><span class="brand-emblem"><svg viewBox="225 104 800 800" aria-hidden="true"><image href="/assets/logo.png" width="1254" height="1254"/></svg></span><span class="brand-wordmark">ПРО.КОРМ</span></a>`;
const categoryLinks = (list = pages) => list.map((page) => `<a href="${pagePath(page)}"><span>${esc(page.label)}</span>${icon('up-right')}</a>`).join('');
const faqHTML = (items) => items.map((item) => `<details><summary>${esc(item.q)}${icon('plus')}</summary><p>${esc(item.a.replaceAll('{{PHONE_DISPLAY}}', site.phoneDisplay).replaceAll('{{HOURS_DISPLAY}}', site.openingHoursDisplay))}</p></details>`).join('\n');
const sourcesHTML = (sources) => `<ul class="source-links">${sources.map((s) => `<li><a href="${esc(s.url)}" target="_blank" rel="noopener noreferrer">${esc(s.title)} ${icon('up-right')}</a></li>`).join('')}</ul>`;
const guideLinks = (slugs) => `<div class="guide-links">${[...new Set(slugs)].map((slug) => { const g = guideBySlug(slug); return `<a href="${guidePath(g)}">${esc(g.title)} ${icon('arrow')}</a>`; }).join('')}</div>`;
const calculatorLink = `<a class="text-link calculator-link" href="/kalkulyator/">Рассчитать запас или замес ${icon('arrow')}</a>`;
const manufacturerNotes = (notes = []) => notes.length ? `<div class="manufacturer-notes"><h4>О выборе этой линейки</h4>${notes.map((n) => `<p>${esc(n.text)}</p><a href="${esc(n.url)}" target="_blank" rel="noopener noreferrer">${esc(n.title)} ${icon('up-right')}</a>`).join('')}</div>` : '';
const brandResources = (resources = []) => resources.length ? `<section class="container manufacturer-resources"><h2>Полезное от производителя</h2><div class="resource-grid">${resources.map((r) => `<a class="resource-card" href="${esc(r.url)}" target="_blank" rel="noopener noreferrer"><h3>${esc(r.title)} ${icon('up-right')}</h3><p>${esc(r.description)}</p></a>`).join('')}</div></section>` : '';
function productDetailsHTML(p) {
  const facts = [...(p.brand ? [{ label: 'Производитель / марка', value: p.brand }] : []), ...(p.size ? [{ label: 'Фасовка / размер', value: p.size }] : []), ...p.facts];
  return `<details class="product-details"><summary>Подробнее о товаре ${icon('plus')}</summary><div class="product-details-body"><p>${esc(p.description)}</p><dl>${facts.map((f) => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl><h4>Перед покупкой уточните</h4><ul>${p.checkBeforeBuying.map((q) => `<li>${esc(q)}</li>`).join('')}</ul>${manufacturerNotes(p.manufacturerNotes)}${p.calculatorLink ? calculatorLink : ''}${p.guideSlugs.length ? `<h4>Полезно знать</h4>${guideLinks(p.guideSlugs)}` : ''}</div></details>`;
}

function cardsHTML(group) {
  return group.products.map((p) => `<article class="product" id="product-${esc(p.id)}" data-product="${esc(p.id)}" data-animal-purpose="${p.animalPurpose.join(' ')}" data-animal-selection="${p.animalSelection.join(' ')}" data-search="${esc([p.name, p.brand, p.detail, p.size, p.label, ...(p.aliases || [])].filter(Boolean).join(' '))}">
    <div class="product-top">${productBrand(p) ? `<a class="product-brand" href="${brandPath(productBrand(p))}">${esc(p.brand)}</a>` : `<span class="product-brand">${esc(p.brand || group.shortLabel)}</span>`}${p.size ? `<span class="product-size">${esc(p.size)}</span>` : ''}</div>
    <h3><a class="product-title-link" href="${productPath(p)}">${esc(p.name)} ${icon('arrow')}</a></h3><p>${esc(p.detail || 'Наличие и фасовку уточняйте перед покупкой.')}</p>
    <p class="animal-match-note" hidden>Требует подбора: сверьте назначение и применение для ваших животных.</p>
    ${productDetailsHTML(p)}
    <div class="product-bottom">${p.label ? `<span class="product-label">${esc(p.label)}</span>` : '<span></span>'}<a class="product-action" href="tel:${esc(site.phone)}" data-inquire="${esc(p.id)}" aria-label="Уточнить наличие: ${esc(p.name)}">Позвонить ${icon('arrow')}</a></div><button class="product-add" type="button" data-shopping-add="${esc(p.id)}" aria-label="Добавить в список покупок: ${esc(p.name)}">В список покупок</button>
  </article>`).join('');
}
function selectedCatalog(list) {
  const ids = new Set(list.map((p) => p.id));
  return catalogHTML(groups.map((g) => ({ ...g, products: g.products.filter((p) => ids.has(p.id)) })).filter((g) => g.products.length), true);
}
function animalSelector() {
  return `<div class="animal-picker" aria-labelledby="animal-title"><div class="animal-picker-heading"><h3 id="animal-title">Для кого выбираете?</h3><p>Выберите животных, затем категорию или название товара.</p><a class="text-link" href="/dlya-zhivotnyh/">Все подборки по животным ${icon('arrow')}</a></div><div class="animal-options" role="group" aria-label="Выбор по животным"><button type="button" class="animal-option is-active" data-animal="all" aria-pressed="true">Все</button>${animals.map((a) => `<button type="button" class="animal-option" data-animal="${a.id}" data-page="${animalPath(animalPages.find(p => p.animalId === a.id))}" data-note="${esc(a.note)}" aria-pressed="false">${esc(a.label)}</button>`).join('')}</div><div class="animal-context" id="animal-context" hidden><strong id="animal-context-title"></strong><p id="animal-context-note"></p><p class="animal-result" id="animal-result" role="status" aria-live="polite"></p><a class="text-link" id="animal-page-link" href="/dlya-zhivotnyh/">Товары и памятки для этой группы ${icon('arrow')}</a></div></div>`;
}
function animalCards() {
  return `<div class="animal-page-grid">${animalPages.map(a => `<a class="animal-page-card" href="${animalPath(a)}"><h2>${esc(a.label)}</h2><p>${esc(a.intro)}</p><span class="card-more">Товары и памятки ${icon('arrow')}</span></a>`).join('')}</div>`;
}
function heroAnimalCards() {
  const summaries = {
    hens: 'Корма, премиксы, минералы и инвентарь',
    broilers: 'Корма по этапам выращивания',
    pigs: 'БВМК, премиксы и компоненты',
    cattle: 'Зерно и компоненты рациона',
    goats: 'Зерно и компоненты рациона',
    sheep: 'Зерно и компоненты рациона',
    ducks: 'Корма для водоплавающей птицы и зерно',
    turkeys: 'Комбикорм и инвентарь',
    quails: 'Комбикорм и инвентарь',
    rabbits: 'Комбикорма для кроликов'
  };
  return animalPages.map((a, index) => {
    const count = animalProducts(a).length;
    const countLabel = new Intl.PluralRules('ru-RU').select(count) === 'one' ? 'позиция' : new Intl.PluralRules('ru-RU').select(count) === 'few' ? 'позиции' : 'позиций';
    return `<a class="species-card${index === 0 ? ' species-card-featured' : ''}" href="${animalPath(a)}" data-animal-select="${esc(a.animalId)}"><span class="species-card-top"><span>ПОДБОРКА</span><span>${count} ${countLabel}</span></span><strong>${esc(a.label)}</strong><span class="species-card-summary">${esc(summaries[a.animalId])}</span><span class="species-card-bottom">Смотреть товары</span><span class="species-card-letter" aria-hidden="true">${esc(a.label[0])}</span></a>`;
  }).join('');
}
function scopedCatalogTools(list) {
  const available = groups.filter(g => list.some(p => p.groupId === g.id));
  return `<div class="catalog-tools"><div class="filters" role="group" aria-label="Категории товаров"><button class="filter is-active" type="button" data-filter="all" aria-pressed="true">Все товары <span>${list.length}</span></button>${available.map(g => `<button class="filter" type="button" data-filter="${g.id}" aria-pressed="false">${esc(g.navLabel || g.name)}</button>`).join('')}</div><label class="search-box">${icon('search')}<span class="sr-only">Найти товар в подборке</span><input id="catalog-search" type="search" placeholder="Название или производитель" autocomplete="off"><button id="search-clear" type="button" aria-label="Очистить поиск" hidden>${icon('close')}</button></label></div><p class="search-result sr-only" role="status" aria-live="polite" id="search-result"></p>`;
}
function channelsHTML() {
  return `<section class="channels-section section container" aria-labelledby="channels-title"><div class="channels-copy"><p class="eyebrow">ОСТАВАЙТЕСЬ НА СВЯЗИ</p><h2 id="channels-title">Поступления,<br><em>новости и акции.</em></h2><p>Подписывайтесь на Telegram «Про.Корм»: новости магазина, полезная информация и актуальные акции. Ссылку на MAX добавим здесь.</p></div><div class="channel-list">${[['telegram', 'Telegram', site.telegramUrl], ['max', 'MAX', site.maxUrl]].map(([id, label, url]) => `<${url ? `a href="${esc(url)}" target="_blank" rel="noopener noreferrer" data-channel="${id}"` : 'div'} class="channel"><span class="channel-icon ${id}">${icon(id)}</span><div><h3>${label}</h3><p>${id === 'telegram' ? '@orenburgProKorm · новости и акции' : 'Полезное для вашего хозяйства'}</p></div><span class="soon-label">${url ? 'Открыть ↗' : 'Скоро'}</span></${url ? 'a' : 'div'}>`).join('')}</div></section>`;
}
function brandCards() {
  return `<div class="brand-grid">${brands.map((b) => `<a class="brand-card" href="${brandPath(b)}"><span class="eyebrow">${b.officialDistributor ? 'ОФИЦИАЛЬНЫЙ ДИСТРИБЬЮТОР' : 'В АССОРТИМЕНТЕ ПРО.КОРМ'}</span><h3>${esc(b.name)}</h3><p>${esc(b.summary)}</p><span class="card-more">Смотреть товары ${icon('arrow')}</span></a>`).join('')}</div>`;
}
function guideDirectory() {
  const topics = guideTopics.filter((topic) => guides.some((g) => g.topic === topic.id));
  return `<nav class="guide-topic-nav" aria-label="Темы памяток">${topics.map((topic) => `<a href="#topic-${topic.id}">${esc(topic.title)} <span>${guides.filter((g) => g.topic === topic.id).length}</span></a>`).join('')}</nav>${topics.map((topic) => {
    const list = guides.filter((g) => g.topic === topic.id).sort((a, b) => b.reviewedOn.localeCompare(a.reviewedOn));
    return `<section class="guide-topic-section" id="topic-${topic.id}" aria-labelledby="topic-title-${topic.id}"><div class="section-heading"><div><h2 id="topic-title-${topic.id}">${esc(topic.title)}</h2><p>${esc(topic.description)}</p></div><a class="text-link" href="#guide-top">К темам ${icon('arrow')}</a></div>${guideCards(list)}</section>`;
  }).join('')}<aside class="guide-editorial"><h2>Как мы готовим памятки</h2><p>Новые темы выбираем по вопросам владельцев хозяйств в открытых обсуждениях. Советы сверяем с инструкциями производителей, материалами профильных университетов и исследовательских организаций. В каждой памятке есть источники и дата сверки.</p><p>Норму для конкретного корма определяют по его маркировке и условиям хозяйства. Сведения о магазине и ассортименте отделены от общих рекомендаций по кормлению.</p></aside>`;
}
function guideCards(list = guides) {
  return `<div class="guide-card-grid">${list.map((g) => `<a class="guide-card" href="${guidePath(g)}"><span class="guide-number">Сверено ${esc(g.reviewedOn.split('-').reverse().join('.'))}</span><h3>${esc(g.title)}</h3><p>${esc(g.description)}</p><span class="card-more">Читать памятку ${icon('arrow')}</span></a>`).join('')}</div>`;
}
function catalogHTML(selectedGroups, expandAll = false) {
  return selectedGroups.map((group, index) => {
    const page = pages.find((p) => p.groups.includes(group.id));
    return `<details class="catalog-group" id="group-${esc(group.id)}" data-group="${esc(group.id)}" ${expandAll || index === 0 ? 'open' : ''}>
    <summary><span class="category-icon">${icon(group.icon)}</span><span class="group-title">${esc(group.name)}</span><span class="group-count">${group.products.length}</span><span class="group-toggle">${icon('plus')}</span></summary>
    ${!expandAll && page ? `<div class="group-more"><a href="${pagePath(page)}">Подробнее о разделе ${icon('arrow')}</a></div>` : ''}
    <div class="product-grid">${cardsHTML(group)}</div></details>`;
  }).join('\n');
}
const store = {
  '@type': 'Store', '@id': `${origin}/#store`, name: site.name,
  description: site.description, url: `${origin}/`, telephone: site.phone,
  logo: { '@type': 'ImageObject', url: `${origin}/assets/logo-original.png`, width: 1254, height: 1254 },
  image: { '@type': 'ImageObject', url: `${origin}/assets/warehouse-1760.jpg`, width: 1760, height: 940, caption: 'Вход в склад Про.Корм на Берёзке, 22: серые металлические ворота.' },
  address: { '@type': 'PostalAddress', addressLocality: site.city, addressRegion: 'Оренбургская область', streetAddress: site.address, addressCountry: 'RU' },
  hasMap: site.mapUrl
};
store.paymentAccepted = site.paymentMethods.join(', ');
store.sameAs = [site.telegramUrl, site.maxUrl].filter(Boolean);
if (site.openingHours) {
  const codes = ['Mo', 'Tu', 'We', 'Th', 'Fr', 'Sa', 'Su'];
  const names = ['Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday', 'Sunday'];
  store.openingHours = site.openingHours;
  const periods = Array.isArray(site.openingHours) ? site.openingHours : [site.openingHours];
  store.openingHoursSpecification = periods.map((period) => {
    const match = period.match(/^(Mo|Tu|We|Th|Fr|Sa|Su)(?:-(Mo|Tu|We|Th|Fr|Sa|Su))? (\d{2}:\d{2})-(\d{2}:\d{2})$/);
    if (!match) throw new Error('Use a day or day range and time range for each openingHours period.');
    const start = codes.indexOf(match[1]);
    const end = codes.indexOf(match[2] || match[1]);
    if (start > end) throw new Error('Opening day range must be in calendar order.');
    return { '@type': 'OpeningHoursSpecification', dayOfWeek: names.slice(start, end + 1).map((day) => `https://schema.org/${day}`), opens: match[3], closes: match[4] };
  });
}
const channelURLs = [site.telegramUrl, site.maxUrl].filter(Boolean);
if (channelURLs.length) store.sameAs = channelURLs;
const website = { '@type': 'WebSite', '@id': `${origin}/#website`, url: `${origin}/`, name: site.name, inLanguage: 'ru-RU', publisher: { '@id': store['@id'] } };
function structuredData(page) {
  const url = page ? `${origin}${pagePath(page)}` : `${origin}/`;
  const selected = page ? pageProducts(page) : products;
  const listing = { '@type': 'ItemList', '@id': `${url}#assortment`, name: page?.h1 || 'Ассортимент Про.Корм', numberOfItems: selected.length,
    itemListElement: selected.map((p, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'Thing', name: [p.name, p.brand, p.size, p.label].filter(Boolean).join(' · '), description: p.detail, url: `${origin}${productPath(p)}` } })) };
  const webpage = { '@type': page ? 'CollectionPage' : 'WebPage', '@id': `${url}#webpage`, url, name: page?.title || 'Про.Корм | Корма и зерно в Оренбурге', description: page?.description || site.description, inLanguage: 'ru-RU', isPartOf: { '@id': website['@id'] }, about: { '@id': store['@id'] }, mainEntity: { '@id': listing['@id'] } };
  const graph = [store, website, webpage, listing];
  if (page) {
    const breadcrumb = { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [
      { '@type': 'ListItem', position: 1, name: site.name, item: `${origin}/` },
      { '@type': 'ListItem', position: 2, name: page.label, item: url }
    ] };
    webpage.breadcrumb = { '@id': breadcrumb['@id'] }; graph.push(breadcrumb);
  }
  return { '@context': 'https://schema.org', '@graph': graph };
}
const template = await readFile(path.join(root, 'src/index.html'), 'utf8');
const contactSection = template.match(/    <section class="contacts-section"[\s\S]*?<\/section>/)?.[0];
if (!contactSection) throw new Error('Contact section is missing');
function categoryMain(page) {
  const selectedGroups = groups.filter((group) => page.groups.includes(group.id));
  return `<main id="main">
    <nav class="container breadcrumbs" aria-label="Хлебные крошки"><a href="/">Про.Корм</a><span aria-hidden="true">/</span><span aria-current="page">${esc(page.label)}</span></nav>
    <section class="category-hero container" aria-labelledby="category-title"><div><p class="eyebrow">ПРО.КОРМ · ОРЕНБУРГ</p><h1 id="category-title">${esc(page.h1)}<em> в Оренбурге.</em></h1><p class="category-intro">${esc(page.intro)}</p><div class="hero-actions"><a class="button button-primary" href="#catalog">Смотреть ассортимент ${icon('arrow')}</a><a class="text-link" href="tel:${esc(site.phone)}">${esc(site.phoneDisplay)}</a></div></div><aside class="category-visit"><img src="/assets/logo.png" alt="Логотип Про.Корм" width="384" height="384"><strong>${esc(site.city)}, ${esc(site.address)}</strong><p>${esc(site.openingHoursDisplay)}<br>Самовывоз. Цену и наличие уточняйте по телефону.</p><a href="#contacts">Как нас найти ${icon('up-right')}</a></aside></section>
    <section class="category-catalog section container" id="catalog" aria-labelledby="catalog-title"><div class="section-heading"><div><p class="eyebrow">ВЫБЕРИТЕ НУЖНУЮ ПОЗИЦИЮ</p><h2 id="catalog-title">В ассортименте</h2></div><p class="section-intro">Назовите товар и нужное количество.<br>Фасовку и стоимость подскажем по телефону.</p></div><div id="catalog-groups">${catalogHTML(selectedGroups, true)}</div></section>
    <section class="category-guide container" aria-labelledby="guide-title"><p class="eyebrow">ПЕРЕД ПОКУПКОЙ</p><h2 id="guide-title">Что стоит уточнить</h2><div class="guide-sections">${page.sections.map((section) => `<section><h3>${esc(section.title)}</h3><p>${esc(section.text)}</p></section>`).join('')}</div></section>
    <section class="category-reading container" aria-labelledby="reading-title"><h2 id="reading-title">Памятки к этому разделу</h2>${guideLinks(pageProducts(page).flatMap((p) => p.guideSlugs))}<a class="text-link" href="/pamyatki/">Все памятки ${icon('arrow')}</a></section>
    <section class="faq-section section container" id="faq" aria-labelledby="faq-title"><div class="faq-heading"><p class="eyebrow">О ТОВАРАХ ЭТОГО РАЗДЕЛА</p><h2 id="faq-title">Вопросы<br><em>и ответы.</em></h2></div><div class="faq-list">${faqHTML(page.faq)}</div></section>
    <section class="related-section container" aria-labelledby="related-title"><h2 id="related-title">Другие разделы</h2><nav class="category-guides" aria-label="Другие разделы каталога">${categoryLinks(page.related.map((slug) => pages.find((p) => p.slug === slug)))}</nav></section>
    ${contactSection}
  </main>`;
}
const breadcrumbsHTML = (items) => `<nav class="container breadcrumbs" aria-label="Хлебные крошки"><a href="/">Про.Корм</a>${items.map((item, i) => `<span aria-hidden="true">/</span>${i === items.length - 1 ? `<span aria-current="page">${esc(item.name)}</span>` : `<a href="${item.path}">${esc(item.name)}</a>`}`).join('')}</nav>`;
function contentSchema(view) {
  const url = origin + view.path;
  const listing = { '@type': 'ItemList', '@id': `${url}${view.products ? '#assortment' : '#items'}`, numberOfItems: view.items.length, itemListElement: view.items.map((item, i) => ({ '@type': 'ListItem', position: i + 1, item: { '@type': 'Thing', name: item.name, url: origin + item.path } })) };
  const breadcrumb = { '@type': 'BreadcrumbList', '@id': `${url}#breadcrumb`, itemListElement: [{ name: site.name, path: '/' }, ...view.breadcrumbs].map((item, i) => ({ '@type': 'ListItem', position: i + 1, name: item.name, item: origin + item.path })) };
  const webpage = { '@type': view.guide || view.calculator || view.product ? 'WebPage' : 'CollectionPage', '@id': `${url}#webpage`, url, name: view.title, description: view.description, inLanguage: 'ru-RU', isPartOf: { '@id': website['@id'] }, about: { '@id': store['@id'] }, breadcrumb: { '@id': breadcrumb['@id'] }, mainEntity: { '@id': view.product ? `${url}#product` : view.guide ? `${url}#article` : view.calculator ? `${url}#calculator` : listing['@id'] } };
  const graph = [store, website, webpage, listing, breadcrumb];
  if (view.product) graph.push({ '@type': 'Product', '@id': `${url}#product`, name: [view.product.name, view.product.brand].filter(Boolean).join(' · '), description: view.product.description, url, sku: view.product.id, category: view.product.groupName, ...(view.product.brand ? { brand: { '@type': 'Brand', name: view.product.brand } } : {}) });
  if (view.guide) graph.push({ '@type': 'Article', '@id': `${url}#article`, headline: view.guide.title, description: view.guide.description, datePublished: view.guide.reviewedOn, dateModified: view.guide.reviewedOn, inLanguage: 'ru-RU', author: { '@id': store['@id'] }, publisher: { '@id': store['@id'] }, mainEntityOfPage: { '@id': webpage['@id'] }, citation: view.guide.sources.map((s) => s.url) });
  if (view.calculator) graph.push({ '@type': 'WebApplication', '@id': `${url}#calculator`, name: calculator.title, url, inLanguage: 'ru-RU', applicationCategory: 'UtilitiesApplication', browserRequirements: 'Requires JavaScript', publisher: { '@id': store['@id'] }, description: view.description });
  return { '@context': 'https://schema.org', '@graph': graph };
}
const productItems = (list) => list.map((p) => ({ name: [p.name, p.brand, p.label, p.size].filter(Boolean).join(' · '), path: productPath(p) }));
const views = [];
views.push({ path: '/dlya-zhivotnyh/', title: 'Корма и товары по видам животных в Оренбурге | Про.Корм', description: 'Подборки для несушек, бройлеров, свиней, КРС, коз, овец, уток, гусей, индеек, перепелов и кроликов. Товары, памятки и калькуляторы Про.Корм.', breadcrumbs: [{ name: 'По животным', path: '/dlya-zhivotnyh/' }], dataUrl: '/data/animals.json', animalDirectory: true, items: animalPages.map(a => ({ name: a.label, path: animalPath(a) })), main: `<main id="main">${breadcrumbsHTML([{ name: 'По животным', path: '/dlya-zhivotnyh/' }])}<section class="content-intro container"><p class="eyebrow">ДЛЯ ВАШЕГО ХОЗЯЙСТВА</p><h1>Выберите птицу<br><em>или животных.</em></h1><p>В каждой подборке есть товары из каталога, памятки и расчёт запаса. Компоненты для подбора рациона обозначены отдельно от товаров с указанным назначением.</p></section><section class="container animal-directory" aria-label="Подборки по животным">${animalCards()}</section>${contactSection}</main>` });
for (const a of animalPages) {
  const selected = animalProducts(a);
  const breadcrumbs = [{ name: 'По животным', path: '/dlya-zhivotnyh/' }, { name: a.label, path: animalPath(a) }];
  const calculatorMaker = ({ broilers: 'glazovskiy', turkeys: 'ramenskiy', quails: 'ramenskiy', rabbits: 'ramenskiy' })[a.animalId] || 'mega';
  const calcLinks = a.animalId === 'ducks' ? `<a class="text-link" href="/kalkulyator/?manufacturer=glazovskiy&amp;animal=ducks">Запас для уток ${icon('arrow')}</a><a class="text-link" href="/kalkulyator/?manufacturer=glazovskiy&amp;animal=geese">Запас для гусей ${icon('arrow')}</a>` : `<a class="text-link" href="/kalkulyator/?manufacturer=${calculatorMaker}&amp;animal=${a.calculatorAnimalId}">Рассчитать запас ${icon('arrow')}</a>`;
  const note = animals.find(item => item.id === a.animalId).note;
  views.push({ path: animalPath(a), title: a.title, description: a.description, breadcrumbs, dataUrl: `/data/animals/${a.slug}.json`, animal: a, products: selected, items: productItems(selected), main: `<main id="main">${breadcrumbsHTML(breadcrumbs)}<section class="content-intro container animal-intro"><p class="eyebrow">ПРО.КОРМ · ОРЕНБУРГ</p><h1>${esc(a.h1)}</h1><p>${esc(a.intro)}</p><div class="hero-actions"><a class="button button-primary" href="#catalog">Выбрать товары ${icon('arrow')}</a>${calcLinks}</div></section><section class="section container category-catalog" id="catalog" aria-labelledby="animal-catalog-title"><div class="section-heading"><div><h2 id="animal-catalog-title">В этой подборке</h2><p class="animal-page-note">${esc(note)}</p></div><a class="text-link" href="/dlya-zhivotnyh/">Другие животные ${icon('arrow')}</a></div>${scopedCatalogTools(selected)}<div id="catalog-groups" data-scope-animal="${a.animalId}">${selectedCatalog(selected)}</div><div class="empty-state" id="empty-state" hidden><h3>Такой товар не нашёлся</h3><p>Попробуйте другое название или сбросьте фильтр.</p><button class="button button-light" id="reset-search" type="button">Все товары этой подборки</button></div></section><section class="container animal-reading"><h2>Как выбрать</h2><div class="guide-sections">${a.sections.map(s => `<section><h3>${esc(s.title)}</h3><p>${esc(s.text)}</p></section>`).join('')}</div></section><section class="container category-reading"><h2>Полезные памятки</h2>${guideLinks(a.guideSlugs)}<div class="animal-calculators">${calcLinks}</div></section><section class="faq-section section container"><div class="faq-heading"><h2>Перед покупкой</h2></div><div class="faq-list">${faqHTML(a.faq)}</div></section>${contactSection}</main>` });
}
const shoppingMain = (await readFile(path.join(root, 'src/shopping-list.html'), 'utf8')).replace('{{CONTACT_SECTION}}', contactSection);
views.push({ path: '/spisok-pokupok/', title: 'Список покупок для расчёта | Про.Корм', description: 'Соберите товары Про.Корм в один список, укажите количество и скопируйте запрос для уточнения стоимости и наличия у продавца.', breadcrumbs: [{ name: 'Список покупок', path: '/spisok-pokupok/' }], dataUrl: '/data/store.json', shopping: true, items: [], main: shoppingMain });
const calculatorMain = (await readFile(path.join(root, 'src/calculator.html'), 'utf8')).replace('{{CONTACT_SECTION}}', contactSection);
views.push({ path: '/kalkulyator/', title: 'Калькуляторы корма: Мегакорм, Раменский, Глазовский | Про.Корм', description: 'Расчёт запаса по таблицам Мегакорм, Раменского и Глазовского заводов: поголовье, возраст, дни или недели, диапазоны расхода и мешки по каждому корму.', breadcrumbs: [{ name: 'Калькулятор', path: '/kalkulyator/' }], dataUrl: '/data/calculator.json', items: [], calculator: true, main: calculatorMain });
views.push({ path: '/brands/', title: 'Производители кормов и добавок в Оренбурге | Про.Корм', description: 'Мегамикс, Мустанг, Раменский и Глазовский ККЗ в ассортименте Про.Корм. Выберите производителя, посмотрите товары и узнайте условия покупки в Оренбурге.', breadcrumbs: [{ name: 'Производители', path: '/brands/' }], dataUrl: '/data/brands.json', items: brands.map((b) => ({ name: b.name, path: brandPath(b) })), main: `<main id="main">${breadcrumbsHTML([{ name: 'Производители', path: '/brands/' }])}<section class="content-intro container"><p class="eyebrow">МАРКИ В АССОРТИМЕНТЕ</p><h1>Производители<br><em>кормов и добавок.</em></h1><p>Посмотрите товары нужного производителя и рекомендации по выбору. Цену, наличие и фасовку уточняйте перед поездкой.</p></section><section class="container brand-directory" aria-label="Производители">${brandCards()}</section>${contactSection}</main>` });
for (const b of brands) {
  const selected = products.filter((p) => b.catalogBrands.includes(p.brand));
  const breadcrumbs = [{ name: 'Производители', path: '/brands/' }, { name: b.name, path: brandPath(b) }];
  views.push({ path: brandPath(b), title: b.title, description: b.description, breadcrumbs, dataUrl: `/data/brands/${b.slug}.json`, products: selected, items: productItems(selected), main: `<main id="main">${breadcrumbsHTML(breadcrumbs)}<section class="content-intro container brand-intro"><p class="eyebrow">${b.officialDistributor ? 'ОФИЦИАЛЬНЫЙ ДИСТРИБЬЮТОР' : 'ПРОДУКЦИЯ В ПРО.КОРМ'}</p><h1>${esc(b.name)}<br><em>в Оренбурге.</em></h1><p>${esc(b.intro)}</p><div class="hero-actions"><a class="button button-primary" href="#catalog">Выбрать товар ${icon('arrow')}</a><a class="text-link" href="${b.manufacturerUrl}" target="_blank" rel="noopener noreferrer">Сайт производителя ${icon('up-right')}</a></div></section><section class="container brand-context"><div class="guide-sections">${b.sections.map((s) => `<section><h2>${esc(s.title)}</h2><p>${esc(s.text)}</p></section>`).join('')}</div></section><section class="section container category-catalog" id="catalog" aria-labelledby="brand-catalog-title"><div class="section-heading"><h2 id="brand-catalog-title">В ассортименте</h2><p class="section-intro">Выберите карточку, чтобы посмотреть подробности.</p></div><div id="catalog-groups">${selectedCatalog(selected)}</div></section><section class="category-reading container"><h2>Перед покупкой</h2>${guideLinks(b.guideSlugs)}${b.calculatorLink ? calculatorLink : ''}<h3 class="source-title">Материалы производителя</h3>${sourcesHTML(b.sources)}</section>${brandResources(b.resources)}${contactSection}</main>` });
}
views.push({ path: '/pamyatki/', title: 'Памятки о кормах, добавках и инвентаре | Про.Корм', description: 'Памятки для владельцев птицы и животных: выбор кормов, БВМК и премиксы, расчёт смеси, этапы кормления, минеральные добавки и хранение.', breadcrumbs: [{ name: 'Памятки', path: '/pamyatki/' }], dataUrl: '/data/guides.json', items: guides.map((g) => ({ name: g.title, path: guidePath(g) })), main: `<main id="main">${breadcrumbsHTML([{ name: 'Памятки', path: '/pamyatki/' }])}<section class="content-intro container"><p class="eyebrow">ПОЛЕЗНО ДЛЯ ВАШЕГО ХОЗЯЙСТВА</p><h1>Разобраться в кормах.<br><em>Выбрать подходящее.</em></h1><p>Памятки о кормах, добавках и уходе. Выберите птицу, животных или практическую задачу: в каждом материале есть объяснения и ссылки на источники.</p></section><section class="container guide-directory" id="guide-top" aria-label="Полезные памятки">${guideDirectory()}</section>${contactSection}</main>` });
for (const g of guides) {
  const selected = products.filter((p) => g.relatedProductIds.includes(p.id));
  const breadcrumbs = [{ name: 'Памятки', path: '/pamyatki/' }, { name: g.title, path: guidePath(g) }];
  const date = new Intl.DateTimeFormat('ru-RU', { year: 'numeric', month: 'long', day: 'numeric', timeZone: 'UTC' }).format(new Date(g.reviewedOn + 'T00:00:00Z'));
  views.push({ path: guidePath(g), title: `${g.title} | Про.Корм`, description: g.description, breadcrumbs, dataUrl: `/data/guides/${g.slug}.json`, guide: g, products: selected, items: productItems(selected), main: `<main id="main">${breadcrumbsHTML(breadcrumbs)}<article class="container knowledge-article"><header class="article-header"><p class="eyebrow"><a href="/pamyatki/#topic-${g.topic}">${esc(guideTopics.find((topic) => topic.id === g.topic).title)}</a></p><h1>${esc(g.title)}</h1><p class="article-meta">Редакция «Про.Корм» · Сверено с источниками <time datetime="${g.reviewedOn}">${date}</time></p><p class="article-lead">${esc(g.lead)}</p></header><div class="article-layout"><nav class="article-toc" aria-label="Содержание памятки"><strong>В этой памятке</strong>${g.sections.map((s, i) => `<a href="#section-${i + 1}">${esc(s.title)}</a>`).join('')}<a href="#sources">Источники</a></nav><div class="article-body">${g.sections.map((s, i) => `<section id="section-${i + 1}"><h2>${esc(s.title)}</h2>${s.paragraphs.map((p) => `<p>${esc(p)}</p>`).join('')}${s.bullets?.length ? `<ul>${s.bullets.map((p) => `<li>${esc(p)}</li>`).join('')}</ul>` : ''}</section>`).join('')}<aside class="article-takeaway"><strong>Перед покупкой</strong><p>${esc(g.takeaway)}</p>${g.calculator ? calculatorLink : ''}</aside><section class="article-sources" id="sources"><h2>Источники</h2>${sourcesHTML(g.sources)}<p>Для конкретного товара используйте инструкцию на его упаковке. Условия применения могут различаться у разных производителей.</p></section></div></div></article>${selected.length ? `<section class="container section article-products" id="catalog" aria-labelledby="article-products-title"><div class="section-heading"><h2 id="article-products-title">По теме памятки</h2><p class="section-intro">Позиции нашего каталога. Назначение конкретного товара проверяйте по его маркировке.</p></div><div id="catalog-groups">${selectedCatalog(selected)}</div></section>` : ''}${g.relatedGuideSlugs.length ? `<section class="container category-reading"><h2>Читайте также</h2>${guideLinks(g.relatedGuideSlugs)}</section>` : ''}${contactSection}</main>` });
}
const megaHenPhases = [
  ['Старт', '0–41 день'], ['Рост', '42–139 дней'], ['Фаза 1', '140–384 дня'], ['Фаза 2', 'от 385 дней']
];
const megaHenSource = 'https://megakorm.ru/catalog/kombikorm/pticy/dlya-nesushek/product/kombikorm-dlya-nesushek--megakorm-faza-1';
for (const p of products) {
  const family = animalPages.find(a => p.animalPurpose.includes(a.animalId)) || animalPages.find(a => p.animalSelection.includes(a.animalId));
  const category = pages.find(page => page.groups.includes(p.groupId));
  const breadcrumbs = [family ? { name: family.label, path: animalPath(family) } : category ? { name: category.label, path: pagePath(category) } : { name: 'Каталог', path: '/#catalog' }, { name: [p.name, p.brand].filter(Boolean).join(' · '), path: productPath(p) }];
  const facts = [...(p.brand ? [{ label: 'Производитель / марка', value: p.brand }] : []), ...(p.size ? [{ label: 'Фасовка / размер', value: p.size }] : []), ...p.facts];
  const phaseInfo = p.id === 'feed-02' ? `<section class="product-phase-info"><h2>Как выбрать фазу Мегакорм для несушек</h2><p>Производитель разделяет линейку по возрасту. Уточните полное название и код рецепта на мешке: для нашей общей позиции конкретная фаза пока не подтверждена.</p><div class="product-phase-grid">${megaHenPhases.map(([phase, age]) => `<div><strong>${phase}</strong><span>${age}</span></div>`).join('')}</div><a href="${megaHenSource}" target="_blank" rel="noopener noreferrer">Возрастные этапы на сайте производителя ${icon('up-right')}</a></section>` : '';
  views.push({ path: productPath(p), title: `${p.name}${p.brand ? ` ${p.brand}` : ''}${p.size ? ` ${p.size}` : ''} в Оренбурге | Про.Корм`, description: `${p.detail || p.description} ${p.brand ? `${p.brand}. ` : ''}Про.Корм, Оренбург. Уточните наличие и цену по телефону.`, breadcrumbs, dataUrl: `/data/products/${p.id}.json`, product: p, items: [], main: `<main id="main">${breadcrumbsHTML(breadcrumbs)}<article class="container product-page"><div class="product-page-main"><p class="eyebrow">${esc(p.groupName)} · ОРЕНБУРГ</p><h1>${esc(p.name)}${p.brand ? `<span> ${esc(p.brand)}</span>` : ''}</h1><p class="product-page-lead">${esc(p.detail || p.description)}</p><div class="product-page-facts"><h2>Коротко о товаре</h2><dl>${facts.map(f => `<div><dt>${esc(f.label)}</dt><dd>${esc(f.value)}</dd></div>`).join('')}</dl></div><section class="product-page-description"><h2>Для чего нужен</h2><p>${esc(p.description)}</p></section>${phaseInfo}<section class="product-page-check"><h2>Перед покупкой уточните</h2><ul>${p.checkBeforeBuying.map(q => `<li>${esc(q)}</li>`).join('')}</ul></section>${manufacturerNotes(p.manufacturerNotes)}${p.guideSlugs.length ? `<section class="product-page-guides"><h2>Полезно знать</h2>${guideLinks(p.guideSlugs)}</section>` : ''}</div><aside class="product-page-order"><strong>Уточните наличие и цену</strong><p>Назовите товар, нужную фазу или возраст животных и количество. Можно сразу договориться о самовывозе.</p><a class="button button-primary" href="tel:${esc(site.phone)}" data-inquire="${esc(p.id)}">Позвонить: ${esc(site.phoneDisplay)} ${icon('arrow')}</a><button class="product-add" type="button" data-shopping-add="${esc(p.id)}">В список покупок</button><small>Заказ на сайте не оформляется. Контактные данные оставлять не нужно.</small></aside></article>${contactSection}</main>` });
}
function render(page = null, extra = null) {
  const pageURL = extra ? origin + extra.path : page ? `${origin}${pagePath(page)}` : `${origin}/`;
  const replacements = {
    PAGE_TITLE: esc(extra?.title || page?.title || 'Про.Корм | Комбикорм, зерно и товары для хозяйства в Оренбурге'),
    PAGE_DESCRIPTION: esc(extra?.description || page?.description || 'Комбикорм, зерно, БВМК, премиксы, подсолнечный жмых, кормовая соль, кормушки и поилки. Про.Корм, Оренбург, ул. Берёзка, 22. Самовывоз.'),
    PAGE_URL: esc(pageURL), PAGE_DATA_URL: extra?.dataUrl || (page ? `/data/catalog/${page.slug}.json` : '/data/store.json'),
    CATALOG: catalogHTML(groups), CATEGORY_BUTTONS: groups.map((group) => `<button class="filter" type="button" data-filter="${esc(group.id)}" aria-pressed="false">${esc(group.navLabel || group.name)}</button>`).join(''),
    CATEGORY_LINKS: categoryLinks(), TOTAL_PRODUCTS: String(products.length),
    PHONE: esc(site.phone), PHONE_DISPLAY: esc(site.phoneDisplay), MAP_URL: esc(site.mapUrl),
    CITY: esc(site.city), ADDRESS: esc(site.address), HOURS_DISPLAY: esc(site.openingHoursDisplay || 'Время работы уточняйте по телефону'), STORE_DESCRIPTION: esc(site.description),
    ORIGIN: esc(origin), ROBOTS: site.indexable && !extra?.shopping ? 'index, follow, max-image-preview:large, max-snippet:-1, max-video-preview:-1' : 'noindex, follow',
    SCHEMA: json(extra ? contentSchema(extra) : structuredData(page)), BRAND: brand, FAQ: faqHTML(homeFaq),
    ANIMAL_SELECTOR: animalSelector(),
    HERO_ANIMAL_CARDS: heroAnimalCards(),
    PAYMENT_METHODS: esc(site.paymentMethods.join(', ')),
    CHANNELS_SECTION: channelsHTML(),
    CHANNEL_LINKS: [['telegram', 'Telegram', site.telegramUrl], ['max', 'MAX', site.maxUrl]].filter(([, , url]) => url).map(([id, label, url]) => `<a href="${esc(url)}" data-channel="${id}" target="_blank" rel="noopener noreferrer">${label}: новости магазина</a>`).join(''),
    CLIENT_SETTINGS: json({ published: site.indexable && site.launchReady && site.publicAccessConfirmed, mapUrl: site.mapUrl, address: `${site.city}, ${site.address}`, sellerContacts: site.sellerContacts, analytics: { ...site.analytics, productionHost: new URL(origin).hostname } }),
    SHOPPING_PRODUCTS: json(products.map(p => ({ id: p.id, name: p.name, brand: p.brand, size: p.size, label: p.label, defaultUnit: p.groupId === 'equipment' ? 'piece' : p.size ? 'pack' : 'ask' }))),
    CALCULATOR_RECIPES: json(calculator.recipes),
    CALCULATOR_OPTIONS: calculator.recipes.map((r) => `<option value="${esc(r.id)}">${esc(r.name)}</option>`).join(''),
    CALCULATOR_FEEDING: json(feeding),
    CALCULATOR_MANUFACTURERS: feeding.manufacturers.map((m, i) => `<button type="button" class="calculator-maker${i === 0 ? ' is-active' : ''}" data-feed-maker="${esc(m.id)}" aria-pressed="${i === 0}">${esc(m.label)}</button>`).join(''),
    CALCULATOR_ANIMALS: feeding.groups.map((g, i) => `<button type="button" class="animal-option${i === 0 ? ' is-active' : ''}" data-calc-animal="${esc(g.id)}" aria-pressed="${i === 0}">${esc(g.label)}</button>`).join(''),
    CALCULATOR_VARIANTS: feeding.groups.filter((g) => g.variants).map((g) => `<label id="calc-variant-field-${esc(g.id)}" for="calc-variant-${esc(g.id)}" hidden>Группа: ${esc(g.label)}<select id="calc-variant-${esc(g.id)}" disabled>${g.variants.map((v, i) => `<option value="${esc(v.id)}"${i === 0 ? ' selected' : ''}>${esc(v.label)}</option>`).join('')}</select></label>`).join(''),
    CALCULATOR_COVERAGE: feeding.manufacturers.map((m) => `<h3>${esc(m.label)}</h3><ul>${feeding.profiles.filter((p) => p.manufacturerId === m.id).map((p) => `<li>${esc(p.label)}: ${feedingCoverage(p)}.</li>`).join('')}</ul>`).join(''),
    CALCULATOR_SOURCES: `<ul class="source-links">${feeding.manufacturers.map((m) => `<li><a href="${esc(m.url)}" target="_blank" rel="noopener noreferrer">${esc(m.label)} ↗</a><span class="calculator-source-description">${esc(m.description)} Сверено ${esc(m.reviewedOn.split('-').reverse().join('.'))}.</span></li>`).join('')}</ul>`,
    EXTRA_SCRIPT: extra?.calculator ? '<script src="/feed-math.js" defer></script><script src="/calculator.js" defer></script>' : '',
    CALCULATOR_SECTION: `<section class="container calculator-teaser"><div><p class="eyebrow">ПЕРЕД ПОКУПКОЙ</p><h2>Посчитайте запас по животным.</h2><p>Программы Мегакорм, Раменского и Глазовского заводов. Расход на ваше поголовье и мешки для каждого корма. Есть свой расход и замес с БВМК.</p></div><a class="button button-primary" href="/kalkulyator/">Открыть калькулятор ${icon('arrow')}</a></section>`,
    BRANDS_SECTION: `<section class="container section" aria-labelledby="brands-title"><div class="section-heading"><div><p class="eyebrow">НАЙДИТЕ ЗНАКОМУЮ МАРКУ</p><h2 id="brands-title">Производители</h2></div><a class="text-link" href="/brands/">Все производители ${icon('arrow')}</a></div>${brandCards()}</section>`,
    GUIDES_SECTION: `<section class="container section home-guides" aria-labelledby="guides-title"><div class="section-heading"><div><p class="eyebrow">ПРОСТО О КОРМАХ И УХОДЕ</p><h2 id="guides-title">Полезные памятки</h2></div><a class="text-link" href="/pamyatki/">Все памятки ${icon('arrow')}</a></div>${guideCards(guides.some((g) => g.featured) ? guides.filter((g) => g.featured).slice(0, 3) : guides.slice(0, 3))}</section>`,
    DISTRIBUTOR_SECTION: site.distributor?.official ? `<section class="distributor-section container" aria-labelledby="distributor-title"><div><p class="eyebrow">ПРОДУКЦИЯ МЕГАМИКС В ОРЕНБУРГЕ</p><h2 id="distributor-title">Официальный дистрибьютор<br><em>«${esc(site.distributor.manufacturer)}».</em></h2><p>БВМК и премиксы для вашего хозяйства. Уточните цену, наличие и нужное количество у официального дистрибьютора.</p></div><div class="distributor-actions"><a class="button button-primary" href="/catalog/bvmk-i-premiksy/">Выбрать добавки ${icon('arrow')}</a><a class="text-link" href="${esc(site.distributor.manufacturerUrl)}" target="_blank" rel="noopener noreferrer">Сайт производителя ${icon('up-right')}</a></div></section>` : '',
    PRELOAD: ''
  };
  const source = extra ? template.replace(/<main id="main">[\s\S]*?<\/main>/, extra.main) : page ? template.replace(/<main id="main">[\s\S]*?<\/main>/, categoryMain(page)) : template;
  return source.replace(/\{\{([A-Z_]+)\}\}/g, (_, key) => {
    if (!(key in replacements)) throw new Error(`Missing template variable ${key}`);
    return replacements[key];
  });
}
const dist = path.join(root, 'dist');
await rm(dist, { recursive: true, force: true });
await mkdir(path.join(dist, 'assets'), { recursive: true });
await mkdir(path.join(dist, 'data/catalog'), { recursive: true });
const assets = ['favicon.svg', 'hero.jpg', 'hero-640.jpg', 'logo.png', 'logo-original.png', 'route.svg', 'route-original.png', 'warehouse-880.jpg', 'warehouse-1760.jpg'];
for (const asset of assets) await cp(path.join(root, 'src/assets', asset), path.join(dist, 'assets', asset));
for (const file of ['styles.css', 'seo.css', 'app.js', 'analytics.js', 'shopping-list.js', 'feed-math.js', 'calculator.js']) await cp(path.join(root, 'src', file), path.join(dist, file));
await writeFile(path.join(dist, 'index.html'), render());
const machineProducts = (list) => list.map((p) => ({ id: p.id, name: p.name, category: p.groupName, brand: p.brand || null, package: p.size || null, label: p.label || null, summary: p.detail, description: p.description, facts: p.facts, checkBeforeBuying: p.checkBeforeBuying, animalPurpose: p.animalPurpose, animalSelection: p.animalSelection, manufacturerNotes: p.manufacturerNotes || [], priceRub: null, stockQuantity: null, availability: 'Наличие уточняйте по телефону', selectionNotice: 'animalSelection означает компоненты или инвентарь для подбора, а не подтверждённое назначение для кормления. Применение определяют по инструкции продукта и рациону.', guides: p.guideSlugs.map((slug) => origin + guidePath(guideBySlug(slug))), url: `${origin}${productPath(p)}` }));
const storeFacts = {
  schemaVersion: 1, publicationStatus: site.indexable ? 'public' : 'draft', language: 'ru-RU', contentUpdated: site.contentUpdated,
  name: site.name, url: `${origin}/`, description: site.description, logo: store.logo.url, image: store.image,
  address: store.address, telephone: site.phone, openingHours: site.openingHours, mapUrl: site.mapUrl,
  purchase: { method: 'Самовывоз из магазина', paymentMethods: site.paymentMethods, shoppingListUrl: origin + '/spisok-pokupok/', sellerContacts: site.sellerContacts, pricing: 'Цены уточняйте по телефону', availability: 'Наличие уточняйте перед покупкой', ownDelivery: false, thirdPartyDelivery: 'Возможность отправки через Яндекс Доставку уточняйте перед покупкой' },
  channels: { telegram: site.telegramUrl, max: site.maxUrl },
  distributor: site.distributor?.official ? { manufacturer: site.distributor.manufacturer, official: true, manufacturerUrl: site.distributor.manufacturerUrl } : null,
  catalogUrl: `${origin}/catalog.json`, categories: pages.map((page) => ({ name: page.label, url: `${origin}${pagePath(page)}` })),
  brandsUrl: `${origin}/brands/`, guidesUrl: `${origin}/pamyatki/`, animalsUrl: `${origin}/data/animals.json`, animalDirectoryUrl: `${origin}/dlya-zhivotnyh/`, calculatorUrl: `${origin}/kalkulyator/`
};
await writeFile(path.join(dist, 'data/store.json'), json(storeFacts));
await writeFile(path.join(dist, 'data/calculator.json'), json({ ...calculator, feeding, url: `${origin}/kalkulyator/` }));
await writeFile(path.join(dist, 'catalog.json'), json({ ...storeFacts, products: machineProducts(products) }));
for (const page of pages) {
  const directory = path.join(dist, 'catalog', page.slug);
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'index.html'), render(page));
  await writeFile(path.join(dist, 'data/catalog', `${page.slug}.json`), json({ name: page.h1, url: `${origin}${pagePath(page)}`, store: { name: site.name, url: `${origin}/`, telephone: site.phone, address: store.address }, contentUpdated: site.contentUpdated, availability: storeFacts.purchase.availability, products: machineProducts(pageProducts(page)) }));
}
await mkdir(path.join(dist, 'data/brands'), { recursive: true });
await mkdir(path.join(dist, 'data/guides'), { recursive: true });
await mkdir(path.join(dist, 'data/animals'), { recursive: true });
await mkdir(path.join(dist, 'data/products'), { recursive: true });
await writeFile(path.join(dist, 'data/animals.json'), json({ selectionNotice: 'Подборка сочетает товары с указанным назначением и компоненты, применение которых нужно уточнить. Не является готовым рационом.', animals: animals.map(a => ({ ...a, url: origin + animalPath(animalPages.find(p => p.animalId === a.id)) })) }));
await writeFile(path.join(dist, 'data/brands.json'), json({ brands: brands.map((b) => ({ name: b.name, url: origin + brandPath(b), description: b.intro, officialDistributor: b.officialDistributor, manufacturerUrl: b.manufacturerUrl })) }));
await writeFile(path.join(dist, 'data/guides.json'), json({ topics: guideTopics.map((t) => ({ ...t, url: origin + '/pamyatki/#topic-' + t.id, count: guides.filter((g) => g.topic === t.id).length })), guides: guides.map((g) => ({ title: g.title, description: g.description, topic: g.topic, url: origin + guidePath(g), reviewedOn: g.reviewedOn })) }));
for (const view of views) {
  const directory = path.join(dist, view.path.slice(1));
  await mkdir(directory, { recursive: true });
  await writeFile(path.join(directory, 'index.html'), render(null, view));
  if (view.product) await writeFile(path.join(dist, view.dataUrl.slice(1)), json(machineProducts([view.product])[0]));
  else if (view.guide) await writeFile(path.join(dist, view.dataUrl.slice(1)), json({ ...view.guide, url: origin + view.path, relatedProducts: machineProducts(view.products) }));
  else if (view.animal) await writeFile(path.join(dist, view.dataUrl.slice(1)), json({ ...view.animal, url: origin + view.path, products: machineProducts(view.products) }));
  else if (view.products) {
    const b = brands.find((b) => brandPath(b) === view.path);
    await writeFile(path.join(dist, view.dataUrl.slice(1)), json({ name: b.name, description: b.intro, url: origin + view.path, officialDistributor: b.officialDistributor, sources: b.sources, sections: b.sections, resources: b.resources || [], products: machineProducts(view.products) }));
  }
}
const csvCell = (value) => '"' + String(value ?? '').replaceAll('"', '""') + '"';
const csvRows = [['Категория', 'Название', 'Производитель или марка', 'Фасовка', 'Обозначение', 'Примечание', 'Страница'], ...products.map((p) => [p.groupName, p.name, p.brand, p.size, p.label, p.detail, `${origin}${productPath(p)}`])];
await writeFile(path.join(dist, 'catalog.csv'), '\ufeff' + csvRows.map((row) => row.map(csvCell).join(';')).join('\r\n') + '\r\n');
// Let robots read noindex on draft pages. Access is enforced by private hosting.
await writeFile(path.join(dist, 'robots.txt'), `User-agent: *\nAllow: /\n${site.indexable ? `\nSitemap: ${origin}/sitemap.xml\n` : '\n# Draft: HTML pages carry noindex.\n'}`);
const urls = ['/', ...pages.map(pagePath), ...views.filter(v => !v.shopping).map((v) => v.path)];
await writeFile(path.join(dist, 'sitemap.xml'), `<?xml version="1.0" encoding="UTF-8"?>\n<urlset xmlns="http://www.sitemaps.org/schemas/sitemap/0.9">\n${urls.map((url) => `  <url><loc>${esc(origin + url)}</loc><lastmod>${esc(site.contentUpdated)}</lastmod></url>`).join('\n')}\n</urlset>\n`);
console.log(`Built ${products.length} detailed catalog entries; ${animalPages.length} animal pages, ${brands.length} brand pages, ${guides.length} guides; ${1 + pages.length + views.length} HTML pages. Indexing: ${site.indexable ? 'on' : 'off (draft)'}.`);
