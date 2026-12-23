import { feature, geoArea, geoBounds, geoCentroid, geoContains, geoDistance, geoInterpolate, geoOrthographic } from './geo.js';

const $ = (id) => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const still = matchMedia('(prefers-reduced-motion: reduce)').matches;
const narrow = () => innerWidth <= 860;
const clamp = (v, a = 0, b = 1) => Math.min(b, Math.max(a, v));
const mix = (a, b, t) => a + (b - a) * t;
const ease = (t) => (t < 0.5 ? 4 * t ** 3 : 1 - (2 - 2 * t) ** 3 / 2);
const num = (n) => Math.round(n).toLocaleString('en');
const seeded = (n) => () => (n = (n * 16807) % 2147483647) / 2147483647;
const PAPER = '#F3F0EB', RED = '#B01E2C';

const read = (f) => fetch(new URL(f, import.meta.url)).then((r) => r.json());
const [data, topo] = await Promise.all([read('data.json'), read('land.json')]);

/* ── who is where ──
   The server counts countries once a day; the page carries the count from
   when it was built and takes the server's if that's newer. */
const LIVE = 'https://standing-deer-719.convex.cloud/api/query';
let places = data.places, elsewhere = data.elsewhere;
const newer = fetch(LIVE, {
    method: 'POST', headers: { 'content-type': 'application/json' }, signal: AbortSignal.timeout(4000),
    body: JSON.stringify({ path: 'installs:world', args: {}, format: 'json' }),
}).then((r) => r.json()).then(({ value }) => (value?.at > data.at && value.places.length ? value : null)).catch(() => null);

