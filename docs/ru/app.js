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
        try { localStorage.setItem('msih-theme', next); } catch (e) { /* ignore */ }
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
    /* a printed page shows what is folded on screen (records, assembly, answers); the folds close again afterwards */
    var opened = [];
    window.addEventListener('beforeprint', function () {
      document.querySelectorAll('main details:not([open])').forEach(function (d) {
        if (d.closest('.toc')) return;
        d.open = true; opened.push(d);
      });
    });
    window.addEventListener('afterprint', function () {
      opened.forEach(function (d) { d.open = false; }); opened = [];
      document.body.classList.remove('print-handout');
    });
    var tocLinks = Array.prototype.slice.call(document.querySelectorAll('.toc a'));
    if (tocLinks.length && 'IntersectionObserver' in window) {
      var targets = tocLinks.map(function (a) { return document.getElementById(a.getAttribute('href').slice(1)); });
      var shown = -1;
      var spy = function () {
        var cur = 0;
        targets.forEach(function (t, k) { if (t && t.getBoundingClientRect().top < 140) cur = k; });
        /* resume.js keeps the reader's place: tell it when the current section changes */
        if (cur !== shown && targets[cur]) {
          shown = cur;
          W.section = { id: targets[cur].id, index: cur, count: targets.length };
          document.dispatchEvent(new CustomEvent('edu-section', { detail: { id: targets[cur].id, index: cur, count: targets.length } }));
        }
        tocLinks.forEach(function (a, k) { a.classList.toggle('on', k === cur); if (k === cur) a.setAttribute('aria-current', 'true'); else a.removeAttribute('aria-current'); });
        var on = tocLinks[cur];
        /* while a chip has the keyboard focus, the strip stays where the focus put it */
        var strip0 = on && on.closest('.toc');
        if (strip0 && strip0.contains(document.activeElement)) return;
        if (on && on.parentNode && on.parentNode.parentNode) {
          var ol = on.parentNode.parentNode, r = on.getBoundingClientRect(), o = ol.getBoundingClientRect();
          if (r.left < o.left || r.right > o.right) ol.scrollLeft += r.left - o.left - 20;
        }
      };
      window.addEventListener('scroll', spy, { passive: true }); spy();
      /* a chip that takes the keyboard focus scrolls into view inside the strip (the strip's fade hid it at 200 % zoom) */
      document.querySelectorAll('.toc').forEach(function (strip) {
        strip.addEventListener('focusin', function (e) {
          if (e.target && e.target.matches && e.target.matches('a')) e.target.scrollIntoView({ block: 'nearest', inline: 'nearest' });
        });
      });
    }
    /* switching language keeps your place: the other language's page has the same section ids */
    document.querySelectorAll('.lang-slot a:not([aria-current])').forEach(function (a) {
      a.addEventListener('click', function () {
        var id = '';
        if (window.scrollY > 200) {
          document.querySelectorAll('main h2[id], main h3[id]').forEach(function (h) { if (h.getBoundingClientRect().top < 160) id = h.id; });
        }
        if (!id && location.hash) id = location.hash.slice(1);
        a.href = a.href.split('#')[0] + (id ? '#' + id : '');
      });
    });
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
        if (!seen[a.getAttribute('data-page')] || a.classList.contains('is-done')) return;
        a.classList.add('is-done');
        a.appendChild(W.el('span', { class: 'sr-only', text: W.t('read_mark') }));   /* the dot and the tick are visual only */
        if (!a.title) a.title = W.t('read_title');   /* the green dot, named on hover */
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

/* ---- resume.js ---- */
/* resume.js: continue where you left off. For each page, the reader's browser keeps the last section the reader reached
   (the "On this page" scroll-spy in theme.js reports it as an 'edu-section' event) under W.store('resume').
   - A page the reader left mid-way offers a small bar, "Continue at: <section>", that jumps there and moves the focus
     to the heading. Nothing scrolls by itself, and nothing is announced on load.
   - The start page's first button continues from the page read last.
   EN and RU share the store (one origin), so only section ids are kept; labels come from the page or from
   EDU.pages, in the page's own language. */
(function () {
  'use strict';
  var W = window.W;
  var END = 0.85;   /* the share of the page that counts as read to the end: theme.js marks a page as read at the same point */
  var scrolled = false;
  /* registered before theme.js's spy runs on any scroll, so the spy's report at load (the top section) is not taken
     for the reader's place */
  window.addEventListener('scroll', function () { scrolled = true; }, { passive: true });

  function load() {
    var r = W.store.get('resume', null);
    return r && typeof r === 'object' && r.pages && typeof r.pages === 'object' ? r : { pages: {} };
  }
  function save(r) { W.store.set('resume', r); }
  function pageInfo(file) {
    var all = (W.EDU && W.EDU.pages) || [];
    for (var i = 0; i < all.length; i++) if (all[i].file === file) return { at: i, p: all[i], all: all };
    return null;
  }
  function sectionLabel(info, id) {
    var s = info.p.sections || [];
    for (var i = 0; i < s.length; i++) if (s[i][0] === id) return s[i][1];
    return '';
  }
  function where(p, label) {
    return /^\d+$/.test(p.chapter) ? W.t('resume_chapter', { n: p.chapter, s: label }) : p.title + ' · ' + label;
  }

  /* the start page: "Continue: Chapter N · <section>" when there is saved progress, the original button otherwise */
  function startButton(r) {
    var btn = document.querySelector('main .actions .btn.primary');
    if (!btn) return;
    var last = null, file;
    /* only this site's pages: a page that moved (core.js's migrateStrands) keeps its old entry, which names no page now */
    Object.keys(r.pages).forEach(function (f) { var e = r.pages[f]; if (e && e.id && pageInfo(f) && (!last || (e.t || 0) > (last.t || 0))) { last = e; file = f; } });
    if (!last) return;
    var info = pageInfo(file);
    if (!info) return;
    var href, text;
    if (last.done) {   /* that page was read to the end: continue with the next chapter (or the lab) */
      var next = null;
      for (var k = info.at + 1; k < info.all.length; k++) if (info.all[k].chapter) { next = info.all[k]; break; }
      if (!next) return;
      href = next.file;
      text = /^\d+$/.test(next.chapter) ? W.t('resume_chapter', { n: next.chapter, s: next.title }) : next.title;
    } else {
      var label = sectionLabel(info, last.id);
      if (!label) return;   /* the section is gone from the page: keep the original button */
      href = info.p.file + '#' + last.id;
      text = where(info.p, label);
    }
    btn.setAttribute('href', href);
    btn.textContent = W.t('resume_start', { where: text }) + ' →';
    btn.classList.add('resume-start');
  }

  /* a page left mid-way: the bar */
  function offerBar(page, e, r) {
    if (!e || e.done || e.x || !(e.i > 0) || location.hash) return;
    var h = document.getElementById(e.id);
    var link = document.querySelector('.toc a[href="#' + (window.CSS && CSS.escape ? CSS.escape(e.id) : e.id) + '"]');
    if (!h || !/^H[23]$/.test(h.tagName) || !link) return;
    var label = link.textContent.trim();
    var go = W.el('button', { type: 'button', class: 'btn resume-go' }, [W.t('resume_at', { s: '' }), W.el('b', { text: label }), ' →']);
    var x = W.el('button', { type: 'button', class: 'resume-x', 'aria-label': W.t('resume_dismiss'), title: W.t('resume_dismiss') },
      W.el('span', { 'aria-hidden': 'true', text: '×' }));
    var bar = W.el('div', { class: 'resume-bar', role: 'region', 'aria-label': W.t('resume_label') }, [go, x]);
    var head = document.querySelector('main .chapter-head');
    if (head && head.parentNode) head.parentNode.insertBefore(bar, head.nextSibling);
    else return;
    go.addEventListener('click', function () {
      bar.remove();
      if (!h.hasAttribute('tabindex')) h.setAttribute('tabindex', '-1');
      h.scrollIntoView({ behavior: W.reduced ? 'auto' : 'smooth', block: 'start' });
      h.focus({ preventScroll: true });
    });
    x.addEventListener('click', function () {
      bar.remove();
      var cur = load();
      if (cur.pages[page] && cur.pages[page].id === e.id) { cur.pages[page].x = true; save(cur); }
      var h1 = document.querySelector('main h1');
      if (h1) h1.focus({ preventScroll: true });
    });
  }

  function init() {
    var page = document.body.getAttribute('data-page');
    var r = load();
    var saved = r.pages[page];   /* read before this visit records anything */
    if (page === 'index.html') { startButton(r); return; }
    if (!document.querySelector('.page > .toc')) return;
    offerBar(page, saved, r);
    var cur = null, done = false;
    function record() {
      if (!cur) return;
      var all = load();
      all.pages[page] = { id: cur.id, i: cur.index, n: cur.count, done: done, t: Date.now() };
      save(all);
    }
    document.addEventListener('edu-section', function (ev) {
      if (!scrolled || !ev.detail || !ev.detail.id) return;
      cur = ev.detail;
      record();
    });
    window.addEventListener('scroll', function () {
      /* a page opened already scrolled (a #link, a reload, the language switch): the spy reported its section before
         this listener existed, and reports again only on a change, so take it from W.section on the first scroll */
      if (!cur && W.section) { cur = W.section; record(); }
      if (done || !cur) return;
      if (window.scrollY + window.innerHeight > document.documentElement.scrollHeight * END) { done = true; record(); }
    }, { passive: true });
  }
  document.addEventListener('DOMContentLoaded', init);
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
         buf in 02) is drawn as the block's first cell-width, so the cross does not straddle the previous byte. */
      var px = xOf(lay, st.probe.addr) + CW / 2;
      var bad = !st.probe.ok, cls = bad ? ' refused' : '';
      s.setAttribute('data-focus', (px / lay.width).toFixed(4));
      s.appendChild(W.svg('line', { class: 'probe-line' + cls, x1: px, x2: px, y1: cy - PROBE + 2, y2: cy - 12 }));
      s.appendChild(W.svg('path', { class: 'probe' + cls, d: 'M' + (px - 7) + ' ' + (cy - 13) + 'L' + px + ' ' + (cy - 3) + 'L' + (px + 7) + ' ' + (cy - 13) + 'Z' }));
      if (bad) {
        s.appendChild(W.svg('rect', { x: px - CW / 2 + 1, y: cy - 1, width: CW - 2, height: CELLH + 2, rx: 5, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        s.appendChild(W.svg('path', { d: 'M' + (px - 7) + ' ' + (cy + CELLH / 2 - 7) + 'l14 14m0 -14l-14 14', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        var word = W.t('refused').toUpperCase(), sw = Math.max(74, word.length * 8.6 + 18), sh = 44;   /* «ОТКЛОНЕНО» touched both edges at 74 */
        var left = px + CW / 2 + sw + 8 > lay.width, sx = left ? px - CW / 2 - sw - 6 : px + CW / 2 + 6;
        var g = W.svg('g', { class: 'svg-stamp' + (opts && opts.anim && !W.reduced ? ' anim' : ''), transform: 'translate(' + sx + ' ' + (cy - 3) + ') rotate(-5 ' + (sw / 2) + ' ' + (sh / 2) + ')' });
        g.appendChild(W.svg('rect', { width: sw, height: sh, rx: 7, class: 'st-box' }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 16, class: 'st-word', text: word }));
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
    if (!parts.length) {   /* nothing to report yet: name the objects, so the label is never empty */
      sc.objects.forEach(function (o) { if (!o.other) parts.push(o.label + ', ' + W.t('{n} bytes', { n: o.hi - o.lo }) + ', ' + label(sc, o.lo)); });
    }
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
    var pre = W.el('pre', { class: 'src', lang: 'en', tabindex: '0', role: 'region', 'aria-label': 'programs/' + name + '.c' });
    var code = W.el('code');
    var hl = (W.EDU.sources_html || {})[name];   /* highlighted at build time, from the same source text */
    lines.forEach(function (l, i) {
      /* the same markup as the build's listings (build.py src_block): a long line wraps with a hanging indent of its own
         indent (--i) plus three columns, the indent itself never wraps, and -> is never split */
      var ind = l.length - l.replace(/^ +/, '').length;
      var s = W.el('span', { class: 'ln', 'data-ln': i + 1, style: '--i:' + ind });
      if (hl && hl.length === lines.length) {
        s.innerHTML = (hl[i] || ' ').replace(/^((?:<span[^>]*>)?)( +)/, '$1<span class="in">$2</span>').split('-&gt;').join('<span class="nw">-&gt;</span>');
      } else s.textContent = l || ' ';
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
    var memBox = W.el('div', { class: 'replay-mem' }, [mem]);
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', f.head.querySelector('.w-title').id);
    f.body.appendChild(memBox);
    grid.appendChild(pre); grid.appendChild(right);
    f.body.appendChild(grid);

    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var play = W.el('button', { class: 'btn primary', type: 'button' });
    function playLabel(on) {   /* the glyph is decoration; the word is the name */
      play.innerHTML = '';
      play.appendChild(W.el('span', { 'aria-hidden': 'true', text: on ? '❚❚' : '▶' }));
      play.appendChild(document.createTextNode(' ' + W.t(on ? 'pause' : 'play')));
    }
    playLabel(false);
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
      /* an ASan report, read for the reader in the page's language: its kind, and the access if it names one */
      if (m === 'asan') {
        var txt = o.lines.join('\n'), k = /AddressSanitizer: ([\w-]+)/.exec(txt), acc = /\b(READ|WRITE) of size (\d+)/.exec(txt);
        if (k) outBody.appendChild(W.el('p', { class: 'asan-gist' }, acc ? W.t('asan_gist', { k: k[1], a: W.t('sc_acc_' + acc[1].toLowerCase()), n: acc[2] }) : W.t('asan_gist_free', { k: k[1] })));
      }
      outBody.appendChild(W.el('div', { class: 'cite' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + o.src, text: o.src })]));
    }
    showOutcome(avail.length > 2 ? 'qemu' : avail[0][0]);

    function render(anim) {
      var st = steps[i];
      /* focusScroll fits the strip or, on a narrow screen, says that it pans (core.js fitBox) */
      mem.innerHTML = ''; mem.appendChild(M.draw(sc, st, { anim: anim })); W.focusScroll(mem);
      cards.innerHTML = ''; cards.appendChild(M.capCards(sc, st));
      narr.innerHTML = '';
      /* the current line is named in words too: the highlight alone is visual */
      var lines = (st.line || []).length ? ' · ' + W.t('line_n', { n: st.line.length > 1 ? st.line[0] + '–' + st.line[st.line.length - 1] : st.line[0] }) : '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: steps.length }) + lines }));
      narr.appendChild(document.createTextNode(st.text + ' '));
      if (st.probe) narr.appendChild(W.prov(st.probe.prov));
      verdict.innerHTML = '';
      if (st.probe && !st.probe.ok) verdict.appendChild(W.el('span', { text: W.causeName(st.probe.cause) }));
      else if (st.final_ok) verdict.appendChild(W.el('span', { class: 'tag limit', text: W.t('not_stopped') }));
      pre.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      (st.line || []).forEach(function (n, k) {
        var l = pre.querySelector('.ln[data-ln="' + n + '"]');
        if (!l) return;
        l.classList.add(st.probe && !st.probe.ok ? 'hl-bad' : 'hl');
        /* wrapped lines differ in height: centre the first highlighted line by its measured position */
        if (k === 0) pre.scrollTop = Math.max(0, l.getBoundingClientRect().top - pre.getBoundingClientRect().top + pre.scrollTop - (pre.clientHeight - l.offsetHeight) / 2);
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + steps.length;
      range.setAttribute('aria-valuetext', W.t('step_n', { n: i + 1, of: steps.length }));
      /* at either end the button stays focusable (aria-disabled): disabling it would drop keyboard focus to the page */
      prev.setAttribute('aria-disabled', i === 0 ? 'true' : 'false'); next.setAttribute('aria-disabled', i === steps.length - 1 ? 'true' : 'false');
    }
    function go(n, anim) { i = Math.max(0, Math.min(steps.length - 1, n)); render(anim); }
    function stop() { if (timer) { clearTimeout(timer); timer = null; playLabel(false); } }
    prev.addEventListener('click', function () { if (i === 0) return; stop(); go(i - 1); });
    next.addEventListener('click', function () { if (i === steps.length - 1) return; stop(); go(i + 1, true); });
    range.addEventListener('input', function () { stop(); go(+range.value, false); });
    /* how long a step stays: under reduced motion, long enough to read its narration (about 60 ms a character) */
    function dwell() { return W.reduced ? Math.max(2600, 60 * (steps[i].text || '').length) : 2200; }
    play.addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (i === steps.length - 1) go(0);
      playLabel(true);
      var tick = function () { if (i >= steps.length - 1) { stop(); return; } go(i + 1, true); timer = setTimeout(tick, dwell()); };
      timer = setTimeout(tick, dwell());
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
   accesses through it. Only the in-bounds access is shown with its outcome on load. The other three (past the end,
   after free, through a forged pointer) are questions the reader predicts for programs 01, 05 and 09 in Chapters 1, 3
   and 4, so this page never gives their recorded outcomes away (review round 7): each is drawn as the plain access
   with a "?" until the reader asks for the rule that decides it, and then the drawing shows that rule (the bounds, the
   ended lifetime, the missing tag) and the caption names it and sends the reader to the chapter that asks for the
   prediction and shows the run. No refusal stamp or cause is drawn for them here. */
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
      { id: 'out', code: "p[16] = 'A'", idx: n, ok: false, ask: true, rule: 'hero_rule_bounds', say: W.t('hero_out'), from: '01-heap-overflow' }
    ];
    if (cause('05-use-after-free')) acts.push({ id: 'free', code: "free(p); p[0] = 'A'", idx: 0, ok: false, revoked: true, ask: true, rule: 'hero_rule_life', say: W.t('hero_free'), from: '05-use-after-free' });
    if (cause('09-forged-pointer')) acts.push({ id: 'forge', code: "p = (char *)addr; p[0] = 'A'", idx: 0, ok: false, forged: true, ask: true, rule: 'hero_rule_tag', say: W.t('hero_forge'), from: '09-forged-pointer' });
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
      /* "(char *)" never breaks between its words */
      var b = W.el('button', { type: 'button', class: 'access-btn', 'aria-pressed': 'false' }, [W.el('code', { lang: 'en', text: a.code.replace('char *', 'char\u00a0*') })]);
      b.addEventListener('click', function () { show(a, true); });
      segBox.appendChild(b);
      return b;
    });

    function draw(a) {
      var total = n + N_OUT, Wd = PAD * 2 + total * CW, H = 262, cy = 116, x = function (k) { return PAD + k * CW; };
      var ask = hidden(a), revoked = a.revoked && !ask, forged = a.forged && !ask;
      var s = W.svg('svg', { class: 'mem-svg sheet-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
        'aria-label': W.t('hero_aria', { code: a.code, res: (ask ? W.t('hero_ask') : a.ok ? W.t('allowed') : W.t('hero_rule_aria', { rule: W.t(a.rule) })).replace(/[.]$/, '') }) });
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
      /* left column: the machine; right column: the allocation and the record it is drawn from */
      var tb = ['CAPSTONE', 'p = malloc(16)', W.t('hero_tb', { run: E.run.split('/').pop() })];
      var narrow = figure.clientWidth > 0 && figure.clientWidth < Wd;
      tbLine.hidden = !narrow;
      tbLine.textContent = tb.join(' \u00b7 ');
      if (!narrow) {
        var colA = tb[0].length * 8.1 + 22, colB = Math.max(tb[1].length * 8.1, tb[2].length * 7.4) + 22;
        var tbW = colA + colB, tbX = Wd - 34 - tbW, tbY = 20;
        s.appendChild(W.svg('rect', { class: 'sheet-tb', x: tbX, y: tbY, width: tbW, height: 38 }));
        s.appendChild(W.svg('line', { class: 'sheet-tb-line', x1: tbX + colA, x2: tbX + colA, y1: tbY, y2: tbY + 38 }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-t', x: tbX + 10, y: tbY + 24, text: tb[0] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-t', x: tbX + colA + 10, y: tbY + 16, text: tb[1] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-s', x: tbX + colA + 10, y: tbY + 31, text: tb[2] }));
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
      var px = x(a.idx) + CW / 2, bad = !a.ok, red = false;   /* a revealed question shows its rule, never a recorded refusal */
      s.setAttribute('data-focus', (px / Wd).toFixed(4));
      s.appendChild(W.svg('path', { class: 'probe-line' + (red ? ' refused' : ''), d: 'M' + px + ' ' + (cy + 108) + 'V' + (cy + 62) }));   /* stops above its label */
      s.appendChild(W.svg('path', { class: 'probe' + (red ? ' refused' : ''), d: 'M' + (px - 9) + ' ' + (cy + 70) + 'L' + px + ' ' + (cy + 56) + 'L' + (px + 9) + ' ' + (cy + 70) + 'Z' }));
      var nearLeft = px < 240;
      s.appendChild(W.svg('text', { class: 'probe-code', x: nearLeft ? px + 14 : px, y: cy + 124, 'text-anchor': nearLeft ? 'start' : 'middle', text: a.code }));
      if (bad && ask) {
        var qw = 58, qh = 58, qx = Math.min(Wd - qw - 30, px + 18), qy = cy - 10;
        var q = W.svg('g', { class: 'svg-stamp hero-ask', style: '--stamp-ink: var(--access)', transform: 'translate(' + qx + ' ' + qy + ')' });
        q.appendChild(W.svg('rect', { width: qw, height: qh, rx: 8, class: 'st-box', 'stroke-dasharray': '5 4' }));
        q.appendChild(W.svg('text', { x: qw / 2, y: 41, class: 'st-num', style: 'font-size:30px', text: W.t('hero_q') }));
        s.appendChild(q);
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
        /* the button removes itself: focus returns to the access it answers (the caption is live and says the outcome) */
        go.addEventListener('click', function () {
          revealed[a.id] = true;
          if (acts.every(function (x) { return !hidden(x); })) hint.textContent = W.t('hero_hint_done');
          show(a, true); btns[acts.indexOf(a)].focus();
        });
        caption.appendChild(W.el('span', { class: 'tag plain', 'aria-hidden': 'true', text: W.t('hero_q') }));   /* the "?" is not read */
        caption.appendChild(W.el('span', { class: 'sheet-say' }, [W.t('hero_ask') + ' ', go]));
        return;
      }
      if (a.ok) {
        caption.appendChild(W.el('span', { class: 'tag done', text: W.t('allowed') }));
        caption.appendChild(W.el('span', { class: 'sheet-say' }, [a.say + ' ', W.prov(a.prov), ' ', W.el('a', { href: W.replayHref(a.from), text: W.t('see_run', { p: a.from }) })]));
        return;
      }
      /* a question, opened: the rule that decides it, and the chapter that asks for the prediction and shows the run */
      var n2 = a.from.slice(0, 2), page = (W.EDU.prog_page || {})[n2] || '';
      caption.appendChild(W.el('span', { class: 'tag plain hero-rule', text: W.t(a.rule) }));
      caption.appendChild(W.el('span', { class: 'sheet-say' }, [a.say + ' ', W.el('a', { href: page + '#p' + n2, text: W.t('hero_goto', { p: n2 }) })]));
    }
    show(acts[0]);
  });
})();

/* ---- lab.js ---- */
/* lab.js: the bounds lab. Program 04's layout: buffer a, the gap the allocator left, buffer b. Drag the index and
   see what each machine does. The two endpoints that were run are marked recorded on every lane, and on x86-64 every
   index in the gap too (runs/2026-12-15/x86-variants, 04-gap.a16..a31); the rest is each machine's rule.
   With an argument naming a quiz (the page writes "widget lab q-asan-store"), the lab stays folded until that quiz is answered,
   because it shows the quiz's answer. */
(function () {
  'use strict';
  var W = window.W;

  W.register('lab', function (root, quizId) {
    var E = W.EDU, sc = E.scenarios['04-overflow-into-neighbour'];
    if (!sc) throw new Error('no 04 scenario');
    var a = sc.objects[0], b = sc.objects[2], dist = b.lo - a.lo, size = a.hi - a.lo, n = dist + 16;
    var f = W.shell(root, W.t('lab_title'), W.t('lab_foot'));
    /* glibc gives a 16-byte request 24 usable bytes (usable-size.clang), so a[16..23] are a's own spare bytes;
       from a[24] on, the 04-gap runs abort in a later free() (04-gap.a24..a31) */
    var SPARE = 8;
    var quiz = quizId ? document.querySelector('.quiz[data-quiz="' + quizId + '"]') : null;
    var reveal = quiz && quiz.querySelector('.reveal');
    if (reveal && reveal.hidden) {
      var inner = W.el('div', { hidden: true });
      while (f.body.firstChild) inner.appendChild(f.body.firstChild);
      var open = function (ev) {
        if (!gate.parentNode) return;
        var hadFocus = gate.contains(document.activeElement);
        gate.parentNode.removeChild(gate); inner.hidden = false; render();
        if (hadFocus || (ev && ev.type === 'click')) range.focus();   /* the button is gone: focus goes to the lab's slider, not the page */
      };
      var gate = W.el('div', { class: 'lab-gate', style: 'padding:6px 0' }, [
        W.el('p', { style: 'margin:0 0 8px', text: W.t('lab_gate') }),
        W.el('button', { class: 'btn', type: 'button', text: W.t('lab_gate_btn'), on: { click: open } })]);
      f.body.appendChild(gate); f.body.appendChild(inner);
      new MutationObserver(function () { if (!reveal.hidden) open(); }).observe(reveal, { attributes: true, attributeFilter: ['hidden'] });
      f.body = inner;
    }
    var range = W.el('input', { type: 'range', min: 0, max: n - 1, value: dist, 'aria-label': W.t('lab_index') });
    var idxOut = W.el('output', { class: 'mono', 'aria-live': 'off', style: 'font-weight:700;font-size:1.05rem;min-width:2.5ch;text-align:center' });
    /* one index at a time: on a phone the slider has about 4px per index */
    var stepBtn = function (d, key) {
      return W.el('button', { class: 'btn lab-step', type: 'button', 'aria-label': W.t(key), text: d < 0 ? '−' : '+', on: { click: function () {
        range.value = Math.max(0, Math.min(n - 1, +range.value + d)); render();
      } } });
    };
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 8px' }, [W.el('span', { class: 'mono', text: 'a[' }), idxOut, W.el('span', { class: 'mono', text: '] = \'X\'' }),
      W.el('div', { class: 'lab-slider' }, [stepBtn(-1, 'idx_prev'), range, stepBtn(1, 'idx_next')])]));
    var figure = W.el('div', { class: 'mem', 'data-label': W.t('lab_title') });
    var lanes = W.el('div', { class: 'cap-cards' });
    var live = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });
    f.body.appendChild(figure); f.body.appendChild(lanes); f.body.appendChild(live);
    var rec = {};
    rec[size] = '01-heap-overflow'; rec[dist] = '04-overflow-into-neighbour';

    function draw(i) {
      var CW = 18, PAD = 70, top = 26, Wd = PAD * 2 + n * CW, H = 200;
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img', 'aria-label': W.t('lab_aria', { i: i }) });
      var x = function (k) { return PAD + k * CW; };
      var rows = [['x86', top + 18], ['asan', top + 54], ['cap', top + 90]];
      /* the row labels are drawn last, in a group core.js keeps at the left edge while the strip pans */
      var pinned = W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: top + 14, width: PAD - 4, height: 106 })]);
      rows.forEach(function (r) {
        pinned.appendChild(W.svg('text', { class: 'lbl', x: PAD - 8, y: r[1] + 15, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('lane_' + r[0]) }));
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
      s.appendChild(pinned);
      [[size, '01'], [dist, '04']].forEach(function (k) {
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
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : { ok: false, tag: ['caught', W.t('l_cap_refused', { c: E.qemu.programs['04-overflow-into-neighbour'].faults[0].cause })] }
      ];
    }
    function render() {
      var i = +range.value;
      idxOut.textContent = String(i);
      var zone = i < size ? W.t('zone_a') : i >= dist ? W.t('zone_b') : W.t('zone_gap');
      range.setAttribute('aria-valuetext', 'a[' + i + ']: ' + zone + (rec[i] ? ', ' + W.t('lab_run_all') : ''));
      var d = draw(i);
      figure.innerHTML = ''; figure.appendChild(d.svg); W.focusScroll(figure);
      lanes.innerHTML = '';
      /* the announcement names all three machines and whether each outcome is recorded or the machine's rule (model) */
      var said = ['a[' + i + ']: ' + zone + '.'];
      ['x86', 'asan', 'cap'].forEach(function (k, j) {
        var t = d.res[j].tag, p = rec[i];
        /* provenance is per lane: the gap runs are x86-64 only */
        var gapRec = k === 'x86' && !p && i > size && i < dist;
        said.push(W.t('lane_' + k) + ': ' + t[1] + ' (' + W.t(p || gapRec ? 'recorded' : 'model') + ').');
        var note = p ? (i === size ? W.t('l_rec_by_16') : W.t('l_rec_by', { p: p }))
          : gapRec ? W.t(i < size + SPARE ? 'l_rec_gap_spare' : 'l_rec_gap_header', { i: i }) : W.t('l_rule_' + k);
        lanes.appendChild(W.el('div', { class: 'capcard', style: 'border-color:var(--line);background:var(--panel)' }, [
          W.el('div', { class: 'nm', style: 'color:var(--ink)' }, [W.t('lane_' + k) + ' ', W.prov(p || gapRec ? 'rec' : 'model')]),
          W.el('div', { style: 'margin:6px 0' }, W.el('span', { class: 'tag ' + t[0], style: 'white-space:normal', text: t[1] })),
          W.el('div', { style: 'color:var(--muted)', text: note })]));
      });
      live.textContent = said.join(' ');
    }
    range.addEventListener('input', render);
    render();
  });
})();

/* ---- timeline.js ---- */
/* timeline.js: program 05 as a timeline of lifetimes. Scrub through the five events and switch machines; the last
   event's result and the "same address?" line are copied from each machine's record. */
