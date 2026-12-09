/* ---- core.js ---- */
/* core.js: helpers shared by every widget. Classic script (no modules) so the site also works from file://. */
(function () {
  'use strict';
  var EDU = window.EDU || {};
  var SVGNS = 'http://www.w3.org/2000/svg';

  function el(tag, attrs, kids) {
    var n = document.createElement(tag);
    setAttrs(n, attrs);
    append(n, kids);
    return n;
  }
  function svg(tag, attrs, kids) {
    var n = document.createElementNS(SVGNS, tag);
    setAttrs(n, attrs);
    append(n, kids);
    return n;
  }
  function setAttrs(n, attrs) {
    if (!attrs) return;
    Object.keys(attrs).forEach(function (k) {
      var v = attrs[k];
      if (v === null || v === undefined || v === false) return;
      if (k === 'text') n.textContent = v;
      else if (k === 'html') n.innerHTML = v;
      else if (k === 'on') Object.keys(v).forEach(function (e) { n.addEventListener(e, v[e]); });
      else n.setAttribute(k, v === true ? '' : v);
    });
  }
  function append(n, kids) {
    if (kids === null || kids === undefined) return;
    if (!Array.isArray(kids)) kids = [kids];
    kids.forEach(function (k) {
      if (k === null || k === undefined || k === false) return;
      n.appendChild(typeof k === 'string' || typeof k === 'number' ? document.createTextNode(String(k)) : k);
    });
  }
  function t(key, vars) {
    var s = (EDU.i18n && EDU.i18n[key]) || key;
    if (vars) Object.keys(vars).forEach(function (k) { s = s.split('{' + k + '}').join(vars[k]); });
    return s;
  }
  function hex(n) { return '0x' + Math.round(n).toString(16); }
  var store = {
    get: function (k, d) { try { var v = localStorage.getItem('edu-' + k); return v === null ? d : JSON.parse(v); } catch (e) { return d; } },
    set: function (k, v) { try { localStorage.setItem('edu-' + k, JSON.stringify(v)); } catch (e) { /* private mode */ } }
  };
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;

  /* tooltip */
  var tipEl = null;
  function tip(target, html) {
    target.addEventListener('mouseenter', function (e) { showTip(e, typeof html === 'function' ? html() : html); });
    target.addEventListener('mousemove', moveTip);
    target.addEventListener('mouseleave', hideTip);
    target.addEventListener('focus', function () { var r = target.getBoundingClientRect(); showTip({ clientX: r.left + r.width / 2, clientY: r.bottom }, typeof html === 'function' ? html() : html); });
    target.addEventListener('blur', hideTip);
  }
  function showTip(e, html) {
    tipEl = tipEl || document.querySelector('.tip');
    if (!tipEl) return;
    tipEl.innerHTML = html; tipEl.hidden = false; moveTip(e);
  }
  function moveTip(e) {
    if (!tipEl || tipEl.hidden) return;
    var x = e.clientX + 14, y = e.clientY + 14, w = tipEl.offsetWidth, h = tipEl.offsetHeight;
    if (x + w > window.innerWidth - 8) x = Math.max(8, e.clientX - w - 14);
    if (y + h > window.innerHeight - 8) y = Math.max(8, e.clientY - h - 14);
    tipEl.style.left = x + 'px'; tipEl.style.top = y + 'px';
  }
  function hideTip() { if (tipEl) tipEl.hidden = true; }

  /* a widget's frame: title, provenance note, body, footer */
  function shell(root, title, foot) {
    var body = el('div', { class: 'w-body' });
    var head = el('div', { class: 'w-head' }, [el('div', { class: 'w-title' }, [el('span', { class: 'dot', 'aria-hidden': 'true' }), title])]);
    var s = el('div', { class: 'w-shell' }, [head, body, foot ? el('div', { class: 'w-foot', html: foot }) : null]);
    root.appendChild(s);
    return { shell: s, head: head, body: body };
  }
  function seg(items, selected, onPick, label) {
    var box = el('div', { class: 'seg', role: 'tablist', 'aria-label': label || '' });
    var btns = items.map(function (it) {
      var b = el('button', { type: 'button', role: 'tab', 'aria-selected': it.id === selected ? 'true' : 'false', text: it.label });
      b.addEventListener('click', function () {
        btns.forEach(function (x) { x.setAttribute('aria-selected', x === b ? 'true' : 'false'); });
        onPick(it.id);
      });
      box.appendChild(b);
      return b;
    });
    return box;
  }
  function prov(kind) { return el('span', { class: 'prov ' + kind, text: kind === 'rec' ? t('recorded') : t('model') }); }
  function logPre(lines) {
    var pre = el('pre', { class: 'log' });
    lines.forEach(function (l, i) {
      var cls = /fault cause=/.test(l) ? 'k-fault' : /^\[CAPSTONE\]/.test(l) ? 'k-diag' : /^EDU_OK|^exit status 0/.test(l) ? 'k-ok'
        : /^EDU_/.test(l) ? 'k-edu' : /AddressSanitizer|^free\(\)/.test(l) ? 'k-fault' : '';
      pre.appendChild(el('span', { class: cls, text: l }));
      if (i < lines.length - 1) pre.appendChild(document.createTextNode('\n'));
    });
    return pre;
  }
  function stamp(cause, anim) {
    return el('div', { class: 'stamp' + (anim && !reduced ? ' anim' : ''), role: 'img', 'aria-label': t('refused_cause', { cause: cause }) },
      [el('span', { text: t('refused') }), el('b', { text: String(cause) })]);
  }
  function causeName(c) { return t('cause_' + c) === 'cause_' + c ? t('cause_other') : t('cause_' + c); }

  /* keep the interesting part of a sideways-scrolling figure in view (phones) */
  function focusScroll(box) {
    var s = box.querySelector('svg[data-focus]');
    if (!s || box.scrollWidth <= box.clientWidth + 2) return;
    box.scrollLeft = Math.max(0, parseFloat(s.getAttribute('data-focus')) * box.scrollWidth - box.clientWidth / 2);
  }
  /* where a program's replay lives: this page if it has one, else Chapter 3 (01-05) or Chapter 4 (06-09) */
  function replayHref(prog) {
    if (document.getElementById('replay-' + prog)) return '#replay-' + prog;
    return (parseInt(prog, 10) <= 5 ? 'hardware.html' : 'limits.html') + '#replay-' + prog;
  }
  var widgets = {};
  function register(kind, fn) { widgets[kind] = fn; }
  function mountAll() {
    document.querySelectorAll('.w[data-widget]').forEach(function (root) {
      var kind = root.getAttribute('data-widget'), fn = widgets[kind];
      if (!fn) return;
      try {
        fn(root, root.getAttribute('data-arg') || null);
        root.classList.add('is-live');
      } catch (e) {
        root.classList.add('is-broken');
        root.querySelectorAll('.fallback').forEach(function (f) { f.style.display = 'block'; });
        if (window.console) console.error('widget ' + kind + ' failed', e);
      }
    });
  }

  window.W = { EDU: EDU, el: el, svg: svg, t: t, hex: hex, store: store, reduced: reduced, tip: tip, hideTip: hideTip,
    shell: shell, seg: seg, focusScroll: focusScroll, replayHref: replayHref, prov: prov, logPre: logPre, stamp: stamp, causeName: causeName, register: register };
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mountAll); else setTimeout(mountAll, 0);
})();

