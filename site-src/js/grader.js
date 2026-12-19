/* grader.js: grader/grade.py, ported line for line, and a widget that runs it on a pasted or recorded log.
   A parity test (grader/test_parity.py) runs both on the same inputs and requires identical output. */
(function () {
  'use strict';
  var W = window.W;
  var SPLICE = /(?<=[^\n])\[\s*\d+\.\d+\] [^\n]*\n/g;

  function esc(s) { return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); }
  function unsplice(text) {
    return text.replace(SPLICE, function (m, off) {
      var ls = text.lastIndexOf('\n', off - 1) + 1;
      return text.startsWith('EDU_FAULT:', ls) ? m : '';
    });
  }
  function segments(text) {
    var out = {}, begins = [], re = /EDU_BEGIN:(\S+)/g, m;
    while ((m = re.exec(text))) begins.push([m.index, m[1]]);
    var ends = begins.slice(1).map(function (b) { return b[0]; });
    ends.push(text.indexOf('EDU_DONE') >= 0 ? text.indexOf('EDU_DONE') : text.length);
    begins.forEach(function (b, i) {
      var name = b[1], body = text.slice(b[0], ends[i]);
      var rc = new RegExp('EDU_EXIT:' + esc(name) + ':(\\d+)').exec(body);
      if (!rc) return;
      var fre = new RegExp('EDU_FAULT:' + esc(name) + ': [^\\n]*', 'g'), f, faults = '';
      while ((f = fre.exec(text))) faults += f[0];
      out[name] = { name: name, body: body, rc: parseInt(rc[1], 10), faults: faults };
    });
    return out;
  }
  /* the toolchain runtime's own fault line, as in grade.py; a line whose image= names another file than <name>.dom is
     another program's fault: no cause of this one, and it FAILs the program it sits under */
  var LAUNCHER_SRC = 'capstone-exec: domain fault cause=(\\d+)((?:(?!EDU_FAULT:)[^\\n])*)';
  function faultsOf(s) {
    var causes = [], foreign = [], cre = new RegExp('\\b(?:' + 'sub' + 'let|capstone): fault cause=(\\d+)', 'g')   /* the kernel's prefix (spelled in parts: the build keeps it off the site), or capstone: as shown on these pages; the same pattern as grade.py */, c;
    while ((c = cre.exec(s.faults))) causes.push(parseInt(c[1], 10));
    function launcher(text) {
      var l = new RegExp(LAUNCHER_SRC, 'g'), m;
      while ((m = l.exec(text))) {
        var im = /\simage=(\S+)/.exec(m[2]), base = im ? im[1].split('/').pop() : null;
        if (base !== null && base !== s.name + '.dom') foreign.push(base);
        else causes.push(parseInt(m[1], 10));
      }
    }
    launcher(s.faults);
    s.body.split('\n').forEach(function (line) { if (line.indexOf('EDU_FAULT:') !== 0) launcher(line); });   /* EDU_FAULT lines are counted above */
    return { causes: causes, foreign: foreign };
  }
  function causesOf(s) { return faultsOf(s).causes; }
  function pyList(a) { return '[' + a.join(', ') + ']'; }
  function pyBool(b) { return b ? 'True' : 'False'; }
  /* grade(logText, expectedRows) -> {lines, status} exactly as grade.py prints them */
  function grade(log, expected) {
    log = unsplice(log.replace(/\r/g, ''));
    if (!expected || !expected.length) return { lines: ['VOID: no rows in expected'], status: 2 };
    var control = /EDU_EXIT:control-smoke:(\d+)/.exec(log), done = log.indexOf('EDU_DONE') >= 0;
    if (!control || control[1] !== '7' || !done) {
      return { lines: ['VOID: control=' + (control ? control[1] : 'missing') + ' done=' + pyBool(done)], status: 2 };
    }
    var segs = segments(log), fails = 0, lines = [];
    expected.forEach(function (row) {
      var p = row.program, wantRc = parseInt(row.expected_rc, 10);
      var outcome = row.expected_outcome || (wantRc === 0 ? 'completes' : 'caught');
      var s = segs[p], verdict, why;
      if (!s) { verdict = 'FAIL'; why = 'did not run (no EDU_BEGIN/EDU_EXIT pair)'; }
      else {
        var fo = faultsOf(s), causes = fo.causes, ok, ready, survived;
        if (outcome === 'survives') {
          ready = s.body.indexOf('EDU_READY:' + p) >= 0; survived = s.body.indexOf('EDU_SURVIVED:' + p) >= 0;
          ok = ready && survived && s.rc === 0 && !causes.length;
          why = 'ready=' + pyBool(ready) + ' survived=' + pyBool(survived) + ' rc=' + s.rc + ' faults=' + pyList(causes) + ' (expected to survive)';
        } else if (wantRc === 0) {
          ok = s.rc === 0 && s.body.indexOf('EDU_OK:' + p) >= 0 && !causes.length;
          why = 'rc=' + s.rc + ' faults=' + pyList(causes);
        } else {
          var want = parseInt(row.expected_cause, 10);
          ready = s.body.indexOf('EDU_READY:' + p) >= 0; survived = s.body.indexOf('EDU_SURVIVED:' + p) >= 0;
          ok = ready && !survived && s.rc === wantRc && causes.length === 1 && causes[0] === want;
          why = 'ready=' + pyBool(ready) + ' survived=' + pyBool(survived) + ' rc=' + s.rc + ' causes=' + pyList(causes) + ' want=' + want;
        }
        if (fo.foreign.length) { ok = false; why += ' foreign-image=' + fo.foreign.join(','); }
        verdict = ok ? 'PASS' : 'FAIL';
      }
      if (verdict === 'FAIL') fails++;
      lines.push(verdict + '\t' + p + '\t' + why);
    });
    /* programs the log ran that the table does not name: listed, never graded, never counted as a FAIL */
    var known = Object.create(null), extra = [], bre = /EDU_BEGIN:(\S+)/g, m;
    expected.forEach(function (row) { known[row.program] = true; });
    while ((m = bre.exec(log))) if (!known[m[1]] && extra.indexOf(m[1]) < 0) extra.push(m[1]);
    extra.forEach(function (p) {
      var s = segs[p];
      lines.push('NOT GRADED\t' + p + '\tno expectation in the table (' + (s ? 'rc=' + s.rc + ' faults=' + pyList(causesOf(s)) : 'no EDU_EXIT line') + ')');
    });
    lines.push((fails ? fails + ' FAIL' : 'ALL PASS') + ' (' + expected.length + ' programs' + (extra.length ? ', ' + extra.length + ' not graded' : '') + ')');
    return { lines: lines, status: fails ? 1 : 0 };
  }
  window.EduGrader = { grade: grade, unsplice: unsplice, segments: segments };

  /* samples: the recorded runs, and copies of one with a single line changed (none of which may PASS) */
  function changedLine(a, b) {
    var x = a.split('\n'), y = b.split('\n');
    for (var i = 0; i < Math.max(x.length, y.length); i++) if (x[i] !== y[i]) return { n: i + 1, was: x[i] || '', now: y[i] || '' };
    return null;
  }
  function samples() {
    var E = W.EDU, out = [], q = E.qemu_raw, b = E.board_raw;
    if (q) out.push({ id: 'qemu', label: W.t('g_qemu'), text: q });
    if (b) out.push({ id: 'board', label: W.t('g_board'), text: b });
    if (q) {
      var bug = (E.expected.filter(function (r) { return r.expected_rc !== '0'; })[0] || {}).program;
      if (bug) {
        out.push({ id: 'noready', label: W.t('g_noready', { p: bug }), text: q.replace(new RegExp('EDU_READY:' + esc(bug)), 'EDU_SETUP:' + bug) });
        out.push({ id: 'cause', label: W.t('g_cause', { p: bug }), text: q.replace(new RegExp('(EDU_FAULT:' + esc(bug) + ': [^\\n]*?fault cause=)(\\d+)'), function (m, a, c) { return a + (c === '28' ? '25' : '28'); }) });
      }
      out.push({ id: 'control', label: W.t('g_control'), text: q.replace(/EDU_EXIT:control-smoke:7/, 'EDU_EXIT:control-smoke:1') });
      out.forEach(function (s) { if (s.id !== 'qemu' && s.id !== 'board') s.change = changedLine(q, s.text); });
    }
    out.push({ id: 'paste', label: W.t('g_paste'), text: '' });
    return out;
  }
  /* the verdict's reason in words, read from grade()'s own lines */
  function reason(r) {
    var last = r.lines[r.lines.length - 1];
    if (r.status === 2) {
      var m = /^VOID: control=(\S+) done=(\S+)/.exec(last);
      if (!m) return last;
      var why = [];
      if (m[1] === 'missing') why.push(W.t('g_void_nocontrol'));
      else if (m[1] !== '7') why.push(W.t('g_void_control', { c: m[1] }));
      if (m[2] !== 'True') why.push(W.t('g_void_nodone'));
      return why.join(' ');
    }
    var failed = r.lines.filter(function (l) { return /^FAIL\t/.test(l); }).map(function (l) { return l.split('\t')[1]; });
    var skipped = r.lines.filter(function (l) { return /^NOT GRADED\t/.test(l); }).length;
    var s = r.status === 1 ? W.t('g_fail_why', { n: failed.length, p: failed.join(', ') }) : W.t('g_pass_why');
    return s + (skipped ? ' ' + W.t('g_notgraded_n', { n: skipped }) : '');
  }

  /* a failed row's rules in words, one sentence each, read from grade()'s own reason (which stays as grade.py prints it) */
  function failWhy(prog, why) {
    if (/^did not run/.test(why)) return [W.t('g_r_norun')];
    var kv = {}, m, re = /(\w+)=(\[[^\]]*\]|\S+)/g;
    while ((m = re.exec(why))) kv[m[1]] = m[2];
    var row = (W.EDU.expected || []).filter(function (x) { return x.program === prog; })[0] || {}, out = [];
    var wantRc = parseInt(row.expected_rc, 10), causes = (kv.causes || kv.faults || '[]').replace(/[\[\]\s]/g, '');
    if (/expected to survive/.test(why)) {
      if (kv.ready === 'False') out.push(W.t('g_r_noready'));
      if (kv.survived === 'False') out.push(W.t('g_r_nosurv'));
      if (kv.rc !== '0') out.push(W.t('g_r_rc', { rc: kv.rc, w: 0 }));
      if (causes) out.push(W.t('g_r_faults', { c: causes }));
    } else if (kv.want === undefined) {
      if (kv.rc !== '0') out.push(W.t('g_r_rc', { rc: kv.rc, w: 0 }));
      if (causes) out.push(W.t('g_r_faults', { c: causes }));
      if (!out.length) out.push(W.t('g_r_nook'));
    } else {
      if (kv.ready === 'False') out.push(W.t('g_r_noready'));
      if (kv.survived === 'True') out.push(W.t('g_r_surv'));
      if (String(wantRc) !== kv.rc) out.push(W.t('g_r_rc', { rc: kv.rc, w: wantRc }));
      if (causes !== kv.want) out.push(causes ? W.t('g_r_cause', { c: causes, w: kv.want }) : W.t('g_r_nocause', { w: kv.want }));
    }
    return out;
  }

  W.register('grader', function (root) {
    var f = W.shell(root, W.t('grader_title'), W.t('grader_foot'));
    var ss = samples();
    var sel = W.el('select', { id: 'grader-pick' });
    ss.forEach(function (s) { sel.appendChild(W.el('option', { value: s.id, text: s.label })); });
    var ta = W.el('textarea', { spellcheck: 'false', lang: 'en', 'aria-label': W.t('grader_log'), 'aria-describedby': 'grader-help', placeholder: W.t('g_placeholder') });
    var run = W.el('button', { class: 'btn primary', type: 'button', text: W.t('grade_it') });
    var help = W.el('p', { id: 'grader-help', class: 'w-note', style: 'margin:0 0 8px;font-size:.85rem;color:var(--ink-2)' });
    var change = W.el('div', { class: 'g-change', style: 'margin:0 0 8px' });
    var res = W.el('div');
    /* one status region from the start, filled on each Grade: some readers stay silent for a region inserted already filled */
    var status = W.el('div', { role: 'status' });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'grader-pick', text: W.t('grader_pick') }), sel, run]));
    f.body.appendChild(help);
    f.body.appendChild(change);
    f.body.appendChild(ta);
    f.body.appendChild(status);
    f.body.appendChild(res);
    function load() {
      var s = ss.filter(function (x) { return x.id === sel.value; })[0];
      ta.value = s.text; res.innerHTML = ''; status.innerHTML = ''; change.innerHTML = ''; change.hidden = true;
      help.textContent = s.id === 'paste' ? W.t('g_paste_help') : '';
      help.hidden = s.id !== 'paste';
      if (s.change) {
        var c = s.change;
        change.appendChild(W.el('p', { style: 'margin:0 0 4px;font-size:.85rem;color:var(--ink-2)', text: W.t('g_changed', { n: c.n }) }));
        change.appendChild(W.el('pre', { class: 'log', lang: 'en', style: 'font-size:12px;margin:0' }, [
          W.el('span', { style: 'display:block;color:var(--refuse)' }, [W.el('span', { 'aria-hidden': 'true', text: '− ' }), W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('g_removed') + ' ' }), c.was]),
          W.el('span', { style: 'display:block;color:var(--ok)' }, [W.el('span', { 'aria-hidden': 'true', text: '+ ' }), W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('g_added') + ' ' }), c.now])]));
      }
      /* the changed line is the exercise's question: it shows, and the box scrolls to it, only once Grade is pressed */
      ta.scrollTop = 0;
    }
    function go() {
      var s = ss.filter(function (x) { return x.id === sel.value; })[0];
      if (s && s.change && ta.value === s.text) {
        change.hidden = false;
        var lh = parseFloat(getComputedStyle(ta).lineHeight) || 18;
        ta.scrollTop = Math.max(0, (s.change.n - 3) * lh);
      }
      var r = grade(ta.value, W.EDU.expected);
      res.innerHTML = ''; status.innerHTML = '';
      var head = r.status === 0 ? ['done', W.t('g_allpass')] : r.status === 1 ? ['caught', W.t('g_fail')] : ['missed', W.t('g_void')];
      status.appendChild(W.el('div', { class: 'verdict' }, [W.el('span', { class: 'tag ' + head[0], text: head[1] }),
        W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)', text: W.t('g_exit', { s: r.status }) })]));
      status.appendChild(W.el('p', { class: 'g-reason', style: 'margin:6px 0 10px', text: reason(r) }));
      var rows = r.lines.filter(function (l) { return l.split('\t').length === 3; });
      /* the failing rows first (on a phone the table is a column of cards, and the failure was the tenth card) */
      var rank = function (l) { return /^FAIL\t/.test(l) ? 0 : /^NOT GRADED\t/.test(l) ? 1 : 2; };
      rows = rows.map(function (l, i) { return [l, i]; }).sort(function (a, b) { return rank(a[0]) - rank(b[0]) || a[1] - b[1]; }).map(function (x) { return x[0]; });
      if (rows.length) {
        /* the verdict column holds a short tag (PASS, FAIL); its explanation opens the Why cell, so on a phone the
           table is a column of cards, each with its program and reason in view */
        var tb = W.el('table', { class: 'g-table' });
        tb.appendChild(W.el('tr', null, [W.el('th', { scope: 'col', text: W.t('g_verdict') }), W.el('th', { scope: 'col', text: W.t('g_program') }), W.el('th', { scope: 'col', text: W.t('g_why') })]));
        rows.forEach(function (l) {
          var p = l.split('\t');
          var surv = /expected to survive/.test(p[2]), skip = p[0] === 'NOT GRADED';
          var cls = skip ? 'plain' : p[0] === 'PASS' ? (surv ? 'missed' : 'done') : 'caught solid';
          var txt = skip ? W.t('g_notgraded') : p[0];
          var said = p[0] === 'FAIL' ? failWhy(p[1], p[2]) : [];
          var why = W.el('td', { lang: 'en', style: 'font:400 .76rem/1.5 JetBrains Mono,monospace;color:var(--ink-2);overflow-wrap:anywhere' }, [
            W.el('span', { class: 'g-lbl', lang: document.documentElement.lang, text: W.t('g_why') + ': ' }),
            surv && p[0] === 'PASS' ? W.el('span', { class: 'g-why-head', lang: document.documentElement.lang, title: W.t('g_surv_title'), text: W.t('g_surv') }) : null,
            said.length ? W.el('span', { class: 'g-why-head', lang: document.documentElement.lang, text: said.join(' ') }) : null, p[2]]);
          tb.appendChild(W.el('tr', null, [W.el('td', null, W.el('span', { class: 'tag ' + cls, title: surv ? W.t('g_surv_title') : '', text: txt })),
            W.el('td', { class: 'mono', lang: 'en', style: 'font-size:.82rem;overflow-wrap:anywhere', text: p[1] }), why]));
        });
        res.appendChild(W.el('div', { class: 'table-scroll' }, tb));
      }
      res.appendChild(W.el('details', null, [W.el('summary', { text: W.t('g_raw') }), W.el('pre', { class: 'log', lang: 'en', style: 'font-size:12px', text: r.lines.join('\n') })]));
    }
    sel.addEventListener('change', load); run.addEventListener('click', go);
    load();   /* nothing is graded until the reader presses Grade */
  });
})();
