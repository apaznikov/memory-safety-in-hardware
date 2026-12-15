"""machine_model.py: the capability machine, in Python. The mirror of js/machine.js, and the build's gate.

The page machine.html runs a short C-like program on three models side by side: Capstone (every data pointer a
capability), x86-64 with AddressSanitizer, and plain x86-64 with glibc. The JavaScript engine (js/machine.js) is what
the reader runs; this file implements the same rules in Python so that the build can check them against the records:

    gate(data, root) runs every preset (the course's ten bug programs, reduced) and the recorded x86 variants, and
    returns the disagreements with runs/: a Capstone cause, an ASan report, a glibc abort, a printed value, a distance
    between two objects, whether malloc handed back the same address, and where each machine stops (the source line
    of an ASan report; the function, the direction and the byte of a Capstone fault). build.py fails on any.

site-src/test_widgets.py checks that the JavaScript engine gives exactly the same result as this file for every preset,
variant and vector. Change a rule in one, change it in the other.

Every rule below names the record it rests on. Where neither a record nor a stated rule covers a case, the machine
stops with 'unknown' ("outside the model") rather than guess: a free() of a pointer into the middle of an object, a
store outside the memory the model draws, a store into glibc's own lists, an ASan layout across size classes.
"""
import re

MACHINES = ('x86', 'asan', 'cap')
MAX_SIZE = 128        # bytes in one object: the memory strip stays readable
MAX_LINES = 60
MAX_CALLS = 4
MAX_INT = 2 ** 53 - 1  # the largest integer both engines hold exactly (JavaScript numbers)
HEAP0 = 0x1000        # model addresses: where the heap starts, and the top of the stack
STACK_TOP = 0x8000
FAKE0 = 0x6000        # ASan's fake stack (detect_stack_use_after_return=true): frames live here, never reused
TAIL = 32             # unallocated heap drawn after the last block
X86_FRAME = 32        # x86: the top of a frame, as clang -O2 built 02 (runs/2026-12-15/disasm/02-main.x86.txt): see push_frame
CAP_STACK = 0x1000    # with narrowing off, a local's capability is the stack pointer's: this many bytes below the top
TCACHE = 7            # glibc's tcache holds at most 7 freed blocks of one size
ASAN_CLASSES = (16, 32, 48)   # the heap sizes whose ASan layout is recorded (x86-variants machine.heap-pair)

ID = r'[A-Za-z_]\w*'
CHAR = r"'(?:\\0|[^'\\])'|\d+"
IDX = r'-?\d+|' + ID
INTCAST = r'\(\s*(?:long|unsigned\s+long|size_t|uintptr_t|intptr_t|ptrdiff_t)\s*\)'
PTRCAST = r'\(\s*(?:char|struct\s+' + ID + r')\s*\*\s*\)'
TYPE = r'(?:(?:char|int|long|unsigned\s+long|size_t|uintptr_t|intptr_t|ptrdiff_t|struct\s+' + ID + r')\b\s*\**\s*)'
UNSIGNED = re.compile(r'size_t|uintptr_t|unsigned', re.A)
FIELD_W = {'char': 1, 'int': 4, 'long': 8}
BLANKS = ' \t\r\f\v'   # what counts as a blank line in both engines (str.strip() and String.trim() differ)
QUOTES = {'\u2018': "'", '\u2019': "'", '\u201c': '"', '\u201d': '"'}   # what a phone keyboard types for ' and "


def M(pat, s):
    return re.match(pat, s, re.A)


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


def pieces(s):
    """A line cut into [text, quoted]: a quoted piece is a "string" or a 'c' character, its quotes included."""
    out, cur, q = [], '', None
    for c in s:
        if q:
            cur += c
            if c == q:
                out.append([cur, True])
                cur, q = '', None
        elif c in '"\'':
            if cur:
                out.append([cur, False])
            cur, q = c, c
        else:
            cur += c
    if cur:
        out.append([cur, q is not None])
    return out


def squash(s):
    """volatile and const dropped, runs of blanks made one space, a trailing ; dropped: never inside quotes."""
    ps = pieces(s)
    for p in ps:
        if not p[1]:
            p[0] = re.sub(r'\s+', ' ', re.sub(r'\b(?:volatile|const)\b', ' ', p[0], flags=re.A), flags=re.A)
    s = ''.join(p[0] for p in ps).strip(' ')
    return re.sub(r'\s*;\s*$', '', s, flags=re.A), ' '.join(p[0] for p in ps if not p[1])


def int_ok(v, n):
    if abs(v) > MAX_INT:
        raise ProgramError(n, 'int_range')
    return v


def parse(text):
    """The program's lines -> statements. Raises ProgramError on the first line it cannot read."""
    stmts = []
    lines = text.split('\n')
    last = max((i + 1 for i, l in enumerate(lines) if l.strip(BLANKS)), default=0)
    if last > MAX_LINES:
        raise ProgramError(MAX_LINES + 1, 'too_long', MAX_LINES)
    depth = 0
    for n, raw in enumerate(lines[:last], 1):
        s = strip_comment(''.join(QUOTES.get(c, c) for c in raw))
        if any(ord(c) > 127 for c in s):
            raise ProgramError(n, 'ascii')
        s, bare = squash(s)
        if not s:
            continue
        for name in re.findall(ID, bare, re.A):
            if name.startswith('__'):
                raise ProgramError(n, 'reserved', name)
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
        raise ProgramError(max(last, 1), 'open_call')
    return stmts


def size_ok(v, n):
    v = int(v)
    if v < 1 or v > MAX_SIZE:
        raise ProgramError(n, 'size', MAX_SIZE)
    return v


