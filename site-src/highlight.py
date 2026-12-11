"""highlight.py: syntax highlighting for the code the pages quote, done at build time (no JavaScript, no library).

Each function takes raw text and returns one HTML string per line, with tokens wrapped in <span class="tok-*">:
    tok-k  keyword / type (C), mnemonic (assembly), instruction or type word (LLVM IR)
    tok-f  function name, symbol, label
    tok-s  string or character literal
    tok-n  number
    tok-c  comment
    tok-p  preprocessor line (C), relocation operator (assembly)
    tok-r  register (assembly), local value (LLVM IR)
    tok-a  instruction address in a disassembly
A span never crosses a line break, so the caller can wrap each line in its own element.
"""
import html
import re

C_KEYWORDS = set('''auto break case char const continue default do double else enum extern float for goto if inline int
long register restrict return short signed sizeof static struct switch typedef union unsigned void volatile while
size_t uintptr_t intptr_t uint8_t uint16_t uint32_t uint64_t int8_t int16_t int32_t int64_t bool NULL
__attribute__'''.split())
C_NOT_CALLS = {'if', 'for', 'while', 'switch', 'return', 'sizeof', '__attribute__'}
C_TOKEN = re.compile(r'''(?P<c>/\*.*?(?:\*/|\Z)|//[^\n]*)
                       |(?P<s>"(?:\\.|[^"\\\n])*"?|'(?:\\.|[^'\\\n])*'?)
                       |(?P<p>^[ \t]*\#[^\n]*)
                       |(?P<n>\b(?:0[xX][0-9a-fA-F]+|\d+)[uUlL]*\b)
                       |(?P<id>[A-Za-z_]\w*)
                       |(?P<o>[^\n])|(?P<nl>\n)''', re.S | re.M | re.X)

RV_REGS = set(['zero', 'ra', 'sp', 'gp', 'tp', 'fp'] + [f'a{i}' for i in range(8)] + [f's{i}' for i in range(12)]
              + [f't{i}' for i in range(7)] + [f'x{i}' for i in range(32)])
X86_REGS = set('''rax rbx rcx rdx rsi rdi rbp rsp r8 r9 r10 r11 r12 r13 r14 r15 eax ebx ecx edx esi edi ebp esp r8d r9d
r10d r11d r12d r13d r14d r15d ax bx cx dx si di al bl cl dl sil dil bpl spl r8b r9b r10b r11b r12b r13b r14b r15b rip
xmm0 xmm1 xmm2 xmm3 xmm4 xmm5 xmm6 xmm7'''.split())
ASM_TOKEN = re.compile(r'''(?P<a>^\s*[0-9a-f]+:)
                         |(?P<fn>^[0-9a-f]{8,}\s+<[^>]+>:)
                         |(?P<lab>^[.\w$]+:)
                         |(?P<c>\#.*$)
                         |(?P<sym><[^>\n]+>)
                         |(?P<p>%\w+(?=\())
                         |(?P<n>-?\b0x[0-9a-fA-F]+\b|-?\b\d+\b)
                         |(?P<id>[A-Za-z_.$][\w.$@]*)
                         |(?P<o>.)''', re.M | re.X)

LL_TOKEN = re.compile(r'''(?P<c>;.*$)
                        |(?P<s>"[^"\n]*")
                        |(?P<r>%[\w.]+)
                        |(?P<f>@[\w.]+)
                        |(?P<m>![\w.]+|\#\d+)
                        |(?P<n>-?\b\d+\b)
                        |(?P<id>[A-Za-z_][\w.]*)
                        |(?P<o>.)''', re.M | re.X)


def _span(cls, text):
    return f'<span class="tok-{cls}">{html.escape(text, quote=False)}</span>' if cls else html.escape(text, quote=False)


def _lines(tokens):
    """[(cls, text)] -> one HTML string per line; a token spanning lines is split, its class kept on each piece."""
    out, cur = [], []
    for cls, text in tokens:
        parts = text.split('\n')
        for i, part in enumerate(parts):
            if i:
                out.append(''.join(cur))
                cur = []
            if part:
                cur.append(_span(cls, part))
    out.append(''.join(cur))
    return out


def c(text):
    toks = []
    ms = list(C_TOKEN.finditer(text))
    for k, m in enumerate(ms):
        kind = m.lastgroup
        if kind == 'id':
            w = m['id']
            nxt = next((x for x in ms[k + 1:] if x.lastgroup != 'o' or x[0].strip()), None)
            if w in C_KEYWORDS:
                toks.append(('k', w))
            elif nxt is not None and nxt[0] == '(' and w not in C_NOT_CALLS:
                toks.append(('f', w))
            else:
                toks.append(('', w))
        elif kind in ('o', 'nl'):
            toks.append(('', m[0]))
        else:
            toks.append((kind, m[0]))
    return _lines(toks)


def asm(text):
    out = []
    for line in text.split('\n'):
        toks, seen_op = [], False
        for m in ASM_TOKEN.finditer(line):
            kind, t = m.lastgroup, m[0]
            if kind == 'a':
                toks.append(('a', t))
            elif kind in ('fn', 'lab', 'sym'):
                toks.append(('f', t))
            elif kind == 'id':
                if not seen_op:
                    toks.append(('k', t)); seen_op = True
                elif t in RV_REGS or t in X86_REGS:
                    toks.append(('r', t))
                else:
                    toks.append(('', t))
            elif kind == 'o':
                toks.append(('', t))
            else:
                toks.append((kind, t))
        out.append(''.join(_span(k, t) for k, t in toks))
    return out


def llvm(text):
    out = []
    for line in text.split('\n'):
        toks = []
        for m in LL_TOKEN.finditer(line):
            kind, t = m.lastgroup, m[0]
            toks.append({'id': 'k', 'o': '', 'm': 'c'}.get(kind, kind) if kind in ('id', 'o', 'm') else kind)
            toks[-1] = (toks[-1], t)
        out.append(''.join(_span(k, t) for k, t in toks))
    return out


def plain(text):
    return [html.escape(l, quote=False) for l in text.split('\n')]


def for_path(path):
    """The highlighter for a quoted file, by its name."""
    p = str(path)
    if p.endswith('.c') or p.endswith('.h'):
        return c
    if p.endswith('.ll'):
        return llvm
    if p.endswith('.s') or '/disasm/' in p:
        return asm
    return plain
