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
const PAPER = '#F3F0EB';
document.documentElement.classList.add('js');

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
const box = $('globe'), cv = box.querySelector('canvas'), cx = cv.getContext('2d'), hat = box.querySelector('.hat'), tip = box.querySelector('.tip'), says = $('says');
const proj = geoOrthographic().clipAngle(90); // only to ask what's under the pointer

// Drawing goes round d3: it re-cuts every outline each frame, 25 ms of it on a
// laptop. Points as vectors need three products each, and one that's round the
// back is laid on the rim, which from here looks the same.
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
const ringsOf = (f) => (f.geometry.type === 'Polygon' ? [f.geometry.coordinates] : f.geometry.coordinates).flat().map(ringOf);
const coarse = land.map((f) => [f.id, ringsOf(f)]);
// The close-up coast: three times the points, fetched once the page is up and
// drawn only while zoomed in.
let fine = null;
const span = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
const grid = [
    ...span(11, (t) => span(32, (u) => [t * 330 - 180, u * 160 - 80])),
    ...span(6, (t) => span(72, (u) => [u * 360 - 180, t * 120 - 60])),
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
const HOME = { lon: 82, lat: 16, z: 1 };
const view = { ...HOME, lon: still ? HOME.lon : 20 };
let W = 0, H = 0, R = 0, X = 0, Y = 0, dots = [], lit = new Set(), picked = null, glow = 0, sea, shade, rim, spark;

const size = () => {
    const b = box.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio || 1), foot = 74;
    W = b.width; H = b.height;
    cv.width = W * dpr; cv.height = H * dpr;
    cx.setTransform(dpr, 0, 0, dpr, 0, 0);
    // The hat needs the room over it, the words the room under.
    R = Math.min(W * (narrow() ? 0.43 : 0.47), (H - foot - 14) / 2.4);
    X = W / 2; Y = H - foot - R - Math.max(0, (H - foot - R * 2.4) / 2);
    hat.style.width = `${R * 0.94}px`;
    const wash = (x, y, r, stops) => { const g = cx.createRadialGradient(x, y, 0, x, y, r); stops.forEach(([at, c]) => g.addColorStop(at, c)); return g; };
    // Light from the upper left: the sea, then a shadow over sea and land.
    sea = wash(X - R * 0.35, Y - R * 0.4, R * 1.6, [[0, '#2A2320'], [0.55, '#151110'], [1, '#080606']]);
    shade = wash(X - R * 0.35, Y - R * 0.4, R * 1.62, [[0.3, 'rgb(8 4 4 / 0)'], [0.75, 'rgb(8 4 4 / .38)'], [1, 'rgb(8 4 4 / .78)']]);
    rim = wash(X, Y, R, [[0.86, 'rgb(255 214 200 / 0)'], [0.97, 'rgb(255 190 175 / .1)'], [1, 'rgb(255 205 190 / .3)']]);
    // One light, drawn once and stamped.
    const s = 48, c = document.createElement('canvas');
    c.width = c.height = s;
    const p = c.getContext('2d'), g = p.createRadialGradient(s / 2, s / 2, 0, s / 2, s / 2, s / 2);
    [[0, 'rgb(255 250 240)'], [0.2, 'rgb(255 243 228)'], [0.28, 'rgb(255 200 170 / .5)'], [0.6, 'rgb(255 130 110 / .12)'], [1, 'rgb(255 110 95 / 0)']].forEach(([at, k]) => g.addColorStop(at, k));
    p.fillStyle = g; p.fillRect(0, 0, s, s);
    spark = c;
    paint();
};

