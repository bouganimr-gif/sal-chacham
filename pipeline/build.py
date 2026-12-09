"""The "warehouse": download today's files and write small JSON files for the website.

Usage: python pipeline/build.py [--out site/data] [--limit N]

Writes:
  <out>/stores.json      all area stores: chain, name, address, city, lat, lon
  <out>/products.json    barcode -> [name, number of stores selling it, maker, photo path] (for search)
  <out>/s/<store>.json   one file per store: {"p": {barcode: price}, "d": {barcode: [min_qty, total, text, end]}}
  <out>/meta.json        when the data was built, and how many stores worked
"""
import argparse
import json
import sys
import traceback
from collections import Counter
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
import images  # noqa: E402
import parse  # noqa: E402
from geocode import Geocoder  # noqa: E402
from sources import Cerberus, HaziHinam, Shufersal  # noqa: E402

ROOT = Path(__file__).resolve().parent.parent

CHAINS = [
    {"key": "shufersal", "name": "שופרסל", "make": Shufersal},
    {"key": "ramilevy", "name": "רמי לוי", "make": lambda: Cerberus("RamiLevi")},
    {"key": "tivtaam", "name": "טיב טעם", "make": lambda: Cerberus("TivTaam")},
    {"key": "osherad", "name": "אושר עד", "make": lambda: Cerberus("osherad")},
    {"key": "hazihinam", "name": "חצי חינם", "make": HaziHinam},
]


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def main() -> None:
    ap = argparse.ArgumentParser()
    ap.add_argument("--out", default=str(ROOT / "site" / "data"))
    ap.add_argument("--limit", type=int, default=0, help="max stores per chain (for quick tests)")
    args = ap.parse_args()
    out = Path(args.out)
    sys.stdout.reconfigure(encoding="utf-8")

    now = datetime.now()
    geo = Geocoder(ROOT / "pipeline" / "geocode_cache.json")
    all_stores, names, name_votes, maker_votes = [], {}, {}, {}
    report = {}

    for chain in CHAINS:
        ok = fail = 0
        try:
            src = chain["make"]()
            area_stores = parse.stores(src.stores_file())
        except Exception as e:  # one broken chain must not stop the others
            print(f"!! {chain['name']}: cannot read stores: {e}")
            report[chain["key"]] = {"ok": 0, "failed": "all", "error": str(e)[:200]}
            continue
        # Produce-only outlets (fruit and vegetables are not compared yet).
        area_stores = [s for s in area_stores if not s["name"].startswith("תוצרת חקלאית")]
        if args.limit:
            area_stores = area_stores[: args.limit]
        print(f"{chain['name']}: {len(area_stores)} stores in area")

        for st in area_stores:
            sid = f"{chain['key']}-{st['id']}"
            try:
                price_raw = src.store_file("price", st["id"])
                if not price_raw:
                    raise RuntimeError("no price file")
                regular = parse.prices(price_raw)
                promo_raw = src.store_file("promo", st["id"])
                deals = parse.promos(promo_raw, regular, now) if promo_raw else {}
            except Exception as e:
                fail += 1
                print(f"   !! {sid} {st['name']}: {e}")
                traceback.print_exc(limit=1)
                continue

            loc = geo.locate(st["address"], st["city"])
            geo.save()
            for code, (name, _, maker) in regular.items():
                name_votes.setdefault(code, Counter())[name] += 1
                if maker:
                    maker_votes.setdefault(code, Counter())[maker] += 1
            write_json(out / "s" / f"{sid}.json", {
                "p": {c: p for c, (_, p, _m) in regular.items()},
                "d": deals,
            })
            all_stores.append({
                "id": sid, "chain": chain["key"], "chainName": chain["name"],
                "name": st["name"], "address": st["address"], "city": st["city"],
                "lat": loc[0] if loc else None, "lon": loc[1] if loc else None,
                "items": len(regular), "deals": len(deals),
            })
            ok += 1
            print(f"   ok {sid:18} {st['name'][:22]:22} items={len(regular):5} deals={len(deals):5} loc={'yes' if loc else 'NO'}")
        report[chain["key"]] = {"ok": ok, "failed": fail}

    # The most common spelling of each product's name across all stores.
    # Product photos from Open Food Facts (looked up again once a week).
    photos = images.load(ROOT / "pipeline" / "images_cache.json", list(name_votes))
    # [name, number of stores selling it, maker, photo path] - the count helps rank search results.
    names = {
        code: [
            votes.most_common(1)[0][0],
            sum(votes.values()),
            maker_votes[code].most_common(1)[0][0] if code in maker_votes else "",
            photos.get(code, ""),
        ]
        for code, votes in name_votes.items()
    }
    with_maker = sum(1 for v in names.values() if v[2])
    with_photo = sum(1 for v in names.values() if v[3])
    print(f"makers: {with_maker}/{len(names)}, photos: {with_photo}/{len(names)}")
    write_json(out / "products.json", names)
    write_json(out / "stores.json", all_stores)
    write_json(out / "meta.json", {"built": now.strftime("%Y-%m-%d %H:%M"), "chains": report})
    no_loc = [s["id"] for s in all_stores if s["lat"] is None]
    print(f"\nDONE: {len(all_stores)} stores, {len(names)} products. Stores without location: {no_loc or 'none'}")
    print(json.dumps(report, ensure_ascii=False))


if __name__ == "__main__":
    main()
