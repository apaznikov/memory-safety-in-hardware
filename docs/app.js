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
  var segN = 0;
  /* a tab list: one Tab stop, arrows/Home/End move between tabs; panel (optional) is wired as the tabpanel */
  function seg(items, selected, onPick, label, panel) {
    var box = el('div', { class: 'seg', role: 'tablist', 'aria-label': label || '' });
    var id = 'seg' + (++segN);
    if (panel) { panel.setAttribute('role', 'tabpanel'); panel.id = panel.id || id + '-panel'; }
    var btns = items.map(function (it, i) {
      var on = it.id === selected;
      var b = el('button', { type: 'button', role: 'tab', id: id + '-' + i, 'aria-selected': on ? 'true' : 'false', tabindex: on ? '0' : '-1', 'aria-controls': panel ? panel.id : null, text: it.label });
      b.addEventListener('click', function () { pick(i, false); });
      box.appendChild(b);
      return b;
    });
    function pick(i, focus) {
      btns.forEach(function (x, k) { x.setAttribute('aria-selected', k === i ? 'true' : 'false'); x.setAttribute('tabindex', k === i ? '0' : '-1'); });
      if (panel) panel.setAttribute('aria-labelledby', btns[i].id);
      if (focus) btns[i].focus();
      onPick(items[i].id);
    }
    box.addEventListener('keydown', function (e) {
      var cur = btns.indexOf(document.activeElement);
      if (cur < 0) return;
      var nx = e.key === 'ArrowRight' ? (cur + 1) % btns.length : e.key === 'ArrowLeft' ? (cur - 1 + btns.length) % btns.length
        : e.key === 'Home' ? 0 : e.key === 'End' ? btns.length - 1 : -1;
      if (nx < 0) return;
      e.preventDefault(); e.stopPropagation(); pick(nx, true);
    });
    var sel = items.map(function (x) { return x.id; }).indexOf(selected);
    if (panel && sel >= 0) panel.setAttribute('aria-labelledby', btns[sel].id);
    return box;
  }
  document.addEventListener('keydown', function (e) { if (e.key === 'Escape') hideTip(); });
  var uid = 0;
  function nextId(p) { return p + '-' + (++uid); }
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
  function mount(root) {
    var kind = root.getAttribute('data-widget'), fn = widgets[kind];
    if (fn) fn(root, root.getAttribute('data-arg') || null);
  }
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
    shell: shell, seg: seg, nextId: nextId, mount: mount, focusScroll: focusScroll, replayHref: replayHref, prov: prov, logPre: logPre, stamp: stamp, causeName: causeName, register: register };
  /* "program 06" in text a widget draws links to that program, as the build does for the page text */
  var PROG_RE = /(\b[Pp]rograms?|(?:^|[^\wа-яё])[Пп]рограмм[а-яё]*)((?:\s| )+0[1-9](?:(?:,\s*|,?\s+and\s+|\s+or\s+|\s+и\s+|\s+или\s+)0[1-9])*)\b/;
  var NO_LINK = /^(A|CODE|PRE|BUTTON|SELECT|OPTION|TEXTAREA|LABEL|SUMMARY|H1|H2|H3|SCRIPT|STYLE)$/;
  var progTitle = {};
  (EDU.catalog || []).forEach(function (r) { progTitle[r.program.slice(0, 2)] = r.program + ' · ' + r.title; });
  function linkPrograms(root) {
    var walker = document.createTreeWalker(root, NodeFilter.SHOW_TEXT, { acceptNode: function (n) {
      for (var p = n.parentNode; p && p !== root.parentNode; p = p.parentNode) {
        if (p.nodeType === 1 && (NO_LINK.test(p.tagName) || p.namespaceURI === 'http://www.w3.org/2000/svg')) return NodeFilter.FILTER_REJECT;
      }
      return PROG_RE.test(n.nodeValue) ? NodeFilter.FILTER_ACCEPT : NodeFilter.FILTER_SKIP;
    } });
    var hits = [], n;
    while ((n = walker.nextNode())) hits.push(n);
    var here = document.body.getAttribute('data-page') === 'bugs.html' ? '' : 'bugs.html';
    hits.forEach(function (node) {
      var s = node.nodeValue, m = PROG_RE.exec(s);
      if (!m) return;
      var frag = document.createDocumentFragment(), start = m.index + m[1].length;
      frag.appendChild(document.createTextNode(s.slice(0, start)));
      m[2].split(/(0[1-9])/).forEach(function (part) {
        if (/^0[1-9]$/.test(part) && progTitle[part]) {
          frag.appendChild(el('a', { class: 'prog-ref', href: here + '#p' + part, title: progTitle[part], text: part }));
        } else if (part) frag.appendChild(document.createTextNode(part));
      });
      var rest = document.createTextNode(s.slice(start + m[2].length));
      frag.appendChild(rest);
      node.parentNode.replaceChild(frag, node);
      linkPrograms(rest.parentNode);   /* a second mention later in the same text */
    });
  }
  function watchWidgets() {
    var pending = false;
    var run = function () { pending = false; document.querySelectorAll('.w.is-live, .tip').forEach(linkPrograms); };
    run();
    if (window.MutationObserver) new MutationObserver(function () { if (!pending) { pending = true; setTimeout(run, 0); } })
      .observe(document.querySelector('main') || document.body, { childList: true, subtree: true, characterData: true });
  }
  window.W.linkPrograms = linkPrograms;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mountAll(); watchWidgets(); });
  else setTimeout(function () { mountAll(); watchWidgets(); }, 0);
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
      var label = function () {
        var dark = effective() === 'dark';
        btn.setAttribute('aria-pressed', dark ? 'true' : 'false');
        btn.innerHTML = dark ? '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M20 14.5A8 8 0 0 1 9.5 4a8 8 0 1 0 10.5 10.5z"/></svg>'
          : '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>';
      };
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
      document.addEventListener('keydown', function (e) {
        if (e.key === 'Escape' && nav.classList.contains('open')) { nav.classList.remove('open'); menu.setAttribute('aria-expanded', 'false'); menu.focus(); }
      });
    }
    document.querySelectorAll('[data-print-handout]').forEach(function (b) {
      b.addEventListener('click', function () {
        document.body.classList.add('print-handout');
        window.print();
        setTimeout(function () { document.body.classList.remove('print-handout'); }, 500);
      });
    });
    var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.toc a'));
    if (tocLinks.length && 'IntersectionObserver' in window) {
      var targets = tocLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
      var spy = function () {
        var cur = 0;
        targets.forEach(function (t, k) { if (t && t.getBoundingClientRect().top < 140) cur = k; });
        tocLinks.forEach(function (a, k) { a.classList.toggle('on', k === cur); });
        var on = tocLinks[cur];
        if (on && on.parentNode && on.parentNode.parentNode) {
          var ol = on.parentNode.parentNode, r = on.getBoundingClientRect(), o = ol.getBoundingClientRect();
          if (r.left < o.left || r.right > o.right) ol.scrollLeft += r.left - o.left - 20;
        }
      };
      window.addEventListener('scroll', spy, { passive: true }); spy();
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
  var CW = 30, BLOCK = 96, PADX = 56, CELLH = 38, ROWH = 36, PROBE = 30;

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

  function draw(sc, st, opts) {
    var caps = (st.caps || []).filter(function (c) { return c.lo !== null && c.lo !== undefined; });
    var lay = columns(sc.view, sc.objects);
    var top = 14 + caps.length * ROWH, cy = top + 8 + (st.probe ? PROBE : 0);
    var H = cy + CELLH + 64;
    var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + lay.width + ' ' + H, width: lay.width, height: H, role: 'img',
      'aria-label': describe(sc, st) });
    var hid = W.nextId('hatch');
    s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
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
    var freed = st.objstate === 'freed', dead = st.objstate === 'dead';

    lay.cols.forEach(function (c) {
      if (c.kind === 'block') {
        s.appendChild(W.svg('rect', { class: 'cell other', x: c.x + 2, y: cy, width: c.w - 4, height: CELLH, rx: 5 }));
        /* a refused access into the block puts the cross and the stamp on it: the size label would show through */
        var hit = st.probe && !st.probe.ok && st.probe.addr >= c.lo && st.probe.addr < c.hi;
        if (!hit) s.appendChild(W.svg('text', { class: 'cell-txt', x: c.x + c.w / 2, y: cy + CELLH / 2, style: 'font-weight:400;fill:var(--muted)', text: W.t('{n} bytes', { n: c.hi - c.lo }) }));
        return;
      }
      var a = c.lo, cls = 'cell';
      if (!inObj(a)) cls += ' outside';
      if (dead && inObj(a)) cls += ' stale';
      if (a in written) cls += ' written';
      if (corrupt[a]) cls += ' corrupt';
      s.appendChild(W.svg('rect', { class: cls, x: c.x + 1.5, y: cy, width: c.w - 3, height: CELLH, rx: 4 }));
      if (freed && inObj(a)) s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: c.x + 1.5, y: cy, width: c.w - 3, height: CELLH, rx: 4, opacity: 0.8 }));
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
      s.appendChild(W.svg('rect', { class: 'bracket-fill', x: x0, y: y + 8, width: Math.max(0, x1 - x0), height: ROWH - 8 + (cy - y - ROWH), opacity: i === caps.length - 1 ? 0.22 : 0.12 }));
      s.appendChild(W.svg('path', { class: 'bracket' + (rev ? ' revoked' : ''), d: 'M' + x0 + ' ' + (cy - 2) + 'V' + (y + 8) + 'H' + x1 + 'V' + (cy - 2) }));
      s.appendChild(W.svg('text', { class: 'cap-lbl' + (rev ? ' revoked' : ''), x: x0 + 6, y: y + 4,
        text: c.name + '  [' + label(sc, c.lo) + ', ' + label(sc, c.hi) + ')' + (rev ? '  ' + W.t('revoked_word') : '') }));
    });

    /* the access */
    if (st.probe) {
      /* the probe points at the middle of the byte it names. A byte that starts a collapsed block (the frame next to
         buf in 04) is drawn as the block's first cell-width, so the cross does not straddle the previous byte. */
      var px = xOf(lay, st.probe.addr) + CW / 2;
      var bad = !st.probe.ok, cls = bad ? ' refused' : '';
      s.setAttribute('data-focus', (px / lay.width).toFixed(4));
      s.appendChild(W.svg('line', { class: 'probe-line' + cls, x1: px, x2: px, y1: cy - PROBE + 2, y2: cy - 12 }));
      s.appendChild(W.svg('path', { class: 'probe' + cls, d: 'M' + (px - 7) + ' ' + (cy - 13) + 'L' + px + ' ' + (cy - 3) + 'L' + (px + 7) + ' ' + (cy - 13) + 'Z' }));
      if (bad) {
        s.appendChild(W.svg('rect', { x: px - CW / 2 + 1, y: cy - 1, width: CW - 2, height: CELLH + 2, rx: 5, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        s.appendChild(W.svg('path', { d: 'M' + (px - 7) + ' ' + (cy + CELLH / 2 - 7) + 'l14 14m0 -14l-14 14', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        var sw = 74, sh = 44, left = px + CW / 2 + sw + 8 > lay.width, sx = left ? px - CW / 2 - sw - 6 : px + CW / 2 + 6;
        var g = W.svg('g', { class: 'svg-stamp' + (opts && opts.anim && !W.reduced ? ' anim' : ''), transform: 'translate(' + sx + ' ' + (cy - 3) + ') rotate(-5 ' + (sw / 2) + ' ' + (sh / 2) + ')' });
        g.appendChild(W.svg('rect', { width: sw, height: sh, rx: 7, class: 'st-box' }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 16, class: 'st-word', text: W.t('refused').toUpperCase() }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 36, class: 'st-num', text: String(st.probe.cause) }));
        s.appendChild(g);
      }
    }
    return s;
  }
  function describe(sc, st) {
    var parts = [];
    (st.caps || []).forEach(function (c) {
      if (c.lo !== null && c.lo !== undefined) parts.push(W.t('{name} reaches {lo} to {hi}', { name: c.name, lo: label(sc, c.lo), hi: label(sc, c.hi) }) + (c.state === 'revoked' ? W.t(', revoked') : ''));
    });
    if (st.probe) parts.push(st.probe.ok ? W.t('access at {a} allowed', { a: label(sc, st.probe.addr) })
                                          : W.t('access at {a} refused, cause {c}', { a: label(sc, st.probe.addr), c: st.probe.cause }));
    return W.t('Memory: ') + parts.join('; ');
  }
  function capCards(sc, st) {
    var box = W.el('div', { class: 'cap-cards' });
    (st.caps || []).forEach(function (c) {
      var cls = 'capcard' + (c.state === 'revoked' ? ' revoked' : (c.state === 'untagged' || c.state === 'integer') ? ' untagged' : '');
      var rows;
      if (c.state === 'integer') rows = [['kind', W.t('cap_integer')], ['tag', W.t('none')]];
      else if (c.state === 'untagged') rows = [['address', W.t('right_address')], ['tag', W.t('invalid')]];
      else if (c.state === 'wide') rows = [['bounds', W.t('whole_stack')], ['tag', W.t('valid')]];
      else rows = [['bounds', '[' + label(sc, c.lo) + ', ' + label(sc, c.hi) + ')'], ['length', W.t('{n} bytes', { n: c.hi - c.lo })],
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
    var hl = (W.EDU.sources_html || {})[name];   /* highlighted at build time, from the same source text */
    lines.forEach(function (l, i) {
      var s = W.el('span', { class: 'ln', 'data-ln': i + 1 });
      if (hl && hl.length === lines.length) s.innerHTML = hl[i] || ' '; else s.textContent = l || ' ';
      code.appendChild(s);
    });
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
    var hint = W.el('p', { class: 'scroll-hint', 'aria-hidden': 'true', text: W.t('scroll_hint'), hidden: true });
    var memBox = W.el('div', { class: 'replay-mem' }, [mem, hint]);
    f.body.appendChild(memBox);
    grid.appendChild(pre); grid.appendChild(right);
    f.body.appendChild(grid);

    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var play = W.el('button', { class: 'btn primary', type: 'button', text: '▶ ' + W.t('play') });
    var next = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('next_step'), text: W.t('step') + ' →' });
    var range = W.el('input', { type: 'range', min: 0, max: steps.length - 1, value: 0, 'aria-label': W.t('scrub') });
    var count = W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)' });
    right.appendChild(W.el('p', { class: 'replay-cap-note', text: W.t('replay_steps_note') }));
    right.appendChild(narr);
    right.appendChild(W.el('div', { class: 'controls' }, [prev, play, next, range, count]));
    right.appendChild(verdict); right.appendChild(cards);

    var out = W.el('div', { class: 'outcome' });
    var outBody = W.el('div');
    var avail = MACHINES.filter(function (m) { return sc.outcomes[m[0]]; });
    out.appendChild(W.el('p', { class: 'outcome-title', text: W.t('outcomes') }));
    out.appendChild(W.seg(avail.map(function (m) { return { id: m[0], label: W.t(m[1]) }; }), avail.length > 2 ? 'qemu' : avail[0][0], showOutcome, W.t('outcomes'), outBody));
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
      mem.innerHTML = ''; mem.appendChild(M.draw(sc, st, { anim: anim })); W.focusScroll(mem);
      /* on a narrow screen the strip is wider than its box: say so, rather than let it look cut off */
      fitHint();
      cards.innerHTML = ''; cards.appendChild(M.capCards(sc, st));
      narr.innerHTML = '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: steps.length }) }));
      narr.appendChild(document.createTextNode(st.text + ' '));
      if (st.probe) narr.appendChild(W.prov(st.probe.prov));
      verdict.innerHTML = '';
      if (st.probe && !st.probe.ok) verdict.appendChild(W.el('span', { text: W.causeName(st.probe.cause) }));
      else if (st.final_ok) verdict.appendChild(W.el('span', { class: 'tag limit', text: W.t('not_stopped') }));
      pre.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      (st.line || []).forEach(function (n) {
        var l = pre.querySelector('.ln[data-ln="' + n + '"]');
        if (!l) return;
        l.classList.add(st.probe && !st.probe.ok ? 'hl-bad' : 'hl');
        var lh = l.offsetHeight || 20, top = l.offsetTop - pre.clientHeight / 2;
        pre.scrollTop = Math.max(0, Math.round(top / lh) * lh);
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + steps.length;
      range.setAttribute('aria-valuetext', W.t('step_n', { n: i + 1, of: steps.length }));
      prev.disabled = i === 0; next.disabled = i === steps.length - 1;
    }
    function fitHint() {
      var wide = mem.scrollWidth > mem.clientWidth + 2;
      hint.hidden = !wide; memBox.classList.toggle('scrolls', wide);
    }
    window.addEventListener('resize', fitHint);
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
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.getAttribute('role') === 'tab') return;
      if (e.key === 'ArrowRight') { stop(); go(i + 1, true); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { stop(); go(i - 1); e.preventDefault(); }
    });
    render(false);
  });
})();

