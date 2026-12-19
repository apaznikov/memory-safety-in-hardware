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
  /* Keys carry this tutorial's own prefix: on a host shared with other tutorials (one origin), a generic prefix would
     collide. Readers of the GitHub Pages site kept their progress under 'edu-'; it moves over once, there only. */
  var PFX = 'msih-';
  /* What this page wrote is also kept in memory, so the page works when storage is blocked (the localStorage getter
     throws) or refuses to write (setItem throws: private mode, a full quota): a prediction cycles and a covered section
     opens; only keeping it for the next visit is lost. */
  var mem = {};
  /* A stored value of another kind than the default (a string where an object of predictions belongs, written by
     another version or by hand) is treated as absent: the default comes back, never a value the caller cannot use. */
  function kind(x) { return x === null ? 'null' : Array.isArray(x) ? 'array' : typeof x; }
  var store = {
    get: function (k, d) {
      var v;
      if (Object.prototype.hasOwnProperty.call(mem, k)) v = JSON.parse(mem[k]);
      else {
        try { var raw = localStorage.getItem(PFX + k); if (raw === null) return d; v = JSON.parse(raw); } catch (e) { return d; }
      }
      return d === undefined || d === null || kind(v) === kind(d) ? v : d;
    },
    set: function (k, v) { var s = JSON.stringify(v); mem[k] = s; try { localStorage.setItem(PFX + k, s); } catch (e) { /* kept in memory */ } }
  };
  /* whether this browser keeps what the page stores for the next visit (a write and a read back that both succeed) */
  var storageOK = (function () {
    try { localStorage.setItem(PFX + 'probe', '1'); var ok = localStorage.getItem(PFX + 'probe') === '1'; localStorage.removeItem(PFX + 'probe'); return ok; }
    catch (e) { return false; }
  })();
  (function movePrefix() {
    try {
      if (!/github\.io$/.test(location.hostname) || localStorage.getItem(PFX + 'moved') !== null) return;
      ['schema', 'predictions', 'quiz', 'resume', 'theme', 'machine-program', 'seen'].forEach(function (k) {
        var v = localStorage.getItem('edu-' + k);
        if (v !== null && localStorage.getItem(PFX + k) === null) localStorage.setItem(PFX + k, v);
      });
      localStorage.setItem(PFX + 'moved', '1');
      /* the page's head set the theme from msih-theme before this ran: apply the one just moved */
      var th = localStorage.getItem(PFX + 'theme');
      if (th && !document.documentElement.getAttribute('data-theme')) document.documentElement.setAttribute('data-theme', th);
    } catch (e) { /* private mode */ }
  })();
  /* Readers of the earlier version have answers stored under the old program numbers (before run 3, 15 December 2026).
     Predictions move to the new names; quiz answers are dropped, because several quizzes were rewritten. */
  (function migrate() {
    if (store.get('schema', 0) >= 3) return;
    var OLD = { '04-stack-overflow': '02-stack-overflow', '06-off-by-one': '03-off-by-one', '05-overflow-into-neighbour': '04-overflow-into-neighbour',
      '02-use-after-free': '05-use-after-free', '03-double-free': '06-double-free', '09-use-after-return': '07-use-after-return',
      '07-intra-object': '08-intra-object', '08-forged-pointer': '09-forged-pointer' };
    var p = store.get('predictions', {}), q = {};
    if (Object.keys(p).length) Object.keys(p).forEach(function (k) { var i = k.lastIndexOf(':'), n = k.slice(0, i); q[(OLD[n] || n) + k.slice(i)] = p[k]; });
    if (Object.keys(p).length) store.set('predictions', q);
    try { localStorage.removeItem(PFX + 'quiz'); } catch (e) { /* private mode */ }
    store.set('schema', 3);
  })();
  /* 16 December 2026: the chapters were rearranged by kind of memory error, and the old pages became stubs that send each
     #anchor to its new place (EDU.moved). Progress kept per page moves once: the place a reader reached on an old page
     ("continue where you left off") goes to the page and section it moved to, the latest one where several old pages
     land on one new page, unless that page already has its own; a new page counts as read when every old page that
     contributes to it was read. The old entries are kept. */
  (function migrateStrands() {
    var M = EDU.moved, pages = EDU.pages;
    if (!M || !pages || store.get('schema', 0) >= 4) return;
    var info = {};
    pages.forEach(function (p) { info[p.file] = (p.sections || []).map(function (s) { return s[0]; }); });
    function to(old, id) {
      var m = M[old], t = (m && (m[id] !== undefined ? m[id] : m[''])) || '';
      var i = t.indexOf('#');
      return { file: i < 0 ? t : t.slice(0, i), id: i < 0 ? '' : t.slice(i + 1) };
    }
    var r = store.get('resume', null);
    if (r && r.pages && typeof r.pages === 'object') {
      var moved = {};
      Object.keys(r.pages).forEach(function (old) {
        var e = r.pages[old];
        if (!M[old] || !e || !e.id) return;
        var d = to(old, e.id), secs = info[d.file];
        if (!secs || r.pages[d.file]) return;   /* not a chapter page, or the new page has its own progress */
        var at = secs.indexOf(d.id);
        var ne = { id: at >= 0 ? d.id : secs[0], i: Math.max(0, at), n: secs.length, done: false, t: e.t || 0, from: old };
        if (!secs.length) return;
        if (!moved[d.file] || (ne.t > moved[d.file].t)) moved[d.file] = ne;
      });
      Object.keys(moved).forEach(function (f) { r.pages[f] = moved[f]; });
      store.set('resume', r);
    }
    var seen = store.get('seen', null);
    if (seen && typeof seen === 'object') {
      var from = {};
      Object.keys(M).forEach(function (old) {
        Object.keys(M[old]).forEach(function (id) {   /* a section that moved, not the page's default landing */
          if (id === '' || id === 'page-title') return;
          var d = to(old, id).file; (from[d] = from[d] || {})[old] = 1;
        });
      });
      Object.keys(from).forEach(function (f) {
        if (f === 'index.html' || seen[f]) return;
        var olds = Object.keys(from[f]);
        if (f === 'intro.html') olds.push('intro.html');   /* the old Chapter 0 kept its name */
        if (olds.every(function (o) { return seen[o]; })) seen[f] = true;
      });
      store.set('seen', seen);
    }
    store.set('schema', 4);
  })();
  /* 19 December 2026 (review round 5): four questions were replaced or given new options under their old ids. An answer
     stored for the old question would lock the new one as answered (and mark a letter that now means something else),
     so those answers are forgotten once; a marker key says it was done. */
  (function forgetReplacedQuizzes() {
    if (store.get('quiz-r5', false)) return;
    var a = store.get('quiz', {}), changed = false;
    ['q-uth-check', 'q-uth-stale', 'q-hw-cause', 'q-lim-07'].forEach(function (id) {
      if (Object.prototype.hasOwnProperty.call(a, id)) { delete a[id]; changed = true; }
    });
    if (changed) store.set('quiz', a);
    store.set('quiz-r5', true);
  })();
  /* Exercises were renumbered in reading order (16 December 2026): a reading place saved on an id the page no longer
     has follows the page's alias (EDU.aliases, build.py ALIASES) to its new id. Runs on every load; an id that is on
     the page is never an alias, so a place already moved stays. */
  (function followAliases() {
    var A = EDU.aliases, info = {};
    var r = store.get('resume', null);
    if (!A || !r || typeof r !== 'object' || !r.pages || typeof r.pages !== 'object') return;
    (EDU.pages || []).forEach(function (p) { info[p.file] = (p.sections || []).map(function (x) { return x[0]; }); });
    var changed = false;
    Object.keys(r.pages).forEach(function (f) {
      var e = r.pages[f], m = A[f];
      if (!e || typeof e !== 'object' || !m || !e.id || !Object.prototype.hasOwnProperty.call(m, e.id)) return;
      var to = m[e.id], k = to.indexOf('#'), tf = k < 0 ? to : to.slice(0, k), tid = k < 0 ? '' : to.slice(k + 1);
      var secs = info[tf];
      if (!secs || !secs.length) return;
      var at = Math.max(0, secs.indexOf(tid)), ne = { id: secs[at], i: at, n: secs.length, done: !!e.done, t: e.t || 0, from: f };
      if (tf === f) { r.pages[f] = ne; changed = true; }
      else if (!r.pages[tf]) { r.pages[tf] = ne; changed = true; }
    });
    if (changed) store.set('resume', r);
  })();
  /* 16 December 2026, round 4: a prediction opens nothing until its row is checked ("Check my prediction"), and
     Chapter 5 scores the row as it was then (key 'checked': program -> {"0","1","2": the choice or null, how: "check" or
     "shown"}). A reader of the earlier version, where predicting ASan and Capstone opened the row's covered parts, keeps
     them open and keeps the score: such a row counts as checked, and a program shown anyway counts as frozen as it
     stood. Runs once, when the key does not exist yet; 'predictions' keeps its format, so an earlier version still
     reads it. */
  (function migrateChecks() {
    try { if (localStorage.getItem(PFX + 'checked') !== null) return; } catch (e) { return; }
    var p = store.get('predictions', {}), shown = store.get('scene-shown', {}), c = {};
    function snap(P, how) {
      var o = { how: how };
      ['0', '1', '2'].forEach(function (j) { var v = p[P + ':' + j]; o[j] = v === 'caught' || v === 'missed' ? v : null; });
      return o;
    }
    Object.keys(p).forEach(function (k) {
      var P = k.slice(0, k.lastIndexOf(':'));
      if (!c[P] && p[P + ':1'] !== undefined && p[P + ':2'] !== undefined) c[P] = snap(P, 'check');
    });
    Object.keys(shown).forEach(function (P) { if (shown[P] && !c[P]) c[P] = snap(P, 'shown'); });
    store.set('checked', c);
  })();
  var reduced = window.matchMedia && window.matchMedia('(prefers-reduced-motion: reduce)').matches;
  /* the reader's last kind of input: a widget that would start moving by itself (a memory scene) does not after
     keyboard use, where its motion would run past a screen reader unannounced */
  var input = 'none';
  document.addEventListener('keydown', function (e) { if (!e.ctrlKey && !e.metaKey) input = 'key'; }, true);
  ['pointerdown', 'wheel', 'touchstart'].forEach(function (t) { document.addEventListener(t, function () { input = 'pointer'; }, { capture: true, passive: true }); });
  function inputMode() { return input; }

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
    var head = el('div', { class: 'w-head' }, [el('div', { class: 'w-title', id: nextId('wt') }, [el('span', { class: 'dot', 'aria-hidden': 'true' }), title])]);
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
    var pre = el('pre', { class: 'log', lang: 'en' });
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

  /* A box whose drawing is wider than the box. A strip at most FIT times too wide is scaled to fit (its text stays
     readable); a wider one pans at full size, with a hint, faded edges, its row labels pinned to the left edge (an SVG
     group .pin), and, while it pans, a name and a Tab stop, so a keyboard can scroll it. Idempotent: widgets redraw
     their SVG every step, and the page's MutationObserver calls it again. */
  /* On a desktop a strip up to FIT times too wide is scaled to fit, and its text is drawn larger by the same factor
     (--up), so it still renders at its set size; on a phone (narrower than DESK) a wider strip pans at full size */
  var FIT = 1.35, DESK = 760;
  function boxLabel(box) {
    if (box.hasAttribute('data-label')) return box.getAttribute('data-label');
    var fig = box.closest('figure'), w = box.closest('.w'), ct = box.previousElementSibling;
    if (fig && fig.querySelector('figcaption')) return fig.querySelector('figcaption').textContent.trim().split(/[.:]/)[0].slice(0, 90);
    if (w && w.querySelector('.w-title')) return w.querySelector('.w-title').textContent.trim();
    if (ct && ct.classList.contains('code-title')) return ct.firstChild.textContent.trim();
    var s = box.querySelector('svg[aria-label]');
    if (s) return s.getAttribute('aria-label').slice(0, 90);
    /* a listing or command with no title: its first line names it */
    if (box.tagName === 'PRE') return (box.textContent.trim().split('\n')[0] || '').slice(0, 60);
    var cap = box.querySelector('caption, th');
    return cap ? cap.textContent.trim().slice(0, 60) : '';
  }
  function pin(box) {
    var s = box.querySelector('svg');
    if (!s) return;
    var vb = s.viewBox && s.viewBox.baseVal, rw = s.getBoundingClientRect().width;
    var k = vb && vb.width && rw ? vb.width / rw : 1;
    s.querySelectorAll('g.pin').forEach(function (g) { g.setAttribute('transform', 'translate(' + (box.scrollLeft * k).toFixed(1) + ' 0)'); });
    var end = box.scrollWidth - box.clientWidth;
    box.classList.toggle('at-start', box.scrollLeft < 4);
    box.classList.toggle('at-end', box.scrollLeft > end - 4);
  }
  function fitBox(box) {
    if (!box || !box.isConnected) return;
    var s = box.querySelector(':scope > svg.mem-svg[width]');
    if (s) {
      var cs = getComputedStyle(box), inner = box.clientWidth - parseFloat(cs.paddingLeft) - parseFloat(cs.paddingRight);
      var w = parseFloat(s.getAttribute('width'));
      var fits = window.innerWidth >= DESK && inner > 0 && w > inner && w <= inner * FIT;
      s.classList.toggle('fits', fits);
      if (fits) s.style.setProperty('--up', (w / inner).toFixed(3)); else s.style.removeProperty('--up');
    }
    var wide = box.scrollWidth > box.clientWidth + 2, hinted = /(^|\s)(mem|fig|chart|table-scroll)(\s|$)/.test(box.className);
    box.classList.toggle('scrolls', wide);
    if (hinted) {
      var h = box.nextElementSibling;
      if (!h || !h.classList.contains('scroll-hint')) {
        h = el('p', { class: 'scroll-hint', 'aria-hidden': 'true', text: t(box.classList.contains('mem') ? 'scroll_hint' : 'scroll_hint_fig') });
        box.parentNode.insertBefore(h, box.nextSibling);
      }
      if (h.hidden === wide) h.hidden = !wide;
    }
    if (wide && !box.hasAttribute('tabindex')) {
      box.setAttribute('tabindex', '0'); box.setAttribute('data-fit-tab', '');
      if (!box.getAttribute('role')) box.setAttribute('role', 'region');
      var lb = boxLabel(box);
      if (lb && !box.hasAttribute('aria-label')) box.setAttribute('aria-label', t('scroll_region', { name: lb }));
    } else if (!wide && box.hasAttribute('data-fit-tab')) {
      box.removeAttribute('tabindex'); box.removeAttribute('data-fit-tab');
    }
    if (!box.hasAttribute('data-fit-scroll')) {
      box.setAttribute('data-fit-scroll', '');
      box.addEventListener('scroll', function () { pin(box); }, { passive: true });
    }
    pin(box);
  }
  /* every listing, log and command in the text: one that scrolls sideways is a named Tab stop (at 400 % zoom too) */
  var BOXES = '.mem, .fig, .chart, .table-scroll, main pre';
  function fitAll() { document.querySelectorAll(BOXES).forEach(fitBox); }
  /* keep the interesting part of a sideways-scrolling figure in view (phones) */
  function focusScroll(box) {
    fitBox(box);
    var s = box.querySelector('svg[data-focus]');
    if (!s || box.scrollWidth <= box.clientWidth + 2) return;
    /* centred in what the pinned label column leaves visible, and never so far that the start of the current
       annotation (data-focus-lo) slides under that column */
    var bg = s.querySelector('g.pin .pin-bg'), pw = bg ? bg.getBoundingClientRect().width : 0;
    var sw = box.scrollWidth, x = parseFloat(s.getAttribute('data-focus')) * sw;
    var left = x - pw - (box.clientWidth - pw) / 2;
    var lo = s.getAttribute('data-focus-lo');
    if (lo !== null) left = Math.min(left, parseFloat(lo) * sw - pw - 6);
    box.scrollLeft = Math.max(0, left);
    pin(box);
  }
  /* where a program's replay lives: this page if it has one, else its chapter (EDU.prog_page, from build.py's PROG_PAGE:
     each program's story, its replay included, is on one page). Program 10 has no replay; its Capstone section (#cap-10)
     shows the refused store. */
  var PROG_PAGE = EDU.prog_page || {};
  function progPage(n) {
    var p = PROG_PAGE[n] || '';
    return p === document.body.getAttribute('data-page') ? '' : p;
  }
  function replayHref(prog) {
    if (document.getElementById('replay-' + prog)) return '#replay-' + prog;
    var n = prog.slice(0, 2);
    if (n === '10') return progPage(n) + '#cap-10';
    return progPage(n) + '#replay-' + prog;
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

  window.W = { EDU: EDU, el: el, svg: svg, t: t, hex: hex, store: store, storageOK: storageOK, reduced: reduced, inputMode: inputMode, tip: tip, hideTip: hideTip,
    shell: shell, seg: seg, nextId: nextId, mount: mount, focusScroll: focusScroll, fitBox: fitBox, fitAll: fitAll, replayHref: replayHref, prov: prov, logPre: logPre, stamp: stamp, causeName: causeName, register: register };
  /* "program 03" in text a widget draws links to that program, as the build does for the page text */
  var PROG_RE = /(\b[Pp]rograms?|(?:^|[^\wа-яё])[Пп]рограмм[а-яё]*)((?:\s| )+(?:0[1-9]|10)(?:(?:,\s*|,?\s+and\s+|\s+or\s+|\s+и\s+|\s+или\s+)(?:0[1-9]|10))*)(?![\w-])/;   /* not the 04 of a name such as 04-overflow-into-neighbour */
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
    hits.forEach(function (node) {
      var s = node.nodeValue, m = PROG_RE.exec(s);
      if (!m) return;
      var frag = document.createDocumentFragment(), start = m.index + m[1].length;
      frag.appendChild(document.createTextNode(s.slice(0, start)));
      m[2].split(/(0[1-9]|10)/).forEach(function (part) {
        if (/^(0[1-9]|10)$/.test(part) && progTitle[part]) {
          frag.appendChild(el('a', { class: 'prog-ref', href: progPage(part) + '#p' + part, title: progTitle[part], 'aria-label': progTitle[part], text: part }));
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
    var run = function () { pending = false; document.querySelectorAll('.w.is-live, .tip').forEach(linkPrograms); fitAll(); };
    run();
    var rt = null;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(fitAll, 120); });
    document.addEventListener('toggle', function () { fitAll(); }, true);   /* a <details> opened: what it holds is measured now */
    /* table headers: a header row names columns */
    document.querySelectorAll('main table').forEach(function (tb) {
      var r = tb.querySelector('tr');
      if (r) r.querySelectorAll('th:not([scope])').forEach(function (th) { th.setAttribute('scope', 'col'); });
    });
    if (window.MutationObserver) new MutationObserver(function () { if (!pending) { pending = true; setTimeout(run, 0); } })
      .observe(document.querySelector('main') || document.body, { childList: true, subtree: true, characterData: true });
  }
  window.W.linkPrograms = linkPrograms;
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', function () { mountAll(); watchWidgets(); });
  else setTimeout(function () { mountAll(); watchWidgets(); }, 0);
})();
