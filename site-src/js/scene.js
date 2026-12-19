/* scene.js: the memory scenes of Chapters 1 to 4, one in each program's section. A program's memory, 8 bytes to a row (glibc's size fields are 8 bytes,
   ASan's shadow has one byte per 8), drawn as offsets from one object (the anchor), one machine at a time, with every
   machine's outcome in a line under the drawing.

   Every byte, layout and verdict comes from the capability machine's model (js/machine.js, which the build checks
   against the records): the scene runs the program's preset, with the reader's value put in (EDU.scenes, from
   site-src/scenes.py), and plays it statement by statement, and the statement the value changes byte by byte. It adds
   no rule of its own. Where a run of that case exists (EDU.scenes[p].records), the outcome shown is the record's,
   badged RECORDED; the build has checked that the record and the model agree, or that the model does not follow the
   program that far, or that the case is a listed disagreement, which the scene then states. Elsewhere: MODEL.

   The page writes "widget scene PROGRAM [QUIZ]". The scene stays folded until the program's answer is on the page:
   its quiz answered, or (gate "fold") its record fold opened. ASan and Capstone stay covered until the reader has
   checked their prediction for this program in its row (the predict widget just below the scene), or asks to see them ("Show anyway",
   shared with the covered sections below the row, gate.js): nothing about their outcome is in the page before that. */
