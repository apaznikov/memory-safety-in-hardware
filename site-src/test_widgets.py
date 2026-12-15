#!/usr/bin/env python3
"""test_widgets.py: drive every widget on every page in headless Chromium and check it against the records.

    python3 -m http.server -d docs 8765 &   # the fonts load only over http
    python3 site-src/test_widgets.py [http://127.0.0.1:8765]        # English
    python3 site-src/test_widgets.py http://127.0.0.1:8765/ru       # Russian

Fails (exit 1) on any console error, any widget that did not mount, or any widget whose result disagrees with
docs/data.js. The expected values are read from the data the build wrote, never typed here.
"""
import json
import re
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
            # Exercise 3's program is offered nowhere before Exercise 3's records, and there only inside their fold
            early = pg.locator('[data-arg="11-over-read"], option[value="11-over-read"]').count()
            if name != 'exercises.html':
                check(early == 0, f'{name}: 11-over-read is not offered (got {early})')
            else:
                test_emu_ex3(pg, E, I)
            if name == 'hardware.html':
                test_emu(pg, E, I)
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
        test_resume(b)
        test_scene(b)
        b.close()
    print(f'{len(fails)} failure(s)')
    return 1 if fails else 0


TAG = {'stopped': 'caught', 'missed': 'missed', 'clean': 'done', 'unknown': 'limit'}


def emu_run(pg, w, prog=None, arg=None):
    """Pick a program, type an argument, press Run, wait for the result; returns the result's text."""
    n = int(w.get_attribute('data-runs') or 0)
    if prog:
        w.locator('select.emu-pick').select_option(prog)
    if arg is not None:
        w.locator('input.emu-arg').fill(arg)
    w.locator('.emu-form .btn.primary').click()
    pg.wait_for_function('([el, n]) => +(el.getAttribute("data-runs") || 0) > n', arg=[w.element_handle(), n], timeout=30000)
    return w.locator('.emu-result').inner_text()


def test_emu(pg, E, I):
    w = pg.locator('[data-widget=emu]')
    check(w.count() == 1, 'hardware: one emulator panel')
    opts = w.locator('select.emu-pick option').evaluate_all('os => os.map(o => o.value)')
    check(sorted(opts) == sorted(E['emu']['programs']) and len(opts) == 19, f'emulator: the picker offers the 19 programs of the run ({len(opts)})')
    said = w.locator('[role=status]')
    check(said.inner_text() == '' and said.get_attribute('aria-live') == 'polite', 'emulator: the live region is polite and empty before a run')
    # 01 as recorded: refused with cause 28 at the record's pc offset and address, and the page says it matches
    rec = E['emu']['records']['01-heap-overflow']['faults'][0]
    out = emu_run(pg, w, '01-heap-overflow', '')
    line = w.locator('pre.log .k-fault').inner_text()
    pc, lo = (int(re.search(rf'{k}=(0x[0-9a-f]+)', line)[1], 16) for k in ('pc', 'code'))
    check(f'cause={rec["cause"]} ' in line and f'address={rec["address"]} ' in line and hex(pc - lo) == rec['offset'] and rec['cause'] == 28,
          f'emulator 01 as recorded: cause 28, offset {rec["offset"]}, address {rec["address"]} ({line[:90]})')
    check(line.startswith('capstone: fault ') and 'pid=' not in line, 'emulator: the fault line is in the course\'s form, with no process id')
    check(w.locator('.emu-verdict .prov.emu').inner_text().lower() == I['emulated'].lower() and w.locator('.emu-claim .prov.rec').count() == 1
          and I['emu_match'] in out, 'emulator 01 as recorded: EMULATED, and it matches the record')
    check('01' in said.inner_text() and '28' in said.inner_text(), f'emulator: Run announces the result ({said.inner_text()})')
    check('sb a1, 0x0(a2)' in out and w.locator('.emu-facts dd').count() == 3, 'emulator 01: the refused instruction and the capability are shown')
    # 01-fixed as recorded: exit 0
    out = emu_run(pg, w, '01-heap-overflow-fixed')
    check(w.locator('.emu-verdict .tag.done').count() == 1 and 'exit status 0' in out and w.locator('.emu-claim .prov.rec').count() == 1,
          'emulator 01-fixed: exit status 0, matches the record')
    # 01 with argument 16: survives, emulated, and no claim about a record
    out = emu_run(pg, w, '01-heap-overflow', '16')
    check('EDU_SURVIVED:01-heap-overflow' in out and 'exit status 0' in out and w.locator('.emu-claim .prov').count() == 0
          and I['emu_noclaim'] in out and w.locator('.emu-verdict .prov.emu').count() == 1,
          'emulator 01 with "16": survives, EMULATED, no record claim')
    # the instruction limit is its own outcome (the tests lower the limit; the page never sets it)
    w.evaluate('el => el.setAttribute("data-max-insns", "2000")')
    out = emu_run(pg, w, '01-heap-overflow', '')
    w.evaluate('el => el.removeAttribute("data-max-insns")')
    check(w.locator('.emu-verdict .tag.limit').inner_text() == I['emu_v_limit'] and w.locator('.emu-claim').count() == 0
          and 'exit status' not in out, f'emulator: a run past the instruction limit reads "{I["emu_v_limit"]}"')
    # keyboard: the Run button works from the keyboard
    w.locator('select.emu-pick').select_option('09-forged-pointer')
    w.locator('.emu-form .btn.primary').focus()
    n = int(w.get_attribute('data-runs'))
    pg.keyboard.press('Enter')
    pg.wait_for_function('([el, n]) => +el.getAttribute("data-runs") > n', arg=[w.element_handle(), n], timeout=30000)
    check('cause=24' in w.locator('pre.log').inner_text() and not w.locator('.emu-field:has(input.emu-arg)').is_visible(),
          'emulator: Enter on Run runs 09 (cause 24); 09 has no argument field')


