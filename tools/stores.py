"""Parse chain Stores files and list the branches in our MVP area.

Usage: python stores.py <out_csv> <chain_label>=<stores_file> [...]
"""
import csv
import sys
import xml.etree.ElementTree as ET
from pathlib import Path

sys.path.insert(0, str(Path(__file__).parent))
from peek import decode, read_any  # noqa: E402

# Israeli CBS locality codes used by the chains' Stores files.
AREA = {
    "5000": "תל אביב-יפו",
    "8600": "רמת גן",
    "6300": "גבעתיים",
    "6600": "חולון",
    "6200": "בת ים",
}
AREA_NAMES = {v: k for k, v in AREA.items()} | {"תל אביב": "5000", "תל אביב יפו": "5000"}


def text(el: ET.Element, *names: str) -> str:
    for n in names:
        for child in el:
            if child.tag.lower() == n.lower():
                return (child.text or "").strip()
    return ""


def parse(path: Path) -> list[dict]:
    root = ET.fromstring(decode(read_any(path)).lstrip("﻿").encode("utf-8"))
    chain_id = text(root, "ChainID", "ChainId")
    rows = []
    for st in root.iter():
        if st.tag.lower() != "store":
            continue
        city = text(st, "City")
        code = city if city in AREA else AREA_NAMES.get(city, "")
        rows.append({
            "chain_id": chain_id,
            "store_id": text(st, "StoreID", "StoreId").lstrip("0") or "0",
            "name": text(st, "StoreName"),
            "address": text(st, "Address"),
            "city_code": code or city,
            "city": AREA.get(code, ""),
            "store_type": text(st, "StoreType"),
        })
    return rows


def main() -> None:
    out = Path(sys.argv[1])
    all_rows = []
    sys.stdout.reconfigure(encoding="utf-8")
    for arg in sys.argv[2:]:
        label, f = arg.split("=", 1)
        rows = parse(Path(f))
        in_area = [r for r in rows if r["city"] and r["store_type"] != "3"]
        by_city: dict[str, int] = {}
        for r in in_area:
            by_city[r["city"]] = by_city.get(r["city"], 0) + 1
        print(f"{label}: {len(rows)} stores total, {len(in_area)} in area  {by_city}")
        for r in in_area:
            r["chain"] = label
        all_rows += in_area
    with out.open("w", encoding="utf-8-sig", newline="") as fh:
        w = csv.DictWriter(fh, fieldnames=["chain", "chain_id", "store_id", "name", "address", "city", "city_code", "store_type"])
        w.writeheader()
        w.writerows(all_rows)
    print(f"wrote {len(all_rows)} rows to {out}")


if __name__ == "__main__":
    main()
