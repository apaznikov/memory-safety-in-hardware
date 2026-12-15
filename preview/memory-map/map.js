/* map.js: the page as an address space, and the hero's reveal buttons.
   One pixel of page height is one byte. Every .obj is an object with a base (@) and a size (+), measured from the
   layout. The cursor is the reader's position: at the top of the scroll it sits on the page's base, at the bottom on
   its last byte. A capability (the page object) brackets the whole document; a push past its end is refused. */
(function () {
  'use strict';
  var root = document.documentElement;

  /* ---- predict first: three outcomes stay hidden until the reader asks */
  [].forEach.call(document.querySelectorAll('.acc.ask .reveal'), function (b) {
    b.addEventListener('click', function () {
      var li = b.closest('.acc'), i = li.getAttribute('data-i');
      var note = document.getElementById('n' + i);
      li.classList.add('shown'); if (note) note.classList.add('shown');
      b.setAttribute('aria-expanded', 'true');
      var v = document.getElementById('v' + i);
      if (v) { v.setAttribute('tabindex', '-1'); v.focus({ preventScroll: true }); }
    });
  });

  /* ---- theme */
  var tb = document.querySelector('.theme');
  function effective() {
    var t = root.getAttribute('data-theme');
    if (t) return t;
    return window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  }
  function label() { if (tb) tb.textContent = effective() === 'dark' ? 'Switch to light' : 'Switch to dark'; }
  if (tb) tb.addEventListener('click', function () {
    var n = effective() === 'dark' ? 'light' : 'dark';
    root.setAttribute('data-theme', n);
    try { localStorage.setItem('msih-theme', n); } catch (e) {}
    label();
  });
  label();

  /* ---- the address space */
  var rail = document.querySelector('.rail');
  if (!rail) return;
  var labels = rail.querySelector('.r-labels'), bounds = rail.querySelector('.r-bounds');
  var objb = rail.querySelector('.r-obj'), cur = rail.querySelector('.r-cursor'), ro = rail.querySelector('.r-ro');
  var endmark = document.querySelector('.endmark'), emAddr = document.querySelector('.em-addr');
  var objs = [].slice.call(document.querySelectorAll('.content .obj'));
  var docH = 0, spans = [], here = null, ticking = false, refusedUntil = 0, refuseTimer = 0;

  function hex(n) { var s = Math.max(0, Math.round(n)).toString(16); while (s.length < 4) s = '0' + s; return '0x' + s; }

  function layout() {
    docH = Math.max(root.scrollHeight, document.body.scrollHeight);
    var sy = window.scrollY || window.pageYOffset || 0;
    spans = objs.map(function (o) { return { el: o, b: Math.round(o.getBoundingClientRect().top + sy) }; });
    spans.forEach(function (s, i) { s.e = i + 1 < spans.length ? spans[i + 1].b : docH; });
    spans.forEach(function (s) {
      var h = s.el.querySelector(':scope > .ohdr');
      if (!h) return;
      h.querySelector('.o-base').textContent = '@' + hex(s.b);
      h.querySelector('.o-size').textContent = '+' + hex(s.e - s.b);
    });
    var f = document.createDocumentFragment(), a;
    for (a = 256; a < docH - 24; a += 256) {
      var sp = document.createElement('span'); sp.style.top = a + 'px'; sp.textContent = hex(a); f.appendChild(sp);
    }
    labels.textContent = ''; labels.appendChild(f);
    var g = document.createDocumentFragment();
    spans.forEach(function (s) { var i = document.createElement('i'); i.style.top = s.b + 'px'; g.appendChild(i); });
    bounds.textContent = ''; bounds.appendChild(g);
    if (emAddr) emAddr.textContent = '@' + hex(docH);
    update();
  }

  function cursorY() {
    var vh = window.innerHeight, max = Math.max(0, docH - vh);
    var s = Math.min(Math.max(window.scrollY || 0, 0), max);
    var p = max ? s / max : 0;
    return Math.min(docH - 1, Math.round(s + p * (vh - 1)));
  }

  function update() {
    ticking = false;
    var y = cursorY();
    cur.style.transform = 'translateY(' + y + 'px)';
    if (Date.now() >= refusedUntil) ro.textContent = '@' + hex(y);
    ro.style.marginTop = y < 10 ? (10 - y) + 'px' : (y > docH - 10 ? (docH - 10 - y) + 'px' : '0');
    var s = null;
    for (var i = 0; i < spans.length; i++) if (y >= spans[i].b && y < spans[i].e) { s = spans[i]; break; }
    if (s && s !== here) {
      if (here) here.el.classList.remove('here');
      s.el.classList.add('here'); here = s;
    }
    if (s) { objb.style.top = s.b + 'px'; objb.style.height = (s.e - s.b) + 'px'; }
  }
  function onScroll() { if (!ticking) { ticking = true; requestAnimationFrame(update); } }

  /* the payoff: the cursor cannot step past the page object's end */
  function atEnd() { return (window.scrollY || 0) + window.innerHeight >= docH - 2; }
  function refuse() {
    var now = Date.now();
    if (now < refusedUntil - 1100) return;
    refusedUntil = now + 1500;
    rail.classList.remove('refused'); void rail.offsetWidth; rail.classList.add('refused');
    ro.textContent = '@' + hex(docH) + ' ✕';
    if (endmark) endmark.classList.add('hit');
    clearTimeout(refuseTimer);
    refuseTimer = setTimeout(function () { refusedUntil = 0; rail.classList.remove('refused'); update(); }, 1500);
  }
  window.addEventListener('wheel', function (e) { if (e.deltaY > 0 && atEnd()) refuse(); }, { passive: true });
  window.addEventListener('keydown', function (e) {
    var t = e.target && e.target.tagName;
    if (t === 'INPUT' || t === 'TEXTAREA' || t === 'SELECT') return;
    if ((e.key === 'ArrowDown' || e.key === 'PageDown' || e.key === 'End' || (e.key === ' ' && t !== 'BUTTON' && t !== 'A')) && atEnd()) refuse();
  });
  var ty = null;
  window.addEventListener('touchstart', function (e) { ty = e.touches[0].clientY; }, { passive: true });
  window.addEventListener('touchmove', function (e) { if (ty != null && ty - e.touches[0].clientY > 28 && atEnd()) { refuse(); ty = null; } }, { passive: true });

  window.addEventListener('scroll', onScroll, { passive: true });
  var raf = 0;
  function relayout() { cancelAnimationFrame(raf); raf = requestAnimationFrame(layout); }
  window.addEventListener('resize', relayout);
  if (window.ResizeObserver) new ResizeObserver(relayout).observe(document.querySelector('.content'));
  if (document.fonts && document.fonts.ready) document.fonts.ready.then(relayout);
  window.addEventListener('load', relayout);
  layout();
})();
