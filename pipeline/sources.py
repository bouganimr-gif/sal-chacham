"""Downloaders for the chains' price-transparency sites. Everything stays in memory."""
import html
import http.cookiejar
import json
import re
import time
import urllib.parse
import urllib.request

UA = "Mozilla/5.0 (price-compare-mvp)"


def _open(opener, url: str, data: bytes | None = None, tries: int = 3) -> bytes:
    for i in range(tries):
        try:
            with opener.open(url, data, timeout=120) as r:
                return r.read()
        except Exception:
            if i == tries - 1:
                raise
            time.sleep(3 * (i + 1))
    raise RuntimeError("unreachable")


class Shufersal:
    """prices.shufersal.co.il: public page with links per category and store."""

    BASE = "https://prices.shufersal.co.il/FileObject/UpdateCategory?catID={cat}&storeId={store}"
    CATS = {"stores": 5, "price": 2, "promo": 4}

    def __init__(self) -> None:
        self.opener = urllib.request.build_opener()
        self.opener.addheaders = [("User-Agent", UA)]

    def _links(self, cat: int, store: int) -> list[str]:
        page = _open(self.opener, self.BASE.format(cat=cat, store=store)).decode("utf-8", "replace")
        return [html.unescape(l) for l in re.findall(r'href="(https://pricesprodpublic[^"]+)"', page)]

    def stores_file(self) -> bytes:
        return _open(self.opener, self._links(self.CATS["stores"], 0)[0])

    def store_file(self, kind: str, store_id: str) -> bytes | None:
        links = self._links(self.CATS[kind], int(store_id))
        # newest first: sort by the file name (it ends with the date and time)
        links.sort(key=lambda l: l.split("?")[0].rsplit("/", 1)[-1], reverse=True)
        return _open(self.opener, links[0]) if links else None


class HaziHinam:
    """shop.hazi-hinam.co.il/Prices: public pages listing today's files (t=1 prices, 2 promos, 3 stores)."""

    BASE = "https://shop.hazi-hinam.co.il/Prices?p={page}&s=&f=&t={t}&d="
    TYPES = {"stores": 3, "price": 1, "promo": 2}

    def __init__(self) -> None:
        self.opener = urllib.request.build_opener()
        self.opener.addheaders = [("User-Agent", UA)]
        self._cache: dict[int, list[str]] = {}

    def _links(self, t: int) -> list[str]:
        if t not in self._cache:
            links: list[str] = []
            for page in range(1, 30):
                html_ = _open(self.opener, self.BASE.format(page=page, t=t)).decode("utf-8", "replace")
                found = re.findall(r'href="(https://[^"]+/regulatories/[^"]+\.gz)"', html_)
                if not found:
                    break
                links += found
            self._cache[t] = links
        return self._cache[t]

    def _newest(self, links: list[str]) -> bytes | None:
        # file names end with -YYYYMMDD-HHMMSS.gz
        links = sorted(links, key=lambda l: l.rsplit("/", 1)[-1].rsplit("-", 2)[-2:], reverse=True)
        return _open(self.opener, links[0]) if links else None

    def stores_file(self) -> bytes:
        data = self._newest([l for l in self._links(3) if "/Stores" in l])
        if data is None:
            raise RuntimeError("no Stores file")
        return data

    def store_file(self, kind: str, store_id: str) -> bytes | None:
        prefix = {"price": "PriceFull", "promo": "PromoFull"}[kind]
        pad = store_id.zfill(3)
        return self._newest([l for l in self._links(self.TYPES[kind])
                             if l.rsplit("/", 1)[-1].startswith(prefix) and f"-{pad}-" in l])


class Cerberus:
    """url.publishedprices.co.il: public login (username, empty password), then a file list."""

    BASE = "https://url.publishedprices.co.il"

    def __init__(self, username: str) -> None:
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.opener.addheaders = [("User-Agent", UA)]
        self.csrf = ""
        self._files: list[str] | None = None
        self._login(username)

    def _token(self, page: bytes) -> str:
        m = re.search(rb'name="csrftoken" content="([^"]+)"', page)
        return m.group(1).decode() if m else self.csrf

    def _login(self, user: str) -> None:
        self.csrf = self._token(_open(self.opener, self.BASE + "/login"))
        body = urllib.parse.urlencode({"username": user, "password": "", "csrftoken": self.csrf}).encode()
        self.csrf = self._token(_open(self.opener, self.BASE + "/login/user", body))

    def files(self) -> list[str]:
        if self._files is None:
            body = urllib.parse.urlencode(
                {"sSearch": "", "iDisplayLength": 100000, "cd": "/", "csrftoken": self.csrf}
            ).encode()
            raw = _open(self.opener, self.BASE + "/file/json/dir", body)
            self._files = [row["name"] for row in json.loads(raw)["aaData"]]
        return self._files

    def _latest(self, prefix: str) -> bytes | None:
        names = sorted((n for n in self.files() if n.startswith(prefix)), reverse=True)
        return _open(self.opener, self.BASE + "/file/d/" + urllib.parse.quote(names[0])) if names else None

    def stores_file(self) -> bytes:
        data = self._latest("Stores")
        if data is None:
            raise RuntimeError("no Stores file")
        return data

    def store_file(self, kind: str, store_id: str) -> bytes | None:
        prefix = {"price": "PriceFull", "promo": "PromoFull"}[kind]
        pad = store_id.zfill(3)
        names = [n for n in self.files() if n.startswith(prefix) and f"-{pad}-" in n]
        if not names:
            return None
        name = sorted(names, key=lambda n: n.rsplit("-", 2)[-2:], reverse=True)[0]
        return _open(self.opener, self.BASE + "/file/d/" + urllib.parse.quote(name))