/* ---- theme.js ---- */
/* theme.js: theme toggle, mobile menu, reading progress and visited chapters. */
(function () {
  'use strict';
  var W = window.W, root = document.documentElement;
  function effective() {
    var a = root.getAttribute('data-theme');
    if (a) return a;
    return window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  document.addEventListener('DOMContentLoaded', function () {
    var btn = document.querySelector('.theme-btn');
    if (btn) {
      var label = function () { btn.setAttribute('aria-pressed', effective() === 'dark' ? 'true' : 'false'); };
      label();
      btn.addEventListener('click', function () {
        var next = effective() === 'dark' ? 'light' : 'dark';
        root.setAttribute('data-theme', next);
        W.store.set('theme-raw', next);
        try { localStorage.setItem('edu-theme', next); } catch (e) { /* ignore */ }
        label();
      });
    }
    var menu = document.querySelector('.menu-btn'), nav = document.getElementById('chapters');
    if (menu && nav) {
      menu.addEventListener('click', function () {
        var open = nav.classList.toggle('open');
        menu.setAttribute('aria-expanded', open ? 'true' : 'false');
      });
    }
    var line = document.querySelector('.progress-line');
    if (line) {
      var upd = function () {
        var h = document.documentElement.scrollHeight - window.innerHeight;
        line.style.width = (h > 0 ? Math.min(100, 100 * window.scrollY / h) : 0) + '%';
      };
      window.addEventListener('scroll', upd, { passive: true }); upd();
    }
    var page = document.body.getAttribute('data-page');
    var seen = W.store.get('seen', {});
    var mark = function () {
      seen[page] = true; W.store.set('seen', seen);
      paint();
    };
    var paint = function () {
      document.querySelectorAll('.chapters a[data-page], .card[data-page]').forEach(function (a) {
        if (seen[a.getAttribute('data-page')]) a.classList.add('is-done');
      });
    };
    paint();
    var sent = false;
    window.addEventListener('scroll', function () {
      if (sent) return;
      if (window.scrollY + window.innerHeight > document.documentElement.scrollHeight * 0.85) { sent = true; mark(); }
    }, { passive: true });
  });
})();

/* ---- memstrip.js ---- */
/* memstrip.js: the memory strip. Bytes as cells, capabilities as brackets over them, an access as a probe.
   Used by the replays, the hero and the lab. Addresses are drawn from the scenario; relative scenarios show offsets. */
(function () {
  'use strict';
  var W = window.W;
  var CW = 30, BLOCK = 96, PADX = 56, CELLH = 38, ROWH = 30, PROBE = 30;

  function columns(view, objects) {
    var cols = [], a = view[0];
    while (a < view[1]) {
      var big = objects.filter(function (o) { return o.other && o.lo === a && o.hi - o.lo > 6; })[0];
      if (big) { cols.push({ kind: 'block', lo: big.lo, hi: big.hi, obj: big }); a = big.hi; continue; }
      cols.push({ kind: 'byte', lo: a, hi: a + 1 });
      a += 1;
    }
    var x = PADX;
    cols.forEach(function (c) { c.x = x; c.w = c.kind === 'block' ? BLOCK : CW; x += c.w; });
    return { cols: cols, width: x + PADX };
  }
  function xOf(layout, addr) {
    var cs = layout.cols;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (addr >= c.lo && addr < c.hi) return c.x + (c.kind === 'block' ? c.w * (addr - c.lo) / (c.hi - c.lo) : 0);
    }
    var last = cs[cs.length - 1];
    return addr >= last.hi ? last.x + last.w : cs[0].x;
  }
  function label(sc, addr) {
    if (sc.relative) return '+' + (addr - sc.view[0]);
    return W.hex(addr);
  }

  function draw(sc, st) {
    var caps = (st.caps || []).filter(function (c) { return c.lo !== null && c.lo !== undefined; });
    var lay = columns(sc.view, sc.objects);
    var top = 14 + caps.length * ROWH, cy = top + 8 + (st.probe ? PROBE : 0);
    var H = cy + CELLH + 64;
    var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + lay.width + ' ' + H, role: 'img',
      'aria-label': describe(sc, st) });
    s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: 'hatch', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      [W.svg('rect', { width: 3, height: 7, fill: 'var(--hatch)' })])]));
    var written = {};
    (st.written || []).forEach(function (w) {
      var text = w[2] || '', n = w[1] - w[0];
      for (var a = w[0]; a < w[1]; a++) written[a] = text.length === n ? text[a - w[0]] : text.length === 1 ? text : '';
      if (text.length !== n && text.length !== 1) written['label' + w[0]] = { lo: w[0], hi: w[1], text: text };
    });
    var corrupt = {};
    (st.corrupt || []).forEach(function (r) { for (var a = r[0]; a < r[1]; a++) corrupt[a] = true; });
    var inObj = function (a) { return sc.objects.some(function (o) { return !o.other && a >= o.lo && a < o.hi; }); };
    var freed = st.objstate === 'freed' || st.objstate === 'dead';

    lay.cols.forEach(function (c) {
      if (c.kind === 'block') {
        s.appendChild(W.svg('rect', { class: 'cell other', x: c.x + 2, y: cy, width: c.w - 4, height: CELLH, rx: 5 }));
        s.appendChild(W.svg('text', { class: 'cell-txt', x: c.x + c.w / 2, y: cy + CELLH / 2, style: 'font-weight:400;fill:var(--muted)', text: (c.hi - c.lo) + ' bytes' }));
        return;
      }
      var a = c.lo, cls = 'cell';
      if (!inObj(a)) cls += ' outside';
      if (a in written) cls += ' written';
      if (corrupt[a]) cls += ' corrupt';
      s.appendChild(W.svg('rect', { class: cls, x: c.x + 1.5, y: cy, width: c.w - 3, height: CELLH, rx: 4 }));
      if (freed && inObj(a)) s.appendChild(W.svg('rect', { class: 'hatch', x: c.x + 1.5, y: cy, width: c.w - 3, height: CELLH, rx: 4, opacity: 0.8 }));
      if (written[a]) s.appendChild(W.svg('text', { class: 'cell-txt', x: c.x + c.w / 2, y: cy + CELLH / 2, text: written[a] === '␀' ? '∅' : written[a] }));
    });
    Object.keys(written).filter(function (k) { return k.indexOf('label') === 0; }).forEach(function (k) {
      var w = written[k], x0 = xOf(lay, w.lo), x1 = xOf(lay, w.hi);
      s.appendChild(W.svg('text', { class: 'cell-txt', x: (x0 + x1) / 2, y: cy + CELLH / 2, text: w.text }));
    });

    /* object and field labels, boundary addresses */
    var ly = cy + CELLH + 16, marks = {};
    sc.objects.forEach(function (o) {
      var x0 = xOf(lay, o.lo), x1 = xOf(lay, o.hi);
      marks[o.lo] = x0; marks[o.hi] = x1;
      var fields = o.fields || [];
      if (fields.length) {
        fields.forEach(function (f, i) {
          var fx0 = xOf(lay, f.lo), fx1 = xOf(lay, f.hi);
          if (i > 0) s.appendChild(W.svg('line', { x1: fx0, x2: fx0, y1: cy - 3, y2: cy + CELLH + 3, stroke: 'var(--ink-2)', 'stroke-dasharray': '2 2' }));
          s.appendChild(W.svg('text', { class: 'lbl', x: (fx0 + fx1) / 2, y: ly + 30, 'text-anchor': 'middle', text: f.label }));
        });
        s.appendChild(W.svg('text', { class: 'lbl', x: (x0 + x1) / 2, y: ly + 46, 'text-anchor': 'middle', style: 'fill:var(--muted)', text: o.label }));
      } else {
        s.appendChild(W.svg('text', { class: 'lbl', x: (x0 + x1) / 2, y: ly + 30, 'text-anchor': 'middle', style: o.other ? 'fill:var(--muted);font-weight:400' : '', text: o.label }));
      }
    });
    var keys = Object.keys(marks).map(Number).sort(function (a, b) { return a - b; }), lastX = -1e9;
    keys.forEach(function (a) {
      var x = marks[a];
      s.appendChild(W.svg('line', { x1: x, x2: x, y1: cy + CELLH, y2: cy + CELLH + 6, stroke: 'var(--muted)' }));
      if (x - lastX < 70) return;
      lastX = x;
      s.appendChild(W.svg('text', { class: 'addr', x: x, y: ly + 2, 'text-anchor': 'middle', text: label(sc, a) }));
    });

    /* capability brackets, one row each */
    caps.forEach(function (c, i) {
      var y = 14 + i * ROWH, x0 = xOf(lay, c.lo) + 1, x1 = xOf(lay, c.hi) - 1, rev = c.state === 'revoked';
      s.appendChild(W.svg('rect', { class: 'bracket-fill', x: x0, y: y + 8, width: Math.max(0, x1 - x0), height: ROWH - 8 + (cy - y - ROWH), opacity: i === caps.length - 1 ? 0.55 : 0.25 }));
      s.appendChild(W.svg('path', { class: 'bracket' + (rev ? ' revoked' : ''), d: 'M' + x0 + ' ' + (cy - 2) + 'V' + (y + 8) + 'H' + x1 + 'V' + (cy - 2) }));
      s.appendChild(W.svg('text', { class: 'cap-lbl' + (rev ? ' revoked' : ''), x: x0 + 6, y: y + 4,
        text: c.name + '  [' + label(sc, c.lo) + ', ' + label(sc, c.hi) + ')' + (rev ? '  revoked' : '') }));
    });

    /* the access */
    if (st.probe) {
      var px = xOf(lay, st.probe.addr) + (lay.cols.some(function (c) { return c.kind === 'byte' && c.lo === st.probe.addr; }) ? CW / 2 : 0);
      var bad = !st.probe.ok, cls = bad ? ' refused' : '';
      s.setAttribute('data-focus', (px / lay.width).toFixed(4));
      s.appendChild(W.svg('line', { class: 'probe-line' + cls, x1: px, x2: px, y1: cy - PROBE + 2, y2: cy - 12 }));
      s.appendChild(W.svg('path', { class: 'probe' + cls, d: 'M' + (px - 7) + ' ' + (cy - 13) + 'L' + px + ' ' + (cy - 3) + 'L' + (px + 7) + ' ' + (cy - 13) + 'Z' }));
      if (bad) {
        s.appendChild(W.svg('rect', { x: px - CW / 2 + 1, y: cy - 1, width: CW - 2, height: CELLH + 2, rx: 5, fill: 'none', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        s.appendChild(W.svg('path', { d: 'M' + (px - 7) + ' ' + (cy + CELLH / 2 - 7) + 'l14 14m0 -14l-14 14', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
      }
    }
    return s;
  }
  function describe(sc, st) {
    var parts = [];
    (st.caps || []).forEach(function (c) {
      if (c.lo !== null && c.lo !== undefined) parts.push(c.name + ' reaches ' + label(sc, c.lo) + ' to ' + label(sc, c.hi) + (c.state === 'revoked' ? ', revoked' : ''));
    });
    if (st.probe) parts.push('access at ' + label(sc, st.probe.addr) + (st.probe.ok ? ' allowed' : ' refused, cause ' + st.probe.cause));
    return 'Memory: ' + parts.join('; ');
  }
  function capCards(sc, st) {
    var box = W.el('div', { class: 'cap-cards' });
    (st.caps || []).forEach(function (c) {
      var cls = 'capcard' + (c.state === 'revoked' ? ' revoked' : (c.state === 'untagged' || c.state === 'integer') ? ' untagged' : '');
      var rows;
      if (c.state === 'integer') rows = [['kind', W.t('cap_integer')], ['tag', W.t('none')]];
      else if (c.state === 'untagged') rows = [['address', W.t('right_address')], ['tag', W.t('invalid')]];
      else if (c.state === 'wide') rows = [['bounds', W.t('whole_stack')], ['tag', W.t('valid')]];
      else rows = [['bounds', '[' + label(sc, c.lo) + ', ' + label(sc, c.hi) + ')'], ['length', (c.hi - c.lo) + ' bytes'],
        ['lifetime', c.state === 'revoked' ? W.t('ended') : W.t('live')]];
      box.appendChild(W.el('div', { class: cls }, [W.el('div', { class: 'nm' }, [c.name + ' ', W.prov(c.prov)])].concat(rows.map(function (r) {
        return W.el('div', { class: 'row' }, [W.el('span', { text: W.t('f_' + r[0]) }), W.el('b', { text: r[1] })]);
      }))));
    });
    return box;
  }
  window.MemStrip = { draw: draw, capCards: capCards, label: label };
})();

/* ---- replay.js ---- */
/* replay.js: step through one bug program: source line, capabilities, memory, the access, and the recorded outcome
   on every machine. */
(function () {
  'use strict';
  var W = window.W, M = window.MemStrip;
  var MACHINES = [['x86', 'm_x86'], ['asan', 'm_asan'], ['qemu', 'm_qemu'], ['board', 'm_board']];

  function srcPre(name) {
    var lines = (W.EDU.sources[name] || '').replace(/\n$/, '').split('\n');
    var pre = W.el('pre', { class: 'src', tabindex: '0', 'aria-label': 'programs/' + name + '.c' });
    var code = W.el('code');
    lines.forEach(function (l, i) { code.appendChild(W.el('span', { class: 'ln', 'data-ln': i + 1, text: l || ' ' })); });
    pre.appendChild(code);
    return pre;
  }

  W.register('replay', function (root, prog) {
    var sc = W.EDU.scenarios[prog];
    if (!sc) throw new Error('no scenario ' + prog);
    var steps = sc.steps, i = 0, timer = null;
    var f = W.shell(root, W.t('replay_title', { prog: prog }),
      '<span class="rec">' + W.t('recorded') + '</span>: ' + W.t('replay_rec_note') + ' · <span class="model">' + W.t('model') + '</span>: ' + W.t('replay_model_note'));
    var grid = W.el('div', { class: 'replay-grid' });
    var pre = srcPre(prog);
    var right = W.el('div', { class: 'replay-side' });
    var mem = W.el('div', { class: 'mem' });
    var cards = W.el('div');
    var narr = W.el('div', { class: 'narr', 'aria-live': 'polite' });
    var verdict = W.el('div', { class: 'verdict' });
    right.appendChild(narr); right.appendChild(verdict); right.appendChild(cards);
    grid.appendChild(pre); grid.appendChild(right);
    f.body.appendChild(grid);
    f.body.appendChild(W.el('div', { class: 'replay-mem' }, mem));

    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var play = W.el('button', { class: 'btn primary', type: 'button', text: '▶ ' + W.t('play') });
    var next = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('next_step'), text: W.t('step') + ' →' });
    var range = W.el('input', { type: 'range', min: 0, max: steps.length - 1, value: 0, 'aria-label': W.t('scrub') });
    var count = W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)' });
    f.body.appendChild(W.el('div', { class: 'controls' }, [prev, play, next, range, count]));

    var out = W.el('div', { class: 'outcome' });
    var outBody = W.el('div');
    var avail = MACHINES.filter(function (m) { return sc.outcomes[m[0]]; });
    out.appendChild(W.el('h4', { text: W.t('outcomes'), style: 'margin:.2em 0 .6em' }));
    out.appendChild(W.seg(avail.map(function (m) { return { id: m[0], label: W.t(m[1]) }; }), avail.length > 2 ? 'qemu' : avail[0][0], showOutcome, W.t('outcomes')));
    out.appendChild(outBody);
    f.body.appendChild(out);

    function showOutcome(m) {
      var o = sc.outcomes[m];
      outBody.innerHTML = '';
      outBody.appendChild(W.logPre(o.lines));
      outBody.appendChild(W.el('div', { class: 'cite' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + o.src, text: o.src })]));
    }
    showOutcome(avail.length > 2 ? 'qemu' : avail[0][0]);

    function render(anim) {
      var st = steps[i];
      mem.innerHTML = ''; mem.appendChild(M.draw(sc, st)); W.focusScroll(mem);
      cards.innerHTML = ''; cards.appendChild(M.capCards(sc, st));
      narr.innerHTML = '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: steps.length }) }));
      narr.appendChild(document.createTextNode(st.text + ' '));
      if (st.probe) narr.appendChild(W.prov(st.probe.prov));
      verdict.innerHTML = '';
      if (st.probe && !st.probe.ok) {
        verdict.appendChild(W.stamp(st.probe.cause, anim));
        verdict.appendChild(W.el('span', { text: W.causeName(st.probe.cause) }));
      }
      pre.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      (st.line || []).forEach(function (n) {
        var l = pre.querySelector('.ln[data-ln="' + n + '"]');
        if (!l) return;
        l.classList.add(st.probe && !st.probe.ok ? 'hl-bad' : 'hl');
        var top = l.offsetTop - pre.clientHeight / 2;
        pre.scrollTop = Math.max(0, top);
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + steps.length;
      prev.disabled = i === 0; next.disabled = i === steps.length - 1;
    }
    function go(n, anim) { i = Math.max(0, Math.min(steps.length - 1, n)); render(anim); }
    function stop() { if (timer) { clearInterval(timer); timer = null; play.textContent = '▶ ' + W.t('play'); } }
    prev.addEventListener('click', function () { stop(); go(i - 1); });
    next.addEventListener('click', function () { stop(); go(i + 1, true); });
    range.addEventListener('input', function () { stop(); go(+range.value, false); });
    play.addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (i === steps.length - 1) go(0);
      play.textContent = '❚❚ ' + W.t('pause');
      timer = setInterval(function () { if (i >= steps.length - 1) { stop(); return; } go(i + 1, true); }, W.reduced ? 2600 : 2200);
    });
    f.shell.addEventListener('keydown', function (e) {
      if (e.target.tagName === 'INPUT') return;
      if (e.key === 'ArrowRight') { stop(); go(i + 1, true); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { stop(); go(i - 1); e.preventDefault(); }
    });
    render(false);
  });
})();

