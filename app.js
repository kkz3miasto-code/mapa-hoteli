(() => {
'use strict';

// ---------- helpers ----------
const $ = id => document.getElementById(id);
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));
const uid = () => Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
const safeUrl = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const flag = cc => cc && /^[a-z]{2}$/i.test(cc) ? String.fromCodePoint(...[...cc.toUpperCase()].map(c => 0x1F1A5 + c.charCodeAt(0))) : '🏨';
const nights = h => {
  if (!h.from || !h.to) return 0;
  const d = (new Date(h.to + 'T12:00') - new Date(h.from + 'T12:00')) / 864e5;
  return d > 0 ? Math.round(d) : 0;
};
const fmtDate = d => d ? new Date(d + 'T12:00').toLocaleDateString('pl-PL', { day: 'numeric', month: 'short', year: 'numeric' }) : '';
const plural = (n, one, few, many) => n === 1 ? one : (n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14)) ? few : many;

function toast(msg) {
  const t = $('toast'); t.textContent = msg; t.hidden = false;
  clearTimeout(toast.t); toast.t = setTimeout(() => t.hidden = true, 2600);
}
function confirmBox(text, yes = 'Usuń') {
  return new Promise(res => {
    $('dialogText').textContent = text; $('dialogYes').textContent = yes; $('dialog').hidden = false;
    const done = v => { $('dialog').hidden = true; $('dialogYes').onclick = $('dialogNo').onclick = null; res(v); };
    $('dialogYes').onclick = () => done(true); $('dialogNo').onclick = () => done(false);
  });
}

// ---------- sheets ----------
const sheets = ['menu', 'list', 'card', 'form'];
function openSheet(id) { sheets.forEach(s => $(s).hidden = s !== id); }
function closeSheets() { sheets.forEach(s => $(s).hidden = true); }
document.addEventListener('click', e => {
  if (e.target.closest('.sheet .close')) closeSheets();
  if (e.target.closest('#viewer')) $('viewer').hidden = true;
});
document.addEventListener('keydown', e => { if (e.key === 'Escape') { closeSheets(); $('viewer').hidden = true; } });

// ---------- state ----------
let hotels = [];
const photoUrls = new Map();
async function photoUrl(id) {
  if (photoUrls.has(id)) return photoUrls.get(id);
  const p = await DB.getPhoto(id);
  if (!p) return '';
  const u = URL.createObjectURL(p.blob); photoUrls.set(id, u); return u;
}

// ---------- map ----------
const map = L.map('map', { worldCopyJump: true, zoomControl: false, minZoom: 2 }).setView([30, 10], 2);
L.control.zoom({ position: 'topright' }).addTo(map);
L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
  maxZoom: 19,
  attribution: '&copy; <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>'
}).addTo(map);

const cluster = L.markerClusterGroup({
  showCoverageOnHover: false,
  maxClusterRadius: 50,
  iconCreateFunction: c => {
    const n = c.getChildCount();
    return L.divIcon({ html: `<span>${n}</span>`, className: 'cluster', iconSize: [40, 40] });
  }
});
map.addLayer(cluster);

function pinIcon(h) {
  return L.divIcon({ className: 'pin', html: `<span><i>${flag(h.cc)}</i></span>`, iconSize: [36, 44], iconAnchor: [18, 42] });
}

let draftMarker = null;
map.on('contextmenu', e => { // long press on phones, right click on desktop
  startForm(null, { lat: e.latlng.lat, lng: e.latlng.lng });
  reverseGeocode(e.latlng.lat, e.latlng.lng);
});

// ---------- render ----------
function render() {
  cluster.clearLayers();
  hotels.forEach(h => {
    if (typeof h.lat !== 'number') return;
    const m = L.marker([h.lat, h.lng], { icon: pinIcon(h), title: h.name });
    m.on('click', () => showCard(h.id));
    cluster.addLayer(m);
  });
  const countries = new Set(hotels.map(h => (h.cc || h.country || '').toLowerCase()).filter(Boolean));
  const cities = new Set(hotels.map(h => (h.city || '').toLowerCase()).filter(Boolean));
  const n = hotels.reduce((a, h) => a + nights(h), 0);
  const stat = (v, l) => `<span><b>${v}</b> ${l}</span>`;
  $('stats').innerHTML = stat(hotels.length, plural(hotels.length, 'hotel', 'hotele', 'hoteli')) +
    stat(countries.size, plural(countries.size, 'kraj', 'kraje', 'krajów')) +
    stat(cities.size, plural(cities.size, 'miasto', 'miasta', 'miast')) +
    (n ? stat(n, plural(n, 'noc', 'noce', 'nocy')) : '');
  $('empty').hidden = hotels.length > 0;
  if (!$('list').hidden) renderList();
}

