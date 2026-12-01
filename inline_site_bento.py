#!/usr/bin/env python3
"""Inline css/site-bento.css into every inner page (blog posts, journal, service and legal pages,
all six languages). Homepages use inline_bento.py instead.
Run after every edit to css/site-bento.css:  python3 inline_site_bento.py [file ...]
With no arguments it processes every inner page; first run inserts <style id="site-bento">
before </head>, later runs replace it."""
import re, sys, pathlib
root = pathlib.Path(__file__).parent
css = (root / "css/site-bento.css").read_text()
css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
css = re.sub(r"\s+", " ", css)
css = re.sub(r"\s*([{};:,>])\s*", r"\1", css).replace(";}", "}").strip()
block = f'<style id="site-bento">{css}</style>'
pat = re.compile(r'<style id="site-bento">.*?</style>', re.S)
SKIP_DIRS = {"admin", "delivery-admin", "for-publishers", "models-site", "dist", "docs", "functions", "node_modules", ".git", "images", "js", "fonts"}
LANGS = ("fr", "ru", "es", "cs", "ar")
def targets():
    for p in sorted(root.rglob("*.html")):
        rel = p.relative_to(root)
        if rel.parts[0] in SKIP_DIRS: continue
        if rel.name == "index.html" and (len(rel.parts) == 1 or (len(rel.parts) == 2 and rel.parts[0] in LANGS)): continue  # homepages
        yield p
files = [pathlib.Path(a).resolve() for a in sys.argv[1:]] or list(targets())
n = 0
for p in files:
    h = p.read_text()
    if h.count("</head>") != 1: print("SKIP (head count)", p.relative_to(root)); continue
    h = pat.sub(lambda m: block, h) if pat.search(h) else h.replace("</head>", block + "\n</head>", 1)
    p.write_text(h); n += 1
print("inlined into", n, "pages;", len(block), "bytes each")
