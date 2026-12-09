"""Product photos from Open Food Facts (free, open data, photos under CC BY-SA).

We ask Open Food Facts about our own barcodes, 100 at a time, about once a week,
and keep barcode -> photo path in a cache file. The site builds the full photo address.
Usage on its own: python pipeline/images.py   (looks up the codes in site/data/products.json)
"""
import json
import time
import urllib.parse
import urllib.request
from datetime import date, timedelta
from pathlib import Path

SEARCH = "https://search.openfoodfacts.org/search?fields=code,image_front_small_url&page_size=100&q="
UA = "sal-chacham-price-compare/0.1 (open source, github.com/bouganimr-gif/sal-chacham)"
PREFIX = "https://images.openfoodfacts.org/images/products/"
MAX_AGE_DAYS = 7
BATCH = 100
PAUSE = 1.0  # be gentle with a free service


def _get(url: str, tries: int = 4) -> dict:
    for i in range(tries):
        try:
            req = urllib.request.Request(url, headers={"User-Agent": UA})
            with urllib.request.urlopen(req, timeout=60) as r:
                return json.loads(r.read())
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(10 * (i + 1))
    raise RuntimeError("unreachable")


def lookup(codes: list[str]) -> dict[str, str]:
    """barcode (no leading zeros) -> photo path, for those that have a front photo."""
    images: dict[str, str] = {}
    failed = 0
    for start in range(0, len(codes), BATCH):
        chunk = codes[start:start + BATCH]
        # Open Food Facts keeps short barcodes padded to 13 digits; ask both ways.
        asked = set(chunk) | {c.zfill(13) for c in chunk}
        q = "code:(" + " OR ".join(sorted(asked)) + ")"
        try:
            hits = _get(SEARCH + urllib.parse.quote(q)).get("hits", [])
        except Exception as e:
            failed += 1
            print(f"   !! photos batch {start // BATCH}: {e}")
            if failed > 5:
                raise
            continue
        for h in hits:
            url = h.get("image_front_small_url") or ""
            if url.startswith(PREFIX):
                images[str(h.get("code", "")).lstrip("0")] = url[len(PREFIX):]
        if start // BATCH % 50 == 0:
            print(f"   photos: {start + len(chunk)}/{len(codes)} codes checked, {len(images)} found", flush=True)
        time.sleep(PAUSE)
    return images


def load(cache_file: Path, codes: list[str]) -> dict[str, str]:
    """barcode -> photo path. Looks codes up again if the cache is a week old; keeps the old list on failure."""
    cache = json.loads(cache_file.read_text(encoding="utf-8")) if cache_file.exists() else {}
    old = cache.get("images", {})
    if date.fromisoformat(cache.get("updated", "2000-01-01")) < date.today() - timedelta(days=MAX_AGE_DAYS):
        try:
            fresh = lookup(codes)
            if len(fresh) >= 0.8 * len(old):  # don't replace with a broken partial list
                cache = {"updated": date.today().isoformat(), "images": fresh}
                cache_file.write_text(json.dumps(cache, separators=(",", ":"), sort_keys=True), encoding="utf-8")
        except Exception as e:
            print(f"!! photos: could not refresh ({e}); using the saved list")
    return cache.get("images", old)


if __name__ == "__main__":
    root = Path(__file__).resolve().parent.parent
    products = json.loads((root / "site" / "data" / "products.json").read_text(encoding="utf-8"))
    imgs = load(Path(__file__).parent / "images_cache.json", list(products))
    print(len(imgs), "products with photos")
