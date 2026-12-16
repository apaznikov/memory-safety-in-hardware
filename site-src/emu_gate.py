#!/usr/bin/env python3
"""emu_gate.py DOCS: run every recorded Capstone image through the in-browser emulator the site ships, and compare.

    python site-src/emu_gate.py docs      # needs Playwright with Chromium; build.py calls it after building docs/

The emulator (DOCS/emu/emu.js) runs in a Web Worker in headless Chromium, exactly as the Lab 2 panel (labs.html) runs it, on
the images the site serves (DOCS/emu/*.dom), each with its recorded arguments (none) and the boot script's file name.

The records. Each run's qemu.result-lines.txt keeps, of the QEMU boot log, the lines that contain "EDU_" or start
with "[CAPSTONE]" (checked against the unfiltered board capture of run 3: the same lines, apart from time stamps,
process ids and the board console's splices). So a program's own output that carries no EDU_ marker ("Hello, ..."
from 02-fixed, "using session token" from 06-fixed) is not in the record, and the emulator's output goes through the
same filter before it is compared.

For every program of every record the gate requires, line for line, the record's segment from EDU_BEGIN to EDU_EXIT
plus its EDU_FAULT line: every EDU_ line, QEMU's [CAPSTONE] diagnostic, the exit status, and the fault line's cause,
pc, address, ra, fp, entry, code range and command name (the time stamp and the process id are not compared: no
kernel runs in the browser). The same lines also go through data.py's record parser on both sides (exit status;
cause, pc offset and address of every fault; the EDU_READY, EDU_SURVIVED and EDU_OK lines), the emulator's result
lines must grade ALL PASS with grader/grade.py against the run's expected.tsv, and for each recorded fault the
emulator's disassembly of the refused instruction must equal the recorded disassembly at that address.

Controls: three mutants of the emulator, each with one check switched off (nobounds, nolive, notag), must each make at
least one program disagree with the records. A gate that cannot fail is not a gate.

Typed arguments: the arguments a reader can give the panel (01's count, 02's and 02-fixed's name) are swept over a
range, and each run must end in an exit or a fault, never "not modelled" or an error. No record covers them.

Exit status: 0 agrees and every control fired; 1 a disagreement or a control that did not fire; 2 could not run (no
Playwright, no image, a missing record). Never a pass without data.
"""
import http.server
import json
import re
import subprocess
import sys
import tempfile
import threading
import time
from pathlib import Path

HERE = Path(__file__).resolve().parent
ROOT = HERE.parent
sys.path.insert(0, str(HERE))
import data as D   # noqa: E402

RUNS = ['runs/2026-12-15', 'runs/2026-12-15-overread']
MUTANTS = ['nobounds', 'nolive', 'notag']
TS = re.compile(r'\[\s*\d+\.\d+\] ')


class GateError(Exception):
    pass


def keep(line):
    """The records' filter: a line is kept if it carries an EDU_ marker or is QEMU's diagnostic."""
    return 'EDU_' in line or line.startswith('[CAPSTONE]')


def record_segments(text):
    """{program: [lines]}: EDU_BEGIN..EDU_EXIT and the program's EDU_FAULT lines, time stamp and pid removed."""
    out, cur = {}, None
    for l in text.split('\n'):
        m = re.match(r'EDU_BEGIN:(\S+)$', l)
        if m:
            cur = m[1]
            out[cur] = [l]
            continue
        m = re.match(r'EDU_FAULT:(\S+): (.*)$', l)
        if m:
            out.setdefault(m[1], []).append(f'EDU_FAULT:{m[1]}: ' + re.sub(r' pid=\d+', '', D.display(TS.sub('', m[2]))))
            continue
        if l == 'EDU_DONE':
            cur = None
        elif cur and keep(l):
            out[cur].append(l)
    return out


def emu_segment(name, r):
    lines = [f'EDU_BEGIN:{name}'] + [l for l in r['out'].split('\n') if keep(l)] + [f'EDU_EXIT:{name}:{r["status"]}']
    if r.get('faultLine'):
        lines.append(f'EDU_FAULT:{name}: {r["faultLine"]}')
    return lines


def emu_result_lines(prog_order, results, smoke):
    """A result-lines file in the records' format, for data.py's parser and grade.py."""
    lines = ['EDU: up (emulator)', f'{smoke["stdout"]}EDU_EXIT:control-smoke:{smoke["status"]}']
    for p in prog_order:
        lines += emu_segment(p, results[p])
    return '\n'.join(lines + ['EDU_DONE', ''])


