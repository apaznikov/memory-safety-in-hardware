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
  /* cells whose recorded outcome flips under another build or an ASan run-time option, each such configuration run on
     the same host (runs/2026-12-15/x86-variants): x86-64 02 and 08 (Ubuntu's gcc 13 with its default _FORTIFY_SOURCE
     aborts both; clang with -fstack-protector-strong or -D_FORTIFY_SOURCE=2 aborts 02), ASan 04 and 10
     (-fsanitize=address,pointer-subtract with detect_invalid_pointer_pairs=1 stops both at b - a, records
     *.asan-pointer-pairs), ASan 05 (quarantine_size_mb=0), ASan 07 (detect_stack_use_after_return=0) and ASan 08 (gcc's
     ASan build is fortified). They are shown, marked, and not scored. Key: program:column. */
  var DEPENDS = { '02-stack-overflow:0': 1, '08-intra-object:0': 1, '04-overflow-into-neighbour:1': 1, '05-use-after-free:1': 1,
    '07-use-after-return:1': 1, '08-intra-object:1': 1, '10-overflow-between-locals:1': 1 };
  function depends(prog, j) { return !!DEPENDS[prog + ':' + j]; }
  function depMark() {   /* the dagger is visual; its meaning is read out */
    return W.el('span', null, [W.el('sup', { class: 'dep', 'aria-hidden': 'true', title: W.t('dep_title'), style: 'margin-left:3px;font-weight:700;color:var(--warn)', text: '\u2020' }),
      W.el('span', { class: 'sr-only', text: ' (' + W.t('not_scored') + ')' })]);
  }

  /* where each program's replay is: core.js finds it (EDU.prog_page). Program 10 has no replay; its Capstone section in
     Chapter 2 shows the store and the records. */
  function progHref(prog) { return W.replayHref(prog); }   /* one table of replay pages, in core.js */
  W.progHref = progHref;

  /* the detection matrix. Memory errors are counted and come first; legal C (program 09) is shown after them, apart,
     and not counted. With opts.predictions it also shows the reader's own predictions next to the records and scores
     them. */
  /* what a prediction is scored against: a memory error's caught or missed; for legal C (09), stopped where the machine
     refused it and not stopped where it ran, as C allows */
  function scoreKind(r, c) {
    if (!c) return null;
    if (r.kind === 'memory-error') return c.kind === 'caught' || c.kind === 'missed' ? c.kind : null;
    if (c.kind === 'legal') return c.cause !== undefined ? 'caught' : 'missed';
    return null;
  }
  W.scoreKind = scoreKind;
  function matrixTable(rows, opts) {
    rows = rows.filter(function (r) { return r.kind === 'memory-error'; })
      .concat(rows.filter(function (r) { return r.kind !== 'memory-error'; }));
    var errs = rows.filter(function (r) { return r.kind === 'memory-error'; });
    var tb = W.el('table', { class: 'matrix' }, W.el('caption', { class: 'sr-only', text: W.t('matrix_title') }));
    var head = W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })]);
    COLS.forEach(function (c, j) {
      var played = errs.filter(function (r) { return r.cells[j]; });
      var caught = played.filter(function (r) { return r.cells[j].kind === 'caught'; }).length;
      head.appendChild(W.el('th', { scope: 'col', class: j >= 2 ? 'cap-col' : '' }, [
        W.el('span', { class: 'big', text: played.length ? caught + '/' + played.length : '\u2013' }),
        W.el('span', { class: 'colname', text: W.t(c) }),
        W.el('span', { class: 'sub', text: played.length ? W.t('stopped_word') : (j === 3 && !W.EDU.board ? W.t('pending') : W.t('not_run')) })]));
    });
    tb.appendChild(head);
    var groupShown = false;
    rows.forEach(function (r) {
      if (r.kind !== 'memory-error' && !groupShown) {
        groupShown = true;
        tb.appendChild(W.el('tr', { class: 'group' }, W.el('td', { colspan: 5, text: W.t('legal_group') })));
      }
      var tr = W.el('tr');
      tr.appendChild(W.el('th', { class: 'prog', scope: 'row' }, [W.el('a', { href: W.replayHref(r.prog), text: r.prog }), W.el('span', { class: 'sub', text: r.title })]));
      r.cells.forEach(function (c, j) {
        var td = W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': W.t(COLS[j]) });
        if (!c) td.appendChild(W.el('span', { class: 'tag plain', text: j === 3 && !W.EDU.board ? W.t('pending') : W.t('not_run') }));
        else {
          var tag = W.el('span', { class: 'tag ' + c.cls + (c.kind === 'caught' ? ' solid' : ''), title: c.text, html: (ICON[c.kind] || '') + '<span></span>' });
          tag.lastChild.textContent = shortText(c);
          td.appendChild(tag);
          if (r.kind === 'memory-error' && depends(r.prog, j)) td.appendChild(depMark());
        }
        var sk = j < 3 ? scoreKind(r, c) : null;
        if (opts && opts.predictions && sk) {
          var guess = opts.predictions[r.prog + ':' + j];
          if (guess && depends(r.prog, j)) {
            td.appendChild(W.el('span', { class: 'guess', title: W.t('dep_title') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }), W.t('you_' + guess) + ' \u00b7 ' + W.t('dep_word')]));
          } else if (guess) {
            /* the prediction in words: a cross on this site means "stopped", so a wrong prediction is not marked with one */
            var hit = guess === sk;
            td.appendChild(W.el('span', { class: 'guess ' + (hit ? 'hit' : 'miss'), title: W.t('your_guess') }, [
              W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }),
              hit ? W.el('span', { 'aria-hidden': 'true', text: '\u2713 ' }) : null,
              W.t('you_' + guess),
              W.el('span', { class: hit ? 'sr-only' : '', text: hit ? ', ' + W.t('guess_right') : ' \u00b7 ' + W.t('guess_wrong') })]));
          }
        }
        tr.appendChild(td);
      });
      tb.appendChild(tr);
    });
    return tb;
  }
  W.matrixTable = matrixTable;

  W.register('matrix', function (root) {
    var rows = W.EDU.matrix;
    var preds = W.store.get('predictions', null);
    var f = W.shell(root, W.t('matrix_title'), W.t('matrix_foot'));
    /* only this matrix's cells count: a key left by an older version of the grid is ignored */
    var mine = null, hits = 0, tot = 0;
    if (preds) rows.forEach(function (r) {
      r.cells.forEach(function (c, j) {
        var g = preds[r.prog + ':' + j], sk = j < 3 ? scoreKind(r, c) : null;
        if (g && j < 3) mine = preds;
        if (g && sk && !depends(r.prog, j)) { tot++; if (g === sk) hits++; }
      });
    });
    if (mine) {
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_line', { h: hits, t: tot }) }));
    } else {
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_none') }));
    }
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, matrixTable(rows, { predictions: mine })));
    f.body.appendChild(W.el('div', { class: 'legend', style: 'margin:12px 0 0' }, [
      W.el('span', { html: '<span class="tag caught solid">' + ICON.caught + W.t('lg_stopped') + '</span>' }),
      W.el('span', { html: '<span class="tag missed">' + ICON.missed + W.t('lg_missed') + '</span>' }),
      W.el('span', { html: '<span class="tag legal">' + W.t('lg_legal') + '</span>' })]));
  });

  /* Predict the matrix before seeing it. Each cell cycles ? -> stopped -> not stopped. A cell in DEPENDS can be
     predicted for the stated build, but is marked and not scored. "widget predict PROGRAM" is that program's row alone,
     in its own chapter, before its Capstone record; Chapter 5's grid (no argument) collects every row. Both keep the
     answers under the same keys, so a prediction made in one shows in the other. */
  W.register('predict', function (root, only) {
    var rows = W.EDU.matrix.filter(function (r) { return !only || r.prog === only; });
    if (only && rows.length !== 1) throw new Error('predict: no program ' + only);
    var preds = W.store.get('predictions', {}) || {};
    /* the instructions come before the 27 cells (they were the footer, after them) and describe the table; a single
       row keeps them in a fold, since every program's chapter has one */
    /* legal C (09) has no bug to stop: its row asks which machine refuses the access */
    var f = W.shell(root, W.t(only && rows[0].kind !== 'memory-error' ? 'pred_title_legal' : 'pred_title'));
    var howId = W.nextId('pred-how');
    var how = W.el('p', { id: howId, class: 'pred-how', html: W.t('pred_foot') });
    f.body.appendChild(only ? W.el('details', { class: 'pred-fold' }, [W.el('summary', { text: W.t('pred_how') }), how]) : how);
    var tb = W.el('table', { class: 'matrix predict', 'aria-describedby': howId }, W.el('caption', { class: 'sr-only', text: W.t('pred_title') }));
    tb.appendChild(W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })].concat(COLS.slice(0, 3).map(function (c, j) { return W.el('th', { scope: 'col', class: j >= 2 ? 'cap-col' : '', text: W.t(j === 2 ? 'm_cap' : c) }); }))));
    var count = W.el('span', { class: 'mono', role: 'status', style: 'font-size:.85rem;color:var(--muted)' });
    function label(v) { return v === 'caught' ? '\u2715 ' + W.t('you_caught') : v === 'missed' ? '\u2192 ' + W.t('you_missed') : '?'; }
    /* a cell's name has the words, not the glyphs, and says when the cell is not scored */
    function name(r, j, v) { return r.title + ', ' + W.t(j === 2 ? 'm_cap' : COLS[j]) + ': ' + (v ? W.t('you_' + v) : W.t('pred_none')) + (depends(r.prog, j) ? ' (' + W.t('not_scored') + ')' : ''); }
    function paint(b, r, j, v) {
      b.className = 'pcell ' + (v || 'none'); b.textContent = label(v);
      if (depends(r.prog, j)) b.appendChild(W.el('span', { class: 'dep', 'aria-hidden': 'true', title: W.t('dep_title'), text: ' \u2020' }));
      b.setAttribute('aria-label', name(r, j, v));
    }
    function upd() {   /* count only this grid's cells, never a key left over from an older version */
      var n = 0; rows.forEach(function (r) { for (var j = 0; j < 3; j++) if (preds[r.prog + ':' + j] !== undefined) n++; });
      count.textContent = W.t('pred_count', { n: n, of: rows.length * 3 });
    }
    rows.forEach(function (r) {
      var tr = W.el('tr', null, W.el('th', { class: 'prog', scope: 'row' }, [W.el('span', { text: r.prog.slice(0, 2) + ' \u00b7 ' + r.title })]));
      [0, 1, 2].forEach(function (j) {
        var key = r.prog + ':' + j, b = W.el('button', { type: 'button', 'data-key': key });   /* the memory scenes jump here */
        paint(b, r, j, preds[key]);
        b.addEventListener('click', function () {
          /* read, merge, write: another row on this page (or another tab) may have saved since this grid was drawn */
          preds = W.store.get('predictions', {}) || {};
          var v = preds[key] === undefined ? 'caught' : preds[key] === 'caught' ? 'missed' : undefined;
          if (v) preds[key] = v; else delete preds[key];
          W.store.set('predictions', preds);
          document.dispatchEvent(new CustomEvent('edu-predictions'));
          paint(b, r, j, v);
          upd();
        });
        tr.appendChild(W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': W.t(j === 2 ? 'm_cap' : COLS[j]) }, b));
      });
      tb.appendChild(tr);
    });
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, tb));
    if (only) return;   /* one row: no count, no Clear (it would clear the other chapters' rows), no link away */
    var reset = W.el('button', { class: 'btn', type: 'button', text: W.t('pred_reset') });
    reset.addEventListener('click', function () {
      preds = {}; W.store.set('predictions', preds); root.innerHTML = ''; W.mount(root); document.dispatchEvent(new CustomEvent('edu-predictions'));
      /* the grid was rebuilt: focus its first cell (not the page) and say what happened */
      var first = root.querySelector('.pcell'), st = root.querySelector('[role=status]');
      if (first) first.focus();
      if (st) setTimeout(function () { st.textContent = W.t('pred_cleared') + ' \u00b7 ' + st.textContent; }, 60);
    });
    f.body.appendChild(W.el('div', { class: 'controls' }, [count, reset, W.el('a', { class: 'btn primary', href: '#matrix', text: W.t('pred_check') })]));
    upd();
  });

  /* dot-and-range chart: one row per loop and build, a bar from 0 to the median, whiskers for min..max */
  /* a number in the page's language: Russian writes the decimal comma */
  function dec(t) { return document.documentElement.lang === 'ru' ? t.replace('.', ',') : t; }
  function num(v, d) { return dec(v.toFixed(d)); }

  W.register('cost', function (root) {
    var C = W.EDU.cost, loops = Object.keys(C), ns = ' ' + W.t('unit_ns');
    var f = W.shell(root, W.t('cost_title'), W.t('cost_foot', { env: W.EDU.cost_env.replace(/\n/g, ' · ') }));
    f.body.appendChild(W.el('div', { class: 'big-ratios' }, loops.map(function (l) {
      return W.el('div', { class: 'ratio' }, [W.el('b', { text: '\u00d7' + num(C[l].asan.median / C[l].plain.median, 2) }), W.el('span', { text: W.t('ratio_of', { l: W.t('loop_' + l) }) })]);
    })));
    var rows = [];
    loops.forEach(function (l) { ['plain', 'asan'].forEach(function (b) { rows.push({ loop: l, build: b, v: C[l][b] }); }); });
    var max = Math.max.apply(null, rows.map(function (r) { return r.v.max; })) * 1.12;
    var Wd = 720, L = 150, R = 70, rowH = 34, gap = 18, top = 10;
    var H = top + rows.length * rowH + (loops.length - 1) * gap + 50;
    var s = W.svg('svg', { viewBox: '0 0 ' + Wd + ' ' + H, role: 'group', 'aria-label': W.t('cost_aria') });
    var x = function (v) { return L + (Wd - L - R) * v / max; };
    var ticks = 5, step = niceStep(max / ticks);
    for (var tv = 0; tv <= max; tv += step) {
      s.appendChild(W.svg('line', { class: 'gridl', x1: x(tv), x2: x(tv), y1: top - 4, y2: H - 40 }));
      s.appendChild(W.svg('text', { class: 'axis', x: x(tv), y: H - 26, 'text-anchor': 'middle' }, [W.svg('tspan', { style: 'font:400 11px JetBrains Mono, monospace;fill:var(--muted)', text: dec(String(+tv.toFixed(3))) })]));
    }
    var y = top, pinned = W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: 0, width: L - 4, height: H - 30 })]);
    rows.forEach(function (r, i) {
      if (i > 0 && r.loop !== rows[i - 1].loop) y += gap;
      var cy = y + rowH / 2, col = r.build === 'asan' ? 'var(--series-2)' : 'var(--series-1)';
      pinned.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: cy + 4, 'text-anchor': 'end', text: ((W.EDU.i18n || {})['loop_short_' + r.loop] || W.t('loop_' + r.loop)) + ' · ' + W.t('build_' + r.build) }));   /* a language whose loop names are long gives short axis labels */
      var bar = W.svg('rect', { x: L, y: cy - 7, width: Math.max(1, x(r.v.median) - L - 2), height: 14, rx: 4, fill: col, opacity: 0.85 });
      s.appendChild(bar);
      s.appendChild(W.svg('line', { x1: x(r.v.min), x2: x(r.v.max), y1: cy, y2: cy, stroke: 'var(--ink)', 'stroke-width': 1.5 }));
      s.appendChild(W.svg('text', { class: 'val', x: x(r.v.max) + 8, y: cy + 4, text: num(r.v.median, 3) }));
      var hit = W.svg('rect', { x: L, y: y, width: Wd - L, height: rowH, fill: 'transparent', tabindex: 0, role: 'img',
        'aria-label': W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + ': ' + W.t('median') + ' ' + num(r.v.median, 4) + ns + ', '
          + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + ', ' + r.v.n + ' ' + W.t('runs') });
      W.tip(hit, function () {
        return '<b>' + W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + '</b><br>' + W.t('median') + ' ' + num(r.v.median, 4) + ns + '<br>'
          + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + '<br>' + r.v.n + ' ' + W.t('runs');
      });
      s.appendChild(hit);
      y += rowH;
    });
    s.appendChild(pinned);
    s.appendChild(W.svg('text', { class: 'lbl', x: L + (Wd - L - R) / 2, y: H - 6, 'text-anchor': 'middle', style: 'font-size:11.5px', text: W.t('ns_axis') }));
    f.body.appendChild(W.el('div', { class: 'chart' }, s));
    var det = W.el('details', { style: 'margin-top:10px' }, [W.el('summary', { text: W.t('table_view') })]);
    var tb = W.el('table');
    tb.appendChild(W.el('tr', null, ['loop', 'build', 'median', 'min', 'max', 'runs'].map(function (h) { return W.el('th', { scope: 'col', text: W.t('th_' + h) }); })));
    rows.forEach(function (r) {
      tb.appendChild(W.el('tr', null, [W.t('loop_' + r.loop), W.t('build_' + r.build), num(r.v.median, 4), num(r.v.min, 4), num(r.v.max, 4), String(r.v.n)].map(function (c) { return W.el('td', { text: c }); })));
    });
    det.appendChild(W.el('div', { class: 'table-scroll' }, tb));
    f.body.appendChild(det);
  });
  function shortText(c) {   /* from the cell's fields, never its words: the text is in the page's language */
    if (c.kind === 'legal') return c.cause !== undefined ? W.t('short_refused', { c: c.cause }) : W.t('short_legal');
    if (c.cause !== undefined) return W.t('short_cause', { c: c.cause });
    if (c.report) return c.report;
    if (c.libc) return W.t('short_libc');
    if (c.kind === 'missed') return W.t('short_missed');
    return c.text;
  }
  function niceStep(v) {
    var p = Math.pow(10, Math.floor(Math.log10(v))), n = v / p;
    return (n < 1.5 ? 1 : n < 3 ? 2 : n < 7 ? 5 : 10) * p;
  }

  /* Comments hidden in a program listing (build.py src_block): a comment that would answer a question on the page is
     replaced by a labelled marker. It comes back when you click the marker, when you answer the quiz in the same
     section (kind "quiz"), or when you have predicted all three machines for that program in the grid (kind "grid"). */
  function revealGroup(g, focus) {
    document.querySelectorAll('.hid-cmt[data-group="' + g + '"]').forEach(function (n) {
      if (focus && n === focus) {   /* the button removes itself: focus moves to the text it revealed, not to the page */
        var sp = W.el('span', { class: 'revealed-cmt', tabindex: '-1', text: n.getAttribute('data-orig') });
        n.parentNode.replaceChild(sp, n); sp.focus();
      } else n.parentNode.replaceChild(document.createTextNode(n.getAttribute('data-orig')), n);
    });
  }
  function sectionQuiz(pre) {
    for (var e = pre.nextElementSibling; e; e = e.nextElementSibling) {
      if (/^H[1-3]$/.test(e.tagName)) return null;
      if (e.matches('.quiz')) return e;
    }
    return null;
  }
  function initHidden() {
    document.addEventListener('click', function (ev) {
      var b = ev.target.closest && ev.target.closest('button.hid-cmt');
      if (b) revealGroup(b.getAttribute('data-group'), b);
    });
    document.querySelectorAll('button.hid-cmt[data-kind="quiz"]').forEach(function (b) {
      var q = sectionQuiz(b.closest('pre')), rv = q && q.querySelector('.reveal'), g = b.getAttribute('data-group');
      if (!rv) return;
      if (!rv.hidden) { revealGroup(g); return; }
      var mo = new MutationObserver(function () { if (!rv.hidden) { mo.disconnect(); revealGroup(g); } });
      mo.observe(rv, { attributes: true, attributeFilter: ['hidden'] });
    });
    function gridCheck() {
      var preds = W.store.get('predictions', {}) || {};
      document.querySelectorAll('button.hid-cmt[data-kind="grid"]').forEach(function (b) {
        var p = b.getAttribute('data-prog');
        if (preds[p + ':0'] && preds[p + ':1'] && preds[p + ':2']) revealGroup(b.getAttribute('data-group'));
      });
    }
    document.addEventListener('edu-predictions', gridCheck);
    gridCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHidden); else initHidden();
})();
