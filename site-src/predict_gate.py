#!/usr/bin/env python3
"""predict_gate.py DOCS: predict first, checked on what the reader sees.

    python site-src/predict_gate.py docs          # build.py runs it after building docs/ (Playwright with Chromium)
    python site-src/predict_gate.py --selftest    # every shape of leak must be caught, and the same text after the
                                                  # prediction must pass

The rule: in reading order (the start page, then Chapters 0 to 5), nothing before program N's prediction may state N's
outcome on any machine. N's prediction is its row of the grid; Exercise 1's program (11) is predicted before the fold
that holds its records. Inside N's own section, before its row, the x86-64 run is the given, so only an ASan or
Capstone outcome counts there.

Each page is rendered in headless Chromium from file:// with no stored state, so the check reads the page as built and
as its scripts draw it: headings and the "On this page" list, every text block (also inside closed folds and quiz
answers, which a reader opens), SVG text, title and aria-label attributes, the text widgets draw from i18n strings,
listings and run logs, and, where a page links a glossary term, that glossary entry. What a reader sees only after
asking for it is not read: a hidden comment's text (shown by its own button), a memory scene's covered machines, the
start page's answers to its three questions (each behind "Show the rule"; since round 7 they show the rule, not a recorded outcome), and the covered sections after a row, which
are wrapped in .pgate and open only when that program is predicted.

A statement about program N is a block that names N (its number, a name only N uses, or, with no number in the block,
a chapter that holds N) and says an outcome (refused, stopped, reported, a cause, ran to the end, ...). Widgets that show
outcomes count for their programs (a replay, a decoder's programs, the matrix, the lifetime timeline, the bounds explorer).
"""
import json
import re
import sys
import tempfile
from pathlib import Path

# The glossary is one click away from every page, so it is read right after the start page, before any prediction.
# labs.html stays out: the labs come after the chapters and show every program's outcome by design (their page says so).
READING = ['index.html', 'glossary.html', 'intro.html', 'spatial.html', 'non-linear.html', 'temporal.html', 'integrity.html', 'compared.html']
PROG_PAGE = {'01': 'spatial.html', '02': 'spatial.html', '03': 'spatial.html', '04': 'non-linear.html', '10': 'non-linear.html',
             '08': 'non-linear.html', '05': 'temporal.html', '06': 'temporal.html', '07': 'temporal.html', '09': 'integrity.html'}
CHAPTER_PAGE = {'0': 'intro.html', '1': 'spatial.html', '2': 'non-linear.html', '3': 'temporal.html', '4': 'integrity.html',
                '5': 'compared.html'}
# a program's heading (p01) or an exercise's (ex1, ex2-more, ex-09); not any id that starts with ex ("exact" is 03's)
EX_OR_PROG = r'p\d\d|ex(?:\d|-)[\w-]*'
EX_PAGES = {'spatial.html', 'non-linear.html', 'temporal.html', 'integrity.html'}
CH5 = 'compared.html'
FAULTING = ['01', '02', '03', '04', '05', '06', '09', '10']
PROG = re.compile(r'(?<![\w.:/#=+−-])(?<!that is )(?<!bytes: )(?<!байт: )(?<!signal )(?<!сигналом )(?<!сигнал )(?<!сигнала )(0[1-9]|1[01])(?![\w./-]|:\S)(?!\s*(?:-?bytes?|bits?|'
                  r'letters?|characters?|min\b|minutes|байт|бит|букв|символ|мин|\+\s*NUL))')
