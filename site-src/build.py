#!/usr/bin/env python3
"""build.py: render the tutorial site into docs/ (served by GitHub Pages from main:/docs).

    python3 site-src/build.py [--lang en] [--run runs/2026-12-10] [--dev]

Pages are site-src/pages/<lang>/*.html. A page pulls recorded content in with directives written as HTML comments,
so they can never be mistaken for C or JavaScript:

    <!--@src NAME [hl=N,M]-->       a program's source, numbered
    <!--@log MACHINE NAME-->        a program's recorded output: x86 | asan | qemu | board
    <!--@widget KIND [ARG]-->       an interactive widget, with its static fallback rendered here
    <!--@svg NAME-->                an inline diagram from site-src/svg/NAME.svg
    <!--@file PATH-->               a recorded file, verbatim
    <!--@val PATH-->                one value from the data, e.g. qemu.programs.01-heap-overflow.faults.0.cause
    <!--@quiz ID--> ... <!--@end--> a predict-then-reveal question (see quiz())

Every directive must resolve; any unknown directive, missing record or leftover directive is an error (exit 1).
Without --dev the Capstone run must have both its QEMU and its board record. docs/v1/ is never touched.
"""
import argparse
import html
import urllib.parse
import json
import re
import shutil
import sys
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
import data as D          # noqa: E402
import scenarios          # noqa: E402

ROOT = HERE.parent
OUT = ROOT / 'docs'
REPO = 'https://github.com/apaznikov/memory-safety-in-hardware'
ACK = ('This material was developed with the help of AI tools (Claude); we thank the School of Computing, NUS for '
       'enabling access to them.')
PAGES = [  # file, nav label, chapter, title, description
    ('index.html', 'Start', '', 'Memory safety in hardware',
     'An interactive tutorial: C memory errors run on Capstone, a RISC-V processor that checks every pointer in hardware.'),
    ('bugs.html', 'The bugs', '1', 'The bugs',
     'Nine short C programs with classic memory errors, and what they do on an ordinary machine.'),
    ('under-the-hood.html', 'Under the hood', '2', 'Under the hood',
     'What a capability is, where its bounds come from, and how freeing an object revokes it.'),
    ('hardware.html', 'Hardware', '3', 'Hardware',
     'Step through each bug on Capstone, in QEMU and on an FPGA board, and decode the exception it raises.'),
    ('limits.html', 'The edges', '4', 'The edges',
     'What capabilities do not catch, what they refuse that ordinary code relies on, and what they cost.'),
    ('asan.html', 'Software checks', '5', 'Software checks: AddressSanitizer',
     'The same programs under AddressSanitizer: what it catches, what it misses, and what it costs.'),
    ('exercises.html', 'Exercises', '6', 'Exercises',
     'Decode a fault, fix the bugs, break the detector, and grade a run in your browser.'),
    ('instructors.html', 'Instructors', '', 'For instructors',
     'Learning objectives, lesson plans, an answer key and a printable handout.'),
    ('glossary.html', 'Glossary', '', 'Glossary', 'Every term the tutorial uses, in one place.'),
]
JS_ORDER = ['core', 'theme', 'memstrip', 'replay', 'hero', 'lab', 'timeline', 'decoder', 'splice', 'asmx', 'grader',
            'quiz', 'charts']


class BuildError(Exception):
    pass


DEV = False   # --dev: a preview may lack records; each gap is drawn as a visible DEV box instead of failing


def esc(s):
    return html.escape(str(s), quote=True)


# ---------- C and log rendering ----------
C_KEYWORDS = r'\b(int|char|long|size_t|uintptr_t|void|const|volatile|static|struct|return|if|for|sizeof|unsigned|__attribute__)\b'


