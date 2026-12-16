/* gate.js: predict first. What states a program's outcome after its prediction row is covered until the reader has
   predicted that program for ASan and Capstone in its row, or asks to see it ("Show anyway", remembered per program and
   shared with the program's memory scene). build.py's gate_zones wraps those parts in <div class="pgate" data-prog=P>;
   the first of a program's covered parts says why and offers both ways in, the later ones say only that they are
   covered. An explanation that answers a quiz right above it (<div class="qgate" data-quiz=ID>) opens once that quiz is
   answered. Without JavaScript nothing is covered. */
(function () {
  'use strict';
  var W = window.W;
  function predicted(P) {
    var p = W.store.get('predictions', {}) || {};
    return p[P + ':1'] !== undefined && p[P + ':2'] !== undefined;
  }
  function shown(P) { return !!(W.store.get('scene-shown', {}) || {})[P]; }
  function wrap(g) {
    var body = W.el('div', { class: 'gate-body' });
    while (g.firstChild) body.appendChild(g.firstChild);
    return body;
  }
  function init() {
    document.querySelectorAll('.pgate[data-prog]').forEach(function (g) {
      var P = g.getAttribute('data-prog'), n = P.slice(0, 2), first = g.hasAttribute('data-first');
      var body = wrap(g);
      var kids = [W.el('p', { class: 'gate-say', text: W.t(first ? 'pg_cover' : 'pg_cover_more', { p: n }) })];
      if (first) kids.push(W.el('button', { type: 'button', class: 'btn gate-predict', on: { click: function () {
        var c = document.querySelector('[data-widget=predict][data-arg="' + P + '"] .pcell');
        if (c) { c.scrollIntoView({ block: 'center', behavior: W.reduced ? 'auto' : 'smooth' }); c.focus({ preventScroll: true }); }
      } } }, [W.t('sc_predict'), W.el('span', { 'aria-hidden': 'true', text: ' ↑' })]));
      kids.push(W.el('button', { type: 'button', class: 'btn gate-show', on: { click: function () {
        var m = W.store.get('scene-shown', {}) || {};
        m[P] = true; W.store.set('scene-shown', m);
        document.dispatchEvent(new CustomEvent('edu-shown', { detail: P }));
      } } }, W.t('sc_show')));
      var cover = W.el('div', { class: 'gate-cover', role: 'group', 'aria-label': W.t('pg_label', { p: n }) }, kids);
      g.appendChild(cover);
      g.appendChild(body);
      function upd() {
        var open = predicted(P) || shown(P);
        body.hidden = !open; cover.hidden = open; g.classList.toggle('covered', !open);
        if (open && W.fitAll) W.fitAll();
      }
      upd();
      document.addEventListener('edu-predictions', upd);
      document.addEventListener('edu-shown', function (ev) { if (ev.detail === P) upd(); });
    });
    document.querySelectorAll('.qgate[data-quiz]').forEach(function (g) {
      var id = g.getAttribute('data-quiz'), q = document.querySelector('.quiz[data-quiz="' + id + '"]');
      var rv = q && q.querySelector('.reveal');
      if (!rv) return;
      var body = wrap(g);
      var show = W.el('button', { type: 'button', class: 'btn gate-show' }, W.t('sc_show'));
      var cover = W.el('div', { class: 'gate-cover', role: 'group', 'aria-label': W.t('qg_cover') }, [W.el('p', { class: 'gate-say', text: W.t('qg_cover') }), show]);
      g.appendChild(cover);
      g.appendChild(body);
      var forced = false;
      function upd() {
        var open = forced || !rv.hidden;
        body.hidden = !open; cover.hidden = open; g.classList.toggle('covered', !open);
        if (open && W.fitAll) W.fitAll();
      }
      show.addEventListener('click', function () { forced = true; upd(); });
      upd();
      new MutationObserver(upd).observe(rv, { attributes: true, attributeFilter: ['hidden'] });
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