def parse_line(s, n):
    m = M(r'^struct (' + ID + r') ?\{(.*)\}$', s)
    if m:
        fields = []
        for f in [x.strip(' ') for x in m[2].split(';') if x.strip(' ')]:
            fm = M(r'^(char|int|long) (' + ID + r')(?: ?\[ ?(\d+) ?\])?$', f)
            if not fm:
                raise ProgramError(n, 'bad_field', f)
            fields.append({'name': fm[2], 'type': fm[1], 'count': size_ok(fm[3], n) if fm[3] else 1})
        if not fields:
            raise ProgramError(n, 'bad_field', '')
        return {'op': 'struct', 'name': m[1], 'fields': fields}
    m = M(r'^call (' + ID + r') ?\{$', s)
    if m:
        return {'op': 'call', 'name': m[1]}
    if s == '}':
        return {'op': 'ret'}
    m = M(r'^char (' + ID + r') ?\[ ?(\d+) ?\]$', s)
    if m:
        return {'op': 'local', 'name': m[1], 'size': size_ok(m[2], n)}
    m = M(r'^for ?\( ?(?:(?:int|size_t) )?(' + ID + r') ?= ?(\d+) ?; ?\1 ?< ?(\d+) ?; ?\1 ?\+\+ ?\) ?(' + ID
          + r') ?\[ ?\1 ?\] ?= ?(' + CHAR + r')$', s)
    if m:
        lo, hi = int_ok(int(m[2]), n), int_ok(int(m[3]), n)
        if hi - lo > 4 * MAX_SIZE or hi < lo:
            raise ProgramError(n, 'loop')
        return {'op': 'fill', 'ptr': m[4], 'lo': lo, 'hi': hi, 'val': cval(m[5], n)}
    m = M(r'^strcpy ?\( ?(' + ID + r')(?: ?-> ?(' + ID + r'))? ?, ?"([^"\\]*)" ?\)$', s)
    if m:
        if len(m[3]) > 64:
            raise ProgramError(n, 'string')
        return {'op': 'strcpy', 'ptr': m[1], 'field': m[2], 'text': m[3]}
    m = M(r'^free ?\( ?(' + ID + r') ?\)$', s)
    if m:
        return {'op': 'free', 'ptr': m[1]}
    m = M(r'^print ?\( ?(' + ID + r')(?: ?-> ?(' + ID + r')| ?\[ ?(' + IDX + r') ?\])? ?\)$', s)
    if m:
        return {'op': 'print', 'ptr': m[1], 'field': m[2], 'idx': m[3]}
    m = M(r'^(' + ID + r') ?\[ ?(' + IDX + r') ?\] ?= ?(' + CHAR + r')$', s)
    if m:
        return {'op': 'store', 'ptr': m[1], 'idx': m[2], 'val': cval(m[3], n)}
    m = M(r'^(' + ID + r') ?-> ?(' + ID + r') ?= ?(-?\d+|' + CHAR + r')$', s)
    if m:
        if M(r'^-?\d+$', m[3]):
            v = int(m[3])
            if not -2 ** 63 <= v < 2 ** 63:
                raise ProgramError(n, 'int_range')
        else:
            v = cval(m[3], n)
        return {'op': 'fstore', 'ptr': m[1], 'field': m[2], 'val': v}
    m = M(r'^(' + TYPE + r')?(' + ID + r') ?= ?(.+)$', s)
    if m:
        decl = m[1].strip(' ') if m[1] else None
        return parse_rhs(m[2], m[3], n, decl)
    raise ProgramError(n, 'syntax')


def cval(s, n):
    try:
        return char_val(s)
    except ValueError:
        raise ProgramError(n, 'char')


def unsigned(decl, cast):
    """Whether an integer prints as C prints an unsigned 64-bit value: the declared type decides, else the cast."""
    if decl and '*' not in decl and not decl.startswith('struct'):
        return bool(UNSIGNED.search(decl))
    return bool(UNSIGNED.search(cast)) if cast else None


def parse_rhs(dst, r, n, decl=None):
    m = M(r'^malloc ?\( ?(\d+) ?\)$', r)
    if m:
        return {'op': 'malloc', 'dst': dst, 'size': size_ok(m[1], n), 'struct': None}
    m = M(r'^malloc ?\( ?sizeof ?\(? ?struct (' + ID + r') ?\)? ?\)$', r)
    if m:
        return {'op': 'malloc', 'dst': dst, 'size': None, 'struct': m[1]}
    m = M(r'^(' + INTCAST + r') ?(' + ID + r')$', r)
    if m:
        return {'op': 'toint', 'dst': dst, 'src': m[2], 'u': unsigned(decl, m[1])}
    m = M(r'^' + PTRCAST + r' ?(' + ID + r')$', r)
    if m:
        return {'op': 'toptr', 'dst': dst, 'src': m[1]}
    m = M(r'^(?:(' + INTCAST + r') ?)?\(? ?(' + ID + r') ?([+-]) ?(' + ID + r'|\d+) ?\)?$', r)
    if m:
        if M(r'^\d+$', m[4]):
            int_ok(int(m[4]), n)
        return {'op': 'arith', 'dst': dst, 'a': m[2], 'sign': m[3], 'b': m[4], 'u': unsigned(decl, m[1])}
    m = M(r'^(' + ID + r') ?-> ?(' + ID + r')$', r)
    if m:
        return {'op': 'fload', 'dst': dst, 'ptr': m[1], 'field': m[2]}
    m = M(r'^(' + ID + r') ?\[ ?(' + IDX + r') ?\]$', r)
    if m:
        return {'op': 'load', 'dst': dst, 'ptr': m[1], 'idx': m[2]}
    m = M(r'^(' + ID + r')$', r)
    if m:
        return {'op': 'copy', 'dst': dst, 'src': m[1]}
    m = M(r'^(-?\d+)$', r)
    if m:
        return {'op': 'int', 'dst': dst, 'v': int_ok(int(m[1]), n), 'u': bool(unsigned(decl, None))}
    raise ProgramError(n, 'syntax')


def r16(n):
    return (n + 15) // 16 * 16


def asan_slot(n):
    """ASan's stack slot for a local array of n bytes, the array and the redzone after it (x86-variants
    machine.stack-pair: b - a for 1 to 128 bytes)."""
    return r16(16 if n <= 4 else 32 if n <= 16 else n + 32)


def asan_class(n):
    return next((c for c in ASAN_CLASSES if n <= c), None)


class Stop(Exception):
    pass


