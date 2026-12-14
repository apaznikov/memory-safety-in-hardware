"""machine_model.py: the capability machine, in Python. The mirror of js/machine.js, and the build's gate.

The page machine.html runs a short C-like program on three models side by side: Capstone (every pointer a
capability), x86-64 with AddressSanitizer, and plain x86-64 with glibc. The JavaScript engine (js/machine.js) is what
the reader runs; this file implements the same rules in Python so that the build can check them against the records:

    gate(data) runs every preset (the course's ten bug programs, reduced) and the recorded x86 variants, and returns
    the list of disagreements with runs/: a Capstone cause, an ASan report, a glibc abort, a printed value, a distance
    between two objects, or whether malloc handed back the same address. build.py fails on any.

site-src/test_widgets.py checks that the JavaScript engine gives exactly the same result as this file for every preset
and every vector in VECTORS. Change a rule in one, change it in the other.

Every rule below names the record it rests on. Where neither a record nor a stated rule covers a case (free() of a
pointer into the middle of an object, a store outside the memory the model draws), the result is 'unknown': the model
says it does not know, rather than guess.
"""
import re

MACHINES = ('x86', 'asan', 'cap')
MAX_SIZE = 128        # bytes in one object: the memory strip stays readable
MAX_LINES = 60
MAX_CALLS = 4
HEAP0 = 0x1000        # model addresses: where the heap starts, and the top of the stack
STACK_TOP = 0x8000
FAKE0 = 0x6000        # ASan's fake stack (detect_stack_use_after_return=true): frames live here, never reused
TAIL = 32             # unallocated heap drawn after the last block
CAP_STACK = 0x1000    # with narrowing off, a local's capability is the stack pointer's: this many bytes below the top

ID = r'[A-Za-z_]\w*'
CHAR = r"'(?:\\0|[^'\\])'|\d+"
IDX = r'-?\d+|' + ID
INTCAST = r'\(\s*(?:long|unsigned\s+long|size_t|uintptr_t|intptr_t|ptrdiff_t)\s*\)'
PTRCAST = r'\(\s*(?:char|struct\s+' + ID + r')\s*\*\s*\)'
TYPE = r'(?:(?:char|int|long|size_t|uintptr_t|intptr_t|ptrdiff_t|struct\s+' + ID + r')\s*\**\s*)'
FIELD_W = {'char': 1, 'int': 4, 'long': 8}


class ProgramError(Exception):
    """A program the model cannot run: a syntax error, an unknown name, a size over the limit."""
    def __init__(self, line, key, arg=''):
        super().__init__(f'line {line}: {key} {arg}')
        self.line, self.key, self.arg = line, key, str(arg)


def char_val(s):
    if s.startswith("'"):
        return 0 if s == "'\\0'" else ord(s[1])
    v = int(s)
    if v > 255:
        raise ValueError
    return v


def strip_comment(l):
    out, q = '', None
    i = 0
    while i < len(l):
        c = l[i]
        if q:
            if c == q:
                q = None
        elif c in '"\'':
            q = c
        elif l[i:i + 2] == '//':
            break
        out += c
        i += 1
    return out


def parse(text):
    """The program's lines -> statements. Raises ProgramError on the first line it cannot read."""
    stmts = []
    lines = text.split('\n')
    if len(lines) > MAX_LINES:
        raise ProgramError(MAX_LINES + 1, 'too_long', MAX_LINES)
    depth = 0
    for n, raw in enumerate(lines, 1):
        s = strip_comment(raw)
        s = re.sub(r'\b(?:volatile|const)\b', ' ', s)
        s = re.sub(r'\s+', ' ', s).strip()
        s = re.sub(r'\s*;\s*$', '', s)
        if not s:
            continue
        st = parse_line(s, n)
        if st['op'] == 'call':
            depth += 1
            if depth > MAX_CALLS:
                raise ProgramError(n, 'too_deep', MAX_CALLS)
        elif st['op'] == 'ret':
            depth -= 1
            if depth < 0:
                raise ProgramError(n, 'no_call')
        st['line'] = n
        stmts.append(st)
    if depth > 0:
        raise ProgramError(len(lines), 'open_call')
    return stmts


def size_ok(v, n):
    v = int(v)
    if v < 1 or v > MAX_SIZE:
        raise ProgramError(n, 'size', MAX_SIZE)
    return v


def parse_line(s, n):
    m = re.match(r'^struct (' + ID + r') ?\{(.*)\}$', s)
    if m:
        fields = []
        for f in [x.strip() for x in m[2].split(';') if x.strip()]:
            fm = re.match(r'^(char|int|long) (' + ID + r')(?: ?\[ ?(\d+) ?\])?$', f)
            if not fm:
                raise ProgramError(n, 'bad_field', f)
            fields.append({'name': fm[2], 'type': fm[1], 'count': size_ok(fm[3], n) if fm[3] else 1})
        if not fields:
            raise ProgramError(n, 'bad_field', '')
        return {'op': 'struct', 'name': m[1], 'fields': fields}
    m = re.match(r'^call (' + ID + r') ?\{$', s)
    if m:
        return {'op': 'call', 'name': m[1]}
    if s == '}':
        return {'op': 'ret'}
    m = re.match(r'^char (' + ID + r') ?\[ ?(\d+) ?\]$', s)
    if m:
        return {'op': 'local', 'name': m[1], 'size': size_ok(m[2], n)}
    m = re.match(r'^for ?\( ?(?:(?:int|size_t) )?(' + ID + r') ?= ?(\d+) ?; ?\1 ?< ?(\d+) ?; ?\1 ?\+\+ ?\) ?(' + ID
                 + r') ?\[ ?\1 ?\] ?= ?(' + CHAR + r')$', s)
    if m:
        lo, hi = int(m[2]), int(m[3])
        if hi - lo > 4 * MAX_SIZE or hi < lo:
            raise ProgramError(n, 'loop')
        return {'op': 'fill', 'ptr': m[4], 'lo': lo, 'hi': hi, 'val': cval(m[5], n)}
    m = re.match(r'^strcpy ?\( ?(' + ID + r')(?: ?-> ?(' + ID + r'))? ?, ?"([^"\\]*)" ?\)$', s)
    if m:
        if len(m[3]) > 64:
            raise ProgramError(n, 'string')
        return {'op': 'strcpy', 'ptr': m[1], 'field': m[2], 'text': m[3]}
    m = re.match(r'^free ?\( ?(' + ID + r') ?\)$', s)
    if m:
        return {'op': 'free', 'ptr': m[1]}
    m = re.match(r'^print ?\( ?(' + ID + r')(?: ?-> ?(' + ID + r')| ?\[ ?(' + IDX + r') ?\])? ?\)$', s)
    if m:
        return {'op': 'print', 'ptr': m[1], 'field': m[2], 'idx': m[3]}
    m = re.match(r'^(' + ID + r') ?\[ ?(' + IDX + r') ?\] ?= ?(' + CHAR + r')$', s)
    if m:
        return {'op': 'store', 'ptr': m[1], 'idx': m[2], 'val': cval(m[3], n)}
    m = re.match(r'^(' + ID + r') ?-> ?(' + ID + r') ?= ?(-?\d+|' + CHAR + r')$', s)
    if m:
        return {'op': 'fstore', 'ptr': m[1], 'field': m[2], 'val': int(m[3]) if re.match(r'^-?\d+$', m[3]) else cval(m[3], n)}
    m = re.match(r'^' + TYPE + r'?(' + ID + r') ?= ?(.+)$', s)
    if m:
        return parse_rhs(m[1], m[2], n)
    raise ProgramError(n, 'syntax')


