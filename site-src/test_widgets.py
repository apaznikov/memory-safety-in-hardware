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
                pg.evaluate('t => localStorage.setItem("msih-predictions", JSON.stringify(t))', truth)
                pg.reload()
                pg.wait_for_timeout(300)
                want = len(truth) - pg.locator('[data-widget=matrix] table.matrix tr td:not(.cap-col) sup.dep, [data-widget=matrix] table.matrix tr td.cap-col:nth-child(4) sup.dep').count()
                score = pg.locator('[data-widget=matrix] .score b').inner_text()
                check(want == 20 and score.startswith('20') and score.count('20') == 2, f'matrix: the recorded outcomes as predictions score 20 of 20 (got "{score}", {want} scored)')
                pg.evaluate('() => localStorage.removeItem("msih-predictions")')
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
                check(pg.evaluate("JSON.parse(localStorage.getItem('msih-predictions'))") is not None, 'a prediction is saved')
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
        test_scene_emu(b)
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
    # a store x86-64 does not refuse, where the model stops following: an amber "?", never a refusal's red cross
    w.locator('textarea.mc-code').fill("p = malloc(16)\nfor (i = 0; i < 25; i++) p[i] = 'A'")
    w.locator('.mc-editor .btn.primary').click()
    w.locator('.mc-side .btn').nth(2).click()
    x86 = w.locator('.mc-x86')
    check(x86.locator('.mc-acc.stop').count() == 1 and x86.locator('.mc-acc.bad').count() == 0
          and x86.locator('path[stroke="var(--refuse)"]').count() == 0 and I['mc_d_unknown'].split('{')[0] in (x86.locator('svg').get_attribute('aria-label') or ''),
          'machine: x86-64 outside the model is drawn as a stop to follow, not a refusal')
    check(w.locator('.mc-cap .mc-acc.bad').count() == 1, 'machine: the same program on Capstone still draws its refusal (control)')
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
    pg.evaluate("() => localStorage.removeItem('msih-machine-program')")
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
    check(pg.locator('.pager .next').get_attribute('href') == 'exercises.html', 'pager: Chapter 5 leads to the exercises')
    pg.goto(f'{BASE}/exercises.html')
    check(pg.locator('.pager .next').get_attribute('href') == 'machine.html', 'pager: the exercises lead to the labs')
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
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-resume') || 'null')")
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
    pg.evaluate("() => { localStorage.setItem('msih-quiz', '{}'); localStorage.setItem('msih-resume', JSON.stringify({pages: {'hardware.html': {id: 'uaf', i: 3, n: 9, done: false, t: Date.now()}}})); }")
    pg.goto(f'{BASE}/hardware.html')
    pg.wait_for_timeout(300)
    bar = pg.locator('.resume-bar')
    check(bar.count() == 1 and label('hardware.html', 'uaf') in bar.inner_text() and pg.evaluate("localStorage.getItem('msih-schema')") == '3',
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
        pg.evaluate('e => localStorage.setItem("msih-resume", JSON.stringify({pages: {"hardware.html": Object.assign(e, {t: Date.now()})}}))', entry)
        pg.goto(f'{BASE}/{url}')
        pg.wait_for_timeout(200)
        check(pg.locator('.resume-bar').count() == 0, f'resume: no bar for {what}')
    # arriving at a section (a #link) and scrolling within it records that section
    reset()
    pg.goto(f'{BASE}/hardware.html#uaf')
    pg.wait_for_timeout(300)
    pg.mouse.wheel(0, 40)
    pg.wait_for_timeout(300)
    got = pg.evaluate("() => ((JSON.parse(localStorage.getItem('msih-resume') || 'null') || {pages: {}}).pages['hardware.html'] || {}).id")
    check(got == 'uaf', f'resume: a page opened at #uaf and scrolled within it records uaf (got {got})')
    pg.evaluate('e => localStorage.setItem("msih-resume", JSON.stringify({pages: {"hardware.html": Object.assign(e, {t: Date.now()})}}))',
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
    pg.evaluate("() => localStorage.setItem('msih-resume', JSON.stringify({pages: {'limits.html': {id: 'return', i: 2, n: 8, done: false, t: Date.now()}}}))")
    pg.goto(f'{BASE}/limits.html')
    pg.wait_for_timeout(300)
    box = pg.locator('.resume-bar').bounding_box()
    sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
    check(box is not None and box['x'] >= 0 and box['x'] + box['width'] <= 390 and sw[0] <= sw[1],
          f'resume: at 390 px the bar fits and the page does not scroll sideways ({box}, {sw})')
    ctx.close()


def test_scene(b):
    """The memory scenes of Chapter 1, one per program. Each stays folded until its answer is on the page (its quiz, or
    its record fold), shows x86-64 alone until ASan and Capstone are asked for (nothing of their outcome in the page
    before), and then, for every value of its control, shows on each machine the record of that case where one exists
    (RECORDED) and the Python model's verdict elsewhere (MODEL). The expected values come from data.js and
    machine_model.py, never from this file."""
    TAG = {'stopped': 'caught', 'missed': 'missed', 'clean': 'done', 'unknown': 'limit'}
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page()
    errs = []
    pg.on('console', lambda m: errs.append(m.text) if m.type == 'error' else None)
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    E = pg.evaluate('window.EDU')
    I = E['i18n']
    SC = E['scenes']['scenes']
    args = pg.eval_on_selector_all('.w[data-widget=scene]', 'ws => ws.map(w => w.dataset.arg)')
    check(sorted(a.split()[0] for a in args) == sorted(SC), f'scene: one scene per spec on the page ({len(args)} of {len(SC)})')
    leak_js = """w => { const out = [w.textContent];
        w.querySelectorAll('*').forEach(e => { for (const a of e.attributes) out.push(a.value); }); return out.join(' | '); }"""
    for arg in args:
        P = arg.split()[0]
        sp = SC[P]
        w = pg.locator(f'.w[data-widget=scene][data-arg="{arg}"]')
        gated = bool(sp['gate'])
        closed = w.evaluate('w => w.classList.contains("scene-closed")')
        check(closed == gated and (not gated or w.locator('.sc-row, .sc-svg').count() == 0),
              f'scene {P}: {"folded, with nothing of any machine, until its answer is on the page" if gated else "open (the prose above states the x86-64 outcome)"}')
        if sp['gate'].get('quiz'):
            pg.locator(f'.quiz[data-quiz="{sp["gate"]["quiz"]}"] .opt[data-right="1"]').click()
        elif sp['gate'].get('fold'):
            w.evaluate('w => { let d = w.previousElementSibling; while (d && d.tagName !== "DETAILS") d = d.previousElementSibling; d.open = true; }')
        pg.wait_for_timeout(150)
        check(not w.evaluate('w => w.classList.contains("scene-closed")'), f'scene {P}: its answer opens it')
        check(w.locator('button.sc-row').count() == 1 and w.locator('.sc-row.covered').count() == 2, f'scene {P}: x86-64 shown, ASan and Capstone covered')
        before = w.evaluate(leak_js)
        # each covered row says what unlocks it and offers both ways in (the grid, or showing anyway)
        rowsok = all(r.locator('.sc-show').count() == 1 and r.locator('.sc-predict').count() == (1 if sp['grid'] else 0)
                     and r.locator('.sc-unlock').inner_text().strip() != '' for r in w.locator('.sc-row.covered').all())
        check(rowsok, f'scene {P}: each covered row explains itself and offers {"Predict now and " if sp["grid"] else ""}Show anyway')
        if P == '02-stack-overflow':
            w.locator('.sc-row.covered').nth(1).locator('.sc-predict').click()
            pg.wait_for_timeout(400)
            key = pg.evaluate('document.activeElement && document.activeElement.getAttribute("data-key")')
            check(key == f'{P}:2', f'scene {P}: "Predict now" on the Capstone row focuses its cell in the grid (got {key})')
            check(w.locator('.sc-row.covered').count() == 2, f'scene {P}: "Predict now" alone uncovers nothing')
        if P == '01-heap-overflow':
            # the grid path: one of the two predictions is not enough, both open the cover
            cells = pg.locator('[data-widget=predict] .pcell')
            cells.nth(1).click()
            check(w.locator('button.sc-row').count() == 1, 'scene 01: one of the two predictions is not enough')
            cells.nth(2).click()
            pg.wait_for_timeout(100)
        else:
            w.locator('.sc-row.covered .sc-show').first.click()
        check(w.locator('button.sc-row').count() == 3, f'scene {P}: all three machines shown once asked for')
        # what only ASan and Capstone say (an outcome they share with x86-64 is no secret): absent before, present after
        x86 = w.locator('button.sc-row[data-m="x86"] .tag').text_content()
        words = [t for t in w.locator('button.sc-row[data-m="asan"] .tag, button.sc-row[data-m="cap"] .tag').all_text_contents() if t != x86]
        words += [I['m_asan'] + ':', I['m_cap'] + ':']   # the narration's lines for them
        after = w.evaluate(leak_js)
        leaked = [t for t in words if t in before]
        check(not leaked and all(t in after for t in words[-2:]) and all(t in after for t in words),
              f'scene {P}: before the cover lifts, nothing ASan or Capstone does is in the page ({leaked[:2]}); after, it is ({len(words)} strings)')
        # every value of the control, every machine
        bad, n_rec, n_model, want_rec = [], 0, 0, 0
        vals = sp['values']
        for v in vals:
            if sp['control']['kind'] in ('count', 'length', 'index'):
                w.locator('input[type=range]').fill(v)
            elif sp['control']['kind'] == 'choice':
                w.locator(f'.sc-choice [data-v="{v}"]').click()
            got = w.evaluate("""w => [...w.querySelectorAll('button.sc-row')].map(b => [b.dataset.m, b.querySelector('.tag').className.replace('tag ', ''),
                b.querySelector('.tag').textContent, !!b.querySelector('.prov.rec'), !!b.querySelector('.prov.model')])""")
            r = MM.run(sp['codes'][v])
            for m, cls, text, rec, model in got:
                R = sp['records'][m].get(v)
                a = sp['agree'][m].get(v)
                verdict = r['result'][m]['verdict']
                want = TAG[verdict]
                if sp['legal'] and verdict == 'clean':
                    want = 'done'
                if R and a in ('unknown', 'known'):
                    want = {'survived': 'done' if verdict == 'clean' else 'missed', 'crash': 'limit', 'asan': 'caught', 'libc': 'caught'}[R['kind']]
                want_rec += bool(R)
                n_rec += rec
                n_model += model
                if cls != want or rec != bool(R) or model == bool(R):
                    bad.append((v, m, cls, want, text, rec, bool(R)))
        check(not bad, f'scene {P}: over {len(vals)} value(s), every verdict is the record\'s where one exists, else the model\'s, and badged so ({bad[:3]})')
        check(n_rec == want_rec and n_rec > 0 and (n_model > 0 or len(vals) == 1),
              f'scene {P}: RECORDED on exactly the {want_rec} cases with a record (got {n_rec}), MODEL on the {n_model} without')
    # 01: the byte loop, its numbers against the records
    P, w = '01-heap-overflow', pg.locator('.w[data-widget=scene][data-arg^="01-"]')
    sp = SC[P]
    w.locator('.sc-tick[data-v="25"]').click()
    w.locator('button.sc-row[data-m="x86"]').click()
    hit = w.locator('.sc-svg .cell.sc-hit')
    check(hit.count() == 1 and 'sc-c-next' in (hit.get_attribute('class') or '') and w.locator('.sc-svg .sc-hit-txt').text_content() == 'A',
          'scene 01: n = 25 on x86-64 draws byte 24 in the next block\'s size field, where the model stops')
    check(w.locator('button.sc-row[data-m="x86"] .prov.rec').count() == 1 and I['sc_p_unknown'] in w.inner_text(),
          'scene 01: n = 25 on x86-64 is recorded (it survived), and the note says the model stops following')
    recN = sp['rec']['x86']
    w.locator(f'.sc-tick[data-v="{recN}"]').click()
    cap = sp['records']['cap'][recN]
    check(f"buf+{cap['off']}" in w.locator('button.sc-row[data-m="cap"] .tag').text_content()
          and f"buf+{sp['records']['asan'][recN]['off']}" in w.locator('button.sc-row[data-m="asan"] .tag').text_content(),
          f'scene 01: at n = {recN} ASan and Capstone stop where their records say (buf+{cap["off"]})')
    tr = w.locator('.sc-transport .btn')
    for _ in range(80):
        if tr.nth(1).get_attribute('aria-disabled') == 'true':
            break
        tr.nth(1).click()
    at0 = w.locator('button.sc-row .prov.rec').count()
    for _ in range(6):
        tr.nth(2).click()
    mid = w.locator('button.sc-row .prov.rec').count()
    check(at0 == 0 and mid == 0 and w.locator('.sc-narr .stepno').text_content().strip() == 'i = 5',
          f'scene 01: no RECORDED badge before the loop or at i = 5 (got {at0}, {mid})')
    tr.nth(2).focus()
    for _ in range(40):
        pg.keyboard.press('Enter')
    check(w.evaluate('w => w.contains(document.activeElement) && document.activeElement.tagName === "BUTTON"'),
          'scene 01: focus stays on a control at the last step')
    w.locator('input[type=range]').focus()
    pg.keyboard.press('ArrowRight')
    check(w.locator('.sc-nval').text_content() == str(int(recN) + 1), 'scene 01: ArrowRight on the slider writes one byte more')
    said = w.locator('[aria-live]').text_content()
    check(all(I[k] in said for k in ('m_x86', 'm_asan', 'm_cap')), f'scene 01: the live region names every machine ({said[:80]})')
    # Start over: a moved scene goes back to step 0, the recorded value and x86-64, and stays open and shown
    w.locator('input[type=range]').fill('25')
    w.locator('button.sc-row[data-m="cap"]').click()
    tr = w.locator('.sc-transport .btn')
    tr.nth(1).click()
    w.locator('.sc-reset').click()
    st = w.evaluate('''w => [w.querySelector('input[type=range]').value, (w.querySelector('.sc-row[aria-pressed="true"]') || {}).dataset.m,
        w.querySelectorAll('.sc-transport .btn')[1].getAttribute('aria-disabled'), w.classList.contains('scene-closed'),
        w.querySelectorAll('button.sc-row').length, document.activeElement === w.querySelector('.sc-reset')]''')
    check(st == [recN, 'x86', 'true', False, 3, True],
          f'scene 01: Start over returns to step 0, n = {recN} and x86-64, keeps the scene open and the machines shown, keeps focus ({st})')
    # "Show anyway" is remembered: after a reload, 02 opens with all three machines (its quiz answer is stored too)
    pg.reload()
    pg.wait_for_timeout(400)
    w2 = pg.locator('.w[data-widget=scene][data-arg^="02-"]')
    check(w2.locator('button.sc-row').count() == 3, 'scene 02: "Show anyway" is remembered after a reload')
    # 02: the recorded crash wins over the model's "not stopped", and says so
    w = pg.locator('.w[data-widget=scene][data-arg^="02-"]')
    w.locator('input[type=range]').fill('40')
    w.locator('button.sc-row[data-m="x86"]').click()
    check(w.locator('button.sc-row[data-m="x86"] .tag.limit').count() == 1 and I['sc_p_unknown'] in w.inner_text()
          and w.locator('.sc-svg .cell.sc-hit.sc-c-ret').count() == 1,
          'scene 02: at 40 letters x86-64 shows the recorded crash; the model stops at the saved return address (buf+40)')
    # 03: a capability whose bounds end inside a row is drawn as a stepped outline
    w = pg.locator('.w[data-widget=scene][data-arg^="03-"]')
    w.locator('button.sc-row[data-m="cap"]').click()
    d = w.locator('.sc-capbox').get_attribute('d') or ''
    check(d.count('L') >= 7, f'scene 03: the 10-byte capability is a stepped outline ({d.count("L") + 1} corners)')
    check(not errs, f'scene: no page errors {errs[:2]}')
    ctx.close()
    # the animation: with motion allowed, Play walks 01's loop byte by byte and stops at the end
    ctx = b.new_context(viewport={'width': 1440, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    pg.locator('.quiz[data-quiz="q01-x86"] .opt[data-right="1"]').click()
    SEL = '.w[data-widget=scene][data-arg^="01-"]'
    w = pg.locator(SEL)
    w.locator('.sc-transport .btn').nth(3).click()
    w.locator('.sc-play').click()
    stepno = f'document.querySelector(\'{SEL} .sc-narr .stepno\')'
    try:
        pg.wait_for_function(f'/^i = ([1-9]|1[0-5])$/.test({stepno}.textContent.trim())', timeout=8000)
        inside = True
    except Exception:
        inside = False
    check(inside, 'scene 01: Play walks into the loop (a frame with 0 < i < 16 is shown)')
    try:
        pg.wait_for_function(f'{stepno}.textContent.trim() === {I["sc_h_end"]!r} && document.querySelector(\'{SEL} .sc-play\').textContent.includes({I["play"]!r})',
                             timeout=30000)
        ended = True
    except Exception:
        ended = False
    check(ended, 'scene 01: Play runs to the end and stops')
    ctx.close()
    # a phone: every scene open, nothing wider than the screen
    ctx = b.new_context(viewport={'width': 390, 'height': 844}, reduced_motion='reduce')
    pg = ctx.new_page()
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    for q in pg.locator('.quiz[data-quiz] .opt[data-right="1"]').all():
        q.click()
    pg.evaluate('() => document.querySelectorAll("main details").forEach(d => d.open = true)')
    pg.wait_for_timeout(200)
    for _ in range(20):   # each click removes its cover
        if not pg.locator('.w[data-widget=scene] .sc-row.covered .sc-show').count():
            break
        pg.locator('.w[data-widget=scene] .sc-row.covered .sc-show').first.click()
    sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
    check(sw[0] <= sw[1] and pg.locator('.w[data-widget=scene].scene-closed').count() == 0,
          f'scenes at 390 px, all open: no horizontal page scroll (scrollWidth {sw[0]})')
    ctx.close()


def test_scene_emu(b):
    """The Capstone line of every scene runs the recorded image in the emulator (EMULATED): 01 and 02 with every value
    of their control as the argument, the others as recorded. Each run must agree with the model's Capstone verdict and
    stop offset. Positive control: the emulator's nobounds mutant must show a disagreement, with the model's verdict."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page()
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    E = pg.evaluate('window.EDU')
    SC = E['scenes']['scenes']
    pg.evaluate("""() => { const p = {}; for (const r of window.EDU.matrix) for (let j = 0; j < 3; j++) p[r.prog + ':' + j] = 'caught';
        localStorage.setItem('msih-predictions', JSON.stringify(p)); }""")
    pg.reload()
    pg.wait_for_timeout(300)
    for q in pg.locator('.quiz[data-quiz] .opt[data-right="1"]').all():
        q.click()
    pg.evaluate('() => document.querySelectorAll("main details").forEach(d => d.open = true)')
    pg.wait_for_timeout(200)
    for _ in range(20):
        if not pg.locator('.w[data-widget=scene] .sc-gate .btn').count():
            break
        pg.locator('.w[data-widget=scene] .sc-gate .btn').first.click()
    for _ in range(20):
        if not pg.locator('.w[data-widget=scene] .sc-row.covered .sc-show').count():
            break
        pg.locator('.w[data-widget=scene] .sc-row.covered .sc-show').first.click()
    def emu_state(w, v):
        w.page.wait_for_function('([w, v]) => w.getAttribute("data-emu") === v', arg=[w.element_handle(), v], timeout=20000)
        return (w.locator('.sc-emu.sc-emu-agrees').count(), w.locator('.sc-emu.sc-emu-differs').count(), w.locator('.sc-emu').text_content())
    bad, runs = [], 0
    for P, sp in SC.items():
        w = pg.locator(f'.w[data-widget=scene][data-arg^="{P}"]')
        vals = sp['values'] if sp['emu'] else [sp['rec']['cap']]
        for v in vals:
            if sp['control']['kind'] in ('count', 'length', 'index'):
                w.locator('input[type=range]').fill(v)
            elif sp['control']['kind'] == 'choice':
                w.locator(f'.sc-choice [data-v="{v}"]').click()
            try:
                ok, differ, text = emu_state(w, v)
            except Exception as e:
                bad.append((P, v, 'no result', str(e)[:60]))
                continue
            runs += 1
            if ok != 1 or differ:
                bad.append((P, v, text))
    check(not bad and runs == sum(len(sp['values']) if sp['emu'] else 1 for sp in SC.values()),
          f'scene: the recorded Capstone images, {runs} runs (01 and 02 over their whole range), agree with the model ({bad[:3]})')
    ctx.close()
    # the positive control: a mutant emulator without bounds checks must show a disagreement
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page()
    pg.goto(f'{BASE}/bugs.html')
    pg.wait_for_timeout(300)
    w = pg.locator('.w[data-widget=scene][data-arg^="01-"]')
    w.evaluate('w => w.setAttribute("data-emu-mutant", "nobounds")')
    pg.locator('.quiz[data-quiz="q01-x86"] .opt[data-right="1"]').click()
    w.locator('.sc-row.covered .sc-show').first.click()
    rec = SC['01-heap-overflow']['rec']['cap']
    _, differ, text = emu_state(w, rec)
    check(differ == 1 and E['i18n']['sc_emu_differs'].split('{')[0] in text,
          f'scene: with the nobounds mutant the Capstone line shows both and flags the disagreement ({text[:90]})')
    ctx.close()


if __name__ == '__main__':
    raise SystemExit(main())
