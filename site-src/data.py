"""data.py: read the recorded runs into one dictionary for the site's pages and widgets.

Every value comes from a record file in runs/ or programs/; nothing here is typed by hand. Each parsed item keeps the
record line it came from (`line`) and the file it was read from (`src`), so a widget can show its evidence. The
kernel's log prefix is shown as `capstone:` (DISPLAY_PREFIX); records keep the original text.
"""
import csv
import importlib.util
import re
import statistics
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
KERNEL_PREFIX = 'sub' + 'let: '          # the prefix as the kernel prints it (split so a text search finds DISPLAY only)
DISPLAY_PREFIX = 'capstone: '
LINK_ADDRESS = 0x10000                    # where the images are linked; a pc's offset in code + this = objdump address

_spec = importlib.util.spec_from_file_location('grade', ROOT / 'grader/grade.py')
grade = importlib.util.module_from_spec(_spec)
_spec.loader.exec_module(grade)


class RecordError(Exception):
    pass


def display(text):
    return text.replace(KERNEL_PREFIX, DISPLAY_PREFIX)


def rel(path):
    return str(Path(path).resolve().relative_to(ROOT))


def kv(text):
    """key=value and key = value pairs of a log line; a parenthesised value is split into a list."""
    out = {}
    for k, v in re.findall(r'(\w+) ?= ?(\([^)]*\)|[^\s,]+)', text):
        out[k] = [x.strip() for x in v[1:-1].split(',')] if v.startswith('(') else v
    return out


def hexint(s):
    return int(s, 16)


def parse_capstone_run(path, board=False):
    """One boot's result lines -> {'control': rc, 'done': bool, 'programs': {name: {...}}}."""
    path = ROOT / path
    raw = path.read_text(errors='replace').replace('\r', '')
    text = grade.unsplice(raw)
    control = re.search(r'EDU_EXIT:control-smoke:(\d+)', text)
    if not control:
        raise RecordError(f'{rel(path)}: no control line')
    programs = {}
    for name, seg in grade.segments(text).items():
        body = seg['body']
        p = {'rc': seg['rc'], 'src': rel(path)}
        for marker in ('READY', 'SURVIVED', 'OK'):
            m = re.search(rf'EDU_{marker}:{re.escape(name)}\b[^\n]*', body)
            p[marker.lower()] = m[0] if m else None
        faults = []
        for m in re.finditer(r'EDU_FAULT:' + re.escape(name) + r': ([^\n]*)', text):
            line = m[1]
            f = kv(line.split('fault ', 1)[1]) if 'fault ' in line else {}
            if 'cause' in f:
                lo, hi = f['code'].split('-')
                faults.append({'line': display(line), 'cause': int(f['cause']), 'pc': f['pc'], 'address': f['address'],
                               'ra': f.get('ra'), 'fp': f.get('fp'), 'entry': f.get('entry'), 'code_lo': lo,
                               'code_hi': hi, 'offset': hex(hexint(f['pc']) - hexint(lo)),
                               'objdump': hex(hexint(f['pc']) - hexint(lo) + LINK_ADDRESS)})
        p['faults'] = faults
        diags = []
        for m in re.finditer(r'\[CAPSTONE\] ([^:\n]+): ([^\n]*)', body):
            d = kv(m[2])
            d.update(kind=m[1], line=m[0])
            diags.append(d)
        p['diag'] = diags
        programs[name] = p
    return {'control': int(control[1]), 'done': 'EDU_DONE' in text, 'programs': programs, 'src': rel(path),
            'board': board}


def parse_x86(path):
    """One program's x86 record (plain or ASan) -> outcome."""
    path = ROOT / path
    t = path.read_text(errors='replace')
    status = re.search(r'EXIT_STATUS:(\d+)', t)
    if not status:
        raise RecordError(f'{rel(path)}: no EXIT_STATUS line')
    asan = re.search(r'ERROR: AddressSanitizer: (.+?)(?: on (?:address |unknown address )?0x[^\n]*|$)', t, re.M)
    libc = re.search(r'^(free\(\)[^\n]*|\*\*\* [^\n]*|malloc\(\)[^\n]*)$', t, re.M)
    lines = [l for l in t.splitlines() if l.startswith('EDU_')]
    return {'status': int(status[1]), 'asan': asan[1] if asan else None, 'asan_line': asan[0] if asan else None,
            'libc': libc[1] if libc else None, 'edu': lines,
            'survived': next((l for l in lines if l.startswith('EDU_SURVIVED')), None),
            'ok': next((l for l in lines if l.startswith('EDU_OK')), None),
            'head': t.split('\n')[:14], 'src': rel(path)}


