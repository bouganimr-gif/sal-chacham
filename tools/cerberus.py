"""Download files from the shared 'Cerberus' price site (url.publishedprices.co.il).

Chains log in with a public username and an empty password (as the law requires public access).
Usage: python cerberus.py <username> <out_dir> <name_filter> [limit]
  e.g. python cerberus.py RamiLevi data/raw/ramilevi Stores 1
"""
import http.cookiejar
import json
import re
import sys
import urllib.parse
import urllib.request
from pathlib import Path

BASE = "https://url.publishedprices.co.il"


class Session:
    def __init__(self) -> None:
        self.opener = urllib.request.build_opener(
            urllib.request.HTTPCookieProcessor(http.cookiejar.CookieJar())
        )
        self.opener.addheaders = [("User-Agent", "Mozilla/5.0 price-compare-mvp")]
        self.csrf = ""

    def get(self, path: str) -> bytes:
        with self.opener.open(BASE + path, timeout=120) as r:
            return r.read()

    def post(self, path: str, data: dict) -> bytes:
        body = urllib.parse.urlencode(data).encode()
        with self.opener.open(BASE + path, body, timeout=120) as r:
            return r.read()

    def _token(self, page: bytes) -> str:
        m = re.search(rb'name="csrftoken" content="([^"]+)"', page)
        return m.group(1).decode() if m else self.csrf

    def login(self, user: str) -> None:
        self.csrf = self._token(self.get("/login"))
        page = self.post("/login/user", {"username": user, "password": "", "csrftoken": self.csrf})
        self.csrf = self._token(page)

    def list_files(self, search: str = "") -> list[str]:
        raw = self.post(
            "/file/json/dir",
            {"sSearch": search, "iDisplayLength": 100000, "cd": "/", "csrftoken": self.csrf},
        )
        return [row["name"] for row in json.loads(raw)["aaData"]]


def main() -> None:
    user, out, flt = sys.argv[1], Path(sys.argv[2]), sys.argv[3]
    limit = int(sys.argv[4]) if len(sys.argv) > 4 else 1
    out.mkdir(parents=True, exist_ok=True)
    s = Session()
    s.login(user)
    names = sorted((n for n in s.list_files(flt) if flt in n), reverse=True)
    print(f"{len(names)} files match '{flt}'")
    for name in names[:limit]:
        data = s.get("/file/d/" + urllib.parse.quote(name))
        (out / name).write_bytes(data)
        print(f"{name}\t{len(data)} bytes")


if __name__ == "__main__":
    main()
