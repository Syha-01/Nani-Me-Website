const CATS = [
  { key: 'phone', name: 'Tsuzuku', sub: 'Phone' },
  { key: 'tv', name: 'Tsuzuku TV', sub: 'TV' },
  { key: 'atlas', name: 'Tsuzuku Atlas', sub: 'Desktop' },
];
const MIN_SIDE = 256;
// Where the contest server is; the page on the website sets it, and run
// locally it is the same origin.
const API = (window.CONTEST_API || '').replace(/\/+$/, '');
const at = (u) => (/^(https?:|data:)/.test(u) ? u : `${API}/${u.replace(/^\//, '')}`);

// An id of our own, sent as a header — a cookie from the contest server would
// be third-party on the website and dropped.
const VISITOR = (() => {
  const make = () => [...crypto.getRandomValues(new Uint8Array(16))].map((b) => b.toString(16).padStart(2, '0')).join('');
  try {
    let v = localStorage.getItem('tz_contest_visitor');
    if (!/^[a-f0-9]{32}$/.test(v || '')) { v = make(); localStorage.setItem('tz_contest_visitor', v); }
    return v;
  } catch { return make(); }
})();
const call = (path, body) => fetch(API + path, {
  method: body ? 'POST' : 'GET',
  cache: 'no-store',
  headers: { 'X-Visitor': VISITOR, ...(body ? { 'Content-Type': 'application/json' } : {}) },
  body: body ? JSON.stringify(body) : undefined,
});
const MAX_BYTES = 5 * 1024 * 1024;

const $ = (s, el = document) => el.querySelector(s);
const h = (tag, props = {}, ...kids) => {
  const el = document.createElement(tag);
  for (const [k, v] of Object.entries(props)) {
    if (k === 'class') el.className = v;
    else if (k.startsWith('on')) el.addEventListener(k.slice(2), v);
    else if (v !== undefined && v !== null && v !== false) el.setAttribute(k, v === true ? '' : v);
  }
  for (const kid of kids.flat()) if (kid != null) el.append(kid);
  return el;
};

let S = null;          // last /api/state
let filter = '';
const picks = {};      // category → entry id, while voting
const files = {};      // 'all' | category → { dataUrl }
let votingMore = false;

const fmtDate = (t) => new Date(t).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
const fmtFull = (t) => new Date(t).toLocaleString(undefined, { weekday: 'long', month: 'long', day: 'numeric', hour: 'numeric', minute: '2-digit' });

function left(ms) {
  if (ms <= 0) return 'now';
  const d = Math.floor(ms / 864e5), hr = Math.floor(ms / 36e5) % 24, m = Math.floor(ms / 6e4) % 60;
  if (d) return `${d}d ${hr}h`;
  if (hr) return `${hr}h ${m}m`;
  return `${Math.max(1, m)}m`;
}

async function load() {
  const r = await call('/api/state');
  S = await r.json();
  S.skew = S.now - Date.now();
  render();
}

function render() {
  const p = S.phase;
  for (const id of ['soon', 'submit', 'vote', 'closed', 'recorded']) $('#' + id).hidden = true;

  // Timeline
  const order = ['submit', 'vote', 'closed'];
  const at = p === 'soon' ? -1 : order.indexOf(p);
  document.querySelectorAll('#steps li').forEach((li, i) => {
    li.classList.toggle('now', i === at);
    li.classList.toggle('past', i < at);
  });
  $('#step-submit').textContent = `${fmtDate(S.submitOpens)} – ${fmtDate(S.submitCloses)}`;
  $('#step-vote').textContent = `${fmtDate(S.submitCloses)} – ${fmtDate(S.voteCloses)}`;
  tick();

  const voters = Number(S.voters) || 0;
  const voterPhrase = voters === 1 ? '1 person has voted' : `${voters.toLocaleString()} people have voted`;

  if (p === 'soon') {
    $('#soon').hidden = false;
    $('#soon-text').textContent = `Opens ${fmtFull(S.submitOpens)}.`;
  } else if (p === 'submit') {
    $('#submit').hidden = false;
    renderSubmit();
  } else if (p === 'vote') {
    const all = CATS.every((c) => S.mine.voted[c.key] || !S.entries.some((e) => e.icons[c.key]));
    const some = CATS.some((c) => S.mine.voted[c.key]);
    if (all || (some && !votingMore)) {
      $('#recorded').hidden = false;
      $('#vote-more').hidden = all;
      $('#recorded-text').textContent = all
        ? 'Thanks for voting. The results stay private until the winners are announced in Tsuzuku.'
        : `Thanks. You can still vote in ${CATS.filter((c) => !S.mine.voted[c.key]).map((c) => c.name).join(' and ')}.`;
      $('#recorded-count').textContent = voters ? `${voterPhrase} so far.` : '';
    } else {
      $('#vote').hidden = false;
      $('#voter-count').textContent = voters ? `· ${voterPhrase}` : '';
      renderVote();
    }
  } else {
    $('#closed').hidden = false;
    $('#closed-count').textContent = voters ? `${voterPhrase} in total.` : '';
    renderResults();
  }

  if (S.preview) {
    const bar = $('#preview-bar');
    bar.hidden = false;
    bar.querySelectorAll('button[data-p]').forEach((b) => b.classList.toggle('on', b.dataset.p === p));
  }
}

