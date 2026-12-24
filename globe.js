// Obracany globus: kraje, pinezki w kolorach osób, przeloty między hotelami.
// Nie zna Firebase ani Leafleta; app.js podaje mu listę hoteli i słucha zdarzeń.
function createGlobe(cv, on) {
  'use strict';
  const calm = matchMedia('(prefers-reduced-motion:reduce)').matches;
  const proj = d3.geoOrthographic().clipAngle(90).precision(.4);
  const HOME = { lng: 14, lat: 38, zoom: 1.15 }, MAX = 9, TOP = 100; // TOP: miejsce na pasek u góry
  let low, high, pins = [], ids = new Set(), rot = [-HOME.lng, -HOME.lat], zoom = HOME.zoom, sel = null, active = true;
  let moving = false, raf = 0, stopFly, rest, vel = [0, 0], trip = null, trail = [], drop = null, playId = 0, w = 0, h = 0, R = 1;

  const ease = t => t < .5 ? 4 * t * t * t : 1 - (-2 * t + 2) ** 3 / 2;
  const bounce = t => { const n = 7.5625, d = 2.75; return t < 1 / d ? n * t * t : t < 2 / d ? n * (t -= 1.5 / d) * t + .75 : t < 2.5 / d ? n * (t -= 2.25 / d) * t + .9375 : n * (t -= 2.625 / d) * t + .984375; };
  const clampLat = v => Math.max(-85, Math.min(85, v));
  function tween(ms, f, done, always) {
    let t0, stop = false; if (calm && !always) ms = 1;
    const s = t => { if (stop) return; t0 ??= t; const p = Math.min(1, (t - t0) / ms); f(p); if (p < 1) requestAnimationFrame(s); else done?.(); };
    requestAnimationFrame(s); return () => { stop = true; };
  }
  const paint = () => { if (!raf && active) raf = requestAnimationFrame(() => { raf = 0; draw(); }); };
  // W ruchu rysujemy uproszczone granice, po zatrzymaniu dokładne.
  const settle = () => { clearTimeout(rest); rest = setTimeout(() => { moving = false; paint(); }, 140); };
  const visible = p => d3.geoDistance(p, [-rot[0], -rot[1]]) < 1.5;
  const lift = (p, k) => { const [x, y] = proj(p), [cx, cy] = proj.translate(); return [cx + (x - cx) * k, cy + (y - cy) * k]; };

  function drawPin(x, px, py, s, cols, dream) {
    x.save(); x.translate(px, py);
    x.beginPath(); x.moveTo(0, 0); x.bezierCurveTo(-s * .3, -s * .8, -s, -s, -s, -s * 1.8); x.arc(0, -s * 1.8, s, Math.PI, 0); x.bezierCurveTo(s, -s, s * .3, -s * .8, 0, 0); x.closePath();
    x.lineWidth = Math.max(3, s * .4); x.strokeStyle = '#fff'; x.lineJoin = 'round'; x.stroke();
    x.save(); x.clip(); cols.forEach((c, i) => { x.fillStyle = c; x.fillRect(-s + i * 2 * s / cols.length, -s * 3, 2 * s, s * 3.2); }); x.restore();
    x.fillStyle = '#fff'; x.beginPath();
    if (dream) { const r = s * .62; for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5, k = i % 2 ? r * .45 : r; x.lineTo(Math.cos(a) * k, -s * 1.8 + Math.sin(a) * k); } x.closePath(); } // hotel marzeń: gwiazdka
    else x.arc(0, -s * 1.8, s * .36, 0, 7);
    x.fill(); x.restore();
  }
  function drawArc(x, a, b, to, col, wd) {
    const f = d3.geoInterpolate(a, b), hh = Math.min(.35, d3.geoDistance(a, b) * .28), at = t => lift(f(t), 1 + hh * Math.sin(Math.PI * t));
    let pen = false; x.beginPath();
    for (let i = 0; i <= 40; i++) { const t = to * i / 40; if (visible(f(t))) { pen ? x.lineTo(...at(t)) : x.moveTo(...at(t)); pen = true; } else pen = false; }
    x.strokeStyle = col; x.lineWidth = wd; x.lineCap = 'round'; x.stroke();
    const q = at(to), l = at(Math.max(0, to - .02));
    return { q, ang: Math.atan2(q[1] - l[1], q[0] - l[0]), ok: visible(f(to)) };
  }
  const PLANE = new Path2D('M13 0Q10-2.6 4-2.6L-3-12H-6L-3-2.6-8-2.2-11-6H-13L-11 0-13 6H-11L-8 2.2-3 2.6-6 12H-3L4 2.6Q10 2.6 13 0Z');

  function size() {
    const d = Math.min(devicePixelRatio || 1, 2.5); w = cv.clientWidth; h = cv.clientHeight;
    const W = Math.round(w * d), H = Math.round(h * d);
    if (cv.width !== W || cv.height !== H) { cv.width = W; cv.height = H; }
    R = Math.max(60, Math.min(w * .45, (h - TOP - 150) * .46));
    const x = cv.getContext('2d'); x.setTransform(d, 0, 0, d, 0, 0); return x;
  }
  function draw() {
    if (!low || !cv.clientWidth) return;
    const x = size(), r = R * zoom, cx = w / 2, cy = TOP + (h - TOP - 130) / 2;
    proj.scale(r).translate([cx, cy]).rotate(rot);
    x.clearRect(0, 0, w, h); const path = d3.geoPath(proj, x);
    x.fillStyle = '#ffffff40'; x.beginPath(); x.arc(cx, cy, r + 14, 0, 7); x.fill();
    const g = x.createRadialGradient(cx - r * .35, cy - r * .4, r * .1, cx, cy, r); g.addColorStop(0, '#3d74f0'); g.addColorStop(1, '#1a359c');
    x.fillStyle = g; x.beginPath(); x.arc(cx, cy, r, 0, 7); x.fill();
    x.beginPath(); path(d3.geoGraticule10()); x.strokeStyle = '#ffffff24'; x.lineWidth = 1; x.stroke();
    const land = moving || !high ? low : high;
    for (const [mine, fill, line] of [[false, '#ffeed0', '#e0bf8c'], [true, '#ffb01f', '#c97c00']]) {
      x.beginPath(); for (const f of land) if (ids.has(+f.id) === mine) path(f);
      x.fillStyle = fill; x.fill(); x.strokeStyle = line; x.lineWidth = .7; x.stroke();
    }
    for (const [a, b] of trail) drawArc(x, a, b, 1, '#ffffffcc', 2);
    const s = 6 + Math.min(5, zoom * 1.3);
    for (const q of [...pins].sort((a, b) => (a.key === sel) - (b.key === sel) || b.lat - a.lat)) {
      const p = [q.lng, q.lat]; q.xy = null; if (!visible(p)) continue;
      const [a, b] = proj(p); if (a < -40 || a > w + 40 || b < -40 || b > h + 60) continue;
      q.xy = [a, b]; const up = drop?.key === q.key ? (1 - drop.t) * 260 : 0;
      drawPin(x, a, b - up, q.key === sel ? s * 1.65 : s, q.colors, q.dream);
    }
    if (trip) {
      const e = drawArc(x, trip.a, trip.b, trip.t, '#fff', 3.5);
      if (e.ok) { x.save(); x.translate(...e.q); x.rotate(e.ang); x.scale(1.5, 1.5); x.fillStyle = '#fff'; x.strokeStyle = '#3b1420'; x.lineWidth = 1.6; x.stroke(PLANE); x.fill(PLANE); x.restore(); }
    }
  }

  function fly(q, { ms = 1100, zoom: z = 2.6, step, done, always } = {}) {
    stopFly?.(); vel = [0, 0];
    const a = [-rot[0], -rot[1]], b = [q.lng, q.lat], d = d3.geoDistance(a, b), f = d < 1e-6 ? () => b : d3.geoInterpolate(a, b), z0 = zoom, dip = Math.min(1.3, d * .9);
    moving = true;
    stopFly = tween(ms, t => { const e = ease(t), c = f(e); rot = [-c[0], -clampLat(c[1])]; zoom = Math.max(.95, z0 + (z - z0) * e - dip * Math.sin(Math.PI * e)); step?.(e); paint(); }, () => { settle(); done?.(); }, always);
  }
  function halt() { const was = playing; playing = false; playId++; trip = null; trail = []; drop = null; stopFly?.(); vel = [0, 0]; if (was) on.play?.(false); paint(); }
  let playing = false;

  // Dotknięcia: jeden palec obraca, dwa przybliżają, krótki dotyk wybiera, długi stawia pinezkę.
  const P = new Map(); let sx, sy, far, two, hold;
  const xy = e => { const r = cv.getBoundingClientRect(); return [e.clientX - r.left, e.clientY - r.top]; };
  const zoomBy = f => { zoom = Math.max(.8, Math.min(MAX, zoom * f)); vel = [0, 0]; moving = true; paint(); settle(); if (zoom >= MAX && f > 1) { P.clear(); on.deep?.(api.view()); } };
  cv.addEventListener('contextmenu', e => { e.preventDefault(); if (e.pointerType === 'mouse' || !('ontouchstart' in window)) longPress(...xy(e)); });
  function longPress(a, b) { const c = proj.invert([a, b]); const [cx, cy] = proj.translate(); if (c && Math.hypot(a - cx, b - cy) < proj.scale()) on.hold?.({ lng: c[0], lat: c[1] }); }
  cv.addEventListener('pointerdown', e => {
    cv.setPointerCapture(e.pointerId); P.set(e.pointerId, xy(e)); clearTimeout(hold);
    if (P.size === 1) { [sx, sy] = xy(e); far = two = false; halt(); if (e.pointerType !== 'mouse') hold = setTimeout(() => { if (P.size === 1 && !far) { P.clear(); longPress(sx, sy); } }, 600); } else two = true;
  });
  cv.addEventListener('pointermove', e => {
    if (!P.has(e.pointerId)) return; const a = P.get(e.pointerId), b = xy(e); P.set(e.pointerId, b);
    if (P.size === 1) {
      if (Math.hypot(b[0] - sx, b[1] - sy) > 7) { far = true; clearTimeout(hold); }
      if (far) { const k = 58 / (R * zoom), dx = (b[0] - a[0]) * k / Math.max(.35, Math.cos(rot[1] * Math.PI / 180)), dy = (b[1] - a[1]) * k; rot = [rot[0] + dx, clampLat(rot[1] - dy)]; vel = [dx, -dy]; moving = true; clearTimeout(rest); paint(); }
    } else { const o = [...P].find(([i]) => i !== e.pointerId)[1]; zoomBy(Math.hypot(b[0] - o[0], b[1] - o[1]) / (Math.hypot(a[0] - o[0], a[1] - o[1]) || 1)); }
  });
  const up = e => {
    clearTimeout(hold); if (!P.delete(e.pointerId) || P.size) return;
    if (e.type === 'pointerup' && !far && !two) { tap(...xy(e)); return; }
    if (calm || two) return settle();
    const spin = () => { if (P.size) return; vel = vel.map(v => v * .95); if (Math.hypot(...vel) < .05) return settle(); rot = [rot[0] + vel[0], clampLat(rot[1] + vel[1])]; paint(); requestAnimationFrame(spin); }; spin();
  };
  cv.addEventListener('pointerup', up); cv.addEventListener('pointercancel', up);
  cv.addEventListener('wheel', e => { e.preventDefault(); halt(); zoomBy(Math.exp(-e.deltaY * .0015)); }, { passive: false });
  function tap(a, b) {
    let best, bd = 30, near = 0;
    for (const q of pins) if (q.xy) { const d = Math.hypot(q.xy[0] - a, q.xy[1] - 14 - b); if (d < 24) near++; if (d < bd) { bd = d; best = q; } }
    if (!best) return settle();
    api.select(best.key, { zoom: near > 1 ? Math.min(MAX - .5, Math.max(2.6, zoom * 1.7)) : undefined }); on.pick?.(best.key);
  }

  const api = {
    setPins(list, countryIds) { pins = list; ids = countryIds; if (sel && !list.some(p => p.key === sel)) sel = null; paint(); },
    // Przejście do hotelu. Z poprzednio wybranego leci samolot.
    select(key, o = {}) {
      const q = pins.find(p => p.key === key), p = pins.find(p => p.key === sel); if (!q) return;
      halt(); sel = key; const z = o.zoom || Math.max(2.6, Math.min(zoom, 6));
      const a = p && [p.lng, p.lat], b = [q.lng, q.lat], d = p && p !== q ? d3.geoDistance(a, b) : 0;
      if (d < 1e-4) return fly(q, { ...o, zoom: z });
      trip = { a, b, t: 0 };
      fly(q, { ms: 1100 + d * 800, zoom: d < .02 ? Math.max(z, 5) : z, step: t => { trip = { a, b, t }; }, done: () => { trip = null; paint(); } });
    },
    dropPin(key, done) { const q = pins.find(p => p.key === key); if (!q) return done?.(); halt(); sel = key; drop = { key, t: 0 }; const id = playId; fly(q, { ms: 1400, zoom: 2.4, done: () => tween(650, t => { if (id !== playId) return; drop = { key, t: bounce(t) }; paint(); }, () => { if (id === playId) { drop = null; paint(); } done?.(); }) }); },
    home(ms = 1500) { halt(); fly(HOME, { ms, zoom: HOME.zoom }); },
    halt,
    // stops: [{key, lng, lat, year}] w kolejności podróży
    play(stops, onStop) {
      halt(); playing = true; const id = playId; on.play?.(true);
      const next = i => {
        if (id !== playId) return;
        if (i >= stops.length) { playing = false; trip = null; on.play?.(false); fly(HOME, { ms: 1600, zoom: 1 }); return; }
        const q = stops[i], p = stops[i - 1], arrive = () => { if (id !== playId) return; sel = q.key; if (p) trail.push([[p.lng, p.lat], [q.lng, q.lat]]); trip = null; onStop(q); paint(); setTimeout(() => next(i + 1), 750); };
        if (!p) return fly(q, { ms: 900, zoom: 1.7, done: arrive, always: true });
        const a = [p.lng, p.lat], b = [q.lng, q.lat], d = d3.geoDistance(a, b);
        fly(q, { ms: 1000 + d * 900, zoom: d < .02 ? 5 : d < .12 ? 3 : 1.7, step: d < 1e-4 ? null : t => { trip = { a, b, t }; }, done: arrive, always: true });
      };
      next(0);
    },
    get playing() { return playing; },
    // Zbliżenie globusa i mapy ulic w tych samych jednostkach (zoom Leafleta).
    view() { const lat = -rot[1]; return { lng: -(((rot[0] + 540) % 360 + 360) % 360 - 180), lat, z: Math.log2(2 * Math.PI * R * zoom * Math.cos(lat * Math.PI / 180) / 256) }; },
    setView({ lng, lat, z }) { halt(); rot = [-lng, -clampLat(lat)]; zoom = Math.max(.95, Math.min(MAX * .8, 256 * 2 ** z / (2 * Math.PI * R * Math.cos(clampLat(lat) * Math.PI / 180)))); moving = false; paint(); },
    setActive(v) { active = v; if (v) paint(); else halt(); },
    countryAt(lng, lat) { return +(high || low || []).find(f => d3.geoContains(f, [lng, lat]))?.id || 0; }
  };
  const load = f => fetch(f).then(r => r.json()).then(t => topojson.feature(t, t.objects.countries).features.filter(f => +f.id !== 10));
  api.ready = load('vendor/countries-110m.json').then(f => { low = f; paint(); return load('vendor/countries-50m.json'); }).then(f => { high = f; paint(); on.loaded?.(); }).catch(() => { if (low) on.loaded?.(); else on.fail?.(); });
  new ResizeObserver(paint).observe(cv);
  return api;
}
