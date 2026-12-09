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

  W.register('matrix', function (root) {
    var rows = W.EDU.matrix;
    var f = W.shell(root, W.t('matrix_title'), W.t('matrix_foot'));
    var counts = COLS.map(function (_, j) {
      return rows.filter(function (r) { return r.cells[j] && r.cells[j].kind === 'caught'; }).length;
    });
    var tb = W.el('table', { class: 'matrix' });
    var head = W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })]);
    COLS.forEach(function (c, j) {
      head.appendChild(W.el('th', { scope: 'col' }, [W.t(c), W.el('span', { class: 'sub', text: W.t('stopped_n', { n: counts[j], of: rows.length }) })]));
    });
    tb.appendChild(head);
    rows.forEach(function (r) {
      var tr = W.el('tr');
      var link = W.replayHref(r.prog);
      tr.appendChild(W.el('td', { class: 'prog' }, [W.el('a', { href: link, text: r.prog }), W.el('span', { class: 'sub', text: W.t('what_' + r.prog.slice(0, 2)) })]));
      r.cells.forEach(function (c) {
        var td = W.el('td');
        if (!c) td.appendChild(W.el('span', { class: 'tag plain', text: W.t('not_run') }));
        else td.appendChild(W.el('span', { class: 'tag ' + c.cls, html: (ICON[c.kind] || '') + '<span></span>' })).lastChild.textContent = c.text;
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, tb));
    f.body.appendChild(W.el('div', { class: 'legend', style: 'margin:12px 0 0' }, [
      W.el('span', { html: '<span class="tag caught">' + ICON.caught + W.t('lg_stopped') + '</span>' }),
      W.el('span', { html: '<span class="tag missed">' + ICON.missed + W.t('lg_missed') + '</span>' }),
      W.el('span', { html: '<span class="tag limit">' + ICON.missed + W.t('lg_limit') + '</span>' })]));
  });

  /* dot-and-range chart: one row per loop and build, a bar from 0 to the median, whiskers for min..max */
  W.register('cost', function (root) {
    var C = W.EDU.cost, loops = Object.keys(C);
    var f = W.shell(root, W.t('cost_title'), W.t('cost_foot', { env: W.EDU.cost_env.replace(/\n/g, ' · ') }));
    var rows = [];
    loops.forEach(function (l) { ['plain', 'asan'].forEach(function (b) { rows.push({ loop: l, build: b, v: C[l][b] }); }); });
    var max = Math.max.apply(null, rows.map(function (r) { return r.v.max; })) * 1.12;
    var Wd = 720, L = 150, R = 70, rowH = 34, gap = 18, top = 10;
    var H = top + rows.length * rowH + (loops.length - 1) * gap + 34;
    var s = W.svg('svg', { viewBox: '0 0 ' + Wd + ' ' + H, role: 'img', 'aria-label': W.t('cost_aria') });
    var x = function (v) { return L + (Wd - L - R) * v / max; };
    var ticks = 5, step = niceStep(max / ticks);
    for (var tv = 0; tv <= max; tv += step) {
      s.appendChild(W.svg('line', { class: 'gridl', x1: x(tv), x2: x(tv), y1: top - 4, y2: H - 26 }));
      s.appendChild(W.svg('text', { class: 'axis', x: x(tv), y: H - 10, 'text-anchor': 'middle' }, [W.svg('tspan', { style: 'font:400 11px JetBrains Mono, monospace;fill:var(--muted)', text: (+tv.toFixed(3)).toString() })]));
    }
    var y = top;
    rows.forEach(function (r, i) {
      if (i > 0 && r.loop !== rows[i - 1].loop) y += gap;
      var cy = y + rowH / 2, col = r.build === 'asan' ? 'var(--series-2)' : 'var(--series-1)';
      s.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: cy + 4, 'text-anchor': 'end', text: W.t('loop_' + r.loop) + ' · ' + W.t('build_' + r.build) }));
      var bar = W.svg('rect', { x: L, y: cy - 7, width: Math.max(1, x(r.v.median) - L - 2), height: 14, rx: 4, fill: col, opacity: 0.85 });
      s.appendChild(bar);
      s.appendChild(W.svg('line', { x1: x(r.v.min), x2: x(r.v.max), y1: cy, y2: cy, stroke: 'var(--ink)', 'stroke-width': 1.5 }));
      s.appendChild(W.svg('text', { class: 'val', x: x(r.v.max) + 8, y: cy + 4, text: r.v.median.toFixed(3) }));
      var hit = W.svg('rect', { x: L, y: y, width: Wd - L, height: rowH, fill: 'transparent', tabindex: 0 });
      W.tip(hit, function () {
        return '<b>' + W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + '</b><br>' + W.t('median') + ' ' + r.v.median.toFixed(4) + ' ns<br>'
          + W.t('range') + ' ' + r.v.min.toFixed(4) + '–' + r.v.max.toFixed(4) + ' ns<br>' + r.v.n + ' ' + W.t('runs');
      });
      s.appendChild(hit);
      y += rowH;
    });
    s.appendChild(W.svg('text', { class: 'lbl', x: Wd - R, y: H - 10, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('ns_axis') }));
    f.body.appendChild(W.el('div', { class: 'chart' }, s));
    var ratios = loops.map(function (l) { return W.t('loop_' + l) + ': ×' + (C[l].asan.median / C[l].plain.median).toFixed(2); }).join(' · ');
    f.body.appendChild(W.el('p', { style: 'margin:10px 0 0;font-size:.92rem;color:var(--ink-2)', text: W.t('cost_ratio') + ' ' + ratios }));
    var det = W.el('details', { style: 'margin-top:10px' }, [W.el('summary', { text: W.t('table_view') })]);
    var tb = W.el('table');
    tb.appendChild(W.el('tr', null, ['loop', 'build', 'median', 'min', 'max', 'runs'].map(function (h) { return W.el('th', { text: W.t('th_' + h) }); })));
    rows.forEach(function (r) {
      tb.appendChild(W.el('tr', null, [W.t('loop_' + r.loop), W.t('build_' + r.build), r.v.median.toFixed(4), r.v.min.toFixed(4), r.v.max.toFixed(4), String(r.v.n)].map(function (c) { return W.el('td', { text: c }); })));
    });
    det.appendChild(W.el('div', { class: 'table-scroll' }, tb));
    f.body.appendChild(det);
  });
  function niceStep(v) {
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }
})();
