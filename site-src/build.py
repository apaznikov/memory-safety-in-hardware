#!/usr/bin/env python3
"""build.py: render the tutorial site into docs/ (served by GitHub Pages from main:/docs).

    python3 site-src/build.py [--lang en,ru] [--run runs/2026-12-10] [--dev]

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

Languages. English is the original and is built into docs/; another language goes to docs/<lang>/ and needs
pages/<lang>/ (the same headings and directives as the English pages: a heading takes the English page's id by
position, so every #anchor works in both), i18n/<lang>.json with every key of en.json plus "_build" (the page chrome
written inline here as bt('key', 'English')), "_svg" (diagram labels by their English text, and each diagram's
title:/caption:) and "_catalog" (program titles). A missing string is a build error, not an English fallback.
"""
import argparse
import hashlib
import html
import os
import subprocess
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
import highlight as H     # noqa: E402
import machine_model as MM   # noqa: E402
import scenes as SC       # noqa: E402

ROOT = HERE.parent
OUT = ROOT / 'docs'
REPO = 'https://github.com/apaznikov/memory-safety-in-hardware'
AUTHOR_NAME = 'Alexey Paznikov'   # shown on the start page with the author's portrait
ACK = ('This material was developed with the help of AI tools (Claude). The authors thank NUS School of Computing for the '
       'generous AI Tools grant which facilitated exploration and creation of the content.')
PAGES = [  # file, nav label, chapter, title, description
    ('index.html', 'Start', '', 'Memory Safety with Hardware Capabilities',
     'An interactive tutorial: C memory errors run on Capstone, a RISC-V processor that checks every data pointer in hardware.'),
    ('intro.html', 'Motivation', '0', 'Motivation: memory safety and hardware capabilities',
     'What a memory-safety error is, how often such errors are behind real attacks, the defences in use today, what a '
     'hardware capability is, how to read the assembly, what ran, and the ten programs by kind of error.'),
    ('spatial.html', 'Spatial safety I', '1', 'Spatial safety I: buffer overflows',
     'Three buffer overflows, on the heap and on the stack: what each does on x86-64, your prediction, what Capstone '
     'recorded, how to read its fault line, and how malloc and the compiler set the bounds.'),
    ('non-linear.html', 'Spatial safety II', '2', 'Spatial safety II: non-adjacent and intra-object overflows',
     'An index that jumps to another heap object, a write into the next local array, and an overflow inside one struct.'),
    ('temporal.html', 'Temporal safety', '3', 'Temporal safety: use after free, double free, use after return',
     'Using memory after its lifetime has ended: use after free and what free does to every copy of a pointer, then '
     'double free and use after return.'),
    ('integrity.html', 'Pointer integrity', '4', 'Pointer integrity: pointers made from integers',
     'A legal program that rebuilds a pointer from an integer, what the tag does and does not tell apart, and the code '
     'pointers that stay plain integers in these programs.'),
    ('compared.html', 'Comparison', '5', 'Comparison with ASan and CHERI',
     'The same ten programs under AddressSanitizer, the four machines side by side with your predictions, what stopping a '
     'program does and does not give you, the cost, and how Capstone differs from CHERI.'),
    ('labs.html', 'Labs', '·', 'Labs',
     'Three labs: a model of three machines, the recorded images in an in-browser emulator, and the real '
     'toolchain on QEMU or an FPGA board.'),
    ('instructors.html', 'Instructors', '', 'For instructors',
     'Learning objectives, lesson plans, an answer key and a printable handout.'),
    ('glossary.html', 'Glossary', '', 'Glossary', 'The tutorial\'s terms, in one place.'),
]
CHAPTER_PAGE = {p[2]: p[0] for p in PAGES if p[2].isdigit()}   # '0'..'5' -> page

# Each program's whole story is on one chapter page: its x86-64 run, the reader's prediction, its Capstone record.
PROG_PAGE = {'01': 'spatial.html', '02': 'spatial.html', '03': 'spatial.html', '04': 'non-linear.html',
             '10': 'non-linear.html', '08': 'non-linear.html', '05': 'temporal.html', '06': 'temporal.html',
             '07': 'temporal.html', '09': 'integrity.html'}
PROG_KIND = {'01': ('spatial: buffer overflow', 'k_past'), '02': ('spatial: buffer overflow', 'k_past'),
             '03': ('spatial: buffer overflow', 'k_past'), '04': ('spatial: non-adjacent overflow', 'k_nonlinear'),
             '10': ('spatial: non-adjacent overflow', 'k_nonlinear'), '08': ('spatial: inside one object', 'k_inside'),
             '05': ('temporal: use after free', 'k_uaf'), '06': ('temporal: double free', 'k_dfree'),
             '07': ('temporal: use after return', 'k_uar'), '09': ('pointer integrity', 'k_integrity')}

# The pages before the strand chapters (16 December 2026) keep working: each old page is a stub that sends every
# #anchor it had to the anchor's new place ('' is the page itself). Built from every id in the old built pages.
MOVED = {
    'bugs.html': {'': 'intro.html#programs', 'page-title': 'intro.html#programs', 'tc-t': 'intro.html#tc-t', 'arr': 'intro.html#arr',
                  'integrity': 'integrity.html', 'p09': 'integrity.html#p09', 'past-the-end': 'spatial.html',
                  'p01': 'spatial.html#p01', 'p02': 'spatial.html#p02', 'p03': 'spatial.html#p03', 'p04': 'non-linear.html#p04',
                  'after-gone': 'temporal.html', 'p05': 'temporal.html#p05', 'p06': 'temporal.html#p06', 'p07': 'temporal.html#p07',
                  'inside': 'non-linear.html#p08', 'p08': 'non-linear.html#p08', 'locals': 'non-linear.html#p10',
                  'p10': 'non-linear.html#p10', 'predict': 'compared.html#predict',
                  'pointer-rules': 'non-linear.html#p08'},   # a group heading of an earlier version (08 and 09)
    'under-the-hood.html': {'': 'intro.html#capability', 'page-title': 'intro.html#capability', 'capability': 'intro.html#capability',
                            'cap-anat-t': 'intro.html#cap-anat-t', 'asm-primer': 'intro.html#asm-primer', 'loop': 'spatial.html#loop',
                            'bounds': 'non-linear.html#bounds', 'bs-t': 'non-linear.html#bs-t', 'heap-bounds': 'spatial.html#heap-bounds',
                            'stack-bounds': 'spatial.html#stack-bounds', 'lifetimes': 'temporal.html#lifetimes',
                            'double-free': 'temporal.html#double-free'},
    'hardware.html': {'': 'intro.html#what-ran', 'page-title': 'intro.html#what-ran', 'rp-t': 'compared.html#rp-t', 'arr2': 'compared.html#arr2',
                      'heap': 'spatial.html#cap-01', 'replay-01-heap-overflow': 'spatial.html#replay-01-heap-overflow',
                      'stack': 'spatial.html#cap-02', 'replay-02-stack-overflow': 'spatial.html#replay-02-stack-overflow',
                      'neighbour': 'non-linear.html#cap-04', 'replay-04-overflow-into-neighbour': 'non-linear.html#replay-04-overflow-into-neighbour',
                      'uaf': 'temporal.html#cap-05', 'replay-05-use-after-free': 'temporal.html#replay-05-use-after-free',
                      'dfree': 'temporal.html#cap-06', 'replay-06-double-free': 'temporal.html#replay-06-double-free',
                      'locals': 'non-linear.html#cap-10', 'decode': 'spatial.html#decode', 'fixed': 'temporal.html#fixed',
                      'what-ran': 'intro.html#what-ran', 'run': 'labs.html#emulator', 'break-it': 'spatial.html#break-it',
                      # replays of the version before the programs were renumbered (15 December 2026)
                      'replay-02-use-after-free': 'temporal.html#replay-05-use-after-free',
                      'replay-03-double-free': 'temporal.html#replay-06-double-free',
                      'replay-04-stack-overflow': 'spatial.html#replay-02-stack-overflow',
                      'replay-05-overflow-into-neighbour': 'non-linear.html#replay-04-overflow-into-neighbour'},
    'limits.html': {'': 'intro.html#programs', 'page-title': 'intro.html#programs', 'exact': 'spatial.html#exact',
                    'replay-03-off-by-one': 'spatial.html#replay-03-off-by-one', 'inside': 'non-linear.html#cap-08',
                    'replay-08-intra-object': 'non-linear.html#replay-08-intra-object', 'return': 'temporal.html#cap-07',
                    'replay-07-use-after-return': 'temporal.html#replay-07-use-after-return', 'integrity': 'integrity.html#integrity',
                    'forged': 'integrity.html#forged', 'replay-09-forged-pointer': 'integrity.html#replay-09-forged-pointer',
                    'code-pointers': 'integrity.html#code-pointers', 'crash': 'compared.html#crash', 'cost': 'compared.html#capstone-cost',
                    'trust': 'compared.html#trust', 'cheri': 'compared.html#cheri',
                    'replay-06-off-by-one': 'spatial.html#replay-03-off-by-one', 'replay-07-intra-object': 'non-linear.html#replay-08-intra-object',
                    'replay-08-forged-pointer': 'integrity.html#replay-09-forged-pointer',
                    'replay-09-use-after-return': 'temporal.html#replay-07-use-after-return'},
    'asan.html': {'': 'compared.html', 'page-title': 'compared.html', 'how': 'intro.html#how', 'neighbour': 'compared.html#asan-04',
                  'tq-t': 'compared.html#tq-t', 'uaf': 'compared.html#asan-05', 'matrix': 'compared.html#matrix',
                  'cost': 'compared.html#cost', 'side-by-side': 'compared.html#side-by-side'},
    'exercises.html': {'': 'index.html#chapter-list', 'page-title': 'index.html#chapter-list', 'ex1': 'non-linear.html#ex2',
                       'ex2': 'temporal.html#ex3', 'ex3': 'spatial.html#ex1', 'ex4': 'integrity.html#ex4', 'ex5': 'compared.html#ex5'},
    'machine.html': {'': 'labs.html', 'page-title': 'labs.html', 'lab1': 'labs.html#lab1', 'what': 'labs.html#what',
                     'run': 'labs.html#run', 'language': 'labs.html#language', 'try': 'labs.html#try', 'lab2': 'labs.html#lab2',
                     'lab3': 'labs.html#lab3'},
}
JS_ORDER = ['core', 'theme', 'resume', 'memstrip', 'replay', 'hero', 'lab', 'timeline', 'decoder', 'splice', 'asmx', 'grader',
            'quiz', 'charts', 'machine', 'runit', 'scene', 'gate']


class BuildError(Exception):
    pass


LANG = 'en'
BT = {}      # the page's build strings: i18n/<lang>.json's "_build" object (English needs none: the defaults are inline)
SITE = 'https://edu.kisp-lab.org/memory-safety-in-hardware/'   # the course's home (canonical, hreflang); also mirrored on GitHub Pages
LANGS = [('en', 'EN', 'English'), ('ru', 'RU', 'Русский')]


# The footer's line to the author's other courses and homepage. The same list is in every course's
# build.py (gpu-from-the-inside, compiling-neural-networks, memory-safety-in-hardware): a new course
# goes into all of them, with its name in i18n "_build" as "course:<slug>". The homepage's Teaching
# section is the full list.
HOME = 'https://apaznikov.github.io/'
COURSES = [('gpu-from-the-inside', 'GPU from the inside'),
           ('compiling-neural-networks', 'Compiling neural networks'),
           ('memory-safety-in-hardware', 'Memory Safety with Hardware Capabilities')]
ME = 'memory-safety-in-hardware'


def more_courses():
    sub = '' if LANG == 'en' else LANG + '/'
    links = ' · '.join(f'<a href="{HOME}{slug}/{sub}">{bt("course:" + slug, en)}</a>' for slug, en in COURSES if slug != ME)
    line = bt('moreCourses', 'More courses: {links} · <a href="{all}">all courses</a>. <a href="{home}">The author\'s homepage</a>.')
    return '<p class="more">' + line.format(links=links, all=HOME + 'teaching/', home=HOME) + '</p>'


def bt(key, en):
    """A build-side string: the English text is written inline; any other language must supply every key."""
    if LANG == 'en':
        return en
    if key not in BT:
        raise BuildError(f'i18n/{LANG}.json: _build has no {key!r} (English: {en!r})')
    return BT[key]


def pages():
    """PAGES in the language being built (file and chapter never change)."""
    return [(f, bt(f'nav:{f}', n), c, bt(f'title:{f}', ti), bt(f'desc:{f}', de)) for f, n, c, ti, de in PAGES]


DEV = False   # --dev: a preview may lack records; each gap is drawn as a visible DEV box instead of failing


def esc(s):
    return html.escape(str(s), quote=True)


