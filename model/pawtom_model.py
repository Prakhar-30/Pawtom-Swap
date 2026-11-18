#!/usr/bin/env python3
"""Reference model for the Pawtom Swap collapse charge (stdlib only).

Used to:
  * check the reference vectors from the product overview (section 4.6),
  * generate the parity vectors used by test/PawtomParity.t.sol.

Measurement ("collapse") happens at the first swap after the current collapse window has elapsed.
The window is either fixed (interval_min == interval_max) or adaptive:

    T = clamp( (k_t * z / sigma_s)^2 , interval_min, interval_max )

i.e. the time it takes the free packet to spread k_t dead-zones wide. sigma_s is per-second volatility.

Run:  python3 model/pawtom_model.py
"""
import math
import sys

SQRT_PI_2 = math.sqrt(math.pi / 2.0)

# Abramowitz & Stegun 7.1.26 (the same approximation used on-chain).
_P = 0.3275911
_A = (0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429)


def erf_as(x: float) -> float:
    if x == 0:
        return 0.0
    s = -1.0 if x < 0 else 1.0
    x = abs(x)
    t = 1.0 / (1.0 + _P * x)
    poly = t * (_A[0] + t * (_A[1] + t * (_A[2] + t * (_A[3] + t * _A[4]))))
    return s * (1.0 - poly * math.exp(-x * x))


def int_k(a: float, b: float, w: float, erf=math.erf) -> float:
    """Closed-form integral of K(x) = 1 - exp(-x^2 / 2w^2) from a to b."""
    s = w * math.sqrt(2.0)
    return (b - a) - w * SQRT_PI_2 * (erf(b / s) - erf(a / s))


def away_int(u0, u1, mc, w, z, erf=math.erf) -> float:
    a, b = u0 - mc, u1 - mc
    if b > a:
        lo, hi = max(a, z), b
        return int_k(lo - z, hi - z, w, erf) if hi > lo else 0.0
    lo, hi = b, min(a, -z)
    return int_k(-hi - z, -lo - z, w, erf) if hi > lo else 0.0


def avg_k(u0, u1, mc, w, z, erf=math.erf) -> float:
    d = abs(u1 - u0)
    return away_int(u0, u1, mc, w, z, erf) / d if d > 0 else 0.0


# --------------------------------------------------------------------------
# Pool model: full-range constant-product liquidity, static LP fee, exact-in.
# Mirrors test/PawtomParity.t.sol so the two can be compared swap by swap.
# --------------------------------------------------------------------------
class PawtomPool:
    def __init__(self, liquidity, sqrt_price, fee_pips, cap_pips, k_w, k_z, k_t,
                 sigma0, sigma_min, sigma_max, alpha, interval_min, interval_max, time):
        self.L = liquidity
        self.sp = sqrt_price  # sqrt(token1/token0), plain float
        self.fee = fee_pips / 1e6
        self.cap = cap_pips / 1e6
        self.k_w, self.k_z, self.k_t = k_w, k_z, k_t
        self.smin2, self.smax2 = sigma_min ** 2, sigma_max ** 2
        self.alpha = alpha  # EWMA weight per second
        self.imin, self.imax = interval_min, interval_max
        self.sigma2 = sigma0 ** 2  # per-second variance
        self.mu = self.u()
        self.last = time
        self.interval = self.next_interval()

    def u(self):
        return 2.0 * math.log(self.sp)

    def z(self):
        return self.k_z * self.fee

    def next_interval(self):
        if self.imin == self.imax:
            return self.imin
        t = (self.k_t * self.z()) ** 2 / self.sigma2
        return int(min(max(t, self.imin), self.imax))  # whole seconds, like the contract

    def w(self):
        return self.k_w * math.sqrt(self.sigma2) * math.sqrt(self.interval)

    def swap_exact_in(self, zero_for_one: bool, amount_in: float, time: int):
        u_start = self.u()
        if time >= self.last + self.interval:
            dt = time - self.last
            d = u_start - self.mu
            keep = (1.0 - self.alpha) ** dt
            # A window's move counts at most 4 sigma (MAX_SAMPLE_RATIO in the hook, PWT-13).
            self.sigma2 = keep * self.sigma2 + (1.0 - keep) * min(d * d / dt, 16.0 * self.sigma2)
            self.sigma2 = min(max(self.sigma2, self.smin2), self.smax2)
            self.mu = u_start
            self.last = time
            self.interval = self.next_interval()
        net = amount_in * (1.0 - self.fee)
        if zero_for_one:
            new_sp = self.L * self.sp / (self.L + net * self.sp)
            out = self.L * (self.sp - new_sp)
        else:
            new_sp = self.sp + net / self.L
            out = self.L * (1.0 / self.sp - 1.0 / new_sp)
        self.sp = new_sp
        k = avg_k(u_start, self.u(), self.mu, self.w(), self.z(), erf_as)
        surcharge = self.cap * k * out
        return out - surcharge, surcharge, k


