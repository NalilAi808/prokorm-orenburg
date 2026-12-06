"""Check the built site's links, metadata and agreement with catalogue data."""
from collections import Counter
from html.parser import HTMLParser
from html import unescape as html_unescape
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
import csv
import io
import json
import re
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / 'dist'
config = json.loads((ROOT / 'content/site.json').read_text())
pages = json.loads((ROOT / 'content/pages.json').read_text())
groups = json.loads((ROOT / 'content/catalog.json').read_text())
brands = json.loads((ROOT / 'content/brands.json').read_text())
animals = json.loads((ROOT / 'content/animals.json').read_text())
animal_pages = json.loads((ROOT / 'content/animal-pages.json').read_text())
guides = json.loads((ROOT / 'content/guides.json').read_text())
origin = config['origin'].rstrip('/')

class Document(HTMLParser):
    def __init__(self, html):
        super().__init__()
        self.ids, self.refs, self.images, self.h1, self.products = [], [], [], [], []
        self.title, self.current, self.canonical, self.meta = '', '', [], {}
        self.product_details, self.product_text, self.product_attributes = [], {}, {}
        self.current_product = None
        self.animal_buttons = []
        self.feed(html)

    def handle_starttag(self, tag, attrs):
        a = dict(attrs)
        if 'id' in a: self.ids.append(a['id'])
        if tag in ('title', 'h1'): self.current = tag
        if tag == 'h1': self.h1.append('')
        if tag == 'meta': self.meta[a.get('name', a.get('property'))] = a.get('content')
        if tag == 'link' and a.get('rel') == 'canonical': self.canonical.append(a['href'])
        if 'data-product' in a:
            self.current_product = a['data-product']
            self.products.append(self.current_product)
            self.product_text[self.current_product] = ''
            self.product_attributes[self.current_product] = a
        if tag == 'details' and 'product-details' in a.get('class', '').split():
            self.product_details.append(self.current_product)
        if 'data-animal' in a: self.animal_buttons.append(a)
        if tag == 'img': self.images.append(a)
        for key in ('href', 'src'):
            if key in a: self.refs.append(a[key])
        for key in ('srcset', 'imagesrcset'):
            if key in a: self.refs.extend(v.strip().split()[0] for v in a[key].split(','))

    def handle_endtag(self, tag):
        if tag == self.current: self.current = ''
        if tag == 'article': self.current_product = None

    def handle_data(self, value):
        if self.current == 'title': self.title += value
        if self.current == 'h1': self.h1[-1] += value
        if self.current_product: self.product_text[self.current_product] += value + ' '