const ord = (n) => `${n}${n % 100 >= 11 && n % 100 <= 13 ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] || 'th'}`;
// The five going into the apps as icons to pick, beside the straw hat.
const DEFAULT = '574aa2dba25c';
const CHOSEN = new Set(['3364e3aeed7a', '0f411af97cc1', '837be8f816b9', '2ae08fd69183', 'f18ca185f5cd']);

function renderResults() {
  const box = $('#results');
  box.replaceChildren();
  if (!S.results) return;
  for (const c of CATS) {
    const r = S.results[c.key];
    if (!r || !r.top.length) continue;
    const lead = r.top[0].votes || 1;
    const list = h('ol', { class: 'podium-list' });
    for (const e of r.top) {
      const share = r.total ? Math.round((e.votes / r.total) * 100) : 0;
      const bar = h('div', { class: 'bar' }, h('b'));
      bar.firstChild.style.width = `${Math.round((e.votes / lead) * 100)}%`;
      list.append(h('li', { class: [e.place === 1 ? 'win' : '', CHOSEN.has(e.id) || e.id === DEFAULT ? 'chosen' : ''].join(' ').trim() },
        h('span', { class: 'place' }, `${e.tied ? 'Tied ' : ''}${ord(e.place)}`),
        h('img', { src: at(e.icon), alt: e.username ? `Icon by ${e.username}` : 'Icon by an anonymous entrant', loading: 'lazy', width: 256, height: 256 }),
        h('div', { class: 'by' }, e.username || 'Anonymous'),
        bar,
        h('div', { class: 'n' }, h('b', {}, String(e.votes)), ` vote${e.votes === 1 ? '' : 's'} · ${share}%`),
        CHOSEN.has(e.id) ? h('span', { class: 'tag' }, 'Coming to the app')
          : e.id === DEFAULT ? h('span', { class: 'tag' }, 'Stays the default') : null,
      ));
    }
    box.append(h('div', { class: 'result' },
      h('h3', {}, c.name, h('span', { class: 'n' }, ` ${c.sub} · ${r.total.toLocaleString()} votes`)),
      list,
    ));
  }
}

function tick() {
  if (!S) return;
  const now = Date.now() + S.skew;
  const el = $('#status');
  el.replaceChildren();
  const voters = Number(S.voters) || 0;
  const text = h('span');
  const line = (label, t) => text.append(label, ' ', h('b', {}, left(t - now)));
  if (S.phase === 'soon') line('Opens in', S.submitOpens);
  else if (S.phase === 'submit') line('Submissions close in', S.submitCloses);
  else if (S.phase === 'vote') {
    if (voters) text.append(h('b', {}, voters.toLocaleString()), ' voted · ');
    line('Voting closes in', S.voteCloses);
  } else {
    if (voters) text.append(h('b', {}, voters.toLocaleString()), ' voted · ');
    text.append('Contest closed');
  }
  el.append(text);
  // Crossing a boundary flips the page without a reload.
  const t = S.phase === 'soon' ? S.submitOpens : S.phase === 'submit' ? S.submitCloses : S.phase === 'vote' ? S.voteCloses : Infinity;
  if (now >= t && !S.preview) load();
}
setInterval(tick, 30000);

// ── submit ───────────────────────────────────────────────────────────────

function renderSubmit() {
  const mine = S.mine.entry && S.entries.find((e) => e.id === S.mine.entry);
  $('#form').hidden = !!mine;
  $('#done').hidden = !mine;
  if (mine) {
    $('#done-when').textContent = fmtFull(S.submitCloses);
    $('#done-icons').replaceChildren(mocks(mine.thumbs || mine.icons));
  } else if (!$('#drops').childElementCount) {
    renderDrops();
  }
  renderGallery();
}