REFERENCE_VECTORS = [
    # u0, u1, w, z, awayInt, avgK   (mu_c = 0)
    (0.0, 0.004, 0.0007, 0.0, 0.0031226801, 0.78067003),
    (0.0, 0.004, 0.0007, 0.0005, 0.0026226806, 0.65567015),
    (0.004, 0.001, 0.0007, 0.0005, 0.0, 0.0),
    (0.0, -0.006, 0.0007, 0.00045, 0.0046726801, 0.77878002),
    (0.002, -0.002, 0.0007, 0.00045, 0.0006962003, 0.17405007),
    (0.0, 0.0004, 0.0007, 0.00045, 0.0, 0.0),
]

# ETH/USDC 5 bps class, L2 timing. Must match defaultParams() in test/utils/PawtomFixture.sol.
SIGMA0_PER_SECOND = 0.0007 / math.sqrt(60.0)  # 7 bps per minute (the backtest's per-block sigma)
BASE_POOL = dict(liquidity=1_000_000.0, sqrt_price=1.0, fee_pips=450, cap_pips=4000,
                 k_w=1.0, k_z=1.0, k_t=1.5, sigma0=SIGMA0_PER_SECOND,
                 sigma_min=SIGMA0_PER_SECOND / 3, sigma_max=SIGMA0_PER_SECOND * 3,
                 alpha=0.005 / 60, interval_min=60, interval_max=60, time=1)
ADAPTIVE_POOL = dict(BASE_POOL, interval_min=12, interval_max=300)

PARITY_SWAPS = [
    # zeroForOne, amountIn (tokens), timestamp
    (False, 2000.0, 61),
    (False, 2000.0, 63),   # same window, later block
    (True, 500.0, 65),
    (True, 6000.0, 125),   # new window
    (False, 10.0, 127),
    (False, 3000.0, 250),  # two windows later
    (True, 100.0, 400),
]


def run(pool_cfg):
    pool = PawtomPool(**pool_cfg)
    rows = []
    for zfo, amt, t in PARITY_SWAPS:
        out, sur, k = pool.swap_exact_in(zfo, amt, t)
        rows.append((zfo, amt, t, out, sur, k, math.sqrt(pool.sigma2), pool.interval))
    return rows


def main():
    print("reference vectors (exact erf / A&S erf):")
    ok = True
    for u0, u1, w, z, want_a, want_k in REFERENCE_VECTORS:
        a = away_int(u0, u1, 0.0, w, z)
        a_as = away_int(u0, u1, 0.0, w, z, erf_as)
        k = avg_k(u0, u1, 0.0, w, z)
        good = abs(a - want_a) <= 1e-6 * max(abs(want_a), 1e-12) + 1e-12 and abs(k - want_k) < 1e-6
        ok &= good
        print(f"  {u0:+.4f}->{u1:+.4f} w={w} z={z}: awayInt={a:.10f} (A&S {a_as:.10f}) avgK={k:.8f} "
              f"{'OK' if good else 'MISMATCH'}")
    print("all reference vectors match" if ok else "REFERENCE MISMATCH")

    for name, cfg in (("fixed 60 s window", BASE_POOL), ("adaptive 12..300 s window", ADAPTIVE_POOL)):
        print(f"\nparity sequence, {name} (out, surcharge, avgK, sigma/s, interval):")
        for zfo, amt, t, out, sur, k, sig, iv in run(cfg):
            print(f"  zfo={zfo!s:5} in={amt:8.1f} t={t:4}: out={out:.10f} surcharge={sur:.10f} "
                  f"avgK={k:.8f} sigma={sig:.10f} interval={iv}")


    return ok


if __name__ == "__main__":
    sys.exit(0 if main() else 1)
