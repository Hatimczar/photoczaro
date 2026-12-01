#!/usr/bin/env python3
"""Inline css/home-bento.css into index.html (removes the render-blocking stylesheet request).
Run after every edit to css/home-bento.css:  python3 inline_bento.py
Replaces either the <link> tag or the previously inlined <style id="home-bento"> block."""
import re, pathlib
root = pathlib.Path(__file__).parent
css = (root / "css/home-bento.css").read_text()
css = re.sub(r"/\*.*?\*/", "", css, flags=re.S)          # strip comments
css = re.sub(r"\s+", " ", css)                            # collapse whitespace
css = re.sub(r"\s*([{};:,>])\s*", r"\1", css).replace(";}", "}").strip()
block = f'<style id="home-bento">{css}</style>'
p = root / "index.html"
h = p.read_text()
pat = re.compile(r'<link rel="stylesheet" href="/css/home-bento\.css[^"]*">|<style id="home-bento">.*?</style>', re.S)
assert len(pat.findall(h)) == 1, "expected exactly one home-bento link/style"
p.write_text(pat.sub(lambda m: block, h))
print("inlined", len(block), "bytes")