function mode() { return $('#form').elements.mode.value; }

function renderDrops() {
  const box = $('#drops');
  const m = mode();
  box.className = 'drops ' + m;
  box.replaceChildren();
  if (m === 'all') box.append(drop('all', 'Drop your icon here', 'or tap to choose'));
  else for (const c of CATS) box.append(drop(c.key, c.name, c.sub));
}

function drop(key, title, sub) {
  const input = h('input', { type: 'file', accept: 'image/svg+xml,.svg,image/png,image/jpeg,image/webp', 'aria-label': `Icon for ${title}` });
  const el = h('label', { class: 'drop' },
    input,
    h('span', { class: 'ph' }, h('span', { class: 'plus' }, '+'), h('b', {}, title), sub),
  );
  const show = () => {
    el.querySelectorAll('.thumb, .big, .clear, .tag').forEach((n) => n.remove());
    const f = files[key];
    el.classList.toggle('has', !!f);
    renderSizes();
    if (!f) return;
    if (key === 'all') el.append(h('img', { class: 'big', src: f.dataUrl, alt: '' }));
    else el.append(h('img', { class: 'thumb', src: f.dataUrl, alt: '' }), h('span', { class: 'tag' }, title));
    el.append(h('button', { type: 'button', class: 'clear', 'aria-label': 'Remove', onclick: (e) => { e.preventDefault(); delete files[key]; input.value = ''; show(); } }, '×'));
  };
  const take = async (file) => {
    setError('#form-error', '');
    try {
      files[key] = await readIcon(file);
    } catch (err) {
      setError('#form-error', `${key === 'all' ? '' : title + ': '}${err.message}`);
      input.value = '';
    }
    show();
  };
  input.addEventListener('change', () => input.files[0] && take(input.files[0]));
  el.addEventListener('dragover', (e) => { e.preventDefault(); el.classList.add('over'); });
  el.addEventListener('dragleave', () => el.classList.remove('over'));
  el.addEventListener('drop', (e) => { e.preventDefault(); el.classList.remove('over'); e.dataTransfer.files[0] && take(e.dataTransfer.files[0]); });
  show();
  return el;
}

// An icon that reads at 1024 can turn to mush at launcher size, so show it
// small before it's sent — on a dark and a light wallpaper, since plenty of
// icons vanish into one of them.
const SIZES = [{ px: 96, label: 'Large' }, { px: 48, label: 'Medium' }, { px: 24, label: 'Small' }];

function renderSizes() {
  const rows = mode() === 'all'
    ? (files.all ? [{ name: 'All three apps', url: files.all.dataUrl }] : [])
    : CATS.filter((c) => files[c.key]).map((c) => ({ name: c.name, url: files[c.key].dataUrl }));
  $('#sizes').hidden = !rows.length;
  $('#sizes-rows').replaceChildren(...rows.map((r) =>
    h('div', { class: 'size-row' },
      rows.length > 1 || r.name !== 'All three apps' ? h('span', { class: 'size-name' }, r.name) : null,
      ['dark', 'light'].map((bg) =>
        h('div', { class: 'size-wall ' + bg },
          SIZES.map((s) => h('figure', { class: 'size' },
            h('img', { src: r.url, alt: '', width: s.px, height: s.px, style: `width:${s.px}px;height:${s.px}px` }),
            h('figcaption', {}, `${s.label} · ${s.px}px`))))))));
}

// Checked here so nobody waits on an upload to hear it's the wrong shape;
// the server checks again.
function readIcon(file) {
  return new Promise((resolve, reject) => {
    const svg = file.type === 'image/svg+xml' || /\.svg$/i.test(file.name);
    if (!svg && !/^image\/(png|jpeg|webp)$/.test(file.type)) return reject(new Error('Use an SVG, PNG, JPEG or WebP.'));
    if (file.size > MAX_BYTES) return reject(new Error('Keep it under 5 MB.'));
    const r = new FileReader();
    r.onerror = () => reject(new Error("Couldn't read that file."));
    r.onload = () => {
      const img = new Image();
      img.onerror = () => reject(new Error("That file isn't an image we can read."));
      img.onload = () => {
        const w = img.naturalWidth, ht = img.naturalHeight;
        if (!(svg && (!w || !ht)) && Math.abs(w - ht) > 0.5) return reject(new Error(`It has to be square (1:1) — this one is ${w}×${ht}.`));
        if (!svg && w < MIN_SIDE) return reject(new Error(`At least ${MIN_SIDE}×${MIN_SIDE}, please — this one is ${w}×${ht}.`));
        // Some exporters leave the type off an SVG.
        resolve({ dataUrl: svg ? r.result.replace(/^data:[^;]*;/, 'data:image/svg+xml;') : r.result });
      };
      img.src = r.result;
    };
    r.readAsDataURL(file);
  });
}