def cval(s, n):
    try:
        return char_val(s)
    except ValueError:
        raise ProgramError(n, 'char')


def parse_rhs(dst, r, n):
    m = re.match(r'^malloc ?\( ?(\d+) ?\)$', r)
    if m:
        return {'op': 'malloc', 'dst': dst, 'size': size_ok(m[1], n), 'struct': None}
    m = re.match(r'^malloc ?\( ?sizeof ?\(? ?struct (' + ID + r') ?\)? ?\)$', r)
    if m:
        return {'op': 'malloc', 'dst': dst, 'size': None, 'struct': m[1]}
    m = re.match(r'^' + INTCAST + r' ?(' + ID + r')$', r)
    if m:
        return {'op': 'toint', 'dst': dst, 'src': m[1]}
    m = re.match(r'^' + PTRCAST + r' ?(' + ID + r')$', r)
    if m:
        return {'op': 'toptr', 'dst': dst, 'src': m[1]}
    m = re.match(r'^(?:' + INTCAST + r' ?)?\(? ?(' + ID + r') ?([+-]) ?(' + ID + r'|\d+) ?\)?$', r)
    if m:
        return {'op': 'arith', 'dst': dst, 'a': m[1], 'sign': m[2], 'b': m[3]}
    m = re.match(r'^(' + ID + r') ?-> ?(' + ID + r')$', r)
    if m:
        return {'op': 'fload', 'dst': dst, 'ptr': m[1], 'field': m[2]}
    m = re.match(r'^(' + ID + r') ?\[ ?(' + IDX + r') ?\]$', r)
    if m:
        return {'op': 'load', 'dst': dst, 'ptr': m[1], 'idx': m[2]}
    m = re.match(r'^(' + ID + r')$', r)
    if m:
        return {'op': 'copy', 'dst': dst, 'src': m[1]}
    m = re.match(r'^(-?\d+)$', r)
    if m:
        return {'op': 'int', 'dst': dst, 'v': int(m[1])}
    raise ProgramError(n, 'syntax')


def r16(n):
    return (n + 15) // 16 * 16


def r32(n):
    return (n + 31) // 32 * 32


class Stop(Exception):
    pass


