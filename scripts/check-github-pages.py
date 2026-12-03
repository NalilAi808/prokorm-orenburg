"""Verify the deployable project-path build, including responsive images and data."""
from html.parser import HTMLParser
from pathlib import Path
from urllib.parse import urljoin, urlsplit, unquote
import json
import re
import sys
import xml.etree.ElementTree as ET

ROOT = Path(__file__).resolve().parents[1]
DIST = ROOT / '_site'
provided_url = urlsplit(sys.argv[1])
base = provided_url._replace(netloc=provided_url.netloc.lower()).geturl().rstrip('/') + '/'
base_url = urlsplit(base)
old_origin = json.loads((ROOT / 'content/site.json').read_text())['origin'].rstrip('/')

class Document(HTMLParser):
    def __init__(self, text):
        super().__init__()
        self.refs, self.ids, self.canonical, self.meta = [], set(), [], {}
        self.feed(text)

    def handle_starttag(self, tag, attrs):
        attrs = dict(attrs)
        if 'id' in attrs: self.ids.add(attrs['id'])
        for key in ('href', 'src', 'data-page', 'action', 'poster'):
            if key in attrs: self.refs.append(attrs[key])
        for key in ('srcset', 'imagesrcset'):
            if key in attrs: self.refs.extend(part.strip().split()[0] for part in attrs[key].split(','))
        if tag == 'link' and attrs.get('rel') == 'canonical': self.canonical.append(attrs['href'])
        if tag == 'meta': self.meta[attrs.get('name', attrs.get('property'))] = attrs.get('content')

files = {str(f.relative_to(DIST)): f for f in DIST.rglob('*') if f.is_file()}
documents = {name: Document(f.read_text()) for name, f in files.items() if name.endswith('.html')}
original_html = {str(f.relative_to(ROOT / 'dist')) for f in (ROOT / 'dist').rglob('*.html')}
assert set(documents) == original_html and len(documents) == 48
assert '.nojekyll' in files
checked = 0

def check_link(ref, page_url, fragments=False):
    global checked
    url = urlsplit(urljoin(page_url, ref))
    if url.scheme not in ('http', 'https') or url.netloc != base_url.netloc: return
    assert url.path.startswith(base_url.path), ('Link escapes the project path', page_url, ref)
    name = unquote(url.path[len(base_url.path):])
    if not name or name.endswith('/'): name += 'index.html'
    assert name in files, ('Missing local target', page_url, ref)
    if fragments and url.fragment and name in documents:
        assert url.fragment in documents[name].ids, ('Missing anchor', page_url, ref)
    checked += 1

def check_data(value, page_url):
    if isinstance(value, dict):
        for item in value.values(): check_data(item, page_url)
    elif isinstance(value, list):
        for item in value: check_data(item, page_url)
    elif isinstance(value, str) and value.startswith(base_url.scheme + '://' + base_url.netloc):
        check_link(value, page_url)

for name, doc in documents.items():
    page_url = base + name.removesuffix('index.html')
    text = files[name].read_text()
    assert old_origin not in text, ('Old site domain', name)
    assert doc.canonical == [page_url], ('Canonical', name)
    assert 'noindex' in doc.meta['robots'], ('Preview indexing', name)
    for ref in doc.refs: check_link(ref, page_url, fragments=True)
    for raw in re.findall(r'<script type="application/(?:json|ld\+json)"[^>]*>(.*?)</script>', text, re.S):
        check_data(json.loads(raw), page_url)
    settings = json.loads(re.search(r'<script type="application/json" id="store-settings">(.*?)</script>', text, re.S)[1])
    assert settings['shoppingListPath'] == base_url.path + 'spisok-pokupok/'
    assert settings['published'] is False and settings['analytics']['enabled'] is False
    assert settings['analytics']['productionHost'] == base_url.hostname

for name, file in files.items():
    if name.endswith('.json'):
        check_data(json.loads(file.read_text()), base)
        assert old_origin not in file.read_text(), ('Old data URL', name)
    elif name.endswith('.css'):
        for ref in re.findall(r'url\([\s\'"]*([^\s\'"\)]+)', file.read_text()): check_link(ref, base + name)
    elif file.suffix in ('.png', '.jpg', '.svg'):
        assert file.read_bytes() == (ROOT / 'dist' / name).read_bytes(), ('Image changed while packaging', name)

urls = {node.text for node in ET.parse(DIST / 'sitemap.xml').findall('.//{*}loc')}
assert urls == {doc.canonical[0] for name, doc in documents.items() if name != 'spisok-pokupok/index.html'}
for url in urls: check_link(url, base)
assert 'https://t.me/orenburgProKorm' in files['index.html'].read_text()
print(f'GitHub Pages checks passed: {len(documents)} pages, {checked} internal references, unchanged images, draft noindex.')
