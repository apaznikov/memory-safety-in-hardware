/* scene.js: a memory scene. One program's bytes, 8 to a row (glibc's size fields are 8 bytes, ASan's shadow has one
   byte per 8), drawn as offsets from the buffer; the loop fills them one byte at a time, and the reader sets how many
   bytes it writes. Every outcome comes from the capability machine's model (js/machine.js, checked by the build
   against the records): the preset for the program is run with its byte count replaced by n, and the frames are the
   loop's accesses in order. The scene adds no rule of its own; it draws the model's layout and the model's verdict.
   Provenance: an outcome is RECORDED only when n is the byte count the recorded run printed (its EDU_READY line);
   every other n is MODEL, with the record its rule rests on named beside it.
   Prototype: program 01, in Chapter 1. The page writes "widget scene 01-heap-overflow q01-x86": the scene stays folded
   until that quiz is answered, and ASan and Capstone stay covered until the reader has predicted them for this program
   in the chapter's grid (or asks to see them), because the grid asks exactly that. */
(function () {
  'use strict';
  var W = window.W, M = window.Machine;
  var LO = -8, HI = 40, ROW = 8, NMAX = 40;   /* the bytes drawn: buf-8 .. buf+39; n runs 1..40 */
  var REPO = 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/';
  var TICKS = [8, 16, 24, 25, 40];
  var MS = { x86: 'm_x86', asan: 'm_asan', cap: 'm_cap' };
  var MCOL = { x86: 0, asan: 1, cap: 2 };   /* the prediction grid's columns */

  function segAt(sn, a) {
    for (var i = sn.segs.length - 1; i >= 0; i--) { var s = sn.segs[i]; if (s.lo <= a && a < s.hi) return s; }
    return null;
  }
  /* what the model's layout has at address a, as a region key */
  function region(sn, k, a) {
    var s = segAt(sn, a);
    if (s) {
      if (s.kind === 'obj') return 'buf';
      if (s.kind === 'spare') return 'spare';
      if (s.kind === 'rz') return 'rz';
      if (s.kind === 'hdr') return k === 'x86' ? 'size' : k === 'cap' ? 'alloc' : 'rz';
      return 'other';
    }
    if (a >= sn.heap_top && a < sn.heap_top + M.consts.TAIL) {
      if (k === 'asan') return 'rz';                         /* the model: ASan poisons the heap past the last block */
      if (k === 'x86') return a < sn.heap_top + 8 ? 'next' : 'nextb';   /* glibc: the next block starts with its size field */
      return 'free';
    }
    return 'outside';
  }

  /* the model, run for one n: per machine, the base address, the layout, the loop's accesses and the verdict */
  function compute(preset, recN, n) {
    var re = new RegExp('i < ' + recN + '\\b');
    if (!re.test(preset.code)) throw new Error('scene: the preset has no "i < ' + recN + '"');
    var res = M.run(preset.code.replace(re, 'i < ' + n), true);
    if (res.error) throw new Error('scene: model error ' + JSON.stringify(res.error));
    var mal = res.stmts[0], fillAt = -1;
    res.stmts.forEach(function (s, i) { if (s.op === 'fill' && fillAt < 0) fillAt = i; });
    if (mal.op !== 'malloc' || fillAt < 0) throw new Error('scene: the preset is not malloc + loop');
    var out = { n: n, val: res.stmts[fillAt].val, m: {} };
    M.MACHINES.forEach(function (k) {
      var last = res.steps[res.steps.length - 1].machines[k], fill = res.steps[fillAt].machines[k];
      var base = res.steps[0].machines[k].vars[mal.dst].a;
      var acc = fill.access.map(function (x) { return { off: x.addr - base, ok: x.ok, reg: region(last, k, x.addr) }; });
      var regs = [];
      for (var o = LO; o < HI; o++) regs.push(region(last, k, base + o));
      var r = res.result[k], stopAt = acc.length && !acc[acc.length - 1].ok ? acc.length - 1 : -1;
      var mem = {};
      acc.forEach(function (x) { if (x.ok) mem[x.off] = fill.mem[base + x.off]; });   /* the loop's bytes (a later free may reuse them) */
      var cap = null;
      if (k === 'cap') { var pv = res.steps[0].machines[k].vars[mal.dst]; cap = { lo: pv.cap.base - base, hi: pv.cap.end - base }; }
      out.m[k] = { base: base, acc: acc, regs: regs, stopAt: stopAt, status: r.status, verdict: r.verdict, effects: r.effects, mem: mem,
        cap: cap, size: mal.size };
    });
    return out;
  }

  W.register('scene', function (root, arg) {
    var E = W.EDU, parts = (arg || '').split(/\s+/), P = parts[0], quizId = parts[1] || null;
    var preset = ((E.machine || {}).presets || []).filter(function (p) { return p.program === P; })[0];
    if (!preset) throw new Error('scene: no preset for ' + P);
    var x86r = E.x86[P], asr = E.asan[P], qr = E.qemu.programs[P], br = E.board && E.board.programs ? E.board.programs[P] : null;
    /* the n the recorded runs used, from their EDU_READY lines: all of them must say the same */
    var readies = [x86r.edu[0], asr.edu[0], qr.ready].concat(br ? [br.ready] : []);
    var ns = readies.map(function (l) { var m = /writing (\d+) bytes/.exec(l || ''); return m ? +m[1] : null; });
    var recN = ns[0];
    if (recN === null || ns.some(function (v) { return v !== recN; })) throw new Error('scene: the records disagree on n');
    /* what the records say at recN, as offsets from the buffer */
    var located = asr.head.map(function (l) { return /located (\d+) bytes after (\d+)-byte region/.exec(l); }).filter(Boolean)[0];
    var REC = {
      x86: { survived: !!x86r.survived, status: x86r.status, src: x86r.src },
      asan: { report: asr.asan, off: located ? +located[2] + +located[1] : null, src: asr.src || E.run + '/asan-x86/' + P + '.txt' },
      cap: { cause: qr.faults[0].cause, off: parseInt(qr.diag[0].addr, 16) - parseInt(qr.diag[0].bounds[0], 16),
        len: parseInt(qr.diag[0].bounds[1], 16) - parseInt(qr.diag[0].bounds[0], 16), board: !!(br && br.faults.length && br.faults[0].cause === qr.faults[0].cause),
        src: qr.src }
    };
    var srcLines = E.sources_html[P];
    function findLine(re) {
      var plain = E.sources[P].split('\n'), hit = -1;
      plain.forEach(function (l, i) { if (re.test(l) && hit < 0) hit = i; });
      if (hit < 0) throw new Error('scene: no line ' + re);
      return hit + 1;
    }
    var LN = { malloc: findLine(/= malloc\(/), loop: findLine(/^\s*for \(/), store: findLine(/\[i\] = 'A'/), free: findLine(/^\s*free\(/) };

    var f = W.shell(root, W.t('sc_title'), W.t('sc_foot'));
    root.classList.add('scene-closed');
    var quiz = quizId ? document.querySelector('.quiz[data-quiz="' + quizId + '"]') : null;
    var reveal = quiz && quiz.querySelector('.reveal');
    var body = W.el('div', { class: 'sc' });
    var built = false;
    function open(ev) {
      if (built) return;
      built = true;
      if (gate.parentNode) gate.parentNode.removeChild(gate);
      root.classList.remove('scene-closed');
      f.body.appendChild(body);
      build();
      if (ev && ev.type === 'click') nRange.focus();
    }
    var gate = W.el('div', { class: 'sc-gate' }, [W.el('p', { text: W.t('sc_gate') }),
      W.el('button', { class: 'btn', type: 'button', text: W.t('sc_gate_btn'), on: { click: open } })]);
    if (reveal && reveal.hidden) {
      f.body.appendChild(gate);
      new MutationObserver(function () { if (!reveal.hidden) open(); }).observe(reveal, { attributes: true, attributeFilter: ['hidden'] });
    }

    /* ---- the pieces ---- */
    var state = { n: recN, frame: 0, sel: 'x86', shown: false, playing: null, data: null };
    var nId = W.nextId('sc-n');
    var nRange = W.el('input', { id: nId, type: 'range', min: 1, max: NMAX, value: recN });
    var nOut = W.el('output', { class: 'sc-nval', for: nId });
    var code = W.el('pre', { class: 'src excerpt sc-code', 'aria-label': W.t('sc_code_aria') });
    var playBtn = W.el('button', { class: 'btn primary sc-play', type: 'button' });
    var backBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step') }, ['← ', W.el('span', { class: 'sc-word', text: W.t('back') })]);
    var stepBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('next_step') }, [W.el('span', { class: 'sc-word', text: W.t('step') }), ' →']);
    var endBtn = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('mc_to_end') }, [W.el('span', { class: 'sc-word', text: W.t('mc_to_end') }), ' ⇥']);
    var narr = W.el('div', { class: 'narr sc-narr' });
    var figure = W.el('div', { class: 'mem sc-fig', 'data-label': W.t('sc_title') });
    var rows = W.el('div', { class: 'sc-rows', role: 'group', 'aria-label': W.t('sc_machines') });
    var cover = W.el('div', { class: 'sc-cover' });
    var live = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });
    var ticks = W.el('div', { class: 'sc-ticks' });

    function build() {
      var nLess = W.el('button', { class: 'btn sc-pm', type: 'button', 'aria-label': W.t('sc_n_less'), text: '−' });
      var nMore = W.el('button', { class: 'btn sc-pm', type: 'button', 'aria-label': W.t('sc_n_more'), text: '+' });
      nLess.addEventListener('click', function () { setN(state.n - 1, true); });
      nMore.addEventListener('click', function () { setN(state.n + 1, true); });
      nRange.addEventListener('input', function () { setN(+nRange.value, false); });
      nRange.addEventListener('change', function () { say(); });
      TICKS.concat([recN]).sort(function (a, b) { return a - b; }).filter(function (v, i, a) { return a.indexOf(v) === i; }).forEach(function (v) {
        var rec = v === recN;
        var b = W.el('button', { type: 'button', class: 'sc-tick' + (rec ? ' rec' : ''), 'data-n': v, 'aria-label': rec ? W.t('sc_tick_rec', { n: v }) : 'n = ' + v },
          [rec ? W.el('span', { class: 'dot', 'aria-hidden': 'true' }) : null, String(v)]);
        b.addEventListener('click', function () { setN(v, true); });
        ticks.appendChild(b);
      });
      var left = W.el('div', { class: 'sc-left' }, [
        code,
        W.el('div', { class: 'sc-n' }, [
          W.el('label', { for: nId, class: 'sc-nlbl' }, [W.el('span', { class: 'mono', text: 'n' }), ' ', W.t('sc_n_label')]), nOut]),
        W.el('div', { class: 'sc-slider' }, [nLess, nRange, nMore]),
        ticks,
        W.el('div', { class: 'controls sc-transport' }, [playBtn, backBtn, stepBtn, endBtn]),
        narr]);
      var right = W.el('div', { class: 'sc-right' }, [figure, rows, cover]);
      body.appendChild(W.el('div', { class: 'sc-grid' }, [left, right]));
      body.appendChild(live);
      playBtn.addEventListener('click', function () { if (state.playing) stop(); else play(true); });
      var off = function (b) { return b.getAttribute('aria-disabled') === 'true'; };
      backBtn.addEventListener('click', function () { if (off(backBtn)) return; stop(); go(state.frame - 1); say(); });
      stepBtn.addEventListener('click', function () { if (off(stepBtn)) return; stop(); go(state.frame + 1); say(); });
      endBtn.addEventListener('click', function () { if (off(endBtn)) return; stop(); go(last()); say(); });
      document.addEventListener('edu-predictions', function () { if (!state.shown && predicted()) { state.shown = true; draw(); } });
      window.addEventListener('beforeprint', function () { stop(); go(last()); });
      var rt = null;
      window.addEventListener('resize', function () { clearTimeout(rt); rt = setTimeout(draw, 120); });
      state.shown = predicted();
      state.data = compute(preset, recN, state.n);
      nRange.value = state.n;
      /* the first look: the recorded run, played once (a reader who prefers less motion gets its end state) */
      if (W.reduced) go(last());
      else {
        go(0);
        if ('IntersectionObserver' in window) {
          var io = new IntersectionObserver(function (es) {
            if (es.some(function (x) { return x.isIntersecting; })) { io.disconnect(); if (state.frame === 0 && !state.playing) play(false); }
          }, { threshold: 0.4 });
          io.observe(figure);
        } else go(last());
      }
    }

    /* ---- state ---- */
    function predicted() {
      var p = W.store.get('predictions', {}) || {};
      return p[P + ':' + MCOL.asan] !== undefined && p[P + ':' + MCOL.cap] !== undefined;
    }
    function visible() { return state.shown ? ['x86', 'asan', 'cap'] : ['x86']; }
    function loopLen() {
      var d = state.data;
      return Math.max.apply(null, visible().map(function (k) { return d.m[k].acc.length; }));
    }
    function last() { return loopLen() + 1; }
    function setN(v, announce) {
      v = Math.max(1, Math.min(NMAX, v));
      stop();
      state.n = v; nRange.value = v;
      state.data = compute(preset, recN, v);
      go(last());
      if (announce) say();
    }
    function go(fr) { state.frame = Math.max(0, Math.min(last(), fr)); draw(); }
    function play(user) {
      if (state.frame >= last()) state.frame = 0;
      state.user = user;
      var tick = function () {
        if (state.frame >= last()) { stop(); if (state.user) say(); return; }
        go(state.frame + 1);
        state.playing = setTimeout(tick, state.frame === 0 || state.frame >= loopLen() ? 700 : 170);
      };
      state.playing = setTimeout(tick, 380);
      draw();
    }
    function stop() { if (state.playing) { clearTimeout(state.playing); state.playing = null; draw(); } }
    function select(k, focus) {
      state.sel = k; draw();
      if (focus) { var b = rows.querySelector('[data-m="' + k + '"]'); if (b) b.focus(); }
    }

    /* ---- what one machine shows at one frame ---- */
    function at(k, fr) {
      var m = state.data.m[k], L = loopLen(), done = Math.min(Math.max(fr, 0) - 0, m.acc.length);
      if (fr > L) done = m.acc.length;
      var cur = fr >= 1 && fr <= L && fr - 1 < m.acc.length ? fr - 1 : -1;
      var stopped = m.stopAt >= 0 && fr >= m.stopAt + 1;
      return { m: m, done: done, cur: cur, stopped: stopped, end: fr > L };
    }
    function stopWords(k, m) {
      var s = m.status, off = m.acc[m.stopAt].off;
      if (s.kind === 'cause') return { cls: 'caught', text: W.t('sc_v_cap', { c: s.code, off: off }) };
      if (s.kind === 'asan') return { cls: 'caught', text: W.t('sc_v_asan', { r: s.code, off: off }) };
      return { cls: 'limit', text: W.t('sc_v_unknown', { off: off }) };
    }
    function verdict(k, fr) {
      var a = at(k, fr), m = a.m;
      if (a.stopped) return stopWords(k, m);
      if (!a.end) return { cls: 'plain', text: fr === 0 ? W.t('sc_v_ready') : W.t('sc_v_running', { i: a.cur >= 0 ? m.acc[a.cur].off : a.done - 1 }) };
      if (m.verdict === 'missed') {
        var past = m.acc.filter(function (x) { return x.ok && x.reg !== 'buf'; }).length;
        return { cls: 'missed', text: W.t('sc_v_missed', { k: past }) };
      }
      return { cls: 'done', text: W.t('sc_v_clean') };
    }
    /* provenance: RECORDED only at the recorded n; otherwise MODEL, with the record the rule rests on */
    function prov(k) {
      var n = state.n, m = state.data.m[k];
      if (n === recN) {
        if (k === 'x86') return { rec: true, note: W.t('sc_p_rec_x86', { s: REC.x86.status }), src: REC.x86.src };
        if (k === 'asan') return { rec: true, note: W.t('sc_p_rec_asan', { r: REC.asan.report, off: REC.asan.off }), src: REC.asan.src };
        return { rec: true, note: W.t(REC.cap.board ? 'sc_p_rec_cap_board' : 'sc_p_rec_cap', { c: REC.cap.cause, off: REC.cap.off, len: REC.cap.len }), src: REC.cap.src };
      }
      if (k === 'x86' && m.status && m.status.kind === 'unknown') return { rec: false, note: W.t('sc_p_x86_next'), src: E.run + '/x86-variants/out/machine.top-size.clang.txt' };
      if (k === 'x86' && m.acc.some(function (x) { return x.reg === 'spare'; })) return { rec: false, note: W.t('sc_p_x86_spare'), src: E.run + '/x86-variants/out/usable-size.clang.txt' };
      var fx = { x86: E.x86[P + '-fixed'], asan: E.asan[P + '-fixed'], cap: E.qemu.programs[P + '-fixed'] }[k];
      if (m.verdict === 'clean' && n === m.size && fx) return { rec: false, note: W.t('sc_p_fixed'), src: fx.src };
      return { rec: false, note: W.t('sc_p_rule_' + k) };
    }

    /* ---- drawing ---- */
    function draw() {
      if (!state.data) return;
      var fr = state.frame, L = loopLen();
      if (visible().indexOf(state.sel) < 0) state.sel = 'x86';
      nOut.textContent = String(state.n);
      nRange.setAttribute('aria-valuetext', 'n = ' + state.n + (state.n === recN ? ', ' + W.t('sc_tick_rec', { n: recN }) : ''));
      Array.prototype.forEach.call(ticks.children, function (b) { b.setAttribute('aria-pressed', +b.getAttribute('data-n') === state.n ? 'true' : 'false'); });
      playBtn.textContent = state.playing ? '❚❚ ' + W.t('pause') : '▶ ' + W.t('play');
      playBtn.setAttribute('aria-label', state.playing ? W.t('pause') : W.t('sc_play_aria', { n: state.n }));
      /* at either end a button stays focusable (aria-disabled): disabling it would drop keyboard focus to the page */
      backBtn.setAttribute('aria-disabled', fr <= 0 ? 'true' : 'false');
      stepBtn.setAttribute('aria-disabled', fr >= last() ? 'true' : 'false'); endBtn.setAttribute('aria-disabled', fr >= last() ? 'true' : 'false');
      drawCode(fr, L);
      drawNarr(fr, L);
      figure.innerHTML = '';
      figure.appendChild(grid(state.sel, fr));
      W.fitBox(figure);
      drawRows(fr);
      drawCover();
    }
    function drawCode(fr, L) {
      /* the line the drawn machine is at: a machine that stopped stays on the store, marked as the stop */
      var a = at(state.sel, fr), bad = a.stopped && a.m.status.kind !== 'unknown';
      var lit = fr === 0 ? LN.malloc : fr <= L || a.stopped ? LN.store : LN.free;
      code.innerHTML = '';
      var c = W.el('code');
      var prev = null;
      [LN.malloc, LN.loop, LN.store, LN.free].forEach(function (n) {
        if (prev !== null && n > prev + 1) c.appendChild(W.el('span', { class: 'ln gap', text: '  ⋮' }));
        prev = n;
        var html = srcLines[n - 1].replace(/\s*<span class="tok-c">[^<]*<\/span>\s*$/, '').replace(/^ {2}/, '');
        var on = n === lit || (n === LN.loop && lit === LN.store);
        var ln = W.el('span', { class: 'ln num' + (on ? (bad && n === LN.store ? ' hl-bad' : ' hl') : ''), 'data-n': n, html: html });
        if (n === LN.loop) ln.appendChild(W.el('span', { class: 'sc-chip', text: 'n = ' + state.n }));
        if (n === LN.store && fr >= 1 && fr <= L) ln.appendChild(W.el('span', { class: 'sc-chip hot', text: 'i = ' + (fr - 1) }));
        c.appendChild(ln);
      });
      code.appendChild(c);
    }
    function sentence(k, fr, L) {
      var a = at(k, fr), m = a.m;
      if (fr === 0) return W.t('sc_alloc_' + k, { n: m.size, u: m.regs.filter(function (r, i) { return LO + i >= 0 && (r === 'buf' || r === 'spare'); }).length });
      if (fr > L && m.stopAt < 0) return W.t(m.verdict === 'missed' ? 'sc_end_missed' : 'sc_end_clean');
      if (fr > L && m.status.kind === 'unknown') return W.t('sc_end_unknown', { off: m.acc[m.stopAt].off });
      if (fr <= L && a.cur < 0) return W.t('sc_frozen');
      var x = m.acc[fr > L ? m.stopAt : a.cur];   /* at the end, a stopped machine says where it stopped */
      if (!x.ok) {
        if (m.status.kind === 'cause') return W.t('sc_b_cap', { i: x.off, hi: m.cap.hi, c: m.status.code });
        if (m.status.kind === 'asan') return W.t('sc_b_asan', { i: x.off, r: m.status.code });
        return W.t('sc_b_next', { i: x.off });
      }
      return W.t(x.reg === 'buf' ? 'sc_b_in' : x.reg === 'spare' ? 'sc_b_spare' : 'sc_b_other', { i: x.off });
    }
    function drawNarr(fr, L) {
      narr.innerHTML = '';
      var head = fr === 0 ? 'malloc(' + state.data.m.x86.size + ')' : fr <= L ? W.t('sc_h_byte', { i: fr - 1, n: state.n }) : W.t('sc_h_end');
      narr.appendChild(W.el('span', { class: 'stepno', text: head }));
      var said = visible().map(function (k) { return sentence(k, fr, L); });
      /* the same sentence on every machine (a byte inside buf) is said once */
      if (said.length > 1 && said.every(function (x) { return x === said[0]; })) narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t('sc_all') + ': ' }), said[0]]));
      else visible().forEach(function (k, j) { narr.appendChild(W.el('p', { class: 'sc-say' }, [W.el('b', { text: W.t(MS[k]) + ': ' }), said[j]])); });
      if (!state.shown) narr.appendChild(W.el('p', { class: 'sc-say muted', text: W.t('sc_narr_cover') }));
    }

    /* the big drawing: one machine, rows of 8 bytes, as an engineering sheet */
    function grid(k, fr) {
      var a = at(k, fr), m = a.m, avail = figure.clientWidth || 600;
      var narrow = avail < 520;
      /* on a phone the region names move into the left margin, under each row's offset, so the cells keep the width */
      var G = narrow ? 76 : 66, RL = narrow ? 0 : 168, TOP = narrow ? 50 : 70, PADX = narrow ? 4 : 18, GAP = narrow ? 3 : 4;
      var CW = narrow ? Math.max(22, Math.min(34, Math.floor((avail - 2 * PADX - G) / 8) - GAP)) : 42, CH = CW;
      var nrows = (HI - LO) / ROW, gw = ROW * (CW + GAP) - GAP;
      var Wd = PADX * 2 + G + gw + (narrow ? 2 : 14) + RL, H = TOP + nrows * (CH + GAP) - GAP + (narrow ? 18 : 26);
      var x0 = PADX + G, xOf = function (off) { return x0 + (((off - LO) % ROW) + ROW) % ROW * (CW + GAP); };
      var yOf = function (off) { return TOP + Math.floor((off - LO) / ROW) * (CH + GAP); };
      var s = W.svg('svg', { class: 'mem-svg sheet-svg sc-svg sc-k-' + k + (narrow ? ' narrow' : ''), viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
        'aria-label': gridAria(k, fr) });
      var hid = W.nextId('sch');
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 6, height: 6, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
        [W.svg('rect', { width: 2.2, height: 6, fill: 'var(--hatch)' })])]));
      if (!narrow) {
        s.appendChild(W.svg('rect', { class: 'sheet-frame', x: 4, y: 4, width: Wd - 8, height: H - 8, rx: 6 }));
        [[14, 14], [Wd - 14, 14], [14, H - 14], [Wd - 14, H - 14]].forEach(function (c) {
          s.appendChild(W.svg('path', { class: 'sheet-mark', d: 'M' + (c[0] - 5) + ' ' + c[1] + 'h10M' + c[0] + ' ' + (c[1] - 5) + 'v10' }));
        });
      }
      /* the column ruler: the byte within the row */
      for (var c = 0; c < ROW; c++) s.appendChild(W.svg('text', { class: 'addr sc-col', x: x0 + c * (CW + GAP) + CW / 2, y: TOP - (narrow ? 8 : 10), 'text-anchor': 'middle', text: '+' + c }));
      s.appendChild(W.svg('text', { class: 'sc-mname', x: narrow ? PADX + 2 : PADX + 8, y: narrow ? 14 : 30, text: W.t(MS[k]) }));
      var written = {};
      for (var j = 0; j < a.done; j++) if (m.acc[j].ok) written[m.acc[j].off] = true;
      var refused = a.stopped ? m.acc[m.stopAt] : null, stVal = state.data.val;
      var hitRow = refused && m.status.kind === 'unknown' ? Math.floor((refused.off - LO) / ROW) : -1;
      /* rows: an offset on the left, the region's name on the right (on a phone, under the offset) */
      for (var r = 0; r < nrows; r++) {
        var off0 = LO + r * ROW, y = TOP + r * (CH + GAP), first = r === 0 || m.regs[r * ROW] !== m.regs[(r - 1) * ROW];
        var two = narrow && first;
        s.appendChild(W.svg('text', { class: 'addr sc-off', x: x0 - (narrow ? 6 : 14), y: y + CH / 2 + (two ? -2 : 4), 'text-anchor': 'end',
          text: off0 < 0 ? 'buf−' + (-off0) : off0 === 0 ? (narrow ? '+0' : 'buf') : '+' + off0 }));
        if (two) s.appendChild(W.svg('text', { class: 'lbl sc-rname sc-rn-' + m.regs[r * ROW] + (r === hitRow ? ' sc-rn-hit' : ''), x: x0 - 6, y: y + CH / 2 + 10, 'text-anchor': 'end',
          text: W.t('sc_r_' + m.regs[r * ROW]) }));
      }
      for (var off = LO; off < HI; off++) {
        var reg = m.regs[off - LO], x = xOf(off), yy = yOf(off), cls = 'cell sc-c-' + reg;
        var isW = written[off], isCur = a.cur >= 0 && m.acc[a.cur].off === off;
        var ghost = a.stopped && m.status.kind === 'unknown' && off > m.acc[m.stopAt].off && off < state.n;
        if (isW) cls += ' written';
        if (refused && refused.off === off) cls += m.status.kind === 'unknown' ? ' sc-hit' : ' sc-refused';
        if (ghost) cls += ' sc-ghost';
        s.appendChild(W.svg('rect', { class: cls, x: x, y: yy, width: CW, height: CH, rx: narrow ? 3 : 5 }));
        if (reg === 'size' || reg === 'next' || reg === 'alloc') s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: x, y: yy, width: CW, height: CH, rx: narrow ? 3 : 5, opacity: 0.55, 'pointer-events': 'none' }));
        if (isW) s.appendChild(W.svg('text', { class: 'cell-txt' + (isCur && state.playing ? ' sc-pop' : ''), x: x + CW / 2, y: yy + CH / 2, text: String.fromCharCode(m.mem[off]) }));
        if (refused && refused.off === off) {
          /* x86-64 checks no store: the byte lands (the model's stop text says where); the model only stops following */
          if (m.status.kind === 'unknown') s.appendChild(W.svg('text', { class: 'cell-txt sc-hit-txt', x: x + CW / 2, y: yy + CH / 2, text: String.fromCharCode(stVal) }));
          else s.appendChild(W.svg('path', { class: 'sc-x', d: 'M' + (x + CW * .25) + ' ' + (yy + CH * .25) + 'L' + (x + CW * .75) + ' ' + (yy + CH * .75) + 'M' + (x + CW * .75) + ' ' + (yy + CH * .25) + 'L' + (x + CW * .25) + ' ' + (yy + CH * .75) }));
        }
        if (ghost) s.appendChild(W.svg('text', { class: 'cell-txt sc-ghost-txt', x: x + CW / 2, y: yy + CH / 2, text: '?' }));
        if (isCur && !(refused && refused.off === off)) s.appendChild(W.svg('rect', { class: 'sc-cur', x: x - 2, y: yy - 2, width: CW + 4, height: CH + 4, rx: narrow ? 4 : 7 }));
      }
      /* the bytes the loop would write but never reached on this machine: a dotted outline */
      if (a.end || a.stopped) {
        for (var o2 = 0; o2 < state.n && o2 < HI; o2++) {
          if (written[o2] || (refused && o2 <= refused.off) || (a.stopped && m.status.kind === 'unknown' && o2 > refused.off)) continue;
          s.appendChild(W.svg('rect', { class: 'sc-unreached', x: xOf(o2) + 2, y: yOf(o2) + 2, width: CW - 4, height: CH - 4, rx: 3 }));
        }
      }
      /* region names, with a bar along the rows they cover */
      var runs = [], cur = null;
      for (var rr = 0; rr < nrows; rr++) {
        var key = m.regs[rr * ROW];
        if (cur && cur.key === key) cur.n++; else { cur = { key: key, r: rr, n: 1 }; runs.push(cur); }
      }
      var xl = x0 + gw + 12;
      if (!narrow) runs.forEach(function (u) {
        var y1 = TOP + u.r * (CH + GAP), y2 = y1 + u.n * (CH + GAP) - GAP;
        s.appendChild(W.svg('path', { class: 'sc-rbar sc-rb-' + u.key, d: 'M' + xl + ' ' + (y1 + 2) + 'V' + (y2 - 2) }));
        var ty = (y1 + y2) / 2 + (narrow ? 4 : -2), hit = hitRow >= u.r && hitRow < u.r + u.n;
        s.appendChild(W.svg('text', { class: 'lbl sc-rname sc-rn-' + u.key + (hit ? ' sc-rn-hit' : ''), x: xl + 8, y: ty, text: W.t('sc_r_' + u.key) }));
        var gloss = hit ? W.t('sc_limit_g') : W.t('sc_g_' + u.key, { n: m.size });
        if (gloss !== 'sc_g_' + u.key) s.appendChild(W.svg('text', { class: 'addr sc-rgloss' + (hit ? ' sc-rg-hit' : ''), x: xl + 8, y: ty + 15, text: gloss }));
      });
      /* Capstone: the capability, one outline around the bytes it covers */
      if (k === 'cap' && m.cap) {
        var c0 = m.cap.lo, c1 = m.cap.hi, ya = yOf(c0) - (narrow ? 4 : 6), yb = yOf(c1 - 1) + CH + (narrow ? 4 : 6);
        if ((c0 - LO) % ROW === 0 && (c1 - LO) % ROW === 0) {
          s.appendChild(W.svg('rect', { class: 'sc-capbox', x: x0 - (narrow ? 4 : 6), y: ya, width: gw + (narrow ? 8 : 12), height: yb - ya, rx: narrow ? 6 : 9 }));
          var lbl = W.t('sc_cap_lbl', { lo: c0, hi: c1 });
          var tw = lbl.length * (narrow ? 6.2 : 7.2) + 12;
          s.appendChild(W.svg('rect', { class: 'sc-captab', x: x0 + gw - tw + (narrow ? 4 : 6), y: ya - (narrow ? 8 : 10), width: tw, height: narrow ? 16 : 20, rx: 4 }));
          s.appendChild(W.svg('text', { class: 'cap-lbl sc-captxt', x: x0 + gw - tw / 2 + (narrow ? 4 : 6), y: ya + (narrow ? 4 : 4), 'text-anchor': 'middle', text: lbl }));
        }
      }
      /* the stamp: where this machine stopped */
      if (refused && m.status.kind !== 'unknown') {
        var sy = yOf(refused.off), sx = xOf(refused.off) + CW + GAP + (narrow ? 4 : 10), sw = Math.min(x0 + gw - sx, narrow ? 150 : 230), sh = CH;
        var word = (m.status.kind === 'cause' ? W.t('refused') : W.t('sc_reported')).toUpperCase();
        var sub = m.status.kind === 'cause' ? W.t('sc_stamp_cause', { c: m.status.code }) : m.status.code;
        var g = W.svg('g', { class: 'svg-stamp sc-stamp sc-st-' + k + (W.reduced || !state.playing ? '' : ' anim'),
          transform: 'translate(' + sx + ' ' + sy + ') rotate(-3 ' + sw / 2 + ' ' + sh / 2 + ')' });
        g.appendChild(W.svg('rect', { width: sw, height: sh, rx: 6, class: 'st-box' }));
        g.appendChild(W.svg('text', { x: sw / 2, y: sh * 0.42, class: 'st-word', text: word }));
        g.appendChild(W.svg('text', { x: sw / 2, y: sh * 0.78, class: 'st-word sc-st-sub', text: sub }));
        s.appendChild(g);
      }
      var focusOff = a.cur >= 0 ? m.acc[a.cur].off : 0;
      s.setAttribute('data-focus', ((xOf(focusOff) + CW / 2) / Wd).toFixed(4));
      return s;
    }
    function gridAria(k, fr) {
      var a = at(k, fr), m = a.m, w = 0;
      for (var j = 0; j < a.done; j++) if (m.acc[j].ok) w++;
      var regs = [], cur = null;
      m.regs.forEach(function (r, i) { var o = LO + i; if (cur && cur.k === r) cur.hi = o + 1; else { cur = { k: r, lo: o, hi: o + 1 }; regs.push(cur); } });
      var layout = regs.map(function (u) { return W.t('sc_r_' + u.k) + ' [' + u.lo + ', ' + u.hi + ')'; }).join(', ');
      return W.t('sc_aria', { m: W.t(MS[k]), n: state.n, w: w, layout: layout, v: verdict(k, fr).text });
    }

    /* one compact line per machine: a strip of the same 48 bytes, the verdict, the provenance. Each line is also the
       button that chooses which machine the drawing shows. */
    function drawRows(fr) {
      rows.innerHTML = '';
      ['x86', 'asan', 'cap'].forEach(function (k) {
        var on = visible().indexOf(k) >= 0, sel = state.sel === k;
        if (!on) {
          rows.appendChild(W.el('div', { class: 'sc-row covered' }, [W.el('span', { class: 'sc-rname', text: W.t(MS[k]) }),
            W.el('span', { class: 'sc-mini sc-mini-q', 'aria-hidden': 'true', text: '?' }), W.el('span', { class: 'tag plain', text: W.t('sc_covered') })]));
          return;
        }
        /* the provenance belongs to the outcome: it shows once this machine's outcome is drawn, not on the bytes
           before it (an in-bounds store at n = 17 is not what the record shows) */
        var v = verdict(k, fr), p = prov(k), a = at(k, fr), out = a.stopped || a.end;
        var b = W.el('button', { type: 'button', class: 'sc-row', 'data-m': k, 'aria-pressed': sel ? 'true' : 'false',
          'aria-label': W.t(MS[k]) + ': ' + v.text + (out ? ' (' + W.t(p.rec ? 'recorded' : 'model') + ')' : '') }, [
          W.el('span', { class: 'sc-rname', text: W.t(MS[k]) }), mini(k, fr),
          W.el('span', { class: 'tag ' + v.cls, text: v.text }), out ? W.prov(p.rec ? 'rec' : 'model') : W.el('span', { class: 'prov', 'aria-hidden': 'true' })]);
        b.addEventListener('click', function () { select(k, true); });
        rows.appendChild(b);
        var note = W.el('p', { class: 'sc-pnote' }, [p.note]);
        if (p.src) note.appendChild(W.el('span', null, [' ', W.el('a', { href: REPO + p.src, text: p.src.split('/').pop() })]));
        if (out) rows.appendChild(note);
      });
    }
    function mini(k, fr) {
      var a = at(k, fr), m = a.m, CWm = 6, Hm = 14, s = W.svg('svg', { class: 'sc-mini', viewBox: '0 0 ' + ((HI - LO) * CWm) + ' ' + Hm, 'aria-hidden': 'true', preserveAspectRatio: 'none' });
      var written = {};
      for (var j = 0; j < a.done; j++) if (m.acc[j].ok) written[m.acc[j].off] = true;
      var refused = a.stopped ? m.acc[m.stopAt].off : null;
      for (var off = LO; off < HI; off++) {
        var reg = m.regs[off - LO], cls = 'sc-m sc-m-' + reg;
        if (written[off]) cls += ' w';
        if (refused === off) cls += m.status.kind === 'unknown' ? ' hit' : ' x';
        else if (refused !== null && m.status.kind === 'unknown' && off > refused && off < state.n) cls += ' ghost';
        s.appendChild(W.svg('rect', { class: cls, x: (off - LO) * CWm + 0.5, y: 1, width: CWm - 1, height: Hm - 2, rx: 1 }));
      }
      s.appendChild(W.svg('line', { class: 'sc-m-zero', x1: (0 - LO) * CWm, x2: (0 - LO) * CWm, y1: 0, y2: Hm }));
      return s;
    }
    function drawCover() {
      cover.innerHTML = '';
      if (state.shown) return;
      var btn = W.el('button', { class: 'btn', type: 'button', text: W.t('sc_show') });
      btn.addEventListener('click', function () { state.shown = true; draw(); say(); var r = rows.querySelector('[data-m="asan"]'); if (r) r.focus(); });
      cover.appendChild(W.el('p', null, [W.t('sc_cover', { href: '#predict' }) + ' ', btn]));
    }
    /* the live region: the three outcomes, said once per reader action */
    function say() {
      var fr = state.frame, out = ['n = ' + state.n + '.'];
      if (fr < last()) out.push(narr.querySelector('.stepno').textContent + '.');
      visible().forEach(function (k) {
        out.push(W.t(MS[k]) + ': ' + sentence(k, fr, loopLen()) + (fr >= last() ? ' (' + W.t(prov(k).rec ? 'recorded' : 'model') + ')' : ''));
      });
      live.textContent = out.join(' ');
    }

    if (!quizId || !reveal || !reveal.hidden) open();
  });
})();
