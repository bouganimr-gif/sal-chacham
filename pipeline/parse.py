"""Turn the chains' XML files into small, uniform Python structures."""
import gzip
import io
import re
import xml.etree.ElementTree as ET
import zipfile
from datetime import datetime

# Shared produce codes like 7290000000091 ("red pepper"): not a real product barcode.
GENERIC_CODE = re.compile(r"^72900000000\d{2}$|^729000000\d{4}$")

# Israeli CBS locality codes -> city name (our MVP area).
AREA = {
    "5000": "תל אביב-יפו",
    "8600": "רמת גן",
    "6300": "גבעתיים",
    "6600": "חולון",
    "6200": "בת ים",
}
_AREA_BY_NAME = {v: k for k, v in AREA.items()} | {"תל אביב": "5000", "תל אביב יפו": "5000"}


def to_xml(raw: bytes) -> ET.Element:
    if raw[:2] == b"\x1f\x8b":
        raw = gzip.decompress(raw)
    elif raw[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            raw = z.read(z.namelist()[0])
    for enc in ("utf-8-sig", "utf-16", "cp1255"):
        try:
            text = raw.decode(enc)
            break
        except UnicodeDecodeError:
            continue
    else:
        text = raw.decode("utf-8", "replace")
    text = text.lstrip("﻿")
    if text.startswith("<?xml"):
        text = text[text.index("?>") + 2:]
    return ET.fromstring(text)


def _child(el: ET.Element, *names: str) -> str:
    wanted = {n.lower() for n in names}
    for c in el:
        if c.tag.lower() in wanted:
            return (c.text or "").strip()
    return ""


def _desc(el: ET.Element, *names: str) -> str:
    wanted = {n.lower() for n in names}
    for c in el.iter():
        if c.tag.lower() in wanted and (c.text or "").strip():
            return c.text.strip()
    return ""


def _num(s: str) -> float:
    try:
        return float(s)
    except (TypeError, ValueError):
        return 0.0


def _date(s: str) -> datetime | None:
    if not s:
        return None
    try:
        return datetime.fromisoformat(s[:19].replace(" ", "T"))
    except ValueError:
        return None


# Sub-chains that are not grocery supermarkets (e.g. Shufersal's "Be" drugstores).
NOT_GROCERY = {"be"}


def _store_elements(root: ET.Element):
    """Yield (store element, sub-chain name), skipping non-grocery sub-chains."""
    subchains = [e for e in root.iter() if e.tag.lower() == "subchain"]
    if not subchains:
        yield from ((e, "") for e in root.iter() if e.tag.lower() == "store")
        return
    for sc in subchains:
        name = _child(sc, "SubChainName")
        if name.strip().lower() in NOT_GROCERY:
            continue
        for e in sc.iter():
            if e.tag.lower() == "store":
                yield e, name


def stores(raw: bytes) -> list[dict]:
    """Physical grocery stores located in our area."""
    out = []
    for st, _sub in _store_elements(to_xml(raw)):
        city = _child(st, "City")
        code = city if city in AREA else _AREA_BY_NAME.get(city, "")
        if not code or _child(st, "StoreType") == "3":  # 3 = online-only
            continue
        out.append({
            "id": _child(st, "StoreID", "StoreId").lstrip("0") or "0",
            "name": _child(st, "StoreName"),
            "address": _child(st, "Address"),
            "city": AREA[code],
        })
    return out


_MAKER_UNKNOWN = {"", "---", "לא ידוע", "לא מוגדר", "כללי", "ללא", "unknown", "כללי.", "0"}
_MAKER_NOISE = re.compile(
    r'בע"מ|בע״מ|בעמ|\(\d{4}\)|\d{4}|תעשיות מזון|תעשיות|מוצרי מזון|שיווק והפצה|שיווק|יבוא|אגש"ח|אגשח|גרופ|ישראל מזון|ישראל$'
)


def clean_maker(s: str) -> str:
    """'אסם תעשיות מזון בע"מ' -> 'אסם'. Empty string if unknown."""
    s = (s or "").replace("\\", "").strip()
    if s.lower() in _MAKER_UNKNOWN:
        return ""
    s = _MAKER_NOISE.sub(" ", s)
    s = re.sub(r"[\s.,\-–]+$|^[\s.,\-–]+", "", re.sub(r"\s+", " ", s))
    return s if len(s) >= 2 and s.lower() not in _MAKER_UNKNOWN else ""


def prices(raw: bytes) -> dict[str, tuple[str, float, str]]:
    """barcode -> (name, price, maker). Only real barcodes (ItemType 1), not chain-internal codes."""
    out = {}
    for it in to_xml(raw).iter():
        if it.tag.lower() != "item":
            continue
        code = _child(it, "ItemCode").lstrip("0")
        price = _num(_child(it, "ItemPrice"))
        if not code or price <= 0 or _child(it, "ItemType") == "0" or len(code) < 7:
            continue
        # Fruit, vegetables and other sold-by-weight items: each chain uses these codes
        # differently (per kg / per unit), so comparing them would mislead. Left out of the MVP.
        if _child(it, "bIsWeighted") == "1" or GENERIC_CODE.match(code):
            continue
        out[code] = (
            _child(it, "ItemName"),
            price,
            clean_maker(_child(it, "ManufacturerName", "ManufactureName")),
        )
    return out


def _is_everyone(club: str) -> bool:
    return club == "" or club.startswith("0")


def promos(raw: bytes, regular: dict[str, tuple[str, float]], now: datetime) -> dict[str, list]:
    """barcode -> [min_qty, total_price_for_min_qty, description, end_date].

    MVP rules (simple and never too optimistic):
    - open to everyone only: no club, no coupons, no minimum basket amount, no gifts;
    - active right now;
    - counted per barcode (a "5 for 20" on a mixed group only counts the same product);
    - DiscountedPrice is the total for MinQty units (checked against real files for all 3 chains);
    - keep the promo with the lowest price per unit, only if it is cheaper than the regular price.
    """
    best: dict[str, list] = {}
    for p in to_xml(raw).iter():
        if p.tag.lower() != "promotion":
            continue
        desc = _desc(p, "PromotionDescription")
        if not _is_everyone(_desc(p, "ClubId", "ClubID")):
            continue
        if "קופון" in desc or _desc(p, "AdditionalIsCoupon") == "1" or _desc(p, "RewardType") == "2":
            continue
        if _num(_desc(p, "MinPurchaseAmnt", "MinPurchaseAmount")) > 0:
            continue
        start = _date(_desc(p, "PromotionStartDateTime", "PromotionStartDate"))
        end = _date(_desc(p, "PromotionEndDateTime", "PromotionEndDate"))
        if (start and start > now) or (end and end < now):
            continue
        min_qty = _num(_desc(p, "MinQty")) or 1
        total = _num(_desc(p, "DiscountedPrice"))
        if total <= 0:
            continue
        if min_qty < 1:  # weighted items: price is per unit (kg)
            min_qty = 1
        unit = total / min_qty
        end_s = end.strftime("%Y-%m-%d") if end else ""
        for c in p.iter():
            if c.tag.lower() != "itemcode" or not c.text:
                continue
            code = c.text.strip().lstrip("0")
            if code not in regular or unit >= regular[code][1] - 0.001:
                continue
            cur = best.get(code)
            if cur is None or unit < cur[1] / cur[0]:
                best[code] = [round(min_qty, 2), round(total, 2), desc, end_s]
    return best
