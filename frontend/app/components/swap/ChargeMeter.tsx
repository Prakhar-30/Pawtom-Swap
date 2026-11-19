import { BPS } from "../../lib/pawtom-math";

// A bullet chart of where this swap's charge lands: zero (dead zone) → the cap. Zones are labelled; never colour alone.
type Props = { rate: number; cap: number; startsOutside: boolean };

export function ChargeMeter({ rate, cap, startsOutside }: Props) {
  const share = cap > 0 ? Math.min(1, rate / cap) : 0;
  const label =
    rate <= 0
      ? "Inside the dead zone: LP fee only"
      : startsOutside
        ? "Starts beyond the dead zone: charged from the first unit"
        : share > 0.95
          ? "At the cap"
          : "Beyond the dead zone: charged";
  return (
    <div className="meter" role="meter" aria-valuemin={0} aria-valuemax={cap / BPS} aria-valuenow={rate / BPS} aria-label="Pawtom charge">
      <div className="meter-track">
        <div className="meter-fill" style={{ width: `${(share * 100).toFixed(2)}%` }} />
        <span className="meter-tick" style={{ left: `${(share * 100).toFixed(2)}%` }} />
      </div>
      <div className="meter-scale">
        <span>0</span>
        <span className="meter-label">{label}</span>
        <span className="tnum">cap {Math.round(cap / BPS)} bps</span>
      </div>
    </div>
  );
}

