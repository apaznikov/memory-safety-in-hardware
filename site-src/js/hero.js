/* hero.js: the start page's capability. Try four accesses through one pointer; each result is a recorded one. */
(function () {
  'use strict';
  var W = window.W, M = window.MemStrip;

  W.register('hero', function (root) {
    var E = W.EDU, sc = E.scenarios['01-heap-overflow'];
    var lo = sc.objects[0].lo, hi = sc.objects[0].hi;
    var forged = E.qemu.programs['08-forged-pointer'];
    var forgedCause = forged && forged.faults.length ? forged.faults[0].cause : null;
    var uaf = E.qemu.programs['02-use-after-free'];
    var uafCause = uaf && uaf.faults.length ? uaf.faults[0].cause : null;
    var oob = E.qemu.programs['01-heap-overflow'].faults[0].cause;
    var acts = [
      { id: 'in', label: 'p[15] = \'A\'', st: { caps: [cap('p', 'valid')], written: [[hi - 1, hi, 'A']], probe: { addr: hi - 1, ok: true } },
        say: W.t('hero_in'), from: '01-heap-overflow' },
      { id: 'out', label: 'p[16] = \'A\'', st: { caps: [cap('p', 'valid')], probe: { addr: hi, ok: false, cause: oob } },
        say: W.t('hero_out'), from: '01-heap-overflow' }
    ];
    if (uafCause) acts.push({ id: 'free', label: 'free(p); p[0] = \'A\'', st: { caps: [cap('p', 'revoked')], objstate: 'freed', probe: { addr: lo, ok: false, cause: uafCause } },
      say: W.t('hero_free'), from: '02-use-after-free' });
    if (forgedCause) acts.push({ id: 'forge', label: 'p = (char *)addr; p[0] = \'A\'', st: { caps: [], probe: { addr: lo, ok: false, cause: forgedCause } },
      say: W.t('hero_forge'), from: '08-forged-pointer' });
    function cap(n, state) { return { name: n, lo: lo, hi: hi, prov: 'rec', state: state }; }

    var box = W.el('div', { class: 'w-shell', style: 'padding:18px' });
    box.appendChild(W.el('div', { class: 'w-title', style: 'margin-bottom:6px' }, [W.el('span', { class: 'dot' }), W.t('hero_title')]));
    box.appendChild(W.el('p', { style: 'font-size:.92rem;color:var(--ink-2);margin:0 0 10px', text: W.t('hero_intro') }));
    var mem = W.el('div', { class: 'mem' });
    var res = W.el('div', { class: 'verdict', 'aria-live': 'polite', style: 'min-height:64px' });
    var btns = W.el('div', { style: 'display:flex;flex-wrap:wrap;gap:8px;margin:10px 0' });
    var view = { view: [lo, hi + 6], objects: [{ label: 'p = malloc(16)', lo: lo, hi: hi, prov: 'rec' }], relative: false };
    acts.forEach(function (a) {
      var b = W.el('button', { class: 'btn mono', type: 'button', style: 'font-family:JetBrains Mono,monospace;font-size:.8rem', text: a.label });
      b.addEventListener('click', function () { pick(a, b); });
      btns.appendChild(b); a.btn = b;
    });
    box.appendChild(btns); box.appendChild(mem); box.appendChild(res);
    root.appendChild(box);
    function pick(a, b) {
      acts.forEach(function (x) { x.btn.setAttribute('aria-pressed', x === a ? 'true' : 'false'); x.btn.classList.toggle('primary', x === a); });
      mem.innerHTML = ''; mem.appendChild(M.draw(view, a.st)); W.focusScroll(mem);
      res.innerHTML = '';
      if (a.st.probe.ok) res.appendChild(W.el('span', { class: 'tag done', text: W.t('allowed') }));
      else res.appendChild(W.stamp(a.st.probe.cause, true));
      res.appendChild(W.el('span', { style: 'flex:1;min-width:200px;font-size:.92rem' }, [a.say + ' ', W.el('a', { href: W.replayHref(a.from), text: W.t('see_run', { p: a.from }) })]));
    }
    pick(acts[1], acts[1].btn);
  });
})();