html_files = sorted(DIST.rglob('*.html'))
documents = {str(f.relative_to(DIST)): Document(f.read_text()) for f in html_files}
expected_paths = {'index.html', 'brands/index.html', 'pamyatki/index.html', 'kalkulyator/index.html', 'dlya-zhivotnyh/index.html', 'spisok-pokupok/index.html'}
expected_paths.update(f"dlya-zhivotnyh/{page['slug']}/index.html" for page in animal_pages)
expected_paths.update(f"catalog/{page['slug']}/index.html" for page in pages)
expected_paths.update(f"brands/{brand['slug']}/index.html" for brand in brands)
expected_paths.update(f"pamyatki/{guide['slug']}/index.html" for guide in guides)
expected_paths.update(f"tovary/{product['id']}/index.html" for group in groups for product in group['products'])
assert set(documents) == expected_paths, 'Missing or unexpected public pages'
assert len(guides) == 22 and len(brands) == 4 and len(animals) == 10
catalog_by_id = {p['id']: p for group in groups for p in group['products']}
guide_by_path = {f"pamyatki/{guide['slug']}/index.html": guide for guide in guides}
brand_by_path = {f"brands/{brand['slug']}/index.html": brand for brand in brands}
animal_by_path = {f"dlya-zhivotnyh/{page['slug']}/index.html": page for page in animal_pages}
product_by_path = {f"tovary/{product_id}/index.html": product for product_id, product in catalog_by_id.items()}
for source in html_files:
    name = str(source.relative_to(DIST))
    doc, html = documents[name], source.read_text()
    if name == 'index.html':
        hero_cards = re.findall(r'<a class="species-card[^"]*" href="([^"]+)" data-animal-select="([^"]+)"', html)
        assert len(hero_cards) == len(animal_pages), 'The first screen must link to every animal group'
        assert set(hero_cards) == {('/dlya-zhivotnyh/' + page['slug'] + '/', page['animalId']) for page in animal_pages}
        assert '23 позиции' in html and 'Куры-несушки' in html, 'Layer selection must show the current catalogue'
        assert '<nav class="species-grid"' in html, 'The animal navigation must be on the first screen'
    route = '/' + name.removesuffix('index.html')
    assert len(doc.h1) == 1 and doc.h1[0].strip(), (name, 'H1')
    assert len(doc.ids) == len(set(doc.ids)), (name, 'Duplicate IDs')
    assert doc.canonical == [origin + route], (name, 'Canonical')
    assert doc.meta['description'], (name, 'Description')
    assert ('noindex' not in doc.meta['robots']) == (config['indexable'] and name != 'spisok-pokupok/index.html'), (name, 'Robots mode')
    assert not re.search(r'\{\{[A-Z_]+\}\}', html), (name, 'Unexpanded template')
    for ref in doc.refs:
        url = urlsplit(urljoin(origin + route, ref))
        if url.scheme not in ('http', 'https') or url.netloc != urlsplit(origin).netloc: continue
        target = unquote(url.path).lstrip('/')
        if not target or target.endswith('/'): target += 'index.html'
        assert (DIST / target).is_file(), (name, 'Missing file', ref)
        if url.fragment and target in documents:
            assert url.fragment in documents[target].ids, (name, 'Missing anchor', ref)
    for image in doc.images:
        assert all(image.get(k) for k in ('alt', 'width', 'height')), (name, 'Image dimensions or alt')
        assert image['src'] in ('/assets/logo.png', '/assets/hero.jpg', '/assets/route.svg', '/assets/route-original.png', '/assets/warehouse-880.jpg'), (name, 'Unexpected photo')
    assert doc.product_details == doc.products, (name, 'Missing native product details')
    for product_id in doc.products:
        product = catalog_by_id[product_id]
        text = doc.product_text[product_id]
        assert product['description'] in text, (name, product_id, 'Description is not in HTML')
        for fact in product['facts']:
            assert fact['label'] in text and fact['value'] in text, (name, product_id, 'Missing fact')
        for question in product['checkBeforeBuying']:
            assert question in text, (name, product_id, 'Missing buying information')
        for note in product.get('manufacturerNotes', []):
            assert note['text'] in text and note['url'] in doc.refs, (name, product_id, 'Manufacturer reference')
        attrs = doc.product_attributes[product_id]
        assert attrs['data-animal-purpose'].split() == product['animalPurpose']
        assert attrs['data-animal-selection'].split() == product['animalSelection']
    data = json.loads(re.search(r'<script type="application/ld\+json">(.*?)</script>', html, re.S).group(1))
    graph = data['@graph']
    ids = {node['@id'] for node in graph}
    listing = next(node for node in graph if node['@type'] == 'ItemList')
    assert listing['numberOfItems'] == len(listing['itemListElement']), (name, 'List count')
    if name in ('brands/index.html', 'pamyatki/index.html', 'dlya-zhivotnyh/index.html'):
        collection = brands if name.startswith('brands') else animal_pages if name.startswith('dlya-zhivotnyh') else guides
        assert listing['numberOfItems'] == len(collection) and not doc.products, (name, 'Directory count')
        for item in listing['itemListElement']:
            assert item['item']['url'].removeprefix(origin) in doc.refs, (name, 'List link is not visible')
    else:
        assert listing['numberOfItems'] == len(doc.products), (name, 'Catalogue count')
    if name in animal_by_path:
        animal = animal_by_path[name]
        selected = {p['id'] for p in catalog_by_id.values() if animal['animalId'] in p['animalPurpose'] + p['animalSelection']}
        assert set(doc.products) == selected, (name, 'Animal product membership')
        assert 'data-scope-animal="' + animal['animalId'] + '"' in html
        machine = json.loads((DIST / 'data/animals' / (animal['slug'] + '.json')).read_text())
        assert {p['id'] for p in machine['products']} == selected
        assert machine['sections'] == animal['sections']
        for product_id in selected:
            assert f'href="/tovary/{product_id}/"' in html, (name, product_id, 'Product card link')
    if name in product_by_path:
        product = product_by_path[name]
        assert product['name'] in html and product['description'] in html, (name, 'Product detail')
        assert f'data-inquire="{product["id"]}"' in html and 'href="tel:' in html, (name, 'Phone action')
        assert f'data-shopping-add="{product["id"]}"' in html, (name, 'Shopping list action')
        assert next(node for node in graph if node['@type'] == 'Product')['sku'] == product['id']
        machine = json.loads((DIST / 'data/products' / (product['id'] + '.json')).read_text())
        assert machine['id'] == product['id'] and machine['priceRub'] is None and machine['stockQuantity'] is None
    assert config['telegramUrl'] in html, (name, 'Channel as identity source')
    assert '/shopping-list.js' in doc.refs and '/analytics.js' in doc.refs
    client = json.loads(re.search(r'<script type="application/json" id="store-settings">(.*?)</script>', html, re.S)[1])
    assert client['sellerContacts'] == config['sellerContacts'] and client['analytics']['counterId'] == config['analytics']['counterId']
    assert all(method in html for method in config['paymentMethods']), (name, 'Payment methods')
    if name in brand_by_path:
        brand = brand_by_path[name]
        expected_products = {p['id'] for p in catalog_by_id.values() if p.get('brand') in brand['catalogBrands']}
        assert set(doc.products) == expected_products, (name, 'Manufacturer products')
        assert ('ОФИЦИАЛЬНЫЙ ДИСТРИБЬЮТОР' in html) == brand['officialDistributor'], (name, 'Dealer status')
    if name in guide_by_path:
        guide = guide_by_path[name]
        article = next(node for node in graph if node['@type'] == 'Article')
        assert article['headline'] == guide['title']
        assert article['dateModified'] == guide['reviewedOn']
        assert article['citation'] == [source['url'] for source in guide['sources']]
        assert set(doc.products) == set(guide['relatedProductIds'])
        for source_item in guide['sources']:
            assert source_item['url'].startswith('https://') and source_item['url'] in doc.refs
        assert guide['lead'] in html and guide['takeaway'] in html
        for section in guide['sections']:
            for paragraph in section['paragraphs']:
                assert paragraph in html, (name, 'Missing guide paragraph')
        machine = json.loads((DIST / 'data/guides' / (guide['slug'] + '.json')).read_text())
        assert machine['sections'] == guide['sections'] and machine['sources'] == guide['sources']
    store = next(node for node in graph if node['@type'] == 'Store')
    assert store['telephone'] == config['phone'] and store['name'] == config['name'], (name, 'Store identity')
    assert store.get('openingHours') == config['openingHours'], (name, 'Opening hours')
    if config.get('openingHoursDisplay'):
        assert config['openingHoursDisplay'] in html, (name, 'Visible opening hours')
    for unsupported in ('Offer', 'aggregateRating', 'priceCurrency', 'InStock', 'FAQPage'):
        assert unsupported not in json.dumps(data), (name, unsupported)

    def check_refs(value):
        if isinstance(value, dict):
            if set(value) == {'@id'}: assert value['@id'] in ids, (name, 'Missing entity', value)
            for item in value.values(): check_refs(item)
        elif isinstance(value, list):
            for item in value: check_refs(item)
    check_refs(data)

