/* hero.js: the start page's drawing. One capability for a 16-byte buffer, drawn as an engineering sheet, and four
   accesses through it. Each outcome is one a recorded run produced; where the access drawn here differs in detail from
   the recorded one, the caption says so (tagged model). Only the in-bounds access is shown with its outcome on load.
   The other three (past the end, after free, through a forged pointer) are questions the reader predicts for programs
   01, 05 and 09 in Chapters 1, 3 and 4: each is drawn as the plain access with a "?", without the revocation or the
   missing bounds that would answer it, until the reader asks for the recorded outcome. */
(function () {
  'use strict';
  var W = window.W;
  var CW = 42, PAD = 66, N_OUT = 6;

  W.register('hero', function (root) {
    var E = W.EDU, P = E.qemu.programs, sc = E.scenarios['01-heap-overflow'];
    var lo = sc.objects[0].lo, hi = sc.objects[0].hi, n = hi - lo;
    var cause = function (p) { return P[p] && P[p].faults.length ? P[p].faults[0].cause : null; };
    var acts = [
      { id: 'in', code: "p[15] = 'A'", idx: n - 1, ok: true, prov: 'model', say: W.t('hero_in'), from: '01-heap-overflow' },
      { id: 'out', code: "p[16] = 'A'", idx: n, ok: false, cause: cause('01-heap-overflow'), ask: true, prov: 'rec', say: W.t('hero_out'), from: '01-heap-overflow' }
    ];
    if (cause('05-use-after-free')) acts.push({ id: 'free', code: "free(p); p[0] = 'A'", idx: 0, ok: false, cause: cause('05-use-after-free'), revoked: true, ask: true, prov: 'model', say: W.t('hero_free'), from: '05-use-after-free' });
    if (cause('09-forged-pointer')) acts.push({ id: 'forge', code: "p = (char *)addr; p[0] = 'A'", idx: 0, ok: false, cause: cause('09-forged-pointer'), forged: true, ask: true, prov: 'rec', say: W.t('hero_forge'), from: '09-forged-pointer' });
    var revealed = {};
    function hidden(a) { return a.ask && !revealed[a.id]; }

    var wrap = W.el('div', { class: 'sheet' });
    var figure = W.el('div', { class: 'mem sheet-fig' });
    var segBox = W.el('div', { class: 'sheet-controls' });
    var caption = W.el('div', { class: 'sheet-caption', 'aria-live': 'polite' });
    var tbLine = W.el('div', { class: 'mono', style: 'font-size:.72rem;letter-spacing:.06em;color:var(--muted);margin:0 0 6px', hidden: true });
    var hint = W.el('p', { style: 'margin:8px 0 0;font-size:.85rem;color:var(--muted)', text: W.t('hero_hint') });
    wrap.appendChild(tbLine); wrap.appendChild(figure); wrap.appendChild(segBox); wrap.appendChild(hint); wrap.appendChild(caption);
    root.appendChild(wrap);
    var btns = acts.map(function (a) {
      /* "(char *)" never breaks between its words */
      var b = W.el('button', { type: 'button', class: 'access-btn', 'aria-pressed': 'false' }, [W.el('code', { lang: 'en', text: a.code.replace('char *', 'char\u00a0*') })]);
      b.addEventListener('click', function () { show(a, true); });
      segBox.appendChild(b);
      return b;
    });

    function draw(a) {
      var total = n + N_OUT, Wd = PAD * 2 + total * CW, H = 262, cy = 116, x = function (k) { return PAD + k * CW; };
      var ask = hidden(a), revoked = a.revoked && !ask, forged = a.forged && !ask;
      var s = W.svg('svg', { class: 'mem-svg sheet-svg', viewBox: '0 0 ' + Wd + ' ' + H, width: Wd, height: H, role: 'img',
        'aria-label': W.t('hero_aria', { code: a.code, res: (ask ? W.t('hero_ask') : a.ok ? W.t('allowed') : W.t('refused_cause', { cause: a.cause })).replace(/[.]$/, '') }) });
      s.appendChild(W.svg('defs', null, [W.svg('pattern', { id: 'hatch-hero', width: 8, height: 8, patternUnits: 'userSpaceOnUse', patternTransform: 'rotate(45)' }, [W.svg('rect', { width: 3, height: 8, fill: 'var(--hatch)' })])]));
      // sheet frame, registration marks, title block
      s.appendChild(W.svg('rect', { class: 'sheet-frame', x: 8, y: 8, width: Wd - 16, height: H - 16, rx: 6 }));
      [[20, 20], [Wd - 20, 20], [20, H - 20], [Wd - 20, H - 20]].forEach(function (c) {
        s.appendChild(W.svg('path', { class: 'sheet-mark', d: 'M' + (c[0] - 7) + ' ' + c[1] + 'h14M' + c[0] + ' ' + (c[1] - 7) + 'v14' }));
        s.appendChild(W.svg('circle', { class: 'sheet-mark', cx: c[0], cy: c[1], r: 4, fill: 'none' }));
      });
      /* the title block. Its columns are sized from their text (the translated labels differ in length). When the
         sheet is wider than the screen, it scrolls, and the block would sit cut off at its right edge; it is then
         written as a line above the drawing instead. */
      /* left column: the machine; right column: the allocation and the record it is drawn from */
      var tb = ['CAPSTONE', 'p = malloc(16)', W.t('hero_tb', { run: E.run.split('/').pop() })];
      var narrow = figure.clientWidth > 0 && figure.clientWidth < Wd;
      tbLine.hidden = !narrow;
      tbLine.textContent = tb.join(' \u00b7 ');
      if (!narrow) {
        var colA = tb[0].length * 8.1 + 22, colB = Math.max(tb[1].length * 8.1, tb[2].length * 7.4) + 22;
        var tbW = colA + colB, tbX = Wd - 34 - tbW, tbY = 20;
        s.appendChild(W.svg('rect', { class: 'sheet-tb', x: tbX, y: tbY, width: tbW, height: 38 }));
        s.appendChild(W.svg('line', { class: 'sheet-tb-line', x1: tbX + colA, x2: tbX + colA, y1: tbY, y2: tbY + 38 }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-t', x: tbX + 10, y: tbY + 24, text: tb[0] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-t', x: tbX + colA + 10, y: tbY + 16, text: tb[1] }));
        s.appendChild(W.svg('text', { class: 'sheet-tb-s', x: tbX + colA + 10, y: tbY + 31, text: tb[2] }));
      }
      // cells
      for (var k = 0; k < total; k++) {
        var inside = k < n, cls = 'cell' + (inside ? '' : ' outside');
        if (a.ok && k === a.idx) cls += ' written';
        s.appendChild(W.svg('rect', { class: cls, x: x(k) + 2, y: cy, width: CW - 4, height: 52, rx: 6 }));
        if (inside && revoked) s.appendChild(W.svg('rect', { class: 'hatch-sweep', x: x(k) + 2, y: cy, width: CW - 4, height: 52, rx: 6, fill: 'url(#hatch-hero)', style: 'animation-delay:' + (k * 22) + 'ms' }));
        if (a.ok && k === a.idx) s.appendChild(W.svg('text', { class: 'cell-txt', x: x(k) + CW / 2, y: cy + 26, style: 'font-size:16px', text: 'A' }));
        if (k % 4 === 0 || k === n) s.appendChild(W.svg('text', { class: 'addr', x: x(k) + CW / 2, y: cy + 70, 'text-anchor': 'middle', text: String(k) }));
      }
      // the capability as a dimension line over [lo, hi)
      if (!forged) {
        var y0 = cy - 40, rev = revoked ? ' revoked' : '';
        s.appendChild(W.svg('path', { class: 'dim' + rev, d: 'M' + x(0) + ' ' + (cy - 6) + 'V' + (y0 - 10) + 'M' + x(n) + ' ' + (cy - 6) + 'V' + (y0 - 10) }));
        s.appendChild(W.svg('path', { class: 'dim' + rev, d: 'M' + (x(0) + 10) + ' ' + y0 + 'H' + (x(n) - 10) }));
        s.appendChild(W.svg('path', { class: 'dim-arrow' + rev, d: 'M' + x(0) + ' ' + y0 + 'l12 -6v12zM' + x(n) + ' ' + y0 + 'l-12 -6v12z' }));
        s.appendChild(W.svg('rect', { class: 'dim-label-bg', x: x(n / 2) - 120, y: y0 - 15, width: 240, height: 28, rx: 5 }));
        s.appendChild(W.svg('text', { class: 'dim-label' + rev, x: x(n / 2), y: y0 + 5, 'text-anchor': 'middle', text: 'p · ' + W.t('{n} bytes', { n: n }) + (revoked ? ' · ' + W.t('revoked_word') : '') }));
        s.appendChild(W.svg('text', { class: 'callout', x: x(0), y: y0 - 22, text: 'base ' + W.hex(lo) }));
        s.appendChild(W.svg('text', { class: 'callout', x: x(n), y: y0 - 22, 'text-anchor': 'end', text: 'end ' + W.hex(hi) }));
      } else {
        s.appendChild(W.svg('text', { class: 'callout', x: x(0), y: cy - 46, text: W.t('hero_number', { a: W.hex(lo) }) }));
        s.appendChild(W.svg('text', { class: 'callout dim-none', x: x(0), y: cy - 26, text: W.t('hero_nobounds') }));
      }
      // the access
      var px = x(a.idx) + CW / 2, bad = !a.ok, red = bad && !ask;
      s.setAttribute('data-focus', (px / Wd).toFixed(4));
      s.appendChild(W.svg('path', { class: 'probe-line' + (red ? ' refused' : ''), d: 'M' + px + ' ' + (cy + 108) + 'V' + (cy + 62) }));   /* stops above its label */
      s.appendChild(W.svg('path', { class: 'probe' + (red ? ' refused' : ''), d: 'M' + (px - 9) + ' ' + (cy + 70) + 'L' + px + ' ' + (cy + 56) + 'L' + (px + 9) + ' ' + (cy + 70) + 'Z' }));
      var nearLeft = px < 240;
      s.appendChild(W.svg('text', { class: 'probe-code', x: nearLeft ? px + 14 : px, y: cy + 124, 'text-anchor': nearLeft ? 'start' : 'middle', text: a.code }));
      if (bad && ask) {
        var qw = 58, qh = 58, qx = Math.min(Wd - qw - 30, px + 18), qy = cy - 10;
        var q = W.svg('g', { class: 'svg-stamp hero-ask', style: '--stamp-ink: var(--access)', transform: 'translate(' + qx + ' ' + qy + ')' });
        q.appendChild(W.svg('rect', { width: qw, height: qh, rx: 8, class: 'st-box', 'stroke-dasharray': '5 4' }));
        q.appendChild(W.svg('text', { x: qw / 2, y: 41, class: 'st-num', style: 'font-size:30px', text: W.t('hero_q') }));
        s.appendChild(q);
      } else if (bad) {
        s.appendChild(W.svg('rect', { x: x(a.idx) + 1, y: cy - 1, width: CW - 2, height: 54, rx: 7, fill: 'var(--refuse-soft)', stroke: 'var(--refuse)', 'stroke-width': 3 }));
        var word = W.t('refused').toUpperCase(), sw = Math.max(96, word.length * 9 + 24), sh = 58, sx = Math.min(Wd - sw - 30, px + 18), sy = cy - 10;
        var g = W.svg('g', { class: 'svg-stamp' + (W.reduced ? '' : ' anim'), transform: 'translate(' + sx + ' ' + sy + ') rotate(-6 ' + (sw / 2) + ' ' + (sh / 2) + ')' });
        g.appendChild(W.svg('rect', { width: sw, height: sh, rx: 8, class: 'st-box' }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 20, class: 'st-word', text: word }));
        g.appendChild(W.svg('text', { x: sw / 2, y: 47, class: 'st-num', style: 'font-size:26px', text: String(a.cause) }));
        s.appendChild(g);
      }
      return s;
    }
    var current = null;
    function show(a, user) {
      current = a;
      btns.forEach(function (b, i) { b.setAttribute('aria-pressed', acts[i] === a ? 'true' : 'false'); });
      figure.innerHTML = ''; figure.appendChild(draw(a)); W.focusScroll(figure);
      caption.innerHTML = '';
      if (hidden(a)) {
        var go = W.el('button', { type: 'button', class: 'btn', text: W.t('hero_show') });
        /* the button removes itself: focus returns to the access it answers (the caption is live and says the outcome) */
        go.addEventListener('click', function () {
          revealed[a.id] = true;
          if (acts.every(function (x) { return !hidden(x); })) hint.textContent = W.t('hero_hint_done');
          show(a, true); btns[acts.indexOf(a)].focus();
        });
        caption.appendChild(W.el('span', { class: 'tag plain', 'aria-hidden': 'true', text: W.t('hero_q') }));   /* the "?" is not read */
        caption.appendChild(W.el('span', { class: 'sheet-say' }, [W.t('hero_ask') + ' ', go]));
        return;
      }
      caption.appendChild(W.el('span', { class: 'tag ' + (a.ok ? 'done' : 'caught solid'), text: a.ok ? W.t('allowed') : W.t('refused_cause', { cause: a.cause }) }));
      caption.appendChild(W.el('span', { class: 'sheet-say' }, [a.say + ' ', W.prov(a.prov), ' ', W.el('a', { href: W.replayHref(a.from), text: W.t('see_run', { p: a.from }) })]));
    }
    show(acts[0]);
  });
})();
