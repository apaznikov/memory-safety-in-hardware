/* Evidence start page: theme, predict-first reveals, and the log's key. */
(function () {
  var root = document.documentElement;
  function set(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }

  /* theme */
  var tb = document.querySelector('.theme');
  function isDark() {
    var t = root.getAttribute('data-theme');
    if (t) return t === 'dark';
    return !!(window.matchMedia && matchMedia('(prefers-color-scheme: dark)').matches);
  }
  function label() { tb.setAttribute('aria-label', isDark() ? 'Switch to the light theme' : 'Switch to the dark theme'); }
  label();
  tb.addEventListener('click', function () {
    var next = isDark() ? 'light' : 'dark';
    root.setAttribute('data-theme', next); set('msih-theme', next); label();
  });

  /* one pointer, four accesses: each outcome stays hidden until asked for */
  document.querySelectorAll('.slide.q .ask').forEach(function (b) {
    b.addEventListener('click', function () {
      var row = b.closest('.slide');
      var open = !row.classList.contains('open');
      row.classList.toggle('open', open);
      b.setAttribute('aria-expanded', open ? 'true' : 'false');
    });
  });

  /* the ten programs: ASan and Capstone results hidden until shown */
  var btn = document.querySelector('.seal-btn');
  var tbl = document.getElementById('ledger');
  tbl.classList.add('sealed');
  tbl.querySelectorAll('tbody tr').forEach(function (tr, i) { tr.style.setProperty('--r', i); });
  btn.addEventListener('click', function () {
    var open = tbl.classList.contains('sealed');
    tbl.classList.toggle('sealed', !open);
    tbl.classList.toggle('unsealing', open);
    btn.setAttribute('aria-expanded', open ? 'true' : 'false');
    if (!open) tbl.querySelectorAll('td.opened').forEach(function (td) { td.classList.remove('opened'); });
  });
  /* a single cell can be opened by pointer; the button above covers the keyboard */
  tbl.querySelectorAll('td.s').forEach(function (td) {
    var s = document.createElement('button');
    s.type = 'button'; s.className = 'cell-seal'; s.tabIndex = -1;
    s.setAttribute('aria-label', 'Show ' + td.getAttribute('data-what'));
    s.textContent = 'hidden';
    s.addEventListener('click', function () { td.classList.add('opened'); });
    td.insertBefore(s, td.firstChild);
  });

  /* key and marks: hover, focus or tap either to light the other */
  var log = document.querySelector('.log');
  var pinned = null;
  function light(k, on) {
    log.classList.toggle('focusing', on);
    log.querySelectorAll('mark[data-k="' + k + '"]').forEach(function (m) { m.classList.toggle('lit', on); });
    var li = document.querySelector('.key li[data-k="' + k + '"]');
    if (li) li.classList.toggle('lit', on);
  }
  function clear() { log.querySelectorAll('mark.lit').forEach(function (m) { m.classList.remove('lit'); }); document.querySelectorAll('.key li.lit').forEach(function (l) { l.classList.remove('lit'); }); log.classList.remove('focusing'); }
  function show(k) { clear(); light(k, true); }
  function rest() { clear(); if (pinned) light(pinned, true); }
  document.querySelectorAll('.key li').forEach(function (li) {
    var k = li.getAttribute('data-k');
    li.addEventListener('mouseenter', function () { show(k); });
    li.addEventListener('mouseleave', rest);
    li.addEventListener('focus', function () { show(k); });
    li.addEventListener('blur', rest);
    li.addEventListener('click', function () { pinned = pinned === k ? null : k; rest(); });
  });
  log.querySelectorAll('mark').forEach(function (m) {
    var k = m.getAttribute('data-k');
    m.addEventListener('mouseenter', function () { show(k); });
    m.addEventListener('mouseleave', rest);
    m.addEventListener('click', function () { pinned = pinned === k ? null : k; rest(); });
  });
})();