class Machine:
    """One machine's state. kind: 'x86', 'asan' or 'cap'."""

    def __init__(self, kind, shrink=True):
        self.kind, self.shrink = kind, shrink
        self.mem = {}          # address -> byte (absent: never written)
        self.segs = []         # the layout: {lo, hi, kind, obj, frame}; kind in obj, rz, hdr, spare, frame, tail
        self.objs = []         # {id, name, lo, hi, where, state, fields, frame, tc, key, hdr_bad}
        self.vars = {}
        self.frames = []       # the live frames, innermost last: {name, top, sp, dead, objs, lo, hi, uid}
        self.frames_all = []   # every frame ever entered, by uid (a segment names its frame by uid)
        self.status = None     # None, or {kind, code, line}
        self.prints, self.effects = [], []
        self.heap_top = HEAP0 + (8 if kind == 'x86' else 0)
        self.freelist = []     # x86 tcache / Capstone's free blocks: object ids, most recent last
        self.min_sp = STACK_TOP
        self.fake_top = FAKE0
        self.stack_used = False
        self.access = []       # this step's accesses: {addr, ok, write}
        self.ptrs = []         # this step's pointer names, for the capability bracket

    # ---- layout ----
    def seg_at(self, a):
        for s in reversed(self.segs):     # a later segment (a reused block, a new frame) covers an older one
            if s['lo'] <= a < s['hi']:
                return s
        return None

    def add_seg(self, lo, hi, kind, obj=None, frame=None):
        if hi > lo:
            self.segs.append({'lo': lo, 'hi': hi, 'kind': kind, 'obj': obj, 'frame': frame})

    def new_obj(self, name, lo, size, where, fields, frame=None):
        o = {'id': len(self.objs), 'name': name, 'lo': lo, 'hi': lo + size, 'where': where, 'state': 'live',
             'fields': fields, 'frame': frame, 'tc': False, 'key': False, 'hdr_bad': False}
        self.objs.append(o)
        return o

    def in_model(self, a):
        return self.seg_at(a) is not None

    # ---- heap ----
    def malloc(self, name, size, fields):
        """x86: glibc rounds a small request up to 24 usable bytes (more: n + 8 rounded up to 16, minus 8), with an
        8-byte size field before each block, so two malloc(16) blocks are 32 bytes apart (usable-size.clang); a freed
        block of the same size is handed out again, the most recently freed first (05: "the same address").
        asan: each block has a 16-byte redzone before it and its last granule's spare bytes poisoned (redzone=16), so
        two malloc(16) blocks are 32 bytes apart (04: a[32]); freed blocks stay in quarantine and are never handed out
        again (05: "a different address").
        cap: the capability covers exactly the requested bytes (01, 03, 05: diag bounds); two malloc(16) blocks are 32
        bytes apart (04: a[32]); a freed block of the same size is handed out again (05: "the same address")."""
        k = self.kind
        if k == 'x86':
            usable = max(24, r16(size + 8) - 8)
            for i in range(len(self.freelist) - 1, -1, -1):
                old = self.objs[self.freelist[i]]
                if old['usable'] == usable:
                    self.freelist.pop(i)
                    old['tc'] = False
                    o = self.new_obj(name, old['lo'], size, 'heap', fields)
                    o['usable'] = usable
                    self.add_seg(o['lo'], o['hi'], 'obj', o['id'])
                    self.add_seg(o['hi'], o['lo'] + usable, 'spare', o['id'])
                    return o
            hdr = self.heap_top
            o = self.new_obj(name, hdr + 8, size, 'heap', fields)
            o['usable'] = usable
            self.add_seg(hdr, hdr + 8, 'hdr', o['id'])
            self.add_seg(o['lo'], o['hi'], 'obj', o['id'])
            self.add_seg(o['hi'], o['lo'] + usable, 'spare', o['id'])
            self.heap_top = o['lo'] + usable
            return o
        if k == 'asan':
            lo = self.heap_top + 16
            o = self.new_obj(name, lo, size, 'heap', fields)
            self.add_seg(self.heap_top, lo, 'rz', o['id'])
            self.add_seg(lo, lo + size, 'obj', o['id'])
            self.add_seg(lo + size, lo + r16(size), 'rz', o['id'])
            self.heap_top = lo + r16(size)
            return o
        for i in range(len(self.freelist) - 1, -1, -1):
            old = self.objs[self.freelist[i]]
            if r16(old['hi'] - old['lo']) == r16(size):
                self.freelist.pop(i)
                o = self.new_obj(name, old['lo'], size, 'heap', fields)
                self.add_seg(o['lo'], o['hi'], 'obj', o['id'])
                self.add_seg(o['hi'], o['lo'] + r16(size), 'spare', o['id'])
                return o
        lo = self.heap_top + 16
        o = self.new_obj(name, lo, size, 'heap', fields)
        self.add_seg(self.heap_top, lo, 'hdr', o['id'])
        self.add_seg(lo, lo + size, 'obj', o['id'])
        self.add_seg(lo + size, lo + r16(size), 'spare', o['id'])
        self.heap_top = lo + r16(size)
        return o

    def heap_tail(self):
        """The unallocated heap after the last block, drawn and modelled: ASan poisons it, glibc lets a store land."""
        return (self.heap_top, self.heap_top + TAIL)

    # ---- stack ----
    def cur_frame(self):
        if not self.frames:
            self.push_frame('main')
        return self.frames[-1]

    def push_frame(self, name):
        """cap and x86: a frame starts with 16 bytes the model does not track (saved registers, the return address);
        a returned frame's memory is reused by the next call (07: reuse_stack overwrites it).
        asan: with detect_stack_use_after_return each frame is on a fake stack and is never reused in the model."""
        if name != 'main' and not self.frames:
            self.push_frame('main')
        self.stack_used = True
        uid = len(self.frames_all)
        if self.kind == 'asan':
            f = {'name': name, 'lo': self.fake_top, 'hi': self.fake_top + 32, 'dead': False, 'objs': [], 'uid': uid}
            self.add_seg(f['lo'], f['hi'], 'rz', None, uid)
            self.fake_top = f['hi']
        else:
            top = self.frames[-1]['sp'] if self.frames else STACK_TOP
            f = {'name': name, 'top': top, 'sp': top - 16, 'dead': False, 'objs': [], 'uid': uid}
            self.add_seg(top - 16, top, 'frame', None, uid)
            self.min_sp = min(self.min_sp, top - 16)
        self.frames_all.append(f)
        self.frames.append(f)
        return f

    def local(self, name, size):
        """cap: local arrays are adjacent, the second below the first (10: b - a = -16); the capability is narrowed to
        the array (Chapter 2; 02 and 10 refused with cause 28).
        x86: each array is followed, below it, by 16 bytes of other frame memory (10: b - a = -32).
        asan: arrays upward, each followed by a redzone of at least 16 bytes, the slot rounded up to 32 (10: a[32])."""
        f = self.cur_frame()
        fid = f['uid']
        if self.kind == 'asan':
            lo = self.fake_top
            o = self.new_obj(name, lo, size, 'stack', [], fid)
            self.add_seg(lo, lo + size, 'obj', o['id'], fid)
            slot = r32(size + 16)
            self.add_seg(lo + size, lo + slot, 'rz', o['id'], fid)
            self.fake_top = lo + slot
            f['hi'] = self.fake_top
        elif self.kind == 'cap':
            lo = f['sp'] - r16(size)
            o = self.new_obj(name, lo, size, 'stack', [], fid)
            self.add_seg(lo, lo + r16(size), 'frame', None, fid)
            self.add_seg(lo, lo + size, 'obj', o['id'], fid)
            f['sp'] = lo
        else:
            lo = f['sp'] - r16(size)
            o = self.new_obj(name, lo, size, 'stack', [], fid)
            self.add_seg(lo - 16, lo + r16(size), 'frame', None, fid)
            self.add_seg(lo, lo + size, 'obj', o['id'], fid)
            f['sp'] = lo - 16
        if self.kind != 'asan':
            self.min_sp = min(self.min_sp, f['sp'])
        f['objs'].append(o['id'])
        return o

    def pop_frame(self):
        """A return ends the frame's locals. On Capstone it revokes nothing (07 ran to the end)."""
        f = self.frames.pop()
        f['dead'] = True
        for i in f['objs']:
            self.objs[i]['state'] = 'dead'
        return f

    # ---- pointers ----
    def ptr_to(self, o, field=None):
        v = {'t': 'ptr', 'a': o['lo'], 'obj': o['id'], 'field': field}
        if self.kind == 'cap':
            if o['where'] == 'stack' and not self.shrink:
                v['cap'] = {'base': STACK_TOP - CAP_STACK, 'end': STACK_TOP, 'tag': True, 'life': None}
            else:
                v['cap'] = {'base': o['lo'], 'end': o['hi'], 'tag': True, 'life': o['id'] if o['where'] == 'heap' else None}
        return v

    # ---- the checks ----
    def check(self, p, a, line):
        """One byte at address a through pointer p. Raises Stop when this machine stops."""
        k = self.kind
        if k == 'cap':
            c = p['cap']
            if not c['tag']:
                self.stop('cause', 24, line)       # 09: an integer is not a capability
            if c['life'] is not None and self.objs[c['life']]['state'] == 'freed':
                self.stop('cause', 25, line)       # 05, 06: the lifetime has ended
            if not (c['base'] <= a < c['end']):
                self.stop('cause', 28, line)       # 01-04, 10: outside the bounds
            if not self.in_model(a):
                self.stop('unknown', 'outside', line)
            return
        s = self.seg_at(a)
        if s is None:
            if k == 'asan' and self.heap_tail()[0] <= a < self.heap_tail()[1]:
                self.stop('asan', 'heap-buffer-overflow', line)
            if not (k == 'x86' and self.heap_tail()[0] <= a < self.heap_tail()[1]):
                self.stop('unknown', 'outside', line)
            return
        if k == 'x86':
            return
        o = self.objs[s['obj']] if s['obj'] is not None else None
        if s['kind'] == 'obj':
            if o['state'] == 'freed':
                self.stop('asan', 'heap-use-after-free', line)
            if o['state'] == 'dead':
                self.stop('asan', 'stack-use-after-return', line)
            return
        if s['frame'] is not None:
            dead = self.frames_all[s['frame']]['dead']
            self.stop('asan', 'stack-use-after-return' if dead else 'stack-buffer-overflow', line)
        self.stop('asan', 'heap-buffer-overflow', line)

    def stop(self, kind, code, line):
        self.status = {'kind': kind, 'code': code, 'line': line}
        raise Stop()

    def effect(self, p, a, line, write=True):
        """What an access that was not stopped touched, judged against where the pointer came from. A load gets the
        same codes prefixed 'rd_', and changes nothing."""
        s = self.seg_at(a)
        own = self.objs[p['obj']] if p.get('obj') is not None else None
        if s is None:
            code, obj, off = 'tail', None, None
        elif s['kind'] == 'obj':
            o = self.objs[s['obj']]
            off = a - o['lo']
            if o['state'] == 'freed':
                code, obj = 'freed', o['id']
            elif o['state'] == 'dead':
                code, obj = 'dead', o['id']
            elif own is None or o['id'] != own['id']:
                code, obj = 'other', o['id']
            elif p.get('field') and not field_has(o, p['field'], off):
                code, obj = 'field', o['id']
            else:
                return
        else:
            code = {'spare': 'spare', 'hdr': 'meta', 'rz': 'meta', 'frame': 'frame'}[s['kind']]
            obj, off = s['obj'], None
            if code == 'spare':
                off = a - self.objs[obj]['lo']
            if code == 'meta' and obj is not None and write:
                self.objs[s['obj']]['hdr_bad'] = True    # 04-gap a24..a31: a later free() of that block aborts
        if not write:
            code = 'rd_' + code
        elif s is not None and s['kind'] == 'obj' and self.kind == 'x86':
            o = self.objs[s['obj']]
            if o['tc'] and 8 <= a - o['lo'] < 16:
                o['key'] = False                          # glibc's double-free check reads this key
        name = self.objs[obj]['name'] if obj is not None else None
        e = self.effects[-1] if self.effects else None
        if e and e['line'] == line and e['code'] == code and e['obj'] == name:
            e['n'] += 1
            return
        self.effects.append({'line': line, 'code': code, 'obj': name, 'off': off, 'n': 1})

    def store(self, p, a, val, line):
        self.access.append({'addr': a, 'write': True, 'ok': False})
        self.check(p, a, line)
        self.access[-1]['ok'] = True
        self.effect(p, a, line)
        self.mem[a] = val

    def load(self, p, a, line):
        self.access.append({'addr': a, 'write': False, 'ok': False})
        self.check(p, a, line)
        self.access[-1]['ok'] = True
        self.effect(p, a, line, False)
        return self.mem.get(a)

    def free(self, p, line):
        """cap: free() first loads a byte through the pointer, so a stale pointer is refused inside free with cause 25
        (06; Chapter 2); then it ends the object's lifetime, which revokes every copy (05).
        asan: a block freed twice is reported (06: attempting double-free).
        x86: glibc aborts when the block is still in its tcache, with its key intact (06, double-free.1), and not when
        the memory was handed out again in between (double-free.2: that free() frees the new object); a block whose
        size field was overwritten aborts too (04-gap a24..a31)."""
        k = self.kind
        if k == 'cap':
            self.load(p, p['a'], line)
        s = self.seg_at(p['a'])
        o = self.objs[s['obj']] if s and s['kind'] == 'obj' else None
        if o is None or o['where'] != 'heap' or o['lo'] != p['a']:
            self.stop('unknown', 'free', line)
        if k == 'asan':
            if o['state'] == 'freed':
                self.stop('asan', 'attempting double-free', line)
            o['state'] = 'freed'
            return
        if k == 'x86':
            if o['state'] == 'freed':
                if o['tc'] and o['key']:
                    self.stop('libc', 'free(): double free detected in tcache 2', line)
                self.stop('unknown', 'free', line)
            if o['hdr_bad']:
                self.stop('libc', 'heap', line)
            if own_differs(p, o):
                self.effects.append({'line': line, 'code': 'freed_other', 'obj': o['name'], 'off': None, 'n': 1})
            o['state'], o['tc'], o['key'] = 'freed', True, True
            for i in range(16):
                self.mem[o['lo'] + i] = None      # glibc writes its tcache link and key here
            self.freelist.append(o['id'])
            return
        o['state'] = 'freed'
        self.freelist.append(o['id'])

    def snapshot(self):
        return {'segs': [dict(s) for s in self.segs], 'objs': [dict(o, fields=o['fields']) for o in self.objs],
                'mem': dict(self.mem), 'vars': {k: dict(v, cap=dict(v['cap']) if v.get('cap') else None) for k, v in self.vars.items()},
                'status': dict(self.status) if self.status else None, 'access': [dict(a) for a in self.access],
                'ptrs': list(self.ptrs), 'heap_top': self.heap_top, 'min_sp': self.min_sp, 'fake_top': self.fake_top,
                'stack_used': self.stack_used, 'frames': [dict(f, objs=list(f['objs'])) for f in self.frames_all]}