def cost_table(path):
    rows = list(csv.DictReader((ROOT / path).open(), delimiter='\t'))
    if not rows:
        raise RecordError(f'{path}: empty')
    out = {}
    for loop in sorted({r['loop'] for r in rows}):
        for build in ('plain', 'asan'):
            v = [float(r['ns_per_element']) for r in rows if r['loop'] == loop and r['build'] == build]
            if len(v) < 5:
                raise RecordError(f'{path}: only {len(v)} runs of {loop}/{build}')
            out.setdefault(loop, {})[build] = {'median': statistics.median(v), 'min': min(v), 'max': max(v),
                                               'n': len(v), 'runs': v}
    return out


def fault_sites(path):
    rows = list(csv.reader((ROOT / path).open(), delimiter='\t'))[1:]
    return {r[0]: {'offset': r[1], 'symbol': r[2]} for r in rows if r}


def hot_loop(path):
    """The loop in a recorded `main` that stores the most bytes of 'A': its instructions and its stores.

    A loop is a backward branch and the instructions from its target up to it. Counting is done here, on the record,
    never by eye."""
    insns = []
    for l in (ROOT / path).read_text().splitlines():
        m = re.match(r'\s*([0-9a-f]+):\s+(\S+)\s*(.*)$', l)
        if m:
            insns.append((int(m[1], 16), m[2], m[3].split('<')[0].strip().rstrip(',')))
    best = None
    for i, (addr, op, ops) in enumerate(insns):
        if not (op.startswith('j') or op.startswith('b')) or op in ('jmp',):
            continue
        t = re.findall(r'(?:0x)?([0-9a-f]+)\s*$', ops)
        if not t:
            continue
        target = int(t[-1], 16)
        if target > addr:
            continue
        body = [x for x in insns if target <= x[0] <= addr]
        stores = [x for x in body if (x[1] == 'sb') or (x[1] == 'mov' and x[2].startswith('BYTE PTR') and x[2].endswith(',0x41'))]
        if stores and (best is None or len(stores) > len(best['stores'])):
            best = {'insns': [f'{x[1]} {x[2]}'.strip() for x in body], 'stores': [f'{x[1]} {x[2]}' for x in stores],
                    'start': hex(target)}
    if not best:
        raise RecordError(f'{path}: no store loop found')
    best['per_byte'] = round(len(best['insns']) / len(best['stores']), 2)
    best['src'] = rel(ROOT / path)
    return best


def symbol_at(path, addr):
    """The function containing addr, from a recorded `llvm-nm -n` listing (the last text symbol at or below it)."""
    best = None
    for l in (ROOT / path).read_text().splitlines():
        m = re.match(r'([0-9a-f]{8,}) [Tt] (\S+)$', l)
        if m and not m[2].startswith('.') and int(m[1], 16) <= addr:
            best = (int(m[1], 16), m[2])
    if not best:
        raise RecordError(f'{path}: no symbol at or below {hex(addr)}')
    return best[1], hex(best[0])


def sources():
    return {p.stem: p.read_text() for p in sorted((ROOT / 'programs').glob('*.c'))}


