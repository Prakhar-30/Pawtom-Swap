#!/usr/bin/env python3
"""Render the README figures (light and dark variants) into assets/img/.

Usage: python3 model/figures.py        (needs matplotlib, numpy, pillow)
Inputs: model/history/eth_usdc_daily.csv, model/results/backtest.json (if present).
"""
import csv
import datetime as dt
import json
import math
import os

import matplotlib

matplotlib.use("Agg")
import matplotlib.pyplot as plt  # noqa: E402
from matplotlib import animation  # noqa: E402

from pawtom_model import avg_k  # noqa: E402

HERE = os.path.dirname(os.path.abspath(__file__))
ROOT = os.path.dirname(HERE)
OUT = os.path.join(ROOT, "assets", "img")

# Reference palette (validated: first three categorical slots, all pairs, both modes).
THEMES = {
    "light": dict(surface="#fcfcfb", text="#0b0b0b", text2="#52514e", grid="#e4e3df", band="#ecebe7",
                  s1="#2a78d6", s2="#eb6834", s3="#1baf7a"),
    "dark": dict(surface="#1a1a19", text="#f0efec", text2="#c3c2b7", grid="#33322f", band="#2b2a28",
                 s1="#3987e5", s2="#d95926", s3="#199e70"),
}

F0_BPS, CAP_BPS, W_BPS = 4.5, 40.0, 7.0  # ETH/USDC 5 bps class, 60 s window (w = 7 bps)


def style(ax, t, title=None, xlabel=None, ylabel=None):
    ax.set_facecolor(t["surface"])
    for side in ("top", "right"):
        ax.spines[side].set_visible(False)
    for side in ("left", "bottom"):
        ax.spines[side].set_color(t["grid"])
    ax.tick_params(colors=t["text2"], labelsize=9, length=0)
    ax.grid(True, axis="y", color=t["grid"], linewidth=0.8)
    ax.set_axisbelow(True)
    if title:
        ax.set_title(title, loc="left", color=t["text"], fontsize=12, fontweight="bold", pad=10)
    if xlabel:
        ax.set_xlabel(xlabel, color=t["text2"], fontsize=10)
    if ylabel:
        ax.set_ylabel(ylabel, color=t["text2"], fontsize=10)


def figure(t, w=8, h=4.2):
    fig, ax = plt.subplots(figsize=(w, h), dpi=150)
    fig.patch.set_facecolor(t["surface"])
    return fig, ax


def save(fig, name, mode):
    fig.tight_layout()
    fig.savefig(os.path.join(OUT, f"{name}-{mode}.png"), facecolor=fig.get_facecolor())
    plt.close(fig)


# ---------------------------------------------------------------------------------------------------------------
def kernel(mode):
    """Rate a trade pays vs how far it moves the price from mu_c."""
    t = THEMES[mode]
    fig, ax = figure(t)
    moves = [i * 0.25 for i in range(0, 401)]  # 0 .. 100 bps
    rate = [F0_BPS + CAP_BPS * avg_k(0, m / 1e4, 0, W_BPS / 1e4, F0_BPS / 1e4) if m > 0 else F0_BPS for m in moves]
    ax.axvspan(0, F0_BPS, color=t["band"], zorder=0)
    ax.annotate("Heisenberg dead zone (±f₀)", (F0_BPS, 12), xytext=(9, 12), textcoords="data", va="center",
                color=t["text2"], fontsize=8, arrowprops=dict(arrowstyle="-", color=t["text2"], linewidth=0.8))
    ax.axhline(F0_BPS + CAP_BPS, color=t["text2"], linewidth=1, linestyle=(0, (4, 3)))
    ax.text(100, F0_BPS + CAP_BPS + 0.8, "cap: f₀ + c = 44.5 bps", ha="right", color=t["text2"], fontsize=8)
    ax.axhline(F0_BPS, color=t["text2"], linewidth=1, linestyle=(0, (4, 3)))
    ax.text(100, F0_BPS + 0.8, "base fee f₀ = 4.5 bps", ha="right", color=t["text2"], fontsize=8)
    ax.plot(moves, rate, color=t["s1"], linewidth=2)
    for m, label in ((0.2, "retail, +0.2 bps → 4.5 bps"), (35.5, "arbitrage, +35.5 bps → 29.5 bps")):
        r = F0_BPS + CAP_BPS * avg_k(0, m / 1e4, 0, W_BPS / 1e4, F0_BPS / 1e4)
        ax.plot([m], [r], "o", markersize=8, color=t["s1"], markeredgecolor=t["surface"], markeredgewidth=2)
        ax.annotate(label, (m, r), xytext=(10, -14 if m < 1 else -4), textcoords="offset points",
                    color=t["text"], fontsize=9)
    ax.set_xlim(0, 100)
    ax.set_ylim(0, 50)
    style(ax, t, "Rate paid vs. how far the trade moves the price from μc",
          "price move away from μc (bps)", "total rate paid (bps)")
    save(fig, "rate-vs-move", mode)