def field_has(o, field, off):
    for f in o['fields']:
        if f['name'] == field:
            return f['off'] <= off < f['off'] + f['size']
    return True


def own_differs(p, o):
    return p.get('obj') is not None and p['obj'] != o['id']


def layout(fields):
    """A struct's fields: C's layout rule (each field aligned to its own size, the struct to its largest)."""
    out, off, al = [], 0, 1
    for f in fields:
        w = FIELD_W[f['type']]
        off = (off + w - 1) // w * w
        out.append({'name': f['name'], 'type': f['type'], 'off': off, 'size': w * f['count'], 'count': f['count']})
        off += w * f['count']
        al = max(al, w)
    return out, (off + al - 1) // al * al


def run(text, shrink=True):
    """Run a program on the three machines. Returns {'error': ...} or {'steps': [...], 'result': {...}}: one step per
    statement, each with every machine's snapshot after it."""
    try:
        stmts = parse(text)
    except ProgramError as e:
        return {'error': {'line': e.line, 'key': e.key, 'arg': e.arg}}
    ms = {k: Machine(k, shrink) for k in MACHINES}
    structs = {}
    steps = []
    err = None
    for st in stmts:
        snap = {}
        for k in MACHINES:
            m = ms[k]
            m.access, m.ptrs = [], []
            if m.status is None:
                try:
                    exec_stmt(m, st, structs)
                except Stop:
                    pass
                except ProgramError as e:
                    err = {'line': e.line, 'key': e.key, 'arg': e.arg}
                    break
            snap[k] = m.snapshot()
        if err:
            break
        steps.append({'line': st['line'], 'op': st['op'], 'machines': snap})
    if err:
        return {'error': err}
    return {'steps': steps, 'result': {k: summary(ms[k]) for k in MACHINES}}


