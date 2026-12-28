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
PAGES = ['index.html', 'intro.html', 'spatial.html', 'non-linear.html', 'temporal.html', 'integrity.html', 'compared.html',
         'labs.html', 'instructors.html', 'glossary.html']
# the pages the strand chapters replaced (16 December 2026): each is a stub that sends its old #anchors on (EDU.moved)
OLD_PAGES = ['bugs.html', 'under-the-hood.html', 'hardware.html', 'limits.html', 'asan.html', 'exercises.html', 'machine.html']
fails = []
# the grid's open questions (charts.js OPEN, review round 7): Capstone 03, 10 and 08, which no rule taught before their
# row decides; they are labelled and scored nowhere. Read from the built script, so this list cannot drift from it.
OPEN = set(re.findall(r"'([0-9]{2}-[a-z-]+:[0-9])': 1", re.search(r'var OPEN = \{([^}]*)\}', (Path(__file__).resolve().parent / 'js' / 'charts.js').read_text(encoding='utf-8'))[1]))


def check(cond, what):
    print(('ok    ' if cond else 'FAIL  ') + what)
    if not cond:
        fails.append(what)


def main():
    with sync_playwright() as p:
        b = p.chromium.launch()
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        # the widgets below each prediction row are covered until that program is predicted (gate.js, tested in
        # test_gates); here every program counts as shown, so the replays and decoders can be driven
        ctx.add_init_script("try { localStorage.setItem('msih-scene-shown', JSON.stringify(Object.fromEntries("
                            "['01-heap-overflow','02-stack-overflow','03-off-by-one','04-overflow-into-neighbour','05-use-after-free',"
                            "'06-double-free','07-use-after-return','08-intra-object','09-forged-pointer','10-overflow-between-locals']"
                            ".map(n => [n, 1])))); if (localStorage.getItem('msih-checked') === null) localStorage.setItem('msih-checked', '{}'); } catch (e) {}")
        # (an empty checks key: shown, not frozen, so the rows below can still be driven; core.js would otherwise take
        # every program shown anyway as checked with nothing chosen)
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
            # a part that answers a quiz (an x86-64 run's fold, 05's Capstone section) opens with that quiz: "Show anyway" on
            # each, so the widgets inside can be driven (test_gates checks the covers themselves)
            pg.evaluate("() => document.querySelectorAll('.qgate > .gate-cover .gate-show').forEach(b => b.click())")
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
            NEW = {'intro.html': ['q-intro-kind'], 'spatial.html': ['q-uth-check', 'q-uth-shrink', 'q-ex3-bounds', 'q-ex3-kept'],
                   'integrity.html': ['q-int-cause']}
            ids = [qs.nth(i).get_attribute('data-quiz') for i in range(qs.count())]
            for qid in NEW.get(name, []):
                check(qid in ids, f'{name}: quiz {qid} is on the page')
            for i in range(qs.count()):
                q = qs.nth(i)
                # a quiz may sit in a folded answer (Exercise 1 asks about its records only after you open them)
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
            if name == 'compared.html':
                sel = pg.locator('#grader-pick')
                want = {'qemu': 'ALL PASS', 'board': 'ALL PASS', 'noready': 'FAIL', 'cause': 'FAIL', 'control': 'VOID'}
                for opt, verdict in want.items():
                    if opt == 'board' and not board:
                        continue
                    sel.select_option(opt)
                    before = pg.locator('[data-widget=grader] .g-change').is_visible()
                    pg.locator('[data-widget=grader] .btn.primary').click()
                    pg.wait_for_timeout(100)
                    if opt in ('noready', 'cause', 'control'):   # Exercise 5: the doctored line is the question, shown only after Grade
                        after = pg.locator('[data-widget=grader] .g-change').is_visible()
                        check(not before and after, f'grader on "{opt}": the changed line is hidden until Grade ({before} -> {after})')
                    got = pg.locator('[data-widget=grader] .verdict .tag').first.inner_text()
                    check(got == verdict, f'grader on "{opt}" reads {verdict} (got {got})')
                    if verdict == 'FAIL':   # the failing row first, its rule in a sentence of the page's language
                        first = pg.locator('[data-widget=grader] .g-table tr').nth(1)
                        heads = first.locator('.g-why-head').all_inner_texts()
                        check(first.locator('.tag').inner_text() == 'FAIL' and heads and heads[0].strip() != '',
                              f'grader on "{opt}": the failing row comes first and says its rule ({heads[:1]})')
            # each decoder offers only the programs its data-arg names (the ones already predicted there), and decodes each
            for k in range(pg.locator('[data-widget=decoder]').count()):
                d = pg.locator('[data-widget=decoder]').nth(k)
                allow = (d.get_attribute('data-arg') or '').split(',')
                offered = d.locator('select option').evaluate_all('os => os.map(o => o.textContent.trim().slice(0, 2))')
                check(allow != [''] and sorted(set(offered)) == sorted(allow), f'{name}: decoder {k} offers {allow} (got {offered})')
                for prog, fl in [(k2, v['faults'][0]) for k2, v in E['qemu']['programs'].items() if v['faults'] and k2[:2] in allow]:
                    d.locator('select').select_option(label=prog)
                    d.locator('.fl button.k-pc').first.click()
                    math = d.locator('.explain .math').inner_text()
                    site = E['sites'].get(prog, {}).get('symbol', '')
                    check(fl['objdump'] in math and site in math, f'decoder {prog}: pc -> {fl["objdump"]} in {site}')
            if name == 'compared.html':
                # the matrix: memory errors first, legal C (09) after the band; † on 7 cells; every program link lands
                progs = pg.eval_on_selector_all('[data-widget=matrix] table.matrix tr', 'trs => trs.map(t => t.classList.contains("group") ? "band" : (t.querySelector(".prog a") || {}).textContent || "")')
                progs = [x for x in progs if x]
                legal = [r['prog'] for r in E['matrix'] if r['kind'] != 'memory-error']
                check(progs.index('band') == len(progs) - 1 - len(legal) and progs[progs.index('band') + 1:] == legal,
                      f'matrix: memory errors first, then the band, then {legal} (got {progs})')
                # covered on a fresh load (a new context: nothing checked or shown): every row says how to open it, no
                # recorded cell is on view, and data-open is empty; every covered part of the page is closed
                fctx = b.new_context(viewport={'width': 1280, 'height': 900})
                fp = fctx.new_page()
                fp.goto(f'{BASE}/{name}')
                fp.wait_for_timeout(400)
                cov = fp.locator('[data-widget=matrix] table.matrix tr.row-covered').count()
                cells = fp.evaluate("() => [...document.querySelectorAll('[data-widget=matrix] table.matrix td .tag')].filter(e => e.checkVisibility()).length")
                opened = fp.get_attribute('[data-widget=matrix]', 'data-open')
                check(cov == len(E['matrix']) and cells == 0 and opened == '', f'matrix: on a fresh load every row is covered ({cov} rows, {cells} cells on view, open={opened!r})')
                xg = fp.locator('.pgate.xgate').count()
                xh = fp.evaluate("() => [...document.querySelectorAll('.pgate.xgate > .gate-body')].filter(b => !b.hidden).length")
                check(xg >= 8 and xh == 0, f'Chapter 5: every covered part is closed on a fresh load ({xg} parts, {xh} open)')
                sc0 = fp.locator('[data-widget=matrix] .score').inner_text()
                grp = fp.locator('[data-widget=matrix] tr.group td').inner_text()
                check('20' not in sc0 and not re.search(r'refus|отклон', grp, re.I), f'matrix: with rows covered, no all-cells baseline and a neutral legal-C label ({sc0[-60:]!r}, {grp!r})')
                say = fp.locator('.pgate.xgate .gate-say').first.inner_text()
                check(fp.evaluate('window.EDU.i18n.xg5_cover').split('{all}')[0] in say, f'Chapter 5: its covers send the reader to the grid on this page ({say[:80]!r})')
                fctx.close()
                hrefs = pg.eval_on_selector_all('[data-widget=matrix] td.prog a', 'as => as.map(a => a.getAttribute("href"))')
                for h in hrefs:
                    page, _, frag = h.partition('#')
                    q = ctx.new_page()
                    q.goto(f'{BASE}/{page or name}')
                    q.wait_for_timeout(200)
                    check(q.locator('#' + frag).count() == 1, f'matrix link {h} lands on an element')
                    q.close()
                def score_kind(r, c):   # charts.js scoreKind: legal C (09) counts as stopped where refused, else not stopped
                    if not c:
                        return None
                    if r['kind'] == 'memory-error':
                        return c['kind'] if c['kind'] in ('caught', 'missed') else None
                    return ('caught' if 'cause' in c else 'missed') if c['kind'] == 'legal' else None
                truth = {f"{r['prog']}:{j}": score_kind(r, r['cells'][j]) for r in E['matrix'] for j in range(3) if score_kind(r, r['cells'][j])}
                pg.evaluate('t => localStorage.setItem("msih-predictions", JSON.stringify(t))', truth)
                # Chapter 5 scores checked rows: each row checked as the records say
                snaps = {}
                for k, v in truth.items():
                    snaps.setdefault(k.rsplit(':', 1)[0], {'how': 'check'})[k.rsplit(':', 1)[1]] = v
                pg.evaluate('c => localStorage.setItem("msih-checked", JSON.stringify(c))', snaps)
                pg.reload()
                pg.wait_for_timeout(300)
                daggers = pg.locator('[data-widget=matrix] table.matrix sup.dep').count()
                check(daggers == 2, f'matrix: 2 cells marked † (x86-64 02 08; the grid states the ASan build, so its cells are scored; got {daggers})')
                xh = pg.evaluate("() => [...document.querySelectorAll('.pgate.xgate > .gate-body')].filter(b => b.hidden).length")
                check(xh == 0 and pg.get_attribute('[data-widget=matrix]', 'data-open').count(',') == len(E['matrix']) - 1,
                      f'Chapter 5: with every row checked, every row and covered part is open ({xh} still closed)')
                base = pg.locator('[data-widget=matrix] .score').inner_text()
                # scored: the ASan and Capstone cells (x86-64 is recall), less those marked † and the open questions
                scored = [k for k in truth if k.endswith((':1', ':2')) and k not in OPEN]
                k_st, n_sc = sum(1 for k in scored if truth[k] == 'caught'), len(scored)
                check(len(OPEN) == 3 and OPEN <= set(truth) and str(k_st) in base and str(n_sc) in base,
                      f'matrix: the constant guess "stopped" is printed beside the score, {k_st} of {n_sc}, open questions left out ({sorted(OPEN)}, {base[-90:]!r})')
                opened = pg.locator('[data-widget=matrix] table.matrix .guess.open-q').count()
                check(opened == len(OPEN), f'matrix: each open question shows the reader\'s choice labelled as open and not scored ({opened})')
                want = len(scored) - pg.locator('[data-widget=matrix] table.matrix tr td:nth-child(3) sup.dep, [data-widget=matrix] table.matrix tr td:nth-child(4) sup.dep').count()
                score = pg.locator('[data-widget=matrix] .score b').inner_text().replace('\u00a0', ' ')   # RU binds the numbers
                check(want == 17 and score in (f'{want} of {want}', f'{want} из {want}'), f'matrix: the recorded outcomes as predictions score {want} of {want} (ASan and Capstone, 09 included, less the 3 open questions; x86-64 is recall) (got "{score}", {want} scored)')
                recall = pg.locator('[data-widget=matrix] table.matrix tr td:nth-child(2) .guess').count()
                check(recall == len([k for k in truth if k.endswith(':0')]), f'matrix: each x86-64 prediction is shown as recall, not scored ({recall})')
                pg.evaluate('() => { localStorage.removeItem("msih-predictions"); localStorage.setItem("msih-checked", "{}"); }')
                pg.reload()
                pg.wait_for_timeout(300)
                lab = pg.locator('[data-widget=lab]')
                sc = E['scenarios']['04-overflow-into-neighbour']
                dist = sc['objects'][2]['lo'] - sc['objects'][0]['lo']
                for idx, cap_refused in [(0, False), (15, False), (16, True), (dist, True)]:
                    lab.locator('input[type=range]').fill(str(idx))
                    tags = lab.locator('.capcard .tag').all_inner_texts()
                    check((I['refused'] in tags[2]) == cap_refused, f'lab a[{idx}]: Capstone {"refuses" if cap_refused else "allows"}')
            if name == 'compared.html':
                cells = pg.locator('[data-widget=predict] [role=radiogroup]')
                check(pg.locator('[data-widget=predict]').count() == 1 and cells.count() == 30, f'compared: one prediction grid, 30 cells, 09 included (got {cells.count()})')
                cells.first.locator('[role=radio]').first.click()
                check(pg.evaluate("JSON.parse(localStorage.getItem('msih-predictions'))") is not None, 'a prediction is saved')
                pg.evaluate("() => localStorage.removeItem('msih-predictions')")
            rows = pg.eval_on_selector_all('[data-widget=predict]', 'ws => ws.map(w => w.dataset.arg).filter(a => a)')
            if name in ('spatial.html', 'non-linear.html', 'temporal.html', 'integrity.html'):
                # each program's prediction is in its chapter: one row (3 cells) after its scene, before its Capstone section
                want = sorted(s for s, sp in E['scenes']['scenes'].items() if sp['grid'] and E['prog_page'][s[:2]] == name)
                check(sorted(rows) == want, f'{name}: a prediction row for each program with a grid row ({rows} vs {want})')
                for prog in rows:
                    ok = pg.evaluate('''p => { const w = document.querySelector('[data-widget=predict][data-arg="' + p + '"]');
                        const s = document.querySelector('.w[data-widget=scene][data-arg^="' + p + '"]'), h = document.getElementById('p' + p.slice(0, 2));
                        const cap = document.getElementById('cap-' + p.slice(0, 2)) || document.getElementById('exact') || document.getElementById('forged');
                        return w.querySelectorAll('[role=radiogroup]').length === 3 && !!(s.compareDocumentPosition(w) & 4) && !!(h.compareDocumentPosition(w) & 4)
                               && !!(w.compareDocumentPosition(cap) & 4); }''', prog)
                    check(ok, f'{name}: {prog}: its row has 3 cells, after its scene, before its Capstone section')
            if name == 'spatial.html':
                oq = pg.eval_on_selector_all('[data-widget=predict] .open-q', 'es => es.map(e => e.closest("[data-widget=predict]").getAttribute("data-arg") + ":" + (e.closest("td").cellIndex - 1))')
                check(oq == ['03-off-by-one:2'], f'spatial.html: only 03\'s row labels its Capstone cell an open question ({oq})')
            if name == 'non-linear.html':
                oq = pg.eval_on_selector_all('[data-widget=predict] .open-q', 'es => es.map(e => e.closest("[data-widget=predict]").getAttribute("data-arg") + ":" + (e.closest("td").cellIndex - 1))')
                check(sorted(oq) == sorted(k for k in OPEN if k[:2] in ('04', '08', '10')), f'non-linear.html: the rows of 10 and 08 label their Capstone cell an open question ({oq})')
                check(pg.locator('button.hid-cmt[data-kind=quiz]').count() == 0, 'answering a quiz shows the comments hidden for it')
                hid = pg.locator('button.hid-cmt')
                n_hid = hid.count()
                check(n_hid >= 1, f'non-linear.html: {n_hid} hidden comments')
                hid.first.click()
                check(pg.locator('button.hid-cmt').count() == n_hid - 1, 'a hidden comment shows on click')
                # a hidden comment of kind "grid" comes back once its program's row is checked, not on a choice alone
                g = pg.locator('button.hid-cmt[data-kind=grid]').first.get_attribute('data-prog')
                for j in range(3):
                    choose(pg, g, j, 'caught')
                check(pg.locator(f'button.hid-cmt[data-kind=grid][data-prog="{g}"]').count() > 0, f'non-linear.html: choosing {g}\'s cells alone keeps its hidden comments hidden')
                pg.locator(f'[data-widget=predict][data-arg="{g}"] button.pred-check').click()
                check(pg.locator(f'button.hid-cmt[data-kind=grid][data-prog="{g}"]').count() == 0, f'non-linear.html: checking {g} in its row shows its hidden comments')
                pg.evaluate("() => { localStorage.removeItem('msih-predictions'); localStorage.setItem('msih-checked', '{}'); }")
                # an open question is scored nowhere in its row: 10 checked with ASan as recorded and Capstone the opposite
                # of the record shows a mark on ASan only, and the row's status counts 1 of 1 (positive control: the ASan
                # cell is marked, so the marks do fire)
                pg.reload()
                pg.wait_for_timeout(300)
                P10 = '10-overflow-between-locals'
                r10 = next(r for r in E['matrix'] if r['prog'] == P10)
                rec = {j: r10['cells'][j]['kind'] for j in (1, 2)}
                choose(pg, P10, 0, 'missed')
                choose(pg, P10, 1, rec[1])
                choose(pg, P10, 2, 'missed' if rec[2] == 'caught' else 'caught')
                row = pg.locator(f'[data-widget=predict][data-arg="{P10}"]')
                row.locator('button.pred-check').click()
                pg.wait_for_timeout(150)
                cap_g = row.locator(f'[role=radiogroup][data-key="{P10}:2"]')
                marks = row.locator('.pmark').count()
                cap_marked = cap_g.evaluate("g => g.classList.contains('pmatch') || g.classList.contains('pmiss') || !!g.parentNode.querySelector('.pmark')")
                st = row.locator('[role=status]').inner_text().replace('\u00a0', ' ')
                want = I['pred_done_row_k'].split('{a}')[0].replace('{k}', '1').replace('{n}', '1').replace('\u00a0', ' ')
                check(marks == 1 and not cap_marked and want.strip() in st,
                      f'non-linear.html: 10\'s open Capstone cell, chosen against the record, is not marked or counted ({marks} marks, Capstone marked {cap_marked}, status {st[:80]!r})')
                pg.evaluate("() => { localStorage.removeItem('msih-predictions'); localStorage.setItem('msih-checked', '{}'); }")
            if name == 'index.html':
                # three accesses are questions the chapters ask (01, 05, 09): each asks first, and its answer is the rule
                # that decides it with a link to the program's chapter, never a recorded refusal or cause (round 7)
                btns = pg.locator('.access-btn')
                causes = {str(E['qemu']['programs'][p]['faults'][0]['cause']) for p in ('01-heap-overflow', '05-use-after-free', '09-forged-pointer')}
                asked = 0
                for k in range(btns.count()):
                    btns.nth(k).click()
                    show = pg.locator('.sheet-caption .btn')
                    if show.count():
                        asked += 1
                        check(pg.locator('.sheet .svg-stamp .st-num').text_content() == '?', f'hero access {k} asks before it shows')
                        show.click()
                        cap = pg.locator('.sheet-caption')
                        href = cap.locator('a').first.get_attribute('href') or ''
                        check(cap.locator('.hero-rule').count() == 1 and re.search(r'\.html#p(01|05|09)$', href) is not None,
                              f'hero access {k}: shown as its rule, with a link to its program\'s chapter ({href})')
                        stamps = pg.locator('.sheet .svg-stamp').count()
                        said = pg.locator('.sheet').inner_text()
                        check(stamps == 0 and not any(re.search(r'\b' + c + r'\b', said) for c in causes) and 'refused' not in said.lower(),
                              f'hero access {k}: no refusal stamp and no recorded cause once shown')
                check(asked == 3, f'hero: 3 accesses are questions (got {asked})')
            if name == 'temporal.html':
                tl = pg.locator('[data-widget=timeline]')
                first = I['step_n'].replace('{n}', '1').replace('{of}', '5').upper()
                check(first in tl.locator('.narr').inner_text().upper(), 'timeline opens on event 1')
                tl.locator('input[type=range]').fill('4')
                for label, needle in [('Capstone · QEMU', I['revoked_word']), ('x86-64', 'balance=1000000'), ('x86-64 + ASan', 'heap-use-after-free')]:
                    tl.get_by_role('tab', name=label, exact=True).click()
                    check(needle in tl.locator('.narr').inner_text(), f'timeline on {label}: {needle}')
            if name == 'labs.html':
                test_machine(pg, E, I)
            # Exercise 1's program is offered nowhere before Exercise 1's records, and there only inside their fold
            early = pg.locator('[data-arg="11-over-read"], option[value="11-over-read"]').count()
            if name != 'spatial.html':
                check(early == 0, f'{name}: 11-over-read is not offered (got {early})')
            else:
                test_emu_ex3(pg, E, I)
            if name == 'labs.html':
                test_emu(pg, E, I)
            pg.locator('.theme-btn').click()
            th = pg.evaluate('document.documentElement.getAttribute("data-theme")')
            check(th in ('light', 'dark'), f'{name}: theme toggle sets {th}')
            check(not errs, f'{name}: no console errors {errs[:2]}')
            pg.close()
        # the machine at phone width: nothing wider than the screen
        ctx = b.new_context(viewport={'width': 390, 'height': 844})
        pg = ctx.new_page()
        pg.goto(f'{BASE}/labs.html')
        pg.wait_for_timeout(300)
        pg.select_option('.mc-pick', '05-use-after-free')
        pg.locator('.mc-side .btn').nth(2).click()
        sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
        check(sw[0] <= sw[1], f'labs.html at 390 px: no horizontal page scroll (scrollWidth {sw[0]})')
        ctx.close()
        test_nav(b)
        test_gates(b)
        test_predict_check(b)
        test_scene_a11y(b)
        test_round4_misc(b)
        test_addendum(b)
        test_storage_failure(b)
        test_replaced_quizzes(b)
        test_moved(b)
        test_resume(b)
        test_migrate(b)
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
    check(w.count() == 1, 'labs: one emulator panel')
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
    check(w.count() == 1, 'spatial: Exercise 1 has the emulator for 11-over-read')
    # on a fresh load (the quizzes above opened every fold): inside Exercise 1's closed fold, after #ex1, the chapter's
    # last section, and before the pager (nothing follows Exercise 1 in its chapter)
    fresh = pg.context.new_page()
    fresh.goto(pg.url)
    fresh.wait_for_timeout(300)
    folded = fresh.locator('[data-widget=emu][data-arg="11-over-read"]').evaluate(
        "el => { const d = el.closest('details'), a = document.getElementById('ex1'), b = document.querySelector('main .pager');"
        " const hs = [...document.querySelectorAll('main h2, main h3')], last = hs[hs.length - 1];"
        " return !!d && !d.open && last === a && !!(a.compareDocumentPosition(el) & 4) && !!(el.compareDocumentPosition(b) & 4); }")
    fresh.close()
    check(folded, 'spatial: the 11-over-read panel is inside a closed fold of Exercise 1, the last section of Chapter 1')
    w.evaluate("el => { for (let d = el.closest('details'); d; d = d.parentElement && d.parentElement.closest('details')) d.open = true; }")
    out = emu_run(pg, w)
    rec = E['emu']['records']['11-over-read']['faults'][0]
    check(f'address={rec["address"]}' in out and 'cause=28' in out and w.locator('.emu-claim .prov.rec').count() == 1,
          'spatial: 11-over-read emulated as recorded: cause 28, matches the record')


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
    """The header: the six chapters and the labs are in the bar, the pager walks the chapters in order and then the
    labs, and the bar never hides a link it lays out (its scrollbar is invisible, so clipping would be silent)."""
    for width in (1081, 1240, 1241, 1440, 1920):
        ctx = b.new_context(viewport={'width': width, 'height': 800})
        pg = ctx.new_page()
        pg.goto(f'{BASE}/labs.html')
        pg.wait_for_timeout(200)
        n = pg.evaluate('''() => { const c = document.querySelector('.chapters');
                                   return [c.scrollWidth, c.clientWidth, !!c.querySelector('a[data-page="labs.html"]')]; }''')
        check(n[0] <= n[1] + 1 and n[2], f'nav at {width} px: the lab link is in the bar and nothing is clipped ({n[0]} > {n[1]})'
              if n[0] > n[1] + 1 else f'nav at {width} px: the lab link is in the bar and nothing is clipped')
        ctx.close()
    ctx = b.new_context()
    pg = ctx.new_page()
    order = PAGES[:8]   # the start page, Chapters 0 to 5, the labs
    for a, nxt in zip(order, order[1:]):
        pg.goto(f'{BASE}/{a}')
        got = pg.locator('.pager .next').get_attribute('href')
        check(got == nxt, f'pager: {a} leads to {nxt} (got {got})')
    nav = pg.eval_on_selector_all('.chapters a', 'as => as.map(a => a.getAttribute("href"))')
    check(nav[:7] == order[1:8], f'nav: the chapters in order, then the labs ({nav})')
    ctx.close()