def wavepacket_gif(mode):
    """Animated collapse: an arbitrage drags the price away from mu_c and pays for the lost overlap."""
    t = THEMES[mode]
    fig, ax = figure(t, 8, 3.6)
    xs = [-30 + i * 0.25 for i in range(361)]  # -30 .. +60 bps
    path = [i * 0.75 for i in range(48)] + [35.5] * 10  # arb: 0 -> 35.5 bps, then pause
    frames = len(path) + 24  # then collapse

    def draw(k):
        ax.clear()
        if k < len(path):
            mu, u = 0.0, path[k]
            title = "Arbitrage moves the price away from the measured state"
        else:
            mu, u = 35.5, 35.5
            title = "Next window: the state collapses to the new price"
        psi = [math.exp(-((x - mu) ** 2) / (2 * W_BPS ** 2)) for x in xs]
        ax.axvspan(mu - F0_BPS, mu + F0_BPS, color=t["band"], zorder=0)
        ax.fill_between(xs, psi, color=t["s1"], alpha=0.18, linewidth=0)
        ax.plot(xs, psi, color=t["s1"], linewidth=2)
        if k < len(path) and u > F0_BPS:
            seg = [x for x in xs if F0_BPS <= x <= u]
            ax.fill_between(seg, [1 - math.exp(-((x - F0_BPS) ** 2) / (2 * W_BPS ** 2)) for x in seg],
                            color=t["s2"], alpha=0.55, linewidth=0)
        ax.axvline(u, color=t["s2"], linewidth=2)
        ax.text(u + 1, 1.12, "price", color=t["text"], fontsize=9)
        ax.text(mu, -0.16, "μc", ha="center", color=t["text"], fontsize=10)
        rate = F0_BPS + CAP_BPS * avg_k(0, u / 1e4, 0, W_BPS / 1e4, F0_BPS / 1e4) if k < len(path) and u > 0 \
            else F0_BPS
        ax.text(59, 1.12, f"rate paid: {rate:4.1f} bps", ha="right", color=t["text"], fontsize=10,
                fontweight="bold")
        ax.set_xlim(-30, 60)
        ax.set_ylim(-0.22, 1.3)
        ax.set_yticks([])
        style(ax, t, title, "log-price relative to the first measurement (bps)")
        ax.grid(False)
        ax.text(mu - 11, 0.72, "collapsed\nstate |ψ|²", ha="right", color=t["text"], fontsize=9)
        if k < len(path) and u > 22:
            ax.text(u - 1.5, 0.45, "charged:\n1 − F", ha="right", color=t["text"], fontsize=9)

    anim = animation.FuncAnimation(fig, draw, frames=frames, interval=80)
    fig.subplots_adjust(left=0.04, right=0.98, top=0.88, bottom=0.17)
    anim.save(os.path.join(OUT, f"collapse-{mode}.gif"), writer=animation.PillowWriter(fps=12),
              savefig_kwargs={"facecolor": t["surface"]})
    plt.close(fig)


