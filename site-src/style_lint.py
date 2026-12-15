#!/usr/bin/env python3
"""style_lint.py: count the habits that make prose read as machine-written, per page, in English and Russian.

Usage:
  python3 site-src/style_lint.py [docs]            # every built page, both languages; table + worst examples
  python3 site-src/style_lint.py docs --page bugs  # one page
  python3 site-src/style_lint.py --selftest        # positive and negative controls (exit 1 if either fails)
  python3 site-src/style_lint.py docs --json out.json

It reads the BUILT pages (docs/*.html, docs/ru/*.html) and keeps only prose: p, li, dd, td, summary, figcaption and
headings, without code, logs, listings, quiz options or widgets. It never fails a build; the numbers are for
comparing a page before and after a rewrite. A count is a prompt to reread a sentence, not a verdict on it.
"""
import argparse
import html
import json
import re
import statistics
import sys
from html.parser import HTMLParser
from pathlib import Path

PROSE_TAGS = {'p', 'li', 'dd', 'dt', 'td', 'th', 'summary', 'figcaption', 'h1', 'h2', 'h3', 'h4', 'blockquote'}
SKIP_TAGS = {'pre', 'code', 'script', 'style', 'svg', 'nav', 'header', 'footer', 'kbd', 'samp', 'button', 'select',
             'textarea', 'input', 'noscript'}
SKIP_CLASSES = {'w', 'widget', 'log', 'src', 'listing', 'quiz-opts', 'opts', 'toc', 'pager', 'cite', 'legend',
                'cards', 'chapters', 'crumbs', 'skip'}


class Prose(HTMLParser):
    """Collects text blocks of prose tags, skipping code and widgets."""

    def __init__(self):
        super().__init__(convert_charrefs=True)
        self.stack = []      # (tag, skipping)
        self.blocks = []     # (tag, text)
        self.cur = None
        self.bold = 0

    def skipping(self):
        return any(s for _, s in self.stack)

    def handle_starttag(self, tag, attrs):
        if tag in ('br', 'img', 'hr', 'wbr', 'meta', 'link', 'input'):
            return
        a = dict(attrs)
        cls = set((a.get('class') or '').split())
        skip = tag in SKIP_TAGS or bool(cls & SKIP_CLASSES) or 'data-widget' in a
        self.stack.append((tag, skip))
        if tag in PROSE_TAGS and not self.skipping() and self.cur is None:
            self.cur = [tag, []]
        if tag in ('b', 'strong') and self.cur is not None and not self.skipping():
            self.cur[1].append('‹B›')   # marks bold for the bold-lead-in check

    def handle_endtag(self, tag):
        while self.stack:
            t, _ = self.stack.pop()
            if t == tag:
                break
        if self.cur is not None and tag == self.cur[0]:
            text = re.sub(r'\s+', ' ', ''.join(self.cur[1])).strip()
            if text:
                self.blocks.append((self.cur[0], text))
            self.cur = None

    def handle_data(self, data):
        if self.cur is not None and not self.skipping():
            self.cur[1].append(data)


def prose(path):
    p = Prose()
    p.feed(path.read_text(encoding='utf-8'))
    return p.blocks


SENT_SPLIT = re.compile(r'(?<=[.!?])\s+(?=[A-ZА-ЯЁ0-9«"(])')


def sentences(text):
    return [s for s in SENT_SPLIT.split(text) if len(s.split()) >= 3]