def summary(m):
    st = m.status
    if st:
        verdict = 'unknown' if st['kind'] == 'unknown' else 'stopped'
    else:
        verdict = 'missed' if m.effects else 'clean'
    return {'verdict': verdict, 'status': st, 'prints': list(m.prints), 'effects': [dict(e) for e in m.effects],
            'vars': {k: (v['a'] if v['t'] == 'ptr' else v['v']) for k, v in sorted(m.vars.items())}}


def var(m, name, line, want=None):
    if name not in m.vars:
        raise ProgramError(line, 'unknown_var', name)
    v = m.vars[name]
    if want and v['t'] != want:
        raise ProgramError(line, 'not_' + want, name)
    return v


def idx_val(m, s, line):
    if re.match(r'^-?\d+$', s):
        return int(s)
    v = var(m, s, line, 'int')
    if v['v'] is None:
        raise ProgramError(line, 'unknown_value', s)
    return v['v']


def offset(m, p, d):
    q = dict(p, a=p['a'] + d)
    if p.get('cap'):
        q['cap'] = dict(p['cap'])
    return q


def field_ptr(m, p, fname, structs, line):
    o = m.objs[p['obj']] if p.get('obj') is not None else None
    if o is None or not o['fields']:
        raise ProgramError(line, 'no_fields', fname)
    for f in o['fields']:
        if f['name'] == fname:
            q = offset(m, p, f['off'])
            q['field'] = fname
            return q, f
    raise ProgramError(line, 'no_field', fname)