# ---------- C and log rendering ----------
def src_block(name, data, hl=(), strip=()):
    """A program's source, numbered. hl: line numbers to highlight. strip: (line, kind) pairs whose comment is hidden
    behind a labelled marker, so it does not give a question's answer away. The comment may be trailing, on a line of
    its own, or a line of a block comment; consecutive lines of one kind form one group. No line is added or removed, so
    line numbers stay those of the file. The original text travels in data-orig: charts.js restores it on a click, when
    the quiz in the same section is answered (kind 'quiz'), or when the reader has predicted that program in the grid
    (kind 'grid'). Without JavaScript the marker stays, and the full file is behind the "source" link."""
    if name not in data['sources']:
        raise BuildError(f'no source programs/{name}.c')
    lines = data['sources'][name].rstrip('\n').split('\n')
    hidden, groups = {}, []
    for n, kind in sorted(strip):
        l = lines[n - 1]
        st = l.lstrip()
        if st.startswith('*') and not st.startswith('*/'):
            a = l.index('*') + 1
        elif '/*' in l:
            a = l.index('/*') + 2
        else:
            raise BuildError(f'{name}: line {n} has no comment to hide')
        b = l.rindex('*/') if l.rstrip().endswith('*/') and l.rindex('*/') >= a else len(l)
        if not l[a:b].strip():
            raise BuildError(f'{name}: line {n} has an empty comment')
        if groups and groups[-1][-1][0] == n - 1 and groups[-1][-1][1] == kind:
            groups[-1].append((n, kind))
        else:
            groups.append([(n, kind)])
        tok = f'HIDCMT{n}X'
        hidden[tok] = (l[a:b].strip(), n)   # the template puts back the one space on each side, so a click restores the line exactly
        lines[n - 1] = l[:a] + ' ' + tok + (' ' if b < len(l) else '') + l[b:]
    first = {g[0][0]: (gi, g[0][1]) for gi, g in enumerate(groups)}
    member = {n: gi for gi, g in enumerate(groups) for n, _ in g}
    label = {'quiz': bt('hide_quiz', 'comment hidden until you answer'),
             'grid': bt('hide_grid', 'comment hidden until you predict')}
    show, why = bt('hide_show', 'show'), bt('hide_title', 'This comment gives away the answer to a question on this page (or to the '
                                                     'prediction grid below). It appears when you '
                                                     'answer; choose it to show it now. The full file is behind the "source" '
                                                     'link.')
    style = ('font:inherit;font-style:italic;color:var(--muted);background:var(--panel-2);border:1px dashed '
             'var(--cell-line);border-radius:4px;padding:0 5px;cursor:pointer')

    def marker(m):
        orig, n = hidden[m[0]]
        g = f'{name}-{member[n]}'
        if n in first:
            kind = first[n][1]
            return (f'<button type="button" class="hid-cmt"{"" if LANG == "en" else f" lang={chr(34)}{LANG}{chr(34)}"} data-group="{esc(g)}" data-kind="{kind}" data-prog="{esc(name)}" '
                    f'data-orig="{esc(orig)}" title="{esc(why)}" style="{style}">{esc(label[kind])} · {esc(show)}</button>')
        return f'<span class="hid-cmt" data-group="{esc(g)}" data-orig="{esc(orig)}" style="color:var(--muted)">⋯</span>'
    out = []
    for i, h in enumerate(H.c('\n'.join(lines))):
        h = re.sub(r'HIDCMT\d+X', marker, h)
        # a long line wraps with a hanging indent of its own indent (--i) plus three columns; the indent
        # itself never wraps (a break right after it would leave an empty line)
        ind = len(lines[i]) - len(lines[i].lstrip(' '))
        h = re.sub(r'^((?:<span[^>]*>)?)( +)', r'\1<span class="in">\2</span>', h)
        h = h.replace('-&gt;', '<span class="nw">-&gt;</span>')   # a hyphen is a break point: never split ->
        out.append(f'<span class="ln{" hl" if i + 1 in hl else ""}" data-ln="{i + 1}" style="--i:{ind}">{h or " "}</span>')
    body = ''.join(out)
    if 'HIDCMT' in body:
        raise BuildError(f'{name}: a hidden-comment marker was not placed')
    return (f'<div class="code-title"><span>programs/{esc(name)}.c</span>'
            f'<a href="{REPO}/blob/main/programs/{esc(name)}.c" aria-label="{bt("source", "source")}: programs/{esc(name)}.c">{bt("source", "source")}</a></div>'
            f'<pre class="src" lang="en" data-src="{esc(name)}"><code>{body}</code></pre>')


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
    return (f'<div class="code-title"><span>{bt("machine:" + machine, MACHINE_LABEL[machine])}</span>'
            f'<a href="{REPO}/blob/main/{esc(o["src"])}" aria-label="{bt("record", "run log")}: {esc(o["src"])}">{bt("record", "run log")}</a></div>'
            f'<pre class="log" lang="en">{chr(10).join(log_line(l) for l in o["lines"])}</pre>')


# ---------- quizzes ----------
QUESTION_ONLY = {'q-intro-kind', 'q-ex3-bounds', 'q-ex3-kept', 'q-uth-shrink', 'q-int-cause', 'q-uth-check', 'q-uth-stale', 'q-lim-07', 'q-asan-store'}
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
    letters = 'АБВГДЕ' if LANG == 'ru' else 'ABCDEF'   # option letters in the page's own alphabet
    items = ''.join(f'<button type="button" class="opt" data-right="{int(c)}" aria-pressed="false">'
                    f'<span class="key">{letters[i]}</span><span>{o}</span></button>' for i, (o, c) in enumerate(opts))
    right = next(letters[i] for i, (_, c) in enumerate(opts) if c)
    # a question about a record or a listing already shown predicts nothing: it is labelled QUESTION, not PREDICT
    asks = qid in QUESTION_ONLY
    label = bt("question", "Question") if asks else bt("predict", "Predict")
    group = bt("your_answer", "Your answer") if asks else bt("your_prediction", "Your prediction")
    return (f'<div class="box check quiz" data-quiz="{esc(qid)}" id="quiz-{esc(qid)}"><span class="label">{label}</span>'
            f'<div class="q">{q}</div><div class="opts" role="group" aria-label="{group}">{items}</div>'
            f'<details class="fallback"><summary>{bt("answer", "Answer")}</summary><p><b>{right}.</b> {" ".join(ans)}</p></details>'
            f'<div class="reveal" hidden aria-live="polite"><p><b class="verdict-word"></b> {" ".join(ans)}</p></div></div>')


# ---------- learning objectives and chapter goals: one source for the start page, the instructors' page and the chapters ----------
OBJ = json.loads((HERE / 'objectives.json').read_text(encoding='utf-8'))


def objectives_check():
    """objectives.json: eight objectives, 2 to 4 goals for each chapter, every text in English and Russian, every goal
    tied to objectives that exist, and every objective served by some chapter."""
    objs, chapters = OBJ.get('objectives', []), OBJ.get('chapters', {})
    probs = []
    if len(objs) != 8:
        probs.append(f'{len(objs)} objectives, the pages say eight')
    probs += [f'objective {i}: no {lang} text' for i, o in enumerate(objs, 1) for lang in ('en', 'ru') if not o.get(lang)]
    if set(chapters) != set(CHAPTER_PAGE.values()):
        probs.append(f'chapters {sorted(chapters)} are not the chapter pages {sorted(CHAPTER_PAGE.values())}')
    used = set()
    for f, goals in chapters.items():
        if not 2 <= len(goals) <= 4:
            probs.append(f'{f}: {len(goals)} goals, not 2 to 4')
        for k, g in enumerate(goals, 1):
            probs += [f'{f} goal {k}: no {lang} text' for lang in ('en', 'ru') if not g.get(lang)]
            ns = g.get('objectives') or []
            if not ns or any(not isinstance(n, int) or not 1 <= n <= len(objs) for n in ns):
                probs.append(f'{f} goal {k}: objectives {ns} do not name objectives 1 to {len(objs)}')
            used |= set(ns)
    unused = sorted(set(range(1, len(objs) + 1)) - used)
    if unused:
        probs.append(f'objectives {unused} are served by no chapter goal')
    if probs:
        raise BuildError('objectives.json:\n  ' + '\n  '.join(probs))


def objectives_html():
    return '<ol>\n' + ''.join(f'<li>{o[LANG]}</li>\n' for o in OBJ['objectives']) + '</ol>'


def goals_html(fname):
    """A chapter's goals: a short list under its header, above every question of the chapter. The markup is the one the
    sister courses use (div.cg, h2.cg-h); the heading has no id and stays out of the "On this page" list (add_toc)."""
    head = bt('goals', 'After this chapter you can')
    lis = ''.join(f'<li>{g[LANG]}</li>' for g in OBJ['chapters'][fname])
    return f'<div class="cg"><h2 class="cg-h">{head}</h2><ul>{lis}</ul></div>'


def with_goals(fname, src):
    """The page source with its goals put right after its header (chapters only); every reader of a chapter's source
    (the build, the English ids, the predict-first gate) goes through this, so all of them see the same page."""
    if fname not in OBJ['chapters']:
        return src
    if src.count('</header>') != 1:
        raise BuildError(f'{fname}: the chapter goals go after the page\'s header, and it has {src.count("</header>")}')
    i = src.index('</header>') + len('</header>')
    return src[:i] + '\n' + goals_html(fname) + src[i:]


def goals_table():
    """The instructors' page: every chapter's goals and the objectives each one serves."""
    rows = []
    for c, f in sorted(CHAPTER_PAGE.items()):
        goals = OBJ['chapters'][f]
        for k, g in enumerate(goals):
            head = (f'<td rowspan="{len(goals)}"><a href="{f}">{bt("chapter_n", "Chapter {n}").format(n=c)}</a></td>'
                    if k == 0 else '')
            objs = ", ".join(str(n) for n in g["objectives"])
            rows.append(f'<tr>{head}<td>{g[LANG]}</td><td data-col="{bt("goals_objectives", "Objectives")}">{objs}</td></tr>')
    th = (f'<tr><th>{bt("goals_chapter", "Chapter")}</th><th>{bt("goals", "After this chapter you can")}</th>'
          f'<th>{bt("goals_objectives", "Objectives")}</th></tr>')
    return '<div class="table-scroll"><table class="goals-table">' + th + ''.join(rows) + '</table></div>'


QUIZ_SEEN = []   # (page, id, question html, number of options, right letter), filled as the pages of one language render
QUIZ_OPEN = {}   # quiz id -> the programs whose checked prediction opens the part it sits in ('' if it is never covered)


def quiz_opens(body):
    """For every quiz in a page as gated (gate_zones, exercise_gates), the programs of the covered parts around it."""
    stack = []
    for m in re.finditer(r'<div\b([^>]*)>|</div>', body):
        if m[0] == '</div>':
            if stack:
                stack.pop()
            continue
        a = m[1]
        progs = re.search(r'data-progs?="([^"]+)"', a) if 'pgate' in a else None
        stack.append([x[:2] for x in progs[1].split(',')] if progs else [])
        q = re.search(r'data-quiz="([^"]+)"', a)
        if q and 'class="box check quiz"' in m[0]:
            QUIZ_OPEN[q[1]] = ', '.join(sorted({n for lv in stack for n in lv}))


def collect_quizzes(fname, body):
    for m in re.finditer(r'<div class="box check quiz" data-quiz="([^"]+)" id="quiz-[^"]+">.*?<div class="q">(.*?)</div>'
                         r'<div class="opts"[^>]*>(.*?)</div><details class="fallback"><summary>[^<]*</summary><p><b>(.)\.</b>', body, re.S):
        QUIZ_SEEN.append((fname, m[1], m[2], m[3].count('class="opt"'), m[4]))


def quizzes_table():
    chapters = {p[0]: p for p in pages() if p[2] and p[2] not in ('·',)}
    rows = [q for q in QUIZ_SEEN if q[0] in chapters and q[0] != 'index.html']
    if not rows:
        raise BuildError('@quizzes: no chapter has been rendered before this page, so the table would be empty')
    if max(q[3] for q in rows) > 4:
        raise BuildError('@quizzes: a question has more than four answers, but the page says four or fewer')
    head = (f'<tr><th>{bt("q_where", "Where")}</th><th>{bt("q_q", "Question")}</th><th>{bt("q_a", "Answer")}</th>'
            f'<th>{bt("q_opens", "Opens after")}</th></tr>')
    unlink = re.compile(r'<a\b[^>]*>|</a>')   # a link inside the question would sit beside the row's own link
    body = ''.join(f'<tr><td><a href="{f}#quiz-{esc(i)}">{bt("q_ch", "Chapter")} {esc(chapters[f][2])}</a></td>'
                   f'<td>{unlink.sub("", q)}</td><td>{a}</td><td>{QUIZ_OPEN.get(i) or "—"}</td></tr>' for f, i, q, _, a in rows)
    return f'<div class="table-scroll"><table class="quizzes">{head}{body}</table></div>'


# ---------- the detection matrix (also a static fallback) ----------
# One vocabulary for every machine: 'caught' (stopped or reported) or 'missed' (not stopped). A program whose code is
# legal C (09) is not a memory error: what each machine does with it is shown, but it is not counted as caught or missed.
def classify_x86(m, r, legal):
    if m == 'asan' and r['asan']:
        return {'cls': 'caught', 'text': bt('mx_reported', 'reported: ') + r['asan'], 'kind': 'caught', 'report': r['asan']}
    if r['libc']:
        return {'cls': 'caught', 'text': bt('mx_libc', 'aborted by glibc'), 'kind': 'caught', 'libc': True}
    if legal:
        return {'cls': 'plain', 'text': bt('mx_legal', 'runs, as C allows'), 'kind': 'legal'}
    if r['survived']:
        return {'cls': 'missed', 'text': bt('mx_not_stopped', 'not stopped') + ': ' + r['survived'].split(' ', 1)[-1] if ' ' in r['survived'] else bt('mx_not_stopped', 'not stopped'), 'kind': 'missed'}
    return {'cls': 'plain', 'text': bt('mx_exit', 'exit') + f' {r["status"]}', 'kind': 'other'}


