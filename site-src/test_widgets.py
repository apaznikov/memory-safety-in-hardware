#!/usr/bin/env python3
"""test_widgets.py: drive every widget on every page in headless Chromium and check it against the records.

    python3 -m http.server -d docs 8765 &   # the fonts load only over http
    python3 site-src/test_widgets.py [http://127.0.0.1:8765]        # English
    python3 site-src/test_widgets.py http://127.0.0.1:8765/ru       # Russian

Fails (exit 1) on any console error, any widget that did not mount, or any widget whose result disagrees with
docs/data.js. The expected values are read from the data the build wrote, never typed here.
"""
import json
import sys
from pathlib import Path

from playwright.sync_api import sync_playwright

sys.path.insert(0, str(Path(__file__).resolve().parent))
import machine_model as MM   # noqa: E402  the Python twin of js/machine.js

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8765').rstrip('/')
PAGES = ['index.html', 'intro.html', 'bugs.html', 'under-the-hood.html', 'hardware.html', 'limits.html', 'asan.html', 'machine.html',
         'exercises.html', 'instructors.html', 'glossary.html']
fails = []


def check(cond, what):
    print(('ok    ' if cond else 'FAIL  ') + what)
    if not cond:
        fails.append(what)


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        for name in PAGES:
            pg = ctx.new_page()
            errs = []
            pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
            pg.on('pageerror', lambda e: errs.append(str(e)))
            pg.goto(f'{BASE}/{name}')
            pg.wait_for_timeout(300)
            E = pg.evaluate('window.EDU')
            board = bool(E['board'])
            I = E['i18n']   # expected words come from the page's own language
            widgets = pg.eval_on_selector_all('.w[data-widget]', 'ws => ws.map(w => [w.dataset.widget, w.dataset.arg, w.classList.contains("is-live")])')
            for kind, arg, live in widgets:
                if kind == 'splice' and not board:
                    continue
                check(live, f'{name}: widget {kind} {arg or ""} mounted')
            # replays: the last step shows the recorded outcome
            for kind, arg, live in widgets:
                if kind != 'replay' or not live:
                    continue
                w = pg.locator(f'#replay-{arg}')
                n = len(E['scenarios'][arg]['steps'])
                first = I['step_n'].replace('{n}', '1').replace('{of}', str(n)).upper()
                check(first in w.locator('.narr').inner_text().upper(), f'{name}: replay {arg} opens on step 1')
                for _ in range(n):
                    w.locator('.controls .btn').nth(2).click(force=True)
                f = E['qemu']['programs'][arg]['faults']
                stamp = w.locator('.svg-stamp .st-num')
                if f:
                    check(stamp.count() == 1 and stamp.text_content() == str(f[0]['cause']), f'{name}: replay {arg} ends refused, cause {f[0]["cause"]}')
                else:
                    check(stamp.count() == 0, f'{name}: replay {arg} ends with no refusal (recorded: survived)')
                w.locator('.controls .btn').nth(0).click()
                want = I['step_n'].replace('{n}', str(n - 1)).replace('{of}', str(n)).upper()
                check(want in w.locator('.narr').inner_text().upper(), f'{name}: replay {arg} steps back')
            # quizzes: answering reveals the explanation
            qs = pg.locator('.quiz[data-quiz]')
            NEW = {'intro.html': ['q-intro-kind'], 'under-the-hood.html': ['q-uth-shrink'], 'exercises.html': ['q-ex3-bounds', 'q-ex3-kept']}
            ids = [qs.nth(i).get_attribute('data-quiz') for i in range(qs.count())]
            for qid in NEW.get(name, []):
                check(qid in ids, f'{name}: quiz {qid} is on the page')
            for i in range(qs.count()):
                q = qs.nth(i)
                # a quiz may sit in a folded answer (Exercise 3 asks about its records only after you open them)
                q.evaluate("q => { for (let d = q.parentElement.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }")
                first = q.locator('.opt').first
                right = first.get_attribute('data-right') == '1'
                first.click()
                check(q.locator('.reveal').is_visible(), f'{name}: quiz {q.get_attribute("data-quiz")} reveals')
                word = q.locator('.verdict-word').inner_text()
                check(word.startswith(I['q_right'] if right else I['q_wrong']), f'{name}: quiz {q.get_attribute("data-quiz")} names the first option {"right" if right else "wrong"}')
                if i == 0:
                    q.locator('.quiz-retry').click()
                    check(q.locator('.reveal').is_hidden() and q.locator('.opt[aria-disabled=true]').count() == 0,
                          f'{name}: quiz {q.get_attribute("data-quiz")} can be tried again')
                    q.locator('.opt').first.click()
            if name == 'exercises.html':
                sel = pg.locator('#grader-pick')
                want = {'qemu': 'ALL PASS', 'board': 'ALL PASS', 'noready': 'FAIL', 'cause': 'FAIL', 'control': 'VOID'}
                for opt, verdict in want.items():
                    if opt == 'board' and not board:
                        continue
                    sel.select_option(opt)
                    pg.locator('[data-widget=grader] .btn.primary').click()
                    pg.wait_for_timeout(100)
                    got = pg.locator('[data-widget=grader] .verdict .tag').first.inner_text()
                    check(got == verdict, f'grader on "{opt}" reads {verdict} (got {got})')
            if name == 'hardware.html':
                d = pg.locator('[data-widget=decoder]').first
                for prog, fl in [(k, v['faults'][0]) for k, v in E['qemu']['programs'].items() if v['faults']]:
                    d.locator('select').select_option(label=prog)
                    d.locator('.fl button.k-pc').first.click()
                    math = d.locator('.explain .math').inner_text()
                    site = E['sites'].get(prog, {}).get('symbol', '')
                    check(fl['objdump'] in math and site in math, f'decoder {prog}: pc -> {fl["objdump"]} in {site}')
            if name == 'asan.html':
                # the matrix: memory errors first, legal C (09) after the band; † on 7 cells; every program link lands
                progs = pg.eval_on_selector_all('[data-widget=matrix] table.matrix tr', 'trs => trs.map(t => t.classList.contains("group") ? "band" : (t.querySelector(".prog a") || {}).textContent || "")')
                progs = [x for x in progs if x]
                legal = [r['prog'] for r in E['matrix'] if r['kind'] != 'memory-error']
                check(progs.index('band') == len(progs) - 1 - len(legal) and progs[progs.index('band') + 1:] == legal,
                      f'matrix: memory errors first, then the band, then {legal} (got {progs})')
                daggers = pg.locator('[data-widget=matrix] table.matrix sup.dep').count()
                check(daggers == 7, f'matrix: 7 cells marked † (x86-64 02 08, ASan 04 05 07 08 10; got {daggers})')
                hrefs = pg.eval_on_selector_all('[data-widget=matrix] td.prog a', 'as => as.map(a => a.getAttribute("href"))')
                for h in hrefs:
                    page, _, frag = h.partition('#')
                    q = ctx.new_page()
                    q.goto(f'{BASE}/{page or name}')
                    q.wait_for_timeout(200)
                    check(q.locator('#' + frag).count() == 1, f'matrix link {h} lands on an element')
                    q.close()
                truth = {f"{r['prog']}:{j}": r['cells'][j]['kind'] for r in E['matrix'] if r['kind'] == 'memory-error'
                         for j in range(3) if r['cells'][j] and r['cells'][j]['kind'] in ('caught', 'missed')}
                pg.evaluate('t => localStorage.setItem("edu-predictions", JSON.stringify(t))', truth)
                pg.reload()
                pg.wait_for_timeout(300)
                want = len(truth) - pg.locator('[data-widget=matrix] table.matrix tr td:not(.cap-col) sup.dep, [data-widget=matrix] table.matrix tr td.cap-col:nth-child(4) sup.dep').count()
                score = pg.locator('[data-widget=matrix] .score b').inner_text()
                check(want == 20 and score.startswith('20') and score.count('20') == 2, f'matrix: the recorded outcomes as predictions score 20 of 20 (got "{score}", {want} scored)')
                pg.evaluate('() => localStorage.removeItem("edu-predictions")')
                pg.reload()
                pg.wait_for_timeout(300)
                lab = pg.locator('[data-widget=lab]')
                sc = E['scenarios']['04-overflow-into-neighbour']
                dist = sc['objects'][2]['lo'] - sc['objects'][0]['lo']
                for idx, cap_refused in [(0, False), (15, False), (16, True), (dist, True)]:
                    lab.locator('input[type=range]').fill(str(idx))
                    tags = lab.locator('.capcard .tag').all_inner_texts()
                    check((I['refused'] in tags[2]) == cap_refused, f'lab a[{idx}]: Capstone {"refuses" if cap_refused else "allows"}')
            if name == 'bugs.html':
                cells = pg.locator('[data-widget=predict] .pcell')
                check(cells.count() == 27, f'prediction grid has 27 cells (got {cells.count()})')
                cells.first.click()
                check(pg.evaluate("JSON.parse(localStorage.getItem('edu-predictions'))") is not None, 'a prediction is saved')
                check(pg.locator('button.hid-cmt[data-kind=quiz]').count() == 0, 'answering a quiz shows the comments hidden for it')
                hid = pg.locator('button.hid-cmt')
                n_hid = hid.count()
                check(n_hid >= 1, f'bugs.html: {n_hid} hidden comments')
                hid.first.click()
                check(pg.locator('button.hid-cmt').count() == n_hid - 1, 'a hidden comment shows on click')
            if name == 'index.html':
                btns = pg.locator('.access-btn')
                for k in range(btns.count()):
                    btns.nth(k).click()
                    show = pg.locator('.sheet-caption .btn')
                    if show.count():
                        check(pg.locator('.sheet .svg-stamp .st-num').text_content() == '?', f'hero access {k} asks before it shows')
                        show.click()
                last = E['qemu']['programs']['09-forged-pointer']['faults'][0]['cause']
                check(pg.locator('.sheet .svg-stamp .st-num').count() == 1 and pg.locator('.sheet .svg-stamp .st-num').text_content() == str(last), f'hero ends on a refusal stamp, cause {last}')
            if name == 'under-the-hood.html':
                tl = pg.locator('[data-widget=timeline]')
                first = I['step_n'].replace('{n}', '1').replace('{of}', '5').upper()
                check(first in tl.locator('.narr').inner_text().upper(), 'timeline opens on event 1')
                tl.locator('input[type=range]').fill('4')
                for label, needle in [('Capstone · QEMU', I['revoked_word']), ('x86-64', 'balance=1000000'), ('x86-64 + ASan', 'heap-use-after-free')]:
                    tl.get_by_role('tab', name=label, exact=True).click()
                    check(needle in tl.locator('.narr').inner_text(), f'timeline on {label}: {needle}')
            if name == 'machine.html':
                test_machine(pg, E, I)
            pg.locator('.theme-btn').click()
            th = pg.evaluate('document.documentElement.getAttribute("data-theme")')
            check(th in ('light', 'dark'), f'{name}: theme toggle sets {th}')
            check(not errs, f'{name}: no console errors {errs[:2]}')
            pg.close()
        # the machine at phone width: nothing wider than the screen
        ctx = b.new_context(viewport={'width': 390, 'height': 844})
        pg = ctx.new_page()
        pg.goto(f'{BASE}/machine.html')
        pg.wait_for_timeout(300)
        pg.select_option('.mc-pick', '05-use-after-free')
        pg.locator('.mc-side .btn').nth(2).click()
        sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
        check(sw[0] <= sw[1], f'machine.html at 390 px: no horizontal page scroll (scrollWidth {sw[0]})')
        ctx.close()
        test_nav(b)
        b.close()
    print(f'{len(fails)} failure(s)')
    return 1 if fails else 0