const name = (c) => data.info[c]?.[0] ?? c;
const clockIn = (c, d = new Date()) => {
    const [h, m] = new Intl.DateTimeFormat('en-GB', { timeZone: data.info[c][3], hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(d).split(':');
    return +h + m / 60;
};
const h12 = (h) => `${h % 12 || 12} ${h < 12 ? 'AM' : 'PM'}`;
const say = (t) => { const h = Math.floor(t), m = Math.round((t - h) * 60); return `${h % 12 || 12}:${String(m).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`; };

const land = feature(topo, topo.objects.land).features;
const byId = Object.fromEntries(land.map((f) => [f.id, f]));

// A country without its far-off parts, so France is in Europe and the US has
// no dots in Alaska.
const trims = {};
const main = (c) => trims[c] ??= (() => {
    const g = byId[c]?.geometry;
    if (!g) return null;
    const polys = (g.type === 'Polygon' ? [g.coordinates] : g.coordinates).map((p) => ({ type: 'Polygon', coordinates: [p[0]] }));
    const size = polys.map(geoArea), most = Math.max(...size);
    const keep = polys.filter((_, i) => size[i] > most * 0.22);
    return { rings: keep.map((p) => p.coordinates[0]), shape: { type: 'MultiPolygon', coordinates: keep.map((p) => p.coordinates) } };
})();
const inside = (ring, x, y) => {
    let hit = false;
    for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
        const [ax, ay] = ring[i], [bx, by] = ring[j];
        if ((ay > y) !== (by > y) && x < ((bx - ax) * (y - ay)) / (by - ay) + ax) hit = !hit;
    }
    return hit;
};

// Dots spread evenly inside the country. Nobody's real place is known.
const scatter = (c, n) => {
    const [, lat, lon] = data.info[c], m = main(c), rnd = seeded(c.charCodeAt(0) * 991 + c.charCodeAt(1)), out = [];
    if (!m) {
        for (let i = 0; i < n; i++) { const r = 0.22 * Math.sqrt(i), a = i * 2.4; out.push([lon + r * Math.cos(a), lat + r * Math.sin(a)]); }
        return out;
    }
    const pts = m.rings.flat(), xs = pts.map((p) => p[0]), ys = pts.map((p) => p[1]);
    const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
    const one = () => {
        for (let i = 0; i < 400; i++) {
            const x = mix(x0, x1, rnd()), y = mix(y0, y1, rnd());
            if (m.rings.some((r) => inside(r, x, y))) return [x, y];
        }
        return [lon, lat];
    };
    const squeeze = Math.cos((lat * Math.PI) / 180), tries = n > 800 ? 3 : 12;
    for (let i = 0; i < n; i++) {
        let best = null, far = -1;
        for (let k = 0; k < tries; k++) {
            const p = one();
            let d = Infinity;
            for (const q of out) d = Math.min(d, ((p[0] - q[0]) * squeeze) ** 2 + (p[1] - q[1]) ** 2);
            if (d > far) { far = d; best = p; }
        }
        out.push(best);
    }
    return out;
};

/* ── the globe ── */
const box = $('globe'), cv = box.querySelector('canvas'), cx = cv.getContext('2d'), hat = box.querySelector('.hat'), tip = box.querySelector('.tip'), says = box.querySelector('.says');
const proj = geoOrthographic().clipAngle(90); // only to ask what's under the pointer

// Drawing goes round d3: it re-cuts every outline each frame, 25 ms of it on a
// laptop. Points as vectors need three products each, and one that's round the
// back is laid on the rim, which on a flat ball looks the same.
const vec = ([lon, lat]) => { const a = (lon * Math.PI) / 180, b = (lat * Math.PI) / 180; return [Math.cos(b) * Math.cos(a), Math.cos(b) * Math.sin(a), Math.sin(b)]; };
const ringOf = (pts) => {
    const v = new Float32Array(pts.length * 3), mid = [0, 0, 0];
    pts.forEach((p, i) => { const q = vec(p); v.set(q, i * 3); for (let k = 0; k < 3; k++) mid[k] += q[k]; });
    const len = Math.hypot(...mid) || 1;
    for (let k = 0; k < 3; k++) mid[k] /= len;
    let wide = 0;
    for (let i = 0; i < v.length; i += 3) wide = Math.max(wide, Math.acos(clamp(v[i] * mid[0] + v[i + 1] * mid[1] + v[i + 2] * mid[2], -1, 1)));
    return { v, mid, wide };
};
for (const f of land) f.rings = (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat().map(ringOf);
const span = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const grid = [
    ...span(17, (t) => span(32, (u) => [t * 340 - 180, u * 160 - 80])),
    ...span(14, (t) => span(72, (u) => [u * 360 - 180, t * 140 - 70])),
].map(ringOf);
let E, N, C; // east, north and towards us, for where the globe is turned
const turn = () => {
    const a = (view.lon * Math.PI) / 180, b = (view.lat * Math.PI) / 180;
    E = [-Math.sin(a), Math.cos(a), 0]; N = [-Math.sin(b) * Math.cos(a), -Math.sin(b) * Math.sin(a), Math.cos(b)]; C = vec([view.lon, view.lat]);
};
const trace = ({ v, mid, wide }, k) => {
    // Nothing of it on this side, or none inside what's zoomed in on.
    const off = Math.acos(clamp(mid[0] * C[0] + mid[1] * C[1] + mid[2] * C[2], -1, 1)) - wide;
    if (off > (view.z > 1.02 ? Math.asin(1 / view.z) : Math.PI / 2)) return;
    for (let i = 0; i < v.length; i += 3) {
        const p = v[i], q = v[i + 1], w = v[i + 2];
        let x = p * E[0] + q * E[1], y = p * N[0] + q * N[1] + w * N[2];
        if (p * C[0] + q * C[1] + w * C[2] < 0) { const d = Math.hypot(x, y) || 1; x /= d; y /= d; }
        if (i) cx.lineTo(X + x * k, Y - y * k); else cx.moveTo(X + x * k, Y - y * k);
    }
};
const HOME = { lon: 84, lat: 14, z: 1 };
const view = { ...HOME, lon: still ? HOME.lon : -20 };
let W = 0, H = 0, R = 0, X = 0, Y = 0, dots = [], lit = new Set(), picked = null;

const size = () => {
    const b = box.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1);
    W = b.width; H = b.height;
    cv.width = W * dpr; cv.height = H * dpr;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The hat needs the room over it, the line of words the room under.
    R = Math.min(W * (narrow() ? 0.45 : 0.49), (H - (narrow() ? 44 : 70)) / 2.42);
    X = W / 2; Y = H - (narrow() ? 38 : 62) - R;
    hat.style.width = `${R * 1.02}px`;
    paint();
};

const paint = () => {
    const k = R * view.z;
    turn();
    cx.clearRect(0, 0, W, H);
    cx.save();
    cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fillStyle = '#000'; cx.fill(); cx.clip();
    cx.beginPath(); for (const l of grid) trace(l, k);
    cx.strokeStyle = 'rgb(243 240 235 / .1)'; cx.lineWidth = 1; cx.stroke();
    const draw = (list, fill) => { cx.beginPath(); for (const f of list) for (const r of f.rings) trace(r, k); cx.fillStyle = fill; cx.fill(); cx.strokeStyle = '#000'; cx.lineWidth = 0.9; cx.stroke(); };
    draw(land.filter((f) => !lit.has(f.id)), '#3A3532');
    draw(land.filter((f) => lit.has(f.id) && f.id !== picked), picked ? '#A49E97' : PAPER);
    if (picked && byId[picked]) draw([byId[picked]], PAPER);
    // Smaller as they fill up.
    const r = clamp(R / 175, 1.3, 2.3) * (0.72 + 0.28 * view.z) * clamp(Math.sqrt(1000 / dots.length), 0.45, 1);
    cx.beginPath();
    for (const [, , v] of dots) {
        if (v[0] * C[0] + v[1] * C[1] + v[2] * C[2] < 0.07) continue;
        const x = X + (v[0] * E[0] + v[1] * E[1]) * k, y = Y - (v[0] * N[0] + v[1] * N[1] + v[2] * N[2]) * k;
        if (Math.hypot(x - X, y - Y) < R + r) { cx.moveTo(x + r, y); cx.arc(x, y, r, 0, 7); }
    }
    cx.fillStyle = '#D01F33'; cx.fill();
    cx.restore();
};

// The hat leans against the way the globe turns, then settles.
let lean = 0, leanV = 0, push = 0;
const wear = () => { hat.style.transform = `translate(${X - R * 0.62}px, ${Y - R - R * 0.4}px) rotate(${-7 + lean}deg)`; };

let trip = null, spin = [0, 0], held = false, running = false, prev = 0;
const wake = () => { if (!running) { running = true; prev = performance.now(); requestAnimationFrame(step); } };
const step = (now) => {
    const dt = clamp((now - prev) / 1000, 0.001, 0.04), was = view.lon;
    prev = now;
    if (trip) {
        const t = clamp((now - trip.t0) / trip.ms), k = ease(t);
        [view.lon, view.lat] = trip.way(k);
        view.z = Math.exp(mix(Math.log(trip.from.z), Math.log(trip.to.z), k)) * (1 - trip.dip * Math.sin(Math.PI * k));
        if (t >= 1) trip = null;
    } else if (!held) {
        view.lon += spin[0] * dt; view.lat = clamp(view.lat + spin[1] * dt, -75, 75);
        const drag = Math.exp(-dt * 3); spin[0] *= drag; spin[1] *= drag;
        if (Math.hypot(...spin) < 0.6) spin = [0, 0];
    }
    const turned = ((view.lon - was + 540) % 360) - 180;
    push = mix(push, clamp((turned / dt) * view.z * 0.09, -17, 17), 0.25);
    leanV += ((push - lean) * 130 - leanV * 11) * dt; lean += leanV * dt;
    paint(); wear();
    running = !!trip || held || spin[0] !== 0 || spin[1] !== 0 || Math.abs(lean) > 0.05 || Math.abs(leanV) > 0.4 || Math.abs(push) > 0.05;
    if (running) requestAnimationFrame(step); else { lean = leanV = push = 0; wear(); }
};
const go = (to, ms = 1150) => {
    if (still) { Object.assign(view, to); paint(); return; }
    const a = [view.lon, view.lat], b = [to.lon, to.lat], far = geoDistance(a, b);
    trip = { from: { ...view }, to, way: geoInterpolate(a, b), t0: performance.now(), ms: ms * clamp(0.65 + far / 2.4, 0.65, 1.35), dip: clamp(far * 0.22, 0, 0.42) * (view.z + to.z > 2.4 ? 1 : 0) };
    spin = [0, 0];
    wake();
};

const seats = {};
const seat = (c) => seats[c] ??= (() => {
    const m = main(c);
    if (!m) return { lon: data.info[c][2], lat: data.info[c][1], z: 5 };
    const [lon, lat] = geoCentroid(m.shape), [[w, s], [e, n]] = geoBounds(m.shape);
    const wide = Math.max(geoDistance([lon, lat], [w, s]), geoDistance([lon, lat], [e, n]), 0.05);
    return { lon, lat, z: clamp(0.66 / Math.sin(Math.min(wide, 1.4)), 1.15, 5) };
})();

const buttons = () => document.querySelectorAll('.places button');
const pick = (c) => {
    if (c === picked) return;
    picked = c;
    buttons().forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === c));
    if (c) {
        const n = places.find((p) => p[0] === c)?.[1];
        says.textContent = `${num(n)} in ${/^(United|Nether|Philipp|DR)/.test(name(c)) ? 'the ' : ''}${name(c)}. It’s ${say(clockIn(c))} there.`;
        go(seat(c));
    } else { says.textContent = ''; go(HOME); }
};