/* ---- hero.js ---- */
/* hero.js: the start page's capability. Try four accesses through one pointer; each result is a recorded one. */
(function () {
  'use strict';
  var W = window.W, M = window.MemStrip;

  W.register('hero', function (root) {
    var E = W.EDU, sc = E.scenarios['01-heap-overflow'];
    var lo = sc.objects[0].lo, hi = sc.objects[0].hi;
    var forged = E.qemu.programs['08-forged-pointer'];
    var forgedCause = forged && forged.faults.length ? forged.faults[0].cause : null;
    var uaf = E.qemu.programs['02-use-after-free'];
    var uafCause = uaf && uaf.faults.length ? uaf.faults[0].cause : null;
    var oob = E.qemu.programs['01-heap-overflow'].faults[0].cause;
    var acts = [
      { id: 'in', label: 'p[15] = \'A\'', st: { caps: [cap('p', 'valid')], written: [[hi - 1, hi, 'A']], probe: { addr: hi - 1, ok: true } },
        say: W.t('hero_in'), from: '01-heap-overflow' },
      { id: 'out', label: 'p[16] = \'A\'', st: { caps: [cap('p', 'valid')], probe: { addr: hi, ok: false, cause: oob } },
        say: W.t('hero_out'), from: '01-heap-overflow' }
    ];
    if (uafCause) acts.push({ id: 'free', label: 'free(p); p[0] = \'A\'', st: { caps: [cap('p', 'revoked')], objstate: 'freed', probe: { addr: lo, ok: false, cause: uafCause } },
      say: W.t('hero_free'), from: '02-use-after-free' });
    if (forgedCause) acts.push({ id: 'forge', label: 'p = (char *)addr; p[0] = \'A\'', st: { caps: [], probe: { addr: lo, ok: false, cause: forgedCause } },
      say: W.t('hero_forge'), from: '08-forged-pointer' });
    function cap(n, state) { return { name: n, lo: lo, hi: hi, prov: 'rec', state: state }; }

    var box = W.el('div', { class: 'w-shell', style: 'padding:18px' });
    box.appendChild(W.el('div', { class: 'w-title', style: 'margin-bottom:6px' }, [W.el('span', { class: 'dot' }), W.t('hero_title')]));
    box.appendChild(W.el('p', { style: 'font-size:.92rem;color:var(--ink-2);margin:0 0 10px', text: W.t('hero_intro') }));
    var mem = W.el('div', { class: 'mem' });
    var res = W.el('div', { class: 'verdict', 'aria-live': 'polite', style: 'min-height:64px' });
    var btns = W.el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:10px 0' });
    var view = { view: [lo, hi + 6], objects: [{ label: 'p = malloc(16)', lo: lo, hi: hi, prov: 'rec' }], relative: false };
    acts.forEach(function (a) {
      var b = W.el('button', { class: 'btn mono', type: 'button', style: 'font-family:JetBrains Mono,monospace;font-size:.8rem', text: a.label });
      b.addEventListener('click', function () { pick(a, b); });
      btns.appendChild(b); a.btn = b;
    });
    box.appendChild(btns); box.appendChild(mem); box.appendChild(res);
    root.appendChild(box);
    function pick(a, b) {
      acts.forEach(function (x) { x.btn.setAttribute('aria-pressed', x === a ? 'true' : 'false'); x.btn.classList.toggle('primary', x === a); });
      mem.innerHTML = ''; mem.appendChild(M.draw(view, a.st)); W.focusScroll(mem);
      res.innerHTML = '';
      if (a.st.probe.ok) res.appendChild(W.el('span', { class: 'tag done', text: W.t('allowed') }));
      else res.appendChild(W.stamp(a.st.probe.cause, true));
      res.appendChild(W.el('span', { style: 'flex:1;min-width:200px;font-size:.92rem' }, [a.say + ' ', W.el('a', { href: W.replayHref(a.from), text: W.t('see_run', { p: a.from }) })]));
    }
    pick(acts[1], acts[1].btn);
  });
})();