(function () {
  'use strict';
  var W = window.W;
  var EVENTS = ['ev_malloc_a', 'ev_alias', 'ev_free', 'ev_malloc_b', 'ev_write'];

  W.register('timeline', function (root) {
    var E = W.EDU, prog = '05-use-after-free';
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
      /* drawn at its own size: core.js scales it to fit when the box is a little narrower, and pans it on a phone (scaled
         to 360px its labels were 4px) with the lane names pinned at the left edge */
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img', 'aria-label': W.t('tl_aria') });
      var pinned = W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: top, width: L - 6, height: laneH * 5 + 4 })]);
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
        pinned.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: y + 15, 'text-anchor': 'end', text: ln[3] === 'obj' ? W.t(ln[0]) : ln[0] }));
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
      s.appendChild(pinned);
      s.setAttribute('data-focus', ((X(step) + 20) / Wd).toFixed(4));
      /* at event 4 the note "same address as alice's" appears left of bob's bar: keep its start in view (at event 5
         the view follows the outcome instead) */
      if (step === 3) s.setAttribute('data-focus-lo', ((X(3) - 22 - (same ? W.t('tl_same') : W.t('tl_diff')).length * 6.6) / Wd).toFixed(4));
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

  /* "widget decoder 01,02" offers only those programs: a chapter decodes only programs the reader has already
     predicted (build.py's predict-first gate) */
  W.register('decoder', function (root, only) {
    var E = W.EDU, items = [], allow = only ? only.split(',') : null;
    Object.keys(E.qemu.programs).forEach(function (p) {
      var q = E.qemu.programs[p];
      if (!q.faults.length || (allow && allow.indexOf(p.slice(0, 2)) < 0)) return;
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
    /* the panel is re-read on demand; only its first line (field = value) is announced when a field is picked */
    var explain = W.el('div', { class: 'explain' });
    var said = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });
    f.body.appendChild(lineBox); f.body.appendChild(explain); f.body.appendChild(said);
    var current = 'cause', comparing = false, lead = '';

    function parse(line) {
      var out = {}, re = /(\w+)=(\S+)/g, m;
      while ((m = re.exec(line))) out[m[1]] = m[2];
      return out;
    }
    function lineEl(it, which) {
      var f2 = it[which], kv = parse(f2.line), other = comparing && it[which === 'qemu' ? 'board' : 'qemu'];
      var okv = other ? parse(other.line) : null;
      var box = W.el('div', { class: 'fl', lang: 'en', role: 'group', 'aria-label': W.t('dec_line_of', { m: W.t(which === 'qemu' ? 'm_qemu' : 'm_board') }) });
      box.appendChild(W.el('div', { class: 'stepno', lang: document.documentElement.lang, style: 'font:700 .7rem/1.6 JetBrains Mono,monospace;color:var(--muted);text-transform:uppercase;letter-spacing:.08em', text: W.t(which === 'qemu' ? 'm_qemu' : 'm_board') }));
      var parts = f2.line.split(/(\w+=\S+)/);
      parts.forEach(function (p) {
        var m = /^(\w+)=(\S+)$/.exec(p);
        if (!m || FIELDS.indexOf(m[1]) < 0) { box.appendChild(document.createTextNode(p)); return; }
        var b = W.el('button', { type: 'button', class: 'k-' + m[1], 'aria-pressed': m[1] === current ? 'true' : 'false', text: p });
        if (okv && m[1] === 'pid') b.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: ' (' + W.t('dec_nocmp') + ')' }));
        if (okv && okv[m[1]] === m[2] && m[1] !== 'pid') {   /* marked by a line and an "=", and named in words */
          b.classList.add('same');
          b.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: ' (' + W.t('dec_same') + ')' }));
        }
        b.addEventListener('click', function () { current = m[1]; render(); var again = lineBox.querySelector('button.k-' + m[1]); if (again) again.focus(); });
        box.appendChild(b);
      });
      return box;
    }
    function hexn(s) { return parseInt(s, 16); }
    /* a field's definition; comm is shown with this program's own name, cut as the kernel cuts it */
    function fieldNote(it, k) {
      if (k === 'comm') { var full = it.prog + '.dom'; return W.t('fd_comm', { f: full, s: full.slice(0, 15) }); }
      return W.t('fd_' + k);
    }
    function render() {
      var it = items[+sel.value];
      lineBox.innerHTML = '';
      lineBox.appendChild(lineEl(it, 'qemu'));
      if (comparing && it.board) { lineBox.appendChild(W.el('div', { style: 'height:8px' })); lineBox.appendChild(lineEl(it, 'board')); }
      if (comparing && !it.board) lineBox.appendChild(W.el('p', { class: 'noscript-note', text: W.t('dec_no_board') }));
      var q = it.qemu, kv = parse(q.line);
      explain.innerHTML = '';
      explain.appendChild(W.el('b', { lang: 'en', text: current + ' = ' + (kv[current] || '') }));
      /* what is said: the field and what it works out to (the offset, the function, the instruction), after what
         changed (another program, the FPGA line); the field's definition only where nothing is computed */
      var site0 = E.sites[it.prog], fi0 = E.fault_insns && E.fault_insns[it.prog], insn = '';
      if (fi0) fi0.lines.forEach(function (l, k) { if (k > 0 && l.indexOf(q.objdump.replace(/^0x/, '') + ':') >= 0) insn = l.replace(/^\s*[0-9a-f]+:\s*/, '').replace(/\s+/g, ' '); });
      var computed = current === 'cause' ? W.causeName(q.cause)
        : current === 'pc' || current === 'code' ? W.t('dec_said_pc', { off: q.offset, a: q.objdump, f: site0 ? site0.symbol : W.t('dec_nosite'), i: insn })
        : current === 'address' && it.diag && it.diag.bounds ? W.t('dec_bounds', { lo: '0x' + it.diag.bounds[0], hi: '0x' + it.diag.bounds[1], a: q.address,
          v: hexn(q.address.replace(/^0x/, '')) >= hexn(it.diag.bounds[0]) && hexn(q.address.replace(/^0x/, '')) < hexn(it.diag.bounds[1]) ? W.t('inside') : W.t('outside') })
        : fieldNote(it, current);
      said.textContent = (lead ? lead + ' ' : '') + current + ' = ' + (kv[current] || '') + ': ' + computed;
      lead = '';
      explain.appendChild(W.el('p', { style: 'margin:.4em 0', text: fieldNote(it, current) }));
      var math = W.el('div', { class: 'math' });
      if (current === 'cause') math.textContent = W.causeName(q.cause);
      if (current === 'pc' || current === 'code') {
        var site = E.sites[it.prog];
        math.innerHTML = '';
        [['pc', q.pc], [W.t('code start'), q.code_lo], [W.t('offset = pc − code start'), q.offset], [W.t('+ link address'), E.link_address],
          [W.t('= address in the disassembly'), q.objdump], [W.t('function'), site ? site.symbol : W.t('dec_nosite')]].forEach(function (r) {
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
        var pre = W.el('pre', { class: 'log', lang: 'en', style: 'margin:10px 0 0;font-size:12px' });
        fi.lines.forEach(function (l, k) {
          var hit = k > 0 && l.indexOf(q.objdump.replace(/^0x/, '') + ':') >= 0;
          /* the refused instruction is a <mark>, so it can be found without its colour */
          pre.appendChild(W.el(hit ? 'mark' : 'span', { class: hit ? 'k-fault fl-hit' : (k === 0 ? 'k-dim' : ''), text: l + '\n' }));
        });
        /* a disassembly header names the nearest label, which may be a local one inside the function */
        var lbl = fi.lines[1] && /<(\.L[^>+]*)>:/.exec(fi.lines[1]);
        if (lbl && E.sites[it.prog]) explain.appendChild(W.el('p', { class: 'cite', style: 'margin:6px 0 0' , text: W.t('dec_label_note', { l: lbl[1], f: E.sites[it.prog].symbol }) }));
        explain.appendChild(W.el('div', { class: 'cite', style: 'margin:8px 0 0' }, [W.t('dec_insn') + ' ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + fi.src, text: fi.src })]));
        explain.appendChild(pre);
      }
    }
    sel.addEventListener('change', function () {
      var it = items[+sel.value];
      lead = W.t('dec_said_prog', { p: it.prog, c: it.qemu.cause, n: W.causeName(it.qemu.cause) });
      render();
    });
    cmp.addEventListener('click', function () {
      comparing = !comparing; cmp.setAttribute('aria-pressed', comparing ? 'true' : 'false'); cmp.classList.toggle('primary', comparing);
      var it = items[+sel.value];
      if (comparing && it.board) {
        var a = parse(it.qemu.line), b = parse(it.board.line), n = 0, same = 0, diff = [];
        FIELDS.forEach(function (k) { if (a[k] === undefined) return; n++; if (a[k] === b[k]) same++; else diff.push(k); });
        lead = W.t('dec_said_cmp', { s: same, n: n, d: diff.join(', ') || W.t('dec_none') });
      } else lead = comparing ? W.t('dec_no_board') : W.t('dec_said_nocmp');
      render();
    });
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
    var pre = W.el('pre', { class: 'log', lang: 'en' });
    var sel = W.el('select', { id: 'sp-pick' });
    list.forEach(function (p) { sel.appendChild(W.el('option', { value: p, text: p })); });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [
      W.el('label', { for: 'sp-pick', text: W.t('sp_pick') }), sel,
      W.seg([{ id: 'raw', label: W.t('sp_raw') }, { id: 'clean', label: W.t('sp_clean') }], mode, function (x) { mode = x; render(); }, W.t('sp_view'), pre)]));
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
        /* the highlight is visual: a screen reader hears where the spliced kernel text starts and ends */
        var sp = W.el('span', { class: midline ? 'k-fault' : 'k-dim', style: midline ? 'background:var(--refuse-soft);border-radius:3px' : '' });
        if (midline) sp.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('sp_sr_open') }));
        sp.appendChild(document.createTextNode(k[0]));
        if (midline) sp.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('sp_sr_close') }));
        pre.appendChild(sp);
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
  /* a number in the page's language: Russian writes the decimal comma (1,38) */
  function dec(v) { return document.documentElement.lang === 'ru' ? String(v).replace('.', ',') : String(v); }
  W.register('strips', function (root) {
    var A = W.EDU.asm;
    var f = W.shell(root, W.t('st_title'), W.t('st_foot'));
    var box = W.el('div', { class: 'strips' });
    [['x86', 'm_x86'], ['asan', 'm_asan'], ['capstone', 'm_cap']].forEach(function (m) {
      var L = A[m[0]];
      var tiles = W.el('div', { class: 'tiles', role: 'list', lang: 'en' }), bar = W.el('div', { class: 'insbar', role: 'img' });
      var nCheck = 0, nStore = 0, ops = {};
      L.insns.forEach(function (ins) {
        var k = kind(m[0], ins, L.start), tile = W.el('span', { class: 'tile ' + k, role: 'listitem' });
        /* check and store differ by colour on screen; a screen reader hears the kind first */
        if (k) tile.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t(k === 'check' ? 'sr_check' : 'sr_store') + ' ' }));
        tile.appendChild(document.createTextNode(ins));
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
        W.el('div', { class: 'name' }, [W.t(m[1]), W.el('small', { text: W.t('st_counts', { n: L.insns.length, s: L.stores.length, p: dec(L.per_byte) }) })]),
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
      out[name] = { name: name, body: body, rc: parseInt(rc[1], 10), faults: faults };
    });
    return out;
  }
  /* the toolchain runtime's own fault line, as in grade.py; a line whose image= names another file than <name>.dom is
     another program's fault: no cause of this one, and it FAILs the program it sits under */
  var LAUNCHER_SRC = 'capstone-exec: domain fault cause=(\\d+)((?:(?!EDU_FAULT:)[^\\n])*)';
  function faultsOf(s) {
    var causes = [], foreign = [], cre = new RegExp('\\b(?:' + 'sub' + 'let|capstone): fault cause=(\\d+)', 'g')   /* the kernel's prefix (spelled in parts: the build keeps it off the site), or capstone: as shown on these pages; the same pattern as grade.py */, c;
    while ((c = cre.exec(s.faults))) causes.push(parseInt(c[1], 10));
    function launcher(text) {
      var l = new RegExp(LAUNCHER_SRC, 'g'), m;
      while ((m = l.exec(text))) {
        var im = /\simage=(\S+)/.exec(m[2]), base = im ? im[1].split('/').pop() : null;
        if (base !== null && base !== s.name + '.dom') foreign.push(base);
        else causes.push(parseInt(m[1], 10));
      }
    }
    launcher(s.faults);
    s.body.split('\n').forEach(function (line) { if (line.indexOf('EDU_FAULT:') !== 0) launcher(line); });   /* EDU_FAULT lines are counted above */
    return { causes: causes, foreign: foreign };
  }
  function causesOf(s) { return faultsOf(s).causes; }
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
        var fo = faultsOf(s), causes = fo.causes, ok, ready, survived;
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
        if (fo.foreign.length) { ok = false; why += ' foreign-image=' + fo.foreign.join(','); }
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

  /* a failed row's rules in words, one sentence each, read from grade()'s own reason (which stays as grade.py prints it) */
  function failWhy(prog, why) {
    if (/^did not run/.test(why)) return [W.t('g_r_norun')];
    var kv = {}, m, re = /(\w+)=(\[[^\]]*\]|\S+)/g;
    while ((m = re.exec(why))) kv[m[1]] = m[2];
    var row = (W.EDU.expected || []).filter(function (x) { return x.program === prog; })[0] || {}, out = [];
    var wantRc = parseInt(row.expected_rc, 10), causes = (kv.causes || kv.faults || '[]').replace(/[\[\]\s]/g, '');
    if (/expected to survive/.test(why)) {
      if (kv.ready === 'False') out.push(W.t('g_r_noready'));
      if (kv.survived === 'False') out.push(W.t('g_r_nosurv'));
      if (kv.rc !== '0') out.push(W.t('g_r_rc', { rc: kv.rc, w: 0 }));
      if (causes) out.push(W.t('g_r_faults', { c: causes }));
    } else if (kv.want === undefined) {
      if (kv.rc !== '0') out.push(W.t('g_r_rc', { rc: kv.rc, w: 0 }));
      if (causes) out.push(W.t('g_r_faults', { c: causes }));
      if (!out.length) out.push(W.t('g_r_nook'));
    } else {
      if (kv.ready === 'False') out.push(W.t('g_r_noready'));
      if (kv.survived === 'True') out.push(W.t('g_r_surv'));
      if (String(wantRc) !== kv.rc) out.push(W.t('g_r_rc', { rc: kv.rc, w: wantRc }));
      if (causes !== kv.want) out.push(causes ? W.t('g_r_cause', { c: causes, w: kv.want }) : W.t('g_r_nocause', { w: kv.want }));
    }
    return out;
  }

  W.register('grader', function (root) {
    var f = W.shell(root, W.t('grader_title'), W.t('grader_foot'));
    var ss = samples();
    var sel = W.el('select', { id: 'grader-pick' });
    ss.forEach(function (s) { sel.appendChild(W.el('option', { value: s.id, text: s.label })); });
    var ta = W.el('textarea', { spellcheck: 'false', lang: 'en', 'aria-label': W.t('grader_log'), 'aria-describedby': 'grader-help', placeholder: W.t('g_placeholder') });
    var run = W.el('button', { class: 'btn primary', type: 'button', text: W.t('grade_it') });
    var help = W.el('p', { id: 'grader-help', class: 'w-note', style: 'margin:0 0 8px;font-size:.85rem;color:var(--ink-2)' });
    var change = W.el('div', { class: 'g-change', style: 'margin:0 0 8px' });
    var res = W.el('div');
    /* one status region from the start, filled on each Grade: some readers stay silent for a region inserted already filled */
    var status = W.el('div', { role: 'status' });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'grader-pick', text: W.t('grader_pick') }), sel, run]));
    f.body.appendChild(help);
    f.body.appendChild(change);
    f.body.appendChild(ta);
    f.body.appendChild(status);
    f.body.appendChild(res);
    function load() {
      var s = ss.filter(function (x) { return x.id === sel.value; })[0];
      ta.value = s.text; res.innerHTML = ''; status.innerHTML = ''; change.innerHTML = ''; change.hidden = true;
      help.textContent = s.id === 'paste' ? W.t('g_paste_help') : '';
      help.hidden = s.id !== 'paste';
      if (s.change) {
        var c = s.change;
        change.appendChild(W.el('p', { style: 'margin:0 0 4px;font-size:.85rem;color:var(--ink-2)', text: W.t('g_changed', { n: c.n }) }));
        change.appendChild(W.el('pre', { class: 'log', lang: 'en', style: 'font-size:12px;margin:0' }, [
          W.el('span', { style: 'display:block;color:var(--refuse)' }, [W.el('span', { 'aria-hidden': 'true', text: '− ' }), W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('g_removed') + ' ' }), c.was]),
          W.el('span', { style: 'display:block;color:var(--ok)' }, [W.el('span', { 'aria-hidden': 'true', text: '+ ' }), W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('g_added') + ' ' }), c.now])]));
      }
      /* the changed line is the exercise's question: it shows, and the box scrolls to it, only once Grade is pressed */
      ta.scrollTop = 0;
    }
    function go() {
      var s = ss.filter(function (x) { return x.id === sel.value; })[0];
      if (s && s.change && ta.value === s.text) {
        change.hidden = false;
        var lh = parseFloat(getComputedStyle(ta).lineHeight) || 18;
        ta.scrollTop = Math.max(0, (s.change.n - 3) * lh);
      }
      var r = grade(ta.value, W.EDU.expected);
      res.innerHTML = ''; status.innerHTML = '';
      var head = r.status === 0 ? ['done', W.t('g_allpass')] : r.status === 1 ? ['caught', W.t('g_fail')] : ['missed', W.t('g_void')];
      status.appendChild(W.el('div', { class: 'verdict' }, [W.el('span', { class: 'tag ' + head[0], text: head[1] }),
        W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)', text: W.t('g_exit', { s: r.status }) })]));
      status.appendChild(W.el('p', { class: 'g-reason', style: 'margin:6px 0 10px', text: reason(r) }));
      var rows = r.lines.filter(function (l) { return l.split('\t').length === 3; });
      /* the failing rows first (on a phone the table is a column of cards, and the failure was the tenth card) */
      var rank = function (l) { return /^FAIL\t/.test(l) ? 0 : /^NOT GRADED\t/.test(l) ? 1 : 2; };
      rows = rows.map(function (l, i) { return [l, i]; }).sort(function (a, b) { return rank(a[0]) - rank(b[0]) || a[1] - b[1]; }).map(function (x) { return x[0]; });
      if (rows.length) {
        /* the verdict column holds a short tag (PASS, FAIL); its explanation opens the Why cell, so on a phone the
           table is a column of cards, each with its program and reason in view */
        var tb = W.el('table', { class: 'g-table' });
        tb.appendChild(W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_verdict') }), W.el('th', { scope: 'col', text: W.t('g_program') }), W.el('th', { scope: 'col', text: W.t('g_why') })]));
        rows.forEach(function (l) {
          var p = l.split('\t');
          var surv = /expected to survive/.test(p[2]), skip = p[0] === 'NOT GRADED';
          var cls = skip ? 'plain' : p[0] === 'PASS' ? (surv ? 'missed' : 'done') : 'caught solid';
          var txt = skip ? W.t('g_notgraded') : p[0];
          var said = p[0] === 'FAIL' ? failWhy(p[1], p[2]) : [];
          var why = W.el('td', { lang: 'en', style: 'font:400 .76rem/1.5 JetBrains Mono,monospace;color:var(--ink-2);overflow-wrap:anywhere' }, [
            W.el('span', { class: 'g-lbl', lang: document.documentElement.lang, text: W.t('g_why') + ': ' }),
            surv && p[0] === 'PASS' ? W.el('span', { class: 'g-why-head', lang: document.documentElement.lang, title: W.t('g_surv_title'), text: W.t('g_surv') }) : null,
            said.length ? W.el('span', { class: 'g-why-head', lang: document.documentElement.lang, text: said.join(' ') }) : null, p[2]]);
          tb.appendChild(W.el('tr', null, [W.el('td', null, W.el('span', { class: 'tag ' + cls, title: surv ? W.t('g_surv_title') : '', text: txt })),
            W.el('td', { class: 'mono', lang: 'en', style: 'font-size:.82rem;overflow-wrap:anywhere', text: p[1] }), why]));
        });
        res.appendChild(W.el('div', { class: 'table-scroll' }, tb));
      }
      res.appendChild(W.el('details', null, [W.el('summary', { text: W.t('g_raw') }), W.el('pre', { class: 'log', lang: 'en', style: 'font-size:12px', text: r.lines.join('\n') })]));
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
      /* the options are named by their question, not by a generic "Your prediction" */
      var qText = q.querySelector('.q'), group = q.querySelector('.opts');
      if (qText && group) {
        qText.id = qText.id || 'q-' + id;
        group.setAttribute('aria-labelledby', qText.id);
        group.removeAttribute('aria-label');
      }
      /* the answer is focused when it opens, which a screen reader reads: it is not also a live region (it was read
         twice), and "Try again" sits after it, not inside what is read */
      reveal.removeAttribute('aria-live');
      var retry = W.el('button', { type: 'button', class: 'btn quiz-retry', hidden: true, text: W.t('q_retry') });
      reveal.parentNode.insertBefore(retry, reveal.nextSibling);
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
        reveal.hidden = false; retry.hidden = false;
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
        reveal.hidden = true; retry.hidden = true;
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
     the same host (runs/2026-12-15/x86-variants): x86-64 02 and 08 (Ubuntu's gcc 13 with its default _FORTIFY_SOURCE
     aborts both; clang with -fstack-protector-strong or -D_FORTIFY_SOURCE=2 aborts 02), ASan 04 and 10
     (-fsanitize=address,pointer-subtract with detect_invalid_pointer_pairs=1 stops both at b - a, records
     *.asan-pointer-pairs), ASan 05 (quarantine_size_mb=0), ASan 07 (detect_stack_use_after_return=0) and ASan 08 (gcc's
     ASan build is fortified). They are shown, marked, and not scored. Key: program:column. */
  /* The grid states the build it asks about (clang's ASan with its default options), and that build's record decides
     every ASan cell, so the ASan cells are scored; the options that change 04, 05, 07, 08 and 10 stay in the table's
     note. Only the x86-64 cells of 02 and 08 keep the mark: that column is recall and not scored in any case. */
  var DEPENDS = { '02-stack-overflow:0': 1, '08-intra-object:0': 1 };
  function depends(prog, j) { return !!DEPENDS[prog + ':' + j]; }
  /* open questions (review round 7): cells that no rule taught before their row decides, so no answer is expected.
     Whether the compiler narrows a pointer is its own decision: Capstone 10 (a local array whose address never leaves
     main) and Capstone 08 (a pointer to a struct field); whether the allocator rounds a 10-byte request's bounds up is
     its own: Capstone 03 (01's 16 bytes cannot tell exact bounds from rounding to 16). The reader still chooses, so the row can be checked; the cell
     is labelled as an open question in its row and in Chapter 5, and it is scored nowhere: not in the row's "k of n",
     not in Chapter 5's score or its constant-guess baseline. Key: program:column. */
  var OPEN = { '03-off-by-one:2': 1, '08-intra-object:2': 1, '10-overflow-between-locals:2': 1 };
  function isOpen(prog, j) { return !!OPEN[prog + ':' + j]; }
  W.predOpen = isOpen;
  /* the columns Chapter 5 scores: ASan and Capstone. x86-64 is recall (each chapter shows that run first) */
  function SCORED(j) { return j === 1 || j === 2; }
  function depMark() {   /* the dagger is visual; its meaning is read out */
    return W.el('span', null, [W.el('sup', { class: 'dep', 'aria-hidden': 'true', title: W.t('dep_title'), style: 'margin-left:3px;font-weight:700;color:var(--warn)', text: '\u2020' }),
      W.el('span', { class: 'sr-only', text: ' (' + W.t('dep_sr') + ')' })]);
  }

  /* where each program's replay is: core.js finds it (EDU.prog_page). Program 10 has no replay; its Capstone section in
     Chapter 2 shows the store and the records. */
  function progHref(prog) { return W.replayHref(prog); }   /* one table of replay pages, in core.js */
  W.progHref = progHref;

  /* the detection matrix. Memory errors are counted and come first; legal C (program 09) is shown after them, apart,
     and not counted. With opts.predictions it also shows the reader's own predictions next to the records and scores
     them. */
  /* what a prediction is scored against: a memory error's caught or missed; for legal C (09), stopped where the machine
     refused it and not stopped where it ran, as C allows */
  function scoreKind(r, c) {
    if (!c) return null;
    if (r.kind === 'memory-error') return c.kind === 'caught' || c.kind === 'missed' ? c.kind : null;
    if (c.kind === 'legal') return c.cause !== undefined ? 'caught' : 'missed';
    return null;
  }
  W.scoreKind = scoreKind;
  function matrixTable(rows, opts) {
    rows = rows.filter(function (r) { return r.kind === 'memory-error'; })
      .concat(rows.filter(function (r) { return r.kind !== 'memory-error'; }));
    var errs = rows.filter(function (r) { return r.kind === 'memory-error'; });
    /* opts.covered(prog): that row's recorded cells stay covered (Chapter 5, before the row is checked or shown). While
       any row is covered the column totals are too, since the others would give it away */
    var covered = opts && opts.covered ? opts.covered : function () { return false; };
    var anyCovered = rows.some(function (r) { return covered(r.prog); });
    var tb = W.el('table', { class: 'matrix' }, W.el('caption', { class: 'sr-only', text: W.t('matrix_title') }));
    var head = W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })]);
    COLS.forEach(function (c, j) {
      var played = errs.filter(function (r) { return r.cells[j]; });
      var caught = played.filter(function (r) { return r.cells[j].kind === 'caught'; }).length;
      head.appendChild(W.el('th', { scope: 'col', class: j >= 2 ? 'cap-col' : '' }, [
        anyCovered && played.length ? W.el('span', { class: 'big', title: W.t('matrix_total_covered'), 'aria-hidden': 'true', text: '?' })
          : W.el('span', { class: 'big', text: played.length ? caught + '/' + played.length : '\u2013' }),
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
      tr.appendChild(W.el('th', { class: 'prog', scope: 'row' }, [W.el('a', { href: W.replayHref(r.prog), text: r.prog }), W.el('span', { class: 'sub', text: r.title })]));
      if (covered(r.prog)) {
        tr.className = 'row-covered';
        tr.appendChild(W.el('td', { colspan: 4, class: 'row-cover' }, [W.el('span', { class: 'gate-say', text: W.t('pg_cover_more', { p: r.prog.slice(0, 2) }) })]));
        tb.appendChild(tr);
        return;
      }
      r.cells.forEach(function (c, j) {
        var td = W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': W.t(COLS[j]) });
        if (!c) td.appendChild(W.el('span', { class: 'tag plain', text: j === 3 && !W.EDU.board ? W.t('pending') : W.t('not_run') }));
        else {
          var tag = W.el('span', { class: 'tag ' + c.cls + (c.kind === 'caught' ? ' solid' : ''), title: c.text, html: (ICON[c.kind] || '') + '<span></span>' });
          tag.lastChild.textContent = shortText(c);
          td.appendChild(tag);
          if (r.kind === 'memory-error' && depends(r.prog, j)) td.appendChild(depMark());
        }
        var sk = SCORED(j) ? scoreKind(r, c) : null;
        if (opts && opts.predictions && j === 0 && opts.predictions[r.prog + ':0']) {
          /* x86-64: each chapter shows that run before the prediction, so the cell is recall, shown and not scored */
          td.appendChild(W.el('span', { class: 'guess', title: W.t('pred_recall') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }),
            W.t('you_' + opts.predictions[r.prog + ':0']) + ' \u00b7 ' + W.t('pred_recall')]));
        }
        if (opts && opts.predictions && sk) {
          var guess = opts.predictions[r.prog + ':' + j];
          if (guess && depends(r.prog, j)) {
            td.appendChild(W.el('span', { class: 'guess', title: W.t('dep_title') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }), W.t('you_' + guess) + ' \u00b7 ' + W.t('dep_word')]));
          } else if (guess && isOpen(r.prog, j)) {
            td.appendChild(W.el('span', { class: 'guess open-q', title: W.t('open_title') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }), W.t('you_' + guess) + ' \u00b7 ' + W.t('open_word')]));
          } else if (guess) {
            /* the prediction in words: a cross on this site means "stopped", so a wrong prediction is not marked with one */
            var hit = guess === sk;
            td.appendChild(W.el('span', { class: 'guess ' + (hit ? 'hit' : 'miss'), title: W.t('your_guess') }, [
              W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }),
              hit ? W.el('span', { 'aria-hidden': 'true', text: '\u2713 ' }) : null,
              W.t('you_' + guess),
              W.el('span', { class: hit ? 'sr-only' : '', text: hit ? ', ' + W.t('guess_right') : ' \u00b7 ' + W.t('guess_wrong') })]));
          }
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    return tb;
  }
  W.matrixTable = matrixTable;

  /* "widget matrix cover" (Chapter 5): a row's recorded cells show once that row is checked, here or in its chapter, or
     shown anyway; one "Show anyway" opens every row. data-open lists the rows on view, for predict_gate.py */
  W.register('matrix', function (root, arg) {
    var rows = W.EDU.matrix;
    var preds = scoredPredictions();
    var cover = arg === 'cover';
    /* open once checked or shown anyway, as gate.js opens a covered part */
    var covered = function (P) { return cover && !isChecked(P) && !W.store.get('scene-shown', {})[P]; };
    root.setAttribute('data-open', rows.filter(function (r) { return !covered(r.prog); }).map(function (r) { return r.prog; }).join(','));
    if (!root.hasAttribute('data-redraw')) {   /* a check (Chapter 5's grid, Clear) redraws the scores */
      root.setAttribute('data-redraw', '');
      document.addEventListener('edu-checked', function () { root.innerHTML = ''; W.mount(root); });
    }
    /* the note on the cells that other builds change names outcomes: it shows once every row is open */
    var f = W.shell(root, W.t('matrix_title'), rows.some(function (r) { return covered(r.prog); }) ? W.t('matrix_foot_covered') : W.t('matrix_foot'));
    /* only this matrix's cells count: a key left by an older version of the grid is ignored */
    var mine = null, hits = 0, tot = 0;
    if (preds) rows.forEach(function (r) {
      r.cells.forEach(function (c, j) {
        var g = preds[r.prog + ':' + j], sk = SCORED(j) ? scoreKind(r, c) : null;
        if (g && j < 3) mine = preds;
        if (g && sk && !depends(r.prog, j) && !isOpen(r.prog, j)) { tot++; if (g === sk) hits++; }
      });
    });
    /* the score of a constant guess, from the records: "stopped" in every scored cell, over the same cells as the
       reader's score, and over every scored cell before there is one */
    function constant(onlyMine) {
      var k = 0, n = 0;
      rows.forEach(function (r) {
        r.cells.forEach(function (c, j) {
          var sk = SCORED(j) ? scoreKind(r, c) : null;
          if (!sk || depends(r.prog, j) || isOpen(r.prog, j)) return;
          if (onlyMine && !(mine && preds[r.prog + ':' + j])) return;
          n++; if (sk === 'caught') k++;
        });
      });
      return { k: k, n: n };
    }
    /* the all-cells baseline would let a reader work out the rows still covered (the stopped cells minus those on view), so it
       shows only when no row is covered; otherwise the baseline is over the reader's own checked cells */
    if (mine && tot) {
      var b = constant(true);
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_line', { h: hits, t: tot }) + ' ' + W.t('score_base', { k: b.k, n: b.n }) }));
    } else {
      var b0 = constant(false), anyHid = rows.some(function (r) { return covered(r.prog); });
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_none') + (anyHid ? '' : ' ' + W.t('score_base_all', { k: b0.k, n: b0.n })) }));
    }
    var hid = rows.filter(function (r) { return covered(r.prog); });
    if (hid.length) {
      f.body.appendChild(W.el('div', { class: 'controls matrix-cover' }, [
        W.el('p', { class: 'gate-say', text: W.t('matrix_cover', { n: hid.length }) }),
        W.el('button', { type: 'button', class: 'btn gate-show', 'aria-label': W.t('xg5_show_aria', { p: rows.map(function (r) { return r.prog.slice(0, 2); }).join(', ') }), on: { click: function () {
          if (W.showPrograms) W.showPrograms(rows.map(function (r) { return r.prog; }));
          /* the rows are drawn again: keep the focus on the table that opened */
          var tw = root.querySelector('.table-scroll');
          if (tw) { tw.setAttribute('tabindex', '-1'); tw.focus(); }
        } } }, W.t('sc_show'))]));
    }
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, matrixTable(rows, { predictions: mine, covered: covered })));
    f.body.appendChild(W.el('div', { class: 'legend', style: 'margin:12px 0 0' }, [
      W.el('span', { html: '<span class="tag caught solid">' + ICON.caught + W.t('lg_stopped') + '</span>' }),
      W.el('span', { html: '<span class="tag missed">' + ICON.missed + W.t('lg_missed') + '</span>' }),
      W.el('span', { html: '<span class="tag legal">' + W.t('lg_legal') + '</span>' })]));
  });

  /* Predictions. 'predictions' holds the reader's choice per cell ("P:j": "caught" = stopped, "missed" = not stopped);
     'checked' holds, per program, the row as it stood when the reader pressed "Check my prediction" (how: "check") or
     asked to see the outcome first ("Show anyway", how: "shown"). Only a checked program opens its covered parts
     (gate.js, scene.js), and Chapter 5 scores only checked rows, as they were then: a choice made after the outcome was
     on the page does not count. core.js moves the earlier format over once. */
  var CHOICES = ['caught', 'missed'];
  var FIRST_ROW = '01-heap-overflow';
  function preds() { return W.store.get('predictions', {}); }
  function checks() { return W.store.get('checked', {}); }
  function isChecked(P) { var c = checks()[P]; return !!c && typeof c === 'object'; }
  function snapshot(P, how) {
    var p = preds(), o = { how: how };
    ['0', '1', '2'].forEach(function (j) { var v = p[P + ':' + j]; o[j] = CHOICES.indexOf(v) >= 0 ? v : null; });
    return o;
  }
  function freeze(P, how) {   /* the first freeze wins: a checked row stays as it was checked */
    var c = checks();
    if (c[P]) return false;
    c[P] = snapshot(P, how); W.store.set('checked', c);
    document.dispatchEvent(new CustomEvent('edu-checked', { detail: P }));
    return true;
  }
  /* what Chapter 5 scores: the checked rows' cells */
  function scoredPredictions() {
    var c = checks(), out = {}, any = false;
    Object.keys(c).forEach(function (P) {
      var o = c[P];
      if (!o || typeof o !== 'object') return;
      ['0', '1', '2'].forEach(function (j) { if (CHOICES.indexOf(o[j]) >= 0) { out[P + ':' + j] = o[j]; any = true; } });
    });
    return any ? out : null;
  }
  W.predChecked = isChecked;
  /* "Predict now": the first of ASan and Capstone still open in P's row, else its Check button */
  W.predFocus = function (P, j) {
    var row = document.querySelector('[data-widget=predict][data-arg="' + P + '"]') || document.querySelector('[data-widget=predict]:not([data-arg]), [data-widget=predict][data-arg=""]');
    if (!row) { var g = document.getElementById('predict'); if (g) g.scrollIntoView(); return; }
    var p = preds(), target = null;
    var want = j !== undefined ? [j] : [1, 2];
    want.forEach(function (k) { if (!target && (j !== undefined || p[P + ':' + k] === undefined)) target = row.querySelector('[role=radiogroup][data-key="' + P + ':' + k + '"] [role=radio][tabindex="0"]'); });
    if (!target) target = row.querySelector('button.pred-check');
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: W.reduced ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  };
  /* "Show anyway" anywhere (gate.js, scene.js) freezes the program's row as it stands */
  document.addEventListener('edu-shown', function (ev) { if (ev.detail) freeze(ev.detail, 'shown'); });

  /* Predict the matrix before seeing it. Each cell is a radio group of two explicit choices, stopped and not stopped,
     with nothing chosen at first; choosing opens nothing. "widget predict PROGRAM" is that program's row alone, in its
     own chapter, before its Capstone record: its "Check my prediction" (ready once ASan and Capstone are chosen) opens
     the program's covered parts and locks the row. Chapter 5's grid (no argument) collects every row, locked where
     already checked; its "Check my predictions" checks every row that is ready. Both keep the answers under the same
     keys. A cell in DEPENDS can be predicted for the stated build, but is marked and not scored. */
  W.register('predict', function (root, only) {
    var rows = W.EDU.matrix.filter(function (r) { return !only || r.prog === only; });
    if (only && rows.length !== 1) throw new Error('predict: no program ' + only);
    /* legal C (09) has no bug to stop: its row asks which machine refuses the access */
    var f = W.shell(root, W.t('pred_title'));
    f.head.querySelector('.w-title').setAttribute('role', 'heading'); f.head.querySelector('.w-title').setAttribute('aria-level', '3');
    var howId = W.nextId('pred-how');
    /* the instructions come before the cells, unfolded: they say how the cells work and what Check does */
    /* program 01's row (the first one a reader meets) and Chapter 5's grid explain the grid in full; every other row says
       it in one line and folds the full text */
    /* (review round 7) program 01's row, the first one, also says it in one line, and folds the full text */
    /* Chapter 5's grid: the rules as short bullets, and where the answers are kept (and Clear) in a fold */
    if (!only) {
      f.body.appendChild(W.el('div', { id: howId, class: 'pred-how', html: W.t('pred_foot_all') }));
      f.body.appendChild(W.el('details', { class: 'pred-how-more' }, [W.el('summary', { text: W.t('pred_store_sum') }), W.el('p', { class: 'pred-how', html: W.t('pred_store_all') })]));
    }
    else {
      f.body.appendChild(W.el('p', { id: howId, class: 'pred-how', html: W.t(only === FIRST_ROW ? 'pred_first' : 'pred_short') }));
      f.body.appendChild(W.el('details', { class: 'pred-how-more' }, [W.el('summary', { text: W.t('pred_how_sum') }), W.el('p', { class: 'pred-how', html: W.t('pred_foot') })]));
    }
    var title = W.t('pred_title');
    var tb = W.el('table', { class: 'matrix predict', 'aria-describedby': howId }, W.el('caption', { class: 'sr-only', text: title }));
    var colIds = [];
    tb.appendChild(W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })].concat(COLS.slice(0, 3).map(function (c, j) {
      var id = W.nextId('pred-col'); colIds.push(id);
      return W.el('th', { scope: 'col', id: id, class: j >= 2 ? 'cap-col' : '' }, [W.t(j === 2 ? 'm_cap' : c),
        j === 0 ? W.el('span', { class: 'sub', text: W.t('pred_recall') }) : null]);
    }))));
    var status = W.el('p', { class: 'pred-status', role: 'status' });
    var groups = {};   /* program -> [3 groups] */
    function colName(j) { return W.t(j === 2 ? 'm_cap' : COLS[j]); }
    function paintGroup(g, v, locked) {
      g.querySelectorAll('[role=radio]').forEach(function (b, k) {
        var on = b.getAttribute('data-v') === v;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('tabindex', (v ? on : k === 0) ? '0' : '-1');
        if (locked) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      });
      g.classList.toggle('locked', !!locked);
      g.classList.toggle('chosen', !!v);
    }
    function ready(P) { var p = preds(); return p[P + ':1'] !== undefined && p[P + ':2'] !== undefined; }
    function paintRow(r) {
      var P = r.prog, c = checks()[P], p = preds();
      groups[P].forEach(function (g, j) { paintGroup(g, c ? c[String(j)] : p[P + ':' + j], !!c); });
      if (only) markRow(r, c);
    }
    /* a chapter's row, once checked (or shown anyway): each scored cell says whether it matched the record, and one
       line under the row gives the record. This is the row's own answer, so it appears only after Check */
    var recLine = null;   /* the record now travels in the row's status line (one place, read by screen readers too) */
    function markRow(r, c) {
      var k = 0, n = 0, said = {};
      [1, 2].forEach(function (j) {
        var g = groups[r.prog][j], old = g.parentNode.querySelector('.pmark');
        if (old) old.parentNode.removeChild(old);
        g.classList.remove('pmatch', 'pmiss');
        var truth = scoreKind(r, r.cells[j]);
        said[j] = truth;
        var v = c && c[String(j)];
        if (!c || !truth || !v || isOpen(r.prog, j)) return;
        n++; var hit = v === truth; if (hit) k++;
        g.classList.add(hit ? 'pmatch' : 'pmiss');
        g.parentNode.appendChild(W.el('span', { class: 'pmark ' + (hit ? 'hit' : 'miss') }, [
          W.el('span', { 'aria-hidden': 'true', text: hit ? '\u2713\u00a0' : '\u2260\u00a0' }), W.t(hit ? 'pred_cell_hit' : 'pred_cell_miss')]));
      });
      if (!recLine) return;
      recLine.hidden = !c;
      if (c) recLine.textContent = W.t(n ? 'pred_record' : 'pred_record_none', { a: said[1] ? W.t('you_' + said[1]) : '\u2013', c: said[2] ? W.t('you_' + said[2]) : '\u2013', k: k, n: n });
    }
    function set(r, j, v, focus) {
      var P = r.prog;
      if (isChecked(P)) return;
      /* read, merge, write: another row on this page (or another tab) may have saved since this grid was drawn */
      var p = preds();
      if (v) p[P + ':' + j] = v; else delete p[P + ':' + j];
      W.store.set('predictions', p);
      document.dispatchEvent(new CustomEvent('edu-predictions'));
      paintRow(r);
      if (focus) { var b = groups[P][j].querySelector('[data-v="' + v + '"]'); if (b) b.focus(); }
      upd(r.prog.slice(0, 2) + ' · ' + colName(j) + ': ' + (v ? W.t('you_' + v) : W.t('pred_none')) + '.');
    }
    rows.forEach(function (r) {
      var thId = W.nextId('pred-row');
      var tr = W.el('tr', null, W.el('th', { class: 'prog', scope: 'row', id: thId }, [W.el('span', { text: r.prog.slice(0, 2) + ' · ' + r.title })]));
      groups[r.prog] = [0, 1, 2].map(function (j) {
        var key = r.prog + ':' + j, dep = depends(r.prog, j);
        /* named by its row and column headers; its radios say only "stopped" / "not stopped", so no name on the page
           pairs a program with an outcome */
        var depId = dep ? W.nextId('pred-dep') : null, openId = isOpen(r.prog, j) ? W.nextId('pred-open') : null;
        var g = W.el('div', { role: 'radiogroup', class: 'pgroup' + (openId ? ' open-cell' : ''), 'data-key': key, 'aria-labelledby': thId + ' ' + colIds[j] + (depId ? ' ' + depId : '') + (openId ? ' ' + openId : '') });
        CHOICES.forEach(function (v) {
          var b = W.el('button', { type: 'button', role: 'radio', class: 'pchoice', 'data-v': v, 'data-key': key, 'aria-checked': 'false', tabindex: '-1' },
            [W.el('span', { class: 'pdot', 'aria-hidden': 'true' }), W.t('you_' + v)]);
          b.addEventListener('click', function () { set(r, j, v, false); });
          g.appendChild(b);
        });
        g.addEventListener('keydown', function (e) {
          var k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!k || isChecked(r.prog)) return;
          var cur = CHOICES.indexOf(e.target.getAttribute('data-v'));
          if (cur < 0) return;
          e.preventDefault(); e.stopPropagation();
          set(r, j, CHOICES[(cur + k + CHOICES.length) % CHOICES.length], true);
        });
        var td = W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': colName(j) + (j === 0 ? ' · ' + W.t('pred_recall') : '') }, g);
        if (dep) td.appendChild(W.el('span', { class: 'dep', id: depId, title: W.t('dep_title') }, [W.el('span', { 'aria-hidden': 'true', text: '†' }), W.el('span', { class: 'sr-only', text: '(' + W.t('dep_sr') + ')' })]));
        if (openId) td.appendChild(W.el('span', { class: 'open-q', id: openId, title: W.t('open_title'), text: W.t('open_word') }));
        tr.appendChild(td);
        return g;
      });
      tb.appendChild(tr);
      paintRow(r);
    });
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, tb));
    if (recLine) { f.body.appendChild(recLine); markRow(rows[0], checks()[rows[0].prog]); }
    var check = W.el('button', { class: 'btn primary pred-check', type: 'button', text: W.t(only ? 'pred_check_row' : 'pred_check_all') });
    var clear = W.el('button', { class: 'btn ' + (only ? 'pred-clear' : 'pred-reset'), type: 'button', text: W.t(only ? 'pred_reset' : 'pred_reset_all'),
      'aria-label': only ? W.t('pred_clear_aria') : null });
    function readyRows() { return rows.filter(function (r) { return !isChecked(r.prog) && ready(r.prog); }); }
    /* the status line: what changed, then where the row (or grid) stands */
    function upd(lead) {
      var msg;
      if (only) {
        var P = rows[0].prog, c = checks()[P];
        check.setAttribute('aria-disabled', !c && ready(P) ? 'false' : 'true');
        if (c) { check.textContent = W.t(c.how === 'shown' ? 'pred_shown_btn' : 'pred_checked_btn'); clear.hidden = true; }
        var sc = c ? rowScore(rows[0], c) : null;
        msg = c ? (c.how === 'shown' ? W.t('pred_done_shown') : sc.n ? W.t('pred_done_row_k', sc) : W.t('pred_done_row')) : ready(P) ? W.t('pred_ready') : W.t('pred_need');
      } else {
        var p = preds(), n = 0;
        rows.forEach(function (r) { for (var j = 0; j < 3; j++) if (p[r.prog + ':' + j] !== undefined || (checks()[r.prog] || {})[String(j)]) n++; });
        check.setAttribute('aria-disabled', readyRows().length ? 'false' : 'true');
        msg = W.t('pred_count', { n: n, of: rows.length * 3 });
      }
      /* a sentence after a lead that ends with a full stop starts with a capital (the Russian counts are lowercase) */
      if (lead && /[.!?]$/.test(lead) && msg) msg = msg.charAt(0).toUpperCase() + msg.slice(1);
      var txt = (lead ? lead + ' ' : '') + msg;
      if (status.textContent !== txt) status.textContent = txt;   /* an unchanged status is not written again, so it is not announced again */
    }
    /* a checked row against the record: matched cells of the scored ones (ASan, Capstone), and the record in words */
    function rowScore(r, c) {
      var k = 0, n = 0, said = {};
      [1, 2].forEach(function (j) {
        var truth = scoreKind(r, r.cells[j]); said[j] = truth;
        var v = c && c[String(j)];
        if (truth && v && !isOpen(r.prog, j)) { n++; if (v === truth) k++; }
      });
      return { k: k, n: n, a: said[1] ? W.t('you_' + said[1]) : '\u2013', c: said[2] ? W.t('you_' + said[2]) : '\u2013' };
    }
    check.addEventListener('click', function () {
      if (check.getAttribute('aria-disabled') === 'true') {
        if (only && !isChecked(rows[0].prog)) upd(W.t('pred_need_first'));
        else if (!only) upd(W.t('pred_none_ready'));
        return;
      }
      var done = readyRows();
      done.forEach(function (r) { freeze(r.prog, 'check'); });
      rows.forEach(paintRow);
      if (only) { upd(''); return; }
      var tk = 0, tn = 0;
      done.forEach(function (r) { var x = rowScore(r, checks()[r.prog]); tk += x.k; tn += x.n; });
      upd(W.t(done.length === 1 ? 'pred_done_all_1' : 'pred_done_all', { n: done.length, k: tk, m: tn }));
    });
    clear.addEventListener('click', function () {
      if (only) {
        var P = rows[0].prog;
        if (isChecked(P)) return;
        var p = preds();
        [0, 1, 2].forEach(function (j) { delete p[P + ':' + j]; });
        W.store.set('predictions', p);
        document.dispatchEvent(new CustomEvent('edu-predictions'));
        paintRow(rows[0]);
        upd(W.t('pred_cleared_row'));
        var first = groups[P][0].querySelector('[tabindex="0"]'); if (first) first.focus();
        return;
      }
      /* Chapter 5: it forgets every chapter's predictions, so it asks once more: the first press arms it, a second press
         within ten seconds clears, and leaving the button disarms it */
      if (!clear.hasAttribute('data-armed')) {
        clear.setAttribute('data-armed', '');
        clear.textContent = W.t('pred_reset_confirm');
        upd(W.t('pred_reset_ask'));
        var disarm = function () { if (!clear.hasAttribute('data-armed')) return; clear.removeAttribute('data-armed'); clear.textContent = W.t('pred_reset_all'); };
        clear.addEventListener('blur', disarm, { once: true });
        setTimeout(disarm, 10000);
        return;
      }
      clear.removeAttribute('data-armed');
      /* forget this browser's predictions, checks and "Show anyway", so the chapters are covered again */
      W.store.set('predictions', {}); W.store.set('checked', {}); W.store.set('scene-shown', {});
      root.innerHTML = ''; W.mount(root);
      document.dispatchEvent(new CustomEvent('edu-predictions'));
      document.dispatchEvent(new CustomEvent('edu-checked', { detail: null }));
      /* the grid was rebuilt: focus its first cell (not the page) and say what happened */
      var first = root.querySelector('[role=radio][tabindex="0"]'), st = root.querySelector('[role=status]');
      if (first) first.focus();
      if (st) setTimeout(function () { st.textContent = W.t('pred_cleared') + ' · ' + st.textContent; }, 60);
    });
    /* a check elsewhere on the page (Show anyway on a covered part, the scene) locks the row here too */
    /* a check elsewhere touches only the rows it concerns: the other rows' status lines are left alone */
    document.addEventListener('edu-checked', function (ev) {
      if (!root.contains(status)) return;
      var P = ev.detail, mine = !P || rows.some(function (r) { return r.prog === P; });
      if (!mine) return;
      rows.forEach(paintRow); if (only) upd('');
    });
    var ctl = [check, clear, status];
    if (!only) ctl.push(W.el('a', { class: 'btn', href: '#matrix', text: W.t('pred_check') }));
    f.body.appendChild(W.el('div', { class: 'controls pred-controls' }, ctl));
    /* storage blocked: the checks still open the covered parts on this page, but nothing reaches the next page */
    if (!W.storageOK) f.body.appendChild(W.el('p', { class: 'pred-nostore', role: 'note', text: W.t('pred_nostore') }));
    upd('');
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
    /* drawn for the width it has, at 1:1, so its text stays at its set size: below 600 px each row's label sits above
       its bar, and the bars take the full width; it is redrawn when the width changes */
    function draw(Wd) {
      var narrow = Wd < 600, L = narrow ? 6 : 150, R = 64, rowH = narrow ? 44 : 34, gap = 18, top = 10;
      var H = top + rows.length * rowH + (loops.length - 1) * gap + 50;
      var s = W.svg('svg', { viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'group', 'aria-label': W.t('cost_aria') });
      var x = function (v) { return L + (Wd - L - R) * v / max; };
      var ticks = narrow ? 4 : 5, step = niceStep(max / ticks);
      for (var tv = 0; tv <= max; tv += step) {
        s.appendChild(W.svg('line', { class: 'gridl', x1: x(tv), x2: x(tv), y1: top - 4, y2: H - 40 }));
        s.appendChild(W.svg('text', { class: 'axis', x: x(tv), y: H - 26, 'text-anchor': 'middle' }, [W.svg('tspan', { style: 'font:400 11px JetBrains Mono, monospace;fill:var(--muted)', text: dec(String(+tv.toFixed(3))) })]));
      }
      var y = top, pinned = narrow ? null : W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: 0, width: L - 4, height: H - 30 })]);
      rows.forEach(function (r, i) {
        if (i > 0 && r.loop !== rows[i - 1].loop) y += gap;
        var cy = narrow ? y + rowH - 12 : y + rowH / 2, col = r.build === 'asan' ? 'var(--series-2)' : 'var(--series-1)';
        var label = ((W.EDU.i18n || {})['loop_short_' + r.loop] || W.t('loop_' + r.loop)) + ' · ' + W.t('build_' + r.build);   /* a language whose loop names are long gives short axis labels */
        if (narrow) s.appendChild(W.svg('text', { class: 'lbl', x: L, y: cy - 12, text: label }));
        else pinned.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: cy + 4, 'text-anchor': 'end', text: label }));
        s.appendChild(W.svg('rect', { x: L, y: cy - 7, width: Math.max(1, x(r.v.median) - L - 2), height: 14, rx: 4, fill: col, opacity: 0.85 }));
        s.appendChild(W.svg('line', { x1: x(r.v.min), x2: x(r.v.max), y1: cy, y2: cy, stroke: 'var(--ink)', 'stroke-width': 1.5 }));
        s.appendChild(W.svg('text', { class: 'val', x: x(r.v.max) + 8, y: cy + 4, text: num(r.v.median, 3) }));
        var hit = W.svg('rect', { x: narrow ? 0 : L, y: y, width: narrow ? Wd : Wd - L, height: rowH, fill: 'transparent', tabindex: 0, role: 'img',
          'aria-label': W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + ': ' + W.t('median') + ' ' + num(r.v.median, 4) + ns + ', '
            + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + ', ' + r.v.n + ' ' + W.t('runs') });
        W.tip(hit, function () {
          return '<b>' + W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + '</b><br>' + W.t('median') + ' ' + num(r.v.median, 4) + ns + '<br>'
            + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + '<br>' + r.v.n + ' ' + W.t('runs');
        });
        s.appendChild(hit);
        y += rowH;
      });
      if (pinned) s.appendChild(pinned);
      s.appendChild(W.svg('text', { class: 'lbl', x: L + (Wd - L - R) / 2, y: H - 6, 'text-anchor': 'middle', style: 'font-size:11.5px', text: W.t('ns_axis') }));
      return s;
    }
    var chart = W.el('div', { class: 'chart chart-fit' });
    f.body.appendChild(chart);
    var drawnW = 0;
    function redraw() {
      var w = Math.max(200, Math.floor(chart.clientWidth || f.body.clientWidth || 720));
      if (w === drawnW) return;
      drawnW = w; chart.innerHTML = ''; chart.appendChild(draw(w));
    }
    redraw();
    var rt = null;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(redraw, 120); });
    var det = W.el('details', { style: 'margin-top:10px' }, [W.el('summary', { text: W.t('table_view') })]);
    var tb = W.el('table');
    tb.appendChild(W.el('tr', null, ['loop', 'build', 'median', 'min', 'max', 'runs'].map(function (h) { return W.el('th', { scope: 'col', text: W.t('th_' + h) }); })));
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
     section (kind "quiz"), or when that program's row is checked (kind "grid"). */
  function revealGroup(g, focus) {
    document.querySelectorAll('.hid-cmt[data-group="' + g + '"]').forEach(function (n) {
      if (focus && n === focus) {   /* the button removes itself: focus moves to the text it revealed, not to the page */
        var sp = W.el('span', { class: 'revealed-cmt', tabindex: '-1', text: n.getAttribute('data-orig') });
        n.parentNode.replaceChild(sp, n); sp.focus();
      } else n.parentNode.replaceChild(document.createTextNode(n.getAttribute('data-orig')), n);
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
      if (b) revealGroup(b.getAttribute('data-group'), b);
    });
    document.querySelectorAll('button.hid-cmt[data-kind="quiz"]').forEach(function (b) {
      var q = sectionQuiz(b.closest('pre')), rv = q && q.querySelector('.reveal'), g = b.getAttribute('data-group');
      if (!rv) return;
      if (!rv.hidden) { revealGroup(g); return; }
      var mo = new MutationObserver(function () { if (!rv.hidden) { mo.disconnect(); revealGroup(g); } });
      mo.observe(rv, { attributes: true, attributeFilter: ['hidden'] });
    });
    function gridCheck() {   /* once the program's row is checked (or shown anyway), as its covered parts */
      document.querySelectorAll('button.hid-cmt[data-kind="grid"]').forEach(function (b) {
        if (isChecked(b.getAttribute('data-prog'))) revealGroup(b.getAttribute('data-group'));
      });
    }
    document.addEventListener('edu-checked', gridCheck);
    gridCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHidden); else initHidden();
})();