const list = $('places'), rest = $('rest'), BIG = 10;
const fillPlaces = () => {
    lit = new Set(places.map(([c]) => c));
    dots = places.flatMap(([c, n]) => scatter(c, n).map((p) => [p, c, vec(p)]));
    const button = ([c, n]) => { const b = el('button', { type: 'button', onclick: () => pick(c) }, name(c), ' ', el('b', { textContent: num(n) })); b.dataset.c = c; b.setAttribute('aria-pressed', c === picked); return b; };
    list.replaceChildren(...places.slice(0, BIG).map((p) => el('li', {}, button(p))));
    rest.replaceChildren(el('h2', { textContent: `And ${places.length - BIG} more` }), ...places.slice(BIG).map(button));
    if (elsewhere) rest.append(el('p', { textContent: `Another ${num(elsewhere)} are in countries with only one or two.` }));
    $('counted').textContent = num(places.reduce((s, p) => s + p[1], elsewhere));
};
fillPlaces();

// The country level with the globe's middle is the one it shows.
let row = null;
const follow = () => {
    const line = innerHeight * (narrow() ? 0.8 : 0.52);
    let c = null;
    for (const b of list.querySelectorAll('button')) if (b.getBoundingClientRect().top < line) c = b.dataset.c;
    if (rest.getBoundingClientRect().top < line) c = null;
    if (c !== row) { row = c; pick(c); }
};
addEventListener('scroll', follow, { passive: true });