const paint = () => {
    const k = R * view.z, map = view.z > 1.25 && fine ? fine : coarse;
    turn();
    cx.clearRect(0, 0, W, H);
    // The globe's shadow on the red.
    const under = cx.createRadialGradient(X, Y + R * 0.08, R * 0.9, X, Y + R * 0.08, Math.min(R * 1.16, W / 2));
    under.addColorStop(0, 'rgb(60 4 12 / .5)'); under.addColorStop(1, 'rgb(60 4 12 / 0)');
    cx.fillStyle = under; cx.fillRect(0, 0, W, H);
    cx.save();
    cx.beginPath(); cx.arc(X, Y, R, 0, 7); cx.fillStyle = sea; cx.fill(); cx.clip();
    cx.beginPath(); for (const l of grid) trace(l, k);
    cx.strokeStyle = 'rgb(243 240 235 / .055)'; cx.lineWidth = 1; cx.stroke();
    const draw = (test, fill) => {
        cx.beginPath();
        for (const [id, rings] of map) if (test(id)) for (const r of rings) trace(r, k);
        cx.fillStyle = fill; cx.fill(); cx.strokeStyle = 'rgb(12 8 7 / .8)'; cx.lineWidth = 0.8; cx.lineJoin = 'round'; cx.stroke();
    };
    draw((c) => !lit.has(c), '#3B3431');
    draw((c) => lit.has(c) && c !== picked, '#6A5D57');
    if (picked) draw((c) => c === picked, '#BE2838');
    cx.fillStyle = shade; cx.fillRect(X - R, Y - R, R * 2, R * 2);
    // The hat's shadow falls on what's under it.
    const cap = cx.createRadialGradient(0, 0, 0, 0, 0, R * 0.52);
    cap.addColorStop(0, 'rgb(0 0 0 / .75)'); cap.addColorStop(1, 'rgb(0 0 0 / 0)');
    cx.save(); cx.translate(X - R * 0.1, Y - R * 0.86); cx.rotate(-0.12); cx.scale(1, 0.42); cx.fillStyle = cap; cx.fillRect(-R, -R, R * 2, R * 2); cx.restore();
    // Smaller as they fill up.
    const r = clamp(R / 66, 3, 5) * (0.55 + 0.45 * view.z) * clamp(Math.sqrt(1000 / dots.length), 0.5, 1);
    for (const [, c, v, born] of dots) {
        const face = v[0] * C[0] + v[1] * C[1] + v[2] * C[2];
        if (face < 0.04) continue;
        const on = clamp((glow - born) * 3), x = X + (v[0] * E[0] + v[1] * E[1]) * k, y = Y - (v[0] * N[0] + v[1] * N[1] + v[2] * N[2]) * k;
        if (!on || Math.hypot(x - X, y - Y) > R + r) continue;
        cx.globalAlpha = on * clamp(face * 3.4) * (picked && c !== picked ? 0.5 : 1);
        const d = r * (1 + 0.9 * (1 - on));
        cx.drawImage(spark, x - d, y - d, d * 2, d * 2);
    }
    cx.globalAlpha = 1;
    // Too small to see turn red, so it gets a ring.
    if (picked && !main(picked) && dots.length) {
        const v = vec([data.info[picked][2], data.info[picked][1]]);
        cx.beginPath(); cx.arc(X + (v[0] * E[0] + v[1] * E[1]) * k, Y - (v[0] * N[0] + v[1] * N[1] + v[2] * N[2]) * k, 20, 0, 7);
        cx.strokeStyle = '#FF6B73'; cx.lineWidth = 2; cx.stroke();
    }
    cx.fillStyle = rim; cx.fillRect(X - R, Y - R, R * 2, R * 2);
    cx.restore();
};

// The hat leans against the way the globe turns, then settles.
let lean = 0, leanV = 0, push = 0;
const wear = () => { hat.style.transform = `translate(${X - R * 0.56}px, ${Y - R * 1.37}px) rotate(${-7 + lean}deg)`; };

