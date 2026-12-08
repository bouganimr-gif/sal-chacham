"""Download files from laibcatalog.co.il (Victory and others).

Usage: python laib.py <chain_id> <file_type> <out_dir> [branch_value] [limit]
  file_type: storesfull | pricefull | promofull | price | promo
  e.g. python laib.py 7290696200003 storesfull data/raw/victory
"""
import html
import http.cookiejar
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://laibcatalog.co.il/"


def main() -> None:
    chain, ftype, out = sys.argv[1], sys.argv[2], Path(sys.argv[3])
    branch = sys.argv[4] if len(sys.argv) > 4 else "-1"
    limit = int(sys.argv[5]) if len(sys.argv) > 5 else 1
    out.mkdir(parents=True, exist_ok=True)

    opener = urllib.request.build_opener(urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar()))
    opener.addheaders = [("User-Agent", "Mozilla/5.0 price-compare-mvp")]
    page = opener.open(BASE, timeout=60).read().decode("utf-8", "replace")

    def hidden(name: str) -> str:
        m = re.search(rf'name="{re.escape(name)}"[^>]*value="([^"]*)"', page)
        return html.unescape(m.group(1)) if m else ""

    form = {k: hidden(k) for k in ("__VIEWSTATE", "__VIEWSTATEGENERATOR", "__EVENTVALIDATION")}
    form.update({
        "__EVENTTARGET": "", "__EVENTARGUMENT": "", "__LASTFOCUS": "",
        "ctl00$MainContent$chain": chain,
        "ctl00$MainContent$subChain": "-1",
        "ctl00$MainContent$branch": branch,
        "ctl00$MainContent$txtDate": sys.argv[6] if len(sys.argv) > 6 else hidden("ctl00$MainContent$txtDate"),
        "ctl00$MainContent$fileType": ftype,
        "ctl00$MainContent$btnSearch": "חיפוש",
    })
    result = opener.open(BASE, urllib.parse.urlencode(form).encode(), timeout=120).read().decode("utf-8", "replace")
    links = [html.unescape(l) for l in re.findall(r'href="([^"]+\.(?:gz|xml|zip))"', result, re.I)]
    print(f"{len(links)} files found")
    for link in links[:limit]:
        url = urllib.parse.urljoin(BASE, link.replace("\\", "/"))
        data = opener.open(urllib.parse.quote(url, safe=":/?&=%"), timeout=120).read()
        name = url.rsplit("/", 1)[-1]
        (out / name).write_bytes(data)
        print(f"{name}\t{len(data)} bytes")


if __name__ == "__main__":
    main()
