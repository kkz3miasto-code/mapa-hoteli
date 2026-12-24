// Hotel search helpers: OpenStreetMap (Photon, Nominatim), Wikidata, search-engine links.
const Search = (() => {
'use strict';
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
// Google "Szczęśliwy traf" (btnI): first result; used only internally to guess a photo, never shown as a link.
const ducky = q => `https://www.google.com/search?btnI=1&q=${encodeURIComponent(q)}`;
const taSearch = (name, city) => ducky(['site:tripadvisor.com', name, city].filter(Boolean).join(' '));
const siteSearch = (name, city) => ducky([name, city, 'hotel -site:booking.com -site:tripadvisor.com -site:hotels.com -site:expedia.com'].filter(Boolean).join(' '));
const cityStrict = a => a.city || a.town || a.village || a.hamlet || '';

// Photon (komoot) finds places by partial/fuzzy names much better than Nominatim; both use OpenStreetMap data.
async function photonSearch(q, c) {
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


return { NOM, LANG, isLatin, latinName, cityOf, cityStrict, latinCity, wikidataLinks, ducky, taSearch, siteSearch, photonSearch, nominatimSearch, wikidataSearch, osmDetails };
})();