/* ---- machine.js ---- */
/* machine.js: the capability machine. A short C-like program runs on three models side by side: plain x86-64 with
   glibc, x86-64 with AddressSanitizer, and Capstone. Everything it shows is the MODEL's; a preset also shows what the
   recorded run did. The engine (window.Machine) is a line-for-line twin of site-src/machine_model.py: the build checks
   the Python twin against the records, and the widget test checks that this file agrees with it on every preset,
   variant and vector. Change a rule in one, change it in the other. */
(function () {
  'use strict';
  var MACHINES = ['x86', 'asan', 'cap'];
  var MAX_SIZE = 128, MAX_LINES = 60, MAX_CALLS = 4, MAX_INT = 9007199254740991;
  var HEAP0 = 0x1000, STACK_TOP = 0x8000, FAKE0 = 0x6000, TAIL = 32, CAP_STACK = 0x1000, TCACHE = 7, X86_FRAME = 32;
  var ASAN_CLASSES = [16, 32, 48];
  var ID = '[A-Za-z_]\\w*';
  var CHAR = "'(?:\\\\0|[^'\\\\])'|\\d+";
  var IDX = '-?\\d+|' + ID;
  var INTCAST = '\\(\\s*(?:long|unsigned\\s+long|size_t|uintptr_t|intptr_t|ptrdiff_t)\\s*\\)';
  var PTRCAST = '\\(\\s*(?:char|struct\\s+' + ID + ')\\s*\\*\\s*\\)';
  var TYPE = '(?:(?:char|int|long|unsigned\\s+long|size_t|uintptr_t|intptr_t|ptrdiff_t|struct\\s+' + ID + ')\\b\\s*\\**\\s*)';
  var UNSIGNED = /size_t|uintptr_t|unsigned/;
  var FIELD_W = { char: 1, int: 4, long: 8 };
  var QUOTES = { '‘': "'", '’': "'", '“': '"', '”': '"' };
  var hasOwn = function (o, k) { return Object.prototype.hasOwnProperty.call(o, k); };

  function PErr(line, key, arg) { this.line = line; this.key = key; this.arg = arg === undefined ? '' : String(arg); }
  function Stop() {}
  function re(s) { return new RegExp(s); }
  function m_(pat, s) { return re(pat).exec(s); }
  function stripSp(s) { return s.replace(/^ +| +$/g, ''); }

  function charVal(s) {
    if (s.charAt(0) === "'") return s === "'\\0'" ? 0 : s.charCodeAt(1);
    var v = parseInt(s, 10);
    if (v > 255) throw new RangeError('char');
    return v;
  }
  function cval(s, n) { try { return charVal(s); } catch (e) { throw new PErr(n, 'char'); } }
  function stripComment(l) {
    var out = '', q = null;
    for (var i = 0; i < l.length; i++) {
      var c = l.charAt(i);
      if (q) { if (c === q) q = null; }
      else if (c === '"' || c === "'") q = c;
      else if (l.substr(i, 2) === '//') break;
      out += c;
    }
    return out;
  }
  /* a line cut into [text, quoted]: a quoted piece is a "string" or a 'c' character, its quotes included */
  function pieces(s) {
    var out = [], cur = '', q = null;
    for (var i = 0; i < s.length; i++) {
      var c = s.charAt(i);
      if (q) { cur += c; if (c === q) { out.push([cur, true]); cur = ''; q = null; } }
      else if (c === '"' || c === "'") { if (cur) out.push([cur, false]); cur = c; q = c; }
      else cur += c;
    }
    if (cur) out.push([cur, q !== null]);
    return out;
  }
  /* volatile and const dropped, runs of blanks made one space, a trailing ; dropped: never inside quotes */
  function squash(s) {
    var ps = pieces(s);
    ps.forEach(function (p) { if (!p[1]) p[0] = p[0].replace(/\b(?:volatile|const)\b/g, ' ').replace(/\s+/g, ' '); });
    var t = stripSp(ps.map(function (p) { return p[0]; }).join(''));
    return [t.replace(/\s*;\s*$/, ''), ps.filter(function (p) { return !p[1]; }).map(function (p) { return p[0]; }).join(' ')];
  }
  function intOk(v, n) { if (Math.abs(v) > MAX_INT) throw new PErr(n, 'int_range'); return v; }
  function sizeOk(v, n) {
    v = parseInt(v, 10);
    if (v < 1 || v > MAX_SIZE) throw new PErr(n, 'size', MAX_SIZE);
    return v;
  }
  function parse(text) {
    var stmts = [], lines = text.split('\n'), last = 0;
    lines.forEach(function (l, i) { if (/[^ \t\r\f\v]/.test(l)) last = i + 1; });
    if (last > MAX_LINES) throw new PErr(MAX_LINES + 1, 'too_long', MAX_LINES);
    var depth = 0;
    for (var k = 0; k < last; k++) {
      var n = k + 1;
      var s = stripComment(lines[k].replace(/[‘’“”]/g, function (c) { return QUOTES[c]; }));
      if (/[^\x00-\x7f]/.test(s)) throw new PErr(n, 'ascii');
      var sq = squash(s);
      s = sq[0];
      if (!s) continue;
      (sq[1].match(/[A-Za-z_]\w*/g) || []).forEach(function (name) { if (name.slice(0, 2) === '__') throw new PErr(n, 'reserved', name); });
      var st = parseLine(s, n);
      if (st.op === 'call') { depth += 1; if (depth > MAX_CALLS) throw new PErr(n, 'too_deep', MAX_CALLS); }
      else if (st.op === 'ret') { depth -= 1; if (depth < 0) throw new PErr(n, 'no_call'); }
      st.line = n;
      stmts.push(st);
    }
    if (depth > 0) throw new PErr(Math.max(last, 1), 'open_call');
    return stmts;
  }
  function parseLine(s, n) {
    var m = m_('^struct (' + ID + ') ?\\{(.*)\\}$', s);
    if (m) {
      var fields = [];
      m[2].split(';').map(stripSp).filter(Boolean).forEach(function (f) {
        var fm = m_('^(char|int|long) (' + ID + ')(?: ?\\[ ?(\\d+) ?\\])?$', f);
        if (!fm) throw new PErr(n, 'bad_field', f);
        fields.push({ name: fm[2], type: fm[1], count: fm[3] ? sizeOk(fm[3], n) : 1 });
      });
      if (!fields.length) throw new PErr(n, 'bad_field', '');
      return { op: 'struct', name: m[1], fields: fields };
    }
    m = m_('^call (' + ID + ') ?\\{$', s);
    if (m) return { op: 'call', name: m[1] };
    if (s === '}') return { op: 'ret' };
    m = m_('^char (' + ID + ') ?\\[ ?(\\d+) ?\\]$', s);
    if (m) return { op: 'local', name: m[1], size: sizeOk(m[2], n) };
    m = m_('^for ?\\( ?(?:(?:int|size_t) )?(' + ID + ') ?= ?(\\d+) ?; ?\\1 ?< ?(\\d+) ?; ?\\1 ?\\+\\+ ?\\) ?(' + ID +
      ') ?\\[ ?\\1 ?\\] ?= ?(' + CHAR + ')$', s);
    if (m) {
      var lo = intOk(parseInt(m[2], 10), n), hi = intOk(parseInt(m[3], 10), n);
      if (hi - lo > 4 * MAX_SIZE || hi < lo) throw new PErr(n, 'loop');
      return { op: 'fill', ptr: m[4], lo: lo, hi: hi, val: cval(m[5], n) };
    }
    m = m_('^strcpy ?\\( ?(' + ID + ')(?: ?-> ?(' + ID + '))? ?, ?"([^"\\\\]*)" ?\\)$', s);
    if (m) {
      if (m[3].length > 64) throw new PErr(n, 'string');
      return { op: 'strcpy', ptr: m[1], field: m[2] || null, text: m[3] };
    }
    m = m_('^free ?\\( ?(' + ID + ') ?\\)$', s);
    if (m) return { op: 'free', ptr: m[1] };
    m = m_('^print ?\\( ?(' + ID + ')(?: ?-> ?(' + ID + ')| ?\\[ ?(' + IDX + ') ?\\])? ?\\)$', s);
    if (m) return { op: 'print', ptr: m[1], field: m[2] || null, idx: m[3] === undefined ? null : m[3] };
    m = m_('^(' + ID + ') ?\\[ ?(' + IDX + ') ?\\] ?= ?(' + CHAR + ')$', s);
    if (m) return { op: 'store', ptr: m[1], idx: m[2], val: cval(m[3], n) };
    m = m_('^(' + ID + ') ?-> ?(' + ID + ') ?= ?(-?\\d+|' + CHAR + ')$', s);
    if (m) {
      var val;
      if (/^-?\d+$/.test(m[3])) {
        var big = BigInt(m[3]), lim = BigInt(2) ** BigInt(63);
        if (big < -lim || big >= lim) throw new PErr(n, 'int_range');
        val = m[3];   /* kept as text: BigInt reads it exactly when the field is stored */
      } else val = cval(m[3], n);
      return { op: 'fstore', ptr: m[1], field: m[2], val: val };
    }
    m = m_('^(' + TYPE + ')?(' + ID + ') ?= ?(.+)$', s);
    if (m) return parseRhs(m[2], m[3], n, m[1] ? stripSp(m[1]) : null);
    throw new PErr(n, 'syntax');
  }
  /* whether an integer prints as C prints an unsigned 64-bit value: the declared type decides, else the cast */
  function unsigned(decl, cast) {
    if (decl && decl.indexOf('*') < 0 && decl.slice(0, 6) !== 'struct') return UNSIGNED.test(decl);
    return cast ? UNSIGNED.test(cast) : null;
  }
  function parseRhs(dst, r, n, decl) {
    var m = m_('^malloc ?\\( ?(\\d+) ?\\)$', r);
    if (m) return { op: 'malloc', dst: dst, size: sizeOk(m[1], n), struct: null };
    m = m_('^malloc ?\\( ?sizeof ?\\(? ?struct (' + ID + ') ?\\)? ?\\)$', r);
    if (m) return { op: 'malloc', dst: dst, size: null, struct: m[1] };
    m = m_('^(' + INTCAST + ') ?(' + ID + ')$', r);
    if (m) return { op: 'toint', dst: dst, src: m[2], u: unsigned(decl, m[1]) };
    m = m_('^' + PTRCAST + ' ?(' + ID + ')$', r);
    if (m) return { op: 'toptr', dst: dst, src: m[1] };
    m = m_('^(?:(' + INTCAST + ') ?)?\\(? ?(' + ID + ') ?([+-]) ?(' + ID + '|\\d+) ?\\)?$', r);
    if (m) {
      if (/^\d+$/.test(m[4])) intOk(parseInt(m[4], 10), n);
      return { op: 'arith', dst: dst, a: m[2], sign: m[3], b: m[4], u: unsigned(decl, m[1] || null) };
    }
    m = m_('^(' + ID + ') ?-> ?(' + ID + ')$', r);
    if (m) return { op: 'fload', dst: dst, ptr: m[1], field: m[2] };
    m = m_('^(' + ID + ') ?\\[ ?(' + IDX + ') ?\\]$', r);
    if (m) return { op: 'load', dst: dst, ptr: m[1], idx: m[2] };
    m = m_('^(' + ID + ')$', r);
    if (m) return { op: 'copy', dst: dst, src: m[1] };
    m = m_('^(-?\\d+)$', r);
    if (m) return { op: 'int', dst: dst, v: intOk(parseInt(m[1], 10), n), u: !!unsigned(decl, null) };
    throw new PErr(n, 'syntax');
  }
  function r16(n) { return Math.floor((n + 15) / 16) * 16; }
  /* ASan's stack slot for a local array of n bytes (x86-variants machine.stack-pair) */
  function asanSlot(n) { return r16(n <= 4 ? 16 : n <= 16 ? 32 : n + 32); }
  function asanClass(n) { for (var i = 0; i < ASAN_CLASSES.length; i++) if (n <= ASAN_CLASSES[i]) return ASAN_CLASSES[i]; return null; }
  function clone(x) { return x === undefined ? undefined : JSON.parse(JSON.stringify(x)); }
  function copyPtr(v) { var q = clone(v); return q; }

  function Mach(kind, shrink) {
    this.kind = kind; this.shrink = shrink;
    this.mem = {}; this.segs = []; this.objs = []; this.vars = {}; this.frames = []; this.framesAll = [];
    this.status = null; this.prints = []; this.effects = [];
    this.heapTop = HEAP0 + (kind === 'x86' ? 8 : 0);
    this.freelist = []; this.hdrBad = {}; this.stale = {};
    this.minSp = STACK_TOP; this.fakeTop = FAKE0; this.stackUsed = false;
    this.access = []; this.ptrs = [];
  }
  var P = Mach.prototype;
  P.segAt = function (a) {
    for (var i = this.segs.length - 1; i >= 0; i--) { var s = this.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  };
  P.addSeg = function (lo, hi, kind, obj, frame) {
    if (hi > lo) this.segs.push({ lo: lo, hi: hi, kind: kind, obj: obj === undefined ? null : obj, frame: frame === undefined ? null : frame });
  };
  P.newObj = function (name, lo, size, where, fields, frame) {
    var o = { id: this.objs.length, name: name, lo: lo, hi: lo + size, where: where, state: 'live', fields: fields,
      frame: frame === undefined ? null : frame, tc: false };
    this.objs.push(o);
    return o;
  };
  P.inModel = function (a) { return this.segAt(a) !== null; };
  P.keepStale = function (lo, hi) {
    for (var a = lo; a < hi; a++) if (this.mem[a] !== undefined && this.mem[a] !== null) this.stale[a] = true;
  };
  P.malloc = function (name, size, fields) {
    var k = this.kind, i, old, o, lo;
    if (k === 'x86') {
      var usable = Math.max(24, r16(size + 8) - 8);
      for (i = this.freelist.length - 1; i >= 0; i--) {
        old = this.objs[this.freelist[i]];
        if (old.usable === usable) {
          this.freelist.splice(i, 1);
          old.tc = false;
          o = this.newObj(name, old.lo, size, 'heap', fields);
          o.usable = usable;
          this.addSeg(o.lo, o.hi, 'obj', o.id);
          this.addSeg(o.hi, o.lo + usable, 'spare', o.id);
          this.keepStale(o.lo, o.hi);
          return o;
        }
      }
      var hdr = this.heapTop;
      o = this.newObj(name, hdr + 8, size, 'heap', fields);
      o.usable = usable;
      this.addSeg(hdr, hdr + 8, 'hdr', o.id);
      this.addSeg(o.lo, o.hi, 'obj', o.id);
      this.addSeg(o.hi, o.lo + usable, 'spare', o.id);
      this.heapTop = o.lo + usable;
      return o;
    }
    if (k === 'asan') {
      lo = this.heapTop + 16;
      o = this.newObj(name, lo, size, 'heap', fields);
      this.addSeg(this.heapTop, lo, 'rz', o.id);
      this.addSeg(lo, lo + size, 'obj', o.id);
      this.addSeg(lo + size, lo + r16(size), 'rz', o.id);
      this.heapTop = lo + r16(size);
      return o;
    }
    for (i = this.freelist.length - 1; i >= 0; i--) {
      old = this.objs[this.freelist[i]];
      if (r16(old.hi - old.lo) === r16(size)) {
        this.freelist.splice(i, 1);
        o = this.newObj(name, old.lo, size, 'heap', fields);
        this.addSeg(o.lo, o.hi, 'obj', o.id);
        this.addSeg(o.hi, o.lo + r16(size), 'spare', o.id);
        this.keepStale(o.lo, o.hi);
        return o;
      }
    }
    lo = this.heapTop + 16;
    o = this.newObj(name, lo, size, 'heap', fields);
    this.addSeg(this.heapTop, lo, 'hdr', o.id);
    this.addSeg(lo, lo + size, 'obj', o.id);
    this.addSeg(lo + size, lo + r16(size), 'spare', o.id);
    this.heapTop = lo + r16(size);
    return o;
  };
  P.heapTail = function () { return [this.heapTop, this.heapTop + TAIL]; };
  /* ASan keeps each size class in its own region and widens the redzone above 48 bytes: the model knows the layout
     only while every block is of one class of at most 48 bytes */
  P.asanLayoutKnown = function () {
    var cls = {}, n = 0;
    this.objs.forEach(function (o) { if (o.where === 'heap') { var c = asanClass(o.hi - o.lo); if (!hasOwn(cls, String(c))) { cls[String(c)] = 1; n++; } } });
    return n <= 1 && !hasOwn(cls, 'null');
  };
  P.curFrame = function () { if (!this.frames.length) this.pushFrame('main'); return this.frames[this.frames.length - 1]; };
  P.pushFrame = function (name) {
    if (name !== 'main' && !this.frames.length) this.pushFrame('main');
    this.stackUsed = true;
    var uid = this.framesAll.length, f;
    if (this.kind === 'asan') {
      f = { name: name, lo: this.fakeTop, hi: this.fakeTop + 32, dead: false, objs: [], uid: uid, saved: {} };
      this.addSeg(f.lo, f.hi, 'rz', null, uid);
      this.fakeTop = f.hi;
    } else {
      /* x86: the return address and 24 untracked bytes, as clang -O2 built 02's frame (see machine_model.py) */
      var top = this.frames.length ? this.frames[this.frames.length - 1].sp : STACK_TOP, head = this.kind === 'x86' ? X86_FRAME : 16;
      f = { name: name, top: top, sp: top - head, dead: false, objs: [], uid: uid, saved: {} };
      if (this.kind === 'x86') { this.addSeg(top - 8, top, 'ret', null, uid); this.addSeg(top - head, top - 8, 'frame', null, uid); }
      else this.addSeg(top - head, top, 'frame', null, uid);
      this.minSp = Math.min(this.minSp, top - head);
    }
    this.framesAll.push(f);
    this.frames.push(f);
    return f;
  };
  P.local = function (name, size) {
    var f = this.curFrame(), fid = f.uid, lo, o;
    if (this.kind === 'asan') {
      lo = this.fakeTop;
      o = this.newObj(name, lo, size, 'stack', [], fid);
      this.addSeg(lo, lo + size, 'obj', o.id, fid);
      var slot = asanSlot(size);
      this.addSeg(lo + size, lo + slot, 'rz', o.id, fid);
      this.fakeTop = lo + slot;
      f.hi = this.fakeTop;
    } else if (this.kind === 'cap') {
      lo = f.sp - r16(size);
      o = this.newObj(name, lo, size, 'stack', [], fid);
      this.addSeg(lo, lo + r16(size), 'frame', null, fid);
      this.addSeg(lo, lo + size, 'obj', o.id, fid);
      f.sp = lo;
    } else {
      lo = f.sp - r16(size);
      o = this.newObj(name, lo, size, 'stack', [], fid);
      this.addSeg(lo - 16, lo + r16(size), 'frame', null, fid);
      this.addSeg(lo, lo + size, 'obj', o.id, fid);
      f.sp = lo - 16;
    }
    if (this.kind !== 'asan') this.minSp = Math.min(this.minSp, f.sp);
    f.objs.push(o.id);
    return o;
  };
  P.popFrame = function () {
    var f = this.frames.pop(), self = this;
    f.dead = true;
    f.objs.forEach(function (i) { self.objs[i].state = 'dead'; });
    return f;
  };
  P.ptrTo = function (o, field) {
    var v = { t: 'ptr', a: o.lo, obj: o.id, field: field || null };
    if (this.kind === 'cap') {
      if (o.where === 'stack' && !this.shrink) v.cap = { base: STACK_TOP - CAP_STACK, end: STACK_TOP, tag: true, life: null };
      else v.cap = { base: o.lo, end: o.hi, tag: true, life: o.where === 'heap' ? o.id : null };
    }
    return v;
  };
  P.check = function (p, a, line, write) {
    var k = this.kind;
    if (k === 'cap') {
      var c = p.cap;
      if (!c.tag) this.stop('cause', 24, line);
      if (c.life !== null && this.objs[c.life].state === 'freed') this.stop('cause', 25, line);
      if (!(c.base <= a && a < c.end)) this.stop('cause', 28, line);
      if (!this.inModel(a)) this.stop('unknown', 'outside', line);
      return;
    }
    var s = this.segAt(a), t = this.heapTail();
    var own = p.obj !== null && p.obj !== undefined ? this.objs[p.obj] : null;
    if (k === 'asan' && own !== null) {
      if (own.where === 'heap' && !(own.lo - 16 <= a && a < own.lo + r16(own.hi - own.lo)) && !this.asanLayoutKnown()) this.stop('unknown', 'asan_heap', line);
      if (own.where === 'stack' && s !== null && s.frame !== null && s.frame !== own.frame) this.stop('unknown', 'asan_frame', line);
    }
    if (s === null) {
      var tail = t[0] <= a && a < t[1];
      if (k === 'asan' && tail) this.stop('asan', 'heap-buffer-overflow', line);
      if (k === 'x86' && tail && write) this.stop('unknown', 'top', line);
      if (!(k === 'x86' && tail)) this.stop('unknown', 'outside', line);
      return;
    }
    var o = s.obj !== null ? this.objs[s.obj] : null;
    if (k === 'x86') {
      if (write && s.kind === 'ret') this.stop('unknown', 'ret', line);   /* a saved return address (02 with 40 letters) */
      if (write && o !== null && o.state === 'freed' && o.tc && a - o.lo >= 0 && a - o.lo < 16) this.stop('unknown', 'link', line);
      return;
    }
    if (s.kind === 'obj') {
      if (o.state === 'freed') this.stop('asan', 'heap-use-after-free', line);
      if (o.state === 'dead') this.stop('asan', 'stack-use-after-return', line);
      return;
    }
    if (s.frame !== null) {
      if (this.framesAll[s.frame].dead) this.stop('asan', 'stack-use-after-return', line);
      this.stop('asan', s.obj === null ? 'stack-buffer-underflow' : 'stack-buffer-overflow', line);
    }
    if (o !== null && o.state === 'freed' && s.lo >= o.lo) this.stop('asan', 'heap-use-after-free', line);
    this.stop('asan', 'heap-buffer-overflow', line);
  };
  P.stop = function (kind, code, line) { this.status = { kind: kind, code: code, line: line }; throw new Stop(); };
  P.effect = function (p, a, line, write, val) {
    if (write === undefined) write = true;
    var s = this.segAt(a), own = p.obj !== null && p.obj !== undefined ? this.objs[p.obj] : null, code, obj, off;
    if (s === null) { code = 'tail'; obj = null; off = null; }
    else if (s.kind === 'obj') {
      var o = this.objs[s.obj];
      off = a - o.lo;
      if (o.state === 'freed') { code = 'freed'; obj = o.id; }
      else if (o.state === 'dead') { code = 'dead'; obj = o.id; }
      else if (own === null || o.id !== own.id) { code = 'other'; obj = o.id; }
      else if (p.field && !fieldHas(o, p.field, off)) { code = 'field'; obj = o.id; }
      else if (!write && hasOwn(this.stale, String(a))) { code = 'stale'; obj = o.id; }
      else return;
    } else {
      code = { spare: 'spare', hdr: 'meta', rz: 'meta', frame: 'frame', ret: 'frame' }[s.kind];
      obj = s.obj; off = null;
      if (code === 'spare') off = a - this.objs[obj].lo;
      if (s.kind === 'hdr' && write && this.kind === 'x86') this.sizeField(s, a, val);
    }
    if (!write) code = 'rd_' + code;
    var name = obj !== null ? this.objs[obj].name : null;
    var e = this.effects.length ? this.effects[this.effects.length - 1] : null;
    if (e && e.line === line && e.code === code && e.obj === name) { e.n += 1; return; }
    this.effects.push({ line: line, code: code, obj: name, off: off, n: 1 });
  };
  /* x86: a store into a block's size field; the same value written back changes nothing, an 'X' makes a later free
     abort (04-gap), any other value makes that free outside the model */
  P.sizeField = function (s, a, val) {
    var o = this.objs[s.obj];
    var cur = this.mem[a] !== undefined ? this.mem[a] : Math.floor(((o.usable + 8) | 1) / Math.pow(256, a - s.lo)) & 255;
    if (val === cur) return;
    this.hdrBad[s.lo] = val === 88 && this.hdrBad[s.lo] !== 'other' ? 'x' : 'other';
  };
  P.store = function (p, a, val, line) {
    this.access.push({ addr: a, write: true, ok: false });
    this.check(p, a, line, true);
    this.access[this.access.length - 1].ok = true;
    this.effect(p, a, line, true, val);
    this.mem[a] = val;
    delete this.stale[a];
  };
  P.load = function (p, a, line) {
    this.access.push({ addr: a, write: false, ok: false });
    this.check(p, a, line, false);
    this.access[this.access.length - 1].ok = true;
    this.effect(p, a, line, false);
    var v = this.mem[a];
    return v === undefined ? null : v;
  };
  P.free = function (p, line) {
    var k = this.kind, self = this;
    if (k === 'cap') this.load(p, p.a, line);
    var s = this.segAt(p.a);
    var o = s && s.kind === 'obj' ? this.objs[s.obj] : null;
    if (o === null || o.where !== 'heap' || o.lo !== p.a) this.stop('unknown', 'free', line);
    if (k === 'asan') {
      if (o.state === 'freed') this.stop('asan', 'attempting double-free', line);
      o.state = 'freed';
      return;
    }
    if (k === 'x86') {
      if (o.state === 'freed') {
        if (o.tc) this.stop('libc', 'free(): double free detected in tcache 2', line);
        this.stop('unknown', 'free', line);
      }
      var bad = this.hdrBad[o.lo - 8];
      if (bad === 'other') this.stop('unknown', 'size', line);
      if (bad === 'x') this.stop('libc', 'heap', line);
      if (this.freelist.filter(function (i) { return self.objs[i].usable === o.usable; }).length >= TCACHE) this.stop('unknown', 'tcache', line);
      if (p.obj !== null && p.obj !== undefined && p.obj !== o.id) this.effects.push({ line: line, code: 'freed_other', obj: o.name, off: null, n: 1 });
      o.state = 'freed'; o.tc = true;
      for (var i = 0; i < 16; i++) { this.mem[o.lo + i] = null; delete this.stale[o.lo + i]; }
      this.freelist.push(o.id);
      return;
    }
    o.state = 'freed';
    this.freelist.push(o.id);
  };
  P.snapshot = function () {
    return clone({ segs: this.segs, objs: this.objs, mem: this.mem, vars: this.vars, status: this.status, access: this.access,
      ptrs: this.ptrs, heap_top: this.heapTop, min_sp: this.minSp, fake_top: this.fakeTop, stack_used: this.stackUsed,
      frames: this.framesAll.map(function (f) { var g = Object.assign({}, f); g.saved = Object.keys(f.saved).sort(); return g; }) });
  };

  function fieldHas(o, field, off) {
    for (var i = 0; i < o.fields.length; i++) {
      var f = o.fields[i];
      if (f.name === field) return f.off <= off && off < f.off + f.size;
    }
    return true;
  }
  function layout(fields) {
    var out = [], off = 0, al = 1;
    fields.forEach(function (f) {
      var w = FIELD_W[f.type];
      off = Math.floor((off + w - 1) / w) * w;
      out.push({ name: f.name, type: f.type, off: off, size: w * f.count, count: f.count });
      off += w * f.count;
      al = Math.max(al, w);
    });
    return [out, Math.floor((off + al - 1) / al) * al];
  }
  function run(text, shrink) {
    if (shrink === undefined) shrink = true;
    var stmts;
    try { stmts = parse(text); } catch (e) {
      if (e instanceof PErr) return { error: { line: e.line, key: e.key, arg: e.arg } };
      throw e;
    }
    var ms = {}, structs = {}, steps = [], err = null;
    MACHINES.forEach(function (k) { ms[k] = new Mach(k, shrink); });
    for (var i = 0; i < stmts.length && !err; i++) {
      var st = stmts[i], snap = {};
      for (var j = 0; j < MACHINES.length; j++) {
        var k = MACHINES[j], m = ms[k];
        m.access = []; m.ptrs = [];
        if (m.status === null) {
          try { execStmt(m, st, structs); } catch (e) {
            if (e instanceof PErr) {
              if (e.key !== 'unknown_value') { err = { line: e.line, key: e.key, arg: e.arg }; break; }
              m.status = { kind: 'unknown', code: 'value', line: e.line };
            } else if (!(e instanceof Stop)) throw e;
          }
        }
        snap[k] = m.snapshot();
      }
      if (!err) steps.push({ line: st.line, op: st.op, machines: snap });
    }
    if (err) return { error: err };
    var result = {};
    MACHINES.forEach(function (k) { result[k] = summary(ms[k]); });
    return { steps: steps, result: result, stmts: stmts };
  }
  function summary(m) {
    var st = m.status, verdict;
    if (st) verdict = st.kind === 'unknown' ? 'unknown' : 'stopped';
    else verdict = m.effects.length ? 'missed' : 'clean';
    var vars = {};
    Object.keys(m.vars).sort().forEach(function (k) { var v = m.vars[k]; vars[k] = v.t === 'ptr' ? v.a : v.v; });
    return { verdict: verdict, status: clone(st), prints: clone(m.prints), effects: clone(m.effects), vars: vars };
  }
  function getVar(m, name, line, want) {
    if (!hasOwn(m.vars, name)) throw new PErr(line, 'unknown_var', name);
    var v = m.vars[name];
    if (want && v.t !== want) throw new PErr(line, 'not_' + want, name);
    return v;
  }
  function idxVal(m, s, line) {
    if (/^-?\d+$/.test(s)) return intOk(parseInt(s, 10), line);
    var v = getVar(m, s, line, 'int');
    if (v.v === null) throw new PErr(line, 'unknown_value', s);
    return v.v;
  }
  function offset(p, d, line) { var q = copyPtr(p); q.a = intOk(p.a + d, line); return q; }
  function fieldPtr(m, p, fname, line) {
    var o = p.obj !== null && p.obj !== undefined ? m.objs[p.obj] : null;
    if (o === null || !o.fields.length) throw new PErr(line, 'no_fields', fname);
    for (var i = 0; i < o.fields.length; i++) {
      var f = o.fields[i];
      if (f.name === fname) { var q = offset(p, f.off, line); q.field = fname; return [q, f]; }
    }
    throw new PErr(line, 'no_field', fname);
  }
  function intVar(v, prov, u) { return { t: 'int', v: v, prov: prov === undefined ? null : prov, u: !!u }; }
  /* an integer as printf prints it: %ld, or %zu for an unsigned one (size_t, as programs 04 and 10 print) */
  function fmtInt(v, u) {
    if (v === null || v === undefined) return '?';
    return u && v < 0 ? BigInt.asUintN(64, BigInt(v)).toString() : String(v);
  }
  function fmtChar(b) {
    if (b === null || b === undefined) return '?';
    return b >= 32 && b < 127 ? String.fromCharCode(b) : '\\x' + (b < 16 ? '0' : '') + b.toString(16);
  }
  function readInt(m, q, f, line) {
    var v = BigInt(0);
    for (var i = 0; i < f.size; i++) {
      var b = m.load(q, q.a + i, line);
      if (b === null) return null;
      v = v | (BigInt(b) << BigInt(8 * i));
    }
    return BigInt.asIntN(8 * f.size, v);
  }
  /* a string, loaded up to its NUL; a byte the model does not know may or may not be the NUL */
  function readStr(m, p, line, name) {
    var out = '';
    for (var i = 0; i < 64; i++) {
      var b = m.load(p, p.a + i, line);
      if (b === null) throw new PErr(line, 'unknown_value', name);
      if (b === 0) return out;
      out += fmtChar(b);
    }
    return out;
  }
  function execStmt(m, st, structs) {
    var op = st.op, line = st.line, p, q, f, v, a, b, i, r;
    if (op === 'struct') { structs[st.name] = layout(st.fields); return; }
    if (op === 'call') { m.pushFrame(st.name); return; }
    if (op === 'ret') {
      var fr = m.popFrame();
      fr.objs.forEach(function (id) { delete m.vars[m.objs[id].name]; });
      Object.keys(fr.saved).forEach(function (nm) { m.vars[nm] = fr.saved[nm]; });
      return;
    }
    if (op === 'local') {
      var cf = m.curFrame();
      if (hasOwn(m.vars, st.name) && !hasOwn(cf.saved, st.name) && m.frames.length > 1) cf.saved[st.name] = m.vars[st.name];
      m.vars[st.name] = m.ptrTo(m.local(st.name, st.size));
      return;
    }
    if (op === 'malloc') {
      var fields = [], size = st.size;
      if (st.struct) {
        if (!hasOwn(structs, st.struct)) throw new PErr(line, 'no_struct', st.struct);
        fields = structs[st.struct][0]; size = structs[st.struct][1];
      }
      m.vars[st.dst] = m.ptrTo(m.malloc(st.dst, size, fields));
      return;
    }
    if (op === 'copy') { m.vars[st.dst] = clone(getVar(m, st.src, line)); return; }
    if (op === 'int') { m.vars[st.dst] = intVar(st.v, null, st.u); return; }
    if (op === 'toint') {
      v = getVar(m, st.src, line);
      if (v.t === 'ptr') m.vars[st.dst] = intVar(v.a, v.obj === undefined ? null : v.obj, st.u);
      else { var c2 = clone(v); c2.u = st.u === null ? !!v.u : st.u; m.vars[st.dst] = c2; }
      return;
    }
    if (op === 'toptr') {
      v = getVar(m, st.src, line);
      if (v.t === 'ptr') { m.vars[st.dst] = clone(v); return; }
      if (v.v === null) throw new PErr(line, 'unknown_value', st.src);
      q = { t: 'ptr', a: v.v, obj: v.prov === undefined ? null : v.prov, field: null };
      if (m.kind === 'cap') q.cap = { base: 0, end: 0, tag: false, life: null };
      m.vars[st.dst] = q;
      return;
    }
    if (op === 'arith') {
      a = getVar(m, st.a, line);
      b = /^\d+$/.test(st.b) ? intVar(parseInt(st.b, 10)) : getVar(m, st.b, line);
      var sgn = st.sign === '+' ? 1 : -1;
      if (a.t === 'ptr' && b.t === 'ptr') {
        if (sgn > 0) throw new PErr(line, 'ptr_plus_ptr');
        if (m.kind === 'asan' && a.obj !== null && a.obj !== undefined && b.obj !== null && b.obj !== undefined &&
          m.objs[a.obj].where === 'heap' && m.objs[b.obj].where === 'heap' && !m.asanLayoutKnown()) m.stop('unknown', 'asan_heap', line);
        m.vars[st.dst] = intVar(a.a - b.a, null, st.u);
      } else if (a.t === 'ptr') {
        if (b.v === null) throw new PErr(line, 'unknown_value', st.b);
        m.vars[st.dst] = offset(a, sgn * b.v, line);
      } else if (b.t === 'ptr') {
        throw new PErr(line, 'int_minus_ptr');
      } else {
        if (a.v === null) throw new PErr(line, 'unknown_value', st.a);
        if (b.v === null) throw new PErr(line, 'unknown_value', st.b);
        var u = st.u !== null ? st.u : (a.u || b.u);
        m.vars[st.dst] = intVar(intOk(a.v + sgn * b.v, line), a.prov === undefined ? null : a.prov, u);
      }
      return;
    }
    if (op === 'store' || op === 'load') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      a = intOk(p.a + idxVal(m, st.idx, line), line);
      if (op === 'store') m.store(p, a, st.val, line);
      else m.vars[st.dst] = { t: 'int', v: m.load(p, a, line), prov: null, u: false, ch: true };
      return;
    }
    if (op === 'fill') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      for (i = st.lo; i < st.hi; i++) m.store(p, intOk(p.a + i, line), st.val, line);
      return;
    }
    if (op === 'strcpy') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      if (st.field) p = fieldPtr(m, p, st.field, line)[0];
      var data = [];
      for (i = 0; i < st.text.length; i++) data.push(st.text.charCodeAt(i));
      data.push(0);
      for (i = 0; i < data.length; i++) m.store(p, p.a + i, data[i], line);
      return;
    }
    if (op === 'fstore') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      r = fieldPtr(m, p, st.field, line); q = r[0]; f = r[1];
      if (f.type === 'char' && f.count > 1) throw new PErr(line, 'array_field', st.field);
      var big = BigInt.asUintN(8 * f.size, BigInt(st.val));
      for (i = 0; i < f.size; i++) m.store(q, q.a + i, Number((big >> BigInt(8 * i)) & BigInt(255)), line);
      return;
    }
    if (op === 'fload') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      r = fieldPtr(m, p, st.field, line); q = r[0]; f = r[1];
      if (f.type === 'char' && f.count > 1) { m.vars[st.dst] = q; return; }
      var iv = readInt(m, q, f, line);
      if (iv !== null && (iv > BigInt(MAX_INT) || iv < -BigInt(MAX_INT))) throw new PErr(line, 'int_range');
      m.vars[st.dst] = intVar(iv === null ? null : Number(iv));
      return;
    }
    if (op === 'free') {
      p = getVar(m, st.ptr, line, 'ptr');
      m.ptrs.push(st.ptr);
      m.free(p, line);
      return;
    }
    if (op === 'print') {
      v = getVar(m, st.ptr, line);
      var text;
      if (st.field) {
        if (v.t !== 'ptr') throw new PErr(line, 'not_ptr', st.ptr);
        m.ptrs.push(st.ptr);
        r = fieldPtr(m, v, st.field, line); q = r[0]; f = r[1];
        text = f.type === 'char' && f.count > 1 ? readStr(m, q, line, st.ptr) : fmtInt(readInt(m, q, f, line));
      } else if (st.idx !== null) {
        if (v.t !== 'ptr') throw new PErr(line, 'not_ptr', st.ptr);
        m.ptrs.push(st.ptr);
        text = fmtChar(m.load(v, intOk(v.a + idxVal(m, st.idx, line), line), line));
      } else if (v.t === 'ptr') {
        m.ptrs.push(st.ptr);
        text = readStr(m, v, line, st.ptr);
      } else {
        text = v.ch ? fmtChar(v.v) : fmtInt(v.v, v.u);
      }
      m.prints.push({ line: line, text: text });
      return;
    }
    throw new PErr(line, 'syntax');
  }
  /* what the parity test compares with machine_model.signature */
  function signature(res) {
    if (res.error) return { error: res.error };
    return { result: res.result, steps: res.steps.map(function (s) {
      var mm = {};
      MACHINES.forEach(function (k) { mm[k] = { status: s.machines[k].status, access: s.machines[k].access }; });
      return { line: s.line, m: mm };
    }) };
  }

  window.Machine = { run: run, parse: parse, signature: signature, MACHINES: MACHINES,
    consts: { HEAP0: HEAP0, STACK_TOP: STACK_TOP, FAKE0: FAKE0, TAIL: TAIL } };
})();

