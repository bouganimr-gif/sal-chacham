"""Download files from Shufersal's price-transparency site.

Usage: python shufersal.py <category> <out_dir> [store_id] [limit]
category: 2 = PricesFull, 4 = PromoFull, 5 = Stores
"""
import html
import re
import sys
import urllib.request
from pathlib import Path

BASE = "https://prices.shufersal.co.il/FileObject/UpdateCategory?catID={cat}&storeId={store}"


def fetch(url: str) -> bytes:
    req = urllib.request.Request(url, headers={"User-Agent": "Mozilla/5.0 price-compare-mvp"})
    with urllib.request.urlopen(req, timeout=60) as r:
        return r.read()


def list_links(cat: int, store: int = 0) -> list[str]:
    page = fetch(BASE.format(cat=cat, store=store)).decode("utf-8", "replace")
    links = re.findall(r'href="(https://pricesprodpublic[^"]+)"', page)
    return [html.unescape(l) for l in links]


def main() -> None:
    cat = int(sys.argv[1])
    out = Path(sys.argv[2])
    store = int(sys.argv[3]) if len(sys.argv) > 3 else 0
    limit = int(sys.argv[4]) if len(sys.argv) > 4 else 1
    out.mkdir(parents=True, exist_ok=True)
    for link in list_links(cat, store)[:limit]:
        name = link.split("?")[0].rsplit("/", 1)[-1]
        data = fetch(link)
        (out / name).write_bytes(data)
        print(f"{name}\t{len(data)} bytes")


if __name__ == "__main__":
    main()