def exec_stmt(m, st, structs):
    op, line = st['op'], st['line']
    if op == 'struct':
        structs[st['name']] = layout(st['fields'])
        return
    if op == 'call':
        m.push_frame(st['name'])
        return
    if op == 'ret':
        f = m.pop_frame()
        for i in f['objs']:
            m.vars.pop(m.objs[i]['name'], None)     # the arrays go out of scope; pointers to them stay
        return
    if op == 'local':
        o = m.local(st['name'], st['size'])
        m.vars[st['name']] = m.ptr_to(o)
        return
    if op == 'malloc':
        fields = []
        size = st['size']
        if st['struct']:
            if st['struct'] not in structs:
                raise ProgramError(line, 'no_struct', st['struct'])
            fields, size = structs[st['struct']]
        o = m.malloc(st['dst'], size, fields)
        m.vars[st['dst']] = m.ptr_to(o)
        return
    if op == 'copy':
        v = var(m, st['src'], line)
        m.vars[st['dst']] = dict(v, cap=dict(v['cap']) if v.get('cap') else None) if v['t'] == 'ptr' else dict(v)
        return
    if op == 'int':
        m.vars[st['dst']] = {'t': 'int', 'v': st['v'], 'prov': None}
        return
    if op == 'toint':
        v = var(m, st['src'], line)
        m.vars[st['dst']] = {'t': 'int', 'v': v['a'], 'prov': v.get('obj')} if v['t'] == 'ptr' else dict(v)
        return
    if op == 'toptr':
        v = var(m, st['src'], line)
        if v['t'] == 'ptr':
            m.vars[st['dst']] = dict(v, cap=dict(v['cap']) if v.get('cap') else None)
            return
        if v['v'] is None:
            raise ProgramError(line, 'unknown_value', st['src'])
        q = {'t': 'ptr', 'a': v['v'], 'obj': v.get('prov'), 'field': None}
        if m.kind == 'cap':
            q['cap'] = {'base': 0, 'end': 0, 'tag': False, 'life': None}     # 09: no tag
        m.vars[st['dst']] = q
        return
    if op == 'arith':
        a = var(m, st['a'], line)
        b = var(m, st['b'], line) if not re.match(r'^\d+$', st['b']) else {'t': 'int', 'v': int(st['b']), 'prov': None}
        sgn = 1 if st['sign'] == '+' else -1
        if a['t'] == 'ptr' and b['t'] == 'ptr':
            if sgn > 0:
                raise ProgramError(line, 'ptr_plus_ptr')
            m.vars[st['dst']] = {'t': 'int', 'v': a['a'] - b['a'], 'prov': None}
        elif a['t'] == 'ptr':
            if b['v'] is None:
                raise ProgramError(line, 'unknown_value', st['b'])
            m.vars[st['dst']] = offset(m, a, sgn * b['v'])      # arithmetic never faults; only an access does
        elif b['t'] == 'ptr':
            raise ProgramError(line, 'int_minus_ptr')
        else:
            if a['v'] is None or b['v'] is None:
                raise ProgramError(line, 'unknown_value', st['a'])
            m.vars[st['dst']] = {'t': 'int', 'v': a['v'] + sgn * b['v'], 'prov': a.get('prov')}
        return
    if op in ('store', 'load'):
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        a = p['a'] + idx_val(m, st['idx'], line)
        if op == 'store':
            m.store(p, a, st['val'], line)
        else:
            v = m.load(p, a, line)
            m.vars[st['dst']] = {'t': 'int', 'v': v, 'prov': None, 'ch': True}
        return
    if op == 'fill':
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        for i in range(st['lo'], st['hi']):
            m.store(p, p['a'] + i, st['val'], line)
        return
    if op == 'strcpy':
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        if st['field']:
            p, f = field_ptr(m, p, st['field'], structs, line)
        data = [ord(c) for c in st['text']] + [0]
        for i, c in enumerate(data):
            m.store(p, p['a'] + i, c, line)
        return
    if op == 'fstore':
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        q, f = field_ptr(m, p, st['field'], structs, line)
        if f['type'] == 'char' and f['count'] > 1:
            raise ProgramError(line, 'array_field', st['field'])
        v = st['val'] % (1 << (8 * f['size']))
        for i in range(f['size']):
            m.store(q, q['a'] + i, (v >> (8 * i)) & 255, line)
        return
    if op == 'fload':
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        q, f = field_ptr(m, p, st['field'], structs, line)
        if f['type'] == 'char' and f['count'] > 1:
            m.vars[st['dst']] = q
            return
        m.vars[st['dst']] = {'t': 'int', 'v': read_int(m, q, f, line), 'prov': None}
        return
    if op == 'free':
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        m.free(p, line)
        return
    if op == 'print':
        v = var(m, st['ptr'], line)
        if st['field']:
            if v['t'] != 'ptr':
                raise ProgramError(line, 'not_ptr', st['ptr'])
            m.ptrs.append(st['ptr'])
            q, f = field_ptr(m, v, st['field'], structs, line)
            text = read_str(m, q, line) if f['type'] == 'char' and f['count'] > 1 else fmt_int(read_int(m, q, f, line))
        elif st['idx'] is not None:
            if v['t'] != 'ptr':
                raise ProgramError(line, 'not_ptr', st['ptr'])
            m.ptrs.append(st['ptr'])
            text = fmt_char(m.load(v, v['a'] + idx_val(m, st['idx'], line), line))
        elif v['t'] == 'ptr':
            m.ptrs.append(st['ptr'])
            text = read_str(m, v, line)
        else:
            text = fmt_char(v['v']) if v.get('ch') else fmt_int(v['v'])
        m.prints.append({'line': line, 'text': text})
        return
    raise ProgramError(line, 'syntax')


def fmt_int(v):
    return '?' if v is None else str(v)


def fmt_char(b):
    return '?' if b is None else chr(b) if 32 <= b < 127 else '\\x%02x' % b


def read_int(m, q, f, line):
    v = 0
    for i in range(f['size']):
        b = m.load(q, q['a'] + i, line)
        if b is None:
            return None
        v |= b << (8 * i)
    if v >= 1 << (8 * f['size'] - 1):
        v -= 1 << (8 * f['size'])
    return v


def read_str(m, p, line):
    out = ''
    for i in range(64):
        b = m.load(p, p['a'] + i, line)
        if b == 0:
            return out
        out += fmt_char(b)
    return out