/* the widget: pick or write a program, step through it, compare the three machines */
(function () {
  'use strict';
  var W = window.W, M = window.Machine, C = M.consts;
  var CW = 15, CH = 28, GAP = 30, LBL = 44;
  var LANE = { x86: 'm_x86', asan: 'm_asan', cap: 'm_cap' };
  var MATRIX_COL = { x86: 0, asan: 1, cap: 2 };

  function hx(n) { return '0x' + n.toString(16); }
  function segAt(sn, a) {
    for (var i = sn.segs.length - 1; i >= 0; i--) { var s = sn.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  }
  function objAt(sn, a) { var s = segAt(sn, a); return s && s.kind === 'obj' ? sn.objs[s.obj] : null; }
  function fieldName(o, off) {
    for (var i = 0; i < (o.fields || []).length; i++) { var f = o.fields[i]; if (off >= f.off && off < f.off + f.size) return f; }
    return null;
  }
  function place(o, off) {
    var f = fieldName(o, off);
    if (f) return o.name + '->' + f.name + (f.size > 1 && off !== f.off ? '[' + (off - f.off) + ']' : '');
    return o.name + '[' + off + ']';
  }
  /* where an address is, in words: b[0], freed a[16], a redzone, frame memory */
  function where(sn, kind, a) {
    var s = segAt(sn, a);
    if (!s) {
      if (a >= sn.heap_top && a < sn.heap_top + C.TAIL) return W.t(kind === 'asan' ? 'mc_w_rz' : 'mc_w_tail');
      return W.t('mc_w_outside');
    }
    if (s.kind === 'obj') {
      var o = sn.objs[s.obj], p = place(o, a - o.lo);
      return o.state === 'freed' ? W.t('mc_w_freed', { p: p }) : o.state === 'dead' ? W.t('mc_w_dead', { p: p }) : p;
    }
    return W.t('mc_w_' + (s.kind === 'hdr' ? 'hdr_' + kind : s.kind));
  }
  function fmtVal(sn, kind, v) {
    if (!v) return '';
    if (v.t === 'int') return v.v === null ? '?' : v.ch && v.v >= 32 && v.v < 127 ? "'" + String.fromCharCode(v.v) + "'" : String(v.v);
    return hx(v.a) + ' → ' + where(sn, kind, v.a);
  }
  function capText(sn, v) {
    var c = v.cap;
    if (!c.tag) return W.t('mc_cap_untagged', { a: hx(v.a) });
    var life = c.life === null ? W.t('mc_life_stack') : sn.objs[c.life].state === 'freed' ? W.t('mc_life_ended', { o: sn.objs[c.life].name })
      : W.t('mc_life_live', { o: sn.objs[c.life].name });
    return W.t('mc_cap', { a: hx(v.a), lo: hx(c.base), hi: hx(c.end), life: life });
  }
  function effectText(e, sn) {
    var o = e.obj, n = e.n;
    var at = o !== null && e.off !== null ? (function () {
      var ob = null;
      for (var i = sn.objs.length - 1; i >= 0; i--) if (sn.objs[i].name === o) { ob = sn.objs[i]; break; }
      return ob ? place(ob, e.off) : o + '[' + e.off + ']';
    })() : o;
    return W.t('mc_e_' + e.code, { at: at, o: o, n: n });
  }
  function stopText(st, legal) {
    if (st.kind === 'cause') return W.t(legal ? 'mc_s_refused' : 'mc_s_cause', { c: st.code, line: st.line });
    if (st.kind === 'asan') return W.t('mc_s_asan', { r: st.code, line: st.line });
    if (st.kind === 'libc') return st.code === 'heap' ? W.t('mc_s_libc_heap', { line: st.line }) : W.t('mc_s_libc', { m: st.code, line: st.line });
    return W.t('mc_s_unknown_' + st.code, { line: st.line });
  }
  function verdictTag(r, legal, final) {
    if (r.verdict === 'stopped') return ['caught', stopText(r.status, legal)];
    if (r.verdict === 'unknown') return ['limit', stopText(r.status)];
    if (!final || r.verdict === 'running') return ['plain', W.t('mc_running')];
    return r.verdict === 'missed' ? ['missed', W.t('mc_v_missed')] : ['done', W.t(legal ? 'mc_v_legal' : 'mc_v_clean')];
  }

  /* the memory strip in words, for a screen reader: every object and its state, this step's accesses, and on Capstone
     the capability the line used */
  function describe(sn, kind, ptrName) {
    var parts = [];
    sn.objs.forEach(function (o, i) {
      var later = sn.objs.slice(i + 1).some(function (x) { return x.where === o.where && x.lo === o.lo; });
      if (later) return;   /* a reused block: the new object stands where the old one was */
      parts.push(W.t('mc_d_obj', { o: o.name, n: o.hi - o.lo, a: hx(o.lo), s: W.t('mc_d_' + o.state) }));
    });
    var acc = sn.access || [], ok = acc.filter(function (a) { return a.ok; }), bad = acc.filter(function (a) { return !a.ok; });
    if (ok.length) parts.push(W.t(ok[0].write ? 'mc_t_writes' : 'mc_t_reads', { n: ok.length, at: where(sn, kind, ok[0].addr) }).replace(/\.$/, ''));
    /* a stop "outside the model" is not a refusal: nothing refused that access, the model stops following there */
    if (bad.length) parts.push(W.t(sn.status && sn.status.kind === 'unknown' ? 'mc_d_unknown' : 'mc_d_refused', { at: where(sn, kind, bad[0].addr) }));
    var pv = ptrName ? sn.vars[ptrName] : null;
    if (kind === 'cap' && pv && pv.t === 'ptr') parts.push(ptrName + ': ' + capText(sn, pv));
    return W.t('mc_strip_aria', { m: W.t(LANE[kind]) }) + (parts.length ? ': ' + parts.join('; ') : '') + '.';
  }

  /* one machine's memory at one step: the heap and the stack, a byte per cell */
  function strip(sn, kind, step, ptrName) {
    var regs = [];
    var heap = sn.segs.filter(function (s) { return s.lo < C.FAKE0; });
    if (heap.length) regs.push({ name: 'heap', lo: Math.min.apply(null, heap.map(function (s) { return s.lo; })), hi: sn.heap_top + C.TAIL });
    if (sn.stack_used) regs.push(kind === 'asan' ? { name: 'stack', lo: C.FAKE0, hi: sn.fake_top } : { name: 'stack', lo: sn.min_sp, hi: C.STACK_TOP });
    var x = 6, cols = {};
    regs.forEach(function (r, i) { r.x = x + LBL; x = r.x + (r.hi - r.lo) * CW + GAP; });
    var Wd = Math.max(x - GAP + 8, 200), top = 30, H = top + CH + 58;
    var s = W.svg('svg', { class: 'mem-svg mc-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
      'aria-label': describe(sn, kind, ptrName) });
    var hid = W.nextId('mch');
    s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      [W.svg('rect', { width: 2.5, height: 6, fill: 'var(--hatch)' })])]));
    function xOf(a) {
      for (var i = 0; i < regs.length; i++) if (a >= regs[i].lo && a <= regs[i].hi) return regs[i].x + (a - regs[i].lo) * CW;
      return null;
    }
    var acc = {};
    (sn.access || []).forEach(function (a) { acc[a.addr] = a.ok ? (acc[a.addr] === 'bad' ? 'bad' : 'ok') : 'bad'; });
    /* where the model stops following ("outside the model"), the access was not refused: drawn as the memory scenes
       draw it, an amber outline and a "?", never the red cross of a refusal */
    if (sn.status && sn.status.kind === 'unknown') Object.keys(acc).forEach(function (a) { if (acc[a] === 'bad') acc[a] = 'stop'; });
    regs.forEach(function (r) {
      s.appendChild(W.svg('text', { class: 'lbl', x: r.x - 6, y: top + CH / 2 + 4, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('mc_' + r.name) }));
      var runs = [], cur = null;
      for (var a = r.lo; a < r.hi; a++) {
        var sg = segAt(sn, a), cx = r.x + (a - r.lo) * CW;
        var k = !sg ? 'tail' : sg.kind, o = sg && sg.kind === 'obj' ? sn.objs[sg.obj] : null;
        var cls = 'cell', hatch = false;
        if (k === 'obj') { if (o.state === 'freed') hatch = true; if (o.state === 'dead') cls += ' mc-dead'; }
        else if (k === 'rz' || (k === 'tail' && kind === 'asan')) cls += ' mc-rz';
        else if (k === 'hdr' || k === 'frame' || k === 'ret') cls += ' other';
        else cls += ' outside';
        s.appendChild(W.svg('rect', { class: cls, x: cx + 1, y: top, width: CW - 2, height: CH, rx: 3 }));
        if (hatch) s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: cx + 1, y: top, width: CW - 2, height: CH, rx: 3 }));
        if (acc[a]) s.appendChild(W.svg('rect', { class: 'mc-acc ' + acc[a], x: cx + 1, y: top, width: CW - 2, height: CH, rx: 3 }));
        var v = sn.mem[a];
        if (v !== undefined && acc[a] !== 'bad' && acc[a] !== 'stop') {
          var ch = v === null ? '·' : v === 0 ? '∅' : v >= 32 && v < 127 ? String.fromCharCode(v) : '·';
          s.appendChild(W.svg('text', { class: 'cell-txt', x: cx + CW / 2, y: top + CH / 2, style: 'font-size:11px', text: ch }));
        }
        if (acc[a] === 'bad') s.appendChild(W.svg('path', { d: 'M' + (cx + 3.5) + ' ' + (top + 8) + 'l8 12m0 -12l-8 12', stroke: 'var(--refuse)', 'stroke-width': 2 }));
        if (acc[a] === 'stop') s.appendChild(W.svg('text', { class: 'cell-txt mc-stop-txt', x: cx + CW / 2, y: top + CH / 2, style: 'font-size:11px', text: '?' }));
        /* a run: consecutive bytes with one label */
        var key, label;
        if (k === 'obj') {
          var f = fieldName(o, a - o.lo);
          key = 'o' + o.id + (f ? f.name : '');
          label = (f ? o.name + '->' + f.name : o.name) + (o.state === 'freed' ? ' ✝' : o.state === 'dead' ? ' ↩' : '');
        } else {
          key = k + (sg ? sg.lo : '');
          label = W.t('mc_l_' + (k === 'hdr' ? 'hdr_' + kind : k === 'tail' && kind === 'asan' ? 'rz' : k));
        }
        if (cur && cur.key === key) cur.hi = a + 1;
        else { cur = { key: key, lo: a, hi: a + 1, label: label, obj: k === 'obj' }; runs.push(cur); }
      }
      var row = 0, lastEnd = -1e9;
      runs.forEach(function (u) {
        var x0 = r.x + (u.lo - r.lo) * CW, x1 = r.x + (u.hi - r.lo) * CW, w = x1 - x0;
        if (!u.obj && w < 3 * CW) return;
        var tw = u.label.length * 6.6;   /* 11px text */
        row = x0 + w / 2 - tw / 2 < lastEnd + 4 ? 1 - row : 0;
        if (row === 0) lastEnd = x0 + w / 2 + tw / 2;
        s.appendChild(W.svg('line', { x1: x0 + 2, x2: x1 - 2, y1: top + CH + 4, y2: top + CH + 4, stroke: u.obj ? 'var(--ink-2)' : 'var(--muted)', 'stroke-width': u.obj ? 1.5 : 1 }));
        s.appendChild(W.svg('text', { class: u.obj ? 'lbl' : 'addr', x: x0 + w / 2, y: top + CH + 17 + row * 13, 'text-anchor': 'middle', style: 'font-size:11px', text: u.label }));
      });
      var lastX = -1e9;
      runs.filter(function (u) { return u.obj; }).forEach(function (u) {
        var x0 = r.x + (u.lo - r.lo) * CW;
        if (x0 - lastX < 52) return;
        lastX = x0;
        s.appendChild(W.svg('text', { class: 'addr', x: x0, y: H - 4, style: 'font-size:11px', text: hx(u.lo) }));
      });
    });
    /* the capability (Capstone) or the address (x86-64) of the pointer this step used */
    var pv = ptrName ? sn.vars[ptrName] : null;
    if (pv && pv.t === 'ptr') {
      if (kind === 'cap' && pv.cap && pv.cap.tag) {
        var x0 = xOf(Math.max(pv.cap.base, regs[0] ? regs[0].lo : 0)), x1 = xOf(pv.cap.end);
        if (x0 === null) x0 = xOf(pv.a);
        if (x1 === null) x1 = x0 !== null ? x0 + CW : null;
        if (x0 !== null && x1 !== null) {
          var rev = pv.cap.life !== null && sn.objs[pv.cap.life].state === 'freed';
          s.appendChild(W.svg('path', { class: 'bracket' + (rev ? ' revoked' : ''), d: 'M' + (x0 + 1) + ' ' + (top - 2) + 'V' + (top - 9) + 'H' + (x1 - 1) + 'V' + (top - 2) }));
          s.appendChild(W.svg('text', { class: 'cap-lbl' + (rev ? ' revoked' : ''), x: x0 + 3, y: top - 13, style: 'font-size:11px',
            text: ptrName + ' [' + hx(pv.cap.base) + ', ' + hx(pv.cap.end) + ')' + (rev ? ' ' + W.t('revoked_word') : '') }));
        }
      } else {
        var px = xOf(pv.a);
        if (px !== null) {
          s.appendChild(W.svg('path', { class: 'probe', d: 'M' + (px + CW / 2 - 5) + ' ' + (top - 12) + 'L' + (px + CW / 2) + ' ' + (top - 4) + 'L' + (px + CW / 2 + 5) + ' ' + (top - 12) + 'Z' }));
          s.appendChild(W.svg('text', { class: 'addr', x: px + CW / 2 + 8, y: top - 6, style: 'font-size:11px', text: ptrName + (kind === 'cap' ? ' ' + W.t('mc_notag') : '') }));
        }
      }
    }
    var firstAcc = (sn.access || [])[0];
    if (firstAcc) { var fx = xOf(firstAcc.addr); if (fx !== null) s.setAttribute('data-focus', (fx / Wd).toFixed(4)); }
    else if (pv && pv.t === 'ptr') { var ax = xOf(pv.a); if (ax !== null) s.setAttribute('data-focus', (ax / Wd).toFixed(4)); }
    return s;
  }

  /* what happened on one machine at one step, in a sentence or two */
  function stepText(res, k, i, legal) {
    var step = res.steps[i], sn = step.machines[k], st = res.stmts.filter(function (x) { return x.line === step.line; })[0];
    var prev = i > 0 ? res.steps[i - 1].machines[k] : null;
    if (prev && prev.status) return W.t('mc_already', { line: prev.status.line });
    var parts = [], r = res.result[k];
    var v = st.dst ? sn.vars[st.dst] : null;
    if (st.op === 'malloc' || st.op === 'local') {
      var nm = st.dst || st.name, pv = sn.vars[nm], o = sn.objs[pv.obj];
      var reused = sn.objs.filter(function (x) { return x.id !== o.id && x.where === o.where && x.lo === o.lo && x.where === 'heap'; });
      /* the capability joins the allocation's sentence, so it does not open one in lower case */
      parts.push(W.t('mc_t_alloc', { v: nm, a: hx(pv.a), n: o.hi - o.lo }).replace(/\.$/, '') + (k === 'cap' ? ' · ' + capText(sn, pv) : '') + '.');
      if (reused.length) parts.push(W.t('mc_t_reused', { o: reused[reused.length - 1].name }));
    } else if (st.op === 'call') parts.push(W.t('mc_t_call', { f: st.name }));
    else if (st.op === 'ret') parts.push(W.t(k === 'cap' ? 'mc_t_ret_cap' : k === 'asan' ? 'mc_t_ret_asan' : 'mc_t_ret'));
    else if (st.op === 'struct') parts.push(W.t('mc_t_struct', { s: st.name }));
    else if (st.op === 'free' && !sn.status) parts.push(W.t('mc_t_free_' + k, { o: st.ptr }));
    else if (v && !sn.status) parts.push(st.dst + ' = ' + fmtVal(sn, k, v) + (k === 'cap' && v.t === 'ptr' ? ' · ' + capText(sn, v) : ''));
    var acc = sn.access || [], ok = acc.filter(function (a) { return a.ok; }).length;
    if (ok && st.op !== 'free') parts.push(W.t(acc[0].write ? 'mc_t_writes' : 'mc_t_reads', { n: ok, at: where(sn, k, acc[0].addr) }));
    r.effects.filter(function (e) { return e.line === step.line; }).forEach(function (e) { parts.push({ s: effectText(e, sn) }); });
    r.prints.filter(function (p) { return p.line === step.line; }).forEach(function (p) { parts.push(W.t('mc_t_prints', { t: p.text })); });
    if (sn.status && sn.status.line === step.line) parts.push({ s: stopText(sn.status, legal) });
    /* the effect and stop phrases are written to stand inside a table cell: here they open a sentence */
    return parts.map(function (t) {
      if (typeof t === 'object') t = t.s.charAt(0).toUpperCase() + t.s.slice(1);
      return /[.!?»”]$/.test(t) ? t : t + '.';
    }).join(' ');
  }

  /* what changed on each machine at this step, one short sentence each, for the live region */
  function announce(res, i, legal) {
    var step = res.steps[i], out = [];
    M.MACHINES.forEach(function (k) {
      var sn = step.machines[k], r = res.result[k], bits = [];
      if (i > 0 && res.steps[i - 1].machines[k].status) return;
      r.effects.filter(function (e) { return e.line === step.line; }).forEach(function (e) { bits.push(effectText(e, sn)); });
      if (sn.status && sn.status.line === step.line) bits.push(stopText(sn.status, legal));
      if (bits.length) out.push(W.t(LANE[k]) + ': ' + bits.join('; ') + '.');
    });
    return out.length ? out.join(' ') : W.t('mc_sr_quiet');
  }
  function show(el, on) { el.hidden = !on; el.style.display = on ? '' : 'none'; }   /* .mc-lanes sets display: flex */
  var KEY = 'machine-program';   /* W.store prefixes msih-: the reader's last program, on this device only */

  W.register('machine', function (root) {
    var E = W.EDU, presets = (E.machine || {}).presets || [];
    if (!presets.length) throw new Error('no machine presets');
    var f = W.shell(root, W.t('mc_title'), '<span class="model">' + W.t('model') + '</span>: ' + W.t('mc_foot_model') + ' · <span class="rec">' + W.t('recorded') + '</span>: ' + W.t('mc_foot_rec'));
    var titles = {};
    (E.catalog || []).forEach(function (r) { titles[r.program] = r; });
    var state = { preset: presets[0].program, code: presets[0].code, shrink: true, res: null, i: 0 };

    /* toolbar */
    var pickId = W.nextId('mc-pick');
    var pick = W.el('select', { id: pickId, class: 'mc-pick' });
    presets.forEach(function (p) {
      pick.appendChild(W.el('option', { value: p.program, text: p.program.slice(0, 2) + ' · ' + (titles[p.program] ? titles[p.program].title : p.program) }));
    });
    var own = W.el('option', { value: '', text: W.t('mc_own') });
    var editBtn = W.el('button', { type: 'button', class: 'btn', 'aria-expanded': 'false', text: W.t('mc_edit') });
    var shrinkId = W.nextId('mc-shrink');
    var shrink = W.el('input', { type: 'checkbox', id: shrinkId, checked: true });
    f.body.appendChild(W.el('div', { class: 'mc-bar' }, [
      W.el('label', { for: pickId, class: 'mc-lbl', text: W.t('mc_pick') }), pick, editBtn,
      W.el('label', { class: 'mc-check', for: shrinkId }, [shrink, ' ', W.t('mc_shrink')])]));
    var shrinkNote = W.el('p', { class: 'mc-note', hidden: true, text: W.t('mc_shrink_off') });
    f.body.appendChild(shrinkNote);

    /* editor */
    var taId = W.nextId('mc-code');
    var ta = W.el('textarea', { id: taId, class: 'mc-code', rows: 11, spellcheck: 'false', autocapitalize: 'off', autocomplete: 'off',
      autocorrect: 'off', 'aria-describedby': taId + '-help' });
    var runBtn = W.el('button', { type: 'button', class: 'btn primary', text: '▶ ' + W.t('mc_run') });
    var touch = false;
    try { touch = window.matchMedia('(pointer: coarse)').matches; } catch (e) { /* old browser */ }
    /* Run sits above the text, so a phone's keyboard does not hide it */
    var editor = W.el('div', { class: 'mc-editor', hidden: true }, [
      W.el('label', { for: taId, class: 'mc-lbl', text: W.t('mc_code') }),
      W.el('div', { class: 'controls mc-run' }, [runBtn]), ta,
      W.el('p', { id: taId + '-help', class: 'mc-help', html: W.t('mc_help') + (touch ? '' : ' ' + W.t('mc_help_keys')) })]);
    f.body.appendChild(editor);
    var err = W.el('p', { class: 'mc-err', role: 'alert', hidden: true, id: taId + '-err' });
    f.body.appendChild(err);

    /* listing and controls */
    var listing = W.el('pre', { class: 'src mc-listing', tabindex: '0', 'aria-label': W.t('mc_listing') });
    var narr = W.el('div', { class: 'narr mc-narr', 'aria-live': 'polite' });
    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var next = W.el('button', { class: 'btn primary', type: 'button', 'aria-label': W.t('next_step'), text: W.t('step') + ' →' });
    var end = W.el('button', { class: 'btn', type: 'button', text: W.t('mc_to_end') + ' ⇥' });
    var range = W.el('input', { type: 'range', min: 0, max: 0, value: 0, 'aria-label': W.t('mc_scrub') });
    var count = W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)' });
    var side = W.el('div', { class: 'mc-side' }, [W.el('div', { class: 'controls' }, [prev, next, end, range, count]), narr]);
    f.body.appendChild(W.el('div', { class: 'mc-grid' }, [listing, side]));

    /* lanes */
    var lanes = {};
    var laneBox = W.el('div', { class: 'mc-lanes' });
    M.MACHINES.forEach(function (k) {
      var tag = W.el('span', { class: 'tag plain' });
      var mem = W.el('div', { class: 'mem mc-mem' });
      var vars = W.el('table', { class: 'mc-vars' });
      var lane = W.el('section', { class: 'mc-lane mc-' + k, 'aria-label': W.t(LANE[k]) }, [
        W.el('div', { class: 'mc-lane-head' }, [W.el('b', { text: W.t(LANE[k]) }), tag, W.prov('model')]),
        W.el('p', { class: 'mc-ev' }),
        W.el('div', { class: 'mc-lane-body' }, [mem, W.el('div', { class: 'mc-vars-box' }, vars)])]);
      lanes[k] = { el: lane, tag: tag, mem: mem, vars: vars, ev: lane.querySelector('.mc-ev') };
      laneBox.appendChild(lane);
    });
    f.body.appendChild(laneBox);

    /* the verdicts */
    var verdicts = W.el('div', { class: 'mc-verdicts' });
    f.body.appendChild(verdicts);

    function isLegal() { return !!(state.preset && titles[state.preset] && titles[state.preset].kind === 'legal-c'); }
    function load(code) {
      state.code = code;
      var res = M.run(code, state.shrink);
      listing.innerHTML = '';
      var code_ = W.el('code');
      code.split('\n').forEach(function (l, i) { code_.appendChild(W.el('span', { class: 'ln', 'data-ln': i + 1, text: l || ' ' })); });
      listing.appendChild(code_);
      if (res.error) {
        err.hidden = false;
        err.textContent = W.t('mc_err_line', { line: res.error.line }) + ' ' + W.t('mc_err_' + res.error.key, { a: res.error.arg });
        state.res = null;
        show(laneBox, false); show(verdicts, false); narr.textContent = ''; range.max = 0; count.textContent = '';
        /* the program does not run: no transport, slider or empty narration left over; the editor is marked invalid */
        show(side, false);
        ta.setAttribute('aria-invalid', 'true'); ta.setAttribute('aria-describedby', taId + '-help ' + taId + '-err');
        [prev, next, end].forEach(function (b) { b.disabled = true; });
        var l = listing.querySelector('.ln[data-ln="' + res.error.line + '"]');
        if (l) l.classList.add('hl-bad');
        return;
      }
      err.hidden = true; show(laneBox, true); show(verdicts, true); show(side, true);
      ta.removeAttribute('aria-invalid'); ta.setAttribute('aria-describedby', taId + '-help');
      state.res = res;
      range.max = res.steps.length - 1;
      go(0);
      drawVerdicts();
    }
    function go(n) {
      var res = state.res;
      if (!res) return;
      state.i = Math.max(0, Math.min(res.steps.length - 1, n));
      var i = state.i, step = res.steps[i], last = i === res.steps.length - 1, legal = isLegal();
      listing.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      var anyStop = M.MACHINES.some(function (k) { var s = step.machines[k].status; return s && s.line === step.line; });
      var l = listing.querySelector('.ln[data-ln="' + step.line + '"]');
      if (l) {
        l.classList.add(anyStop ? 'hl-bad' : 'hl');
        var lh = l.offsetHeight || 20;
        listing.scrollTop = Math.max(0, Math.round((l.offsetTop - listing.clientHeight / 2) / lh) * lh);
      }
      narr.innerHTML = '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: res.steps.length }) + ' · ' + W.t('mc_line', { n: step.line }) }));
      narr.appendChild(W.el('code', { text: state.code.split('\n')[step.line - 1].trim() }));
      narr.appendChild(W.el('span', { class: 'sr-only', text: ' ' + announce(res, i, legal) }));
      M.MACHINES.forEach(function (k) {
        var sn = step.machines[k], L = lanes[k];
        var r = { verdict: sn.status ? (sn.status.kind === 'unknown' ? 'unknown' : 'stopped') : last ? res.result[k].verdict : 'running',
          status: sn.status };
        var t = verdictTag(r, legal, last);
        L.tag.className = 'tag ' + t[0]; L.tag.textContent = t[1];
        L.ev.textContent = stepText(res, k, i, legal);
        L.mem.innerHTML = '';
        L.mem.appendChild(strip(sn, k, step, sn.ptrs[0]));
        W.focusScroll(L.mem);
        L.vars.innerHTML = '';
        var names = Object.keys(sn.vars);
        if (!names.length) L.vars.appendChild(W.el('tr', null, W.el('td', { class: 'mc-none', text: W.t('mc_novars') })));
        names.forEach(function (nm) {
          var v = sn.vars[nm];
          L.vars.appendChild(W.el('tr', null, [W.el('th', { scope: 'row', text: nm }),
            W.el('td', { text: k === 'cap' && v.t === 'ptr' ? capText(sn, v) + ' → ' + where(sn, k, v.a) : fmtVal(sn, k, v) })]));
        });
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + res.steps.length;
      range.setAttribute('aria-valuetext', W.t('step_n', { n: i + 1, of: res.steps.length }));
      /* a button that disables itself must not take the keyboard focus with it */
      var had = document.activeElement;
      prev.disabled = i === 0; next.disabled = last; end.disabled = last;
      if (had && had.disabled && (had === prev || had === next || had === end)) (last ? prev : next).focus();
    }
    function drawVerdicts() {
      var res = state.res, legal = isLegal();
      verdicts.innerHTML = '';
      var row = state.preset ? (E.matrix || []).filter(function (x) { return x.prog === state.preset; })[0] : null;
      verdicts.appendChild(W.el('p', { class: 'outcome-title', text: W.t('mc_verdicts') }));
      var list = W.el('div', { class: 'mc-vlist' + (row ? ' with-rec' : '') });
      M.MACHINES.forEach(function (k) {
        var r = res.result[k], t = verdictTag(r, legal, true);
        var model = W.el('div', { class: 'mc-vcell' }, [W.el('span', { class: 'mc-vh' }, [W.t('mc_th_model') + ' ', W.prov('model')]),
          W.el('span', { class: 'tag ' + t[0], text: t[1] })]);
        if (r.verdict === 'missed') model.appendChild(W.el('ul', { class: 'mc-eff' }, r.effects.map(function (e) {
          return W.el('li', { text: W.t('mc_line', { n: e.line }) + ': ' + effectText(e, res.steps[res.steps.length - 1].machines[k]) });
        })));
        if (r.prints.length) model.appendChild(W.el('div', { class: 'mc-prints', text: W.t('mc_printed') + ' ' + r.prints.map(function (p) { return p.text; }).join(' · ') }));
        var cells = [W.el('b', { class: 'mc-vm', text: W.t(LANE[k]) }), model];
        if (row) {
          var c = row.cells[MATRIX_COL[k]];
          var recStop = !!c && (c.kind === 'caught' || (c.kind === 'legal' && c.cause !== undefined));
          var same = c && recStop === (r.verdict === 'stopped') &&
            (!recStop || (k === 'cap' ? c.cause === r.status.code : k === 'asan' ? c.report === r.status.code : !!c.libc));
          cells.push(W.el('div', { class: 'mc-vcell' }, [W.el('span', { class: 'mc-vh' }, [W.t('mc_th_rec') + ' ', W.prov('rec')])].concat(c ? [
            W.el('span', { class: 'tag ' + c.cls, text: c.text }),
            W.el('span', { class: 'mc-agree ' + (same ? 'yes' : 'no'), text: same ? '✓ ' + W.t('mc_agree') : '✗ ' + W.t('mc_differ') })]
            : [W.el('span', { class: 'tag plain', text: W.t('pending') })])));
        }
        list.appendChild(W.el('div', { class: 'mc-vrow' }, cells));
      });
      verdicts.appendChild(list);
      if (row) verdicts.appendChild(W.el('p', { class: 'mc-note', text: W.t(state.shrink ? 'mc_rec_note' : 'mc_rec_note_off', { p: state.preset.slice(0, 2) }) }));
    }

    pick.addEventListener('change', function () {
      var p = presets.filter(function (x) { return x.program === pick.value; })[0];
      if (!p) return;
      if (own.parentNode) own.parentNode.removeChild(own);
      state.preset = p.program; ta.value = p.code; load(p.code);
      W.store.set(KEY, { preset: p.program });
    });
    editBtn.addEventListener('click', function () {
      var open = editor.hidden;
      editor.hidden = !open; editBtn.setAttribute('aria-expanded', open ? 'true' : 'false');
      if (open) { ta.value = state.code; ta.focus(); }
    });
    runBtn.addEventListener('click', function () {
      var p = presets.filter(function (x) { return x.program === state.preset; })[0];
      if (!p || ta.value !== p.code) {
        state.preset = null;
        if (!own.parentNode) pick.appendChild(own);
        pick.value = '';
      }
      load(ta.value);
      W.store.set(KEY, state.preset ? { preset: state.preset } : { code: ta.value });
    });
    /* a draft is kept as it is typed, so a reload does not lose it */
    ta.addEventListener('input', function () {
      var same = presets.filter(function (x) { return x.code === ta.value; })[0];
      W.store.set(KEY, same ? { preset: same.program } : { code: ta.value });
    });
    ta.addEventListener('keydown', function (e) { if (e.key === 'Enter' && (e.ctrlKey || e.metaKey)) { e.preventDefault(); runBtn.click(); } });
    shrink.addEventListener('change', function () {
      state.shrink = shrink.checked; shrinkNote.hidden = shrink.checked;
      if (state.res || state.code) load(state.code);
    });
    prev.addEventListener('click', function () { go(state.i - 1); });
    next.addEventListener('click', function () { go(state.i + 1); });
    end.addEventListener('click', function () { go(state.res ? state.res.steps.length - 1 : 0); });
    range.addEventListener('input', function () { go(+range.value); });
    f.shell.addEventListener('keydown', function (e) {
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName)) return;
      if (e.key === 'ArrowRight') { go(state.i + 1); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { go(state.i - 1); e.preventDefault(); }
    });
    window.addEventListener('resize', function () { M.MACHINES.forEach(function (k) { W.focusScroll(lanes[k].mem); }); });
    /* the last program this reader ran here: a course program by name, or the text of their own */
    var saved = W.store.get(KEY, null);
    if (saved && typeof saved.code === 'string' && saved.code.length < 5000) {
      state.preset = null; state.code = saved.code;
      pick.appendChild(own); pick.value = '';
      editor.hidden = false; editBtn.setAttribute('aria-expanded', 'true');
    } else if (saved && presets.some(function (x) { return x.program === saved.preset; })) {
      var sp = presets.filter(function (x) { return x.program === saved.preset; })[0];
      state.preset = sp.program; state.code = sp.code; pick.value = sp.program;
    }
    ta.value = state.code;
    load(state.code);
  });
})();