// Left alone it drifts, slowly, and only while somebody can see it.
const DRIFT = still ? 0 : 3.2;
let trip = null, spin = [0, 0], held = false, running = false, prev = 0, seen = true, near = false, slow = 0;
const wake = () => { if (!running) { running = true; prev = performance.now(); requestAnimationFrame(step); } };
const step = (now) => {
    const dt = clamp((now - prev) / 1000, 0.001, 0.04), was = view.lon, idle = !trip && !held && !picked && !near;
    prev = now;
    glow = Math.min(2, glow + dt);
    if (trip) {
        const t = clamp((now - trip.t0) / trip.ms), k = ease(t);
        [view.lon, view.lat] = trip.way(k);
        view.z = Math.exp(mix(Math.log(trip.from.z), Math.log(trip.to.z), k)) * (1 - trip.dip * Math.sin(Math.PI * k));
        if (t >= 1) trip = null;
    } else if (!held) {
        slow = mix(slow, idle ? DRIFT : 0, 1 - Math.exp(-dt * 2));
        view.lon += (spin[0] + slow) * dt; view.lat = clamp(view.lat + spin[1] * dt, -75, 75);
        const drag = Math.exp(-dt * 2.6); spin[0] *= drag; spin[1] *= drag;
        if (Math.hypot(...spin) < 0.4) spin = [0, 0];
    }
    const turned = ((view.lon - was + 540) % 360) - 180;
    push = mix(push, clamp((turned / dt) * view.z * 0.07, -13, 13), 0.2);
    leanV += ((push - lean) * 110 - leanV * 12) * dt; lean += leanV * dt;
    paint(); wear();
    running = seen && !document.hidden && (!!trip || held || glow < 2 || (idle && DRIFT > 0) || slow > 0.05 || spin[0] !== 0 || spin[1] !== 0 || Math.abs(lean) > 0.05 || Math.abs(leanV) > 0.4 || Math.abs(push) > 0.05);
    if (running) requestAnimationFrame(step);
};
const watch = new IntersectionObserver((e) => { seen = e[0].isIntersecting; if (seen) wake(); });
watch.observe(box);
document.addEventListener('visibilitychange', wake);
const go = (to, ms = 1300) => {
    if (still) { Object.assign(view, to); paint(); return; }
    const a = [view.lon, view.lat], b = [to.lon, to.lat], far = geoDistance(a, b);
    trip = { from: { ...view }, to, way: far < 1e-6 ? () => b : geoInterpolate(a, b), t0: performance.now(), ms: ms * clamp(0.65 + far / 2.4, 0.65, 1.35), dip: clamp(far * 0.12, 0, 0.24) * (view.z + to.z > 2.4 ? 1 : 0) };
    spin = [0, 0]; slow = 0;
    wake();
};

// Close enough to know the country, far enough that it's still a globe.
const seats = {};
const seat = (c) => seats[c] ??= (() => {
    const m = main(c);
    if (!m) return { lon: data.info[c][2], lat: data.info[c][1], z: 2.3 };
    const [lon, lat] = geoCentroid(m.shape), [[w, s], [e, n]] = geoBounds(m.shape);
    const wide = Math.max(geoDistance([lon, lat], [w, s]), geoDistance([lon, lat], [e, n]), 0.05);
    return { lon, lat, z: clamp(0.5 / Math.sin(Math.min(wide, 1.4)), 1.1, 2.3) };
})();