# ---------- presets: the course's ten programs, reduced to the operations that matter ----------
# Each check ties one print (by its position) or one pair of pointers to a recorded line: 'ready' or 'survived' names
# the line, the pattern's group is the recorded value. A preset is gated on every machine: the verdict, the cause or
# report, and every check.
PRESETS = [
    {'program': '01-heap-overflow', 'code': "p = malloc(16)\nfor (i = 0; i < 17; i++) p[i] = 'A'\nfree(p)", 'checks': []},
    {'program': '02-stack-overflow', 'code': 'call greet {\n  char buf[16]\n  strcpy(buf, "AAAAAAAAAAAAAAAAAAAAAAA")\n}',
     'checks': []},
    {'program': '03-off-by-one', 'code': 'copy = malloc(10)\nstrcpy(copy, "capability")\nprint(copy)\nfree(copy)',
     'checks': [('print', 0, 'survived', r'copy=(\S*)', 'str')]},
    {'program': '04-overflow-into-neighbour',
     'code': "a = malloc(16)\nb = malloc(16)\nstrcpy(b, \"secret\")\nd = b - a\nprint(d)\na[d] = 'X'\nprint(b)\nfree(a)\nfree(b)",
     'checks': [('print', 0, 'ready', r'writing a\[(\d+)\]', 'u64'), ('print', 1, 'survived', r'b is now "([^"]*)"', 'str')]},
    {'program': '05-use-after-free',
     'code': 'struct account { char owner[16]; long balance; }\na = malloc(sizeof(struct account))\n'
             'strcpy(a->owner, "alice")\na->balance = 100\nalias = a\nfree(a)\nb = malloc(sizeof(struct account))\n'
             'strcpy(b->owner, "bob")\nb->balance = 0\nalias->balance = 1000000\nprint(b->balance)\nfree(b)',
     'checks': [('same', ('alias', 'b'), 'ready', r'new object at (the same|a different) address', 'same'),
                ('print', 0, 'survived', r'balance=(-?\d+)', 'str')]},
    {'program': '06-double-free',
     'code': 'p = malloc(32)\nstrcpy(p, "session token")\nowner2 = p\nfree(p)\nfree(owner2)', 'checks': []},
    {'program': '07-use-after-return',
     'code': "call remember {\n  char local[16]\n  strcpy(local, \"temporary\")\n  saved = local\n}\n"
             "call reuse_stack {\n  char scratch[32]\n  for (i = 0; i < 32; i++) scratch[i] = 's'\n}\nsaved[0] = 'X'",
     'checks': []},
    {'program': '08-intra-object',
     'code': 'struct user { char name[8]; int is_admin; }\nu = malloc(sizeof(struct user))\nu->is_admin = 0\n'
             'strcpy(u->name, "mallory!!")\nprint(u->is_admin)\nfree(u)',
     'checks': [('print', 0, 'survived', r'is_admin=(-?\d+)', 'str')]},
    {'program': '09-forged-pointer',
     'code': "secret = malloc(16)\nstrcpy(secret, \"secret\")\naddr = (long)secret\nforged = (char *)addr\n"
             "forged[0] = 'X'\nprint(secret)\nfree(secret)",
     'checks': [('print', 0, 'survived', r'secret is now "([^"]*)"', 'str')]},
    {'program': '10-overflow-between-locals',
     'code': "char a[16]\nchar b[16]\nfor (i = 0; i < 16; i++) b[i] = 's'\nd = b - a\nprint(d)\na[d] = 'X'\nprint(b[0])",
     'checks': [('print', 0, 'ready', r'writing a\[(\d+)\]', 'u64'), ('print', 1, 'survived', r"b\[0\] is now '(.)'", 'str')]},
]

# Recorded x86 variants (runs/<run>/x86-variants): the same rules must give the same outcome on those machines.
GAP = "a = malloc(16)\nb = malloc(16)\nstrcpy(b, \"secret\")\na[{i}] = 'X'\nfree(a)\nfree(b)"
VARIANTS = [(f'04-gap.a{i}', GAP.format(i=i), ('x86',)) for i in range(16, 32)] + [
    ('double-free.1', 'p = malloc(32)\nq = malloc(32)\nfree(p)\nfree(q)\nfree(p)', ('x86',)),
    ('double-free.2', 'p = malloc(32)\nq = malloc(32)\nfree(p)\nx = malloc(32)\nfree(p)', ('x86',)),
    ('04-reversed', "b = malloc(16)\na = malloc(16)\nstrcpy(b, \"secret\")\nd = b - a\nprint(d)\na[d] = 'X'\nprint(b)",
     ('x86', 'asan')),
]
VARIANT_FILE = {'x86': '{name}.clang.txt', 'asan': '{name}.asan.txt'}
VARIANT_FILE_PLAIN = '{name}.txt'   # 04-gap.aN and double-free.N are named without the compiler

# Not presets, not gated against a record: the answers to the page's tasks and a few other programs. The widget test
# runs each in the browser and requires the JavaScript engine to agree with this file exactly.
VECTORS = [
    ('task-safe-05', PRESETS[4]['code'].replace('alias->balance = 1000000', 'b->balance = 1000000'), True),
    ('task-safe-05-move', PRESETS[4]['code'].replace('free(a)\n', '').replace('alias->balance = 1000000\n',
                                                                                'alias->balance = 1000000\nfree(a)\n'), True),
    ('task-cap-not-asan', "a = malloc(16)\nb = malloc(16)\nc = malloc(16)\na[64] = 'X'", True),
    ('task-asan-not-cap', "call f {\n  char buf[16]\n  p = buf\n}\np[0] = 'X'", True),
    ('task-no-shrink-10', PRESETS[9]['code'], False),
    ('task-no-shrink-02', PRESETS[1]['code'], False),
    ('vec-negative', "p = malloc(16)\np[-1] = 'X'\nfree(p)", True),
    ('vec-load', "p = malloc(16)\np[0] = 'h'\nx = p[0]\nprint(x)\ny = p[16]\nprint(y)", True),
    ('vec-copy-arith', "p = malloc(16)\nq = p + 8\nq[7] = 'Y'\nr = q\nr[8] = 'Z'", True),
    ('vec-interior-free', 'p = malloc(16)\nq = p + 4\nfree(q)', True),
    ('vec-stack-free', 'char a[8]\nfree(a)', True),
    ('vec-far', "p = malloc(16)\np[100] = 'X'", True),
    ('vec-uaf-key', "p = malloc(32)\nfree(p)\np[8] = 'k'\nfree(p)", True),
    ('vec-gap', GAP.format(i=24), True),
    ('vec-error', 'p = malloc(16)\nq[0] = 1', True),
    ('vec-syntax', 'p = malloc(16)\np[0] == 1', True),
]

# What the page's answers claim, verdict by verdict (x86-64, ASan, Capstone): the build checks the model still says it.
EXPECT = {
    'task-safe-05': ('clean', 'clean', 'clean'),
    'task-safe-05-move': ('clean', 'clean', 'clean'),
    'task-cap-not-asan': ('missed', 'missed', 'stopped'),
    'task-asan-not-cap': ('missed', 'stopped', 'missed'),
    'task-no-shrink-10': ('missed', 'missed', 'missed'),
    'task-no-shrink-02': ('missed', 'stopped', 'missed'),
    'vec-load': ('missed', 'stopped', 'stopped'),
}