def c_line(line):
    out, i = [], 0
    for m in re.finditer(r'(/\*.*?\*/|//.*$)|("(?:\\.|[^"\\])*"|\'(?:\\.|[^\'\\])*\')', line):
        out.append(re.sub(C_KEYWORDS, r'<span class="tok-k">\1</span>', esc(line[i:m.start()])))
        out.append(f'<span class="tok-c">{esc(m[1])}</span>' if m[1] else f'<span class="tok-s">{esc(m[2])}</span>')
        i = m.end()
    out.append(re.sub(C_KEYWORDS, r'<span class="tok-k">\1</span>', esc(line[i:])))
    return ''.join(out)


def src_block(name, data, hl=(), strip=()):
    """A program's source, numbered. hl: line numbers to highlight. strip: lines whose trailing comment is hidden
    behind a marker (so a comment does not give a question's answer away); the full file is one click away."""
    if name not in data['sources']:
        raise BuildError(f'no source programs/{name}.c')
    lines = data['sources'][name].rstrip('\n').split('\n')
    for n in strip:
        if not re.search(r'/\*.*\*/\s*$', lines[n - 1]):
            raise BuildError(f'{name}: line {n} has no trailing comment to hide')
        lines[n - 1] = re.sub(r'\s*/\*.*\*/\s*$', '   /* … */', lines[n - 1])
    out, in_comment = [], False
    for i, l in enumerate(lines):
        if in_comment:
            end = l.find('*/')
            head, rest = (l, '') if end < 0 else (l[:end + 2], l[end + 2:])
            html_ = f'<span class="tok-c">{esc(head)}</span>' + c_line(rest)
            in_comment = end < 0
        else:
            html_ = c_line(l)
            opened = re.search(r'/\*(?!.*\*/)', re.sub(r'"(?:\\.|[^"\\])*"', '""', l))
            if opened:
                k = l.rfind('/*')
                html_ = c_line(l[:k]) + f'<span class="tok-c">{esc(l[k:])}</span>'
                in_comment = True
        out.append(f'<span class="ln{" hl" if i + 1 in hl else ""}" data-ln="{i + 1}">{html_ or " "}</span>')
    body = ''.join(out)
    return (f'<div class="code-title"><span>programs/{esc(name)}.c</span>'
            f'<a href="{REPO}/blob/main/programs/{esc(name)}.c">source</a></div>'
            f'<pre class="src" data-src="{esc(name)}"><code>{body}</code></pre>')


def log_line(l):
    e = esc(l)
    if 'fault cause=' in l:
        return f'<span class="k-fault">{e}</span>'
    if l.startswith('[CAPSTONE]'):
        return f'<span class="k-diag">{e}</span>'
    if l.startswith('EDU_OK') or l.startswith('exit status 0'):
        return f'<span class="k-ok">{e}</span>'
    if l.startswith('EDU_'):
        return f'<span class="k-edu">{e}</span>'
    if 'AddressSanitizer' in l or l.startswith('free()'):
        return f'<span class="k-fault">{e}</span>'
    return e


MACHINE_LABEL = {'x86': 'x86-64, no sanitizer', 'asan': 'x86-64, AddressSanitizer', 'qemu': 'Capstone, QEMU',
                 'board': 'Capstone, FPGA board'}


def log_block(machine, name, data):
    o = scenarios.outcome_lines(data, name).get(machine)
    if not o:
        if DEV:
            return f'<p class="noscript-note">DEV preview: no {machine} record for {esc(name)}.</p>'
        raise BuildError(f'no {machine} record for {name}')
    return (f'<div class="code-title"><span>{MACHINE_LABEL[machine]}</span>'
            f'<a href="{REPO}/blob/main/{esc(o["src"])}">record</a></div>'
            f'<pre class="log">{chr(10).join(log_line(l) for l in o["lines"])}</pre>')


