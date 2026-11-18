#!/usr/bin/env python3
"""Reference model for the Pawtom Swap collapse charge (stdlib only).

Used to:
  * check the reference vectors from the product overview (section 4.6),
  * generate the parity vectors used by test/PawtomParity.t.sol.

Run:  python3 model/pawtom_model.py
"""
import math

SQRT_PI_2 = math.sqrt(math.pi / 2.0)

# Abramowitz & Stegun 7.1.26 (the same approximation used on-chain).
_P = 0.3275911
_A = (0.254829592, -0.284496736, 1.421413741, -1.453152027, 1.061405429)


def erf_as(x: float) -> float:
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
    def __init__(self, liquidity, sqrt_price, fee_pips, cap_pips, k_w, k_z,
                 sigma0, sigma_min, sigma_max, alpha, block):
        self.L = liquidity
        self.sp = sqrt_price  # sqrt(token1/token0), plain float
        self.fee = fee_pips / 1e6
        self.cap = cap_pips / 1e6
        self.k_w, self.k_z = k_w, k_z
        self.smin2, self.smax2 = sigma_min ** 2, sigma_max ** 2
        self.alpha = alpha
        self.sigma2 = sigma0 ** 2
        self.mu = self.u()
        self.last_block = block

    def u(self):
        return 2.0 * math.log(self.sp)

    def swap_exact_in(self, zero_for_one: bool, amount_in: float, block: int):
        u_start = self.u()
        if block != self.last_block:
            db = block - self.last_block
            d = u_start - self.mu
            decay = (1.0 - self.alpha) ** db
            self.sigma2 = decay * self.sigma2 + (1.0 - decay) * d * d / db
            self.sigma2 = min(max(self.sigma2, self.smin2), self.smax2)
            self.mu = u_start
            self.last_block = block
        net = amount_in * (1.0 - self.fee)
        if zero_for_one:
            new_sp = self.L * self.sp / (self.L + net * self.sp)
            out = self.L * (self.sp - new_sp)
        else:
            new_sp = self.sp + net / self.L
            out = self.L * (1.0 / self.sp - 1.0 / new_sp)
        self.sp = new_sp
        u_end = self.u()
        w = self.k_w * math.sqrt(self.sigma2)
        z = self.k_z * self.fee
        k = avg_k(u_start, u_end, self.mu, w, z, erf_as)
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

# Scripted parity sequence (mirrors test/PawtomParity.t.sol).
PARITY_POOL = dict(liquidity=1_000_000.0, sqrt_price=1.0, fee_pips=450, cap_pips=4000,
                   k_w=1.0, k_z=1.0, sigma0=0.0007, sigma_min=0.0007 / 3,
                   sigma_max=0.0021, alpha=0.005, block=1)
PARITY_SWAPS = [
    # zeroForOne, amountIn (tokens), block
    (False, 2000.0, 2),
    (False, 2000.0, 2),
    (True, 500.0, 2),
    (True, 6000.0, 3),
    (False, 10.0, 3),
    (False, 3000.0, 5),
    (True, 100.0, 6),
]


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

    print("\nparity sequence (amountOut, surcharge, avgK):")
    pool = PawtomPool(**PARITY_POOL)
    for zfo, amt, blk in PARITY_SWAPS:
        out, sur, k = pool.swap_exact_in(zfo, amt, blk)
        print(f"  zfo={zfo!s:5} in={amt:8.1f} blk={blk}: out={out:.10f} surcharge={sur:.10f} "
              f"avgK={k:.8f} sigma={math.sqrt(pool.sigma2):.8f}")


if __name__ == "__main__":
    main()
