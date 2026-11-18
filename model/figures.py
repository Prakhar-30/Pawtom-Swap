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
    fig, ax = figure(t, 8, 3.6)
    groups = ["Original design\n(held charges)", "Shipped\n(immediate donation)"]
    first, later = [96.7, 38.6], [49.1, 39.7]
    y = [1.0, 0.0]
    h = 0.34
    b1 = ax.barh([v + h / 2 + 0.02 for v in y], first, height=h, color=t["s1"], label="first swap in a window")
    b2 = ax.barh([v - h / 2 - 0.02 for v in y], later, height=h, color=t["s2"], label="later swap in a window")
    for bars in (b1, b2):
        for b in bars:
            x = b.get_width() + 1.5 if abs(b.get_width() - 40) > 3 else 42.5
            ax.text(x, b.get_y() + b.get_height() / 2, f"{b.get_width():.1f}k", va="center",
                    color=t["text"], fontsize=9)
    ax.axvline(40, color=t["text2"], linewidth=1, linestyle=(0, (4, 3)))
    ax.text(40.8, -0.42, "40k target", color=t["text2"], fontsize=8, va="center")
    ax.set_yticks(y, groups)
    ax.set_xlim(0, 110)
    style(ax, t, "Extra gas per swap vs. a plain v4 pool (cold storage)", "thousand gas")
    ax.grid(True, axis="x", color=t["grid"])
    ax.grid(False, axis="y")
    leg = ax.legend(loc="lower right", frameon=False, fontsize=9)
    for txt in leg.get_texts():
        txt.set_color(t["text"])
    save(fig, "gas", mode)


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
    path = os.path.join(HERE, "results", "backtest.json")
    if not os.path.exists(path):
        return
    with open(path) as f:
        res = json.load(f)
    t = THEMES[mode]
    lams = sorted({r["retail_per_minute"] for r in res})
    adv = {}
    for lam in lams:
        for seed in sorted({r["seed"] for r in res}):
            a = next(r for r in res if r["retail_per_minute"] == lam and r["experiment"] == "A" and r["seed"] == seed)
            b = next(r for r in res if r["retail_per_minute"] == lam and r["experiment"] == "B" and r["seed"] == seed)
            pa = next(v for k, v in a["pools"].items() if k.startswith("Pawtom"))["lp_pnl_pct_per_year"]
            pb = next(v for k, v in b["pools"].items() if k.startswith("plain 4.5"))["lp_pnl_pct_per_year"]
            adv.setdefault(lam, []).append(pa - pb)
    fig, ax = figure(t)
    xs = list(range(len(lams)))
    mids = [sum(v) / len(v) for v in (adv[lam] for lam in lams)]
    lows = [m - min(adv[lam]) for m, lam in zip(mids, lams)]
    highs = [max(adv[lam]) - m for m, lam in zip(mids, lams)]
    colors = [t["s1"] if m >= 0 else t["s2"] for m in mids]
    ax.bar(xs, mids, width=0.55, color=colors, yerr=[lows, highs], ecolor=t["text2"], capsize=3)
    for x, m in zip(xs, mids):
        ax.text(x, m + (0.6 if m >= 0 else -0.6), f"{m:+.1f}", ha="center", va="bottom" if m >= 0 else "top",
                color=t["text"], fontsize=9)
    ax.axhline(0, color=t["text2"], linewidth=1)
    ax.set_xticks(xs, [f"{lam:g}" for lam in lams])
    style(ax, t, "Pawtom LP P&L minus a plain 4.5 bps pool's, per year (2020–2026)",
          "retail orders per minute (0.02% of capital each)", "percentage points per year")
    save(fig, "backtest", mode)


def main():
    os.makedirs(OUT, exist_ok=True)
    for mode in THEMES:
        kernel(mode)
        gas(mode)
        history(mode)
        backtest(mode)
        wavepacket_gif(mode)
    print("figures written to", OUT)
    for name in sorted(os.listdir(OUT)):
        print(f"  {name:28s} {os.path.getsize(os.path.join(OUT, name)) / 1024:7.1f} KB")


if __name__ == "__main__":
    main()