const list = $('places'), more = $('more'), FEW = 10;
let all = false, turnOver = 0;
const tell = (a, b) => {
    const put = () => { says.firstElementChild.textContent = a; says.lastElementChild.textContent = b; says.classList.remove('off'); };
    clearTimeout(turnOver);
    if (!says.textContent.trim() || still) { put(); return; }
    says.classList.add('off'); turnOver = setTimeout(put, 200);
};
const pick = (c) => {
    picked = c === picked ? null : c;
    list.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', b.dataset.c === picked));
    if (picked) {
        const n = places.find((p) => p[0] === c)[1];
        tell(name(c), `${num(n)} lights${data.info[c][3] ? `, and it’s ${say(clockIn(c))} there` : ''}`);
        go(seat(c));
        const b = box.getBoundingClientRect();
        if (b.top < -b.height * 0.3) box.scrollIntoView({ behavior: still ? 'auto' : 'smooth', block: 'center' });
    } else { hint(); go({ lon: view.lon, lat: HOME.lat, z: 1 }); }
};
const hint = () => tell('', 'Drag the globe, or pick a country');
const fillPlaces = () => {
    lit = new Set(places.map(([c]) => c));
    const rnd = seeded(77);
    dots = places.flatMap(([c, n]) => scatter(c, n).map((p) => [p, c, vec(p), 0.25 + rnd() * 1.2]));
    showPlaces();
    $('counted').textContent = num(places.reduce((s, p) => s + p[1], elsewhere));
};
const showPlaces = () => {
    list.replaceChildren(...places.slice(0, all ? undefined : FEW).map(([c, n], i) => {
        const b = el('button', { type: 'button', onclick: () => pick(c) }, el('span', { textContent: name(c) }), el('b', { textContent: num(n) }));
        b.dataset.c = c; b.setAttribute('aria-pressed', c === picked);
        return el('li', { className: i >= FEW ? 'new' : '' }, b);
    }));
    more.hidden = places.length <= FEW;
    more.textContent = all ? 'Show fewer' : `Show all ${places.length} countries`;
    more.setAttribute('aria-expanded', all);
    if (all && elsewhere) more.textContent += `. ${num(elsewhere)} more are in countries with only one or two`;
};
more.onclick = () => { all = !all; showPlaces(); };
fillPlaces(); hint();

let last = null, moved = 0;
cv.addEventListener('pointerdown', (e) => { cv.setPointerCapture(e.pointerId); held = true; trip = null; spin = [0, 0]; slow = 0; moved = 0; last = [e.clientX, e.clientY, performance.now()]; tip.classList.remove('on'); wake(); });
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
    if (e.type === 'pointerup' && moved < 6) { const c = under(e); spin = [0, 0]; if (c || picked) pick(c ?? picked); }
    wake();
};
cv.addEventListener('pointerup', drop);
cv.addEventListener('pointercancel', drop);
cv.addEventListener('pointerleave', () => { tip.classList.remove('on'); near = false; wake(); });
cv.addEventListener('keydown', (e) => {
    const k = { ArrowLeft: [-20, 0], ArrowRight: [20, 0], ArrowUp: [0, 12], ArrowDown: [0, -12] }[e.key];
    if (!k) return;
    e.preventDefault();
    go({ lon: view.lon + k[0] / view.z, lat: clamp(view.lat + k[1] / view.z, -75, 75), z: view.z }, 500);
});
const under = (e) => {
    const b = cv.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    if (Math.hypot(x - X, y - Y) > R) return null;
    proj.translate([X, Y]).scale(R * view.z).rotate([-view.lon, -view.lat]);
    let close = 12, c = null;
    turn();
    for (const [, id, v] of dots) {
        if (v[0] * C[0] + v[1] * C[1] + v[2] * C[2] < 0.07) continue;
        const k = R * view.z, d = Math.hypot(X + (v[0] * E[0] + v[1] * E[1]) * k - x, Y - (v[0] * N[0] + v[1] * N[1] + v[2] * N[2]) * k - y);
        if (d < close) { close = d; c = id; }
    }
    const at = proj.invert([x, y]);
    return land.find((f) => lit.has(f.id) && geoContains(f, at))?.id ?? c;
};
const hover = (e) => {
    const b = box.getBoundingClientRect(), c = under(e);
    near = Math.hypot(e.clientX - b.left - X, e.clientY - b.top - Y) < R;
    tip.classList.toggle('on', !!c);
    cv.style.cursor = c ? 'pointer' : '';
    if (!c) return;
    tip.textContent = `${name(c)}, ${num(places.find((p) => p[0] === c)[1])}`;
    tip.style.transform = `translate(${clamp(e.clientX - b.left - tip.offsetWidth / 2, 4, W - tip.offsetWidth - 4)}px, ${e.clientY - b.top - 44}px)`;
};
hat.addEventListener('click', () => hat.classList.add('toss'));
hat.addEventListener('animationend', (e) => { if (e.animationName === 'toss') hat.classList.remove('toss'); });