function mocks(icons) {
  return h('div', { class: 'mock-row' },
    CATS.filter((c) => icons[c.key]).map((c) =>
      h('div', { class: 'mock ' + c.key }, h('img', { src: at(icons[c.key]), alt: '' }), c.sub)));
}

$('#form').addEventListener('change', (e) => {
  if (e.target.name !== 'mode') return;
  for (const k of Object.keys(files)) delete files[k];
  renderDrops();
});
$('#form').elements.description.addEventListener('input', (e) => { $('#desc-count').textContent = e.target.value.length; });

$('#form').addEventListener('submit', async (e) => {
  e.preventDefault();
  const f = e.target.elements;
  const m = mode();
  const images = {};
  if (m === 'all') {
    if (!files.all) return setError('#form-error', 'Add your icon first.');
    images.all = files.all.dataUrl;
  } else {
    for (const c of CATS) if (files[c.key]) images[c.key] = files[c.key].dataUrl;
    if (!Object.keys(images).length) return setError('#form-error', 'Add an icon for at least one app.');
  }
  const btn = $('#send');
  btn.disabled = true;
  btn.textContent = 'Sending…';
  try {
    const r = await call('/api/submit', { mode: m, images, username: f.username.value, description: f.description.value });
    const body = await r.json();
    if (!r.ok) throw new Error(body.error || 'Something went wrong.');
    await load();
    $('#done').scrollIntoView({ behavior: 'smooth', block: 'start' });
  } catch (err) {
    setError('#form-error', err.message);
  } finally {
    btn.disabled = false;
    btn.textContent = 'Send my icon';
  }
});

function setError(sel, msg) { $(sel).textContent = msg; }

$('#tabs').addEventListener('click', (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  filter = b.dataset.cat;
  document.querySelectorAll('#tabs button').forEach((x) => x.setAttribute('aria-selected', x === b));
  renderGallery();
});

function renderGallery() {
  const list = S.entries.filter((e) => !filter || e.icons[filter]);
  $('#count').textContent = S.entries.length ? `(${S.entries.length})` : '';
  const grid = $('#gallery');
  if (!list.length) {
    grid.replaceChildren(h('p', { class: 'empty' }, S.entries.length ? 'Nothing for this app yet.' : 'No icons yet — yours could be the first.'));
    return;
  }
  grid.replaceChildren(...list.map((e) => {
    const t = e.thumbs || e.icons;
    const icon = at(t[filter] || t.phone || t.tv || t.atlas);
    const apps = e.mode === 'all' ? [h('span', { class: 'chip' }, 'All apps')] : CATS.filter((c) => e.icons[c.key]).map((c) => h('span', { class: 'chip' }, c.sub));
    return h('button', { class: 'card' + (e.id === S.mine.entry ? ' mine' : ''), type: 'button', onclick: () => view(e, filter) },
      h('div', { class: 'pic' }, h('img', { src: icon, alt: e.description || 'Submitted icon', loading: 'lazy' })),
      h('span', { class: 'who' }, e.id === S.mine.entry ? 'Yours' : e.username ? '@' + e.username : 'Anonymous'),
      h('div', { class: 'apps' }, apps));
  }));
}

// ── vote ─────────────────────────────────────────────────────────────────

// Order is shuffled per visitor so the first entries in don't sit at the top
// of everyone's list. Seeded, so it holds still between reloads.
function shuffled(list, seed) {
  let s = [...seed].reduce((a, ch) => (a * 31 + ch.charCodeAt(0)) >>> 0, 7);
  const rnd = () => ((s = (s * 1664525 + 1013904223) >>> 0) / 2 ** 32);
  const out = list.slice();
  for (let i = out.length - 1; i > 0; i--) { const j = Math.floor(rnd() * (i + 1)); [out[i], out[j]] = [out[j], out[i]]; }
  return out;
}

function seed() {
  let v = sessionStorage.getItem('tz_order');
  if (!v) { v = Math.random().toString(36).slice(2); try { sessionStorage.setItem('tz_order', v); } catch {} }
  return v;
}