TAG = {'stopped': 'caught', 'missed': 'missed', 'clean': 'done', 'unknown': 'limit'}


def test_machine(pg, E, I):
    """The capability machine: the JavaScript engine must agree with machine_model.py, which the build checked against
    the records, on every preset and vector; the page must show each preset's verdicts and run a program typed in."""
    shipped = [(p['program'], p['code']) for p in E['machine']['presets']]
    check(shipped == [(p['program'], p['code']) for p in MM.PRESETS], 'machine: data.js ships machine_model.PRESETS')
    progs = [(p['program'], p['code'], True) for p in MM.PRESETS] + list(MM.VECTORS) + [(v['name'], v['code'], True) for v in MM.VARIANTS]
    bad = []
    for name, code, shrink in progs:
        want = json.loads(json.dumps(MM.signature(MM.run(code, shrink))))
        got = pg.evaluate('([c, s]) => Machine.signature(Machine.run(c, s))', [code, shrink])
        if got != want:
            bad.append(name)
    check(not bad, f'machine: the JS engine agrees with machine_model.py on {len(progs)} programs (differ: {bad[:5]})')
    w = pg.locator('[data-widget=machine]')
    for pre in MM.PRESETS:
        res = MM.run(pre['code'])['result']
        w.locator('.mc-pick').select_option(pre['program'])
        w.locator('.mc-side .btn').nth(2).click()
        tags = w.locator('.mc-lane-head .tag')
        cls = [tags.nth(k).get_attribute('class').split()[-1] for k in range(3)]
        want = [TAG[res[k]['verdict']] for k in MM.MACHINES]
        check(cls == want, f'machine: {pre["program"]} ends {want} on x86-64, ASan, Capstone (got {cls})')
        agree = w.locator('.mc-agree.yes').count()
        check(agree == 3, f'machine: {pre["program"]} agrees with its record on 3 machines (got {agree})')
    # a program typed in: no recorded column, a verdict on every machine
    w.locator('.mc-bar .btn').click()
    w.locator('textarea.mc-code').fill("call f {\n  char buf[16]\n  p = buf\n}\np[0] = 'X'")
    w.locator('.mc-editor .btn.primary').click()
    w.locator('.mc-side .btn').nth(2).click()
    cls = [w.locator('.mc-lane-head .tag').nth(k).get_attribute('class').split()[-1] for k in range(3)]
    check(cls == ['missed', 'caught', 'missed'], f'machine: a typed use after return: ASan alone stops it (got {cls})')
    check(w.locator('.mc-pick').input_value() == '' and w.locator('.mc-agree').count() == 0,
          'machine: a typed program is "your program", with no recorded column')
    check(w.locator('.mc-lane .prov.model').count() == 3, 'machine: every lane is labelled model')
    w.locator('textarea.mc-code').fill('p = malloc(16)\np[0] == 1')
    w.locator('.mc-editor .btn.primary').click()
    check(w.locator('.mc-err').is_visible() and I['mc_err_line'].replace('{line}', '2') in w.locator('.mc-err').inner_text(),
          'machine: a syntax error names its line')
    # the previous program's lanes and verdicts must go, not stay drawn under the error (.mc-lanes sets display: flex)
    gone = [w.locator(s).bounding_box() for s in ('.mc-lanes', '.mc-verdicts')]
    check(all(g is None or g['height'] == 0 for g in gone), f'machine: after a syntax error no lanes or verdicts are drawn ({gone})')
    # Run sits above the text, and the draft survives a reload (this browser only)
    order = pg.evaluate('''() => { const r = document.querySelector('.mc-editor .btn.primary'), t = document.querySelector('textarea.mc-code');
                                   return !!(r.compareDocumentPosition(t) & Node.DOCUMENT_POSITION_FOLLOWING); }''')
    check(order, 'machine: the Run button comes before the program text')
    mine = "p = malloc(8)\np[8] = 'Q'"
    w.locator('textarea.mc-code').fill(mine)
    pg.reload()
    pg.wait_for_timeout(300)
    w = pg.locator('[data-widget=machine]')
    check(w.locator('textarea.mc-code').input_value() == mine and w.locator('.mc-pick').input_value() == '',
          'machine: a typed program is still there after a reload')
    pg.evaluate("() => localStorage.removeItem('edu-machine-program')")
    pg.reload()
    pg.wait_for_timeout(300)
    w = pg.locator('[data-widget=machine]')
    check(w.locator('.mc-pick').input_value() == MM.PRESETS[0]['program'], 'machine: with nothing stored it opens on program 01')
    # the live region names every machine whose state changes, and each memory strip has its contents in words
    w.locator('.mc-pick').select_option('05-use-after-free')
    stop = next(s for s in MM.run(MM.PRESETS[4]['code'])['steps'] if s['machines']['cap']['status'])
    for _ in range(MM.run(MM.PRESETS[4]['code'])['steps'].index(stop)):
        w.locator('.mc-side .btn').nth(1).click()
    said = w.locator('.mc-narr .sr-only').inner_text()
    cause = I['mc_s_cause'].split('{')[0].strip()
    check(cause in said and 'heap-use-after-free' in said, f'machine: the live region says what each machine did at the stop ({said[:120]})')
    label = w.locator('.mc-cap svg').get_attribute('aria-label')
    check('alias' in label and 'b' in label and '0x' in label, f'machine: the Capstone strip describes its memory ({label[:100]})')
    # legal C reads the same on every machine (09)
    w.locator('.mc-pick').select_option('09-forged-pointer')
    w.locator('.mc-side .btn').nth(2).click()
    check(w.locator('.mc-x86 .mc-lane-head .tag').inner_text() == I['mc_v_legal'], 'machine: 09 on x86-64 reads "' + I['mc_v_legal'] + '"')
    # stepping onto the last step keeps the keyboard focus on a control
    w.locator('.mc-pick').select_option('01-heap-overflow')
    nxt = w.locator('.mc-side .btn').nth(1)
    nxt.focus()
    for _ in range(len(MM.run(MM.PRESETS[0]['code'])['steps'])):
        pg.keyboard.press('Enter')
    check(pg.evaluate('document.activeElement !== document.body'), 'machine: focus stays on a control at the last step')
    # the stack-narrowing assumption: off, program 10 no longer agrees with its record on Capstone
    w.locator('.mc-pick').select_option('10-overflow-between-locals')
    w.locator('.mc-check input').uncheck()
    w.locator('.mc-side .btn').nth(2).click()
    check(w.locator('.mc-agree.no').count() == 1, 'machine: with narrowing off, 10 differs from its record on one machine')
    w.locator('.mc-check input').check()
    # keyboard: the arrow keys step
    w.locator('.mc-pick').select_option('01-heap-overflow')
    w.locator('.mc-listing').focus()
    pg.keyboard.press('ArrowRight')
    check(w.locator('.mc-side .mono').inner_text().startswith('2 /'), 'machine: ArrowRight steps forward')