/* ---- lab.js ---- */
/* lab.js: the bounds lab. Program 05's layout: buffer a, the gap the allocator left, buffer b. Drag the index and
   see what each machine does. The two endpoints that were run are marked recorded; the rest is each machine's rule. */
(function () {
  'use strict';
  var W = window.W;

  W.register('lab', function (root) {
    var E = W.EDU, sc = E.scenarios['05-overflow-into-neighbour'];
    if (!sc) throw new Error('no 05 scenario');
    var a = sc.objects[0], b = sc.objects[2], dist = b.lo - a.lo, size = a.hi - a.lo, n = dist + 16;
    var f = W.shell(root, W.t('lab_title'), W.t('lab_foot'));
    var range = W.el('input', { type: 'range', min: 0, max: n - 1, value: dist, 'aria-label': W.t('lab_index') });
    var idxOut = W.el('output', { class: 'mono', style: 'font-weight:700;font-size:1.05rem;min-width:6ch' });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 8px' }, [W.el('span', { class: 'mono', text: 'a[' }), idxOut, W.el('span', { class: 'mono', text: '] = \'X\'' }), range]));
    var figure = W.el('div', { class: 'mem' });
    var lanes = W.el('div', { class: 'cap-cards', 'aria-live': 'polite' });
    f.body.appendChild(figure); f.body.appendChild(lanes);
    var rec = {};
    rec[size] = '01-heap-overflow'; rec[dist] = '05-overflow-into-neighbour';

    function draw(i) {
      var CW = 18, PAD = 70, top = 26, Wd = PAD * 2 + n * CW, H = 190;
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, role: 'img', 'aria-label': W.t('lab_aria', { i: i }) });
      var x = function (k) { return PAD + k * CW; };
      var rows = [['x86', top + 18], ['asan', top + 54], ['cap', top + 90]];
      rows.forEach(function (r) {
        s.appendChild(W.svg('text', { class: 'lbl', x: PAD - 8, y: r[1] + 15, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('lane_' + r[0]) }));
        for (var k = 0; k < n; k++) {
          var cls = 'cell', inA = k < size, inB = k >= dist;
          if (!inA && !inB) cls += ' other';
          s.appendChild(W.svg('rect', { class: cls, x: x(k) + 1, y: r[1], width: CW - 2, height: 22, rx: 3 }));
        }
        if (r[0] === 'asan') {
          s.appendChild(W.svg('rect', { x: x(size) + 1, y: r[1], width: (dist - size) * CW - 2, height: 22, rx: 3, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-dasharray': '3 3' }));
          s.appendChild(W.svg('text', { class: 'addr', x: x(size) + (dist - size) * CW / 2, y: r[1] + 15, 'text-anchor': 'middle', style: 'fill:var(--refuse)', text: W.t('redzone') }));
        }
        if (r[0] === 'cap') {
          s.appendChild(W.svg('path', { class: 'bracket', d: 'M' + (x(0) + 1) + ' ' + (r[1] - 2) + 'V' + (r[1] - 8) + 'H' + (x(size) - 1) + 'V' + (r[1] - 2) }));
        }
      });
      s.appendChild(W.svg('text', { class: 'lbl', x: x(size / 2), y: top - 8, 'text-anchor': 'middle', text: 'a' }));
      s.appendChild(W.svg('text', { class: 'lbl', x: x(dist + 8), y: top - 8, 'text-anchor': 'middle', text: 'b ("secret")' }));
      [0, size, dist, n].forEach(function (k) {
        s.appendChild(W.svg('text', { class: 'addr', x: x(k), y: H - 30, 'text-anchor': 'middle', text: '+' + k }));
      });
      var px = x(i) + CW / 2;
      s.setAttribute('data-focus', (px / Wd).toFixed(4));
      var res = results(i);
      rows.forEach(function (r, j) {
        var ok = res[j].ok;
        s.appendChild(W.svg('rect', { x: x(i) + 0.5, y: r[1] - 1, width: CW - 1, height: 24, rx: 4, fill: ok ? 'var(--access)' : 'var(--refuse)', opacity: ok ? 0.85 : 0.9 }));
      });
      s.appendChild(W.svg('path', { class: 'probe', d: 'M' + (px - 6) + ' ' + (H - 14) + 'L' + px + ' ' + (H - 24) + 'L' + (px + 6) + ' ' + (H - 14) + 'Z' }));
      [size, dist].forEach(function (k) {
        s.appendChild(W.svg('circle', { cx: x(k) + CW / 2, cy: H - 8, r: 3.5, fill: 'var(--ok)' }));
      });
      return { svg: s, res: res };
    }
    function results(i) {
      var inA = i < size, inB = i >= dist;
      return [
        { ok: true, tag: inA ? ['done', W.t('l_written')] : inB ? ['missed', W.t('l_b_changed')] : ['missed', W.t('l_gap_changed')] },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : inB ? { ok: true, tag: ['missed', W.t('l_asan_silent')] } : { ok: false, tag: ['caught', W.t('l_asan_report')] },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : { ok: false, tag: ['caught', W.t('l_cap_refused', { c: E.qemu.programs['05-overflow-into-neighbour'].faults[0].cause })] }
      ];
    }
    function render() {
      var i = +range.value;
      idxOut.textContent = String(i);
      var d = draw(i);
      figure.innerHTML = ''; figure.appendChild(d.svg); W.focusScroll(figure);
      lanes.innerHTML = '';
      ['x86', 'asan', 'cap'].forEach(function (k, j) {
        var t = d.res[j].tag, p = rec[i];
        lanes.appendChild(W.el('div', { class: 'capcard', style: 'border-color:var(--line);background:var(--panel)' }, [
          W.el('div', { class: 'nm', style: 'color:var(--ink)' }, [W.t('lane_' + k) + ' ', W.prov(p ? 'rec' : 'model')]),
          W.el('div', { style: 'margin:6px 0' }, W.el('span', { class: 'tag ' + t[0], text: t[1] })),
          W.el('div', { style: 'color:var(--muted)', text: p ? W.t('l_rec_by', { p: p }) : W.t('l_rule_' + k) })]));
      });
    }
    range.addEventListener('input', render);
    render();
  });
})();