def test_gates(b):
    """Predict first, on the page: below each prediction row, what states the program's outcome is covered until that
    program is predicted for ASan and Capstone, or "Show anyway" is pressed (shared with its memory scene). Rows on one
    page keep each other's answers (a click reads the stored value first), and Chapter 5 scores them."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/non-linear.html')
    pg.wait_for_timeout(300)
    I = pg.evaluate('window.EDU.i18n')
    P = '08-intra-object'
    # rendered, not just flagged: a part counts as covered when its body takes no space and its cover is drawn
    state = lambda sel: pg.evaluate('s => [...document.querySelectorAll(s)].map(g => { const b = g.querySelector(":scope > .gate-body"), '
                                    'c = g.querySelector(":scope > .gate-cover"); return [getComputedStyle(b).display === "none" && b.offsetHeight === 0, '
                                    '!c || (getComputedStyle(c).display === "none" && c.offsetHeight === 0)]; })', sel)
    st = state(f'.pgate[data-prog="{P}"]')
    check(len(st) >= 1 and all(b and not c for b, c in st), f'gates: 08\'s sections are covered before its prediction ({st})')
    heads = pg.eval_on_selector_all('#cap-08, .toc a[href="#cap-08"]', 'es => es.map(e => e.textContent.trim())')
    check(all(w not in h for h in heads for w in ('not stopped', 'не пресечено', 'inside one object', 'внутри одного объекта')) and len(heads) == 2,
          f'gates: 08\'s heading and its contents-list entry are neutral ({heads})')
    # Predict now goes to the first cell still open, ASan before Capstone
    pg.locator(f'.pgate[data-prog="{P}"][data-first]:not(.xgate) .gate-predict').click()
    pg.wait_for_timeout(300)
    check(pg.evaluate('document.activeElement.getAttribute("data-key")') == f'{P}:1', 'gates: Predict now focuses the ASan cell first')
    choose(pg, P, 1, 'caught')
    pg.locator(f'.pgate[data-prog="{P}"][data-first]:not(.xgate) .gate-predict').click()
    pg.wait_for_timeout(300)
    check(pg.evaluate('document.activeElement.getAttribute("data-key")') == f'{P}:2', 'gates: then the Capstone cell')
    check(all(b for b, _ in state(f'.pgate[data-prog="{P}"]')), 'gates: one of the two predictions (ASan) is not enough')
    choose(pg, P, 2, 'missed')
    pg.wait_for_timeout(100)
    check(all(b for b, _ in state(f'.pgate[data-prog="{P}"]')), 'gates: both chosen, still covered until Check')
    pg.locator(f'.pgate[data-prog="{P}"][data-first] .gate-predict').click()
    pg.wait_for_timeout(300)
    check(pg.evaluate('document.activeElement.classList.contains("pred-check")'), 'gates: with both chosen, Predict now focuses the Check button')
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(100)
    st = state(f'.pgate[data-prog="{P}"]')
    check(all(not b and c for b, c in st), f'gates: Check opens 08\'s sections, and their covers are gone ({st})')
    pg.wait_for_timeout(200)
    said = pg.evaluate("() => [...document.querySelectorAll('[aria-live=polite]')].map(e => e.textContent).join(' | ')")
    check(I['pg_opened'].replace('{p}', '08') in said, f'gates: the opening is announced ({said[:80]})')
    # Show anyway, on 04's covered part, opens them and 04's memory scene
    pg.locator('.pgate[data-prog="04-overflow-into-neighbour"][data-first]:not(.xgate) > .gate-cover .gate-show').focus()
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(150)
    foc = pg.evaluate("() => !!document.activeElement.closest('.pgate[data-prog=\"04-overflow-into-neighbour\"]') && document.activeElement.classList.contains('gate-body')")
    check(foc, 'gates: after Show anyway the focus is on what opened, not on the cover that went away')
    shown = pg.evaluate("() => (JSON.parse(localStorage.getItem('msih-scene-shown') || '{}'))['04-overflow-into-neighbour']")
    st = state('.pgate[data-prog="04-overflow-into-neighbour"]')
    check(bool(shown) and all(not b for b, _ in st), f'gates: Show anyway opens the covered parts and is remembered ({st})')
    # a quiz's explanation opens when the quiz is answered
    pg.goto(f'{BASE}/spatial.html')
    pg.evaluate("() => localStorage.setItem('msih-scene-shown', JSON.stringify({'01-heap-overflow': 1}))")
    pg.reload()
    pg.wait_for_timeout(300)
    qg = pg.locator('.qgate[data-quiz="q-uth-check"]')
    check(state('.qgate[data-quiz="q-uth-check"]') == [[True, False]], 'gates: the explanation under q-uth-check waits for its answer')
    pg.locator('.quiz[data-quiz="q-uth-check"] .opt').first.click()
    check(state('.qgate[data-quiz="q-uth-check"]') == [[False, True]], 'gates: answering q-uth-check opens it')
    # a link into a covered part lands on its program's cover
    pg.goto(f'{BASE}/hardware.html#replay-01-heap-overflow')
    pg.wait_for_url(lambda u: 'spatial.html' in u, timeout=5000)
    pg.wait_for_timeout(400)
    pg.evaluate("() => localStorage.removeItem('msih-scene-shown')")
    pg.goto(f'{BASE}/spatial.html#replay-02-stack-overflow')
    pg.wait_for_timeout(500)
    landed = pg.evaluate('''() => { const a = document.activeElement, c = a && a.closest('.pgate'); const r = a.getBoundingClientRect();
        return [a.classList.contains('gate-cover'), c && c.getAttribute('data-prog'), Math.round(r.top)]; }''')
    check(landed[0] and landed[1] == '02-stack-overflow' and 0 <= landed[2] < 300, f'gates: a link into 02\'s covered replay lands on its cover ({landed})')
    # F1: two rows on one page keep each other's answers; Chapter 5 scores both
    pg.evaluate("() => { localStorage.removeItem('msih-predictions'); }")
    pg.reload()
    pg.wait_for_timeout(300)
    for prog in ('02-stack-overflow', '03-off-by-one'):
        for j in range(3):
            choose(pg, prog, j, 'caught')
    choose(pg, '01-heap-overflow', 0, 'caught')
    pg.reload()
    pg.wait_for_timeout(300)
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-predictions') || '{}')")
    kept = all(f'{prog}:{j}' in saved for prog in ('02-stack-overflow', '03-off-by-one') for j in range(3)) and '01-heap-overflow:0' in saved
    check(kept, f'predictions: rows on one page keep each other\'s answers after a reload ({sorted(saved)})')
    for prog in ('02-stack-overflow', '03-off-by-one'):
        pg.locator(f'[data-widget=predict][data-arg="{prog}"] button.pred-check').click()
    pg.goto(f'{BASE}/compared.html')
    pg.wait_for_timeout(300)
    score = pg.locator('[data-widget=matrix] .score b').inner_text()
    check(score.split()[-1] == '4', f'predictions: Chapter 5 scores 4 cells: 02\'s ASan and Capstone and 03\'s ASan, checked here, and 08\'s ASan checked above (the Capstone cells of 03 and 08 are open questions); x86-64 is recall, and 01, chosen but not checked, is not scored (got "{score}")')
    check(not errs, f'gates: no page errors {errs[:2]}')
    ctx.close()


def choose(pg, P, j, v, scope=None):
    """Choose v ('caught' = stopped, 'missed' = not stopped) for program P on machine j (0 x86-64, 1 ASan, 2 Capstone):
    the radio of that choice in P's row (scope: a widget selector; default the program's own row, else any grid)."""
    sel = scope or f'[data-widget=predict][data-arg="{P}"]'
    if pg.locator(sel).count() == 0:
        sel = '[data-widget=predict]'
    grp = pg.locator(f'{sel} [role=radiogroup][data-key="{P}:{j}"]')
    if grp.count():
        grp.first.locator(f'[role=radio][data-v="{v}"]').click(force=True)   # a locked row ignores it (aria-disabled)
        return
    # the cycling cell of earlier versions (? -> stopped -> not stopped): kept so this test fires on them
    c = pg.locator(f'{sel} .pcell[data-key="{P}:{j}"]').first
    for _ in range(1 if v == 'caught' else 2):
        c.click()


def covered(pg, P):
    """True for each of P's covered parts whose body is not rendered"""
    return pg.evaluate('P => [...document.querySelectorAll(`.pgate[data-prog="${P}"] > .gate-body`)].map(b => getComputedStyle(b).display === "none" && b.offsetHeight === 0)', P)


