(() => {
'use strict';

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const safeColor = c => /^#[0-9a-f]{6}$/i.test(c || '') ? c : '#8a8178';
const flag = cc => cc && /^[a-z]{2}$/i.test(cc) ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 0x1F1A5 + c.charCodeAt(0))) : '🏨';
const nights = v => {
  if (!v.from || !v.to) return 0;
  const d = (new Date(v.to + 'T12:00') - new Date(v.from + 'T12:00')) / 864e5;
  return d > 0 ? Math.round(d) : 0;
};
const fmtDate = d => d ? new Date(d + 'T12:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? few : many;
const norm = s => (s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/\b(hotel|the|resort|spa|&)\b/g, '').replace(/[^a-z0-9]+/g, ' ').trim();
const distM = (a, b) => {
  const R = 6371000, r = Math.PI / 180;
  const dLat = (b.lat - a.lat) * r, dLng = (b.lng - a.lng) * r;
  const x = Math.sin(dLat / 2) ** 2 + Math.cos(a.lat * r) * Math.cos(b.lat * r) * Math.sin(dLng / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(x));
};
// Stays we had together have their own colour (magenta, clearly apart from Ola's pink).
const TOGETHER = '#c026d3', TOG = '__razem';
// Hotels we want to visit: gold pin with a star; kept out of stats, country colours and the flight.
const DREAM = '#f5b301';
let dreamMode = false;
const PALETTE = ['#81c0bb', '#ec4899', '#f59e0b', '#6366f1', '#22c55e', '#ef4444', '#0ea5e9', '#a855f7', '#84cc16', '#f97316'];
const S = Search;

function toast(msg, ms = 2800) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, ms);
}
function confirmBox(text, yes = 'Usuń') {
  return new Promise(res => {
    $('dialogText').textContent = text; $('dialogYes').textContent = yes; $('dialog').hidden = false;
    const done = v => { $('dialog').hidden = true; $('dialogYes').onclick = $('dialogNo').onclick = null; res(v); };
    $('dialogYes').onclick = () => done(true); $('dialogNo').onclick = () => done(false);
  });
}
const errText = e => /permission/i.test(e?.code || e?.message || '') ? 'Brak uprawnień.' : 'Nie udało się zapisać. Sprawdź internet.';

// ---------- sheets ----------
const sheets = ['menu', 'list', 'card', 'form', 'family'];
function openSheet(id) { sheets.forEach(s => $(s).hidden = s !== id); $(id).scrollTop = 0; }
// Visible screen height (without browser bars and keyboard) for the sheets' max height.
function fitViewport() {
  const vv = window.visualViewport, h = vv ? vv.height : innerHeight;
  document.documentElement.style.setProperty('--vvh', Math.round(h) + 'px');
  // with the keyboard open the visible area can move: keep the open sheet's bottom on the visible part
  const off = vv ? Math.max(0, innerHeight - vv.height - vv.offsetTop) : 0;
  sheets.forEach(s => { $(s).style.bottom = off ? off + 'px' : ''; });
}
fitViewport();
(window.visualViewport || window).addEventListener('resize', fitViewport);
window.visualViewport?.addEventListener('scroll', fitViewport);
function closeSheets() { sheets.forEach(s => $(s).hidden = true); }
document.addEventListener('click', e => {
  if (e.target.closest('.sheet .close') && !e.target.closest('#form')) closeSheets();
  if (e.target.closest('#viewer')) $('viewer').hidden = true;
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheets(); $('viewer').hidden = true; } });

// ---------- state ----------
let me = null;                 // {uid, email, name}
let members = {};              // email -> {name, color}
let places = {};               // key -> place
let visits = {};               // id -> visit
let shown = null;              // Set of emails shown on map (null = everyone)
const photoCache = new Map();  // id -> data URL

const visitsOf = key => Object.entries(visits).filter(([, v]) => v.place === key).map(([id, v]) => ({ id, ...v }));
const myVisitId = key => `${key}__${me.uid}`;
const memberName = e => members[e]?.name || (e || '').split('@')[0];
const memberColor = e => safeColor(members[e]?.color);
// A person's filter shows only that person's own stays; stays together are under "Razem" (owner's wish, 2026-12-25).
const isShown = v => !shown || (shown.has(TOG) ? !!v.together : shown.has(v.email) && !v.together);
const visitColor = v => v.dream ? DREAM : v.together ? TOGETHER : memberColor(v.email);
const others = e => Object.keys(members).filter(x => x !== e).sort((a, b) => memberName(a).localeCompare(memberName(b), 'pl'));
const stayNames = v => v.together ? [v.email, ...others(v.email)].map(memberName).join(' i ') : memberName(v.email);

async function photoData(id) {
  if (photoCache.has(id)) return photoCache.get(id);
  try {
    const p = await Cloud.get('photos', id);
    const d = p && typeof p.data === 'string' && p.data.startsWith('data:image/') ? p.data : '';
    photoCache.set(id, d); return d;
  } catch { return ''; }
}

// ---------- map ----------
const map = L.map('map', { worldCopyJump: true, zoomControl: false, minZoom: 3 }).setView([46, 14], 5);
L.control.zoom({ position: 'topright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);

const cluster = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 50,
  iconCreateFunction: c => {
    const cols = [...new Set(c.getAllChildMarkers().flatMap(m => m.options.colors || []))];
    return L.divIcon({ html: `<span style="background:${ring(cols)}"><b>${c.getChildCount()}</b></span>`, className: 'cluster', iconSize: [42, 42] });
  }
});
map.addLayer(cluster);

// Colour fill for a pin: one colour, or equal slices for several people.
function ring(cols) {
  if (!cols.length) return '#1f3fae';
  if (cols.length === 1) return cols[0];
  const step = 100 / cols.length;
  return `conic-gradient(${cols.map((c, i) => `${c} ${i * step}% ${(i + 1) * step}%`).join(',')})`;
}
function pinIcon(p, cols, dream) {
  return L.divIcon({ className: dream ? 'pin dream' : 'pin', html: `<span style="background:${ring(cols)}"><i>${dream ? '★' : flag(p.cc)}</i></span>`, iconSize: [36, 44], iconAnchor: [18, 42] });
}

// ---------- globe and street map: one at a time ----------
let mode = 'globe', dataReady = false;
const globe = createGlobe($('globe'), {
  pick: key => scrollToCard(key),
  deep: v => openStreets(v.lat, v.lng, Math.max(5, Math.round(v.z))),
  hold: p => { if (!me) return; openStreets(p.lat, p.lng, 7); toast('Przybliż mapę i przytrzymaj palec dokładnie w miejscu hotelu.', 4500); },
  play: on => { $('playBtn').textContent = on ? 'Zatrzymaj' : 'Leć trasą'; if (!on) $('year').hidden = true; },
  loaded: () => render(),
  fail: () => { openStreets(46, 14, 4); toast('Globus nie wczytał się. Pokazuję zwykłą mapę.'); }
});
function setMode(m) {
  if (mode === m) return;
  mode = m; document.body.dataset.mode = m; globe.setActive(m === 'globe');
  if (m === 'street') map.invalidateSize({ animate: false });
}
function openStreets(lat, lng, z) { setMode('street'); map.setView([lat, lng], z, { animate: false }); }
function openGlobe() {
  if (mode === 'globe') return;
  const c = map.getCenter().wrap(); setMode('globe');
  globe.setView({ lat: c.lat, lng: c.lng, z: Math.min(4, map.getZoom()) });
}
map.on('zoomend', () => { if (mode === 'street' && map.getZoom() <= 3) openGlobe(); });
$('globeBtn').onclick = () => { openGlobe(); };

