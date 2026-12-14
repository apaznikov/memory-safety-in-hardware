#!/usr/bin/env python3
"""test_widgets.py: drive every widget on every page in headless Chromium and check it against the records.

    python3 -m http.server -d docs 8765 &   # the fonts load only over http
    python3 site-src/test_widgets.py [http://127.0.0.1:8765]        # English
    python3 site-src/test_widgets.py http://127.0.0.1:8765/ru       # Russian

Fails (exit 1) on any console error, any widget that did not mount, or any widget whose result disagrees with
docs/data.js. The expected values are read from the data the build wrote, never typed here.
"""
import sys

from playwright.sync_api import sync_playwright

BASE = (sys.argv[1] if len(sys.argv) > 1 else 'http://127.0.0.1:8765').rstrip('/')
PAGES = ['index.html', 'intro.html', 'bugs.html', 'under-the-hood.html', 'hardware.html', 'limits.html', 'asan.html',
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
            for i in range(qs.count()):
                q = qs.nth(i)
                q.locator('.opt').first.click()
                check(q.locator('.reveal').is_visible(), f'{name}: quiz {q.get_attribute("data-quiz")} reveals')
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
            pg.locator('.theme-btn').click()
            th = pg.evaluate('document.documentElement.getAttribute("data-theme")')
            check(th in ('light', 'dark'), f'{name}: theme toggle sets {th}')
            check(not errs, f'{name}: no console errors {errs[:2]}')
            pg.close()
        b.close()
    print(f'{len(fails)} failure(s)')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