def test_predict_check(b):
    """A1: a prediction is two explicit choices per machine (a radio group), and nothing opens on a choice: only "Check
    my prediction" does, once ASan and Capstone are chosen. The row then keeps its answer, and Chapter 5 scores what was
    chosen when it was checked (or when "Show anyway" showed the outcome). Keyboard: one Tab stop per group, arrows move
    and choose, aria-checked carries the state, a role=status line says what changed."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/non-linear.html')
    pg.wait_for_timeout(300)
    I = pg.evaluate('window.EDU.i18n')
    P = '08-intra-object'
    for j, v in ((0, 'missed'), (1, 'missed'), (2, 'missed')):
        choose(pg, P, j, v)
    pg.wait_for_timeout(150)
    st = covered(pg, P)
    check(len(st) >= 1 and all(st), f'predict: choosing "not stopped" for ASan and Capstone opens nothing before Check ({st})')
    scene = pg.locator('.w[data-widget=scene][data-arg^="08-"]')
    scene.evaluate('w => { let d = w.previousElementSibling; while (d && d.tagName !== "DETAILS") d = d.previousElementSibling; if (d) d.open = true; }')
    pg.locator('.quiz[data-quiz="q08-x86"] .opt').first.click()
    pg.wait_for_timeout(150)
    check(scene.locator('.sc-row.covered').count() == 2, 'predict: the scene keeps ASan and Capstone covered before Check')
    row = pg.locator(f'[data-widget=predict][data-arg="{P}"]')
    btn = row.locator('button.pred-check')
    check(btn.count() == 1, 'predict: the row has a "Check my prediction" button')
    g = row.locator(f'[role=radiogroup][data-key="{P}:1"]')
    radios = g.locator('[role=radio]')
    check(radios.count() == 2 and [radios.nth(k).get_attribute('aria-checked') for k in range(2)] == ['false', 'true'],
          'predict: the ASan cell is a radio group of two, "not stopped" checked')
    check(g.get_attribute('aria-labelledby') is not None or g.get_attribute('aria-label') is not None, 'predict: each group is named')
    # keyboard: the checked radio is the group's one Tab stop; arrows move and choose
    tabs = [radios.nth(k).get_attribute('tabindex') for k in range(2)]
    check(tabs == ['-1', '0'], f'predict: roving tabindex on the checked radio ({tabs})')
    radios.nth(1).focus()
    pg.keyboard.press('ArrowLeft')
    pg.wait_for_timeout(100)
    foc = pg.evaluate('document.activeElement.getAttribute("data-v")')
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-predictions') || '{}')")
    check(foc == 'caught' and radios.nth(0).get_attribute('aria-checked') == 'true' and saved.get(f'{P}:1') == 'caught',
          f'predict: ArrowLeft moves to "stopped" and chooses it ({foc}, {saved.get(P + ":1")})')
    stat = row.locator('[role=status]').inner_text()
    check(I['you_caught'] in stat, f'predict: the row\'s status line says the new value ({stat!r})')
    pg.keyboard.press('ArrowRight')
    pg.keyboard.press('ArrowRight')   # wraps
    check(radios.nth(0).get_attribute('aria-checked') == 'true', 'predict: arrows wrap within the group')
    pg.keyboard.press('ArrowRight')
    check(radios.nth(1).get_attribute('aria-checked') == 'true', 'predict: back to "not stopped"')
    # Clear empties the row; Check is not ready then
    row.locator('button.pred-clear').click()
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-predictions') || '{}')")
    check(not any(k.startswith(P) for k in saved) and btn.get_attribute('aria-disabled') == 'true',
          f'predict: Clear empties the row and Check waits ({sorted(saved)})')
    btn.click(force=True)   # aria-disabled: Playwright would wait for it to be enabled
    check(all(covered(pg, P)) and I['pred_need'] in row.locator('[role=status]').inner_text(),
          'predict: Check with nothing chosen opens nothing and says what is missing')
    choose(pg, P, 2, 'missed')
    check(btn.get_attribute('aria-disabled') == 'true', 'predict: Capstone alone does not make Check ready')
    choose(pg, P, 1, 'missed')
    check(btn.get_attribute('aria-disabled') == 'false', 'predict: ASan and Capstone chosen make Check ready')
    check(all(covered(pg, P)), 'predict: still nothing open before Check')
    btn.focus()
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(200)
    st = covered(pg, P)
    check(st and not any(st), f'predict: Check opens 08\'s covered parts ({st})')
    check(scene.locator('button.sc-row').count() == 3, 'predict: Check uncovers the scene\'s ASan and Capstone')
    said = pg.evaluate("() => [...document.querySelectorAll('[aria-live=polite],[role=status]')].map(e => e.textContent).join(' | ')")
    check(I['pg_opened'].replace('{p}', '08') in said, f'predict: the opening is announced ({said[:100]})')
    check(pg.evaluate('document.activeElement.classList.contains("pred-check")'), 'predict: focus stays on the Check button')
    # checked: the row keeps its answer
    radios.nth(0).click(force=True)
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-predictions') || '{}')")
    chk = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-checked') || '{}')")
    check(saved.get(f'{P}:1') == 'missed' and radios.nth(0).get_attribute('aria-disabled') == 'true' and chk.get(P, {}).get('1') == 'missed',
          f'predict: a checked row is locked and its snapshot kept ({chk.get(P)})')
    # Show anyway freezes the row as it stands (here: x86-64 only), and Chapter 5 scores only what was in it then
    P4 = '04-overflow-into-neighbour'
    choose(pg, P4, 0, 'missed')
    pg.locator(f'.pgate[data-prog="{P4}"][data-first] > .gate-cover .gate-show').click()
    pg.wait_for_timeout(150)
    choose(pg, P4, 2, 'caught')
    chk = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-checked') || '{}')")
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-predictions') || '{}')")
    check(chk.get(P4, {}).get('2') is None and f'{P4}:2' not in saved, f'predict: after Show anyway the row is frozen as it was ({chk.get(P4)})')
    pg.goto(f'{BASE}/compared.html')
    pg.wait_for_timeout(300)
    score = pg.locator('[data-widget=matrix] .score b').inner_text()
    # 08: x86-64 † (recall, not scored), ASan scored, Capstone an open question (not scored); 04: x86-64 only, recall
    check(score.split()[-1] == '1', f'predict: Chapter 5 scores the checked ASan and Capstone cells only (08 ASan; its Capstone cell is an open question; 04\'s x86-64 is recall) (got "{score}")')
    # Chapter 5's grid: rows checked in a chapter are locked there too; Check my predictions checks the rest
    P1 = '01-heap-overflow'
    grid = '[data-widget=predict]'
    choose(pg, P1, 1, 'caught', grid)
    choose(pg, P1, 2, 'caught', grid)
    pg.locator(f'{grid} button.pred-check').click()
    pg.wait_for_timeout(200)
    score = pg.locator('[data-widget=matrix] .score b').inner_text()
    check(score.split()[-1] == '3', f'predict: Chapter 5\'s Check scores 01 too and the table updates (got "{score}")')
    locked = pg.locator(f'{grid} [role=radiogroup][data-key="{P}:2"] [role=radio]').first.get_attribute('aria-disabled')
    check(locked == 'true', 'predict: a row checked in its chapter is locked in Chapter 5\'s grid')
    # Clear (Chapter 5) forgets predictions, checks and Show anyway, so a laptop can be covered again
    pg.locator(f'{grid} button.pred-reset').click()   # the first press only asks
    pg.wait_for_timeout(150)
    kept = pg.evaluate("() => Object.keys(JSON.parse(localStorage.getItem('msih-checked') || '{}')).length")
    check(kept > 0 and pg.locator(f'{grid} button.pred-reset[data-armed]').count() == 1, f'predict: Clear asks before it clears every chapter ({kept} checks kept)')
    pg.locator(f'{grid} button.pred-reset').click()
    pg.wait_for_timeout(150)
    left = pg.evaluate("() => ['predictions', 'checked', 'scene-shown'].map(k => JSON.parse(localStorage.getItem('msih-' + k) || '{}')).map(o => Object.keys(o).length)")
    check(left == [0, 0, 0], f'predict: Clear forgets predictions, checks and Show anyway ({left})')
    pg.goto(f'{BASE}/non-linear.html')
    pg.wait_for_timeout(300)
    check(all(covered(pg, P)) and all(covered(pg, P4)), 'predict: after Clear 04 and 08 are covered again')
    check(not errs, f'predict: no page errors {errs[:2]}')
    ctx.close()
    # migration: a reader of the earlier version who predicted ASan and Capstone (no checks stored) keeps the parts open
    # and the score; a program shown anyway is frozen as it was. Control: with the checks key present nothing is added.
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/glossary.html')
    seed = {f'{P}:1': 'missed', f'{P}:2': 'missed', f'{P1}:0': 'missed', f'{P1}:2': 'caught', f'{P4}:0': 'missed'}
    def run(checks):
        pg.evaluate('() => localStorage.clear()')
        pg.evaluate('([p, c]) => { localStorage.setItem("msih-predictions", JSON.stringify(p)); localStorage.setItem("msih-scene-shown", JSON.stringify({"04-overflow-into-neighbour": true}));'
                    ' if (c) localStorage.setItem("msih-checked", JSON.stringify(c)); }', [seed, checks])
        pg.goto(f'{BASE}/non-linear.html')
        pg.wait_for_timeout(300)
        return pg.evaluate("() => JSON.parse(localStorage.getItem('msih-checked') || 'null')"), covered(pg, P)
    chk, st = run(None)
    check(chk and sorted(chk) == [P4, P] and chk[P].get('2') == 'missed' and chk[P4].get('0') == 'missed' and st and not any(st),
          f'predict migration: rows predicted for ASan and Capstone, and programs shown anyway, count as checked ({chk})')
    check(P1 not in (chk or {}), 'predict migration: a row with Capstone only is not checked')
    chk, st = run({})
    check(chk == {} and all(st), f'predict migration: with the checks key present nothing is added (control) ({chk})')
    ctx.close()


SHOWN_ALL = ("try { localStorage.setItem('msih-scene-shown', JSON.stringify(Object.fromEntries(window.EDU.matrix.map(r => [r.prog, 1])))); "
             "localStorage.setItem('msih-checked', '{}'); } catch (e) {}")


def test_scene_a11y(b):
    """The memory scenes and the decoder, by keyboard and screen reader (round 4): a scene opened from the keyboard
    says so once and does not play by itself (control: opened with the mouse, it plays); Show anyway leaves the focus in
    the scene, also after the emulator's late redraw; an image description has the scene's value as "n = 17" and no
    "value None"; the pointer chips name the machine whose layout they show; choosing a machine is said; the decoder
    says what a field works out to, which program it switched to, and what the FPGA line adds."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(300)
    I = pg.evaluate('window.EDU.i18n')
    w1 = pg.locator('.w[data-widget=scene][data-arg^="01-"]')
    opt = pg.locator('.quiz[data-quiz="q01-x86"] .opt').first
    opt.focus()
    pg.keyboard.press('Enter')
    w1.scroll_into_view_if_needed()
    pg.wait_for_timeout(2500)
    live = w1.locator('p.sr-only[aria-live]').first.text_content()
    play = w1.locator('.sc-play').inner_text()
    stepno = w1.locator('.sc-narr .stepno').inner_text()
    check(I.get('sc_opened', '\u0000sc_opened').split('{n}')[0] in live, f'scene a11y: opened from the keyboard, the scene says so once ({live!r})')
    check(I['play'] in play, f'scene a11y: opened from the keyboard, it does not play by itself ({play!r}, {stepno!r})')
    # control: opened with the mouse and scrolled into view, the same kind of scene plays
    w2 = pg.locator('.w[data-widget=scene][data-arg^="02-"]')
    pg.locator('.quiz[data-quiz="q02-x86"] .opt').first.click()
    pg.mouse.wheel(0, 10)
    w2.scroll_into_view_if_needed()
    pg.wait_for_timeout(900)
    moved = w2.locator('.sc-play').inner_text()
    check(I['pause'] in moved or w2.locator('.sc-narr .stepno').inner_text() != stepno,
          f'scene a11y (control): opened with the mouse, the scene plays ({moved!r})')
    # Show anyway, by keyboard: the focus stays in the scene, after the emulator answers too
    show = w1.locator('.sc-row.covered .sc-show').first
    show.focus()
    pg.keyboard.press('Enter')
    pg.wait_for_timeout(2500)
    where = pg.evaluate("() => { const a = document.activeElement; return [a.tagName, a.getAttribute('data-m'), !!a.closest('.w[data-widget=scene]')]; }")
    check(where[2] and where[1] == 'asan', f'scene a11y: after Show anyway the focus is on the ASan row, also after the redraws ({where})')
    # choosing a machine is said
    w1.locator('button.sc-row[data-m="cap"]').click()
    said = w1.locator('p.sr-only[aria-live]').first.text_content()
    check(I.get('sc_drawing', '\u0000sc_drawing').replace('{m}', I['m_cap']) in said, f'scene a11y: choosing Capstone is said ({said!r})')
    aria = w1.locator('svg.sc-svg').get_attribute('aria-label')
    check('None' not in aria and 'n = ' in aria, f'scene a11y: 01\'s image says "n = ..." ({aria[:70]!r})')
    pg.goto(f'{BASE}/non-linear.html')
    pg.evaluate(SHOWN_ALL)
    pg.reload()
    pg.wait_for_timeout(400)
    w10 = pg.locator('.w[data-widget=scene][data-arg^="10-"]')
    w10.locator('.sc-transport .btn').nth(3).click()   # to the end
    aria = w10.locator('svg.sc-svg').get_attribute('aria-label')
    chips = w10.locator('.sc-ptrs').inner_text()
    check('None' not in aria and ', value' not in aria and ', значение' not in aria, f'scene a11y: 10\'s image has no "value None" ({aria[:70]!r})')
    check(chips.startswith(I['m_x86'] + ':'), f'scene a11y: 10\'s pointer chips name the machine they show ({chips[:40]!r})')
    narr = w10.locator('.sc-narr').inner_text()
    check('distance' in narr or pg.evaluate("window.EDU.scenes.scenes['10-overflow-between-locals'].names.d") == 'distance',
          'scene a11y: 10\'s narration calls the variable distance, as the source does')
    # the decoder
    d = pg.locator('[data-widget=decoder]').first
    said = lambda: d.locator('p.sr-only[aria-live]').text_content()
    d.locator('.fl button.k-pc').first.click()
    E = pg.evaluate('window.EDU')
    prog = d.locator('select option:checked').inner_text()
    fl = E['qemu']['programs'][prog]['faults'][0]
    site = E['sites'][prog]['symbol']
    check(fl['objdump'] in said() and site in said() and fl['offset'] in said(), f'decoder a11y: pc says its offset, address and function ({said()[:90]!r})')
    check(d.locator('mark.fl-hit').count() == 1, 'decoder a11y: the refused instruction is marked')
    d.locator('select').select_option(index=1)
    p2 = d.locator('select option:checked').inner_text()
    check(I.get('dec_said_prog', '\u0000dec_said_prog').split('{p}')[0] + p2 in said(), f'decoder a11y: switching the program says which ({said()[:60]!r})')
    d.locator('.controls .btn').click()
    check(I.get('dec_said_cmp', '\u0000dec_said_cmp').split('{s}')[0] in said() or I['dec_no_board'] in said(), f'decoder a11y: Compare says what appeared ({said()[:70]!r})')
    check(not errs, f'scene a11y: no page errors {errs[:2]}')
    ctx.close()