def classify_cap(r, legal):
    if r['faults']:
        c = r['faults'][0]['cause']
        if legal:
            return {'cls': 'legal', 'text': bt('mx_refused', 'refused: cause') + f' {c}', 'kind': 'legal', 'cause': c}
        return {'cls': 'caught', 'text': bt('mx_stopped', 'stopped: cause') + f' {c}', 'kind': 'caught', 'cause': c}
    if r['survived']:
        return {'cls': 'missed', 'text': bt('mx_not_stopped', 'not stopped') + ': ' + r['survived'].split(' ', 1)[-1] if ' ' in r['survived'] else bt('mx_not_stopped', 'not stopped'), 'kind': 'missed'}
    return {'cls': 'plain', 'text': bt('mx_exit', 'exit') + f' {r["rc"]}', 'kind': 'other'}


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


# Each program's entry in MITRE's Common Weakness Enumeration, checked against cwe.mitre.org (CWE 5.1, December 2026):
# 122 Heap-based Buffer Overflow, 121 Stack-based Buffer Overflow, 193 Off-by-one Error, 787 Out-of-bounds Write,
# 416 Use After Free, 415 Double Free, 825 Expired Pointer Dereference (07 keeps a pointer into a frame that has
# returned; 562, "a function returns the address of a stack variable", is not its shape). 08 has none confirmed, and 09
# is legal C.
CWE = {'01': '122', '02': '121', '03': '193', '04': '787', '05': '416', '06': '415', '07': '825', '10': '787'}


def programs_table(data):
    """Chapter 0's table of the ten programs: number and name, kind of error, chapter. No outcome, so every prediction
    stays open."""
    titles = {r['program'][:2]: r['title'] for r in data['catalog']}
    if sorted(titles) != sorted(PROG_PAGE):
        raise BuildError(f'@programs: the catalog {sorted(titles)} and PROG_PAGE {sorted(PROG_PAGE)} differ')
    chap = {f: c for c, f in CHAPTER_PAGE.items()}
    rows = ''
    for n in sorted(titles):
        page = PROG_PAGE[n]
        en_kind, key = PROG_KIND[n]
        rows += (f'<tr><td class="prog"><a href="{page}#p{n}">{n} · {esc(titles[n])}</a></td><td>{esc(bt(key, en_kind))}</td>'
                 f'<td><a href="{page}">{bt("chapter_n", "Chapter {n}").format(n=chap[page])}</a></td>'
                 + (f'<td><a href="https://cwe.mitre.org/data/definitions/{CWE[n]}.html">CWE-{CWE[n]}</a></td>' if n in CWE else '<td>—</td>')
                 + '</tr>')
    head = (f'<tr><th>{bt("th_program", "Program")}</th><th>{bt("th_kind", "Kind of error")}</th>'
            f'<th>{bt("th_chapter", "Chapter")}</th><th>CWE</th></tr>')
    return f'<div class="table-scroll"><table class="programs">{head}{rows}</table></div>'


# ---------- chapter references: every "Chapter N" names a chapter, and a link that says "Chapter N" goes to its page ----------
CH_REF = {
    'en': re.compile(r'\bChapters?(?:\s|&nbsp;|\u00a0)+(\d+)((?:\s*(?:,|and|to|or|–)\s*\d+)*)'),
    'ru': re.compile(r'(?<![а-яё])[Гг]лав[а-яё]*(?:\s|&nbsp;|\u00a0)+(\d+)((?:\s*(?:,|и|или|–|—)\s*\d+)*)'),
}


def chapter_refs(html, lang, fname):
    """Problems with the chapter references in one rendered page (or string): a number that is not a chapter; a link
    whose text names one chapter and whose target is another page; a link followed by "(Chapter N)" whose target is not
    chapter N's page. Returns (problems, references checked, links checked)."""
    html = re.sub(r'<(script|style)\b.*?</\1>', ' ', html, flags=re.S)
    probs, n_ref, n_link = [], 0, 0
    text = re.sub(r'<[^>]+>', ' ', re.sub(r'</(?:td|th|tr|li|p|h[1-6]|div|summary|dt|dd)>', ' | ', html))
    for m in CH_REF[lang].finditer(text):
        n_ref += 1
        for d in re.findall(r'\d+', m[0]):
            if d not in CHAPTER_PAGE:
                probs.append(f'{fname}: "{m[0]}" names no chapter ({d})')

    def target_ok(href, n):
        if href.startswith(('http:', 'https:', 'mailto:')):
            return True
        page = href.split('#')[0] or fname
        return CHAPTER_PAGE.get(n) == page
    for m in re.finditer(r'<a\b[^>]*\bhref="([^"]*)"[^>]*>(.*?)</a>(\s*\((?:[^()<]{0,12}?)(?:Chapters?|[Гг]лав[а-яё]*)(?:\s|&nbsp;|\u00a0)+(\d+)\))?', html, flags=re.S):
        inner = re.sub(r'<[^>]+>', ' ', m[2])
        hits = list(CH_REF[lang].finditer(inner))
        if len(hits) == 1 and not hits[0][2]:
            n_link += 1
            if not target_ok(m[1], hits[0][1]):
                probs.append(f'{fname}: link "{inner.strip()[:40]}" goes to {m[1]}, not to Chapter {hits[0][1]} ({CHAPTER_PAGE.get(hits[0][1])})')
        elif m[4] and not hits and not re.match(r'<a\b[^>]*\bclass="(?:gl|prog-ref)"', m[0]):   # a glossary or program link is not the place cited
            n_link += 1
            if not target_ok(m[1], m[4]):
                probs.append(f'{fname}: link to {m[1]} is followed by "(Chapter {m[4]})", whose page is {CHAPTER_PAGE.get(m[4])}')
    return probs, n_ref, n_link


def chapter_refs_selftest():
    """The gate must fire: each bad sample must give a problem, each good one none."""
    bad = [('en', 'see Chapter 6 for more'), ('en', '<a href="temporal.html#x">Chapter 1</a>'),
           ('en', '<a href="limits.html#cheri">CHERI</a> (Chapter 5)'), ('ru', 'см. главу 7'),
           ('ru', '<a href="spatial.html">главе 3</a>'), ('en', 'Chapters 2 to 9')]
    good = [('en', '<a href="spatial.html#exact">Chapter 1</a>'), ('en', '<a href="compared.html#cheri">CHERI</a> (Chapter 5)'),
            ('ru', 'в главах 1–4'), ('en', 'Chapters 2 and 3')]
    missed = [s for lang, s in bad if not chapter_refs(s, lang, 'intro.html')[0]]
    wrong = [s for lang, s in good if chapter_refs(s, lang, 'intro.html')[0]]
    if missed or wrong:
        raise BuildError(f'chapter-reference gate selftest: missed {missed}, false alarms {wrong}')


# ---------- predict first: nothing before a program's prediction states its outcome ----------
# The rule (the course's method; Exercise 1's fold is one instance): in reading order (the start page, then Chapters 0
# to 5), no position before program N's prediction may state N's outcome on any machine. N's prediction is its row of
# the grid (widget predict N); 09, which the grid leaves out, is predicted at its scene; Exercise 1's program (11) at
# the fold that holds its records. Inside N's own section (from its heading to its prediction) the x86-64 run is the
# given the prediction starts from, so only an ASan or Capstone outcome is a leak there.
READING = ['index.html', 'intro.html', 'spatial.html', 'non-linear.html', 'temporal.html', 'integrity.html', 'compared.html']
PF_PROG = re.compile(r'(?<![\w.:/#=-])(?<!that is )(0[1-9]|1[01])(?![\w.:/-])(?!\s*(?:-?bytes?|bits?|letters?|characters?|min\b|minutes|'
                     r'байт|бит|букв|символ|мин))')
PF_OUT = {
    'en': re.compile(r'cause\s*=?\s*2\d|refus\w*|revoked|\bstop(?:s|ped)?\b|\blet\w*\s+(?:it|the\s+\w+)\s+through|'
                     r'\breport(?:s|ed)?\b|\bcaught\b|\bcatch(?:es)?\b|abort\w*|\bran to the end|runs? to the end|survived|'
                     r'EDU_SURVIVED|exit(?:ed)? with status|heap-buffer-overflow|heap-use-after-free|stack-use-after-return|'
                     r'stack-buffer-overflow|double-free|invalid-pointer-pair|is_admin=\d|balance=\d|not\s+cover\w*|'
                     r'\bmiss(?:es|ed)?\b', re.I),
    'ru': re.compile(r'причин\w*\s*=?\s*2\d|cause\s*=?\s*2\d|отклон\w*|отозван\w*|пресек\w*|пресеч\w*|остановл\w*|пропуст\w*|'
                     r'сообщ\w*|в отч[её]т\w*|аварийн\w*|дош[её]?л\w*\s+до\s+конца|EDU_SURVIVED|код\w*\s+завершени\w*|'
                     r'heap-buffer-overflow|heap-use-after-free|stack-use-after-return|stack-buffer-overflow|double-free|'
                     r'invalid-pointer-pair|is_admin=\d|balance=\d|не\s+охватыва\w*', re.I),
}
PF_X86 = {'en': re.compile(r'x86|glibc|\bgcc\b|\bclang\b|EDU_SURVIVED|exit(?:ed)? with status|printed|balance=|is_admin=', re.I),
          'ru': re.compile(r'x86|glibc|\bgcc\b|\bclang\b|EDU_SURVIVED|код\w*\s+завершени\w*|напечата\w*|balance=|is_admin=', re.I)}
PF_CAP = {'en': re.compile(r'Capstone|QEMU|FPGA|ASan|AddressSanitizer|cause|refus|revok|capabilit|bounds|lifetime', re.I),
          'ru': re.compile(r'Capstone|QEMU|FPGA|ASan|AddressSanitizer|причин|cause|отклон|отозв|мандат|границ|времени жизни|время жизни', re.I)}
FAULTING = ['01', '02', '03', '04', '05', '06', '09', '10']


def pf_directive(kind, args):
    """(programs, machine class) that a directive's output states an outcome of: 'x86', or 'cap' for ASan or Capstone."""
    n = lambda s: s[:2]
    if kind == 'widget':
        w, a = args[0], args[1:]
        if w in ('replay', 'emu') and a:
            return {n(a[0])}, 'cap'
        if w == 'decoder':
            return (set(a[0].split(',')) if a else set(FAULTING)), 'cap'
        if w in ('matrix', 'splice'):
            return set(PROG_PAGE), 'cap'
        if w == 'timeline':
            return {'05'}, 'cap'
        if w == 'lab':
            return {'04'}, 'cap'
        return set(), None
    if kind == 'log':
        return {n(args[1])}, ('x86' if args[0] == 'x86' else 'cap')
    if kind == 'set':
        return set(PROG_PAGE), 'cap'
    if kind == 'val':
        m = re.match(r'(qemu|board)\.programs\.(\d\d)|sites\.(\d\d)|(asan|x86)\.(\d\d)', args[0])
        if m:
            return {m[2] or m[3] or m[5]}, ('x86' if m[4] == 'x86' else 'cap')
        return set(), None
    if kind in ('excerpt', 'file'):
        path = args[0]
        base = path.rsplit('/', 1)[-1]
        if 'overread' in path and ('result-lines' in base or '.asan' in base or '.plain' in base):
            return {'11'}, 'cap'
        m = re.match(r'(\d\d)-', base)
        if m and re.search(r'\.fault|result-lines', base):
            return {m[1]}, 'cap'
        if m and 'x86-variants/out/' in path:
            return {m[1]}, ('cap' if '.asan' in base else 'x86')
        return set(), None
    return set(), None


def pf_units(text, lang):
    """The page source as units in order: (offset, programs, class or None, what). A directive is one unit; prose is cut
    into sentences, quiz lines and table cells. Offsets are into the source."""
    units = []
    blank = list(text)

    def wipe(a, b, ch=' '):
        for i in range(a, b):
            if blank[i] != '\n':
                blank[i] = ch
    for m in re.finditer(r'<!--@quiz [\w-]+|<!--@end-->', text):   # a quiz's lines are prose: only its markers go
        wipe(m.start(), m.end())
    text_q = ''.join(blank)
    for m in re.finditer(r'<!--@([\w-]+) ?(.*?)-->', text_q):
        progs, cls = pf_directive(m[1], m[2].split())
        if progs and cls:
            units.append((m.start(), progs, cls, m[0][:70]))
        wipe(m.start(), m.end())
    s = ''.join(blank)
    for m in re.finditer(r'<!--.*?-->|<[^>]+>', s, flags=re.S):   # what is left: tags and plain comments
        block = re.match(r'</?(?:p|li|td|th|tr|div|h\d|summary|details|ol|ul|table|pre|dd|dt|header|section)\b', m[0])
        s = s[:m.start()] + ('\n\n' if block else ' ').ljust(m.end() - m.start()) + s[m.end():]
    # a unit of prose is a block (a paragraph, list item, cell or quiz line), not a sentence: the program a sentence
    # is about is often named in the sentence before
    for m in re.finditer(r'[^\n]+(?:\n(?!\s*\n|\s*[-*] |\s*[QA]: )[^\n]+)*', s):
        sent = m[0]
        progs = set(PF_PROG.findall(sent))
        if not progs or not PF_OUT[lang].search(sent):
            continue
        cls = 'x86' if PF_X86[lang].search(sent) and not PF_CAP[lang].search(sent) else 'cap'
        units.append((m.start(), progs, cls, ' '.join(sent.split())[:110]))
    return sorted(units, key=lambda u: u[0])


