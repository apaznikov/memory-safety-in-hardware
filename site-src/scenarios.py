"""scenarios.py: the step-through replays of the bug programs.

A replay is a short sequence of states of one program: which source line runs, which capabilities exist, which bytes
have been written, and which access is made. Values marked 'rec' are taken from a record (an address, bounds, a
cause); values marked 'model' follow from the C source and are drawn to explain it. The build fails if a value it
needs from a record is missing, rather than drawing a guess.
"""
import re

LANG = 'en'


def bytes_ru(n):
    """«байт» agreeing with a number: 1 байт, 2-4 байта, 5+ байт (11-14 байт)."""
    n = abs(int(n))
    if n % 10 == 1 and n % 100 != 11:
        return 'байт'
    if n % 10 in (2, 3, 4) and n % 100 not in (12, 13, 14):
        return 'байта'
    return 'байт'


def tx(en, ru):
    """The step text in the language being built; both are written from the same recorded values."""
    return ru if LANG == 'ru' else en


class ScenarioError(Exception):
    pass


def line_of(src, needle):
    hits = [i + 1 for i, l in enumerate(src.splitlines()) if needle in l]
    if len(hits) != 1:
        raise ScenarioError(f'{needle!r} occurs {len(hits)} times in the source')
    return hits[0]


def h(n):
    return hex(n)


def diag(p, kind_word):
    ds = [d for d in p['diag'] if kind_word in d['kind']]
    return ds[0] if ds else None


def bounds_of(d):
    lo, hi = d['bounds']
    return int(lo, 16), int(hi, 16)


def fault(p):
    return p['faults'][0] if p['faults'] else None


def outcome_lines(D, prog):
    """The recorded output of one program on each machine, for the outcome tabs."""
    out = {}
    x = D['x86'].get(prog)
    if x:
        out['x86'] = {'lines': [l for l in x['head'] if l and not l.startswith('==PID==') and 'EXIT_STATUS' not in l][:6]
                      + [f"exit status {x['status']}"], 'src': x['src'], 'status': x['status']}
    a = D['asan'].get(prog)
    if a:
        keep = [l for l in a['head'] if l.strip() and not l.startswith('EXIT_STATUS')][:7]
        out['asan'] = {'lines': keep + ([f"exit status {a['status']}"] if a['status'] == 0 else []),
                       'src': a['src'], 'status': a['status']}
    for m in ('qemu', 'board'):
        run = D.get(m)
        if not run or prog not in run['programs']:
            continue
        p = run['programs'][prog]
        lines = [l for l in (p['ready'], p['survived'], p['ok']) if l]
        lines += [d['line'] for d in p['diag']]
        lines += [f'exit status {p["rc"]}']
        lines += [f['line'] for f in p['faults']]
        out[m] = {'lines': lines, 'src': p['src'], 'status': p['rc']}
    return out


