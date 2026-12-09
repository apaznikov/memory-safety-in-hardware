/* lab.js: the bounds lab. Program 05's layout: buffer a, the gap the allocator left, buffer b. Drag the index and
   see what each machine does. The two endpoints that were run are marked recorded; the rest is each machine's rule. */
(function () {
  'use strict';
  var W = window.W;

  W.register('lab', function (root) {
    var E = W.EDU, sc = E.scenarios['05-overflow-into-neighbour'];
    if (!sc) throw new Error('no 05 scenario');
    var a = sc.objects[0], b = sc.objects[2], dist = b.lo - a.lo, size = a.hi - a.lo, n = dist + 16;
    var f = W.shell(root, W.t('lab_title'), W.t('lab_foot'));
    var range = W.el('input', { type: 'range', min: 0, max: n - 1, value: dist, 'aria-label': W.t('lab_index') });
    var idxOut = W.el('output', { class: 'mono', style: 'font-weight:700;font-size:1.05rem;min-width:6ch' });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 8px' }, [W.el('span', { class: 'mono', text: 'a[' }), idxOut, W.el('span', { class: 'mono', text: '] = \'X\'' }), range]));
    var figure = W.el('div', { class: 'mem' });
    var lanes = W.el('div', { class: 'cap-cards', 'aria-live': 'polite' });
    f.body.appendChild(figure); f.body.appendChild(lanes);
    var rec = {};
    rec[size] = '01-heap-overflow'; rec[dist] = '05-overflow-into-neighbour';

    function draw(i) {
      var CW = 18, PAD = 70, top = 26, Wd = PAD * 2 + n * CW, H = 190;
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, role: 'img', 'aria-label': W.t('lab_aria', { i: i }) });
      var x = function (k) { return PAD + k * CW; };
      var rows = [['x86', top + 18], ['asan', top + 54], ['cap', top + 90]];
      rows.forEach(function (r) {
        s.appendChild(W.svg('text', { class: 'lbl', x: PAD - 8, y: r[1] + 15, 'text-anchor': 'end', style: 'font-size:11px', text: W.t('lane_' + r[0]) }));
        for (var k = 0; k < n; k++) {
          var cls = 'cell', inA = k < size, inB = k >= dist;
          if (!inA && !inB) cls += ' other';
          s.appendChild(W.svg('rect', { class: cls, x: x(k) + 1, y: r[1], width: CW - 2, height: 22, rx: 3 }));
        }
        if (r[0] === 'asan') {
          s.appendChild(W.svg('rect', { x: x(size) + 1, y: r[1], width: (dist - size) * CW - 2, height: 22, rx: 3, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-dasharray': '3 3' }));
          s.appendChild(W.svg('text', { class: 'addr', x: x(size) + (dist - size) * CW / 2, y: r[1] + 15, 'text-anchor': 'middle', style: 'fill:var(--refuse)', text: W.t('redzone') }));
        }
        if (r[0] === 'cap') {
          s.appendChild(W.svg('path', { class: 'bracket', d: 'M' + (x(0) + 1) + ' ' + (r[1] - 2) + 'V' + (r[1] - 8) + 'H' + (x(size) - 1) + 'V' + (r[1] - 2) }));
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
      [size, dist].forEach(function (k) {
        s.appendChild(W.svg('circle', { cx: x(k) + CW / 2, cy: H - 8, r: 3.5, fill: 'var(--ok)' }));
      });
      return { svg: s, res: res };
    }
    function results(i) {
      var inA = i < size, inB = i >= dist;
      return [
        { ok: true, tag: inA ? ['done', W.t('l_written')] : inB ? ['missed', W.t('l_b_changed')] : ['missed', W.t('l_gap_changed')] },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : inB ? { ok: true, tag: ['missed', W.t('l_asan_silent')] } : { ok: false, tag: ['caught', W.t('l_asan_report')] },
        inA ? { ok: true, tag: ['done', W.t('l_written')] } : { ok: false, tag: ['caught', W.t('l_cap_refused', { c: E.qemu.programs['05-overflow-into-neighbour'].faults[0].cause })] }
      ];
    }
    function render() {
      var i = +range.value;
      idxOut.textContent = String(i);
      var d = draw(i);
      figure.innerHTML = ''; figure.appendChild(d.svg); W.focusScroll(figure);
      lanes.innerHTML = '';
      ['x86', 'asan', 'cap'].forEach(function (k, j) {
        var t = d.res[j].tag, p = rec[i];
        lanes.appendChild(W.el('div', { class: 'capcard', style: 'border-color:var(--line);background:var(--panel)' }, [
          W.el('div', { class: 'nm', style: 'color:var(--ink)' }, [W.t('lane_' + k) + ' ', W.prov(p ? 'rec' : 'model')]),
          W.el('div', { style: 'margin:6px 0' }, W.el('span', { class: 'tag ' + t[0], text: t[1] })),
          W.el('div', { style: 'color:var(--muted)', text: p ? W.t('l_rec_by', { p: p }) : W.t('l_rule_' + k) })]));
      });
    }
    range.addEventListener('input', render);
    render();
  });
})();