function renderVote() {
  const box = $('#vote-cats');
  box.replaceChildren(...CATS.map((c) => {
    const entries = shuffled(S.entries.filter((e) => e.icons[c.key]), seed() + c.key);
    const done = S.mine.voted[c.key];
    const state = h('span', { class: 'state' + (picks[c.key] ? ' picked' : '') },
      done ? 'Vote recorded' : picks[c.key] ? 'Picked' : entries.length ? 'Pick one' : 'No entries');
    return h('section', { class: 'cat' + (done ? ' locked' : ''), 'data-cat': c.key },
      h('div', { class: 'cat-head' }, h('h3', {}, c.name), h('span', { class: 'sub' }, c.sub), state),
      h('div', { class: 'grid', role: 'radiogroup', 'aria-label': c.name },
        entries.map((e) => {
          const id = `v-${c.key}-${e.id}`;
          return h('div', { class: 'pick' },
            h('input', { type: 'radio', name: 'v-' + c.key, id, value: e.id, checked: picks[c.key] === e.id, disabled: done,
              onchange: () => { picks[c.key] = e.id; state.textContent = 'Picked'; state.classList.add('picked'); updateCast(); } }),
            h('label', { class: 'card', for: id },
              h('div', { class: 'pic' }, h('img', { src: at((e.thumbs || e.icons)[c.key]), alt: e.description || 'Icon entry', loading: 'lazy' })),
              h('span', { class: 'who' }, e.username ? '@' + e.username : 'Anonymous')),
            h('span', { class: 'tick', 'aria-hidden': 'true' }, '✓'),
            h('button', { class: 'zoom', type: 'button', onclick: () => view(e, c.key) }, 'View'));
        })));
  }));
  updateCast();
}

function updateCast() {
  const open = CATS.filter((c) => !S.mine.voted[c.key] && S.entries.some((e) => e.icons[c.key]));
  const n = open.filter((c) => picks[c.key]).length;
  $('#cast').disabled = !n;
  $('#cast-text').textContent = n === open.length && n
    ? 'All picked'
    : `${n} of ${open.length} picked${n ? ' — you can vote in the rest later' : ''}`;
}

$('#cast').addEventListener('click', async () => {
  const btn = $('#cast');
  const body = {};
  for (const c of CATS) if (picks[c.key] && !S.mine.voted[c.key]) body[c.key] = picks[c.key];
  btn.disabled = true;
  setError('#vote-error', '');
  try {
    const r = await call('/api/vote', body);
    const res = await r.json();
    if (!r.ok) throw new Error(res.error || 'Something went wrong.');
    votingMore = false;
    await load();
    window.scrollTo({ top: $('#recorded').offsetTop - 40, behavior: 'smooth' });
  } catch (err) {
    setError('#vote-error', err.message);
    btn.disabled = false;
  }
});

$('#vote-more').addEventListener('click', () => { votingMore = true; render(); });

// ── viewer ───────────────────────────────────────────────────────────────

function view(e, cat) {
  const pick = (m) => m[cat] || m.phone || m.tv || m.atlas;
  const thumbs = e.thumbs || e.icons;
  const full = at(pick(e.icons));
  // The small copy straight away, then the original once it has arrived.
  const img = $('#viewer-img');
  img.src = at(pick(thumbs));
  img.dataset.full = full;
  const big = new Image();
  big.onload = () => { if (img.dataset.full === full) img.src = full; };
  big.src = full;
  $('#viewer-mocks').replaceWith(Object.assign(mocks(cat ? { [cat]: pick(thumbs) } : thumbs), { id: 'viewer-mocks' }));
  $('#viewer-name').textContent = e.username ? '@' + e.username : 'Anonymous';
  $('#viewer-desc').textContent = e.description || '';
  $('#viewer').showModal();
}
$('#viewer').addEventListener('click', (e) => { if (e.target === e.currentTarget) e.currentTarget.close(); });

// ── preview switcher ─────────────────────────────────────────────────────

$('#preview-bar')?.addEventListener('click', async (e) => {
  const b = e.target.closest('button');
  if (!b) return;
  if (b.hasAttribute('data-reset')) {
    await call('/api/preview/reset', {});
    for (const k of Object.keys(picks)) delete picks[k];
    votingMore = false;
    return load();
  }
  await call('/api/preview/phase', { phase: b.dataset.p });
  votingMore = false;
  load();
});

load();