async function load() {
  try { hotels = await DB.allHotels(); } catch (e) { hotels = []; toast('Nie mogę otworzyć pamięci przeglądarki.'); }
  hotels.sort((a, b) => (b.from || '').localeCompare(a.from || ''));
  render();
  const pts = hotels.filter(h => typeof h.lat === 'number').map(h => [h.lat, h.lng]);
  if (pts.length > 1) map.fitBounds(pts, { padding: [40, 40], maxZoom: 6 });
  else if (pts.length === 1) map.setView(pts[0], 6);
}

// ---------- card ----------
async function showCard(id) {
  const h = hotels.find(x => x.id === id); if (!h) return;
  const site = safeUrl(h.site), ta = safeUrl(h.ta);
  const n = nights(h);
  const dates = h.from ? `${fmtDate(h.from)}${h.to ? ' – ' + fmtDate(h.to) : ''}${n ? ` · ${n} ${plural(n, 'noc', 'noce', 'nocy')}` : ''}` : '';
  const c = $('card');
  c.innerHTML = `
    <div class="sheetHead"><h2>${esc(h.name)}</h2><button class="icon close" aria-label="Zamknij">✕</button></div>
    <p class="where">${flag(h.cc)} ${esc([h.city, h.country].filter(Boolean).join(', '))}</p>
    ${dates ? `<p class="dates">${esc(dates)}</p>` : ''}
    ${h.rating ? `<p class="rating" aria-label="Ocena ${h.rating} na 5">${'★'.repeat(h.rating)}<span>${'★'.repeat(5 - h.rating)}</span></p>` : ''}
    <div class="gallery" id="gal"></div>
    ${h.note ? `<p class="note">${esc(h.note)}</p>` : ''}
    <div class="links">
      ${site ? `<a class="btn" href="${esc(site)}" target="_blank" rel="noopener">Strona hotelu</a>` : ''}
      ${ta ? `<a class="btn" href="${esc(ta)}" target="_blank" rel="noopener">TripAdvisor / opinie</a>` : ''}
      ${!site ? `<a class="btn" href="${esc(siteSearch(h.name, h.city))}" target="_blank" rel="noopener">Strona hotelu</a>` : ''}
      ${!ta ? `<a class="btn" href="${esc(taSearch(h.name, h.city))}" target="_blank" rel="noopener">TripAdvisor / opinie</a>` : ''}
    </div>
    <div class="actions">
      <button id="delBtn" class="danger ghost">Usuń</button>
      <button id="editBtn" class="primary">Edytuj</button>
    </div>`;
  openSheet('card');
  map.setView([h.lat, h.lng], Math.max(map.getZoom(), 12), { animate: true });
  $('editBtn').onclick = () => startForm(h);
  $('delBtn').onclick = async () => {
    if (!await confirmBox(`Usunąć „${h.name}” z mapy?`)) return;
    for (const p of h.photos || []) await DB.delPhoto(p);
    await DB.delHotel(h.id);
    hotels = hotels.filter(x => x.id !== h.id);
    closeSheets(); render(); toast('Usunięto');
  };
  const gal = $('gal');
  for (const pid of h.photos || []) {
    const u = await photoUrl(pid); if (!u) continue;
    const img = document.createElement('img'); img.src = u; img.alt = 'Zdjęcie z pobytu'; img.loading = 'lazy';
    img.addEventListener('click', () => { $('viewer').querySelector('img').src = u; $('viewer').hidden = false; });
    gal.appendChild(img);
  }
  if (!gal.children.length) gal.remove();
}