let last = null, moved = 0;
cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); held = true; trip = null; spin = [0, 0]; moved = 0; last = [e.clientX, e.clientY, performance.now()]; tip.classList.remove('on'); wake(); });
cv.addEventListener('pointermove', (e) => {
    if (!held) { if (e.pointerType === 'mouse') hover(e); return; }
    const now = performance.now(), k = 57.3 / (R * view.z), dx = e.clientX - last[0], dy = e.clientY - last[1], dt = Math.max(0.008, (now - last[2]) / 1000);
    moved += Math.abs(dx) + Math.abs(dy);
    view.lon -= dx * k; view.lat = clamp(view.lat + dy * k, -75, 75);
    spin = [mix(spin[0], (-dx * k) / dt, 0.4), mix(spin[1], (dy * k) / dt, 0.4)];
    last = [e.clientX, e.clientY, now];
});
const drop = (e) => {
    if (!held) return;
    held = false;
    if (performance.now() - last[2] > 80) spin = [0, 0];
    if (e.type === 'pointerup' && moved < 6) { const c = under(e); spin = [0, 0]; if (c) pick(c); }
};
cv.addEventListener('pointerup', drop);
cv.addEventListener('pointercancel', drop);
cv.addEventListener('pointerleave', () => tip.classList.remove('on'));
cv.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key];
    if (!k) return;
    e.preventDefault();
    go({ lon: view.lon + k[0] / view.z, lat: clamp(view.lat + k[1] / view.z, -75, 75), z: view.z }, 500);
});
const under = (e) => {
    const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    proj.translate([X, Y]).scale(R * view.z).rotate([-view.lon, -view.lat]);
    if (Math.hypot(x - X, y - Y) > R) return null;
    let near = 10, c = null;
    for (const [p, id] of dots) {
        if (geoDistance(p, [view.lon, view.lat]) > 1.5) continue;
        const q = proj(p), d = q ? Math.hypot(q[0] - x, q[1] - y) : 99;
        if (d < near) { near = d; c = id; }
    }
    const at = proj.invert([x, y]);
    return land.find((f) => lit.has(f.id) && geoContains(f, at))?.id ?? c;
};
const hover = (e) => {
    const c = under(e), b = box.getBoundingClientRect();
    tip.classList.toggle('on', !!c);
    cv.style.cursor = c ? 'pointer' : '';
    if (!c) return;
    tip.textContent = `${name(c)} ${num(places.find((p) => p[0] === c)[1])}`;
    tip.style.transform = `translate(${clamp(e.clientX - b.left - tip.offsetWidth / 2, 4, W - tip.offsetWidth - 4)}px, ${e.clientY - b.top - 48}px)`;
};
hat.addEventListener('click', () => hat.classList.add('toss'));
hat.addEventListener('animationend', (e) => { if (e.animationName === 'toss') hat.classList.remove('toss'); });