assert len({doc.title for doc in documents.values()}) == len(documents), 'Duplicate titles'
assert len({doc.meta['description'] for doc in documents.values()}) == len(documents), 'Duplicate descriptions'
products = json.loads((DIST / 'catalog.json').read_text())['products']
expected = {p['id'] for group in groups for p in group['products']}
assert {p['id'] for p in products} == expected == set(documents['index.html'].products)
assert [button['data-animal'] for button in documents['index.html'].animal_buttons] == ['all'] + [a['id'] for a in animals]
for product in products:
    url = urlsplit(product['url'])
    target = url.path.lstrip('/') + 'index.html'
    assert not url.fragment and target in documents, ('Product URL', product['url'])
    content = catalog_by_id[product['id']]
    for field in ('description', 'facts', 'checkBeforeBuying', 'animalPurpose', 'animalSelection'):
        assert product[field] == content[field], (product['id'], 'Machine-readable content mismatch', field)
for variant in ('12%', '16%'):
    assert any(variant in p['name'] and 'со льном' in p['name'] for p in products)
assert any('подсолнечный горячего отжима' in p['name'] for p in products)
assert any(p['name'] == 'Мясокостная мука из КРС' for p in products)
for p in products:
    if 'Мясокостная' in p['name'] or 'Сухое молоко' in p['name']:
        assert not p['animalPurpose'] and not p['animalSelection'], ('Unconfirmed animal assignment', p['name'])
    assert not set(p['animalPurpose']) & {'cattle', 'goats', 'sheep'}, ('Unconfirmed complete feed', p['name'])