if (still) glow = 2;
size(); wear();
if (!still) go(HOME, 2000);
read('fine.json').then((t) => { fine = feature(t, t.objects.land).features.map((f) => [f.id, ringsOf(f)]); wake(); }).catch(() => {});

/* ── charts ── */
const smooth = (p) => p.reduce((d, b, i) => {
    if (!i) return `M${b[0]} ${b[1]}`;
    const a = p[i - 1], o = p[i - 2] ?? a, n = p[i + 1] ?? b, k = 1 / 6;
    return `${d}C${a[0] + (b[0] - o[0]) * k} ${a[1] + (b[1] - o[1]) * k} ${b[0] - (n[0] - a[0]) * k} ${b[1] - (n[1] - a[1]) * k} ${b[0]} ${b[1]}`;
}, '');
const fall = (id, from, to) => `<linearGradient id="${id}" gradientUnits="userSpaceOnUse" x1="0" x2="0" y1="${from}" y2="${to}"><stop stop-color="#D93342" stop-opacity=".62"/><stop offset="1" stop-color="#B01E2C" stop-opacity=".04"/></linearGradient>`;
const drawn = new IntersectionObserver((es) => es.forEach((e) => { if (e.isIntersecting) { e.target.classList.add('in'); drawn.unobserve(e.target); } }), { threshold: 0.3 });
document.querySelectorAll('.draw').forEach((e) => drawn.observe(e));

const day = $('day'), FROM = 5, peak = data.hours.indexOf(Math.max(...data.hours));
const drawDay = () => {
    const w = day.clientWidth, small = narrow(), h = small ? 330 : 400, foot = h - 32, top = small ? 118 : 128, most = data.hours[peak];
    day.style.height = `${h}px`; day.setAttribute('viewBox', `0 0 ${w} ${h}`);
    const xAt = (hour) => (((hour - FROM + 24) % 24) / 24) * w, val = (hour) => { const a = Math.floor(hour - 0.5 + 24) % 24, t = (hour - 0.5 + 24) % 1; return mix(data.hours[a], data.hours[(a + 1) % 24], t); };
    const yAt = (v) => foot - (foot - top) * (v / most);
    const line = smooth(Array.from({ length: 49 }, (_, i) => [(i / 48) * w, yAt(val((FROM + i / 2) % 24))])), area = `${line}L${w} ${foot}L0 ${foot}Z`;
    let s = `<defs>${fall('dusk', top, foot)}<clipPath id="under"><path d="${area}"/></clipPath></defs><path d="${area}" fill="url(#dusk)"/><rect clip-path="url(#under)" x="${xAt(peak)}" width="${w / 24}" height="${foot}" fill="#E5404E" opacity=".55"/><path class="curve" d="${line}"/><line class="rule" x2="${w}" y1="${foot}" y2="${foot}"/>`;
    for (const t of small ? [6, 12, 18, 0] : [6, 9, 12, 15, 18, 21, 0, 3]) s += `<text x="${xAt(t)}" y="${h - 8}" text-anchor="middle">${h12(t)}</text>`;
    // One mark for each clock that's showing a different time, biggest first.
    const now = new Date(), clocks = new Map();
    for (const [c, n] of places) { if (!data.info[c]?.[3]) continue; const t = clockIn(c, now), k = t.toFixed(2); const g = clocks.get(k) ?? { t, n: 0, who: [] }; g.n += n; g.who.push(name(c)); clocks.set(k, g); }
    const taken = [];
    let marks = '', labels = '';
    for (const g of [...clocks.values()].sort((a, b) => b.n - a.n)) {
        const x = xAt(g.t), y = yAt(val(g.t)), r = clamp(2.4 + Math.sqrt(g.n) * 0.4, 4, 9);
        marks += `<circle class="at" cx="${x}" cy="${y}" r="${r}"/>`;
        const words = g.who[0], tw = words.length * 7.8 + 10, lx = clamp(x - tw / 2, 0, w - tw);
        for (let lane = 0; lane < 3; lane++) {
            const ly = Math.min(y - 24, top + 46) - lane * 25;
            if (ly < 14) break;
            // Neither a label over a label, nor a line through one.
            if (taken.some((q) => (Math.abs(q.ly - ly) < 22 && lx < q.lx + q.tw && lx + tw > q.lx) || (q.ly < ly && q.x > lx - 3 && q.x < lx + tw + 3) || (q.ly > ly && x > q.lx - 3 && x < q.lx + q.tw + 3))) continue;
            // Nor one lying on the curve.
            if (Math.min(...[lx, lx + tw / 2, lx + tw].map((q) => yAt(val(((q / w) * 24 + FROM) % 24)))) < ly + 8) continue;
            taken.push({ x, lx, ly, tw });
            labels += `<line class="stem" x1="${x}" x2="${x}" y1="${ly + 6}" y2="${y - r - 2}"/><text class="strong" x="${lx + tw / 2}" y="${ly}" text-anchor="middle">${words}</text>`;
            break;
        }
    }
    day.innerHTML = s + labels + marks;
    const inIt = places.filter(([c]) => data.info[c]?.[3] && Math.floor(clockIn(c, now)) === peak).map(([c]) => name(c));
    const next = places.filter(([c]) => data.info[c]?.[3]).map(([c]) => [name(c), (peak - clockIn(c, now) + 24) % 24]).sort((a, b) => a[1] - b[1])[0], mins = Math.round(next[1] * 60);
    const wait = mins >= 60 ? `${Math.floor(mins / 60)} h ${mins % 60} min` : `${mins} minute${mins === 1 ? '' : 's'}`;
    $('now').textContent = inIt.length
        ? `Right now it’s ${h12(peak)} in ${new Intl.ListFormat('en-GB').format(inIt.length > 4 ? [...inIt.slice(0, 3), `${inIt.length - 3} more`] : inIt)}.`
        : `${next[0]} gets there in ${wait}.`;
};

