/* gate.js: predict first. What states a program's outcome after its prediction row is covered until the reader has
   predicted that program for ASan and Capstone in its row, or asks to see it ("Show anyway", remembered per program and
   shared with the program's memory scene). build.py's gate_zones wraps those parts in <div class="pgate" data-prog=P>;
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
  function predicted(P) {
    var p = W.store.get('predictions', {}) || {};
    return p[P + ':1'] !== undefined && p[P + ':2'] !== undefined;
  }
  function shown(P) { return !!(W.store.get('scene-shown', {}) || {})[P]; }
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
    var byProg = {};
    document.querySelectorAll('.pgate[data-prog]').forEach(function (g) {
      var P = g.getAttribute('data-prog'), n = P.slice(0, 2), first = g.hasAttribute('data-first');
      var body = wrap(g);
      var kids = [W.el('p', { class: 'gate-say', text: W.t(first ? 'pg_cover' : 'pg_cover_more', { p: n }) })];
      if (first) kids.push(W.el('button', { type: 'button', class: 'btn gate-predict', on: { click: function () {
        /* the first cell still to predict, ASan before Capstone */
        var p = W.store.get('predictions', {}) || {}, j = p[P + ':1'] === undefined ? 1 : 2;
        var c = document.querySelector('[data-widget=predict][data-arg="' + P + '"] [data-key="' + P + ':' + j + '"]');
        if (c) { c.scrollIntoView({ block: 'center', behavior: W.reduced ? 'auto' : 'smooth' }); c.focus({ preventScroll: true }); }
      } } }, [W.t('sc_predict'), W.el('span', { 'aria-hidden': 'true', text: ' ↑' })]));
      kids.push(W.el('button', { type: 'button', class: 'btn gate-show', on: { click: function () {
        var m = W.store.get('scene-shown', {}) || {};
        m[P] = true; W.store.set('scene-shown', m);
        document.dispatchEvent(new CustomEvent('edu-shown', { detail: P }));
      } } }, W.t('sc_show')));
      var cover = W.el('div', { class: 'gate-cover', role: 'group', tabindex: '-1', 'aria-label': W.t('pg_label', { p: n }) }, kids);
      g.appendChild(cover);
      g.appendChild(body);
      g.edu = { cover: cover, body: body };
      (byProg[P] = byProg[P] || []).push(g);
      setOpen(g, cover, body, predicted(P) || shown(P));
    });
    function update(P) {
      var opened = false;
      (byProg[P] || []).forEach(function (g) { opened = setOpen(g, g.edu.cover, g.edu.body, predicted(P) || shown(P)) || opened; });
      if (opened) say(W.t('pg_opened', { p: P.slice(0, 2) }));
    }
    document.addEventListener('edu-predictions', function () { Object.keys(byProg).forEach(update); });
    document.addEventListener('edu-shown', function (ev) { update(ev.detail); });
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
    /* a link into a covered part lands on the cover that says how to open it */
    function toHash() {
      var id = '';
      try { id = decodeURIComponent(location.hash.slice(1)); } catch (e) { return; }
      var t = id && document.getElementById(id);
      var g = t && t.closest('.pgate, .qgate');
      if (!g || !g.edu || !g.edu.body.hidden) return;
      var first = g.classList.contains('pgate') ? document.querySelector('.pgate[data-prog="' + g.getAttribute('data-prog') + '"]') : g;
      var cover = (first && first.edu ? first : g).edu.cover;
      cover.scrollIntoView({ block: 'start' });
      cover.focus({ preventScroll: true });
    }
    window.addEventListener('hashchange', toHash);
    setTimeout(toHash, 0);
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
