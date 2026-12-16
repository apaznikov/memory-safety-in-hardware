/* runit.js: "Run it yourself": run a recorded program image in the in-browser emulator (emu/emu.js, a Web Worker),
   with an argument of the reader's choice, and show its output, exit status, fault line, the refused instruction and
   the capability it went through. With no argument (as recorded) the result is compared with the QEMU record. */
(function () {
  'use strict';
  var W = window.W;
  var TIMEOUT_S = 20;   /* the worker is stopped if it does not answer: the instruction limit ends a run long before */

  function label(E, name) {
    var n = name.slice(0, 2), fixed = /-fixed$/.test(name);
    if (name === '11-over-read') return W.t('emu_p11');
    var row = (E.catalog || []).filter(function (r) { return r.program.slice(0, 2) === n; })[0];
    return fixed ? W.t('emu_fixed', { n: n }) : n + ' · ' + (row ? row.title : name);
  }

  /* what the run shares with the record: the parts the build's gate compares, as the record parser reads them */
  function against(rec, r) {
    var diff = [];
    if (r.status !== rec.rc) diff.push(W.t('emu_d_status'));
    var lines = r.stdout.split('\n').filter(function (l) { return /^EDU_(READY|SURVIVED|OK):/.test(l); });
    if (lines.join('\n') !== rec.edu.join('\n')) diff.push(W.t('emu_d_lines'));
    var f = rec.faults[0], g = r.fault && r.faultLine ? r.fault : null;
    if (!!f !== !!g || (f && (f.cause !== r.cause || f.offset !== g.offset || f.address !== g.address))) diff.push(W.t('emu_d_fault'));
    return diff;
  }

  /* W.emuRun(job): run a recorded image in a worker shared by every caller on the page (the memory scenes), one job at a
     time. job = {name, args, mutant?}; resolves to the worker's answer ({result} or {error}). */
  var shared = null, queue = [], busyJob = null, sseq = 0;
  function pump() {
    if (busyJob || !queue.length) return;
    busyJob = queue.shift();
    var X = W.EDU.emu;
    try {
      if (location.protocol === 'file:') throw new Error(W.t('emu_needs_http'));
      if (!shared) {
        shared = new Worker(X.dir + 'emu/emu.js');
        shared.onmessage = function (e) { if (busyJob && e.data.id === busyJob.job.id) finish(e.data); };
        shared.onerror = function (e) { finish({ error: e.message || 'worker error' }); };
      }
      busyJob.timer = setTimeout(function () { if (shared) { shared.terminate(); shared = null; } finish({ error: W.t('emu_timeout', { s: TIMEOUT_S }) }); }, TIMEOUT_S * 1000);
      shared.postMessage(busyJob.job);
    } catch (e) { finish({ error: String(e.message || e) }); }
  }
  function finish(msg) {
    var b = busyJob;
    busyJob = null;
    if (b) { clearTimeout(b.timer); b.resolve(msg); }
    pump();
  }
  W.emuRun = function (job) {
    return new Promise(function (resolve) {
      queue.push({ job: Object.assign({ id: 's' + (++sseq) }, job), resolve: resolve });
      pump();
    });
  };

  W.register('emu', function (root, only) {
    var E = W.EDU, X = E.emu;
    if (!X) throw new Error('no emulator data');
    var names = only ? [only] : X.programs;
    var uid = W.nextId('emu');
    var f = W.shell(root, W.t('emu_title'), '<span class="emu-word">' + W.t('emulated') + '</span>: ' + W.t('emu_badge_note'));
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', f.head.querySelector('.w-title').id);

    var sel = W.el('select', { id: uid + '-pick', class: 'emu-pick' });
    function opt(n) { return W.el('option', { value: n, text: label(E, n) }); }
    if (only) sel.appendChild(opt(only));
    else {
      var bugs = W.el('optgroup', { label: W.t('emu_group_bugs') }), fixed = W.el('optgroup', { label: W.t('emu_group_fixed') });
      names.forEach(function (n) { (/-fixed$/.test(n) ? fixed : bugs).appendChild(opt(n)); });
      sel.appendChild(bugs); sel.appendChild(fixed);
    }
    var arg = W.el('input', { type: 'text', id: uid + '-arg', class: 'emu-arg', maxlength: '200', autocomplete: 'off', spellcheck: 'false', 'aria-describedby': uid + '-hint' });
    var argLabel = W.el('label', { for: uid + '-arg' });
    var hint = W.el('p', { id: uid + '-hint', class: 'emu-hint' });
    var argBox = W.el('div', { class: 'emu-field' }, [argLabel, arg]);
    var run = W.el('button', { class: 'btn primary', type: 'button' });
    run.appendChild(W.el('span', { 'aria-hidden': 'true', text: '▶' }));
    run.appendChild(document.createTextNode(' ' + W.t('emu_run')));
    var form = W.el('div', { class: 'emu-form' }, [
      W.el('div', { class: 'emu-field' }, [W.el('label', { for: uid + '-pick', text: W.t('emu_program') }), sel]), argBox, run]);
    f.body.appendChild(form);
    f.body.appendChild(hint);
    var said = W.el('p', { class: 'sr-only', role: 'status', 'aria-live': 'polite' });   /* filled on Run and on another program */
    var result = W.el('div', { class: 'emu-result', hidden: true });
    f.body.appendChild(said);
    f.body.appendChild(result);

    function syncArg() {
      var a = X.args[sel.value];
      argBox.hidden = !a;
      if (a) {
        argLabel.textContent = W.t(a.label);
        arg.placeholder = a['default'];
        hint.textContent = W.t('emu_arg_hint', { def: spell(a['default']) });
      } else hint.textContent = W.t('emu_noarg');
    }
    /* a default that is one letter repeated is said as a count ("23 letters A"): read out, a run of 23 A's is one long
       word or 23 letters with no count, and the lab asks for 15, 16 and 23 of them */
    function spell(d) {
      var m = /^(.)\1{4,}$/.exec(d);
      if (!m) return d;
      var n = d.length, ru = document.documentElement.lang === 'ru';
      var form = !ru ? '' : n % 10 === 1 && n % 100 !== 11 ? '_1' : n % 10 >= 2 && n % 10 <= 4 && (n % 100 < 12 || n % 100 > 14) ? '_2' : '_5';
      return W.t('emu_def_run' + form, { n: n, c: m[1] });
    }
    /* another program: its own (empty) argument, and no result left over from the previous one; the field's change
       is said, since it may be renamed or gone */
    sel.addEventListener('change', function () {
      arg.value = ''; result.hidden = true; result.innerHTML = ''; syncArg();
      var a = X.args[sel.value];
      said.textContent = a ? W.t('emu_said_arg', { l: W.t(a.label) }) : W.t('emu_noarg');
    });
    /* Enter in the argument runs, as in a form */
    arg.addEventListener('keydown', function (e) { if (e.key === 'Enter' && !e.isComposing) { e.preventDefault(); run.click(); } });
    syncArg();

    var worker = null, pending = null, seq = 0;
    function getWorker() {
      if (worker) return worker;
      worker = new Worker(X.dir + 'emu/emu.js');
      worker.onmessage = function (e) { if (pending && e.data.id === pending.id) pending.done(e.data); };
      worker.onerror = function (e) { if (pending) pending.done({ error: e.message || 'worker error' }); };
      return worker;
    }
    function busy(on) {
      run.setAttribute('aria-disabled', on ? 'true' : 'false');
      root.classList.toggle('emu-busy', on);
    }
    run.addEventListener('click', function () {
      if (pending) return;
      said.textContent = '';
      var name = sel.value, a = X.args[name], text = a ? arg.value : '';
      var args = text === '' ? [] : [text];
      var job = { id: ++seq, name: name, args: args };
      var cap = root.getAttribute('data-max-insns');   /* set only by the tests, to reach the instruction limit */
      if (cap) job.maxInsns = +cap;
      busy(true);
      var timer = null;
      pending = { id: job.id, done: function (msg) {
        clearTimeout(timer); pending = null; busy(false);
        show(name, args, msg);
      } };
      try {
        if (location.protocol === 'file:') throw new Error('file');
        getWorker().postMessage(job);
      } catch (e) {
        pending.done({ error: W.t('emu_needs_http') });
        return;
      }
      timer = setTimeout(function () {
        if (worker) { worker.terminate(); worker = null; }
        if (pending) pending.done({ error: W.t('emu_timeout', { s: TIMEOUT_S }) });
      }, TIMEOUT_S * 1000);
    });

    function row(k, v) { return [W.el('dt', { text: k }), W.el('dd', {}, v)]; }
    function render(name, args, msg) {
      result.innerHTML = '';
      result.hidden = false;
      var prog = label(E, name);
      if (msg.error) {
        result.appendChild(W.el('p', { class: 'emu-verdict' }, [W.el('span', { class: 'tag limit', text: W.t('emu_v_error') })]));
        result.appendChild(W.el('p', { text: msg.error }));
        said.textContent = prog + ': ' + W.t('emu_v_error') + '.';
        return;
      }
      var r = msg.result, verdict, cls;
      if (r.kind === 'fault') { verdict = W.t('emu_v_fault', { cause: r.cause }); cls = 'caught'; }
      else if (r.kind === 'exit') { verdict = W.t('emu_v_exit', { status: r.status }); cls = 'done'; }
      else if (r.kind === 'limit') { verdict = W.t('emu_v_limit'); cls = 'limit'; }
      else if (r.kind === 'unmodelled') { verdict = W.t('emu_v_unmodelled'); cls = 'limit'; }
      else { verdict = W.t('emu_v_error'); cls = 'limit'; }
      var badges = W.el('p', { class: 'emu-verdict' }, [W.el('span', { class: 'prov emu', text: W.t('emulated') }), ' ',
        W.el('span', { class: 'tag ' + cls, text: verdict })]);
      result.appendChild(badges);
      var rec = X.records[name];
      var claim = W.el('p', { class: 'emu-claim' });
      if (!args.length && rec && (r.kind === 'fault' || r.kind === 'exit')) {
        var d = against(rec, r);
        claim.appendChild(W.el('span', { class: 'prov ' + (d.length ? 'model' : 'rec'), text: W.t('recorded') }));
        claim.appendChild(document.createTextNode(' ' + (d.length ? W.t('emu_differs', { what: d.join(', ') }) : W.t('emu_match')) + ' '));
        claim.appendChild(W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + rec.src, text: W.t('emu_record') }));
      } else if (args.length) claim.textContent = W.t('emu_noclaim');
      if (claim.childNodes.length) result.appendChild(claim);
      if (r.kind === 'limit') result.appendChild(W.el('p', { text: W.t('emu_limit_note', { n: r.maxInsns.toLocaleString(document.documentElement.lang) }) }));
      if (r.kind === 'unmodelled' || r.kind === 'error') result.appendChild(W.el('p', { text: W.t('emu_unmodelled_note', { what: r.message || '' }) }));
      var lines = r.out.replace(/\n$/, '').split('\n').filter(function (l, i, a) { return l !== '' || a.length > 1; });
      if (r.status !== null) lines.push('exit status ' + r.status);
      if (r.faultLine) lines.push(r.faultLine);
      if (lines.length) {
        var pre = W.logPre(lines);
        pre.setAttribute('aria-label', W.t('emu_out'));
        pre.setAttribute('tabindex', '0');
        result.appendChild(pre);
      }
      if (r.fault && r.faultLine) {
        var fl = r.fault, dl = W.el('dl', { class: 'emu-facts' });
        var where = W.t('emu_insn_at', { link: fl.link, sym: fl.symbol || '?', off: fl.offset });
        row(W.t('emu_insn'), [W.el('code', { text: fl.insn }), ' ' + where]).forEach(function (n) { dl.appendChild(n); });
        if (fl.access) {
          row(W.t('emu_access'), W.t('emu_access_val', { kind: W.t(fl.access.kind === 'store' ? 'emu_store' : 'emu_load'), size: fl.access.size, addr: fl.address }))
            .forEach(function (n) { dl.appendChild(n); });
          var c = fl.cap;
          var cv = c.tag ? W.t('emu_cap_val', { cursor: c.cursor, base: c.base, end: c.end, len: c.length, life: W.t(c.live ? 'emu_live' : 'emu_ended') })
            : W.t('emu_noncap', { val: c.value });
          row(W.t('emu_cap', { reg: fl.access.reg }), cv).forEach(function (n) { dl.appendChild(n); });
        }
        result.appendChild(dl);
      }
      result.appendChild(W.el('p', { class: 'cite', text: W.t('emu_stats', { insns: r.insns.toLocaleString(document.documentElement.lang), ms: r.ms }) }));
      said.textContent = prog + ': ' + verdict + (r.status !== null && r.kind !== 'exit' ? ', ' + W.t('emu_status', { status: r.status }) : '') + '.';   /* an exit verdict already says its status */
    }
    function show(name, args, msg) {
      render(name, args, msg);
      root.setAttribute('data-runs', String(+(root.getAttribute('data-runs') || 0) + 1));   /* the tests wait on it */
    }
  });
})();
