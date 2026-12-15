/* splice.js: how the FPGA board's console interleaves kernel lines with a program's output, and how a reader
   untangles them (the grader's unsplice rule). */
(function () {
  'use strict';
  var W = window.W;
  var KLINE = /\[\s*\d+\.\d+\] [^\n]*/g;

  W.register('splice', function (root) {
    var raw = W.EDU.board_raw;
    if (!raw) { root.appendChild(W.el('p', { class: 'noscript-note', text: W.t('sp_pending') })); return; }
    var progs = [], re = /EDU_BEGIN:(\S+)/g, m;
    while ((m = re.exec(raw))) progs.push(m[1]);
    var withSplice = progs.filter(function (p) { return /EDU_READY:[^\n]*\[\s*\d+\.\d+\]/.test(segment(p)); });
    var list = withSplice.length ? withSplice : progs;
    var f = W.shell(root, W.t('sp_title'), W.t('sp_foot'));
    var mode = 'raw', prog = list[0];
    var pre = W.el('pre', { class: 'log', lang: 'en' });
    var sel = W.el('select', { id: 'sp-pick' });
    list.forEach(function (p) { sel.appendChild(W.el('option', { value: p, text: p })); });
    f.body.appendChild(W.el('div', { class: 'controls', style: 'margin:0 0 10px' }, [
      W.el('label', { for: 'sp-pick', text: W.t('sp_pick') }), sel,
      W.seg([{ id: 'raw', label: W.t('sp_raw') }, { id: 'clean', label: W.t('sp_clean') }], mode, function (x) { mode = x; render(); }, W.t('sp_view'), pre)]));
    f.body.appendChild(pre);
    sel.addEventListener('change', function () { prog = sel.value; render(); });
    function segment(p) {
      var s = raw.indexOf('EDU_BEGIN:' + p + '\n'), e = raw.indexOf('EDU_BEGIN:', s + 10);
      if (s < 0) return '';
      return raw.slice(s, e < 0 ? raw.indexOf('EDU_DONE') : e);
    }
    function render() {
      var seg = segment(prog), shown = mode === 'raw' ? seg : window.EduGrader.unsplice(seg);
      pre.innerHTML = '';
      var last = 0, k;
      KLINE.lastIndex = 0;
      while ((k = KLINE.exec(shown))) {
        pre.appendChild(document.createTextNode(shown.slice(last, k.index)));
        var midline = k.index > 0 && shown[k.index - 1] !== '\n';
        /* the highlight is visual: a screen reader hears where the spliced kernel text starts and ends */
        var sp = W.el('span', { class: midline ? 'k-fault' : 'k-dim', style: midline ? 'background:var(--refuse-soft);border-radius:3px' : '' });
        if (midline) sp.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('sp_sr_open') }));
        sp.appendChild(document.createTextNode(k[0]));
        if (midline) sp.appendChild(W.el('span', { class: 'sr-only', lang: document.documentElement.lang, text: W.t('sp_sr_close') }));
        pre.appendChild(sp);
        last = k.index + k[0].length;
      }
      pre.appendChild(document.createTextNode(shown.slice(last)));
    }
    render();
  });
})();