NAMES = {  # names only one program uses
    '01': r'17th byte|buf\[16\]|17-й байт', '02': r'\bgreet\b', '04': r'Xecret', '05': r'\bbob\b|\balice\b|balance',
    '06': r'\bowner2\b', '07': r'saved\s*=\s*local|saved\[0\]', '08': r'is_admin', '09': r'\bforged\b|rebuilt from an integer|восстановленн\w+ из цел',
}
OUT = {
    'en': re.compile(r'refus|\bstop(?:s|ped)?\b|caught|catch|revok|\bfault(?!\s*lines?)|\btrap|cause\s*=?\s*2\d|\bkill|\b139\b|abort|surviv|'
                     r'\bmiss(?:es|ed)?\b|not cover|reach(?:es)? nothing|let\w*\s+(?:it|the\s+\w+)\s+through|\bdetect(?:s|ed)?\b|\breport|'
                     r'crash|SIGSEGV|ran to the end|runs? to the end|exit status|heap-use-after-free|heap-buffer-overflow|go(?:es)? through|went through|'
                     r'unharmed|nothing (?:blocks|stops|checks|catches)|cannot be used|no longer (?:access|be used)|invisible to|'
                     r'stack-use-after-return|stack-buffer-overflow|attempting double-free|is_admin=\d|balance=\d', re.I),
    'ru': re.compile(r'обнаруж\w*|отклон|отказ|остановл|пресек|пресеч|пойма|ловит|отозва|отзыв|проход\w*|прош\w*|ничто не (?:мешает|останавливает)|нельзя использовать|(?<!строк[аиуе] )(?<!строкой )исключени|причин\w*\s*=?\s*2\d|cause\s*=?\s*2\d|'
                     r'аварийн|пропуст|не охватыва|сообщ|в отч[её]т|дош[её]?л\w*\s+до\s+конца|код\w* завершени|SIGSEGV|\b139\b|'
                     r'heap-use-after-free|heap-buffer-overflow|stack-use-after-return|stack-buffer-overflow|attempting double-free|'
                     r'is_admin=\d|balance=\d', re.I),
}
X86 = {'en': re.compile(r'x86|glibc|\bgcc\b|\bclang\b|EDU_SURVIVED|exit status|printed|balance=|is_admin=', re.I),
       'ru': re.compile(r'x86|glibc|\bgcc\b|\bclang\b|EDU_SURVIVED|код\w* завершени|напечата|balance=|is_admin=', re.I)}
CAP = {'en': re.compile(r'Capstone|QEMU|FPGA|ASan|AddressSanitizer|cause|refus|revok|(?<!=)capabilit|bounds|lifetime', re.I),   # copy=capability is 03's output
       'ru': re.compile(r'Capstone|QEMU|FPGA|ASan|AddressSanitizer|причин|cause|отклон|отозв|мандат|границ|времени жизни|время жизни', re.I)}
KINDS = {
    'en': {'01': r'heap (?:buffer )?overflow', '02': r'stack (?:buffer )?overflow', '03': r'off-by-one|off by one|terminating NUL',
           '04': r'another heap object|neighbouring object|index that jumps', '05': r'use[ -]after[ -]free|stale (?:pointer|write|store)',
           '06': r'double[ -]free', '07': r'use[ -]after[ -]return|finished function|function (?:that )?has returned',
           '08': r'intra-object|inside one (?:object|struct)|field of a struct', '09': r'(?:made|rebuilt) from an integer|forged pointer|legal C,? (?:that|which)',
           '10': r'local arrays?|between (?:two )?local'},
    'ru': {'01': r'переполнени\w* (?:буфера )?в куче', '02': r'переполнени\w* (?:буфера )?на стеке', '03': r'на единицу|завершающ\w* NUL',
           '04': r'друг\w* объект\w* в куче|соседн\w* объект|индекс,? который (?:прыгает|перепрыгивает)',
           '05': r'после освобождени|устаревш\w* указател', '06': r'двойн\w* освобождени', '07': r'после возврат|завершивш\w* функци|(?:уже )?вернул\w* управление',
           '08': r'внутри (?:одного )?объект|внутриобъектн|пол\w* структуры', '09': r'из цел\w* числ|корректн\w* C,? котор', '10': r'локальн\w* массив'},
}
CH_REF = {'en': re.compile(r'\bChapters?\s+(\d)((?:\s*(?:,|and|to|or|–)\s*\d)*)'),
          'ru': re.compile(r'(?<![а-яё])[Гг]лав[а-яё]*\s+(\d)((?:\s*(?:,|и|или|–)\s*\d)*)')}