# ---------- quizzes ----------
def quiz(qid, text):
    """Q: question / - option / * correct option / A: explanation (HTML allowed)."""
    q, opts, ans = None, [], []
    for raw in text.strip().splitlines():
        l = raw.strip()
        if l.startswith('Q:'):
            q = l[2:].strip()
        elif l.startswith('- ') or l.startswith('* '):
            opts.append((l[2:].strip(), l.startswith('*')))
        elif l.startswith('A:'):
            ans.append(l[2:].strip())
        elif ans and l:
            ans.append(l)
        elif l:
            raise BuildError(f'quiz {qid}: cannot read line {l!r}')
    if not q or len(opts) < 2 or sum(c for _, c in opts) != 1 or not ans:
        raise BuildError(f'quiz {qid}: needs Q:, two or more options with exactly one *, and A:')
    items = ''.join(f'<button type="button" class="opt" data-right="{int(c)}" aria-pressed="false">'
                    f'<span class="key">{chr(65 + i)}</span><span>{o}</span></button>' for i, (o, c) in enumerate(opts))
    right = next(chr(65 + i) for i, (_, c) in enumerate(opts) if c)
    return (f'<div class="box check quiz" data-quiz="{esc(qid)}"><span class="label">Predict</span>'
            f'<div class="q">{q}</div><div class="opts" role="group" aria-label="Your prediction">{items}</div>'
            f'<details class="fallback"><summary>Answer</summary><p><b>{right}.</b> {" ".join(ans)}</p></details>'
            f'<div class="reveal" hidden aria-live="polite"><p><b class="verdict-word"></b> {" ".join(ans)}</p></div></div>')


# ---------- the detection matrix (also a static fallback) ----------
# One vocabulary for every machine: 'caught' (stopped or reported) or 'missed' (not stopped). A program whose code is
# legal C (08) is not a memory error: what each machine does with it is shown, but it is not counted as caught or missed.
def classify_x86(m, r, legal):
    if m == 'asan' and r['asan']:
        return {'cls': 'caught', 'text': 'reported: ' + r['asan'], 'kind': 'caught'}
    if r['libc']:
        return {'cls': 'caught', 'text': 'aborted by libc', 'kind': 'caught'}
    if legal:
        return {'cls': 'plain', 'text': 'runs, as C allows', 'kind': 'legal'}
    if r['survived']:
        return {'cls': 'missed', 'text': 'not stopped: ' + r['survived'].split(' ', 1)[-1] if ' ' in r['survived'] else 'not stopped', 'kind': 'missed'}
    return {'cls': 'plain', 'text': f'exit {r["status"]}', 'kind': 'other'}


def classify_cap(r, legal):
    if r['faults']:
        c = r['faults'][0]['cause']
        if legal:
            return {'cls': 'legal', 'text': f'refused: cause {c}', 'kind': 'legal'}
        return {'cls': 'caught', 'text': f'stopped: cause {c}', 'kind': 'caught'}
    if r['survived']:
        return {'cls': 'missed', 'text': 'not stopped: ' + r['survived'].split(' ', 1)[-1] if ' ' in r['survived'] else 'not stopped', 'kind': 'missed'}
    return {'cls': 'plain', 'text': f'exit {r["rc"]}', 'kind': 'other'}


def matrix(data):
    rows = []
    for row in data['catalog']:
        p, legal = row['program'], row['kind'] == 'legal-c'
        cells = [None if data[m].get(p) is None else classify_x86(m, data[m][p], legal) for m in ('x86', 'asan')]
        for m in ('qemu', 'board'):
            run = data.get(m)
            r = run['programs'].get(p) if run else None
            cells.append(None if r is None else classify_cap(r, legal))
        rows.append({'prog': p, 'title': row['title'], 'kind': row['kind'], 'cells': cells})
    return rows


def tag_html(c):
    if c is None:
        return '<span class="tag plain">pending</span>'
    return f'<span class="tag {esc(c["cls"])}">{esc(c["text"])}</span>'