def gas(mode):
    t = THEMES[mode]
    fig, ax = figure(t, 8, 4.2)
    groups = ["Original design\n(held charges)", "Before optimisation", "Optimised"]
    first, later = [96.7, 39.8, 24.1], [49.1, 39.3, 29.6]
    y = [2.0, 1.0, 0.0]
    h = 0.34
    b1 = ax.barh([v + h / 2 + 0.02 for v in y], first, height=h, color=t["s1"], label="first swap in a window")
    b2 = ax.barh([v - h / 2 - 0.02 for v in y], later, height=h, color=t["s2"], label="later swap in a window")
    for bars in (b1, b2):
        for b in bars:
            wd = b.get_width()
            x = wd + 1.5 if not 23 < wd < 33 else 31.2  # keep the label clear of the target line
            ax.text(x, b.get_y() + b.get_height() / 2, f"{b.get_width():.1f}k", va="center",
                    color=t["text"], fontsize=9)
    ax.axvline(30, color=t["text2"], linewidth=1, linestyle=(0, (4, 3)))
    ax.text(30.8, -0.42, "30k target", color=t["text2"], fontsize=8, va="center")
    ax.set_yticks(y, groups)
    ax.set_xlim(0, 110)
    style(ax, t, "Extra gas per charged swap vs. a plain v4 pool (cold storage)", "thousand gas")
    ax.grid(True, axis="x", color=t["grid"])
    ax.grid(False, axis="y")
    leg = ax.legend(loc="lower right", frameon=False, fontsize=9)
    for txt in leg.get_texts():
        txt.set_color(t["text"])
    save(fig, "gas", mode)


def split(mode):
    """Total charge when one +40 bps move is split into n swaps within a window, relative to one swap."""
    from split_invariance import series
    t = THEMES[mode]
    fig, ax = figure(t, 8, 3.8)
    rows = series()
    ns = [r[0] for r in rows]
    ax.plot(ns, [100 * r[1] for r in rows], color=t["s1"], linewidth=2.2, marker="o", markersize=3.5,
            label="Pawtom (path-averaged charge)")
    ax.plot(ns, [100 * r[2] for r in rows], color=t["s2"], linewidth=2.2, marker="o", markersize=3.5,
            label="linear anchor surcharge (Ekubo-style)")
    ax.set_ylim(0, 110)
    ax.set_xlim(0.5, max(ns) + 0.5)
    ax.set_xticks([1, 2, 5, 10, 15, 20])
    style(ax, t, "The same +40 bps move split into n swaps within one window",
          "number of swaps", "total charge, % of one swap")
    ax.grid(True, color=t["grid"])
    leg = ax.legend(loc="lower left", frameon=False, fontsize=9)
    for txt in leg.get_texts():
        txt.set_color(t["text"])
    save(fig, "split", mode)


def history(mode):
    t = THEMES[mode]
    days, closes, rates = [], [], []
    with open(os.path.join(HERE, "history", "eth_usdc_daily.csv")) as f:
        rows = list(csv.DictReader(f))
    for r in rows[1:]:
        days.append(dt.datetime.fromtimestamp(int(r["day_unix"]), dt.timezone.utc))
        closes.append(float(r["close"]))
        out = int(r["expected_out"])
        rates.append(1e4 * int(r["expected_charge"]) / out if out else 0.0)
    fig, (a1, a2) = plt.subplots(2, 1, figsize=(8, 5.2), dpi=150, sharex=True,
                                 gridspec_kw={"height_ratios": [1.1, 1]})
    fig.patch.set_facecolor(t["surface"])
    a1.plot(days, closes, color=t["s1"], linewidth=1.5)
    style(a1, t, "Six years of daily ETH/USDC replayed through the hook", None, "ETH price (USD)")
    a2.bar(days, rates, width=1.0, color=t["s2"], linewidth=0)
    style(a2, t, None, None, "collapse charge (bps)")
    a2.axhline(CAP_BPS, color=t["text2"], linewidth=1, linestyle=(0, (4, 3)))
    a2.text(days[-1], CAP_BPS + 1, "cap 40 bps", ha="right", color=t["text2"], fontsize=8)
    a2.set_ylim(0, 45)
    save(fig, "history", mode)