def test_round4_misc(b):
    """Round 4, the rest: stored values of the wrong type are ignored (C7); a warm load of a link into a covered part
    lands on its cover (C2); the GitHub Pages prefix move takes 'seen' and applies the moved theme (C3; control: once
    moved, nothing is copied); without JavaScript there are no quiz or hidden-comment buttons (C8); the emulator runs
    on Enter and says a repeated default as a count (B36); a command that scrolls sideways is a named Tab stop (B38)."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/glossary.html')
    pg.evaluate("""() => { localStorage.setItem('msih-predictions', '"str"'); localStorage.setItem('msih-seen', '"s"');
                         localStorage.setItem('msih-checked', '[1]'); localStorage.setItem('msih-scene-shown', '7'); localStorage.setItem('msih-quiz', '"q"'); }""")
    for page in ('index.html', 'spatial.html', 'compared.html'):
        pg.goto(f'{BASE}/{page}')
        pg.wait_for_timeout(300)
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(300)
    choose(pg, '01-heap-overflow', 1, 'caught')
    choose(pg, '01-heap-overflow', 2, 'caught')
    pg.locator('[data-widget=predict][data-arg="01-heap-overflow"] button.pred-check').click()
    pg.wait_for_timeout(150)
    st = covered(pg, '01-heap-overflow')
    check(not errs and st and not any(st), f'storage of the wrong type: no page errors, and predicting still works ({errs[:1]}, {st})')
    errs.clear()
    # C2: a warm load (reload) of a link into a covered part still lands on its cover
    pg.evaluate('() => localStorage.clear()')
    pg.goto(f'{BASE}/spatial.html#replay-02-stack-overflow')
    pg.wait_for_timeout(400)
    pg.reload()
    pg.wait_for_timeout(800)
    got = pg.evaluate("() => { const a = document.activeElement; return [a.tagName, a.className, (a.closest('.pgate') || {getAttribute: () => null}).getAttribute('data-prog')]; }")
    check('gate-cover' in got[1] and got[2] == '02-stack-overflow', f'a reload of a link into a covered part lands on its cover ({got})')
    ctx.close()
    # C3: the prefix move on GitHub Pages, served here under that name
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    ctx.route('https://edu-test.github.io/**', lambda route: route.fulfill(response=route.fetch(url=route.request.url.replace('https://edu-test.github.io', BASE))))
    pg = ctx.new_page()
    def moved(pre_moved):
        pg.goto('https://edu-test.github.io/glossary.html')
        pg.evaluate('m => { localStorage.clear(); localStorage.setItem("edu-seen", JSON.stringify({"intro.html": true})); localStorage.setItem("edu-theme", "dark"); if (m) localStorage.setItem("msih-moved", "1"); }', pre_moved)
        pg.goto('https://edu-test.github.io/index.html')
        pg.wait_for_timeout(300)
        return pg.evaluate("() => [localStorage.getItem('msih-seen'), document.documentElement.getAttribute('data-theme')]")
    got = moved(False)
    check(got[0] and 'intro.html' in got[0] and got[1] == 'dark', f'prefix move: "seen" is moved and the moved theme applies at once ({got})')
    got = moved(True)
    check(got[0] is None and got[1] != 'dark', f'prefix move, control: once moved, nothing is copied ({got})')
    ctx.close()
    # C8: no JavaScript
    ctx = b.new_context(java_script_enabled=False)
    pg = ctx.new_page()
    pg.goto(f'{BASE}/spatial.html')
    vis = pg.evaluate("() => [...document.querySelectorAll('.quiz .opt, .hid-cmt')].filter(e => e.offsetParent !== null).length")
    n = pg.evaluate("() => document.querySelectorAll('.quiz .opt, .hid-cmt').length")
    check(n > 0 and vis == 0, f'no JavaScript: none of the {n} quiz and hidden-comment buttons is shown ({vis} visible)')
    ctx.close()
    # B36: the emulator runs on Enter; the repeated default is said as a count. B38: a sideways command is a Tab stop
    ctx = b.new_context(viewport={'width': 320, 'height': 800})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/labs.html')
    pg.wait_for_timeout(400)
    I = pg.evaluate('window.EDU.i18n')
    w = pg.locator('[data-widget=emu]')
    w.locator('select.emu-pick').select_option('02-stack-overflow')
    said = w.locator('[role=status]').inner_text()
    hint = w.locator('.emu-hint').inner_text()
    check(re.search(r'\b23\b', hint) is not None and 'AAAAA' not in hint, f'emulator: the default is said as a count ({hint[:90]!r})')
    check(I['emu_arg_name'] in said, f'emulator: another program says its argument field ({said!r})')
    w.locator('.emu-arg').fill('AAAA')
    w.locator('.emu-arg').press('Enter')
    pg.wait_for_function('w => !w.querySelector(".emu-result").hidden', arg=w.element_handle(), timeout=20000)
    check(w.locator('.emu-result').is_visible(), 'emulator: Enter in the argument runs it')
    pg.goto(f'{BASE}/compared.html')
    pg.evaluate(SHOWN_ALL)
    pg.reload()
    pg.wait_for_timeout(500)
    bad = pg.evaluate("""() => [...document.querySelectorAll('main pre')].filter(p => p.offsetParent !== null && p.scrollWidth > p.clientWidth + 2)
        .filter(p => !(p.getAttribute('tabindex') === '0' && p.getAttribute('aria-label'))).map(p => p.textContent.slice(0, 40))""")
    check(not bad, f'at 320 px every listing or command that scrolls sideways is a named Tab stop ({bad[:2]})')
    ctx.close()


def test_addendum(b):
    """Round 4 with the pages engineer's exercise gates: an exercise is ONE cover listing its programs (data-progs),
    open once each is checked or shown, whose text names the programs still missing and their chapters; a link into a
    part covered twice lands on the outermost cover; the prediction row labels x86-64 as recall; a reading place saved
    on a renumbered exercise's old id follows the page's alias."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    errs = []
    pg.on('pageerror', lambda e: errs.append(str(e)))
    pg.goto(f'{BASE}/non-linear.html')
    pg.wait_for_timeout(300)
    I = pg.evaluate('window.EDU.i18n')
    xg = pg.locator('.pgate.xgate[data-progs*="01-heap-overflow"]')
    nested = pg.evaluate("() => document.querySelectorAll('.pgate .pgate.xgate, .pgate.xgate .pgate').length")
    check(xg.count() == 1 and nested == 0, f'exercise gate: Exercise 2 is one cover, not nested ones ({xg.count()}, {nested} nested)')
    say = lambda: xg.locator(':scope > .gate-cover .gate-say').inner_text()
    t0 = say()
    check(I['xg_in'].replace('{p}', '01').replace('{c}', '1') in t0 and I['xg_here'].replace('{p}', '04') in t0,
          f'exercise gate: the cover names each missing program and its chapter ({t0[-90:]!r})')
    for P in ('04-overflow-into-neighbour', '10-overflow-between-locals', '08-intra-object'):
        choose(pg, P, 1, 'caught'); choose(pg, P, 2, 'caught')
        pg.locator(f'[data-widget=predict][data-arg="{P}"] button.pred-check').click()
    pg.wait_for_timeout(150)
    t1 = say()
    body_hidden = lambda: xg.evaluate('g => getComputedStyle(g.querySelector(":scope > .gate-body")).display === "none"')
    check(body_hidden() and I['xg_here'].replace('{p}', '04') not in t1 and I['xg_in'].replace('{p}', '02').replace('{c}', '1') in t1,
          f'exercise gate: this chapter\'s programs checked, still covered for Chapter 1\'s ({t1[-70:]!r})')
    pg.evaluate("""() => { const c = JSON.parse(localStorage.getItem('msih-checked') || '{}');
        for (const P of ['01-heap-overflow', '02-stack-overflow', '03-off-by-one']) c[P] = {'0': null, '1': 'caught', '2': 'caught', how: 'check'};
        localStorage.setItem('msih-checked', JSON.stringify(c)); }""")
    pg.reload()
    pg.wait_for_timeout(300)
    check(not body_hidden(), 'exercise gate: every program checked opens it')
    # Show anyway on the exercise shows each of its programs (here Chapter 4's, 07 and 08)
    pg.goto(f'{BASE}/integrity.html')
    pg.wait_for_timeout(300)
    xg2 = pg.locator('.pgate.xgate[data-progs*="07-use-after-return"]')
    xg2.locator(':scope > .gate-cover .gate-show').click()
    pg.wait_for_timeout(150)
    shown = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-scene-shown') || '{}')")
    check(xg2.evaluate('g => getComputedStyle(g.querySelector(":scope > .gate-body")).display !== "none"') and shown.get('07-use-after-return') and shown.get('08-intra-object'),
          f'exercise gate: Show anyway opens it and shows each of its programs ({sorted(shown)})')
    ctx.close()
    # a link into a part covered twice (a quiz's explanation inside a program's covered part) lands on the outer cover
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(300)
    got = pg.evaluate("""() => { const e = [...document.querySelectorAll('.pgate .qgate [id]')][0]; if (!e) return null;
        location.hash = e.id; return e.id; }""")
    pg.wait_for_timeout(300)
    where = pg.evaluate("() => { const a = document.activeElement; return [a.classList.contains('gate-cover'), !!a.closest('.qgate'), (a.closest('.pgate') || {getAttribute: () => null}).getAttribute('data-prog')]; }")
    check(got and where[0] and not where[1] and where[2] == '01-heap-overflow', f'a link into a part covered twice lands on the outer cover ({got}, {where})')
    head = pg.locator('[data-widget=predict][data-arg="01-heap-overflow"] th[scope=col]').nth(1).inner_text()
    check(I['pred_recall'] in head, f'the prediction row labels x86-64 as recall ({head!r})')
    # a reading place saved on an old exercise id follows the alias
    pg.evaluate("() => { localStorage.clear(); localStorage.setItem('msih-resume', JSON.stringify({pages: {'spatial.html': {id: 'ex3', i: 9, n: 12, done: false, t: Date.now()}}})); }")
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(300)
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-resume')).pages['spatial.html'].id")
    lab = dict(map(tuple, [p for p in pg.evaluate('window.EDU.pages') if p['file'] == 'spatial.html'][0]['sections']))
    bar = pg.locator('.resume-bar')
    check(saved == 'ex1' and bar.count() == 1 and lab['ex1'] in bar.inner_text(), f'resume: a place saved on #ex3 continues at #ex1 ({saved})')
    check(not errs, f'addendum: no page errors {errs[:2]}')
    ctx.close()