def fb_matrix(data, arg):
    head = '<tr><th>Program</th><th>x86-64</th><th>ASan</th><th>Capstone QEMU</th><th>Capstone FPGA</th></tr>'
    body = ''.join(f'<tr><td class="prog">{esc(r["prog"])}</td>' + ''.join(f'<td>{tag_html(c)}</td>' for c in r['cells'])
                   + '</tr>' for r in matrix(data))
    return f'<div class="table-scroll"><table class="matrix">{head}{body}</table></div>'


def fb_cost(d):
    rows = ''.join(f'<tr><td>{esc(loop)}</td><td>{v["plain"]["median"]:.3f}</td><td>{v["asan"]["median"]:.3f}</td>'
                   f'<td>{v["asan"]["median"] / v["plain"]["median"]:.2f}×</td></tr>' for loop, v in d['cost'].items())
    return ('<div class="table-scroll"><table><tr><th>Loop</th><th>plain, ns per element</th><th>ASan, ns per element</th>'
            f'<th>ratio</th></tr>{rows}</table></div>')


def fb_hero(d):
    p = d['qemu']['programs']
    rows = [('p[15] = \'A\'', 'allowed', '01-heap-overflow')]
    for prog, code in (('01-heap-overflow', "p[16] = 'A'"), ('02-use-after-free', "free(p); p[0] = 'A'"),
                       ('08-forged-pointer', "p = (char *)addr; p[0] = 'A'")):
        if prog in p and p[prog]['faults']:
            rows.append((code, f'refused, cause {p[prog]["faults"][0]["cause"]}', prog))
    body = ''.join(f'<tr><td><code>{esc(c)}</code></td><td>{esc(r)}</td><td>{esc(g)}</td></tr>' for c, r, g in rows)
    return ('<div class="table-scroll"><table><tr><th>Access through p</th><th>On Capstone</th><th>Outcome recorded by (a similar access)</th></tr>'
            f'{body}</table></div>')


def splice_excerpt(raw):
    """The no-JS view of the board console: the first program whose kernel fault line lands inside its own output line,
    from its EDU_BEGIN to its EDU_FAULT record, whole lines only."""
    lines = raw.split('\n')
    for i, l in enumerate(lines):
        if l.startswith('EDU_READY:') and re.search(r'\[\s*\d+\.\d+\] \S+: fault ', l):
            name = l[len('EDU_READY:'):].split('[')[0]
            b = max(j for j in range(i) if lines[j].startswith('EDU_BEGIN:'))
            e = next(j for j in range(i, len(lines)) if lines[j].startswith('EDU_FAULT:'))
            return '\n'.join(lines[b:e + 1])
    raise BuildError('board record: no spliced fault line to show in the splice fallback')


def fb_text(msg):
    return f'<p class="noscript-note">{msg}</p>'


STATIC_FALLBACK = {
    'matrix': fb_matrix,
    'decoder': lambda d, a: fb_text('The fault-line decoder needs JavaScript. The recorded fault lines are on this page.'),
    'splice': lambda d, a: (f'<pre class="log">{esc(splice_excerpt(d["board_raw"]))}</pre>' if d['board_raw']
                            else fb_text('The FPGA run of this version is pending.')),
    'grader': lambda d, a: fb_text('The in-browser grader needs JavaScript. <code>python3 grader/grade.py</code> does the same.'),
    'lab': lambda d, a: fb_text('The bounds lab needs JavaScript.'),
    'timeline': lambda d, a: fb_text('The lifetime timeline needs JavaScript.'),
    'asmx': lambda d, a: fb_text('The assembly explorer needs JavaScript; the listings are in the repository under runs/.'),
    'hero': lambda d, a: fb_hero(d),
    'predict': lambda d, a: fb_text('The prediction grid needs JavaScript. The recorded results are in Chapter 5.'),
    'cost': lambda d, a: fb_cost(d),
    'strips': lambda d, a: fb_text('The instruction strips need JavaScript.'),
}


