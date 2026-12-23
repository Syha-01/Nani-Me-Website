const GROUPS = [
  { id: 'now',   name: 'Fixing now',         mark: 'm-now',   say: 'Bugs being worked on. A few need one more detail from you, and say so.' },
  { id: 'next',  name: 'Next up',            mark: 'm-next',  say: 'Decided, and first in line once the fixes above are out.' },
  { id: 'plan',  name: 'Planned',            mark: 'm-plan',  say: 'Happening, after the ones above. Some wait on a new APK, a design, or room on the server.' },
  { id: 'maybe', name: 'Thinking about it',  mark: 'm-maybe', say: 'Good ideas that aren’t decided yet. Some are hard to do, some need a source or a design first.' },
  { id: 'there', name: 'Already in the app', mark: 'm-there', say: 'Asked for, but already there. Here’s where to find them.' },
  { id: 'done',  name: 'Done recently',      mark: 'm-done',  say: 'Fixed or added since the start of November, from your reports.' },
  { id: 'no',    name: 'Not planned',        mark: 'm-no',    say: 'Looked at properly and turned down, with the reason.' },
];
const MARK = { done: '✓', there: '→', no: '×' };
const APPS = { phone: 'Phone', tv: 'TV', atlas: 'Atlas' };
const AREAS = {
  player: 'Player', downloads: 'Downloads', lists: 'Lists & Home', social: 'Rankings & shop',
  chat: 'Chat & parties', sources: 'Shows & sources', app: 'App & accounts',
};
const FROM = { app: 'The app', discord: 'Discord' };

for (const i of ITEMS) {
  i.by = i.by || [];
  i.names = i.by.filter(Boolean);
  i.from = [];
  if (i.by.length || !i.d) i.from.push('app');
  if (i.d) i.from.push('discord');
  i.asked = Math.max(i.n || 0, i.by.length + (i.d ? 1 : 0));
  i.text = [i.t, i.x, i.w || '', i.names.join(' ')].join(' ').toLowerCase();
}

const $ = (s) => document.querySelector(s);
const esc = (s) => s.replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hit = (s, q) => {
  const e = esc(s);
  if (!q) return e;
  const re = new RegExp('(' + q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&').replace(/&/g, '&amp;') + ')', 'gi');
  return e.replace(re, '<mark>$1</mark>');
};

// What's picked. Sets empty mean "any".
const st = { app: 'all', q: '', status: new Set(), area: new Set(), from: new Set() };

function read() {
  const p = new URLSearchParams(location.search);
  const h = location.hash.slice(1);
  st.app = APPS[p.get('app')] ? p.get('app') : APPS[h] ? h : 'all';
  st.q = p.get('q') || '';
  for (const k of ['status', 'area', 'from']) st[k] = new Set((p.get(k) || '').split(',').filter(Boolean));
}
function write() {
  const p = new URLSearchParams();
  if (st.app !== 'all') p.set('app', st.app);
  if (st.q) p.set('q', st.q);
  for (const k of ['status', 'area', 'from']) if (st[k].size) p.set(k, [...st[k]].join(','));
  const s = p.toString();
  try { history.replaceState(null, '', location.pathname + (s ? '?' + s : '')); } catch {}
}

// Matches everything picked except one filter, so that filter's chips can
// say how many each would leave.
function match(i, skip) {
  const q = st.q.trim().toLowerCase();
  return (st.app === 'all' || i.on.includes(st.app))
    && (!q || i.text.includes(q))
    && (skip === 'status' || !st.status.size || st.status.has(i.s))
    && (skip === 'area' || !st.area.size || st.area.has(i.a))
    && (skip === 'from' || !st.from.size || i.from.some((f) => st.from.has(f)));
}

function chips(el, key, opts, count) {
  el.innerHTML = Object.entries(opts).map(([k, label]) => {
    const n = ITEMS.filter((i) => match(i, key) && count(i, k)).length;
    const on = st[key].has(k);
    return `<button type="button" data-k="${k}" aria-pressed="${on}"${!n && !on ? ' disabled' : ''}>${label} <span class="c">${n}</span></button>`;
  }).join('');
}