(function () {
  'use strict';
  var W = window.W, M = window.Machine;
  var ROW = 8;
  var REPO = 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/';
  var MS = { x86: 'm_x86', asan: 'm_asan', cap: 'm_cap' };
  var MCOL = { x86: 0, asan: 1, cap: 2 };
  var KINDS = ['x86', 'asan', 'cap'];

  function segAt(sn, a) {
    for (var i = sn.segs.length - 1; i >= 0; i--) { var s = sn.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  }
  function fieldAt(o, off) {
    for (var i = 0; i < (o.fields || []).length; i++) { var f = o.fields[i]; if (off >= f.off && off < f.off + f.size) return f; }
    return null;
  }
  /* what the model's layout has at address a: a region key and, for an object, the object (and its field) */
  function region(sn, k, a) {
    var s = segAt(sn, a);
    if (s) {
      var o = s.obj !== null && s.obj !== undefined ? sn.objs[s.obj] : null;
      if (s.kind === 'obj') return { key: 'obj', o: o, f: fieldAt(o, a - o.lo) };
      if (s.kind === 'spare') return { key: 'spare', o: o };
      if (s.kind === 'rz') return { key: 'rz' };
      if (s.kind === 'hdr') return { key: k === 'x86' ? 'size' : k === 'cap' ? 'alloc' : 'rz' };
      if (s.kind === 'frame') return { key: 'frame', fn: (sn.frames[s.frame] || {}).name };
      if (s.kind === 'ret') return { key: 'ret', fn: (sn.frames[s.frame] || {}).name };
      return { key: 'other' };
    }
    if (a >= sn.heap_top && a < sn.heap_top + M.consts.TAIL) {
      if (k === 'asan') return { key: 'rz' };                        /* the model: ASan poisons the heap past the last block */
      if (k === 'x86') return { key: a < sn.heap_top + 8 ? 'next' : 'nextb' };   /* glibc: the next block starts with its size field */
      return { key: 'free' };
    }
    return { key: 'outside' };
  }
  function regKey(r) { return r.key === 'obj' ? 'o' + r.o.id + (r.f ? '.' + r.f.name : '') : r.key === 'frame' ? 'f' + r.fn : r.key; }

  W.register('scene', function (root, arg) {
    var E = W.EDU, parts = (arg || '').split(/\s+/), P = parts[0], quizId = parts[1] || null;
    var SP = ((E.scenes || {}).scenes || {})[P], FACTS = (E.scenes || {}).facts || {};
    if (!SP) throw new Error('scene: no spec for ' + P);
    var CK = SP.control.kind, VALUED = CK !== 'steps';
    var NAME = function (n) { return SP.names[n] || n; };
    var srcLines = E.sources_html[P], srcPlain = E.sources[P].split('\n');
    var num = /^(count|length|index)$/.test(CK);
    var recV = SP.rec;   /* the recorded value, per machine */

    /* the note on how to read a scene is in full under program 01's, folded under the others */
    var f = W.shell(root, W.t('sc_title'), P === '01-heap-overflow' ? W.t('sc_foot') : '<details><summary>' + W.t('sc_foot_sum') + '</summary>' + W.t('sc_foot') + '</details>');
    /* a heading, so heading navigation stops at the scene (it jumped from the program's h2 to its Capstone h3) */
    f.head.querySelector('.w-title').setAttribute('role', 'heading'); f.head.querySelector('.w-title').setAttribute('aria-level', '3');
    root.classList.add('scene-closed');
    var body = W.el('div', { class: 'sc' });
    var built = false;
    function open(ev) {
      if (built) return;
      built = true;
      var fromGate = !!gate.parentNode;
      if (fromGate) gate.parentNode.removeChild(gate);
      root.classList.remove('scene-closed');
      f.body.appendChild(body);
      build();
      if (ev && ev.type === 'click') (ctl || playBtn).focus();
      /* opened by an answer or a button: said once, where it starts (it does not play by itself after keyboard use) */
      if (fromGate) setTimeout(function () { live.textContent = W.t('sc_opened', { n: last() + 1 }); }, 60);
    }
    var gate = W.el('div', { class: 'sc-gate' }, [W.el('p', { text: W.t(SP.gate.fold ? 'sc_gate_fold' : 'sc_gate') }),
      W.el('button', { class: 'btn', type: 'button', text: W.t('sc_gate_btn'), on: { click: open } })]);
    /* the answer that opens the scene: the quiz, or the record fold just above it */
    var quiz = quizId ? document.querySelector('.quiz[data-quiz="' + quizId + '"]') : null;
    var reveal = quiz && quiz.querySelector('.reveal');
    var fold = null;
    if (SP.gate.fold) for (var pv = root.previousElementSibling; pv; pv = pv.previousElementSibling) {
      if (pv.tagName === 'DETAILS') { fold = pv; break; }
      if (/^H[23]$/.test(pv.tagName)) break;
    }
    var FOLD_KEY = 'scene-fold-' + P;
    if (reveal && reveal.hidden) {
      f.body.appendChild(gate);
      new MutationObserver(function () { if (!reveal.hidden) open(); }).observe(reveal, { attributes: true, attributeFilter: ['hidden'] });
    } else if (fold && !fold.open && !W.store.get(FOLD_KEY, false)) {
      f.body.appendChild(gate);
      fold.addEventListener('toggle', function () { if (fold.open) { W.store.set(FOLD_KEY, true); open(); } });
    }

    /* ---- state and the model ---- */
    var state = { v: recV.x86, frame: 0, sel: 'x86', shown: false, playing: null, data: null };
    function compute(v) {
      var code = SP.codes[String(v)];
      if (code === undefined) throw new Error('scene ' + P + ': no program for ' + v);
      var res = M.run(code, true);
      if (res.error) throw new Error('scene ' + P + ': model error ' + JSON.stringify(res.error));
      var mach = {};
      KINDS.forEach(function (k) {
        var steps = res.steps.map(function (s) { return s.machines[k]; }), last = steps[steps.length - 1];
        var anc = null;
        last.objs.forEach(function (o) { if (anc === null && o.name === SP.anchor) anc = o; });
        if (!anc) throw new Error('scene ' + P + ': no ' + SP.anchor + ' on ' + k);
        var stopAt = -1;
        steps.forEach(function (sn, i) { if (stopAt < 0 && sn.status) stopAt = i; });
        mach[k] = { steps: steps, base: anc.lo, stopAt: stopAt, result: res.result[k], view: view(k, last, anc.lo) };
      });
      return { v: v, res: res, m: mach };
    }
    /* the rows drawn: the spec's fixed range, or every segment of this machine's layout (clamped) */
    function view(k, sn, base) {
      if (SP.view) return [SP.view[0], SP.view[1]];
      var lo = 0, hi = 16;
      sn.segs.forEach(function (s) { lo = Math.min(lo, s.lo - base); hi = Math.max(hi, s.hi - base); });
      if (sn.segs.some(function (s) { return s.lo < M.consts.FAKE0; }) && sn.heap_top - base < 256) hi = Math.max(hi, sn.heap_top - base + 8);
      lo = Math.floor(lo / ROW) * ROW; hi = Math.ceil(hi / ROW) * ROW;
      if (SP.clamp) { lo = Math.max(lo, SP.clamp[0]); hi = Math.min(hi, SP.clamp[1]); }
      return [lo, hi];
    }
    function visible() { return state.shown ? KINDS : ['x86']; }
    /* the frames: one per statement, and the statement the control changes one per byte */
    function frames() {
      var d = state.data, out = [];
      d.res.steps.forEach(function (s, i) {
        var n = 0;
        if (SP.focus !== null && s.line === SP.focus) visible().forEach(function (k) { n = Math.max(n, d.m[k].steps[i].access.length); });
        if (n > 1) for (var j = 1; j <= n; j++) out.push({ i: i, j: j });
        else out.push({ i: i, j: null });
      });
      out.push({ i: d.res.steps.length - 1, j: null, end: true });
      return out;
    }
    function last() { return frames().length - 1; }
    function keyStep() {
      var st = state.data.res.steps, i = st.length - 1;
      st.forEach(function (s, x) { if (s.line === SP.key) i = x; });
      return i;
    }
    /* one machine at one frame */
    function at(k, fr) {
      var F = frames()[Math.max(0, Math.min(fr, last()))], mk = state.data.m[k];
      var i = F.i, j = F.j, frozen = mk.stopAt >= 0 && i > mk.stopAt;
      if (frozen) { i = mk.stopAt; j = null; }
      /* the end draws the moment that matters: where the machine stopped, else the statement with the bug */
      if (F.end) { i = mk.stopAt >= 0 ? mk.stopAt : keyStep(); j = null; frozen = mk.stopAt >= 0; }
      var sn = mk.steps[i], prev = i > 0 ? mk.steps[i - 1] : null;
      var acc = sn.access, shown = j === null ? acc : acc.slice(0, j);
      var bad = -1;
      acc.forEach(function (a, x) { if (bad < 0 && !a.ok) bad = x; });
      /* stopped: at an earlier statement, or at this one once its refused access (or, without one, the whole statement) is shown */
      var stopped = frozen || (mk.stopAt === i && (j === null || (bad >= 0 && j > bad)));
      var mem = sn.mem;
      if (j !== null) {
        mem = Object.assign({}, prev ? prev.mem : {});
        shown.forEach(function (a) { if (a.ok && a.write) mem[a.addr] = sn.mem[a.addr]; });
      }
      return { k: k, mk: mk, sn: sn, i: i, j: j, stmt: state.data.res.stmts[i], shown: shown, bad: stopped && bad >= 0 ? acc[bad] : null,
        cur: !frozen && shown.length ? shown[shown.length - 1] : null, stopped: stopped, frozen: frozen, end: !!F.end, mem: mem };
    }

    /* ---- words ---- */
    function cLine(modelLine) { return SP.src[String(modelLine)]; }
    function place(k, sn, a) {
      var mk = state.data.m[k], r = region(sn, k, a), an = NAME(SP.anchor);
      if (r.key === 'obj') {
        var o = r.o, off = a - o.lo, nm = NAME(o.name);
        if (r.f) return nm + '->' + r.f.name + (r.f.size > 1 && off !== r.f.off ? '[' + (off - r.f.off) + ']' : '');
        return nm + '[' + off + ']';
      }
      var d = a - mk.base;
      return an + (d < 0 ? '−' + (-d) : '+' + d);
    }
    function cap(t) { return t.charAt(0).toUpperCase() + t.slice(1); }
    function why(c) { var s = W.t('sc_why_' + c); return s === 'sc_why_' + c ? '' : s; }
    function stopSentence(A) {
      var st = A.sn.status, at = A.bad ? place(A.k, A.sn, A.bad.addr) : null;
      if (st.kind === 'cause') return W.t(at ? 'sc_s_cause' : 'sc_s_cause_free', { at: at, c: st.code, why: why(st.code) });
      if (st.kind === 'asan') return W.t(at ? 'sc_s_asan' : 'sc_s_asan_free', { at: at, r: st.code });
      if (st.kind === 'libc') return st.code === 'heap' ? W.t('sc_s_libc_heap') : W.t('sc_s_libc', { m: st.code });
      var key = 'sc_s_unk_' + st.code;
      return W.t(W.t(key) === key ? 'sc_s_unk' : key, { at: at || '' });
    }
    function accessSentence(A, a) {
      var r = region(A.sn, A.k, a.addr), at = place(A.k, A.sn, a.addr), own = A.sn.vars[(A.stmt.ptr || '')];
      var ownObj = own && own.t === 'ptr' && own.obj !== null && own.obj !== undefined ? own.obj : null;
      var verb = a.write ? 'w' : 'r';
      if (r.key === 'obj') {
        if (r.o.state === 'freed') return W.t('sc_a_freed_' + verb, { at: at });
        if (r.o.state === 'dead') return W.t('sc_a_dead_' + verb, { at: at });
        if (ownObj !== null && r.o.id !== ownObj) return W.t('sc_a_other_' + verb, { at: at, o: NAME(r.o.name) });
        if (A.stmt.field && r.f && r.f.name !== A.stmt.field) return W.t('sc_a_field_' + verb, { at: at });
        return W.t('sc_a_in_' + verb, { at: at });
      }
      var key = 'sc_a_' + r.key + '_' + verb;
      return W.t(W.t(key) === key ? 'sc_a_past_' + verb : key, { at: at, f: r.fn || '' });
    }
    function sentence(k, fr) {
      var A = at(k, fr), st = A.stmt, sn = A.sn, mk = A.mk;
      if (A.frozen && !A.end) return W.t('sc_frozen');
      if (A.stopped) return stopSentence(A);
      if (A.end) {
        var prs = mk.result.prints, lastp = prs.length ? ' ' + cap(W.t('sc_n_print', { t: prs[prs.length - 1].text })) + '.' : '';
        return W.t(SP.legal && mk.result.verdict === 'clean' ? 'sc_end_clean' : mk.result.verdict === 'missed' ? 'sc_end_missed' : 'sc_end_clean') + lastp;
      }
      var op = st.op, nm = function (n) { return NAME(n); };
      if (op === 'malloc' || op === 'local') {
        var name = st.dst || st.name, pv = sn.vars[name], o = pv ? sn.objs[pv.obj] : null;
        if (!o) return '';
        var reused = sn.objs.filter(function (x) { return x.id !== o.id && x.lo === o.lo && x.where === 'heap' && x.where === o.where; });
        var size = o.hi - o.lo;
        if (reused.length) return W.t('sc_n_reuse', { v: nm(name), o: nm(reused[reused.length - 1].name) });
        if (op === 'local') return W.t('sc_n_local_' + k, { v: nm(name), n: size });
        var u = 0;
        sn.segs.forEach(function (s) { if (s.obj === o.id && (s.kind === 'obj' || s.kind === 'spare')) u += s.hi - s.lo; });
        return W.t('sc_n_malloc_' + k, { v: nm(name), n: size, u: u });
      }
      if (op === 'call') return W.t('sc_n_call', { f: st.name });
      if (op === 'ret') return W.t('sc_n_ret_' + k);
      if (op === 'struct') return W.t('sc_n_struct', { s: st.name });
      if (op === 'free') return W.t('sc_n_free_' + k, { o: nm(st.ptr) });
      if (op === 'copy') return W.t(k === 'cap' ? 'sc_n_copy_cap' : 'sc_n_copy', { d: nm(st.dst), s: nm(st.src) });
      if (op === 'toint') return W.t(k === 'cap' ? 'sc_n_toint_cap' : 'sc_n_toint', { d: st.dst, s: nm(st.src) });
      if (op === 'toptr') return W.t(k === 'cap' ? 'sc_n_toptr_cap' : 'sc_n_toptr', { d: st.dst, s: nm(st.src) });
      if (op === 'int' || op === 'arith') { var iv = sn.vars[st.dst]; return W.t('sc_n_value', { d: NAME(st.dst), v: iv && iv.v !== null ? iv.v : '?' }); }
      if (op === 'print') {
        var pr = mk.result.prints.filter(function (p) { return p.line === st.line; })[0];
        return pr ? W.t('sc_n_print', { t: pr.text }) : '';
      }
      if (A.cur) {
        var s = accessSentence(A, A.cur);
        if (A.j === null && A.shown.length > 1) s = W.t('sc_n_bytes', { n: A.shown.length }) + ' ' + s;
        return s;
      }
      return '';
    }

    /* the outcome a line shows: the record of this case where there is one, else the model's */
    function rec(k) { return (SP.records[k] || {})[String(state.v)] || null; }
    function agreement(k) { return (SP.agree[k] || {})[String(state.v)] || null; }
    function modelVerdict(A) {
      var r = A.mk.result, st = r.status;
      if (st) {
        var bad = A.bad || A.sn.access.filter(function (a) { return !a.ok; })[0], at = bad ? place(A.k, A.sn, bad.addr) : '';
        if (st.kind === 'cause') return { cls: 'caught', text: W.t(at ? 'sc_v_cap' : 'sc_v_cap_free', { c: st.code, at: at }) };
        if (st.kind === 'asan') return { cls: 'caught', text: W.t(at ? 'sc_v_asan' : 'sc_v_asan_free', { r: st.code, at: at }) };
        if (st.kind === 'libc') return { cls: 'caught', text: W.t('sc_v_libc') };
        return { cls: 'limit', text: W.t('sc_v_unknown', { at: at }) };
      }
      if (SP.legal && r.verdict === 'clean') return { cls: 'done', text: W.t('sc_v_legal') };
      return r.verdict === 'missed' ? { cls: 'missed', text: W.t('sc_v_missed') } : { cls: 'done', text: W.t('sc_v_clean') };
    }
    function verdict(k, fr) {
      var A = at(k, fr);
      if (!A.stopped && !A.end) {
        if (A.cur && A.cur.write) return { cls: 'plain', text: W.t('sc_v_writing', { at: place(k, A.sn, A.cur.addr) }) };
        return { cls: 'plain', text: fr === 0 ? W.t('sc_v_ready') : W.t('sc_v_line', { l: cLine(A.stmt.line) }) };
      }
      var R = rec(k), mv = modelVerdict(A);
      if (!R || agreement(k) === 'agree') return mv;
      if (R.kind === 'survived') return { cls: A.mk.result.verdict === 'clean' ? 'done' : 'missed', text: W.t('sc_v_survived') };
      if (R.kind === 'crash') return { cls: 'limit', text: W.t('sc_v_crash', { s: R.status, sig: R.signal || '' }) };
      if (R.kind === 'asan') return { cls: 'caught', text: R.access ? W.t('sc_v_asan_rec', { r: R.report, a: W.t('sc_acc_' + R.access) }) : W.t('sc_v_asan_free', { r: R.report }) };
      if (R.kind === 'libc') return { cls: 'caught', text: W.t('sc_v_libc') };
      return mv;
    }
    /* what a record shows, in its own terms: the exit status, the report and where, the cause and where */
    function recWhat(R, k) {
      var where = R.off !== null && R.off !== undefined ? fmtOff(R.off, NAME(SP.anchor)) : null;
      /* where the model names the same byte otherwise (b[0] for a+32), both names: "b[0], that is a+32" */
      if (where && k && state.data && state.data.m[k]) {
        try {
          /* only where the model's refused byte is the recorded one (the same offset from the anchor) */
          var A0 = at(k, last()), mk0 = state.data.m[k];
          if (A0.bad && A0.bad.addr - mk0.base === R.off) {
            var nm = place(k, A0.sn, A0.bad.addr);
            if (nm && nm !== where) where = W.t('sc_at_both', { m: nm, r: where });
          }
        } catch (e) { /* no model snapshot for this machine: the record's own name stays */ }
      }
      if (R.kind === 'survived') return W.t('sc_w_survived', { s: R.status });
      if (R.kind === 'crash') return W.t('sc_w_crash', { sig: R.signal || '?', s: R.status });
      if (R.kind === 'libc') return W.t('sc_w_libc', { m: R.message, s: R.status });
      if (R.kind === 'asan') return W.t((where ? 'sc_w_asan' : 'sc_w_asan_noat') + (R.access ? '' : '_noacc'), { r: R.report, a: R.access ? W.t('sc_acc_' + R.access) : '', at: where, s: R.status });
      if (R.kind === 'fault') return W.t(where ? 'sc_w_fault' : 'sc_w_fault_noat', { c: R.cause, at: where });
      return '';
    }
    function prov(k) {
      var R = rec(k), a = agreement(k), out;
      if (R) {
        var key = 'sc_p_rec_' + (k === 'cap' ? (R.board ? 'cap_board' : 'cap') : k);
        out = { rec: true, src: R.src, note: W.t(key, { w: recWhat(R, k) }) };
        if (R.twin) out.note += ' ' + W.t('sc_p_twin_' + P.slice(0, 2));
        if (a === 'unknown') out.note += ' ' + W.t('sc_p_unknown');
        if (a === 'known') out.note += ' ' + W.t('sc_p_known_' + (SP.known[k] || {})[String(state.v)]);
        return out;
      }
      return { rec: false, note: W.t('sc_p_rule_' + k) };
    }

    /* ---- the recorded Capstone image, run in the emulator (EMULATED): with the value as its argument where the
       program takes one (01's count, 02's name), else only as recorded. Never while Capstone is covered. ---- */
    var emuCache = {};
    function emuArgs(v) {
      if (SP.emu === 'count') return [String(v)];
      if (SP.emu === 'name') return [new Array(+v + 1).join('A')];   /* 0 letters: an empty argument, not none */
      return String(v) === recV.cap ? [] : null;
    }
    function ensureEmu() {
      var v = state.v, args = emuArgs(v);
      if (!state.shown || !W.emuRun || !E.emu || args === null || emuCache[v]) return;
      emuCache[v] = { pending: true };
      var job = { name: P, args: args }, mut = root.getAttribute('data-emu-mutant');   /* set only by the tests */
      if (mut) job.mutant = mut;
      W.emuRun(job).then(function (msg) {
        emuCache[v] = { msg: msg };
        root.setAttribute('data-emu', v);
        if (state.v === v) draw();
      });
    }
    function emuLine(fr) {
      var v = state.v, args = emuArgs(v), c = emuCache[v];
      if (args === null || !c) return null;
      var lead = SP.emu ? W.t('sc_emu_arg', { a: SP.emu === 'name' ? W.t('sc_emu_name', { n: v }) : v }) : W.t('sc_emu_rec');
      var box = W.el('p', { class: 'sc-emu' }, [W.el('span', { class: 'prov emu', text: W.t('emulated') }), ' ' + lead + ': ']);
      if (c.pending) { box.appendChild(document.createTextNode(W.t('sc_emu_running'))); return box; }
      root.setAttribute('data-emu', v);   /* the tests wait on it */
      if (c.msg.error) { box.appendChild(document.createTextNode(c.msg.error)); box.classList.add('sc-emu-error'); return box; }
      var r = c.msg.result, an = NAME(SP.anchor), mk = state.data.m.cap, mr = mk.result, ms = mr.status;
      var eo = r.kind === 'fault' ? { stop: true, cause: r.cause, off: r.fault && r.fault.cap && r.fault.cap.tag ? parseInt(r.fault.address, 16) - parseInt(r.fault.cap.base, 16) : null }
        : r.kind === 'exit' ? { stop: false, status: r.status } : null;
      var text = !eo ? W.t('sc_emu_other', { k: r.kind }) : eo.stop ? W.t(eo.off !== null ? 'sc_v_cap' : 'sc_v_cap_free', { c: eo.cause, at: fmtOff(eo.off, an) })
        : W.t('sc_emu_exit', { s: eo.status });
      var mOff = null;
      if (ms && ms.kind === 'cause') { var A = at('cap', last()); mOff = A.bad ? A.bad.addr - mk.base : null; }
      var same = !eo || mr.verdict === 'unknown' ? null
        : eo.stop ? (!!ms && ms.kind === 'cause' && ms.code === eo.cause && (eo.off === null || mOff === null || eo.off === mOff))
          : (!ms && eo.status === 0);
      /* the same place: named as the model names it (b[0] rather than a−16) */
      if (same && eo.stop) text = modelVerdict(at('cap', last())).text;
      box.appendChild(document.createTextNode(text + ' · '));
      if (same === null) box.appendChild(document.createTextNode(W.t('sc_emu_nomodel')));
      else if (same) { box.appendChild(document.createTextNode(W.t('sc_emu_agrees'))); box.classList.add('sc-emu-agrees'); }
      else {
        box.appendChild(document.createTextNode(W.t('sc_emu_differs', { m: modelVerdict(at('cap', last())).text })));
        box.classList.add('sc-emu-differs');
      }
      return box;
    }

    /* ---- the pieces ---- */
    var ctl = null, ctlOut = null, ctlBox = null, ticks = null;
    var code = W.el('pre', { class: 'src excerpt sc-code', 'aria-label': W.t('sc_code_aria') });
    var playBtn = W.el('button', { class: 'btn primary sc-play', type: 'button' });
    var backBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step') }, ['← ', W.el('span', { class: 'sc-word', text: W.t('back') })]);
    var stepBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('next_step') }, [W.el('span', { class: 'sc-word', text: W.t('step') }), ' →']);
    var endBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('mc_to_end') }, [W.el('span', { class: 'sc-word', text: W.t('mc_to_end') }), ' ⇥']);
    var resetBtn = W.el('button', { class: 'btn sc-reset', type: 'button', 'aria-label': W.t('sc_reset_aria') }, [W.el('span', { 'aria-hidden': 'true', text: '↺ ' }), W.t('sc_reset')]);
    var narr = W.el('div', { class: 'narr sc-narr' });
    var figure = W.el('div', { class: 'mem sc-fig', 'data-label': W.t('sc_title') });
    var ptrs = W.el('p', { class: 'sc-ptrs' });
    var rows = W.el('div', { class: 'sc-rows', role: 'group', 'aria-label': W.t('sc_machines') });
    var cover = W.el('div', { class: 'sc-cover' });
    var live = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });

    function buildControl() {
      if (!VALUED) return null;
      var id = W.nextId('sc-v');
      if (CK === 'choice') {
        ctlBox = W.el('div', { class: 'sc-choice', role: 'group', 'aria-label': W.t('sc_c_' + P.slice(0, 2)) });
        SP.values.forEach(function (v) {
          var b = W.el('button', { type: 'button', class: 'sc-tick' + (v === recV.x86 ? ' rec' : ''), 'data-v': v },
            [v === recV.x86 ? W.el('span', { class: 'dot', 'aria-hidden': 'true' }) : null, W.el('code', { text: v + '[0] = \'X\'' })]);
          b.addEventListener('click', function () { setV(v, true); });
          ctlBox.appendChild(b);
        });
        ctl = ctlBox.firstChild;
        return W.el('div', { class: 'sc-n sc-n-choice sc-ctl' }, [W.el('span', { class: 'sc-nlbl', text: W.t('sc_c_' + P.slice(0, 2)) }), ctlBox]);
      }
      var lo = SP.control.lo, hi = SP.control.hi;
      ctl = W.el('input', { id: id, type: 'range', min: lo, max: hi, value: state.v });
      ctlOut = W.el('output', { class: 'sc-nval', for: id, 'aria-live': 'off' });   /* the slider and the live line say it */
      var less = W.el('button', { class: 'btn sc-pm', type: 'button', 'aria-label': W.t('sc_less_' + CK), text: '−' });
      var more = W.el('button', { class: 'btn sc-pm', type: 'button', 'aria-label': W.t('sc_more_' + CK), text: '+' });
      less.addEventListener('click', function () { setV(+state.v - 1, true); });
      more.addEventListener('click', function () { setV(+state.v + 1, true); });
      ctl.addEventListener('input', function () { setV(+ctl.value, false); });
      ctl.addEventListener('change', function () { ensureEmu(); say(); });
      ticks = W.el('div', { class: 'sc-ticks', role: 'group', 'aria-label': W.t('sc_ticks_aria') });
      var tv = (SP.control.ticks || []).concat([+recV.x86]).sort(function (a, b) { return a - b; }).filter(function (v, i, a) { return a.indexOf(v) === i; });
      tv.forEach(function (v) {
        var r = String(v) === recV.x86;
        var b = W.el('button', { type: 'button', class: 'sc-tick' + (r ? ' rec' : ''), 'data-v': v, 'aria-label': r ? W.t('sc_tick_rec', { n: v }) : String(v) },
          [r ? W.el('span', { class: 'dot', 'aria-hidden': 'true' }) : null, String(v)]);
        b.addEventListener('click', function () { setV(v, true); });
        ticks.appendChild(b);
      });
      return W.el('div', { class: 'sc-ctl' }, [
        W.el('div', { class: 'sc-n' }, [W.el('label', { for: id, class: 'sc-nlbl', text: W.t('sc_c_' + P.slice(0, 2)) }), ctlOut]),
        W.el('div', { class: 'sc-slider' }, [less, ctl, more]), ticks]);
    }
    function build() {
      var cbox = buildControl();
      var left = W.el('div', { class: 'sc-left' }, [code, cbox, W.el('div', { class: 'controls sc-transport' }, [playBtn, backBtn, stepBtn, endBtn, resetBtn]), narr]);
      var right = W.el('div', { class: 'sc-right' }, [figure, ptrs, rows, cover]);
      body.appendChild(W.el('div', { class: 'sc-grid' }, [left, right]));
      body.appendChild(live);
      playBtn.addEventListener('click', function () { if (state.playing) stop(); else play(true); });
      var off = function (b) { return b.getAttribute('aria-disabled') === 'true'; };
      backBtn.addEventListener('click', function () { if (off(backBtn)) return; stop(); go(state.frame - 1); say(); });
      stepBtn.addEventListener('click', function () { if (off(stepBtn)) return; stop(); go(state.frame + 1); say(); });
      endBtn.addEventListener('click', function () { if (off(endBtn)) return; stop(); go(last()); say(); });
      resetBtn.addEventListener('click', startOver);
      document.addEventListener('edu-checked', function () { if (!state.shown && predicted()) { state.shown = true; draw(); ensureEmu(); } });
      /* "Show anyway" pressed on this program's covered sections below (gate.js) shows the scene's machines too */
      document.addEventListener('edu-shown', function (ev) { if (!state.shown && ev.detail === P) { state.shown = true; draw(); ensureEmu(); } });
      window.addEventListener('beforeprint', function () { stop(); go(last()); });
      var rt = null;
      window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(draw, 120); });
      /* a scene inside a closed fold has no width yet: draw again when it opens */
      for (var d = root.parentElement; d; d = d.parentElement) if (d.tagName === 'DETAILS') d.addEventListener('toggle', function () { draw(); });
      state.shown = predicted() || shownStored();
      state.data = compute(state.v);
      ensureEmu();
      if (ctl && ctl.type === 'range') ctl.value = state.v;
      if (W.reduced) go(last());
      else {
        go(0);
        if ('IntersectionObserver' in window) {
          var io = new IntersectionObserver(function (es) {
            /* plays by itself only for a pointer reader: after keyboard use it waits at step 1 for Play or Step */
            if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); if (state.frame === 0 && !state.playing && W.inputMode() !== 'key') play(false); }
          }, { threshold: 0.4 });
          io.observe(figure);
        } else go(last());
      }
    }
    /* Start over: step 0, the recorded value, the first machine drawn. What the reader has opened (the scene, the
       machines shown) stays open. */
    function startOver() {
      stop();
      state.v = recV.x86;
      if (ctl && ctl.type === 'range') ctl.value = state.v;
      state.sel = 'x86';
      state.data = compute(state.v);
      go(0);
      ensureEmu();
      say();
      resetBtn.focus();
    }
    /* "Show anyway", remembered per program on this device */
    function shownStored() { return !!W.store.get('scene-shown', {})[P]; }
    function showAnyway(focusK) {
      var m = W.store.get('scene-shown', {});
      m[P] = true; W.store.set('scene-shown', m);
      document.dispatchEvent(new CustomEvent('edu-shown', { detail: P }));   /* gate.js opens this program's covered sections */
      state.shown = true; draw(); ensureEmu(); say();
      var r = rows.querySelector('[data-m="' + (focusK || 'asan') + '"]'); if (r) r.focus();
    }
    /* "Predict now": the program's cell for this machine in its row of the grid, below the scene */
    function predictNow(k) { if (W.predFocus) W.predFocus(P, MCOL[k]); }
    /* the program's row checked ("Check my prediction", charts.js): choosing alone uncovers nothing */
    function predicted() { return !!SP.grid && !!(W.predChecked && W.predChecked(P)); }
    function setV(v, announce) {
      if (num) { v = Math.max(SP.control.lo, Math.min(SP.control.hi, +v)); if (ctl) ctl.value = v; }
      stop();
      state.v = String(v);
      state.data = compute(state.v);
      go(last());
      if (announce) { ensureEmu(); say(); }
    }
    function go(fr) { state.frame = Math.max(0, Math.min(last(), fr)); draw(); }
    function play(user) {
      if (state.frame >= last()) state.frame = 0;
      state.user = user;
      var tick = function () {
        if (state.frame >= last()) { stop(); if (state.user) say(); return; }
        go(state.frame + 1);
        var F = frames()[state.frame];
        state.playing = setTimeout(tick, F.j !== null && F.j > 1 ? 170 : 750);
      };
      state.playing = setTimeout(tick, 380);
      draw();
    }
    function stop() { if (state.playing) { clearTimeout(state.playing); state.playing = null; draw(); } }
    function select(k, focus) {
      state.sel = k; draw();
      if (focus) { var b = rows.querySelector('[data-m="' + k + '"]'); if (b) b.focus(); }
      live.textContent = W.t('sc_drawing', { m: W.t(MS[k]) });
    }

    /* ---- drawing ---- */
    function draw() {
      if (!state.data) return;
      var fr = state.frame;
      if (visible().indexOf(state.sel) < 0) state.sel = 'x86';
      if (ctlOut) ctlOut.textContent = String(state.v);
      if (ctl && ctl.type === 'range') ctl.setAttribute('aria-valuetext', state.v === recV.x86 ? W.t('sc_tick_rec', { n: state.v }) : String(state.v));
      (ctlBox || ticks || W.el('div')).querySelectorAll('[data-v]').forEach(function (b) { b.setAttribute('aria-pressed', b.getAttribute('data-v') === state.v ? 'true' : 'false'); });
      playBtn.textContent = state.playing ? '❚❚ ' + W.t('pause') : '▶ ' + W.t('play');
      playBtn.setAttribute('aria-label', state.playing ? W.t('pause') : W.t('sc_play_aria'));
      /* at either end a button stays focusable (aria-disabled): disabling it would drop keyboard focus to the page */
      backBtn.setAttribute('aria-disabled', fr <= 0 ? 'true' : 'false');
      stepBtn.setAttribute('aria-disabled', fr >= last() ? 'true' : 'false'); endBtn.setAttribute('aria-disabled', fr >= last() ? 'true' : 'false');
      drawCode(fr);
      drawNarr(fr);
      figure.innerHTML = '';
      figure.appendChild(grid(state.sel, fr));
      W.fitBox(figure);
      drawPtrs(fr);
      /* the machine rows are drawn anew: a focused one keeps the focus (the emulator's late answer, a resize or a play
         tick would otherwise drop it to the page) */
      var fm = rows.contains(document.activeElement) ? document.activeElement.getAttribute('data-m') : null;
      drawRows(fr);
      if (fm) { var nb = rows.querySelector('[data-m="' + fm + '"]'); if (nb) nb.focus({ preventScroll: true }); }
      drawCover();
    }
    function drawCode(fr) {
      var A = at(state.sel, fr), lines = [], lit = A.end && !A.stopped ? null : cLine(A.stmt.line);
      var bad = A.stopped && A.sn.status && A.sn.status.kind !== 'unknown';
      Object.keys(SP.src).forEach(function (k) {
        var n = SP.src[k];
        if (lines.indexOf(n) < 0) lines.push(n);
        if (n > 1 && /^\s*for \(/.test(srcPlain[n - 2]) && lines.indexOf(n - 1) < 0) lines.push(n - 1);
      });
      lines.sort(function (a, b) { return a - b; });
      var focusC = SP.focus ? cLine(SP.focus) : null;
      code.innerHTML = '';
      var c = W.el('code'), prev = null;
      lines.forEach(function (n) {
        if (prev !== null && n > prev + 1) c.appendChild(W.el('span', { class: 'ln gap', text: '  ⋮' }));
        prev = n;
        var html = srcLines[n - 1].replace(/\s*<span class="tok-c">[^<]*<\/span>\s*$/, '').replace(/^ {2}/, '');
        var on = n === lit || (lit !== null && n === lit - 1 && /^\s*for \(/.test(srcPlain[n - 1]));
        /* a long line wraps with a hanging indent of its own indent (--i), as the full listings do */
        var ind = Math.max(0, srcPlain[n - 1].length - srcPlain[n - 1].replace(/^ +/, '').length - 2);
        var ln = W.el('span', { class: 'ln num' + (on ? (bad && n === lit ? ' hl-bad' : ' hl') : ''), 'data-n': n, style: '--i:' + ind, html: html });
        if (VALUED && n === focusC) ln.appendChild(W.el('span', { class: 'sc-chip', text: W.t('sc_chip_' + P.slice(0, 2), { v: state.v }) }));
        if (A.j !== null && n === focusC && A.cur && A.stmt.op === 'fill') ln.appendChild(W.el('span', { class: 'sc-chip hot', text: 'i = ' + (A.shown.length - 1) }));
        c.appendChild(ln);
      });
      code.appendChild(c);
    }
    function drawNarr(fr) {
      narr.innerHTML = '';
      var A = at('x86', fr), F = frames()[fr];
      var st0 = state.data.res.stmts[F.i];
      var head = F.end ? W.t('sc_h_end') : F.j !== null && st0.op === 'fill' ? 'i = ' + (F.j - 1)
        : F.j !== null ? W.t('sc_h_byte', { l: cLine(st0.line), j: F.j - 1 }) : W.t('sc_h_line', { l: cLine(st0.line) });
      narr.appendChild(W.el('span', { class: 'stepno', text: head }));
      var recLine = function (R) {
        return R.kind === 'survived' ? W.t('sc_e_rec_survived') : R.kind === 'crash' ? W.t('sc_e_rec_crash', { s: R.status }) :
          R.kind === 'asan' ? W.t(R.access ? 'sc_e_rec_asan' : 'sc_e_rec_asan_noacc', { r: R.report, a: R.access ? W.t('sc_acc_' + R.access) : '' }) : W.t('sc_e_rec_other');
      };
      /* a recorded case the model gets wrong (KNOWN): the end says what the run did, not what the model says */
      var said = visible().map(function (k) { return F.end && rec(k) && agreement(k) === 'known' ? recLine(rec(k)) : sentence(k, fr); });
      if (said.length > 1 && said.every(function (x) { return x === said[0]; })) narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t('sc_all') + ': ' }), said[0]]));
      else visible().forEach(function (k, j) { if (said[j]) narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t(MS[k]) + ': ' }), said[j]])); });
      if (!state.shown) narr.appendChild(W.el('p', { class: 'sc-say muted', text: W.t(SP.grid ? 'sc_narr_cover' : 'sc_narr_cover_ask') }));
      /* the record of this case, when it did what the model cannot say */
      if (F.end) visible().forEach(function (k) {
        var R = rec(k);
        if (R && agreement(k) === 'unknown')
          narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t(MS[k]) + ': ' }), recLine(R), ' ', W.prov('rec')]));
      });
    }

    /* the drawing: one machine, rows of 8 bytes, as an engineering sheet */
    function grid(k, fr) {
      var A = at(k, fr), mk = A.mk, sn = A.sn, V = mk.view, LO = V[0], HI = V[1], base = mk.base;
      var avail = figure.clientWidth || 600, narrow = avail < 520;
      var G = narrow ? 76 : 70, RL = narrow ? 0 : 178, TOP = narrow ? 50 : 70, PADX = narrow ? 4 : 18, GAP = narrow ? 3 : 4;
      var CW = narrow ? Math.max(20, Math.min(34, Math.floor((avail - 2 * PADX - G) / 8) - GAP)) : 42, CH = CW;
      var nrows = (HI - LO) / ROW, gw = ROW * (CW + GAP) - GAP;
      var Wd = PADX * 2 + G + gw + (narrow ? 2 : 14) + RL, H = TOP + nrows * (CH + GAP) - GAP + (narrow ? 18 : 26);
      var x0 = PADX + G, xOf = function (off) { return x0 + (((off - LO) % ROW) + ROW) % ROW * (CW + GAP); };
      var yOf = function (off) { return TOP + Math.floor((off - LO) / ROW) * (CH + GAP); };
      var s = W.svg('svg', { class: 'mem-svg sheet-svg sc-svg sc-k-' + k + (narrow ? ' narrow' : ''), viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
        'aria-label': gridAria(A) });
      /* a drawing a little wider than the box is scaled to fit (core.js fitBox): the labels grow by as much, so they
         are drawn at 11 px or more on the screen (CSS: calc(11px / var(--k))) */
      s.style.setProperty('--k', (Wd > avail ? avail / Wd : 1).toFixed(3));
      var hid = W.nextId('sch');
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        [W.svg('rect', { width: 2.2, height: 6, fill: 'var(--hatch)' })])]));
      if (!narrow) {
        s.appendChild(W.svg('rect', { class: 'sheet-frame', x: 4, y: 4, width: Wd - 8, height: H - 8, rx: 6 }));
        [[14, 14], [Wd - 14, 14], [14, H - 14], [Wd - 14, H - 14]].forEach(function (c) {
          s.appendChild(W.svg('path', { class: 'sheet-mark', d: 'M' + (c[0] - 5) + ' ' + c[1] + 'h10M' + c[0] + ' ' + (c[1] - 5) + 'v10' }));
        });
      }
      for (var c = 0; c < ROW; c++) s.appendChild(W.svg('text', { class: 'addr sc-col', x: x0 + c * (CW + GAP) + CW / 2, y: TOP - (narrow ? 8 : 10), 'text-anchor': 'middle', text: '+' + c }));
      s.appendChild(W.svg('text', { class: 'sc-mname', x: narrow ? PADX + 2 : PADX + 8, y: narrow ? 14 : 30, text: W.t(MS[k]) }));
      var regs = [];
      for (var o = LO; o < HI; o++) regs.push(region(sn, k, base + o));
      var accOk = {}, cur = A.cur ? A.cur.addr - base : null, badOff = A.bad ? A.bad.addr - base : null;
      A.shown.forEach(function (a) { if (a.ok && a.write) accOk[a.addr - base] = true; });
      var unknown = A.stopped && A.sn.status && A.sn.status.kind === 'unknown';
      /* bytes the statement would write past a stop the model does not follow (x86-64 checks nothing): "?" */
      var ghosts = {};
      if (unknown && A.bad && A.stmt && /^(fill|strcpy)$/.test(A.stmt.op) && VALUED && SP.focus === A.stmt.line) {
        var tot = A.stmt.op === 'fill' ? A.stmt.hi - A.stmt.lo : A.stmt.text.length + 1, done = A.sn.access.indexOf(A.bad);
        for (var g = 1; g < tot - done; g++) ghosts[badOff + g] = true;
      }
      for (var off = LO; off < HI; off++) {
        var r = regs[off - LO], x = xOf(off), yy = yOf(off), cls = 'cell sc-c-' + r.key;
        var val = A.mem[base + off];
        if (r.key === 'obj' && r.o.state === 'dead') cls += ' mc-dead';
        if (accOk[off]) cls += ' written';
        if (badOff === off) cls += unknown ? ' sc-hit' : ' sc-refused';
        if (ghosts[off]) cls += ' sc-ghost';
        s.appendChild(W.svg('rect', { class: cls, x: x, y: yy, width: CW, height: CH, rx: narrow ? 3 : 5 }));
        if (/^(size|next|alloc|ret)$/.test(r.key) || (r.key === 'obj' && r.o.state === 'freed'))
          s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: x, y: yy, width: CW, height: CH, rx: narrow ? 3 : 5, opacity: 0.55, 'pointer-events': 'none' }));
        if (val !== undefined && val !== null && badOff !== off) {
          /* a byte of an int or a long is a number's byte, not a letter: two hex digits */
          var numf = r.key === 'obj' && r.f && r.f.type !== 'char';
          var ch = numf ? ('0' + val.toString(16)).slice(-2) : val === 0 ? '∅' : val >= 32 && val < 127 ? String.fromCharCode(val) : '·';
          s.appendChild(W.svg('text', { class: 'cell-txt' + (cur === off && state.playing ? ' sc-pop' : '') + (numf ? ' sc-hex' : ''), x: x + CW / 2, y: yy + CH / 2, text: ch }));
        }
        if (badOff === off) {
          /* x86-64 checks no store: the byte lands (the model's stop text says where); the model only stops following */
          if (unknown && A.bad.write) {
            /* the byte that lands there: the loop's value, or strcpy's next character (its NUL as ∅) */
            var bi = A.sn.access.indexOf(A.bad), hc = A.stmt.val !== undefined ? String.fromCharCode(A.stmt.val)
              : A.stmt.op === 'strcpy' ? (bi < A.stmt.text.length ? A.stmt.text.charAt(bi) : '∅') : '?';
            s.appendChild(W.svg('text', { class: 'cell-txt sc-hit-txt', x: x + CW / 2, y: yy + CH / 2, text: hc }));
          }
          else if (unknown) s.appendChild(W.svg('text', { class: 'cell-txt sc-hit-txt', x: x + CW / 2, y: yy + CH / 2, text: '?' }));
          else s.appendChild(W.svg('path', { class: 'sc-x', d: 'M' + (x + CW * .25) + ' ' + (yy + CH * .25) + 'L' + (x + CW * .75) + ' ' + (yy + CH * .75) + 'M' + (x + CW * .75) + ' ' + (yy + CH * .25) + 'L' + (x + CW * .25) + ' ' + (yy + CH * .75) }));
        }
        if (ghosts[off]) s.appendChild(W.svg('text', { class: 'cell-txt sc-ghost-txt', x: x + CW / 2, y: yy + CH / 2, text: '?' }));
        if (cur === off && badOff !== off) s.appendChild(W.svg('rect', { class: 'sc-cur', x: x - 2, y: yy - 2, width: CW + 4, height: CH + 4, rx: narrow ? 4 : 7 }));
        /* a region that starts inside a row: a bar between the two cells */
        if (off > LO && (off - LO) % ROW !== 0 && regKey(regs[off - LO - 1]) !== regKey(r))
          s.appendChild(W.svg('path', { class: 'sc-sep', d: 'M' + (x - GAP / 2) + ' ' + (yy - 3) + 'V' + (yy + CH + 3) }));
      }
      /* the bytes a statement would write but this machine never reached: a dotted outline */
      if ((A.end || A.stopped) && VALUED && A.stmt && SP.focus) {
        var fs = mk.steps.length ? state.data.res.stmts.filter(function (x) { return x.line === SP.focus; })[0] : null;
        if (fs && /^(fill|strcpy|store)$/.test(fs.op) && fs.ptr === SP.anchor) {
          var span = fs.op === 'fill' ? [fs.lo, fs.hi] : fs.op === 'strcpy' ? [0, fs.text.length + 1] : null;
          if (span) for (var o2 = span[0]; o2 < span[1] && o2 < HI; o2++) {
            if (o2 < LO || accOk[o2] || ghosts[o2] || o2 === badOff) continue;
            if (badOff !== null && o2 < badOff) continue;
            s.appendChild(W.svg('rect', { class: 'sc-unreached', x: xOf(o2) + 2, y: yOf(o2) + 2, width: CW - 4, height: CH - 4, rx: 3 }));
          }
        }
      }
      /* row labels: the offset from the anchor on the left; the regions starting in the row on the right (on a phone,
         under the offset) */
      var an = NAME(SP.anchor);
      for (var rr = 0; rr < nrows; rr++) {
        var off0 = LO + rr * ROW, y = TOP + rr * (CH + GAP), starts = [];
        for (var q = 0; q < ROW; q++) {
          var rq = regs[rr * ROW + q];
          if ((rr === 0 && q === 0) || regKey(rq) !== regKey(regs[rr * ROW + q - 1])) starts.push({ q: q, r: rq });
        }
        /* on a phone the object's name stands under its offset already: row 0 reads +0 there */
        var olbl = off0 === 0 ? (narrow ? '+0' : an) : (off0 < 0 ? '−' + (-off0) : '+' + off0);
        var two = narrow && starts.length;
        s.appendChild(W.svg('text', { class: 'addr sc-off', x: x0 - (narrow ? 6 : 14), y: y + CH / 2 + (two ? -2 : 4), 'text-anchor': 'end', text: olbl }));
        var label = starts.map(function (st) { return st.q ? W.t('sc_from', { r: regLabel(st.r), o: fmtOff(off0 + st.q, '') }) : regLabel(st.r); }).join(' · ');
        var hitRow = A.bad && unknown && Math.floor((A.bad.addr - base - LO) / ROW) === rr;
        var cls = 'lbl sc-rname sc-rn-' + (starts[0] ? starts[0].r.key : '') + (hitRow ? ' sc-rn-hit' : '') + (starts.length > 1 ? ' sc-rn-multi' : '');
        if (narrow && starts.length) s.appendChild(W.svg('text', { class: cls, x: x0 - 6, y: y + CH / 2 + 10, 'text-anchor': 'end', text: regShort(starts[0].r) + (starts.length > 1 ? '…' : '') }));
        if (!narrow && starts.length) {
          var xl = x0 + gw + 12;
          s.appendChild(W.svg('text', { class: cls, x: xl + 8, y: y + CH / 2 - 2, text: label }));
          var gloss = hitRow ? W.t('sc_limit_g') : starts.length === 1 && !starts[0].q ? regGloss(starts[0].r) : '';
          if (gloss) s.appendChild(W.svg('text', { class: 'addr sc-rgloss' + (hitRow ? ' sc-rg-hit' : ''), x: xl + 8, y: y + CH / 2 + 13, text: gloss }));
          s.appendChild(W.svg('path', { class: 'sc-rbar sc-rb-' + starts[0].r.key, d: 'M' + xl + ' ' + (y + 2) + 'V' + (y + CH - 2) }));
        }
      }
      /* Capstone: the capability of the pointer this statement used (or the anchor's), as one outline around the bytes
         it covers; a stepped outline when its bounds do not fall on a row's edge */
      if (k === 'cap') {
        var pn = (sn.ptrs && sn.ptrs[0]) || SP.anchor, pv = sn.vars[pn];
        if (pv && pv.t === 'ptr' && pv.cap && pv.cap.tag) {
          var c0 = Math.max(pv.cap.base - base, LO), c1 = Math.min(pv.cap.end - base, HI);
          if (c1 > c0) {
            var rev = pv.cap.life !== null && sn.objs[pv.cap.life] && sn.objs[pv.cap.life].state === 'freed';
            s.appendChild(W.svg('path', { class: 'sc-capbox' + (rev ? ' revoked' : ''), d: outline(c0, c1, LO, x0, TOP, CW, CH, GAP, narrow ? 4 : 6) }));
            var lbl = W.t(rev ? 'sc_cap_lbl_rev' : 'sc_cap_lbl', { p: NAME(pn), lo: fmtOff(pv.cap.base - base, an), hi: fmtOff(pv.cap.end - base, an) });
            var tw = lbl.length * (narrow ? 6.8 : 7.2) + 12, ya = yOf(c0) - (narrow ? 4 : 6);
            var tx = Math.min(x0 + gw - tw + (narrow ? 4 : 6), Math.max(x0, xOf(c0)));
            s.appendChild(W.svg('rect', { class: 'sc-captab' + (rev ? ' revoked' : ''), x: tx, y: ya - (narrow ? 8 : 10), width: tw, height: narrow ? 16 : 20, rx: 4 }));
            s.appendChild(W.svg('text', { class: 'cap-lbl sc-captxt' + (rev ? ' revoked' : ''), x: tx + tw / 2, y: ya + 4, 'text-anchor': 'middle', text: lbl }));
          }
        }
      }
      /* the stamp: where this machine stopped */
      if (A.stopped && A.sn.status && !unknown && A.sn.status.kind !== 'libc') {
        var st = A.sn.status, so = badOff !== null ? badOff : (sn.vars[A.stmt.ptr] ? sn.vars[A.stmt.ptr].a - base : 0);
        so = Math.max(LO, Math.min(HI - 1, so));
        var sx = xOf(so) + CW + GAP + (narrow ? 4 : 10), sy = yOf(so);
        if (xOf(so) - x0 > gw / 2) sx = x0 + 4;
        var sw = Math.min(x0 + gw - sx, narrow ? 150 : 230), sh = CH;
        var word = (st.kind === 'cause' ? W.t('refused') : W.t('sc_reported')).toUpperCase();
        var sub = st.kind === 'cause' ? W.t('sc_stamp_cause', { c: st.code }) : st.code;
        var gs = W.svg('g', { class: 'svg-stamp sc-stamp sc-st-' + k + (W.reduced || !state.playing ? '' : ' anim'),
          transform: 'translate(' + sx + ' ' + sy + ') rotate(-3 ' + sw / 2 + ' ' + sh / 2 + ')' });
        gs.appendChild(W.svg('rect', { width: sw, height: sh, rx: 6, class: 'st-box' }));
        gs.appendChild(W.svg('text', { x: sw / 2, y: sh * 0.42, class: 'st-word', text: word }));
        gs.appendChild(W.svg('text', { x: sw / 2, y: sh * 0.78, class: 'st-word sc-st-sub', text: sub }));
        s.appendChild(gs);
      }
      var fo = cur !== null ? cur : 0;
      s.setAttribute('data-focus', ((xOf(fo) + CW / 2) / Wd).toFixed(4));
      return s;
    }
    function fmtOff(d, an) { return d === 0 ? an : an + (d < 0 ? '−' + (-d) : '+' + d); }
    /* the outline of the bytes [c0, c1) in rows of 8 starting at LO: a rectangle, or a stepped polygon */
    function outline(c0, c1, LO, x0, TOP, CW, CH, GAP, pad) {
      var col = function (o) { return ((o - LO) % ROW + ROW) % ROW; }, row = function (o) { return Math.floor((o - LO) / ROW); };
      var X = function (c) { return x0 + c * (CW + GAP) - GAP / 2 + (c === 0 ? -pad : c === ROW ? pad : 0); };
      var Y = function (r, edge) { return TOP + r * (CH + GAP) - GAP / 2 + (edge < 0 ? -pad : edge > 0 ? pad : 0); };
      var a = col(c0), r0 = row(c0), b = col(c1 - 1) + 1, r1 = row(c1 - 1);
      var pts;
      if (r0 === r1) pts = [[X(a), Y(r0, -1)], [X(b), Y(r0, -1)], [X(b), Y(r1 + 1, 1)], [X(a), Y(r1 + 1, 1)]];
      else pts = [[X(a), Y(r0, -1)], [X(ROW), Y(r0, -1)], [X(ROW), Y(r1, b === ROW ? 1 : 0)], [X(b), Y(r1, 0)], [X(b), Y(r1 + 1, 1)],
        [X(0), Y(r1 + 1, 1)], [X(0), Y(r0 + 1, a === 0 ? -1 : 0)], [X(a), Y(r0 + 1, 0)]];
      return 'M' + pts.map(function (p) { return p[0].toFixed(1) + ' ' + p[1].toFixed(1); }).join('L') + 'Z';
    }
    function regLabel(r) {
      if (r.key === 'obj') {
        var nm = NAME(r.o.name) + (r.f ? '->' + r.f.name : '');
        return nm + (r.o.state === 'freed' ? ' ✝' : r.o.state === 'dead' ? ' ↩' : '');
      }
      if (r.key === 'frame') return W.t('sc_r_frame', { f: r.fn });
      return W.t('sc_r_' + r.key);
    }
    function regShort(r) { return r.key === 'obj' ? regLabel(r) : r.key === 'frame' ? W.t('sc_r_frame_s') : r.key === 'ret' ? W.t('sc_r_ret_s') : W.t('sc_r_' + r.key); }
    function regGloss(r) {
      if (r.key === 'obj') return W.t(r.o.state === 'freed' ? 'sc_g_freed' : r.o.state === 'dead' ? 'sc_g_dead' : r.f ? 'sc_g_field'
        : r.o.where === 'stack' ? 'sc_g_local' : 'sc_g_obj', { n: r.f ? r.f.size : r.o.hi - r.o.lo });
      var key = 'sc_g_' + r.key, s = W.t(key, { f: r.fn || '' });
      return s === key ? '' : s;
    }
    function gridAria(A) {
      var regs = [], cur = null, mk = A.mk;
      for (var o = mk.view[0]; o < mk.view[1]; o++) {
        var r = region(A.sn, A.k, mk.base + o), key = regKey(r);
        if (cur && cur.key === key) cur.hi = o + 1; else { cur = { key: key, r: r, lo: o, hi: o + 1 }; regs.push(cur); }
      }
      var layout = regs.map(function (u) { return regLabel(u.r) + ' [' + u.lo + ', ' + u.hi + ')'; }).join(', ');
      var w = A.shown.filter(function (a) { return a.ok && a.write; }).length;
      /* the value only where the scene has one ("n = 17"), and the bytes only where this statement wrote some */
      var val = VALUED ? ', ' + W.t('sc_chip_' + P.slice(0, 2), { v: state.v }) : '';
      return W.t('sc_aria', { m: W.t(MS[A.k]) + val, w: w ? W.t('sc_aria_w', { w: w }) + ' ' : '', layout: layout, s: sentence(A.k, state.frame) });
    }
    /* the pointers of this step, by name: where each points, and on Capstone what its capability covers */
    function drawPtrs(fr) {
      ptrs.innerHTML = '';
      var A = at(state.sel, fr), sn = A.sn, an = NAME(SP.anchor), names = Object.keys(sn.vars).filter(function (n) { return sn.vars[n].t === 'ptr'; });
      if (names.length < 2 && VALUED) return;
      /* the layout is the drawn machine's (x86-64 puts b 32 bytes below a, Capstone 16): say so */
      if (names.length) ptrs.appendChild(W.el('span', { class: 'sc-ptrs-m', text: W.t(MS[A.k]) + ':' }));
      names.forEach(function (n) {
        var v = sn.vars[n], d = v.a - A.mk.base, chip = W.el('span', { class: 'sc-ptr' }, [W.el('code', { text: NAME(n) }), ' → ' + (d === 0 ? an + '+0' : fmtOff(d, an))]);
        if (A.k === 'cap' && v.cap) {
          var t = !v.cap.tag ? W.t('sc_ptr_notag') : (v.cap.life !== null && sn.objs[v.cap.life] && sn.objs[v.cap.life].state === 'freed') ? W.t('sc_ptr_revoked') : '[' + fmtOff(v.cap.base - A.mk.base, an) + ', ' + fmtOff(v.cap.end - A.mk.base, an) + ')';
          chip.appendChild(W.el('span', { class: 'sc-ptr-cap' + (v.cap.tag ? '' : ' notag'), text: ' ' + t }));
        }
        ptrs.appendChild(chip);
      });
    }
    function drawRows(fr) {
      rows.innerHTML = '';
      KINDS.forEach(function (k) {
        var on = visible().indexOf(k) >= 0, sel = state.sel === k;
        if (!on) {
          var acts = W.el('span', { class: 'sc-unlock' }, [W.el('span', { text: W.t(SP.grid ? 'sc_covered' : 'sc_covered_ask') })]);
          if (SP.grid) acts.appendChild(W.el('button', { type: 'button', class: 'btn sc-predict', 'aria-label': W.t('sc_predict_aria', { m: W.t(MS[k]) }),
            on: { click: function () { predictNow(k); } } }, [W.t('sc_predict'), W.el('span', { 'aria-hidden': 'true', text: ' ↓' })]));
          acts.appendChild(W.el('button', { type: 'button', class: 'btn sc-show', on: { click: function () { showAnyway(k); } } }, [W.t('sc_show')]));
          rows.appendChild(W.el('div', { class: 'sc-row covered', role: 'group', 'aria-label': W.t(MS[k]) }, [W.el('span', { class: 'sc-rname', text: W.t(MS[k]) }),
            W.el('span', { class: 'sc-mini sc-mini-q', 'aria-hidden': 'true', text: '?' }), acts]));
          return;
        }
        /* the provenance belongs to the outcome: it shows once this machine's outcome is drawn */
        var v = verdict(k, fr), p = prov(k), A = at(k, fr), out = A.stopped || A.end;
        var b = W.el('button', { type: 'button', class: 'sc-row', 'data-m': k, 'aria-pressed': sel ? 'true' : 'false',
          'aria-label': W.t(MS[k]) + ': ' + v.text + (out ? ' (' + W.t(p.rec ? 'recorded' : 'model') + ')' : '') }, [
          W.el('span', { class: 'sc-rname', text: W.t(MS[k]) }), mini(A),
          W.el('span', { class: 'tag ' + v.cls, text: v.text }), out ? W.prov(p.rec ? 'rec' : 'model') : W.el('span', { class: 'prov', 'aria-hidden': 'true' })]);
        b.addEventListener('click', function () { select(k, true); });
        rows.appendChild(b);
        var note = W.el('p', { class: 'sc-pnote' }, [p.note]);
        if (p.src) note.appendChild(W.el('span', null, [' ', W.el('a', { href: REPO + p.src, text: p.src.split('/').pop() })]));
        if (out) rows.appendChild(note);
        var em = k === 'cap' && out ? emuLine(fr) : null;
        if (em) rows.appendChild(em);
      });
    }
    function mini(A) {
      var mk = A.mk, V = mk.view, CWm = 6, Hm = 14, n = V[1] - V[0], base = mk.base;
      var s = W.svg('svg', { class: 'sc-mini', viewBox: '0 0 ' + (n * CWm) + ' ' + Hm, 'aria-hidden': 'true', preserveAspectRatio: 'none' });
      var w = {};
      A.shown.forEach(function (a) { if (a.ok && a.write) w[a.addr - base] = true; });
      var bad = A.bad ? A.bad.addr - base : null, unk = A.stopped && A.sn.status && A.sn.status.kind === 'unknown';
      for (var off = V[0]; off < V[1]; off++) {
        var r = region(A.sn, A.k, base + off), cls = 'sc-m sc-m-' + r.key;
        if (w[off]) cls += ' w';
        if (bad === off) cls += unk ? ' hit' : ' x';
        s.appendChild(W.svg('rect', { class: cls, x: (off - V[0]) * CWm + 0.5, y: 1, width: CWm - 1, height: Hm - 2, rx: 1 }));
      }
      if (V[0] < 0) s.appendChild(W.svg('line', { class: 'sc-m-zero', x1: -V[0] * CWm, x2: -V[0] * CWm, y1: 0, y2: Hm }));
      return s;
    }
    function drawCover() { cover.innerHTML = ''; }   /* the covered rows say what unlocks them */
    /* the live region: the outcomes, said once per reader action */
    function say() {
      var fr = state.frame, out = [VALUED ? W.t('sc_c_' + P.slice(0, 2)) + ': ' + state.v + '.' : ''];
      if (fr < last()) out.push(narr.querySelector('.stepno').textContent + '.');
      visible().forEach(function (k) {
        out.push(W.t(MS[k]) + ': ' + sentence(k, fr) + (fr >= last() ? ' (' + W.t(prov(k).rec ? 'recorded' : 'model') + ')' : ''));
      });
      live.textContent = out.join(' ').trim();
    }

    if (!gate.parentNode) open();
  });
})();
