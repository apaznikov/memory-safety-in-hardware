/* replay.js: step through one bug program: source line, capabilities, memory, the access, and the recorded outcome
   on every machine. */
(function () {
  'use strict';
  var W = window.W, M = window.MemStrip;
  var MACHINES = [['x86', 'm_x86'], ['asan', 'm_asan'], ['qemu', 'm_qemu'], ['board', 'm_board']];

  function srcPre(name) {
    var lines = (W.EDU.sources[name] || '').replace(/\n$/, '').split('\n');
    var pre = W.el('pre', { class: 'src', lang: 'en', tabindex: '0', role: 'region', 'aria-label': 'programs/' + name + '.c' });
    var code = W.el('code');
    var hl = (W.EDU.sources_html || {})[name];   /* highlighted at build time, from the same source text */
    lines.forEach(function (l, i) {
      /* the same markup as the build's listings (build.py src_block): a long line wraps with a hanging indent of its own
         indent (--i) plus three columns, the indent itself never wraps, and -> is never split */
      var ind = l.length - l.replace(/^ +/, '').length;
      var s = W.el('span', { class: 'ln', 'data-ln': i + 1, style: '--i:' + ind });
      if (hl && hl.length === lines.length) {
        s.innerHTML = (hl[i] || ' ').replace(/^((?:<span[^>]*>)?)( +)/, '$1<span class="in">$2</span>').split('-&gt;').join('<span class="nw">-&gt;</span>');
      } else s.textContent = l || ' ';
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
    var memBox = W.el('div', { class: 'replay-mem' }, [mem]);
    root.setAttribute('role', 'region');
    root.setAttribute('aria-labelledby', f.head.querySelector('.w-title').id);
    f.body.appendChild(memBox);
    grid.appendChild(pre); grid.appendChild(right);
    f.body.appendChild(grid);

    var prev = W.el('button', { class: 'btn', type: 'button', 'aria-label': W.t('prev_step'), text: '← ' + W.t('back') });
    var play = W.el('button', { class: 'btn primary', type: 'button' });
    function playLabel(on) {   /* the glyph is decoration; the word is the name */
      play.innerHTML = '';
      play.appendChild(W.el('span', { 'aria-hidden': 'true', text: on ? '❚❚' : '▶' }));
      play.appendChild(document.createTextNode(' ' + W.t(on ? 'pause' : 'play')));
    }
    playLabel(false);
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
      /* an ASan report, read for the reader in the page's language: its kind, and the access if it names one */
      if (m === 'asan') {
        var txt = o.lines.join('\n'), k = /AddressSanitizer: ([\w-]+)/.exec(txt), acc = /\b(READ|WRITE) of size (\d+)/.exec(txt);
        if (k) outBody.appendChild(W.el('p', { class: 'asan-gist' }, acc ? W.t('asan_gist', { k: k[1], a: W.t('sc_acc_' + acc[1].toLowerCase()), n: acc[2] }) : W.t('asan_gist_free', { k: k[1] })));
      }
      outBody.appendChild(W.el('div', { class: 'cite' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + o.src, text: o.src })]));
    }
    showOutcome(avail.length > 2 ? 'qemu' : avail[0][0]);

    function render(anim) {
      var st = steps[i];
      /* focusScroll fits the strip or, on a narrow screen, says that it pans (core.js fitBox) */
      mem.innerHTML = ''; mem.appendChild(M.draw(sc, st, { anim: anim })); W.focusScroll(mem);
      cards.innerHTML = ''; cards.appendChild(M.capCards(sc, st));
      narr.innerHTML = '';
      /* the current line is named in words too: the highlight alone is visual */
      var lines = (st.line || []).length ? ' · ' + W.t('line_n', { n: st.line.length > 1 ? st.line[0] + '–' + st.line[st.line.length - 1] : st.line[0] }) : '';
      narr.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: i + 1, of: steps.length }) + lines }));
      narr.appendChild(document.createTextNode(st.text + ' '));
      if (st.probe) narr.appendChild(W.prov(st.probe.prov));
      verdict.innerHTML = '';
      if (st.probe && !st.probe.ok) verdict.appendChild(W.el('span', { text: W.causeName(st.probe.cause) }));
      else if (st.final_ok) verdict.appendChild(W.el('span', { class: 'tag limit', text: W.t('not_stopped') }));
      pre.querySelectorAll('.ln').forEach(function (l) { l.classList.remove('hl', 'hl-bad'); });
      (st.line || []).forEach(function (n, k) {
        var l = pre.querySelector('.ln[data-ln="' + n + '"]');
        if (!l) return;
        l.classList.add(st.probe && !st.probe.ok ? 'hl-bad' : 'hl');
        /* wrapped lines differ in height: centre the first highlighted line by its measured position */
        if (k === 0) pre.scrollTop = Math.max(0, l.getBoundingClientRect().top - pre.getBoundingClientRect().top + pre.scrollTop - (pre.clientHeight - l.offsetHeight) / 2);
      });
      range.value = i; count.textContent = (i + 1) + ' / ' + steps.length;
      range.setAttribute('aria-valuetext', W.t('step_n', { n: i + 1, of: steps.length }));
      /* at either end the button stays focusable (aria-disabled): disabling it would drop keyboard focus to the page */
      prev.setAttribute('aria-disabled', i === 0 ? 'true' : 'false'); next.setAttribute('aria-disabled', i === steps.length - 1 ? 'true' : 'false');
    }
    function go(n, anim) { i = Math.max(0, Math.min(steps.length - 1, n)); render(anim); }
    function stop() { if (timer) { clearTimeout(timer); timer = null; playLabel(false); } }
    prev.addEventListener('click', function () { if (i === 0) return; stop(); go(i - 1); });
    next.addEventListener('click', function () { if (i === steps.length - 1) return; stop(); go(i + 1, true); });
    range.addEventListener('input', function () { stop(); go(+range.value, false); });
    /* how long a step stays: under reduced motion, long enough to read its narration (about 60 ms a character) */
    function dwell() { return W.reduced ? Math.max(2600, 60 * (steps[i].text || '').length) : 2200; }
    play.addEventListener('click', function () {
      if (timer) { stop(); return; }
      if (i === steps.length - 1) go(0);
      playLabel(true);
      var tick = function () { if (i >= steps.length - 1) { stop(); return; } go(i + 1, true); timer = setTimeout(tick, dwell()); };
      timer = setTimeout(tick, dwell());
    });
    f.shell.addEventListener('keydown', function (e) {
      if (/INPUT|SELECT|TEXTAREA/.test(e.target.tagName) || e.target.getAttribute('role') === 'tab') return;
      if (e.key === 'ArrowRight') { stop(); go(i + 1, true); e.preventDefault(); }
      if (e.key === 'ArrowLeft') { stop(); go(i - 1); e.preventDefault(); }
    });
    render(false);
  });
})();