// ---------- list ----------
let countryFilter = '';
function renderList() {
  const q = $('filter').value.trim().toLowerCase();
  const byCountry = {};
  hotels.forEach(h => { const k = h.country || 'Inne'; (byCountry[k] = byCountry[k] || { n: 0, cc: h.cc }).n++; });
  $('countries').innerHTML = Object.entries(byCountry).sort((a, b) => b[1].n - a[1].n)
    .map(([k, v]) => `<button class="chip${countryFilter === k ? ' on' : ''}" data-c="${esc(k)}">${flag(v.cc)} ${esc(k)} <b>${v.n}</b></button>`).join('');
  const rows = hotels.filter(h => (!countryFilter || (h.country || 'Inne') === countryFilter) &&
    (!q || [h.name, h.city, h.country, h.note].join(' ').toLowerCase().includes(q)));
  $('hotelList').innerHTML = rows.length ? rows.map(h => `
    <li><button data-id="${esc(h.id)}">
      <span class="fl">${flag(h.cc)}</span>
      <span class="tx"><b>${esc(h.name)}</b><small>${esc([h.city, h.country].filter(Boolean).join(', '))}${h.from ? ' · ' + esc(fmtDate(h.from)) : ''}</small></span>
      ${h.rating ? `<span class="st">${'★'.repeat(h.rating)}</span>` : ''}
    </button></li>`).join('') : '<li class="none">Brak hoteli.</li>';
}
$('listBtn').onclick = () => { openSheet('list'); renderList(); };
$('filter').addEventListener('input', renderList);
$('countries').addEventListener('click', e => {
  const b = e.target.closest('.chip'); if (!b) return;
  countryFilter = countryFilter === b.dataset.c ? '' : b.dataset.c; renderList();
});
$('hotelList').addEventListener('click', e => { const b = e.target.closest('button[data-id]'); if (b) showCard(b.dataset.id); });

// ---------- form ----------
let editing = null;      // hotel being edited (copy)
let rating = 0;
let formPhotos = [];     // photo ids currently on the form
let newPhotos = [];      // photo ids added in this session of the form (to clean up on cancel)
let removedPhotos = [];

function setRating(v) {
  rating = v;
  $('f_rating').innerHTML = [1, 2, 3, 4, 5].map(i =>
    `<button type="button" role="radio" aria-checked="${i === v}" aria-label="${i} na 5" data-v="${i}" class="${i <= v ? 'on' : ''}">★</button>`).join('');
}
$('f_rating').addEventListener('click', e => { const b = e.target.closest('button'); if (b) setRating(+b.dataset.v === rating ? 0 : +b.dataset.v); });

function setPlace(p) {
  editing.lat = p.lat; editing.lng = p.lng;
  if (p.cc) editing.cc = p.cc;
  $('placeInfo').innerHTML = `📍 Pinezka: ${p.lat.toFixed(4)}, ${p.lng.toFixed(4)}`;
  $('placeInfo').classList.add('ok');
  if (draftMarker) map.removeLayer(draftMarker);
  draftMarker = L.marker([p.lat, p.lng], { icon: pinIcon(editing), opacity: .7 }).addTo(map);
}

function startForm(h, at) {
  editing = h ? { ...h } : { id: uid(), photos: [] };
  $('formTitle').textContent = h ? 'Edytuj hotel' : 'Dodaj hotel';
  $('f_name').value = editing.name || '';
  $('f_city').value = editing.city || '';
  $('f_country').value = editing.country || '';
  $('f_from').value = editing.from || '';
  $('f_to').value = editing.to || '';
  $('f_site').value = editing.site || '';
  $('f_ta').value = editing.ta || '';
  $('f_note').value = editing.note || '';
  $('q').value = ''; $('results').innerHTML = '';
  $('placeInfo').textContent = 'Wyszukaj hotel powyżej, aby postawić pinezkę.'; $('placeInfo').classList.remove('ok');
  setRating(editing.rating || 0);
  formPhotos = [...(editing.photos || [])]; newPhotos = []; removedPhotos = [];
  renderFormPhotos();
  if (at) setPlace(at);
  else if (typeof editing.lat === 'number') setPlace({ lat: editing.lat, lng: editing.lng });
  openSheet('form');
  if (!h && !at) setTimeout(() => $('q').focus(), 50);
}
$('addBtn').onclick = () => startForm(null);

