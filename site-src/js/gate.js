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