def signature(res):
    """What the parity test compares: the result and every step's status and accesses, per machine."""
    if 'error' in res:
        return {'error': res['error']}
    return {'result': res['result'],
            'steps': [{'line': s['line'], 'm': {k: {'status': s['machines'][k]['status'], 'access': s['machines'][k]['access']}
                                                 for k in MACHINES}} for s in res['steps']]}


# ---------- the gate ----------
def recorded(data, machine, prog):
    """The record's outcome on one machine: ('stopped', code) or ('missed', None), and its READY and SURVIVED lines."""
    if machine == 'cap':
        p = data['qemu']['programs'].get(prog)
        if p is None:
            return None
        out = ('stopped', p['faults'][0]['cause']) if p['faults'] else ('missed', None) if p['survived'] else ('other', p['rc'])
        return out, p['ready'] or '', p['survived'] or ''
    r = data[machine].get(prog)
    if r is None:
        return None
    lines = r['edu']
    ready = next((l for l in lines if l.startswith('EDU_READY')), '')
    if machine == 'asan' and r['asan']:
        out = ('stopped', r['asan'])
    elif r['libc']:
        out = ('stopped', r['libc'] if r['status'] == 134 else ('exit', r['status']))
    elif r['survived']:
        out = ('missed', None)
    else:
        out = ('other', r['status'])
    return out, ready, r['survived'] or ''


def model_outcome(res, machine):
    r = res['result'][machine]
    if r['verdict'] == 'stopped':
        return ('stopped', r['status']['code'])
    if r['verdict'] in ('missed', 'clean'):
        return ('missed', None)
    return ('unknown', r['status']['code'])


def gate(data, root):
    """Every preset on every machine, and every recorded variant, against its record. Returns (problems, compared)."""
    problems, compared = [], 0
    names = [r['program'] for r in data['catalog']]
    if sorted(p['program'] for p in PRESETS) != sorted(names):
        problems.append(f'presets {sorted(p["program"] for p in PRESETS)} are not the catalog {sorted(names)}')
    for pre in PRESETS:
        prog = pre['program']
        res = run(pre['code'])
        if 'error' in res:
            problems.append(f'{prog}: the preset does not run: {res["error"]}')
            continue
        for mk in MACHINES:
            rec = recorded(data, mk, prog)
            if rec is None:
                problems.append(f'{prog} on {mk}: no record')
                continue
            compared += 1
            (want, ready, surv), got = rec, model_outcome(res, mk)
            if got != want:
                problems.append(f'{prog} on {mk}: the model says {got}, the record says {want}')
            # not stopped is 'clean' for legal C and 'missed' (something was overwritten or read) for a bug
            verdict = res['result'][mk]['verdict']
            kind = next((r['kind'] for r in data['catalog'] if r['program'] == prog), None)
            if verdict in ('clean', 'missed') and verdict != ('clean' if kind == 'legal-c' else 'missed'):
                problems.append(f'{prog} ({kind}) on {mk}: the model says {verdict}')
            problems += check_values(prog, mk, pre['checks'], res, ready, surv)
    for name, code, shrink in VECTORS:
        if name in EXPECT:
            res = run(code, shrink)
            got = tuple(res['result'][k]['verdict'] for k in MACHINES) if 'result' in res else res
            if got != EXPECT[name]:
                problems.append(f'{name}: the page\'s answer says {EXPECT[name]}, the model says {got}')
    vdir = root / data['run'] / 'x86-variants' / 'out'
    for name, code, machines in VARIANTS:
        res = run(code)
        for mk in machines:
            f = vdir / (VARIANT_FILE[mk] if name.startswith('04-reversed') else VARIANT_FILE_PLAIN).format(name=name)
            if not f.exists():
                problems.append(f'variant {name}: no record {f.name}')
                continue
            t = f.read_text(errors='replace')
            st = re.search(r'EXIT_STATUS:(\d+)', t)
            if not st:
                problems.append(f'variant {name}: no EXIT_STATUS in {f.name}')
                continue
            compared += 1
            got = model_outcome(res, mk)
            want_stop = st[1] != '0' or 'AddressSanitizer' in t
            if (got[0] == 'stopped') != want_stop or got[0] == 'unknown':
                problems.append(f'variant {name} on {mk}: the model says {got}, the record exits {st[1]}')
            if got[0] == 'stopped' and mk == 'x86' and got[1] != 'heap' and got[1] not in t:
                problems.append(f'variant {name} on {mk}: the model says {got[1]!r}, not in the record')
            if name == '04-reversed':
                problems += check_values(name, mk, [('print', 0, 'ready', r'writing a\[(\d+)\]', 'u64'),
                                                    ('print', 1, 'survived', r'b is now "([^"]*)"', 'str')], res,
                                         next((l for l in t.splitlines() if l.startswith('EDU_READY')), ''),
                                         next((l for l in t.splitlines() if l.startswith('EDU_SURVIVED')), ''))
    return problems, compared


def check_values(prog, mk, checks, res, ready, surv):
    out = []
    r = res['result'][mk]
    for kind, which, line_name, pat, fmt in checks:
        line = ready if line_name == 'ready' else surv
        m = re.search(pat, line)
        if kind == 'same':
            va, vb = r['vars'].get(which[0]), r['vars'].get(which[1])
            got = None if va is None or vb is None else ('the same' if va == vb else 'a different')
            want = m[1] if m else None
            if got != want:
                out.append(f'{prog} on {mk}: the model puts the new object at {got} address, the record says {want}')
            continue
        printed = [p['text'] for p in r['prints']]
        got = printed[which] if which < len(printed) else None
        want = None
        if m:
            want = m[1]
            if fmt == 'u64':
                v = int(want)
                want = str(v - (1 << 64) if v >= 1 << 63 else v)
        if got != want:
            out.append(f'{prog} on {mk}: print #{which} gives {got!r}, the record says {want!r}')
    return out
