// Bezpośrednie linki: strona hotelu i jego strona na TripAdvisorze.
// Kolejność: OpenStreetMap, Wikidata, a na końcu wyniki wyszukiwarki odczytane przez microlink.io
// (darmowy limit zapytań dziennie). Nigdy nie zwraca linku do wyszukiwarki.
const HotelLinks = (() => {
'use strict';
class Busy extends Error {} // limit albo brak sieci: spróbujemy innym razem
const plain = s => (s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const GENERIC = new Set('hotel hotels hostel hotelu the and by a i de la le el du des da di resort spa apartments apartamenty pensjonat boutique inn suites house villa'.split(' '));
const words = s => plain(s).split(' ').filter(w => w.length > 2 && !GENERIC.has(w));
const OTHER = /(^|\.)(google|bing|duckduckgo|yahoo|yandex|baidu|booking|expedia|hotels|agoda|trivago|kayak|airbnb|hrs|holidaycheck|travelocity|orbitz|priceline|ebookers|lastminute|tui|itaka|rainbow|wakacje|fly|esky|skyscanner|momondo|trip|ctrip|facebook|instagram|twitter|x|tiktok|youtube|linkedin|pinterest|wikipedia|wikidata|wikimedia|wikivoyage|openstreetmap|foursquare|yelp|zomato|mapquest|apple|waze|nocowanie|noclegi|e-turysta|meteor|travelplanet|hotelscombined|hostelworld|otelz|ostrovok|splendia|tablethotels|mrandmrssmith|slh|kiwi|lonelyplanet|tripadvisor)\.[a-z.]+$/i;
const https = u => { try { const x = new URL(u); return /^https?:$/.test(x.protocol) ? x.href : ''; } catch { return ''; } };
const isSearch = u => /duckduckgo\.com|google\.[a-z.]+\/(search|url)|bing\.com\/search/i.test(u || '');

async function json(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
  try {
    const r = await fetch(url, { signal: c.signal, credentials: 'omit' });
    if (r.status === 429 || r.status >= 500) throw new Busy(String(r.status));
    return r.ok ? await r.json() : null;
  } catch (e) { throw e instanceof Busy ? e : new Busy(e.message); } finally { clearTimeout(t); }
}

// Wikidata: hotel o tej samej nazwie, nie dalej niż ~1,5 km od pinezki.
async function wikidataNear(p) {
  if (typeof p.lat !== 'number' || !words(p.name).length) return {};
  const j = await json(`https://www.wikidata.org/w/api.php?action=wbsearchentities&search=${encodeURIComponent(p.name)}&language=en&type=item&limit=5&format=json&origin=*`);
  const ids = (j?.search || []).map(h => h.id); if (!ids.length) return {};
  const e = (await json(`https://www.wikidata.org/w/api.php?action=wbgetentities&ids=${ids.join('|')}&props=claims&format=json&origin=*`))?.entities || {};
  for (const id of ids) {
    const c = e[id]?.claims || {}, co = c.P625?.[0]?.mainsnak?.datavalue?.value;
    if (!co || Math.abs(co.latitude - p.lat) > .015 || Math.abs(co.longitude - p.lng) > .02) continue;
    return Search.wikidataLinks(id);
  }
  return {};
}

// OpenStreetMap przez Overpass (bez limitu dziennego): hotel o tej nazwie do ~300 m od pinezki, z adresem strony.
async function overpassNear(p) {
  const w = words(p.name); if (typeof p.lat !== 'number' || !w.length) return {};
  const q = `[out:json][timeout:20];nwr(around:300,${p.lat},${p.lng})[tourism~"^(hotel|guest_house|hostel|motel|apartment|resort)$"][name];out tags 40;`;
  const j = await json('https://overpass-api.de/api/interpreter?data=' + encodeURIComponent(q));
  for (const el of j?.elements || []) {
    const t = el.tags || {}, n = new Set(plain([t.name, t['name:en'], t['name:pl'], t.brand].join(' ')).split(' '));
    if (!w.every(k => n.has(k))) continue;
    const wd = t.wikidata ? await Search.wikidataLinks(t.wikidata) : {};
    return { site: t.website || t['contact:website'] || t.url || wd.site, ta: wd.ta };
  }
  return {};
}

// Wyniki wyszukiwarki Google (adresy i tytuły), pobrane przez microlink.io, bo przeglądarka nie może ich czytać sama.
let quotaUntil = 0;
async function results(q) {
  if (Date.now() < quotaUntil) throw new Busy('limit');
  // Każde zapytanie zużywa dzienny limit, a Google przez microlink zwraca pustą stronę (sprawdzone 2026-12-24),
  // więc najpierw DuckDuckGo, potem Bing, a Google na końcu.
  const engines = [
    { url: 'https://html.duckduckgo.com/html/?q=' + encodeURIComponent(q), sel: 'a.result__a' },
    { url: 'https://www.bing.com/search?setlang=en&q=' + encodeURIComponent(q), sel: 'li.b_algo h2 a' },
    { url: 'https://www.google.com/search?hl=en&num=10&q=' + encodeURIComponent(q), sel: '#search a:has(h3)', tsel: '#search a:has(h3) h3' }
  ];
  let busy = null;
  for (const en of engines) {
    const qs = new URLSearchParams({ url: en.url, meta: 'false', 'data.links.selectorAll': en.sel, 'data.links.attr': 'href', 'data.titles.selectorAll': en.tsel || en.sel, 'data.titles.attr': 'text' });
    let j;
    try { j = await json('https://api.microlink.io/?' + qs); }
    catch (e) { if (e.message === '429') { quotaUntil = Date.now() + 36e5; throw e; } busy = e; continue; }
    if (j?.status === 'fail') { if (j.code === 'ERATE') { quotaUntil = Date.now() + 36e5; throw new Busy('limit'); } continue; }
    const links = [].concat(j?.data?.links || []), titles = [].concat(j?.data?.titles || []);
    const out = links.map((h, i) => ({ url: unwrap(h), title: String(titles[i] || '') })).filter(r => r.url);
    if (out.length) return out;
  }
  if (busy) throw busy;
  return [];
}
// Wyszukiwarki owijają adres w swój link przekierowania: wyciągamy prawdziwy adres.
function unwrap(h) {
  if (typeof h !== 'string') return '';
  try {
    const u = new URL(h, h.startsWith('/url?') ? 'https://www.google.com' : 'https://duckduckgo.com');
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname) && u.pathname === '/url') return https(u.searchParams.get('q') || u.searchParams.get('url') || '');
    if (/(^|\.)google\.[a-z.]+$/.test(u.hostname)) return '';
    if (/duckduckgo\.com$/.test(u.hostname) && u.searchParams.get('uddg')) return https(u.searchParams.get('uddg'));
    if (/bing\.com$/.test(u.hostname) && u.pathname.startsWith('/ck/')) {
      const b = (u.searchParams.get('u') || '').replace(/^a1/, '').replace(/-/g, '+').replace(/_/g, '/');
      return https(atob(b + '==='.slice((b.length + 3) % 4)));
    }
    return /duckduckgo\.com$|bing\.com$/.test(u.hostname) ? '' : https(u.href);
  } catch { return ''; }
}
const host = u => { try { return new URL(u).hostname.replace(/^www\./, ''); } catch { return ''; } };
const isTa = u => /(^|\.)tripadvisor\.[a-z.]+$/i.test(host(u)) && /\/Hotel_Review-|\/VacationRentalReview-|\/Hotel_B-/i.test(u);
function pickSite(list, p) {
  const w = words(p.name); if (!w.length) return '';
  for (const r of list) {
    const h = host(r.url); if (!h || OTHER.test(h)) continue;
    const t = new Set(plain(r.title + ' ' + h.replace(/[.-]/g, ' ')).split(' '));
    const hj = plain(h).replace(/ /g, '');
    // cała nazwa w tytule albo jej główne słowo w adresie strony
    if (w.every(k => t.has(k)) || w.some(k => k.length > 3 && hj.includes(k))) return r.url;
  }
  return '';
}
function pickTa(list, p) {
  const w = words(p.name);
  for (const r of list) {
    if (!isTa(r.url)) continue;
    const t = plain(r.title + ' ' + decodeURIComponent(r.url).replace(/[_-]/g, ' '));
    if (!w.length || w.some(k => t.includes(k))) return r.url.split('#')[0];
  }
  return '';
}

// Zwraca { site, ta, partial }: puste pole oznacza, że nie znaleźliśmy pewnego adresu.
async function find(p) {
  const out = { site: isSearch(p.site) ? '' : https(p.site), ta: isSearch(p.ta) ? '' : https(p.ta), partial: false };
  const done = () => out.site && out.ta;
  let busy = null;
  const step = async fn => { if (done()) return; try { const r = await fn(); if (!out.site && r?.site) out.site = https(/^https?:/i.test(r.site) ? r.site : 'https://' + r.site); if (!out.ta && r?.ta) out.ta = https(r.ta); } catch (e) { busy = e; } };
  await step(async () => {
    const det = p.osm ? await Search.osmDetails(p.osm) : null, t = det?.extratags || {};
    const wd = await Search.wikidataLinks(t.wikidata);
    return { site: t.website || t['contact:website'] || t.url || wd.site, ta: wd.ta };
  });
  await step(() => overpassNear(p));
  await step(() => wikidataNear(p));
  const where = [p.city, p.country].filter(Boolean).join(' ');
  await step(async () => { const list = await results(`${p.name} ${where}`); return { site: pickSite(list, p), ta: pickTa(list, p) }; });
  if (!out.ta) await step(async () => ({ ta: pickTa(await results(`site:tripadvisor.com ${p.name} ${p.city || ''}`), p) }));
  out.partial = !!busy && !done();
  return out;
}
return { find, isSearch, unwrap, pickSite, pickTa };
})();