/* ---- timeline.js ---- */
/* timeline.js: program 02 as a timeline of lifetimes. Scrub through the five events and switch machines; the last
   event's result and the "same address?" line are copied from each machine's record. */
(function () {
  'use strict';
  var W = window.W;
  var EVENTS = ['ev_malloc_a', 'ev_alias', 'ev_free', 'ev_malloc_b', 'ev_write'];

  W.register('timeline', function (root) {
    var E = W.EDU, prog = '02-use-after-free';
    var recs = {
      cap: E.qemu.programs[prog],
      x86: E.x86[prog],
      asan: E.asan[prog]
    };
    var f = W.shell(root, W.t('tl_title'), W.t('tl_foot'));
    var machine = 'cap', step = EVENTS.length - 1;
    var bar = W.el('div', { class: 'controls', style: 'margin:0 0 10px' });
    bar.appendChild(W.seg([{ id: 'cap', label: W.t('m_qemu') }, { id: 'x86', label: W.t('m_x86') }, { id: 'asan', label: W.t('m_asan') }], machine, function (m) { machine = m; render(); }, W.t('machine')));
    var range = W.el('input', { type: 'range', min: 0, max: EVENTS.length - 1, value: step, 'aria-label': W.t('tl_event') });
    bar.appendChild(range);
    f.body.appendChild(bar);
    var fig = W.el('div', { class: 'mem' });
    var note = W.el('div', { class: 'narr', 'aria-live': 'polite' });
    f.body.appendChild(fig); f.body.appendChild(note);
    range.addEventListener('input', function () { step = +range.value; render(); });

    function sameAddr(m) {
      var r = recs[m];
      var line = m === 'cap' ? r.ready : (r.edu || []).filter(function (l) { return l.indexOf('EDU_READY') === 0; })[0];
      return line && line.indexOf('the same address') >= 0;
    }
    function outcome(m) {
      var r = recs[m];
      if (m === 'cap') return r.faults.length ? { cls: 'caught', text: W.t('tl_cap_out', { c: r.faults[0].cause }), stamp: r.faults[0].cause } : { cls: 'missed', text: 'exit ' + r.rc };
      if (m === 'asan') return r.asan ? { cls: 'caught', text: W.t('tl_asan_out', { k: r.asan }) } : { cls: 'missed', text: W.t('tl_silent') };
      return r.survived ? { cls: 'missed', text: r.survived.replace(/^EDU_SURVIVED:\S+ /, '') } : { cls: 'plain', text: 'exit ' + r.status };
    }
    function render() {
      var Wd = 760, L = 120, R = 20, top = 30, laneH = 34, H = top + laneH * 5 + 40;
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, role: 'img', 'aria-label': W.t('tl_aria') });
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: 'hatch2', width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [W.svg('rect', { width: 3, height: 7, fill: 'var(--hatch)' })])]));
      var X = function (k) { return L + (Wd - L - R) * (k + 0.5) / EVENTS.length; };
      var same = sameAddr(machine);
      EVENTS.forEach(function (e, k) {
        s.appendChild(W.svg('line', { x1: X(k), x2: X(k), y1: top - 8, y2: H - 30, stroke: k === step ? 'var(--cap)' : 'var(--line)', 'stroke-dasharray': k === step ? '' : '3 4', 'stroke-width': k === step ? 2 : 1 }));
        s.appendChild(W.svg('text', { class: 'addr', x: X(k), y: top - 14, 'text-anchor': 'middle', style: k === step ? 'fill:var(--ink);font-weight:700' : '', text: (k + 1) + '. ' + W.t(e + '_s') }));
      });
      var lanes = [['obj_alice', 0, 2, 'obj'], ['obj_bob', 3, 4, 'obj'], ['a', 0, 2, 'cap'], ['alias', 1, 4, 'cap'], ['b', 3, 4, 'cap']];
      lanes.forEach(function (ln, i) {
        var y = top + i * laneH + 6;
        s.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: y + 15, 'text-anchor': 'end', text: ln[3] === 'obj' ? W.t(ln[0]) : ln[0] }));
        var from = ln[1], to = Math.min(ln[2], step);
        if (from > step) return;
        var x0 = X(from) - 14, x1 = X(to) + 14;
        if (ln[3] === 'obj') {
          var freeX = X(2);
          if (ln[0] === 'obj_alice' && step >= 2) {
            s.appendChild(W.svg('rect', { x: x0, y: y, width: freeX - x0, height: 22, rx: 6, fill: 'var(--access-soft)', stroke: 'var(--access)' }));
            s.appendChild(W.svg('rect', { x: freeX, y: y, width: Math.max(0, x1 - freeX), height: 22, rx: 6, fill: 'url(#hatch2)', stroke: 'var(--revoked)', 'stroke-dasharray': '4 3' }));
          } else {
            s.appendChild(W.svg('rect', { x: x0, y: y, width: x1 - x0, height: 22, rx: 6, fill: 'var(--access-soft)', stroke: 'var(--access)' }));
          }
        } else {
          var revoked = (ln[0] === 'a' || ln[0] === 'alias') && step >= 2 && machine === 'cap';
          var revX = X(2) - 14;
          if (revoked) {
            s.appendChild(W.svg('rect', { x: x0, y: y + 3, width: Math.max(0, revX - x0), height: 16, rx: 5, fill: 'var(--cap-soft)', stroke: 'var(--cap)', 'stroke-width': 2 }));
            s.appendChild(W.svg('rect', { x: revX, y: y + 3, width: Math.max(0, x1 - revX), height: 16, rx: 5, fill: 'url(#hatch2)', stroke: 'var(--revoked)', 'stroke-dasharray': '4 3' }));
          } else {
            s.appendChild(W.svg('rect', { x: x0, y: y + 3, width: x1 - x0, height: 16, rx: 5, fill: 'var(--cap-soft)', stroke: machine === 'cap' ? 'var(--cap)' : 'var(--muted)', 'stroke-width': machine === 'cap' ? 2 : 1 }));
          }
        }
      });
      if (step >= 3) {
        s.appendChild(W.svg('text', { class: 'addr', x: X(3) - 22, y: top + laneH + 21, 'text-anchor': 'end', style: 'fill:var(--ink-2)', text: same ? W.t('tl_same') : W.t('tl_diff') }));
      }
      if (step === 4) {
        var o = outcome(machine), py = top + 3 * laneH + 17;
        s.appendChild(W.svg('circle', { cx: X(4), cy: py, r: 8, fill: o.cls === 'caught' ? 'var(--refuse)' : 'var(--access)' }));
      }
      fig.innerHTML = ''; fig.appendChild(s);
      note.innerHTML = '';
      note.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: step + 1, of: EVENTS.length }) }));
      note.appendChild(document.createTextNode(W.t(EVENTS[step] + '_' + machine) + ' '));
      if (step >= 3) note.appendChild(W.el('div', { style: 'margin-top:6px' }, [W.prov('rec'), ' ', same ? W.t('tl_same_long') : W.t('tl_diff_long')]));
      if (step === 4) {
        var oo = outcome(machine);
        note.appendChild(W.el('div', { class: 'verdict' }, [oo.stamp ? W.stamp(oo.stamp, true) : null, W.el('span', { class: 'tag ' + oo.cls, text: oo.text }), W.prov('rec')]));
      }
    }
    render();
  });
})();

/* ---- decoder.js ---- */
/* decoder.js: take a recorded fault line apart field by field, work out where in the program it happened, and
   compare the QEMU line with the FPGA line. */
