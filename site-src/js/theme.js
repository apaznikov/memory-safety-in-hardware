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