EXTRACT = r'''() => {
  const out = [], seen = new Set();
  const push = (k, t, extra) => { t = (t || '').replace(/\s+/g, ' ').trim(); if (t) out.push(Object.assign({k, t}, extra || {})); };
  push('meta', document.title); push('meta', (document.querySelector('meta[name=description]') || {}).content);
  const BLOCK = 'h1,h2,h3,h4,p,li,td,th,dd,dt,summary,figcaption,caption,pre,.label,.tag,.q,.opt,.reveal,.verdict-word,svg';
  const skip = el => el.closest('script,style,.hid-cmt,.gate-cover,nav.chapters,.lang-slot,footer');
  const vis = el => el.checkVisibility ? el.checkVisibility({visibilityProperty: true}) : el.offsetParent !== null;
  // what covers an element: the programs of every .pgate around it, any .qgate, and the quiz it is part of
  const ex = el => {
    const gates = [];
    // a program's own gate has data-prog; an exercise's one gate lists every program it waits for in data-progs
    for (let g = el.closest('.pgate'); g; g = g.parentElement && g.parentElement.closest('.pgate'))
      (g.getAttribute('data-progs') || g.getAttribute('data-prog') || '').split(',').forEach(p => gates.push(p.trim().slice(0, 2)));
    const q = el.closest('.quiz[data-quiz]');
    return {gated: gates.length > 0, gates, qgated: !!el.closest('.qgate'), inquiz: q ? q.getAttribute('data-quiz') : '', vis: vis(el)};
  };
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_ELEMENT);
  let el;
  while ((el = walker.nextNode())) {
    if (skip(el)) continue;
    const w = el.getAttribute('data-widget');
    if (w) {
      const opts = [...el.querySelectorAll('select option')].map(o => o.textContent.trim());
      // a matrix that covers its rows (Chapter 5) lists the rows on view in data-open
      out.push(Object.assign({k: 'widget', t: w, arg: el.getAttribute('data-arg') || '', opts, open: el.hasAttribute('data-open') ? el.getAttribute('data-open') : null}, ex(el)));
    }
    if (el.matches('h2[id],h3[id]')) out.push({k: 'anchor', t: el.id});
    if (el.matches('.quiz[data-quiz]')) out.push({k: 'quiz', t: el.getAttribute('data-quiz')});
    if (el.matches('a.gl')) out.push(Object.assign({k: 'gloss', t: (el.getAttribute('href') || '').split('#')[1] || ''}, ex(el)));
    for (const a of ['title', 'aria-label', 'alt']) { const v = el.getAttribute(a); if (v && !el.matches('a.prog-ref')) push('attr', v, ex(el)); }
    if (el.matches('.toc a')) { push('toc', el.textContent, {gated: false, vis: true}); continue; }
    if (!el.matches(BLOCK)) {
      // text a script put straight into a div or span, outside any block (a widget's label, a caption)
      if (!el.parentElement || !el.parentElement.closest(BLOCK)) {
        const own = [...el.childNodes].filter(n => n.nodeType === 3).map(n => n.textContent).join(' ');
        push('text', own, ex(el));
      }
      continue;
    }
    if (el.closest('svg') && !el.matches('svg')) continue;
    // the innermost block only (a block that holds other blocks is read through them), but an svg is read whole
    if (!el.matches('svg,pre') && el.querySelector('p,li,td,th,dd,pre,svg,.q,.opt,.reveal,h1,h2,h3,h4')) continue;
    const t = el.matches('svg') ? [...el.querySelectorAll('text,title,desc')].map(n => n.textContent).join(' ') : el.textContent;
    const src = el.matches('pre[data-src]') ? el.getAttribute('data-src') : '';
    const raw = src ? [...el.querySelectorAll('.ln')].map(l => l.textContent).join('\n') : '';
    push(el.matches('h1,h2,h3,h4') ? 'heading' : el.matches('pre') ? 'pre' : 'block', t, Object.assign({src, raw}, ex(el)));
  }
  return out;
}'''