// ---------- cards under the globe ----------
let autoScroll = false, scrollT = 0, cardsHtml = '';
const firstDate = p => p.vs.map(v => v.from).filter(Boolean).sort()[0] || '';
const photoSeen = new IntersectionObserver(es => es.forEach(async e => {
  if (!e.isIntersecting) return; const el = e.target; photoSeen.unobserve(el);
  const d = await photoData(el.dataset.ph); if (!d || !el.isConnected) return;
  const img = new Image(); img.alt = ''; img.src = d; el.replaceChildren(img);
}), { root: $('cards'), rootMargin: '0px 300px' });
function renderCards(list) {
  const rows = [...list].sort((a, b) => (firstDate(a) || '9999').localeCompare(firstDate(b) || '9999') || a.name.localeCompare(b.name, 'pl'));
  const html = rows.map(p => {
    const ph = p.vs.flatMap(v => v.photos || [])[0];
    return `<button data-k="${esc(p.key)}"><span class="pic"${ph ? ` data-ph="${esc(ph)}"` : ''}>${Scenes(p)}</span><span class="t"><b>${esc(p.name)}</b><span class="pl">${esc([p.city, p.country].filter(Boolean).join(', '))}</span><span class="dots">${[...new Set(p.vs.map(visitColor))].map(c => `<i style="background:${c}"></i>`).join('')}<small>${esc(firstDate(p).slice(0, 4))}</small></span></span></button>`;
  }).join('');
  if (html === cardsHtml) { webPics(rows); return; }
  const left = $('cards').scrollLeft; cardsHtml = html; autoScroll = true; $('cards').innerHTML = html; $('cards').scrollLeft = left;
  $('cards').querySelectorAll('[data-ph]').forEach(el => photoSeen.observe(el));
  webPics(rows);
  clearTimeout(scrollT); scrollT = setTimeout(() => { autoScroll = false; }, 300);
}
// Photo found online; the drawing stays underneath until it loads, and if it fails.
function webImg(box, p) {
  const u = HotelPhotos.safe(p.img); if (!u || box.dataset.web === u) return;
  box.dataset.web = u;
  const img = new Image(); img.alt = ''; img.referrerPolicy = 'no-referrer'; img.loading = 'lazy';
  img.onerror = () => { img.remove(); box.parentElement?.querySelector('.credit')?.remove(); }; img.src = u;
  box.querySelector('img')?.remove(); box.append(img);
}
function webPics(rows) {
  const by = new Map(rows.map(p => [p.key, p]));
  for (const c of $('cards').children) { const p = by.get(c.dataset.k), box = c.querySelector('.pic'); if (p?.img && !box.dataset.ph) webImg(box, p); }
}

// Looks for missing photos one hotel at a time and saves the address for the whole family.
const MONTH = 30 * 864e5, tried = new Set(), found = new Map(); // found: this session only, not saved yet
const withFound = m => { for (const [k, d] of found) if (m[k] && !m[k].img) Object.assign(m[k], d); return m; };
let photoRun = false;
async function findPhotos() {
  if (photoRun || !me) return; photoRun = true;
  try {
    for (;;) {
      const open = visiblePlaces().filter(p => !tried.has(p.key) && !p.img && !(Date.now() - (p.imgAt || 0) < MONTH) && !visitsOf(p.key).some(v => (v.photos || []).length));
      const next = open[Math.random() * open.length | 0]; // random, so one failing site does not use up the daily limit
      if (!next || !me) break;
      tried.add(next.key);
      try {
        const r = await HotelPhotos.find(next);
        if (places[next.key]) {
          const d = { img: r.img, imgSrc: r.src, imgKind: r.kind, imgAt: Date.now() };
          if (r.img) found.set(next.key, d);
          Object.assign(places[next.key], d); render();
          if (!r.partial) Cloud.set('places', next.key, d).catch(() => {});
        }
      } catch { /* offline or daily limit: next time the app opens */ }
      await new Promise(r => setTimeout(r, 1500));
    }
  } finally { photoRun = false; }
}
// Missing hotel website / TripAdvisor page: looked up once per hotel and saved for the whole family.
const linkBusy = new Set(), linkTried = new Set();
let linkRun = false;
const needsLinks = p => (!p.site || HotelLinks.isSearch(p.site) || !p.ta || HotelLinks.isSearch(p.ta)) && !(Date.now() - (p.linksAt || 0) < 864e5);
async function findLinks(first) {
  if (first && places[first] && !linkTried.has(first)) { linkTried.delete(first); linkQueue.unshift(first); }
  if (linkRun || !me) return; linkRun = true;
  try {
    for (;;) {
      let key = linkQueue.shift();
      if (!key) { const open = visiblePlaces().filter(p => !linkTried.has(p.key) && needsLinks(p)); key = open[0]?.key; }
      if (!key || !me) break;
      if (linkTried.has(key) || !places[key]) continue;
      linkTried.add(key); linkBusy.add(key); refreshCard(key);
      try {
        const p = places[key], r = await HotelLinks.find({ key, ...p });
        const d = {};
        if (r.site && r.site !== p.site) d.site = r.site; else if (HotelLinks.isSearch(p.site)) d.site = '';
        if (r.ta && r.ta !== p.ta) d.ta = r.ta; else if (HotelLinks.isSearch(p.ta)) d.ta = '';
        if (!r.partial) d.linksAt = Date.now();
        if (places[key] && Object.keys(d).length) { Object.assign(places[key], d); Cloud.set('places', key, d).catch(() => {}); }
      } catch { /* offline or daily limit: next time */ }
      linkBusy.delete(key); refreshCard(key);
      await new Promise(r => setTimeout(r, 1500));
    }
  } finally { linkRun = false; }
}
const linkQueue = [];
function refreshCard(key) { if (!$('card').hidden && $('card').dataset.key === key) showCard(key, true); }
const cardFor = key => [...$('cards').children].find(c => c.dataset.k === key);
function scrollToCard(key) {
  const box = $('cards'), c = cardFor(key); if (!c) return;
  autoScroll = true; box.scrollTo({ left: c.offsetLeft - (box.clientWidth - c.offsetWidth) / 2, behavior: matchMedia('(prefers-reduced-motion:reduce)').matches ? 'auto' : 'smooth' });
  clearTimeout(scrollT); scrollT = setTimeout(() => { autoScroll = false; }, 900);
}
let settleT = 0;
$('cards').addEventListener('scroll', () => {
  if (autoScroll) return; clearTimeout(settleT);
  settleT = setTimeout(() => {
    if (autoScroll) return; const box = $('cards'), mid = box.scrollLeft + box.clientWidth / 2, off = c => Math.abs(c.offsetLeft + c.offsetWidth / 2 - mid);
    const c = [...box.children].sort((a, b) => off(a) - off(b))[0]; if (c) globe.select(c.dataset.k);
  }, 120);
}, { passive: true });
$('cards').addEventListener('click', e => { const c = e.target.closest('button[data-k]'); if (c) { scrollToCard(c.dataset.k); showCard(c.dataset.k); } });

