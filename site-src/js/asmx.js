/* asmx.js: the hot loop of program 01, as compiled for three machines, instruction by instruction. Hover a tile for
   what it does. The instructions and their counts come from the recorded disassembly. */
(function () {
  'use strict';
  var W = window.W;
  /* Which instructions are ASan's check: the shadow-memory lookup before each store (rdi = the address, rdx = its
     shadow byte) and the branch to the report. Everything else is the loop itself. */
  function kind(m, ins, loopStart) {
    var op = ins.split(' ')[0];
    if ((m === 'capstone' && op === 'sb') || (op === 'mov' && /BYTE PTR \[[^\]]+\],0x41/.test(ins))) return 'mem';
    if (m !== 'asan') return '';
    if (/^j/.test(op)) return parseInt(ins.split(' ')[1], 16) === parseInt(loopStart, 16) ? '' : 'check';
    if (/\b(rdi|rdx|edx|dl)\b/.test(ins)) return 'check';
    return '';
  }
  function explain(m, ins, k) {
    var op = ins.split(' ')[0], key = 'ins_' + op + (m === 'asan' && k === 'check' && op === 'jne' ? '_asan' : '');
    var t = W.t(key);
    return t === key ? W.t('ins_other') : t;
  }
  /* a number in the page's language: Russian writes the decimal comma (1,38) */
  function dec(v) { return document.documentElement.lang === 'ru' ? String(v).replace('.', ',') : String(v); }
  W.register('strips', function (root) {
    var A = W.EDU.asm;
    var f = W.shell(root, W.t('st_title'), W.t('st_foot'));
    var box = W.el('div', { class: 'strips' });
    [['x86', 'm_x86'], ['asan', 'm_asan'], ['capstone', 'm_cap']].forEach(function (m) {
      var L = A[m[0]];
      var tiles = W.el('div', { class: 'tiles', role: 'list', lang: 'en' }), bar = W.el('div', { class: 'insbar', role: 'img' });
      var nCheck = 0, nStore = 0, ops = {};
      L.insns.forEach(function (ins) {
        var k = kind(m[0], ins, L.start), tile = W.el('span', { class: 'tile ' + k, role: 'listitem' });
        /* check and store differ by colour on screen; a screen reader hears the kind first */
        if (k) tile.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t(k === 'check' ? 'sr_check' : 'sr_store') + ' ' }));
        tile.appendChild(document.createTextNode(ins));
        if (k === 'check') nCheck++; if (k === 'mem') nStore++;
        W.tip(tile, function () { return '<b>' + ins.replace(/</g, '&lt;') + '</b><br>' + explain(m[0], ins, k); });
        tiles.appendChild(tile);
        bar.appendChild(W.el('i', { class: k || 'loop' }));
        var op = ins.split(' ')[0] + (k === 'check' && /^j/.test(ins) ? W.t(' (check)') : '');
        ops[op] = explain(m[0], ins, k);
      });
      bar.setAttribute('aria-label', W.t('st_bar', { n: L.insns.length, s: nStore, c: nCheck }));
      var expl = W.el('dl', { class: 'opdefs' });
      Object.keys(ops).forEach(function (op) { expl.appendChild(W.el('dt', { text: op })); expl.appendChild(W.el('dd', { text: ops[op] })); });
      box.appendChild(W.el('div', { class: 'strip' }, [
        W.el('div', { class: 'name' }, [W.t(m[1]), W.el('small', { text: W.t('st_counts', { n: L.insns.length, s: L.stores.length, p: dec(L.per_byte) }) })]),
        bar,
        W.el('details', null, [W.el('summary', { text: W.t('st_show') }), tiles, expl]),
        W.el('div', { class: 'cite', style: 'margin:6px 0 0' }, [W.t('record') + ': ', W.el('a', { href: 'https://github.com/apaznikov/memory-safety-in-hardware/blob/main/' + L.src, text: L.src })])]));
    });
    f.body.appendChild(box);
    f.body.appendChild(W.el('div', { class: 'legend' }, [
      W.el('span', null, [W.el('i', { class: 'sw acc' }), W.t('st_store')]),
      W.el('span', null, [W.el('i', { class: 'sw chk' }), W.t('st_check')])]));
  });
  W.register('asmx', function () { /* reserved */ });
})();