async function renderFormPhotos() {
  const box = $('f_photos'); box.innerHTML = '';
  for (const pid of formPhotos) {
    const u = await photoUrl(pid); if (!u) continue;
    const d = document.createElement('div'); d.className = 'thumb';
    d.innerHTML = `<img src="${u}" alt=""><button type="button" aria-label="Usuń zdjęcie">✕</button>`;
    d.querySelector('button').onclick = () => { formPhotos = formPhotos.filter(x => x !== pid); removedPhotos.push(pid); renderFormPhotos(); };
    box.appendChild(d);
  }
}

function resizeImage(file, max = 1600, q = 0.82) {
  return new Promise((res, rej) => {
    const img = new Image(); const u = URL.createObjectURL(file);
    img.onload = () => {
      const s = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas'); c.width = Math.round(img.width * s); c.height = Math.round(img.height * s);
      c.getContext('2d').drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(u);
      c.toBlob(b => b ? res(b) : rej(new Error('blob')), 'image/jpeg', q);
    };
    img.onerror = () => { URL.revokeObjectURL(u); rej(new Error('img')); };
    img.src = u;
  });
}
$('f_files').addEventListener('change', async e => {
  const files = [...e.target.files]; e.target.value = '';
  let bad = 0;
  for (const f of files) {
    try {
      const blob = await resizeImage(f);
      const id = uid(); await DB.putPhoto({ id, blob });
      formPhotos.push(id); newPhotos.push(id);
    } catch { bad++; }
  }
  renderFormPhotos();
  if (bad) toast(`Nie udało się wczytać ${bad} ${plural(bad, 'zdjęcia', 'zdjęć', 'zdjęć')}.`);
});

