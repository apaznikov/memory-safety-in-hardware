"""scenes.py: the memory scenes of Chapters 1 to 4, one per program, each in its program's chapter, and the records behind each of their outcomes.

A scene runs the capability machine's model (machine_model.py; js/machine.js in the page) on the program's preset,
with one thing the reader can change (a byte count, a name's length, an index, a choice), and draws each machine's
memory. This file is the program spec of every scene and the build's check of it:

    spec(...)       what varies: the token of the preset that the control replaces, the range, how the recorded value
                    is read from each record's EDU_READY line; which quiz or fold opens the scene; the drawing's anchor
                    object and range; whether the Capstone image takes the value as its argument (the emulator).
    public(data)    EDU.scenes for data.js: per scene the model programs for every value, and per machine and value the
                    record of that case where one exists (parsed here from the record files; a missing or unreadable
                    file is a build error).
    check(...)      every record against the model at the same value: they agree, or the model says "outside the model"
                    (it does not guess), or the case is listed in KNOWN (the record wins, and the scene says so). Any
                    other disagreement, or a KNOWN entry that no longer disagrees, fails the build. A record's numbers
                    the pages quote (usable bytes, the recorded value) come from here too, so a changed record fails the
                    build instead of leaving a stale sentence.
"""
import re
from pathlib import Path

import data as D
import machine_model as MM

ROOT = Path(__file__).resolve().parent.parent
PRESET = {p['program']: p for p in MM.PRESETS}


class SceneError(Exception):
    pass


def word03(v):
    """03's word for a length: the recorded "capability" at 10, else the alphabet (as the 03-word24 variant)."""
    return 'capability' if v == 10 else 'abcdefghijklmnopqrstuvwxyzABCDEFGHIJ'[:v]


def word08(v):
    """08's input for a length: the recorded "mallory!!" at 9, cut or extended with letters."""
    return ('mallory!!' + 'abcdefghijklmnopqrstuvwxyz')[:v]


def subst(prog, pairs):
    code = PRESET[prog]['code']
    for a, b in pairs:
        if code.count(a) != 1:
            raise SceneError(f'{prog}: the preset has {code.count(a)} copies of {a!r}')
        code = code.replace(a, b)
    return code


