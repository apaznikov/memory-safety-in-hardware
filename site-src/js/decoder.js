/* decoder.js: take a recorded fault line apart field by field, work out where in the program it happened, and
   compare the QEMU line with the FPGA line. */
(function () {
  'use strict';
  var W = window.W;
  var FIELDS = ['cause', 'pc', 'address', 'pid', 'comm', 'ra', 'fp', 'entry', 'code'];

  /* "widget decoder 01,02" offers only those programs: a chapter decodes only programs the reader has already
     predicted (build.py's predict-first gate) */
  W.register('decoder', function (root, only) {
    var E = W.EDU, items = [], allow = only ? only.split(',') : null;
    Object.keys(E.qemu.programs).forEach(function (p) {
      var q = E.qemu.programs[p];
      if (!q.faults.length || (allow && allow.indexOf(p.slice(0, 2)) < 0)) return;
      var b = E.board && E.board.programs[p];
      items.push({ prog: p, qemu: q.faults[0], board: b && b.faults.length ? b.faults[0] : null, diag: q.diag[0] || null });
    });
    if (!items.length) throw new Error('no fault lines');
    var f = W.shell(root, W.t('dec_title'), W.t('dec_foot'));
    var sel = W.el('select', { id: 'dec-pick' });
    items.forEach(function (it, i) { sel.appendChild(W.el('option', { value: i, text: it.prog })); });
    var cmp = W.el('button', { class: 'btn', type: 'button', 'aria-pressed': 'false', text: W.t('dec_compare') });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [W.el('label', { for: 'dec-pick', text: W.t('dec_pick') }), sel, cmp]));
    var lineBox = W.el('div');
    /* the panel is re-read on demand; only its first line (field = value) is announced when a field is picked */
    var explain = W.el('div', { class: 'explain' });
    var said = W.el('p', { class: 'sr-only', 'aria-live': 'polite' });
    f.body.appendChild(lineBox); f.body.appendChild(explain); f.body.appendChild(said);
    var current = 'cause', comparing = false, lead = '';

    function parse(line) {
      var out = {}, re = /(\w+)=(\S+)/g, m;
      while ((m = re.exec(line))) out[m[1]] = m[2];
      return out;
    }
    function lineEl(it, which) {
      var f2 = it[which], kv = parse(f2.line), other = comparing && it[which === 'qemu' ? 'board' : 'qemu'];
      var okv = other ? parse(other.line) : null;
      var box = W.el('div', { class: 'fl', lang: 'en', role: 'group', 'aria-label': W.t('dec_line_of', { m: W.t(which === 'qemu' ? 'm_qemu' : 'm_board') }) });
      box.appendChild(W.el('div', { class: 'stepno', lang: document.documentElement.lang, style: 'font:700 .7rem/1.6 JetBrains Mono,monospace;color:var(--muted);text-transform:uppercase;letter-spacing:.08em', text: W.t(which === 'qemu' ? 'm_qemu' : 'm_board') }));
      var parts = f2.line.split(/(\w+=\S+)/);
      parts.forEach(function (p) {
        var m = /^(\w+)=(\S+)$/.exec(p);
        if (!m || FIELDS.indexOf(m[1]) < 0) { box.appendChild(document.createTextNode(p)); return; }
        var b = W.el('button', { type: 'button', class: 'k-' + m[1], 'aria-pressed': m[1] === current ? 'true' : 'false', text: p });
        if (okv && m[1] === 'pid') b.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: ' (' + W.t('dec_nocmp') + ')' }));
        if (okv && okv[m[1]] === m[2] && m[1] !== 'pid') {   /* marked by a line and an "=", and named in words */
          b.classList.add('same');
          b.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: ' (' + W.t('dec_same') + ')' }));
        }
        b.addEventListener('click', function () { current = m[1]; render(); var again = lineBox.querySelector('button.k-' + m[1]); if (again) again.focus(); });
        box.appendChild(b);
      });
      return box;
    }
    function hexn(s) { return parseInt(s, 16); }
    /* a field's definition; comm is shown with this program's own name, cut as the kernel cuts it */
    function fieldNote(it, k) {
      if (k === 'comm') { var full = it.prog + '.dom'; return W.t('fd_comm', { f: full, s: full.slice(0, 15) }); }
      return W.t('fd_' + k);
    }
    function render() {
      var it = items[+sel.value];
      lineBox.innerHTML = '';
      lineBox.appendChild(lineEl(it, 'qemu'));
      if (comparing && it.board) { lineBox.appendChild(W.el('div', { style: 'height:8px' })); lineBox.appendChild(lineEl(it, 'board')); }
      if (comparing && !it.board) lineBox.appendChild(W.el('p', { class: 'noscript-note', text: W.t('dec_no_board') }));
      var q = it.qemu, kv = parse(q.line);
      explain.innerHTML = '';
      explain.appendChild(W.el('b', { lang: 'en', text: current + ' = ' + (kv[current] || '') }));
      /* what is said: the field and what it works out to (the offset, the function, the instruction), after what
         changed (another program, the FPGA line); the field's definition only where nothing is computed */
      var site0 = E.sites[it.prog], fi0 = E.fault_insns && E.fault_insns[it.prog], insn = '';
      if (fi0) fi0.lines.forEach(function (l, k) { if (k > 0 && l.indexOf(q.objdump.replace(/^0x/, '') + ':') >= 0) insn = l.replace(/^\s*[0-9a-f]+:\s*/, '').replace(/\s+/g, ' '); });
      var computed = current === 'cause' ? W.causeName(q.cause)
        : current === 'pc' || current === 'code' ? W.t('dec_said_pc', { off: q.offset, a: q.objdump, f: site0 ? site0.symbol : W.t('dec_nosite'), i: insn })
        : current === 'address' && it.diag && it.diag.bounds ? W.t('dec_bounds', { lo: '0x' + it.diag.bounds[0], hi: '0x' + it.diag.bounds[1], a: q.address,
          v: hexn(q.address.replace(/^0x/, '')) >= hexn(it.diag.bounds[0]) && hexn(q.address.replace(/^0x/, '')) < hexn(it.diag.bounds[1]) ? W.t('inside') : W.t('outside') })
        : fieldNote(it, current);
      said.textContent = (lead ? lead + ' ' : '') + current + ' = ' + (kv[current] || '') + ': ' + computed;
      lead = '';
      explain.appendChild(W.el('p', { style: 'margin:.4em 0', text: fieldNote(it, current) }));
      var math = W.el('div', { class: 'math' });
      if (current === 'cause') math.textContent = W.causeName(q.cause);
      if (current === 'pc' || current === 'code') {
        var site = E.sites[it.prog];
        math.innerHTML = '';
        [['pc', q.pc], [W.t('code start'), q.code_lo], [W.t('offset = pc − code start'), q.offset], [W.t('+ link address'), E.link_address],
          [W.t('= address in the disassembly'), q.objdump], [W.t('function'), site ? site.symbol : W.t('dec_nosite')]].forEach(function (r) {
          math.appendChild(W.el('div', { class: 'math-row' }, [W.el('span', { class: 'math-k', text: r[0] }), W.el('b', { class: 'math-v', text: r[1] })]));
        });
      }
      if (current === 'address' && it.diag && it.diag.bounds) {
        var lo = it.diag.bounds[0], hi = it.diag.bounds[1], a = hexn(q.address.replace(/^0x/, ''));
        var inside = a >= hexn(lo) && a < hexn(hi);
        math.textContent = W.t('dec_bounds', { lo: '0x' + lo, hi: '0x' + hi, a: q.address, v: inside ? W.t('inside') : W.t('outside') });
      }
      if (current === 'ra') math.textContent = W.t((E.sites[it.prog] || {}).symbol === 'main' ? 'dec_ra_main' : 'dec_ra_leaf');
      explain.appendChild(math);
      var fi = E.fault_insns && E.fault_insns[it.prog];
      if (fi && (current === 'pc' || current === 'code')) {
        var pre = W.el('pre', { class: 'log', lang: 'en', style: 'margin:10px 0 0;font-size:12px' });
        fi.lines.forEach(function (l, k) {
          var hit = k > 0 && l.indexOf(q.objdump.replace(/^0x/, '') + ':') >= 0;
          /* the refused instruction is a <mark>, so it can be found without its colour */
          pre.appendChild(W.el(hit ? 'mark' : 'span', { class: hit ? 'k-fault fl-hit' : (k === 0 ? 'k-dim' : ''), text: l + '\n' }));
        });
        /* a disassembly header names the nearest label, which may be a local one inside the function */
        var lbl = fi.lines[1] && /<(\.L[^>+]*)>:/.exec(fi.lines[1]);
        if (lbl && E.sites[it.prog]) explain.appendChild(W.el('p', { class: 'cite', style: 'margin:6px 0 0' , text: W.t('dec_label_note', { l: lbl[1], f: E.sites[it.prog].symbol }) }));
        explain.appendChild(W.el('div', { class: 'cite', style: 'margin:8px 0 0' }, [W.t('dec_insn') + ' ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + fi.src, text: fi.src })]));
        explain.appendChild(pre);
      }
    }
    sel.addEventListener('change', function () {
      var it = items[+sel.value];
      lead = W.t('dec_said_prog', { p: it.prog, c: it.qemu.cause, n: W.causeName(it.qemu.cause) });
      render();
    });
    cmp.addEventListener('click', function () {
      comparing = !comparing; cmp.setAttribute('aria-pressed', comparing ? 'true' : 'false'); cmp.classList.toggle('primary', comparing);
      var it = items[+sel.value];
      if (comparing && it.board) {
        var a = parse(it.qemu.line), b = parse(it.board.line), n = 0, same = 0, diff = [];
        FIELDS.forEach(function (k) { if (a[k] === undefined) return; n++; if (a[k] === b[k]) same++; else diff.push(k); });
        lead = W.t('dec_said_cmp', { s: same, n: n, d: diff.join(', ') || W.t('dec_none') });
      } else lead = comparing ? W.t('dec_no_board') : W.t('dec_said_nocmp');
      render();
    });
    render();
  });
})();
