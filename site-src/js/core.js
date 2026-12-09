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