def backtest(mode):
    """LP loss cut and retail price relief vs. the status quo (a standard 5 bps pool), by retail intensity."""
    path = os.path.join(HERE, "results", "backtest.json")
    if not os.path.exists(path):
        return
    with open(path) as f:
        res = json.load(f)
    if not any(r["experiment"] == "C" for r in res):
        return
    t = THEMES[mode]

    def pool(r, prefix):
        return next(v for k, v in r["pools"].items() if k.startswith(prefix))

    def mean(rs, prefix, key):
        return sum(pool(r, prefix)[key] for r in rs) / len(rs)

    def market_cost(rs, a, b):
        num = sum(pool(r, x)["retail_cost_bps"] * pool(r, x)["retail_trades"] for r in rs for x in (a, b))
        return num / sum(pool(r, x)["retail_trades"] for r in rs for x in (a, b))

    lams = sorted({r["retail_per_minute"] for r in res})
    lp_cut, price_cut = [], []
    for lam in lams:
        a = [r for r in res if r["retail_per_minute"] == lam and r["experiment"] == "A"]
        c = [r for r in res if r["retail_per_minute"] == lam and r["experiment"] == "C"]
        lp_cut.append(100 * (1 - mean(a, "Pawtom", "lp_pnl_pct") / mean(c, "plain 5 bps (status", "lp_pnl_pct")))
        price_cut.append(100 * (1 - market_cost(a, "Pawtom", "plain 5 bps (rival")
                                / market_cost(c, "plain 5 bps (status", "plain 5 bps (rival")))
    fig, ax = figure(t)
    xs = list(range(len(lams)))
    wbar = 0.36
    b1 = ax.bar([x - wbar / 2 - 0.01 for x in xs], lp_cut, width=wbar, color=t["s1"], label="LP loss cut")
    b2 = ax.bar([x + wbar / 2 + 0.01 for x in xs], price_cut, width=wbar, color=t["s2"],
                label="retail price cut (whole market)")
    for bars in (b1, b2):
        for b in bars:
            ax.text(b.get_x() + b.get_width() / 2, b.get_height() + 0.2, f"{b.get_height():.1f}%", ha="center",
                    va="bottom", color=t["text"], fontsize=8.5)
    ax.set_xticks(xs, [f"{lam:g}" for lam in lams])
    ax.set_ylim(0, max(lp_cut + price_cut) * 1.22)
    style(ax, t, "With Pawtom vs. the status quo (a standard 5 bps pool), ETH/USDC 2020–2026",
          "retail orders per minute (0.02% of capital each)", "% better than the status quo")
    leg = ax.legend(loc="upper right", frameon=False, fontsize=9)
    for txt in leg.get_texts():
        txt.set_color(t["text"])
    save(fig, "backtest", mode)


def _progression(lam):
    """Seed-averaged monthly series for experiments A (Pawtom), B (plain 4.5 bps) and C (status quo) at `lam`."""
    path = os.path.join(HERE, "results", "backtest_monthly.json")
    if not os.path.exists(path):
        return None
    with open(path) as f:
        data = json.load(f)
    cols = {c: i for i, c in enumerate(data["columns"])}
    out = {}
    for exp in ("A", "B", "C"):
        runs = [r["monthly"] for r in data["runs"] if r["experiment"] == exp and r["retail_per_minute"] == lam]
        if not runs:
            return None
        months = [row[0] for row in runs[0]]
        lp, cost = [], []
        for i in range(len(months)):
            lp.append(sum(r[i][cols["mine_lp_pnl"]] for r in runs) / len(runs))
            # market-wide retail: both pools' cumulative cost / notional (same order size on both pools)
            c = sum(r[i][cols["mine_retail_cost"]] + r[i][cols["rival_retail_cost"]] for r in runs)
            n = sum(r[i][cols["mine_retail_notional"]] + r[i][cols["rival_retail_notional"]] for r in runs)
            cost.append(1e4 * c / n if n else float("nan"))
        out[exp] = dict(months=months, lp=lp, cost=cost)
    return out


PROGRESSION_LAM = 4.0