// Every stay in order; the plane flies from one to the next.
$('playBtn').onclick = () => {
  if (globe.playing) { globe.halt(); return; }
  if (dreamMode) { toast('Samolot leci tylko po hotelach, w których byliście.'); return; }
  // Stays without dates come last, in the same order as the cards.
  const stops = visiblePlaces().sort((a, b) => a.name.localeCompare(b.name, 'pl')).flatMap(p => { const d = p.vs.filter(v => v.from); return (d.length ? d : [{ from: '' }]).map(v => ({ key: p.key, lat: p.lat, lng: p.lng, from: v.from })); })
    .sort((a, b) => (a.from || '9999').localeCompare(b.from || '9999')).filter((s, i, l) => !i || l[i - 1].key !== s.key);
  if (stops.length < 2) { toast('Dodaj drugi hotel, a samolot pokaże trasę między nimi.', 4500); return; }
  closeSheets(); openGlobe();
  globe.play(stops, s => { $('year').textContent = s.from.slice(0, 4); $('year').hidden = !s.from; scrollToCard(s.key); });
};

let draftMarker = null;
map.on('contextmenu', e => { // long press on phones, right click on desktop
  if (!me) return;
  startForm(null, { lat: e.latlng.lat, lng: e.latlng.lng });
  reverseGeocode(e.latlng.lat, e.latlng.lng);
});

// ---------- render ----------
function visiblePlaces() {
  const ok = v => !!v.dream === dreamMode && (dreamMode ? !shown || shown.has(TOG) || shown.has(v.email) : isShown(v));
  return Object.entries(places).map(([key, p]) => ({ key, ...p, vs: visitsOf(key).filter(ok) }))
    .filter(p => p.vs.length && typeof p.lat === 'number');
}
function render() {
  const list = visiblePlaces();
  cluster.clearLayers();
  list.forEach(p => {
    const cols = [...new Set(p.vs.map(visitColor))];
    const m = L.marker([p.lat, p.lng], { icon: pinIcon(p, cols, dreamMode), title: p.name, colors: cols });
    m.on('click', () => showCard(p.key));
    cluster.addLayer(m);
  });
  const num = p => window.ISO_NUM[(p.cc || '').toLowerCase()] || globe.countryAt(p.lng, p.lat);
  globe.setPins(list.map(p => ({ key: p.key, lat: p.lat, lng: p.lng, colors: [...new Set(p.vs.map(visitColor))], dream: dreamMode })), dreamMode ? new Set() : new Set(list.map(num)));
  renderCards(list);
  const countries = new Set(list.map(p => (p.cc || p.country || '').toLowerCase()).filter(Boolean));
  const cities = new Set(list.map(p => (p.city || '').toLowerCase()).filter(Boolean));
  const n = list.reduce((a, p) => a + p.vs.reduce((b, v) => b + nights(v), 0), 0);
  const stat = (v, l) => `<span><b>${v}</b> ${l}</span>`;
  $('dreamBtn').setAttribute('aria-pressed', dreamMode);
  if (dreamMode) $('stats').innerHTML = `<span class="big"><b>${countShown}</b> ${plural(list.length, 'hotel', 'hotele', 'hoteli')} marzeń</span>`;
  else $('stats').innerHTML = `<span class="big"><b>${countShown}</b> ${plural(list.length, 'hotel', 'hotele', 'hoteli')}</span><span class="more">` +
    stat(countries.size, plural(countries.size, 'kraj', 'kraje', 'krajów')) +
    stat(cities.size, plural(cities.size, 'miasto', 'miasta', 'miast')) +
    (n ? stat(n, plural(n, 'noc', 'noce', 'nocy')) : '') + '</span>';
  countTo(list.length);
  $('empty').hidden = list.length > 0 || !me || dreamMode;
  renderPeople();
  if (dataReady) { findPhotos(); findLinks(); }
  if (!$('list').hidden) renderList();
  if (!$('family').hidden) renderFamily();
  if (!$('card').hidden && $('card').dataset.key) showCard($('card').dataset.key, true);
}
// The hotel number runs up or down to its new value.
let countShown = 0, countRun = 0;
function countTo(to) {
  const id = ++countRun, from = countShown, t0 = performance.now(), ms = matchMedia('(prefers-reduced-motion:reduce)').matches || from === to ? 0 : 700;
  const step = t => {
    if (id !== countRun) return; const k = ms ? Math.min(1, Math.max(0, t - t0) / ms) : 1;
    countShown = Math.round(from + (to - from) * (1 - (1 - k) ** 3));
    const b = $('stats').querySelector('.big b'); if (b) b.textContent = countShown;
    if (k < 1) requestAnimationFrame(step);
  };
  step(t0);
}
let peopleSig = '';
function renderPeople() {
  const ems = Object.keys(members).sort((a, b) => memberName(a).localeCompare(memberName(b), 'pl')).sort((a, b) => (b === me?.email) - (a === me?.email)), box = $('people');
  const sig = ems.map(e => e + memberName(e)).join('|');
  if (sig !== peopleSig) { // built once, so the switch can slide
    peopleSig = sig;
    box.innerHTML = ems.length < 2 ? '' :
      '<button class="seg all" data-e="">Wszyscy</button>' + ems.map(e => `<button class="seg" data-e="${esc(e)}"><i></i>${esc(memberName(e))}</button>`).join('') +
      `<button class="seg" data-e="${TOG}"><i></i>Razem</button>`;
  }
  box.classList.remove('tight'); if (box.scrollWidth > box.clientWidth + 1) box.classList.add('tight'); // big system font or long names
  const only = shown?.size === 1 ? [...shown][0] : '';
  [...box.children].forEach(b => {
    const e = b.dataset.e, on = e === only;
    b.setAttribute('aria-pressed', on);
    if (e) b.firstChild.style.background = e === TOG ? TOGETHER : memberColor(e);
    if (on) { box.style.setProperty('--x', b.offsetLeft + 'px'); box.style.setProperty('--w', b.offsetWidth + 'px'); if (box.scrollWidth > box.clientWidth) box.scrollTo({ left: b.offsetLeft - (box.clientWidth - b.offsetWidth) / 2, behavior: 'smooth' }); }
  });
}
$('people').addEventListener('click', e => {
  const b = e.target.closest('button'); if (!b) return;
  shown = b.dataset.e ? new Set([b.dataset.e]) : null;
  render();
});

addEventListener('resize', renderPeople); // the highlight follows the button's real width
document.fonts?.ready.then(renderPeople);

let fitted = false;
function fitOnce() {
  if (fitted) return;
  const pts = visiblePlaces().map(p => [p.lat, p.lng]);
  if (!pts.length) return;
  fitted = true;
  if (pts.length === 1) globe.select(visiblePlaces()[0].key, { zoom: 1.6 }); else globe.home();
}

