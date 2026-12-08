"""Stage-1 exploration: compare prices of familiar products across sample stores.

Usage: python compare_sample.py <out_csv> <label>=<pricefull>,<promofull> [...]
"""
import csv
import sys
import xml.etree.ElementTree as ET
from datetime import datetime
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from peek import decode, read_any  # noqa: E402

# Familiar products, searched by words in the item name (all words must appear).
WANTED = [
    ("חלב 3% 1 ליטר", ["חלב", "3%", "1"]),
    ("קוטג' 5%", ["קוטג", "5%"]),
    ("במבה", ["במבה"]),
    ("קוקה קולה 1.5 ליטר", ["קוקה", "קולה", "1.5"]),
    ("שוקולד פרה עלית", ["שוקולד", "פרה"]),
    ("פתיתים אסם", ["פתיתים", "אסם"]),
    ("טחינה", ["טחינה"]),
    ("קפה נמס עלית", ["קפה", "עלית"]),
]


def load(path: Path) -> ET.Element:
    return ET.fromstring(decode(read_any(path)).lstrip("﻿").encode("utf-8"))


def child(el: ET.Element, name: str) -> str:
    for c in el:
        if c.tag.lower() == name.lower():
            return (c.text or "").strip()
    return ""


def first_desc(el: ET.Element, name: str) -> str:
    for c in el.iter():
        if c.tag.lower() == name.lower() and (c.text or "").strip():
            return c.text.strip()
    return ""


def prices(path: Path) -> dict[str, tuple[str, float]]:
    out = {}
    for it in load(path).iter():
        if it.tag.lower() != "item":
            continue
        code, name, price = child(it, "ItemCode"), child(it, "ItemName"), child(it, "ItemPrice")
        if code and price and child(it, "ItemType") != "0":
            out[code] = (name, float(price))
    return out


def promos(path: Path) -> dict[str, list[dict]]:
    now = datetime.now()
    out: dict[str, list[dict]] = {}
    for p in load(path).iter():
        if p.tag.lower() != "promotion":
            continue
        end = first_desc(p, "PromotionEndDateTime") or first_desc(p, "PromotionEndDate")
        try:
            if end and datetime.fromisoformat(end[:19].replace(" ", "T")) < now:
                continue
        except ValueError:
            pass
        info = {
            "desc": first_desc(p, "PromotionDescription"),
            "club": first_desc(p, "ClubId") or first_desc(p, "ClubID"),
            "min_qty": first_desc(p, "MinQty"),
            "price": first_desc(p, "DiscountedPrice"),
        }
        for c in p.iter():
            if c.tag.lower() == "itemcode" and c.text:
                out.setdefault(c.text.strip(), []).append(info)
    return out


def main() -> None:
    sys.stdout.reconfigure(encoding="utf-8")
    stores = []
    for arg in sys.argv[2:]:
        label, files = arg.split("=", 1)
        pf, mf = files.split(",")
        p, m = prices(Path(pf)), promos(Path(mf))
        n_promo_items = len(m)
        clubs = sum(1 for v in m.values() if any(x["club"].strip() and not x["club"].strip().startswith("0") for x in v))
        print(f"{label}: {len(p)} products with prices, {n_promo_items} products in active promos ({clubs} with club-only promos)")
        stores.append((label, p, m))

    common = set.intersection(*(set(s[1]) for s in stores))
    print(f"\nbarcodes sold in ALL sample stores: {len(common)}")

    rows = []
    for title, words in WANTED:
        hits = [c for c in common if all(w in stores[0][1][c][0] for w in words)]
        for code in sorted(hits)[:2]:
            row = {"מוצר": title, "ברקוד": code, "שם בקובץ": stores[0][1][code][0]}
            for label, p, m in stores:
                row[label] = p[code][1]
                pr = m.get(code, [])
                row[f"מבצע {label}"] = " | ".join(
                    f"{x['desc']}{' (מועדון)' if not x['club'].strip().startswith('0') and x['club'].strip() != '' else ''}" for x in pr[:2]
                )
            rows.append(row)

    out = Path(sys.argv[1])
    fields = ["מוצר", "ברקוד", "שם בקובץ"] + [s[0] for s in stores] + [f"מבצע {s[0]}" for s in stores]
    with out.open("w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=fields)
        w.writeheader()
        w.writerows(rows)
    for r in rows:
        print(" | ".join(str(r[f]) for f in fields))


if __name__ == "__main__":
    main()