# kind: count | length | index | choice | steps. rec: how the recorded value is read from an EDU_READY line (a regex
# and a function of its group), per machine. runs: x86 records of other values, by machine: {value: file stem}, a
# twin=True family being a variant program (named on the page) rather than the program itself.
SPECS = [
    {'program': '01-heap-overflow', 'gate': {'quiz': 'q01-x86'}, 'grid': True,
     'control': {'kind': 'count', 'lo': 1, 'hi': 40, 'ticks': [8, 16, 24, 25, 40]},
     'code': lambda v: subst('01-heap-overflow', [('i < 17', f'i < {v}')]),
     'rec': (r'writing (\d+) bytes', int), 'anchor': 'p', 'names': {'p': 'buf'}, 'view': (-8, 40), 'emu': 'count',
     'runs': {'x86': ('01-heap-overflow.clang.n{v}', False), 'asan': ('01-heap-overflow.asan.n{v}', False)}},
    {'program': '02-stack-overflow', 'gate': {'quiz': 'q02-x86'}, 'grid': True,
     'control': {'kind': 'length', 'lo': 0, 'hi': 47, 'ticks': [8, 15, 16, 24, 39, 40]},
     'code': lambda v: subst('02-stack-overflow', [('"' + 'A' * 23 + '"', '"' + 'A' * v + '"')]),
     'rec': (r'copying (\d+) bytes', lambda s: int(s) - 1), 'anchor': 'buf', 'names': {}, 'view': (-8, 48), 'emu': 'name',
     'runs': {'x86': ('02-stack-overflow.clang.len{v}', False), 'asan': ('02-stack-overflow.asan.len{v}', False)}},
    {'program': '03-off-by-one', 'gate': {}, 'grid': True,
     'control': {'kind': 'length', 'lo': 1, 'hi': 31, 'ticks': [10, 16, 23, 24, 31]},
     'code': lambda v: subst('03-off-by-one', [('malloc(10)', f'malloc({v})'), ('"capability"', f'"{word03(v)}"')]),
     'rec': (r'copying (\d+) bytes', lambda s: int(s) - 1), 'anchor': 'copy', 'names': {}, 'view': (-8, 40), 'emu': None,
     'runs': {'x86': ({24: '03-word24.clang'}, True)}},
    {'program': '04-overflow-into-neighbour', 'gate': {'fold': True}, 'grid': True,
     'control': {'kind': 'index', 'lo': 0, 'hi': 47, 'ticks': [15, 16, 24, 32, 38]},
     'code': lambda v: subst('04-overflow-into-neighbour', [("a[d] = 'X'", f"a[{v}] = 'X'")]),
     'rec': (r'writing a\[(\d+)\]', int), 'anchor': 'a', 'names': {}, 'view': (-8, 48), 'emu': None,
     'runs': {'x86': ('04-gap.a{v}', True), 'asan': ('04-gap.asan.a{v}', True)}},
    {'program': '05-use-after-free', 'gate': {'quiz': 'q05-x86'}, 'grid': True, 'control': {'kind': 'steps'},
     'code': lambda v: PRESET['05-use-after-free']['code'], 'rec': None, 'key': 10, 'anchor': 'a', 'names': {}, 'view': None, 'emu': None},
    {'program': '06-double-free', 'gate': {'quiz': 'q06-x86'}, 'grid': True, 'control': {'kind': 'steps'},
     'code': lambda v: PRESET['06-double-free']['code'], 'rec': None, 'key': 5, 'anchor': 'p', 'names': {}, 'view': None, 'emu': None},
    {'program': '07-use-after-return', 'gate': {'fold': True}, 'grid': True, 'control': {'kind': 'steps'},
     'code': lambda v: PRESET['07-use-after-return']['code'], 'rec': None, 'key': 10, 'anchor': 'local', 'names': {}, 'view': None,
     'clamp': (-32, 32), 'emu': None},
    {'program': '08-intra-object', 'gate': {'quiz': 'q08-x86'}, 'grid': True,
     'control': {'kind': 'length', 'lo': 0, 'hi': 23, 'ticks': [7, 9, 11, 12, 23]},
     'code': lambda v: subst('08-intra-object', [('"mallory!!"', f'"{word08(v)}"')]),
     'rec': (r'copying (\d+) bytes', lambda s: int(s) - 1), 'anchor': 'u', 'names': {}, 'view': (-8, 32), 'emu': None},
    {'program': '09-forged-pointer', 'gate': {'fold': True}, 'grid': True,
     'control': {'kind': 'choice', 'values': ['forged', 'secret']},
     'code': lambda v: subst('09-forged-pointer', [("forged[0] = 'X'", f"{v}[0] = 'X'")]),
     'rec': (r'(rebuilt from an integer)', lambda s: 'forged'), 'anchor': 'secret', 'names': {}, 'view': None, 'emu': None},
    {'program': '10-overflow-between-locals', 'gate': {}, 'grid': True, 'control': {'kind': 'steps'},
     'code': lambda v: PRESET['10-overflow-between-locals']['code'], 'rec': None, 'key': 6, 'anchor': 'a', 'names': {'d': 'distance'},
     'view': None, 'clamp': (-48, 64), 'emu': None},   # the model's d is the source's distance
]

# The record wins: cases where a run did what the model does not say. Each is shown as recorded, with a note that the
# model disagrees. (machine, value): why the model cannot know.
# 02 on x86-64 at 40..47 letters was listed here until the x86 model learnt 02's frame (its return address at
# buf+40): those runs now read "outside the model", which the records' exit status 139 settles.
KNOWN = {}


def values(sp):
    c = sp['control']
    if c['kind'] == 'steps':
        return [None]
    if c['kind'] == 'choice':
        return list(c['values'])
    return list(range(c['lo'], c['hi'] + 1))


def x86_record(path):
    """A plain or ASan x86-64 record -> what it shows, read from the whole file (not summary.tsv)."""
    p = ROOT / path
    if not p.exists():
        raise SceneError(f'{path}: no such record')
    t = p.read_text(errors='replace')
    st = re.search(r'EXIT_STATUS:(\d+)', t)
    if not st:
        raise SceneError(f'{path}: no EXIT_STATUS line')
    r = {'src': path, 'status': int(st[1])}
    asan = re.search(r'ERROR: AddressSanitizer: ([a-z-]+(?: [a-z-]+)?)(?: on| in|$)', t, re.M)
    libc = re.search(r'^(free\(\)[^\n]*|malloc\(\)[^\n]*|double free[^\n]*|\*\*\* [^\n]*)$', t, re.M)
    surv = re.search(r'^(EDU_SURVIVED[^\n]*|SURVIVED[^\n]*|a\[\d+\] written[^\n]*)$', t, re.M)
    if asan:
        r['kind'] = 'asan'
        r['report'] = asan[1]
        acc = re.search(r'^(READ|WRITE) of size (\d+)', t, re.M)
        r['access'] = acc[1].lower() if acc else None
        fr = re.search(r'#0 0x\S+ in (\S+)', t)
        r['func'] = fr[1].split('(')[0] if fr else None
        m = re.search(r'located (\d+) bytes (after|inside of) (\d+)-byte region', t)
        if m:
            r['off'] = int(m[3]) + int(m[1]) if m[2] == 'after' else int(m[1])
        else:
            m = re.search(r'at offset (\d+) in frame', t)
            v = re.search(r"\[(\d+), (\d+)\) '([\w.]+)'[^\n]*<== Memory access", t)
            r['off'] = int(m[1]) - int(v[1]) if m and v else None
    elif libc:
        r['kind'] = 'libc'
        r['message'] = libc[1]
    elif re.search(r'^(EDU_SURVIVED|SURVIVED)', t, re.M) and r['status'] == 0:
        r['kind'] = 'survived'
        r['line'] = re.search(r'^(EDU_SURVIVED[^\n]*|SURVIVED[^\n]*)$', t, re.M)[1]
    elif r['status'] != 0:
        r['kind'] = 'crash'
        sig = re.search(r'^(Segmentation fault|Aborted|Bus error)[^\n]*', t, re.M)
        r['signal'] = sig[1] if sig else None
    else:
        raise SceneError(f'{path}: exit status 0 and no SURVIVED line: cannot classify')
    r['ready'] = (re.search(r'^EDU_READY:[^\n]*', t, re.M) or [None])[0]
    del surv
    return r