def test_storage_failure(b):
    """With storage blocked (the getter throws) or refusing to write (setItem throws), a prediction still cycles and the
    sections still open, from page-local state."""
    for mode, script in (('setItem throws', "Storage.prototype.setItem = function () { throw new DOMException('quota', 'QuotaExceededError'); };"),
                         ('storage blocked', "Object.defineProperty(window, 'localStorage', { get() { throw new DOMException('denied', 'SecurityError'); } });")):
        ctx = b.new_context(viewport={'width': 1280, 'height': 900})
        ctx.add_init_script(script)
        pg = ctx.new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto(f'{BASE}/spatial.html')
        pg.wait_for_timeout(300)
        grp = pg.locator('[data-widget=predict][data-arg="01-heap-overflow"] [role=radiogroup][data-key="01-heap-overflow:1"]')
        states = []
        for v in ('caught', 'missed', 'caught'):
            choose(pg, '01-heap-overflow', 1, v)
            states.append(grp.locator('[role=radio][aria-checked=true]').get_attribute('data-v'))
        choose(pg, '01-heap-overflow', 2, 'caught')
        pg.wait_for_timeout(150)
        early = pg.evaluate("() => [...document.querySelectorAll('.pgate[data-prog=\"01-heap-overflow\"] > .gate-body')].some(b => getComputedStyle(b).display !== 'none')")
        pg.locator('[data-widget=predict][data-arg="01-heap-overflow"] button.pred-check').click()
        pg.wait_for_timeout(150)
        opened = pg.evaluate("() => [...document.querySelectorAll('.pgate[data-prog=\"01-heap-overflow\"] > .gate-body')].every(b => getComputedStyle(b).display !== 'none')")
        check(states == ['caught', 'missed', 'caught'] and not early and opened,
              f'storage {mode}: the ASan choice changes ({states}), nothing opens before Check ({early}), Check opens 01\'s sections ({opened})')
        pg.locator('.pgate[data-prog="02-stack-overflow"][data-first]:not(.xgate) > .gate-cover .gate-show').click()
        pg.wait_for_timeout(150)
        opened = pg.evaluate("() => [...document.querySelectorAll('.pgate[data-prog=\"02-stack-overflow\"] > .gate-body')].every(b => getComputedStyle(b).display !== 'none')")
        check(opened and not errs, f'storage {mode}: Show anyway opens 02\'s sections, no page errors ({errs[:1]})')
        note = pg.locator('[data-widget=predict][data-arg="01-heap-overflow"] .pred-nostore').count()
        check(note == 1, f'storage {mode}: the row says that Chapter 5 cannot score it after leaving the page ({note})')
        # Chapter 5: covered on load, and its one Show anyway opens every row and every covered part on this page
        pg.goto(f'{BASE}/compared.html')
        pg.wait_for_timeout(300)
        cov = pg.locator('[data-widget=matrix] tr.row-covered').count()
        pg.locator('[data-widget=matrix] .matrix-cover .gate-show').click()
        pg.wait_for_timeout(200)
        left = pg.locator('[data-widget=matrix] tr.row-covered').count()
        shut = pg.evaluate("() => [...document.querySelectorAll('.pgate.xgate > .gate-body')].filter(b => b.hidden).length")
        check(cov > 0 and left == 0 and shut == 0 and not errs, f'storage {mode}: Chapter 5\'s Show anyway opens every row ({cov} -> {left}) and covered part ({shut} closed)')
        ctx.close()
    # with storage working, Chapter 5's Show anyway is remembered, and no storage note shows
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/compared.html')
    pg.wait_for_timeout(300)
    note = pg.locator('.pred-nostore').count()
    pg.locator('.pgate.xgate[data-progs] > .gate-cover .gate-show').first.click()
    pg.wait_for_timeout(200)
    pg.reload()
    pg.wait_for_timeout(300)
    left = pg.locator('[data-widget=matrix] tr.row-covered').count()
    shut = pg.evaluate("() => [...document.querySelectorAll('.pgate.xgate > .gate-body')].filter(b => b.hidden).length")
    check(note == 0 and left == 0 and shut == 0, f'Chapter 5: a cover\'s Show anyway opens the whole page and is remembered (note {note}, rows {left}, parts {shut})')
    ctx.close()