// ---------- card ----------
async function showCard(key, quiet) {
  const p = places[key]; if (!p) { closeSheets(); return; }
  const vs = visitsOf(key).sort((a, b) => (b.from || '').localeCompare(a.from || ''));
  const mine = vs.find(v => v.email === me.email);
  const site = HotelLinks.isSearch(p.site) ? '' : safeUrl(p.site), ta = HotelLinks.isSearch(p.ta) ? '' : safeUrl(p.ta);
  if (!site || !ta) findLinks(key);
  const c = $('card');
  c.dataset.key = key;
  c.innerHTML = `
    <div class="sheetHead"><h2>${esc(p.name)}</h2><button class="icon close" aria-label="Zamknij">✕</button></div>
    ${vs.some(v => (v.photos || []).length) ? '' : `<div class="hero">${Scenes(p)}</div>${p.img ? `<p class="credit">${esc({ site: 'Zdjęcie ze strony hotelu', commons: 'Zdjęcie: Wikimedia Commons', city: 'Zdjęcie miasta, nie hotelu' }[p.imgKind] || 'Zdjęcie z internetu')}${safeUrl(p.imgSrc) ? ` <a href="${esc(safeUrl(p.imgSrc))}" target="_blank" rel="noopener">źródło</a>` : ''}</p>` : ''}`}
    <p class="where">${flag(p.cc)} ${esc([p.city, p.country].filter(Boolean).join(', '))}</p>
    <div class="links">
      ${site ? `<a class="btn" href="${esc(site)}" target="_blank" rel="noopener">Strona hotelu</a>` : ''}
      ${ta ? `<a class="btn" href="${esc(ta)}" target="_blank" rel="noopener">TripAdvisor</a>` : ''}
      ${!site || !ta ? `<span class="linkNote">${linkBusy.has(key) ? 'Szukam adresu strony hotelu…' : `Brak ${!site && !ta ? 'adresu strony i TripAdvisora' : !site ? 'adresu strony hotelu' : 'strony na TripAdvisorze'}. Możesz go wkleić w „Edytuj”.`}</span>` : ''}
    </div>
    <div class="stays">${vs.map(v => {
      const n = nights(v);
      const dates = v.dream ? '' : v.from ? `${fmtDate(v.from)}${v.to ? ' – ' + fmtDate(v.to) : ''}${n ? ` · ${n} ${plural(n, 'noc', 'noce', 'nocy')}` : ''}` : 'bez dat';
      return `<section class="stay">
        <h3><i style="background:${visitColor(v)}"></i>${esc(stayNames(v))}${v.together ? ' <small>razem</small>' : ''}</h3>
        ${v.dream ? '<p class="dates dream">★ Chce tu pojechać</p>' : `<p class="dates">${esc(dates)}</p>`}
        ${v.rating ? `<p class="rating" aria-label="Ocena ${v.rating} na 5">${'★'.repeat(v.rating)}<span>${'★'.repeat(5 - v.rating)}</span></p>` : ''}
        ${v.note ? `<p class="note">${esc(v.note)}</p>` : ''}
        ${(v.photos || []).length ? `<div class="gallery" data-v="${esc(v.id)}"></div>` : ''}
      </section>`;
    }).join('')}</div>
    <div class="actions">
      ${mine?.dream ? '<button id="delBtn" class="danger ghost">Usuń</button><button id="editBtn">Edytuj</button><button id="beenBtn" class="primary">Byliśmy tu</button>'
      : mine ? '<button id="delBtn" class="danger ghost">Usuń mój pobyt</button><button id="editBtn" class="primary">Edytuj</button>'
      : `<button id="editBtn">Edytuj hotel</button><button id="joinBtn" class="primary">${dreamMode ? 'Też chcę tu pojechać' : 'Też tu byłem/am'}</button>`}
    </div>`;
  if (p.img && c.querySelector('.hero')) webImg(c.querySelector('.hero'), p);
  if (!quiet) {
    openSheet('card');
    if (mode === 'street') map.setView([p.lat, p.lng], Math.max(map.getZoom(), 12), { animate: true });
    else { globe.select(key); scrollToCard(key); }
  }
  $('editBtn').onclick = () => startForm(key);
  if ($('joinBtn')) $('joinBtn').onclick = () => startForm(key, null, { dream: dreamMode });
  if ($('beenBtn')) $('beenBtn').onclick = () => startForm(key, null, { dream: false });
  if ($('delBtn')) $('delBtn').onclick = async () => {
    if (!await confirmBox(mine.dream ? `Usunąć „${p.name}” z Twoich hoteli marzeń?` : `Usunąć Twój pobyt w „${p.name}”?`)) return;
    try {
      for (const ph of mine.photos || []) await Cloud.del('photos', ph).catch(() => {});
      await Cloud.del('visits', mine.id);
      if (vs.length === 1) await Cloud.del('places', key);
      closeSheets(); toast('Usunięto');
    } catch (e) { toast(errText(e)); }
  };
  for (const g of c.querySelectorAll('.gallery')) {
    const v = vs.find(x => x.id === g.dataset.v);
    for (const pid of v?.photos || []) {
      const d = await photoData(pid); if (!d || !g.isConnected) continue;
      const img = document.createElement('img'); img.src = d; img.alt = 'Zdjęcie z pobytu'; img.loading = 'lazy';
      img.addEventListener('click', () => { $('viewer').querySelector('img').src = d; $('viewer').hidden = false; });
      g.appendChild(img);
    }
  }
}

// ---------- list ----------
let countryFilter = '';
function renderList() {
  const q = $('filter').value.trim().toLowerCase();
  const list = visiblePlaces();
  const byCountry = {};
  list.forEach(p => { const k = p.country || 'Inne'; (byCountry[k] = byCountry[k] || { n: 0, cc: p.cc }).n++; });
  $('countries').innerHTML = Object.entries(byCountry).sort((a, b) => b[1].n - a[1].n)
    .map(([k, v]) => `<button class="chip${countryFilter === k ? ' on' : ''}" data-c="${esc(k)}">${flag(v.cc)} ${esc(k)} <b>${v.n}</b></button>`).join('');
  const last = p => p.vs.reduce((m, v) => (v.from || '') > m ? v.from : m, '');
  const rows = list.filter(p => (!countryFilter || (p.country || 'Inne') === countryFilter) &&
    (!q || [p.name, p.city, p.country, ...p.vs.map(v => v.note)].join(' ').toLowerCase().includes(q)))
    .sort((a, b) => last(b).localeCompare(last(a)));
  $('hotelList').innerHTML = rows.length ? rows.map(p => `
    <li><button data-k="${esc(p.key)}">
      <span class="fl">${flag(p.cc)}</span>
      <span class="tx"><b>${esc(p.name)}</b><small>${esc([p.city, p.country].filter(Boolean).join(', '))}${last(p) ? ' · ' + esc(fmtDate(last(p))) : ''}</small></span>
      <span class="dots">${[...new Map(p.vs.map(v => [visitColor(v), stayNames(v)])).entries()].map(([c, n]) => `<i style="background:${c}" title="${esc(n)}"></i>`).join('')}</span>
    </button></li>`).join('') : '<li class="none">Brak hoteli.</li>';
}
$('listBtn').onclick = () => { openSheet('list'); renderList(); };
$('filter').addEventListener('input', renderList);
$('countries').addEventListener('click', e => {
  const b = e.target.closest('.chip'); if (!b) return;
  countryFilter = countryFilter === b.dataset.c ? '' : b.dataset.c; renderList();
});
$('hotelList').addEventListener('click', e => { const b = e.target.closest('button[data-k]'); if (b) showCard(b.dataset.k); });

