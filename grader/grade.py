#!/usr/bin/env python3
"""grade.py LOG [EXPECTED.tsv]: grade one tutorial boot log (QEMU or board console).

Without EXPECTED.tsv the table is runs/2026-12-15/expected.tsv, run 3's. Every row of the table is graded: a program
the log does not contain FAILs ("did not run"), so a log with only some of the programs FAILs the others.

A bug program PASSES only if all of these hold:
  - it printed EDU_READY:<name> (it reached the dangerous line: a crash earlier is not "caught");
  - it did not print EDU_SURVIVED:<name>;
  - it ended with exit status 139 (SIGSEGV);
  - exactly one fault line was logged for it, with the expected cause. A fault line is either the kernel's
    "<prefix>: fault cause=C", which the boot script copies into an EDU_FAULT:<name>: line (the site shows the prefix
    as capstone:), or the launcher's "capstone-exec: domain fault cause=C ...", which the toolchain's own runtime prints on
    the program's console when Lab 3 runs a program through capstone-vm (llvm-capstone a6dc33b67d84), inside its segment, or which a boot
    script may copy into an EDU_FAULT line. Both forms name the cause the same way. A launcher line whose image=
    names another file than <name>.dom is another program's fault: it FAILs the program it sits under.
A fixed program PASSES if it ended with status 0, printed EDU_OK:<name>, and logged no fault.
A program whose row says expected_outcome=survives (a documented limitation: the error is real but no check stops it)
PASSES if it printed EDU_READY and EDU_SURVIVED, ended with status 0, and logged no fault. Without that column a row
with rc 0 is a fixed program and a row with rc 139 a caught one.
The run is VOID unless the control (smoke.dom) read 7 and the log contains EDU_DONE (the line the boot script prints
after the last program; without it the boot did not finish, or the log was cut).
A program the log ran (EDU_BEGIN:<name>) that has no row in the table is listed as NOT GRADED, after the graded rows.
It changes neither the verdict nor the exit status: the table decides what is graded, and an extra program can make
no graded program right or wrong. The summary line counts it.
The grader checks the cause, not the pc: it proves which KIND of check fired (bounds or lifetime), not where.
Give it ONE boot's segment: two concatenated boots give duplicate causes and fail.
Exit status: 0 all pass, 1 any fail, 2 VOID or bad input. No data is an error, never a pass.
"""
import csv, re, sys
from pathlib import Path


KERNEL_SPLICE = re.compile(r'(?<=[^\n])\[\s*\d+\.\d+\] [^\n]*\n')


def unsplice(text):
    """A board console prints kernel lines in the middle of a program's line ("EDU_READY:01-hea[ 27.2] ... fault ...\n
    p-overflow ..."). Drop every kernel line that starts mid-line, which rejoins the program's line. The fault itself is
    read from the EDU_FAULT lines (dmesg), so nothing graded is lost."""
    def drop(m):
        line_start = text.rfind('\n', 0, m.start()) + 1
        return m[0] if text.startswith('EDU_FAULT:', line_start) else ''   # the script's own fault record stays
    return KERNEL_SPLICE.sub(drop, text)


def segments(text):
    """Per program: the text from EDU_BEGIN:<p> to the next EDU_BEGIN (or EDU_DONE), its exit status, and the
    EDU_FAULT:<p>: lines anywhere in the log. Markers are found anywhere, not by adjacency: a board console can put
    blank lines or kernel output between them."""
    out = {}
    begins = [(m.start(), m[1]) for m in re.finditer(r'EDU_BEGIN:(\S+)', text)]
    ends = [b for b, _ in begins[1:]] + [text.find('EDU_DONE') if 'EDU_DONE' in text else len(text)]
    for (start, name), end in zip(begins, ends):
        body = text[start:end]
        rc = re.search(r'EDU_EXIT:' + re.escape(name) + r':(\d+)', body)
        if rc:
            faults = ''.join(m[0] for m in re.finditer(r'EDU_FAULT:' + re.escape(name) + r': [^\n]*', text))
            out[name] = dict(name=name, body=body, rc=int(rc[1]), faults=faults)
    return out