def programs(t, lang, src=''):
    ps = set(PROG.findall(t))
    for n, rx in NAMES.items():
        if re.search(rx, t, re.I):
            ps.add(n)
    if src:
        ps.add(src[:2])
    for m in re.finditer(r'EDU_[A-Z]+:(\d\d)-', t):
        ps.add(m[1])
    if not ps:   # a block with no program named may still point at a program by its kind of bug, or at a chapter's
        # programs, in a sentence that says an outcome
        for s in re.split(r'(?<=[.!?])\s+', t):
            if not OUT[lang].search(s):
                continue
            ps |= chapter_programs(s, lang)
            ps |= {n for n, rx in KINDS[lang].items() if re.search(rx, s, re.I)}
    return ps


def chapter_programs(s, lang):
    """the programs of the chapters a sentence names ("Chapters 2 and 3", "Chapters 1 to 4")"""
    ps = set()
    for m in CH_REF[lang].finditer(s):
        nums = re.findall(r'\d', m[0])
        if '–' in m[0] or ' to ' in m[0]:
            nums = [str(k) for k in range(int(nums[0]), int(nums[-1]) + 1)]
        for c in nums:
            ps |= {n for n, f in PROG_PAGE.items() if f == CHAPTER_PAGE.get(c)}
    return ps


# Sentences the check reads past, each reviewed: it states no outcome of these runs. Two kinds only: the first describes
# how builds lost bugs; the others describe how a tool works in general (ASan's mechanism and documentation, Arm MTE),
# which the course teaches before the first prediction on purpose, so a reader can predict ASan at all.
ALLOW = {
    'en': ['A bug that the compiler has deleted "survives" every checker.',
           'It detects out-of-bounds accesses to heap, stack and global objects that reach the guard bytes it puts around each object, use after free, use after return and double free (How ASan works, below).',
           'Allocation and deallocation both set tags, so MTE also helps detect use after free.',
           "An overflow within one 16-byte granule is not seen, and Android's default mode has a slightly reduced chance of catching a use after free.",
           'The guide also says that MTE "helps detect use-after-free and buffer-overflow bugs" and that its default mode "has a slightly reduced chance to detect use-after-free bugs".',
           'A use after free is reported while the memory is still in quarantine.',
           'An access to a buffer whose function has returned is caught only with the run-time option detect_stack_use_after_return, which is on by default (Linux, clang 18) in the ASan used here.'],
    'ru': ['Ошибка, которую компилятор удалил, «выживает» под любой проверкой.',
           'Обнаруживает выход за границы объектов в куче, на стеке и в глобальных переменных, если обращение задевает защитные байты, которые ASan размещает вокруг каждого объекта, а также использование после освобождения, после возврата и двойное освобождение («Как работает ASan», ниже).',
           'Теги назначаются и при выделении, и при освобождении памяти, поэтому MTE помогает обнаружить и использование после освобождения.',
           'Переполнение внутри одного 16-байтового участка (гранулы) не видно, а в режиме Android по умолчанию вероятность поймать использование после освобождения несколько ниже.',
           'Там же сказано, что MTE «helps detect use-after-free and buffer-overflow bugs» (помогает обнаруживать использование после освобождения и переполнения буфера) и что режим по умолчанию «has a slightly reduced chance to detect use-after-free bugs» (обнаруживает использование после освобождения с несколько меньшей вероятностью).',
           'Использование после освобождения попадает в отчёт, пока память ещё в карантине.',
           'Обращение к буферу функции, которая уже вернула управление, ASan ловит только с параметром времени выполнения detect_stack_use_after_return, который в используемой здесь версии ASan (Linux, clang 18) включён по умолчанию.'],
}


def source_comments(t):
    """a listing says what its comments say: the code itself (a printf of EDU_SURVIVED, say) states no outcome"""
    return ' '.join(re.findall(r'/\*.*?\*/|//[^\n]*', t, re.S))


