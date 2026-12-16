/* quiz.js: predict, then reveal. The answer opens only after you commit to one option; "Try again" clears it. */
(function () {
  'use strict';
  var W = window.W;
  function init() {
    var answers = W.store.get('quiz', {});
    document.querySelectorAll('.quiz[data-quiz]').forEach(function (q) {
      var id = q.getAttribute('data-quiz'), opts = Array.prototype.slice.call(q.querySelectorAll('.opt'));
      var reveal = q.querySelector('.reveal'), word = q.querySelector('.verdict-word');
      /* the options are named by their question, not by a generic "Your prediction" */
      var qText = q.querySelector('.q'), group = q.querySelector('.opts');
      if (qText && group) {
        qText.id = qText.id || 'q-' + id;
        group.setAttribute('aria-labelledby', qText.id);
        group.removeAttribute('aria-label');
      }
      /* the answer is focused when it opens, which a screen reader reads: it is not also a live region (it was read
         twice), and "Try again" sits after it, not inside what is read */
      reveal.removeAttribute('aria-live');
      var retry = W.el('button', { type: 'button', class: 'btn quiz-retry', hidden: true, text: W.t('q_retry') });
      reveal.parentNode.insertBefore(retry, reveal.nextSibling);
      q.classList.add('is-live');
      function show(idx, save) {
        var rightKey = '';
        opts.forEach(function (o, i) {
          o.setAttribute('aria-pressed', i === idx ? 'true' : 'false');
          o.classList.toggle('right', o.getAttribute('data-right') === '1');
          o.classList.toggle('wrong', i === idx && o.getAttribute('data-right') !== '1');
          /* a wrong pick is named in words: on this site a cross means "stopped", not "wrong" */
          if (i === idx && o.getAttribute('data-right') !== '1') o.setAttribute('data-mark', W.t('q_your_pick')); else o.removeAttribute('data-mark');
          o.setAttribute('aria-disabled', 'true');
          if (o.getAttribute('data-right') === '1') rightKey = o.querySelector('.key').textContent;
        });
        word.textContent = (opts[idx].getAttribute('data-right') === '1' ? W.t('q_right') : W.t('q_wrong')) + ' ' + W.t('q_answer_is', { k: rightKey });
        reveal.hidden = false; retry.hidden = false;
        reveal.setAttribute('tabindex', '-1');
        if (save) reveal.focus();
        if (save) { answers[id] = idx; W.store.set('quiz', answers); }
      }
      function reset() {
        opts.forEach(function (o) {
          o.setAttribute('aria-pressed', 'false');
          o.classList.remove('right', 'wrong');
          o.removeAttribute('data-mark');
          o.removeAttribute('aria-disabled');
        });
        word.textContent = '';
        reveal.hidden = true; retry.hidden = true;
        delete answers[id]; W.store.set('quiz', answers);
        if (opts[0]) opts[0].focus();
      }
      opts.forEach(function (o, i) { o.addEventListener('click', function () { if (o.getAttribute('aria-disabled') !== 'true') show(i, true); }); });
      retry.addEventListener('click', reset);
      if (answers[id] !== undefined && opts[answers[id]]) show(answers[id], false);
    });
  }
  if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', init); else init();
})();