def test_replaced_quizzes(b):
    """A returning reader's answer to a question replaced under its old id (round 5) is forgotten once; other answers
    stay, and an answer to the new question is kept after the marker is set."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    ctx.add_init_script("if (!sessionStorage.getItem('seeded')) { sessionStorage.setItem('seeded', '1'); localStorage.removeItem('msih-quiz-r5'); localStorage.setItem('msih-schema', '4');"
                        " localStorage.setItem('msih-quiz', JSON.stringify({'q-uth-check': 2, 'q-lim-07': 0, 'q01-x86': 1})); }")
    pg = ctx.new_page()
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(400)
    stored = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-quiz') || '{}')")
    answered = pg.locator('.quiz[data-quiz="q-uth-check"] .opt[aria-disabled=true]').count()
    check('q-uth-check' not in stored and 'q-lim-07' not in stored and stored.get('q01-x86') == 1 and answered == 0,
          f'quizzes: an old answer to a replaced question is forgotten once, others kept ({stored}, {answered} locked)')
    pg.evaluate("() => { const a = JSON.parse(localStorage.getItem('msih-quiz') || '{}'); a['q-uth-check'] = 2; localStorage.setItem('msih-quiz', JSON.stringify(a)); }")
    pg.reload()
    pg.wait_for_timeout(400)
    kept = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-quiz') || '{}')")
    check(kept.get('q-uth-check') == 2, f'quizzes: after the one-time clean-up a new answer is kept ({kept})')
    ctx.close()


def test_moved(b):
    """Old URLs keep working: every page the strand chapters replaced sends each #anchor it had (EDU.moved) to a page
    and element that exist, in this language; an unknown anchor lands on the page's default; without JavaScript the
    stub lists the new places."""
    ctx = b.new_context()
    pg = ctx.new_page()
    pg.goto(f'{BASE}/index.html')
    M = pg.evaluate('window.EDU.moved')
    check(sorted(M) == sorted(OLD_PAGES), f'moved: a map for each old page ({sorted(M)})')
    bad, n = [], 0
    for old, m in M.items():
        for a, to in m.items():
            pg.goto(f'{BASE}/{old}' + (f'#{a}' if a else ''))
            page, _, frag = to.partition('#')
            try:
                pg.wait_for_url(lambda u: u.split('#')[0].endswith('/' + page), timeout=5000)
            except Exception:
                bad.append((old, a, 'no redirect', pg.url))
                continue
            n += 1
            h = pg.evaluate('location.hash.slice(1)')
            if h != frag or (frag and pg.locator(f'[id="{frag}"]').count() != 1):
                bad.append((old, a, to, pg.url))
    check(not bad and n == sum(len(m) for m in M.values()) and n > 80,
          f'moved: {n} old page#anchor URLs land on an existing new anchor ({bad[:3]})')
    pg.goto(f'{BASE}/hardware.html#no-such-anchor')
    pg.wait_for_url(lambda u: 'hardware.html' not in u, timeout=5000)
    check(pg.url.endswith(M['hardware.html']['']), f'moved: an unknown anchor lands on the default ({pg.url})')
    # anchors a page that still exists has lost (the exercises renumbered in reading order, the old "What you need"):
    # the page sends each on to its new place
    bad = []
    for url, want in (('spatial.html#ex3', 'spatial.html#ex1'), ('non-linear.html#ex1', 'non-linear.html#ex2'),
                      ('temporal.html#ex1-more', 'temporal.html#ex2-more'), ('temporal.html#ex2', 'temporal.html#ex3'),
                      ('intro.html#needs', 'index.html#before')):
        pg.goto(f'{BASE}/{url}')
        try:
            pg.wait_for_url(lambda u: u.endswith('/' + want), timeout=5000)
        except Exception:
            bad.append((url, pg.url))
            continue
        frag = want.split('#')[1]
        if pg.locator(f'[id="{frag}"]').count() != 1:
            bad.append((url, 'no element', frag))
    check(not bad, f'moved: 5 old anchors on pages that still exist reach their new place ({bad[:3]})')
    ctx.close()
    ctx = b.new_context(java_script_enabled=False)
    pg = ctx.new_page()
    pg.goto(f'{BASE}/limits.html#cheri')
    links = pg.eval_on_selector_all('noscript a, main li a', 'as => as.map(a => a.getAttribute("href"))')
    check('compared.html#cheri' in links and len(links) == len(M['limits.html']), f'moved, no JavaScript: the stub lists every new place ({len(links)})')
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
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(200)
    check(pg.locator('.resume-bar').count() == 0, 'resume: no bar without saved progress')
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    primary = pg.locator('main .actions .btn.primary')
    check(not primary.inner_text().startswith(start) and primary.get_attribute('href') == 'intro.html',
          f'resume: the start page keeps "{primary.inner_text()}" without saved progress')
    # a round trip: read to a section in the other language, come back here, and continue there
    pg.goto(f'{other}/spatial.html')
    pg.wait_for_timeout(200)
    pg.evaluate("() => document.getElementById('stack-bounds').scrollIntoView()")
    pg.mouse.wheel(0, 40)
    pg.wait_for_timeout(300)
    on = pg.evaluate("() => (document.querySelector('.toc a.on') || {getAttribute: () => '#'}).getAttribute('href').slice(1)")
    saved = pg.evaluate("() => JSON.parse(localStorage.getItem('msih-resume') || 'null')")
    got = saved and saved['pages'].get('spatial.html', {}).get('id')
    check(on and got == on, f'resume: scrolling records the section the contents list marks ({got} vs {on})')
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    text, href = primary.inner_text(), primary.get_attribute('href')
    want = label('spatial.html', on)
    check(text.startswith(start) and want in text and href == f'spatial.html#{on}',
          f'resume: the start page continues at Chapter 1 · {want} ({text!r}, {href})')
    pg.goto(f'{BASE}/spatial.html')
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
    # a smooth scroll over a long chapter takes longer than a second: wait until it has stopped (at most 6 s)
    pg.wait_for_function('() => { const y = window.scrollY, s = window.__ys; window.__ys = y; return s === y; }', polling=300, timeout=6000)
    focus = pg.evaluate('document.activeElement && document.activeElement.id')
    top = pg.evaluate(f"() => document.getElementById('{on}').getBoundingClientRect().top")
    check(focus == on and 0 <= top < 200, f'resume: the jump lands on the heading and focuses it (focus {focus}, top {top:.0f})')
    check(pg.locator('.resume-bar').count() == 0, 'resume: the bar goes once used')
    # seeded progress survives the migrations from earlier versions (no schema yet), and dismissing it sticks
    reset()
    pg.evaluate("() => { localStorage.setItem('msih-quiz', '{}'); localStorage.setItem('msih-resume', JSON.stringify({pages: {'temporal.html': {id: 'cap-05', i: 3, n: 9, done: false, t: Date.now()}}})); }")
    pg.goto(f'{BASE}/temporal.html')
    pg.wait_for_timeout(300)
    bar = pg.locator('.resume-bar')
    check(bar.count() == 1 and label('temporal.html', 'cap-05') in bar.inner_text() and pg.evaluate("localStorage.getItem('msih-schema')") == '4',
          'resume: progress saved before the migrations (schema 3, then 4) still offers its bar')
    bar.locator('button.resume-x').click()
    check(pg.locator('.resume-bar').count() == 0 and pg.evaluate("document.activeElement.tagName") == 'H1', 'resume: dismiss removes the bar and focuses the title')
    pg.goto(f'{BASE}/temporal.html')
    pg.wait_for_timeout(200)
    check(pg.locator('.resume-bar').count() == 0, 'resume: a dismissed bar stays dismissed')
    # no bar when the reader arrives at a section, at the first section, or after reading to the end
    for entry, url, what in [({'id': 'cap-05', 'i': 3, 'n': 9, 'done': False}, 'temporal.html#lifetimes', 'a link to a section'),
                             ({'id': 'p05', 'i': 0, 'n': 9, 'done': False}, 'temporal.html', 'the first section'),
                             ({'id': 'cap-05', 'i': 3, 'n': 9, 'done': True}, 'temporal.html', 'a page read to the end')]:
        reset()
        pg.evaluate('e => localStorage.setItem("msih-resume", JSON.stringify({pages: {"temporal.html": Object.assign(e, {t: Date.now()})}}))', entry)
        pg.goto(f'{BASE}/{url}')
        pg.wait_for_timeout(200)
        check(pg.locator('.resume-bar').count() == 0, f'resume: no bar for {what}')
    # arriving at a section (a #link) and scrolling within it records that section
    reset()
    pg.goto(f'{BASE}/temporal.html#cap-05')
    pg.wait_for_timeout(300)
    pg.mouse.wheel(0, 40)
    pg.wait_for_timeout(300)
    got = pg.evaluate("() => ((JSON.parse(localStorage.getItem('msih-resume') || 'null') || {pages: {}}).pages['temporal.html'] || {}).id")
    check(got == 'cap-05', f'resume: a page opened at #cap-05 and scrolled within it records cap-05 (got {got})')
    pg.evaluate('e => localStorage.setItem("msih-resume", JSON.stringify({pages: {"temporal.html": Object.assign(e, {t: Date.now()})}}))',
                {'id': 'cap-05', 'i': 3, 'n': 9, 'done': True})
    pg.goto(f'{BASE}/index.html')
    pg.wait_for_timeout(200)
    nxt = pages['integrity.html']
    check(primary.get_attribute('href') == 'integrity.html' and nxt['title'] in primary.inner_text(),
          f'resume: after Chapter 3 read to the end, the start page continues with Chapter 4 ({primary.inner_text()!r})')
    check(not errs, f'resume: no page errors {errs[:2]}')
    ctx.close()
    # a phone: the bar fits the screen
    ctx = b.new_context(viewport={'width': 390, 'height': 844})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/index.html')
    pg.evaluate("() => localStorage.setItem('msih-resume', JSON.stringify({pages: {'temporal.html': {id: 'cap-07', i: 7, n: 12, done: false, t: Date.now()}}}))")
    pg.goto(f'{BASE}/temporal.html')
    pg.wait_for_timeout(300)
    box = pg.locator('.resume-bar').bounding_box()
    sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
    check(box is not None and box['x'] >= 0 and box['x'] + box['width'] <= 390 and sw[0] <= sw[1],
          f'resume: at 390 px the bar fits and the page does not scroll sideways ({box}, {sw})')
    ctx.close()


def test_migrate(b):
    """Progress kept under the old pages moves once to the new ones (core.js, schema 4): the place reached on an old page
    goes to the page and section it moved to (the latest where two old pages land on one), the old entries are kept, and
    a new page counts as read only when every old page that contributes to it was read. Positive control: the same
    seed with schema 4 already set must not move."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900})
    pg = ctx.new_page()
    pg.goto(f'{BASE}/glossary.html')
    I = pg.evaluate('window.EDU.i18n')
    start = I['resume_start'].split('{')[0]
    t0 = 1765850000000
    seed = {'pages': {'hardware.html': {'id': 'uaf', 'i': 3, 'n': 11, 'done': False, 't': t0},
                      'under-the-hood.html': {'id': 'stack-bounds', 'i': 5, 'n': 8, 'done': False, 't': t0 + 1000},
                      'limits.html': {'id': 'exact', 'i': 0, 'n': 10, 'done': False, 't': t0 + 500}}}
    seen = {'bugs.html': True, 'hardware.html': True, 'under-the-hood.html': True, 'intro.html': True}

    def run(schema):
        pg.evaluate('() => localStorage.clear()')
        pg.evaluate('([r, s, v]) => { localStorage.setItem("msih-resume", JSON.stringify(r)); localStorage.setItem("msih-seen", JSON.stringify(s));'
                    ' if (v) localStorage.setItem("msih-schema", String(v)); }', [seed, seen, schema])
        pg.goto(f'{BASE}/index.html')
        pg.wait_for_timeout(250)
        return (pg.evaluate("JSON.parse(localStorage.getItem('msih-resume'))"), pg.evaluate("JSON.parse(localStorage.getItem('msih-seen'))"),
                pg.locator('main .actions .btn.primary'))
    r, s, btn = run(None)
    P = r['pages']
    check(P.get('temporal.html', {}).get('id') == 'cap-05' and P.get('spatial.html', {}).get('id') == 'stack-bounds'
          and all(k in P for k in seed['pages']), f'migrate: old places move to temporal#cap-05 and spatial#stack-bounds, the old entries stay ({sorted(P)})')
    check(P['spatial.html'].get('from') == 'under-the-hood.html', 'migrate: two old pages land on spatial.html; the later place wins')
    check(btn.get_attribute('href') == 'spatial.html#stack-bounds' and btn.inner_text().startswith(start),
          f'migrate: the start page continues at the latest migrated place ({btn.get_attribute("href")})')
    check(s.get('intro.html') is True and s.get('labs.html') is not True and s.get('spatial.html') is not True and s.get('bugs.html') is True,
          f'migrate: Chapter 0 counts as read (its old pages were); the labs (machine.html unread) and Chapter 1 (limits.html, exercises.html unread) do not ({s})')
    # the positive path: every old page that makes up the labs (machine.html, and hardware.html's emulator section) read
    seen = dict(seen, **{'machine.html': True})
    _, s3, _ = run(None)
    check(s3.get('labs.html') is True and s3.get('temporal.html') is not True,
          f'migrate: the labs count as read once machine.html and hardware.html both were; Chapter 3 still does not ({s3})')
    r2, _, _ = run(4)
    check(sorted(r2['pages']) == sorted(seed['pages']), f'migrate: with schema 4 already set nothing moves (control) ({sorted(r2["pages"])})')
    ctx.close()


