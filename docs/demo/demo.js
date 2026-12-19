/* TPSChemVIS website demo: replays stored pipeline results (docs/demo/<slug>/).
 * Data comes from scripts/package_web_demo.py. Orbitals are drawn by VibeMol
 * (https://vibemol.org, MIT) through its iframe embed bridge (protocol 1). */
(function () {
  'use strict';

  var HARTREE_CM = 219474.6313705;
  var params = new URLSearchParams(location.search);
  var VIBEMOL = params.get('vibemol') || 'https://vibemol.org/';
  // Categorical slots validated for each surface (dataviz reference palette).
  var THEMES = {
    dark: { series: ['#338ced', '#e76624'], cluster: ['#338ced', '#e76624', '#00a888', '#d28e05', '#e24d8b', '#0aac23', '#9887ef', '#eb6263'],
            ref: '#6b7f92', refText: '#9fb2c4', grid: '#1a2d42', base: '#344d61', axis: '#7a9ab5', text: '#dde6f0',
            ring: '#080c10', atomEdge: '#0f1820', bond: '#3a526a', bond2: '#2a3d50' },
    light: { series: ['#257de0', '#f47230'], cluster: ['#257de0', '#f47230', '#00b894', '#f2a600', '#ee7fac', '#008a17', '#6a4ce2', '#ec4647'],
            ref: '#8494a3', refText: '#5b6b7b', grid: '#e3e9ef', base: '#b9c6d2', axis: '#5b6b7b', text: '#1b2a3a',
            ring: '#ffffff', atomEdge: '#5b6b7b', bond: '#9fb0bf', bond2: '#c3cfda' },
  };
  function T() { return THEMES[document.documentElement.getAttribute('data-theme') === 'light' ? 'light' : 'dark']; }
  var ELEM = { H: '#dfe6ee', C: '#8a96a3', N: '#5b7fd6', O: '#e0615a', Cr: '#8fa3b8', Fe: '#c07a4a', Cu: '#c9874f' };
  var RAD = { H: 0.32, C: 0.6, N: 0.58, O: 0.56, Cr: 0.95, Fe: 0.95, Cu: 0.95 };

  var cache = {};
  var cur = null;            // current summary
  var curSlug = null;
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
  function fE(x, d) { return x == null ? '—' : x.toFixed(d == null ? 6 : d).replace('-', '−'); }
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
        var t = svgEl('text', { x: X(p), y: Y(p) + 4, 'text-anchor': 'middle', 'font-size': 11, 'font-family': 'monospace', fill: '#0f1820' });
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

    var W = 620, H = 300, m = { l: 92, r: 18, t: 12, b: 38 };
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
      var tl = svgEl('text', { x: m.l - 8, y: Y(t) + 4, 'text-anchor': 'end', 'font-size': 11, 'font-family': 'monospace', fill: T().axis });
      tl.textContent = fE(t, Math.min(dec, 6)); svg.appendChild(tl);
    }
    var xticks = opt.xticks || ticksInt(x0, x1);
    xticks.forEach(function (x) {
      var tx = svgEl('text', { x: X(x), y: H - m.b + 16, 'text-anchor': 'middle', 'font-size': 11, 'font-family': 'monospace', fill: T().axis });
      tx.textContent = String(x); svg.appendChild(tx);
    });
    var xl = svgEl('text', { x: (m.l + W - m.r) / 2, y: H - 4, 'text-anchor': 'middle', 'font-size': 11, 'font-family': 'monospace', fill: T().axis });
    xl.textContent = opt.xlabel; svg.appendChild(xl);
    var yl = svgEl('text', { x: 12, y: (m.t + H - m.b) / 2, 'text-anchor': 'middle', 'font-size': 11, 'font-family': 'monospace', fill: T().axis, transform: 'rotate(-90 12 ' + (m.t + H - m.b) / 2 + ')' });
    yl.textContent = opt.ylabel; svg.appendChild(yl);
    svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: H - m.b, y2: H - m.b, stroke: T().base, 'stroke-width': 1 }));

    (opt.refs || []).forEach(function (r) {
      svg.appendChild(svgEl('line', { x1: m.l, x2: W - m.r, y1: Y(r.y), y2: Y(r.y), stroke: T().ref, 'stroke-width': 1.5, 'stroke-dasharray': '6 5' }));
      var rt = svgEl('text', { x: W - m.r - 4, y: Y(r.y) - 6, 'text-anchor': 'end', 'font-size': 11, 'font-family': 'monospace', fill: T().refText });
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

  /* ---------- VibeMol embed bridge ---------- */
  var vm = { frame: null, token: null, ready: false, seq: 0, pending: {}, file: null, loadedFile: null, queue: [] };
  function token() {
    var a = new Uint8Array(40); crypto.getRandomValues(a);
    return Array.from(a, function (b) { return 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-_'[b & 63]; }).join('');
  }
  function vmRequest(command, params) {
    return new Promise(function (resolve) {
      var id = 'r' + (++vm.seq);
      vm.pending[id] = resolve;
      vm.frame.contentWindow.postMessage({ channel: 'vibemol.embed', v: 1, token: vm.token, kind: 'request', id: id, command: command, params: params }, '*');
    });
  }
  window.addEventListener('message', function (e) {
    var d = e.data;
    if (!vm.frame || e.source !== vm.frame.contentWindow || !d || d.channel !== 'vibemol.embed' || d.token !== vm.token) return;
    if (d.kind === 'ready') { vm.ready = true; $('viewerMsg').style.display = 'none'; syncViewer(); }
    if (d.kind === 'response' && vm.pending[d.id]) { vm.pending[d.id](d.result); delete vm.pending[d.id]; }
  });
  function startViewer() {
    if (vm.frame) return;
    vm.token = token();
    vm.frame = el('iframe', { title: 'VibeMol orbital viewer', allow: 'fullscreen' });
    vm.frame.src = VIBEMOL + (VIBEMOL.indexOf('?') < 0 ? '?' : '&') + 'embed=commands#vmtoken=' + vm.token;
    $('viewer').appendChild(vm.frame);
    var msg = $('viewerMsg'); clear(msg); msg.appendChild(el('span', null, 'Loading VibeMol…'));
    setTimeout(function () {
      if (vm.ready) return;
      clear(msg); msg.style.display = 'flex';
      msg.appendChild(el('span', null, 'VibeMol did not answer. You can still open the molden file in VibeMol or Jmol yourself:'));
      var a = el('a', { class: 'inl', href: base(curSlug) + vm.file, download: '' }, 'Download ' + vm.file);
      msg.appendChild(a);
    }, 20000);
  }
  var syncing = Promise.resolve();
  function syncViewer() {
    if (!vm.ready || !vm.file) return;
    var slug = curSlug, file = vm.file, idx = vm.orbital;
    syncing = syncing.then(function () {
      var p = Promise.resolve();
      if (vm.loadedFile !== slug + '/' + file) {
        p = getText(slug, file).then(function (text) {
          return vmRequest('files.load', { files: [{ name: slug + '_' + file, text: text }], options: { clearFirst: true } });
        }).then(function () { vm.loadedFile = slug + '/' + file; });
      }
      return p.then(function () {
        if (idx) return vmRequest('orbitals.show', { indices: [idx], exclusive: true });
      });
    }).catch(function (err) { console.warn('[demo] viewer', err); });
  }

  /* ---------- orbitals panel ---------- */
  function orbitalSets(s) {
    var sets = [{ file: s.files.orbitals, label: 'Canonical SCF orbitals' + (s.orbitals.length < s.molecule.nmo ? ' (frontier ' + s.orbitals.length + ' of ' + s.molecule.nmo + ')' : ''), first: s.orbitals.length ? s.orbitals[0].i : 1 }];
    sets.push({ file: s.files.active, label: 'Active orbitals · all clusters (' + s.active.n_orb + ')', first: 1 });
    s.clusters.forEach(function (c, k) { sets.push({ file: c.molden, label: 'Cluster ' + (k + 1) + ' · ' + c.name + ' (' + c.orbitals.length + ')', first: c.orbitals[0], cluster: k }); });
    return sets;
  }
  function renderOrbList(s, set) {
    var host = clear($('orbList'));
    var hd = el('div', { class: 'orb-row', style: 'cursor:default;color:var(--text-muted)' });
    ['#', 'energy (Eₕ)', 'occ'].forEach(function (x, i) { hd.appendChild(el('span', i === 2 ? { class: 'occ' } : null, x)); });
    host.appendChild(hd);
    return getText(s.slug, set.file).then(function (t) {
      var mos = parseMolden(t);
      var hi = 0;
      mos.forEach(function (m, i) { if (m.occ > 0) hi = i; });
      var pick = set.cluster == null && set.file === s.files.orbitals ? Math.min(hi + 1, mos.length) : 1;
      mos.forEach(function (m, i) {
        var label = set.first + i;
        var b = el('button', { class: 'orb-row', type: 'button' });
        b.appendChild(el('span', null, String(label)));
        b.appendChild(el('span', null, fE(m.e, 4)));
        b.appendChild(el('span', { class: 'occ' }, m.occ == null ? '' : String(+m.occ.toFixed(2))));
        b.addEventListener('click', function () {
          host.querySelectorAll('.orb-row.on').forEach(function (n) { n.classList.remove('on'); });
          b.classList.add('on'); vm.orbital = i + 1;
          $('orbBar').textContent = 'VibeMol · ' + set.label + ' · orbital ' + label;
          syncViewer();
        });
        host.appendChild(b);
        if (i + 1 === pick) setTimeout(function () { b.click(); }, 0);
      });
    });
  }

  /* ---------- render one example ---------- */
  function renderOrbitals(s) {
    var sets = orbitalSets(s), sel = clear($('orbSet'));
    sets.forEach(function (x, i) { sel.appendChild(el('option', { value: String(i) }, x.label)); });
    sel.onchange = function () { vm.file = sets[+sel.value].file; renderOrbList(s, sets[+sel.value]); };
    vm.file = sets[0].file; vm.orbital = null;
    renderOrbList(s, sets[0]);

  }

  function render(s, keepOrbitals) {
    cur = s;
    $('exTitle').textContent = s.title;
    $('exSub').textContent = s.subtitle;
    $('exBlurb').textContent = s.blurb;
    var tags = clear($('exTags'));
    s.tags.forEach(function (t, i) { tags.appendChild(el('span', { class: 'demo-tag' + (i === 0 ? ' active' : '') }, t)); });

    var roots = s.tpsci.roots, g = roots[0] || {};
    var stats = [['E(SCF)', fE(s.e_scf), ''], ['E(CMF)', fE(s.e_cmf), 'Δ vs SCF ' + fE((s.e_cmf - s.e_scf) * 1000, 1) + ' mEₕ'],
                 ['E(TPSCI+PT2)', fE(g.e_tpsci_pt2), roots.length > 1 ? 'lowest of ' + roots.length + ' roots' : '']];
    if (s.e_fci != null) stats.push(['E(FCI)', fE(s.e_fci), errText(g.e_tpsci_pt2 - s.e_fci) + ' FCI']);
    else if (roots.length > 1) stats.push(['Spin gap', fE((roots[1].e_tpsci_pt2 - roots[0].e_tpsci_pt2) * HARTREE_CM, 1) + ' cm⁻¹', 'root 2 − root 1']);
    var st = clear($('exStats'));
    stats.forEach(function (x) {
      var d = el('div', { class: 'stat' });
      d.appendChild(el('div', { class: 'k' }, x[0])); d.appendChild(el('div', { class: 'v' }, x[1]));
      if (x[2]) d.appendChild(el('div', { class: 'd' }, x[2]));
      st.appendChild(d);
    });

    // 01 molecule
    var M = s.molecule;
    $('molBar').textContent = 'Load · ' + s.slug + '.qcproj/input.chk';
    $('molText').textContent = 'The run starts from a PySCF ' + (s.molecule.spin ? 'high-spin ROHF' : 'RHF') + ' checkpoint. The app reads the geometry, basis, orbital coefficients, energies and occupations from it; the panel shows what the Load screen reports for this file.';
    kv($('molInfo'), [['Formula', sub(M.formula)], ['Atoms', String(M.natoms)], ['Basis', M.basis.toUpperCase()],
      ['Charge / 2S', M.charge + ' / ' + M.spin], ['nAO / nMO', M.nao + ' / ' + M.nmo, 1], ['Electrons', M.nelec[0] + 'α + ' + M.nelec[1] + 'β'],
      ['E(SCF)', fE(s.e_scf) + ' Eₕ', 1], ['Active space', s.active.n_elec + 'e, ' + s.active.n_orb + 'o', 1]]);
    var files = clear($('molFiles'));
    [['geometry.xyz', s.files.xyz], ['orbitals.molden', s.files.orbitals], ['Cact.molden', s.files.active], ['cmf.out', s.files.cmf_log], ['export.out', s.files.tpsci_log], ['summary.json', 'summary.json']]
      .forEach(function (f) { var d = el('div', { class: 'demo-save-file' }); d.appendChild(el('a', { class: 'inl', href: base(s.slug) + f[1], download: '' }, f[0])); files.appendChild(d); });
    getText(s.slug, s.files.xyz).then(function (t) {
      var atoms = parseXYZ(t);
      drawGeometry($('molGeo'), atoms, s.clusters, false);
      drawGeometry($('clGeo'), atoms, s.clusters, true);
    });

    // 02 orbitals
    if (!keepOrbitals) renderOrbitals(s);

    // 03 clusters
    var syms = {};
    getText(s.slug, s.files.xyz).then(function (t) {
      parseXYZ(t).forEach(function (a, i) { syms[i] = a.s + (i + 1); });
      table($('clTable'), ['Cluster', 'Atoms', 'AOs', 'Orbitals', '(nα, nβ)'], s.clusters.map(function (c, k) {
        return [swatch(k, (k + 1) + ' · ' + c.name), c.atoms.map(function (a) { return syms[a]; }).join(' '),
                c.ao_types.length ? c.ao_types.join(', ') : 'all', c.orbitals[0] + '–' + c.orbitals[c.orbitals.length - 1], '(' + c.fspace.join(', ') + ')'];
      }));
    });
    var aoNote = s.clusters.some(function (c) { return c.ao_types.length; })
      ? ' Only the ' + s.clusters[0].ao_types.join('/') + ' AOs of each metal are used in the projector, so each cluster is that metal\'s ' + s.clusters[0].ao_types.join('/') + ' shell.'
      : '';
    $('clText').textContent = 'Atoms were assigned to ' + s.clusters.length + ' clusters in SPADE mode. SPADE projects the occupied, singly occupied and virtual orbitals onto each cluster\'s atomic orbitals and keeps the best-overlapping ones, giving ' + s.active.n_orb + ' active orbitals with ' + s.active.n_elec + ' electrons; the rest is frozen as an embedding potential.' + aoNote;

    // 04 CMF
    var steps = s.cmf.steps;
    lineChart($('cmfChart'), {
      aria: 'CMF energy per Newton step',
      series: [{ name: 'E(CMF)', color: T().series[0], pts: steps.map(function (p) { return [p.step, p.e]; }) }],
      refs: s.e_fci != null ? [{ name: 'E(FCI)', y: s.e_fci }] : [],
      xlabel: 'Newton step', ylabel: 'Energy (Eₕ)',
      extra: function (x) { var p = steps.filter(function (q) { return q.step === x; })[0]; return p ? [{ value: p.g.toExponential(2), label: '‖gradient‖' }] : []; },
    });
    var last = steps[steps.length - 1] || {};
    $('cmfText').textContent = 'Each cluster is solved exactly in the mean field of the others, and the orbitals are rotated with a Newton optimizer until the gradient vanishes. The first step already includes the in-cluster correlation; later steps relax the orbitals.';
    table($('cmfTable'), ['Quantity', 'Value'], [
      ['E(SCF)', fE(s.e_scf) + ' Eₕ'], ['E(CMF)', fE(s.e_cmf) + ' Eₕ'], ['Correlation from CMF', fE((s.e_cmf - s.e_scf) * 1000, 2) + ' mEₕ'],
      ['Newton steps', String(steps.length)], ['Final ‖gradient‖', last.g != null ? last.g.toExponential(2) : '—']]
      .concat(s.e_fci != null ? [['CMF share of FCI correlation', ((s.e_cmf - s.e_scf) / (s.e_fci - s.e_scf) * 100).toFixed(1) + ' %']] : []));
    logInto('cmf', s.slug, s.files.cmf_log);

    // 05 TPSCI
    var it = s.tpsci.iterations;
    var pts0 = it.map(function (x, i) { return [i + 1, x.roots[0] && x.roots[0].e]; }).filter(function (p) { return p[1] != null; });
    var pts2 = it.map(function (x, i) { return [i + 1, x.e_pt2_total[0]]; }).filter(function (p) { return p[1] != null; });
    lineChart($('tpChart'), {
      aria: 'TPSCI energy per iteration',
      series: [{ name: 'E(TPSCI)' + (roots.length > 1 ? ' root 1' : ''), color: T().series[0], pts: pts0 }, { name: '+PT2', color: T().series[1], pts: pts2 }],
      refs: s.e_fci != null ? [{ name: 'E(FCI)', y: s.e_fci }] : [],
      xlabel: 'TPSCI iteration', ylabel: 'Energy (Eₕ)',
      extra: function (x) { var d = it[x - 1] && it[x - 1].dim; return d != null ? [{ value: String(d), label: 'tensor product states' }] : []; },
    });
    var dims = it.map(function (x) { return x.dim; }).filter(function (d) { return d != null; });
    $('tpText').textContent = 'Starting from the CMF reference, TPSCI adds the tensor products of cluster states that couple most strongly, re-diagonalizes, and repeats; second-order perturbation theory (PT2) then estimates what was left out. The wavefunction grew from ' + dims[0] + ' to ' + dims[dims.length - 1] + ' tensor product states.' + (s.e_fci != null ? ' The final TPSCI+PT2 energy is ' + errText(roots[0].e_tpsci_pt2 - s.e_fci) + ' FCI.' : '');
    var showS = roots.some(function (r) { return r.s2 != null; });
    table($('tpTable'), ['Root', 'E(TPSCI)', 'E(+PT2)'].concat(showS ? ['⟨S²⟩', 'S'] : []), roots.map(function (r, i) {
      return [String(i + 1), fE(r.e_tpsci), fE(r.e_tpsci_pt2)].concat(showS ? [r.s2.toFixed(3), r.s.toFixed(2)] : []);
    }));
    ladder(s);
    logInto('tp', s.slug, s.files.tpsci_log);
  }

  function errText(d) {
    var a = Math.abs(d);
    var v = a < 1e-3 ? (a * 1e6).toFixed(1) + ' µEₕ' : (a * 1e3).toFixed(2) + ' mEₕ';
    return a < 1e-6 ? 'within 1 µEₕ of' : v + (d > 0 ? ' above' : ' below');
  }

  function ladder(s) {
    var host = clear($('tpLadder')), roots = s.tpsci.roots;
    if (roots.length < 2) return;
    var e0 = roots[0].e_tpsci_pt2;
    var rel = roots.map(function (r) { return (r.e_tpsci_pt2 - e0) * HARTREE_CM; });
    var W = 360, H = 200, top = 16, bot = 26, max = Math.max.apply(null, rel) || 1;
    var svg = svgEl('svg', { viewBox: '0 0 ' + W + ' ' + H, role: 'img', 'aria-label': 'Spin ladder: state energies relative to the ground state' });
    roots.forEach(function (r, i) {
      var y = H - bot - rel[i] / max * (H - top - bot);
      svg.appendChild(svgEl('line', { x1: 70, x2: 200, y1: y, y2: y, stroke: T().series[0], 'stroke-width': 2 }));
      var t1 = svgEl('text', { x: 62, y: y + 4, 'text-anchor': 'end', 'font-size': 11, 'font-family': 'monospace', fill: T().text });
      t1.textContent = 'S = ' + Math.round(r.s); svg.appendChild(t1);
      var t2 = svgEl('text', { x: 208, y: y + 4, 'font-size': 11, 'font-family': 'monospace', fill: T().axis });
      t2.textContent = fE(rel[i], 1) + ' cm⁻¹'; svg.appendChild(t2);
    });
    var cap = svgEl('text', { x: 4, y: H - 4, 'font-size': 10, 'font-family': 'monospace', fill: T().axis });
    var S0 = Math.round(roots[0].s), S1 = Math.round(roots[1].s);
    var J = null;
    if (Math.abs(S1 - S0) === 1) {
      // H = -2J S_A·S_B  ->  E(S) = -J S(S+1) + const
      J = -(rel[1]) / (S1 * (S1 + 1) - S0 * (S0 + 1));
    }
    cap.textContent = J != null ? 'Heisenberg fit (H = −2J Sₐ·S_b): J ≈ ' + fE(J, 1) + ' cm⁻¹' : 'Energies relative to root 1 (TPSCI+PT2)';
    svg.appendChild(cap);
    host.className = 'ladder';
    host.appendChild(el('p', { class: 'demo-saves-label', style: 'margin-top:1rem' }, 'Spin ladder'));
    host.appendChild(svg);
  }

  function logInto(prefix, slug, file) {
    var pre = $(prefix + 'Log'); pre.textContent = '';
    getText(slug, file).then(function (t) {
      pre.textContent = t;
      $(prefix + 'LogSize').textContent = '· ' + t.split('\n').length + ' lines';
    });
  }

  /* ---------- tabs & picker ---------- */
  document.querySelectorAll('.demo-tab').forEach(function (b) {
    b.addEventListener('click', function () {
      var i = +b.dataset.step;
      document.querySelectorAll('.demo-tab').forEach(function (t, j) { t.classList.toggle('on', j === i); t.setAttribute('aria-selected', j === i); });
      document.querySelectorAll('.demo-panel').forEach(function (p, j) { p.classList.toggle('on', j === i); });
    });
  });
  $('viewerGo').addEventListener('click', startViewer);
  window.addEventListener('themechange', function () { if (cur) render(cur, true); });

  function select(slug) {
    curSlug = slug;
    document.querySelectorAll('.ex-btn').forEach(function (b) { b.classList.toggle('on', b.dataset.slug === slug); b.setAttribute('aria-selected', b.dataset.slug === slug); });
    var key = slug + '/summary.json';
    getText(slug, 'summary.json').then(function (t) { render(JSON.parse(t)); })
      .catch(function (e) { $('exTitle').textContent = 'Could not load ' + key; console.error(e); });
  }

  fetch('demo/index.json').then(function (r) { return r.json(); }).then(function (list) {
    var pk = $('exPicker');
    list.forEach(function (x) {
      var b = el('button', { class: 'ex-btn', type: 'button', role: 'tab', 'data-slug': x.slug }, x.title);
      b.appendChild(el('small', null, x.subtitle));
      b.addEventListener('click', function () { select(x.slug); });
      pk.appendChild(b);
    });
    select(params.get('example') || list[0].slug);
  }).catch(function (e) {
    $('exTitle').textContent = 'The demo data could not be loaded. Serve the docs/ folder over HTTP (for example python -m http.server) to view it locally.';
    console.error(e);
  });
})();