/* ---- runit.js ---- */
/* runit.js: "Run it yourself": run a recorded program image in the in-browser emulator (emu/emu.js, a Web Worker),
   with an argument of the reader's choice, and show its output, exit status, fault line, the refused instruction and
   the capability it went through. With no argument (as recorded) the result is compared with the QEMU record. */
(function () {
  'use strict';
  var W = window.W;
  var TIMEOUT_S = 20;   /* the worker is stopped if it does not answer: the instruction limit ends a run long before */

  function label(E, name) {
    var n = name.slice(0, 2), fixed = /-fixed$/.test(name);
    if (name === '11-over-read') return W.t('emu_p11');
    var row = (E.catalog || []).filter(function (r) { return r.program.slice(0, 2) === n; })[0];
    return fixed ? W.t('emu_fixed', { n: n }) : n + ' · ' + (row ? row.title : name);
  }

  /* what the run shares with the record: the parts the build's gate compares, as the record parser reads them */
  function against(rec, r) {
    var diff = [];
    if (r.status !== rec.rc) diff.push(W.t('emu_d_status'));
    var lines = r.stdout.split('\n').filter(function (l) { return /^EDU_(READY|SURVIVED|OK):/.test(l); });
    if (lines.join('\n') !== rec.edu.join('\n')) diff.push(W.t('emu_d_lines'));
    var f = rec.faults[0], g = r.fault && r.faultLine ? r.fault : null;
    if (!!f !== !!g || (f && (f.cause !== r.cause || f.offset !== g.offset || f.address !== g.address))) diff.push(W.t('emu_d_fault'));
    return diff;
  }

  /* W.emuRun(job): run a recorded image in a worker shared by every caller on the page (the memory scenes), one job at a
     time. job = {name, args, mutant?}; resolves to the worker's answer ({result} or {error}). */
  var shared = null, queue = [], busyJob = null, sseq = 0;
  function pump() {
    if (busyJob || !queue.length) return;
    busyJob = queue.shift();
    var X = W.EDU.emu;
    try {
      if (location.protocol === 'file:') throw new Error(W.t('emu_needs_http'));
      if (!shared) {
        shared = new Worker(X.dir + 'emu/emu.js');
        shared.onmessage = function (e) { if (busyJob && e.data.id === busyJob.job.id) finish(e.data); };
        shared.onerror = function (e) { finish({ error: e.message || 'worker error' }); };
      }
      busyJob.timer = setTimeout(function () { if (shared) { shared.terminate(); shared = null; } finish({ error: W.t('emu_timeout', { s: TIMEOUT_S }) }); }, TIMEOUT_S * 1000);
      shared.postMessage(busyJob.job);
    } catch (e) { finish({ error: String(e.message || e) }); }
  }
  function finish(msg) {
    var b = busyJob;
    busyJob = null;
    if (b) { clearTimeout(b.timer); b.resolve(msg); }
    pump();
  }
  W.emuRun = function (job) {
    return new Promise(function (resolve) {
      queue.push({ job: Object.assign({ id: 's' + (++sseq) }, job), resolve: resolve });
      pump();
    });
  };

  W.register('emu', function (root, only) {
    var E = W.EDU, X = E.emu;
    if (!X) throw new Error('no emulator data');
    var names = only ? [only] : X.programs;
    var uid = W.nextId('emu');
    var f = W.shell(root, W.t('emu_title'), '<span class="emu-word">' + W.t('emulated') + '</span>: ' + W.t('emu_badge_note'));
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', f.head.querySelector('.w-title').id);

    var sel = W.el('select', { id: uid + '-pick', class: 'emu-pick' });
    function opt(n) { return W.el('option', { value: n, text: label(E, n) }); }
    if (only) sel.appendChild(opt(only));
    else {
      var bugs = W.el('optgroup', { label: W.t('emu_group_bugs') }), fixed = W.el('optgroup', { label: W.t('emu_group_fixed') });
      names.forEach(function (n) { (/-fixed$/.test(n) ? fixed : bugs).appendChild(opt(n)); });
      sel.appendChild(bugs); sel.appendChild(fixed);
    }
    var arg = W.el('input', { type: 'text', id: uid + '-arg', class: 'emu-arg', maxlength: '200', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': uid + '-hint' });
    var argLabel = W.el('label', { for: uid + '-arg' });
    var hint = W.el('p', { id: uid + '-hint', class: 'emu-hint' });
    var argBox = W.el('div', { class: 'emu-field' }, [argLabel, arg]);
    var run = W.el('button', { class: 'btn primary', type: 'button' });
    run.appendChild(W.el('span', { 'aria-hidden': 'true', text: '▶' }));
    run.appendChild(document.createTextNode(' ' + W.t('emu_run')));
    var form = W.el('div', { class: 'emu-form' }, [
      W.el('div', { class: 'emu-field' }, [W.el('label', { for: uid + '-pick', text: W.t('emu_program') }), sel]), argBox, run]);
    f.body.appendChild(form);
    f.body.appendChild(hint);
    var said = W.el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });   /* filled on Run and on another program */
    var result = W.el('div', { class: 'emu-result', hidden: true });
    f.body.appendChild(said);
    f.body.appendChild(result);

    function syncArg() {
      var a = X.args[sel.value];
      argBox.hidden = !a;
      if (a) {
        argLabel.textContent = W.t(a.label);
        arg.placeholder = a['default'];
        hint.textContent = W.t('emu_arg_hint', { def: spell(a['default']) });
      } else hint.textContent = W.t('emu_noarg');
    }
    /* a default that is one letter repeated is said as a count ("23 letters A"): read out, a run of 23 A's is one long
       word or 23 letters with no count, and the lab asks for 15, 16 and 23 of them */
    function spell(d) {
      var m = /^(.)\1{4,}$/.exec(d);
      if (!m) return d;
      var n = d.length, ru = document.documentElement.lang === 'ru';
      var form = !ru ? '' : n % 10 === 1 && n % 100 !== 11 ? '_1' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? '_2' : '_5';
      return W.t('emu_def_run' + form, { n: n, c: m[1] });
    }
    /* another program: its own (empty) argument, and no result left over from the previous one; the field's change
       is said, since it may be renamed or gone */
    sel.addEventListener('change', function () {
      arg.value = ''; result.hidden = true; result.innerHTML = ''; syncArg();
      var a = X.args[sel.value];
      said.textContent = a ? W.t('emu_said_arg', { l: W.t(a.label) }) : W.t('emu_noarg');
    });
    /* Enter in the argument runs, as in a form */
    arg.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run.click(); } });
    syncArg();

    var worker = null, pending = null, seq = 0;
    function getWorker() {
      if (worker) return worker;
      worker = new Worker(X.dir + 'emu/emu.js');
      worker.onmessage = function (e) { if (pending && e.data.id === pending.id) pending.done(e.data); };
      worker.onerror = function (e) { if (pending) pending.done({ error: e.message || 'worker error' }); };
      return worker;
    }
    function busy(on) {
      run.setAttribute('aria-disabled', on ? 'true' : 'false');
      root.classList.toggle('emu-busy', on);
    }
    run.addEventListener('click', function () {
      if (pending) return;
      said.textContent = '';
      var name = sel.value, a = X.args[name], text = a ? arg.value : '';
      var args = text === '' ? [] : [text];
      var job = { id: ++seq, name: name, args: args };
      var cap = root.getAttribute('data-max-insns');   /* set only by the tests, to reach the instruction limit */
      if (cap) job.maxInsns = +cap;
      busy(true);
      var timer = null;
      pending = { id: job.id, done: function (msg) {
        clearTimeout(timer); pending = null; busy(false);
        show(name, args, msg);
      } };
      try {
        if (location.protocol === 'file:') throw new Error('file');
        getWorker().postMessage(job);
      } catch (e) {
        pending.done({ error: W.t('emu_needs_http') });
        return;
      }
      timer = setTimeout(function () {
        if (worker) { worker.terminate(); worker = null; }
        if (pending) pending.done({ error: W.t('emu_timeout', { s: TIMEOUT_S }) });
      }, TIMEOUT_S * 1000);
    });

    function row(k, v) { return [W.el('dt', { text: k }), W.el('dd', {}, v)]; }
    function render(name, args, msg) {
      result.innerHTML = '';
      result.hidden = false;
      var prog = label(E, name);
      if (msg.error) {
        result.appendChild(W.el('p', { class: 'emu-verdict' }, [W.el('span', { class: 'tag limit', text: W.t('emu_v_error') })]));
        result.appendChild(W.el('p', { text: msg.error }));
        said.textContent = prog + ': ' + W.t('emu_v_error') + '.';
        return;
      }
      var r = msg.result, verdict, cls;
      if (r.kind === 'fault') { verdict = W.t('emu_v_fault', { cause: r.cause }); cls = 'caught'; }
      else if (r.kind === 'exit') { verdict = W.t('emu_v_exit', { status: r.status }); cls = 'done'; }
      else if (r.kind === 'limit') { verdict = W.t('emu_v_limit'); cls = 'limit'; }
      else if (r.kind === 'unmodelled') { verdict = W.t('emu_v_unmodelled'); cls = 'limit'; }
      else { verdict = W.t('emu_v_error'); cls = 'limit'; }
      var badges = W.el('p', { class: 'emu-verdict' }, [W.el('span', { class: 'prov emu', text: W.t('emulated') }), ' ',
        W.el('span', { class: 'tag ' + cls, text: verdict })]);
      result.appendChild(badges);
      var rec = X.records[name];
      var claim = W.el('p', { class: 'emu-claim' });
      if (!args.length && rec && (r.kind === 'fault' || r.kind === 'exit')) {
        var d = against(rec, r);
        claim.appendChild(W.el('span', { class: 'prov ' + (d.length ? 'model' : 'rec'), text: W.t('recorded') }));
        claim.appendChild(document.createTextNode(' ' + (d.length ? W.t('emu_differs', { what: d.join(', ') }) : W.t('emu_match')) + ' '));
        claim.appendChild(W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + rec.src, text: W.t('emu_record') }));
      } else if (args.length) claim.textContent = W.t('emu_noclaim');
      if (claim.childNodes.length) result.appendChild(claim);
      if (r.kind === 'limit') result.appendChild(W.el('p', { text: W.t('emu_limit_note', { n: r.maxInsns.toLocaleString(document.documentElement.lang) }) }));
      if (r.kind === 'unmodelled' || r.kind === 'error') result.appendChild(W.el('p', { text: W.t('emu_unmodelled_note', { what: r.message || '' }) }));
      var lines = r.out.replace(/\n$/, '').split('\n').filter(function (l, i, a) { return l !== '' || a.length > 1; });
      if (r.status !== null) lines.push('exit status ' + r.status);
      if (r.faultLine) lines.push(r.faultLine);
      if (lines.length) {
        var pre = W.logPre(lines);
        pre.setAttribute('aria-label', W.t('emu_out'));
        pre.setAttribute('tabindex', '0');
        result.appendChild(pre);
      }
      if (r.fault && r.faultLine) {
        var fl = r.fault, dl = W.el('dl', { class: 'emu-facts' });
        var where = W.t('emu_insn_at', { link: fl.link, sym: fl.symbol || '?', off: fl.offset });
        row(W.t('emu_insn'), [W.el('code', { text: fl.insn }), ' ' + where]).forEach(function (n) { dl.appendChild(n); });
        if (fl.access) {
          row(W.t('emu_access'), W.t('emu_access_val', { kind: W.t(fl.access.kind === 'store' ? 'emu_store' : 'emu_load'), size: fl.access.size, addr: fl.address }))
            .forEach(function (n) { dl.appendChild(n); });
          var c = fl.cap;
          var cv = c.tag ? W.t('emu_cap_val', { cursor: c.cursor, base: c.base, end: c.end, len: c.length, life: W.t(c.live ? 'emu_live' : 'emu_ended') })
            : W.t('emu_noncap', { val: c.value });
          row(W.t('emu_cap', { reg: fl.access.reg }), cv).forEach(function (n) { dl.appendChild(n); });
        }
        result.appendChild(dl);
      }
      result.appendChild(W.el('p', { class: 'cite', text: W.t('emu_stats', { insns: r.insns.toLocaleString(document.documentElement.lang), ms: r.ms }) }));
      said.textContent = prog + ': ' + verdict + (r.status !== null && r.kind !== 'exit' ? ', ' + W.t('emu_status', { status: r.status }) : '') + '.';   /* an exit verdict already says its status */
    }
    function show(name, args, msg) {
      render(name, args, msg);
      root.setAttribute('data-runs', String(+(root.getAttribute('data-runs') || 0) + 1));   /* the tests wait on it */
    }
  });
})();

