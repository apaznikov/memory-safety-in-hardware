/* replay.js: step through one bug program: source line, capabilities, memory, the access, and the recorded outcome
   on every machine. */
(function () {
  'use strict';
  var W = window.W, M = window.MemStrip;
  var MACHINES = [['x86', 'm_x86'], ['asan', 'm_asan'], ['qemu', 'm_qemu'], ['board', 'm_board']];

  function srcPre(name) {
    var lines = (W.EDU.sources[name] || '').replace(/\n$/, '').split('\n');
    var pre = W.el('pre', { class: 'src', tabindex: '0', 'aria-label': 'programs/' + name + '.c' });
    var code = W.el('code');
    var hl = (W.EDU.sources_html || {})[name];   /* highlighted at build time, from the same source text */
    lines.forEach(function (l, i) {
      var s = W.el('span', { class: 'ln', 'data-ln': i + 1 });
      if (hl && hl.length === lines.length) s.innerHTML = hl[i] || ' '; else s.textContent = l || ' ';
      code.appendChild(s);
    });
    pre.appendChild(code);
    return pre;
  }

  W.register('replay', function (root, prog) {
    var sc = W.EDU.scenarios[prog];
    if (!sc) throw new Error('no scenario ' + prog);
    var steps = sc.steps, i = 0, timer = null;
    var f = W.shell(root, W.t('replay_title', { prog: prog }),
      '<span class="rec">' + W.t('recorded') + '</span>: ' + W.t('replay_rec_note') + ' · <span class="model">' + W.t('model') + '</span>: ' + W.t('replay_model_note'));
    var grid = W.el('div', { class: 'replay-grid' });
    var pre = srcPre(prog);
    var right = W.el('div', { class: 'replay-side' });
    var mem = W.el('div', { class: 'mem' });
    var cards = W.el('div');
    var narr = W.el('div', { class: 'narr', 'aria-live': 'polite' });
    var verdict = W.el('div', { class: 'verdict' });
    var hint = W.el('p', { class: 'scroll-hint', 'aria-hidden': 'true', text: W.t('scroll_hint'), hidden: true });
    var memBox = W.el('div', { class: 'replay-mem' }, [mem, hint]);
    f.body.appendChild(memBox);
    grid.appendChild(pre); grid.appendChild(right);
    f.body.appendChild(grid);

    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var play = W.el('button', { class: 'btn primary', type: 'button', text: '▶ ' + W.t('play') });
    var next = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('next_step'), text: W.t('step') + ' →' });
    var range = W.el('input', { type: 'range', min: 0, max: steps.length - 1, value: 0, 'aria-label': W.t('scrub') });
    var count = W.el('span', { class: 'mono', style: 'font-size:.8rem;color:var(--muted)' });
    right.appendChild(W.el('p', { class: 'replay-cap-note', text: W.t('replay_steps_note') }));
    right.appendChild(narr);
    right.appendChild(W.el('div', { class: 'controls' }, [prev, play, next, range, count]));
    right.appendChild(verdict); right.appendChild(cards);

    var out = W.el('div', { class: 'outcome' });
    var outBody = W.el('div');
    var avail = MACHINES.filter(function (m) { return sc.outcomes[m[0]]; });
    out.appendChild(W.el('p', { class: 'outcome-title', text: W.t('outcomes') }));
    out.appendChild(W.seg(avail.map(function (m) { return { id: m[0], label: W.t(m[1]) }; }), avail.length > 2 ? 'qemu' : avail[0][0], showOutcome, W.t('outcomes'), outBody));
    out.appendChild(outBody);
    f.body.appendChild(out);

    function showOutcome(m) {
      var o = sc.outcomes[m];
      outBody.innerHTML = '';
      outBody.appendChild(W.logPre(o.lines));
      outBody.appendChild(W.el('div', { class: 'cite' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + o.src, text: o.src })]));
    }
    showOutcome(avail.length > 2 ? 'qemu' : avail[0][0]);

    function render(anim) {
      var st = steps[i];
      mem.innerHTML = ''; mem.appendChild(M.draw(sc, st, { anim: anim })); W.focusScroll(mem);
      /* on a narrow screen the strip is wider than its box: say so, rather than let it look cut off */
      fitHint();
      cards.innerHTML = ''; cards.appendChild(M.capCards(sc, st));
      narr.innerHTML = '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: steps.length }) }));
      narr.appendChild(document.createTextNode(st.text + ' '));
      if (st.probe) narr.appendChild(W.prov(st.probe.prov));
      verdict.innerHTML = '';
      if (st.probe && !st.probe.ok) verdict.appendChild(W.el('span', { text: W.causeName(st.probe.cause) }));
      else if (st.final_ok) verdict.appendChild(W.el('span', { class: 'tag limit', text: W.t('not_stopped') }));
      pre.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      (st.line || []).forEach(function (n) {
        var l = pre.querySelector('.ln[data-ln="' + n + '"]');
        if (!l) return;
        l.classList.add(st.probe && !st.probe.ok ? 'hl-bad' : 'hl');
        var lh = l.offsetHeight || 20, top = l.offsetTop - pre.clientHeight / 2;
        pre.scrollTop = Math.max(0, Math.round(top / lh) * lh);
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + steps.length;
      range.setAttribute('aria-valuetext', W.t('step_n', { n: i + 1, of: steps.length }));
      prev.disabled = i === 0; next.disabled = i === steps.length - 1;
    }
    function fitHint() {
      var wide = mem.scrollWidth > mem.clientWidth + 2;
      hint.hidden = !wide; memBox.classList.toggle('scrolls', wide);
    }
    window.addEventListener('resize', fitHint);
    function go(n, anim) { i = Math.max(0, Math.min(steps.length - 1, n)); render(anim); }
    function stop() { if (timer) { clearInterval(timer); timer = null; play.textContent = '▶ ' + W.t('play'); } }
    prev.addEventListener('click', function () { stop(); go(i - 1); });
    next.addEventListener('click', function () { stop(); go(i + 1, true); });
    range.addEventListener('input', function () { stop(); go(+range.value, false); });
    play.addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (i === steps.length - 1) go(0);
      play.textContent = '❚❚ ' + W.t('pause');
      timer = setInterval(function () { if (i >= steps.length - 1) { stop(); return; } go(i + 1, true); }, W.reduced ? 2600 : 2200);
    });
    f.shell.addEventListener('keydown', function (e) {
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.getAttribute('role') === 'tab') return;
      if (e.key === 'ArrowRight') { stop(); go(i + 1, true); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { stop(); go(i - 1); e.preventDefault(); }
    });
    render(false);
  });
})();