def widget(kind, arg, data, sc, opt=None):
    if kind == 'replay':
        if arg not in sc:
            if DEV:
                return f'<div class="box limit"><span class="label">DEV preview</span><p>No record yet for {esc(arg)}.</p></div>'
            raise BuildError(f'no replay scenario for {arg}')
        o = sc[arg]['outcomes']
        fb = log_block('qemu' if 'qemu' in o else next(iter(o)), arg, data)
    elif kind in STATIC_FALLBACK:
        fb = STATIC_FALLBACK[kind](data, arg)
    else:
        raise BuildError(f'unknown widget {kind}')
    wide = ' wide' if kind in ('replay', 'lab', 'timeline', 'matrix', 'predict', 'decoder', 'splice', 'asmx', 'grader', 'strips', 'hero') else ''
    anchor = f' id="replay-{esc(arg)}"' if kind == 'replay' else ''
    start = ' data-start="last"' if opt == 'last' else ''
    return (f'<div class="w{wide}"{anchor}{start} data-widget="{esc(kind)}" data-arg="{esc(arg or "")}">'
            f'<div class="fallback">{fb}</div></div>')


# ---------- verbatim excerpts of recorded files ----------
def excerpt(args):
    """<!--@excerpt PATH A-B [A-B ...] [hl=N,M]-->: lines A..B of a record, verbatim, numbered as in the file."""
    path, spans, hl = args[0], [], set()
    for a in args[1:]:
        if a.startswith('hl='):
            hl = {int(x) for x in a[3:].split(',')}
        else:
            lo, hi = (int(x) for x in a.split('-'))
            spans.append((lo, hi))
    p = ROOT / path
    if not p.exists() or not spans:
        raise BuildError(f'@excerpt {path}: no file or no line range')
    lines = p.read_text(encoding='utf-8').split('\n')
    out = []
    for k, (lo, hi) in enumerate(spans):
        if hi > len(lines) or lo < 1 or lo > hi:
            raise BuildError(f'@excerpt {path}: lines {lo}-{hi} outside the file ({len(lines)} lines)')
        if k:
            out.append('<span class="ln gap" aria-hidden="true">…</span>')
        for i in range(lo, hi + 1):
            cls = ' hl' if i in hl else ''
            out.append(f'<span class="ln num{cls}" data-n="{i}">{esc(D.display(lines[i - 1]).expandtabs(8)) or " "}</span>')
    return (f'<div class="code-title"><span>{esc(path)}</span><a href="{REPO}/blob/main/{esc(path)}#L{spans[0][0]}">record</a></div>'
            f'<pre class="src excerpt"><code>{"".join(out)}</code></pre>')


# ---------- page assembly ----------
def val(data, path):
    cur = data
    for part in path.split('.'):
        if isinstance(cur, list):
            cur = cur[int(part)]
        elif isinstance(cur, dict) and part in cur:
            cur = cur[part]
        else:
            if DEV:
                return f'[DEV: no {esc(path)}]'
            raise BuildError(f'@val {path}: no {part!r}')
    if isinstance(cur, (dict, list)):
        raise BuildError(f'@val {path} is not a single value')
    return esc(cur)