/* ---- scene.js ---- */
/* scene.js: the memory scenes of Chapters 1 to 4, one in each program's section. A program's memory, 8 bytes to a row (glibc's size fields are 8 bytes,
   ASan's shadow has one byte per 8), drawn as offsets from one object (the anchor), one machine at a time, with every
   machine's outcome in a line under the drawing.

   Every byte, layout and verdict comes from the capability machine's model (js/machine.js, which the build checks
   against the records): the scene runs the program's preset, with the reader's value put in (EDU.scenes, from
   site-src/scenes.py), and plays it statement by statement, and the statement the value changes byte by byte. It adds
   no rule of its own. Where a run of that case exists (EDU.scenes[p].records), the outcome shown is the record's,
   badged RECORDED; the build has checked that the record and the model agree, or that the model does not follow the
   program that far, or that the case is a listed disagreement, which the scene then states. Elsewhere: MODEL.

   The page writes "widget scene PROGRAM [QUIZ]". The scene stays folded until the program's answer is on the page:
   its quiz answered, or (gate "fold") its record fold opened. ASan and Capstone stay covered until the reader has
   checked their prediction for this program in its row (the predict widget just below the scene), or asks to see them ("Show anyway",
   shared with the covered sections below the row, gate.js): nothing about their outcome is in the page before that. */
