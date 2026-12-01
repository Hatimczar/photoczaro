#!/usr/bin/env python3
"""Inline css/home-bento.css into every homepage (no render-blocking request).
Run after every edit to css/home-bento.css:  python3 inline_bento.py
Homepages: index.html and {fr,ru,es,cs,ar}/index.html.
First run inserts <style id="home-bento"> before </head>; later runs replace it.
Also marks the hero image preloads fetchpriority="high"."""
import re, pathlib
root = pathlib.Path(__file__).parent
css = (root / "css/home-bento.css").read_text()
css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)
css = re.sub(r"\s+", " ", css)
css = re.sub(r"\s*([{};:,>])\s*", r"\1", css).replace(";}", "}").strip()
block = f'<style id="home-bento">{css}</style>'
pat = re.compile(r'<link rel="stylesheet" href="/css/home-bento\.css[^"]*">|<style id="home-bento">.*?</style>', re.S)
for rel in ["index.html"] + [f"{l}/index.html" for l in ("fr", "ru", "es", "cs", "ar")]:
    p = root / rel
    h = p.read_text()
    n = len(pat.findall(h))
    assert n <= 1, f"{rel}: {n} bento blocks"
    h = pat.sub(lambda m: block, h) if n else h.replace("</head>", block + "\n</head>", 1)
    h = re.sub(r'(<link rel="preload" as="image" href="/?images/hero-(?:desktop|mobile)\.webp" media="[^"]*")(?! fetchpriority)>', r'\1 fetchpriority="high">', h)
    p.write_text(h)
    print(rel, "ok", "(replaced)" if n else "(inserted)")