// Search (OpenStreetMap Nominatim) — names in Polish, else English (Latin script)
const NOM = 'https://nominatim.openstreetmap.org';
const LANG = 'accept-language=pl,en';
const isLatin = s => !s || !/[^\u0000-\u024F\u1E00-\u1EFF\s\d.,'’()&\-–\/]/.test(s);
const latinName = (nd, fallback) => {
  if (!nd) return fallback;
  for (const k of ['name:pl', 'name:en', 'int_name', 'name:latin', 'name:en-Latn', 'name:fr', 'name:de']) if (nd[k] && isLatin(nd[k])) return nd[k];
  return fallback;
};
const cityOf = a => a.city || a.town || a.village || a.municipality || a.county || a.state || '';

// A city still written in local script: look up its English/Latin name.
async function latinCity(city, cc) {
  if (isLatin(city)) return city;
  try {
    const r = await fetch(`${NOM}/search?format=jsonv2&namedetails=1&limit=1&${LANG}&city=${encodeURIComponent(city)}${cc ? '&countrycodes=' + cc : ''}`);
    const [d] = await r.json();
    const n = latinName(d?.namedetails, '');
    return n || city;
  } catch { return city; }
}

// Official website and TripAdvisor page from Wikidata, when the hotel has an entry there.
async function wikidataLinks(qid) {
  if (!/^Q\d+$/.test(qid || '')) return {};
  try {
    const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${qid}&props=claims&format=json&origin=*`);
    const c = (await r.json()).entities?.[qid]?.claims || {};
    const val = p => c[p]?.[0]?.mainsnak?.datavalue?.value;
    const ta = val('P3134');
    return { site: typeof val('P856') === 'string' ? val('P856') : '', ta: typeof ta === 'string' ? `https://www.tripadvisor.com/${ta}` : '' };
  } catch { return {}; }
}
// DuckDuckGo "!ducky" opens the first search result directly, i.e. the hotel's own page.
const ducky = q => `https://duckduckgo.com/?q=${encodeURIComponent('!ducky ' + q)}`;
const taSearch = (name, city) => ducky(['site:tripadvisor.com', name, city].filter(Boolean).join(' '));
const siteSearch = (name, city) => ducky([name, city, 'hotel -site:booking.com -site:tripadvisor.com -site:hotels.com -site:expedia.com'].filter(Boolean).join(' '));
const cityStrict = a => a.city || a.town || a.village || a.hamlet || '';

// Photon (komoot) finds places by partial/fuzzy names much better than Nominatim; both use OpenStreetMap data.
async function photonSearch(q) {
  const c = map.getCenter();
  const r = await fetch(`https://photon.komoot.io/api/?q=${encodeURIComponent(q)}&limit=10&lang=en&lat=${c.lat.toFixed(3)}&lon=${c.lng.toFixed(3)}&location_bias_scale=0.1`);
  const j = await r.json();
  const rank = f => f.properties.osm_key === 'tourism' ? 0 : f.properties.osm_key === 'amenity' ? 1 : 2;
  return (j.features || []).filter(f => f.properties?.name).sort((a, b) => rank(a) - rank(b)).slice(0, 7).map(f => {
    const p = f.properties;
    return {
      name: p.name, lat: f.geometry.coordinates[1], lon: f.geometry.coordinates[0],
      osm: p.osm_type && p.osm_id ? p.osm_type + p.osm_id : '',
      cc: (p.countrycode || '').toLowerCase(), city: p.city || p.town || p.village || p.county || '', country: p.country || '',
      label: [p.street && (p.street + (p.housenumber ? ' ' + p.housenumber : '')), p.city, p.state, p.country].filter(Boolean).join(', ')
    };
  });
}
async function nominatimSearch(q) {
  const r = await fetch(`${NOM}/search?format=jsonv2&addressdetails=1&limit=7&${LANG}&q=${encodeURIComponent(q)}`);
  return (await r.json()).map(d => ({
    name: d.name || d.display_name.split(',')[0], lat: +d.lat, lon: +d.lon,
    osm: d.osm_type && d.osm_id ? d.osm_type[0].toUpperCase() + d.osm_id : '',
    cc: d.address?.country_code || '', city: cityOf(d.address || {}), country: d.address?.country || '', label: d.display_name
  }));
}
// Last resort: hotels that have a Wikidata entry (coordinates included).
async function wikidataSearch(q) {
  const r = await fetch(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(q)}&language=pl&uselang=pl&type=item&limit=7&format=json&origin=*`);
  const hits = (await r.json()).search || [];
  if (!hits.length) return [];
  const ids = hits.map(h => h.id).join('|');
  const e = (await (await fetch(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids}&props=claims|labels&languages=pl|en&format=json&origin=*`)).json()).entities || {};
  return hits.map(h => {
    const c = e[h.id]?.claims || {};
    const co = c.P625?.[0]?.mainsnak?.datavalue?.value;
    if (!co) return null;
    return { name: e[h.id]?.labels?.pl?.value || e[h.id]?.labels?.en?.value || h.label, lat: co.latitude, lon: co.longitude, osm: '', qid: h.id, cc: '', city: '', country: '', label: h.description || 'Wikidata' };
  }).filter(Boolean);
}
// Details for one OSM object: Polish/English names, website, Wikidata id.
async function osmDetails(osm) {
  if (!/^[NWR]\d+$/.test(osm)) return null;
  try {
    const r = await fetch(`${NOM}/lookup?format=jsonv2&addressdetails=1&namedetails=1&extratags=1&${LANG}&osm_ids=${osm}`);
    return (await r.json())[0] || null;
  } catch { return null; }
}

async function search() {
  const q = $('q').value.trim(); if (!q) return;
  $('results').innerHTML = '<li class="none">Szukam…</li>';
  let data = [];
  try { data = await photonSearch(q); } catch { /* fall back below */ }
  if (!data.length) { try { data = await nominatimSearch(q); } catch { /* next source */ } }
  if (!data.length) { try { data = await wikidataSearch(q); } catch { /* none */ } }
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
    setPlace({ lat: d.lat, lng: d.lon, cc: d.cc });
    map.setView([d.lat, d.lon], 14);
    $('results').innerHTML = '<li class="none">Pobieram stronę hotelu i TripAdvisor…</li>';
    const det = await osmDetails(d.osm);
    const a = det?.address || {}, t = det?.extratags || {};
    const name = latinName(det?.namedetails, d.name);
    if ($('f_name').value === d.name) $('f_name').value = name;
    if (a.country) $('f_country').value = a.country;
    const [city, wd] = await Promise.all([latinCity(cityStrict(a) || d.city || cityOf(a), a.country_code || d.cc), wikidataLinks(t.wikidata || d.qid)]);
    if (!d.osm && !$('f_city').value) reverseGeocode(d.lat, d.lon);
    $('f_city').value = city;
    const site = t.website || t['contact:website'] || t.url || wd.site || '';
    if (!$('f_site').value) $('f_site').value = site ? (/^https?:/i.test(site) ? site : 'https://' + site) : siteSearch(name, city);
    if (!$('f_ta').value) $('f_ta').value = wd.ta || taSearch(name, city);
    $('results').innerHTML = '';
  };
}
$('qBtn').onclick = search;
$('q').addEventListener('keydown', e => { if (e.key === 'Enter') { e.preventDefault(); search(); } });