# (name, regex, help). Patterns run on a block with bold markers removed unless noted.
EN = [
    ('not-X-but-Y', r"\b(?:is|are|was|were|does|do)\s+not\s+[^.;:]{1,60}?[,;]\s*(?:but|it is|it's|they are)\b"
                    r"|\bnot\s+(?:\w+\s+){0,4}\w+\s*,?\s+but\s+", "contrast frame"),
    ('colon-reveal', r"[a-z\)][^.:]{8,80}:\s+(?!\d)[a-z][^.]{3,}\.", "a clause, a colon, then the point"),
    ('semicolon-chain', r"[^.]*;[^.]*;[^.]*\.", "two or more semicolons in one sentence"),
    ('triad', r"\b\w+(?:\s+\w+)?,\s+\w+(?:\s+\w+)?,?\s+and\s+\w+", "lists of three"),
    ('filler-opener', r"(?:^|(?<=[.!?]\s))(?:So|Here|That is|In other words|Put simply|Note that|In short|"
                      r"In practice|Crucially|Importantly|In fact),?\s", "sentence-opening fillers"),
    ('intensifier', r"\b(?:exactly|precisely|itself|themselves|really|actually|simply|just|indeed|truly|"
                    r"entirely|fully|whole)\b", "intensifiers and emphasis words"),
    ('the-point', r"\b(?:the point is|the point|the key|the catch|the trick|the lesson|the takeaway|what matters)\b",
     "announcing the point"),
    ('rhetorical-q', r"[^.?!]{2,}\?(?=\s|$)", "questions in prose"),
    ('hedge-reasoned', r"\b(?:reasoned, not (?:run|recorded)|not run|not measured|the records do not show|"
                       r"no record shows)\b", "repeated evidence hedges"),
    ('em-dash', r"—", "em dashes"),
    ('paren', r"\([^()]{3,}\)", "parentheticals"),
]
RU = [
    ('не-X-а-Y', r"\bне\s+[^.;:]{1,60}?,\s*а\s+", "противопоставление «не …, а …»"),
    ('двоеточие-вывод', r"[а-яё\)][^.:]{8,80}:\s+[а-яё][^.]{3,}\.", "фраза, двоеточие, вывод"),
    ('точка-с-запятой', r"[^.]*;[^.]*;[^.]*\.", "две и больше «;» в одном предложении"),
    ('тройка', r"[а-яё]+,\s+[а-яё]+,?\s+и\s+[а-яё]+", "перечисления из трёх"),
    ('вводные', r"(?:^|(?<=[.!?]\s))(?:Итак|Так что|То есть|Иначе говоря|Другими словами|Заметим|"
                r"Важно|Вот|Здесь|Это)\b", "вводные в начале предложения"),
    ('усилители', r"\b(?:именно|ровно|сам(?:а|о|и|ого|ой|ом|ому|ими)?|действительно|просто|вовсе|"
                  r"целиком|полностью)\b", "усилители"),
    ('кальки', r"\b(?:играет роль|сделать вывод|имеет место|является|являются|осуществля\w+|"
               r"данн(?:ый|ая|ое|ые|ого|ой|ом|ых))\b", "канцелярит и кальки"),
    ('риторический-вопрос', r"[^.?!]{6,}\?(?=\s|$)", "вопросы в тексте"),
    ('оговорка', r"(?:рассуждение, а не прогон|рассуждение, не прогон|не измерялось|протоколы (?:этого )?не "
                 r"показывают)", "повторяющиеся оговорки о доказательствах"),
    ('тире', r"—", "тире"),
    ('скобки', r"\([^()]{3,}\)", "скобки"),
]


def analyse(blocks, lang):
    pats = EN if lang == 'en' else RU
    words = 0
    counts = {n: 0 for n, _, _ in pats}
    examples = {n: [] for n, _, _ in pats}
    bold_lead = 0
    lens = []
    openers_rep = 0
    for tag, raw in blocks:
        if raw.startswith('‹B›'):
            bold_lead += 1
        text = raw.replace('‹B›', '')
        text = html.unescape(text)
        words += len(text.split())
        ss = sentences(text)
        lens += [len(s.split()) for s in ss]
        firsts = [s.split()[0].lower() for s in ss if s.split()]
        openers_rep += sum(1 for i in range(2, len(firsts)) if firsts[i] == firsts[i - 1] == firsts[i - 2])  # 3 in a row
        for name, rx, _ in pats:
            for m in re.finditer(rx, text, flags=re.I if lang == 'en' and name != 'filler-opener' else 0):
                counts[name] += 1
                if len(examples[name]) < 3:
                    a = max(0, m.start() - 30)
                    examples[name].append(text[a:m.end() + 30].strip())
    counts['bold-lead-in'] = bold_lead
    counts['same-opener'] = openers_rep
    sd = statistics.pstdev(lens) if len(lens) > 1 else 0.0
    mean = statistics.mean(lens) if lens else 0.0
    return {'words': words, 'sentences': len(lens), 'mean_len': round(mean, 1),
            'len_cv': round(sd / mean, 2) if mean else 0.0, 'counts': counts, 'examples': examples}


def per_k(n, words):
    return round(1000.0 * n / words, 1) if words else 0.0


