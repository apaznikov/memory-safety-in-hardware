#!/usr/bin/env python3
"""machine_gate.py DOCS: the capability machine the reader runs (js/machine.js, in DOCS/labs.html) must give exactly
what machine_model.py gives (the Python twin the build checks against the records), on every preset, every test
vector and every recorded variant. A difference fails the build: the page would otherwise show verdicts nobody checked.

    python site-src/machine_gate.py docs        # build.py runs it on the build it is making (Playwright with Chromium)
"""
import json
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent))
import machine_model as MM   # noqa: E402


def main():
    from playwright.sync_api import sync_playwright
    docs = Path(sys.argv[1] if len(sys.argv) > 1 else 'docs').resolve()
    progs = [(p['program'], p['code'], True) for p in MM.PRESETS] + list(MM.VECTORS) + [(v['name'], v['code'], True) for v in MM.VARIANTS]
    with sync_playwright() as p:
        b = p.chromium.launch()
        pg = b.new_context().new_page()
        errs = []
        pg.on('pageerror', lambda e: errs.append(str(e)))
        pg.goto((docs / 'labs.html').as_uri())
        pg.wait_for_function('() => !!window.Machine')
        bad = []
        for name, code, shrink in progs:
            want = json.loads(json.dumps(MM.signature(MM.run(code, shrink))))
            got = pg.evaluate('([c, s]) => Machine.signature(Machine.run(c, s))', [code, shrink])
            if got != want:
                bad.append(name)
        b.close()
    if errs or bad:
        print(f'machine gate: the page\'s engine differs from machine_model.py on {len(bad)} of {len(progs)} programs: {bad[:6]}; page errors {errs[:2]}')
        return 1
    print(f'machine gate: the page\'s engine agrees with machine_model.py on {len(progs)} programs (presets, vectors, variants)')
    return 0


if __name__ == '__main__':
    raise SystemExit(main())