/* ---- hero.js ---- */
/* hero.js: the start page's drawing. One capability for a 16-byte buffer, drawn as an engineering sheet, and four
   accesses through it. Each outcome is one a recorded run produced; where the access drawn here differs in detail from
   the recorded one, the caption says so (tagged model). Only the in-bounds access is shown with its outcome on load.
   The other three (past the end, after free, through a forged pointer) are questions the reader predicts for programs
   01, 02 and 08 at the end of Chapter 1: each is drawn as the plain access with a "?", without the revocation or the
   missing bounds that would answer it, until the reader asks for the recorded outcome. */
(function () {
  'use strict';
  var W = window.W;
  var CW = 42, PAD = 66, N_OUT = 6;

  W.register('hero', function (root) {
    var E = W.EDU, P = E.qemu.programs, sc = E.scenarios['01-heap-overflow'];
    var lo = sc.objects[0].lo, hi = sc.objects[0].hi, n = hi - lo;
    var cause = function (p) { return P[p] && P[p].faults.length ? P[p].faults[0].cause : null; };
    var acts = [
      { id: 'in', code: "p[15] = 'A'", idx: n - 1, ok: true, prov: 'model', say: W.t('hero_in'), from: '01-heap-overflow' },
      { id: 'out', code: "p[16] = 'A'", idx: n, ok: false, cause: cause('01-heap-overflow'), ask: true, prov: 'rec', say: W.t('hero_out'), from: '01-heap-overflow' }
    ];
    if (cause('02-use-after-free')) acts.push({ id: 'free', code: "free(p); p[0] = 'A'", idx: 0, ok: false, cause: cause('02-use-after-free'), revoked: true, ask: true, prov: 'model', say: W.t('hero_free'), from: '02-use-after-free' });
    if (cause('08-forged-pointer')) acts.push({ id: 'forge', code: "p = (char *)addr; p[0] = 'A'", idx: 0, ok: false, cause: cause('08-forged-pointer'), forged: true, ask: true, prov: 'rec', say: W.t('hero_forge'), from: '08-forged-pointer' });
    var revealed = {};
    function hidden(a) { return a.ask && !revealed[a.id]; }

    var wrap = W.el('div', { class: 'sheet' });
    var figure = W.el('div', { class: 'mem sheet-fig' });
    var segBox = W.el('div', { class: 'sheet-controls' });
    var caption = W.el('div', { class: 'sheet-caption', 'aria-live': 'polite' });
    var tbLine = W.el('div', { class: 'mono', style: 'font-size:.72rem;letter-spacing:.06em;color:var(--muted);margin:0 0 6px', hidden: true });
    var hint = W.el('p', { style: 'margin:8px 0 0;font-size:.85rem;color:var(--muted)', text: W.t('hero_hint') });
    wrap.appendChild(tbLine); wrap.appendChild(figure); wrap.appendChild(segBox); wrap.appendChild(hint); wrap.appendChild(caption);
    root.appendChild(wrap);
    var btns = acts.map(function (a) {
      var b = W.el('button', { type: 'button', class: 'access-btn', 'aria-pressed': 'false' }, [W.el('code', { text: a.code })]);
      b.addEventListener('click', function () { show(a, true); });
      segBox.appendChild(b);
      return b;
    });

    function draw(a) {
      var total = n + N_OUT, Wd = PAD * 2 + total * CW, H = 262, cy = 116, x = function (k) { return PAD + k * CW; };
      var ask = hidden(a), revoked = a.revoked && !ask, forged = a.forged && !ask;
      var s = W.svg('svg', { class: 'mem-svg sheet-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
        'aria-label': W.t('hero_aria', { code: a.code, res: ask ? W.t('hero_ask') : a.ok ? W.t('allowed') : W.t('refused_cause', { cause: a.cause }) }) });
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: 'hatch-hero', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [W.svg('rect', { width: 3, height: 8, fill: 'var(--hatch)' })])]));
      // sheet frame, registration marks, title block
      s.appendChild(W.svg('rect', { class: 'sheet-frame', x: 8, y: 8, width: Wd - 16, height: H - 16, rx: 6 }));
      [[20, 20], [Wd - 20, 20], [20, H - 20], [Wd - 20, H - 20]].forEach(function (c) {
        s.appendChild(W.svg('path', { class: 'sheet-mark', d: 'M' + (c[0] - 7) + ' ' + c[1] + 'h14M' + c[0] + ' ' + (c[1] - 7) + 'v14' }));
        s.appendChild(W.svg('circle', { class: 'sheet-mark', cx: c[0], cy: c[1], r: 4, fill: 'none' }));
      });
      /* the title block. Its columns are sized from their text (the translated labels differ in length). When the
         sheet is wider than the screen, it scrolls, and the block would sit cut off at its right edge; it is then
         written as a line above the drawing instead. */
      var tb = [W.t('hero_sheet'), 'CAPSTONE', 'p = malloc(16)', W.t('hero_tb', { run: E.run.split('/').pop() })];
      var narrow = figure.clientWidth > 0 && figure.clientWidth < Wd;
      tbLine.hidden = !narrow;
      tbLine.textContent = tb.join(' \u00b7 ');
      if (!narrow) {
        var colA = Math.max(tb[0].length * 8.1, tb[1].length * 7.4) + 22, colB = Math.max(tb[2].length * 8.1, tb[3].length * 7.4) + 22;
        var tbW = colA + colB, tbX = Wd - 34 - tbW, tbY = 20;
        s.appendChild(W.svg('rect', { class: 'sheet-tb', x: tbX, y: tbY, width: tbW, height: 38 }));
        s.appendChild(W.svg('line', { class: 'sheet-tb-line', x1: tbX + colA, x2: tbX + colA, y1: tbY, y2: tbY + 38 }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-t', x: tbX + 10, y: tbY + 16, text: tb[0] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-s', x: tbX + 10, y: tbY + 31, text: tb[1] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-t', x: tbX + colA + 10, y: tbY + 16, text: tb[2] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-s', x: tbX + colA + 10, y: tbY + 31, text: tb[3] }));
      }
      // cells
      for (var k = 0; k < total; k++) {
        var inside = k < n, cls = 'cell' + (inside ? '' : ' outside');
        if (a.ok && k === a.idx) cls += ' written';
        s.appendChild(W.svg('rect', { class: cls, x: x(k) + 2, y: cy, width: CW - 4, height: 52, rx: 6 }));
        if (inside && revoked) s.appendChild(W.svg('rect', { class: 'hatch-sweep', x: x(k) + 2, y: cy, width: CW - 4, height: 52, rx: 6, fill: 'url(#hatch-hero)', style: 'animation-delay:' + (k * 22) + 'ms' }));
        if (a.ok && k === a.idx) s.appendChild(W.svg('text', { class: 'cell-txt', x: x(k) + CW / 2, y: cy + 26, style: 'font-size:16px', text: 'A' }));
        if (k % 4 === 0 || k === n) s.appendChild(W.svg('text', { class: 'addr', x: x(k) + CW / 2, y: cy + 70, 'text-anchor': 'middle', text: String(k) }));
      }
      // the capability as a dimension line over [lo, hi)
      if (!forged) {
        var y0 = cy - 40, rev = revoked ? ' revoked' : '';
        s.appendChild(W.svg('path', { class: 'dim' + rev, d: 'M' + x(0) + ' ' + (cy - 6) + 'V' + (y0 - 10) + 'M' + x(n) + ' ' + (cy - 6) + 'V' + (y0 - 10) }));
        s.appendChild(W.svg('path', { class: 'dim' + rev, d: 'M' + (x(0) + 10) + ' ' + y0 + 'H' + (x(n) - 10) }));
        s.appendChild(W.svg('path', { class: 'dim-arrow' + rev, d: 'M' + x(0) + ' ' + y0 + 'l12 -6v12zM' + x(n) + ' ' + y0 + 'l-12 -6v12z' }));
        s.appendChild(W.svg('rect', { class: 'dim-label-bg', x: x(n / 2) - 120, y: y0 - 15, width: 240, height: 28, rx: 5 }));
        s.appendChild(W.svg('text', { class: 'dim-label' + rev, x: x(n / 2), y: y0 + 5, 'text-anchor': 'middle', text: 'p · ' + W.t('{n} bytes', { n: n }) + (revoked ? ' · ' + W.t('revoked_word') : '') }));
        s.appendChild(W.svg('text', { class: 'callout', x: x(0), y: y0 - 22, text: 'base ' + W.hex(lo) }));
        s.appendChild(W.svg('text', { class: 'callout', x: x(n), y: y0 - 22, 'text-anchor': 'end', text: 'end ' + W.hex(hi) }));
      } else {
        s.appendChild(W.svg('text', { class: 'callout', x: x(0), y: cy - 46, text: W.t('hero_number', { a: W.hex(lo) }) }));
        s.appendChild(W.svg('text', { class: 'callout dim-none', x: x(0), y: cy - 26, text: W.t('hero_nobounds') }));
      }
      // the access
      var px = x(a.idx) + CW / 2, bad = !a.ok, red = bad && !ask;
      s.setAttribute('data-focus', (px / Wd).toFixed(4));
      s.appendChild(W.svg('path', { class: 'probe-line' + (red ? ' refused' : ''), d: 'M' + px + ' ' + (cy + 128) + 'V' + (cy + 62) }));
      s.appendChild(W.svg('path', { class: 'probe' + (red ? ' refused' : ''), d: 'M' + (px - 9) + ' ' + (cy + 70) + 'L' + px + ' ' + (cy + 56) + 'L' + (px + 9) + ' ' + (cy + 70) + 'Z' }));
      var nearLeft = px < 240;
      s.appendChild(W.svg('text', { class: 'probe-code', x: nearLeft ? px + 14 : px, y: cy + 124, 'text-anchor': nearLeft ? 'start' : 'middle', text: a.code }));
      if (bad && ask) {
        var qw = 58, qh = 58, qx = Math.min(Wd - qw - 30, px + 18), qy = cy - 10;
        var q = W.svg('g', { class: 'svg-stamp hero-ask', style: '--stamp-ink: var(--access)', transform: 'translate(' + qx + ' ' + qy + ')' });
        q.appendChild(W.svg('rect', { width: qw, height: qh, rx: 8, class: 'st-box', 'stroke-dasharray': '5 4' }));
        q.appendChild(W.svg('text', { x: qw / 2, y: 41, class: 'st-num', style: 'font-size:30px', text: W.t('hero_q') }));
        s.appendChild(q);
      } else if (bad) {
        s.appendChild(W.svg('rect', { x: x(a.idx) + 1, y: cy - 1, width: CW - 2, height: 54, rx: 7, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-width': 3 }));
        var sw = 96, sh = 58, sx = Math.min(Wd - sw - 30, px + 18), sy = cy - 10;
        var g = W.svg('g', { class: 'svg-stamp' + (W.reduced ? '' : ' anim'), transform: 'translate(' + sx + ' ' + sy + ') rotate(-6 ' + (sw / 2) + ' ' + (sh / 2) + ')' });
        g.appendChild(W.svg('rect', { width: sw, height: sh, rx: 8, class: 'st-box' }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 20, class: 'st-word', text: W.t('refused').toUpperCase() }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 47, class: 'st-num', style: 'font-size:26px', text: String(a.cause) }));
        s.appendChild(g);
      }
      return s;
    }
    var current = null;
    function show(a, user) {
      current = a;
      btns.forEach(function (b, i) { b.setAttribute('aria-pressed', acts[i] === a ? 'true' : 'false'); });
      figure.innerHTML = ''; figure.appendChild(draw(a)); W.focusScroll(figure);
      caption.innerHTML = '';
      if (hidden(a)) {
        var go = W.el('button', { type: 'button', class: 'btn', text: W.t('hero_show') });
        go.addEventListener('click', function () { revealed[a.id] = true; show(a, true); });
        caption.appendChild(W.el('span', { class: 'tag plain', text: W.t('hero_q') }));
        caption.appendChild(W.el('span', { class: 'sheet-say' }, [W.t('hero_ask') + ' ', go]));
        return;
      }
      caption.appendChild(W.el('span', { class: 'tag ' + (a.ok ? 'done' : 'caught solid'), text: a.ok ? W.t('allowed') : W.t('refused_cause', { cause: a.cause }) }));
      caption.appendChild(W.el('span', { class: 'sheet-say' }, [a.say + ' ', W.prov(a.prov), ' ', W.el('a', { href: W.replayHref(a.from), text: W.t('see_run', { p: a.from }) })]));
    }
    show(acts[0]);
  });
})();

