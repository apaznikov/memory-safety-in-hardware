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