def test_emu_ex3(pg, E, I):
    w = pg.locator('[data-widget=emu][data-arg="11-over-read"]')
    check(w.count() == 1, 'exercises: Exercise 3 has the emulator for 11-over-read')
    # on a fresh load (the quizzes above opened every fold): inside Exercise 3's closed fold, between #ex3 and #ex4
    fresh = pg.context.new_page()
    fresh.goto(pg.url)
    fresh.wait_for_timeout(300)
    folded = fresh.locator('[data-widget=emu][data-arg="11-over-read"]').evaluate(
        "el => { const d = el.closest('details'), a = document.getElementById('ex3'), b = document.getElementById('ex4');"
        " return !!d && !d.open && !!(a.compareDocumentPosition(el) & 4) && !!(el.compareDocumentPosition(b) & 4); }")
    fresh.close()
    check(folded, 'exercises: the 11-over-read panel is inside a closed fold of Exercise 3')
    w.evaluate("el => { for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }")
    out = emu_run(pg, w)
    rec = E['emu']['records']['11-over-read']['faults'][0]
    check(f'address={rec["address"]}' in out and 'cause=28' in out and w.locator('.emu-claim .prov.rec').count() == 1,
          'exercises: 11-over-read emulated as recorded: cause 28, matches the record')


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