def statements(items, lang, gloss):
    """(position, programs, class, text) for every item that states an outcome"""
    res = []
    for i, it in enumerate(items):
        k, t = it['k'], it['t']
        if k == 'widget':
            w, arg = t, it.get('arg', '')
            if w in ('replay', 'emu') and arg:
                res.append((i, {arg[:2]}, 'cap', f'widget {w} {arg}'))
            elif w == 'decoder':
                res.append((i, {o[:2] for o in it.get('opts', [])} or set(FAULTING), 'cap', f'widget decoder {arg}'))
            elif w == 'matrix' and it.get('open') is not None:   # rows covered until checked: only the rows on view state
                ps = {x[:2] for x in it['open'].split(',') if x}
                if ps:
                    res.append((i, ps, 'cap', f'widget {w} (rows on view: {",".join(sorted(ps))})'))
            elif w in ('matrix', 'splice', 'grader'):   # the grader loads a recorded log, every program's fault on view
                res.append((i, set(PROG_PAGE), 'cap', f'widget {w}'))
            elif w == 'timeline':
                res.append((i, {'05'}, 'cap', 'widget timeline'))
            elif w == 'lab':
                res.append((i, {'04'}, 'cap', 'widget lab'))
            continue
        if k == 'gloss':
            t = gloss.get(t, '')
            if not t:
                continue
            k = 'glossary'
        if k == 'anchor':
            continue
        if it.get('src'):
            t = source_comments(it.get('raw', t))
        for a in ALLOW[lang]:
            t = t.replace(a, ' ')
        if not OUT[lang].search(t):
            continue
        ps = programs(t, lang, it.get('src', ''))
        if not ps:
            continue
        cls = 'cap' if CAP[lang].search(t) else 'x86'   # an outcome with no ASan or Capstone word is the x86-64 run's
        res.append((i, ps, cls, f'{k}: {t[:120]}'))
    return res


def check(stream, lang, gloss):
    """stream: [(page, item)] in reading order. Returns the leaks: (page, program, what)."""
    items = [it for _, it in stream]
    points, starts, quizzes = {}, {}, {}
    for i, it in enumerate(items):
        if it['k'] == 'quiz':
            m = re.fullmatch(r'q(\d\d)-x86', it['t'])
            if m:
                quizzes[m[1]] = i
        if it['k'] == 'widget' and it['t'] == 'predict' and it.get('arg'):
            points.setdefault(it['arg'][:2], i)
        if it['k'] == 'anchor':
            m = re.fullmatch(r'p(\d\d)', it['t'])
            if m:
                starts.setdefault(m[1], i)
            if it['t'] == 'ex1':
                starts['11'] = i
                for j in range(i + 1, len(items)):
                    if items[j]['k'] == 'block' and items[j]['t'].startswith(('The records', 'Записи', 'Протокол')):
                        points['11'] = j
                        break
    # a program's zone: from its row to the next program's or exercise's heading; there an ASan or Capstone outcome
    # must be in a covered section (.pgate), so a reader still sees it only after predicting
    zone_end = {}
    for n, pt in points.items():
        zone_end[n] = next((j for j in range(pt + 1, len(items)) if items[j]['k'] == 'anchor'
                            and re.fullmatch(EX_OR_PROG, items[j]['t'])), len(items))
    # an exercise in Chapters 1 to 4, from its heading to the next program's or exercise's heading: an ASan or Capstone
    # outcome of program N there must be covered by N's own .pgate (a reader may come straight to it from the chapter's
    # contents), and hidden on a fresh load
    in_ex, cur = {}, None
    for i, it in enumerate(items):
        if it['k'] == 'anchor' and re.fullmatch(EX_OR_PROG, it['t']):
            cur = it['t'] if it['t'].startswith('ex') and stream[i][0] in EX_PAGES else None
        if i and stream[i][0] != stream[i - 1][0]:
            cur = None
        if cur:
            in_ex[i] = cur
    leaks = []
    for i, ps, cls, what in statements(items, lang, gloss):
        # Chapter 5 is one click away in the nav and holds the grid of every program, so a reader may arrive there having
        # predicted nothing: every ASan or Capstone outcome of program N on it must be in a gate that lists N, hidden on
        # a fresh load (the matrix covers its own rows)
        if stream[i][0] == CH5 and cls == 'cap':
            for n in sorted(ps - {'11'}):
                if n not in items[i].get('gates', []) or items[i].get('vis'):
                    leaks.append((stream[i][0], n, f'Chapter 5, reachable from the nav: not covered by a gate that lists {n}: ' + what))
        if i in in_ex and cls == 'cap':
            for n in sorted(ps - {'11'}):
                if n not in items[i].get('gates', []) or items[i].get('vis'):
                    leaks.append((stream[i][0], n, f'in exercise {in_ex[i]}, not covered by {n}\'s own gate: ' + what))
        # N's x86-64 quiz asks for the x86-64 outcome: between the quiz and N's row, that outcome is covered by the
        # quiz (.qgate) until it is answered
        for n in sorted(ps):
            qi, pt = quizzes.get(n), points.get(n)
            if qi is not None and pt is not None and qi < i < pt and items[i].get('inquiz') != f'q{n}-x86' \
                    and (not items[i].get('qgated') or items[i].get('vis')):
                leaks.append((stream[i][0], n, 'after its x86-64 quiz, not covered until it is answered: ' + what))
        for n in sorted(ps):
            pt = points.get(n)
            if pt is not None and pt <= i < zone_end[n] and cls == 'cap' and n != '11' and (not items[i].get('gated') or items[i].get('vis')):
                leaks.append((stream[i][0], n, ('visible although covered' if items[i].get('gated') else 'not covered') + ' after the row: ' + what))
        for n in sorted(ps):
            pt = points.get(n)
            if pt is None:
                if n != '11':
                    leaks.append((stream[i][0], n, 'no prediction point for this program: ' + what))
                continue
            st = starts.get(n, pt)
            if i < st or (i < pt and cls == 'cap'):
                leaks.append((stream[i][0], n, what))
    missing = sorted(set(PROG_PAGE) - set(points))
    if missing:
        leaks.append(('-', ','.join(missing), 'no prediction row'))
    return leaks