/* ---- lab.js ---- */
/* lab.js: the bounds lab. Program 05's layout: buffer a, the gap the allocator left, buffer b. Drag the index and
   see what each machine does. The two endpoints that were run are marked recorded on every lane, and on x86-64 every
   index in the gap too (runs/2026-12-14/x86-variants, 05-gap.a16..a31); the rest is each machine's rule.
   With an argument naming a quiz (the page writes "widget lab q-asan-05"), the lab stays folded until that quiz is answered,
   because it shows the quiz's answer. */
(function () {
  'use strict';
  var W = window.W;

  W.register('lab', function (root, quizId) {
    var E = W.EDU, sc = E.scenarios['05-overflow-into-neighbour'];
    if (!sc) throw new Error('no 05 scenario');
    var a = sc.objects[0], b = sc.objects[2], dist = b.lo - a.lo, size = a.hi - a.lo, n = dist + 16;
    var f = W.shell(root, W.t('lab_title'), W.t('lab_foot'));
    /* glibc gives a 16-byte request 24 usable bytes (usable-size.clang), so a[16..23] are a's own spare bytes;
       from a[24] on, the 05-gap runs abort in a later free() (05-gap.a24..a31) */
    var SPARE = 8;
    var quiz = quizId ? document.querySelector('.quiz[data-quiz="' + quizId + '"]') : null;
    var reveal = quiz && quiz.querySelector('.reveal');
    if (reveal && reveal.hidden) {
      var inner = W.el('div', { hidden: true });
      while (f.body.firstChild) inner.appendChild(f.body.firstChild);
      var open = function () {
        if (!gate.parentNode) return;
        gate.parentNode.removeChild(gate); inner.hidden = false; render();
      };
      var gate = W.el('div', { class: 'lab-gate', style: 'padding:6px 0' }, [
        W.el('p', { style: 'margin:0 0 8px', text: W.t('lab_gate') }),
        W.el('button', { class: 'btn', type: 'button', text: W.t('lab_gate_btn'), on: { click: open } })]);
      f.body.appendChild(gate); f.body.appendChild(inner);
      new MutationObserver(function () { if (!reveal.hidden) open(); }).observe(reveal, { attributes: true, attributeFilter: ['hidden'] });
      f.body = inner;
    }
    var range = W.el('input', { type: 'range', min: 0, max: n - 1, value: dist, 'aria-label': W.t('lab_index') });
    var idxOut = W.el('output', { class: 'mono', style: 'font-weight:700;font-size:1.05rem;min-width:2.5ch;text-align:center' });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 8px' }, [W.el('span', { class: 'mono', text: 'a[' }), idxOut, W.el('span', { class: 'mono', text: '] = \'X\'' }), range]));
    var figure = W.el('div', { class: 'mem' });
    var lanes = W.el('div', { class: 'cap-cards' });
    var live = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });
    f.body.appendChild(figure); f.body.appendChild(lanes); f.body.appendChild(live);
    var rec = {};
    rec[size] = '01-heap-overflow'; rec[dist] = '05-overflow-into-neighbour';

    function draw(i) {
      var CW = 18, PAD = 70, top = 26, Wd = PAD * 2 + n * CW, H = 200;
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img', 'aria-label': W.t('lab_aria', { i: i }) });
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
          s.appendChild(W.svg('rect', { x: x(size) + 1, y: r[1], width: (dist - size) * CW - 2, height: 22, rx: 3, fill: 'var(--sw-soft)', stroke: 'var(--sw)', 'stroke-dasharray': '3 3' }));
          s.appendChild(W.svg('text', { class: 'addr', x: x(size) + (dist - size) * CW / 2, y: r[1] + 15, 'text-anchor': 'middle', style: 'fill:var(--sw)', text: W.t('redzone') }));
        }
        if (r[0] === 'cap') {
          s.appendChild(W.svg('path', { class: 'bracket', d: 'M' + (x(0) + 1) + ' ' + (r[1] + 25) + 'V' + (r[1] + 31) + 'H' + (x(size) - 1) + 'V' + (r[1] + 25) }));
          s.appendChild(W.svg('text', { class: 'cap-lbl', x: x(size) + 6, y: r[1] + 34, text: W.t('lab_cap_a') }));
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
      [[size, '01'], [dist, '05']].forEach(function (k) {
        s.appendChild(W.svg('circle', { cx: x(k[0]) + CW / 2, cy: H - 8, r: 3.5, fill: 'var(--ok)' }));
        s.appendChild(W.svg('text', { class: 'addr', x: x(k[0]) + CW / 2 + 7, y: H - 4, style: 'fill:var(--ok)', text: W.t('lab_run', { p: k[1] }) }));
      });
      return { svg: s, res: res };
    }
    function results(i) {
      var inA = i < size, inB = i >= dist;
      var gapTag = i < size + SPARE ? ['missed', W.t('l_gap_changed')] : ['limit', W.t('l_gap_header')];
      return [
        { ok: true, tag: inA ? ['done', W.t('l_written')] : inB ? ['missed', W.t(i - dist < 7 ? 'l_b_changed' : 'l_b_after')] : gapTag },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : inB ? { ok: true, tag: ['missed', W.t('l_asan_silent')] } : { ok: false, tag: ['caught', W.t('l_asan_report')] },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : { ok: false, tag: ['caught', W.t('l_cap_refused', { c: E.qemu.programs['05-overflow-into-neighbour'].faults[0].cause })] }
      ];
    }
    function render() {
      var i = +range.value;
      idxOut.textContent = String(i);
      var zone = i < size ? W.t('zone_a') : i >= dist ? W.t('zone_b') : W.t('zone_gap');
      range.setAttribute('aria-valuetext', 'a[' + i + ']: ' + zone);
      var d = draw(i);
      figure.innerHTML = ''; figure.appendChild(d.svg); W.focusScroll(figure);
      lanes.innerHTML = '';
      live.textContent = 'a[' + i + ']: ' + zone + '. ' + W.t('lane_cap') + ': ' + d.res[2].tag[1];
      ['x86', 'asan', 'cap'].forEach(function (k, j) {
        var t = d.res[j].tag, p = rec[i];
        /* provenance is per lane: the gap runs are x86-64 only */
        var gapRec = k === 'x86' && !p && i > size && i < dist;
        var note = p ? (i === size ? W.t('l_rec_by_16') : W.t('l_rec_by', { p: p }))
          : gapRec ? W.t(i < size + SPARE ? 'l_rec_gap_spare' : 'l_rec_gap_header', { i: i }) : W.t('l_rule_' + k);
        lanes.appendChild(W.el('div', { class: 'capcard', style: 'border-color:var(--line);background:var(--panel)' }, [
          W.el('div', { class: 'nm', style: 'color:var(--ink)' }, [W.t('lane_' + k) + ' ', W.prov(p || gapRec ? 'rec' : 'model')]),
          W.el('div', { style: 'margin:6px 0' }, W.el('span', { class: 'tag ' + t[0], style: 'white-space:normal', text: t[1] })),
          W.el('div', { style: 'color:var(--muted)', text: note })]));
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
    var machine = 'cap', step = 0;   /* open on the first event: the outcome is the last one */
    var bar = W.el('div', { class: 'controls', style: 'margin:0 0 10px' });
    var panel = W.el('div');
    bar.appendChild(W.seg([{ id: 'cap', label: W.t('m_qemu') }, { id: 'x86', label: W.t('m_x86') }, { id: 'asan', label: W.t('m_asan') }], machine, function (m) { machine = m; render(); }, W.t('machine'), panel));
    var range = W.el('input', { type: 'range', min: 0, max: EVENTS.length - 1, value: step, 'aria-label': W.t('tl_event') });
    bar.appendChild(range);
    f.body.appendChild(bar);
    var fig = W.el('div', { class: 'mem' });
    var note = W.el('div', { class: 'narr', 'aria-live': 'polite' });
    panel.appendChild(fig); panel.appendChild(note); f.body.appendChild(panel);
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
      var hid = W.nextId('hatch');
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [W.svg('rect', { width: 3, height: 7, fill: 'var(--hatch)' })])]));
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
            s.appendChild(W.svg('rect', { x: x0, y: y, width: freeX - x0, height: 22, rx: 6, fill: 'var(--panel-2)', stroke: 'var(--ink-2)' }));
            s.appendChild(W.svg('rect', { x: freeX, y: y, width: Math.max(0, x1 - freeX), height: 22, rx: 6, fill: 'url(#' + hid + ')', stroke: 'var(--revoked)', 'stroke-dasharray': '4 3' }));
          } else {
            s.appendChild(W.svg('rect', { x: x0, y: y, width: x1 - x0, height: 22, rx: 6, fill: 'var(--panel-2)', stroke: 'var(--ink-2)' }));
          }
        } else {
          var revoked = (ln[0] === 'a' || ln[0] === 'alias') && step >= 2 && machine === 'cap';
          var revX = X(2) - 14;
          if (revoked) {
            s.appendChild(W.svg('rect', { x: x0, y: y + 3, width: Math.max(0, revX - x0), height: 16, rx: 5, fill: 'var(--cap-soft)', stroke: 'var(--cap)', 'stroke-width': 2 }));
            s.appendChild(W.svg('rect', { x: revX, y: y + 3, width: Math.max(0, x1 - revX), height: 16, rx: 5, fill: 'url(#' + hid + ')', stroke: 'var(--revoked)', 'stroke-dasharray': '4 3' }));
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
      s.setAttribute('data-focus', ((X(step) + 20) / Wd).toFixed(4));
      fig.innerHTML = ''; fig.appendChild(s); W.focusScroll(fig);
      range.setAttribute('aria-valuetext', W.t('tl_valuetext', { n: step + 1, e: W.t(EVENTS[step] + '_s') }));
      note.innerHTML = '';
      note.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: step + 1, of: EVENTS.length }) }));
      note.appendChild(document.createTextNode(W.t(EVENTS[step] + '_' + machine) + ' '));
      if (step >= 3) note.appendChild(W.el('div', { style: 'margin-top:6px' }, [W.prov('rec'), ' ', same ? W.t('tl_same_long') : W.t('tl_diff_long')]));
      if (step === 4) {
        var oo = outcome(machine);
        note.appendChild(W.el('div', { class: 'verdict' }, [oo.stamp ? W.stamp(oo.stamp, true) : W.el('span', { class: 'tag ' + oo.cls, text: oo.text }), oo.stamp ? W.el('span', { text: W.causeName(oo.stamp) }) : null]));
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
        b.addEventListener('click', function () { current = m[1]; render(); var again = lineBox.querySelector('button.k-' + m[1]); if (again) again.focus(); });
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
        [['pc', q.pc], [W.t('code start'), q.code_lo], [W.t('offset = pc − code start'), q.offset], [W.t('+ link address'), E.link_address],
          [W.t('= address in llvm-objdump'), q.objdump], [W.t('function'), site ? site.symbol : W.t('dec_nosite')]].forEach(function (r) {
          math.appendChild(W.el('div', { class: 'math-row' }, [W.el('span', { class: 'math-k', text: r[0] }), W.el('b', { class: 'math-v', text: r[1] })]));
        });
      }
      if (current === 'address' && it.diag && it.diag.bounds) {
        var lo = it.diag.bounds[0], hi = it.diag.bounds[1], a = hexn(q.address.replace(/^0x/, ''));
        var inside = a >= hexn(lo) && a < hexn(hi);
        math.textContent = W.t('dec_bounds', { lo: '0x' + lo, hi: '0x' + hi, a: q.address, v: inside ? W.t('inside') : W.t('outside') });
      }
      if (current === 'ra') math.textContent = W.t((E.sites[it.prog] || {}).symbol === 'main' ? 'dec_ra_main' : 'dec_ra_leaf');
      explain.appendChild(math);
      var fi = E.fault_insns && E.fault_insns[it.prog];
      if (fi && (current === 'pc' || current === 'code')) {
        var pre = W.el('pre', { class: 'log', style: 'margin:10px 0 0;font-size:12px' });
        fi.lines.forEach(function (l, k) {
          var hit = k > 0 && l.indexOf(q.objdump.replace(/^0x/, '') + ':') >= 0;
          pre.appendChild(W.el('span', { class: hit ? 'k-fault' : (k === 0 ? 'k-dim' : ''), text: l + '\n' }));
        });
        explain.appendChild(W.el('div', { class: 'cite', style: 'margin:8px 0 0' }, [W.t('dec_insn') + ' ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + fi.src, text: fi.src })]));
        explain.appendChild(pre);
      }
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
    if (!raw) { root.appendChild(W.el('p', { class: 'noscript-note', text: W.t('sp_pending') })); return; }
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
  function explain(m, ins, k) {
    var op = ins.split(' ')[0], key = 'ins_' + op + (m === 'asan' && k === 'check' && op === 'jne' ? '_asan' : '');
    var t = W.t(key);
    return t === key ? W.t('ins_other') : t;
  }
  W.register('strips', function (root) {
    var A = W.EDU.asm;
    var f = W.shell(root, W.t('st_title'), W.t('st_foot'));
    var box = W.el('div', { class: 'strips' });
    [['x86', 'm_x86'], ['asan', 'm_asan'], ['capstone', 'm_cap']].forEach(function (m) {
      var L = A[m[0]];
      var tiles = W.el('div', { class: 'tiles' }), bar = W.el('div', { class: 'insbar', role: 'img' });
      var nCheck = 0, nStore = 0, ops = {};
      L.insns.forEach(function (ins) {
        var k = kind(m[0], ins, L.start), tile = W.el('span', { class: 'tile ' + k, text: ins });
        if (k === 'check') nCheck++; if (k === 'mem') nStore++;
        W.tip(tile, function () { return '<b>' + ins.replace(/</g, '&lt;') + '</b><br>' + explain(m[0], ins, k); });
        tiles.appendChild(tile);
        bar.appendChild(W.el('i', { class: k || 'loop' }));
        var op = ins.split(' ')[0] + (k === 'check' && /^j/.test(ins) ? W.t(' (check)') : '');
        ops[op] = explain(m[0], ins, k);
      });
      bar.setAttribute('aria-label', W.t('st_bar', { n: L.insns.length, s: nStore, c: nCheck }));
      var expl = W.el('dl', { class: 'opdefs' });
      Object.keys(ops).forEach(function (op) { expl.appendChild(W.el('dt', { text: op })); expl.appendChild(W.el('dd', { text: ops[op] })); });
      box.appendChild(W.el('div', { class: 'strip' }, [
        W.el('div', { class: 'name' }, [W.t(m[1]), W.el('small', { text: W.t('st_counts', { n: L.insns.length, s: L.stores.length, p: L.per_byte }) })]),
        bar,
        W.el('details', null, [W.el('summary', { text: W.t('st_show') }), tiles, expl]),
        W.el('div', { class: 'cite', style: 'margin:6px 0 0' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + L.src, text: L.src })])]));
    });
    f.body.appendChild(box);
    f.body.appendChild(W.el('div', { class: 'legend' }, [
      W.el('span', null, [W.el('i', { class: 'sw acc' }), W.t('st_store')]),
      W.el('span', null, [W.el('i', { class: 'sw chk' }), W.t('st_check')])]));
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
  function causesOf(s) {
    var causes = [], cre = new RegExp('\\b(?:' + 'sub' + 'let|capstone): fault cause=(\\d+)', 'g')   /* the kernel's prefix (spelled in parts: the build keeps it off the site), or capstone: as shown on these pages; the same pattern as grade.py */, c;
    while ((c = cre.exec(s.faults))) causes.push(parseInt(c[1], 10));
    return causes;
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
        var causes = causesOf(s), ok, ready, survived;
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
    /* programs the log ran that the table does not name: listed, never graded, never counted as a FAIL */
    var known = Object.create(null), extra = [], bre = /EDU_BEGIN:(\S+)/g, m;
    expected.forEach(function (row) { known[row.program] = true; });
    while ((m = bre.exec(log))) if (!known[m[1]] && extra.indexOf(m[1]) < 0) extra.push(m[1]);
    extra.forEach(function (p) {
      var s = segs[p];
      lines.push('NOT GRADED\t' + p + '\tno expectation in the table (' + (s ? 'rc=' + s.rc + ' faults=' + pyList(causesOf(s)) : 'no EDU_EXIT line') + ')');
    });
    lines.push((fails ? fails + ' FAIL' : 'ALL PASS') + ' (' + expected.length + ' programs' + (extra.length ? ', ' + extra.length + ' not graded' : '') + ')');
    return { lines: lines, status: fails ? 1 : 0 };
  }
  window.EduGrader = { grade: grade, unsplice: unsplice, segments: segments };

  /* samples: the recorded runs, and copies of one with a single line changed (none of which may PASS) */
  function changedLine(a, b) {
    var x = a.split('\n'), y = b.split('\n');
    for (var i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { n: i + 1, was: x[i] || '', now: y[i] || '' };
    return null;
  }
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
      out.forEach(function (s) { if (s.id !== 'qemu' && s.id !== 'board') s.change = changedLine(q, s.text); });
    }
    out.push({ id: 'paste', label: W.t('g_paste'), text: '' });
    return out;
  }
  /* the verdict's reason in words, read from grade()'s own lines */
  function reason(r) {
    var last = r.lines[r.lines.length - 1];
    if (r.status === 2) {
      var m = /^VOID: control=(\S+) done=(\S+)/.exec(last);
      if (!m) return last;
      var why = [];
      if (m[1] === 'missing') why.push(W.t('g_void_nocontrol'));
      else if (m[1] !== '7') why.push(W.t('g_void_control', { c: m[1] }));
      if (m[2] !== 'True') why.push(W.t('g_void_nodone'));
      return why.join(' ');
    }
    var failed = r.lines.filter(function (l) { return /^FAIL\t/.test(l); }).map(function (l) { return l.split('\t')[1]; });
    var skipped = r.lines.filter(function (l) { return /^NOT GRADED\t/.test(l); }).length;
    var s = r.status === 1 ? W.t('g_fail_why', { n: failed.length, p: failed.join(', ') }) : W.t('g_pass_why');
    return s + (skipped ? ' ' + W.t('g_notgraded_n', { n: skipped }) : '');
  }

  W.register('grader', function (root) {
    var f = W.shell(root, W.t('grader_title'), W.t('grader_foot'));
    var ss = samples();
    var sel = W.el('select', { id: 'grader-pick' });
    ss.forEach(function (s) { sel.appendChild(W.el('option', { value: s.id, text: s.label })); });
    var ta = W.el('textarea', { spellcheck: 'false', 'aria-label': W.t('grader_log'), 'aria-describedby': 'grader-help', placeholder: W.t('g_placeholder') });
    var run = W.el('button', { class: 'btn primary', type: 'button', text: W.t('grade_it') });
    var help = W.el('p', { id: 'grader-help', class: 'w-note', style: 'margin:0 0 8px;font-size:.85rem;color:var(--ink-2)' });
    var change = W.el('div', { class: 'g-change', style: 'margin:0 0 8px' });
    var res = W.el('div');
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'grader-pick', text: W.t('grader_pick') }), sel, run]));
    f.body.appendChild(help);
    f.body.appendChild(change);
    f.body.appendChild(ta);
    f.body.appendChild(res);
    function load() {
      var s = ss.filter(function (x) { return x.id === sel.value; })[0];
      ta.value = s.text; res.innerHTML = ''; change.innerHTML = '';
      help.textContent = s.id === 'paste' ? W.t('g_paste_help') : '';
      help.hidden = s.id !== 'paste';
      if (s.change) {
        var c = s.change;
        change.appendChild(W.el('p', { style: 'margin:0 0 4px;font-size:.85rem;color:var(--ink-2)', text: W.t('g_changed', { n: c.n }) }));
        change.appendChild(W.el('pre', { class: 'log', style: 'font-size:12px;margin:0' }, [
          W.el('span', { style: 'display:block;color:var(--refuse)', text: '− ' + c.was }),
          W.el('span', { style: 'display:block;color:var(--ok)', text: '+ ' + c.now })]));
        /* bring the changed line into the box's view */
        var lh = parseFloat(getComputedStyle(ta).lineHeight) || 18;
        ta.scrollTop = Math.max(0, (c.n - 3) * lh);
      } else ta.scrollTop = 0;
    }
    function go() {
      var r = grade(ta.value, W.EDU.expected);
      res.innerHTML = '';
      var head = r.status === 0 ? ['done', W.t('g_allpass')] : r.status === 1 ? ['caught', W.t('g_fail')] : ['missed', W.t('g_void')];
      res.appendChild(W.el('div', { class: 'verdict', role: 'status' }, [W.el('span', { class: 'tag ' + head[0], text: head[1] }),
        W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)', text: W.t('g_exit', { s: r.status }) })]));
      res.appendChild(W.el('p', { class: 'g-reason', style: 'margin:6px 0 10px', text: reason(r) }));
      var rows = r.lines.filter(function (l) { return l.split('\t').length === 3; });
      if (rows.length) {
        var tb = W.el('table');
        tb.appendChild(W.el('tr', null, [W.el('th', { text: W.t('g_verdict') }), W.el('th', { text: W.t('g_program') }), W.el('th', { text: W.t('g_why') })]));
        rows.forEach(function (l) {
          var p = l.split('\t');
          var surv = /expected to survive/.test(p[2]), skip = p[0] === 'NOT GRADED';
          var cls = skip ? 'plain' : p[0] === 'PASS' ? (surv ? 'missed' : 'done') : 'caught solid';
          var txt = skip ? W.t('g_notgraded') : p[0] + (surv && p[0] === 'PASS' ? ' · ' + W.t('g_surv') : '');
          tb.appendChild(W.el('tr', null, [W.el('td', null, W.el('span', { class: 'tag ' + cls, title: surv ? W.t('g_surv_title') : '', text: txt })),
            W.el('td', { class: 'mono', style: 'font-size:.82rem', text: p[1] }), W.el('td', { class: 'mono', style: 'font-size:.76rem;color:var(--ink-2)', text: p[2] })]));
        });
        res.appendChild(W.el('div', { class: 'table-scroll' }, tb));
      }
      res.appendChild(W.el('details', null, [W.el('summary', { text: W.t('g_raw') }), W.el('pre', { class: 'log', style: 'font-size:12px', text: r.lines.join('\n') })]));
    }
    sel.addEventListener('change', load); run.addEventListener('click', go);
    load();   /* nothing is graded until the reader presses Grade */
  });
})();