def build(D, lang='en'):
    global LANG
    LANG = lang
    q = D['qemu']['programs']
    src = D['sources']
    S = {}

    def need(prog):
        if prog not in q:
            raise ScenarioError(f'{prog}: not in the Capstone run {D["run"]}')
        return q[prog]

    # 01: heap overflow
    p = need('01-heap-overflow'); s = src['01-heap-overflow']
    d = diag(p, 'OOB'); f = fault(p)
    if not d or not f:
        raise ScenarioError('01: no bounds line or no fault')
    lo, hi = bounds_of(d)
    S['01-heap-overflow'] = {
        'view': [lo, hi + 8], 'objects': [{'label': 'buf: malloc(16)', 'lo': lo, 'hi': hi, 'prov': 'rec'}],
        'steps': [
            {'line': [line_of(s, 'malloc(16)')], 'caps': [cap('buf', lo, hi, 'rec')],
             'text': tx(f'malloc(16) returns a capability whose bounds are exactly the 16 bytes [{h(lo)}, {h(hi)}).',
                        f'malloc(16) возвращает мандат, границы которого — ровно 16 байт [{h(lo)}, {h(hi)}).')},
            {'line': [line_of(s, 'for (size_t i'), line_of(s, "= 'A'")], 'caps': [cap('buf', lo, hi, 'rec')],
             'written': [[lo, hi, 'A']], 'probe': {'addr': hi - 1, 'ok': True, 'prov': 'model'},
             'text': tx('The loop stores \'A\' into bytes 0 to 15. Every store is checked against buf\'s bounds, '
                        'and every one is inside them.',
                        'Цикл записывает «A» в байты с 0 по 15. Каждая запись проверяется по границам buf, и все укладываются в них.')},
            {'line': [line_of(s, "= 'A'")], 'caps': [cap('buf', lo, hi, 'rec')], 'written': [[lo, hi, 'A']],
             'probe': {'addr': int(f['address'], 16), 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
             'text': tx(f'i = 16: the store\'s address {f["address"]} is buf\'s end, the first byte it may not reach. '
                        f'The processor refuses the store: cause {f["cause"]}, out of bounds. The 17th byte is never written.',
                        f'i = 16: адрес записи {f["address"]} — конец buf, первый байт, который мандат уже не охватывает. '
                        f'Процессор отклоняет запись: причина {f["cause"]}, выход за границы. 17-й байт так и не записывается.')},
        ]}

    # 05: use after free
    p = need('05-use-after-free'); s = src['05-use-after-free']
    d = diag(p, 'revoked'); f = fault(p)
    if not d or not f:
        raise ScenarioError('05: no revoked line or no fault')
    lo, hi = bounds_of(d)
    same = 'the same address' in (p['ready'] or '')
    fields = [{'label': 'owner[16]', 'lo': lo, 'hi': lo + 16}, {'label': 'balance', 'lo': lo + 16, 'hi': hi}]
    obj_a = {'label': 'a: struct account', 'lo': lo, 'hi': hi, 'prov': 'rec', 'fields': fields}
    S['05-use-after-free'] = {
        'view': [lo, hi + 8], 'objects': [obj_a],
        'steps': [
            {'line': [line_of(s, 'struct account *a = malloc')], 'caps': [cap('a', lo, hi, 'rec')],
             'written': [[lo, lo + 5, 'alice'], [lo + 16, hi, '100']],
             'text': tx(f'a points to a new 24-byte account at {h(lo)}: alice, balance 100.',
                        f'a указывает на новый 24-байтовый счёт по адресу {h(lo)}: alice, баланс 100.')},
            {'line': [line_of(s, 'alias = a;')], 'caps': [cap('a', lo, hi, 'rec'), cap('alias', lo, hi, 'rec')],
             'written': [[lo, lo + 5, 'alice'], [lo + 16, hi, '100']],
             'text': tx('alias is a copy of the same capability: same address, same bounds, same object.',
                        'alias — копия того же мандата: тот же адрес, те же границы, тот же объект.')},
            {'line': [line_of(s, 'free(a);')], 'caps': [cap('a', lo, hi, 'rec', 'revoked'), cap('alias', lo, hi, 'rec', 'revoked')],
             'written': [[lo, lo + 5, 'alice'], [lo + 16, hi, '100']], 'objstate': 'freed',
             'text': tx('free(a) ends the object\'s lifetime. Every capability for it, including alias, is now revoked. '
                        'Nothing about alias itself changed: its address and bounds are the same.',
                        'free(a) завершает время жизни объекта. Все мандаты на него, включая alias, теперь отозваны. '
                        'В самом alias ничего не изменилось: адрес и границы те же.')},
            {'line': [line_of(s, '*volatile b = malloc')], 'caps': [cap('alias', lo, hi, 'rec', 'revoked'), cap('b', lo, hi, 'model')],
             'written': [[lo, lo + 3, 'bob'], [lo + 16, hi, '0']],
             'text': (tx('The next malloc returns the same address for bob\'s account (the program printed "the same '
                         'address"). b is a new capability for a new object.',
                         'Следующий вызов malloc возвращает тот же адрес для счёта bob (программа напечатала «the same '
                         'address»). b — новый мандат на новый объект.') if same else
                      tx('The next malloc returns a new object for bob.', 'Следующий вызов malloc возвращает новый объект для bob.'))},
            {'line': [line_of(s, 'alias->balance = 1000000')], 'caps': [cap('alias', lo, hi, 'rec', 'revoked'), cap('b', lo, hi, 'model')],
             'written': [[lo, lo + 3, 'bob'], [lo + 16, hi, '0']],
             'probe': {'addr': int(f['address'], 16), 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
             'text': tx(f'The write through alias goes to {f["address"]}, inside alias\'s bounds, so no bounds check would '
                        f'object. But alias belongs to a lifetime that has ended: cause {f["cause"]}, revoked. The store is never '
                        'performed.',
                        f'Запись через alias идёт по адресу {f["address"]}, внутри границ alias, так что проверка границ сама по себе её бы пропустила. '
                        f'Но alias относится к завершившемуся времени жизни: причина {f["cause"]}, мандат отозван. Запись не выполняется.')},
        ]}

    # 06: double free
    p = need('06-double-free'); s = src['06-double-free']
    d = diag(p, 'revoked'); f = fault(p)
    if not d or not f:
        raise ScenarioError('06: no revoked line or no fault')
    lo, hi = bounds_of(d)
    site = D['sites'].get('06-double-free', {}).get('symbol', 'free')
    S['06-double-free'] = {
        'view': [lo, hi], 'objects': [{'label': 'p: malloc(32)', 'lo': lo, 'hi': hi, 'prov': 'rec'}],
        'steps': [
            {'line': [line_of(s, 'malloc(32)'), line_of(s, 'strcpy(p')], 'caps': [cap('p', lo, hi, 'rec')],
             'written': [[lo, lo + 14, 'session token␀']],
             'text': tx(f'p is a capability for 32 bytes at {h(lo)}, holding "session token".',
                        f'p — мандат на 32 байта по адресу {h(lo)}, в них лежит строка «session token».')},
            {'line': [line_of(s, 'owner2 = p;')], 'caps': [cap('p', lo, hi, 'rec'), cap('owner2', lo, hi, 'rec')],
             'written': [[lo, lo + 14, 'session token␀']], 'text': tx('owner2 is a second copy of the same capability.',
                                                                   'owner2 — вторая копия того же мандата.')},
            {'line': [line_of(s, 'free(p);')], 'caps': [cap('p', lo, hi, 'rec', 'revoked'), cap('owner2', lo, hi, 'rec', 'revoked')],
             'written': [[lo, lo + 14, 'session token␀']], 'objstate': 'freed',
             'text': tx('The first free ends the lifetime: both copies are revoked.',
                        'Первый вызов free завершает время жизни: обе копии отозваны.')},
            {'line': [line_of(s, 'free(owner2);')], 'caps': [cap('owner2', lo, hi, 'rec', 'revoked')],
             'written': [[lo, lo + 14, 'session token␀']], 'objstate': 'freed',
             'probe': {'addr': int(f['address'], 16), 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
             'text': tx(f'The second free starts by reading one byte through the pointer it was given (inside {site}). '
                        f'That load, the third instruction of {site}, uses a revoked capability and is refused: cause {f["cause"]}, '
                        'before free has updated anything.',
                        f'Второй вызов free начинает с чтения одного байта через переданный ему указатель (внутри {site}). '
                        f'Эта загрузка, третья инструкция {site}, использует отозванный мандат и отклоняется (причина {f["cause"]}) '
                        'ещё до того, как free успеет что-либо изменить.')},
        ]}

    # 02: stack overflow
    p = need('02-stack-overflow'); s = src['02-stack-overflow']
    d = diag(p, 'OOB'); f = fault(p)
    if not d or not f:
        raise ScenarioError('02: no bounds line or no fault')
    lo, hi = bounds_of(d)
    site = D['sites'].get('02-stack-overflow', {}).get('symbol', 'strcpy')
    S['02-stack-overflow'] = {
        'view': [lo, hi + 16],
        'objects': [{'label': tx('buf[16] on the stack', 'buf[16] на стеке'), 'lo': lo, 'hi': hi, 'prov': 'rec'},
                    {'label': tx('whatever the frame keeps next to buf', 'то, что кадр хранит рядом с buf'), 'lo': hi, 'hi': hi + 16, 'prov': 'model', 'other': True}],
        'steps': [
            {'line': [line_of(s, 'char buf[16];')], 'caps': [cap(tx('sp (stack)', 'sp (стек)'), None, None, 'model', 'wide')],
             'text': tx('buf lives on the stack (greet is inlined into main). The stack pointer\'s capability reaches the '
                        'whole stack.',
                        'buf находится на стеке (greet встроена в main). Мандат указателя стека охватывает весь стек.')},
            {'line': [line_of(s, 'strcpy(buf, name);')], 'caps': [cap('buf', lo, hi, 'rec')],
             'text': tx(f'Before buf is handed to strcpy, the compiler narrows its capability to exactly buf: [{h(lo)}, {h(hi)}).',
                        f'Прежде чем передать buf в strcpy, компилятор сужает его мандат ровно до buf: [{h(lo)}, {h(hi)}).')},
            {'line': [line_of(s, 'strcpy(buf, name);')], 'caps': [cap('buf', lo, hi, 'rec')], 'written': [[lo, hi, 'A']],
             'probe': {'addr': hi - 1, 'ok': True, 'prov': 'model'},
             'text': tx('strcpy copies the name one byte at a time. The first 16 bytes fit.',
                        'strcpy копирует имя по одному байту. Первые 16 байт помещаются.')},
            {'line': [line_of(s, 'strcpy(buf, name);')], 'caps': [cap('buf', lo, hi, 'rec')], 'written': [[lo, hi, 'A']],
             'probe': {'addr': int(f['address'], 16), 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
             'text': tx(f'The 17th byte would go to {f["address"]}, buf\'s end. The store, inside {site}, is refused: '
                        f'cause {f["cause"]}. Whatever the frame keeps next to buf is never touched.',
                        f'17-й байт пошёл бы по адресу {f["address"]} — это конец buf, первый байт за его границами. Запись внутри {site} отклонена: '
                        f'причина {f["cause"]}. То, что кадр хранит рядом с buf, не затронуто.')},
        ]}

    # 04: overflow into a neighbour
    if '04-overflow-into-neighbour' in q:
        p = q['04-overflow-into-neighbour']; s = src['04-overflow-into-neighbour']
        d = diag(p, 'OOB'); f = fault(p)
        m = re.search(r'writing a\[(\d+)\]', p['ready'] or '')
        if not d or not f or not m:
            raise ScenarioError('04: no bounds line, fault or distance')
        lo, hi = bounds_of(d); dist = int(m[1])
        S['04-overflow-into-neighbour'] = {
            'view': [lo, lo + dist + 16],
            'objects': [{'label': 'a: malloc(16)', 'lo': lo, 'hi': hi, 'prov': 'rec'},
                        {'label': tx('between a and b', 'между a и b'), 'lo': hi, 'hi': lo + dist, 'prov': 'model', 'other': True},
                        {'label': 'b: malloc(16)', 'lo': lo + dist, 'hi': lo + dist + 16, 'prov': 'rec'}],
            'steps': [
                {'line': [line_of(s, 'char *a = malloc(16);'), line_of(s, 'char *b = malloc(16);')],
                 'caps': [cap('a', lo, hi, 'rec'), cap('b', lo + dist, lo + dist + 16, 'model')],
                 'text': tx(f'Two 16-byte buffers. The program printed their distance: b starts {dist} bytes after a.',
                            f'Два 16-байтовых буфера. Программа напечатала расстояние между ними: смещение b относительно a — {dist} {bytes_ru(dist)}.')},
                {'line': [line_of(s, 'strcpy(b, "secret");')], 'caps': [cap('a', lo, hi, 'rec'), cap('b', lo + dist, lo + dist + 16, 'model')],
                 'written': [[lo + dist, lo + dist + 7, 'secret␀']], 'text': tx('b holds the secret.', 'В b лежит секрет.')},
                {'line': [line_of(s, "[distance] = 'X'")], 'caps': [cap('a', lo, hi, 'rec'), cap('b', lo + dist, lo + dist + 16, 'model')],
                 'written': [[lo + dist, lo + dist + 7, 'secret␀']],
                 'probe': {'addr': int(f['address'], 16), 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
                 'text': tx(f'a[{dist}] is b[0]: real, allocated memory. But the store goes through a, and a reaches only '
                            f'[{h(lo)}, {h(hi)}): cause {f["cause"]}. The store is never performed.',
                            f'a[{dist}] — это b[0]: настоящая выделенная память. Но запись идёт через a, а a охватывает только '
                            f'[{h(lo)}, {h(hi)}): причина {f["cause"]}. Запись не выполняется.')},
            ]}

    for prog in ('03-off-by-one', '08-intra-object', '09-forged-pointer', '07-use-after-return'):
        if prog in q:
            S[prog] = generic(D, prog, q[prog], src[prog])

    for prog, sc in S.items():
        sc['prog'] = prog
        sc['outcomes'] = outcome_lines(D, prog)
        sc['nlines'] = len(src[prog].splitlines())
    return S


def cap(name, lo, hi, prov, state='valid'):
    return {'name': name, 'lo': lo, 'hi': hi, 'prov': prov, 'state': state}


def generic(D, prog, p, s):
    """Replays of the run-2 programs, built from whatever the record shows (fault or no fault)."""
    f = fault(p)
    ds = p['diag']
    d = ds[0] if ds else None
    steps = []
    if prog == '03-off-by-one':
        if d and 'bounds' in d:
            lo, hi = bounds_of(d); prov = 'rec'
        else:
            lo, hi, prov = 0, 10, 'model'
        n = hi - lo
        steps = [
            {'line': [line_of(s, 'malloc(strlen(word))')], 'caps': [cap('copy', lo, hi, prov)],
             'text': tx(f'malloc(strlen(word)) asks for 10 bytes; the capability covers {n} bytes.',
                        f'malloc(strlen(word)) запрашивает 10 байт; мандат охватывает {n} {bytes_ru(n)}.')},
            {'line': [line_of(s, 'strcpy(copy, word);')], 'caps': [cap('copy', lo, hi, prov)], 'written': [[lo, lo + 10, 'capability']],
             'text': tx('strcpy copies the ten letters.', 'strcpy копирует десять букв.')},
        ]
        last = {'line': [line_of(s, 'strcpy(copy, word);')], 'caps': [cap('copy', lo, hi, prov)], 'written': [[lo, lo + 10, 'capability']]}
        if f:
            last.update(probe={'addr': int(f['address'], 16), 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
                        text=tx(f'Then the terminating NUL, the 11th byte, at {f["address"]}: refused, cause {f["cause"]}.',
                                f'Затем завершающий NUL, 11-й байт, по адресу {f["address"]}: запись отклонена, причина {f["cause"]}.'))
        else:
            last.update(probe={'addr': lo + 10, 'ok': True, 'prov': 'model'}, written=[[lo, lo + 11, 'capability␀']],
                        text=tx('Then the terminating NUL, the 11th byte. The program survived: see the record.',
                                'Затем завершающий NUL, 11-й байт. Программа продолжила работу: см. протокол.'))
        steps.append(last)
        view, objects = [lo, lo + 16], [{'label': 'copy: malloc(10)', 'lo': lo, 'hi': lo + 10, 'prov': 'model'}]
    elif prog == '08-intra-object':
        base = 0
        objects = [{'label': 'u: struct user', 'lo': 0, 'hi': 12, 'prov': 'model',
                    'fields': [{'label': 'name[8]', 'lo': 0, 'hi': 8}, {'label': 'is_admin', 'lo': 8, 'hi': 12}]}]
        view = [0, 16]
        steps = [
            {'line': [line_of(s, 'struct user *volatile u = malloc')], 'caps': [cap('u', 0, 12, 'model')], 'written': [[8, 12, '0']],
             'text': tx('u points to a 12-byte struct: an 8-byte name, then is_admin = 0. The capability covers the whole struct.',
                        'u указывает на 12-байтовую структуру: 8-байтовое имя, затем is_admin = 0. Мандат охватывает всю структуру.')},
            {'line': [line_of(s, 'strcpy(u->name, input);')], 'caps': [cap('u', 0, 12, 'model')], 'written': [[0, 10, 'mallory!!␀']],
             'probe': {'addr': 9, 'ok': f is None, 'prov': 'model'},
             'text': tx('strcpy writes 10 bytes into the 8-byte name. Bytes 8 and 9 land in is_admin, but they are still inside '
                        'the struct, so still inside u\'s bounds.',
                        'strcpy записывает 10 байт в 8-байтовое имя. Байты 8 и 9 попадают в is_admin, но они всё ещё внутри '
                        'структуры, а значит, внутри границ u.')},
        ]
        surv = p['survived'] or ''
        steps.append({'line': [line_of(s, 'printf("EDU_SURVIVED:08')], 'caps': [cap('u', 0, 12, 'model')],
                      'written': [[0, 10, 'mallory!!␀']], 'corrupt': [[8, 12]], 'final_ok': p['survived'] is not None,
                      'text': tx(f'Nothing was refused. The record: {surv or "no survival line"} (exit status {p["rc"]}).',
                                 f'Отказа не было. Протокол: {surv or "строки о продолжении работы нет"} (код {p["rc"]}).')})
    elif prog == '09-forged-pointer':
        objects = [{'label': 'secret: malloc(16)', 'lo': 0, 'hi': 16, 'prov': 'model'}]
        view = [0, 16]
        steps = [
            {'line': [line_of(s, 'char *secret = malloc(16);')], 'caps': [cap('secret', 0, 16, 'model')],
             'written': [[0, 7, 'secret␀']], 'text': tx('secret is a valid capability for 16 bytes.', 'secret — действительный мандат на 16 байт.')},
            {'line': [line_of(s, 'uintptr_t addr = ')], 'caps': [cap('secret', 0, 16, 'model'), cap('addr', None, None, 'model', 'integer')],
             'written': [[0, 7, 'secret␀']], 'text': tx('addr keeps only the address, as a plain number. No bounds, no tag.',
                                                    'addr хранит только адрес, как обычное число. Ни границ, ни тега.')},
            {'line': [line_of(s, 'char *forged = (char *)addr;')], 'caps': [cap('secret', 0, 16, 'model'), cap('forged', None, None, 'model', 'untagged')],
             'written': [[0, 7, 'secret␀']],
             'text': tx('Casting the number back gives a pointer with the right address but no valid tag. The compiler warns '
                        'about exactly this.',
                        'Приведение числа обратно к указателю даёт указатель с правильным адресом, но без действительного тега. '
                        'Компилятор предупреждает именно об этом.')},
        ]
        last = {'line': [line_of(s, "= 'X';")], 'caps': [cap('secret', 0, 16, 'model'), cap('forged', None, None, 'model', 'untagged')],
                'written': [[0, 7, 'secret␀']]}
        if f:
            val = (d or {}).get('value')
            seen = tx(f' The processor saw the value 0x{val}: the right address, as a plain number.',
                      f' Процессор увидел значение 0x{val}: правильный адрес, но как обычное число.') if val else ''
            last.update(probe={'addr': 0, 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
                        text=tx(f'The write through forged is refused: cause {f["cause"]}.{seen} On this toolchain, a number cannot become a pointer.',
                                f'Запись через forged отклонена: причина {f["cause"]}.{seen} В этом наборе инструментов число не может стать указателем.'))
        else:
            last.update(probe={'addr': 0, 'ok': True, 'prov': 'model'}, text=tx('The write was not refused: see the record.',
                                                                                 'Запись не была отклонена: см. протокол.'))
        steps.append(last)
    elif prog == '07-use-after-return':
        objects = [{'label': tx('local[16] in remember()', 'local[16] в remember()'), 'lo': 0, 'hi': 16, 'prov': 'model'}]
        view = [0, 16]
        steps = [
            {'line': [line_of(s, 'char local[16];')], 'caps': [cap('local', 0, 16, 'model')],
             'text': tx('remember() has a 16-byte buffer on its stack frame.',
                        'У remember() в кадре стека есть 16-байтовый буфер.')},
            {'line': [line_of(s, 'saved = local;')], 'caps': [cap('saved', 0, 16, 'model')],
             'text': tx('Its address escapes into a global, as a capability the compiler narrowed to the 16 bytes '
                        '(shrink, then a capability store, in the recorded disassembly of remember).',
                        'Его адрес утекает в глобальную переменную — как мандат, который компилятор сузил до этих 16 байт '
                        '(в дизассемблированном коде remember видно: shrink, затем сохранение мандата).')},
            {'line': [line_of(s, 'reuse_stack();')], 'caps': [cap('saved', 0, 16, 'model')],
             'objstate': 'dead', 'text': tx('remember() has returned. Later calls reuse that stack memory; what it holds now '
                                            'is not recorded.',
                                            'remember() вернула управление. Последующие вызовы снова занимают эту память стека; '
                                            'что в ней сейчас, в протоколе не зафиксировано.')},
        ]
        last = {'line': [line_of(s, "saved[0] = 'X';")], 'caps': [cap('saved', 0, 16, 'model')], 'objstate': 'dead'}
        if f:
            last.update(probe={'addr': 0, 'ok': False, 'cause': f['cause'], 'prov': 'rec'},
                        text=tx(f'The write through saved is refused: cause {f["cause"]}.',
                                f'Запись через saved отклонена: причина {f["cause"]}.'))
        else:
            last.update(probe={'addr': 0, 'ok': True, 'prov': 'rec'}, corrupt=[[0, 1]], final_ok=True,
                        text=tx('The write through saved is allowed: nothing revoked its capability when remember() returned, so '
                                'the narrowed capability is still valid. The record shows the program ran to the end.',
                                'Запись через saved разрешена: когда remember() вернула управление, никто не отозвал мандат буфера, '
                                'так что суженный мандат всё ещё действителен. Протокол показывает, что программа дошла до конца.'))
        steps.append(last)
    return {'view': view, 'objects': objects, 'steps': steps, 'relative': prog in ('08-intra-object', '09-forged-pointer', '07-use-after-return') or not (d and 'bounds' in d)}