def render(docs, lang, browser):
    base = Path(docs).resolve() / ('' if lang == 'en' else lang)
    ctx = browser.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto((base / 'glossary.html').as_uri())
    gloss = pg.evaluate("() => Object.fromEntries([...document.querySelectorAll('dt[id]')].map(dt => [dt.id, (dt.nextElementSibling || {}).textContent || '']))")
    stream = []
    for f in READING:
        pg.goto((base / f).as_uri())
        pg.wait_for_timeout(250)
        stream += [(f, it) for it in pg.evaluate(EXTRACT)]
    ctx.close()
    if errs:
        raise SystemExit(f'predict_gate: page errors while rendering {lang}: {errs[:2]}')
    return stream, gloss


SELFTEST = {   # shape: each must be caught before the row, and pass after the program's sections
    'contents list alone': '<nav class="toc"><a href="#x">07 · not stopped on Capstone</a></nav>',
    'heading alone': '<h3 id="x">07 · not stopped on Capstone</h3>',
    'kind name, no number': '<p>On Capstone a use after return is not stopped.</p>',
    'image alt text': '<p><img alt="07: not stopped on Capstone" src="x.png"></p>',
    'i18n string a script draws': '<div id="w"></div><script>window.EDU={i18n:{s:"Program 07 is not stopped on Capstone."}};'
                                  'document.getElementById("w").textContent=EDU.i18n.s</script>',
    'svg text': '<svg><text>07: Capstone lets it through</text></svg>',
    'chapter reference': '<p>Chapter 3 shows the bug Capstone does not stop: it is not stopped.</p>',
    'glossary entry linked': '<p>See <a class="gl" href="glossary.html#lifetime">lifetime</a>.</p>',
    'quiz answer': '<div class="quiz"><div class="reveal" hidden><p>07 was not stopped on Capstone.</p></div></div>',
    'chapter goals list': ('<div class="cg"><h2 class="cg-h">After this chapter you can</h2>'
                           '<ul><li>explain why Capstone does not stop a use after return;</li></ul></div>'),
}
# A chapter's goals sit under its header, above its first question (build.py, objectives.json): one that names an outcome
# must be caught there, and one that names only a skill must pass.
GOALS_LEAK = SELFTEST['chapter goals list']
GOALS_OK = GOALS_LEAK.replace('explain why Capstone does not stop a use after return;',
                              'tell use after free, double free and use after return apart by what the stale pointer points to;')


