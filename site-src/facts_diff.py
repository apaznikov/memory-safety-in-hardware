#!/usr/bin/env python3
"""facts_diff.py: what a prose rewrite must not lose. Per page and language it takes the multiset of facts a reader
relies on, and compares it with a baseline saved before the rewrite.

  python3 site-src/facts_diff.py save docs baseline.json     # before the rewrite (built pages)
  python3 site-src/facts_diff.py diff docs baseline.json     # after; exit 1 if anything was lost
  python3 site-src/facts_diff.py --selftest

Facts: numbers and hex values in prose, <code> tokens, link targets, program numbers ("program 05", "05"), quiz ids
and widget kinds. Text in widgets' data and logs is excluded on purpose: those come from records and the build's own
gates check them. A loss is not automatically wrong (a cut sentence may take a number with it), but each one has to
be explained in the commit message; a gain means a new claim, which needs its source.
"""
import collections
import json
import re
import sys
from html.parser import HTMLParser
from pathlib import Path

SKIP_CLASSES = {'w', 'widget', 'log', 'listing', 'toc', 'pager', 'chapters', 'skip'}


class Facts(HTMLParser):
    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []
        self.code = 0
        self.facts = collections.Counter()
        self.buf = []

    def skipping(self):
        return any(s for _, s in self.stack)

    def handle_starttag(self, tag, attrs):
        if tag in ('br', 'img', 'hr', 'wbr', 'meta', 'link', 'input'):
            if tag == 'img' and not self.skipping():
                self.facts['img:' + dict(attrs).get('src', '')] += 1
            return
        a = dict(attrs)
        cls = set((a.get('class') or '').split())
        skip = bool(cls & SKIP_CLASSES) or tag in ('script', 'style', 'nav', 'header', 'footer', 'pre')
        if 'data-widget' in a:
            self.facts['widget:' + a['data-widget']] += 1
            skip = True
        if 'data-quiz' in a or (a.get('id', '').startswith('q') and 'quiz' in cls):
            self.facts['quiz:' + (a.get('data-quiz') or a.get('id'))] += 1
        self.stack.append((tag, skip))
        if self.skipping():
            return
        if tag == 'a' and a.get('href') and not a['href'].startswith('#'):
            self.facts['href:' + a['href'].split('#')[0]] += 1
        if tag == 'code':
            self.code += 1
            self.buf = []

    def handle_endtag(self, tag):
        if tag == 'code' and self.code and not self.skipping():
            tok = ''.join(self.buf).strip()
            if tok:
                self.facts['code:' + tok] += 1
            self.code -= 1
        while self.stack:
            t, _ = self.stack.pop()
            if t == tag:
                break

    def handle_data(self, data):
        if self.skipping():
            return
        if self.code:
            self.buf.append(data)
            return
        for m in re.finditer(r'0x[0-9a-fA-F]+|\b\d+(?:[.,]\d+)?\b', data):
            self.facts['num:' + m.group(0).replace(',', '.')] += 1


def page_facts(path):
    p = Facts()
    p.feed(path.read_text(encoding='utf-8'))
    return p.facts


def collect(docs):
    out = {}
    for lang, d in (('en', docs), ('ru', docs / 'ru')):
        for f in sorted(d.glob('*.html')):
            out[f'{lang}/{f.stem}'] = dict(page_facts(f))
    if not out:
        raise SystemExit(f'facts_diff: no pages under {docs}')
    return out


def diff(base, now):
    lost, gained = {}, {}
    for page in sorted(set(base) | set(now)):
        b = collections.Counter(base.get(page, {}))
        n = collections.Counter(now.get(page, {}))
        lo, ga = b - n, n - b
        if lo:
            lost[page] = dict(lo)
        if ga:
            gained[page] = dict(ga)
    return lost, gained


def show(lost, gained):
    for title, d in (('LOST', lost), ('GAINED', gained)):
        for page, items in d.items():
            print(f'{title} {page}: ' + ', '.join(f'{k}×{v}' if v > 1 else k for k, v in sorted(items.items())))


def selftest():
    import tempfile
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        (d / 'ru').mkdir()
        (d / 'a.html').write_text('<p>Program 01 writes 17 bytes; cause <code>28</code>. <a href="x.html">x</a></p>')
        (d / 'ru' / 'a.html').write_text('<p>Программа 01 пишет 17 байт.</p>')
        base = collect(d)
        same = diff(base, collect(d))
        (d / 'a.html').write_text('<p>Program 01 writes some bytes; it traps. <a href="x.html">x</a></p>')
        lost, gained = diff(base, collect(d))
        ok = same == ({}, {}) and 'num:17' in lost.get('en/a', {}) and 'code:28' in lost.get('en/a', {})
        print('selftest:', 'ok' if ok else f'FAIL same={same} lost={lost}')
        return 0 if ok else 1


def main():
    if len(sys.argv) >= 2 and sys.argv[1] == '--selftest':
        return selftest()
    if len(sys.argv) != 4 or sys.argv[1] not in ('save', 'diff'):
        print(__doc__)
        return 2
    docs, base = Path(sys.argv[2]), Path(sys.argv[3])
    if sys.argv[1] == 'save':
        base.write_text(json.dumps(collect(docs), ensure_ascii=False, indent=0), encoding='utf-8')
        print(f'saved {base}')
        return 0
    lost, gained = diff(json.loads(base.read_text(encoding='utf-8')), collect(docs))
    show(lost, gained)
    print(f'facts_diff: {sum(len(v) for v in lost.values())} kinds lost, {sum(len(v) for v in gained.values())} '
          f'kinds gained, over {len(set(lost) | set(gained))} pages')
    return 1 if lost else 0


if __name__ == '__main__':
    sys.exit(main())