(function () {
  'use strict';
  var W = window.W;
  var FIELDS = ['cause', 'pc', 'address', 'pid', 'comm', 'ra', 'fp', 'entry', 'code'];

  W.register('decoder', function (root) {
    var E = W.EDU, items = [];
    Object.keys(E.qemu.programs).forEach(function (p) {
      var q = E.qemu.programs[p];
      if (!q.faults.length) return;
      var b = E.board && E.board.programs[p];
      items.push({ prog: p, qemu: q.faults[0], board: b && b.faults.length ? b.faults[0] : null, diag: q.diag[0] || null });
    });
    if (!items.length) throw new Error('no fault lines');
    var f = W.shell(root, W.t('dec_title'), W.t('dec_foot'));
    var sel = W.el('select', { id: 'dec-pick' });
    items.forEach(function (it, i) { sel.appendChild(W.el('option', { value: i, text: it.prog })); });
    var cmp = W.el('button', { class: 'btn', type: 'button', 'aria-pressed': 'false', text: W.t('dec_compare') });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'dec-pick', text: W.t('dec_pick') }), sel, cmp]));
    var lineBox = W.el('div');
    var explain = W.el('div', { class: 'explain', 'aria-live': 'polite' });
    f.body.appendChild(lineBox); f.body.appendChild(explain);
    var current = 'cause', comparing = false;

    function parse(line) {
      var out = {}, re = /(\w+)=(\S+)/g, m;
      while ((m = re.exec(line))) out[m[1]] = m[2];
      return out;
    }
    function lineEl(it, which) {
      var f2 = it[which], kv = parse(f2.line), other = comparing && it[which === 'qemu' ? 'board' : 'qemu'];
      var okv = other ? parse(other.line) : null;
      var box = W.el('div', { class: 'fl' });
      box.appendChild(W.el('div', { class: 'stepno', style: 'font:700 .7rem/1.6 JetBrains Mono,monospace;color:var(--muted);text-transform:uppercase;letter-spacing:.08em', text: W.t(which === 'qemu' ? 'm_qemu' : 'm_board') }));
      var parts = f2.line.split(/(\w+=\S+)/);
      parts.forEach(function (p) {
        var m = /^(\w+)=(\S+)$/.exec(p);
        if (!m || FIELDS.indexOf(m[1]) < 0) { box.appendChild(document.createTextNode(p)); return; }
        var b = W.el('button', { type: 'button', class: 'k-' + m[1], 'aria-pressed': m[1] === current ? 'true' : 'false', text: p });
        if (okv && okv[m[1]] === m[2] && m[1] !== 'pid') b.classList.add('same');
        b.addEventListener('click', function () { current = m[1]; render(); });
        box.appendChild(b);
      });
      return box;
    }
    function hexn(s) { return parseInt(s, 16); }
    function render() {
      var it = items[+sel.value];
      lineBox.innerHTML = '';
      lineBox.appendChild(lineEl(it, 'qemu'));
      if (comparing && it.board) { lineBox.appendChild(W.el('div', { style: 'height:8px' })); lineBox.appendChild(lineEl(it, 'board')); }
      if (comparing && !it.board) lineBox.appendChild(W.el('p', { class: 'noscript-note', text: W.t('dec_no_board') }));
      var q = it.qemu, kv = parse(q.line);
      explain.innerHTML = '';
      explain.appendChild(W.el('b', { text: current + ' = ' + (kv[current] || '') }));
      explain.appendChild(W.el('p', { style: 'margin:.4em 0', text: W.t('fd_' + current) }));
      var math = W.el('div', { class: 'math' });
      if (current === 'cause') math.textContent = W.causeName(q.cause);
      if (current === 'pc' || current === 'code') {
        var site = E.sites[it.prog];
        math.innerHTML = '';
        [['pc', q.pc], ['code start', q.code_lo], ['offset = pc − code start', q.offset], ['+ link address', E.link_address],
          ['= address in llvm-objdump', q.objdump], ['function', site ? site.symbol : W.t('dec_nosite')]].forEach(function (r) {
          math.appendChild(W.el('div', null, [W.el('span', { style: 'display:inline-block;min-width:16em', text: r[0] }), W.el('b', { style: 'color:var(--ink)', text: r[1] })]));
        });
      }
      if (current === 'address' && it.diag && it.diag.bounds) {
        var lo = it.diag.bounds[0], hi = it.diag.bounds[1], a = hexn(q.address.replace(/^0x/, ''));
        var inside = a >= hexn(lo) && a < hexn(hi);
        math.textContent = W.t('dec_bounds', { lo: '0x' + lo, hi: '0x' + hi, a: q.address, v: inside ? W.t('inside') : W.t('outside') });
      }
      if (current === 'ra') math.textContent = W.t('dec_ra');
      explain.appendChild(math);
    }
    sel.addEventListener('change', render);
    cmp.addEventListener('click', function () { comparing = !comparing; cmp.setAttribute('aria-pressed', comparing ? 'true' : 'false'); cmp.classList.toggle('primary', comparing); render(); });
    render();
  });
})();

/* ---- splice.js ---- */
/* splice.js: how the FPGA board's console interleaves kernel lines with a program's output, and how a reader
   untangles them (the grader's unsplice rule). */
(function () {
  'use strict';
  var W = window.W;
  var KLINE = /\[\s*\d+\.\d+\] [^\n]*/g;

  W.register('splice', function (root) {
    var raw = W.EDU.board_raw;
    if (!raw) throw new Error('no board record');
    var progs = [], re = /EDU_BEGIN:(\S+)/g, m;
    while ((m = re.exec(raw))) progs.push(m[1]);
    var withSplice = progs.filter(function (p) { return /EDU_READY:[^\n]*\[\s*\d+\.\d+\]/.test(segment(p)); });
    var list = withSplice.length ? withSplice : progs;
    var f = W.shell(root, W.t('sp_title'), W.t('sp_foot'));
    var mode = 'raw', prog = list[0];
    var sel = W.el('select', { id: 'sp-pick' });
    list.forEach(function (p) { sel.appendChild(W.el('option', { value: p, text: p })); });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [
      W.el('label', { for: 'sp-pick', text: W.t('sp_pick') }), sel,
      W.seg([{ id: 'raw', label: W.t('sp_raw') }, { id: 'clean', label: W.t('sp_clean') }], mode, function (x) { mode = x; render(); }, W.t('sp_view'))]));
    var pre = W.el('pre', { class: 'log' });
    f.body.appendChild(pre);
    sel.addEventListener('change', function () { prog = sel.value; render(); });
    function segment(p) {
      var s = raw.indexOf('EDU_BEGIN:' + p + '\n'), e = raw.indexOf('EDU_BEGIN:', s + 10);
      if (s < 0) return '';
      return raw.slice(s, e < 0 ? raw.indexOf('EDU_DONE') : e);
    }
    function render() {
      var seg = segment(prog), shown = mode === 'raw' ? seg : window.EduGrader.unsplice(seg);
      pre.innerHTML = '';
      var last = 0, k;
      KLINE.lastIndex = 0;
      while ((k = KLINE.exec(shown))) {
        pre.appendChild(document.createTextNode(shown.slice(last, k.index)));
        var midline = k.index > 0 && shown[k.index - 1] !== '\n';
        pre.appendChild(W.el('span', { class: midline ? 'k-fault' : 'k-dim', style: midline ? 'background:var(--refuse-soft);border-radius:3px' : '', text: k[0] }));
        last = k.index + k[0].length;
      }
      pre.appendChild(document.createTextNode(shown.slice(last)));
    }
    render();
  });
})();

/* ---- asmx.js ---- */
/* asmx.js: the hot loop of program 01, as compiled for three machines, instruction by instruction. Hover a tile for
   what it does. The instructions and their counts come from the recorded disassembly. */
(function () {
  'use strict';
  var W = window.W;
  /* Which instructions are ASan's check: the shadow-memory lookup before each store (rdi = the address, rdx = its
     shadow byte) and the branch to the report. Everything else is the loop itself. */
  function kind(m, ins, loopStart) {
    var op = ins.split(' ')[0];
    if ((m === 'capstone' && op === 'sb') || (op === 'mov' && /BYTE PTR \[[^\]]+\],0x41/.test(ins))) return 'mem';
    if (m !== 'asan') return '';
    if (/^j/.test(op)) return parseInt(ins.split(' ')[1], 16) === parseInt(loopStart, 16) ? '' : 'check';
    if (/\b(rdi|rdx|edx|dl)\b/.test(ins)) return 'check';
    return '';
  }
  function explain(ins) {
    var op = ins.split(' ')[0], key = 'ins_' + op;
    var t = W.t(key);
    return t === key ? W.t('ins_other') : t;
  }
  W.register('strips', function (root) {
    var A = W.EDU.asm;
    var f = W.shell(root, W.t('st_title'), W.t('st_foot'));
    var box = W.el('div', { class: 'strips' });
    [['x86', 'm_x86'], ['asan', 'm_asan'], ['capstone', 'm_cap']].forEach(function (m) {
      var L = A[m[0]];
      var tiles = W.el('div', { class: 'tiles' });
      L.insns.forEach(function (ins) {
        var k = kind(m[0], ins, L.start), tile = W.el('span', { class: 'tile ' + k, tabindex: 0, text: ins });
        W.tip(tile, function () { return '<b>' + ins.replace(/</g, '&lt;') + '</b><br>' + explain(ins); });
        tiles.appendChild(tile);
      });
      box.appendChild(W.el('div', { class: 'strip' }, [
        W.el('div', { class: 'name' }, [W.t(m[1]), W.el('small', { text: W.t('st_counts', { n: L.insns.length, s: L.stores.length, p: L.per_byte }) })]),
        tiles,
        W.el('div', { class: 'cite', style: 'margin:6px 0 0' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + L.src, text: L.src })])]));
    });
    f.body.appendChild(box);
    f.body.appendChild(W.el('div', { class: 'legend' }, [
      W.el('span', null, [W.el('i', { class: 'sw acc' }), W.t('st_store')]),
      W.el('span', null, [W.el('i', { class: 'sw cap' }), W.t('st_check')])]));
  });
  W.register('asmx', function () { /* reserved */ });
})();