def predict_first(pages_src, lang):
    """pages_src: [(file, source)] in reading order. Returns the leaks: (file, program, what)."""
    seq, points, starts = [], {}, {}
    for k, (f, src) in enumerate(pages_src):
        for m in re.finditer(r'<!--@widget predict (\d\d)-', src):
            points[m[1]] = (k, m.start())
        m = re.search(r'<!--@widget scene 09-', src)
        if m:
            points.setdefault('09', (k, m.start()))
        m = re.search(r'id="ex1"', src)
        if m:
            d = src.find('<details>', m.end())
            points['11'] = (k, d)
            starts['11'] = (k, m.start())
        for m in re.finditer(r'id="p(\d\d)"', src):
            starts[m[1]] = (k, m.start())
        seq += [(k, f) + u for u in pf_units(src, lang)]
    leaks = []
    for k, f, off, progs, cls, what in seq:
        for n in sorted(progs):
            pt = points.get(n)
            if pt is None:
                continue
            st = starts.get(n, pt)
            if (k, off) < st or ((k, off) < pt and cls == 'cap'):
                leaks.append((f, n, what))
    missing = sorted(set(PROG_PAGE) - set(points))
    if missing:
        leaks.append(('-', ','.join(missing), 'no prediction point'))
    return leaks


def predict_first_selftest():
    """The gate must fire on a planted leak and stay quiet on the same sentence after the prediction."""
    head = '<h2 id="p07">07</h2>\n<p>x86-64 printed EDU_SURVIVED.</p>\n'
    leak = [('a.html', '<p>Program 07 is not stopped on Capstone.</p>\n'),
            ('b.html', head + '<!--@widget predict 07-use-after-return-->\n')]
    ok = [('a.html', '<p>Nothing here.</p>\n'),
          ('b.html', head + '<!--@widget predict 07-use-after-return-->\n<p>Program 07 is not stopped on Capstone.</p>\n')]
    got_leak = [x for x in predict_first(leak, 'en') if x[1] == '07']
    got_ok = [x for x in predict_first(ok, 'en') if x[1] == '07']
    if not got_leak or got_ok:
        raise BuildError(f'predict-first gate selftest: planted leak found {got_leak}, false alarm {got_ok}')


def predict_first_gate(lang):
    src = [(f, with_goals(f, (HERE / 'pages' / lang / f).read_text(encoding='utf-8'))) for f in READING]
    leaks = predict_first(src, lang)
    if leaks:
        raise BuildError(f'predict first ({lang}): {len(leaks)} outcome(s) stated before the program\'s prediction:\n  '
                         + '\n  '.join(f'{f}: {n}: {w}' for f, n, w in leaks))
    return sum(len(pf_units(s, lang)) for _, s in src)


def tag_html(c):
    if c is None:
        return f'<span class="tag plain">{bt("pending", "pending")}</span>'
    return f'<span class="tag {esc(c["cls"])}">{esc(c["text"])}</span>'


def fb_matrix(data, arg):
    head = f'<tr><th>{bt("th_program", "Program")}</th><th>x86-64</th><th>ASan</th><th>Capstone QEMU</th><th>Capstone FPGA</th></tr>'
    body = ''.join(f'<tr><td class="prog">{esc(r["prog"])}</td>' + ''.join(f'<td>{tag_html(c)}</td>' for c in r['cells'])
                   + '</tr>' for r in matrix(data))
    return f'<div class="table-scroll"><table class="matrix">{head}{body}</table></div>'


def fb_cost(d):
    rows = ''.join(f'<tr><td>{esc(loop)}</td><td>{v["plain"]["median"]:.3f}</td><td>{v["asan"]["median"]:.3f}</td>'
                   f'<td>{v["asan"]["median"] / v["plain"]["median"]:.2f}×</td></tr>' for loop, v in d['cost'].items())
    return (f'<div class="table-scroll"><table><tr><th>{bt("th_loop", "Loop")}</th><th>{bt("th_plain_ns", "plain, ns per element")}</th>'
            f'<th>{bt("th_asan_ns", "ASan, ns per element")}</th><th>{bt("th_ratio", "ratio")}</th></tr>{rows}</table></div>')


def fb_hero(d):
    rows = [('p[15] = \'A\'', bt('allowed', 'allowed'), '01-heap-overflow')]
    # the other three accesses are left as questions here too: the reader predicts each in its program's chapter
    for code, prog in (("p[16] = 'A'", '01'), ("free(p); p[0] = 'A'", '05'), ("p = (char *)addr; p[0] = 'A'", '09')):
        ch = next(c for c, f in CHAPTER_PAGE.items() if f == PROG_PAGE[prog])
        rows.append((code, '?', bt('hero_nojs_later', 'program {p} and its run, in Chapter {c}').format(p=prog, c=ch)))
    body = ''.join(f'<tr><td><code>{esc(c)}</code></td><td>{esc(r)}</td><td>{esc(g)}</td></tr>' for c, r, g in rows)
    return (f'<div class="table-scroll"><table><tr><th>{bt("th_access", "Access through p")}</th><th>{bt("th_on_cap", "On Capstone")}</th>'
            f'<th>{bt("th_recorded_by", "Outcome recorded by (a similar access)")}</th></tr>'
            f'{body}</table></div>')


def fb_machine(d):
    """Without JavaScript: the model's verdict on each preset, as a table (the gate has checked it against the records)."""
    legal = {r['program'] for r in d['catalog'] if r['kind'] == 'legal-c'}

    def cell(r, prog):
        st = r['status']
        if r['verdict'] == 'stopped':
            if st['kind'] == 'cause':
                return bt('mx_refused' if prog in legal else 'mx_stopped', 'refused: cause' if prog in legal else 'stopped: cause') + f' {st["code"]}'
            if st['kind'] == 'asan':
                return bt('mx_reported', 'reported: ') + st['code']
            return bt('mx_libc', 'aborted by glibc')
        if prog in legal and r['verdict'] == 'clean':
            return bt('mx_legal', 'runs, as C allows')
        return bt('mx_not_stopped', 'not stopped')
    rows = ''
    for pre in MM.PRESETS:
        res = MM.run(pre['code'])['result']
        rows += f'<tr><td class="prog">{esc(pre["program"])}</td>' + ''.join(f'<td>{esc(cell(res[k], pre["program"]))}</td>' for k in MM.MACHINES) + '</tr>'
    head = (f'<tr><th>{bt("th_program", "Program")}</th><th>x86-64</th><th>x86-64 + ASan</th><th>Capstone</th></tr>')
    return (fb_text(bt('fb_machine', 'The capability machine needs JavaScript. Without it, here is the model\'s verdict '
                                     'on each of the ten programs; every one agrees with the recorded runs.'))
            + f'<div class="table-scroll"><table class="matrix">{head}{rows}</table></div>')