def selftest(browser):
    ok = True
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        # the glossary is a page in the reading order (right after the start page): neutral, except where a case puts
        # an outcome in it
        GL_OUT, GL_OK = 'On Capstone program 07 is not stopped.', 'The period during which an object may be used.'
        row = '<h2 id="p07">07</h2><p>x86-64 printed EDU_SURVIVED.</p><div data-widget="predict" data-arg="07-use-after-return"></div>'
        rows_all = ''.join(f'<div data-widget="predict" data-arg="{n}-x"></div>' for n in PROG_PAGE if n != '07')
        cases = [(name, leak, placed, want) for name, leak in SELFTEST.items() for placed, want in (('before', True), ('after', False))]
        cases += [('the glossary page itself states an outcome', '', 'glossary', True),
                  ('outcome right under the row, not covered', '<p>07 is not stopped on Capstone.</p>', 'zone', True),
                  ('outcome under the row, in .pgate but visible', '<div class="pgate"><p>07 is not stopped on Capstone.</p></div>', 'zone', True),
                  ('outcome under the row, covered and hidden', '<div class="pgate"><div hidden><p>07 is not stopped on Capstone.</p></div></div>', 'zone', False),
                  ('exercise, not covered', '<p>07 is not stopped on Capstone.</p>', 'exercise', True),
                  ('exercise, covered by another program', '<div class="pgate" data-prog="05-x"><div hidden><p>07 is not stopped on Capstone.</p></div></div>', 'exercise', True),
                  ('exercise, covered by its own program', '<div class="pgate" data-prog="05-x"><div class="pgate" data-prog="07-x"><div hidden><p>07 is not stopped on Capstone.</p></div></div></div>', 'exercise', False),
                  ('exercise, one gate listing other programs', '<div class="pgate xgate" data-progs="05-x,06-x"><div hidden><p>07 is not stopped on Capstone.</p></div></div>', 'exercise', True),
                  ('exercise, one gate listing its program', '<div class="pgate xgate" data-progs="05-x,07-x"><div hidden><p>07 is not stopped on Capstone.</p></div></div>', 'exercise', False),
                  ('Chapter 5, not covered', '<p>07 is not stopped on Capstone.</p>', 'ch5', True),
                  ('Chapter 5, covered by a gate listing other programs', '<div class="pgate xgate" data-progs="05-x,06-x"><div hidden><p>07 is not stopped on Capstone.</p></div></div>', 'ch5', True),
                  ('Chapter 5, in a gate listing it but visible', '<div class="pgate xgate" data-progs="05-x,07-x"><p>07 is not stopped on Capstone.</p></div>', 'ch5', True),
                  ('Chapter 5, covered by a gate listing it', '<div class="pgate xgate" data-progs="05-x,07-x"><div hidden><p>07 is not stopped on Capstone.</p></div></div>', 'ch5', False),
                  ('Chapter 5, the grader with its recorded log, not covered', '<div data-widget="grader"></div>', 'ch5', True),
                  ('Chapter 5, the grader covered by a gate listing 07 and 09', '<div class="pgate xgate" data-progs="07-x,09-x"><div hidden><div data-widget="grader"></div></div></div>', 'ch5', False),
                  ('Chapter 5, text inside a widget: the matrix\'s old label for its legal-C row', '<div data-widget="matrix" data-arg="cover" data-open=""><table><tr><td>Legal C that Capstone refuses (not a memory error)</td></tr></table></div>', 'ch5', True),
                  ('Chapter 5, text inside a widget: the neutral label', '<div data-widget="matrix" data-arg="cover" data-open=""><table><tr><td>Legal C (not a memory error; not counted in the tallies)</td></tr></table></div>', 'ch5', False),
                  ('Chapter 5, a matrix with every row on view', '<div data-widget="matrix" data-arg="cover" data-open="05-x,07-x"></div>', 'ch5', True),
                  ('Chapter 5, a matrix with 07\'s row covered', '<div data-widget="matrix" data-arg="cover" data-open="05-x"></div>', 'ch5', False),
                  ('chapter goals at the top of the chapter, naming an outcome', GOALS_LEAK, 'top', True),
                  ('chapter goals at the top of the chapter, naming a skill', GOALS_OK, 'top', False),
                  ('x86 answer after its quiz, not covered', '<p>07 on x86-64 printed EDU_SURVIVED.</p>', 'quiz', True),
                  ('x86 answer after its quiz, covered by it', '<div class="qgate"><div hidden><p>07 on x86-64 printed EDU_SURVIVED.</p></div></div>', 'quiz', False)]
        for name, leak, placed, want in cases:
            pages = {f: '<!doctype html><body><main>' for f in READING}
            pages['index.html'] += rows_all.replace('"07-x"', '"--"')
            if placed == 'before':
                pages['intro.html'] += leak
                pages['temporal.html'] += row
            elif placed == 'top':   # the chapter's goals, under its header, before its first program
                pages['temporal.html'] += leak + row
            elif placed == 'zone':
                pages['temporal.html'] += row + leak
            elif placed == 'exercise':
                pages['temporal.html'] += row + '<h2 id="ex2">Exercise 2</h2>' + leak
            elif placed == 'ch5':
                pages['temporal.html'] += row
                pages['compared.html'] += leak
            elif placed == 'quiz':
                pages['temporal.html'] += ('<h2 id="p07">07</h2><div class="quiz" data-quiz="q07-x86"><div class="reveal" hidden><p>07 on '
                                           'x86-64 printed EDU_SURVIVED.</p></div></div>' + leak + row[len('<h2 id="p07">07</h2>'):])
            else:   # after the program's zone (the next program's heading ends it)
                pages['temporal.html'] += row + '<h2 id="p08">08</h2>' + leak
            gl_out = placed == 'glossary' or (name == 'glossary entry linked' and placed == 'before')
            pages['glossary.html'] = '<!doctype html><body><main><dl><dt id="lifetime">lifetime</dt><dd>' + (GL_OUT if gl_out else GL_OK) + '</dd></dl>'
            for f, h in pages.items():
                (d / f).write_text(h + '</main></body>')
            stream, gloss = render(d, 'en', browser)
            got = [x for x in check(stream, 'en', gloss) if x[1] in ('07', '09')]   # the cases name 07; the legal-C label names 09 by its kind
            good = bool(got) == want
            ok &= good
            print(f'selftest {"ok  " if good else "FAIL"} {name}, {placed}: {"caught" if got else "quiet"}')
    return ok