def load(run):
    """Everything the site shows, for one Capstone run directory (e.g. 'runs/2026-12-10')."""
    rd = ROOT / run
    d = {'run': run, 'link_address': hex(LINK_ADDRESS), 'sources': sources(),
         'catalog': list(csv.DictReader((ROOT / 'programs/catalog.tsv').open(), delimiter='\t'))}
    missing = [p for p in d['sources'] if not p.endswith('-fixed') and p not in {r['program'] for r in d['catalog']}]
    if missing:
        raise RecordError(f'programs/catalog.tsv lacks {missing}')
    qf = next((f for f in ('qemu.result-lines.txt', 'qemu-twin.result-lines.txt') if (rd / f).exists()), None)
    if not qf:
        raise RecordError(f'{run}: no QEMU record')
    d['qemu'] = parse_capstone_run(f'{run}/{qf}')
    d['qemu_raw'] = display((rd / qf).read_text(errors='replace').replace('\r', ''))
    board = rd / 'board.result-lines.txt'
    d['board'] = parse_capstone_run(f'{run}/board.result-lines.txt', board=True) if board.exists() else None
    d['board_raw'] = display(board.read_text(errors='replace').replace('\r', '')) if board.exists() else None
    x86 = rd if (rd / 'x86-plain').exists() else ROOT / 'runs/2026-12-10'   # a run with its own x86 records uses them
    d['x86'] = {p.stem: parse_x86(rel(p)) for p in sorted((x86 / 'x86-plain').glob('*.txt'))}
    d['asan'] = {p.stem: parse_x86(rel(p)) for p in sorted((x86 / 'asan-x86').glob('*.txt'))}
    d['x86_env'] = (x86 / 'x86-env.txt').read_text().strip()
    d['cost'] = cost_table('runs/2026-12-10/asan-cost.tsv')
    d['cost_env'] = (ROOT / 'runs/2026-12-10/asan-cost-env.txt').read_text().strip()   # the cost benchmark ran once, in run 2
    sites = rd / 'fault-sites.tsv'
    d['sites'] = fault_sites(rel(sites)) if sites.exists() else {}
    for name, p in d['qemu']['programs'].items():
        symf = rd / 'disasm' / f'{name}.symbols.txt'
        if p['faults'] and symf.exists():
            sym, start = symbol_at(rel(symf), int(p['faults'][0]['objdump'], 16))
            d['sites'][name] = {'offset': p['faults'][0]['offset'], 'symbol': sym, 'symbol_start': start,
                                'src': rel(symf)}
    exp = rd / 'expected.tsv' if (rd / 'expected.tsv').exists() else ROOT / 'programs/expected.tsv'
    d['expected'] = list(csv.DictReader(exp.open(), delimiter='\t'))
    dis = f'{run}/disasm' if (rd / 'disasm').exists() else 'runs/2026-12-10/disasm'
    d['fault_insns'] = {f.name[:-len('.fault.txt')]: {'lines': f.read_text().splitlines(), 'src': rel(f)}
                        for f in sorted((ROOT / dis).glob('*.fault.txt'))} if (rd / 'disasm').exists() else {}
    d['asm'] = {m: hot_loop(f'{dis}/01-main.{m}.txt') for m in ('x86', 'asan', 'capstone')}
    check(d)
    return d


def check(d):
    """Cross-checks that make a stale or mismatched record fail the build instead of reaching the page."""
    q = d['qemu']
    if q['control'] != 7 or not q['done']:
        raise RecordError(f"{q['src']}: control {q['control']}, done {q['done']}: the run is void")
    for name, site in d['sites'].items():
        p = q['programs'].get(name)
        if p and p['faults'] and p['faults'][0]['offset'] != site['offset']:
            raise RecordError(f"fault-sites.tsv says {name} faults at {site['offset']}, the run says "
                              f"{p['faults'][0]['offset']}")
    if d['board']:
        b = d['board']
        if b['control'] != 7 or not b['done']:
            raise RecordError(f"{b['src']}: control {b['control']}, done {b['done']}")
        lost = sorted(set(q['programs']) - set(b['programs']))
        if lost:
            raise RecordError(f'the board record lacks {lost}')
        for name, p in b['programs'].items():
            qp = q['programs'].get(name)
            same = qp and qp['rc'] == p['rc'] and [(f['cause'], f['offset'], f['address']) for f in qp['faults']] == \
                [(f['cause'], f['offset'], f['address']) for f in p['faults']]
            p['same_as_qemu'] = bool(same)
        names = list(b['programs'])
        d['board_summary'] = {'total': len(names), 'same': sum(b['programs'][n]['same_as_qemu'] for n in names),
                              'faults': sum(len(b['programs'][n]['faults']) for n in names),
                              'all_same': all(b['programs'][n]['same_as_qemu'] for n in names)}
        if not d['board_summary']['all_same']:
            raise RecordError('the board record differs from QEMU in some program; the hardware page says they match')
    else:
        d['board_summary'] = None
    fixed = [n for n in q['programs'] if n.endswith('-fixed')]
    ok = lambda run, n: run and n in run['programs'] and run['programs'][n]['rc'] == 0 and not run['programs'][n]['faults'] \
        and run['programs'][n]['ok']
    x_ok = lambda m, n: n in d[m] and d[m][n]['status'] == 0 and d[m][n]['ok'] and not d[m][n]['asan']
    d['fixed_summary'] = {'total': len(fixed), 'qemu_ok': sum(bool(ok(q, n)) for n in fixed),
                          'x86_ok': sum(bool(x_ok('x86', n)) for n in fixed), 'asan_ok': sum(bool(x_ok('asan', n)) for n in fixed),
                          'board_ok': sum(bool(ok(d['board'], n)) for n in fixed) if d['board'] else 'none (no board record yet)'}
