/* quiz.js: predict, then reveal. The answer opens only after you commit to one option. */
(function () {
  'use strict';
  var W = window.W;
  function init() {
    var answers = W.store.get('quiz', {});
    document.querySelectorAll('.quiz[data-quiz]').forEach(function (q) {
      var id = q.getAttribute('data-quiz'), opts = Array.prototype.slice.call(q.querySelectorAll('.opt'));
      var reveal = q.querySelector('.reveal'), word = q.querySelector('.verdict-word');
      q.classList.add('is-live');
      function show(idx, save) {
        var rightKey = '';
        opts.forEach(function (o, i) {
          o.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
          o.classList.toggle('right', o.getAttribute('data-right') === '1');
          o.classList.toggle('wrong', i === idx && o.getAttribute('data-right') !== '1');
          o.setAttribute('aria-disabled', 'true');
          if (o.getAttribute('data-right') === '1') rightKey = o.querySelector('.key').textContent;
        });
        word.textContent = (opts[idx].getAttribute('data-right') === '1' ? W.t('q_right') : W.t('q_wrong')) + ' ' + W.t('q_answer_is', { k: rightKey });
        reveal.hidden = false;
        reveal.setAttribute('tabindex', '-1');
        if (save) reveal.focus();
        if (save) { answers[id] = idx; W.store.set('quiz', answers); }
      }
      opts.forEach(function (o, i) { o.addEventListener('click', function () { if (o.getAttribute('aria-disabled') !== 'true') show(i, true); }); });
      if (answers[id] !== undefined && opts[answers[id]]) show(answers[id], false);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
