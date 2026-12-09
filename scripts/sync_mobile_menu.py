#!/usr/bin/env python3
"""Keep the phone (hamburger) menu identical on every page of a language.

  python3 scripts/sync_mobile_menu.py          # rewrite pages in place
  python3 scripts/sync_mobile_menu.py --check  # report pages that differ, exit 1 if any

Source of truth: each language's own homepage (index.html, fr/index.html, ...).
Its menu links and footer socials are copied to every other page of that language.
Hash links (#portraits) become home-page links (/#portraits, /fr/#portraits) and
relative links become root-absolute, so the menu works from any folder.

Every page also loads /css/mobile-menu.css (the homepage's
menu styling), so the menu looks the same everywhere. Blog posts have no
hamburger in their template; for those the script also adds the button, the
overlay and /js/mobile-menu.js.
"""
import re, sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
LANGS = ["fr", "ru", "es", "cs", "ar"]
SKIP = ("models-site", "admin", "delivery-admin", "dist", "node_modules", "scripts", "docs", "functions")
OVERLAY = re.compile(r'(<div class="mobile-menu-overlay"[^>]*>)(.*?)(\n</div>\s*\n)', re.S)
BURGER = ('  <button class="nav-hamburger" id="nav-hamburger" aria-label="{label}" aria-expanded="false" '
          'aria-controls="mobile-menu">\n    <span></span><span></span><span></span>\n  </button>\n')
LABEL = {"": "Menu", "fr": "Menu", "ru": "Меню", "es": "Menú", "cs": "Menu", "ar": "القائمة"}


def lang_of(rel):
    first = rel.parts[0]
    return first if first in LANGS else ""


def home(lang):
    return f"/{lang}/" if lang else "/"


def rebase(inner, lang):
    """Make hrefs in the menu valid from any page of this language."""
    def fix(m):
        h = m.group(1)
        if h.startswith("#"):
            h = home(lang) + h
        elif not (h.startswith("http") or h.startswith("/")):
            h = (f"/{lang}/" if lang else "/") + h
        return f'href="{h}"'
    inner = re.sub(r'href="([^"]*)"', fix, inner)
    # icon images (src / srcset) are written relative to the homepage
    inner = re.sub(r'(src=")(images/)', r'\1/\2', inner)
    inner = re.sub(r'(srcset=")(images/[^"]*)"', lambda m: m.group(1) + re.sub(r'(^|, )images/', r'\1/images/', m.group(2)) + '"', inner)
    return inner


def canonical(lang):
    idx = ROOT / (f"{lang}/index.html" if lang else "index.html")
    m = OVERLAY.search(idx.read_text(encoding="utf8"))
    return m.group(2)


def pages():
    for f in sorted(ROOT.rglob("*.html")):
        rel = f.relative_to(ROOT)
        if rel.parts[0] in SKIP or rel.parts[0] == "for-publishers" or str(rel) == "404.html":
            continue
        yield f, rel


def add_menu_to_blog(s, lang, inner):
    """Blog posts: add button + overlay + shared css/js. Returns new text or None if already present."""
    if 'id="nav-hamburger"' in s:
        return None
    i = s.index("nav-back-group")
    j = s.index("  </div>\n<style>", i)           # end of .nav-back-group
    s = s[:j] + BURGER.format(label=LABEL[lang]) + s[j:]
    k = s.index("</nav>", j) + len("</nav>")
    overlay = f'\n\n<!-- Mobile menu overlay -->\n<div class="mobile-menu-overlay" id="mobile-menu">{inner}\n</div>\n'
    s = s[:k] + overlay + s[k:]
    s = s.replace("</head>", '<link rel="stylesheet" href="/css/mobile-menu.css?v=1">\n</head>', 1)
    s = s.replace('<script src="/js/a11y-menu.js?v=1" defer></script>',
                  '<script src="/js/a11y-menu.js?v=1" defer></script>\n<script src="/js/mobile-menu.js?v=1" defer></script>', 1)
    return s


def main(check):
    canon = {l: canonical(l) for l in [""] + LANGS}
    diffs = []
    for f, rel in pages():
        s = f.read_text(encoding="utf8")
        lang = lang_of(rel)
        is_home = rel.name == "index.html" and len(rel.parts) == (2 if lang else 1)
        inner = canon[lang] if is_home else rebase(canon[lang], lang)
        m = OVERLAY.search(s)
        if m:
            new = s[:m.start(2)] + inner + s[m.end(2):]
            if "/css/mobile-menu.css" not in new:
                new = new.replace("</head>", '<link rel="stylesheet" href="/css/mobile-menu.css?v=1">\n</head>', 1)
        elif "/blog/" in "/" + str(rel) and "nav-back-group" in s:
            new = add_menu_to_blog(s, lang, rebase(canon[lang], lang))
            if new is None:
                continue
        else:
            continue
        if new != s:
            diffs.append(str(rel))
            if not check:
                f.write_text(new, encoding="utf8")
    for d in diffs:
        print(("differs " if check else "updated ") + d)
    print(f"{len(diffs)} page(s) {'differ' if check else 'updated'}")
    return 1 if (check and diffs) else 0


if __name__ == "__main__":
    sys.exit(main("--check" in sys.argv))