assert {p['id'] for p in products if 'ducks' in p['animalPurpose']} == {'feed-08', 'feed-09'}
assert {p['id'] for p in products if p['brand'] == 'Глазовский ККЗ'} == {f'feed-{n:02d}' for n in range(6, 13)}
young = catalog_by_id['feed-11']
assert not re.search(r'ПК[ -]?\d|\d+[–-]\d+ недель', json.dumps(young, ensure_ascii=False)), 'Do not assign an unconfirmed Glazov recipe'
calculator = json.loads((DIST / 'data/calculator.json').read_text())
assert {r['id']: (r['wheat'], r['barley'], r['bvmk']) for r in calculator['recipes']} == {
    '53431': (50, 30, 20), '53432': (45, 40, 15), '53433': (35, 55, 10)
}, 'Manufacturer recipe proportions'
calc_doc = documents['kalkulyator/index.html']
assert calculator['recipeSource']['url'] in calc_doc.refs and calculator['officialCalculatorUrl'] in calc_doc.refs
assert '/calculator.js' in calc_doc.refs and '/feed-math.js' in calc_doc.refs
assert all(key in calc_doc.ids for key in ('calc-rate', 'calc-heads', 'calc-age', 'calc-days', 'calc-unit', 'calc-program', 'calc-source', 'calc-breakdown', 'mix-recipe', 'mix-mass'))
calc_html = (DIST / 'kalkulyator/index.html').read_text()
inline_feeding = json.loads(re.search(r'<script type="application/json" id="feed-programs">(.*?)</script>', calc_html, re.S)[1])
assert inline_feeding == calculator['feeding'] == json.loads((ROOT / 'content/feeding.json').read_text()), 'Visible calculator and JSON share the same data'
feeding = calculator['feeding']
assert len(feeding['groups']) == 11 and len(feeding['profiles']) == 23
assert {m['id'] for m in feeding['manufacturers']} == {'mega','ramenskiy','glazovskiy'}
assert {m['id'] for m in feeding['manufacturers']} == set(re.findall(r'data-feed-maker="([a-z-]+)"', calc_html))
assert {p['id'] for p in feeding['profiles'] if p['manufacturerId']=='mega'} == {'hen', 'broiler', 'pig', 'rabbit', 'duck', 'quail_meat', 'quail_egg', 'turkey_male', 'turkey_female'}
assert [g['id'] for g in feeding['groups']] == re.findall(r'data-calc-animal="([a-z-]+)"', calc_html)
assert not any(p['animalId'] in ('cattle','goats','sheep') for p in feeding['profiles']), 'No unsupported ruminant norms'
assert all(p['manufacturerId']=='glazovskiy' for p in feeding['profiles'] if p['animalId']=='geese'), 'Only the published goose program'
assert all(p['sourcePageUrl'].startswith('https://ramkhp.ru/') and '.pdf' in p['sourcePageUrl'] for p in feeding['profiles'] if p['manufacturerId']=='ramenskiy'), 'Use the chosen PDF ranges, not the obsolete JS constants'
for profile in feeding['profiles']:
    assert profile['unit'] == 'g/head/day'
    assert html_unescape(profile['label']) in html_unescape(calc_html), 'Program names are server rendered'
    if profile['manufacturerId']=='mega':
        assert len(profile['daily']) == profile['maxDay'] - profile['minDay'] + 1
route_svg = (DIST / 'assets/route.svg').read_text()
assert all(street in route_svg for street in ('ТЕРЕШКОВОЙ', 'БЕРЁЗКА'))
assert 'viewBox="0 0 838 564"' in route_svg
csv_rows = list(csv.reader(io.StringIO((DIST / 'catalog.csv').read_text(encoding='utf-8-sig')), delimiter=';'))
assert len(csv_rows) == len(products) + 1
sitemap = ET.parse(DIST / 'sitemap.xml')
assert {node.text for node in sitemap.findall('.//{*}loc')} == {doc.canonical[0] for name, doc in documents.items() if name != 'spisok-pokupok/index.html'}
for asset in (DIST / 'assets').glob('*.svg'): ET.parse(asset)
assert 'Disallow: /' not in (DIST / 'robots.txt').read_text(), 'Do not hide noindex from crawlers'
assert ((DIST / 'assets/hero.jpg').stat().st_size < 500_000)
assert ((DIST / 'assets/hero-640.jpg').stat().st_size < 180_000)
print(f'PASS: {len(documents)} pages, {len(products)} detailed products, {len(guides)} sourced guides, {len(brands)} manufacturers, {len(animals)} animal filters; links, metadata, structured data, hours, JSON, CSV and sitemap.')