def test_resume(b):
    """Continue where you left off: a page left mid-way offers a bar that jumps to the section and focuses its heading;
    the start page's first button continues from the page read last; nothing without saved progress; the progress
    survives the storage migration (schema 3) and is named in the page's own language."""
    other = BASE[:-3] if BASE.endswith('/ru') else BASE + '/ru'
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    E = pg.evaluate('window.EDU')
    I = E['i18n']
    start = I['resume_start'].split('{')[0]
    pages = {p['file']: p for p in E['pages']}

    def label(page, sid):
        return dict(map(tuple, pages[page]['sections']))[sid]

    def reset(to='index.html'):
        pg.goto(f'{BASE}/{to}')
        pg.evaluate('() => localStorage.clear()')

    # no saved progress: no bar, and the start page keeps its own button
    reset()
    pg.goto(f'{BASE}/under-the-hood.html')
    pg.wait_for_timeout(200)
    check(pg.locator('.resume-bar').count() == 0, 'resume: no bar without saved progress')
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    primary = pg.locator('main .actions .btn.primary')
    check(not primary.inner_text().startswith(start) and primary.get_attribute('href') == 'intro.html',
          f'resume: the start page keeps "{primary.inner_text()}" without saved progress')
    # a round trip: read to a section in the other language, come back here, and continue there
    pg.goto(f'{other}/under-the-hood.html')
    pg.wait_for_timeout(200)
    pg.evaluate("() => document.getElementById('stack-bounds').scrollIntoView()")
    pg.mouse.wheel(0, 40)
    pg.wait_for_timeout(300)
    on = pg.evaluate("() => (document.querySelector('.toc a.on') || {getAttribute: () => '#'}).getAttribute('href').slice(1)")
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('edu-resume') || 'null')")
    got = saved and saved['pages'].get('under-the-hood.html', {}).get('id')
    check(on and got == on, f'resume: scrolling records the section the contents list marks ({got} vs {on})')
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    text, href = primary.inner_text(), primary.get_attribute('href')
    want = label('under-the-hood.html', on)
    check(text.startswith(start) and want in text and href == f'under-the-hood.html#{on}',
          f'resume: the start page continues at Chapter 2 · {want} ({text!r}, {href})')
    pg.goto(f'{BASE}/under-the-hood.html')
    pg.wait_for_timeout(300)
    bar = pg.locator('.resume-bar')
    check(bar.count() == 1 and want in bar.inner_text(), f'resume: the page offers to continue at {want}')
    check(pg.evaluate('window.scrollY') < 5, 'resume: the page does not scroll by itself')
    live = pg.evaluate("() => { const b = document.querySelector('.resume-bar'); return !!b && (b.closest('[aria-live]') !== null || !!b.querySelector('[aria-live],[role=status],[role=alert]') || /status|alert/.test(b.getAttribute('role') || '')); }")
    check(not live, 'resume: the bar announces nothing on load (no live region)')
    check(bar.locator('button.resume-go').count() == 1 and bar.locator('button.resume-x').get_attribute('aria-label') == I['resume_dismiss'],
          'resume: the bar is two buttons, continue and a named dismiss')
    bar.locator('button.resume-go').focus()
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(1200)
    focus = pg.evaluate('document.activeElement && document.activeElement.id')
    top = pg.evaluate(f"() => document.getElementById('{on}').getBoundingClientRect().top")
    check(focus == on and 0 <= top < 200, f'resume: the jump lands on the heading and focuses it (focus {focus}, top {top:.0f})')
    check(pg.locator('.resume-bar').count() == 0, 'resume: the bar goes once used')
    # seeded progress survives the migration from an earlier version (no schema yet), and dismissing it sticks
    reset()
    pg.evaluate("() => { localStorage.setItem('edu-quiz', '{}'); localStorage.setItem('edu-resume', JSON.stringify({pages: {'hardware.html': {id: 'uaf', i: 3, n: 9, done: false, t: Date.now()}}})); }")
    pg.goto(f'{BASE}/hardware.html')
    pg.wait_for_timeout(300)
    bar = pg.locator('.resume-bar')
    check(bar.count() == 1 and label('hardware.html', 'uaf') in bar.inner_text() and pg.evaluate("localStorage.getItem('edu-schema')") == '3',
          'resume: progress saved before the migration to schema 3 still offers its bar')
    bar.locator('button.resume-x').click()
    check(pg.locator('.resume-bar').count() == 0 and pg.evaluate("document.activeElement.tagName") == 'H1', 'resume: dismiss removes the bar and focuses the title')
    pg.goto(f'{BASE}/hardware.html')
    pg.wait_for_timeout(200)
    check(pg.locator('.resume-bar').count() == 0, 'resume: a dismissed bar stays dismissed')
    # no bar when the reader arrives at a section, at the first section, or after reading to the end
    for entry, url, what in [({'id': 'uaf', 'i': 3, 'n': 9, 'done': False}, 'hardware.html#heap', 'a link to a section'),
                             ({'id': 'heap', 'i': 0, 'n': 9, 'done': False}, 'hardware.html', 'the first section'),
                             ({'id': 'uaf', 'i': 3, 'n': 9, 'done': True}, 'hardware.html', 'a page read to the end')]:
        reset()
        pg.evaluate('e => localStorage.setItem("edu-resume", JSON.stringify({pages: {"hardware.html": Object.assign(e, {t: Date.now()})}}))', entry)
        pg.goto(f'{BASE}/{url}')
        pg.wait_for_timeout(200)
        check(pg.locator('.resume-bar').count() == 0, f'resume: no bar for {what}')
    # arriving at a section (a #link) and scrolling within it records that section
    reset()
    pg.goto(f'{BASE}/hardware.html#uaf')
    pg.wait_for_timeout(300)
    pg.mouse.wheel(0, 40)
    pg.wait_for_timeout(300)
    got = pg.evaluate("() => ((JSON.parse(localStorage.getItem('edu-resume') || 'null') || {pages: {}}).pages['hardware.html'] || {}).id")
    check(got == 'uaf', f'resume: a page opened at #uaf and scrolled within it records uaf (got {got})')
    pg.evaluate('e => localStorage.setItem("edu-resume", JSON.stringify({pages: {"hardware.html": Object.assign(e, {t: Date.now()})}}))',
                {'id': 'uaf', 'i': 3, 'n': 9, 'done': True})
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    nxt = pages['limits.html']
    check(primary.get_attribute('href') == 'limits.html' and nxt['title'] in primary.inner_text(),
          f'resume: after Chapter 3 read to the end, the start page continues with Chapter 4 ({primary.inner_text()!r})')
    check(not errs, f'resume: no page errors {errs[:2]}')
    ctx.close()
    # a phone: the bar fits the screen
    ctx = b.new_context(viewport={'width': 390, 'height': 844})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/index.html')
    pg.evaluate("() => localStorage.setItem('edu-resume', JSON.stringify({pages: {'limits.html': {id: 'return', i: 2, n: 8, done: false, t: Date.now()}}}))")
    pg.goto(f'{BASE}/limits.html')
    pg.wait_for_timeout(300)
    box = pg.locator('.resume-bar').bounding_box()
    sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
    check(box is not None and box['x'] >= 0 and box['x'] + box['width'] <= 390 and sw[0] <= sw[1],
          f'resume: at 390 px the bar fits and the page does not scroll sideways ({box}, {sw})')
    ctx.close()