async function reverseGeocode(lat, lng) {
  try {
    const r = await fetch(`${NOM}/reverse?format=jsonv2&${LANG}&lat=${lat}&lon=${lng}`);
    const d = await r.json(); const a = d.address || {};
    if (!$('f_city').value) $('f_city').value = await latinCity(cityOf(a), a.country_code);
    if (!$('f_country').value) $('f_country').value = a.country || '';
    if (a.country_code && editing) { editing.cc = a.country_code; }
    if (a.tourism === undefined && d.name && !$('f_name').value && d.category === 'tourism') $('f_name').value = d.name;
  } catch { /* offline: user types it */ }
}

$('hotelForm').addEventListener('submit', async e => {
  e.preventDefault();
  if (typeof editing.lat !== 'number') { toast('Najpierw znajdź hotel w wyszukiwarce albo przytrzymaj palec na mapie.'); $('q').focus(); return; }
  Object.assign(editing, {
    name: $('f_name').value.trim(), city: $('f_city').value.trim(), country: $('f_country').value.trim(),
    from: $('f_from').value, to: $('f_to').value, site: $('f_site').value.trim(), ta: $('f_ta').value.trim(),
    note: $('f_note').value.trim(), rating, photos: formPhotos, updated: Date.now()
  });
  for (const p of removedPhotos) await DB.delPhoto(p);
  await DB.putHotel(editing);
  const i = hotels.findIndex(x => x.id === editing.id);
  if (i >= 0) hotels[i] = editing; else hotels.unshift(editing);
  if (draftMarker) { map.removeLayer(draftMarker); draftMarker = null; }
  const id = editing.id; editing = null;
  render(); showCard(id); toast('Zapisano');
});
async function cancelForm() {
  for (const p of newPhotos) await DB.delPhoto(p);
  newPhotos = [];
  if (draftMarker) { map.removeLayer(draftMarker); draftMarker = null; }
  closeSheets();
}
$('cancelBtn').onclick = cancelForm;
$('form').querySelector('.close').addEventListener('click', cancelForm);

// ---------- menu: share / import / install ----------
$('menuBtn').onclick = () => openSheet('menu');

function blobToDataUrl(b) { return new Promise(r => { const f = new FileReader(); f.onload = () => r(f.result); f.readAsDataURL(b); }); }
async function dataUrlToBlob(u) { return (await fetch(u)).blob(); }

$('shareBtn').onclick = async () => {
  if (!hotels.length) { toast('Najpierw dodaj jakiś hotel.'); return; }
  toast('Przygotowuję plik…');
  const out = [];
  for (const h of hotels) {
    const photos = [];
    for (const pid of h.photos || []) { const p = await DB.getPhoto(pid); if (p) photos.push({ id: pid, data: await blobToDataUrl(p.blob) }); }
    out.push({ ...h, photos });
  }
  const json = JSON.stringify({ app: 'mapa-hoteli', version: 1, exported: new Date().toISOString(), hotels: out });
  const name = `moje-hotele-${new Date().toLocaleDateString('sv')}.json`;
  const file = new File([json], name, { type: 'application/json' });
  try {
    if (navigator.canShare && navigator.canShare({ files: [file] })) {
      await navigator.share({ files: [file], title: 'Moje hotele', text: 'Otwórz w aplikacji Mapa hoteli → Menu → Wczytaj listę od kogoś' });
      return;
    }
  } catch (err) { if (err.name === 'AbortError') return; }
  const a = document.createElement('a'); a.href = URL.createObjectURL(file); a.download = name;
  document.body.appendChild(a); a.click(); a.remove();
  toast('Plik zapisany w Pobranych. Wyślij go rodzinie.');
};

