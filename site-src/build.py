#!/usr/bin/env python3
"""build.py: render the tutorial site from site-src/*.html into site/.

Every program listing and every output shown on the site is read from the repository, never typed by hand:
  {{src:NAME.c}}            the program source, from programs/
  {{qemu:PROGRAM}}          that program's lines from the QEMU twin's result lines (runs/<date>/qemu-twin*.txt)
  {{board:PROGRAM}}         that program's lines from the board's result lines (runs/<date>/board.result-lines.txt);
                            while the board run is pending, a "pending" note
  {{asan:PROGRAM}}          the first lines of the AddressSanitizer report (runs/<date>/asan-x86/PROGRAM.txt)
  {{file:PATH}}             a file under memsafety/, verbatim (e.g. the grader's output)
  {{status:PROGRAM}}        a status tag from the board run (caught / completed / pending)
A placeholder that cannot be resolved is an error: the build stops instead of shipping an empty box.
"""
import html
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent          # capstone/edu/memsafety
SRC, OUT = ROOT / 'site-src', ROOT / 'site'
RUN = ROOT / 'runs/2026-12-09'
REPO = 'https://github.com/project-starch/llvm-capstone/blob/edu/memsafety-site/capstone/edu/memsafety'

PAGES = [  # file, nav label, title
    ('index.html', 'Start', 'Memory safety in hardware'),
    ('bugs.html', '1 · The bugs', 'The bugs'),
    ('under-the-hood.html', '2 · Under the hood', 'Under the hood'),
    ('hardware.html', '3 · Hardware', 'Hardware enforcement'),
    ('asan.html', '4 · ASan', 'A software comparison'),
    ('exercises.html', '5 · Exercises', 'Exercises'),
    ('instructors.html', 'Instructors', 'For instructors'),
]

ACK = ('This material was developed with the help of AI tools (Claude); '
       'we thank the School of Computing, NUS for enabling access to them.')


def lines_for(path, prog):
    text = path.read_text(errors='replace').replace('\r', '')
    keep, inside = [], False
    for line in text.splitlines():
        if line.startswith(f'EDU_BEGIN:{prog}') and line.strip() == f'EDU_BEGIN:{prog}':
            inside = True
            continue
        if inside and (line.startswith('EDU_BEGIN:') or line.startswith('EDU_DONE')):
            break
        if inside:
            # the kernel's fault record, without the boot script's EDU_FAULT:<prog>: prefix; skipped when the console
            # already printed the same kernel line (on the board it is spliced into the program's own line)
            if line.startswith(f'EDU_FAULT:{prog}:'):
                rec = line.split(': ', 1)[1]
                if any(rec[:60] in k for k in keep):
                    continue
                keep.append(rec)
            else:
                keep.append(line)
    if not keep:
        raise SystemExit(f'no lines for {prog} in {path}')
    return keep


def pre(lines, highlight=r'fault cause=|EDU_EXIT:\S+:139|EDU_SURVIVED|ERROR: AddressSanitizer'):
    out = []
    for line in lines:
        line = line.replace('sublet: ', 'capstone: ')   # the kernel's log prefix, shown as capstone: (see footer)
        esc = html.escape(line)
        out.append(f'<span class="hl">{esc}</span>' if re.search(highlight, line) else esc)
    return '<pre class="log">' + '\n'.join(out) + '</pre>'


def twin_file(prog):
    for f in sorted(RUN.glob('qemu-twin*.result-lines.txt')):
        if f'EDU_BEGIN:{prog}\n' in f.read_text().replace('\r', ''):
            return f
    raise SystemExit(f'{prog}: no QEMU twin record')


def board_file():
    f = RUN / 'board.result-lines.txt'
    return f if f.exists() else None