(function () {
  'use strict';
  var W = window.W, M = window.Machine;
  var ROW = 8;
  var REPO = 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/';
  var MS = { x86: 'm_x86', asan: 'm_asan', cap: 'm_cap' };
  var MCOL = { x86: 0, asan: 1, cap: 2 };
  var KINDS = ['x86', 'asan', 'cap'];

  function segAt(sn, a) {
    for (var i = sn.segs.length - 1; i >= 0; i--) { var s = sn.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  }
  function fieldAt(o, off) {
    for (var i = 0; i < (o.fields || []).length; i++) { var f = o.fields[i]; if (off >= f.off && off < f.off + f.size) return f; }
    return null;
  }
  /* what the model's layout has at address a: a region key and, for an object, the object (and its field) */
  function region(sn, k, a) {
    var s = segAt(sn, a);
    if (s) {
      var o = s.obj !== null && s.obj !== undefined ? sn.objs[s.obj] : null;
      if (s.kind === 'obj') return { key: 'obj', o: o, f: fieldAt(o, a - o.lo) };
      if (s.kind === 'spare') return { key: 'spare', o: o };
      if (s.kind === 'rz') return { key: 'rz' };
      if (s.kind === 'hdr') return { key: k === 'x86' ? 'size' : k === 'cap' ? 'alloc' : 'rz' };
      if (s.kind === 'frame') return { key: 'frame', fn: (sn.frames[s.frame] || {}).name };
      if (s.kind === 'ret') return { key: 'ret', fn: (sn.frames[s.frame] || {}).name };
      return { key: 'other' };
    }
    if (a >= sn.heap_top && a < sn.heap_top + M.consts.TAIL) {
      if (k === 'asan') return { key: 'rz' };                        /* the model: ASan poisons the heap past the last block */
      if (k === 'x86') return { key: a < sn.heap_top + 8 ? 'next' : 'nextb' };   /* glibc: the next block starts with its size field */
      return { key: 'free' };
    }
    return { key: 'outside' };
  }
  function regKey(r) { return r.key === 'obj' ? 'o' + r.o.id + (r.f ? '.' + r.f.name : '') : r.key === 'frame' ? 'f' + r.fn : r.key; }

  W.register('scene', function (root, arg) {
    var E = W.EDU, parts = (arg || '').split(/\s+/), P = parts[0], quizId = parts[1] || null;
    var SP = ((E.scenes || {}).scenes || {})[P], FACTS = (E.scenes || {}).facts || {};
    if (!SP) throw new Error('scene: no spec for ' + P);
    var CK = SP.control.kind, VALUED = CK !== 'steps';
    var NAME = function (n) { return SP.names[n] || n; };
    var srcLines = E.sources_html[P], srcPlain = E.sources[P].split('\n');
    var num = /^(count|length|index)$/.test(CK);
    var recV = SP.rec;   /* the recorded value, per machine */

    /* the note on how to read a scene is in full under program 01's, folded under the others */
    var f = W.shell(root, W.t('sc_title'), P === '01-heap-overflow' ? W.t('sc_foot') : '<details><summary>' + W.t('sc_foot_sum') + '</summary>' + W.t('sc_foot') + '</details>');
    /* a heading, so heading navigation stops at the scene (it jumped from the program's h2 to its Capstone h3) */
    f.head.querySelector('.w-title').setAttribute('role', 'heading'); f.head.querySelector('.w-title').setAttribute('aria-level', '3');
    root.classList.add('scene-closed');
    var body = W.el('div', { class: 'sc' });
    var built = false;
    function open(ev) {
      if (built) return;
      built = true;
      var fromGate = !!gate.parentNode;
      if (fromGate) gate.parentNode.removeChild(gate);
      root.classList.remove('scene-closed');
      f.body.appendChild(body);
      build();
      if (ev && ev.type === 'click') (ctl || playBtn).focus();
      /* opened by an answer or a button: said once, where it starts (it does not play by itself after keyboard use) */
      if (fromGate) setTimeout(function () { live.textContent = W.t('sc_opened', { n: last() + 1 }); }, 60);
    }
    var gate = W.el('div', { class: 'sc-gate' }, [W.el('p', { text: W.t(SP.gate.fold ? 'sc_gate_fold' : 'sc_gate') }),
      W.el('button', { class: 'btn', type: 'button', text: W.t('sc_gate_btn'), on: { click: open } })]);
    /* the answer that opens the scene: the quiz, or the record fold just above it */
    var quiz = quizId ? document.querySelector('.quiz[data-quiz="' + quizId + '"]') : null;
    var reveal = quiz && quiz.querySelector('.reveal');
    var fold = null;
    if (SP.gate.fold) for (var pv = root.previousElementSibling; pv; pv = pv.previousElementSibling) {
      if (pv.tagName === 'DETAILS') { fold = pv; break; }
      if (/^H[23]$/.test(pv.tagName)) break;
    }
    var FOLD_KEY = 'scene-fold-' + P;
    if (reveal && reveal.hidden) {
      f.body.appendChild(gate);
      new MutationObserver(function () { if (!reveal.hidden) open(); }).observe(reveal, { attributes: true, attributeFilter: ['hidden'] });
    } else if (fold && !fold.open && !W.store.get(FOLD_KEY, false)) {
      f.body.appendChild(gate);
      fold.addEventListener('toggle', function () { if (fold.open) { W.store.set(FOLD_KEY, true); open(); } });
    }

    /* ---- state and the model ---- */
    var state = { v: recV.x86, frame: 0, sel: 'x86', shown: false, playing: null, data: null };
    function compute(v) {
      var code = SP.codes[String(v)];
      if (code === undefined) throw new Error('scene ' + P + ': no program for ' + v);
      var res = M.run(code, true);
      if (res.error) throw new Error('scene ' + P + ': model error ' + JSON.stringify(res.error));
      var mach = {};
      KINDS.forEach(function (k) {
        var steps = res.steps.map(function (s) { return s.machines[k]; }), last = steps[steps.length - 1];
        var anc = null;
        last.objs.forEach(function (o) { if (anc === null && o.name === SP.anchor) anc = o; });
        if (!anc) throw new Error('scene ' + P + ': no ' + SP.anchor + ' on ' + k);
        var stopAt = -1;
        steps.forEach(function (sn, i) { if (stopAt < 0 && sn.status) stopAt = i; });
        mach[k] = { steps: steps, base: anc.lo, stopAt: stopAt, result: res.result[k], view: view(k, last, anc.lo) };
      });
      return { v: v, res: res, m: mach };
    }
    /* the rows drawn: the spec's fixed range, or every segment of this machine's layout (clamped) */
    function view(k, sn, base) {
      if (SP.view) return [SP.view[0], SP.view[1]];
      var lo = 0, hi = 16;
      sn.segs.forEach(function (s) { lo = Math.min(lo, s.lo - base); hi = Math.max(hi, s.hi - base); });
      if (sn.segs.some(function (s) { return s.lo < M.consts.FAKE0; }) && sn.heap_top - base < 256) hi = Math.max(hi, sn.heap_top - base + 8);
      lo = Math.floor(lo / ROW) * ROW; hi = Math.ceil(hi / ROW) * ROW;
      if (SP.clamp) { lo = Math.max(lo, SP.clamp[0]); hi = Math.min(hi, SP.clamp[1]); }
      return [lo, hi];
    }
    function visible() { return state.shown ? KINDS : ['x86']; }
    /* the frames: one per statement, and the statement the control changes one per byte */
    function frames() {
      var d = state.data, out = [];
      d.res.steps.forEach(function (s, i) {
        var n = 0;
        if (SP.focus !== null && s.line === SP.focus) visible().forEach(function (k) { n = Math.max(n, d.m[k].steps[i].access.length); });
        if (n > 1) for (var j = 1; j <= n; j++) out.push({ i: i, j: j });
        else out.push({ i: i, j: null });
      });
      out.push({ i: d.res.steps.length - 1, j: null, end: true });
      return out;
    }
    function last() { return frames().length - 1; }
    function keyStep() {
      var st = state.data.res.steps, i = st.length - 1;
      st.forEach(function (s, x) { if (s.line === SP.key) i = x; });
      return i;
    }
    /* one machine at one frame */
    function at(k, fr) {
      var F = frames()[Math.max(0, Math.min(fr, last()))], mk = state.data.m[k];
      var i = F.i, j = F.j, frozen = mk.stopAt >= 0 && i > mk.stopAt;
      if (frozen) { i = mk.stopAt; j = null; }
      /* the end draws the moment that matters: where the machine stopped, else the statement with the bug */
      if (F.end) { i = mk.stopAt >= 0 ? mk.stopAt : keyStep(); j = null; frozen = mk.stopAt >= 0; }
      var sn = mk.steps[i], prev = i > 0 ? mk.steps[i - 1] : null;
      var acc = sn.access, shown = j === null ? acc : acc.slice(0, j);
      var bad = -1;
      acc.forEach(function (a, x) { if (bad < 0 && !a.ok) bad = x; });
      /* stopped: at an earlier statement, or at this one once its refused access (or, without one, the whole statement) is shown */
      var stopped = frozen || (mk.stopAt === i && (j === null || (bad >= 0 && j > bad)));
      var mem = sn.mem;
      if (j !== null) {
        mem = Object.assign({}, prev ? prev.mem : {});
        shown.forEach(function (a) { if (a.ok && a.write) mem[a.addr] = sn.mem[a.addr]; });
      }
      return { k: k, mk: mk, sn: sn, i: i, j: j, stmt: state.data.res.stmts[i], shown: shown, bad: stopped && bad >= 0 ? acc[bad] : null,
        cur: !frozen && shown.length ? shown[shown.length - 1] : null, stopped: stopped, frozen: frozen, end: !!F.end, mem: mem };
    }

    /* ---- words ---- */
    function cLine(modelLine) { return SP.src[String(modelLine)]; }
    function place(k, sn, a) {
      var mk = state.data.m[k], r = region(sn, k, a), an = NAME(SP.anchor);
      if (r.key === 'obj') {
        var o = r.o, off = a - o.lo, nm = NAME(o.name);
        if (r.f) return nm + '->' + r.f.name + (r.f.size > 1 && off !== r.f.off ? '[' + (off - r.f.off) + ']' : '');
        return nm + '[' + off + ']';
      }
      var d = a - mk.base;
      return an + (d < 0 ? '−' + (-d) : '+' + d);
    }
    function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
    function why(c) { var s = W.t('sc_why_' + c); return s === 'sc_why_' + c ? '' : s; }
    function stopSentence(A) {
      var st = A.sn.status, at = A.bad ? place(A.k, A.sn, A.bad.addr) : null;
      if (st.kind === 'cause') return W.t(at ? 'sc_s_cause' : 'sc_s_cause_free', { at: at, c: st.code, why: why(st.code) });
      if (st.kind === 'asan') return W.t(at ? 'sc_s_asan' : 'sc_s_asan_free', { at: at, r: st.code });
      if (st.kind === 'libc') return st.code === 'heap' ? W.t('sc_s_libc_heap') : W.t('sc_s_libc', { m: st.code });
      var key = 'sc_s_unk_' + st.code;
      return W.t(W.t(key) === key ? 'sc_s_unk' : key, { at: at || '' });
    }
    function accessSentence(A, a) {
      var r = region(A.sn, A.k, a.addr), at = place(A.k, A.sn, a.addr), own = A.sn.vars[(A.stmt.ptr || '')];
      var ownObj = own && own.t === 'ptr' && own.obj !== null && own.obj !== undefined ? own.obj : null;
      var verb = a.write ? 'w' : 'r';
      if (r.key === 'obj') {
        if (r.o.state === 'freed') return W.t('sc_a_freed_' + verb, { at: at });
        if (r.o.state === 'dead') return W.t('sc_a_dead_' + verb, { at: at });
        if (ownObj !== null && r.o.id !== ownObj) return W.t('sc_a_other_' + verb, { at: at, o: NAME(r.o.name) });
        if (A.stmt.field && r.f && r.f.name !== A.stmt.field) return W.t('sc_a_field_' + verb, { at: at });
        return W.t('sc_a_in_' + verb, { at: at });
      }
      var key = 'sc_a_' + r.key + '_' + verb;
      return W.t(W.t(key) === key ? 'sc_a_past_' + verb : key, { at: at, f: r.fn || '' });
    }
    function sentence(k, fr) {
      var A = at(k, fr), st = A.stmt, sn = A.sn, mk = A.mk;
      if (A.frozen && !A.end) return W.t('sc_frozen');
      if (A.stopped) return stopSentence(A);
      if (A.end) {
        var prs = mk.result.prints, lastp = prs.length ? ' ' + cap(W.t('sc_n_print', { t: prs[prs.length - 1].text })) + '.' : '';
        return W.t(SP.legal && mk.result.verdict === 'clean' ? 'sc_end_clean' : mk.result.verdict === 'missed' ? 'sc_end_missed' : 'sc_end_clean') + lastp;
      }
      var op = st.op, nm = function (n) { return NAME(n); };
      if (op === 'malloc' || op === 'local') {
        var name = st.dst || st.name, pv = sn.vars[name], o = pv ? sn.objs[pv.obj] : null;
        if (!o) return '';
        var reused = sn.objs.filter(function (x) { return x.id !== o.id && x.lo === o.lo && x.where === 'heap' && x.where === o.where; });
        var size = o.hi - o.lo;
        if (reused.length) return W.t('sc_n_reuse', { v: nm(name), o: nm(reused[reused.length - 1].name) });
        if (op === 'local') return W.t('sc_n_local_' + k, { v: nm(name), n: size });
        var u = 0;
        sn.segs.forEach(function (s) { if (s.obj === o.id && (s.kind === 'obj' || s.kind === 'spare')) u += s.hi - s.lo; });
        return W.t('sc_n_malloc_' + k, { v: nm(name), n: size, u: u });
      }
      if (op === 'call') return W.t('sc_n_call', { f: st.name });
      if (op === 'ret') return W.t('sc_n_ret_' + k);
      if (op === 'struct') return W.t('sc_n_struct', { s: st.name });
      if (op === 'free') return W.t('sc_n_free_' + k, { o: nm(st.ptr) });
      if (op === 'copy') return W.t(k === 'cap' ? 'sc_n_copy_cap' : 'sc_n_copy', { d: nm(st.dst), s: nm(st.src) });
      if (op === 'toint') return W.t(k === 'cap' ? 'sc_n_toint_cap' : 'sc_n_toint', { d: st.dst, s: nm(st.src) });
      if (op === 'toptr') return W.t(k === 'cap' ? 'sc_n_toptr_cap' : 'sc_n_toptr', { d: st.dst, s: nm(st.src) });
      if (op === 'int' || op === 'arith') { var iv = sn.vars[st.dst]; return W.t('sc_n_value', { d: NAME(st.dst), v: iv && iv.v !== null ? iv.v : '?' }); }
      if (op === 'print') {
        var pr = mk.result.prints.filter(function (p) { return p.line === st.line; })[0];
        return pr ? W.t('sc_n_print', { t: pr.text }) : '';
      }
      if (A.cur) {
        var s = accessSentence(A, A.cur);
        if (A.j === null && A.shown.length > 1) s = W.t('sc_n_bytes', { n: A.shown.length }) + ' ' + s;
        return s;
      }
      return '';
    }

    /* the outcome a line shows: the record of this case where there is one, else the model's */
    function rec(k) { return (SP.records[k] || {})[String(state.v)] || null; }
    function agreement(k) { return (SP.agree[k] || {})[String(state.v)] || null; }
    function modelVerdict(A) {
      var r = A.mk.result, st = r.status;
      if (st) {
        var bad = A.bad || A.sn.access.filter(function (a) { return !a.ok; })[0], at = bad ? place(A.k, A.sn, bad.addr) : '';
        if (st.kind === 'cause') return { cls: 'caught', text: W.t(at ? 'sc_v_cap' : 'sc_v_cap_free', { c: st.code, at: at }) };
        if (st.kind === 'asan') return { cls: 'caught', text: W.t(at ? 'sc_v_asan' : 'sc_v_asan_free', { r: st.code, at: at }) };
        if (st.kind === 'libc') return { cls: 'caught', text: W.t('sc_v_libc') };
        return { cls: 'limit', text: W.t('sc_v_unknown', { at: at }) };
      }
      if (SP.legal && r.verdict === 'clean') return { cls: 'done', text: W.t('sc_v_legal') };
      return r.verdict === 'missed' ? { cls: 'missed', text: W.t('sc_v_missed') } : { cls: 'done', text: W.t('sc_v_clean') };
    }
    function verdict(k, fr) {
      var A = at(k, fr);
      if (!A.stopped && !A.end) {
        if (A.cur && A.cur.write) return { cls: 'plain', text: W.t('sc_v_writing', { at: place(k, A.sn, A.cur.addr) }) };
        return { cls: 'plain', text: fr === 0 ? W.t('sc_v_ready') : W.t('sc_v_line', { l: cLine(A.stmt.line) }) };
      }
      var R = rec(k), mv = modelVerdict(A);
      if (!R || agreement(k) === 'agree') return mv;
      if (R.kind === 'survived') return { cls: A.mk.result.verdict === 'clean' ? 'done' : 'missed', text: W.t('sc_v_survived') };
      if (R.kind === 'crash') return { cls: 'limit', text: W.t('sc_v_crash', { s: R.status, sig: R.signal || '' }) };
      if (R.kind === 'asan') return { cls: 'caught', text: R.access ? W.t('sc_v_asan_rec', { r: R.report, a: W.t('sc_acc_' + R.access) }) : W.t('sc_v_asan_free', { r: R.report }) };
      if (R.kind === 'libc') return { cls: 'caught', text: W.t('sc_v_libc') };
      return mv;
    }
    /* what a record shows, in its own terms: the exit status, the report and where, the cause and where */
    function recWhat(R, k) {
      var where = R.off !== null && R.off !== undefined ? fmtOff(R.off, NAME(SP.anchor)) : null;
      /* where the model names the same byte otherwise (b[0] for a+32), both names: "b[0], that is a+32" */
      if (where && k && state.data && state.data.m[k]) {
        try {
          /* only where the model's refused byte is the recorded one (the same offset from the anchor) */
          var A0 = at(k, last()), mk0 = state.data.m[k];
          if (A0.bad && A0.bad.addr - mk0.base === R.off) {
            var nm = place(k, A0.sn, A0.bad.addr);
            if (nm && nm !== where) where = W.t('sc_at_both', { m: nm, r: where });
          }
        } catch (e) { /* no model snapshot for this machine: the record's own name stays */ }
      }
      if (R.kind === 'survived') return W.t('sc_w_survived', { s: R.status });
      if (R.kind === 'crash') return W.t('sc_w_crash', { sig: R.signal || '?', s: R.status });
      if (R.kind === 'libc') return W.t('sc_w_libc', { m: R.message, s: R.status });
      if (R.kind === 'asan') return W.t((where ? 'sc_w_asan' : 'sc_w_asan_noat') + (R.access ? '' : '_noacc'), { r: R.report, a: R.access ? W.t('sc_acc_' + R.access) : '', at: where, s: R.status });
      if (R.kind === 'fault') return W.t(where ? 'sc_w_fault' : 'sc_w_fault_noat', { c: R.cause, at: where });
      return '';
    }
    function prov(k) {
      var R = rec(k), a = agreement(k), out;
      if (R) {
        var key = 'sc_p_rec_' + (k === 'cap' ? (R.board ? 'cap_board' : 'cap') : k);
        out = { rec: true, src: R.src, note: W.t(key, { w: recWhat(R, k) }) };
        if (R.twin) out.note += ' ' + W.t('sc_p_twin_' + P.slice(0, 2));
        if (a === 'unknown') out.note += ' ' + W.t('sc_p_unknown');
        if (a === 'known') out.note += ' ' + W.t('sc_p_known_' + (SP.known[k] || {})[String(state.v)]);
        return out;
      }
      return { rec: false, note: W.t('sc_p_rule_' + k) };
    }

    /* ---- the recorded Capstone image, run in the emulator (EMULATED): with the value as its argument where the
       program takes one (01's count, 02's name), else only as recorded. Never while Capstone is covered. ---- */
    var emuCache = {};
    function emuArgs(v) {
      if (SP.emu === 'count') return [String(v)];
      if (SP.emu === 'name') return [new Array(+v + 1).join('A')];   /* 0 letters: an empty argument, not none */
      return String(v) === recV.cap ? [] : null;
    }
    function ensureEmu() {
      var v = state.v, args = emuArgs(v);
      if (!state.shown || !W.emuRun || !E.emu || args === null || emuCache[v]) return;
      emuCache[v] = { pending: true };
      var job = { name: P, args: args }, mut = root.getAttribute('data-emu-mutant');   /* set only by the tests */
      if (mut) job.mutant = mut;
      W.emuRun(job).then(function (msg) {
        emuCache[v] = { msg: msg };
        root.setAttribute('data-emu', v);
        if (state.v === v) draw();
      });
    }
    function emuLine(fr) {
      var v = state.v, args = emuArgs(v), c = emuCache[v];
      if (args === null || !c) return null;
      var lead = SP.emu ? W.t('sc_emu_arg', { a: SP.emu === 'name' ? W.t('sc_emu_name', { n: v }) : v }) : W.t('sc_emu_rec');
      var box = W.el('p', { class: 'sc-emu' }, [W.el('span', { class: 'prov emu', text: W.t('emulated') }), ' ' + lead + ': ']);
      if (c.pending) { box.appendChild(document.createTextNode(W.t('sc_emu_running'))); return box; }
      root.setAttribute('data-emu', v);   /* the tests wait on it */
      if (c.msg.error) { box.appendChild(document.createTextNode(c.msg.error)); box.classList.add('sc-emu-error'); return box; }
      var r = c.msg.result, an = NAME(SP.anchor), mk = state.data.m.cap, mr = mk.result, ms = mr.status;
      var eo = r.kind === 'fault' ? { stop: true, cause: r.cause, off: r.fault && r.fault.cap && r.fault.cap.tag ? parseInt(r.fault.address, 16) - parseInt(r.fault.cap.base, 16) : null }
        : r.kind === 'exit' ? { stop: false, status: r.status } : null;
      var text = !eo ? W.t('sc_emu_other', { k: r.kind }) : eo.stop ? W.t(eo.off !== null ? 'sc_v_cap' : 'sc_v_cap_free', { c: eo.cause, at: fmtOff(eo.off, an) })
        : W.t('sc_emu_exit', { s: eo.status });
      var mOff = null;
      if (ms && ms.kind === 'cause') { var A = at('cap', last()); mOff = A.bad ? A.bad.addr - mk.base : null; }
      var same = !eo || mr.verdict === 'unknown' ? null
        : eo.stop ? (!!ms && ms.kind === 'cause' && ms.code === eo.cause && (eo.off === null || mOff === null || eo.off === mOff))
          : (!ms && eo.status === 0);
      /* the same place: named as the model names it (b[0] rather than a−16) */
      if (same && eo.stop) text = modelVerdict(at('cap', last())).text;
      box.appendChild(document.createTextNode(text + ' · '));
      if (same === null) box.appendChild(document.createTextNode(W.t('sc_emu_nomodel')));
      else if (same) { box.appendChild(document.createTextNode(W.t('sc_emu_agrees'))); box.classList.add('sc-emu-agrees'); }
      else {
        box.appendChild(document.createTextNode(W.t('sc_emu_differs', { m: modelVerdict(at('cap', last())).text })));
        box.classList.add('sc-emu-differs');
      }
      return box;
    }

    /* ---- the pieces ---- */
    var ctl = null, ctlOut = null, ctlBox = null, ticks = null;
    var code = W.el('pre', { class: 'src excerpt sc-code', 'aria-label': W.t('sc_code_aria') });
    var playBtn = W.el('button', { class: 'btn primary sc-play', type: 'button' });
    var backBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step') }, ['← ', W.el('span', { class: 'sc-word', text: W.t('back') })]);
    var stepBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('next_step') }, [W.el('span', { class: 'sc-word', text: W.t('step') }), ' →']);
    var endBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('mc_to_end') }, [W.el('span', { class: 'sc-word', text: W.t('mc_to_end') }), ' ⇥']);
    var resetBtn = W.el('button', { class: 'btn sc-reset', type: 'button', 'aria-label': W.t('sc_reset_aria') }, [W.el('span', { 'aria-hidden': 'true', text: '↺ ' }), W.t('sc_reset')]);
    var narr = W.el('div', { class: 'narr sc-narr' });
    var figure = W.el('div', { class: 'mem sc-fig', 'data-label': W.t('sc_title') });
    var ptrs = W.el('p', { class: 'sc-ptrs' });
    var rows = W.el('div', { class: 'sc-rows', role: 'group', 'aria-label': W.t('sc_machines') });
    var cover = W.el('div', { class: 'sc-cover' });
    var live = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });

    function buildControl() {
      if (!VALUED) return null;
      var id = W.nextId('sc-v');
      if (CK === 'choice') {
        ctlBox = W.el('div', { class: 'sc-choice', role: 'group', 'aria-label': W.t('sc_c_' + P.slice(0, 2)) });
        SP.values.forEach(function (v) {
          var b = W.el('button', { type: 'button', class: 'sc-tick' + (v === recV.x86 ? ' rec' : ''), 'data-v': v },
            [v === recV.x86 ? W.el('span', { class: 'dot', 'aria-hidden': 'true' }) : null, W.el('code', { text: v + '[0] = \'X\'' })]);
          b.addEventListener('click', function () { setV(v, true); });
          ctlBox.appendChild(b);
        });
        ctl = ctlBox.firstChild;
        return W.el('div', { class: 'sc-n sc-n-choice sc-ctl' }, [W.el('span', { class: 'sc-nlbl', text: W.t('sc_c_' + P.slice(0, 2)) }), ctlBox]);
      }
      var lo = SP.control.lo, hi = SP.control.hi;
      ctl = W.el('input', { id: id, type: 'range', min: lo, max: hi, value: state.v });
      ctlOut = W.el('output', { class: 'sc-nval', for: id, 'aria-live': 'off' });   /* the slider and the live line say it */
      var less = W.el('button', { class: 'btn sc-pm', type: 'button', 'aria-label': W.t('sc_less_' + CK), text: '−' });
      var more = W.el('button', { class: 'btn sc-pm', type: 'button', 'aria-label': W.t('sc_more_' + CK), text: '+' });
      less.addEventListener('click', function () { setV(+state.v - 1, true); });
      more.addEventListener('click', function () { setV(+state.v + 1, true); });
      ctl.addEventListener('input', function () { setV(+ctl.value, false); });
      ctl.addEventListener('change', function () { ensureEmu(); say(); });
      ticks = W.el('div', { class: 'sc-ticks', role: 'group', 'aria-label': W.t('sc_ticks_aria') });
      var tv = (SP.control.ticks || []).concat([+recV.x86]).sort(function (a, b) { return a - b; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
      tv.forEach(function (v) {
        var r = String(v) === recV.x86;
        var b = W.el('button', { type: 'button', class: 'sc-tick' + (r ? ' rec' : ''), 'data-v': v, 'aria-label': r ? W.t('sc_tick_rec', { n: v }) : String(v) },
          [r ? W.el('span', { class: 'dot', 'aria-hidden': 'true' }) : null, String(v)]);
        b.addEventListener('click', function () { setV(v, true); });
        ticks.appendChild(b);
      });
      return W.el('div', { class: 'sc-ctl' }, [
        W.el('div', { class: 'sc-n' }, [W.el('label', { for: id, class: 'sc-nlbl', text: W.t('sc_c_' + P.slice(0, 2)) }), ctlOut]),
        W.el('div', { class: 'sc-slider' }, [less, ctl, more]), ticks]);
    }
    function build() {
      var cbox = buildControl();
      var left = W.el('div', { class: 'sc-left' }, [code, cbox, W.el('div', { class: 'controls sc-transport' }, [playBtn, backBtn, stepBtn, endBtn, resetBtn]), narr]);
      var right = W.el('div', { class: 'sc-right' }, [figure, ptrs, rows, cover]);
      body.appendChild(W.el('div', { class: 'sc-grid' }, [left, right]));
      body.appendChild(live);
      playBtn.addEventListener('click', function () { if (state.playing) stop(); else play(true); });
      var off = function (b) { return b.getAttribute('aria-disabled') === 'true'; };
      backBtn.addEventListener('click', function () { if (off(backBtn)) return; stop(); go(state.frame - 1); say(); });
      stepBtn.addEventListener('click', function () { if (off(stepBtn)) return; stop(); go(state.frame + 1); say(); });
      endBtn.addEventListener('click', function () { if (off(endBtn)) return; stop(); go(last()); say(); });
      resetBtn.addEventListener('click', startOver);
      document.addEventListener('edu-checked', function () { if (!state.shown && predicted()) { state.shown = true; draw(); ensureEmu(); } });
      /* "Show anyway" pressed on this program's covered sections below (gate.js) shows the scene's machines too */
      document.addEventListener('edu-shown', function (ev) { if (!state.shown && ev.detail === P) { state.shown = true; draw(); ensureEmu(); } });
      window.addEventListener('beforeprint', function () { stop(); go(last()); });
      var rt = null;
      window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(draw, 120); });
      /* a scene inside a closed fold has no width yet: draw again when it opens */
      for (var d = root.parentElement; d; d = d.parentElement) if (d.tagName === 'DETAILS') d.addEventListener('toggle', function () { draw(); });
      state.shown = predicted() || shownStored();
      state.data = compute(state.v);
      ensureEmu();
      if (ctl && ctl.type === 'range') ctl.value = state.v;
      if (W.reduced) go(last());
      else {
        go(0);
        if ('IntersectionObserver' in window) {
          var io = new IntersectionObserver(function (es) {
            /* plays by itself only for a pointer reader: after keyboard use it waits at step 1 for Play or Step */
            if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); if (state.frame === 0 && !state.playing && W.inputMode() !== 'key') play(false); }
          }, { threshold: 0.4 });
          io.observe(figure);
        } else go(last());
      }
    }
    /* Start over: step 0, the recorded value, the first machine drawn. What the reader has opened (the scene, the
       machines shown) stays open. */
    function startOver() {
      stop();
      state.v = recV.x86;
      if (ctl && ctl.type === 'range') ctl.value = state.v;
      state.sel = 'x86';
      state.data = compute(state.v);
      go(0);
      ensureEmu();
      say();
      resetBtn.focus();
    }
    /* "Show anyway", remembered per program on this device */
    function shownStored() { return !!W.store.get('scene-shown', {})[P]; }
    function showAnyway(focusK) {
      var m = W.store.get('scene-shown', {});
      m[P] = true; W.store.set('scene-shown', m);
      document.dispatchEvent(new CustomEvent('edu-shown', { detail: P }));   /* gate.js opens this program's covered sections */
      state.shown = true; draw(); ensureEmu(); say();
      var r = rows.querySelector('[data-m="' + (focusK || 'asan') + '"]'); if (r) r.focus();
    }
    /* "Predict now": the program's cell for this machine in its row of the grid, below the scene */
    function predictNow(k) { if (W.predFocus) W.predFocus(P, MCOL[k]); }
    /* the program's row checked ("Check my prediction", charts.js): choosing alone uncovers nothing */
    function predicted() { return !!SP.grid && !!(W.predChecked && W.predChecked(P)); }
    function setV(v, announce) {
      if (num) { v = Math.max(SP.control.lo, Math.min(SP.control.hi, +v)); if (ctl) ctl.value = v; }
      stop();
      state.v = String(v);
      state.data = compute(state.v);
      go(last());
      if (announce) { ensureEmu(); say(); }
    }
    function go(fr) { state.frame = Math.max(0, Math.min(last(), fr)); draw(); }
    function play(user) {
      if (state.frame >= last()) state.frame = 0;
      state.user = user;
      var tick = function () {
        if (state.frame >= last()) { stop(); if (state.user) say(); return; }
        go(state.frame + 1);
        var F = frames()[state.frame];
        state.playing = setTimeout(tick, F.j !== null && F.j > 1 ? 170 : 750);
      };
      state.playing = setTimeout(tick, 380);
      draw();
    }
    function stop() { if (state.playing) { clearTimeout(state.playing); state.playing = null; draw(); } }
    function select(k, focus) {
      state.sel = k; draw();
      if (focus) { var b = rows.querySelector('[data-m="' + k + '"]'); if (b) b.focus(); }
      live.textContent = W.t('sc_drawing', { m: W.t(MS[k]) });
    }

    /* ---- drawing ---- */
    function draw() {
      if (!state.data) return;
      var fr = state.frame;
      if (visible().indexOf(state.sel) < 0) state.sel = 'x86';
      if (ctlOut) ctlOut.textContent = String(state.v);
      if (ctl && ctl.type === 'range') ctl.setAttribute('aria-valuetext', state.v === recV.x86 ? W.t('sc_tick_rec', { n: state.v }) : String(state.v));
      (ctlBox || ticks || W.el('div')).querySelectorAll('[data-v]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === state.v ? 'true' : 'false'); });
      playBtn.textContent = state.playing ? '❚❚ ' + W.t('pause') : '▶ ' + W.t('play');
      playBtn.setAttribute('aria-label', state.playing ? W.t('pause') : W.t('sc_play_aria'));
      /* at either end a button stays focusable (aria-disabled): disabling it would drop keyboard focus to the page */
      backBtn.setAttribute('aria-disabled', fr <= 0 ? 'true' : 'false');
      stepBtn.setAttribute('aria-disabled', fr >= last() ? 'true' : 'false'); endBtn.setAttribute('aria-disabled', fr >= last() ? 'true' : 'false');
      drawCode(fr);
      drawNarr(fr);
      figure.innerHTML = '';
      figure.appendChild(grid(state.sel, fr));
      W.fitBox(figure);
      drawPtrs(fr);
      /* the machine rows are drawn anew: a focused one keeps the focus (the emulator's late answer, a resize or a play
         tick would otherwise drop it to the page) */
      var fm = rows.contains(document.activeElement) ? document.activeElement.getAttribute('data-m') : null;
      drawRows(fr);
      if (fm) { var nb = rows.querySelector('[data-m="' + fm + '"]'); if (nb) nb.focus({ preventScroll: true }); }
      drawCover();
    }
    function drawCode(fr) {
      var A = at(state.sel, fr), lines = [], lit = A.end && !A.stopped ? null : cLine(A.stmt.line);
      var bad = A.stopped && A.sn.status && A.sn.status.kind !== 'unknown';
      Object.keys(SP.src).forEach(function (k) {
        var n = SP.src[k];
        if (lines.indexOf(n) < 0) lines.push(n);
        if (n > 1 && /^\s*for \(/.test(srcPlain[n - 2]) && lines.indexOf(n - 1) < 0) lines.push(n - 1);
      });
      lines.sort(function (a, b) { return a - b; });
      var focusC = SP.focus ? cLine(SP.focus) : null;
      code.innerHTML = '';
      var c = W.el('code'), prev = null;
      lines.forEach(function (n) {
        if (prev !== null && n > prev + 1) c.appendChild(W.el('span', { class: 'ln gap', text: '  ⋮' }));
        prev = n;
        var html = srcLines[n - 1].replace(/\s*<span class="tok-c">[^<]*<\/span>\s*$/, '').replace(/^ {2}/, '');
        var on = n === lit || (lit !== null && n === lit - 1 && /^\s*for \(/.test(srcPlain[n - 1]));
        /* a long line wraps with a hanging indent of its own indent (--i), as the full listings do */
        var ind = Math.max(0, srcPlain[n - 1].length - srcPlain[n - 1].replace(/^ +/, '').length - 2);
        var ln = W.el('span', { class: 'ln num' + (on ? (bad && n === lit ? ' hl-bad' : ' hl') : ''), 'data-n': n, style: '--i:' + ind, html: html });
        if (VALUED && n === focusC) ln.appendChild(W.el('span', { class: 'sc-chip', text: W.t('sc_chip_' + P.slice(0, 2), { v: state.v }) }));
        if (A.j !== null && n === focusC && A.cur && A.stmt.op === 'fill') ln.appendChild(W.el('span', { class: 'sc-chip hot', text: 'i = ' + (A.shown.length - 1) }));
        c.appendChild(ln);
      });
      code.appendChild(c);
    }
    function drawNarr(fr) {
      narr.innerHTML = '';
      var A = at('x86', fr), F = frames()[fr];
      var st0 = state.data.res.stmts[F.i];
      var head = F.end ? W.t('sc_h_end') : F.j !== null && st0.op === 'fill' ? 'i = ' + (F.j - 1)
        : F.j !== null ? W.t('sc_h_byte', { l: cLine(st0.line), j: F.j - 1 }) : W.t('sc_h_line', { l: cLine(st0.line) });
      narr.appendChild(W.el('span', { class: 'stepno', text: head }));
      var recLine = function (R) {
        return R.kind === 'survived' ? W.t('sc_e_rec_survived') : R.kind === 'crash' ? W.t('sc_e_rec_crash', { s: R.status }) :
          R.kind === 'asan' ? W.t(R.access ? 'sc_e_rec_asan' : 'sc_e_rec_asan_noacc', { r: R.report, a: R.access ? W.t('sc_acc_' + R.access) : '' }) : W.t('sc_e_rec_other');
      };
      /* a recorded case the model gets wrong (KNOWN): the end says what the run did, not what the model says */
      var said = visible().map(function (k) { return F.end && rec(k) && agreement(k) === 'known' ? recLine(rec(k)) : sentence(k, fr); });
      if (said.length > 1 && said.every(function (x) { return x === said[0]; })) narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t('sc_all') + ': ' }), said[0]]));
      else visible().forEach(function (k, j) { if (said[j]) narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t(MS[k]) + ': ' }), said[j]])); });
      if (!state.shown) narr.appendChild(W.el('p', { class: 'sc-say muted', text: W.t(SP.grid ? 'sc_narr_cover' : 'sc_narr_cover_ask') }));
      /* the record of this case, when it did what the model cannot say */
      if (F.end) visible().forEach(function (k) {
        var R = rec(k);
        if (R && agreement(k) === 'unknown')
          narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t(MS[k]) + ': ' }), recLine(R), ' ', W.prov('rec')]));
      });
    }

    /* the drawing: one machine, rows of 8 bytes, as an engineering sheet */
    function grid(k, fr) {
      var A = at(k, fr), mk = A.mk, sn = A.sn, V = mk.view, LO = V[0], HI = V[1], base = mk.base;
      var avail = figure.clientWidth || 600, narrow = avail < 520;
      var G = narrow ? 76 : 70, RL = narrow ? 0 : 178, TOP = narrow ? 50 : 70, PADX = narrow ? 4 : 18, GAP = narrow ? 3 : 4;
      var CW = narrow ? Math.max(20, Math.min(34, Math.floor((avail - 2 * PADX - G) / 8) - GAP)) : 42, CH = CW;
      var nrows = (HI - LO) / ROW, gw = ROW * (CW + GAP) - GAP;
      var Wd = PADX * 2 + G + gw + (narrow ? 2 : 14) + RL, H = TOP + nrows * (CH + GAP) - GAP + (narrow ? 18 : 26);
      var x0 = PADX + G, xOf = function (off) { return x0 + (((off - LO) % ROW) + ROW) % ROW * (CW + GAP); };
      var yOf = function (off) { return TOP + Math.floor((off - LO) / ROW) * (CH + GAP); };
      var s = W.svg('svg', { class: 'mem-svg sheet-svg sc-svg sc-k-' + k + (narrow ? ' narrow' : ''), viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
        'aria-label': gridAria(A) });
      /* a drawing a little wider than the box is scaled to fit (core.js fitBox): the labels grow by as much, so they
         are drawn at 11 px or more on the screen (CSS: calc(11px / var(--k))) */
      s.style.setProperty('--k', (Wd > avail ? avail / Wd : 1).toFixed(3));
      var hid = W.nextId('sch');
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        [W.svg('rect', { width: 2.2, height: 6, fill: 'var(--hatch)' })])]));
      if (!narrow) {
        s.appendChild(W.svg('rect', { class: 'sheet-frame', x: 4, y: 4, width: Wd - 8, height: H - 8, rx: 6 }));
        [[14, 14], [Wd - 14, 14], [14, H - 14], [Wd - 14, H - 14]].forEach(function (c) {
          s.appendChild(W.svg('path', { class: 'sheet-mark', d: 'M' + (c[0] - 5) + ' ' + c[1] + 'h10M' + c[0] + ' ' + (c[1] - 5) + 'v10' }));
        });
      }
      for (var c = 0; c < ROW; c++) s.appendChild(W.svg('text', { class: 'addr sc-col', x: x0 + c * (CW + GAP) + CW / 2, y: TOP - (narrow ? 8 : 10), 'text-anchor': 'middle', text: '+' + c }));
      s.appendChild(W.svg('text', { class: 'sc-mname', x: narrow ? PADX + 2 : PADX + 8, y: narrow ? 14 : 30, text: W.t(MS[k]) }));
      var regs = [];
      for (var o = LO; o < HI; o++) regs.push(region(sn, k, base + o));
      var accOk = {}, cur = A.cur ? A.cur.addr - base : null, badOff = A.bad ? A.bad.addr - base : null;
      A.shown.forEach(function (a) { if (a.ok && a.write) accOk[a.addr - base] = true; });
      var unknown = A.stopped && A.sn.status && A.sn.status.kind === 'unknown';
      /* bytes the statement would write past a stop the model does not follow (x86-64 checks nothing): "?" */
      var ghosts = {};
      if (unknown && A.bad && A.stmt && /^(fill|strcpy)$/.test(A.stmt.op) && VALUED && SP.focus === A.stmt.line) {
        var tot = A.stmt.op === 'fill' ? A.stmt.hi - A.stmt.lo : A.stmt.text.length + 1, done = A.sn.access.indexOf(A.bad);
        for (var g = 1; g < tot - done; g++) ghosts[badOff + g] = true;
      }
      for (var off = LO; off < HI; off++) {
        var r = regs[off - LO], x = xOf(off), yy = yOf(off), cls = 'cell sc-c-' + r.key;
        var val = A.mem[base + off];
        if (r.key === 'obj' && r.o.state === 'dead') cls += ' mc-dead';
        if (accOk[off]) cls += ' written';
        if (badOff === off) cls += unknown ? ' sc-hit' : ' sc-refused';
        if (ghosts[off]) cls += ' sc-ghost';
        s.appendChild(W.svg('rect', { class: cls, x: x, y: yy, width: CW, height: CH, rx: narrow ? 3 : 5 }));
        if (/^(size|next|alloc|ret)$/.test(r.key) || (r.key === 'obj' && r.o.state === 'freed'))
          s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: x, y: yy, width: CW, height: CH, rx: narrow ? 3 : 5, opacity: 0.55, 'pointer-events': 'none' }));
        if (val !== undefined && val !== null && badOff !== off) {
          /* a byte of an int or a long is a number's byte, not a letter: two hex digits */
          var numf = r.key === 'obj' && r.f && r.f.type !== 'char';
          var ch = numf ? ('0' + val.toString(16)).slice(-2) : val === 0 ? '∅' : val >= 32 && val < 127 ? String.fromCharCode(val) : '·';
          s.appendChild(W.svg('text', { class: 'cell-txt' + (cur === off && state.playing ? ' sc-pop' : '') + (numf ? ' sc-hex' : ''), x: x + CW / 2, y: yy + CH / 2, text: ch }));
        }
        if (badOff === off) {
          /* x86-64 checks no store: the byte lands (the model's stop text says where); the model only stops following */
          if (unknown && A.bad.write) {
            /* the byte that lands there: the loop's value, or strcpy's next character (its NUL as ∅) */
            var bi = A.sn.access.indexOf(A.bad), hc = A.stmt.val !== undefined ? String.fromCharCode(A.stmt.val)
              : A.stmt.op === 'strcpy' ? (bi < A.stmt.text.length ? A.stmt.text.charAt(bi) : '∅') : '?';
            s.appendChild(W.svg('text', { class: 'cell-txt sc-hit-txt', x: x + CW / 2, y: yy + CH / 2, text: hc }));
          }
          else if (unknown) s.appendChild(W.svg('text', { class: 'cell-txt sc-hit-txt', x: x + CW / 2, y: yy + CH / 2, text: '?' }));
          else s.appendChild(W.svg('path', { class: 'sc-x', d: 'M' + (x + CW * .25) + ' ' + (yy + CH * .25) + 'L' + (x + CW * .75) + ' ' + (yy + CH * .75) + 'M' + (x + CW * .75) + ' ' + (yy + CH * .25) + 'L' + (x + CW * .25) + ' ' + (yy + CH * .75) }));
        }
        if (ghosts[off]) s.appendChild(W.svg('text', { class: 'cell-txt sc-ghost-txt', x: x + CW / 2, y: yy + CH / 2, text: '?' }));
        if (cur === off && badOff !== off) s.appendChild(W.svg('rect', { class: 'sc-cur', x: x - 2, y: yy - 2, width: CW + 4, height: CH + 4, rx: narrow ? 4 : 7 }));
        /* a region that starts inside a row: a bar between the two cells */
        if (off > LO && (off - LO) % ROW !== 0 && regKey(regs[off - LO - 1]) !== regKey(r))
          s.appendChild(W.svg('path', { class: 'sc-sep', d: 'M' + (x - GAP / 2) + ' ' + (yy - 3) + 'V' + (yy + CH + 3) }));
      }
      /* the bytes a statement would write but this machine never reached: a dotted outline */
      if ((A.end || A.stopped) && VALUED && A.stmt && SP.focus) {
        var fs = mk.steps.length ? state.data.res.stmts.filter(function (x) { return x.line === SP.focus; })[0] : null;
        if (fs && /^(fill|strcpy|store)$/.test(fs.op) && fs.ptr === SP.anchor) {
          var span = fs.op === 'fill' ? [fs.lo, fs.hi] : fs.op === 'strcpy' ? [0, fs.text.length + 1] : null;
          if (span) for (var o2 = span[0]; o2 < span[1] && o2 < HI; o2++) {
            if (o2 < LO || accOk[o2] || ghosts[o2] || o2 === badOff) continue;
            if (badOff !== null && o2 < badOff) continue;
            s.appendChild(W.svg('rect', { class: 'sc-unreached', x: xOf(o2) + 2, y: yOf(o2) + 2, width: CW - 4, height: CH - 4, rx: 3 }));
          }
        }
      }
      /* row labels: the offset from the anchor on the left; the regions starting in the row on the right (on a phone,
         under the offset) */
      var an = NAME(SP.anchor);
      for (var rr = 0; rr < nrows; rr++) {
        var off0 = LO + rr * ROW, y = TOP + rr * (CH + GAP), starts = [];
        for (var q = 0; q < ROW; q++) {
          var rq = regs[rr * ROW + q];
          if ((rr === 0 && q === 0) || regKey(rq) !== regKey(regs[rr * ROW + q - 1])) starts.push({ q: q, r: rq });
        }
        /* on a phone the object's name stands under its offset already: row 0 reads +0 there */
        var olbl = off0 === 0 ? (narrow ? '+0' : an) : (off0 < 0 ? '−' + (-off0) : '+' + off0);
        var two = narrow && starts.length;
        s.appendChild(W.svg('text', { class: 'addr sc-off', x: x0 - (narrow ? 6 : 14), y: y + CH / 2 + (two ? -2 : 4), 'text-anchor': 'end', text: olbl }));
        var label = starts.map(function (st) { return st.q ? W.t('sc_from', { r: regLabel(st.r), o: fmtOff(off0 + st.q, '') }) : regLabel(st.r); }).join(' · ');
        var hitRow = A.bad && unknown && Math.floor((A.bad.addr - base - LO) / ROW) === rr;
        var cls = 'lbl sc-rname sc-rn-' + (starts[0] ? starts[0].r.key : '') + (hitRow ? ' sc-rn-hit' : '') + (starts.length > 1 ? ' sc-rn-multi' : '');
        if (narrow && starts.length) s.appendChild(W.svg('text', { class: cls, x: x0 - 6, y: y + CH / 2 + 10, 'text-anchor': 'end', text: regShort(starts[0].r) + (starts.length > 1 ? '…' : '') }));
        if (!narrow && starts.length) {
          var xl = x0 + gw + 12;
          s.appendChild(W.svg('text', { class: cls, x: xl + 8, y: y + CH / 2 - 2, text: label }));
          var gloss = hitRow ? W.t('sc_limit_g') : starts.length === 1 && !starts[0].q ? regGloss(starts[0].r) : '';
          if (gloss) s.appendChild(W.svg('text', { class: 'addr sc-rgloss' + (hitRow ? ' sc-rg-hit' : ''), x: xl + 8, y: y + CH / 2 + 13, text: gloss }));
          s.appendChild(W.svg('path', { class: 'sc-rbar sc-rb-' + starts[0].r.key, d: 'M' + xl + ' ' + (y + 2) + 'V' + (y + CH - 2) }));
        }
      }
      /* Capstone: the capability of the pointer this statement used (or the anchor's), as one outline around the bytes
         it covers; a stepped outline when its bounds do not fall on a row's edge */
      if (k === 'cap') {
        var pn = (sn.ptrs && sn.ptrs[0]) || SP.anchor, pv = sn.vars[pn];
        if (pv && pv.t === 'ptr' && pv.cap && pv.cap.tag) {
          var c0 = Math.max(pv.cap.base - base, LO), c1 = Math.min(pv.cap.end - base, HI);
          if (c1 > c0) {
            var rev = pv.cap.life !== null && sn.objs[pv.cap.life] && sn.objs[pv.cap.life].state === 'freed';
            s.appendChild(W.svg('path', { class: 'sc-capbox' + (rev ? ' revoked' : ''), d: outline(c0, c1, LO, x0, TOP, CW, CH, GAP, narrow ? 4 : 6) }));
            var lbl = W.t(rev ? 'sc_cap_lbl_rev' : 'sc_cap_lbl', { p: NAME(pn), lo: fmtOff(pv.cap.base - base, an), hi: fmtOff(pv.cap.end - base, an) });
            var tw = lbl.length * (narrow ? 6.8 : 7.2) + 12, ya = yOf(c0) - (narrow ? 4 : 6);
            var tx = Math.min(x0 + gw - tw + (narrow ? 4 : 6), Math.max(x0, xOf(c0)));
            s.appendChild(W.svg('rect', { class: 'sc-captab' + (rev ? ' revoked' : ''), x: tx, y: ya - (narrow ? 8 : 10), width: tw, height: narrow ? 16 : 20, rx: 4 }));
            s.appendChild(W.svg('text', { class: 'cap-lbl sc-captxt' + (rev ? ' revoked' : ''), x: tx + tw / 2, y: ya + 4, 'text-anchor': 'middle', text: lbl }));
          }
        }
      }
      /* the stamp: where this machine stopped */
      if (A.stopped && A.sn.status && !unknown && A.sn.status.kind !== 'libc') {
        var st = A.sn.status, so = badOff !== null ? badOff : (sn.vars[A.stmt.ptr] ? sn.vars[A.stmt.ptr].a - base : 0);
        so = Math.max(LO, Math.min(HI - 1, so));
        var sx = xOf(so) + CW + GAP + (narrow ? 4 : 10), sy = yOf(so);
        if (xOf(so) - x0 > gw / 2) sx = x0 + 4;
        var sw = Math.min(x0 + gw - sx, narrow ? 150 : 230), sh = CH;
        var word = (st.kind === 'cause' ? W.t('refused') : W.t('sc_reported')).toUpperCase();
        var sub = st.kind === 'cause' ? W.t('sc_stamp_cause', { c: st.code }) : st.code;
        var gs = W.svg('g', { class: 'svg-stamp sc-stamp sc-st-' + k + (W.reduced || !state.playing ? '' : ' anim'),
          transform: 'translate(' + sx + ' ' + sy + ') rotate(-3 ' + sw / 2 + ' ' + sh / 2 + ')' });
        gs.appendChild(W.svg('rect', { width: sw, height: sh, rx: 6, class: 'st-box' }));
        gs.appendChild(W.svg('text', { x: sw / 2, y: sh * 0.42, class: 'st-word', text: word }));
        gs.appendChild(W.svg('text', { x: sw / 2, y: sh * 0.78, class: 'st-word sc-st-sub', text: sub }));
        s.appendChild(gs);
      }
      var fo = cur !== null ? cur : 0;
      s.setAttribute('data-focus', ((xOf(fo) + CW / 2) / Wd).toFixed(4));
      return s;
    }
    function fmtOff(d, an) { return d === 0 ? an : an + (d < 0 ? '−' + (-d) : '+' + d); }
    /* the outline of the bytes [c0, c1) in rows of 8 starting at LO: a rectangle, or a stepped polygon */
    function outline(c0, c1, LO, x0, TOP, CW, CH, GAP, pad) {
      var col = function (o) { return ((o - LO) % ROW + ROW) % ROW; }, row = function (o) { return Math.floor((o - LO) / ROW); };
      var X = function (c) { return x0 + c * (CW + GAP) - GAP / 2 + (c === 0 ? -pad : c === ROW ? pad : 0); };
      var Y = function (r, edge) { return TOP + r * (CH + GAP) - GAP / 2 + (edge < 0 ? -pad : edge > 0 ? pad : 0); };
      var a = col(c0), r0 = row(c0), b = col(c1 - 1) + 1, r1 = row(c1 - 1);
      var pts;
      if (r0 === r1) pts = [[X(a), Y(r0, -1)], [X(b), Y(r0, -1)], [X(b), Y(r1 + 1, 1)], [X(a), Y(r1 + 1, 1)]];
      else pts = [[X(a), Y(r0, -1)], [X(ROW), Y(r0, -1)], [X(ROW), Y(r1, b === ROW ? 1 : 0)], [X(b), Y(r1, 0)], [X(b), Y(r1 + 1, 1)],
        [X(0), Y(r1 + 1, 1)], [X(0), Y(r0 + 1, a === 0 ? -1 : 0)], [X(a), Y(r0 + 1, 0)]];
      return 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L') + 'Z';
    }
    function regLabel(r) {
      if (r.key === 'obj') {
        var nm = NAME(r.o.name) + (r.f ? '->' + r.f.name : '');
        return nm + (r.o.state === 'freed' ? ' ✝' : r.o.state === 'dead' ? ' ↩' : '');
      }
      if (r.key === 'frame') return W.t('sc_r_frame', { f: r.fn });
      return W.t('sc_r_' + r.key);
    }
    function regShort(r) { return r.key === 'obj' ? regLabel(r) : r.key === 'frame' ? W.t('sc_r_frame_s') : r.key === 'ret' ? W.t('sc_r_ret_s') : W.t('sc_r_' + r.key); }
    function regGloss(r) {
      if (r.key === 'obj') return W.t(r.o.state === 'freed' ? 'sc_g_freed' : r.o.state === 'dead' ? 'sc_g_dead' : r.f ? 'sc_g_field'
        : r.o.where === 'stack' ? 'sc_g_local' : 'sc_g_obj', { n: r.f ? r.f.size : r.o.hi - r.o.lo });
      var key = 'sc_g_' + r.key, s = W.t(key, { f: r.fn || '' });
      return s === key ? '' : s;
    }
    function gridAria(A) {
      var regs = [], cur = null, mk = A.mk;
      for (var o = mk.view[0]; o < mk.view[1]; o++) {
        var r = region(A.sn, A.k, mk.base + o), key = regKey(r);
        if (cur && cur.key === key) cur.hi = o + 1; else { cur = { key: key, r: r, lo: o, hi: o + 1 }; regs.push(cur); }
      }
      var layout = regs.map(function (u) { return regLabel(u.r) + ' [' + u.lo + ', ' + u.hi + ')'; }).join(', ');
      var w = A.shown.filter(function (a) { return a.ok && a.write; }).length;
      /* the value only where the scene has one ("n = 17"), and the bytes only where this statement wrote some */
      var val = VALUED ? ', ' + W.t('sc_chip_' + P.slice(0, 2), { v: state.v }) : '';
      return W.t('sc_aria', { m: W.t(MS[A.k]) + val, w: w ? W.t('sc_aria_w', { w: w }) + ' ' : '', layout: layout, s: sentence(A.k, state.frame) });
    }
    /* the pointers of this step, by name: where each points, and on Capstone what its capability covers */
    function drawPtrs(fr) {
      ptrs.innerHTML = '';
      var A = at(state.sel, fr), sn = A.sn, an = NAME(SP.anchor), names = Object.keys(sn.vars).filter(function (n) { return sn.vars[n].t === 'ptr'; });
      if (names.length < 2 && VALUED) return;
      /* the layout is the drawn machine's (x86-64 puts b 32 bytes below a, Capstone 16): say so */
      if (names.length) ptrs.appendChild(W.el('span', { class: 'sc-ptrs-m', text: W.t(MS[A.k]) + ':' }));
      names.forEach(function (n) {
        var v = sn.vars[n], d = v.a - A.mk.base, chip = W.el('span', { class: 'sc-ptr' }, [W.el('code', { text: NAME(n) }), ' → ' + (d === 0 ? an + '+0' : fmtOff(d, an))]);
        if (A.k === 'cap' && v.cap) {
          var t = !v.cap.tag ? W.t('sc_ptr_notag') : (v.cap.life !== null && sn.objs[v.cap.life] && sn.objs[v.cap.life].state === 'freed') ? W.t('sc_ptr_revoked') : '[' + fmtOff(v.cap.base - A.mk.base, an) + ', ' + fmtOff(v.cap.end - A.mk.base, an) + ')';
          chip.appendChild(W.el('span', { class: 'sc-ptr-cap' + (v.cap.tag ? '' : ' notag'), text: ' ' + t }));
        }
        ptrs.appendChild(chip);
      });
    }
    function drawRows(fr) {
      rows.innerHTML = '';
      KINDS.forEach(function (k) {
        var on = visible().indexOf(k) >= 0, sel = state.sel === k;
        if (!on) {
          var acts = W.el('span', { class: 'sc-unlock' }, [W.el('span', { text: W.t(SP.grid ? 'sc_covered' : 'sc_covered_ask') })]);
          if (SP.grid) acts.appendChild(W.el('button', { type: 'button', class: 'btn sc-predict', 'aria-label': W.t('sc_predict_aria', { m: W.t(MS[k]) }),
            on: { click: function () { predictNow(k); } } }, [W.t('sc_predict'), W.el('span', { 'aria-hidden': 'true', text: ' ↓' })]));
          acts.appendChild(W.el('button', { type: 'button', class: 'btn sc-show', on: { click: function () { showAnyway(k); } } }, [W.t('sc_show')]));
          rows.appendChild(W.el('div', { class: 'sc-row covered', role: 'group', 'aria-label': W.t(MS[k]) }, [W.el('span', { class: 'sc-rname', text: W.t(MS[k]) }),
            W.el('span', { class: 'sc-mini sc-mini-q', 'aria-hidden': 'true', text: '?' }), acts]));
          return;
        }
        /* the provenance belongs to the outcome: it shows once this machine's outcome is drawn */
        var v = verdict(k, fr), p = prov(k), A = at(k, fr), out = A.stopped || A.end;
        var b = W.el('button', { type: 'button', class: 'sc-row', 'data-m': k, 'aria-pressed': sel ? 'true' : 'false',
          'aria-label': W.t(MS[k]) + ': ' + v.text + (out ? ' (' + W.t(p.rec ? 'recorded' : 'model') + ')' : '') }, [
          W.el('span', { class: 'sc-rname', text: W.t(MS[k]) }), mini(A),
          W.el('span', { class: 'tag ' + v.cls, text: v.text }), out ? W.prov(p.rec ? 'rec' : 'model') : W.el('span', { class: 'prov', 'aria-hidden': 'true' })]);
        b.addEventListener('click', function () { select(k, true); });
        rows.appendChild(b);
        var note = W.el('p', { class: 'sc-pnote' }, [p.note]);
        if (p.src) note.appendChild(W.el('span', null, [' ', W.el('a', { href: REPO + p.src, text: p.src.split('/').pop() })]));
        if (out) rows.appendChild(note);
        var em = k === 'cap' && out ? emuLine(fr) : null;
        if (em) rows.appendChild(em);
      });
    }
    function mini(A) {
      var mk = A.mk, V = mk.view, CWm = 6, Hm = 14, n = V[1] - V[0], base = mk.base;
      var s = W.svg('svg', { class: 'sc-mini', viewBox: '0 0 ' + (n * CWm) + ' ' + Hm, 'aria-hidden': 'true', preserveAspectRatio: 'none' });
      var w = {};
      A.shown.forEach(function (a) { if (a.ok && a.write) w[a.addr - base] = true; });
      var bad = A.bad ? A.bad.addr - base : null, unk = A.stopped && A.sn.status && A.sn.status.kind === 'unknown';
      for (var off = V[0]; off < V[1]; off++) {
        var r = region(A.sn, A.k, base + off), cls = 'sc-m sc-m-' + r.key;
        if (w[off]) cls += ' w';
        if (bad === off) cls += unk ? ' hit' : ' x';
        s.appendChild(W.svg('rect', { class: cls, x: (off - V[0]) * CWm + 0.5, y: 1, width: CWm - 1, height: Hm - 2, rx: 1 }));
      }
      if (V[0] < 0) s.appendChild(W.svg('line', { class: 'sc-m-zero', x1: -V[0] * CWm, x2: -V[0] * CWm, y1: 0, y2: Hm }));
      return s;
    }
    function drawCover() { cover.innerHTML = ''; }   /* the covered rows say what unlocks them */
    /* the live region: the outcomes, said once per reader action */
    function say() {
      var fr = state.frame, out = [VALUED ? W.t('sc_c_' + P.slice(0, 2)) + ': ' + state.v + '.' : ''];
      if (fr < last()) out.push(narr.querySelector('.stepno').textContent + '.');
      visible().forEach(function (k) {
        out.push(W.t(MS[k]) + ': ' + sentence(k, fr) + (fr >= last() ? ' (' + W.t(prov(k).rec ? 'recorded' : 'model') + ')' : ''));
      });
      live.textContent = out.join(' ').trim();
    }

    if (!gate.parentNode) open();
  });
})();