def render_body(text, data, sc):
    has_board = bool(data['board'])
    text = re.sub(r'<!--@ifboard-->(.*?)(?:<!--@else-->(.*?))?<!--@endif-->',
                  lambda m: m[1] if has_board else (m[2] or ''), text, flags=re.S)
    text = re.sub(r'<!--@quiz ([\w-]+)(?:-->)?\s*\n(.*?)<!--@end-->', lambda m: quiz(m[1], m[2]), text, flags=re.S)

    def one(m):
        kind, args = m[1], m[2].split()
        if kind == 'src':
            hl, strip = [], []
            lines = data['sources'].get(args[0], '').split('\n')
            for a in args[1:]:
                key, _, val_ = a.partition('=')
                for needle in val_.split('|'):
                    needle = needle.replace('~', ' ')
                    hits = [i + 1 for i, l in enumerate(lines) if needle in l]
                    if len(hits) != 1:
                        raise BuildError(f'@src {args[0]} {key}={needle!r} matches {len(hits)} lines')
                    (hl if key == 'mark' else strip).append(hits[0])
                if key not in ('mark', 'hide-comment'):
                    raise BuildError(f'@src: unknown option {key}')
            return src_block(args[0], data, hl, strip)
        if kind == 'log':
            return log_block(args[0], args[1], data)
        if kind == 'widget':
            return widget(args[0], args[1] if len(args) > 1 else None, data, sc, args[2] if len(args) > 2 else None)
        if kind == 'svg':
            p = HERE / 'svg' / f'{args[0]}.svg'
            if not p.exists():
                raise BuildError(f'no svg {p.name}')
            return p.read_text(encoding='utf-8')
        if kind == 'file':
            p = ROOT / args[0]
            if not p.exists():
                raise BuildError(f'no file {args[0]}')
            return f'<pre class="log">{esc(D.display(p.read_text(encoding="utf-8")))}</pre>'
        if kind == 'val':
            return val(data, args[0])
        if kind == 'excerpt':
            return excerpt(args)
        if kind == 'set':
            col = {'x86': 0, 'asan': 1, 'qemu': 2, 'board': 3}[args[0]]
            if args[1] not in ('caught', 'missed', 'legal'):
                raise BuildError(f'@set: unknown kind {args[1]}')
            hits = [r['prog'][:2] for r in matrix(data) if r['cells'][col] and r['cells'][col]['kind'] == args[1]]
            return esc(', '.join(hits) if hits else 'none')
        raise BuildError(f'unknown directive @{kind}')

    text = re.sub(r'<!--@(\w+) ?(.*?)-->', one, text)
    if '<!--@' in text:
        raise BuildError('unresolved directive: ' + text[text.index('<!--@'):][:80])
    return text


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', re.sub(r'<[^>]+>', '', text).lower()).strip('-')[:40]


def add_toc(body, fname):
    """Give every h2/h3 an id, and add an 'On this page' list (sticky in the left margin on wide screens)."""
    seen, items = set(), []

    def fix(m):
        level, attrs, inner = m[1], m[2] or '', m[3]
        idm = re.search(r'id="([^"]+)"', attrs)
        hid = idm[1] if idm else slug(inner)
        while hid in seen:
            hid += '-x'
        seen.add(hid)
        if not idm:
            attrs = f' id="{hid}"' + attrs
        label = re.sub(r'<span class="tag[^"]*">.*?</span>', '', inner)
        label = re.sub(r'<span class="pnum">(.*?)</span>', r'\1 · ', label)
        items.append((level, hid, re.sub(r'<[^>]+>', '', label).strip()))
        return f'<h{level}{attrs}>{inner}</h{level}>'

    body = re.sub(r'<h([23])((?:\s[^>]*)?)>(.*?)</h\1>', fix, body, flags=re.S)
    if fname in ('index.html', 'glossary.html') or len(items) < 4:
        return body
    lis = ''.join(f'<li class="l{lv}"><a href="#{h}">{esc(t)}</a></li>' for lv, h, t in items)
    toc = (f'<nav class="toc" aria-label="On this page"><details open><summary>On this page</summary><ol>{lis}</ol>'
           f'</details></nav>')
    return toc + body


ICONS = {
    'sun': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4"/></svg>',
    'menu': '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" aria-hidden="true"><path d="M4 7h16M4 12h16M4 17h16"/></svg>',
}
LOGO = ('<svg viewBox="0 0 32 32" aria-hidden="true"><rect x="1" y="1" width="30" height="30" rx="8" fill="none" '
        'stroke="var(--cap)" stroke-width="1.5" opacity=".55"/><path d="M10 8H7v16h3" fill="none" stroke="var(--cap)" '
        'stroke-width="2.6" stroke-linecap="round"/><path d="M22 8h3v16h-3" fill="none" stroke="var(--cap)" '
        'stroke-width="2.6" stroke-linecap="round" stroke-dasharray="2.5 3"/><rect x="12.5" y="13" width="7" height="6" '
        'rx="1.5" fill="var(--access)"/></svg>')