size(); wear();
follow();
if (!still && !picked) go(HOME, 1500);

/* ── the day ── */
const smooth = (p) => p.reduce((d, b, i) => {
    if (!i) return `M${b[0]} ${b[1]}`;
    const a = p[i - 1], o = p[i - 2] ?? a, n = p[i + 1] ?? b, k = 1 / 6;
    return `${d}C${a[0] + (b[0] - o[0]) * k} ${a[1] + (b[1] - o[1]) * k} ${b[0] - (n[0] - a[0]) * k} ${b[1] - (n[1] - a[1]) * k} ${b[0]} ${b[1]}`;
}, '');
const day = $('day'), FROM = 5, peak = data.hours.indexOf(Math.max(...data.hours));
const drawDay = () => {
    const w = day.clientWidth, small = narrow(), h = small ? 380 : 500, foot = h - 34, top = small ? 150 : 190, most = data.hours[peak];
    day.style.height = `${h}px`; day.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const xAt = (hour) => (((hour - FROM + 24) % 24) / 24) * w, val = (hour) => { const a = Math.floor(hour - 0.5 + 24) % 24, t = (hour - 0.5 + 24) % 1; return mix(data.hours[a], data.hours[(a + 1) % 24], t); };
    const yAt = (v) => foot - (foot - top) * (v / most);
    const pts = Array.from({ length: 49 }, (_, i) => [(i / 48) * w, yAt(val((FROM + i / 2) % 24))]);
    const line = smooth(pts);
    let s = `<defs><clipPath id="under"><path d="${line}L${w} ${foot}L0 ${foot}Z"/></clipPath></defs><path class="fill" d="${line}L${w} ${foot}L0 ${foot}Z"/><rect class="peak" clip-path="url(#under)" x="${xAt(peak)}" width="${w / 24}" height="${foot}"/>`;
    for (const t of small ? [6, 12, 18, 0] : [6, 9, 12, 15, 18, 21, 0, 3]) s += `<text x="${xAt(t)}" y="${h - 8}" text-anchor="middle">${h12(t)}</text>`;
    // One mark for each clock that's showing a different time, biggest first.
    const now = new Date(), clocks = new Map();
    for (const [c, n] of places) { if (!data.info[c]?.[3]) continue; const t = clockIn(c, now), k = t.toFixed(2); const g = clocks.get(k) ?? { t, n: 0, who: [] }; g.n += n; g.who.push(name(c)); clocks.set(k, g); }
    const all = [...clocks.values()].sort((a, b) => b.n - a.n), taken = [];
    let marks = '', labels = '';
    for (const g of all) {
        const x = xAt(g.t), y = yAt(val(g.t)), r = clamp(3 + Math.sqrt(g.n) * 0.62, 5, 14);
        marks += `<circle class="at" cx="${x}" cy="${y}" r="${r}"/>`;
        const words = small || g.who.length === 1 ? g.who[0] : `${g.who[0]}, ${g.who[1]}`, tw = words.length * 8.1 + 14, lx = clamp(x - tw / 2, 0, w - tw);
        for (let lane = 0; lane < (small ? 3 : 5); lane++) {
            const ly = Math.min(y - 30, top - 26) - lane * 27;
            if (ly < 14) break;
            // Neither a label over a label, nor a line through one.
            if (taken.some((q) => (Math.abs(q.ly - ly) < 24 && lx < q.lx + q.tw && lx + tw > q.lx) || (q.ly < ly && q.x > lx - 3 && q.x < lx + tw + 3) || (q.ly > ly && x > q.lx - 3 && x < q.lx + q.tw + 3))) continue;
            taken.push({ x, lx, ly, tw });
            labels += `<line class="stem" x1="${x}" x2="${x}" y1="${ly + 7}" y2="${y - r}"/><text class="who" x="${lx + tw / 2}" y="${ly}" text-anchor="middle">${words}</text>`;
            break;
        }
    }
    day.innerHTML = s + labels + marks;
    const list = new Intl.ListFormat('en'), inIt = places.filter(([c]) => data.info[c]?.[3] && Math.floor(clockIn(c, now)) === peak).map(([c]) => name(c));
    const next = places.map(([c]) => [name(c), (peak - clockIn(c, now) + 24) % 24]).sort((a, b) => a[1] - b[1])[0], mins = Math.round(next[1] * 60);
    const wait = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} minute${mins === 1 ? '' : 's'}`;
    $('now').textContent = inIt.length
        ? `Right now it’s ${h12(peak)} in ${list.format(inIt.length > 5 ? [...inIt.slice(0, 4), `${inIt.length - 4} more countries`] : inIt)}.`
        : `The next country to reach ${h12(peak)} is ${next[0]}, in ${wait}.`;
};

/* ── hours a day ── */
const chart = $('line'), note = document.querySelector('.read'), D = data.days, best = D.indexOf(Math.max(...D));
const date = (i, month = 'long') => { const d = new Date(`${data.d0}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return `${d.getUTCDate()} ${d.toLocaleString('en', { month, timeZone: 'UTC' })}`; };
let lx, ly;
const drawLine = () => {
    const w = chart.clientWidth, h = narrow() ? 320 : 460, foot = h - 32, top = 70;
    chart.style.height = `${h}px`; chart.setAttribute('viewBox', `0 0 ${w} ${h}`);
    lx = (i) => (w * i) / (D.length - 1); ly = (v) => foot - ((foot - top) * v) / D[best];
    const line = smooth(D.map((v, i) => [lx(i), ly(v)]));
    let s = '';
    for (const v of [200, 400, 600]) s += `<line class="grid" x2="${w}" y1="${ly(v)}" y2="${ly(v)}"/><text y="${ly(v) - 7}">${v} hours</text>`;
    s += `<path d="${line}L${w} ${foot}L0 ${foot}Z" fill="${RED}"/><g id="cross" opacity="0"><line y1="${top - 10}" y2="${foot}" stroke="#000" stroke-width="2"/><circle r="7" fill="#000" stroke="${PAPER}" stroke-width="3"/></g>`;
    const every = narrow() ? 22 : 11;
    for (let i = 0; i < D.length - 4; i += every) s += `<text x="${lx(i)}" y="${h - 6}" text-anchor="${i ? 'middle' : 'start'}">${date(i, 'short')}</text>`;
    const end = lx(best) > w * 0.8;
    s += `<circle cx="${lx(best)}" cy="${ly(D[best])}" r="7" fill="#000"/><text class="best" x="${lx(best)}" y="${ly(D[best]) - 40}" text-anchor="${end ? 'end' : 'middle'}">${num(D[best])} hours</text><text x="${lx(best)}" y="${ly(D[best]) - 17}" text-anchor="${end ? 'end' : 'middle'}">on ${date(best)}, the most in one day</text>`;
    chart.innerHTML = s;
};
const point = (e) => {
    const b = chart.getBoundingClientRect(), i = clamp(Math.round(((e.clientX - b.left) / b.width) * (D.length - 1)), 0, D.length - 1), g = $('cross');
    g.setAttribute('opacity', 1); g.setAttribute('transform', `translate(${lx(i)} 0)`); g.lastChild.setAttribute('cy', ly(D[i]));
    note.textContent = `${num(D[i])} hours on ${date(i)}`; note.style.opacity = 1;
    note.style.transform = `translate(${clamp(lx(i) - note.offsetWidth / 2, 0, b.width - note.offsetWidth)}px, ${Math.max(0, ly(D[i]) - 62)}px)`;
};
chart.addEventListener('pointermove', point);
chart.addEventListener('pointerdown', point);
chart.addEventListener('pointerleave', () => { $('cross').setAttribute('opacity', 0); note.style.opacity = 0; });