// ---------- duplicates: one pin per hotel ----------
function placeKeyFor(c) {
  if (c.osm && /^[NWR]\d+$/.test(c.osm)) {
    const k = 'osm-' + c.osm;
    if (places[k]) return k;
    const same = Object.entries(places).find(([, p]) => p.osm === c.osm);
    if (same) return same[0];
  }
  const n = norm(c.name), nw = n.split(' ').filter(Boolean);
  let best = null, bestD = Infinity;
  for (const [k, p] of Object.entries(places)) {
    if (typeof p.lat !== 'number') continue;
    if (c.osm && p.osm && c.osm !== p.osm) continue; // two different OpenStreetMap objects = two different hotels
    const d = distM(c, p);
    const pn = norm(p.name), pw = pn.split(' ').filter(Boolean);
    // same name, or every word of the shorter name is in the longer one ("Bristol" / "Bristol Warsaw")
    const similar = n && pn && (n === pn || nw.every(w => pw.includes(w)) || pw.every(w => nw.includes(w)));
    if (((d < 40 && (similar || !n || !pn)) || (d < 300 && similar)) && d < bestD) { best = k; bestD = d; }
  }
  if (best) return best;
  return c.osm && /^[NWR]\d+$/.test(c.osm) ? 'osm-' + c.osm : 'p-' + uid();
}

// ---------- form ----------
let fPlaceKey = null;   // existing place being edited/joined
let fPlace = null;      // place data on the form (lat, lng, cc, osm)
let rating = 0;
let formPhotos = [];    // [{id, data, isNew}]
let removedPhotos = [];

function setRating(v) {
  rating = v;
  $('f_rating').innerHTML = [1, 2, 3, 4, 5].map(i =>
    `<button type="button" role="radio" aria-checked="${i === v}" aria-label="${i} na 5" data-v="${i}" class="${i <= v ? 'on' : ''}">★</button>`).join('');
}
$('f_rating').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setRating(+b.dataset.v === rating ? 0 : +b.dataset.v); });

