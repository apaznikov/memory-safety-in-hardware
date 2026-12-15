#!/usr/bin/env python3
"""test_parity.py: the browser grader (docs/app.js, EduGrader.grade) must print exactly what grader/grade.py prints.

    python3 grader/test_parity.py            # needs Playwright with Chromium; builds nothing, reads docs/

Inputs: every recorded run under runs/ with its table, each also with the kernel prefix shown as on the site, plus
controls made from them (bug never reached, wrong cause, survived, failed control, missing EDU_DONE, empty log,
spliced board line, and a program the table does not name). Every doctored control must also read FAIL or VOID
(DEAD otherwise). The unnamed program must be listed as NOT GRADED and leave the verdict as it was (MISS otherwise):
both graders dropping it silently would still agree with each other. Exit 1 on any difference, dead control or miss,
2 if nothing was compared.
"""
import csv
import json
import re
import subprocess
import sys
import tempfile
from pathlib import Path

from playwright.sync_api import sync_playwright

ROOT = Path(__file__).resolve().parent.parent
GRADE = ROOT / 'grader/grade.py'
KP = 'sub' + 'let: '


def cases():
    out = []
    for run in sorted((ROOT / 'runs').iterdir()):
        exp = run / 'expected.tsv' if (run / 'expected.tsv').exists() else ROOT / 'programs/expected.tsv'
        for log in sorted(run.glob('*result-lines.txt')):
            if 'qemu-twin-05' in log.name:
                exp_used = ROOT / 'programs/expected-qemu-only.tsv'
            else:
                exp_used = exp
            t = log.read_text(errors='replace')
            out.append((f'{run.name}/{log.name}', t, exp_used, False))
            out.append((f'{run.name}/{log.name} [site prefix]', t.replace(KP, 'capstone: '), exp_used, False))
            rows = list(csv.DictReader(exp_used.open(), delimiter='\t'))
            bug = next((r['program'] for r in rows if r['expected_rc'] != '0'), None)
            if bug:
                # Each control must hit the line the grader reads. On the board the kernel's fault line can split a
                # program's EDU_READY line ("EDU_READY:01-hea[ ... fault ...]p-overflow ..."), so match a prefix of
                # the name, and change the cause in the script's own EDU_FAULT record, not in the kernel line.
                ready = re.compile(r'EDU_READY:(?=' + re.escape(bug[:6]) + ')')
                out.append((f'{log.name} no READY', ready.sub('EDU_SETUP:', t, count=1), exp_used, True))
                out.append((f'{log.name} wrong cause', re.sub(r'(EDU_FAULT:' + re.escape(bug) + r':[^\n]*?cause=)(\d+)',
                            lambda m: m[1] + ('25' if m[2] != '25' else '28'), t, count=1), exp_used, True))
                out.append((f'{log.name} survived', t.replace(f'EDU_BEGIN:{bug}\n', f'EDU_BEGIN:{bug}\nEDU_SURVIVED:{bug}\n', 1),
                            exp_used, True))
            out.append((f'{log.name} control 1', t.replace('EDU_EXIT:control-smoke:7', 'EDU_EXIT:control-smoke:1'), exp_used, True))
            out.append((f'{log.name} no DONE', t.replace('EDU_DONE', 'EDU_D0NE'), exp_used, True))
            # a learner's own program, e.g. Exercise 3's over-read, pasted in with a fault: listed, never graded
            extra = ('EDU_BEGIN:99-your-program\nEDU_READY:99-your-program reading p[16]\n'
                     f'EDU_FAULT:99-your-program: [    3.000000] {KP}fault cause=28 pc=0x3ff7fe1a00\n'
                     'EDU_EXIT:99-your-program:139\nEDU_DONE')
            if 'EDU_DONE' in t:
                out.append((f'{log.name} unknown program', t.replace('EDU_DONE', extra, 1), exp_used, 'extra'))
                if bug:   # and beside a real failure: listed, and the FAIL must survive it
                    wrong = re.sub(r'(EDU_FAULT:' + re.escape(bug) + r':[^\n]*?cause=)(\d+)',
                                   lambda m: m[1] + ('25' if m[2] != '25' else '28'), t, count=1)
                    out.append((f'{log.name} unknown program + wrong cause', wrong.replace('EDU_DONE', extra, 1), exp_used,
                                'extra-fail'))
            out.append((f'{log.name} spliced', t.replace(f'EDU_READY:{bug}', f'EDU_READY:{bug[:6]}[   12.345678] {KP}fault x\n{bug[6:]}', 1) if bug else t, exp_used, False))
    out.append(('empty', '', ROOT / 'programs/expected.tsv', True))
    return out


def extra_block(text):
    i = text.index('EDU_BEGIN:99-your-program')
    return text[i:text.index('EDU_DONE', i) + len('EDU_DONE')]


def py_grade(text, exp):
    with tempfile.NamedTemporaryFile('w', suffix='.txt', delete=False) as f:
        f.write(text)
    r = subprocess.run([sys.executable, str(GRADE), f.name, str(exp)], capture_output=True, text=True)
    Path(f.name).unlink()
    return r.stdout.rstrip('\n').split('\n'), r.returncode


def main():
    cs = cases()
    if not cs:
        print('no inputs found'); return 2
    bad = 0
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_page()
        pg.goto((ROOT / 'docs/index.html').as_uri())
        pg.wait_for_function('window.EduGrader !== undefined')
        for name, text, exp, must_fail in cs:
            rows = list(csv.DictReader(exp.open(), delimiter='\t'))
            js = pg.evaluate('([t, r]) => EduGrader.grade(t, r)', [text, rows])
            py_lines, py_rc = py_grade(text, exp)
            same = js['lines'] == py_lines and js['status'] == py_rc
            if must_fail == 'extra':
                # listed, and the verdict unchanged: the same text without the extra program grades the same
                base_lines, base_rc = py_grade(text.replace(extra_block(text), 'EDU_DONE'), exp)
                fired = ('NOT GRADED\t99-your-program\tno expectation in the table (rc=139 faults=[28])' in py_lines
                         and py_rc == base_rc and py_lines[-1].startswith(base_lines[-1].split(' (')[0])
                         and py_lines[-1].endswith(', 1 not graded)'))
            elif must_fail == 'extra-fail':
                fired = py_rc != 0 and any(l.startswith('NOT GRADED\t99-your-program') for l in py_lines)
            else:
                fired = py_rc != 0 if must_fail else True     # a doctored control that still reads ALL PASS tests nothing
            bad += not (same and fired)
            tag = 'OK  ' if same and fired else ('DIFF' if not same else ('MISS' if str(must_fail).startswith('extra') else 'DEAD'))
            print(tag + f'  {name}: rc py={py_rc} js={js["status"]}  {py_lines[-1][:60]}')
            if not same:
                print('   py:', json.dumps(py_lines)[:400]); print('   js:', json.dumps(js['lines'])[:400])
        b.close()
    print(f'{len(cs) - bad} of {len(cs)} identical')
    return 1 if bad else 0


if __name__ == '__main__':
    raise SystemExit(main())
