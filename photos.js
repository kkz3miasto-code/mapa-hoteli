// Zdjęcie hotelu z internetu, gdy rodzina nie dodała własnego.
// Kolejność: OpenStreetMap/Wikidata, strona hotelu, Wikimedia Commons, na końcu zdjęcie miasta.
const HotelPhotos = (() => {
'use strict';
const https = u => { try { const x = new URL(u); return x.protocol === 'https:' && u.length < 1500 ? x.href : ''; } catch { return ''; } };
const plain = s => (s || '').toLowerCase().replace(/ł/g, 'l').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^\p{L}\p{N}]+/gu, ' ').trim();
const GENERIC = new Set('hotel hotels hostel the and by a i de la le el resort spa apartments apartamenty pensjonat boutique inn suites'.split(' '));
const words = s => plain(s).split(' ').filter(w => w.length > 1 && !GENERIC.has(w));
class Busy extends Error {} // limit albo brak sieci: spróbujemy innym razem, nic nie zapisujemy
async function json(url) {
  const c = new AbortController(), t = setTimeout(() => c.abort(), 25000);
  try {
    const r = await fetch(url, { signal: c.signal, credentials: 'omit', referrerPolicy: 'strict-origin-when-cross-origin' });
    if (r.status === 429 || r.status >= 500) throw new Busy(String(r.status));
    return r.ok ? await r.json() : null;
  } catch (e) { throw e instanceof Busy ? e : new Busy(e.message); } finally { clearTimeout(t); }
}
const wiki = (host, q) => json(`https://${host}/w/api.php?format=json&origin=*&${new URLSearchParams(q)}`);

async function commonsFile(file) {
  const j = await wiki('commons.wikimedia.org', { action: 'query', titles: 'File:' + file.replace(/^File:/i, ''), prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: 960 });
  return usable(Object.values(j?.query?.pages || {})[0]);
}
const usable = p => { const i = p?.imageinfo?.[0]; return i && /^image\/(jpeg|png|webp)$/.test(i.mime) && i.width >= 400 && i.width / i.height > .6 && https(i.thumburl) ? { img: i.thumburl, src: https(i.descriptionurl), kind: 'commons' } : null; };

async function fromOsm(det) {
  const t = det?.extratags || {};
  const file = /^File:/i.test(t.wikimedia_commons || '') ? t.wikimedia_commons : (/commons\.wikimedia\.org\/wiki\/(File:[^?#]+)/i.exec(t.image || '') || [])[1];
  if (file) { const r = await commonsFile(decodeURIComponent(file)); if (r) return r; }
  if (/^Q\d+$/.test(t.wikidata || '')) {
    const j = await wiki('www.wikidata.org', { action: 'wbgetclaims', entity: t.wikidata, property: 'P18' });
    const f = j?.claims?.P18?.[0]?.mainsnak?.datavalue?.value;
    if (typeof f === 'string') return commonsFile(f);
  }
  return null;
}
// Zdjęcie, które hotel sam podaje do udostępniania (og:image). Pomijamy loga i miniatury.
// Bez znanej strony otwieramy pierwszy wynik wyszukiwania i sprawdzamy, czy tytuł pasuje do hotelu.
// microlink.io daje kilka zapytań dziennie za darmo; po wyczerpaniu wracamy do tego innego dnia.
let quotaUntil = 0;
async function fromSite(site, p) {
  const guess = /duckduckgo|google\.[a-z.]+\/search/.test(site);
  if (!https(site.replace(/^http:/, 'https:')) || /(^|\.)(tripadvisor|booking|facebook|instagram)\./i.test(new URL(site).hostname)) return null;
  if (Date.now() < quotaUntil) throw new Busy('limit');
  let j; try { j = await json('https://api.microlink.io/?url=' + encodeURIComponent(site)); } catch (e) { if (e.message === '429') quotaUntil = Date.now() + 36e5; throw e; }
  const i = j?.data?.image, u = https(i?.url || '');
  if (guess) { const t = new Set(plain(j?.data?.title).split(' ')); if (!words(p.name).length || !words(p.name).every(k => t.has(k))) return null; }
  if (!u || /logo|icon|favicon|\.svg|\.gif/i.test(u) || !(i.width >= 400) || !(i.width / i.height >= .75 && i.width / i.height <= 3)) return null;
  return { img: u, src: https(j.data.url || site) || site, kind: guess ? 'web' : 'site' };
}
async function fromCommons(p) {
  const w = words(p.name), city = words(p.city); if (!w.length || w.join('').length < 4) return null;
  const j = await wiki('commons.wikimedia.org', { action: 'query', generator: 'search', gsrsearch: `hotel ${p.name} ${p.city || ''} filetype:bitmap`, gsrnamespace: 6, gsrlimit: 10, prop: 'imageinfo', iiprop: 'url|size|mime', iiurlwidth: 960 });
  const ok = Object.values(j?.query?.pages || {}).sort((a, b) => a.index - b.index).filter(x => {
    const t = new Set(plain(x.title).split(' ')); // w tytule musi być cała nazwa oraz miasto albo słowo „hotel”
    return w.every(k => t.has(k)) && (t.has('hotel') || (city.length && city.every(k => t.has(k))));
  });
  for (const x of ok) { const r = usable(x); if (r) return r; }
  return null;
}
async function fromCity(p) {
  if (!p.city) return null;
  for (const host of ['pl.wikipedia.org', 'en.wikipedia.org']) {
    const j = await wiki(host, { action: 'query', titles: p.city, redirects: 1, prop: 'pageimages|coordinates|info', inprop: 'url', piprop: 'thumbnail', pithumbsize: 960, pilicense: 'free' });
    const x = Object.values(j?.query?.pages || {})[0], c = x?.coordinates?.[0], u = https(x?.thumbnail?.source || '');
    // współrzędne muszą się zgadzać, bo miasta mają imienników
    if (u && c && Math.abs(c.lat - p.lat) < 1 && Math.abs(c.lon - p.lng) < 1.5 && !/flag|coat|herb|logo|\.svg/i.test(u)) return { img: u, src: https(x.fullurl), kind: 'city' };
  }
  return null;
}
async function find(p) {
  const det = p.osm ? await Search.osmDetails(p.osm) : null, t = det?.extratags || {};
  let site = p.site || ''; if (!site || /duckduckgo|google\.[a-z.]+\/search/.test(site)) site = t.website || t['contact:website'] || t.url || Search.siteSearch(p.name, p.city);
  if (site && !/^https?:/i.test(site)) site = 'https://' + site;
  let busy = null;
  for (const step of [() => fromOsm(det), () => fromSite(site, p), () => fromCommons(p), () => fromCity(p)]) {
    try { const r = await step(); if (r) { r.partial = !!busy; return r; } } catch (e) { busy = e; }
  }
  if (busy) throw busy;
  return { img: '', src: '', kind: '' };
}
return { find, safe: https };
})();