def main():
    from playwright.sync_api import sync_playwright
    with sync_playwright() as p:
        b = p.chromium.launch()
        if sys.argv[1:] == ['--selftest']:
            ok = selftest(b)
            b.close()
            return 0 if ok else 1
        if not selftest(b):
            b.close()
            print('predict_gate: the selftest failed, so the check proves nothing')
            return 2
        args = sys.argv[1:]
        langs = ['en', 'ru']
        if '--langs' in args:   # the languages the build made: each one built is checked, none is skipped silently
            i = args.index('--langs')
            langs = args[i + 1].split(',')
            del args[i:i + 2]
        docs = args[0] if args else 'docs'
        bad, n = [], {}
        for lang in langs:
            stream, gloss = render(docs, lang, b)
            n[lang] = len(statements([it for _, it in stream], lang, gloss))
            seen = ' '.join(it['t'] for _, it in stream)
            stale = [s for s in ALLOW[lang] if s not in seen]
            if stale:   # an allowed sentence that is gone (reworded) must leave the list, so the list cannot widen unseen
                bad.append((lang, '-', '-', f'allowed sentence not on the pages: {stale[0][:80]}'))
            bad += [(lang,) + x for x in check(stream, lang, gloss)]
        b.close()
    for x in bad:
        print('LEAK', ' | '.join(x))
    print(f'predict_gate ({",".join(langs)}): {n.get("en")} EN and {n.get("ru")} RU outcome statements on what the reader sees, {len(bad)} before '
          f'their prediction or uncovered after it; selftest: {len(SELFTEST)} shapes caught before the row and quiet after the '
          f'program\'s sections, uncovered outcomes under a row, in an exercise, after an x86-64 quiz and anywhere in Chapter 5 caught and covered ones quiet')
    return 1 if bad else 0


if __name__ == '__main__':
    raise SystemExit(main())