def machine_gate(data):
    """The capability machine's model must give every preset's recorded outcome on every machine (machine_model.gate)."""
    problems, compared = MM.gate(data, ROOT)
    want = len(MM.MACHINES) * len(MM.PRESETS) + sum(len(v['machines']) for v in MM.VARIANTS)
    if not problems and compared != want:
        problems.append(f'compared {compared} outcomes, expected {want}')
    if problems:
        raise BuildError('the capability machine disagrees with the records:\n  ' + '\n  '.join(problems))
    return compared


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
    'decoder': lambda d, a: fb_text(bt('fb_decoder', 'The fault-line decoder needs JavaScript. The recorded fault lines are on this page.')),
    'splice': lambda d, a: (f'<pre class="log">{esc(splice_excerpt(d["board_raw"]))}</pre>' if d['board_raw']
                            else fb_text(bt('fb_pending', 'The FPGA run of this version is pending.'))),
    'grader': lambda d, a: fb_text(bt('fb_grader', 'The in-browser grader needs JavaScript. <code>python3 grader/grade.py</code> does the same.')),
    'lab': lambda d, a: fb_text(bt('fb_lab', 'The bounds explorer needs JavaScript.')),
    'timeline': lambda d, a: fb_text(bt('fb_timeline', 'The lifetime timeline needs JavaScript.')),
    'asmx': lambda d, a: fb_text(bt('fb_asmx', 'The assembly explorer needs JavaScript; the listings are in the repository under runs/.')),
    'hero': lambda d, a: fb_hero(d),
    'predict': lambda d, a: fb_text(bt('fb_predict', 'The prediction grid needs JavaScript. The recorded results are in Chapter 5.')),
    'cost': lambda d, a: fb_cost(d),
    'strips': lambda d, a: fb_text(bt('fb_strips', 'The instruction strips need JavaScript.')),
    'machine': lambda d, a: fb_machine(d),
    'emu': lambda d, a: fb_text(bt('fb_emu', 'The emulator runs the recorded program images in your browser: it needs JavaScript, and the '
                                           'page served over http(s).')),
    'scene': lambda d, a: fb_text(bt('fb_scene', 'The memory scene needs JavaScript. The recorded x86-64 run is in the fold above.')),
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
    wide = ' wide' if kind in ('replay', 'lab', 'timeline', 'matrix', 'predict', 'decoder', 'splice', 'asmx', 'grader', 'strips', 'hero',
                               'machine', 'emu', 'scene') else ''
    anchor = f' id="replay-{esc(arg)}"' if kind == 'replay' else ''
    return (f'<div class="w{wide}"{anchor} data-widget="{esc(kind)}" data-arg="{esc(arg or "")}">'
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
    shown = H.for_path(path)('\n'.join(D.display(l).expandtabs(8) for l in lines))
    out = []
    for k, (lo, hi) in enumerate(spans):
        if hi > len(lines) or lo < 1 or lo > hi:
            raise BuildError(f'@excerpt {path}: lines {lo}-{hi} outside the file ({len(lines)} lines)')
        if k:
            out.append('<span class="ln gap" aria-hidden="true">…</span>')
        for i in range(lo, hi + 1):
            cls = ' hl' if i in hl else ''
            out.append(f'<span class="ln num{cls}" data-n="{i}">{shown[i - 1] or " "}</span>')
    return (f'<div class="code-title"><span>{esc(path)}</span><a href="{REPO}/blob/main/{esc(path)}#L{spans[0][0]}" '
            f'aria-label="{bt("record", "run log")}: {esc(path)}">{bt("record", "run log")}</a></div>'
            f'<pre class="src excerpt" lang="en"><code>{"".join(out)}</code></pre>')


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


# ---------- reading time: estimated from the page source (word count and widget count), not measured ----------
WPM = 200   # prose words per minute
MIN_PER = {'quiz': 1.5, 'replay': 2, 'scene': 3, 'decoder': 3, 'emu': 3, 'splice': 2, 'timeline': 1, 'predict': 5, 'predict-row': 0.5,
           'grader': 5, 'lab': 4, 'matrix': 2, 'strips': 1, 'cost': 1, 'hero': 0, 'machine': 0, 'src': 1, 'excerpt': 0.5,
           'log': 0.5, 'svg': 0.5, 'file': 0.5}


EX_START = re.compile(r'<h2 id="ex(?:\d|-)[\w-]*"')   # an exercise, or an exercise's continuation in a later chapter


def page_minutes(lang, fname):
    """Estimated minutes to read a page: its prose at WPM plus a fixed time per listing, widget and question. Rounded
    up to 5; a page that is mostly a tool (the lab) counts only its prose. A chapter's exercises (each ends its chapter)
    are not read: ex_minutes gives their time."""
    t = (HERE / 'pages' / lang / fname).read_text(encoding='utf-8')
    m = EX_START.search(t)
    if m:
        t = t[:m.start()]
    quizzes = len(re.findall(r'<!--@quiz ', t))
    t = re.sub(r'<!--@quiz .*?<!--@end-->', ' ', t, flags=re.S)
    extra = quizzes * MIN_PER['quiz']
    for m in re.finditer(r'<!--@([\w-]+)((?:\s+(?:(?!-->)\S)+)*)\s*-->', t):
        args = m[2].split()
        k = (args[0] if args else '') if m[1] == 'widget' else m[1]
        if k not in MIN_PER and m[1] not in ('val', 'end', 'set', 'minutes', 'exminutes', 'minutes-total', 'exminutes-total',
                                             'programs', 'ifboard', 'else', 'endif', 'xgate', 'xgate-end', 'svg-text',
                                             'objectives', 'goals-table'):
            raise BuildError(f'{fname}: the time estimate has no figure for @{m[1]} {k}')
        if k == 'predict' and len(args) > 1:
            k = 'predict-row'   # one program's row of the grid, in its chapter: 3 cells of the grid's 27
        extra += MIN_PER.get(k, 0)
    words = len(re.sub(r'<!--.*?-->|<[^>]+>', ' ', t, flags=re.S).split())
    m = words / WPM + extra
    return max(5, int(-(-m // 5) * 5))


def ex_minutes(fname):
    """The time each exercise on a page states for itself ("about N min" in its line under the heading), summed. Read
    from the English page, which the other languages mirror."""
    t = (HERE / 'pages' / 'en' / fname).read_text(encoding='utf-8')
    heads = len(EX_START.findall(t))
    mins = [int(x) for x in re.findall(r'<p class="ex-meta">[^<]*?about (\d+) min</p>', t)]
    if len(mins) != heads:
        raise BuildError(f'{fname}: {heads} exercises, {len(mins)} stated times')
    return sum(mins)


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
                if key not in ('mark', 'hide-comment', 'hide-for-grid'):
                    raise BuildError(f'@src: unknown option {key}')
                for needle in val_.split('|'):
                    needle = needle.replace('~', ' ')
                    hits = [i + 1 for i, l in enumerate(lines) if needle in l]
                    if len(hits) != 1:
                        raise BuildError(f'@src {args[0]} {key}={needle!r} matches {len(hits)} lines')
                    if key == 'mark':
                        hl.append(hits[0])
                    else:
                        strip.append((hits[0], 'quiz' if key == 'hide-comment' else 'grid'))
            return src_block(args[0], data, hl, strip)
        if kind == 'log':
            return log_block(args[0], args[1], data)
        if kind == 'widget':
            if args[0] == 'scene':   # widget scene PROGRAM QUIZ: the quiz that folds it travels in the same argument
                return widget(args[0], ' '.join(args[1:3]), data, sc)
            return widget(args[0], args[1] if len(args) > 1 else None, data, sc, args[2] if len(args) > 2 else None)
        if kind == 'svg':
            p = HERE / 'svg' / f'{args[0]}.svg'
            if not p.exists():
                raise BuildError(f'no svg {p.name}')
            return svg_text(p.read_text(encoding='utf-8'), args[0])
        if kind == 'file':
            p = ROOT / args[0]
            if not p.exists():
                raise BuildError(f'no file {args[0]}')
            return f'<pre class="log">{esc(D.display(p.read_text(encoding="utf-8")))}</pre>'
        if kind == 'val':
            return val(data, args[0])
        if kind == 'minutes-total':   # the chapters' reading time (Chapters 0 to 5)
            return str(sum(page_minutes('en', f) for f in CHAPTER_PAGE.values()))   # the English estimate in every language
        if kind == 'exminutes-total':   # the exercises' stated time, all chapters
            return str(sum(ex_minutes(f) for f in CHAPTER_PAGE.values()))
        if kind in ('minutes', 'exminutes'):   # @minutes PAGE: its reading time (English estimate); @exminutes: its exercises
            if not (HERE / 'pages' / LANG / args[0]).exists():
                raise BuildError(f'@{kind}: no page {args[0]}')
            return str(page_minutes('en', args[0]) if kind == 'minutes' else ex_minutes(args[0]))   # one estimate for one chapter, whatever the language
        if kind == 'quizzes':    # the chapters' PREDICT questions, for polls: chapter, question (linked), answer letter
            return quizzes_table()
        if kind == 'programs':   # the ten programs by kind of error: number and name, kind, chapter (no outcome)
            return programs_table(data)
        if kind == 'objectives':   # the course's eight objectives (objectives.json)
            return objectives_html()
        if kind == 'goals-table':   # every chapter's goals with the objectives they serve (objectives.json)
            return goals_table()
        if kind == 'excerpt':
            return excerpt(args)
        if kind == 'set':
            col = {'x86': 0, 'asan': 1, 'qemu': 2, 'board': 3}[args[0]]
            if args[1] not in ('caught', 'missed', 'legal'):
                raise BuildError(f'@set: unknown kind {args[1]}')
            hits = [r['prog'][:2] for r in matrix(data) if r['cells'][col] and r['cells'][col]['kind'] == args[1]]
            return esc(', '.join(hits) if hits else bt('none', 'none'))
        if kind in ('xgate', 'xgate-end'):   # kept for exercise_gates, which runs after the page's sections are known
            return f'<!--{kind}{" " + args[0] if args else ""}-->'
        raise BuildError(f'unknown directive @{kind}')

    text = re.sub(r'<!--@([\w-]+) ?(.*?)-->', one, text)
    if '<!--@' in text:
        raise BuildError('unresolved directive: ' + text[text.index('<!--@'):][:80])
    return text


PROG_REF = {
    'en': re.compile(r'\b([Pp]rograms?)((?:\s|&nbsp;)+(?:0[1-9]|10)(?:(?:,\s*|,?\s+and\s+|\s+or\s+)(?:0[1-9]|10))*)(?![\w-])'),
    'ru': re.compile(r'(?<!\w)([Пп]рограмм[а-яё]*)((?:\s|&nbsp;)+(?:0[1-9]|10)(?:(?:,\s*|\s+и\s+|\s+или\s+)(?:0[1-9]|10))*)(?![\w-])'),
}
NO_LINK = {'a', 'code', 'pre', 'button', 'h1', 'h2', 'h3', 'summary', 'script', 'svg', 'title', 'select', 'option',
           'textarea', 'label'}


def link_programs(body, fname, catalog):
    """Turn every "program 03" (and "programs 01, 02 and 04") in the prose into links to that program's section in
    its chapter (PROG_PAGE), titled with its name. Text inside links, code, headings, buttons and diagrams is left alone."""
    titles = {r['program'][:2]: f"{r['program']} · {r['title']}" for r in catalog}

    def href(n):
        return ('' if PROG_PAGE[n] == fname else PROG_PAGE[n]) + f'#p{n}'

    def nums(m):
        return m[1] + re.sub(r'0[1-9]|10', lambda n: (f'<a class="prog-ref" href="{href(n[0])}" title="{esc(titles[n[0]])}">{n[0]}</a>'
                                                     if n[0] in titles else n[0]), m[2])
    out, skip = [], 0
    for part in re.split(r'(<[^>]+>)', body):
        if part.startswith('<'):
            tag = re.match(r'</?\s*([a-zA-Z0-9]+)', part)
            name = tag[1].lower() if tag else ''
            if name in NO_LINK and not part.endswith('/>'):
                skip += -1 if part.startswith('</') else 1
            out.append(part)
        else:
            out.append(part if skip > 0 else PROG_REF[LANG].sub(nums, part))
    if skip != 0:
        raise BuildError(f'{fname}: unbalanced tags while linking program numbers')
    return out and ''.join(out)


def slug(text):
    return re.sub(r'[^a-z0-9]+', '-', re.sub(r'<[^>]+>', '', text).lower()).strip('-')[:40]


def add_toc(body, fname, ids=None, collect=None, sections=None):
    """Give every h2/h3 an id, and add an 'On this page' list (sticky in the left margin on wide screens).
    ids: the English page's ids, by position, so a translated page keeps every anchor (#…) the English one has.
    collect: a list that receives this page's ids. sections: a list that receives (id, label) for every heading in the
    'On this page' list (none when the page has no list); "continue where you left off" names a section by it."""
    seen, items = set(), []
    k = [0]

    def fix(m):
        level, attrs, inner = m[1], m[2] or '', m[3]
        if 'class="cg-h"' in attrs:   # a chapter's goals (goals_html): not a section, so no id and no entry in the list
            return m[0]
        idm = re.search(r'id="([^"]+)"', attrs)
        if ids is not None:
            if k[0] >= len(ids):
                raise BuildError(f'{fname}: more headings than the English page ({len(ids)})')
            if idm and idm[1] != ids[k[0]]:
                raise BuildError(f'{fname}: heading {k[0] + 1} has id {idm[1]!r}, the English one {ids[k[0]]!r}')
            hid = ids[k[0]]
        else:
            hid = idm[1] if idm else slug(inner)
        k[0] += 1
        if hid in seen:
            raise BuildError(f'{fname}: two headings with the id {hid!r}')
        seen.add(hid)
        if not idm:
            attrs = f' id="{hid}"' + attrs
        label = re.sub(r'<span class="tag[^"]*">.*?</span>', '', inner)
        label = re.sub(r'<span class="pnum">(.*?)</span>', r'\1 · ', label)
        items.append((level, hid, re.sub(r'<[^>]+>', '', label).strip()))
        return f'<h{level}{attrs}>{inner}</h{level}>'

    body = re.sub(r'<h([23])((?:\s[^>]*)?)>(.*?)</h\1>', fix, body, flags=re.S)
    if ids is not None and k[0] != len(ids):
        raise BuildError(f'{fname}: {k[0]} headings, the English page has {len(ids)}')
    if collect is not None:
        collect.extend(i[1] for i in items)
    if fname in ('index.html', 'glossary.html') or len(items) < 4:
        return body
    if sections is not None:
        sections.extend((h, t) for _, h, t in items)
    lis = ''.join(f'<li class="l{lv}"><a href="#{h}">{esc(t)}</a></li>' for lv, h, t in items)
    otp = bt('toc', 'On this page')
    toc = (f'<nav class="toc" aria-label="{otp}"><details open><summary>{otp}</summary><ol>{lis}</ol>'
           f'</details></nav>')
    return toc + body


# ---------- reveal gating: what states a program's outcome after its prediction row stays covered until it is predicted ----------
ZONE_END = re.compile(r'<h2 id="(?:p\d\d|ex(?:\d|-)[^"]*)"')
HEADING = re.compile(r'<h[23]\b[^>]*>.*?</h[23]>', re.S)


def gate_zones(body, fname):
    """Each program's zone runs from its prediction row to the next program or exercise heading. The content between the
    zone's headings is wrapped in <div class="pgate" data-prog=P>; gate.js covers it until the reader has predicted P for
    ASan and Capstone (or asks to see it), as the memory scenes do. The headings stay outside, so the page's contents
    list works; they are neutral ("06 · On Capstone"), and each old title opens the covered body."""
    out, pos = [], 0
    for m in re.finditer(r'<div class="w wide" data-widget="predict" data-arg="(\d\d-[\w-]+)">', body):
        end_row = body.index('</div></div>', m.end()) + len('</div></div>')
        z = ZONE_END.search(body, end_row)
        zend = z.start() if z else len(body)
        out.append(body[pos:end_row])
        zone, first, k = body[end_row:zend], True, 0
        parts = []
        for h in list(HEADING.finditer(zone)) + [None]:
            seg = zone[k:h.start() if h else len(zone)]
            if seg.strip():
                # a part is wrapped whole: it must open and close as many <div>s as it holds, or the wrapper would cut
                # across another element (a box, a widget) and cover the wrong text
                if len(re.findall(r'<div\b', seg)) != seg.count('</div>'):
                    raise BuildError(f'{fname}: the covered part after {m[1]}\'s row does not nest: {seg.strip()[:80]!r}')
                lead = len(seg) - len(seg.lstrip())
                parts.append(seg[:lead] + f'<div class="pgate" data-prog="{m[1]}"{" data-first" if first else ""}>' + seg[lead:].rstrip() + '</div>\n')
                first = False
            else:
                parts.append(seg)
            if h:
                parts.append(h[0])
                k = h.end()
        out.append(''.join(parts))
        pos = zend
    out.append(body[pos:])
    return ''.join(out)


XGATE = re.compile(r'<!--xgate ([\d,]+)-->(.*?)<!--xgate-end-->', re.S)


def exercise_gates(body, fname, catalog):
    """An exercise that states the outcomes of programs is covered until each of them is predicted (or shown):
    <!--@xgate 04,08,10--> ... <!--@xgate-end--> (in the source) becomes ONE <div class="pgate xgate"
    data-progs="04-...,08-...,10-..."> (the programs in reading order). gate.js opens it once every listed program is
    checked or shown, and its cover names the programs still missing and the chapter each is in; predict_gate.py reads
    data-progs as the programs that cover it."""
    full = {r['program'][:2]: r['program'] for r in catalog}

    def one(m):
        nums = m[1].split(',')
        bad = [n for n in nums if n not in full]
        if bad:
            raise BuildError(f'{fname}: @xgate names no program {bad}')
        inner = m[2]
        if len(re.findall(r'<div\b', inner)) != inner.count('</div>'):
            raise BuildError(f'{fname}: the part @xgate {m[1]} covers does not nest')
        order = [n for n in PROG_PAGE if n in nums]          # PROG_PAGE lists the programs in reading order
        return f'<div class="pgate xgate" data-progs="{",".join(full[n] for n in order)}">' + inner + '</div>'
    body = XGATE.sub(one, body)
    if '<!--xgate' in body:
        raise BuildError(f'{fname}: an @xgate without its @xgate-end, or inside another')
    return body


def gate_zones_selftest():
    """gate_zones must refuse a part that does not nest (here a box that a heading cuts in two)"""
    row = '<div class="w wide" data-widget="predict" data-arg="01-x"><div class="fallback"><p>x</p></div></div>'
    ok = row + '<h3 id="a">A</h3><div class="box"><p>fine</p></div><h2 id="p02">B</h2>'
    bad = row + '<div class="box"><p>half</p><h3 id="a">A</h3><p>other half</p></div><h2 id="p02">B</h2>'
    gate_zones(ok, 'selftest')
    try:
        gate_zones(bad, 'selftest')
    except BuildError:
        return
    raise BuildError('gate_zones selftest: a part that does not nest was not refused')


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


FOOTER = """<p>Every program, record and tool behind these pages is in
<a href="{repo}">github.com/apaznikov/memory-safety-in-hardware</a>. Outputs are copied from recorded runs, never typed.
On these pages the kernel's log prefix is shown as <code>capstone:</code>, the boot script's
<code>EDU_FAULT:&lt;program&gt;:</code> prefix is removed from fault lines, its <code>EDU_EXIT:&lt;program&gt;:N</code>
lines are shown as <code>exit status N</code> and its <code>EDU_BEGIN</code> lines are left out, and ASan reports are
shortened, with process ids and local paths replaced. Excerpts of a record file, shown with its line numbers, keep
their lines as recorded. <a href="{v1}">The first version of this tutorial</a> is kept as it was.
Text and diagrams: <a href="https://creativecommons.org/licenses/by/4.0/">CC BY 4.0</a>; code: MIT
(<a href="{repo}/blob/main/LICENSE">licence</a>).</p>"""


def lang_links(fname):
    """The language switcher and the hreflang alternates for one page."""
    up = '' if LANG == 'en' else '../'
    nav, alt = [], []
    for code, short, name in LANGS:
        href = (up if code == 'en' else up + code + '/') + fname
        cur = ' aria-current="true"' if code == LANG else ''
        nav.append(f'<a href="{href}" lang="{code}" hreflang="{code}" title="{name}" aria-label="{name}"{cur}>{short}</a>')
        alt.append(f'<link rel="alternate" hreflang="{code}" href="{SITE}{"" if code == "en" else code + "/"}{fname}">')
    alt.append(f'<link rel="alternate" hreflang="x-default" href="{SITE}{fname}">')
    # the page's own address at the course's home (it is mirrored on GitHub Pages)
    alt.append(f'<link rel="canonical" href="{SITE}{"" if LANG == "en" else LANG + "/"}{fname}">')
    return ('<nav class="lang-slot" aria-label="Language · Язык">' + ''.join(nav) + '</nav>'), '\n'.join(alt)


# a short inline code with a hyphen in it (a flag, a file name) is never broken at the hyphen: "-" at a line's end and
# "D_FORTIFY_SOURCE=2" on the next read as two things
SHORT_CODE = re.compile(r'<code>([^<\n]{1,24})</code>')


def page_html(i, page, body, lang, strings):
    fname, nav, chap, title, desc = page
    body = SHORT_CODE.sub(lambda m: f'<code class="nw">{m[1]}</code>' if '-' in m[1] else m[0], body)
    # a box's label (Predict, Checkpoint, Think it through, Task 1) names a question: heading navigation stops at it
    body = body.replace('<span class="label">', '<span class="label" role="heading" aria-level="4">')
    PG = pages()
    links = []
    for p in PG:
        if not p[2] and p[0] == 'index.html':
            continue
        aux = '' if p[2] else ' class="aux"'
        cur = ' aria-current="page"' if p[0] == fname else ''
        num = f'<span class="n">{p[2]}</span>' if p[2] and p[2] != '·' else ''   # the lab: in the bar, not numbered
        links.append(f'<a href="{p[0]}"{aux} data-page="{p[0]}"{cur}>{num}{esc(p[1])}'
                     f'<span class="done" aria-hidden="true"></span></a>')
    prev_, next_ = (PG[i - 1] if i > 0 else None), (PG[i + 1] if i + 1 < len(PG) else None)
    pv, nx = bt('previous', 'Previous'), bt('next', 'Next')
    pager = (f'<nav class="pager" aria-label="{bt("pager", "Previous and next")}">'
             + (f'<a class="prev" href="{prev_[0]}"><small>{pv}</small>{esc(prev_[3])}</a>' if prev_ else '<span></span>')
             + (f'<a class="next" href="{next_[0]}"><small>{nx}</small>{esc(next_[3])}</a>' if next_ else '') + '</nav>')
    brand = bt('brand', 'Memory Safety with Hardware Capabilities')
    full_title = title if fname == 'index.html' else f'{title} · {brand}'
    switch, alternates = lang_links(fname)
    up = '' if LANG == 'en' else '../'
    ack = f'<p>{ACK}</p>' if LANG == 'en' else f'<p>{bt("ack", ACK)}</p>\n<p lang="en">{ACK}</p>'
    foot = bt('footer', FOOTER).format(repo=REPO, v1=up + 'v1/index.html')
    s = {k: esc(v) for k, v in strings.items() if isinstance(v, str)}
    h1 = re.search(r'<h1\b([^>]*)>', body)
    target = 'main'
    if h1:
        idm = re.search(r'\bid="([^"]+)"', h1[1])
        target = idm[1] if idm else 'page-title'
        body = body[:h1.start()] + '<h1' + ('' if idm else f' id="{target}"') + h1[1] + ' tabindex="-1">' + body[h1.end():]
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
{alternates}
{alias_script(fname)}<script>document.documentElement.classList.add('js');try{{var t=localStorage.getItem('msih-theme');if(t)document.documentElement.setAttribute('data-theme',t)}}catch(e){{}}</script>
<link rel="preload" href="fonts/{'plex-sans-400.woff2' if LANG == 'en' else 'plex-sans-var-cyr.woff2'}" as="font" type="font/woff2" crossorigin>
<link rel="stylesheet" href="site.css">
</head>
<body data-page="{fname}">
<a class="skip" href="#{target}">{s["skip"]}</a>
<header class="top"><div class="bar">
<a class="brand" href="index.html" aria-label="{esc(brand)}">{LOGO}<span>{esc(brand)}</span></a>
<button class="icon-btn menu-btn" type="button" aria-expanded="false" aria-controls="chapters" aria-label="{s["menu"]}">{ICONS["menu"]}</button>
<nav class="chapters" id="chapters" aria-label="{s["chapters"]}">{''.join(links)}</nav>
<div class="tools">
{switch}
<button class="icon-btn theme-btn" type="button" aria-label="{s["theme_dark"]}" title="{s["theme"]}">{ICONS["sun"]}</button>
</div></div><div class="progress-line" aria-hidden="true"></div></header>
<main id="main"><div class="page">
{body}
{pager}
</div></main>
<footer><div class="wrap">
{ack}
{foot}
{more_courses()}
</div></footer>
<div class="tip" hidden role="tooltip"></div>
<script src="data.js"></script>
<script src="app.js"></script>
</body>
</html>
'''


def alias_script(fname):
    """An id this page no longer has, sent on to its new place (ALIASES); a stub does this for pages that are gone."""
    al = ALIASES.get(fname)
    if not al:
        return ''
    return ('<script>(function(){var m=' + json.dumps(al, separators=(',', ':')) + ';function go(){var h=location.hash.slice(1);'
            'try{h=decodeURIComponent(h)}catch(e){}if(Object.prototype.hasOwnProperty.call(m,h))location.replace(m[h]);}'
            'go();window.addEventListener("hashchange",go);})();</script>\n')


def svg_text(svg, name):
    """A diagram in the language being built: each <text> label is looked up by its English text in _svg."""
    if LANG == 'en':
        return svg
    table = SVG_T

    def one(m):
        label = m[2]
        if not label.strip() or not re.search(r'[A-Za-z]{2}', label):
            return m[0]
        if label not in table:
            raise BuildError(f'i18n/{LANG}.json: _svg has no translation for {label!r} (svg/{name}.svg)')
        return m[1] + table[label] + m[3]
    svg = re.sub(r'(<(?:text|tspan)\b[^>]*>)([^<]*)(</(?:text|tspan)>)', one, svg)
    for tag, key in (('title', f'title:{name}'), ('figcaption', f'caption:{name}')):
        if f'<{tag}' in svg:
            if key not in table:
                raise BuildError(f'i18n/{LANG}.json: _svg has no {key!r}')
            svg, n = re.subn(rf'(<{tag}\b[^>]*>).*?(</{tag}>)', lambda m: m[1] + table[key] + m[2], svg, count=1, flags=re.S)
    return svg


SVG_T = {}
CYR = 'U+0301, U+0400-045F, U+0490-0491, U+04B0-04B1, U+2116'
LATIN = ('U+0000-00FF, U+0131, U+0152-0153, U+02BB-02BC, U+02C6, U+02DA, U+02DC, U+0304, U+0308, U+0329, U+2000-206F, '
         'U+20AC, U+2122, U+2191, U+2193, U+2212, U+2215, U+FEFF, U+FFFD')


def site_css(lang):
    """site.css for one language. English is the file as written. A Cyrillic page has no Space Grotesk (it has no
    Cyrillic), so every heading and label uses IBM Plex Sans, drawn from variable fonts that cover both scripts."""
    css = (HERE / 'css' / 'site.css').read_text(encoding='utf-8')
    if lang == 'en':
        return css
    ff = '@font-face {{ font-family: "{fam}"; font-weight: {w};{it} font-display: swap; src: url(fonts/{f}) format("woff2"); unicode-range: {r}; }}'
    swaps = [
        (r'@font-face \{ font-family: "Space Grotesk";[^\n]*\n', ''),
        (r'@font-face \{ font-family: "IBM Plex Sans"; font-weight: 400; font-display[^\n]*\n',
         ff.format(fam='IBM Plex Sans', w='100 700', it='', f='plex-sans-var-latin.woff2', r=LATIN) + '\n'
         + ff.format(fam='IBM Plex Sans', w='100 700', it='', f='plex-sans-var-cyr.woff2', r=CYR) + '\n'),
        (r'(@font-face \{ font-family: "IBM Plex Sans"; font-weight: 400; font-style: italic;[^\n]*\n)',
         lambda m: m[1] + ff.format(fam='IBM Plex Sans', w='400', it=' font-style: italic;', f='plex-sans-400i-cyr.woff2', r=CYR) + '\n'),
        (r'@font-face \{ font-family: "IBM Plex Sans"; font-weight: 600;[^\n]*\n', ''),
        (r'(@font-face \{ font-family: "JetBrains Mono"; font-weight: 700;[^\n]*\n)',
         lambda m: m[1] + ff.format(fam='JetBrains Mono', w='400 800', it='', f='jbmono-var-cyr.woff2', r=CYR) + '\n'),
    ]
    for pat, rep in swaps:
        css, n = re.subn(pat, rep, css)
        if n < 1:
            raise BuildError(f'site_css({lang}): no match for {pat[:50]!r}')
    css = css.replace('"Space Grotesk"', '"IBM Plex Sans"')
    if 'Space Grotesk' in css:
        raise BuildError(f'site_css({lang}): Space Grotesk left')
    return css


# ---------- glossary links ----------
GLOSSARY_TERMS = {  # id: (English pattern, Russian pattern); the first mention on each page links to the glossary
    'capability': (r'capabilit(?:y|ies)', r'мандат(?:ы|а|у|ом|е|ов|ам|ами|ах)?'),
    'bounds': (r'bounds', r'границ(?:ы|ам|ами|ах)'),
    'lifetime': (r'lifetimes?', r'врем(?:я|ени|енем)_жизни'),
    'revoke': (r'revo(?:ked|kes|ke|cation)', r'(?:отзыв(?:а|у|ом|е)?|отозван\w*)'),
    'tag': (r'(?<!4-bit\s)tag', r'(?<!4-битный\s)(?<!4-битным\s)тег(?:а|у|ом|е)?'),   # not MTE's 4-bit tag
    'provenance': (r'provenance', r'происхождени\w+_указател\w+'),
    'shadow': (r'shadow_memory', r'тенев\w+_памят\w+'),
    'redzone': (r'redzones?', r'красн\w+_зон\w*'),
    'quarantine': (r'quarantine', r'карантин\w*'),
    'poisoned': (r'poisoned', r'отравлен\w*'),
    'stack-protector': (r'stack_protector', r'защит\w+_стека'),
    'tcache': (r'tcache', r'tcache'),
    'link-address': (r'link_address', r'адрес\w*_компоновки'),
    'control': (r'control_program', r'контрольн\w+_программ\w*'),
    'fpga': (r'FPGA_board', r'FPGA-плат\w*'),
    'qemu': (r'QEMU', r'QEMU'),
    'asan': (r'AddressSanitizer', r'AddressSanitizer'),
    'fault-line': (r'fault_lines?', r'строк\w+_исключени\w+'),
    'dangling': (r'dangling_pointers?', r'висяч\w+_указател\w+'),
    'exploit': (r'exploits?', r'эксплойт\w*'),
    'allocator': (r'allocators?', r'аллокатор\w*'),
    'stack-frame': (r'stack_frames?', r'кадр\w*_стека'),
    'return-address': (r'return_address(?:es)?', r'адрес\w*_возврата'),
    'prereg': (r'pre-registration', r'предварительн\w+_регистраци\w+'),
    'glibc': (r'glibc', r'glibc'),
    'cheri': (r'CHERI', r'CHERI'),
    'heap': (r'heap', r'куч(?:а|и|е|у|ей)'),
}
GLOSS_PAGE_SKIP = {'intro.html': {'tag'}}   # the page's first "tag" is Arm MTE's memory tag (the defences table), not a capability's
GLOSS_SKIP = ('a', 'code', 'pre', 'script', 'style', 'button', 'summary', 'svg', 'h1', 'h2', 'h3', 'h4', 'label', 'dt',
              'th', 'textarea', 'kbd', 'samp', 'figcaption', 'title')


def link_glossary(html, lang, fname):
    """Link the first mention of each glossary term on a page (not in headings, code, links or widgets' labels)."""
    if fname == 'glossary.html':
        return html
    pats = {gid: re.compile(r'(?<![\w\-])(' + (en if lang == 'en' else ru).replace('_', r'[  \n]+') + r')(?![\w\-])',
                            re.I if lang == 'en' else 0)
            for gid, (en, ru) in GLOSSARY_TERMS.items()}
    done, out, skip = set(GLOSS_PAGE_SKIP.get(fname, ())), [], []
    for part in re.split(r'(<[^>]+>)', html):
        if part.startswith('<'):
            m = re.match(r'<(/?)([a-zA-Z0-9]+)', part)
            if m and m.group(2).lower() in GLOSS_SKIP and not part.endswith('/>'):
                if m.group(1):
                    if m.group(2).lower() in skip:
                        while skip and skip.pop() != m.group(2).lower():
                            pass
                else:
                    skip.append(m.group(2).lower())
            out.append(part)
            continue
        if skip or not part.strip():
            out.append(part)
            continue
        res, rest = [], part
        while True:   # the earliest remaining term first; search only the text after the link just made
            hits = [(mm.start(), gid, mm) for gid, pat in pats.items() if gid not in done for mm in [pat.search(rest)] if mm]
            if not hits:
                break
            _, gid, mm = min(hits, key=lambda h: h[0])
            res.append(rest[:mm.start()] + f'<a class="gl" href="glossary.html#{gid}">{mm.group(1)}</a>')
            rest = rest[mm.end():]
            done.add(gid)
        out.append(''.join(res) + rest)
    return ''.join(out)


# ---------- Russian typography ----------
RU_SHORT = r'(?:в|к|с|у|о|и|а|я|но|не|ни|на|по|до|за|из|от|об|во|со|ко|же|ли|бы)'
RU_UNIT = r'(?:байт(?:а|ов)?|бит(?:а|ов)?|Б|КБ|МБ|ГБ|КиБ|МиБ|ГиБ|нс|мкс|мс|минут[аы]?|мин|с|ч|%)'
RU_NUMBERED = r'(?:глав[а-яё]*|программ[а-яё]*|упражнени[а-яё]*|строк[а-яё]*|шаг[а-яё]*|прогон[а-яё]*)'   # «главе 6», «программы 01»
RU_SKIP = ('pre', 'code', 'script', 'style', 'textarea', 'kbd', 'samp')


def ru_text(t):
    """Non-breaking spaces in Russian running text: after a short preposition or conjunction, before a dash, and between
    a number and its unit, and between a counted word and its number, so a line never ends on «в» or «главе», or starts
    with «—», «байт» or «6». t is one text node: a short word at its end is followed by an inline tag («в <code>»), so it
    binds too ($); a placeholder «{n} Б» binds like a number."""
    # a stress mark (U+0301) is part of the word before it: the «я» of «Временна́я» is not the pronoun
    t = re.sub(rf'(?<![\w\-.\u0301])({RU_SHORT})[ \n]+(?=\S|$)', '\\1\u00a0', t, flags=re.I)
    t = re.sub(r'[ \n]+—', '\u00a0—', t)
    t = re.sub(rf'(\d|\}})[ \n]+({RU_UNIT})(?![\w])', '\\1\u00a0\\2', t)
    t = re.sub(rf'(?<![\w\-])({RU_NUMBERED})[ \n]+(?=\d|$)', '\\1\u00a0', t, flags=re.I)
    return t


def ru_typography(html):
    """ru_text on every text node outside code, logs, scripts and form fields; tags and attributes are left alone.
    Code and logs are English: a <pre>, and a <code> whose text has no Cyrillic, get lang="en", so a Russian voice
    does not read C with Russian phonetics."""
    html = re.sub(r'<pre\b(?![^>]*\blang=)', '<pre lang="en"', html)
    html = re.sub(r'<code\b(?![^>]*\blang=)([^>]*)>(?![^<]*[А-Яа-яЁё])', r'<code lang="en"\1>', html)
    out, skip = [], []
    for part in re.split(r'(<[^>]+>)', html):
        if part.startswith('<'):
            m = re.match(r'<(/?)([a-zA-Z0-9]+)', part)
            if m and m.group(2).lower() in RU_SKIP and not part.endswith('/>'):
                if m.group(1):
                    if skip and skip[-1] == m.group(2).lower():
                        skip.pop()
                else:
                    skip.append(m.group(2).lower())
            out.append(part)
        else:
            out.append(part if skip else ru_text(part))
    return ''.join(out)


def load_strings(lang):
    strings = json.loads((HERE / 'i18n' / f'{lang}.json').read_text(encoding='utf-8'))
    build_strings = strings.pop('_build', {})
    svg_t = strings.pop('_svg', {})
    catalog = strings.pop('_catalog', {})
    if lang == 'ru':   # nested tables: program titles reach the widgets through data.js, labels the diagrams
        svg_t = {k: ru_text(v) if isinstance(v, str) else v for k, v in svg_t.items()}
        catalog = {k: ru_typography(v) if isinstance(v, str) else v for k, v in catalog.items()}
    if lang != 'en':
        en = json.loads((HERE / 'i18n' / 'en.json').read_text(encoding='utf-8'))
        missing = [k for k in en if not k.startswith('_') and k not in strings]
        if missing:
            raise BuildError(f'i18n/{lang}.json lacks {len(missing)} keys of en.json: {missing[:8]}')
    return strings, build_strings, svg_t, catalog


def english_ids(data):
    """The heading ids of every English page, by position (a translated page reuses them)."""
    global LANG
    saved, LANG = LANG, 'en'
    try:
        sc = scenarios.build(data, 'en')
        ids = {}
        QUIZ_SEEN.clear()
        for page in PAGES:
            got = []
            rb = render_body(with_goals(page[0], (HERE / 'pages' / 'en' / page[0]).read_text(encoding='utf-8')), data, sc)
            collect_quizzes(page[0], rb)
            add_toc(rb, page[0], collect=got)
            ids[page[0]] = got
        return ids
    finally:
        QUIZ_SEEN.clear()
        LANG = saved


def build(lang, run, dev, pending=False):
    global DEV, LANG, BT, SVG_T
    DEV = dev
    QUIZ_SEEN.clear()
    data = D.load(run)
    if not data['board'] and not (dev or pending):
        raise BuildError(f'{run}: no board record (use --pending to publish with the FPGA run marked pending)')
    compared = machine_gate(data)
    objectives_check()
    strings, BT, SVG_T, catalog = load_strings(lang)
    ids = english_ids(data) if lang != 'en' else None
    LANG = lang
    if lang != 'en':
        gaps = [r['program'] for r in data['catalog'] if r['program'] not in catalog]
        if gaps:
            raise BuildError(f'i18n/{lang}.json: _catalog has no title for {gaps}')
        data = dict(data, catalog=[dict(r, title=catalog[r['program']]) for r in data['catalog']])
    sc = scenarios.build(data, lang)
    if lang == 'ru':   # the replays' narrations and object labels are prose; outcomes, sources and bytes are records
        for one in sc.values():
            for st in one.get('steps', []):
                if isinstance(st.get('text'), str):
                    st['text'] = ru_typography(st['text'])
            for o in one.get('objects', []):
                if isinstance(o.get('label'), str):
                    o['label'] = ru_text(o['label'])
    out = OUT if lang == 'en' else OUT / lang
    out.mkdir(parents=True, exist_ok=True)
    (out / 'fonts').mkdir(exist_ok=True)
    css = site_css(lang)
    used = set(re.findall(r'url\(fonts/([^)]+)\)', css))
    for f in (HERE / 'fonts').iterdir():
        if f.name in used or f.suffix == '.txt':
            shutil.copy2(f, out / 'fonts' / f.name)
    missing = [u for u in used if not (out / 'fonts' / u).exists()]
    if missing:
        raise BuildError(f'site.css names fonts that do not exist: {missing}')
    (out / 'site.css').write_text(css, encoding='utf-8')
    (out / 'img').mkdir(exist_ok=True)          # pictures the pages name (the author's portrait)
    for f in (HERE / 'img').iterdir():
        shutil.copy2(f, out / 'img' / f.name)
    js = []
    for n in JS_ORDER:
        p = HERE / 'js' / f'{n}.js'
        if not p.exists():
            raise BuildError(f'missing js/{n}.js')
        js.append(f'/* ---- {n}.js ---- */\n' + p.read_text(encoding='utf-8'))
    (out / 'app.js').write_text('\n'.join(js), encoding='utf-8')
    public = {k: data[k] for k in ('run', 'link_address', 'sources', 'catalog', 'qemu', 'qemu_raw', 'board', 'board_raw', 'x86', 'asan',
                                   'cost', 'cost_env', 'x86_env', 'sites', 'expected', 'asm', 'board_summary', 'fault_insns', 'fixed_summary')}
    public['sources_html'] = {k: H.c(v.rstrip('\n')) for k, v in data['sources'].items()}
    public['scenarios'] = sc
    public['emu'] = emu_public(data, lang)
    public['matrix'] = matrix(data)
    public['machine'] = {'presets': [{'program': p['program'], 'code': p['code']} for p in MM.PRESETS]}
    public['scenes'] = SC.public(data)   # the memory scenes: every record against the model (fails the build)
    public['prog_page'] = PROG_PAGE      # where each program's story is (program links, replays, the prediction rows)
    public['moved'] = MOVED              # old page#anchor -> new (the redirect stubs, and resume.js's one-time migration)
    public['aliases'] = ALIASES          # ids a page still there has lost (renumbered exercises): saved reading places follow them
    public['i18n'] = {k: ru_typography(v) if lang == 'ru' and isinstance(v, str) else v for k, v in strings.items()}
    rendered, public['pages'] = [], []
    for i, page in enumerate(pages()):
        src = HERE / 'pages' / lang / page[0]
        if not src.exists():
            raise BuildError(f'missing pages/{lang}/{page[0]}')
        secs = []
        rb = render_body(with_goals(page[0], src.read_text(encoding='utf-8')), data, sc)
        collect_quizzes(page[0], rb)
        body = add_toc(link_programs(rb, page[0], data['catalog']),
                       page[0], ids[page[0]] if ids else None, sections=secs)
        body = exercise_gates(gate_zones(body, page[0]), page[0], data['catalog'])
        quiz_opens(body)
        html = page_html(i, page, link_glossary(body, lang, page[0]), lang, strings)
        rendered.append((page[0], ru_typography(html) if lang == 'ru' else html))
        # the start page's "Continue" button names another page's section: every page's headings, in this language
        public['pages'].append({'file': page[0], 'chapter': page[2], 'title': ru_typography(page[3]) if lang == 'ru' else page[3],
                                'sections': [[h, ru_typography(l) if lang == 'ru' else l] for h, l in secs]})
    (out / 'data.js').write_text('window.EDU=' + json.dumps(public, separators=(',', ':')) + ';\n', encoding='utf-8')
    (out / '.nojekyll').write_text('')
    for fname, html in rendered:
        (out / fname).write_text(html, encoding='utf-8')
    probs, n_ref, n_link = [], 0, 0
    for fname, html in rendered:
        a, b, c = chapter_refs(html, lang, fname)
        probs += a; n_ref += b; n_link += c
    for k, v in sorted(strings.items()):
        if isinstance(v, str):
            a, b, c = chapter_refs(v, lang, f'i18n:{k}')
            probs += a; n_ref += b; n_link += c
    if probs:
        raise BuildError('chapter references:\n  ' + '\n  '.join(probs))
    n_stub = write_moved(out, rendered, public['pages'])
    n_pf = predict_first_gate(lang)
    print(f'built {len(PAGES)} pages ({lang}) from {run} into {out.relative_to(ROOT)}; machine model agrees with '
          f'{compared} recorded outcomes; chapter references: {n_ref} checked, {n_link} links to a chapter; '
          f'{n_stub} old pages redirect {sum(len(v) for v in MOVED.values())} anchors; predict first: {n_pf} outcome statements, none before its prediction'
          + ('' if data['board'] else (' (FPGA run pending)' if pending else ' (DEV PREVIEW: no board record)')))


# Every id the published old pages had (read from the history of main's docs/, every version since the first): a
# redirect must cover each, or the build fails. ALIASES covers ids a page that still exists has lost.
PUBLISHED_IDS = json.loads((HERE / 'published_ids.json').read_text(encoding='utf-8'))
ALIASES = {'intro.html': {'needs': 'index.html#before',   # the old Chapter 0's "What you need" is the start page's "Before you start"
                          # the run diagram moved with the grading to Chapter 5's "How the runs were graded" (round 7)
                          'rp-t': 'compared.html#rp-t', 'arr2': 'compared.html#arr2'},
           # the exercises, renumbered in reading order on 16 December 2026 (old 3 -> 1, 1 -> 2, 2 -> 3)
           'spatial.html': {'ex3': 'spatial.html#ex1'}, 'non-linear.html': {'ex1': 'non-linear.html#ex2'},
           # round 7: the question renamed when its text changed; the published instructors' page linked the old id
           'integrity.html': {'quiz-q-hw-cause': 'integrity.html#quiz-q-int-cause'},
           'temporal.html': {'ex1-more': 'temporal.html#ex2-more', 'ex2': 'temporal.html#ex3'}}


def moved_complete():
    """Every published id of a page that is now a stub has a redirect; every published id of a page that still exists
    is on it again, or has an alias (checked after the build, in write_moved)."""
    missing = [f'{page}#{i}' for page, ids in PUBLISHED_IDS.items() if page in MOVED for i in ids if i not in MOVED[page]]
    if missing:
        raise BuildError('published anchors with no redirect: ' + ', '.join(missing))


def write_moved(out, rendered, pages_):
    """A stub for each page that the strand chapters replaced: a script sends each #anchor the old page had to its new
    place (MOVED), and without JavaScript the list of new places is shown. Every target must exist."""
    ids = {f: set(re.findall(r'\sid="([^"]+)"', h)) for f, h in rendered}
    labels = {p['file']: (p['title'], dict(map(tuple, p['sections']))) for p in pages_}
    bad = []
    for old, m in MOVED.items():
        if old in ids:
            raise BuildError(f'{old} is both a page and a moved page')
        if '' not in m:
            raise BuildError(f'MOVED[{old!r}] has no default')
        for a, to in m.items():
            page, _, frag = to.partition('#')
            if page not in ids or (frag and frag not in ids[page]):
                bad.append(f'{old}#{a} -> {to}')
    for page, al in ALIASES.items():
        for a, to in al.items():
            pg, _, frag = to.partition('#')
            if a in ids.get(page, set()) or pg not in ids or (frag and frag not in ids[pg]):
                bad.append(f'alias {page}#{a} -> {to}')
    for page, pub in PUBLISHED_IDS.items():
        if page in ids:
            bad += [f'{page}#{i} (published, now gone, no alias)' for i in pub if i not in ids[page] and i not in ALIASES.get(page, {})]
    if bad:
        raise BuildError('moved anchors whose target does not exist: ' + ', '.join(bad))
    for old, m in MOVED.items():
        default = m['']
        items = ''
        for a, to in m.items():
            page, _, frag = to.partition('#')
            title, secs = labels[page]
            where = title + (' · ' + secs[frag] if frag in secs else '')
            items += f'<li><a href="{to}">{esc(where)}</a>{" (#" + esc(a) + ")" if a else ""}</li>'
        html = (f'<!doctype html>\n<html lang="{LANG}">\n<head>\n<meta charset="utf-8">\n'
                f'<meta name="viewport" content="width=device-width, initial-scale=1">\n<meta name="robots" content="noindex">\n'
                f'<title>{esc(bt("moved_title", "This page has moved"))}</title>\n'
                f'<link rel="canonical" href="{SITE}{"" if LANG == "en" else LANG + "/"}{default.split("#")[0]}">\n'
                f'<link rel="stylesheet" href="site.css">\n'
                f'<script>(function(){{var m={json.dumps(m, separators=(",", ":"))};'
                f'var h=location.hash.slice(1);try{{h=decodeURIComponent(h)}}catch(e){{}}'
                f'location.replace(Object.prototype.hasOwnProperty.call(m,h)?m[h]:m[""]);}})();</script>\n'
                f'</head>\n<body data-moved="{old}">\n<main id="main"><div class="page">\n'
                f'<h1>{esc(bt("moved_title", "This page has moved"))}</h1>\n'
                f'<p>{bt("moved_text", "The chapters are now arranged by kind of memory error. This page is now <a href={to}>{where}</a>.").format(to=chr(34) + default + chr(34), where=esc(labels[default.split("#")[0]][0]))}</p>\n'
                f'<noscript><p>{bt("moved_list", "Each part of the old page, and where it is now:")}</p><ul>{items}</ul></noscript>\n'
                f'</div></main>\n</body>\n</html>\n')
        (out / old).write_text(html, encoding='utf-8')
    return len(MOVED)


BANNED = [('sub' + 'let', 'the kernel prefix'), ('/mnt/', 'a local path'), ('/home/', 'a local path'),
          ('alex' + 'ey', 'a username'), ('<!--@', 'an unresolved directive'), ('trap' + 'k', 'a work directory')]


def audit_output(out):
    """Refuse to publish text that must never appear on the site (in any letter case), in every file the build would
    publish, read as bytes (pages, scripts, styles, data, licence texts, fonts, images). docs/v1/ is the first version,
    kept as it was, and is not read."""
    n = 0
    for f in sorted(out.rglob('*')):
        if not f.is_file() or 'v1' in f.relative_to(out).parts[:1]:
            continue
        n += 1
        b = f.read_bytes()
        # the author's name on the start page (the lead's decision, 2026-12-15) is the one allowed use of the word
        b = re.sub(re.escape(AUTHOR_NAME.encode()), b'', b, flags=re.I)
        for word, what in BANNED:
            w = word.encode()
            # names in any letter case; paths as written (a URL such as chromium.org/Home/ is not a local path)
            if w in (b if word.startswith('/') else b.lower()):
                raise BuildError(f'{f.relative_to(out)} contains {what} ({word!r})')
    return n


# ---------- the in-browser emulator: its script and the recorded images it runs ----------
EMU_RUNS = ['runs/2026-12-15', 'runs/2026-12-15-overread']   # each run's images/ holds the .dom files that ran in it


def emu_images():
    """{name: path} of every committed image, each checked against its run's SHA256SUMS.overlay."""
    out = {}
    for run in EMU_RUNS:
        sums = {}
        for l in (ROOT / run / 'SHA256SUMS.overlay').read_text().splitlines():
            h, _, n = l.partition('  ')
            sums[n.strip()] = h
        imgs = sorted((ROOT / run / 'images').glob('*.dom'))
        if not imgs:
            raise BuildError(f'{run}/images has no .dom images')
        for f in imgs:
            if sums.get(f.name) != hashlib.sha256(f.read_bytes()).hexdigest():
                raise BuildError(f'{run}/images/{f.name}: sha256 differs from {run}/SHA256SUMS.overlay')
            out.setdefault(f.stem, f)
    return out


def publish_previews():
    """preview/<design>/ (alternative designs for the lead to judge) is copied to docs/preview/ as it is."""
    src, dst = ROOT / 'preview', OUT / 'preview'
    if dst.exists():
        shutil.rmtree(dst)
    if src.is_dir():
        shutil.copytree(src, dst)


def publish_emu():
    """docs/emu/: emu.js (the Web Worker) and the images. One copy serves both languages."""
    imgs = emu_images()   # every image's checksum first: a bad image stops the build before anything is removed
    d = OUT / 'emu'
    if d.exists():
        shutil.rmtree(d)
    d.mkdir(parents=True)
    for name, f in imgs.items():
        shutil.copyfile(f, d / f.name)
    shutil.copyfile(HERE / 'js' / 'emu.js', d / 'emu.js')
    # the images link musl statically; its MIT licence asks for its notice beside every copy
    lic = ROOT / EMU_RUNS[0] / 'images' / 'COPYRIGHT-musl'
    if not lic.is_file():
        raise BuildError(f'{lic.relative_to(ROOT)} is missing: the images carry musl, whose licence must ship with them')
    shutil.copyfile(lic, d / 'COPYRIGHT-musl.txt')
    return imgs


EMU_ARG_LABEL = {'01-heap-overflow': 'emu_arg_count', '02-stack-overflow': 'emu_arg_name', '02-stack-overflow-fixed': 'emu_arg_name'}
EMU_ONLY_AFTER = {'11-over-read'}   # Exercise 1's program (read past the end): offered only inside its answer fold, never in Lab 2's panel


def emu_public(data, lang):
    """EDU.emu: the panel's programs (the ten and their fixed versions, as recorded in this run), the argument each one
    reads (from its source: argc > 1 ? ... argv[1] : DEFAULT), and each image's QEMU record, for the "matches the
    record" line."""
    args = {}
    for name, src in data['sources'].items():
        if 'argv[1]' not in src:
            continue
        m = re.search(r'argc > 1 \? (?:\(\w+\)atoi\()?argv\[1\]\)? : ("[^"]*"|\d+);', src)
        if not m or name not in EMU_ARG_LABEL:
            raise BuildError(f'programs/{name}.c reads argv[1]: give it a label in EMU_ARG_LABEL and a default the build can read')
        args[name] = {'label': EMU_ARG_LABEL[name], 'default': m[1].strip('"')}
    if set(args) != set(EMU_ARG_LABEL):
        raise BuildError(f'EMU_ARG_LABEL names programs that read no argument: {sorted(set(EMU_ARG_LABEL) - set(args))}')
    records = {}
    for run in EMU_RUNS:
        q = D.parse_capstone_run(f'{run}/qemu.result-lines.txt')
        for name, p in q['programs'].items():
            records[name] = {'rc': p['rc'], 'edu': [l for l in (p['ready'], p['survived'], p['ok']) if l], 'src': p['src'],
                             'faults': [{'cause': f['cause'], 'offset': f['offset'], 'address': f['address']} for f in p['faults']]}
    imgs = emu_images()
    progs = sorted(n for n in data['qemu']['programs'] if not n.endswith('-fixed'))
    progs += sorted(n for n in data['qemu']['programs'] if n.endswith('-fixed'))
    lost = [n for n in progs + sorted(EMU_ONLY_AFTER) if n not in imgs or n not in records]
    if lost or EMU_ONLY_AFTER & set(progs):
        raise BuildError(f'emulator: no image or no record for {lost}, or a program offered too early')
    return {'dir': '' if lang == 'en' else '../', 'programs': progs, 'args': args, 'records': records}


def gate_python():
    py = os.environ.get('EMU_GATE_PYTHON')
    if not py:
        try:
            import playwright  # noqa: F401
            py = sys.executable
        except ImportError:
            py = os.path.expanduser('~/.venvs/shots/bin/python')
    if not Path(py).exists():
        raise BuildError(f'no Python with Playwright ({py}); set EMU_GATE_PYTHON')
    return py


def run_gate(what, args, py=None):
    """Run a gate script; its exit status decides, and a gate that fails to start fails the build."""
    r = subprocess.run([py or sys.executable] + [str(a) for a in args], capture_output=True, text=True)
    out = (r.stdout + r.stderr).strip()
    if r.returncode != 0:
        raise BuildError(f'{what} (exit {r.returncode}):\n' + out[-3000:])
    return out.split('\n')[-1]


def same_program_refs():
    """Every page must cite the same programs in both languages: a page that names program 10 in English and never in
    Russian is a translation that lost a fact. Counts differ legitimately (a Russian sentence may say «в 05 и 06» where
    the English links "programs 05 and 06"), so the check compares which programs a page cites, not how often."""
    out = OUT

    def cited(f):
        t = re.sub(r'<(script|style|pre)[^>]*>.*?</\1>', '', f.read_text(encoding='utf-8'), flags=re.S)
        return set(re.findall(r'#p(\d\d)"', t)) | set(re.findall(r'(?<![\w.:/#-])(0[1-9]|10)(?![\w.:/-])', re.sub(r'<[^>]+>', ' ', t)))
    bad = []
    for en in sorted(out.glob('*.html')):
        ru = out / 'ru' / en.name
        if en.name in MOVED:
            continue
        if ru.exists():
            a, b = cited(en), cited(ru)
            if a != b:
                bad.append(f'{en.name}: only in English {sorted(a - b)}, only in Russian {sorted(b - a)}')
    if bad:
        raise BuildError('the languages cite different programs: ' + '; '.join(bad))


def main():
    """Build into .docs-build/ (a copy of docs/, so a language not built and docs/v1/ stay as they are), run every gate
    on it, and only then put it in place of docs/. A build that fails leaves docs/ exactly as it was."""
    global OUT
    ap = argparse.ArgumentParser()
    ap.add_argument('--lang', default='en,ru', help='comma-separated; en goes to docs/, any other to docs/<lang>/')
    ap.add_argument('--run', default='runs/2026-12-15')
    ap.add_argument('--dev', action='store_true')
    ap.add_argument('--pending', action='store_true', help='publish before the board record exists: FPGA marked pending')
    a = ap.parse_args()
    langs = a.lang.split(',')
    final, tmp, prev = ROOT / 'docs', ROOT / '.docs-build', ROOT / '.docs-prev'
    if not final.exists() and prev.exists():   # a run stopped between its two renames: the last good site is put back
        os.rename(prev, final)
    try:
        chapter_refs_selftest()
        gate_zones_selftest()
        predict_first_selftest()
        moved_complete()
        for d in (tmp, prev):
            if d.exists():
                shutil.rmtree(d)
        shutil.copytree(final, tmp, symlinks=True)
        OUT = tmp
        publish_emu()
        publish_previews()
        for lang in langs:
            build(lang, a.run, a.dev, a.pending)
        if {'en', 'ru'} <= set(langs):
            same_program_refs()
        n_files = audit_output(OUT)
        py = gate_python()
        print(f'audit: {n_files} files read as bytes, nothing that must not be published')
        print(run_gate('link check', [HERE / 'link_check.py', OUT]))
        print(run_gate('emulator gate', [HERE / 'emu_gate.py', OUT], py))
        print(run_gate('machine gate', [HERE / 'machine_gate.py', OUT], py))
        print(run_gate('predict gate', [HERE / 'predict_gate.py', OUT, '--langs', ','.join(langs)], py))
    except (BuildError, D.RecordError, scenarios.ScenarioError, SC.SceneError, OSError, KeyError) as e:
        print(f'build failed: {type(e).__name__}: {e}', file=sys.stderr)
        print('docs/ is unchanged; the failed build is in .docs-build/', file=sys.stderr)
        return 1
    os.rename(final, prev)
    os.rename(tmp, final)
    shutil.rmtree(prev)
    print('docs/ replaced by the build that passed every gate')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