const chart = $('line'), D = data.days, best = D.indexOf(Math.max(...D));
const date = (i, month = 'long') => { const d = new Date(`${data.d0}T12:00:00Z`); d.setUTCDate(d.getUTCDate() + i); return `${d.getUTCDate()} ${d.toLocaleString('en', { month, timeZone: 'UTC' })}`; };
let lx, ly;
// The words over the line: the record, until a finger or mouse asks about a day.
const mark = (i) => {
    const w = chart.clientWidth, x = lx(i), side = x > w - 120 ? 'end' : x < 120 ? 'start' : 'middle', g = $('cross');
    g.innerHTML = `<line x1="${x}" x2="${x}" y1="44" y2="${ly(D[i])}" class="stem"/><circle class="at" cx="${x}" cy="${ly(D[i])}" r="6"/><text x="${x}" y="14" text-anchor="${side}" class="strong" style="font-size:17px">${num(D[i])} hours</text><text x="${x}" y="34" text-anchor="${side}">${date(i)}${i === best ? ', the record' : ''}</text>`;
};
const drawLine = () => {
    const w = chart.clientWidth, h = narrow() ? 300 : 390, foot = h - 32, top = 62;
    chart.style.height = `${h}px`; chart.setAttribute('viewBox', `0 0 ${w} ${h}`);
    lx = (i) => (w * i) / (D.length - 1); ly = (v) => foot - ((foot - top) * v) / D[best];
    const line = smooth(D.map((v, i) => [lx(i), ly(v)]));
    let s = `<defs>${fall('rise', top, foot)}</defs>`;
    for (const v of [200, 400, 600]) s += `<line class="rule" x2="${w}" y1="${ly(v)}" y2="${ly(v)}"/><text y="${ly(v) - 7}">${v}</text>`;
    s += `<path d="${line}L${w} ${foot}L0 ${foot}Z" fill="url(#rise)"/><path class="curve" d="${line}"/><line class="rule" x2="${w}" y1="${foot}" y2="${foot}"/>`;
    for (let i = 0; i < D.length - 4; i += narrow() ? 22 : 11) s += `<text x="${lx(i)}" y="${h - 8}" text-anchor="${i ? 'middle' : 'start'}">${date(i, 'short')}</text>`;
    chart.innerHTML = `${s}<g id="cross"></g>`;
    mark(best);
};
const point = (e) => { const b = chart.getBoundingClientRect(); mark(clamp(Math.round(((e.clientX - b.left) / b.width) * (D.length - 1)), 0, D.length - 1)); };
chart.addEventListener('pointermove', point);
chart.addEventListener('pointerdown', point);
chart.addEventListener('pointerleave', () => mark(best));