/* ── shows ── */
const art = (id) => { const i = data.top.findIndex((s) => s[2] === id); return i < 0 ? null : new URL(`../../images/world/${i}.webp`, import.meta.url).href; };
$('posters').append(...data.top.map(([title, n, id]) => {
    const li = el('li', { title }, el('div', { className: 'bar' }, el('b', { textContent: num(n) }), el('img', { src: art(id), alt: '', loading: 'lazy' })), el('span', { textContent: title }));
    li.style.setProperty('--n', n / data.top[0][1]);
    return li;
}));

const race = document.querySelector('.race'), lanes = $('lanes'), ends = $('ends');
let chosen = null;
const choose = (i) => {
    chosen = chosen === i ? null : i;
    race.classList.toggle('pick', chosen !== null);
    lanes.querySelectorAll('g').forEach((g) => g.classList.toggle('on', +g.dataset.i === chosen));
    ends.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.i === chosen));
};
const drawRace = () => {
    const w = lanes.clientWidth, h = lanes.clientHeight, x = (i) => 34 + ((w - 46) * i) / (data.weeks - 1), y = (p) => 22 + ((h - 74) * (p - 1)) / 9;
    lanes.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let s = '';
    for (let p = 1; p <= 10; p++) s += `<text y="${y(p) + 5}">${p}</text>`;
    for (let i = 0; i < data.weeks; i++) if (!narrow() || i % 3 === 0) s += `<text x="${x(i)}" y="${h - 8}" text-anchor="middle">${date(i * 7, 'short')}</text>`;
    [...data.race.keys()].reverse().forEach((k) => {
        const [, at] = data.race[k];
        let d = '', c = '', was = 0;
        at.forEach((p, i) => {
            if (p) {
                const m = (x(i - 1) + x(i)) / 2;
                d += was ? `C${m} ${y(was)} ${m} ${y(p)} ${x(i)} ${y(p)}` : `M${x(i)} ${y(p)}`;
                c += `<circle cx="${x(i)}" cy="${y(p)}" r="${k < 2 ? 7 : 5}"/>`;
            }
            was = p;
        });
        s += `<g data-i="${k}" class="${['lead', 'next'][k] ?? ''}"><path d="${d}"/>${c}</g>`;
    });
    lanes.innerHTML = s;
    ends.replaceChildren(...data.race.map(([title, at, id], k) => {
        const p = at.at(-1);
        if (!p || !art(id)) return '';
        const b = el('button', { type: 'button', title, className: k < 2 ? 'top' : '', onclick: () => choose(k) }, el('img', { src: art(id), alt: '' }), el('span', { textContent: title }));
        b.style.top = `${y(p)}px`; b.dataset.i = k; b.setAttribute('aria-pressed', false);
        return el('li', {}, b);
    }));
    chosen = null; race.classList.remove('pick');
};

