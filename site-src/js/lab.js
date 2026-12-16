/* lab.js: the bounds lab. Program 04's layout: buffer a, the gap the allocator left, buffer b. Drag the index and
   see what each machine does. The two endpoints that were run are marked recorded on every lane, and on x86-64 every
   index in the gap too (runs/2026-12-15/x86-variants, 04-gap.a16..a31); the rest is each machine's rule.
   With an argument naming a quiz (the page writes "widget lab q-asan-store"), the lab stays folded until that quiz is answered,
   because it shows the quiz's answer. */
(function () {
  'use strict';
  var W = window.W;

  W.register('lab', function (root, quizId) {
    var E = W.EDU, sc = E.scenarios['04-overflow-into-neighbour'];
    if (!sc) throw new Error('no 04 scenario');
    var a = sc.objects[0], b = sc.objects[2], dist = b.lo - a.lo, size = a.hi - a.lo, n = dist + 16;
    var f = W.shell(root, W.t('lab_title'), W.t('lab_foot'));
    /* glibc gives a 16-byte request 24 usable bytes (usable-size.clang), so a[16..23] are a's own spare bytes;
       from a[24] on, the 04-gap runs abort in a later free() (04-gap.a24..a31) */
    var SPARE = 8;
    var quiz = quizId ? document.querySelector('.quiz[data-quiz="' + quizId + '"]') : null;
    var reveal = quiz && quiz.querySelector('.reveal');
    if (reveal && reveal.hidden) {
      var inner = W.el('div', { hidden: true });
      while (f.body.firstChild) inner.appendChild(f.body.firstChild);
      var open = function (ev) {
        if (!gate.parentNode) return;
        var hadFocus = gate.contains(document.activeElement);
        gate.parentNode.removeChild(gate); inner.hidden = false; render();
        if (hadFocus || (ev && ev.type === 'click')) range.focus();   /* the button is gone: focus goes to the lab's slider, not the page */
      };
      var gate = W.el('div', { class: 'lab-gate', style: 'padding:6px 0' }, [
        W.el('p', { style: 'margin:0 0 8px', text: W.t('lab_gate') }),
        W.el('button', { class: 'btn', type: 'button', text: W.t('lab_gate_btn'), on: { click: open } })]);
      f.body.appendChild(gate); f.body.appendChild(inner);
      new MutationObserver(function () { if (!reveal.hidden) open(); }).observe(reveal, { attributes: true, attributeFilter: ['hidden'] });
      f.body = inner;
    }
    var range = W.el('input', { type: 'range', min: 0, max: n - 1, value: dist, 'aria-label': W.t('lab_index') });
    var idxOut = W.el('output', { class: 'mono', 'aria-live': 'off', style: 'font-weight:700;font-size:1.05rem;min-width:2.5ch;text-align:center' });
    /* one index at a time: on a phone the slider has about 4px per index */
    var stepBtn = function (d, key) {
      return W.el('button', { class: 'btn lab-step', type: 'button', 'aria-label': W.t(key), text: d < 0 ? '−' : '+', on: { click: function () {
        range.value = Math.max(0, Math.min(n - 1, +range.value + d)); render();
      } } });
    };
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 8px' }, [W.el('span', { class: 'mono', text: 'a[' }), idxOut, W.el('span', { class: 'mono', text: '] = \'X\'' }),
      W.el('div', { class: 'lab-slider' }, [stepBtn(-1, 'idx_prev'), range, stepBtn(1, 'idx_next')])]));
    var figure = W.el('div', { class: 'mem', 'data-label': W.t('lab_title') });
    var lanes = W.el('div', { class: 'cap-cards' });
    var live = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });
    f.body.appendChild(figure); f.body.appendChild(lanes); f.body.appendChild(live);
    var rec = {};
    rec[size] = '01-heap-overflow'; rec[dist] = '04-overflow-into-neighbour';

    function draw(i) {
      var CW = 18, PAD = 70, top = 26, Wd = PAD * 2 + n * CW, H = 200;
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img', 'aria-label': W.t('lab_aria', { i: i }) });
      var x = function (k) { return PAD + k * CW; };
      var rows = [['x86', top + 18], ['asan', top + 54], ['cap', top + 90]];
      /* the row labels are drawn last, in a group core.js keeps at the left edge while the strip pans */
      var pinned = W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: top + 14, width: PAD - 4, height: 106 })]);
      rows.forEach(function (r) {
        pinned.appendChild(W.svg('text', { class: 'lbl', x: PAD - 8, y: r[1] + 15, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('lane_' + r[0]) }));
        for (var k = 0; k < n; k++) {
          var cls = 'cell', inA = k < size, inB = k >= dist;
          if (!inA && !inB) cls += ' other';
          s.appendChild(W.svg('rect', { class: cls, x: x(k) + 1, y: r[1], width: CW - 2, height: 22, rx: 3 }));
        }
        if (r[0] === 'asan') {
          s.appendChild(W.svg('rect', { x: x(size) + 1, y: r[1], width: (dist - size) * CW - 2, height: 22, rx: 3, fill: 'var(--sw-soft)', stroke: 'var(--sw)', 'stroke-dasharray': '3 3' }));
          s.appendChild(W.svg('text', { class: 'addr', x: x(size) + (dist - size) * CW / 2, y: r[1] + 15, 'text-anchor': 'middle', style: 'fill:var(--sw)', text: W.t('redzone') }));
        }
        if (r[0] === 'cap') {
          s.appendChild(W.svg('path', { class: 'bracket', d: 'M' + (x(0) + 1) + ' ' + (r[1] + 25) + 'V' + (r[1] + 31) + 'H' + (x(size) - 1) + 'V' + (r[1] + 25) }));
          s.appendChild(W.svg('text', { class: 'cap-lbl', x: x(size) + 6, y: r[1] + 34, text: W.t('lab_cap_a') }));
        }
      });
      s.appendChild(W.svg('text', { class: 'lbl', x: x(size / 2), y: top - 8, 'text-anchor': 'middle', text: 'a' }));
      s.appendChild(W.svg('text', { class: 'lbl', x: x(dist + 8), y: top - 8, 'text-anchor': 'middle', text: 'b ("secret")' }));
      [0, size, dist, n].forEach(function (k) {
        s.appendChild(W.svg('text', { class: 'addr', x: x(k), y: H - 30, 'text-anchor': 'middle', text: '+' + k }));
      });
      var px = x(i) + CW / 2;
      s.setAttribute('data-focus', (px / Wd).toFixed(4));
      var res = results(i);
      rows.forEach(function (r, j) {
        var ok = res[j].ok;
        s.appendChild(W.svg('rect', { x: x(i) + 0.5, y: r[1] - 1, width: CW - 1, height: 24, rx: 4, fill: ok ? 'var(--access)' : 'var(--refuse)', opacity: ok ? 0.85 : 0.9 }));
      });
      s.appendChild(W.svg('path', { class: 'probe', d: 'M' + (px - 6) + ' ' + (H - 14) + 'L' + px + ' ' + (H - 24) + 'L' + (px + 6) + ' ' + (H - 14) + 'Z' }));
      s.appendChild(pinned);
      [[size, '01'], [dist, '04']].forEach(function (k) {
        s.appendChild(W.svg('circle', { cx: x(k[0]) + CW / 2, cy: H - 8, r: 3.5, fill: 'var(--ok)' }));
        s.appendChild(W.svg('text', { class: 'addr', x: x(k[0]) + CW / 2 + 7, y: H - 4, style: 'fill:var(--ok)', text: W.t('lab_run', { p: k[1] }) }));
      });
      return { svg: s, res: res };
    }
    function results(i) {
      var inA = i < size, inB = i >= dist;
      var gapTag = i < size + SPARE ? ['missed', W.t('l_gap_changed')] : ['limit', W.t('l_gap_header')];
      return [
        { ok: true, tag: inA ? ['done', W.t('l_written')] : inB ? ['missed', W.t(i - dist < 7 ? 'l_b_changed' : 'l_b_after')] : gapTag },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : inB ? { ok: true, tag: ['missed', W.t('l_asan_silent')] } : { ok: false, tag: ['caught', W.t('l_asan_report')] },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : { ok: false, tag: ['caught', W.t('l_cap_refused', { c: E.qemu.programs['04-overflow-into-neighbour'].faults[0].cause })] }
      ];
    }
    function render() {
      var i = +range.value;
      idxOut.textContent = String(i);
      var zone = i < size ? W.t('zone_a') : i >= dist ? W.t('zone_b') : W.t('zone_gap');
      range.setAttribute('aria-valuetext', 'a[' + i + ']: ' + zone + (rec[i] ? ', ' + W.t('lab_run_all') : ''));
      var d = draw(i);
      figure.innerHTML = ''; figure.appendChild(d.svg); W.focusScroll(figure);
      lanes.innerHTML = '';
      /* the announcement names all three machines and whether each outcome is recorded or the machine's rule (model) */
      var said = ['a[' + i + ']: ' + zone + '.'];
      ['x86', 'asan', 'cap'].forEach(function (k, j) {
        var t = d.res[j].tag, p = rec[i];
        /* provenance is per lane: the gap runs are x86-64 only */
        var gapRec = k === 'x86' && !p && i > size && i < dist;
        said.push(W.t('lane_' + k) + ': ' + t[1] + ' (' + W.t(p || gapRec ? 'recorded' : 'model') + ').');
        var note = p ? (i === size ? W.t('l_rec_by_16') : W.t('l_rec_by', { p: p }))
          : gapRec ? W.t(i < size + SPARE ? 'l_rec_gap_spare' : 'l_rec_gap_header', { i: i }) : W.t('l_rule_' + k);
        lanes.appendChild(W.el('div', { class: 'capcard', style: 'border-color:var(--line);background:var(--panel)' }, [
          W.el('div', { class: 'nm', style: 'color:var(--ink)' }, [W.t('lane_' + k) + ' ', W.prov(p || gapRec ? 'rec' : 'model')]),
          W.el('div', { style: 'margin:6px 0' }, W.el('span', { class: 'tag ' + t[0], style: 'white-space:normal', text: t[1] })),
          W.el('div', { style: 'color:var(--muted)', text: note })]));
      });
      live.textContent = said.join(' ');
    }
    range.addEventListener('input', render);
    render();
  });
})();