/* ---- grader.js ---- */
/* grader.js: grader/grade.py, ported line for line, and a widget that runs it on a pasted or recorded log.
   A parity test (grader/test_parity.py) runs both on the same inputs and requires identical output. */
(function () {
  'use strict';
  var W = window.W;
  var SPLICE = /(?<=[^\n])\[\s*\d+\.\d+\] [^\n]*\n/g;

  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function unsplice(text) {
    return text.replace(SPLICE, function (m, off) {
      var ls = text.lastIndexOf('\n', off - 1) + 1;
      return text.startsWith('EDU_FAULT:', ls) ? m : '';
    });
  }
  function segments(text) {
    var out = {}, begins = [], re = /EDU_BEGIN:(\S+)/g, m;
    while ((m = re.exec(text))) begins.push([m.index, m[1]]);
    var ends = begins.slice(1).map(function (b) { return b[0]; });
    ends.push(text.indexOf('EDU_DONE') >= 0 ? text.indexOf('EDU_DONE') : text.length);
    begins.forEach(function (b, i) {
      var name = b[1], body = text.slice(b[0], ends[i]);
      var rc = new RegExp('EDU_EXIT:' + esc(name) + ':(\\d+)').exec(body);
      if (!rc) return;
      var fre = new RegExp('EDU_FAULT:' + esc(name) + ': [^\\n]*', 'g'), f, faults = '';
      while ((f = fre.exec(text))) faults += f[0];
      out[name] = { body: body, rc: parseInt(rc[1], 10), faults: faults };
    });
    return out;
  }
  function pyList(a) { return '[' + a.join(', ') + ']'; }
  function pyBool(b) { return b ? 'True' : 'False'; }
  /* grade(logText, expectedRows) -> {lines, status} exactly as grade.py prints them */
  function grade(log, expected) {
    log = unsplice(log.replace(/\r/g, ''));
    if (!expected || !expected.length) return { lines: ['VOID: no rows in expected'], status: 2 };
    var control = /EDU_EXIT:control-smoke:(\d+)/.exec(log), done = log.indexOf('EDU_DONE') >= 0;
    if (!control || control[1] !== '7' || !done) {
      return { lines: ['VOID: control=' + (control ? control[1] : 'missing') + ' done=' + pyBool(done)], status: 2 };
    }
    var segs = segments(log), fails = 0, lines = [];
    expected.forEach(function (row) {
      var p = row.program, wantRc = parseInt(row.expected_rc, 10);
      var outcome = row.expected_outcome || (wantRc === 0 ? 'completes' : 'caught');
      var s = segs[p], verdict, why;
      if (!s) { verdict = 'FAIL'; why = 'did not run (no EDU_BEGIN/EDU_EXIT pair)'; }
      else {
        var causes = [], cre = /\b[a-z]+: fault cause=(\d+)/g   /* the kernel's prefix, or capstone: as shown on these pages */, c;
        while ((c = cre.exec(s.faults))) causes.push(parseInt(c[1], 10));
        var ok, ready, survived;
        if (outcome === 'survives') {
          ready = s.body.indexOf('EDU_READY:' + p) >= 0; survived = s.body.indexOf('EDU_SURVIVED:' + p) >= 0;
          ok = ready && survived && s.rc === 0 && !causes.length;
          why = 'ready=' + pyBool(ready) + ' survived=' + pyBool(survived) + ' rc=' + s.rc + ' faults=' + pyList(causes) + ' (expected to survive)';
        } else if (wantRc === 0) {
          ok = s.rc === 0 && s.body.indexOf('EDU_OK:' + p) >= 0 && !causes.length;
          why = 'rc=' + s.rc + ' faults=' + pyList(causes);
        } else {
          var want = parseInt(row.expected_cause, 10);
          ready = s.body.indexOf('EDU_READY:' + p) >= 0; survived = s.body.indexOf('EDU_SURVIVED:' + p) >= 0;
          ok = ready && !survived && s.rc === wantRc && causes.length === 1 && causes[0] === want;
          why = 'ready=' + pyBool(ready) + ' survived=' + pyBool(survived) + ' rc=' + s.rc + ' causes=' + pyList(causes) + ' want=' + want;
        }
        verdict = ok ? 'PASS' : 'FAIL';
      }
      if (verdict === 'FAIL') fails++;
      lines.push(verdict + '\t' + p + '\t' + why);
    });
    lines.push((fails ? fails + ' FAIL' : 'ALL PASS') + ' (' + expected.length + ' programs)');
    return { lines: lines, status: fails ? 1 : 0 };
  }
  window.EduGrader = { grade: grade, unsplice: unsplice, segments: segments };

  /* samples: the recorded runs, and copies of one with a single thing broken (none of which may PASS) */
  function samples() {
    var E = W.EDU, out = [], q = E.qemu_raw, b = E.board_raw;
    if (q) out.push({ id: 'qemu', label: W.t('g_qemu'), text: q });
    if (b) out.push({ id: 'board', label: W.t('g_board'), text: b });
    if (q) {
      var bug = (E.expected.filter(function (r) { return r.expected_rc !== '0'; })[0] || {}).program;
      if (bug) {
        out.push({ id: 'noready', label: W.t('g_noready', { p: bug }), text: q.replace(new RegExp('EDU_READY:' + esc(bug)), 'EDU_SETUP:' + bug) });
        out.push({ id: 'cause', label: W.t('g_cause', { p: bug }), text: q.replace(new RegExp('(EDU_FAULT:' + esc(bug) + ': [^\\n]*?fault cause=)(\\d+)'), function (m, a, c) { return a + (c === '28' ? '25' : '28'); }) });
      }
      out.push({ id: 'control', label: W.t('g_control'), text: q.replace(/EDU_EXIT:control-smoke:7/, 'EDU_EXIT:control-smoke:1') });
    }
    out.push({ id: 'paste', label: W.t('g_paste'), text: '' });
    return out;
  }

  W.register('grader', function (root) {
    var f = W.shell(root, W.t('grader_title'), W.t('grader_foot'));
    var ss = samples();
    var sel = W.el('select', { id: 'grader-pick' });
    ss.forEach(function (s) { sel.appendChild(W.el('option', { value: s.id, text: s.label })); });
    var ta = W.el('textarea', { spellcheck: 'false', 'aria-label': W.t('grader_log') });
    var run = W.el('button', { class: 'btn primary', type: 'button', text: W.t('grade_it') });
    var res = W.el('div', { 'aria-live': 'polite' });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'grader-pick', text: W.t('grader_pick') }), sel, run]));
    f.body.appendChild(ta);
    f.body.appendChild(res);
    function load() { var s = ss.filter(function (x) { return x.id === sel.value; })[0]; ta.value = s.text; res.innerHTML = ''; if (s.text) go(); }
    function go() {
      var r = grade(ta.value, W.EDU.expected);
      res.innerHTML = '';
      var head = r.status === 0 ? ['done', W.t('g_allpass')] : r.status === 1 ? ['caught', W.t('g_fail')] : ['missed', W.t('g_void')];
      res.appendChild(W.el('div', { class: 'verdict' }, [W.el('span', { class: 'tag ' + head[0], text: head[1] }),
        W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)', text: W.t('g_exit', { s: r.status }) })]));
      var rows = r.lines.filter(function (l) { return l.split('\t').length === 3; });
      if (rows.length) {
        var tb = W.el('table');
        tb.appendChild(W.el('tr', null, [W.el('th', { text: W.t('g_verdict') }), W.el('th', { text: W.t('g_program') }), W.el('th', { text: W.t('g_why') })]));
        rows.forEach(function (l) {
          var p = l.split('\t');
          tb.appendChild(W.el('tr', null, [W.el('td', null, W.el('span', { class: 'tag ' + (p[0] === 'PASS' ? 'done' : 'caught'), text: p[0] })),
            W.el('td', { class: 'mono', style: 'font-size:.82rem', text: p[1] }), W.el('td', { class: 'mono', style: 'font-size:.76rem;color:var(--ink-2)', text: p[2] })]));
        });
        res.appendChild(W.el('div', { class: 'table-scroll' }, tb));
      }
      res.appendChild(W.el('pre', { class: 'log', style: 'font-size:12px', text: r.lines.join('\n') }));
    }
    sel.addEventListener('change', load); run.addEventListener('click', go);
    load();
  });
})();