def score(res):
    """One number per page: tells per 1000 words (em dashes and parentheses weighted lower; they are common in
    good technical prose too)."""
    w = res['words']
    light = {'em-dash', 'тире', 'paren', 'скобки', 'intensifier', 'усилители'}
    tot = sum((0.3 if k in light else 1.0) * v for k, v in res['counts'].items())
    return per_k(tot, w)


def pages(docs):
    out = []
    for lang, d in (('en', docs), ('ru', docs / 'ru')):
        for f in sorted(d.glob('*.html')):
            out.append((lang, f))
    return out


def report(docs, only=None, as_json=None, examples=2):
    rows = []
    for lang, f in pages(docs):
        if only and f.stem != only:
            continue
        res = analyse(prose(f), lang)
        rows.append((lang, f.stem, res))
    if not rows:
        print(f'style_lint: no pages found under {docs} (looked for *.html and ru/*.html)', file=sys.stderr)
        return 2
    print(f"{'page':28} {'words':>6} {'sent':>5} {'len':>5} {'cv':>5} {'tells/1k':>9}  top patterns (per 1k words)")
    for lang, stem, res in rows:
        top = sorted(res['counts'].items(), key=lambda kv: -kv[1])[:4]
        tops = ', '.join(f'{k} {per_k(v, res["words"])}' for k, v in top if v)
        print(f"{lang + '/' + stem:28} {res['words']:6} {res['sentences']:5} {res['mean_len']:5} {res['len_cv']:5} "
              f"{score(res):9}  {tops}")
    if examples:
        for lang, stem, res in rows:
            print(f'\n== {lang}/{stem}')
            for k, v in sorted(res['counts'].items(), key=lambda kv: -kv[1]):
                if v and res['examples'].get(k):
                    for ex in res['examples'][k][:examples]:
                        print(f'  [{k}] …{ex}…')
    if as_json:
        Path(as_json).write_text(json.dumps({f'{l}/{s}': {**r, 'score': score(r)} for l, s, r in rows},
                                            ensure_ascii=False, indent=1), encoding='utf-8')
    return 0


BAD_EN = ("<p>So the question is not whether the hardware catches bugs, but which check stops each one: the answer "
          "is exactly the point. It is not a property of capabilities; it is a choice; it is the compiler's. "
          "The bounds, the tag, and the lifetime itself matter. Why? Because the record says so.</p>")
GOOD_EN = ("<p>Program 01 writes 17 bytes into a 16-byte buffer. On Capstone the 17th store traps with cause 28. "
           "On x86-64 the program runs to the end and prints its message.</p>")
BAD_RU = ("<p>Итак, вопрос не в том, ловит ли аппаратура ошибки, а в том, какая проверка их пресекает: ответ "
          "именно в этом. Это не свойство мандатов; это выбор; это решение компилятора. Границы, тег и время жизни "
          "сами по себе являются ключом. Почему? Потому что так в протоколе.</p>")
GOOD_RU = ("<p>Программа 01 записывает 17 байт в буфер на 16 байт. На Capstone семнадцатая запись вызывает "
           "исключение с причиной 28. На x86-64 программа доходит до конца и печатает сообщение.</p>")


def selftest():
    ok = True
    for lang, bad, good in (('en', BAD_EN, GOOD_EN), ('ru', BAD_RU, GOOD_RU)):
        pb, pg = Prose(), Prose()
        pb.feed(bad)
        pg.feed(good)
        sb, sg = score(analyse(pb.blocks, lang)), score(analyse(pg.blocks, lang))
        fired = sb >= 60 and sg <= 15
        print(f'{lang}: bad fixture {sb} tells/1k, plain fixture {sg} tells/1k -> {"ok" if fired else "FAIL"}')
        ok &= fired
    return 0 if ok else 1


def main():
    ap = argparse.ArgumentParser()
    ap.add_argument('docs', nargs='?', default='docs')
    ap.add_argument('--page')
    ap.add_argument('--json')
    ap.add_argument('--examples', type=int, default=2)
    ap.add_argument('--selftest', action='store_true')
    a = ap.parse_args()
    if a.selftest:
        return selftest()
    return report(Path(a.docs), a.page, a.json, a.examples)


if __name__ == '__main__':
    sys.exit(main())