FAVICON = 'data:image/svg+xml,' + urllib.parse.quote(re.sub(r'\s+', ' ', '''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 32 32">
<rect width="32" height="32" rx="8" fill="#08121f"/><path d="M10 8H7v16h3" fill="none" stroke="#5ee0ff" stroke-width="2.6"
stroke-linecap="round"/><path d="M22 8h3v16h-3" fill="none" stroke="#5ee0ff" stroke-width="2.6" stroke-linecap="round"
stroke-dasharray="2.5 3"/><rect x="12.5" y="13" width="7" height="6" rx="1.5" fill="#ffb547"/></svg>'''))


def page_html(i, page, body, lang, strings):
    fname, nav, chap, title, desc = page
    links = []
    for p in PAGES:
        if not p[2] and p[0] == 'index.html':
            continue
        aux = '' if p[2] else ' class="aux"'
        cur = ' aria-current="page"' if p[0] == fname else ''
        num = f'<span class="n">{p[2]}</span>' if p[2] else ''
        links.append(f'<a href="{p[0]}"{aux} data-page="{p[0]}"{cur}>{num}{esc(p[1])}'
                     f'<span class="done" aria-hidden="true"></span></a>')
    prev_, next_ = (PAGES[i - 1] if i > 0 else None), (PAGES[i + 1] if i + 1 < len(PAGES) else None)
    pager = ('<nav class="pager" aria-label="Previous and next">'
             + (f'<a class="prev" href="{prev_[0]}"><small>Previous</small>{esc(prev_[3])}</a>' if prev_ else '<span></span>')
             + (f'<a class="next" href="{next_[0]}"><small>Next</small>{esc(next_[3])}</a>' if next_ else '') + '</nav>')
    full_title = title if fname == 'index.html' else f'{title} · Memory safety in hardware'
    s = {k: esc(v) for k, v in strings.items() if isinstance(v, str)}
    return f'''<!doctype html>
<html lang="{lang}">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{esc(full_title)}</title>
<meta name="description" content="{esc(desc)}">
<meta property="og:title" content="{esc(full_title)}">
<meta property="og:description" content="{esc(desc)}">
<link rel="icon" href="{FAVICON}">
<script>document.documentElement.classList.add('js');try{{var t=localStorage.getItem('edu-theme');if(t)document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
<link rel="preload" href="fonts/plex-sans-400.woff2" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="site.css">
</head>
<body data-page="{fname}">
<a class="skip" href="#main">{s["skip"]}</a>
<header class="top"><div class="bar">
<a class="brand" href="index.html">{LOGO}<span>Memory safety in hardware</span></a>
<button class="icon-btn menu-btn" type="button" aria-expanded="false" aria-controls="chapters" aria-label="{s["menu"]}">{ICONS["menu"]}</button>
<nav class="chapters" id="chapters" aria-label="{s["chapters"]}">{''.join(links)}</nav>
<div class="tools">
<div class="lang-slot" hidden></div>
<button class="icon-btn theme-btn" type="button" aria-label="{s["theme"]}" title="{s["theme"]}">{ICONS["sun"]}</button>
</div></div><div class="progress-line" aria-hidden="true"></div></header>
<main id="main"><div class="page">
{body}
{pager}
</div></main>
<footer><div class="wrap">
<p>{ACK}</p>
<p>Every program, record and tool behind these pages is in
<a href="{REPO}">github.com/apaznikov/memory-safety-in-hardware</a>. Outputs are copied from recorded runs, never typed.
On these pages the kernel's log prefix is shown as <code>capstone:</code>, the boot script's
<code>EDU_FAULT:&lt;program&gt;:</code> prefix is removed from fault lines, and ASan reports are shortened, with
process ids and local paths replaced. <a href="v1/index.html">The first version of this tutorial</a> is kept as it was.
Text and diagrams: <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>; code: MIT
(<a href="{REPO}/blob/main/LICENSE">licence</a>).</p>
</div></footer>
<div class="tip" hidden role="tooltip"></div>
<script src="data.js"></script>
<script src="app.js"></script>
</body>
</html>
'''