function setPlace(p) {
  fPlace.lat = p.lat; fPlace.lng = p.lng;
  if (p.cc) fPlace.cc = p.cc;
  if (p.osm !== undefined) fPlace.osm = p.osm;
  $('placeInfo').textContent = `📍 Pinezka: ${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
  $('placeInfo').classList.add('ok');
  if (draftMarker) map.removeLayer(draftMarker);
  draftMarker = L.marker([p.lat, p.lng], { icon: pinIcon(fPlace, [memberColor(me.email)]), opacity: .7 }).addTo(map);
}

function startForm(key, at, opt = {}) {
  fPlaceKey = key && places[key] ? key : null;
  const p = fPlaceKey ? places[fPlaceKey] : {};
  fPlace = { lat: p.lat, lng: p.lng, cc: p.cc || '', osm: p.osm || '' };
  const mine = fPlaceKey ? visits[myVisitId(fPlaceKey)] || visitsOf(fPlaceKey).find(v => v.email === me.email) : null;
  $('formTitle').textContent = fPlaceKey ? (mine ? 'Edytuj' : 'Mój pobyt') : 'Dodaj hotel';
  $('searchBox').hidden = !!fPlaceKey;
  $('f_name').value = p.name || ''; $('f_city').value = p.city || ''; $('f_country').value = p.country || '';
  $('f_site').value = p.site || ''; $('f_ta').value = p.ta || '';
  $('f_from').value = mine?.from || ''; $('f_to').value = mine?.to || ''; $('f_note').value = mine?.note || '';
  $('f_to').min = $('f_from').value || '';
  $('q').value = ''; $('results').innerHTML = '';
  $('placeInfo').textContent = 'Wyszukaj hotel powyżej, aby postawić pinezkę.'; $('placeInfo').classList.remove('ok');
  setRating(mine?.rating || 0);
  setWith(!!mine?.together);
  // Editing a saved hotel: the "together" choice comes first, so it is seen without scrolling.
  const wb = $('f_withBox'); if (fPlaceKey) $('placeInfo').after(wb); else $('myStayTitle').after(wb);
  setDream(opt.dream ?? (mine ? !!mine.dream : dreamMode));
  formPhotos = (mine?.photos || []).map(id => ({ id })); removedPhotos = [];
  renderFormPhotos();
  globe.halt();
  if (at) setPlace(at);
  else if (typeof fPlace.lat === 'number') setPlace(fPlace);
  openSheet('form');
  if (!fPlaceKey && !at) setTimeout(() => $('q').focus(), 50);
}
// After choosing the arrival date, the departure calendar opens in the same month and year:
// the departure is pre-set to the next day (a phone's date picker opens at the field's value).
$('f_from').addEventListener('change', () => {
  const f = $('f_from').value, t = $('f_to'); t.min = f || '';
  if (!f) return;
  if (!t.value || t.value < f || t.value === t.dataset.auto) { const d = new Date(f + 'T12:00'); d.setDate(d.getDate() + 1); t.value = t.dataset.auto = d.toISOString().slice(0, 10); }
});
$('addBtn').onclick = () => startForm(null);

async function renderFormPhotos() {
  const box = $('f_photos'); box.innerHTML = '';
  for (const ph of formPhotos) {
    const d = ph.data || await photoData(ph.id); if (!d) continue;
    const el = document.createElement('div'); el.className = 'thumb';
    el.innerHTML = `<img src="${esc(d)}" alt=""><button type="button" aria-label="Usuń zdjęcie">✕</button>`;
    el.querySelector('button').onclick = () => { formPhotos = formPhotos.filter(x => x !== ph); if (!ph.isNew) removedPhotos.push(ph.id); renderFormPhotos(); };
    box.appendChild(el);
  }
}

// Compressed JPEG as data URL, small enough for one Firestore document.
function imageToDataUrl(src, max = 1280, q = 0.72) {
  return new Promise((res, rej) => {
    const img = new Image();
    const u = src instanceof Blob ? URL.createObjectURL(src) : src;
    img.onload = () => {
      const draw = (mx, qq) => {
        const s = Math.min(1, mx / Math.max(img.width, img.height));
        const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
        c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
        return c.toDataURL('image/jpeg', qq);
      };
      let d = draw(max, q);
      if (d.length > 900000) d = draw(960, 0.6);
      if (d.length > 900000) d = draw(720, 0.5);
      if (src instanceof Blob) URL.revokeObjectURL(u);
      res(d);
    };
    img.onerror = () => { if (src instanceof Blob) URL.revokeObjectURL(u); rej(new Error('img')); };
    img.src = u;
  });
}
$('f_files').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  let bad = 0;
  for (const f of files) {
    try { formPhotos.push({ id: uid(), data: await imageToDataUrl(f), isNew: true }); } catch { bad++; }
  }
  renderFormPhotos();
  if (bad) toast(`Nie udało się wczytać ${bad} ${plural(bad, 'zdjęcia', 'zdjęć', 'zdjęć')}.`);
});

// Search: Photon → Nominatim → Wikidata, then details (Latin names, website, TripAdvisor).
async function search() {
  const q = $('q').value.trim(); if (!q) return;
  $('results').innerHTML = '<li class="none">Szukam…</li>';
  let data = [];
  try { data = await S.photonSearch(q, mode === 'street' ? map.getCenter() : globe.view()); } catch { /* next source */ }
  if (!data.length) { try { data = await S.nominatimSearch(q); } catch { /* next source */ } }
  if (!data.length) { try { data = await S.wikidataSearch(q); } catch { /* none */ } }
  if (!data.length) {
    $('results').innerHTML = `<li class="none">Nie znalazłem w bazach map. Sprawdź adres w <a href="https://www.google.com/maps/search/${encodeURIComponent(q)}" target="_blank" rel="noopener">Google Maps</a> lub <a href="https://www.booking.com/searchresults.html?ss=${encodeURIComponent(q)}" target="_blank" rel="noopener">Booking</a>, potem wróć, zamknij to okno i przytrzymaj palec na mapie w miejscu hotelu.</li>`;
    return;
  }
  $('results').innerHTML = data.map((d, i) => `<li><button type="button" data-i="${i}"><b>${esc(d.name)}</b><small>${esc(d.label)}</small></button></li>`).join('');
  $('results').onclick = async e => {
    const b = e.target.closest('button[data-i]'); if (!b) return;
    const d = data[+b.dataset.i];
    if (!$('f_name').value) $('f_name').value = d.name;
    $('f_city').value = d.city; $('f_country').value = d.country;
    setPlace({ lat: d.lat, lng: d.lon, cc: d.cc, osm: d.osm || '' });
    openStreets(d.lat, d.lon, 14);
    $('results').innerHTML = '<li class="none">Pobieram stronę hotelu i TripAdvisor…</li>';
    const det = await S.osmDetails(d.osm);
    const a = det?.address || {}, t = det?.extratags || {};
    const name = S.latinName(det?.namedetails, d.name);
    if ($('f_name').value === d.name) $('f_name').value = name;
    if (a.country) $('f_country').value = a.country;
    if (a.country_code) fPlace.cc = a.country_code;
    const [city, wd] = await Promise.all([S.latinCity(S.cityStrict(a) || d.city || S.cityOf(a), a.country_code || d.cc), S.wikidataLinks(t.wikidata || d.qid)]);
    if (!d.osm && !city) reverseGeocode(d.lat, d.lon);
    $('f_city').value = city;
    const site = t.website || t['contact:website'] || t.url || wd.site || '';
    if (!$('f_site').value && site) $('f_site').value = /^https?:/i.test(site) ? site : 'https://' + site;
    if (!$('f_ta').value && wd.ta) $('f_ta').value = wd.ta;
    $('results').innerHTML = '';
    if (!$('f_site').value || !$('f_ta').value) {
      const want = fPlace, hint = $('linkHint'); if (hint) hint.hidden = false;
      HotelLinks.find({ name, city, country: $('f_country').value, lat: d.lat, lng: d.lon, osm: d.osm || '' }).then(r => {
        if (fPlace !== want) return;
        if (!$('f_site').value && r.site) $('f_site').value = r.site;
        if (!$('f_ta').value && r.ta) $('f_ta').value = r.ta;
      }).catch(() => {}).finally(() => { if (hint) hint.hidden = true; });
    }
    const dup = placeKeyFor({ ...fPlace, name });
    if (places[dup]) toast(`Ten hotel jest już na mapie (${visitsOf(dup).map(v => memberName(v.email)).join(', ')}). Zapiszę go jako jedną pinezkę.`, 4500);
  };
}
$('qBtn').onclick = search;
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });

async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`${S.NOM}/reverse?format=jsonv2&${S.LANG}&lat=${lat}&lon=${lng}`);
    const d = await r.json(); const a = d.address || {};
    if (!$('f_city').value) $('f_city').value = await S.latinCity(S.cityOf(a), a.country_code);
    if (!$('f_country').value) $('f_country').value = a.country || '';
    if (a.country_code && fPlace) fPlace.cc = a.country_code;
    if (d.name && !$('f_name').value && d.category === 'tourism') $('f_name').value = d.name;
  } catch { /* offline: user types it */ }
}

$('hotelForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (typeof fPlace.lat !== 'number') { toast('Najpierw znajdź hotel w wyszukiwarce albo przytrzymaj palec na mapie.'); $('q').focus(); return; }
  const btn = $('saveBtn'); btn.disabled = true; btn.textContent = 'Zapisuję…';
  try {
    const place = {
      name: $('f_name').value.trim(), city: $('f_city').value.trim(), country: $('f_country').value.trim(),
      cc: fPlace.cc || '', lat: fPlace.lat, lng: fPlace.lng, osm: fPlace.osm || '',
      site: $('f_site').value.trim(), ta: $('f_ta').value.trim(), updated: Date.now()
    };
    for (const k of ['site', 'ta']) if (HotelLinks.isSearch(place[k])) place[k] = ''; // tylko bezpośrednie adresy
    const key = fPlaceKey || placeKeyFor(place);
    const existing = places[key];
    if (existing && !fPlaceKey) { // joining a hotel someone already added: keep their details, fill gaps
      for (const k of ['site', 'ta', 'city', 'country', 'cc', 'osm']) if (existing[k]) delete place[k];
      delete place.name; delete place.lat; delete place.lng;
    }
    if (!existing) place.by = me.email;
    else if ('site' in place && place.site !== (existing.site || '')) { Object.assign(place, { img: '', imgSrc: '', imgKind: '', imgAt: 0 }); tried.delete(key); found.delete(key); }
    let offline = false;
    // Offline the database keeps changes on this phone and sends them when the internet is back.
    const wait = p => offline ? (p.catch(() => {}), undefined) : Promise.race([p, new Promise(r => setTimeout(() => { offline = true; p.catch(() => {}); r(); }, 8000))]);
    await wait(Cloud.set('places', key, place));
    const photoIds = [];
    for (const ph of formPhotos) {
      if (ph.isNew) { await wait(Cloud.set('photos', ph.id, { data: ph.data, email: me.email, place: key }, false)); photoCache.set(ph.id, ph.data); }
      photoIds.push(ph.id);
    }
    for (const id of removedPhotos) await Cloud.del('photos', id).catch(() => {});
    const vid = visitsOf(key).find(v => v.email === me.email)?.id || myVisitId(key);
    await wait(Cloud.set('visits', vid, {
      place: key, email: me.email, from: fDream ? '' : $('f_from').value, to: fDream ? '' : $('f_to').value,
      rating: fDream ? 0 : rating, note: $('f_note').value.trim(), photos: photoIds, together: !fDream && fTogether, dream: fDream, updated: Date.now()
    }, false));
    if (draftMarker) { map.removeLayer(draftMarker); draftMarker = null; }
    const toDream = fDream && !dreamMode; if (dreamMode !== fDream) { dreamMode = fDream; cardsHtml = ''; render(); }
    if (toDream) setTimeout(() => toast('Hotele marzeń są pod gwiazdką u góry ekranu.', 5000), 2500);
    if (offline) toast('Brak internetu: hotel jest zapisany na tym telefonie. Rodzina zobaczy go, gdy otworzysz aplikację z internetem.', 7000);
    else if (existing) { toast('Zapisano'); setTimeout(() => showCard(key), 300); }
    else {
      closeSheets(); setMode('globe'); render(); scrollToCard(key);
      const where = [place.city, place.country].filter(Boolean).join(', ');
      globe.dropPin(key, () => toast(`Nowy hotel na mapie: ${where || place.name}`));
    }
  } catch (err) { toast(errText(err)); }
  finally { btn.disabled = false; btn.textContent = 'Zapisz'; }
});
// "I was here" or "I want to go": a dream has no dates, rating or "together".
let fDream = false;
function setDream(t) {
  fDream = !!t;
  for (const b of $('f_kind').children) b.setAttribute('aria-checked', String((b.dataset.d === '1') === fDream));
  $('datesRow').hidden = $('ratingRow').hidden = fDream;
  $('f_withBox').hidden = fDream || !(me && others(me.email).length);
  $('myStayTitle').textContent = fDream ? 'Moje marzenie' : 'Mój pobyt';
  const ft = $('formTitle'); if (!fPlaceKey) ft.textContent = fDream ? 'Hotel marzeń' : 'Dodaj hotel'; else if (/^(Mój pobyt|Moje marzenie)$/.test(ft.textContent)) ft.textContent = fDream ? 'Moje marzenie' : 'Mój pobyt';
}
$('f_kind').addEventListener('click', e => { const b = e.target.closest('button[data-d]'); if (b) setDream(b.dataset.d === '1'); });
$('dreamBtn').addEventListener('click', () => {
  dreamMode = !dreamMode; closeSheets(); globe.halt(); cardsHtml = ''; render();
  if (dreamMode && !visiblePlaces().length) toast('Nie macie jeszcze hoteli marzeń. Dodaj hotel i wybierz „Chcę pojechać”.', 5000);
});
// Was this stay together with the rest of the family, or alone? Shown only when the family has two or more people.
let fTogether = false;
function setWith(t) {
  const box = $('f_with'), rest = me ? others(me.email) : [];
  fTogether = t && rest.length > 0;
  $('f_withBox').hidden = !rest.length;
  box.querySelector('[data-t="1"] span').textContent = 'Byliśmy razem';
  box.querySelector('[data-t="1"] i').style.background = TOGETHER;
  for (const b of box.children) b.setAttribute('aria-checked', String((b.dataset.t === '1') === fTogether));
}
$('f_with').addEventListener('click', e => { const b = e.target.closest('button[data-t]'); if (b) setWith(b.dataset.t === '1'); });
function cancelForm() {
  if (draftMarker) { map.removeLayer(draftMarker); draftMarker = null; }
  closeSheets();
}
$('cancelBtn').onclick = cancelForm;
$('form').querySelector('.close').addEventListener('click', cancelForm);

// ---------- family ----------
let newColor = PALETTE[2];
function renderFamily() {
  if ($('memberList').contains(document.activeElement) && document.activeElement.tagName === 'INPUT') return; // don't replace a name being typed
  $('memberList').innerHTML = Object.entries(members).map(([e, m]) => `
    <li class="member">
      <i style="background:${memberColor(e)}"></i>
      <span class="tx"><input class="mname" data-e="${esc(e)}" value="${esc(m.name || '')}" aria-label="Imię" maxlength="30"><small>${esc(e)}</small></span>
      <span class="swatches mini" data-e="${esc(e)}">${PALETTE.map(c => `<button type="button" aria-label="Kolor" class="${c === m.color ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('')}</span>
      ${e !== me.email ? `<button type="button" class="icon rm" data-e="${esc(e)}" aria-label="Usuń z rodziny">✕</button>` : ''}
    </li>`).join('');
  const used = Object.values(members).map(m => m.color);
  if (used.includes(newColor)) newColor = PALETTE.find(c => !used.includes(c)) || PALETTE[0];
  $('m_colors').innerHTML = PALETTE.map(c => `<button type="button" aria-label="Kolor" class="${c === newColor ? 'on' : ''}" data-c="${c}" style="background:${c}"></button>`).join('');
}
$('familyBtn').onclick = () => { openSheet('family'); renderFamily(); };
$('m_colors').addEventListener('click', e => { const b = e.target.closest('button[data-c]'); if (b) { newColor = b.dataset.c; renderFamily(); } });
$('memberList').addEventListener('click', async e => {
  const sw = e.target.closest('.swatches button[data-c]');
  if (sw) {
    const em = sw.parentElement.dataset.e;
    try { await Cloud.set('members', em, { color: sw.dataset.c }); } catch (err) { toast(errText(err) + ' Kolor innych osób zmienia właściciel mapy.'); }
    return;
  }
  const rm = e.target.closest('.rm');
  if (rm && await confirmBox(`Usunąć ${memberName(rm.dataset.e)} z rodziny? Ta osoba przestanie widzieć mapę.`)) {
    try { await Cloud.del('members', rm.dataset.e); } catch (err) { toast(errText(err) + ' Usuwać może właściciel mapy.'); }
  }
});
$('memberList').addEventListener('change', async e => {
  const inp = e.target.closest('input.mname'); if (!inp) return;
  const name = inp.value.trim(); if (!name || name === members[inp.dataset.e]?.name) return;
  try { await Cloud.set('members', inp.dataset.e, { name }); toast(`Zapisano imię: ${name}`); inp.blur(); }
  catch (err) { inp.value = members[inp.dataset.e]?.name || ''; toast(errText(err) + ' Imiona innych osób zmienia właściciel mapy.'); }
});
$('memberList').addEventListener('keydown', e => { if (e.key === 'Enter' && e.target.matches('input.mname')) e.target.blur(); });
$('memberForm').addEventListener('submit', async e => {
  e.preventDefault();
  const em = $('m_email').value.trim().toLowerCase(), name = $('m_name').value.trim();
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(em)) { toast('Wpisz poprawny adres e-mail.'); return; }
  try {
    await Cloud.set('members', em, { name, color: newColor }, false);
    $('m_email').value = ''; $('m_name').value = '';
    toast(`Dodano: ${name}. Wyślij tej osobie link do aplikacji.`);
  } catch (err) { toast(errText(err) + ' Dodawać może właściciel mapy.'); }
});