def compare(run, results, smoke):
    """Disagreements of one emulated run with one record: a list of strings."""
    rd = ROOT / run
    text = (rd / 'qemu.result-lines.txt').read_text(errors='replace').replace('\r', '')
    rec = record_segments(text)
    bad = []
    want_smoke = re.search(r'^(.*)EDU_EXIT:control-smoke:(\d+)$', text, re.M)
    if not want_smoke:
        raise GateError(f'{run}: no control line')
    if smoke.get('kind') != 'exit' or f'{smoke["stdout"]}EDU_EXIT:control-smoke:{smoke["status"]}' != want_smoke[0]:
        bad.append(f'{run} smoke: {smoke.get("kind")} {smoke.get("stdout")!r} rc={smoke.get("status")}')
    for p, want in rec.items():
        r = results.get(p)
        if r is None:
            raise GateError(f'{run}: {p} was not run')
        if r['kind'] not in ('exit', 'fault'):
            bad.append(f'{run} {p}: {r["kind"]} ({r.get("message")})')
            continue
        got = emu_segment(p, r)
        if got != want:
            diff = next(((g, w) for g, w in zip(got + [''] * len(want), want + [''] * len(got)) if g != w), None)
            bad.append(f'{run} {p}: emulator {diff[0]!r}, record {diff[1]!r}')
    # the same lines through the site's own record parser
    fd, em = tempfile.mkstemp(prefix='.emu-gate-', suffix='.txt', dir=ROOT / 'docs')   # inside the repository: data.py names files relative to it
    em = Path(em)
    with open(fd, 'w') as fh:
        fh.write(emu_result_lines(list(rec), results, smoke))
    try:
        a = D.parse_capstone_run(D.rel(rd / 'qemu.result-lines.txt'))['programs']
        b = D.parse_capstone_run(str(em))['programs']
        for p in a:
            fa = [(f['cause'], f['offset'], f['address']) for f in a[p]['faults']]
            fb = [(f['cause'], f['offset'], f['address']) for f in b.get(p, {}).get('faults', [])]
            keys = ('rc', 'ready', 'survived', 'ok')
            if p not in b or fa != fb or any(a[p][k] != b[p][k] for k in keys):
                msg = f'{run} {p}: parsed record {[a[p][k] for k in keys]} {fa}, emulator {[b.get(p, {}).get(k) for k in keys]} {fb}'
                if msg not in bad:
                    bad.append(msg)
        g = subprocess.run([sys.executable, str(ROOT / 'grader/grade.py'), str(em), str(rd / 'expected.tsv')],
                           capture_output=True, text=True)
        last = (g.stdout.strip().split('\n') or [''])[-1]
        if g.returncode != 0 or not last.startswith('ALL PASS'):
            bad.append(f'{run}: grade.py on the emulator reads "{last}" (exit {g.returncode})')
    finally:
        em.unlink()
    return bad, last


def recorded_insn(run, p, link):
    """The recorded disassembly line at a link address, if a record has one: (text, file) or None."""
    for f in sorted((ROOT / run / 'disasm').glob('*.txt')):
        if not (f.name == p + '.fault.txt' or (f.name.startswith(p[:2] + '-') and f.name.endswith('.capstone.txt'))):
            continue
        for l in f.read_text().splitlines():
            m = re.match(r'\s*([0-9a-f]+):\s+(\S+)\s*(.*)$', l)
            if m and int(m[1], 16) == int(link, 16):
                return ' '.join((m[2] + ' ' + m[3].split('<')[0]).split()), D.rel(f)
    return None


class Quiet(http.server.SimpleHTTPRequestHandler):
    def log_message(self, *a):
        pass

    def do_GET(self):
        if self.path.split('?')[0] == '/emu/gate.html':
            body = b'<!doctype html><meta charset="utf-8"><title>emulator gate</title>'
            self.send_response(200)
            self.send_header('Content-Type', 'text/html')
            self.send_header('Content-Length', str(len(body)))
            self.end_headers()
            self.wfile.write(body)
            return
        super().do_GET()


RUN_ALL = """async ([jobs]) => {
  const w = new Worker('emu.js');
  const out = [];
  for (const j of jobs) {
    out.push(await new Promise((res) => {
      const t = setTimeout(() => res({ id: j.id, error: 'no answer in 30 s' }), 30000);
      w.onmessage = (e) => { clearTimeout(t); res(e.data); };
      w.onerror = (e) => { clearTimeout(t); res({ id: j.id, error: 'worker error: ' + (e.message || e) }); };
      w.postMessage(j);
    }));
  }
  w.terminate();
  return out;
}"""