def render(match):
    kind, arg = match[1], match[2]
    if kind == 'src':
        p = ROOT / 'programs' / arg
        body = html.escape(p.read_text())
        body = re.sub(r'(/\*.*?\*/)', r'<span class="c">\1</span>', body, flags=re.S)
        return (f'<pre>{body}</pre><p class="small"><a href="{REPO}/programs/{arg}">{arg}</a></p>')
    if kind == 'qemu':
        return pre(lines_for(twin_file(arg), arg))
    if kind == 'board':
        b = board_file()
        if b is None or f'EDU_BEGIN:{arg}' not in b.read_text():
            return ('<div class="box think"><span class="label">Board run pending</span>'
                    '<p>The FPGA run of this program is scheduled; its output appears here once the board has '
                    'run it.</p></div>')
        return pre(lines_for(b, arg))
    if kind == 'asan':
        t = (RUN / 'asan-x86' / f'{arg}.txt').read_text(errors='replace').splitlines()
        t = [l for l in t if l.strip() and not set(l.strip()) <= {'='}]
        cut = next((i for i, l in enumerate(t) if l.strip().startswith('#0')), 6)
        t = t[:cut + 1]
        if not t:
            raise SystemExit(f'empty ASan record for {arg}')
        return pre(t)
    if kind == 'file':
        return pre((ROOT / arg).read_text().splitlines(), highlight=r'FAIL|VOID')
    if kind == 'status':
        b = board_file()
        if b is None:
            return '<span class="tag pending">board: pending</span>'
        segs = b.read_text()
        m = re.search(r'EDU_EXIT:' + re.escape(arg) + r':(\d+)', segs)
        if not m:
            return '<span class="tag pending">board: not run</span>'
        return ('<span class="tag stop">board: stopped</span>' if m[1] == '139'
                else '<span class="tag done">board: completed</span>' if m[1] == '0'
                else f'<span class="tag miss">board: rc {m[1]}</span>')
    raise SystemExit(f'unknown placeholder {kind}')


def main():
    OUT.mkdir(exist_ok=True)
    shutil_css = (SRC / 'style.css').read_text()
    (OUT / 'style.css').write_text(shutil_css)
    (OUT / '.nojekyll').write_text('')
    for i, (name, label, title) in enumerate(PAGES):
        body = (SRC / name).read_text()
        body = re.sub(r'\{\{(\w+):([^}]+)\}\}', render, body)
        nav = '\n'.join(f'<a href="{n}"{" aria-current=page" if n == name else ""}>{l}</a>'
                        for n, l, _ in PAGES)
        prev_ = f'<a href="{PAGES[i-1][0]}">← {PAGES[i-1][1]}</a>' if i else '<span></span>'
        next_ = f'<a href="{PAGES[i+1][0]}">{PAGES[i+1][1]} →</a>' if i + 1 < len(PAGES) else '<span></span>'
        page = f'''<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>{html.escape(title)} · Memory safety in hardware</title>
<meta name="description" content="An interactive tutorial: C memory bugs stopped by the Capstone RISC-V extension, in QEMU and on an FPGA.">
<link rel="stylesheet" href="style.css">
</head>
<body>
<header class="top"><div class="wrap">
<a class="brand" href="index.html">Memory safety in hardware</a>
<nav>{nav}</nav>
</div></header>
<main><div class="wrap">
{body}
<div class="pager">{prev_}{next_}</div>
</div></main>
<footer><div class="wrap">
<p>{ACK}</p>
<p>Source of every program, the grader and the recorded runs:
<a href="{REPO.replace('/blob/', '/tree/')}">capstone/edu/memsafety</a>. Outputs on these pages are copied from recorded runs, not typed. The kernel's log prefix is shown as
<code>capstone:</code>; ASan reports are shortened, with process ids and local paths replaced.</p>
</div></footer>
</body>
</html>
'''
        if '{{' in page:
            raise SystemExit(f'{name}: unresolved placeholder')
        (OUT / name).write_text(page)
        print('wrote', OUT / name)


if __name__ == '__main__':
    main()