/* ── shows ── */
const art = (id) => { const i = data.top.findIndex((s) => s[2] === id); return i < 0 ? null : new URL(`../../images/world/${i}.webp`, import.meta.url).href; };
$('posters').append(...data.top.map(([title, n, id]) => el('li', { title },
    el('div', { className: 'art' }, el('img', { src: art(id), alt: '', loading: 'lazy' })), el('h3', { textContent: title }), el('p', { textContent: `${num(n)} people` }))));

const race = document.querySelector('.race'), lanes = $('lanes'), ends = $('ends'), LANES = 8;
let chosen = null;
const choose = (i) => {
    chosen = chosen === i ? null : i;
    race.classList.toggle('pick', chosen !== null);
    lanes.querySelectorAll('g').forEach((g) => g.classList.toggle('on', +g.dataset.i === chosen));
    ends.querySelectorAll('button').forEach((b) => b.setAttribute('aria-pressed', +b.dataset.i === chosen));
};
const drawRace = () => {
    const w = lanes.clientWidth, h = lanes.clientHeight, x = (i) => 32 + ((w - 40) * i) / (data.weeks - 1), y = (p) => 22 + ((h - 70) * (p - 1)) / (LANES - 1);
    lanes.setAttribute('viewBox', `0 0 ${w} ${h}`);
    let s = '';
    for (let p = 1; p <= LANES; p++) s += `<text y="${y(p) + 5}">${p}</text>`;
    for (let i = 0; i < data.weeks; i++) if (!narrow() || i % 3 === 0) s += `<text x="${x(i)}" y="${h - 6}" text-anchor="middle">${date(i * 7, 'short')}</text>`;
    [...data.race.keys()].reverse().forEach((k) => {
        const at = data.race[k][1].map((p) => (p > LANES ? 0 : p));
        let d = '', c = '', was = 0;
        at.forEach((p, i) => {
            if (p) {
                const m = (x(i - 1) + x(i)) / 2;
                d += was ? `C${m} ${y(was)} ${m} ${y(p)} ${x(i)} ${y(p)}` : `M${x(i)} ${y(p)}`;
                c += `<circle cx="${x(i)}" cy="${y(p)}" r="${k < 2 ? 4.5 : 3}"/>`;
            }
            was = p;
        });
        s += `<g data-i="${k}" class="${['lead', 'next'][k] ?? ''}"><path d="${d}"/>${c}</g>`;
    });
    lanes.innerHTML = s;
    ends.replaceChildren(...data.race.flatMap(([title, at, id], k) => {
        const p = at.at(-1);
        if (!p || p > LANES || !art(id)) return [];
        const b = el('button', { type: 'button', title, className: k < 2 ? 'top' : '', onclick: () => choose(k) }, el('img', { src: art(id), alt: '' }), el('span', { textContent: title }));
        b.style.top = `${y(p)}px`; b.dataset.i = k; b.setAttribute('aria-pressed', false);
        return el('li', {}, b);
    }));
    chosen = null; race.classList.remove('pick');
};

$('genres').append(...data.genres.map(([g, p]) => { const i = el('i'); i.style.setProperty('--n', p); return el('li', {}, g, i, el('b', { textContent: `${p}%` })); }));
$('hundred').append(...Array.from({ length: 100 }, (_, i) => el('i', { className: i < +$('hundred').dataset.tv ? 'tv' : '' })));