def main():
    if len(sys.argv) != 2:
        print(__doc__)
        return 2
    docs = Path(sys.argv[1]).resolve()
    try:
        from playwright.sync_api import sync_playwright
    except ImportError:
        print('emulator gate: no Playwright in this Python', file=sys.stderr)
        return 2
    records = {}
    for run in RUNS:
        text = (ROOT / run / 'qemu.result-lines.txt').read_text(errors='replace')
        records[run] = list(record_segments(text))
    names = sorted({p for ps in records.values() for p in ps}) + ['smoke']
    missing = [n for n in names if not (docs / 'emu' / f'{n}.dom').exists()]
    if missing or not (docs / 'emu' / 'emu.js').exists():
        print(f'emulator gate: {docs}/emu lacks {missing or "emu.js"}', file=sys.stderr)
        return 2
    t0 = time.time()
    srv = http.server.ThreadingHTTPServer(('127.0.0.1', 0), lambda *a, **k: Quiet(*a, directory=str(docs), **k))
    th = threading.Thread(target=srv.serve_forever, daemon=True)
    th.start()
    try:
        with sync_playwright() as pw:
            b = pw.chromium.launch()
            pg = b.new_page()
            pg.goto(f'http://127.0.0.1:{srv.server_address[1]}/emu/gate.html')
            arms = {}
            for arm in [None] + MUTANTS:
                jobs = [{'id': n, 'name': n, 'args': [], **({'mutant': arm} if arm else {})} for n in names]
                got = pg.evaluate(RUN_ALL, [jobs])
                errs = [f'{g["id"]}: {g["error"]}' for g in got if 'error' in g]
                if errs:
                    print('emulator gate: the worker failed: ' + '; '.join(errs), file=sys.stderr)
                    return 2
                arms[arm] = {g['id']: g['result'] for g in got}
            # the arguments a reader can type (the panel passes one argument, up to 200 characters, to 01, 02 and
            # 02-fixed): none of these may reach a path the emulator does not model. No record covers them.
            sweep = [('01-heap-overflow', str(n)) for n in list(range(0, 19)) + [-1, 100000]] + [('01-heap-overflow', 'abc')]
            sweep += [(p, x) for p in ('02-stack-overflow', '02-stack-overflow-fixed')
                      for x in ['A' * n for n in range(1, 41)] + ['A' * 200, 'Привет, мир', 'a b  c']]
            got = pg.evaluate(RUN_ALL, [[{'id': i, 'name': p, 'args': [x]} for i, (p, x) in enumerate(sweep)]])
            b.close()
            stray = [f'{sweep[g["id"]][0]} {sweep[g["id"]][1][:12]!r}: {g.get("error") or g["result"]["kind"]} '
                     f'{(g.get("result") or {}).get("message") or ""}'
                     for g in got if 'error' in g or g['result']['kind'] not in ('exit', 'fault')]
    finally:
        srv.shutdown()
        srv.server_close()
    try:
        problems, grades, programs, insn_checked, faults = [], [], 0, 0, 0
        base = arms[None]
        for run in RUNS:
            bad, grade = compare(run, base, base['smoke'])
            problems += bad
            grades.append(grade)
            programs += len(records[run]) + 1
            for p in records[run]:
                r = base[p]
                if r.get('fault'):
                    faults += 1
                    want = recorded_insn(run, p, r['fault']['link'])
                    insn_checked += bool(want)
                    if want and want[0] != r['fault']['insn']:
                        problems.append(f'{run} {p}: disassembles {r["fault"]["insn"]!r} at {r["fault"]["link"]}, '
                                        f'{want[1]} has {want[0]!r}')
                    symf = ROOT / run / 'disasm' / f'{p}.symbols.txt'
                    if symf.exists():
                        sym = D.symbol_at(D.rel(symf), int(r['fault']['link'], 16))[0]
                        if sym != r['fault']['symbol']:
                            problems.append(f'{run} {p}: the emulator names {r["fault"]["symbol"]}, {D.rel(symf)} names {sym}')
        fired = {}
        for m in MUTANTS:
            n = 0
            for run in RUNS:
                bad, _ = compare(run, arms[m], arms[m]['smoke'])
                n += len({re.match(r'\S+ (\S+?):', x)[1] for x in bad if re.match(r'\S+ (\S+?):', x)})
            fired[m] = n
    except (GateError, D.RecordError) as e:
        print(f'emulator gate: {e}', file=sys.stderr)
        return 2
    for x in problems:
        print('MISMATCH ' + x)
    for x in stray:
        print('ARGUMENT ' + x)
    if stray:
        problems.append(f'{len(stray)} of {len(sweep)} typed arguments stop as not modelled or fail')
    not_fired = [m for m in MUTANTS if not fired[m]]
    insns = sum(r['insns'] for r in base.values())
    if insn_checked != faults:
        problems.append(f'only {insn_checked} of {faults} refused instructions have a recorded disassembly')
        print('MISMATCH ' + problems[-1])
    print(f'emulator {"agrees with" if not problems else f"DISAGREES ({len(problems)}) with"} {programs} recorded runs'
          f' (grade.py: {", ".join(grades)}; refused instruction = recorded disassembly {insn_checked}/{faults}); controls fired {len(MUTANTS) - len(not_fired)}/{len(MUTANTS)} '
          f'({", ".join(f"{m} {fired[m]}" for m in MUTANTS)}); typed arguments ending in exit or fault '
          f'{len(sweep) - len(stray)}/{len(sweep)}; {len(names)} images, {insns} instructions, '
          f'{time.time() - t0:.1f} s')
    return 1 if problems or not_fired else 0


if __name__ == '__main__':
    raise SystemExit(main())