/* ---- quiz.js ---- */
/* quiz.js: predict, then reveal. The answer opens only after you commit to one option; "Try again" clears it. */
(function () {
  'use strict';
  var W = window.W;
  function init() {
    var answers = W.store.get('quiz', {});
    document.querySelectorAll('.quiz[data-quiz]').forEach(function (q) {
      var id = q.getAttribute('data-quiz'), opts = Array.prototype.slice.call(q.querySelectorAll('.opt'));
      var reveal = q.querySelector('.reveal'), word = q.querySelector('.verdict-word');
      var retry = W.el('button', { type: 'button', class: 'btn quiz-retry', text: W.t('q_retry') });
      reveal.appendChild(retry);
      q.classList.add('is-live');
      function show(idx, save) {
        var rightKey = '';
        opts.forEach(function (o, i) {
          o.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
          o.classList.toggle('right', o.getAttribute('data-right') === '1');
          o.classList.toggle('wrong', i === idx && o.getAttribute('data-right') !== '1');
          /* a wrong pick is named in words: on this site a cross means "stopped", not "wrong" */
          if (i === idx && o.getAttribute('data-right') !== '1') o.setAttribute('data-mark', W.t('q_your_pick')); else o.removeAttribute('data-mark');
          o.setAttribute('aria-disabled', 'true');
          if (o.getAttribute('data-right') === '1') rightKey = o.querySelector('.key').textContent;
        });
        word.textContent = (opts[idx].getAttribute('data-right') === '1' ? W.t('q_right') : W.t('q_wrong')) + ' ' + W.t('q_answer_is', { k: rightKey });
        reveal.hidden = false;
        reveal.setAttribute('tabindex', '-1');
        if (save) reveal.focus();
        if (save) { answers[id] = idx; W.store.set('quiz', answers); }
      }
      function reset() {
        opts.forEach(function (o) {
          o.setAttribute('aria-pressed', 'false');
          o.classList.remove('right', 'wrong');
          o.removeAttribute('data-mark');
          o.removeAttribute('aria-disabled');
        });
        word.textContent = '';
        reveal.hidden = true;
        delete answers[id]; W.store.set('quiz', answers);
        if (opts[0]) opts[0].focus();
      }
      opts.forEach(function (o, i) { o.addEventListener('click', function () { if (o.getAttribute('aria-disabled') !== 'true') show(i, true); }); });
      retry.addEventListener('click', reset);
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
  /* cells whose recorded outcome flips under another build or an ASan run-time option, each such configuration run on
     the same host (runs/2026-12-14/x86-variants): x86-64 04 and 07 (Ubuntu's gcc 13 with its default _FORTIFY_SOURCE
     aborts both; clang with -fstack-protector-strong or -D_FORTIFY_SOURCE=2 aborts 04), ASan 02 (quarantine_size_mb=0)
     and ASan 09 (detect_stack_use_after_return=0). They are shown, marked, and not scored. Key: program:column. */
  var DEPENDS = { '04-stack-overflow:0': 1, '07-intra-object:0': 1, '02-use-after-free:1': 1, '07-intra-object:1': 1, '09-use-after-return:1': 1 };
  function depends(prog, j) { return !!DEPENDS[prog + ':' + j]; }
  function depMark() { return W.el('sup', { class: 'dep', title: W.t('dep_title'), style: 'margin-left:3px;font-weight:700;color:var(--warn)', text: '\u2020' }); }

  /* the detection matrix. Memory errors are counted; legal C (program 08) is shown apart and not counted. With
     opts.predictions it also shows the reader's own predictions next to the records and scores them. */
  function matrixTable(rows, opts) {
    var errs = rows.filter(function (r) { return r.kind === 'memory-error'; });
    var tb = W.el('table', { class: 'matrix' });
    var head = W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })]);
    COLS.forEach(function (c, j) {
      var played = errs.filter(function (r) { return r.cells[j]; });
      var caught = played.filter(function (r) { return r.cells[j].kind === 'caught'; }).length;
      head.appendChild(W.el('th', { scope: 'col', class: j >= 2 ? 'cap-col' : '' }, [
        W.el('span', { class: 'big', text: played.length ? caught + '/' + played.length : '\u2013' }),
        W.el('span', { class: 'colname', text: W.t(c) }),
        W.el('span', { class: 'sub', text: played.length ? W.t('stopped_word') : (j === 3 && !W.EDU.board ? W.t('pending') : W.t('not_run')) })]));
    });
    tb.appendChild(head);
    var groupShown = false;
    rows.forEach(function (r) {
      if (r.kind !== 'memory-error' && !groupShown) {
        groupShown = true;
        tb.appendChild(W.el('tr', { class: 'group' }, W.el('td', { colspan: 5, text: W.t('legal_group') })));
      }
      var tr = W.el('tr');
      tr.appendChild(W.el('td', { class: 'prog' }, [W.el('a', { href: W.replayHref(r.prog), text: r.prog }), W.el('span', { class: 'sub', text: r.title })]));
      r.cells.forEach(function (c, j) {
        var td = W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': W.t(COLS[j]) });
        if (!c) td.appendChild(W.el('span', { class: 'tag plain', text: j === 3 && !W.EDU.board ? W.t('pending') : W.t('not_run') }));
        else {
          var tag = W.el('span', { class: 'tag ' + c.cls + (c.kind === 'caught' ? ' solid' : ''), title: c.text, html: (ICON[c.kind] || '') + '<span></span>' });
          tag.lastChild.textContent = shortText(c);
          td.appendChild(tag);
          if (r.kind === 'memory-error' && depends(r.prog, j)) td.appendChild(depMark());
        }
        if (opts && opts.predictions && r.kind === 'memory-error' && c && (c.kind === 'caught' || c.kind === 'missed')) {
          var guess = opts.predictions[r.prog + ':' + j];
          if (guess && depends(r.prog, j)) {
            td.appendChild(W.el('span', { class: 'guess', title: W.t('dep_title'), text: W.t('you_' + guess) + ' \u00b7 ' + W.t('dep_word') }));
          } else if (guess) {
            var hit = guess === c.kind;
            td.appendChild(W.el('span', { class: 'guess ' + (hit ? 'hit' : 'miss'), title: W.t('your_guess'), text: (hit ? '\u2713 ' : '\u2715 ') + W.t('you_' + guess) }));
          }
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    return tb;
  }
  W.matrixTable = matrixTable;

  W.register('matrix', function (root) {
    var rows = W.EDU.matrix;
    var preds = W.store.get('predictions', null);
    var f = W.shell(root, W.t('matrix_title'), W.t('matrix_foot'));
    var mine = preds && Object.keys(preds).length ? preds : null;
    if (mine) {
      var hits = 0, tot = 0;
      rows.forEach(function (r) {
        if (r.kind !== 'memory-error') return;
        r.cells.forEach(function (c, j) {
          var g = mine[r.prog + ':' + j];
          if (g && c && (c.kind === 'caught' || c.kind === 'missed') && !depends(r.prog, j)) { tot++; if (g === c.kind) hits++; }
        });
      });
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_line', { h: hits, t: tot }) }));
    } else {
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_none') }));
    }
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, matrixTable(rows, { predictions: mine })));
    f.body.appendChild(W.el('div', { class: 'legend', style: 'margin:12px 0 0' }, [
      W.el('span', { html: '<span class="tag caught solid">' + ICON.caught + W.t('lg_stopped') + '</span>' }),
      W.el('span', { html: '<span class="tag missed">' + ICON.missed + W.t('lg_missed') + '</span>' }),
      W.el('span', { html: '<span class="tag legal">' + W.t('lg_legal') + '</span>' })]));
  });

  /* the end of Chapter 1: predict the matrix before seeing it. Each cell cycles ? -> stopped -> not stopped. A cell in
     DEPENDS can be predicted for the stated build, but is marked and not scored. */
  W.register('predict', function (root) {
    var rows = W.EDU.matrix.filter(function (r) { return r.kind === 'memory-error'; });
    var preds = W.store.get('predictions', {}) || {};
    var f = W.shell(root, W.t('pred_title'), W.t('pred_foot'));
    var tb = W.el('table', { class: 'matrix predict' });
    tb.appendChild(W.el('tr', null, [W.el('th', { text: W.t('g_program') })].concat(COLS.slice(0, 3).map(function (c, j) { return W.el('th', { class: j >= 2 ? 'cap-col' : '', text: W.t(j === 2 ? 'm_cap' : c) }); }))));
    var count = W.el('span', { class: 'mono', style: 'font-size:.85rem;color:var(--muted)' });
    function label(v) { return v === 'caught' ? '\u2715 ' + W.t('you_caught') : v === 'missed' ? '\u2192 ' + W.t('you_missed') : '?'; }
    function upd() { count.textContent = W.t('pred_count', { n: Object.keys(preds).length, of: rows.length * 3 }); }
    rows.forEach(function (r) {
      var tr = W.el('tr', null, W.el('td', { class: 'prog' }, [W.el('span', { text: r.prog.slice(0, 2) + ' \u00b7 ' + r.title })]));
      [0, 1, 2].forEach(function (j) {
        var key = r.prog + ':' + j, b = W.el('button', { type: 'button', class: 'pcell ' + (preds[key] || 'none'), 'aria-label': r.title + ', ' + W.t(j === 2 ? 'm_cap' : COLS[j]) + ': ' + label(preds[key]), text: label(preds[key]) });
        b.addEventListener('click', function () {
          var v = preds[key] === undefined ? 'caught' : preds[key] === 'caught' ? 'missed' : undefined;
          if (v) preds[key] = v; else delete preds[key];
          W.store.set('predictions', preds);
          document.dispatchEvent(new CustomEvent('edu-predictions'));
          b.className = 'pcell ' + (v || 'none'); b.textContent = label(v);
          b.setAttribute('aria-label', r.title + ', ' + W.t(j === 2 ? 'm_cap' : COLS[j]) + ': ' + label(v));
          upd();
        });
        tr.appendChild(W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': W.t(j === 2 ? 'm_cap' : COLS[j]), style: depends(r.prog, j) ? 'white-space:nowrap' : null }, depends(r.prog, j) ? [b, depMark()] : b));
      });
      tb.appendChild(tr);
    });
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, tb));
    var reset = W.el('button', { class: 'btn', type: 'button', text: W.t('pred_reset') });
    reset.addEventListener('click', function () { preds = {}; W.store.set('predictions', preds); root.innerHTML = ''; W.mount(root); document.dispatchEvent(new CustomEvent('edu-predictions')); });
    f.body.appendChild(W.el('div', { class: 'controls' }, [count, reset, W.el('a', { class: 'btn primary', href: 'asan.html#matrix', text: W.t('pred_check') })]));
    upd();
  });

  /* dot-and-range chart: one row per loop and build, a bar from 0 to the median, whiskers for min..max */
  /* a number in the page's language: Russian writes the decimal comma */
  function dec(t) { return document.documentElement.lang === 'ru' ? t.replace('.', ',') : t; }
  function num(v, d) { return dec(v.toFixed(d)); }

  W.register('cost', function (root) {
    var C = W.EDU.cost, loops = Object.keys(C), ns = ' ' + W.t('unit_ns');
    var f = W.shell(root, W.t('cost_title'), W.t('cost_foot', { env: W.EDU.cost_env.replace(/\n/g, ' · ') }));
    f.body.appendChild(W.el('div', { class: 'big-ratios' }, loops.map(function (l) {
      return W.el('div', { class: 'ratio' }, [W.el('b', { text: '\u00d7' + num(C[l].asan.median / C[l].plain.median, 2) }), W.el('span', { text: W.t('ratio_of', { l: W.t('loop_' + l) }) })]);
    })));
    var rows = [];
    loops.forEach(function (l) { ['plain', 'asan'].forEach(function (b) { rows.push({ loop: l, build: b, v: C[l][b] }); }); });
    var max = Math.max.apply(null, rows.map(function (r) { return r.v.max; })) * 1.12;
    var Wd = 720, L = 150, R = 70, rowH = 34, gap = 18, top = 10;
    var H = top + rows.length * rowH + (loops.length - 1) * gap + 50;
    var s = W.svg('svg', { viewBox: '0 0 ' + Wd + ' ' + H, role: 'group', 'aria-label': W.t('cost_aria') });
    var x = function (v) { return L + (Wd - L - R) * v / max; };
    var ticks = 5, step = niceStep(max / ticks);
    for (var tv = 0; tv <= max; tv += step) {
      s.appendChild(W.svg('line', { class: 'gridl', x1: x(tv), x2: x(tv), y1: top - 4, y2: H - 40 }));
      s.appendChild(W.svg('text', { class: 'axis', x: x(tv), y: H - 26, 'text-anchor': 'middle' }, [W.svg('tspan', { style: 'font:400 11px JetBrains Mono, monospace;fill:var(--muted)', text: dec(String(+tv.toFixed(3))) })]));
    }
    var y = top;
    rows.forEach(function (r, i) {
      if (i > 0 && r.loop !== rows[i - 1].loop) y += gap;
      var cy = y + rowH / 2, col = r.build === 'asan' ? 'var(--series-2)' : 'var(--series-1)';
      s.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: cy + 4, 'text-anchor': 'end', text: ((W.EDU.i18n || {})['loop_short_' + r.loop] || W.t('loop_' + r.loop)) + ' · ' + W.t('build_' + r.build) }));   /* a language whose loop names are long gives short axis labels */
      var bar = W.svg('rect', { x: L, y: cy - 7, width: Math.max(1, x(r.v.median) - L - 2), height: 14, rx: 4, fill: col, opacity: 0.85 });
      s.appendChild(bar);
      s.appendChild(W.svg('line', { x1: x(r.v.min), x2: x(r.v.max), y1: cy, y2: cy, stroke: 'var(--ink)', 'stroke-width': 1.5 }));
      s.appendChild(W.svg('text', { class: 'val', x: x(r.v.max) + 8, y: cy + 4, text: num(r.v.median, 3) }));
      var hit = W.svg('rect', { x: L, y: y, width: Wd - L, height: rowH, fill: 'transparent', tabindex: 0, role: 'img',
        'aria-label': W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + ': ' + W.t('median') + ' ' + num(r.v.median, 4) + ns });
      W.tip(hit, function () {
        return '<b>' + W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + '</b><br>' + W.t('median') + ' ' + num(r.v.median, 4) + ns + '<br>'
          + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + '<br>' + r.v.n + ' ' + W.t('runs');
      });
      s.appendChild(hit);
      y += rowH;
    });
    s.appendChild(W.svg('text', { class: 'lbl', x: L + (Wd - L - R) / 2, y: H - 6, 'text-anchor': 'middle', style: 'font-size:11.5px', text: W.t('ns_axis') }));
    f.body.appendChild(W.el('div', { class: 'chart' }, s));
    var det = W.el('details', { style: 'margin-top:10px' }, [W.el('summary', { text: W.t('table_view') })]);
    var tb = W.el('table');
    tb.appendChild(W.el('tr', null, ['loop', 'build', 'median', 'min', 'max', 'runs'].map(function (h) { return W.el('th', { text: W.t('th_' + h) }); })));
    rows.forEach(function (r) {
      tb.appendChild(W.el('tr', null, [W.t('loop_' + r.loop), W.t('build_' + r.build), num(r.v.median, 4), num(r.v.min, 4), num(r.v.max, 4), String(r.v.n)].map(function (c) { return W.el('td', { text: c }); })));
    });
    det.appendChild(W.el('div', { class: 'table-scroll' }, tb));
    f.body.appendChild(det);
  });
  function shortText(c) {   /* from the cell's fields, never its words: the text is in the page's language */
    if (c.kind === 'legal') return c.cause !== undefined ? W.t('short_refused', { c: c.cause }) : W.t('short_legal');
    if (c.cause !== undefined) return W.t('short_cause', { c: c.cause });
    if (c.report) return c.report;
    if (c.libc) return W.t('short_libc');
    if (c.kind === 'missed') return W.t('short_missed');
    return c.text;
  }
  function niceStep(v) {
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }

  /* Comments hidden in a program listing (build.py src_block): a comment that would answer a question on the page is
     replaced by a labelled marker. It comes back when you click the marker, when you answer the quiz in the same
     section (kind "quiz"), or when you have predicted all three machines for that program in the grid (kind "grid"). */
  function revealGroup(g) {
    document.querySelectorAll('.hid-cmt[data-group="' + g + '"]').forEach(function (n) {
      n.parentNode.replaceChild(document.createTextNode(n.getAttribute('data-orig')), n);
    });
  }
  function sectionQuiz(pre) {
    for (var e = pre.nextElementSibling; e; e = e.nextElementSibling) {
      if (/^H[1-3]$/.test(e.tagName)) return null;
      if (e.matches('.quiz')) return e;
    }
    return null;
  }
  function initHidden() {
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('button.hid-cmt');
      if (b) revealGroup(b.getAttribute('data-group'));
    });
    document.querySelectorAll('button.hid-cmt[data-kind="quiz"]').forEach(function (b) {
      var q = sectionQuiz(b.closest('pre')), rv = q && q.querySelector('.reveal'), g = b.getAttribute('data-group');
      if (!rv) return;
      if (!rv.hidden) { revealGroup(g); return; }
      var mo = new MutationObserver(function () { if (!rv.hidden) { mo.disconnect(); revealGroup(g); } });
      mo.observe(rv, { attributes: true, attributeFilter: ['hidden'] });
    });
    function gridCheck() {
      var preds = W.store.get('predictions', {}) || {};
      document.querySelectorAll('button.hid-cmt[data-kind="grid"]').forEach(function (b) {
        var p = b.getAttribute('data-prog');
        if (preds[p + ':0'] && preds[p + ':1'] && preds[p + ':2']) revealGroup(b.getAttribute('data-group'));
      });
    }
    document.addEventListener('edu-predictions', gridCheck);
    gridCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHidden); else initHidden();
})();
