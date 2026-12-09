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
      out[name] = { body: body, rc: parseInt(rc[1], 10), faults: faults };
    });
    return out;
  }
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
        var causes = [], cre = /\b[a-z]+: fault cause=(\d+)/g   /* the kernel's prefix, or capstone: as shown on these pages */, c;
        while ((c = cre.exec(s.faults))) causes.push(parseInt(c[1], 10));
        var ok, ready, survived;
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
        verdict = ok ? 'PASS' : 'FAIL';
      }
      if (verdict === 'FAIL') fails++;
      lines.push(verdict + '\t' + p + '\t' + why);
    });
    lines.push((fails ? fails + ' FAIL' : 'ALL PASS') + ' (' + expected.length + ' programs)');
    return { lines: lines, status: fails ? 1 : 0 };
  }
  window.EduGrader = { grade: grade, unsplice: unsplice, segments: segments };

  /* samples: the recorded runs, and copies of one with a single thing broken (none of which may PASS) */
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
    }
    out.push({ id: 'paste', label: W.t('g_paste'), text: '' });
    return out;
  }

  W.register('grader', function (root) {
    var f = W.shell(root, W.t('grader_title'), W.t('grader_foot'));
    var ss = samples();
    var sel = W.el('select', { id: 'grader-pick' });
    ss.forEach(function (s) { sel.appendChild(W.el('option', { value: s.id, text: s.label })); });
    var ta = W.el('textarea', { spellcheck: 'false', 'aria-label': W.t('grader_log') });
    var run = W.el('button', { class: 'btn primary', type: 'button', text: W.t('grade_it') });
    var res = W.el('div');
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'grader-pick', text: W.t('grader_pick') }), sel, run]));
    f.body.appendChild(ta);
    f.body.appendChild(res);
    function load() { var s = ss.filter(function (x) { return x.id === sel.value; })[0]; ta.value = s.text; res.innerHTML = ''; }
    function go() {
      var r = grade(ta.value, W.EDU.expected);
      res.innerHTML = '';
      var head = r.status === 0 ? ['done', W.t('g_allpass')] : r.status === 1 ? ['caught', W.t('g_fail')] : ['missed', W.t('g_void')];
      res.appendChild(W.el('div', { class: 'verdict', role: 'status' }, [W.el('span', { class: 'tag ' + head[0], text: head[1] }),
        W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)', text: W.t('g_exit', { s: r.status }) })]));
      var rows = r.lines.filter(function (l) { return l.split('\t').length === 3; });
      if (rows.length) {
        var tb = W.el('table');
        tb.appendChild(W.el('tr', null, [W.el('th', { text: W.t('g_verdict') }), W.el('th', { text: W.t('g_program') }), W.el('th', { text: W.t('g_why') })]));
        rows.forEach(function (l) {
          var p = l.split('\t');
          var surv = /expected to survive/.test(p[2]);
          tb.appendChild(W.el('tr', null, [W.el('td', null, W.el('span', { class: 'tag ' + (p[0] === 'PASS' ? (surv ? 'missed' : 'done') : 'caught solid'), title: surv ? W.t('g_surv_title') : '', text: p[0] + (surv && p[0] === 'PASS' ? ' · ' + W.t('g_surv') : '') })),
            W.el('td', { class: 'mono', style: 'font-size:.82rem', text: p[1] }), W.el('td', { class: 'mono', style: 'font-size:.76rem;color:var(--ink-2)', text: p[2] })]));
        });
        res.appendChild(W.el('div', { class: 'table-scroll' }, tb));
      }
      res.appendChild(W.el('details', null, [W.el('summary', { text: W.t('g_raw') }), W.el('pre', { class: 'log', style: 'font-size:12px', text: r.lines.join('\n') })]));
    }
    sel.addEventListener('change', load); run.addEventListener('click', go);
    load(); go();
  });
})();