def cap_record(data, prog):
    """The Capstone record (QEMU, and the board when it shows the same) -> what it shows."""
    q = data['qemu']['programs'].get(prog)
    if not q:
        raise SceneError(f'{prog}: no QEMU record')
    b = (data.get('board') or {}).get('programs', {}).get(prog)
    r = {'src': q['src'], 'status': q['rc'], 'board': bool(b and b['rc'] == q['rc']
                                                          and [f['cause'] for f in b['faults']] == [f['cause'] for f in q['faults']]),
         'ready': q['ready']}
    if q['faults']:
        r['kind'] = 'fault'
        r['cause'] = q['faults'][0]['cause']
        d = q['diag'][0] if q['diag'] else {}
        if 'bounds' in d and 'addr' in d:
            r['off'] = int(d['addr'], 16) - int(d['bounds'][0], 16)
        elif 'bounds' in d and 'cursor' in d:
            r['off'] = int(d['cursor'], 16) + int(d.get('imm', '0')) - int(d['bounds'][0], 16)
        else:
            r['off'] = None
    elif q['survived'] and q['rc'] == 0:
        r['kind'] = 'survived'
        r['line'] = q['survived']
    else:
        raise SceneError(f'{prog}: Capstone record neither faulted nor survived')
    return r


def stop_off(res, m, anchor_lo):
    """Where machine m stopped, as an offset from the anchor object: the first refused access of the stop's step."""
    for s in res['steps']:
        for a in s['machines'][m]['access']:
            if not a['ok']:
                return a['addr'] - anchor_lo
    return None


def anchor_lo(res, m, name):
    for s in res['steps']:
        for o in s['machines'][m]['objs']:
            if o['name'] == name:
                return o['lo']
    raise SceneError(f'no object {name!r} on {m}')


def agree(rec, res, m, anchor):
    """'agree', 'unknown' (the model stops following, the record shows the outcome) or 'disagree'."""
    r = res['result'][m]
    v, st = r['verdict'], r['status'] or {}
    if v == 'unknown':
        return 'unknown'
    off = stop_off(res, m, anchor_lo(res, m, anchor)) if v == 'stopped' else None
    k = rec['kind']
    if k == 'survived':
        return 'agree' if v in ('clean', 'missed') else 'disagree'
    if k == 'asan':
        ok = v == 'stopped' and st.get('kind') == 'asan' and st.get('code') == rec['report']
        # a stop inside free() is at no access of the program's: there is no offset to compare
        return 'agree' if ok and (rec.get('off') is None or off is None or rec['off'] == off) else 'disagree'
    if k == 'libc':
        return 'agree' if v == 'stopped' and st.get('kind') == 'libc' else 'disagree'
    if k == 'fault':
        ok = v == 'stopped' and st.get('kind') == 'cause' and st.get('code') == rec['cause']
        return 'agree' if ok and (rec.get('off') is None or off is None or rec['off'] == off) else 'disagree'
    return 'disagree'   # a crash the model calls clean, missed or stopped