$('importBtn').onclick = () => $('importFile').click();
$('importFile').addEventListener('change', async e => {
  const f = e.target.files[0]; e.target.value = ''; if (!f) return;
  try {
    const data = JSON.parse(await f.text());
    if (data.app !== 'mapa-hoteli' || !Array.isArray(data.hotels)) throw new Error('format');
    let added = 0, updated = 0;
    for (const raw of data.hotels) {
      if (!raw || typeof raw.lat !== 'number' || typeof raw.lng !== 'number' || !raw.id) continue;
      const cur = hotels.find(x => x.id === raw.id);
      if (cur && (cur.updated || 0) >= (raw.updated || 0)) continue;
      const photoIds = [];
      for (const p of raw.photos || []) {
        if (typeof p?.data !== 'string' || !p.data.startsWith('data:image/')) continue;
        const id = String(p.id || uid());
        await DB.putPhoto({ id, blob: await dataUrlToBlob(p.data) }); photoIds.push(id);
      }
      const h = {
        id: String(raw.id), name: String(raw.name || 'Hotel'), city: String(raw.city || ''), country: String(raw.country || ''),
        cc: /^[a-z]{2}$/i.test(raw.cc || '') ? raw.cc : '', lat: raw.lat, lng: raw.lng, from: String(raw.from || ''), to: String(raw.to || ''),
        site: String(raw.site || ''), ta: String(raw.ta || ''), note: String(raw.note || ''),
        rating: Math.max(0, Math.min(5, raw.rating | 0)), photos: photoIds, updated: raw.updated || Date.now()
      };
      await DB.putHotel(h);
      if (cur) { hotels[hotels.indexOf(cur)] = h; updated++; } else { hotels.push(h); added++; }
    }
    closeSheets(); render();
    toast(`Wczytano: ${added} ${plural(added, 'nowy hotel', 'nowe hotele', 'nowych hoteli')}${updated ? `, zaktualizowano ${updated}` : ''}.`);
  } catch { toast('To nie wygląda na plik z Mapy hoteli.'); }
});

let installEvt = null;
window.addEventListener('beforeinstallprompt', e => { e.preventDefault(); installEvt = e; $('installBtn').hidden = false; });
$('installBtn').onclick = async () => { if (!installEvt) return; installEvt.prompt(); await installEvt.userChoice; installEvt = null; $('installBtn').hidden = true; };
window.addEventListener('appinstalled', () => toast('Zainstalowano. Ikona jest na ekranie głównym.'));

$('demoBtn').onclick = async () => {
  const demo = [
    { name: 'Hotel Bristol', city: 'Warszawa', country: 'Polska', cc: 'pl', lat: 52.2427, lng: 21.0153, from: '2024-05-10', to: '2024-05-12', rating: 5, note: 'Przykładowy wpis.' },
    { name: 'Hotel Stary', city: 'Kraków', country: 'Polska', cc: 'pl', lat: 50.0617, lng: 19.9373, from: '2023-09-01', to: '2023-09-04', rating: 4, note: 'Przykładowy wpis.' },
    { name: 'Hotel Arts Barcelona', city: 'Barcelona', country: 'Hiszpania', cc: 'es', lat: 41.3866, lng: 2.1965, from: '2022-07-15', to: '2022-07-22', rating: 4, note: 'Przykładowy wpis.' },
    { name: 'Hotel Danieli', city: 'Wenecja', country: 'Włochy', cc: 'it', lat: 45.4340, lng: 12.3423, from: '2021-10-03', to: '2021-10-06', rating: 5, note: 'Przykładowy wpis.' }
  ];
  for (const d of demo) { const h = { ...d, id: uid(), photos: [], updated: Date.now(), site: '', ta: '' }; await DB.putHotel(h); hotels.push(h); }
  closeSheets(); render();
  map.fitBounds(demo.map(d => [d.lat, d.lng]), { padding: [40, 40] });
  toast('Dodano 4 przykładowe hotele. Możesz je usunąć z karty hotelu.');
};

// ---------- service worker (offline + install) ----------
if ('serviceWorker' in navigator && location.protocol === 'https:') {
  navigator.serviceWorker.register('sw.js').catch(() => {});
}

load();
})();
