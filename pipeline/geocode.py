"""Address -> (lat, lon) with OpenStreetMap's free Nominatim service, cached in a file.

Nominatim's rules: at most 1 request per second and an identifying User-Agent.
Each address is looked up once; after that it comes from the cache file.
"""
import json
import re
import time
import urllib.parse
import urllib.request
from pathlib import Path

URL = "https://nominatim.openstreetmap.org/search?"
UA = "supermarket-price-compare-mvp/0.1"
# Rough box around our area, to reject results that land elsewhere in Israel.
BOX = (31.98, 32.16, 34.73, 34.87)  # lat_min, lat_max, lon_min, lon_max

# Addresses written in the chains' files in a way the map service can't read.
FIXES = {
    "גולדהמאיר  7": "גולדה מאיר 7",
    "כישור 22, חולון, ישראל": "הכישור 22",   # Hatzi Hinam Holon; the street is "הכישור"
    "קינג גורג 8": "המלך ג'ורג' 8",
    "אסותא רמת החייל": "הברזל 20",
    "חולון הפלד 270": "הפלד",  # no house number in the file: street only
    "יהודה מכבי 81": "יהודה המכבי 81",
    "יהודה מכבי 69": "יהודה המכבי 69",
    "1 אחי מאיר": "אבא אחימאיר 1",
    "הדרור 2": "הדרור 2, יפו",
}


class _Retry(Exception):
    """The service failed (not 'address not found'): don't remember the failure."""


class Geocoder:
    def __init__(self, cache_file: Path) -> None:
        self.file = cache_file
        self.cache: dict = json.loads(cache_file.read_text(encoding="utf-8")) if cache_file.exists() else {}
        self._last = 0.0

    def save(self) -> None:
        self.file.write_text(json.dumps(self.cache, ensure_ascii=False, indent=1), encoding="utf-8")

    def _query(self, q: str) -> tuple[float, float] | None:
        wait = 1.1 - (time.time() - self._last)
        if wait > 0:
            time.sleep(wait)
        self._last = time.time()
        params = urllib.parse.urlencode({"q": q, "format": "json", "limit": 1, "countrycodes": "il"})
        req = urllib.request.Request(URL + params, headers={"User-Agent": UA, "Accept-Language": "he"})
        try:
            with urllib.request.urlopen(req, timeout=30) as r:
                res = json.loads(r.read())
        except Exception as e:
            raise _Retry(str(e)) from e
        if not res:
            return None
        lat, lon = float(res[0]["lat"]), float(res[0]["lon"])
        if not (BOX[0] <= lat <= BOX[1] and BOX[2] <= lon <= BOX[3]):
            return None
        return round(lat, 6), round(lon, 6)

    def locate(self, address: str, city: str) -> tuple[float, float] | None:
        key = f"{address}|{city}"
        if key in self.cache:
            v = self.cache[key]
            return tuple(v) if v else None
        clean = FIXES.get(address, address)
        clean = re.split(r"\sפינת\s|\sק\.", clean)[0]          # "X 130 פינת Y" -> "X 130"
        clean = re.sub(r"^(רח['.]?|רחוב)\s*", "", clean)        # "רח' דרויאנוב 5" -> "דרויאנוב 5"
        clean = re.sub(r"[,\s]*ישראל[,\s]*$", "", clean)          # "..., חולון, ישראל" (not "תפוצות ישראל 6")
        for name in (city, "רמת גן", "חולון", "תל אביב", "בת ים", "גבעתיים"):
            clean = clean.replace(name, " ")
        clean = re.sub(r"[\"',]", " ", clean)
        clean = re.sub(r"\s+", " ", clean).strip()
        tries = [f"{clean}, {city}"]
        street = re.sub(r"\d+", "", clean).strip()
        nums = re.findall(r"\d+", clean)
        if nums and street:
            tries.append(f"{street} {nums[0]}, {city}")  # "17 Herzl" -> "Herzl 17"
        if street:
            tries.append(f"{street}, {city}")  # street only, less accurate
        result = None
        try:
            for q in tries:
                result = self._query(q)
                if result:
                    break
        except _Retry:
            return None  # try again on the next run
        self.cache[key] = list(result) if result else None
        return result
