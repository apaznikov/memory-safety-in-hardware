#!/usr/bin/env python3
"""test_parity.py: the browser grader (docs/app.js, EduGrader.grade) must print exactly what grader/grade.py prints.

    python3 grader/test_parity.py            # needs Playwright with Chromium; builds nothing, reads docs/

Inputs: every recorded run under runs/ with its table, each also with the kernel prefix shown as on the site, plus
controls made from them (bug never reached, wrong cause, survived, failed control, missing EDU_DONE, empty log,
spliced board line). Exit 1 on any difference, 2 if nothing was compared.
"""
import csv
import json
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
            out.append((f'{run.name}/{log.name}', t, exp_used))
            out.append((f'{run.name}/{log.name} [site prefix]', t.replace(KP, 'capstone: '), exp_used))
            rows = list(csv.DictReader(exp_used.open(), delimiter='\t'))
            bug = next((r['program'] for r in rows if r['expected_rc'] != '0'), None)
            if bug:
                out.append((f'{log.name} no READY', t.replace(f'EDU_READY:{bug}', f'EDU_SETUP:{bug}', 1), exp_used))
                out.append((f'{log.name} wrong cause', t.replace('fault cause=28', 'fault cause=25', 1), exp_used))
                out.append((f'{log.name} survived', t.replace(f'EDU_READY:{bug}', f'EDU_READY:{bug}\nEDU_SURVIVED:{bug}', 1), exp_used))
            out.append((f'{log.name} control 1', t.replace('EDU_EXIT:control-smoke:7', 'EDU_EXIT:control-smoke:1'), exp_used))
            out.append((f'{log.name} no DONE', t.replace('EDU_DONE', 'EDU_D0NE'), exp_used))
            out.append((f'{log.name} spliced', t.replace(f'EDU_READY:{bug}', f'EDU_READY:{bug[:6]}[   12.345678] {KP}fault x\n{bug[6:]}', 1) if bug else t, exp_used))
    out.append(('empty', '', ROOT / 'programs/expected.tsv'))
    return out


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
        for name, text, exp in cs:
            rows = list(csv.DictReader(exp.open(), delimiter='\t'))
            js = pg.evaluate('([t, r]) => EduGrader.grade(t, r)', [text, rows])
            py_lines, py_rc = py_grade(text, exp)
            same = js['lines'] == py_lines and js['status'] == py_rc
            bad += not same
            print(('OK  ' if same else 'DIFF') + f'  {name}: rc py={py_rc} js={js["status"]}  {py_lines[-1][:60]}')
            if not same:
                print('   py:', json.dumps(py_lines)[:400]); print('   js:', json.dumps(js['lines'])[:400])
        b.close()
    print(f'{len(cs) - bad} of {len(cs)} identical')
    return 1 if bad else 0


if __name__ == '__main__':
    raise SystemExit(main())
