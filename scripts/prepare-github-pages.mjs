// Package the reviewed draft for a GitHub Pages project URL, without changing
// the normal local build or the future production domain configuration.
import { readFile, writeFile, readdir, mkdir, rm, cp } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const source = path.join(root, 'dist');
const output = path.join(root, '_site');
const rawUrl = process.argv[2];
if (!rawUrl) throw new Error('Usage: node scripts/prepare-github-pages.mjs https://ACCOUNT.github.io/REPOSITORY/');
const target = new URL(rawUrl);
if (target.protocol !== 'https:' || target.username || target.password || target.search || target.hash || !/^\/(?:[A-Za-z0-9._-]+\/?)*$/.test(target.pathname)) {
  throw new Error('Use an HTTPS site URL without credentials, query or fragment.');
}
const prefix = target.pathname.replace(/\/$/, '');
const base = target.origin + prefix;
const config = JSON.parse(await readFile(path.join(root, 'content/site.json'), 'utf8'));
const oldOrigin = new URL(config.origin).origin;
await readFile(path.join(source, 'index.html')); // Do not remove a package if the build is missing.
await rm(output, { recursive: true, force: true });
await mkdir(output, { recursive: true });
await cp(source, output, { recursive: true });

const local = value => value.startsWith('/') && !value.startsWith('//') ? prefix + value : value;
const textExtensions = new Set(['.html', '.json', '.xml', '.csv', '.txt', '.css', '.js', '.svg']);
async function visit(directory) {
  for (const entry of await readdir(directory, { withFileTypes: true })) {
    const file = path.join(directory, entry.name);
    if (entry.isSymbolicLink()) throw new Error('GitHub Pages package must not contain symbolic links');
    if (entry.isDirectory()) { await visit(file); continue; }
    if (!textExtensions.has(path.extname(file))) continue;
    let text = (await readFile(file, 'utf8')).replaceAll(oldOrigin, base);
    if (file.endsWith('.html')) {
      // Only URL attributes on tags are rewritten; inline text and JSON stay intact.
      text = text.replace(/<[a-z][^>]*>/gi, tag => tag
        .replace(/(\s(?:href|src|data-page|action|poster)=)(["'])(.*?)\2/g, (_, key, quote, value) => key + quote + local(value) + quote)
        .replace(/(\s(?:srcset|imagesrcset)=)(["'])(.*?)\2/g, (_, key, quote, value) => key + quote + value.split(',').map(candidate => candidate.trim().replace(/^\S+/, local)).join(', ') + quote));
      text = text.replace(/(<meta name="robots" content=")[^"]*(">)/, '$1noindex, follow$2');
      let foundSettings = false;
      text = text.replace(/(<script type="application\/json" id="store-settings">)([\s\S]*?)(<\/script>)/, (_, start, raw, end) => {
        const settings = JSON.parse(raw);
        settings.shoppingListPath = prefix + '/spisok-pokupok/';
        settings.published = false;
        settings.analytics = { ...settings.analytics, enabled: false, productionHost: target.hostname };
        foundSettings = true;
        return start + JSON.stringify(settings, null, 2).replaceAll('<', '\\u003c') + end;
      });
      if (!foundSettings) throw new Error('Missing client settings in ' + file);
    } else if (file.endsWith('.json')) {
      const data = JSON.parse(text);
      if (Object.hasOwn(data, 'publicationStatus')) data.publicationStatus = 'draft';
      text = JSON.stringify(data, null, 2).replaceAll('<', '\\u003c');
    } else if (file.endsWith('.css')) {
      text = text.replace(/url\(\s*(["']?)(\/[^)'"\s]*)\1\s*\)/g, (_, quote, url) => `url(${quote}${local(url)}${quote})`);
    }
    await writeFile(file, text);
  }
}
await visit(output);
await writeFile(path.join(output, '.nojekyll'), '');
await writeFile(path.join(output, 'robots.txt'), 'User-agent: *\nAllow: /\n\n# Review draft: every HTML page carries noindex. This is not access control.\n');
console.log(`GitHub Pages review package: ${base}/ -> _site (noindex, analytics disabled)`);
