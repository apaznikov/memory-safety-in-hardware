#!/usr/bin/env python3
"""link_check.py: every internal link of the built site must land: the file exists and, for page#anchor, the page has an
element with that id. Also reports an id used twice on one page.

    python3 site-src/link_check.py [docs]      # exit 1 on any broken link or duplicate id
    python3 site-src/link_check.py --selftest  # a broken link and a missing anchor must be reported, a good link not

Checks the pages' href and src attributes (not docs/v1/, which is kept as it was). Links to other sites are not
fetched. Links that widgets make at run time are not in the files; test_widgets.py follows those.
"""
import re
import sys
import tempfile
from pathlib import Path
from urllib.parse import unquote

SKIP = ('http:', 'https:', 'mailto:', 'data:', 'javascript:', 'tel:')


def ids_of(html):
    return re.findall(r'\sid="([^"]+)"', html)


def check(docs):
    docs = Path(docs)
    pages = [p for p in sorted(docs.rglob('*.html')) if 'v1' not in p.relative_to(docs).parts]
    if not pages:
        raise SystemExit(f'link_check: no pages under {docs}')
    ids, probs, n = {}, [], 0
    for p in pages:
        h = p.read_text(encoding='utf-8')
        found = ids_of(h)
        ids[p.resolve()] = set(found)
        dup = sorted({i for i in found if found.count(i) > 1})
        if dup:
            probs.append(f'{p.relative_to(docs)}: id used twice: {dup}')
    for p in pages:
        h = re.sub(r'<script\b.*?</script>', ' ', p.read_text(encoding='utf-8'), flags=re.S)
        for attr, url in re.findall(r'\s(href|src)="([^"]*)"', h):
            if url.startswith(SKIP) or not url:
                continue
            n += 1
            path, _, frag = url.partition('#')
            tgt = (p.parent / unquote(path)).resolve() if path else p.resolve()
            if not tgt.exists():
                probs.append(f'{p.relative_to(docs)}: {attr}="{url}": no file')
                continue
            if frag and tgt.suffix == '.html':
                if tgt not in ids:
                    ids[tgt] = set(ids_of(tgt.read_text(encoding='utf-8')))
                if unquote(frag) not in ids[tgt]:
                    probs.append(f'{p.relative_to(docs)}: {attr}="{url}": no element with id "{frag}"')
    return probs, n, len(pages)


def selftest():
    with tempfile.TemporaryDirectory() as t:
        d = Path(t)
        (d / 'a.html').write_text('<h2 id="x">x</h2><a href="b.html#y">ok</a><a href="#x">ok</a>')
        (d / 'b.html').write_text('<p id="y">y</p><a href="a.html#nope">bad anchor</a><a href="c.html">bad file</a>')
        probs, n, _ = check(d)
        ok = n == 4 and len(probs) == 2 and any('nope' in p for p in probs) and any('c.html' in p for p in probs)
        print('selftest:', 'ok' if ok else f'FAIL {probs}')
        return 0 if ok else 1


def main():
    if sys.argv[1:] == ['--selftest']:
        return selftest()
    probs, n, pages = check(sys.argv[1] if len(sys.argv) > 1 else 'docs')
    for p in probs:
        print('BROKEN', p)
    print(f'link_check: {n} internal links on {pages} pages, {len(probs)} problem(s)')
    return 1 if probs else 0


if __name__ == '__main__':
    raise SystemExit(main())