function row(i) {
  const q = st.q.trim();
  const tags = i.on.map((p) => `<span class="tag">${APPS[p]}</span>`).join('') + `<span class="tag area">${AREAS[i.a]}</span>`;
  const asked = i.asked > 1 ? `<span class="asked">Asked ${i.asked} times</span>` : '';
  const anon = i.by.length - i.names.length;
  const who = [];
  if (i.names.length) who.push(i.names.map((n) => `<b>${hit(n, q)}</b>`).join(', '));
  if (anon) who.push(anon === 1 && !i.names.length ? 'someone' : `${anon} more`);
  let by = '';
  if (who.length) by = `From ${who.join(' and ')} in the app${i.d ? ', and on Discord' : ''}`;
  else if (i.d) by = 'From Discord';
  const where = i.w ? `<span class="where">${hit(i.w, q)}</span>` : '';
  const need = i.need ? '<span class="need">Tell us the show and episode it happened on</span>' : '';
  return `<li class="item"><div><h3>${hit(i.t, q)}</h3><p>${hit(i.x, q)}</p>${where}${need}${by ? `<span class="by">${by}</span>` : ''}</div><div class="meta"><div class="tags">${tags}</div>${asked}</div></li>`;
}

function draw() {
  const show = ITEMS.filter((i) => match(i));
  let html = '';
  for (const g of GROUPS) {
    const rows = show.filter((i) => i.s === g.id);
    if (!rows.length) continue;
    const m = `<span class="mark ${g.mark}" aria-hidden="true">${MARK[g.id] || ''}</span>`;
    html += `<section class="group${g.id === 'no' || g.id === 'there' ? ' dim' : ''}" id="${g.id}"><h2>${m}${g.name}<span class="n">${rows.length}</span></h2><p class="say">${g.say}</p><ul class="items">${rows.map(row).join('')}</ul></section>`;
  }
  $('#groups').innerHTML = html;
  $('#none').hidden = !!show.length;

  chips($('#f-status'), 'status', Object.fromEntries(GROUPS.map((g) => [g.id, g.name])), (i, k) => i.s === k);
  chips($('#f-area'), 'area', AREAS, (i, k) => i.a === k);
  chips($('#f-from'), 'from', FROM, (i, k) => i.from.includes(k));

  document.querySelectorAll('.seg button').forEach((b) => b.setAttribute('aria-pressed', String(b.dataset.app === st.app)));
  const picked = st.status.size + st.area.size + st.from.size;
  $('#count').hidden = !picked;
  $('#count').textContent = picked;
  $('#clear-q').hidden = !st.q;

  const narrowed = picked || st.q || st.app !== 'all';
  $('#status').innerHTML = `<span><b>${show.length}</b> of ${ITEMS.length} shown</span>`
    + (narrowed ? '<button type="button" id="reset">Clear filters</button>' : '')
    + (narrowed ? '<button type="button" id="share">Copy link to this view</button>' : '');
}

function set(fn) { fn(); write(); draw(); }

document.querySelectorAll('.seg button').forEach((b) => b.addEventListener('click', () => set(() => { st.app = b.dataset.app; })));
$('#q').addEventListener('input', (e) => set(() => { st.q = e.target.value; }));
$('#clear-q').addEventListener('click', () => { $('#q').value = ''; set(() => { st.q = ''; }); $('#q').focus(); });
$('#more').addEventListener('click', () => {
  const open = $('#panel').hidden;
  $('#panel').hidden = !open;
  $('#more').setAttribute('aria-expanded', String(open));
});
for (const key of ['status', 'area', 'from']) {
  $('#f-' + key).addEventListener('click', (e) => {
    const b = e.target.closest('button[data-k]');
    if (!b) return;
    set(() => { const s = st[key]; s.has(b.dataset.k) ? s.delete(b.dataset.k) : s.add(b.dataset.k); });
  });
}
$('#status').addEventListener('click', async (e) => {
  if (e.target.id === 'reset') {
    $('#q').value = '';
    set(() => { st.app = 'all'; st.q = ''; st.status.clear(); st.area.clear(); st.from.clear(); });
  } else if (e.target.id === 'share') {
    const b = e.target;
    try { await navigator.clipboard.writeText(location.href); b.textContent = 'Link copied'; }
    catch { b.textContent = location.href; }
    b.classList.add('copied');
  }
});
const up = $('#up');
addEventListener('scroll', () => { up.hidden = scrollY < 900; }, { passive: true });
up.addEventListener('click', () => scrollTo({ top: 0 }));

read();
$('#q').value = st.q;
if (st.status.size || st.area.size || st.from.size) { $('#panel').hidden = false; $('#more').setAttribute('aria-expanded', 'true'); }
draw();