def test_nav(b):
    """The header: the lab is in the bar, between Chapters 5 and 6 in the pager, and the bar never hides a link it lays
    out (its scrollbar is invisible, so clipping would be silent)."""
    for width in (1081, 1240, 1241, 1440, 1920):
        ctx = b.new_context(viewport={'width': width, 'height': 800})
        pg = ctx.new_page()
        pg.goto(f'{BASE}/machine.html')
        pg.wait_for_timeout(200)
        n = pg.evaluate('''() => { const c = document.querySelector('.chapters');
                                   return [c.scrollWidth, c.clientWidth, !!c.querySelector('a[data-page="machine.html"]')]; }''')
        check(n[0] <= n[1] + 1 and n[2], f'nav at {width} px: the lab link is in the bar and nothing is clipped ({n[0]} > {n[1]})'
              if n[0] > n[1] + 1 else f'nav at {width} px: the lab link is in the bar and nothing is clipped')
        ctx.close()
    ctx = b.new_context()
    pg = ctx.new_page()
    pg.goto(f'{BASE}/asan.html')
    check(pg.locator('.pager .next').get_attribute('href') == 'machine.html', 'pager: Chapter 5 leads to the lab')
    pg.goto(f'{BASE}/machine.html')
    check(pg.locator('.pager .next').get_attribute('href') == 'exercises.html', 'pager: the lab leads to Chapter 6')
    ctx.close()


if __name__ == '__main__':
    raise SystemExit(main())