/* ---- quiz.js ---- */
/* quiz.js: predict, then reveal. The answer opens only after you commit to one option. */
(function () {
  'use strict';
  var W = window.W;
  function init() {
    var answers = W.store.get('quiz', {});
    document.querySelectorAll('.quiz[data-quiz]').forEach(function (q) {
      var id = q.getAttribute('data-quiz'), opts = Array.prototype.slice.call(q.querySelectorAll('.opt'));
      var reveal = q.querySelector('.reveal'), word = q.querySelector('.verdict-word');
      q.classList.add('is-live');
      function show(idx, save) {
        opts.forEach(function (o, i) {
          o.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
          o.classList.toggle('right', o.getAttribute('data-right') === '1');
          o.classList.toggle('wrong', i === idx && o.getAttribute('data-right') !== '1');
          o.disabled = true;
        });
        word.textContent = opts[idx].getAttribute('data-right') === '1' ? W.t('q_right') : W.t('q_wrong');
        reveal.hidden = false;
        if (save) { answers[id] = idx; W.store.set('quiz', answers); }
      }
      opts.forEach(function (o, i) { o.addEventListener('click', function () { show(i, true); }); });
      if (answers[id] !== undefined && opts[answers[id]]) show(answers[id], false);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();

/* ---- charts.js ---- */
/* charts.js: the detection matrix and the AddressSanitizer cost chart. */
(function () {
  'use strict';
  var W = window.W;
  var ICON = {
    caught: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M3 3l10 10M13 3L3 13" stroke="currentColor" stroke-width="2.2" stroke-linecap="round"/></svg>',
    missed: '<svg viewBox="0 0 16 16" aria-hidden="true"><path d="M2 8h12M9 3l5 5-5 5" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg>',
    other: ''
  };
  var COLS = ['m_x86', 'm_asan', 'm_qemu', 'm_board'];

  W.register('matrix', function (root) {
    var rows = W.EDU.matrix;
    var f = W.shell(root, W.t('matrix_title'), W.t('matrix_foot'));
    var counts = COLS.map(function (_, j) {
      return rows.filter(function (r) { return r.cells[j] && r.cells[j].kind === 'caught'; }).length;
    });
    var tb = W.el('table', { class: 'matrix' });
    var head = W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })]);
    COLS.forEach(function (c, j) {
      head.appendChild(W.el('th', { scope: 'col' }, [W.t(c), W.el('span', { class: 'sub', text: W.t('stopped_n', { n: counts[j], of: rows.length }) })]));
    });
    tb.appendChild(head);
    rows.forEach(function (r) {
      var tr = W.el('tr');
      var link = W.replayHref(r.prog);
      tr.appendChild(W.el('td', { class: 'prog' }, [W.el('a', { href: link, text: r.prog }), W.el('span', { class: 'sub', text: W.t('what_' + r.prog.slice(0, 2)) })]));
      r.cells.forEach(function (c) {
        var td = W.el('td');
        if (!c) td.appendChild(W.el('span', { class: 'tag plain', text: W.t('not_run') }));
        else td.appendChild(W.el('span', { class: 'tag ' + c.cls, html: (ICON[c.kind] || '') + '<span></span>' })).lastChild.textContent = c.text;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, tb));
    f.body.appendChild(W.el('div', { class: 'legend', style: 'margin:12px 0 0' }, [
      W.el('span', { html: '<span class="tag caught">' + ICON.caught + W.t('lg_stopped') + '</span>' }),
      W.el('span', { html: '<span class="tag missed">' + ICON.missed + W.t('lg_missed') + '</span>' }),
      W.el('span', { html: '<span class="tag limit">' + ICON.missed + W.t('lg_limit') + '</span>' })]));
  });

  /* dot-and-range chart: one row per loop and build, a bar from 0 to the median, whiskers for min..max */
  W.register('cost', function (root) {
    var C = W.EDU.cost, loops = Object.keys(C);
    var f = W.shell(root, W.t('cost_title'), W.t('cost_foot', { env: W.EDU.cost_env.replace(/\n/g, ' · ') }));
    var rows = [];
    loops.forEach(function (l) { ['plain', 'asan'].forEach(function (b) { rows.push({ loop: l, build: b, v: C[l][b] }); }); });
    var max = Math.max.apply(null, rows.map(function (r) { return r.v.max; })) * 1.12;
    var Wd = 720, L = 150, R = 70, rowH = 34, gap = 18, top = 10;
    var H = top + rows.length * rowH + (loops.length - 1) * gap + 34;
    var s = W.svg('svg', { viewBox: '0 0 ' + Wd + ' ' + H, role: 'img', 'aria-label': W.t('cost_aria') });
    var x = function (v) { return L + (Wd - L - R) * v / max; };
    var ticks = 5, step = niceStep(max / ticks);
    for (var tv = 0; tv <= max; tv += step) {
      s.appendChild(W.svg('line', { class: 'gridl', x1: x(tv), x2: x(tv), y1: top - 4, y2: H - 26 }));
      s.appendChild(W.svg('text', { class: 'axis', x: x(tv), y: H - 10, 'text-anchor': 'middle' }, [W.svg('tspan', { style: 'font:400 11px JetBrains Mono, monospace;fill:var(--muted)', text: (+tv.toFixed(3)).toString() })]));
    }
    var y = top;
    rows.forEach(function (r, i) {
      if (i > 0 && r.loop !== rows[i - 1].loop) y += gap;
      var cy = y + rowH / 2, col = r.build === 'asan' ? 'var(--series-2)' : 'var(--series-1)';
      s.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: cy + 4, 'text-anchor': 'end', text: W.t('loop_' + r.loop) + ' · ' + W.t('build_' + r.build) }));
      var bar = W.svg('rect', { x: L, y: cy - 7, width: Math.max(1, x(r.v.median) - L - 2), height: 14, rx: 4, fill: col, opacity: 0.85 });
      s.appendChild(bar);
      s.appendChild(W.svg('line', { x1: x(r.v.min), x2: x(r.v.max), y1: cy, y2: cy, stroke: 'var(--ink)', 'stroke-width': 1.5 }));
      s.appendChild(W.svg('text', { class: 'val', x: x(r.v.max) + 8, y: cy + 4, text: r.v.median.toFixed(3) }));
      var hit = W.svg('rect', { x: L, y: y, width: Wd - L, height: rowH, fill: 'transparent', tabindex: 0 });
      W.tip(hit, function () {
        return '<b>' + W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + '</b><br>' + W.t('median') + ' ' + r.v.median.toFixed(4) + ' ns<br>'
          + W.t('range') + ' ' + r.v.min.toFixed(4) + '–' + r.v.max.toFixed(4) + ' ns<br>' + r.v.n + ' ' + W.t('runs');
      });
      s.appendChild(hit);
      y += rowH;
    });
    s.appendChild(W.svg('text', { class: 'lbl', x: Wd - R, y: H - 10, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('ns_axis') }));
    f.body.appendChild(W.el('div', { class: 'chart' }, s));
    var ratios = loops.map(function (l) { return W.t('loop_' + l) + ': ×' + (C[l].asan.median / C[l].plain.median).toFixed(2); }).join(' · ');
    f.body.appendChild(W.el('p', { style: 'margin:10px 0 0;font-size:.92rem;color:var(--ink-2)', text: W.t('cost_ratio') + ' ' + ratios }));
    var det = W.el('details', { style: 'margin-top:10px' }, [W.el('summary', { text: W.t('table_view') })]);
    var tb = W.el('table');
    tb.appendChild(W.el('tr', null, ['loop', 'build', 'median', 'min', 'max', 'runs'].map(function (h) { return W.el('th', { text: W.t('th_' + h) }); })));
    rows.forEach(function (r) {
      tb.appendChild(W.el('tr', null, [W.t('loop_' + r.loop), W.t('build_' + r.build), r.v.median.toFixed(4), r.v.min.toFixed(4), r.v.max.toFixed(4), String(r.v.n)].map(function (c) { return W.el('td', { text: c }); })));
    });
    det.appendChild(W.el('div', { class: 'table-scroll' }, tb));
    f.body.appendChild(det);
  });
  function niceStep(v) {
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }
})();