def test_scene(b):
    """The memory scene in Chapter 1 (program 01): folded until q01-x86 is answered, ASan and Capstone covered until the
    grid has 01's predictions for them, and then, for every n from 1 to 40, the verdict and the place each machine stops
    are the Python model's (machine_model.py, which the build checks against the records). At the recorded n every
    machine is marked recorded and agrees with the record in data.js; anywhere else, model."""
    P, SEL = '01-heap-overflow', '[data-widget=scene]'
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    E = pg.evaluate('window.EDU')
    I = E['i18n']
    w = pg.locator(SEL)
    leak_js = """w => { const out = [w.textContent];
        w.querySelectorAll('*').forEach(e => { for (const a of e.attributes) out.push(a.value); }); return out.join(' | '); }"""
    def leaks():
        t = w.evaluate(leak_js)
        words = ['heap-buffer-overflow', I['refused'], I['sc_reported'], I['sc_stamp_cause'].split(' {')[0], I['sc_r_rz'],
                 I['sc_cap_lbl'].split(' [')[0], I['m_asan'] + ':', I['m_cap'] + ':']
        return [x for x in words if x in t]
    check(w.evaluate('w => w.classList.contains("is-live") && w.classList.contains("scene-closed")'), 'scene: folded until q01-x86 is answered')
    check(w.locator('.sc-row').count() == 0 and not leaks(), f'scene: folded, it says nothing about any machine ({leaks()})')
    pg.locator('.quiz[data-quiz="q01-x86"] .opt[data-right="1"]').click()
    pg.wait_for_timeout(200)
    check(not w.evaluate('w => w.classList.contains("scene-closed")'), 'scene: answering q01-x86 opens it')
    check(w.locator('button.sc-row').count() == 1 and w.locator('.sc-row.covered').count() == 2, 'scene: open, only x86-64 is shown; ASan and Capstone are covered')
    check(not leaks(), f'scene: covered, nothing names the outcome on ASan or Capstone ({leaks()})')
    check(I['sc_h_end'].upper() in w.locator('.sc-narr .stepno').inner_text().upper(), 'scene: with reduced motion it opens on the end state, not playing')
    cells = pg.locator('[data-widget=predict] .pcell')
    cells.nth(1).click()
    check(w.locator('button.sc-row').count() == 1, 'scene: one of the two predictions is not enough')
    cells.nth(2).click()
    pg.wait_for_timeout(100)
    check(w.locator('button.sc-row').count() == 3, 'scene: with 01 predicted for ASan and Capstone, all three machines are shown')
    check(len(leaks()) >= 4, f'scene: the leak check fires once they are shown (positive control: {leaks()})')
    code = next(p['code'] for p in E['machine']['presets'] if p['program'] == P)
    recN = int(E['qemu']['programs'][P]['ready'].split('writing ')[1].split()[0])
    TAGS = {'stopped': 'caught', 'missed': 'missed', 'clean': 'done', 'unknown': 'limit'}
    bad, outcomes = [], {}
    for n in range(1, 41):
        w.locator('input[type=range]').fill(str(n))
        r = MM.run(code.replace(f'i < {recN}', f'i < {n}'))
        got = w.evaluate("""w => [...w.querySelectorAll('button.sc-row')].map(b => [b.dataset.m, b.querySelector('.tag').className.replace('tag ', ''),
            b.querySelector('.tag').textContent, b.querySelector('.prov').classList.contains('rec')])""")
        for m, cls, text, rec in got:
            res = r['result'][m]
            acc = [a for s_ in r['steps'] for a in s_['machines'][m]['access']]
            base = r['steps'][0]['machines'][m]['vars']['p']['a']
            want = TAGS[res['verdict']]
            stop = next((a['addr'] - base for a in acc if not a['ok']), None)
            if cls != want or (stop is not None and f'buf+{stop}' not in text) or rec != (n == recN):
                bad.append((n, m, cls, want, text, stop, rec))
            outcomes[(n, m)] = (cls, stop)
    check(not bad, f'scene: for n = 1..40 every machine\'s verdict, stop and provenance follow the model ({bad[:3]})')
    check(outcomes[(16, 'x86')][0] == 'done' and outcomes[(17, 'x86')][0] == 'missed' and outcomes[(25, 'x86')][0] == 'limit',
          'scene: the slider changes the outcome (x86-64 at n = 16, 17, 25)')
    # the recorded n: every machine recorded, and the model's stop is where the record says
    w.locator(f'.sc-tick[data-n="{recN}"]').click()
    asan_off = next(int(l.split('located ')[1].split()[0]) + int(l.split('-byte region')[0].split()[-1])
                    for l in E['asan'][P]['head'] if 'bytes after' in l)
    d = E['qemu']['programs'][P]['diag'][0]
    cap_off = int(d['addr'], 16) - int(d['bounds'][0], 16)
    x86_rec = E['x86'][P]['status'] == 0 and bool(E['x86'][P]['survived'])
    check(w.locator('button.sc-row .prov.rec').count() == 3, f'scene: n = {recN} is recorded on all three machines')
    # the badge belongs to the outcome: before the loop and inside buf there is no RECORDED
    tr = w.locator('.sc-transport .btn')
    for _ in range(60):
        if tr.nth(1).get_attribute('aria-disabled') == 'true':
            break
        tr.nth(1).click()
    at0 = w.locator('button.sc-row .prov.rec').count()
    for _ in range(6):
        tr.nth(2).click()
    mid = w.locator('button.sc-row .prov.rec').count()
    check(at0 == 0 and mid == 0 and w.locator('.sc-narr .stepno').text_content().strip() == 'i = 5',
          f'scene: at n = {recN}, no RECORDED badge before the loop or at i = 5 (got {at0}, {mid})')
    # keyboard: Step pressed to the end keeps the focus on a control of the scene
    tr.nth(2).focus()
    for _ in range(40):
        pg.keyboard.press('Enter')
    check(w.evaluate('w => w.contains(document.activeElement) && document.activeElement.tagName === "BUTTON"'),
          'scene: focus stays on a control at the last step')
    check(w.locator('button.sc-row .prov.rec').count() == 3, f'scene: at the end of n = {recN} the badges are back')
    check(outcomes[(recN, 'asan')] == ('caught', asan_off) and outcomes[(recN, 'cap')] == ('caught', cap_off)
          and outcomes[(recN, 'x86')][0] == ('missed' if x86_rec else 'caught'),
          f'scene: n = {recN} matches the records (ASan at buf+{asan_off}, Capstone at buf+{cap_off}, x86-64 survived: {x86_rec})')
    # n = 25 on x86-64: the store lands on the next block's size field, model, and the model stops there
    w.locator('.sc-tick[data-n="25"]').click()
    w.locator('button.sc-row[data-m="x86"]').click()
    hit = w.locator('.sc-svg .cell.sc-hit')
    check(hit.count() == 1 and 'sc-c-next' in (hit.get_attribute('class') or '') and w.locator('.sc-svg .sc-hit-txt').text_content() == 'A',
          'scene: n = 25 on x86-64 draws byte 24 written into the next block\'s size field')
    check(w.locator('button.sc-row[data-m="x86"] .prov.model').count() == 1 and w.locator('button.sc-row .prov.rec').count() == 0,
          'scene: n = 25 is model on every machine')
    said = w.locator('[aria-live]').text_content()
    check('n = 25' in said and all(I[k] in said for k in ('m_x86', 'm_asan', 'm_cap')), f'scene: the live region says n and every machine ({said[:90]})')
    # keyboard: the slider moves by one with an arrow key
    w.locator('input[type=range]').focus()
    pg.keyboard.press('ArrowRight')
    check(w.locator('.sc-nval').text_content() == '26', 'scene: ArrowRight on the slider writes one byte more')
    # stepping: back from the end, then the first step is malloc
    w.locator('.sc-transport .btn').nth(1).click()
    r26 = MM.run(code.replace(f'i < {recN}', 'i < 26'))
    last_i = max(len([a for s_ in r26['steps'] for a in s_['machines'][m]['access']]) for m in MM.MACHINES) - 1
    got = w.locator('.sc-narr .stepno').text_content().strip()
    check(got == f'i = {last_i}', f'scene: Back from the end shows the last byte any machine reached (i = {last_i}; got {got})')
    check(not errs, f'scene: no page errors {errs[:2]}')
    ctx.close()
    # the animation: with motion allowed, Play walks the loop byte by byte and stops at the end
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    pg.locator('.quiz[data-quiz="q01-x86"] .opt[data-right="1"]').click()
    w = pg.locator(SEL)
    w.locator('.sc-transport .btn').nth(3).click()
    w.locator('.sc-play').click()
    stepno = f'document.querySelector("{SEL} .sc-narr .stepno")'
    try:
        pg.wait_for_function(f'/^i = ([1-9]|1[0-5])$/.test({stepno}.textContent.trim())', timeout=8000)
        inside = True
    except Exception:
        inside = False
    check(inside, 'scene: Play walks into the loop (a frame with 0 < i < 16 is shown)')
    try:
        pg.wait_for_function(f'{stepno}.textContent.trim() === {I["sc_h_end"]!r} && document.querySelector("{SEL} .sc-play").textContent.includes({I["play"]!r})',
                             timeout=20000)
        ended = True
    except Exception:
        ended = False
    check(ended, 'scene: Play runs to the end and stops')
    ctx.close()
    # a phone: the open scene fits the screen
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    pg = ctx.new_page()
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    pg.locator('.quiz[data-quiz="q01-x86"] .opt[data-right="1"]').click()
    pg.locator(SEL).locator('.sc-cover .btn').click()
    pg.locator(SEL).locator('.sc-tick[data-n="40"]').click()
    sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
    check(sw[0] <= sw[1], f'scene at 390 px: no horizontal page scroll (scrollWidth {sw[0]})')
    ctx.close()


if __name__ == '__main__':
    raise SystemExit(main())
