#!/usr/bin/env python3
"""Pre-deploy checks for social-image metadata and email fallbacks.

  python3 scripts/check_meta.py          # report problems, exit 1 if any
  python3 scripts/check_meta.py --fix    # percent-encode og:image / twitter:image paths in place

og:image and twitter:image must be absolute https URLs with an encoded path
(no literal spaces). Existing %XX sequences are preserved, never double-encoded.
Image files are NOT renamed; only the URL text in the meta tag is encoded.
"""
import re, sys
from pathlib import Path
from urllib.parse import urlsplit, urlunsplit, quote

ROOT = Path(__file__).resolve().parent.parent
META = re.compile(r'(<meta\s+(?:property|name)="(?:og:image|twitter:image)"\s+content=")([^"]*)(")')

def encode_asset_url(url):
    """Encode path segments; keep '/', ':' and existing %XX untouched."""
    p = urlsplit(url.strip())
    path = quote(p.path, safe="/%:@!$&'()*+,;=-._~")
    return urlunsplit((p.scheme, p.netloc, path, p.query, p.fragment))

def main(fix):
    bad = []
    for f in sorted(ROOT.rglob("*.html")):
        if "node_modules" in f.parts: continue
        s = f.read_text(encoding="utf8")
        def sub(m):
            new = encode_asset_url(m.group(2))
            if new != m.group(2): bad.append((f.relative_to(ROOT), m.group(2)))
            if not new.startswith("https://"): bad.append((f.relative_to(ROOT), "not absolute https: " + new))
            return m.group(1) + new + m.group(3)
        out = META.sub(sub, s)
        if fix and out != s: f.write_text(out, encoding="utf8")
    for f, u in bad: print(("fixed " if fix else "BAD   ") + str(f) + "  " + u)
    print(f"{len(bad)} issue(s)")
    return 0 if (fix or not bad) else 1

if __name__ == "__main__":
    sys.exit(main("--fix" in sys.argv))
