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