def build(lang, run, dev, pending=False):
    global DEV
    DEV = dev
    data = D.load(run)
    if not data['board'] and not (dev or pending):
        raise BuildError(f'{run}: no board record (use --pending to publish with the FPGA run marked pending)')
    sc = scenarios.build(data)
    strings = json.loads((HERE / 'i18n' / f'{lang}.json').read_text(encoding='utf-8'))
    out = OUT if lang == 'en' else OUT / lang
    out.mkdir(parents=True, exist_ok=True)
    (out / 'fonts').mkdir(exist_ok=True)
    for f in (HERE / 'fonts').iterdir():
        shutil.copy2(f, out / 'fonts' / f.name)
    shutil.copy2(HERE / 'css' / 'site.css', out / 'site.css')
    js = []
    for n in JS_ORDER:
        p = HERE / 'js' / f'{n}.js'
        if not p.exists():
            raise BuildError(f'missing js/{n}.js')
        js.append(f'/* ---- {n}.js ---- */\n' + p.read_text(encoding='utf-8'))
    (out / 'app.js').write_text('\n'.join(js), encoding='utf-8')
    public = {k: data[k] for k in ('run', 'link_address', 'sources', 'catalog', 'qemu', 'qemu_raw', 'board', 'board_raw', 'x86', 'asan',
                                   'cost', 'cost_env', 'x86_env', 'sites', 'expected', 'asm', 'board_summary', 'fault_insns', 'fixed_summary')}
    public['scenarios'] = sc
    public['matrix'] = matrix(data)
    public['i18n'] = strings
    (out / 'data.js').write_text('window.EDU=' + json.dumps(public, separators=(',', ':')) + ';\n', encoding='utf-8')
    (out / '.nojekyll').write_text('')
    for i, page in enumerate(PAGES):
        src = HERE / 'pages' / lang / page[0]
        if not src.exists():
            raise BuildError(f'missing pages/{lang}/{page[0]}')
        body = add_toc(render_body(src.read_text(encoding='utf-8'), data, sc), page[0])
        (out / page[0]).write_text(page_html(i, page, body, lang, strings), encoding='utf-8')
    audit_output(out)
    print(f'built {len(PAGES)} pages from {run} into {out.relative_to(ROOT)}'
          + ('' if data['board'] else (' (FPGA run pending)' if pending else ' (DEV PREVIEW: no board record)')))


def audit_output(out):
    """Refuse to publish text that must never appear on the site."""
    banned = [('sub' + 'let', 'the kernel prefix'), ('/mnt/', 'a local path'), ('/home/', 'a local path'),
              ('alex' + 'ey', 'a username'), ('<!--@', 'an unresolved directive')]
    for f in sorted(out.glob('*')):
        if f.suffix not in ('.html', '.js', '.css'):
            continue
        t = f.read_text(encoding='utf-8')
        for word, what in banned:
            if word in t:
                raise BuildError(f'{f.name} contains {what} ({word!r})')


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('--lang', default='en')
    ap.add_argument('--run', default='runs/2026-12-10')
    ap.add_argument('--dev', action='store_true')
    ap.add_argument('--pending', action='store_true', help='publish before the board record exists: FPGA marked pending')
    a = ap.parse_args()
    try:
        build(a.lang, a.run, a.dev, a.pending)
    except (BuildError, D.RecordError, scenarios.ScenarioError, OSError, KeyError) as e:
        print(f'build failed: {type(e).__name__}: {e}', file=sys.stderr)
        return 1
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