// ---------- moving data saved on this phone into the shared map ----------
async function importHotels(list, getPhoto, label) {
  let n = 0;
  for (const h of list) {
    if (!h || typeof h.lat !== 'number' || typeof h.lng !== 'number') continue;
    const cand = { name: String(h.name || 'Hotel'), lat: h.lat, lng: h.lng, osm: '' };
    const key = placeKeyFor(cand);
    if (!places[key]) {
      const place = {
        name: cand.name, city: String(h.city || ''), country: String(h.country || ''), cc: /^[a-z]{2}$/i.test(h.cc || '') ? h.cc.toLowerCase() : '',
        lat: h.lat, lng: h.lng, osm: '', site: String(h.site || ''), ta: String(h.ta || ''), by: me.email, updated: Date.now()
      };
      await Cloud.set('places', key, place);
      places[key] = place; // so later duplicates in the same batch merge into it
    }
    const vid = myVisitId(key);
    const prev = visits[vid];
    const photoIds = [...(prev?.photos || [])];
    for (const ph of h.photos || []) {
      try {
        const src = await getPhoto(ph); if (!src) continue;
        const data = await imageToDataUrl(src);
        const id = uid();
        await Cloud.set('photos', id, { data, email: me.email, place: key }, false);
        photoIds.push(id);
      } catch { /* skip broken photo */ }
    }
    await Cloud.set('visits', vid, {
      place: key, email: me.email, from: String(h.from || prev?.from || ''), to: String(h.to || prev?.to || ''),
      rating: Math.max(0, Math.min(5, (h.rating | 0) || prev?.rating || 0)), note: String(h.note || prev?.note || ''),
      photos: photoIds, updated: Date.now()
    }, false);
    n++;
    toast(`${label}: ${n} z ${list.length}…`, 60000);
  }
  return n;
}
async function migrateLocal() {
  const flagKey = 'migrated:' + me.email;
  try { if (localStorage.getItem(flagKey)) return; } catch { return; }
  let local = [];
  try { local = await DB.allHotels(); } catch { return; }
  if (!local.length) { try { localStorage.setItem(flagKey, '1'); } catch {} return; }
  toast(`Przenoszę ${local.length} ${plural(local.length, 'hotel', 'hotele', 'hoteli')} z tego telefonu do wspólnej mapy…`, 60000);
  try {
    const n = await importHotels(local, async pid => (await DB.getPhoto(pid))?.blob, 'Przenoszę hotele');
    localStorage.setItem(flagKey, '1');
    toast(`Gotowe: ${n} ${plural(n, 'hotel', 'hotele', 'hoteli')} z tego telefonu jest teraz na wspólnej mapie.`, 5000);
  } catch (e) { toast('Nie udało się przenieść wszystkich hoteli. Spróbuję przy następnym otwarciu.', 5000); }
}

