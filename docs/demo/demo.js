/* TPSChemVIS website demo: a step-by-step TPSCI workflow.
 *
 * Each molecule's settings and outputs were produced by TPSChemVIS
 * (scripts/build_web_demo.py) and saved under docs/demo/<slug>/ by
 * scripts/package_web_demo.py. "Run" replays the saved log and then shows the
 * saved results. Orbital pictures were rendered with VibeMol
 * (https://vibemol.org, MIT; scripts/render_demo_orbitals.js), which can also
 * be opened live through its iframe embed bridge.
 */
(function () {
  'use strict';

  var HARTREE_CM = 219474.6313705;
  var params = new URLSearchParams(location.search);
  var VIBEMOL = params.get('vibemol') || 'https://vibemol.org/';
  var ELEM = { H: '#dfe6ee', C: '#8a96a3', N: '#5b7fd6', O: '#e0615a', Cr: '#8fa3b8', Fe: '#c07a4a', Cu: '#c9874f' };
  var RAD = { H: 0.32, C: 0.6, N: 0.58, O: 0.56, Cr: 0.95, Fe: 0.95, Cu: 0.95 };
  // Categorical slots validated for each surface (dataviz reference palette).
  var THEMES = {
    dark: { series: ['#338ced', '#e76624'], cluster: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
            ref: '#6b7f92', refText: '#c3d2df', grid: '#1a2d42', base: '#344d61', axis: '#b3c5d6', text: '#dde6f0',
            ring: '#080c10', atomEdge: '#0f1820', bond: '#3a526a', bond2: '#2a3d50', occ: '#338ced', virt: '#6b7f92' },
    light: { series: ['#257de0', '#f47230'], cluster: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
            ref: '#8494a3', refText: '#364656', grid: '#e3e9ef', base: '#b9c6d2', axis: '#2f3e4e', text: '#1b2a3a',
            ring: '#ffffff', atomEdge: '#5b6b7b', bond: '#9fb0bf', bond2: '#c3cfda', occ: '#257de0', virt: '#8494a3' },
  };
  function T() { return THEMES[document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark']; }
  var cache = {};
  var $ = function (id) { return document.getElementById(id); };

  function el(tag, attrs, text) {
    var e = document.createElement(tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    if (text != null) e.textContent = text;
    return e;
  }
  function svgEl(tag, attrs) {
    var e = document.createElementNS('http://www.w3.org/2000/svg', tag);
    if (attrs) for (var k in attrs) e.setAttribute(k, attrs[k]);
    return e;
  }
  function clear(n) { while (n.firstChild) n.removeChild(n.firstChild); return n; }
  function fE(x, d) {
    if (x == null) return '—';
    var t = x.toFixed(d == null ? 6 : d);
    return /^-0(\.0*)?$/.test(t) ? t.slice(1) : t.replace('-', '−');
  }
  function sub(s) { return s.replace(/(\d+)/g, function (m) { return m.split('').map(function (c) { return '₀₁₂₃₄₅₆₇₈₉'[+c]; }).join(''); }); }
  function base(slug) { return 'demo/' + slug + '/'; }
  function getText(slug, f) {
    var key = slug + '/' + f;
    if (!cache[key]) cache[key] = fetch(base(slug) + f).then(function (r) {
      if (!r.ok) throw new Error(f + ': ' + r.status); return r.text();
    });
    return cache[key];
  }

  /* ---------- tooltip ---------- */
  var tip = $('tip');
  function showTip(evt, rows, title) {
    clear(tip);
    if (title) tip.appendChild(el('div', { style: 'margin-bottom:.25rem;color:var(--text-muted)' }, title));
    rows.forEach(function (r) {
      var d = el('div', { class: 'row' });
      if (r.color) { var i = el('i'); i.style.background = r.color; d.appendChild(i); }
      d.appendChild(el('b', null, r.value));
      d.appendChild(el('span', null, r.label));
      tip.appendChild(d);
    });
    tip.style.display = 'block';
    var x = evt.clientX + 14, y = evt.clientY + 14, w = tip.offsetWidth, h = tip.offsetHeight;
    if (x + w > innerWidth - 8) x = evt.clientX - w - 14;
    if (y + h > innerHeight - 8) y = evt.clientY - h - 14;
    tip.style.left = x + 'px'; tip.style.top = y + 'px';
  }
  function hideTip() { tip.style.display = 'none'; }

  /* ---------- geometry (2D projection on the two widest principal axes) ---------- */
  function parseXYZ(t) {
    var L = t.trim().split('\n').slice(2);
    return L.map(function (l) { var p = l.trim().split(/\s+/); return { s: p[0], x: +p[1], y: +p[2], z: +p[3] }; });
  }
  function project(atoms) {
    var n = atoms.length, c = [0, 0, 0];
    atoms.forEach(function (a) { c[0] += a.x / n; c[1] += a.y / n; c[2] += a.z / n; });
    var P = atoms.map(function (a) { return [a.x - c[0], a.y - c[1], a.z - c[2]]; });
    var C = [[0, 0, 0], [0, 0, 0], [0, 0, 0]];
    P.forEach(function (p) { for (var i = 0; i < 3; i++) for (var j = 0; j < 3; j++) C[i][j] += p[i] * p[j]; });
    function power(M, orth) {
      var v = [0.3, 0.5, 0.8];
      for (var it = 0; it < 80; it++) {
        var w = [0, 1, 2].map(function (i) { return M[i][0] * v[0] + M[i][1] * v[1] + M[i][2] * v[2]; });
        if (orth) { var d = w[0] * orth[0] + w[1] * orth[1] + w[2] * orth[2]; w = w.map(function (x, i) { return x - d * orth[i]; }); }
        var nn = Math.hypot(w[0], w[1], w[2]) || 1; v = w.map(function (x) { return x / nn; });
      }
      return v;
    }
    var e1 = power(C), e2 = power(C, e1);
    if (Math.abs(e1[0] * e2[0] + e1[1] * e2[1] + e1[2] * e2[2]) > 0.5 || !isFinite(e2[0])) e2 = [0, 1, 0];
    return P.map(function (p, i) {
      return { s: atoms[i].s, u: p[0] * e1[0] + p[1] * e1[1] + p[2] * e1[2], v: p[0] * e2[0] + p[1] * e2[1] + p[2] * e2[2],
               w: p[0] * (e1[1] * e2[2] - e1[2] * e2[1]) + p[1] * (e1[2] * e2[0] - e1[0] * e2[2]) + p[2] * (e1[0] * e2[1] - e1[1] * e2[0]), i: i };
    });
  }
  function drawGeometry(host, atoms, clusters, withHalos) {
    clear(host);
    var pr = project(atoms);
    var us = pr.map(function (p) { return p.u; }), vs = pr.map(function (p) { return p.v; });
    var pad = 1.6, u0 = Math.min.apply(null, us) - pad, u1 = Math.max.apply(null, us) + pad;
    var v0 = Math.min.apply(null, vs) - pad, v1 = Math.max.apply(null, vs) + pad;
    if (v1 - v0 < (u1 - u0) * 0.28) { var m = (v0 + v1) / 2, hh = (u1 - u0) * 0.14; v0 = m - hh; v1 = m + hh; }
    var W = 600, sc = W / (u1 - u0), H = Math.round((v1 - v0) * sc);
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Molecular geometry projected to 2D' });
    var X = function (p) { return (p.u - u0) * sc; }, Y = function (p) { return (v1 - p.v) * sc; };
    var owner = {};
    (clusters || []).forEach(function (c, k) { (c.atoms || []).forEach(function (a) { owner[a] = k; }); });
    if (withHalos) pr.forEach(function (p) {
      if (owner[p.i] == null) return;
      svg.appendChild(svgEl('circle', { cx: X(p), cy: Y(p), r: (RAD[p.s] || 0.7) * sc * 1.25 + 7,
        fill: T().cluster[owner[p.i] % 8], 'fill-opacity': '.22', stroke: T().cluster[owner[p.i] % 8], 'stroke-width': 1.5 }));
    });
    for (var i = 0; i < pr.length; i++) for (var j = i + 1; j < pr.length; j++) {
      var a = atoms[i], b = atoms[j];
      var d = Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
      var lim = 1.25 * ((RAD[a.s] || 0.7) + (RAD[b.s] || 0.7)) + 0.1;
      if (a.s === 'H' && b.s === 'H') lim = 0.9;
      if (d < lim) svg.appendChild(svgEl('line', { x1: X(pr[i]), y1: Y(pr[i]), x2: X(pr[j]), y2: Y(pr[j]), stroke: T().bond, 'stroke-width': 2 }));
    }
    if (atoms.length <= 14 && atoms.every(function (a) { return a.s === 'H'; })) {
      // chains: draw nearest-neighbour contacts so the chain reads as one molecule
      for (var k = 0; k + 1 < pr.length; k++) svg.appendChild(svgEl('line', { x1: X(pr[k]), y1: Y(pr[k]), x2: X(pr[k + 1]), y2: Y(pr[k + 1]), stroke: T().bond2, 'stroke-width': 1.5, 'stroke-dasharray': '3 4' }));
    }
    pr.slice().sort(function (p, q) { return p.w - q.w; }).forEach(function (p) {
      var r = Math.max(5, (RAD[p.s] || 0.7) * sc * 0.55);
      var g = svgEl('g', { tabindex: '0' });
      g.appendChild(svgEl('circle', { cx: X(p), cy: Y(p), r: r, fill: ELEM[p.s] || '#b0bac4', stroke: T().atomEdge, 'stroke-width': 1.5 }));
      if (r > 10 || p.s !== 'H') {
        var t = svgEl('text', { x: X(p), y: Y(p) + 4, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: '#0f1820' });
        t.textContent = p.s; g.appendChild(t);
      }
      var label = p.s + (p.i + 1) + (owner[p.i] != null ? ' · cluster ' + (owner[p.i] + 1) + ' (' + clusters[owner[p.i]].name + ')' : '');
      g.addEventListener('pointermove', function (e) { showTip(e, [{ value: label, label: '' }]); });
      g.addEventListener('pointerleave', hideTip);
      g.addEventListener('focus', function () { var b = this.getBoundingClientRect(); showTip({ clientX: b.right, clientY: b.bottom }, [{ value: label, label: '' }]); });
      g.addEventListener('blur', hideTip);
      svg.appendChild(g);
    });
    host.appendChild(svg);
  }

  /* ---------- line chart: one y-axis, crosshair + tooltip ---------- */
  function lineChart(host, opt) {
    clear(host);
    var lg = el('div', { class: 'lg' });
    opt.series.forEach(function (s) { var sp = el('span'); var i = el('i'); i.style.background = s.color; sp.appendChild(i); sp.appendChild(document.createTextNode(s.name)); lg.appendChild(sp); });
    (opt.refs || []).forEach(function (r) { var sp = el('span'); sp.appendChild(el('i', { class: 'dash' })); sp.appendChild(document.createTextNode(r.name)); lg.appendChild(sp); });
    host.appendChild(lg);

    var W = 620, H = 300, m = { l: 112, r: 18, t: 14, b: 48 };
    var xs = [], ys = [];
    opt.series.forEach(function (s) { s.pts.forEach(function (p) { xs.push(p[0]); ys.push(p[1]); }); });
    (opt.refs || []).forEach(function (r) { ys.push(r.y); });
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs);
    if (x0 === x1) { x0 -= 1; x1 += 1; }
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), span = (y1 - y0) || Math.abs(y0) * 1e-6 || 1;
    y0 -= span * 0.08; y1 += span * 0.08;
    var X = function (x) { return m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r); };
    var Y = function (y) { return m.t + (y1 - y) / (y1 - y0) * (H - m.t - m.b); };
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': opt.aria || 'chart' });

    var step = niceStep((y1 - y0) / 5), dec = Math.max(0, -Math.floor(Math.log10(step)));
    for (var t = Math.ceil(y0 / step) * step; t <= y1; t += step) {
      svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: T().grid, 'stroke-width': 1 }));
      var tl = svgEl('text', { x: m.l - 8, y: Y(t) + 5, 'text-anchor': 'end', 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      tl.textContent = fE(t, Math.min(dec, 6)); svg.appendChild(tl);
    }
    var xticks = opt.xticks || ticksInt(x0, x1);
    xticks.forEach(function (x) {
      var tx = svgEl('text', { x: X(x), y: H - m.b + 19, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      tx.textContent = String(x); svg.appendChild(tx);
    });
    var xl = svgEl('text', { x: (m.l + W - m.r) / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().text });
    xl.textContent = opt.xlabel; svg.appendChild(xl);
    var yl = svgEl('text', { x: 12, y: (m.t + H - m.b) / 2, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().text, transform: 'rotate(-90 12 ' + (m.t + H - m.b) / 2 + ')' });
    yl.textContent = opt.ylabel; svg.appendChild(yl);
    svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, stroke: T().base, 'stroke-width': 1 }));

    (opt.refs || []).forEach(function (r) {
      svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(r.y), y2: Y(r.y), stroke: T().ref, 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }));
      var rt = svgEl('text', { x: W - m.r - 4, y: Y(r.y) - 6, 'text-anchor': 'end', 'font-size': 14, 'font-family': 'monospace', fill: T().refText });
      rt.textContent = r.name; svg.appendChild(rt);
    });
    opt.series.forEach(function (s) {
      var d = s.pts.map(function (p, i) { return (i ? 'L' : 'M') + X(p[0]).toFixed(1) + ' ' + Y(p[1]).toFixed(1); }).join('');
      svg.appendChild(svgEl('path', { d: d, fill: 'none', stroke: s.color, 'stroke-width': 2, 'stroke-linejoin': 'round' }));
      s.pts.forEach(function (p) { svg.appendChild(svgEl('circle', { cx: X(p[0]), cy: Y(p[1]), r: 4, fill: s.color, stroke: T().ring, 'stroke-width': 2 })); });
    });

    var hair = svgEl('line', { y1: m.t, y2: H - m.b, stroke: T().axis, 'stroke-width': 1, opacity: 0 });
    svg.appendChild(hair);
    var hit = svgEl('rect', { x: m.l, y: m.t, width: W - m.l - m.r, height: H - m.t - m.b, fill: 'transparent', tabindex: '0' });
    var allX = Array.from(new Set(xs)).sort(function (a, b) { return a - b; });
    function at(xv, evt) {
      hair.setAttribute('x1', X(xv)); hair.setAttribute('x2', X(xv)); hair.setAttribute('opacity', 1);
      var rows = [];
      opt.series.forEach(function (s) { s.pts.forEach(function (p) { if (p[0] === xv) rows.push({ color: s.color, value: fE(p[1], 6) + ' Eₕ', label: s.name }); }); });
      (opt.extra ? opt.extra(xv) : []).forEach(function (r) { rows.push(r); });
      showTip(evt, rows, opt.xlabel + ' ' + xv);
    }
    var focusIdx = 0;
    hit.addEventListener('pointermove', function (e) {
      var b = svg.getBoundingClientRect(), xv = x0 + ((e.clientX - b.left) / b.width * W - m.l) / (W - m.l - m.r) * (x1 - x0);
      var best = allX.reduce(function (a, c) { return Math.abs(c - xv) < Math.abs(a - xv) ? c : a; }, allX[0]);
      at(best, e);
    });
    hit.addEventListener('pointerleave', function () { hair.setAttribute('opacity', 0); hideTip(); });
    hit.addEventListener('keydown', function (e) {
      if (e.key !== 'ArrowRight' && e.key !== 'ArrowLeft') return;
      e.preventDefault();
      focusIdx = Math.max(0, Math.min(allX.length - 1, focusIdx + (e.key === 'ArrowRight' ? 1 : -1)));
      var b = svg.getBoundingClientRect();
      at(allX[focusIdx], { clientX: b.left + X(allX[focusIdx]) / W * b.width, clientY: b.top + 20 });
    });
    hit.addEventListener('blur', function () { hair.setAttribute('opacity', 0); hideTip(); });
    svg.appendChild(hit);
    host.appendChild(svg);
  }
  function niceStep(raw) {
    var p = Math.pow(10, Math.floor(Math.log10(raw))), f = raw / p;
    return (f < 1.5 ? 1 : f < 3 ? 2 : f < 7 ? 5 : 10) * p;
  }
  function ticksInt(a, b) {
    var n = b - a, st = Math.max(1, Math.ceil(n / 8)), out = [];
    for (var x = Math.ceil(a); x <= b; x += st) out.push(x);
    return out;
  }

  /* ---------- table helper ---------- */
  function table(host, head, rows) {
    clear(host);
    var th = el('thead'), tr = el('tr');
    head.forEach(function (h) { tr.appendChild(el('th', /[α-ωⁿ⟨]/.test(h) ? { style: 'text-transform:none' } : null, h)); });
    th.appendChild(tr); host.appendChild(th);
    var tb = el('tbody');
    rows.forEach(function (r) {
      var row = el('tr');
      r.forEach(function (c) {
        var td = el('td');
        if (c && c.nodeType) td.appendChild(c); else td.textContent = c;
        row.appendChild(td);
      });
      tb.appendChild(row);
    });
    host.appendChild(tb);
  }
  function kv(host, pairs) {
    clear(host);
    pairs.forEach(function (p) {
      var d = el('div', { class: 'info-kv' });
      d.appendChild(el('span', { class: 'k' }, p[0]));
      d.appendChild(el('span', { class: p[2] ? 'vp' : 'v' }, p[1]));
      host.appendChild(d);
    });
  }
  function swatch(k, name) {
    var s = el('span', { class: 'cpill' }, name);
    s.style.background = T().cluster[k % 8] + '30'; s.style.color = T().cluster[k % 8];
    return s;
  }

  /* ---------- molden parsing (for the orbital list) ---------- */
  function parseMolden(t) {
    var i = t.indexOf('[MO]'); if (i < 0) return [];
    var out = [], cur = null;
    t.slice(i + 4).split('\n').forEach(function (l) {
      var m;
      if ((m = /^\s*Ene\s*=\s*(\S+)/i.exec(l))) { cur = { e: parseFloat(m[1]) }; out.push(cur); }
      else if (cur && (m = /^\s*Occup\s*=\s*(\S+)/i.exec(l))) cur.occ = parseFloat(m[1]);
      else if (cur && (m = /^\s*Spin\s*=\s*(\S+)/i.exec(l))) cur.spin = m[1];
    });
    return out;
  }


  /* ---------- small charts specific to the workflow ---------- */

  // Orbital energy levels: occupied / virtual, HOMO and LUMO labelled.
  function levelDiagram(host, orbs, nalpha, nbeta) {
    clear(host);
    var W = 620, H = 260, m = { l: 70, r: 170, t: 12, b: 16 };
    var es = orbs.map(function (o) { return o.e; });
    var lo = Math.min.apply(null, es), hi = Math.max.apply(null, es), pad = (hi - lo) * 0.06 || 0.1;
    lo -= pad; hi += pad;
    var Y = function (e) { return m.t + (hi - e) / (hi - lo) * (H - m.t - m.b); };
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Orbital energy level diagram' });
    var step = niceStep((hi - lo) / 5);
    for (var t = Math.ceil(lo / step) * step; t <= hi; t += step) {
      svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: T().grid }));
      var tl = svgEl('text', { x: m.l - 8, y: Y(t) + 5, 'text-anchor': 'end', 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      tl.textContent = fE(t, Math.max(0, -Math.floor(Math.log10(step)))); svg.appendChild(tl);
    }
    var yl = svgEl('text', { x: 12, y: H / 2, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().text, transform: 'rotate(-90 12 ' + H / 2 + ')' });
    yl.textContent = 'ε (Eₕ)'; svg.appendChild(yl);
    var homo = -1;
    orbs.forEach(function (o, k) { if (o.occ > 0) homo = k; });
    // spread near-degenerate levels sideways so they stay visible
    var x0 = m.l + 20, x1 = W - m.r - 20, slots = [];
    orbs.forEach(function (o, k) {
      var y = Y(o.e), lane = 0;
      while (slots.some(function (s) { return s.lane === lane && Math.abs(s.y - y) < 5; })) lane++;
      slots.push({ y: y, lane: lane });
      var wdt = 70, gap = 12, xs = x0 + lane * (wdt + gap);
      if (xs + wdt > x1) xs = x1 - wdt;
      var occ = o.occ > 0;
      var g = svgEl('g', { tabindex: '0' });
      g.appendChild(svgEl('rect', { x: xs - 4, y: y - 6, width: wdt + 8, height: 12, fill: 'transparent' }));
      g.appendChild(svgEl('line', { x1: xs, x2: xs + wdt, y1: y, y2: y, stroke: occ ? T().occ : T().virt, 'stroke-width': 2, 'stroke-linecap': 'round' }));
      var lab = 'MO ' + o.i + '  ε = ' + fE(o.e, 4) + ' Eₕ  occ ' + o.occ;
      g.addEventListener('pointermove', function (e) { showTip(e, [{ value: fE(o.e, 4) + ' Eₕ', label: 'MO ' + o.i + ', occupation ' + o.occ }]); });
      g.addEventListener('pointerleave', hideTip);
      g.setAttribute('aria-label', lab);
      svg.appendChild(g);
      if (k === homo || k === homo + 1) {
        var tx = svgEl('text', { x: W - m.r + 8, y: y + 4, 'font-size': 14, 'font-family': 'monospace', fill: T().text });
        tx.textContent = (k === homo ? 'HOMO ' : 'LUMO ') + fE(o.e, 3);
        svg.appendChild(tx);
      }
    });
    host.appendChild(svg);
    var lg = el('div', { class: 'part-legend' });
    [['occupied', T().occ], ['virtual', T().virt]].forEach(function (x) { var sp = el('span'); var i = el('i'); i.style.background = x[1]; sp.appendChild(i); sp.appendChild(document.createTextNode(x[0])); lg.appendChild(sp); });
    host.appendChild(lg);
  }

  // Extrapolation: E(TPSCI) and E(TPSCI+PT2) against dE = E(TPSCI+PT2) - E(TPSCI).
  // Both straight-line fits reach dE = 0 at the same energy (the second is the first plus dE).
  function extrapChart(host, ex, eFci) {
    clear(host);
    var c0 = T().series[0], c1 = T().series[1];
    var lg = el('div', { class: 'lg' });
    [['E(TPSCI)', c0, ''], ['E(TPSCI+PT2)', c1, ''], ex.points.some(function (p) { return !p.fit; }) ? ['not in fit', T().axis, 'dot'] : null, eFci != null ? ['E(FCI)', null, 'dash'] : null]
      .filter(Boolean).forEach(function (x) {
        var sp = el('span'); var i = el('i', x[2] ? { class: x[2] } : null);
        if (x[2] === 'dot') i.style.color = x[1]; else if (x[1]) i.style.background = x[1];
        sp.appendChild(i); sp.appendChild(document.createTextNode(x[0])); lg.appendChild(sp);
      });
    host.appendChild(lg);
    var pts = ex.points.map(function (p) { return { x: p.de_pt2 * 1000, v: p.e_var, t: p.e_var + p.de_pt2, fit: p.fit, thresh: p.thresh }; });
    var W = 620, H = 320, m = { l: 116, r: 20, t: 14, b: 50 };
    // Scale to the fitted points: loose thresholds sit far out and would flatten the linear region.
    var fp = pts.filter(function (p) { return p.fit; });
    var xs = fp.map(function (p) { return p.x; }).concat([0]);
    var ys = [ex.e_extrap];
    fp.forEach(function (p) { ys.push(p.v, p.t); });
    if (eFci != null) ys.push(eFci);
    var x0 = Math.min.apply(null, xs), x1 = Math.max.apply(null, xs), xp = (x1 - x0) * 0.08 || 1; x0 -= xp; x1 += xp;
    var y0 = Math.min.apply(null, ys), y1 = Math.max.apply(null, ys), yp = (y1 - y0) * 0.1 || 1e-4; y0 -= yp; y1 += yp;
    var inR = function (p) { return p.x >= x0 && p.x <= x1 && Math.min(p.v, p.t) >= y0 && Math.max(p.v, p.t) <= y1; };
    var off = pts.filter(function (p) { return !inR(p); });
    pts = pts.filter(inR);
    var X = function (x) { return m.l + (x - x0) / (x1 - x0) * (W - m.l - m.r); };
    var Y = function (y) { return m.t + (y1 - y) / (y1 - y0) * (H - m.t - m.b); };
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'E(TPSCI) and E(TPSCI+PT2) against the PT2 correction, extrapolated to zero correction' });
    var ys5 = niceStep((y1 - y0) / 5), yd = Math.max(0, -Math.floor(Math.log10(ys5)));
    for (var t = Math.ceil(y0 / ys5) * ys5; t <= y1; t += ys5) {
      svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(t), y2: Y(t), stroke: T().grid }));
      var tl = svgEl('text', { x: m.l - 8, y: Y(t) + 5, 'text-anchor': 'end', 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      tl.textContent = fE(t, Math.min(yd, 7)); svg.appendChild(tl);
    }
    var xs5 = niceStep((x1 - x0) / 6), xd = Math.max(0, -Math.floor(Math.log10(xs5)));
    for (var u = Math.ceil(x0 / xs5) * xs5; u <= x1; u += xs5) {
      var tx = svgEl('text', { x: X(u), y: H - m.b + 19, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      tx.textContent = fE(u, Math.min(xd, 4)); svg.appendChild(tx);
    }
    svg.appendChild(svgEl('line', { x1: X(0), x2: X(0), y1: m.t, y2: H - m.b, stroke: T().base, 'stroke-dasharray': '2 4' }));
    svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, stroke: T().base }));
    var xl = svgEl('text', { x: (m.l + W - m.r) / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().text });
    xl.textContent = 'ΔE = E(TPSCI+PT2) − E(TPSCI)  (mEₕ)'; svg.appendChild(xl);
    var yl = svgEl('text', { x: 12, y: (m.t + H - m.b) / 2, 'text-anchor': 'middle', 'font-size': 14, 'font-family': 'monospace', fill: T().text, transform: 'rotate(-90 12 ' + (m.t + H - m.b) / 2 + ')' });
    yl.textContent = 'E (Eₕ)'; svg.appendChild(yl);
    if (eFci != null) {
      svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(eFci), y2: Y(eFci), stroke: T().ref, 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }));
      var ft = svgEl('text', { x: m.l + 6, y: Y(eFci) - 6, 'font-size': 14, 'font-family': 'monospace', fill: T().refText });
      ft.textContent = 'E(FCI)'; svg.appendChild(ft);
    }
    var fx = fp.map(function (p) { return p.x; });
    var xb = Math.min.apply(null, fx);          // most negative dE among fitted points
    [[ex.slope, c0], [ex.slope + 1, c1]].forEach(function (f) {
      // slope is per Eh of dE; x is in mEh
      svg.appendChild(svgEl('line', { x1: X(xb), x2: X(0), y1: Y(ex.e_extrap + f[0] * xb / 1000), y2: Y(ex.e_extrap), stroke: f[1], 'stroke-width': 2 }));
    });
    pts.forEach(function (p) {
      [[p.v, c0, 'E(TPSCI)'], [p.t, c1, 'E(TPSCI+PT2)']].forEach(function (q) {
        var g = svgEl('g', { tabindex: '0' });
        g.appendChild(svgEl('circle', { cx: X(p.x), cy: Y(q[0]), r: 12, fill: 'transparent' }));
        g.appendChild(svgEl('circle', { cx: X(p.x), cy: Y(q[0]), r: 5, fill: p.fit ? q[1] : T().ring, stroke: p.fit ? T().ring : q[1], 'stroke-width': 2 }));
        var rows = [{ color: c0, value: fE(p.v, 6) + ' Eₕ', label: 'E(TPSCI)' }, { color: c1, value: fE(p.t, 6) + ' Eₕ', label: 'E(TPSCI+PT2)' },
                    { value: fE(p.x, 3) + ' mEₕ', label: 'ΔE' }];
        g.addEventListener('pointermove', function (e) { showTip(e, rows, 'thresh_cipsi ' + p.thresh + (p.fit ? '' : ' (not in fit)')); });
        g.addEventListener('pointerleave', hideTip);
        svg.appendChild(g);
      });
    });
    var gx = svgEl('g', { tabindex: '0' });
    gx.appendChild(svgEl('rect', { x: X(0) - 10, y: Y(ex.e_extrap) - 10, width: 20, height: 20, fill: 'transparent' }));
    gx.appendChild(svgEl('path', { d: 'M' + X(0) + ' ' + (Y(ex.e_extrap) - 7) + 'l7 7l-7 7l-7-7z', fill: T().text, stroke: T().ring, 'stroke-width': 2 }));
    gx.addEventListener('pointermove', function (e) { showTip(e, [{ value: fE(ex.e_extrap, 6) + ' Eₕ', label: 'extrapolated (ΔE → 0)' }]); });
    gx.addEventListener('pointerleave', hideTip);
    svg.appendChild(gx);
    var lab = svgEl('text', { x: X(0) - 10, y: Y(ex.e_extrap) + 20, 'text-anchor': 'end', 'font-size': 14, 'font-family': 'monospace', fill: T().text });
    lab.textContent = 'E(ΔE→0) ' + fE(ex.e_extrap, 6); svg.appendChild(lab);
    host.appendChild(svg);
    if (off.length) host.appendChild(el('p', { class: 'wz-note' }, 'Off-scale, not in fit: thresh_cipsi ' +
      off.map(function (p) { return p.thresh + ' (ΔE ' + fE(p.x, 2) + ' mEₕ)'; }).join(', ') + '. See the table below.'));
  }

  /* ---------- VibeMol live viewer (optional, from the orbital step) ---------- */
  var vm = { frame: null, token: null, ready: false, seq: 0, pending: {}, loaded: null };
  function vmToken() {
    var a = new Uint8Array(40); crypto.getRandomValues(a);
    return Array.from(a, function (b) { return 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]; }).join('');
  }
  function vmRequest(command, p) {
    return new Promise(function (resolve) {
      var id = 'r' + (++vm.seq); vm.pending[id] = resolve;
      vm.frame.contentWindow.postMessage({ channel: 'vibemol.embed', v: 1, token: vm.token, kind: 'request', id: id, command: command, params: p }, '*');
    });
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!vm.frame || e.source !== vm.frame.contentWindow || !d || d.channel !== 'vibemol.embed' || d.token !== vm.token) return;
    if (d.kind === 'ready') { vm.ready = true; vmShow(); }
    if (d.kind === 'response' && vm.pending[d.id]) { vm.pending[d.id](d.result); delete vm.pending[d.id]; }
  });
  function vmShow() {
    if (!vm.ready || !st.s) return;
    var slug = st.s.slug, idx = st.orb + 1;
    var p = vm.loaded === slug ? Promise.resolve() : getText(slug, st.s.files.active).then(function (t) {
      return vmRequest('files.load', { files: [{ name: slug + '_active.molden', text: t }], options: { clearFirst: true } });
    }).then(function () { vm.loaded = slug; });
    p.then(function () { return vmRequest('orbitals.show', { indices: [idx], exclusive: true }); });
  }
  function vmMount(host) {
    if (!vm.frame) {
      vm.token = vmToken(); vm.ready = false; vm.loaded = null;
      vm.frame = el('iframe', { title: 'VibeMol orbital viewer', allow: 'fullscreen' });
      vm.frame.src = VIBEMOL + (VIBEMOL.indexOf('?') < 0 ? '?' : '&') + 'embed=commands#vmtoken=' + vm.token;
    }
    host.appendChild(vm.frame);
    vmShow();
  }

  /* ---------- workflow state ---------- */
  var STEPS = [
    { key: 'mol', name: 'Molecule', run: 'Load molecule' },
    { key: 'scf', name: 'SCF', run: 'Run SCF' },
    { key: 'act', name: 'Active space', run: 'Select active space' },
    { key: 'clu', name: 'Clusters', run: 'Build clusters' },
    { key: 'orb', name: 'Orbitals', run: 'Show orbitals' },
    { key: 'cmf', name: 'CMF', run: 'Run CMF' },
    { key: 'tps', name: 'TPSCI', run: 'Run TPSCI' },
    { key: 'pt2', name: 'TPSCI+PT2', run: 'Add PT2' },
    { key: 'ext', name: 'Extrapolate', run: 'Run threshold scan' },
  ];
  var st = { list: [], s: null, step: 0, done: -1, orb: 0, live: false, running: false, auto: false };

  function stepNav() {
    var ol = clear($('wzSteps'));
    STEPS.forEach(function (x, i) {
      var li = el('li', { class: 'wz-step' + (i === st.step ? ' on' : '') + (i <= st.done ? ' done' : '') });
      var b = el('button', { type: 'button' });
      b.appendChild(el('b', null, String(i + 1).padStart(2, '0')));
      b.appendChild(document.createTextNode(x.name));
      b.disabled = i > st.done + 1 || st.running;
      if (i === st.step) b.setAttribute('aria-current', 'step');
      b.addEventListener('click', function () { go(i); });
      li.appendChild(b); ol.appendChild(li);
    });
  }

  function settings(rows) {
    var h = clear($('wzSettings'));
    rows.forEach(function (r) {
      var d = el('div', { class: 'row' });
      d.appendChild(el('span', null, r[0])); d.appendChild(el('span', null, r[1]));
      h.appendChild(d);
    });
    h.hidden = !rows.length;
  }
  function stats(host, rows) {
    var d = el('div', { class: 'stat-row' });
    rows.forEach(function (x) {
      var c = el('div', { class: 'stat' });
      c.appendChild(el('div', { class: 'k' }, x[0])); c.appendChild(el('div', { class: 'v' }, x[1]));
      if (x[2]) c.appendChild(el('div', { class: 'd' }, x[2]));
      d.appendChild(c);
    });
    host.appendChild(d);
  }
  function heading(host, t) { host.appendChild(el('p', { class: 'out-h' }, t)); }
  function logBox(host, file, label) {
    if (!file) return;
    var d = el('details', { class: 'logbox' }), sm = el('summary', null, label || file), sp = el('span'), pre = el('pre');
    sm.appendChild(document.createTextNode(' ')); sm.appendChild(sp); d.appendChild(sm); d.appendChild(pre);
    d.addEventListener('toggle', function () {
      if (!d.open || pre.textContent) return;
      getText(st.s.slug, file).then(function (t) { pre.textContent = t; sp.textContent = '· ' + t.split('\n').length + ' lines'; });
    });
    var a = el('a', { class: 'inl', href: base(st.s.slug) + file, download: '', style: 'float:right;font-size:.62rem' }, 'download');
    sm.appendChild(a);
    host.appendChild(d);
  }
  function errText(d) {
    var a = Math.abs(d);
    if (a < 1e-6) return 'within 1 µEₕ of';
    return (a < 1e-3 ? (a * 1e6).toFixed(1) + ' µEₕ' : (a * 1e3).toFixed(2) + ' mEₕ') + (d > 0 ? ' above' : ' below');
  }

  /* ---------- replaying a log ---------- */
  function replay(file, filter, ms) {
    var box = $('wzRunBox'), pre = $('wzStream'), bar = $('wzProg');
    box.hidden = false; pre.textContent = ''; bar.style.width = '0';
    return getText(st.s.slug, file).then(function (t) {
      var lines = t.split('\n').filter(function (l) { return l.trim() && (!filter || filter.test(l)); });
      if (lines.length > 60) {
        var keep = [], stepN = lines.length / 60;
        for (var k = 0; k < 60; k++) keep.push(lines[Math.floor(k * stepN)]);
        keep.push(lines[lines.length - 1]); lines = keep;
      }
      var reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
      var total = reduce ? 0 : (ms || 1600), i = 0;
      return new Promise(function (resolve) {
        function tick() {
          var n = total ? Math.max(1, Math.round(lines.length / (total / 40))) : lines.length;
          for (var j = 0; j < n && i < lines.length; j++, i++) pre.textContent += lines[i].slice(0, 140) + '\n';
          pre.scrollTop = pre.scrollHeight;
          bar.style.width = (i / lines.length * 100).toFixed(1) + '%';
          if (i < lines.length) setTimeout(tick, 40); else setTimeout(resolve, 150);
        }
        tick();
      });
    }).catch(function () { box.hidden = true; });
  }
  function quick(lines) {
    // for steps whose program output is not a separate log (active space, clusters)
    var box = $('wzRunBox'), pre = $('wzStream'), bar = $('wzProg');
    box.hidden = false; pre.textContent = ''; bar.style.width = '0';
    var i = 0, reduce = matchMedia('(prefers-reduced-motion: reduce)').matches;
    return new Promise(function (resolve) {
      (function tick() {
        if (i < lines.length) { pre.textContent += lines[i++] + '\n'; bar.style.width = (i / lines.length * 100) + '%'; setTimeout(tick, reduce ? 0 : 120); }
        else setTimeout(resolve, 150);
      })();
    });
  }

  /* ---------- step renderers: describe() fills the left side, show() the output ---------- */
  var R = {};

  R.mol = {
    describe: function (s) {
      $('wzText').textContent = 'Choose the system to compute. Each comes with a geometry, basis and charge/spin state; the next steps follow the run made for it.';
      settings([]);
      var x = clear($('wzExtra')), cards = el('div', { class: 'mol-cards' });
      st.list.forEach(function (m) {
        var b = el('button', { class: 'mol-card' + (m.slug === s.slug ? ' on' : ''), type: 'button', 'aria-pressed': String(m.slug === s.slug) });
        var g = el('div'); b.appendChild(g);
        var tx = el('div'); tx.appendChild(el('strong', null, m.title)); tx.appendChild(el('small', null, m.subtitle)); b.appendChild(tx);
        getText(m.slug, 'geometry.xyz').then(function (t) { drawGeometry(g, parseXYZ(t), null, false, true); });
        b.addEventListener('click', function () { if (m.slug !== st.s.slug) choose(m.slug); });
        cards.appendChild(b);
      });
      x.appendChild(cards);
    },
    run: function () { return Promise.resolve(); },
    show: function (s, out) {
      var M = s.molecule;
      stats(out, [['Formula', sub(M.formula), M.natoms + ' atoms'], ['Basis', M.basis.toUpperCase(), M.nao + ' basis functions'],
                  ['Charge / 2S', M.charge + ' / ' + M.spin, M.spin ? 'high spin' : 'closed shell'], ['Electrons', String(M.nelec[0] + M.nelec[1]), M.nelec[0] + 'α + ' + M.nelec[1] + 'β']]);
      out.appendChild(el('p', { class: 'demo-desc-body' }, s.blurb));
      var g = el('div', { class: 'geo-wrap' }); out.appendChild(g);
      getText(s.slug, s.files.xyz).then(function (t) { drawGeometry(g, parseXYZ(t), null, false); });
      var a = el('a', { class: 'inl', href: base(s.slug) + s.files.xyz, download: '' }, 'geometry.xyz');
      out.appendChild(a);
    },
  };

  R.scf = {
    describe: function (s) {
      $('wzText').textContent = 'PySCF solves the mean-field problem and writes a checkpoint (input.chk) with the orbitals, energies and occupations. Everything after this reads that file.';
      settings([['Method', s.settings.scf || (s.molecule.spin ? 'ROHF' : 'RHF')], ['Basis', s.molecule.basis], ['Charge', String(s.molecule.charge)], ['2S', String(s.molecule.spin)]]);
      clear($('wzExtra'));
    },
    run: function (s) { return replay(s.files.scf_log, /cycle=|macro=|converged|HOMO|Initial guess|E\s*=/); },
    show: function (s, out) {
      var c = s.scf.cycles;
      stats(out, [['E(SCF)', fE(s.e_scf) + ' Eₕ', s.scf.converged ? 'converged' : ''], ['Iterations', String(c.length), s.molecule.spin ? 'second-order solver' : 'DIIS'],
                  ['Orbitals', String(s.molecule.nmo), s.molecule.nelec[1] + ' doubly occ' + (s.molecule.spin ? ', ' + s.molecule.spin + ' singly occ' : '')]]);
      if (c.length > 1) {
        heading(out, 'SCF convergence');
        var ch = el('div', { class: 'chart' }); out.appendChild(ch);
        lineChart(ch, { aria: 'SCF energy per iteration', series: [{ name: 'E(SCF)', color: T().series[0], pts: c.map(function (p) { return [p.n, p.e]; }) }],
                        xlabel: 'iteration', ylabel: 'Energy (Eₕ)' });
      }
      heading(out, 'Orbital energies' + (s.orbitals.length < s.molecule.nmo ? ' (frontier ' + s.orbitals.length + ' of ' + s.molecule.nmo + ')' : ''));
      var lv = el('div'); out.appendChild(lv);
      levelDiagram(lv, s.orbitals, s.molecule.nelec[0], s.molecule.nelec[1]);
      logBox(out, s.files.scf_log, 'PySCF log');
    },
  };

  R.act = {
    describe: function (s) {
      var aos = s.clusters.some(function (c) { return c.ao_types.length; });
      $('wzText').textContent = 'SPADE picks the active orbitals by projecting the SCF orbitals onto the atomic orbitals of the selected atoms' + (aos ? ', here only the metal 3d functions' : '') + '. Orbitals that stay outside are frozen and enter as an embedding potential.';
      var atoms = s.clusters.map(function (c) { return c.atoms; }).reduce(function (a, b) { return a.concat(b); }, []);
      settings([['Mode', 'SPADE (atom based)'], ['Atoms', atoms.length + ' selected'], ['AO filter', aos ? s.clusters[0].ao_types.join(', ') : 'all AOs'], ['Embedding', 'frozen doubly occupied orbitals']]);
      clear($('wzExtra'));
    },
    run: function (s) {
      return quick([' ---- Partitioning mode: SPADE ----', ' projector on ' + s.clusters.length + ' atom groups', ' SVD of occupied / singly occupied / virtual blocks',
        ' active orbitals: ' + s.active.n_orb + '   active electrons: ' + s.active.n_elec, ' frozen doubly occupied: ' + s.frozen_docc,
        ' writing h0.npy h1.npy h2.npy  Cact.molden', ' done']);
    },
    show: function (s, out) {
      var nmo = s.molecule.nmo, nvirt = nmo - s.frozen_docc - s.active.n_orb;
      stats(out, [['Active space', '(' + s.active.n_elec + 'e, ' + s.active.n_orb + 'o)', 'electrons, orbitals'], ['Frozen', String(s.frozen_docc), 'doubly occupied orbitals'], ['Discarded', String(nvirt), 'virtual orbitals'],
                  ['h0', fE(s.h0, 4) + ' Eₕ', 'nuclear + frozen-core energy']]);
      heading(out, 'Where the ' + nmo + ' orbitals go');
      var bar = el('div', { class: 'part-bar' }), parts = [['frozen', s.frozen_docc, T().virt], ['active', s.active.n_orb, T().series[0]], ['discarded virtual', nvirt, T().base]];
      parts.forEach(function (p) {
        if (!p[1]) return;
        var d = el('div', null, String(p[1])); d.style.flex = String(Math.max(p[1], nmo * 0.06)); d.style.background = p[2];
        d.title = p[0] + ': ' + p[1]; bar.appendChild(d);
      });
      out.appendChild(bar);
      var lg = el('div', { class: 'part-legend' });
      parts.forEach(function (p) { var sp = el('span'); var i = el('i'); i.style.background = p[2]; sp.appendChild(i); sp.appendChild(document.createTextNode(p[0] + ' (' + p[1] + ')')); lg.appendChild(sp); });
      out.appendChild(lg);
      heading(out, 'Files written to active_space/');
      ['Cact.molden'].concat(s.clusters.map(function (c) { return c.molden; })).forEach(function (f) {
        var d = el('div', { class: 'demo-save-file' }); d.appendChild(el('a', { class: 'inl', href: base(s.slug) + f, download: '' }, f)); out.appendChild(d);
      });
      out.appendChild(el('div', { class: 'demo-save-file' }, 'h0.npy · h1.npy · h2.npy (integrals, kept in the project)'));
    },
  };

  R.clu = {
    describe: function (s) {
      $('wzText').textContent = 'The active orbitals are split into clusters, one per atom group. Each cluster is solved exactly later on, and its starting occupation (nα, nβ) comes from the SCF orbitals it received.';
      settings([['Clusters', String(s.clusters.length)], ['Ansatz', s.settings.ansatz || 'FCI per cluster'], ['Reference', s.clusters.map(function (c) { return '(' + c.fspace.join(',') + ')'; }).join(' ')]]);
      clear($('wzExtra'));
    },
    run: function (s) {
      return quick([' ---- SPADE result ----', ' init_fspace = [' + s.clusters.map(function (c) { return '(' + c.fspace.join(', ') + ')'; }).join(', ') + ']',
        ' clusters    = [' + s.clusters.map(function (c) { return '[' + c.orbitals.join(', ') + ']'; }).join(', ') + ']', ' writing clusters.json', ' done']);
    },
    show: function (s, out) {
      var g = el('div', { class: 'geo-wrap' }); out.appendChild(g);
      var tb = el('table', { class: 'mt' }); out.appendChild(tb);
      getText(s.slug, s.files.xyz).then(function (t) {
        var atoms = parseXYZ(t);
        drawGeometry(g, atoms, s.clusters, true);
        table(tb, ['Cluster', 'Atoms', 'AOs', 'Orbitals', '(nα, nβ)'], s.clusters.map(function (c, k) {
          return [swatch(k, (k + 1) + ' · ' + c.name), c.atoms.map(function (a) { return atoms[a].s + (a + 1); }).join(' '),
                  c.ao_types.length ? c.ao_types.join(', ') : 'all', c.orbitals[0] + '–' + c.orbitals[c.orbitals.length - 1], '(' + c.fspace.join(', ') + ')'];
        }));
      });
    },
  };

  R.orb = {
    describe: function (s) {
      $('wzText').textContent = 'These are the active orbitals TPSChemVIS wrote to Cact.molden, drawn as isosurfaces (±0.02). Step through them one by one; each belongs to the cluster shown by its colour.';
      settings([['File', 'active_space/Cact.molden'], ['Orbitals', String(s.active.n_orb)], ['Renderer', 'VibeMol']]);
      clear($('wzExtra'));
    },
    run: function () { return Promise.resolve(); },
    show: function (s, out) {
      st.orb = Math.min(st.orb, s.active.n_orb - 1);
      var owner = [];
      s.clusters.forEach(function (c, k) { c.orbitals.forEach(function (o) { owner[o - 1] = k; }); });
      var car = el('div', { class: 'carousel' }), img = el('img', { alt: '' }), cap = el('div', { class: 'car-cap' });
      var prev = el('button', { class: 'car-nav car-prev', type: 'button', 'aria-label': 'Previous orbital' }, '‹');
      var next = el('button', { class: 'car-nav car-next', type: 'button', 'aria-label': 'Next orbital' }, '›');
      car.appendChild(img); car.appendChild(cap); car.appendChild(prev); car.appendChild(next);
      out.appendChild(car);
      var thumbs = el('div', { class: 'car-thumbs', role: 'tablist', 'aria-label': 'Active orbitals' });
      out.appendChild(thumbs);
      var occ = [];
      getText(s.slug, s.files.active).then(function (t) { occ = parseMolden(t).map(function (m) { return m.occ; }); paint(); });
      for (var i = 0; i < s.active.n_orb; i++) (function (i) {
        var b = el('button', { type: 'button', role: 'tab', 'aria-label': 'Orbital ' + (i + 1) }, String(i + 1));
        b.style.borderBottomColor = T().cluster[(owner[i] || 0) % 8];
        b.addEventListener('click', function () { st.orb = i; paint(); });
        thumbs.appendChild(b);
      })(i);
      function paint() {
        var i = st.orb, k = owner[i] || 0, c = s.clusters[k];
        if (!st.live) {
          img.hidden = false;
          img.src = base(s.slug) + (s.orbital_pictures[i] || '');
          img.alt = 'Active orbital ' + (i + 1) + ' of cluster ' + c.name;
        } else vmShow();
        cap.textContent = 'orbital ' + (i + 1) + ' / ' + s.active.n_orb + ' · cluster ' + (k + 1) + ' ' + c.name + (occ[i] != null ? ' · occ ' + (+occ[i].toFixed(2)) : '');
        Array.prototype.forEach.call(thumbs.children, function (b, j) { b.classList.toggle('on', j === i); b.setAttribute('aria-selected', String(j === i)); });
      }
      prev.addEventListener('click', function () { st.orb = (st.orb - 1 + s.active.n_orb) % s.active.n_orb; paint(); });
      next.addEventListener('click', function () { st.orb = (st.orb + 1) % s.active.n_orb; paint(); });
      car.tabIndex = 0;
      car.addEventListener('keydown', function (e) { if (e.key === 'ArrowLeft') prev.click(); if (e.key === 'ArrowRight') next.click(); });
      var live = el('button', { class: 'btn-ghost', type: 'button', style: 'margin-top:.8rem' }, st.live ? 'Back to pictures' : 'Rotate in 3D (VibeMol)');
      live.addEventListener('click', function () {
        st.live = !st.live; live.textContent = st.live ? 'Back to pictures' : 'Rotate in 3D (VibeMol)';
        if (st.live) { img.hidden = true; vmMount(car); } else if (vm.frame && vm.frame.parentNode) vm.frame.parentNode.removeChild(vm.frame);
        paint();
      });
      out.appendChild(live);
      if (st.live) { img.hidden = true; vmMount(car); }
      paint();
    },
  };

  R.cmf = {
    describe: function (s) {
      $('wzText').textContent = 'Cluster mean field solves each cluster exactly in the field of the others and rotates the orbitals with a Newton optimizer until the energy gradient vanishes.';
      settings([['Optimizer', s.settings.cmf || 'Newton'], ['Clusters', String(s.clusters.length)], ['Start', 'SPADE orbitals']]);
      clear($('wzExtra'));
    },
    run: function (s) { return replay(s.files.cmf_log, /Step:|CMF-CI Energy|E\(CMF\)|MOCluster|Solve OO-CMF/); },
    show: function (s, out) {
      var steps = s.cmf.steps, last = steps[steps.length - 1] || {};
      var rows = [['E(CMF)', fE(s.e_cmf) + ' Eₕ', 'Δ vs SCF ' + fE((s.e_cmf - s.e_scf) * 1000, 2) + ' mEₕ'], ['Newton steps', String(steps.length), '‖g‖ = ' + (last.g != null ? last.g.toExponential(1) : '—')]];
      if (s.e_fci != null) rows.push(['Correlation captured', ((s.e_cmf - s.e_scf) / (s.e_fci - s.e_scf) * 100).toFixed(1) + ' %', 'of E(FCI) − E(SCF)']);
      stats(out, rows);
      var ch = el('div', { class: 'chart' }); out.appendChild(ch);
      lineChart(ch, { aria: 'CMF energy per Newton step', series: [{ name: 'E(CMF)', color: T().series[0], pts: steps.map(function (p) { return [p.step, p.e]; }) }],
        refs: s.e_fci != null ? [{ name: 'E(FCI)', y: s.e_fci }] : [], xlabel: 'Newton step', ylabel: 'Energy (Eₕ)',
        extra: function (x) { var p = steps.filter(function (q) { return q.step === x; })[0]; return p ? [{ value: p.g.toExponential(2), label: '‖gradient‖' }] : []; } });
      logBox(out, s.files.cmf_log, 'cmf.out');
    },
  };

  function tpIters(s) {
    return s.tpsci.iterations.filter(function (x) { return x.roots.length; });
  }
  R.tps = {
    describe: function (s) {
      $('wzText').textContent = 'TPSCI starts from the CMF state and repeatedly adds the tensor products of cluster states that couple most strongly, then re-diagonalizes. thresh_cipsi sets how small a contribution may be before it is left out.';
      settings([['Settings', s.settings.tpsci || ''], ['Roots', String(s.tpsci.roots.length)], ['Cluster basis', s.settings.spin_adapt ? 'spin-adapted eigenstates' : 'cluster eigenstates']]);
      clear($('wzExtra'));
    },
    run: function (s) { return replay(s.files.tpsci_log, /Length of ASCI|Root|^\s+\d+\s+-|\[tpsci\]|Tensor Product State CI/); },
    show: function (s, out) {
      var it = tpIters(s), r0 = s.tpsci.roots[0];
      var dims = it.map(function (x) { return x.dim; }).filter(function (d) { return d != null; });
      stats(out, [['E(TPSCI)', fE(r0.e_tpsci) + ' Eₕ', s.tpsci.roots.length > 1 ? 'lowest root' : ''], ['Iterations', String(it.length), ''], ['Final size', String(dims[dims.length - 1]), 'tensor product states']]);
      var ch = el('div', { class: 'chart' }); out.appendChild(ch);
      lineChart(ch, { aria: 'TPSCI variational energy per iteration',
        series: [{ name: 'E(TPSCI)' + (s.tpsci.roots.length > 1 ? ' root 1' : ''), color: T().series[0], pts: it.map(function (x, i) { return [i + 1, x.roots[0].e]; }) }],
        refs: s.e_fci != null ? [{ name: 'E(FCI)', y: s.e_fci }] : [], xlabel: 'TPSCI iteration', ylabel: 'Energy (Eₕ)',
        extra: function (x) { var d = it[x - 1] && it[x - 1].dim; return d != null ? [{ value: String(d), label: 'tensor product states' }] : []; } });
      var showS = s.tpsci.roots.some(function (r) { return r.s2 != null; });
      var tb = el('table', { class: 'mt' }); out.appendChild(tb);
      table(tb, ['Root', 'E(TPSCI) (Eₕ)'].concat(showS ? ['⟨S²⟩', 'S'] : []), s.tpsci.roots.map(function (r, i) {
        return [String(i + 1), fE(r.e_tpsci)].concat(showS ? [r.s2.toFixed(3), r.s.toFixed(2)] : []);
      }));
      logBox(out, s.files.tpsci_log, 'export.out');
    },
  };

  R.pt2 = {
    describe: function (s) {
      $('wzText').textContent = 'Second-order perturbation theory estimates the energy of everything TPSCI left out. Adding it to the variational energy gives the TPSCI+PT2 result.';
      settings([['Correction', 'PT2, H₀ = cluster mean-field Hamiltonian'], ['PT2 FOI', '1e-8'], ['Applied to', s.tpsci.roots.length + ' root' + (s.tpsci.roots.length > 1 ? 's' : '')]]);
      clear($('wzExtra'));
    },
    run: function (s) { return replay(s.files.tpsci_log, /PT2|E\(0\)|E\(2\)|^\s+\d+\s+-\d/); },
    show: function (s, out) {
      var r0 = s.tpsci.roots[0], rows = [['E(TPSCI+PT2)', fE(r0.e_tpsci_pt2) + ' Eₕ', 'ΔE(PT2) = ' + fE((r0.e_tpsci_pt2 - r0.e_tpsci) * 1e6, 1) + ' µEₕ']];
      if (s.e_fci != null) rows.push(['vs FCI', errText(r0.e_tpsci_pt2 - s.e_fci).replace(/ (above|below|of)$/, ''), errText(r0.e_tpsci_pt2 - s.e_fci).split(' ').pop() + ' E(FCI) = ' + fE(s.e_fci)]);
      stats(out, rows);
      var it = tpIters(s);
      var ch = el('div', { class: 'chart' }); out.appendChild(ch);
      lineChart(ch, { aria: 'TPSCI and TPSCI+PT2 energy per iteration',
        series: [{ name: 'E(TPSCI)', color: T().series[0], pts: it.map(function (x, i) { return [i + 1, x.roots[0].e]; }) },
                 { name: '+PT2', color: T().series[1], pts: it.map(function (x, i) { return [i + 1, x.e_pt2_total[0]]; }).filter(function (p) { return p[1] != null; }) }],
        refs: s.e_fci != null ? [{ name: 'E(FCI)', y: s.e_fci }] : [], xlabel: 'TPSCI iteration', ylabel: 'Energy (Eₕ)',
        extra: function (x) { var d = it[x - 1] && it[x - 1].dim; return d != null ? [{ value: String(d), label: 'tensor product states' }] : []; } });
      var showS = s.tpsci.roots.some(function (r) { return r.s2 != null; });
      var tb = el('table', { class: 'mt' }); out.appendChild(tb);
      table(tb, ['Root', 'E(TPSCI)', 'ΔE(PT2) (µEₕ)', 'E(+PT2)'].concat(showS ? ['S'] : []), s.tpsci.roots.map(function (r, i) {
        return [String(i + 1), fE(r.e_tpsci), fE((r.e_tpsci_pt2 - r.e_tpsci) * 1e6, 1), fE(r.e_tpsci_pt2)].concat(showS ? [r.s.toFixed(2)] : []);
      }));
      ladder(s, out);
    },
  };

  R.ext = {
    describe: function (s) {
      $('wzText').textContent = 'Repeating TPSCI with tighter thresholds shrinks the PT2 correction ΔE = E(TPSCI+PT2) − E(TPSCI). Plotting E(TPSCI) and E(TPSCI+PT2) against ΔE and fitting straight lines through the tightest points, both lines meet at ΔE = 0: the extrapolated estimate of the exact (FCI) energy in this active space.';
      settings([['thresh_cipsi', s.scan.map(function (r) { return r.thresh; }).join(', ')], ['Fit', 'linear, tightest ' + s.extrapolation[0].points.filter(function (p) { return p.fit; }).length + ' points']]);
      clear($('wzExtra'));
    },
    run: function (s) { return replay(s.files.scan_log, /\[scan\]|\[tpsci\] E\(|Length of ASCI/, 2200); },
    show: function (s, out) {
      var ex = s.extrapolation[0];
      var rows = [['E(extrapolated)', fE(ex.e_extrap) + ' Eₕ', 'fit rms ' + (ex.rms * 1e6).toFixed(1) + ' µEₕ'], ['E(TPSCI+PT2)', fE(s.tpsci.roots[0].e_tpsci_pt2) + ' Eₕ', 'tightest run']];
      if (s.e_fci != null) rows.push(['vs FCI', errText(ex.e_extrap - s.e_fci).replace(/ (above|below|of)$/, ''), errText(ex.e_extrap - s.e_fci).split(' ').pop() + ' E(FCI)']);
      stats(out, rows);
      var ch = el('div', { class: 'chart' }); out.appendChild(ch);
      extrapChart(ch, ex, s.e_fci);
      var tb = el('table', { class: 'mt' }); out.appendChild(tb);
      table(tb, ['thresh_cipsi', 'States', 'E(TPSCI)', 'E(TPSCI+PT2)', 'ΔE (mEₕ)'], s.scan.map(function (r) {
        return [r.thresh, r.dim != null ? String(r.dim) : '—', fE(r.e_var[0]), fE(r.e_tot[0]), fE((r.e_tot[0] - r.e_var[0]) * 1000, 3)];
      }));
      if (s.extrapolation.length > 1) {
        heading(out, 'All roots');
        var t2 = el('table', { class: 'mt' }); out.appendChild(t2);
        table(t2, ['Root', 'S', 'E(extrapolated)', 'E(TPSCI+PT2)'], s.extrapolation.map(function (e) {
          var r = s.tpsci.roots[e.root];
          return [String(e.root + 1), r ? r.s.toFixed(2) : '', fE(e.e_extrap), r ? fE(r.e_tpsci_pt2) : ''];
        }));
      }
      logBox(out, s.files.scan_log, 'scan.out');
    },
  };

  function ladder(s, host) {
    var roots = s.tpsci.roots;
    if (roots.length < 2) return;
    heading(host, 'Spin ladder (TPSCI+PT2)');
    var e0 = roots[0].e_tpsci_pt2, rel = roots.map(function (r) { return (r.e_tpsci_pt2 - e0) * HARTREE_CM; });
    var W = 620, H = 190, top = 14, bot = 30, max = Math.max.apply(null, rel) || 1;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Spin ladder: state energies relative to the ground state' });
    roots.forEach(function (r, i) {
      var y = H - bot - rel[i] / max * (H - top - bot);
      svg.appendChild(svgEl('line', { x1: 110, x2: 300, y1: y, y2: y, stroke: T().series[0], 'stroke-width': 2 }));
      var t1 = svgEl('text', { x: 100, y: y + 4, 'text-anchor': 'end', 'font-size': 14, 'font-family': 'monospace', fill: T().text });
      t1.textContent = 'S = ' + Math.round(r.s); svg.appendChild(t1);
      var t2 = svgEl('text', { x: 310, y: y + 4, 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      t2.textContent = fE(rel[i], 1) + ' cm⁻¹'; svg.appendChild(t2);
    });
    var S0 = Math.round(roots[0].s), S1 = Math.round(roots[1].s);
    if (Math.abs(S1 - S0) === 1) {
      var J = -rel[1] / (S1 * (S1 + 1) - S0 * (S0 + 1));     // H = -2J SA·SB -> E(S) = -J S(S+1)
      var cap = svgEl('text', { x: 4, y: H - 6, 'font-size': 14, 'font-family': 'monospace', fill: T().axis });
      cap.textContent = 'Heisenberg fit, H = −2J Sₐ·S_b:  J ≈ ' + fE(J, 1) + ' cm⁻¹  (antiferromagnetic)';
      svg.appendChild(cap);
    }
    host.appendChild(svg);
    if (s.slug === 'cr2o') host.appendChild(el('p', { class: 'demo-desc-body', style: 'margin-top:.6rem;font-size:.8rem' },
      'This minimal model keeps only the Cr 3d orbitals, so it misses most of the superexchange through the oxo bridge; the measured coupling for this ion is roughly −225 cm⁻¹. Adding the bridging O 2p orbitals as a third cluster is the usual next step.'));
  }

  /* ---------- navigation ---------- */
  function go(i) {
    if (st.running) return;
    st.step = i;
    var x = STEPS[i], s = st.s;
    $('wzKicker').textContent = 'Step ' + String(i + 1).padStart(2, '0') + ' of 09 · ' + s.title;
    $('wzTitle').textContent = x.name === 'Molecule' ? 'Choose a molecule' : x.name;
    R[x.key].describe(s);
    $('wzRun').textContent = i <= st.done ? x.run + ' again' : x.run;
    $('wzRun').disabled = false;
    $('wzRun').hidden = i === 0;
    $('wzNext').hidden = !(i <= st.done && i < STEPS.length - 1);
    $('wzAll').hidden = st.done >= STEPS.length - 1;
    $('wzBar').textContent = s.slug + '.qcproj · ' + x.name;
    $('wzRunBox').hidden = true;
    var out = clear($('wzOut'));
    if (i <= st.done) R[x.key].show(s, out);
    else out.appendChild(el('p', { class: 'wz-empty' }, 'Press “' + x.run + '” to run this step.'));
    stepNav();
  }
  function runStep() {
    if (st.running) return Promise.resolve();
    var i = st.step, x = STEPS[i];
    st.running = true; $('wzRun').disabled = true; stepNav();
    clear($('wzOut'));
    return R[x.key].run(st.s).then(function () {
      st.running = false;
      st.done = Math.max(st.done, i);
      go(i);
      $('wzRunBox').hidden = true;
    });
  }
  function runAll() {
    st.auto = true;
    (function loop() {
      if (!st.auto) return;
      runStep().then(function () {
        if (st.step < STEPS.length - 1) { setTimeout(function () { go(st.step + 1); loop(); }, 500); } else st.auto = false;
      });
    })();
  }
  $('wzRun').addEventListener('click', function () { st.auto = false; runStep(); });
  $('wzNext').addEventListener('click', function () { go(st.step + 1); });
  $('wzAll').addEventListener('click', function () { if (st.step > st.done) runAll(); else { go(st.done + 1 < STEPS.length ? st.done + 1 : st.step); runAll(); } });

  function choose(slug) {
    return getText(slug, 'summary.json').then(function (t) {
      st.s = JSON.parse(t); st.done = 0; st.orb = 0; vm.loaded = null;
      go(0);
    }).catch(function (e) { $('wzTitle').textContent = 'Could not load ' + slug; console.error(e); });
  }
  window.addEventListener('themechange', function () { if (st.s && !st.running) go(st.step); });

  fetch('demo/index.json').then(function (r) { return r.json(); }).then(function (list) {
    st.list = list;
    var want = params.get('example');
    choose(list.some(function (x) { return x.slug === want; }) ? want : list[0].slug);
  }).catch(function (e) {
    $('wzTitle').textContent = 'The demo data could not be loaded. Serve the docs/ folder over HTTP (for example python -m http.server) to view it locally.';
    console.error(e);
  });
})();
