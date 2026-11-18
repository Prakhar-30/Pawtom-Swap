#!/usr/bin/env python3
"""Download Binance ETH/USDT 1-minute klines from the public archive (data.binance.vision).

Writes model/data/ETHUSDT-1m.csv with columns: unix_seconds,close,volume (base asset).
Each monthly zip is verified against Binance's published SHA-256 checksum.

Usage:  python3 model/fetch_binance.py [first YYYY-MM] [last YYYY-MM]
        default: 2020-11 .. 2026-10 (six years)
"""
import csv
import hashlib
import io
import os
import sys
import urllib.request
import zipfile

BASE = "https://data.binance.vision/data/spot/monthly/klines/ETHUSDT/1m/ETHUSDT-1m-{ym}.zip"
HERE = os.path.dirname(os.path.abspath(__file__))
OUT_DIR = os.path.join(HERE, "data")
OUT = os.path.join(OUT_DIR, "ETHUSDT-1m.csv")


def months(first: str, last: str):
    y, m = map(int, first.split("-"))
    ly, lm = map(int, last.split("-"))
    while (y, m) <= (ly, lm):
        yield f"{y:04d}-{m:02d}"
        m += 1
        if m == 13:
            y, m = y + 1, 1


def fetch(url: str) -> bytes:
    with urllib.request.urlopen(url, timeout=120) as r:
        return r.read()


def month_rows(ym: str):
    url = BASE.format(ym=ym)
    blob = fetch(url)
    want = fetch(url + ".CHECKSUM").decode().split()[0]
    got = hashlib.sha256(blob).hexdigest()
    if got != want:
        raise SystemExit(f"checksum mismatch for {ym}: {got} != {want}")
    with zipfile.ZipFile(io.BytesIO(blob)) as z:
        name = z.namelist()[0]
        with z.open(name) as f:
            for row in csv.reader(io.TextIOWrapper(f)):
                if not row or not row[0].isdigit():
                    continue  # header line in some files
                t = int(row[0])
                # Spot timestamps are milliseconds before 2025 and microseconds from 2025 onwards.
                t = t // 1_000_000 if t > 10**14 else t // 1000
                yield t, row[4], row[5]  # open time, close, volume


def main():
    first = sys.argv[1] if len(sys.argv) > 1 else "2020-11"
    last = sys.argv[2] if len(sys.argv) > 2 else "2026-10"
    os.makedirs(OUT_DIR, exist_ok=True)
    n = 0
    last_t = -1
    with open(OUT, "w", newline="") as out:
        w = csv.writer(out)
        w.writerow(["unix_seconds", "close", "volume"])
        for ym in months(first, last):
            k = 0
            for t, close, vol in month_rows(ym):
                if t <= last_t:
                    continue  # guard against overlaps / duplicates
                w.writerow([t, close, vol])
                last_t = t
                k += 1
            n += k
            print(f"{ym}: {k} minutes", flush=True)
    print(f"wrote {n} rows to {OUT}")


if __name__ == "__main__":
    main()