class Machine:
    """One machine's state. kind: 'x86', 'asan' or 'cap'."""

    def __init__(self, kind, shrink=True):
        self.kind, self.shrink = kind, shrink
        self.mem = {}          # address -> byte (absent: never written)
        self.segs = []         # the layout: {lo, hi, kind, obj, frame}; kind in obj, rz, hdr, spare, frame, tail
        self.objs = []         # {id, name, lo, hi, where, state, fields, frame, tc}
        self.vars = {}
        self.frames = []       # the live frames, innermost last: {name, top, sp, dead, objs, lo, hi, uid, saved}
        self.frames_all = []   # every frame ever entered, by uid (a segment names its frame by uid)
        self.status = None     # None, or {kind, code, line}
        self.prints, self.effects = [], []
        self.heap_top = HEAP0 + (8 if kind == 'x86' else 0)
        self.freelist = []     # x86 tcache / Capstone's free blocks: object ids, most recent last
        self.hdr_bad = {}      # x86: address of a size field -> 'x' (an 'X' written, as 04-gap) or 'other'
        self.stale = set()     # bytes a reused block still holds from the object freed before it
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
             'fields': fields, 'frame': frame, 'tc': False}
        self.objs.append(o)
        return o

    def in_model(self, a):
        return self.seg_at(a) is not None

    def keep_stale(self, lo, hi):
        for a in range(lo, hi):
            if self.mem.get(a) is not None:
                self.stale.add(a)

    # ---- heap ----
    def malloc(self, name, size, fields):
        """x86: glibc rounds a small request up to 24 usable bytes (more: n + 8 rounded up to 16, minus 8), with an
        8-byte size field before each block, so two malloc(16) blocks are 32 bytes apart (usable-size.clang;
        machine.heap-pair); a freed block of the same usable size is handed out again, the most recently freed first
        (05: "the same address"; machine.reuse-order).
        asan: each block has a 16-byte redzone before it and its last granule's spare bytes poisoned (redzone=16), so
        two blocks of n <= 48 bytes are 16 + n rounded up to 16 apart (04: a[32]; machine.heap-pair); freed blocks stay
        in quarantine and are never handed out again (05: "a different address").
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
                    self.keep_stale(o['lo'], o['hi'])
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
                self.keep_stale(o['lo'], o['hi'])
                return o
        lo = self.heap_top + 16
        o = self.new_obj(name, lo, size, 'heap', fields)
        self.add_seg(self.heap_top, lo, 'hdr', o['id'])
        self.add_seg(lo, lo + size, 'obj', o['id'])
        self.add_seg(lo + size, lo + r16(size), 'spare', o['id'])
        self.heap_top = lo + r16(size)
        return o

    def heap_tail(self):
        """The unallocated heap after the last block, drawn and modelled: ASan poisons it; on glibc it starts with the
        top chunk's size field, so a store there is outside the model (machine.top-size: a later malloc aborts)."""
        return (self.heap_top, self.heap_top + TAIL)

    def asan_layout_known(self):
        """ASan keeps each size class in its own region (machine.heap-mixed: a store from a 16-byte block reaches no
        32-byte block) and widens the redzone above 48 bytes (machine.heap-pair.49 to .128). The model knows the
        layout only while every block is of one class of at most 48 bytes."""
        cls = {asan_class(o['hi'] - o['lo']) for o in self.objs if o['where'] == 'heap'}
        return len(cls) <= 1 and None not in cls

    # ---- stack ----
    def cur_frame(self):
        if not self.frames:
            self.push_frame('main')
        return self.frames[-1]

    def push_frame(self, name):
        """cap: a frame starts with 16 bytes the model does not track (saved registers, the return address).
        x86: a frame starts with its return address (8 bytes) and 24 bytes the model does not track. This is the frame
        clang -O2 built for 02 (runs/2026-12-15/disasm/02-main.x86.txt: push r14; push rbx; sub rsp,0x18, buf at rsp):
        from buf, 16 bytes of buf, 8 of alignment, rbx at +24, r14 at +32, the return address at +40. A store into the
        return address is outside the model (02 with 40 or more letters: exit status 139 in x86-variants
        02-stack-overflow.clang.len40..47; 39 letters still exit 0). Other functions push other registers: the
        rest of the frame stays memory the model does not track.
        cap and x86: a returned frame's memory is reused by the next call (07: reuse_stack overwrites it).
        asan: with detect_stack_use_after_return each frame is on a fake stack, starts with a 32-byte left redzone
        (machine.stack-underflow) and is never reused in the model."""
        if name != 'main' and not self.frames:
            self.push_frame('main')
        self.stack_used = True
        uid = len(self.frames_all)
        if self.kind == 'asan':
            f = {'name': name, 'lo': self.fake_top, 'hi': self.fake_top + 32, 'dead': False, 'objs': [], 'uid': uid,
                 'saved': {}}
            self.add_seg(f['lo'], f['hi'], 'rz', None, uid)
            self.fake_top = f['hi']
        else:
            top = self.frames[-1]['sp'] if self.frames else STACK_TOP
            head = X86_FRAME if self.kind == 'x86' else 16
            f = {'name': name, 'top': top, 'sp': top - head, 'dead': False, 'objs': [], 'uid': uid, 'saved': {}}
            if self.kind == 'x86':
                self.add_seg(top - 8, top, 'ret', None, uid)
                self.add_seg(top - head, top - 8, 'frame', None, uid)
            else:
                self.add_seg(top - head, top, 'frame', None, uid)
            self.min_sp = min(self.min_sp, top - head)
        self.frames_all.append(f)
        self.frames.append(f)
        return f

    def local(self, name, size):
        """cap: local arrays are adjacent, the second below the first (10: b - a = -16); the capability is narrowed to
        the array (Chapter 2; 02 and 10 refused with cause 28).
        x86: each array is followed, below it, by 16 bytes of other frame memory (10: b - a = -32).
        asan: arrays upward in declaration order, each in a slot of asan_slot(n) bytes (10: a[32];
        machine.stack-pair)."""
        f = self.cur_frame()
        fid = f['uid']
        if self.kind == 'asan':
            lo = self.fake_top
            o = self.new_obj(name, lo, size, 'stack', [], fid)
            self.add_seg(lo, lo + size, 'obj', o['id'], fid)
            slot = asan_slot(size)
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
    def check(self, p, a, line, write):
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
        own = self.objs[p['obj']] if p.get('obj') is not None else None
        if k == 'asan' and own is not None:
            if own['where'] == 'heap' and not own['lo'] - 16 <= a < own['lo'] + r16(own['hi'] - own['lo']) \
                    and not self.asan_layout_known():
                self.stop('unknown', 'asan_heap', line)
            if own['where'] == 'stack' and s is not None and s['frame'] is not None and s['frame'] != own['frame']:
                self.stop('unknown', 'asan_frame', line)    # fake frames: where one lies from another is not recorded
        if s is None:
            tail = self.heap_tail()[0] <= a < self.heap_tail()[1]
            if k == 'asan' and tail:
                self.stop('asan', 'heap-buffer-overflow', line)
            if k == 'x86' and tail and write:
                self.stop('unknown', 'top', line)
            if not (k == 'x86' and tail):
                self.stop('unknown', 'outside', line)
            return
        o = self.objs[s['obj']] if s['obj'] is not None else None
        if k == 'x86':
            if write and s['kind'] == 'ret':
                self.stop('unknown', 'ret', line)            # a saved return address (02 with 40 letters: exit 139)
            if write and o is not None and o['state'] == 'freed' and o['tc'] and 0 <= a - o['lo'] < 16:
                self.stop('unknown', 'link', line)          # glibc's tcache link and key (machine.tcache-link)
            return
        if s['kind'] == 'obj':
            if o['state'] == 'freed':
                self.stop('asan', 'heap-use-after-free', line)
            if o['state'] == 'dead':
                self.stop('asan', 'stack-use-after-return', line)
            return
        if s['frame'] is not None:
            if self.frames_all[s['frame']]['dead']:
                self.stop('asan', 'stack-use-after-return', line)
            # the frame's own left redzone, before its first array, or a redzone after an array
            self.stop('asan', 'stack-buffer-underflow' if s['obj'] is None else 'stack-buffer-overflow', line)
        if o is not None and o['state'] == 'freed' and s['lo'] >= o['lo']:
            self.stop('asan', 'heap-use-after-free', line)  # a freed block's last granule (machine.uaf-granule)
        self.stop('asan', 'heap-buffer-overflow', line)

    def stop(self, kind, code, line):
        self.status = {'kind': kind, 'code': code, 'line': line}
        raise Stop()

    def effect(self, p, a, line, write=True, val=None):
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
            elif not write and a in self.stale:
                code, obj = 'stale', o['id']
            else:
                return
        else:
            code = {'spare': 'spare', 'hdr': 'meta', 'rz': 'meta', 'frame': 'frame', 'ret': 'frame'}[s['kind']]
            obj, off = s['obj'], None
            if code == 'spare':
                off = a - self.objs[obj]['lo']
            if s['kind'] == 'hdr' and write and self.kind == 'x86':
                self.size_field(s, a, val)
        if not write:
            code = 'rd_' + code
        name = self.objs[obj]['name'] if obj is not None else None
        e = self.effects[-1] if self.effects else None
        if e and e['line'] == line and e['code'] == code and e['obj'] == name:
            e['n'] += 1
            return
        self.effects.append({'line': line, 'code': code, 'obj': name, 'off': off, 'n': 1})

    def size_field(self, s, a, val):
        """x86: a store into a block's 8-byte size field. Byte 0 holds the chunk size (usable + 8) with its in-use bit,
        the other bytes 0. The same value written back changes nothing (machine.size-same); an 'X' makes a later free
        of the block abort (04-gap a24..a31); any other value is not recorded, so that free is outside the model."""
        o = self.objs[s['obj']]
        cur = self.mem.get(a, (((o['usable'] + 8) | 1) >> (8 * (a - s['lo']))) & 255)
        if val == cur:
            return
        self.hdr_bad[s['lo']] = 'x' if val == ord('X') and self.hdr_bad.get(s['lo']) != 'other' else 'other'

    def store(self, p, a, val, line):
        self.access.append({'addr': a, 'write': True, 'ok': False})
        self.check(p, a, line, True)
        self.access[-1]['ok'] = True
        self.effect(p, a, line, True, val)
        self.mem[a] = val
        self.stale.discard(a)

    def load(self, p, a, line):
        self.access.append({'addr': a, 'write': False, 'ok': False})
        self.check(p, a, line, False)
        self.access[-1]['ok'] = True
        self.effect(p, a, line, False)
        return self.mem.get(a)

    def free(self, p, line):
        """cap: free() first loads a byte through the pointer, so a stale pointer is refused inside free with cause 25
        (06; Chapter 2); then it ends the object's lifetime, which revokes every copy (05).
        asan: a block freed twice is reported (06: attempting double-free).
        x86: glibc aborts when the block is still in its tcache (06, double-free.1), and not when the memory was handed
        out again in between (double-free.2: that free() frees the new object); a block whose size field was
        overwritten with 'X' aborts too (04-gap a24..a31). A free into a full tcache is outside the model: glibc puts
        the block on another list, and a double free of it is caught later or not at all (double-free.3)."""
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
                if o['tc']:
                    self.stop('libc', 'free(): double free detected in tcache 2', line)
                self.stop('unknown', 'free', line)
            bad = self.hdr_bad.get(o['lo'] - 8)
            if bad == 'other':
                self.stop('unknown', 'size', line)
            if bad == 'x':
                self.stop('libc', 'heap', line)
            if sum(1 for i in self.freelist if self.objs[i]['usable'] == o['usable']) >= TCACHE:
                self.stop('unknown', 'tcache', line)
            if own_differs(p, o):
                self.effects.append({'line': line, 'code': 'freed_other', 'obj': o['name'], 'off': None, 'n': 1})
            o['state'], o['tc'] = 'freed', True
            for i in range(16):
                self.mem[o['lo'] + i] = None      # glibc writes its tcache link and key here
                self.stale.discard(o['lo'] + i)
            self.freelist.append(o['id'])
            return
        o['state'] = 'freed'
        self.freelist.append(o['id'])

    def snapshot(self):
        return {'segs': [dict(s) for s in self.segs], 'objs': [dict(o, fields=o['fields']) for o in self.objs],
                'mem': dict(self.mem), 'vars': {k: dict(v, cap=dict(v['cap']) if v.get('cap') else None) for k, v in self.vars.items()},
                'status': dict(self.status) if self.status else None, 'access': [dict(a) for a in self.access],
                'ptrs': list(self.ptrs), 'heap_top': self.heap_top, 'min_sp': self.min_sp, 'fake_top': self.fake_top,
                'stack_used': self.stack_used, 'frames': [dict(f, objs=list(f['objs']), saved=sorted(f['saved'])) for f in self.frames_all]}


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
    statement, each with every machine's snapshot after it. A value one machine does not know (glibc's link in freed
    memory, a byte never written) stops that machine as outside the model; the others go on."""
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
                    if e.key != 'unknown_value':
                        err = {'line': e.line, 'key': e.key, 'arg': e.arg}
                        break
                    m.status = {'kind': 'unknown', 'code': 'value', 'line': e.line}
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
    if M(r'^-?\d+$', s):
        return int_ok(int(s), line)
    v = var(m, s, line, 'int')
    if v['v'] is None:
        raise ProgramError(line, 'unknown_value', s)
    return v['v']


def offset(m, p, d, line):
    q = dict(p, a=int_ok(p['a'] + d, line))
    if p.get('cap'):
        q['cap'] = dict(p['cap'])
    return q


def field_ptr(m, p, fname, structs, line):
    o = m.objs[p['obj']] if p.get('obj') is not None else None
    if o is None or not o['fields']:
        raise ProgramError(line, 'no_fields', fname)
    for f in o['fields']:
        if f['name'] == fname:
            q = offset(m, p, f['off'], line)
            q['field'] = fname
            return q, f
    raise ProgramError(line, 'no_field', fname)


def int_var(v, prov=None, u=False):
    return {'t': 'int', 'v': v, 'prov': prov, 'u': bool(u)}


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
        m.vars.update(f['saved'])                   # and a name they hid is visible again
        return
    if op == 'local':
        f = m.cur_frame()
        if st['name'] in m.vars and st['name'] not in f['saved'] and len(m.frames) > 1:
            f['saved'][st['name']] = m.vars[st['name']]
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
        m.vars[st['dst']] = int_var(st['v'], None, st['u'])
        return
    if op == 'toint':
        v = var(m, st['src'], line)
        if v['t'] == 'ptr':
            m.vars[st['dst']] = int_var(v['a'], v.get('obj'), st['u'])
        else:
            m.vars[st['dst']] = dict(v, u=v.get('u', False) if st['u'] is None else st['u'])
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
        b = var(m, st['b'], line) if not M(r'^\d+$', st['b']) else int_var(int(st['b']))
        sgn = 1 if st['sign'] == '+' else -1
        if a['t'] == 'ptr' and b['t'] == 'ptr':
            if sgn > 0:
                raise ProgramError(line, 'ptr_plus_ptr')
            if m.kind == 'asan' and a.get('obj') is not None and b.get('obj') is not None \
                    and m.objs[a['obj']]['where'] == m.objs[b['obj']]['where'] == 'heap' and not m.asan_layout_known():
                m.stop('unknown', 'asan_heap', line)
            m.vars[st['dst']] = int_var(a['a'] - b['a'], None, st['u'])
        elif a['t'] == 'ptr':
            if b['v'] is None:
                raise ProgramError(line, 'unknown_value', st['b'])
            m.vars[st['dst']] = offset(m, a, sgn * b['v'], line)      # arithmetic never faults; only an access does
        elif b['t'] == 'ptr':
            raise ProgramError(line, 'int_minus_ptr')
        else:
            for x in ('a', 'b'):
                if (a if x == 'a' else b)['v'] is None:
                    raise ProgramError(line, 'unknown_value', st[x])
            u = st['u'] if st['u'] is not None else a.get('u') or b.get('u')
            m.vars[st['dst']] = int_var(int_ok(a['v'] + sgn * b['v'], line), a.get('prov'), u)
        return
    if op in ('store', 'load'):
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        a = int_ok(p['a'] + idx_val(m, st['idx'], line), line)
        if op == 'store':
            m.store(p, a, st['val'], line)
        else:
            v = m.load(p, a, line)
            m.vars[st['dst']] = {'t': 'int', 'v': v, 'prov': None, 'u': False, 'ch': True}
        return
    if op == 'fill':
        p = var(m, st['ptr'], line, 'ptr')
        m.ptrs.append(st['ptr'])
        for i in range(st['lo'], st['hi']):
            m.store(p, int_ok(p['a'] + i, line), st['val'], line)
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
        v = read_int(m, q, f, line)
        m.vars[st['dst']] = int_var(None if v is None else int_ok(v, line))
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
            text = read_str(m, q, line, st['ptr']) if f['type'] == 'char' and f['count'] > 1 else fmt_int(read_int(m, q, f, line))
        elif st['idx'] is not None:
            if v['t'] != 'ptr':
                raise ProgramError(line, 'not_ptr', st['ptr'])
            m.ptrs.append(st['ptr'])
            text = fmt_char(m.load(v, int_ok(v['a'] + idx_val(m, st['idx'], line), line), line))
        elif v['t'] == 'ptr':
            m.ptrs.append(st['ptr'])
            text = read_str(m, v, line, st['ptr'])
        else:
            text = fmt_char(v['v']) if v.get('ch') else fmt_int(v['v'], v.get('u'))
        m.prints.append({'line': line, 'text': text})
        return
    raise ProgramError(line, 'syntax')


def fmt_int(v, u=False):
    """An integer as printf prints it: %ld, or %zu for an unsigned one (size_t, as programs 04 and 10 print)."""
    return '?' if v is None else str(v % (1 << 64) if u else v)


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


def read_str(m, p, line, name):
    """A string, loaded byte by byte up to its NUL. A byte the model does not know (never written, or glibc's link in a
    freed block) may or may not be the NUL, so the machine stops there as outside the model."""
    out = ''
    for i in range(64):
        b = m.load(p, p['a'] + i, line)
        if b is None:
            raise ProgramError(line, 'unknown_value', name)
        if b == 0:
            return out
        out += fmt_char(b)
    return out


# ---------- presets: the course's ten programs, reduced to the operations that matter ----------
# Each check ties one print (by its position) or one pair of pointers to a recorded line: 'ready' or 'survived' names
# the line, the pattern's group is the recorded value. 'src' maps each line of the preset to the line of programs/<p>.c
# it stands for: the gate checks that a machine stops at the line its record names. A preset is gated on every
# machine: the verdict, the cause or report, where it stops, and every check.
PRESETS = [
    {'program': '01-heap-overflow', 'code': "p = malloc(16)\nfor (i = 0; i < 17; i++) p[i] = 'A'\nfree(p)", 'checks': [],
     'src': {1: 8, 2: 15, 3: 17}},
    {'program': '02-stack-overflow', 'code': 'call greet {\n  char buf[16]\n  strcpy(buf, "AAAAAAAAAAAAAAAAAAAAAAA")\n}',
     'checks': [], 'src': {1: 18, 2: 6, 3: 7, 4: 9}},
    {'program': '03-off-by-one', 'code': 'copy = malloc(10)\nstrcpy(copy, "capability")\nprint(copy)\nfree(copy)',
     'checks': [('print', 0, 'survived', r'copy=(\S*)')], 'src': {1: 11, 2: 17, 3: 18, 4: 19}},
    {'program': '04-overflow-into-neighbour',
     'code': "a = malloc(16)\nb = malloc(16)\nstrcpy(b, \"secret\")\nd = (size_t)(b - a)\nprint(d)\na[d] = 'X'\nprint(b)\n"
             "free(a)\nfree(b)",
     'checks': [('print', 0, 'ready', r'writing a\[(\d+)\]'), ('print', 1, 'survived', r'b is now "([^"]*)"')],
     'src': {1: 11, 2: 12, 3: 15, 4: 16, 5: 17, 6: 20, 7: 21, 8: 22, 9: 23}},
    {'program': '05-use-after-free',
     'code': 'struct account { char owner[16]; long balance; }\na = malloc(sizeof(struct account))\n'
             'strcpy(a->owner, "alice")\na->balance = 100\nalias = a\nfree(a)\nb = malloc(sizeof(struct account))\n'
             'strcpy(b->owner, "bob")\nb->balance = 0\nalias->balance = 1000000\nprint(b->balance)\nfree(b)',
     'checks': [('same', ('alias', 'b'), 'ready', r'new object at (the same|a different) address'),
                ('print', 0, 'survived', r'balance=(-?\d+)')],
     'src': {1: 6, 2: 12, 3: 15, 4: 16, 5: 18, 6: 19, 7: 21, 8: 24, 9: 25, 10: 30, 11: 31, 12: 33}},
    {'program': '06-double-free',
     'code': 'p = malloc(32)\nstrcpy(p, "session token")\nowner2 = p\nfree(p)\nfree(owner2)', 'checks': [],
     'src': {1: 7, 2: 10, 3: 13, 4: 15, 5: 18}},
    {'program': '07-use-after-return',
     'code': "call remember {\n  char local[16]\n  strcpy(local, \"temporary\")\n  saved = local\n}\n"
             "call reuse_stack {\n  char scratch[32]\n  for (i = 0; i < 32; i++) scratch[i] = 's'\n}\nsaved[0] = 'X'",
     'checks': [], 'src': {1: 22, 2: 9, 3: 10, 4: 11, 5: 12, 6: 23, 7: 15, 8: 18, 9: 19, 10: 27}},
    {'program': '08-intra-object',
     'code': 'struct user { char name[8]; int is_admin; }\nu = malloc(sizeof(struct user))\nu->is_admin = 0\n'
             'strcpy(u->name, "mallory!!")\nprint(u->is_admin)\nfree(u)',
     'checks': [('print', 0, 'survived', r'is_admin=(-?\d+)')], 'src': {1: 8, 2: 14, 3: 17, 4: 24, 5: 25, 6: 26}},
    {'program': '09-forged-pointer',
     'code': "secret = malloc(16)\nstrcpy(secret, \"secret\")\naddr = (long)secret\nforged = (char *)addr\n"
             "forged[0] = 'X'\nprint(secret)\nfree(secret)",
     'checks': [('print', 0, 'survived', r'secret is now "([^"]*)"')],
     'src': {1: 10, 2: 13, 3: 15, 4: 17, 5: 21, 6: 22, 7: 23}},
    {'program': '10-overflow-between-locals',
     'code': "char a[16]\nchar b[16]\nfor (i = 0; i < 16; i++) b[i] = 's'\nd = (size_t)(b - a)\nprint(d)\na[d] = 'X'\n"
             "print(b[0])",
     'checks': [('print', 0, 'ready', r'writing a\[(\d+)\]'), ('print', 1, 'survived', r"b\[0\] is now '(.)'")],
     'src': {1: 8, 2: 9, 3: 11, 4: 13, 5: 14, 6: 17, 7: 18}},
]

# Recorded x86 variants (runs/<run>/x86-variants): the same rules must give the same outcome on those machines.
# Each: the record's name, the model program, and per machine 'gate' (verdict, report or abort, prints, and the line,
# when 'off' says how the model's lines map to the C file's) or 'unknown' (the record shows what the model does not
# model, and the model must say so rather than guess). 'file' names the record for a build: clang is x86, asan is ASan.
GAP = "a = malloc(16)\nb = malloc(16)\nstrcpy(b, \"secret\")\na[{i}] = 'X'\nfree(a)\nfree(b)"
PAIR = "a = malloc({n})\nb = malloc({n})\nd = b - a\nprint(d)\na[d] = 'X'"
SPAIR = "char a[{n}]\nchar b[{n}]\nd = b - a\nprint(d)\na[d] = 'X'"


def _v(name, code, machines, file='{name}.{build}.txt', off=None):
    return {'name': name, 'code': code, 'machines': machines, 'file': file, 'off': off}


VARIANTS = ([_v(f'04-gap.a{i}', GAP.format(i=i), {'x86': 'gate'}, '{name}.txt') for i in range(16, 32)] + [
    _v('double-free.1', 'p = malloc(32)\nq = malloc(32)\nfree(p)\nfree(q)\nfree(p)', {'x86': 'gate'}, '{name}.txt'),
    _v('double-free.2', 'p = malloc(32)\nq = malloc(32)\nfree(p)\nx = malloc(32)\nfree(p)', {'x86': 'gate'}, '{name}.txt'),
    _v('double-free.3', 'p = malloc(32)\nq = malloc(32)\n' + ''.join(f'f{i} = malloc(32)\n' for i in range(7))
       + ''.join(f'free(f{i})\n' for i in range(7)) + 'free(p)\nfree(q)\nfree(p)', {'x86': 'unknown'}, '{name}.txt'),
    _v('02-stack-overflow.clang.len39', PRESETS[1]['code'].replace('A' * 23, 'A' * 39), {'x86': 'gate'}, '{name}.txt'),
    _v('02-stack-overflow.clang.len40', PRESETS[1]['code'].replace('A' * 23, 'A' * 40), {'x86': 'unknown'}, '{name}.txt'),
    _v('04-reversed', "b = malloc(16)\na = malloc(16)\nstrcpy(b, \"secret\")\nd = (size_t)(b - a)\nprint(d)\na[d] = 'X'\nprint(b)",
       {'x86': 'gate', 'asan': 'gate'}, '{name}.{compiler}.txt')]
    + [_v(f'machine.heap-pair.{n}', PAIR.format(n=n), {'x86': 'gate', 'asan': 'gate' if n <= 48 else 'unknown'}, off=6)
       for n in (16, 24, 32, 40, 48, 49, 64, 96, 100, 128)]
    + [_v(f'machine.stack-pair.{n}', SPAIR.format(n=n), {'asan': 'gate'})
       for n in (1, 4, 5, 8, 16, 17, 24, 32, 40, 48, 64, 80, 96, 100, 128)] + [
    _v('machine.heap-mixed', "a = malloc(16)\nb = malloc(32)\na[32] = 'X'", {'x86': 'gate', 'asan': 'unknown'}, off=6),
    _v('machine.stack-underflow', "char a[16]\na[-1] = 'X'", {'asan': 'gate'}, off=6),
    _v('machine.stack-between', "char a[16]\nchar b[16]\nb[-1] = 'X'", {'asan': 'gate'}, off=6),
    _v('machine.uaf-granule', "p = malloc(10)\nfree(p)\np[12] = 'X'", {'x86': 'unknown', 'asan': 'gate'}, off=6),
    _v('machine.top-size', "p = malloc(16)\np[27] = 'X'\nq = malloc(16)", {'x86': 'unknown', 'asan': 'gate'}, off=6),
    _v('machine.tcache-link', "p = malloc(16)\nq = malloc(16)\nfree(p)\nfree(q)\nq[0] = 'X'\nx = malloc(16)\n"
       "y = malloc(16)", {'x86': 'unknown', 'asan': 'gate'}, off=6),
    _v('machine.size-same', "a = malloc(16)\nb = malloc(16)\na[24] = 33\nfree(a)\nfree(b)", {'x86': 'gate', 'asan': 'gate'},
       off=6),
    _v('machine.reuse-order', "a = malloc(16)\nb = malloc(16)\nfree(a)\nfree(b)\nc = malloc(16)\nd = c - b\nprint(d)",
       {'x86': 'gate'}, off=6),
])
BUILD = {'x86': 'clang', 'asan': 'asan'}

# Not presets, not gated against a record: the answers to the page's tasks and programs that probe the parser and the
# edges of the model. The widget test runs each in the browser and requires the JavaScript engine to agree with this
# file exactly.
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
    # the edges of the language and of the model (review round 3)
    ('vec-cyrillic', 'p = malloc(10)\nstrcpy(p, "привет")', True),
    ('vec-cyrillic-char', "p = malloc(4)\np[0] = 'ж'", True),
    ('vec-cyrillic-comment', "p = malloc(4) // буфер\np[0] = 'X'", True),
    ('vec-curly', "p = malloc(16)\np[0] = \u2019X\u2019\nstrcpy(p, \u201chi\u201d)", True),
    ('vec-unicode-digit', 'p = malloc(\u0661\u0666)', True),
    ('vec-reserved', "__proto__ = malloc(16)\n__proto__[0] = 'X'", True),
    ('vec-big-int', 'n = 99999999999999999999\nprint(n)', True),
    ('vec-big-index', "p = malloc(16)\np[9007199254740993] = 'X'", True),
    ('vec-long-field', 'struct s { long x; }\nu = malloc(sizeof(struct s))\nu->x = 9223372036854775807\nprint(u->x)\n'
                       'u->x = -9223372036854775808\nprint(u->x)', True),
    ('vec-long-load', 'struct s { long x; }\nu = malloc(sizeof(struct s))\nu->x = 9223372036854775807\ny = u->x', True),
    ('vec-string-words', 'p = malloc(16)\nstrcpy(p, "const  volatile")\nprint(p)', True),
    ('vec-shadow', "char a[16]\ncall f {\n  char a[8]\n}\na[0] = 'X'\nprint(a[0])", True),
    ('vec-unsigned-long', 'p = malloc(16)\nunsigned long n = (unsigned long)p\nsize_t m = n - 4096\nprint(m)', True),
    ('vec-size-t', "char a[16]\nchar b[16]\nd = (size_t)(b - a)\nprint(d)\nlong e = b - a\nprint(e)", True),
    ('vec-charm', 'charm = 5\nprint(charm)', True),
    ('vec-trailing', 'p = malloc(16)\n' * 60 + '\n\n\n', True),
    ('vec-unknown-one', "p = malloc(16)\nq = malloc(16)\nfree(p)\ni = p[0]\nq[i] = 'X'", True),
    ('vec-stale', 's = malloc(16)\nstrcpy(s, "hunter2pass")\nfree(s)\nt = malloc(16)\nprint(t)', True),
    ('vec-asan-mixed-diff', 'a = malloc(16)\nb = malloc(32)\nd = b - a\nprint(d)', True),
    ('vec-asan-mixed-inside', "a = malloc(16)\nb = malloc(32)\na[15] = 'X'\nb[31] = 'Y'\nfree(a)\nfree(b)", True),
    ('vec-asan-frames', "call f {\n  char a[16]\n  call g {\n    char b[16]\n    a[48] = 'X'\n  }\n}", True),
    ('vec-tcache-full', ''.join(f'f{i} = malloc(32)\n' for i in range(8)) + ''.join(f'free(f{i})\n' for i in range(8)),
     True),
    ('vec-size-other', "a = malloc(16)\nb = malloc(16)\na[24] = 49\nfree(a)\nfree(b)", True),
    ('vec-top-read', 'p = malloc(16)\nx = p[30]\nprint(x)', True),
]

# What the page claims, verdict by verdict (x86-64, ASan, Capstone): the build checks the model still says it.
EXPECT = {
    'task-safe-05': ('clean', 'clean', 'clean'),
    'task-safe-05-move': ('clean', 'clean', 'clean'),
    'task-cap-not-asan': ('missed', 'missed', 'stopped'),
    'task-asan-not-cap': ('missed', 'stopped', 'missed'),
    'task-no-shrink-10': ('missed', 'missed', 'missed'),
    'task-no-shrink-02': ('missed', 'stopped', 'missed'),
    'vec-load': ('missed', 'stopped', 'stopped'),
    'vec-unknown-one': ('unknown', 'stopped', 'stopped'),
    'vec-stale': ('unknown', 'unknown', 'missed'),
    'vec-asan-mixed-diff': ('clean', 'unknown', 'clean'),
    'vec-asan-mixed-inside': ('clean', 'clean', 'clean'),
    'vec-tcache-full': ('unknown', 'clean', 'clean'),
    'vec-size-other': ('unknown', 'stopped', 'stopped'),
}
ERRORS = {   # vectors the model must refuse, with the error it gives
    'vec-cyrillic': 'ascii', 'vec-cyrillic-char': 'ascii', 'vec-unicode-digit': 'ascii', 'vec-reserved': 'reserved',
    'vec-big-int': 'int_range', 'vec-big-index': 'int_range', 'vec-long-load': 'int_range', 'vec-error': 'unknown_var',
    'vec-syntax': 'syntax',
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


def model_stop(res, mk):
    """Where the model stops on one machine: the statement, its line, and the refused access (write, offset from the
    object, or from the capability's base on Capstone), or None when it does not stop."""
    for s in res['steps']:
        sn = s['machines'][mk]
        if sn['status'] and sn['status']['line'] == s['line']:
            bad = [a for a in sn['access'] if not a['ok']]
            acc = bad[-1] if bad else None
            off = None
            v = sn['vars'].get(sn['ptrs'][0]) if sn['ptrs'] else None
            at = acc['addr'] if acc else v['a'] if v and v['t'] == 'ptr' and s['op'] == 'free' else None
            if at is not None and v and v['t'] == 'ptr' and mk == 'cap' and v['cap']['tag']:
                off = at - v['cap']['base']
            return {'op': s['op'], 'line': s['line'], 'write': acc['write'] if acc else None, 'off': off, 'addr': at,
                    'objs': sn['objs']}
    return None


def asan_matches(want, got):
    """Whether the model's refused byte is the one the ASan report names: the same direction, and the same offset from
    the object the report describes (a heap block of that size, or the stack array of that name; ASan names the
    nearest object, not always the one the pointer came from)."""
    if got['write'] != want['write']:
        return False
    if want['region'] is None:
        return True
    if got['addr'] is None:
        return False
    kind, key = want['region']
    return any(o['where'] == kind and (o['hi'] - o['lo'] == key if kind == 'heap' else o['name'] == key)
               and got['addr'] - o['lo'] == want['off'] for o in got['objs'])


def asan_where(lines, src):
    """An ASan report's stop: the first frame in the program's own source, READ or WRITE, and the byte's offset from
    the start of its object (heap: 'located N bytes after/inside of/before'; stack: '<== Memory access at offset')."""
    text = '\n'.join(lines)
    m = re.search(re.escape(src) + r':(\d+)', text)
    kind = re.search(r'^(READ|WRITE) of size', text, re.M)
    off, region = None, None
    h = re.search(r'is located (\d+) bytes (after|inside of|before) (\d+)-byte region', text)
    if h:
        k, n = int(h[1]), int(h[3])
        off, region = (n + k if h[2] == 'after' else k if h[2] == 'inside of' else -k), ('heap', n)
    st = re.search(r"\[(\d+), \d+\) '([\w.]+)'[^\n]*<== Memory access at offset (\d+)", text)
    if st:
        off, region = int(st[3]) - int(st[1]), ('stack', st[2].split('.')[0])   # buf.i: buf, inlined
    return {'line': int(m[1]) if m else None, 'write': (kind[1] == 'WRITE') if kind else None, 'off': off,
            'region': region}


def cap_where(root, run, prog, p):
    """A Capstone fault's stop: the function the refused instruction is in (from the image's symbol table), whether it
    is a store, and the byte's offset from the capability's base (from QEMU's diagnostic line)."""
    f = p['faults'][0]
    a = int(f['objdump'], 16)
    syms = (root / run / 'disasm' / f'{prog}.symbols.txt').read_text()
    fn = None
    for m in re.finditer(r'^([0-9a-f]{16}) [Tt] ([^.\s]\S*)$', syms, re.M):   # not the local .L labels
        if int(m[1], 16) <= a:
            fn = m[2]
    insn = re.search(rf'^\s*{a:x}:\s+(\S+)', (root / run / 'disasm' / f'{prog}.fault.txt').read_text(), re.M)
    d = p['diag'][0] if p['diag'] else {}
    off = None
    if d.get('bounds'):
        addr = int(d['addr'], 16) if 'addr' in d else int(d['cursor'], 16) + int(d['imm'])
        off = addr - int(d['bounds'][0], 16)
    fn = 'strcpy' if fn in ('strcpy', 'stpcpy') else 'free' if fn in ('free', '__libc_free') else fn
    return {'fn': fn, 'write': insn[1].startswith('s') if insn else None, 'off': off}


def stops_where(prog, mk, pre, res, data, root):
    """Where a preset stops on one machine, against where its record stops."""
    got = model_stop(res, mk)
    if got is None:
        return []
    out = []
    if mk == 'asan':
        r = data['asan'][prog]
        want = asan_where((root / r['src']).read_text(errors='replace').splitlines(), f'programs/{prog}.c')
        line = pre['src'].get(got['line'])
        if line != want['line']:
            out.append(f'{prog} on asan: the model stops at line {got["line"]} (programs/{prog}.c:{line}), the record at '
                       f'{want["line"]}')
        if not asan_matches(want, got):
            out.append(f'{prog} on asan: the model refuses {brief(got)}, the record {want}')
    elif mk == 'cap':
        want = cap_where(root, data['run'], prog, data['qemu']['programs'][prog])
        fn = got['op'] if got['op'] in ('strcpy', 'free') else 'main'
        if (fn, got['write'], got['off']) != (want['fn'], want['write'], want['off']):
            out.append(f'{prog} on cap: the model stops in {fn} ({brief(got)}), the record in {want}')
    elif got['op'] != 'free':
        out.append(f'{prog} on x86: glibc aborts in free(), the model stops at {brief(got)}')
    return out


def brief(got):
    return {k: v for k, v in got.items() if k != 'objs'}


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
            if got == want and got[0] == 'stopped':
                problems += stops_where(prog, mk, pre, res, data, root)
            problems += check_values(prog, mk, pre['checks'], res, ready, surv)
    for name, code, shrink in VECTORS:
        if name in EXPECT or name in ERRORS:
            res = run(code, shrink)
            got = tuple(res['result'][k]['verdict'] for k in MACHINES) if 'result' in res else res['error']['key']
            if got != EXPECT.get(name, ERRORS.get(name)):
                problems.append(f'{name}: the page says {EXPECT.get(name, ERRORS.get(name))}, the model says {got}')
    vdir = root / data['run'] / 'x86-variants' / 'out'
    for v in VARIANTS:
        res = run(v['code'])
        if 'error' in res:
            problems.append(f'variant {v["name"]}: the model program does not run: {res["error"]}')
            continue
        for mk, how in v['machines'].items():
            f = vdir / v['file'].format(name=v['name'], build=BUILD[mk], compiler='clang' if mk == 'x86' else 'asan')
            if not f.exists():
                problems.append(f'variant {v["name"]}: no record {f.name}')
                continue
            t = f.read_text(errors='replace')
            st = re.search(r'EXIT_STATUS:(\d+)', t)
            if not st:
                problems.append(f'variant {v["name"]}: no EXIT_STATUS in {f.name}')
                continue
            compared += 1
            problems += check_variant(v, mk, how, res, t, st[1] != '0')
    return problems, compared


def check_variant(v, mk, how, res, t, rec_stop):
    """One variant on one machine against its record."""
    name, out = v['name'], []
    got = model_outcome(res, mk)
    if how == 'unknown':
        # the record stops where the model's own rules would not have, or the model knows it cannot say: it must say so
        if got[0] != 'unknown':
            out.append(f'variant {name} on {mk}: the model says {got}; it should say it does not know (the record: '
                       f'{"stops" if rec_stop else "runs to the end"})')
        return out
    if (got[0] == 'stopped') != rec_stop or got[0] == 'unknown':
        out.append(f'variant {name} on {mk}: the model says {got}, the record {"stops" if rec_stop else "runs to the end"}')
        return out
    if got[0] == 'stopped':
        if mk == 'asan':
            rep = re.search(r'ERROR: AddressSanitizer: (.+?) (?:on|in thread)\b', t)
            rep = rep[1] if rep else None
            if rep != got[1]:
                out.append(f'variant {name} on asan: the model reports {got[1]!r}, the record {rep!r}')
        elif got[1] != 'heap' and got[1] not in t:
            out.append(f'variant {name} on {mk}: the model says {got[1]!r}, not in the record')
        if v['off'] is not None and mk == 'asan':
            want = asan_where(t.splitlines(), f'src/machine/{name.split(".")[1]}.c')
            where = model_stop(res, mk)
            if want['line'] is not None and where['line'] + v['off'] != want['line']:
                out.append(f'variant {name} on asan: the model stops at line {where["line"]}, the record at C line '
                           f'{want["line"]} (model line + {v["off"]})')
            if not asan_matches(want, where):
                out.append(f'variant {name} on asan: the model refuses {brief(where)}, the record {want}')
    printed = [p['text'] for p in res['result'][mk]['prints']]
    lines = [l for l in t.splitlines() if re.match(r'^-?\d+$', l)]   # a machine.* twin prints numbers, one per line
    if name.startswith('machine.') and printed != lines[:len(printed)]:
        out.append(f'variant {name} on {mk}: the model prints {printed}, the record {lines[:len(printed)]}')
    if name == '04-reversed':
        out += check_values(name, mk, [('print', 0, 'ready', r'writing a\[(\d+)\]'),
                                       ('print', 1, 'survived', r'b is now "([^"]*)"')], res,
                            next((l for l in t.splitlines() if l.startswith('EDU_READY')), ''),
                            next((l for l in t.splitlines() if l.startswith('EDU_SURVIVED')), ''))
    return out


def check_values(prog, mk, checks, res, ready, surv):
    out = []
    r = res['result'][mk]
    for kind, which, line_name, pat in checks:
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
        want = m[1] if m else None
        if got != want:
            out.append(f'{prog} on {mk}: print #{which} gives {got!r}, the record says {want!r}')
    return out