/* ---- gate.js ---- */
/* gate.js: predict first. What states a program's outcome after its prediction row is covered until the reader has
   checked their prediction for that program in its row ("Check my prediction", charts.js; choosing alone opens
   nothing), or asks to see it ("Show anyway", remembered per program and shared with the program's memory scene).
   build.py's gate_zones wraps those parts in <div class="pgate" data-prog=P>; an exercise that uses several programs'
   outcomes is one <div class="pgate xgate" data-progs="P,Q,..."> (exercise_gates), open once every one is checked or
   shown, its cover naming the programs still missing and their chapters;
   the first of a program's covered parts says why and offers both ways in, the later ones say only that they are
   covered. An explanation that answers a quiz right above it (<div class="qgate" data-quiz=ID>) opens once that quiz is
   answered. Opening is announced in a polite live region; when the reader's focus was on the cover that went away, it
   moves to what opened. A link into a covered part (an old URL, a matrix link) lands on that part's cover. Without
   JavaScript nothing is covered. */
(function () {
  'use strict';
  var W = window.W;
  var live = null;
  function say(text) {
    if (!live) { live = W.el('div', { class: 'sr-only', 'aria-live': 'polite' }); document.body.appendChild(live); }
    live.textContent = '';
    setTimeout(function () { live.textContent = text; }, 30);
  }
  /* "Show anyway": remembered per program (shared with the program's memory scene and its row, which it locks as it
     stands) */
  function showPrograms(progs) {
    var m = W.store.get('scene-shown', {});
    progs.forEach(function (x) { m[x] = true; });
    W.store.set('scene-shown', m);
    progs.forEach(function (x) { document.dispatchEvent(new CustomEvent('edu-shown', { detail: x })); });
  }
  W.showPrograms = showPrograms;
  function allProgs() { return ((W.EDU && W.EDU.matrix) || []).map(function (r) { return r.prog; }); }
  function predicted(P) { return !!(W.predChecked && W.predChecked(P)); }
  function shown(P) { return !!W.store.get('scene-shown', {})[P]; }
  function wrap(g) {
    var body = W.el('div', { class: 'gate-body', tabindex: '-1' });
    while (g.firstChild) body.appendChild(g.firstChild);
    return body;
  }
  /* open or close one gate; returns true when it has just opened */
  function setOpen(g, cover, body, open) {
    var was = !body.hidden && g.hasAttribute('data-ready');
    var focusWasOnCover = cover.contains(document.activeElement);
    body.hidden = !open; cover.hidden = open; g.classList.toggle('covered', !open); g.setAttribute('data-ready', '');
    if (open && !was) {
      if (W.fitAll) W.fitAll();
      if (focusWasOnCover) body.focus();
      return true;
    }
    return false;
  }
  function init() {
    var byProg = {}, all = [];
    var here = document.body.getAttribute('data-page') || location.pathname.split('/').pop();
    function chapterOf(n) {   /* the chapter a program is predicted in, from EDU.prog_page and EDU.pages */
      var f = (W.EDU.prog_page || {})[n], pg = (W.EDU.pages || []).filter(function (x) { return x.file === f; })[0];
      return { file: f, chapter: pg ? pg.chapter : '' };
    }
    function listText(ns) { return ns.join(', '); }
    /* Chapter 5 holds the grid of every program (a predict widget with no program): there a cover sends the reader to
       that grid, says so, and its "Show anyway" opens every covered part of the page at once (every program in the
       grid), so the recorded results stay one click away */
    var grid5 = !!document.querySelector('[data-widget=predict]:not([data-arg]), [data-widget=predict][data-arg=""]');
    var firstX5 = true;
    document.querySelectorAll('.pgate[data-prog], .pgate[data-progs]').forEach(function (g) {
      var multi = g.hasAttribute('data-progs');
      var progs = multi ? g.getAttribute('data-progs').split(',') : [g.getAttribute('data-prog')];
      var P = progs[0], n = P.slice(0, 2), first = !multi && g.hasAttribute('data-first');
      var body = wrap(g), kids, sayEl = null;
      if (multi) {
        /* an exercise's one cover: it names the programs still to be checked and the chapter each is in */
        sayEl = W.el('p', { class: 'gate-say' });
        if (grid5) { sayEl.setAttribute('data-first5', firstX5 ? '1' : ''); firstX5 = false; }
        kids = [sayEl, W.el('button', { type: 'button', class: 'btn gate-predict', 'data-x': '1', on: { click: function () {
          var miss = progs.filter(function (x) { return !predicted(x) && !shown(x); })[0];
          if (!miss) return;
          var c = chapterOf(miss.slice(0, 2));
          if (grid5 || !c.file || c.file === here) { if (W.predFocus) W.predFocus(miss); }
          else location.href = c.file + '#p' + miss.slice(0, 2);
        } } }, [W.t('sc_predict'), W.el('span', { 'aria-hidden': 'true', text: ' ↑' })])];
      } else {
        kids = [W.el('p', { class: 'gate-say', text: W.t(first ? 'pg_cover' : 'pg_cover_more', { p: n }) })];
        if (first) kids.push(W.el('button', { type: 'button', class: 'btn gate-predict', on: { click: function () {
          /* the first cell still to predict, ASan before Capstone, else the row's Check button */
          if (W.predFocus) W.predFocus(P);
        } } }, [W.t('sc_predict'), W.el('span', { 'aria-hidden': 'true', text: ' ↑' })]));
      }
      /* every cover offers it; each is named by its program(s), so a list of buttons tells them apart */
      var showProgs = multi && grid5 ? allProgs() : progs;
      kids.push(W.el('button', { type: 'button', class: 'btn gate-show', 'aria-label': W.t(multi && grid5 ? 'xg5_show_aria' : 'pg_show_aria', { p: showProgs.map(function (x) { return x.slice(0, 2); }).join(', ') }), on: { click: function () {
        showPrograms(showProgs);
      } } }, W.t('sc_show')));
      var cover = W.el('div', { class: 'gate-cover', role: 'group', tabindex: '-1',
        'aria-label': multi ? W.t(grid5 ? 'xg5_label' : 'xg_label') : W.t('pg_label', { p: n }) }, kids);
      g.appendChild(cover);
      g.appendChild(body);
      g.edu = { cover: cover, body: body, progs: progs, say: sayEl, go: multi ? cover.querySelector('.gate-predict') : null };
      progs.forEach(function (x) { (byProg[x] = byProg[x] || []).push(g); });
      all.push(g);
    });
    function open(g) { return g.edu.progs.every(function (x) { return predicted(x) || shown(x); }); }
    function sayMissing(g) {
      if (!g.edu.say) return;
      var miss = g.edu.progs.filter(function (x) { return !predicted(x) && !shown(x); }).map(function (x) {
        var nn = x.slice(0, 2), c = chapterOf(nn);
        return !c.file || c.file === here ? W.t('xg_here', { p: nn }) : W.t('xg_in', { p: nn, c: c.chapter });
      });
      /* the button names where it goes when the next program to predict is in another chapter */
      var first = g.edu.progs.filter(function (x) { return !predicted(x) && !shown(x); })[0];
      if (g.edu.go && first) {
        var cf = chapterOf(first.slice(0, 2));
        var away = !grid5 && cf.file && cf.file !== here;
        g.edu.go.textContent = '';
        g.edu.go.appendChild(document.createTextNode(away ? W.t('xg_predict_in', { p: first.slice(0, 2), c: cf.chapter }) : W.t('sc_predict')));
        g.edu.go.appendChild(W.el('span', { 'aria-hidden': 'true', text: away ? ' →' : ' ↑' }));
      }
      if (grid5) {
        var missN = g.edu.progs.filter(function (x) { return !predicted(x) && !shown(x); }).map(function (x) { return x.slice(0, 2); });
        g.edu.say.textContent = g.edu.say.getAttribute('data-first5') ? W.t('xg5_cover', { all: listText(g.edu.progs.map(function (x) { return x.slice(0, 2); })), missing: listText(missN) })
          : W.t('xg5_cover_more', { missing: listText(missN) });
        return;
      }
      g.edu.say.textContent = W.t(g.edu.progs.length === 1 ? 'xg_cover_1' : 'xg_cover', { all: listText(g.edu.progs.map(function (x) { return x.slice(0, 2); })), missing: listText(miss) });
    }
    all.forEach(function (g) { sayMissing(g); setOpen(g, g.edu.cover, g.edu.body, open(g)); });
    function update() {
      var opened = [];
      all.forEach(function (g) {
        sayMissing(g);
        if (setOpen(g, g.edu.cover, g.edu.body, open(g))) opened.push(g);
      });
      /* Chapter 5: when the last covered part opens with others at once (Show anyway), say that every part is open */
      if (grid5 && opened.length > 1 && all.every(function (g) { return !g.edu.body.hidden; })) { say(W.t('xg5_opened_all')); return; }
      /* said once per program (its first part), and once for an exercise */
      var said = {};
      opened.forEach(function (g) {
        var k = g.edu.progs.length > 1 ? 'x:' + g.edu.progs.join(',') : g.edu.progs[0];
        if (said[k]) return; said[k] = true;
        say(grid5 && g.classList.contains('xgate') ? W.t('xg5_opened') : g.edu.progs.length > 1 || g.classList.contains('xgate') ? W.t('xg_opened') : W.t('pg_opened', { p: g.edu.progs[0].slice(0, 2) }));
      });
    }
    document.addEventListener('edu-checked', update);
    document.addEventListener('edu-shown', update);
    document.querySelectorAll('.qgate[data-quiz]').forEach(function (g) {
      var id = g.getAttribute('data-quiz'), q = document.querySelector('.quiz[data-quiz="' + id + '"]');
      var rv = q && q.querySelector('.reveal');
      if (!rv) return;
      var body = wrap(g);
      var show = W.el('button', { type: 'button', class: 'btn gate-show' }, W.t('sc_show'));
      var cover = W.el('div', { class: 'gate-cover', role: 'group', tabindex: '-1', 'aria-label': W.t('qg_cover') }, [W.el('p', { class: 'gate-say', text: W.t('qg_cover') }), show]);
      g.appendChild(cover);
      g.appendChild(body);
      g.edu = { cover: cover, body: body };
      var forced = false;
      function upd() { setOpen(g, cover, body, forced || !rv.hidden); }
      show.addEventListener('click', function () { forced = true; upd(); });
      upd();
      new MutationObserver(upd).observe(rv, { attributes: true, attributeFilter: ['hidden'] });
    });
    /* a link into a covered part lands on the cover that says how to open it: the outermost closed one (a cover
       inside another closed part is not shown) */
    function toHash() {
      var id = '';
      try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }
      var t = id && document.getElementById(id);
      if (!t) return;
      var g = null;
      for (var a = t.closest('.pgate, .qgate'); a; a = a.parentElement && a.parentElement.closest('.pgate, .qgate'))
        if (a.edu && a.edu.body.hidden) g = a;
      if (!g) return;
      var first = g.classList.contains('pgate') && g.hasAttribute('data-prog') ? document.querySelector('.pgate[data-prog="' + g.getAttribute('data-prog') + '"]') : g;
      var cover = (first && first.edu && first.edu.body.hidden ? first : g).edu.cover;
      cover.scrollIntoView({ block: 'start' });
      cover.focus({ preventScroll: true });
    }
    window.addEventListener('hashchange', toHash);
    setTimeout(toHash, 0);
    /* a warm load (from the cache, or back/forward) restores the scroll position after DOMContentLoaded and moves the
       focus to the page: land on the cover again once the page has settled */
    var settle = function () { requestAnimationFrame(function () { requestAnimationFrame(toHash); }); };
    window.addEventListener('load', settle);
    window.addEventListener('pageshow', function (e) { if (e.persisted) settle(); });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
