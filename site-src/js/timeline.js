/* timeline.js: program 05 as a timeline of lifetimes. Scrub through the five events and switch machines; the last
   event's result and the "same address?" line are copied from each machine's record. */
(function () {
  'use strict';
  var W = window.W;
  var EVENTS = ['ev_malloc_a', 'ev_alias', 'ev_free', 'ev_malloc_b', 'ev_write'];

  W.register('timeline', function (root) {
    var E = W.EDU, prog = '05-use-after-free';
    var recs = {
      cap: E.qemu.programs[prog],
      x86: E.x86[prog],
      asan: E.asan[prog]
    };
    var f = W.shell(root, W.t('tl_title'), W.t('tl_foot'));
    var machine = 'cap', step = 0;   /* open on the first event: the outcome is the last one */
    var bar = W.el('div', { class: 'controls', style: 'margin:0 0 10px' });
    var panel = W.el('div');
    bar.appendChild(W.seg([{ id: 'cap', label: W.t('m_qemu') }, { id: 'x86', label: W.t('m_x86') }, { id: 'asan', label: W.t('m_asan') }], machine, function (m) { machine = m; render(); }, W.t('machine'), panel));
    var range = W.el('input', { type: 'range', min: 0, max: EVENTS.length - 1, value: step, 'aria-label': W.t('tl_event') });
    bar.appendChild(range);
    f.body.appendChild(bar);
    var fig = W.el('div', { class: 'mem' });
    var note = W.el('div', { class: 'narr', 'aria-live': 'polite' });
    panel.appendChild(fig); panel.appendChild(note); f.body.appendChild(panel);
    range.addEventListener('input', function () { step = +range.value; render(); });

    function sameAddr(m) {
      var r = recs[m];
      var line = m === 'cap' ? r.ready : (r.edu || []).filter(function (l) { return l.indexOf('EDU_READY') === 0; })[0];
      return line && line.indexOf('the same address') >= 0;
    }
    function outcome(m) {
      var r = recs[m];
      if (m === 'cap') return r.faults.length ? { cls: 'caught', text: W.t('tl_cap_out', { c: r.faults[0].cause }), stamp: r.faults[0].cause } : { cls: 'missed', text: 'exit ' + r.rc };
      if (m === 'asan') return r.asan ? { cls: 'caught', text: W.t('tl_asan_out', { k: r.asan }) } : { cls: 'missed', text: W.t('tl_silent') };
      return r.survived ? { cls: 'missed', text: r.survived.replace(/^EDU_SURVIVED:\S+ /, '') } : { cls: 'plain', text: 'exit ' + r.status };
    }
    function render() {
      var Wd = 760, L = 120, R = 20, top = 30, laneH = 34, H = top + laneH * 5 + 40;
      /* drawn at its own size: core.js scales it to fit when the box is a little narrower, and pans it on a phone (scaled
         to 360px its labels were 4px) with the lane names pinned at the left edge */
      var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img', 'aria-label': W.t('tl_aria') });
      var pinned = W.svg('g', { class: 'pin' }, [W.svg('rect', { class: 'pin-bg', x: 0, y: top, width: L - 6, height: laneH * 5 + 4 })]);
      var hid = W.nextId('hatch');
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [W.svg('rect', { width: 3, height: 7, fill: 'var(--hatch)' })])]));
      var X = function (k) { return L + (Wd - L - R) * (k + 0.5) / EVENTS.length; };
      var same = sameAddr(machine);
      EVENTS.forEach(function (e, k) {
        s.appendChild(W.svg('line', { x1: X(k), x2: X(k), y1: top - 8, y2: H - 30, stroke: k === step ? 'var(--cap)' : 'var(--line)', 'stroke-dasharray': k === step ? '' : '3 4', 'stroke-width': k === step ? 2 : 1 }));
        s.appendChild(W.svg('text', { class: 'addr', x: X(k), y: top - 14, 'text-anchor': 'middle', style: k === step ? 'fill:var(--ink);font-weight:700' : '', text: (k + 1) + '. ' + W.t(e + '_s') }));
      });
      var lanes = [['obj_alice', 0, 2, 'obj'], ['obj_bob', 3, 4, 'obj'], ['a', 0, 2, 'cap'], ['alias', 1, 4, 'cap'], ['b', 3, 4, 'cap']];
      lanes.forEach(function (ln, i) {
        var y = top + i * laneH + 6;
        pinned.appendChild(W.svg('text', { class: 'lbl', x: L - 12, y: y + 15, 'text-anchor': 'end', text: ln[3] === 'obj' ? W.t(ln[0]) : ln[0] }));
        var from = ln[1], to = Math.min(ln[2], step);
        if (from > step) return;
        var x0 = X(from) - 14, x1 = X(to) + 14;
        if (ln[3] === 'obj') {
          var freeX = X(2);
          if (ln[0] === 'obj_alice' && step >= 2) {
            s.appendChild(W.svg('rect', { x: x0, y: y, width: freeX - x0, height: 22, rx: 6, fill: 'var(--panel-2)', stroke: 'var(--ink-2)' }));
            s.appendChild(W.svg('rect', { x: freeX, y: y, width: Math.max(0, x1 - freeX), height: 22, rx: 6, fill: 'url(#' + hid + ')', stroke: 'var(--revoked)', 'stroke-dasharray': '4 3' }));
          } else {
            s.appendChild(W.svg('rect', { x: x0, y: y, width: x1 - x0, height: 22, rx: 6, fill: 'var(--panel-2)', stroke: 'var(--ink-2)' }));
          }
        } else {
          var revoked = (ln[0] === 'a' || ln[0] === 'alias') && step >= 2 && machine === 'cap';
          var revX = X(2) - 14;
          if (revoked) {
            s.appendChild(W.svg('rect', { x: x0, y: y + 3, width: Math.max(0, revX - x0), height: 16, rx: 5, fill: 'var(--cap-soft)', stroke: 'var(--cap)', 'stroke-width': 2 }));
            s.appendChild(W.svg('rect', { x: revX, y: y + 3, width: Math.max(0, x1 - revX), height: 16, rx: 5, fill: 'url(#' + hid + ')', stroke: 'var(--revoked)', 'stroke-dasharray': '4 3' }));
          } else {
            s.appendChild(W.svg('rect', { x: x0, y: y + 3, width: x1 - x0, height: 16, rx: 5, fill: 'var(--cap-soft)', stroke: machine === 'cap' ? 'var(--cap)' : 'var(--muted)', 'stroke-width': machine === 'cap' ? 2 : 1 }));
          }
        }
      });
      if (step >= 3) {
        s.appendChild(W.svg('text', { class: 'addr', x: X(3) - 22, y: top + laneH + 21, 'text-anchor': 'end', style: 'fill:var(--ink-2)', text: same ? W.t('tl_same') : W.t('tl_diff') }));
      }
      if (step === 4) {
        var o = outcome(machine), py = top + 3 * laneH + 17;
        s.appendChild(W.svg('circle', { cx: X(4), cy: py, r: 8, fill: o.cls === 'caught' ? 'var(--refuse)' : 'var(--access)' }));
      }
      s.appendChild(pinned);
      s.setAttribute('data-focus', ((X(step) + 20) / Wd).toFixed(4));
      /* at event 4 the note "same address as alice's" appears left of bob's bar: keep its start in view (at event 5
         the view follows the outcome instead) */
      if (step === 3) s.setAttribute('data-focus-lo', ((X(3) - 22 - (same ? W.t('tl_same') : W.t('tl_diff')).length * 6.6) / Wd).toFixed(4));
      fig.innerHTML = ''; fig.appendChild(s); W.focusScroll(fig);
      range.setAttribute('aria-valuetext', W.t('tl_valuetext', { n: step + 1, e: W.t(EVENTS[step] + '_s') }));
      note.innerHTML = '';
      note.appendChild(W.el('span', { class: 'stepno', text: W.t('step_n', { n: step + 1, of: EVENTS.length }) }));
      note.appendChild(document.createTextNode(W.t(EVENTS[step] + '_' + machine) + ' '));
      if (step >= 3) note.appendChild(W.el('div', { style: 'margin-top:6px' }, [W.prov('rec'), ' ', same ? W.t('tl_same_long') : W.t('tl_diff_long')]));
      if (step === 4) {
        var oo = outcome(machine);
        note.appendChild(W.el('div', { class: 'verdict' }, [oo.stamp ? W.stamp(oo.stamp, true) : W.el('span', { class: 'tag ' + oo.cls, text: oo.text }), oo.stamp ? W.el('span', { text: W.causeName(oo.stamp) }) : null]));
      }
    }
    render();
  });
})();