SCENE_PAGES = ['spatial.html', 'non-linear.html', 'temporal.html', 'integrity.html']


def test_scene(b):
    """The memory scenes of Chapters 1 to 4, one per program, each in its program's chapter. Each stays folded until its answer is on the page (its quiz, or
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
    leak_js = """w => { const out = [w.textContent];
        w.querySelectorAll('*').forEach(e => { for (const a of e.attributes) out.push(a.value); }); return out.join(' | '); }"""
    every = []
    for spage in SCENE_PAGES:
      pg.goto(f'{BASE}/{spage}')
      pg.wait_for_timeout(300)
      E = pg.evaluate('window.EDU')
      I = E['i18n']
      SC = E['scenes']['scenes']
      args = pg.eval_on_selector_all('.w[data-widget=scene]', 'ws => ws.map(w => w.dataset.arg)')
      check(all(E['prog_page'][a[:2]] == spage for a in args), f'scene: {spage} has only its own programs\' scenes ({args})')
      every += args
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
              # the row path: one of the two predictions is not enough, both are not enough either, Check opens
              choose(pg, P, 1, 'caught')
              check(w.locator('button.sc-row').count() == 1, 'scene 01: one of the two predictions is not enough')
              choose(pg, P, 2, 'caught')
              pg.wait_for_timeout(100)
              check(w.locator('button.sc-row').count() == 1, 'scene 01: both chosen uncover nothing before Check')
              pg.locator(f'[data-widget=predict][data-arg="{P}"] button.pred-check').click()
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
    check(sorted(a.split()[0] for a in every) == sorted(SC), f'scene: one scene per spec, over the chapters ({len(every)} of {len(SC)})')
    # 01: the byte loop, its numbers against the records
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(300)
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
    said = w.locator('p.sr-only[aria-live=polite]').text_content()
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
    pg.goto(f'{BASE}/spatial.html')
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
    ctx.add_init_script("try { localStorage.setItem('msih-scene-shown', JSON.stringify(Object.fromEntries("
                        "['01-heap-overflow','02-stack-overflow','03-off-by-one','04-overflow-into-neighbour','05-use-after-free',"
                        "'06-double-free','07-use-after-return','08-intra-object','09-forged-pointer','10-overflow-between-locals']"
                        ".map(n => [n, 1])))); } catch (e) {}")   # the sections below the rows open too
    pg = ctx.new_page()
    for spage in SCENE_PAGES:
        pg.goto(f'{BASE}/{spage}')
        pg.wait_for_timeout(300)
        pg.evaluate('() => document.querySelectorAll("main details").forEach(d => d.open = true)')   # quizzes in folds too
        for q in pg.locator('.quiz[data-quiz] .opt[data-right="1"]').all():
            q.click()
        pg.wait_for_timeout(200)
        for _ in range(20):   # each click removes its cover
            if not pg.locator('.w[data-widget=scene] .sc-row.covered .sc-show').count():
                break
            pg.locator('.w[data-widget=scene] .sc-row.covered .sc-show').first.click()
        sw = pg.evaluate('[document.documentElement.scrollWidth, window.innerWidth]')
        check(sw[0] <= sw[1] and pg.locator('.w[data-widget=scene].scene-closed').count() == 0,
              f'{spage}: scenes at 390 px, all open: no horizontal page scroll (scrollWidth {sw[0]})')
    ctx.close()


def test_scene_emu(b):
    """The Capstone line of every scene runs the recorded image in the emulator (EMULATED): 01 and 02 with every value
    of their control as the argument, the others as recorded. Each run must agree with the model's Capstone verdict and
    stop offset. Positive control: the emulator's nobounds mutant must show a disagreement, with the model's verdict."""
    ctx = b.new_context(viewport={'width': 1280, 'height': 900}, reduced_motion='reduce')
    pg = ctx.new_page()
    pg.goto(f'{BASE}/spatial.html')
    pg.wait_for_timeout(300)
    E = pg.evaluate('window.EDU')
    SC = E['scenes']['scenes']
    pg.evaluate("""() => { const p = {}; for (const r of window.EDU.matrix) for (let j = 0; j < 3; j++) p[r.prog + ':' + j] = 'caught';
        localStorage.setItem('msih-predictions', JSON.stringify(p)); localStorage.removeItem('msih-checked'); }""")   # core.js takes them as checked

    def open_page(spage):
        pg.goto(f'{BASE}/{spage}')
        pg.wait_for_timeout(300)
        pg.evaluate('() => document.querySelectorAll("main details").forEach(d => d.open = true)')   # quizzes in folds too
        for q in pg.locator('.quiz[data-quiz] .opt[data-right="1"]').all():
            q.click()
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
    bad, runs, cur = [], 0, None
    for P, sp in sorted(SC.items(), key=lambda kv: SCENE_PAGES.index(E['prog_page'][kv[0][:2]])):
        if E['prog_page'][P[:2]] != cur:
            cur = E['prog_page'][P[:2]]
            open_page(cur)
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
    pg.goto(f'{BASE}/spatial.html')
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
