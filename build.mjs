// Fills src/pages into src/layout.html and writes public/ and vercel.json.
// A release only touches releases.json: every page and short link reads it.

import { cpSync, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = dirname(fileURLToPath(import.meta.url));
const at = (...p) => join(root, ...p);
const SITE = 'https://nani-me-website.vercel.app';
const FILES = 'https://github.com/Syha-01/Tsuzuku/releases';

const rel = JSON.parse(readFileSync(at('releases.json'), 'utf8'));
const vars = {
    discord: 'https://discord.gg/pT3MxSY9yd',
    github: 'https://github.com/Syha-01/Tsuzuku',
    support: 'https://paypal.me/Dtmartin7',
    site: SITE,
};
for (const f of readdirSync(at('src/icons'))) {
    vars[`icon.${f.replace('.svg', '')}`] = readFileSync(at('src/icons', f), 'utf8').trim();
}
for (const [app, r] of Object.entries(rel)) {
    for (const [k, v] of Object.entries(r)) vars[`${app}.${k}`] = v;
    vars[`${app}.notes`] = `${FILES}/tag/${r.tag}`;
}

// The numbers on /world/, written by ~/tsuzuku-year/world/data.py.
for (const [k, v] of Object.entries(JSON.parse(readFileSync(at('world.json'), 'utf8')))) vars[`world.${k}`] = v;

const fill = (s, extra = {}) => s.replace(/\{\{([\w.]+)\}\}/g, (_, k) => {
    const v = extra[k] ?? vars[k];
    if (v === undefined) throw new Error(`nothing to put in {{${k}}}`);
    return v;
});

rmSync(at('public'), { recursive: true, force: true });
cpSync(at('src/static'), at('public'), { recursive: true });

const layout = readFileSync(at('src/layout.html'), 'utf8');
const pages = [];
for (const f of readdirSync(at('src/pages'))) {
    const raw = readFileSync(at('src/pages', f), 'utf8');
    const head = raw.match(/^<!--(\{[\s\S]*?\})-->\n/);
    if (!head) throw new Error(`${f} has no header`);
    const meta = { head: '', ...JSON.parse(head[1]) };
    const name = f.replace('.html', '');
    const path = name === 'index' ? '/' : `/${name}/`;
    let html = layout.replace('{{body}}', () => raw.slice(head[0].length));
    html = fill(html, { ...meta, path, name });
    html = html.replaceAll(`<a href="${path}"`, `<a href="${path}" aria-current="page"`);
    const out = name === 'index' || name === '404' ? at('public', `${name}.html`) : at('public', name, 'index.html');
    mkdirSync(dirname(out), { recursive: true });
    writeFileSync(out, html);
    pages.push([f, html]);
}

// Installed apps, the Discord bot and old posts open these, so they stay.
const go = {
    '/apk': `${FILES}/download/${rel.phone.tag}/${rel.phone.file}`,
    '/apk-universal': `${FILES}/download/${rel.phone.tag}/${rel.phone.universalFile}`,
    '/tv': `${FILES}/download/${rel.tv.tag}/${rel.tv.file}`,
    '/atlas': vars['atlas.notes'],
    '/tsuzuku/7': '/whats-new/',
    '/tsuzuku/tv': '/android-tv/',
    '/tsuzuku/roadmap': '/roadmap/',
};
const redirects = Object.entries(go).flatMap(([source, destination]) =>
    [source, `${source}/`].map((s) => ({ source: s, destination, permanent: false })));
redirects.push({ source: '/tsuzuku', destination: '/', permanent: false });
redirects.push({ source: '/tsuzuku.html', destination: '/', permanent: false });
redirects.push({ source: '/tsuzuku-new.html', destination: '/', permanent: false });
// Everything else under the old folder, bar the two pages Google's sign-in
// review has on file, which still answer at the address it was given.
redirects.push({ source: '/tsuzuku/:path((?!privacy|terms).*)', destination: '/', permanent: false });
const rewrites = ['privacy', 'terms'].flatMap((p) =>
    [`/tsuzuku/${p}`, `/tsuzuku/${p}/`].map((source) => ({ source, destination: `/${p}/index.html` })));
// Phones from 7.6 on ask here for updates and get the file for their own
// runtime. The address is in the APK for good; where it leads can change.
// Fetched rather than redirected to: the app refuses a reply that doesn't name
// its protocol, and the bucket can't add a header.
const R2 = 'https://pub-994e0009e900477d8219e35d1b211787.r2.dev/updates';
// The same files on our own server, for when R2 is down: put it on the next line,
// build and push, and every phone is on it, updates already out included.
const ORACLE = 'https://40-233-2-230.sslip.io/updates';
const UPDATES = ORACLE;
// The files are big and carry their own hash, so these are only pointed at.
redirects.push({ source: '/updates/assets/:name([0-9a-f]{64})', destination: `${UPDATES}/assets/:name`, permanent: false });
rewrites.push({
    source: '/updates',
    has: [{ type: 'header', key: 'expo-runtime-version', value: '(?<runtime>[0-9a-f]{40})' }],
    destination: `${UPDATES}/:runtime/manifest`,
});

writeFileSync(at('vercel.json'), JSON.stringify({
    framework: null, buildCommand: '', installCommand: '', outputDirectory: 'public', redirects, rewrites,
    // Asked for again on every page, the menu's font came late and its text jumped.
    // A changed font needs a new file name.
    headers: [
        { source: '/fonts/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=31536000, immutable' }] },
        { source: '/images/(.*)', headers: [{ key: 'Cache-Control', value: 'public, max-age=86400' }] },
        {
            source: '/updates',
            headers: [
                { key: 'expo-protocol-version', value: '1' }, { key: 'expo-sfv-version', value: '0' },
                { key: 'Cache-Control', value: 'private, max-age=0, no-store' },
            ],
        },
    ],
}, null, 2) + '\n');

// A link to nothing stops the build.
const bad = [];
for (const [f, html] of pages) {
    for (const [, url] of html.matchAll(/(?:href|src)="(\/[^"]*)"/g)) {
        const [p, hash] = url.split('#');
        if (go[p.replace(/\/$/, '')]) continue;
        const file = p.endsWith('/') ? at('public', p, 'index.html') : at('public', p);
        if (!existsSync(file)) bad.push(`${f}: ${url}`);
        else if (hash && !readFileSync(file, 'utf8').includes(`id="${hash}"`)) bad.push(`${f}: ${url}`);
    }
    for (const [, id] of html.matchAll(/href="#([^"]+)"/g)) if (!html.includes(`id="${id}"`)) bad.push(`${f}: #${id}`);
}
if (bad.length) {
    console.error(`Broken links:\n${bad.join('\n')}`);
    process.exit(1);
}
console.log(`${pages.length} pages, ${redirects.length} redirects`);
