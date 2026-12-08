"""Print the start of a (possibly gzipped/zipped) XML file. Usage: python peek.py <file> [chars]"""
import gzip
import io
import sys
import zipfile
from pathlib import Path


def read_any(path: Path) -> bytes:
    raw = path.read_bytes()
    if raw[:2] == b"\x1f\x8b":
        return gzip.decompress(raw)
    if raw[:2] == b"PK":
        with zipfile.ZipFile(io.BytesIO(raw)) as z:
            return z.read(z.namelist()[0])
    return raw


def decode(data: bytes) -> str:
    for enc in ("utf-8-sig", "utf-16", "cp1255"):
        try:
            return data.decode(enc)
        except UnicodeDecodeError:
            continue
    return data.decode("utf-8", "replace")


if __name__ == "__main__":
    text = decode(read_any(Path(sys.argv[1])))
    n = int(sys.argv[2]) if len(sys.argv) > 2 else 2000
    sys.stdout.reconfigure(encoding="utf-8")
    print(f"[total chars: {len(text)}]")
    print(text[:n])