def public(data):
    """EDU.scenes, checked. Raises SceneError (the build stops) on a missing record or an unlisted disagreement."""
    run = data['run']
    var = f'{run}/x86-variants/out'
    out, problems, seen_known = {}, [], set()
    usable = re.search(r'malloc\(16\): (\d+) usable bytes', (ROOT / var / 'usable-size.clang.txt').read_text())
    if not usable:
        raise SceneError(f'{var}/usable-size.clang.txt: no "malloc(16): N usable bytes" line')
    facts = {'usable16': int(usable[1])}
    res = MM.run('p = malloc(16)')
    snap = res['steps'][-1]['machines']['x86']
    model_usable = sum(g['hi'] - g['lo'] for g in snap['segs'] if g['kind'] in ('obj', 'spare'))
    if model_usable != facts['usable16']:
        raise SceneError(f'usable-size.clang says malloc(16) has {facts["usable16"]} usable bytes, the x86 model {model_usable}')
    for sp in SPECS:
        prog = sp['program']
        vals = values(sp)
        codes = {str(v): sp['code'](v) for v in vals}
        prim = {'x86': x86_record(f'{run}/x86-plain/{prog}.txt'), 'asan': x86_record(f'{run}/asan-x86/{prog}.txt'),
                'cap': cap_record(data, prog)}
        recv = {}
        for m, r in prim.items():
            if sp['rec'] is None:
                recv[m] = None
                continue
            mm = re.search(sp['rec'][0], r['ready'] or '')
            if not mm:
                raise SceneError(f'{prog}: {m} record has no recorded value in {r["ready"]!r}')
            recv[m] = sp['rec'][1](mm[1])
            if recv[m] not in vals:
                raise SceneError(f'{prog}: recorded value {recv[m]} on {m} is outside the control')
        records = {m: {} for m in MM.MACHINES}
        for m in MM.MACHINES:
            records[m][str(recv[m])] = dict(prim[m], twin=False, primary=True)
        for m, (pat, twin) in (sp.get('runs') or {}).items():
            for v in vals:
                stem = pat.get(v) if isinstance(pat, dict) else pat.format(v=v)
                if stem is None:
                    continue
                r = dict(x86_record(f'{var}/{stem}.txt'), twin=twin, primary=False)
                if str(v) in records[m]:
                    # the sweep's run of the recorded value must show what the course's own record shows
                    p = records[m][str(v)]
                    if (r['kind'], r.get('report'), r.get('off'), r['status']) != (p['kind'], p.get('report'), p.get('off'), p['status']):
                        problems.append(f'{prog} {m} at {v}: {stem} shows {r["kind"]}, the course record {p["kind"]}')
                    continue
                records[m][str(v)] = r
        agreement = {m: {} for m in MM.MACHINES}
        for m in MM.MACHINES:
            for v, r in records[m].items():
                res = MM.run(codes[v])
                a = agree(r, res, m, sp['anchor'])
                key = (prog, m, int(v) if v.lstrip('-').isdigit() else (None if v == 'None' else v))
                if key in KNOWN:
                    seen_known.add(key)
                    if a != 'disagree':
                        problems.append(f'{prog} {m} at {v}: listed in KNOWN but the model now {a}s')
                    a = 'known'
                elif a == 'disagree':
                    problems.append(f'{prog} {m} at {v}: the record shows {r["kind"]}, the model {res["result"][m]["verdict"]}')
                agreement[m][v] = a
        # the statement the control changes: it is played byte by byte (the last line that differs between values)
        focus = None
        if len(vals) > 1:
            ls = [codes[str(v)].split('\n') for v in vals[:2]]
            focus = max(i + 1 for i, (x, y) in enumerate(zip(*ls)) if x != y)
        key = sp.get('key', focus)
        if not key or not 1 <= key <= len(codes[str(vals[0])].split('\n')):
            raise SceneError(f'{prog}: no key statement (the one the end of the scene draws)')
        legal = next(r['kind'] for r in data['catalog'] if r['program'] == prog) == 'legal-c'
        out[prog] = {'program': prog, 'focus': focus, 'key': key, 'legal': legal, 'gate': sp['gate'], 'grid': sp['grid'], 'control': sp['control'],
                     'values': [str(v) for v in vals], 'codes': codes, 'rec': {m: str(recv[m]) for m in MM.MACHINES},
                     'anchor': sp['anchor'], 'names': sp['names'], 'view': sp['view'], 'clamp': sp.get('clamp'),
                     'emu': sp['emu'], 'src': PRESET[prog]['src'], 'records': records, 'agree': agreement,
                     'known': {m: {str(k[2]): w for k, w in KNOWN.items() if k[0] == prog and k[1] == m} for m in MM.MACHINES}}
    stale = set(KNOWN) - seen_known
    if stale:
        problems.append(f'KNOWN lists cases with no record: {sorted(stale)}')
    if problems:
        raise SceneError('memory scenes: ' + '; '.join(problems[:8]) + (f' (and {len(problems) - 8} more)' if len(problems) > 8 else ''))
    return {'facts': facts, 'scenes': out}