def progression(mode, lam=PROGRESSION_LAM):
    """Animated: cumulative LP loss indexed to the status quo, and market-wide retail price, month by month."""
    data = _progression(lam)
    if data is None:
        return
    t = THEMES[mode]
    months = [dt.datetime.strptime(m, "%Y-%m") for m in data["A"]["months"]]
    series = [("A", "with Pawtom", t["s1"]), ("C", "status quo: standard 5 bps", t["s2"]),
              ("B", "with a plain 4.5 bps pool", t["s3"])]
    base = data["C"]["lp"]
    index = {e: [100.0 * v / b if b else float("nan") for v, b in zip(data[e]["lp"], base)] for e, _, _ in series}
    start = 3  # first quarter: cumulative values too small to index meaningfully

    fig, (a1, a2) = plt.subplots(2, 1, figsize=(8, 6.4), dpi=150, sharex=True)
    fig.patch.set_facecolor(t["surface"])
    fig.subplots_adjust(left=0.1, right=0.74, top=0.86, bottom=0.08, hspace=0.36)
    lo1 = min(min(index[e][start:]) for e, _, _ in series)
    hi1 = max(max(index[e][start:]) for e, _, _ in series)
    lo2 = min(min(data[e]["cost"][start:]) for e, _, _ in series)
    hi2 = max(max(data[e]["cost"][start:]) for e, _, _ in series)
    frames = list(range(start, len(months))) + [len(months) - 1] * 18

    def draw(k):
        for ax in (a1, a2):
            ax.clear()
        a1.set_ylim(lo1 - 4, hi1 + 4)
        a2.set_ylim(lo2 - 0.1, hi2 + 0.1)
        for e, label, color in series:
            a1.plot(months[start:k + 1], index[e][start:k + 1], color=color, linewidth=2)
            a2.plot(months[start:k + 1], data[e]["cost"][start:k + 1], color=color, linewidth=2)
        for ax, values, fmt in ((a1, {e: index[e][k] for e, _, _ in series}, "{:.1f}"),
                                (a2, {e: data[e]["cost"][k] for e, _, _ in series}, "{:.2f} bps")):
            lo, hi = ax.get_ylim()
            # end labels in axes-fraction space, spread apart so close lines don't overlap
            placed = sorted(((values[e] - lo) / (hi - lo), e, label, color) for e, label, color in series)
            ys, gap = [], 0.17
            for frac, *_ in placed:
                ys.append(max(frac, ys[-1] + gap) if ys else frac)
            shift = max(0.0, ys[-1] - 0.97)
            for (frac, e, label, color), y in zip(placed, ys):
                ax.plot([months[k]], [values[e]], "o", markersize=7, color=color, markeredgecolor=t["surface"],
                        markeredgewidth=2)
                ax.annotate(f"{label}\n{fmt.format(values[e])}", (months[k], values[e]), xytext=(1.02, y - shift),
                            textcoords="axes fraction", va="center", fontsize=8, color=t["text"],
                            annotation_clip=False, arrowprops=dict(arrowstyle="-", color=color, linewidth=0.8))
        a1.axhline(100, color=t["text2"], linewidth=1, linestyle=(0, (4, 3)))
        a1.set_xlim(months[0], months[-1])
        style(a1, t, "LP loss vs. the status quo (standard 5 bps pool = 100; lower is better)", None,
              "cumulative LP loss index")
        style(a2, t, "Average price retail traders paid, whole market (lower is better)", None,
              "bps above the CEX price")
        fig.suptitle(f"Six years of ETH/USDC, month by month: {months[k]:%b %Y}", x=0.1, y=0.975, ha="left",
                     color=t["text"], fontsize=13, fontweight="bold")
        a2.text(0, -0.16, f"Competition backtest, {lam:g} retail orders/min, mean of 3 seeds; each market pairs the "
                "pool with a standard 5 bps rival.", transform=a2.transAxes, color=t["text2"], fontsize=7.5)

    anim = animation.FuncAnimation(fig, draw, frames=frames, interval=110)
    anim.save(os.path.join(OUT, f"progression-{mode}.gif"), writer=animation.PillowWriter(fps=9), dpi=90,
              savefig_kwargs={"facecolor": t["surface"]})
    draw(len(months) - 1)
    fig.savefig(os.path.join(OUT, f"progression-{mode}.png"), facecolor=t["surface"])
    plt.close(fig)


def main():
    os.makedirs(OUT, exist_ok=True)
    for mode in THEMES:
        kernel(mode)
        gas(mode)
        split(mode)
        history(mode)
        backtest(mode)
        wavepacket_gif(mode)
        progression(mode)
    print("figures written to", OUT)
    for name in sorted(os.listdir(OUT)):
        print(f"  {name:28s} {os.path.getsize(os.path.join(OUT, name)) / 1024:7.1f} KB")


if __name__ == "__main__":
    main()
