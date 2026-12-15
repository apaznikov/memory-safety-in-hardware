/* memstrip.js: the memory strip. Bytes as cells, capabilities as brackets over them, an access as a probe.
   Used by the replays, the hero and the lab. Addresses are drawn from the scenario; relative scenarios show offsets. */
(function () {
  'use strict';
  var W = window.W;
  var CW = 30, BLOCK = 96, PADX = 56, CELLH = 38, ROWH = 36, PROBE = 30;

  function columns(view, objects) {
    var cols = [], a = view[0];
    while (a < view[1]) {
      var big = objects.filter(function (o) { return o.other && o.lo === a && o.hi - o.lo > 6; })[0];
      if (big) { cols.push({ kind: 'block', lo: big.lo, hi: big.hi, obj: big }); a = big.hi; continue; }
      cols.push({ kind: 'byte', lo: a, hi: a + 1 });
      a += 1;
    }
    var x = PADX;
    cols.forEach(function (c) { c.x = x; c.w = c.kind === 'block' ? BLOCK : CW; x += c.w; });
    return { cols: cols, width: x + PADX };
  }
  function xOf(layout, addr) {
    var cs = layout.cols;
    for (var i = 0; i < cs.length; i++) {
      var c = cs[i];
      if (addr >= c.lo && addr < c.hi) return c.x + (c.kind === 'block' ? c.w * (addr - c.lo) / (c.hi - c.lo) : 0);
    }
    var last = cs[cs.length - 1];
    return addr >= last.hi ? last.x + last.w : cs[0].x;
  }
  function label(sc, addr) {
    if (sc.relative) return '+' + (addr - sc.view[0]);
    return W.hex(addr);
  }

  function draw(sc, st, opts) {
    var caps = (st.caps || []).filter(function (c) { return c.lo !== null && c.lo !== undefined; });
    var lay = columns(sc.view, sc.objects);
    var top = 14 + caps.length * ROWH, cy = top + 8 + (st.probe ? PROBE : 0);
    var H = cy + CELLH + 64;
    var s = W.svg('svg', { class: 'mem-svg', viewBox: '0 0 ' + lay.width + ' ' + H, width: lay.width, height: H, role: 'img',
      'aria-label': describe(sc, st) });
    var hid = W.nextId('hatch');
    s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: hid, width: 7, height: 7, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' },
      [W.svg('rect', { width: 3, height: 7, fill: 'var(--hatch)' })])]));
    var written = {};
    (st.written || []).forEach(function (w) {
      var text = w[2] || '', n = w[1] - w[0];
      for (var a = w[0]; a < w[1]; a++) written[a] = text.length === n ? text[a - w[0]] : text.length === 1 ? text : '';
      if (text.length !== n && text.length !== 1) written['label' + w[0]] = { lo: w[0], hi: w[1], text: text };
    });
    var corrupt = {};
    (st.corrupt || []).forEach(function (r) { for (var a = r[0]; a < r[1]; a++) corrupt[a] = true; });
    var inObj = function (a) { return sc.objects.some(function (o) { return !o.other && a >= o.lo && a < o.hi; }); };
    var freed = st.objstate === 'freed', dead = st.objstate === 'dead';

    lay.cols.forEach(function (c) {
      if (c.kind === 'block') {
        s.appendChild(W.svg('rect', { class: 'cell other', x: c.x + 2, y: cy, width: c.w - 4, height: CELLH, rx: 5 }));
        /* a refused access into the block puts the cross and the stamp on it: the size label would show through */
        var hit = st.probe && !st.probe.ok && st.probe.addr >= c.lo && st.probe.addr < c.hi;
        if (!hit) s.appendChild(W.svg('text', { class: 'cell-txt', x: c.x + c.w / 2, y: cy + CELLH / 2, style: 'font-weight:400;fill:var(--muted)', text: W.t('{n} bytes', { n: c.hi - c.lo }) }));
        return;
      }
      var a = c.lo, cls = 'cell';
      if (!inObj(a)) cls += ' outside';
      if (dead && inObj(a)) cls += ' stale';
      if (a in written) cls += ' written';
      if (corrupt[a]) cls += ' corrupt';
      s.appendChild(W.svg('rect', { class: cls, x: c.x + 1.5, y: cy, width: c.w - 3, height: CELLH, rx: 4 }));
      if (freed && inObj(a)) s.appendChild(W.svg('rect', { fill: 'url(#' + hid + ')', x: c.x + 1.5, y: cy, width: c.w - 3, height: CELLH, rx: 4, opacity: 0.8 }));
      if (written[a]) s.appendChild(W.svg('text', { class: 'cell-txt', x: c.x + c.w / 2, y: cy + CELLH / 2, text: written[a] === '␀' ? '∅' : written[a] }));
    });
    Object.keys(written).filter(function (k) { return k.indexOf('label') === 0; }).forEach(function (k) {
      var w = written[k], x0 = xOf(lay, w.lo), x1 = xOf(lay, w.hi);
      s.appendChild(W.svg('text', { class: 'cell-txt', x: (x0 + x1) / 2, y: cy + CELLH / 2, text: w.text }));
    });

    /* object and field labels, boundary addresses */
    var ly = cy + CELLH + 16, marks = {};
    sc.objects.forEach(function (o) {
      var x0 = xOf(lay, o.lo), x1 = xOf(lay, o.hi);
      marks[o.lo] = x0; marks[o.hi] = x1;
      var fields = o.fields || [];
      if (fields.length) {
        fields.forEach(function (f, i) {
          var fx0 = xOf(lay, f.lo), fx1 = xOf(lay, f.hi);
          if (i > 0) s.appendChild(W.svg('line', { x1: fx0, x2: fx0, y1: cy - 3, y2: cy + CELLH + 3, stroke: 'var(--ink-2)', 'stroke-dasharray': '2 2' }));
          s.appendChild(W.svg('text', { class: 'lbl', x: (fx0 + fx1) / 2, y: ly + 30, 'text-anchor': 'middle', text: f.label }));
        });
        s.appendChild(W.svg('text', { class: 'lbl', x: (x0 + x1) / 2, y: ly + 46, 'text-anchor': 'middle', style: 'fill:var(--muted)', text: o.label }));
      } else {
        s.appendChild(W.svg('text', { class: 'lbl', x: (x0 + x1) / 2, y: ly + 30, 'text-anchor': 'middle', style: o.other ? 'fill:var(--muted);font-weight:400' : '', text: o.label }));
      }
    });
    var keys = Object.keys(marks).map(Number).sort(function (a, b) { return a - b; }), lastX = -1e9;
    keys.forEach(function (a) {
      var x = marks[a];
      s.appendChild(W.svg('line', { x1: x, x2: x, y1: cy + CELLH, y2: cy + CELLH + 6, stroke: 'var(--muted)' }));
      if (x - lastX < 70) return;
      lastX = x;
      s.appendChild(W.svg('text', { class: 'addr', x: x, y: ly + 2, 'text-anchor': 'middle', text: label(sc, a) }));
    });

    /* capability brackets, one row each */
    caps.forEach(function (c, i) {
      var y = 14 + i * ROWH, x0 = xOf(lay, c.lo) + 1, x1 = xOf(lay, c.hi) - 1, rev = c.state === 'revoked';
      s.appendChild(W.svg('rect', { class: 'bracket-fill', x: x0, y: y + 8, width: Math.max(0, x1 - x0), height: ROWH - 8 + (cy - y - ROWH), opacity: i === caps.length - 1 ? 0.22 : 0.12 }));
      s.appendChild(W.svg('path', { class: 'bracket' + (rev ? ' revoked' : ''), d: 'M' + x0 + ' ' + (cy - 2) + 'V' + (y + 8) + 'H' + x1 + 'V' + (cy - 2) }));
      s.appendChild(W.svg('text', { class: 'cap-lbl' + (rev ? ' revoked' : ''), x: x0 + 6, y: y + 4,
        text: c.name + '  [' + label(sc, c.lo) + ', ' + label(sc, c.hi) + ')' + (rev ? '  ' + W.t('revoked_word') : '') }));
    });

    /* the access */
    if (st.probe) {
      /* the probe points at the middle of the byte it names. A byte that starts a collapsed block (the frame next to
         buf in 02) is drawn as the block's first cell-width, so the cross does not straddle the previous byte. */
      var px = xOf(lay, st.probe.addr) + CW / 2;
      var bad = !st.probe.ok, cls = bad ? ' refused' : '';
      s.setAttribute('data-focus', (px / lay.width).toFixed(4));
      s.appendChild(W.svg('line', { class: 'probe-line' + cls, x1: px, x2: px, y1: cy - PROBE + 2, y2: cy - 12 }));
      s.appendChild(W.svg('path', { class: 'probe' + cls, d: 'M' + (px - 7) + ' ' + (cy - 13) + 'L' + px + ' ' + (cy - 3) + 'L' + (px + 7) + ' ' + (cy - 13) + 'Z' }));
      if (bad) {
        s.appendChild(W.svg('rect', { x: px - CW / 2 + 1, y: cy - 1, width: CW - 2, height: CELLH + 2, rx: 5, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        s.appendChild(W.svg('path', { d: 'M' + (px - 7) + ' ' + (cy + CELLH / 2 - 7) + 'l14 14m0 -14l-14 14', stroke: 'var(--refuse)', 'stroke-width': 2.5 }));
        var word = W.t('refused').toUpperCase(), sw = Math.max(74, word.length * 8.6 + 18), sh = 44;   /* «ОТКЛОНЕНО» touched both edges at 74 */
        var left = px + CW / 2 + sw + 8 > lay.width, sx = left ? px - CW / 2 - sw - 6 : px + CW / 2 + 6;
        var g = W.svg('g', { class: 'svg-stamp' + (opts && opts.anim && !W.reduced ? ' anim' : ''), transform: 'translate(' + sx + ' ' + (cy - 3) + ') rotate(-5 ' + (sw / 2) + ' ' + (sh / 2) + ')' });
        g.appendChild(W.svg('rect', { width: sw, height: sh, rx: 7, class: 'st-box' }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 16, class: 'st-word', text: word }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 36, class: 'st-num', text: String(st.probe.cause) }));
        s.appendChild(g);
      }
    }
    return s;
  }
  function describe(sc, st) {
    var parts = [];
    (st.caps || []).forEach(function (c) {
      if (c.lo !== null && c.lo !== undefined) parts.push(W.t('{name} reaches {lo} to {hi}', { name: c.name, lo: label(sc, c.lo), hi: label(sc, c.hi) }) + (c.state === 'revoked' ? W.t(', revoked') : ''));
    });
    if (st.probe) parts.push(st.probe.ok ? W.t('access at {a} allowed', { a: label(sc, st.probe.addr) })
                                          : W.t('access at {a} refused, cause {c}', { a: label(sc, st.probe.addr), c: st.probe.cause }));
    if (!parts.length) {   /* nothing to report yet: name the objects, so the label is never empty */
      sc.objects.forEach(function (o) { if (!o.other) parts.push(o.label + ', ' + W.t('{n} bytes', { n: o.hi - o.lo }) + ', ' + label(sc, o.lo)); });
    }
    return W.t('Memory: ') + parts.join('; ');
  }
  function capCards(sc, st) {
    var box = W.el('div', { class: 'cap-cards' });
    (st.caps || []).forEach(function (c) {
      var cls = 'capcard' + (c.state === 'revoked' ? ' revoked' : (c.state === 'untagged' || c.state === 'integer') ? ' untagged' : '');
      var rows;
      if (c.state === 'integer') rows = [['kind', W.t('cap_integer')], ['tag', W.t('none')]];
      else if (c.state === 'untagged') rows = [['address', W.t('right_address')], ['tag', W.t('invalid')]];
      else if (c.state === 'wide') rows = [['bounds', W.t('whole_stack')], ['tag', W.t('valid')]];
      else rows = [['bounds', '[' + label(sc, c.lo) + ', ' + label(sc, c.hi) + ')'], ['length', W.t('{n} bytes', { n: c.hi - c.lo })],
        ['lifetime', c.state === 'revoked' ? W.t('ended') : W.t('live')]];
      box.appendChild(W.el('div', { class: cls }, [W.el('div', { class: 'nm' }, [c.name + ' ', W.prov(c.prov)])].concat(rows.map(function (r) {
        return W.el('div', { class: 'row' }, [W.el('span', { text: W.t('f_' + r[0]) }), W.el('b', { text: r[1] })]);
      }))));
    });
    return box;
  }
  window.MemStrip = { draw: draw, capCards: capCards, label: label };
})();
