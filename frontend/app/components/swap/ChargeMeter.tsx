import { BPS } from "../../lib/pawtom-math";

// A bullet chart of where this swap's charge lands: zero (dead zone) → the cap. Zones are labelled; never colour alone.
type Props = { rate: number; cap: number; startsOutside: boolean };

export function ChargeMeter({ rate, cap, startsOutside }: Props) {
  const share = cap > 0 ? Math.min(1, rate / cap) : 0;
  const label =
    rate <= 0
      ? "Inside the dead zone: LP fee only"
      : startsOutside
        ? "Charged from the first unit"
        : share > 0.95
          ? "At the cap"
          : "Beyond the dead zone: charged";
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={cap / BPS} aria-valuenow={rate / BPS} aria-label="Pawtom charge">
      <div className="meter-track">
        {/* Moved by transform only: a full-length fill slides in under a clip, and the tick rides a full-width rail. */}
        <div className="meter-clip">
          <div className="meter-fill" style={{ transform: `translateX(${(share * 100 - 100).toFixed(2)}%)` }} />
        </div>
        <span className="meter-rail" style={{ transform: `translateX(${(share * 100).toFixed(2)}%)` }}>
          <span className="meter-tick" />
        </span>
      </div>
      <div className="meter-scale">
        <span className="meter-label">{label}</span>
        <span className="num">cap {Math.round(cap / BPS)} bps</span>
      </div>
    </div>
  );
}