/* ── everyone ── */
const crowd = $('crowd'), pen = crowd.getContext('2d');
let us = [], over = -1, xOf;
const layCrowd = () => {
    const w = crowd.clientWidth, h = crowd.clientHeight, dpr = Math.min(2, devicePixelRatio || 1), r = narrow() ? 2 : 3.7, gap = r * 2 + 1.7, mid = (h - 34) / 2, rnd = seeded(11);
    crowd.width = w * dpr; crowd.height = h * dpr; pen.setTransform(dpr, 0, 0, dpr, 0, 0);
    const lo = Math.log(0.2), hi = Math.log(Math.max(...data.people) * 1.1);
    xOf = (v) => 10 + ((w - 20) * (Math.log(clamp(v, 0.2, 1e5)) - lo)) / (hi - lo);
    // Short watchers come in whole episodes, so they're spread a little or
    // they'd stand in columns.
    const q = data.people.map((v) => ({ v, x: xOf(Math.max(0.21, v) * Math.exp((rnd() + rnd() + rnd() - 1.5) * (v < 10 ? 0.6 : 0.25))) })).sort((a, b) => a.x - b.x);
    us = [];
    for (const d of q) {
        const close = [], at = [0];
        for (let i = us.length - 1; i >= 0 && d.x - us[i].x < gap; i--) close.push(us[i]);
        for (const n of close) { const k = Math.sqrt(gap * gap - (d.x - n.x) ** 2); at.push(n.o + k, n.o - k); }
        at.sort((a, b) => Math.abs(a) - Math.abs(b));
        d.o = at.find((o) => close.every((n) => (d.x - n.x) ** 2 + (o - n.o) ** 2 >= gap * gap - 0.01)) ?? 0;
        us.push(d);
    }
    const k = Math.min(1, (mid - r - 2) / Math.max(...us.map((d) => Math.abs(d.o))));
    us.forEach((d) => { d.y = mid + d.o * k; d.r = r; });
    drawCrowd();
};
const drawCrowd = () => {
    const w = crowd.clientWidth, h = crowd.clientHeight;
    pen.clearRect(0, 0, w, h);
    pen.fillStyle = PAPER; pen.font = '14px Zen, sans-serif'; pen.textAlign = 'center';
    for (const [v, t, wide] of [[0.5, '30 min'], [2, '2 h', 1], [7, '7 h'], [24, '1 day'], [72, '3 days', 1], [240, '10 days'], [720, '30 days', 1]]) if (!wide || !narrow()) pen.fillText(t, clamp(xOf(v), 24, w - 28), h - 6);
    us.forEach((d, i) => { pen.globalAlpha = over >= 0 && i !== over ? 0.55 : 0.94; pen.beginPath(); pen.arc(d.x, d.y, i === over ? d.r + 3 : d.r, 0, 7); pen.fill(); });
    pen.globalAlpha = 1;
    if (over < 0) return;
    const d = us[over], t = d.v < 1 ? `${Math.max(1, Math.round(d.v * 60))} minutes` : `${num(d.v)} hour${Math.round(d.v) === 1 ? '' : 's'}`;
    pen.font = '500 14.5px Zen, sans-serif';
    const tw = pen.measureText(t).width + 22, tx = clamp(d.x - tw / 2, 0, w - tw), ty = Math.max(0, d.y - 44);
    pen.fillStyle = PAPER; pen.beginPath(); pen.roundRect(tx, ty, tw, 30, 8); pen.fill();
    pen.fillStyle = '#000'; pen.fillText(t, tx + tw / 2, ty + 20);
};
const feel = (e) => {
    const b = crowd.getBoundingClientRect(), x = e.clientX - b.left, y = e.clientY - b.top;
    let close = 500, i = -1;
    us.forEach((d, k) => { const q = (d.x - x) ** 2 + (d.y - y) ** 2; if (q < close) { close = q; i = k; } });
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