KERNEL_FAULT = re.compile(r'\b(?:sublet|capstone): fault cause=(\d+)')
LAUNCHER_FAULT = re.compile(r'capstone-exec: domain fault cause=(\d+)((?:(?!EDU_FAULT:)[^\n])*)')
LAUNCHER_IMAGE = re.compile(r'\simage=(\S+)')


def faults_of(s):
    """(causes, foreign): the causes of a program's fault lines, the kernel's and the launcher's in its EDU_FAULT
    lines, then the launcher's printed on its console (its segment's lines other than EDU_FAULT lines, which are
    already counted); and the images named by launcher lines whose image= is not <name>.dom. Such a line is another
    program's fault, so it is no cause of this one, and the program FAILs."""
    causes = [int(c) for c in KERNEL_FAULT.findall(s['faults'])]
    foreign = []

    def launcher(text):
        for c, rest in LAUNCHER_FAULT.findall(text):
            im = LAUNCHER_IMAGE.search(rest)
            base = im[1].rsplit('/', 1)[-1] if im else None
            if base is not None and base != s['name'] + '.dom':
                foreign.append(base)
            else:
                causes.append(int(c))
    launcher(s['faults'])
    for line in s['body'].split('\n'):
        if not line.startswith('EDU_FAULT:'):
            launcher(line)
    return causes, foreign


def causes_of(s):
    return faults_of(s)[0]


def main():
    if len(sys.argv) not in (2, 3):
        print(__doc__); return 2
    log = Path(sys.argv[1]).read_text(errors='replace').replace('\r', '')
    log = unsplice(log)
    exp_path = Path(sys.argv[2]) if len(sys.argv) == 3 else Path(__file__).resolve().parent.parent / 'runs/2026-12-15/expected.tsv'   # the current run's table
    expected = list(csv.DictReader(exp_path.open(), delimiter='\t'))
    if not expected:
        print(f'VOID: no rows in {exp_path}'); return 2
    control = re.search(r'EDU_EXIT:control-smoke:(\d+)', log)
    if not control or control[1] != '7' or 'EDU_DONE' not in log:
        print(f'VOID: control={control[1] if control else "missing"} done={"EDU_DONE" in log}'); return 2
    segs = segments(log)
    fails = 0
    for row in expected:
        p, want_rc = row['program'], int(row['expected_rc'])
        outcome = row.get('expected_outcome') or ('completes' if want_rc == 0 else 'caught')
        s = segs.get(p)
        if s is None:
            verdict, why = 'FAIL', 'did not run (no EDU_BEGIN/EDU_EXIT pair)'
        else:
            causes, foreign = faults_of(s)
            if outcome == 'survives':
                ready = f'EDU_READY:{p}' in s['body']
                survived = f'EDU_SURVIVED:{p}' in s['body']
                ok = ready and survived and s['rc'] == 0 and not causes
                why = f'ready={ready} survived={survived} rc={s["rc"]} faults={causes} (expected to survive)'
            elif want_rc == 0:
                ok = s['rc'] == 0 and f'EDU_OK:{p}' in s['body'] and not causes
                why = f'rc={s["rc"]} faults={causes}'
            else:
                want = int(row['expected_cause'])
                ready = f'EDU_READY:{p}' in s['body']
                survived = f'EDU_SURVIVED:{p}' in s['body']
                ok = ready and not survived and s['rc'] == want_rc and causes == [want]
                why = f'ready={ready} survived={survived} rc={s["rc"]} causes={causes} want={want}'
            if foreign:
                ok, why = False, why + ' foreign-image=' + ','.join(foreign)
            verdict = 'PASS' if ok else 'FAIL'
        fails += verdict == 'FAIL'
        print(f'{verdict}\t{p}\t{why}')
    known = {row['program'] for row in expected}
    extra = [p for p in dict.fromkeys(re.findall(r'EDU_BEGIN:(\S+)', log)) if p not in known]
    for p in extra:
        s = segs.get(p)
        seen = f'rc={s["rc"]} faults={causes_of(s)}' if s else 'no EDU_EXIT line'
        print(f'NOT GRADED\t{p}\tno expectation in the table ({seen})')
    more = f', {len(extra)} not graded' if extra else ''
    print(f'{"ALL PASS" if not fails else f"{fails} FAIL"} ({len(expected)} programs{more})')
    return 1 if fails else 0


if __name__ == '__main__':
    raise SystemExit(main())
