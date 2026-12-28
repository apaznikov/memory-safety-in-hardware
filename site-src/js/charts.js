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
  /* The grid states the build it asks about (clang's ASan with its default options), and that build's record decides
     every ASan cell, so the ASan cells are scored; the options that change 04, 05, 07, 08 and 10 stay in the table's
     note. Only the x86-64 cells of 02 and 08 keep the mark: that column is recall and not scored in any case. */
  var DEPENDS = { '02-stack-overflow:0': 1, '08-intra-object:0': 1 };
  function depends(prog, j) { return !!DEPENDS[prog + ':' + j]; }
  /* open questions (review round 7): cells that no rule taught before their row decides, so no answer is expected.
     Whether the compiler narrows a pointer is its own decision: Capstone 10 (a local array whose address never leaves
     main) and Capstone 08 (a pointer to a struct field); whether the allocator rounds a 10-byte request's bounds up is
     its own: Capstone 03 (01's 16 bytes cannot tell exact bounds from rounding to 16). The reader still chooses, so the row can be checked; the cell
     is labelled as an open question in its row and in Chapter 5, and it is scored nowhere: not in the row's "k of n",
     not in Chapter 5's score or its constant-guess baseline. Key: program:column. */
  var OPEN = { '03-off-by-one:2': 1, '08-intra-object:2': 1, '10-overflow-between-locals:2': 1 };
  function isOpen(prog, j) { return !!OPEN[prog + ':' + j]; }
  W.predOpen = isOpen;
  /* the columns Chapter 5 scores: ASan and Capstone. x86-64 is recall (each chapter shows that run first) */
  function SCORED(j) { return j === 1 || j === 2; }
  function depMark() {   /* the dagger is visual; its meaning is read out */
    return W.el('span', null, [W.el('sup', { class: 'dep', 'aria-hidden': 'true', title: W.t('dep_title'), style: 'margin-left:3px;font-weight:700;color:var(--warn)', text: '\u2020' }),
      W.el('span', { class: 'sr-only', text: ' (' + W.t('dep_sr') + ')' })]);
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
    /* opts.covered(prog): that row's recorded cells stay covered (Chapter 5, before the row is checked or shown). While
       any row is covered the column totals are too, since the others would give it away */
    var covered = opts && opts.covered ? opts.covered : function () { return false; };
    var anyCovered = rows.some(function (r) { return covered(r.prog); });
    var tb = W.el('table', { class: 'matrix' }, W.el('caption', { class: 'sr-only', text: W.t('matrix_title') }));
    var head = W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })]);
    COLS.forEach(function (c, j) {
      var played = errs.filter(function (r) { return r.cells[j]; });
      var caught = played.filter(function (r) { return r.cells[j].kind === 'caught'; }).length;
      head.appendChild(W.el('th', { scope: 'col', class: j >= 2 ? 'cap-col' : '' }, [
        anyCovered && played.length ? W.el('span', { class: 'big', title: W.t('matrix_total_covered'), 'aria-hidden': 'true', text: '?' })
          : W.el('span', { class: 'big', text: played.length ? caught + '/' + played.length : '\u2013' }),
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
      if (covered(r.prog)) {
        tr.className = 'row-covered';
        tr.appendChild(W.el('td', { colspan: 4, class: 'row-cover' }, [W.el('span', { class: 'gate-say', text: W.t('pg_cover_more', { p: r.prog.slice(0, 2) }) })]));
        tb.appendChild(tr);
        return;
      }
      r.cells.forEach(function (c, j) {
        var td = W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': W.t(COLS[j]) });
        if (!c) td.appendChild(W.el('span', { class: 'tag plain', text: j === 3 && !W.EDU.board ? W.t('pending') : W.t('not_run') }));
        else {
          var tag = W.el('span', { class: 'tag ' + c.cls + (c.kind === 'caught' ? ' solid' : ''), title: c.text, html: (ICON[c.kind] || '') + '<span></span>' });
          tag.lastChild.textContent = shortText(c);
          td.appendChild(tag);
          if (r.kind === 'memory-error' && depends(r.prog, j)) td.appendChild(depMark());
        }
        var sk = SCORED(j) ? scoreKind(r, c) : null;
        if (opts && opts.predictions && j === 0 && opts.predictions[r.prog + ':0']) {
          /* x86-64: each chapter shows that run before the prediction, so the cell is recall, shown and not scored */
          td.appendChild(W.el('span', { class: 'guess', title: W.t('pred_recall') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }),
            W.t('you_' + opts.predictions[r.prog + ':0']) + ' \u00b7 ' + W.t('pred_recall')]));
        }
        if (opts && opts.predictions && sk) {
          var guess = opts.predictions[r.prog + ':' + j];
          if (guess && depends(r.prog, j)) {
            td.appendChild(W.el('span', { class: 'guess', title: W.t('dep_title') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }), W.t('you_' + guess) + ' \u00b7 ' + W.t('dep_word')]));
          } else if (guess && isOpen(r.prog, j)) {
            td.appendChild(W.el('span', { class: 'guess open-q', title: W.t('open_title') }, [W.el('span', { class: 'sr-only', text: W.t('your_guess') + ': ' }), W.t('you_' + guess) + ' \u00b7 ' + W.t('open_word')]));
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

  /* "widget matrix cover" (Chapter 5): a row's recorded cells show once that row is checked, here or in its chapter, or
     shown anyway; one "Show anyway" opens every row. data-open lists the rows on view, for predict_gate.py */
  W.register('matrix', function (root, arg) {
    var rows = W.EDU.matrix;
    var preds = scoredPredictions();
    var cover = arg === 'cover';
    /* open once checked or shown anyway, as gate.js opens a covered part */
    var covered = function (P) { return cover && !isChecked(P) && !W.store.get('scene-shown', {})[P]; };
    root.setAttribute('data-open', rows.filter(function (r) { return !covered(r.prog); }).map(function (r) { return r.prog; }).join(','));
    if (!root.hasAttribute('data-redraw')) {   /* a check (Chapter 5's grid, Clear) redraws the scores */
      root.setAttribute('data-redraw', '');
      document.addEventListener('edu-checked', function () { root.innerHTML = ''; W.mount(root); });
    }
    /* the note on the cells that other builds change names outcomes: it shows once every row is open */
    var f = W.shell(root, W.t('matrix_title'), rows.some(function (r) { return covered(r.prog); }) ? W.t('matrix_foot_covered') : W.t('matrix_foot'));
    /* only this matrix's cells count: a key left by an older version of the grid is ignored */
    var mine = null, hits = 0, tot = 0;
    if (preds) rows.forEach(function (r) {
      r.cells.forEach(function (c, j) {
        var g = preds[r.prog + ':' + j], sk = SCORED(j) ? scoreKind(r, c) : null;
        if (g && j < 3) mine = preds;
        if (g && sk && !depends(r.prog, j) && !isOpen(r.prog, j)) { tot++; if (g === sk) hits++; }
      });
    });
    /* the score of a constant guess, from the records: "stopped" in every scored cell, over the same cells as the
       reader's score, and over every scored cell before there is one */
    function constant(onlyMine) {
      var k = 0, n = 0;
      rows.forEach(function (r) {
        r.cells.forEach(function (c, j) {
          var sk = SCORED(j) ? scoreKind(r, c) : null;
          if (!sk || depends(r.prog, j) || isOpen(r.prog, j)) return;
          if (onlyMine && !(mine && preds[r.prog + ':' + j])) return;
          n++; if (sk === 'caught') k++;
        });
      });
      return { k: k, n: n };
    }
    /* the all-cells baseline would let a reader work out the rows still covered (the stopped cells minus those on view), so it
       shows only when no row is covered; otherwise the baseline is over the reader's own checked cells */
    if (mine && tot) {
      var b = constant(true);
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_line', { h: hits, t: tot }) + ' ' + W.t('score_base', { k: b.k, n: b.n }) }));
    } else {
      var b0 = constant(false), anyHid = rows.some(function (r) { return covered(r.prog); });
      f.body.appendChild(W.el('p', { class: 'score', html: W.t('score_none') + (anyHid ? '' : ' ' + W.t('score_base_all', { k: b0.k, n: b0.n })) }));
    }
    var hid = rows.filter(function (r) { return covered(r.prog); });
    if (hid.length) {
      f.body.appendChild(W.el('div', { class: 'controls matrix-cover' }, [
        W.el('p', { class: 'gate-say', text: W.t('matrix_cover', { n: hid.length }) }),
        W.el('button', { type: 'button', class: 'btn gate-show', 'aria-label': W.t('xg5_show_aria', { p: rows.map(function (r) { return r.prog.slice(0, 2); }).join(', ') }), on: { click: function () {
          if (W.showPrograms) W.showPrograms(rows.map(function (r) { return r.prog; }));
          /* the rows are drawn again: keep the focus on the table that opened */
          var tw = root.querySelector('.table-scroll');
          if (tw) { tw.setAttribute('tabindex', '-1'); tw.focus(); }
        } } }, W.t('sc_show'))]));
    }
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, matrixTable(rows, { predictions: mine, covered: covered })));
    f.body.appendChild(W.el('div', { class: 'legend', style: 'margin:12px 0 0' }, [
      W.el('span', { html: '<span class="tag caught solid">' + ICON.caught + W.t('lg_stopped') + '</span>' }),
      W.el('span', { html: '<span class="tag missed">' + ICON.missed + W.t('lg_missed') + '</span>' }),
      W.el('span', { html: '<span class="tag legal">' + W.t('lg_legal') + '</span>' })]));
  });

  /* Predictions. 'predictions' holds the reader's choice per cell ("P:j": "caught" = stopped, "missed" = not stopped);
     'checked' holds, per program, the row as it stood when the reader pressed "Check my prediction" (how: "check") or
     asked to see the outcome first ("Show anyway", how: "shown"). Only a checked program opens its covered parts
     (gate.js, scene.js), and Chapter 5 scores only checked rows, as they were then: a choice made after the outcome was
     on the page does not count. core.js moves the earlier format over once. */
  var CHOICES = ['caught', 'missed'];
  var FIRST_ROW = '01-heap-overflow';
  function preds() { return W.store.get('predictions', {}); }
  function checks() { return W.store.get('checked', {}); }
  function isChecked(P) { var c = checks()[P]; return !!c && typeof c === 'object'; }
  function snapshot(P, how) {
    var p = preds(), o = { how: how };
    ['0', '1', '2'].forEach(function (j) { var v = p[P + ':' + j]; o[j] = CHOICES.indexOf(v) >= 0 ? v : null; });
    return o;
  }
  function freeze(P, how) {   /* the first freeze wins: a checked row stays as it was checked */
    var c = checks();
    if (c[P]) return false;
    c[P] = snapshot(P, how); W.store.set('checked', c);
    document.dispatchEvent(new CustomEvent('edu-checked', { detail: P }));
    return true;
  }
  /* what Chapter 5 scores: the checked rows' cells */
  function scoredPredictions() {
    var c = checks(), out = {}, any = false;
    Object.keys(c).forEach(function (P) {
      var o = c[P];
      if (!o || typeof o !== 'object') return;
      ['0', '1', '2'].forEach(function (j) { if (CHOICES.indexOf(o[j]) >= 0) { out[P + ':' + j] = o[j]; any = true; } });
    });
    return any ? out : null;
  }
  W.predChecked = isChecked;
  /* "Predict now": the first of ASan and Capstone still open in P's row, else its Check button */
  W.predFocus = function (P, j) {
    var row = document.querySelector('[data-widget=predict][data-arg="' + P + '"]') || document.querySelector('[data-widget=predict]:not([data-arg]), [data-widget=predict][data-arg=""]');
    if (!row) { var g = document.getElementById('predict'); if (g) g.scrollIntoView(); return; }
    var p = preds(), target = null;
    var want = j !== undefined ? [j] : [1, 2];
    want.forEach(function (k) { if (!target && (j !== undefined || p[P + ':' + k] === undefined)) target = row.querySelector('[role=radiogroup][data-key="' + P + ':' + k + '"] [role=radio][tabindex="0"]'); });
    if (!target) target = row.querySelector('button.pred-check');
    if (!target) return;
    target.scrollIntoView({ block: 'center', behavior: W.reduced ? 'auto' : 'smooth' });
    target.focus({ preventScroll: true });
  };
  /* "Show anyway" anywhere (gate.js, scene.js) freezes the program's row as it stands */
  document.addEventListener('edu-shown', function (ev) { if (ev.detail) freeze(ev.detail, 'shown'); });

  /* Predict the matrix before seeing it. Each cell is a radio group of two explicit choices, stopped and not stopped,
     with nothing chosen at first; choosing opens nothing. "widget predict PROGRAM" is that program's row alone, in its
     own chapter, before its Capstone record: its "Check my prediction" (ready once ASan and Capstone are chosen) opens
     the program's covered parts and locks the row. Chapter 5's grid (no argument) collects every row, locked where
     already checked; its "Check my predictions" checks every row that is ready. Both keep the answers under the same
     keys. A cell in DEPENDS can be predicted for the stated build, but is marked and not scored. */
  W.register('predict', function (root, only) {
    var rows = W.EDU.matrix.filter(function (r) { return !only || r.prog === only; });
    if (only && rows.length !== 1) throw new Error('predict: no program ' + only);
    /* legal C (09) has no bug to stop: its row asks which machine refuses the access */
    var f = W.shell(root, W.t('pred_title'));
    f.head.querySelector('.w-title').setAttribute('role', 'heading'); f.head.querySelector('.w-title').setAttribute('aria-level', '3');
    var howId = W.nextId('pred-how');
    /* the instructions come before the cells, unfolded: they say how the cells work and what Check does */
    /* program 01's row (the first one a reader meets) and Chapter 5's grid explain the grid in full; every other row says
       it in one line and folds the full text */
    /* (review round 7) program 01's row, the first one, also says it in one line, and folds the full text */
    /* Chapter 5's grid: the rules as short bullets, and where the answers are kept (and Clear) in a fold */
    if (!only) {
      f.body.appendChild(W.el('div', { id: howId, class: 'pred-how', html: W.t('pred_foot_all') }));
      f.body.appendChild(W.el('details', { class: 'pred-how-more' }, [W.el('summary', { text: W.t('pred_store_sum') }), W.el('p', { class: 'pred-how', html: W.t('pred_store_all') })]));
    }
    else {
      f.body.appendChild(W.el('p', { id: howId, class: 'pred-how', html: W.t(only === FIRST_ROW ? 'pred_first' : 'pred_short') }));
      f.body.appendChild(W.el('details', { class: 'pred-how-more' }, [W.el('summary', { text: W.t('pred_how_sum') }), W.el('p', { class: 'pred-how', html: W.t('pred_foot') })]));
    }
    var title = W.t('pred_title');
    var tb = W.el('table', { class: 'matrix predict', 'aria-describedby': howId }, W.el('caption', { class: 'sr-only', text: title }));
    var colIds = [];
    tb.appendChild(W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_program') })].concat(COLS.slice(0, 3).map(function (c, j) {
      var id = W.nextId('pred-col'); colIds.push(id);
      return W.el('th', { scope: 'col', id: id, class: j >= 2 ? 'cap-col' : '' }, [W.t(j === 2 ? 'm_cap' : c),
        j === 0 ? W.el('span', { class: 'sub', text: W.t('pred_recall') }) : null]);
    }))));
    var status = W.el('p', { class: 'pred-status', role: 'status' });
    var groups = {};   /* program -> [3 groups] */
    function colName(j) { return W.t(j === 2 ? 'm_cap' : COLS[j]); }
    function paintGroup(g, v, locked) {
      g.querySelectorAll('[role=radio]').forEach(function (b, k) {
        var on = b.getAttribute('data-v') === v;
        b.setAttribute('aria-checked', on ? 'true' : 'false');
        b.setAttribute('tabindex', (v ? on : k === 0) ? '0' : '-1');
        if (locked) b.setAttribute('aria-disabled', 'true'); else b.removeAttribute('aria-disabled');
      });
      g.classList.toggle('locked', !!locked);
      g.classList.toggle('chosen', !!v);
    }
    function ready(P) { var p = preds(); return p[P + ':1'] !== undefined && p[P + ':2'] !== undefined; }
    function paintRow(r) {
      var P = r.prog, c = checks()[P], p = preds();
      groups[P].forEach(function (g, j) { paintGroup(g, c ? c[String(j)] : p[P + ':' + j], !!c); });
      if (only) markRow(r, c);
    }
    /* a chapter's row, once checked (or shown anyway): each scored cell says whether it matched the record, and one
       line under the row gives the record. This is the row's own answer, so it appears only after Check */
    var recLine = null;   /* the record now travels in the row's status line (one place, read by screen readers too) */
    function markRow(r, c) {
      var k = 0, n = 0, said = {};
      [1, 2].forEach(function (j) {
        var g = groups[r.prog][j], old = g.parentNode.querySelector('.pmark');
        if (old) old.parentNode.removeChild(old);
        g.classList.remove('pmatch', 'pmiss');
        var truth = scoreKind(r, r.cells[j]);
        said[j] = truth;
        var v = c && c[String(j)];
        if (!c || !truth || !v || isOpen(r.prog, j)) return;
        n++; var hit = v === truth; if (hit) k++;
        g.classList.add(hit ? 'pmatch' : 'pmiss');
        g.parentNode.appendChild(W.el('span', { class: 'pmark ' + (hit ? 'hit' : 'miss') }, [
          W.el('span', { 'aria-hidden': 'true', text: hit ? '\u2713\u00a0' : '\u2260\u00a0' }), W.t(hit ? 'pred_cell_hit' : 'pred_cell_miss')]));
      });
      if (!recLine) return;
      recLine.hidden = !c;
      if (c) recLine.textContent = W.t(n ? 'pred_record' : 'pred_record_none', { a: said[1] ? W.t('you_' + said[1]) : '\u2013', c: said[2] ? W.t('you_' + said[2]) : '\u2013', k: k, n: n });
    }
    function set(r, j, v, focus) {
      var P = r.prog;
      if (isChecked(P)) return;
      /* read, merge, write: another row on this page (or another tab) may have saved since this grid was drawn */
      var p = preds();
      if (v) p[P + ':' + j] = v; else delete p[P + ':' + j];
      W.store.set('predictions', p);
      document.dispatchEvent(new CustomEvent('edu-predictions'));
      paintRow(r);
      if (focus) { var b = groups[P][j].querySelector('[data-v="' + v + '"]'); if (b) b.focus(); }
      upd(r.prog.slice(0, 2) + ' · ' + colName(j) + ': ' + (v ? W.t('you_' + v) : W.t('pred_none')) + '.');
    }
    rows.forEach(function (r) {
      var thId = W.nextId('pred-row');
      var tr = W.el('tr', null, W.el('th', { class: 'prog', scope: 'row', id: thId }, [W.el('span', { text: r.prog.slice(0, 2) + ' · ' + r.title })]));
      groups[r.prog] = [0, 1, 2].map(function (j) {
        var key = r.prog + ':' + j, dep = depends(r.prog, j);
        /* named by its row and column headers; its radios say only "stopped" / "not stopped", so no name on the page
           pairs a program with an outcome */
        var depId = dep ? W.nextId('pred-dep') : null, openId = isOpen(r.prog, j) ? W.nextId('pred-open') : null;
        var g = W.el('div', { role: 'radiogroup', class: 'pgroup' + (openId ? ' open-cell' : ''), 'data-key': key, 'aria-labelledby': thId + ' ' + colIds[j] + (depId ? ' ' + depId : '') + (openId ? ' ' + openId : '') });
        CHOICES.forEach(function (v) {
          var b = W.el('button', { type: 'button', role: 'radio', class: 'pchoice', 'data-v': v, 'data-key': key, 'aria-checked': 'false', tabindex: '-1' },
            [W.el('span', { class: 'pdot', 'aria-hidden': 'true' }), W.t('you_' + v)]);
          b.addEventListener('click', function () { set(r, j, v, false); });
          g.appendChild(b);
        });
        g.addEventListener('keydown', function (e) {
          var k = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key];
          if (!k || isChecked(r.prog)) return;
          var cur = CHOICES.indexOf(e.target.getAttribute('data-v'));
          if (cur < 0) return;
          e.preventDefault(); e.stopPropagation();
          set(r, j, CHOICES[(cur + k + CHOICES.length) % CHOICES.length], true);
        });
        var td = W.el('td', { class: j >= 2 ? 'cap-col' : '', 'data-col': colName(j) + (j === 0 ? ' · ' + W.t('pred_recall') : '') }, g);
        if (dep) td.appendChild(W.el('span', { class: 'dep', id: depId, title: W.t('dep_title') }, [W.el('span', { 'aria-hidden': 'true', text: '†' }), W.el('span', { class: 'sr-only', text: '(' + W.t('dep_sr') + ')' })]));
        if (openId) td.appendChild(W.el('span', { class: 'open-q', id: openId, title: W.t('open_title'), text: W.t('open_word') }));
        tr.appendChild(td);
        return g;
      });
      tb.appendChild(tr);
      paintRow(r);
    });
    f.body.appendChild(W.el('div', { class: 'table-scroll', style: 'margin:0' }, tb));
    if (recLine) { f.body.appendChild(recLine); markRow(rows[0], checks()[rows[0].prog]); }
    var check = W.el('button', { class: 'btn primary pred-check', type: 'button', text: W.t(only ? 'pred_check_row' : 'pred_check_all') });
    var clear = W.el('button', { class: 'btn ' + (only ? 'pred-clear' : 'pred-reset'), type: 'button', text: W.t(only ? 'pred_reset' : 'pred_reset_all'),
      'aria-label': only ? W.t('pred_clear_aria') : null });
    function readyRows() { return rows.filter(function (r) { return !isChecked(r.prog) && ready(r.prog); }); }
    /* the status line: what changed, then where the row (or grid) stands */
    function upd(lead) {
      var msg;
      if (only) {
        var P = rows[0].prog, c = checks()[P];
        check.setAttribute('aria-disabled', !c && ready(P) ? 'false' : 'true');
        if (c) { check.textContent = W.t(c.how === 'shown' ? 'pred_shown_btn' : 'pred_checked_btn'); clear.hidden = true; }
        var sc = c ? rowScore(rows[0], c) : null;
        msg = c ? (c.how === 'shown' ? W.t('pred_done_shown') : sc.n ? W.t('pred_done_row_k', sc) : W.t('pred_done_row')) : ready(P) ? W.t('pred_ready') : W.t('pred_need');
      } else {
        var p = preds(), n = 0;
        rows.forEach(function (r) { for (var j = 0; j < 3; j++) if (p[r.prog + ':' + j] !== undefined || (checks()[r.prog] || {})[String(j)]) n++; });
        check.setAttribute('aria-disabled', readyRows().length ? 'false' : 'true');
        msg = W.t('pred_count', { n: n, of: rows.length * 3 });
      }
      /* a sentence after a lead that ends with a full stop starts with a capital (the Russian counts are lowercase) */
      if (lead && /[.!?]$/.test(lead) && msg) msg = msg.charAt(0).toUpperCase() + msg.slice(1);
      var txt = (lead ? lead + ' ' : '') + msg;
      if (status.textContent !== txt) status.textContent = txt;   /* an unchanged status is not written again, so it is not announced again */
    }
    /* a checked row against the record: matched cells of the scored ones (ASan, Capstone), and the record in words */
    function rowScore(r, c) {
      var k = 0, n = 0, said = {};
      [1, 2].forEach(function (j) {
        var truth = scoreKind(r, r.cells[j]); said[j] = truth;
        var v = c && c[String(j)];
        if (truth && v && !isOpen(r.prog, j)) { n++; if (v === truth) k++; }
      });
      return { k: k, n: n, a: said[1] ? W.t('you_' + said[1]) : '\u2013', c: said[2] ? W.t('you_' + said[2]) : '\u2013' };
    }
    check.addEventListener('click', function () {
      if (check.getAttribute('aria-disabled') === 'true') {
        if (only && !isChecked(rows[0].prog)) upd(W.t('pred_need_first'));
        else if (!only) upd(W.t('pred_none_ready'));
        return;
      }
      var done = readyRows();
      done.forEach(function (r) { freeze(r.prog, 'check'); });
      rows.forEach(paintRow);
      if (only) { upd(''); return; }
      var tk = 0, tn = 0;
      done.forEach(function (r) { var x = rowScore(r, checks()[r.prog]); tk += x.k; tn += x.n; });
      upd(W.t(done.length === 1 ? 'pred_done_all_1' : 'pred_done_all', { n: done.length, k: tk, m: tn }));
    });
    clear.addEventListener('click', function () {
      if (only) {
        var P = rows[0].prog;
        if (isChecked(P)) return;
        var p = preds();
        [0, 1, 2].forEach(function (j) { delete p[P + ':' + j]; });
        W.store.set('predictions', p);
        document.dispatchEvent(new CustomEvent('edu-predictions'));
        paintRow(rows[0]);
        upd(W.t('pred_cleared_row'));
        var first = groups[P][0].querySelector('[tabindex="0"]'); if (first) first.focus();
        return;
      }
      /* Chapter 5: it forgets every chapter's predictions, so it asks once more: the first press arms it, a second press
         within ten seconds clears, and leaving the button disarms it */
      if (!clear.hasAttribute('data-armed')) {
        clear.setAttribute('data-armed', '');
        clear.textContent = W.t('pred_reset_confirm');
        upd(W.t('pred_reset_ask'));
        var disarm = function () { if (!clear.hasAttribute('data-armed')) return; clear.removeAttribute('data-armed'); clear.textContent = W.t('pred_reset_all'); };
        clear.addEventListener('blur', disarm, { once: true });
        setTimeout(disarm, 10000);
        return;
      }
      clear.removeAttribute('data-armed');
      /* forget this browser's predictions, checks and "Show anyway", so the chapters are covered again */
      W.store.set('predictions', {}); W.store.set('checked', {}); W.store.set('scene-shown', {});
      root.innerHTML = ''; W.mount(root);
      document.dispatchEvent(new CustomEvent('edu-predictions'));
      document.dispatchEvent(new CustomEvent('edu-checked', { detail: null }));
      /* the grid was rebuilt: focus its first cell (not the page) and say what happened */
      var first = root.querySelector('[role=radio][tabindex="0"]'), st = root.querySelector('[role=status]');
      if (first) first.focus();
      if (st) setTimeout(function () { st.textContent = W.t('pred_cleared') + ' · ' + st.textContent; }, 60);
    });
    /* a check elsewhere on the page (Show anyway on a covered part, the scene) locks the row here too */
    /* a check elsewhere touches only the rows it concerns: the other rows' status lines are left alone */
    document.addEventListener('edu-checked', function (ev) {
      if (!root.contains(status)) return;
      var P = ev.detail, mine = !P || rows.some(function (r) { return r.prog === P; });
      if (!mine) return;
      rows.forEach(paintRow); if (only) upd('');
    });
    var ctl = [check, clear, status];
    if (!only) ctl.push(W.el('a', { class: 'btn', href: '#matrix', text: W.t('pred_check') }));
    f.body.appendChild(W.el('div', { class: 'controls pred-controls' }, ctl));
    /* storage blocked: the checks still open the covered parts on this page, but nothing reaches the next page */
    if (!W.storageOK) f.body.appendChild(W.el('p', { class: 'pred-nostore', role: 'note', text: W.t('pred_nostore') }));
    upd('');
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
    /* drawn for the width it has, at 1:1, so its text stays at its set size: below 600 px each row's label sits above
       its bar, and the bars take the full width; it is redrawn when the width changes */
    function draw(Wd) {
      var narrow = Wd < 600, L = narrow ? 6 : 150, R = 64, rowH = narrow ? 44 : 34, gap = 18, top = 10;
      var H = top + rows.length * rowH + (loops.length - 1) * gap + 50;
      var s = W.svg('svg', { viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'group', 'aria-label': W.t('cost_aria') });
      var x = function (v) { return L + (Wd - L - R) * v / max; };
      var ticks = narrow ? 4 : 5, step = niceStep(max / ticks);
      for (var tv = 0; tv <= max; tv += step) {
        s.appendChild(W.svg('line', { class: 'gridl', x1: x(tv), x2: x(tv), y1: top - 4, y2: H - 40 }));
        s.appendChild(W.svg('text', { class: 'axis', x: x(tv), y: H - 26, 'text-anchor': 'middle' }, [W.svg('tspan', { style: 'font:400 11px JetBrains Mono, monospace;fill:var(--muted)', text: dec(String(+tv.toFixed(3))) })]));
      }
      var y = top, pinned = narrow ? null : W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: 0, width: L - 4, height: H - 30 })]);
      rows.forEach(function (r, i) {
        if (i > 0 && r.loop !== rows[i - 1].loop) y += gap;
        var cy = narrow ? y + rowH - 12 : y + rowH / 2, col = r.build === 'asan' ? 'var(--series-2)' : 'var(--series-1)';
        var label = ((W.EDU.i18n || {})['loop_short_' + r.loop] || W.t('loop_' + r.loop)) + ' · ' + W.t('build_' + r.build);   /* a language whose loop names are long gives short axis labels */
        if (narrow) s.appendChild(W.svg('text', { class: 'lbl', x: L, y: cy - 12, text: label }));
        else pinned.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: cy + 4, 'text-anchor': 'end', text: label }));
        s.appendChild(W.svg('rect', { x: L, y: cy - 7, width: Math.max(1, x(r.v.median) - L - 2), height: 14, rx: 4, fill: col, opacity: 0.85 }));
        s.appendChild(W.svg('line', { x1: x(r.v.min), x2: x(r.v.max), y1: cy, y2: cy, stroke: 'var(--ink)', 'stroke-width': 1.5 }));
        s.appendChild(W.svg('text', { class: 'val', x: x(r.v.max) + 8, y: cy + 4, text: num(r.v.median, 3) }));
        var hit = W.svg('rect', { x: narrow ? 0 : L, y: y, width: narrow ? Wd : Wd - L, height: rowH, fill: 'transparent', tabindex: 0, role: 'img',
          'aria-label': W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + ': ' + W.t('median') + ' ' + num(r.v.median, 4) + ns + ', '
            + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + ', ' + r.v.n + ' ' + W.t('runs') });
        W.tip(hit, function () {
          return '<b>' + W.t('loop_' + r.loop) + ', ' + W.t('build_' + r.build) + '</b><br>' + W.t('median') + ' ' + num(r.v.median, 4) + ns + '<br>'
            + W.t('range') + ' ' + num(r.v.min, 4) + '–' + num(r.v.max, 4) + ns + '<br>' + r.v.n + ' ' + W.t('runs');
        });
        s.appendChild(hit);
        y += rowH;
      });
      if (pinned) s.appendChild(pinned);
      s.appendChild(W.svg('text', { class: 'lbl', x: L + (Wd - L - R) / 2, y: H - 6, 'text-anchor': 'middle', style: 'font-size:11.5px', text: W.t('ns_axis') }));
      return s;
    }
    var chart = W.el('div', { class: 'chart chart-fit' });
    f.body.appendChild(chart);
    var drawnW = 0;
    function redraw() {
      var w = Math.max(200, Math.floor(chart.clientWidth || f.body.clientWidth || 720));
      if (w === drawnW) return;
      drawnW = w; chart.innerHTML = ''; chart.appendChild(draw(w));
    }
    redraw();
    var rt = null;
    window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(redraw, 120); });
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
     section (kind "quiz"), or when that program's row is checked (kind "grid"). */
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
    function gridCheck() {   /* once the program's row is checked (or shown anyway), as its covered parts */
      document.querySelectorAll('button.hid-cmt[data-kind="grid"]').forEach(function (b) {
        if (isChecked(b.getAttribute('data-prog'))) revealGroup(b.getAttribute('data-group'));
      });
    }
    document.addEventListener('edu-checked', gridCheck);
    gridCheck();
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', initHidden); else initHidden();
})();