// ---------- menu ----------
$('menuBtn').onclick = () => { $('whoami').textContent = me ? `Zalogowano: ${memberName(me.email)} (${me.email})` : ''; openSheet('menu'); };
$('importBtn').onclick = () => $('importFile').click();
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'mapa-hoteli' || !Array.isArray(data.hotels)) throw new Error('format');
    closeSheets();
    const n = await importHotels(data.hotels, async ph => typeof ph?.data === 'string' && ph.data.startsWith('data:image/') ? ph.data : null, 'Wczytuję');
    toast(`Wczytano ${n} ${plural(n, 'hotel', 'hotele', 'hoteli')} jako Twoje pobyty.`, 4000);
  } catch { toast('To nie wygląda na plik z Mapy hoteli.'); }
});
$('logoutBtn').onclick = $('logoutBtn2').onclick = async () => { closeSheets(); await Cloud.signOut(); };

let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
$('installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('installBtn').hidden = true; };
window.addEventListener('appinstalled', () => toast('Zainstalowano. Ikona jest na ekranie głównym.'));

// ---------- sign-in and live data ----------
function showLogin(text, canLogout) {
  $('login').hidden = false;
  $('loginText').textContent = text;
  $('loginBtn').hidden = !!canLogout;
  $('logoutBtn2').hidden = !canLogout;
}
$('loginBtn').onclick = async () => {
  $('loginBtn').disabled = true;
  try { await Cloud.signIn(); }
  catch (e) { if (e.code !== 'auth/popup-closed-by-user' && e.code !== 'auth/cancelled-popup-request') toast('Logowanie nie powiodło się. Spróbuj jeszcze raz.'); }
  finally { $('loginBtn').disabled = false; }
};

// One-time wish of the map owner (2026-12-24): "Aleksandra" is called "Ola". Only the owner may write the marker,
// so it runs from his phone; a name changed later in "Rodzina" is never overwritten again.
function renameOla() {
  for (const [e, m] of Object.entries(members)) if (m.name === 'Aleksandra' && !m.renamed) Cloud.set('members', e, { name: 'Ola', renamed: true }).catch(() => {});
  // Krzysiek's pins in RAL 6027 (light green), once; a colour picked later in "Rodzina" stays.
  for (const [e, m] of Object.entries(members)) if (m.name === 'Krzysiek' && (m.color || '').toLowerCase() === '#14b8a6' && !m.recolored) Cloud.set('members', e, { color: '#81c0bb', recolored: true }).catch(() => {});
}
async function start(user) {
  me = user; members = {}; places = {}; visits = {}; shown = null; fitted = false; dataReady = false; tried.clear(); found.clear();
  closeSheets(); setMode('globe'); render();
  if (!user) { showLogin('Rodzinna mapa hoteli. Zaloguj się swoim kontem Google.'); return; }
  let member = null;
  try { member = await Cloud.get('members', user.email); } catch { member = null; }
  if (!member) {
    showLogin(`Konto ${user.email} nie jest na liście rodziny. Poproś właściciela mapy, żeby dodał ten adres w „Rodzina”.`, true);
    return;
  }
  $('login').hidden = true;
  let ready = 0;
  const done = () => { if (++ready === 3) { dataReady = true; render(); fitOnce(); migrateLocal(); renameOla(); } else render(); };
  const onErr = () => toast('Brak połączenia z bazą. Pokazuję zapisane dane.');
  let first = { m: true, p: true, v: true };
  Cloud.watch('members', m => { members = m; first.m ? (first.m = false, done()) : render(); }, onErr);
  Cloud.watch('places', m => { places = withFound(m); first.p ? (first.p = false, done()) : render(); }, onErr);
  Cloud.watch('visits', m => { visits = m; first.v ? (first.v = false, done()) : render(); }, onErr);
}

if (!window.FIREBASE_CONFIG) {
  showLogin('Aplikacja jest w trakcie konfiguracji. Zajrzyj za chwilę.');
  $('loginBtn').hidden = true;
} else {
  Cloud.init(window.FIREBASE_CONFIG);
  Cloud.onAuth(start);
}

// ---------- service worker (offline + install) ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').then(r => r.update()).catch(() => {});
  // When a new version takes over, reload once so the phone never keeps running the old app.
  let reloaded = false, hadCtrl = !!navigator.serviceWorker.controller;
  navigator.serviceWorker.addEventListener('controllerchange', () => { if (hadCtrl && !reloaded && $('form').hidden) { reloaded = true; location.reload(); } hadCtrl = true; });
}
})();