$('genres').append(...data.genres.map(([g, p]) => { const i = el('i', { textContent: `${p}%` }); i.style.setProperty('--n', p); return el('li', {}, g, i); }));

/* ── everyone ── */
const crowd = $('crowd'), pen = crowd.getContext('2d');
let us = [], over = -1, xOf;
const layCrowd = () => {
    const w = crowd.clientWidth, h = crowd.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), r = narrow() ? 2.3 : 4.4, gap = r * 2 + 1.5, mid = (h - 34) / 2, rnd = seeded(11);
    crowd.width = w * dpr; crowd.height = h * dpr; pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lo = Math.log(0.28), hi = Math.log(Math.max(...data.people) * 1.1);
    xOf = (v) => 12 + ((w - 24) * (Math.log(clamp(v, 0.28, 1e5)) - lo)) / (hi - lo);
    // Short watchers come in whole episodes, so they're spread a little or
    // they'd stand in columns.
    const q = data.people.map((v) => ({ v, x: xOf(v * Math.exp((rnd() + rnd() + rnd() - 1.5) * (v < 4 ? 0.42 : 0.16))) })).sort((a, b) => a.x - b.x);
    us = [];
    for (const d of q) {
        const near = [], at = [0];
        for (let i = us.length - 1; i >= 0 && d.x - us[i].x < gap; i--) near.push(us[i]);
        for (const n of near) { const k = Math.sqrt(gap * gap - (d.x - n.x) ** 2); at.push(n.o + k, n.o - k); }
        at.sort((a, b) => Math.abs(a) - Math.abs(b));
        d.o = at.find((o) => near.every((n) => (d.x - n.x) ** 2 + (o - n.o) ** 2 >= gap * gap - 0.01)) ?? 0;
        us.push(d);
    }
    const k = Math.min(1, (mid - r - 2) / Math.max(...us.map((d) => Math.abs(d.o))));
    us.forEach((d) => { d.y = mid + d.o * k; d.r = r; });
    drawCrowd();
};
const drawCrowd = () => {
    const w = crowd.clientWidth, h = crowd.clientHeight;
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = PAPER; pen.font = '15px Zen, sans-serif'; pen.textAlign = 'center';
    for (const [v, t, wide] of [[0.5, '30 min'], [2, '2 h', 1], [7, '7 h'], [24, '1 day'], [72, '3 days', 1], [240, '10 days'], [720, '30 days', 1]]) if (!wide || !narrow()) pen.fillText(t, clamp(xOf(v), 24, w - 28), h - 8);
    us.forEach((d, i) => { pen.globalAlpha = over >= 0 && i !== over ? 0.5 : 1; pen.beginPath(); pen.arc(d.x, d.y, i === over ? d.r + 4 : d.r, 0, 7); pen.fill(); });
    pen.globalAlpha = 1;
    if (over < 0) return;
    const d = us[over], t = d.v < 1 ? `${Math.max(1, Math.round(d.v * 60))} minutes` : `${num(d.v)} hour${Math.round(d.v) === 1 ? '' : 's'}`;
    pen.font = '700 16px Zen, sans-serif';
    const tw = pen.measureText(t).width + 26, tx = clamp(d.x - tw / 2, 0, w - tw), ty = Math.max(0, d.y - 52);
    pen.fillStyle = '#000'; pen.beginPath(); pen.roundRect(tx, ty, tw, 34, 17); pen.fill();
    pen.fillStyle = PAPER; pen.fillText(t, tx + tw / 2, ty + 23);
};
const feel = (e) => {
    const b = crowd.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    let near = 500, i = -1;
    us.forEach((d, k) => { const q = (d.x - x) ** 2 + (d.y - y) ** 2; if (q < near) { near = q; i = k; } });
    if (i !== over) { over = i; drawCrowd(); }
};
crowd.addEventListener('pointermove', feel);
crowd.addEventListener('pointerdown', feel);
crowd.addEventListener('pointerleave', () => { over = -1; drawCrowd(); });

const charts = () => { drawDay(); drawLine(); drawRace(); layCrowd(); };
charts();
document.fonts?.ready.then(charts);
let wide = innerWidth;
new ResizeObserver(() => { size(); wear(); if (innerWidth !== wide) { wide = innerWidth; charts(); } }).observe(box);
setInterval(() => { if (!document.hidden) drawDay(); }, 60_000);

newer.then((v) => {
    if (!v) return;
    places = v.places.map((p) => [p.country, p.n]).filter(([c]) => data.info[c]);
    elsewhere = v.elsewhere + v.places.reduce((s, p) => s + (data.info[p.country] ? 0 : p.n), 0);
    fillPlaces(); paint(); drawDay();
});
