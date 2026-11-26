import "../../styles/tx.css";

import * as Dialog from "@radix-ui/react-dialog";
import { BPS } from "../../lib/pawtom-math";
import { formatAmount, rateBps, type Quote } from "../../lib/quote";
import { CatActor } from "../art/CatActor";

// "Simulate instead": the result in its own glass modal (the same card as the confirmation loader), not appended to
// the page. The cat reads the result: happy when the swap stays in the free zone (it costs nothing extra), and its
// usual live self when a charge would go to LPs. Nothing is sent.

export function SimulationModal({ quote, slip, onClose }: { quote: Quote | null; slip: number; onClose: () => void }) {
  const q = quote;
  const chargeTok = q ? (q.exactIn ? q.tokenOut : q.tokenIn) : undefined;
  const free = !!q && q.rate === 0;
  return (
    <Dialog.Root open={!!q} onOpenChange={(o) => !o && onClose()}>
      <Dialog.Portal>
        <Dialog.Overlay className="tl-overlay" />
        <Dialog.Content className="tl-card sim-card" aria-describedby={undefined}>
          {q && chargeTok ? (
            <>
              <div className="tl-cat" aria-hidden>
                <CatActor mode={free ? "happy" : "live"} size="fill" />
              </div>
              <Dialog.Title className="tl-title">{free ? "No extra charge" : `${(rateBps(q.rate) / 100).toFixed(2)}% would go to LPs`}</Dialog.Title>
              <p className="sim-lede">
                {free
                  ? "This swap stays inside the free zone: it pays only the 0.045% LP fee."
                  : "This swap moves the price past the free zone, so part of it is paid to the pool's LPs."}
              </p>
              <dl className="tl-steps sim-rows">
                <div className="row">
                  <dt>You pay</dt>
                  <dd className="num">
                    {formatAmount(q.amountIn, q.tokenIn.decimals)} {q.tokenIn.symbol}
                  </dd>
                </div>
                <div className="row">
                  <dt>You receive</dt>
                  <dd className="num">
                    {formatAmount(q.amountOut, q.tokenOut.decimals)} {q.tokenOut.symbol}
                  </dd>
                </div>
                <div className="row" data-charged={!free || undefined}>
                  <dt>Paid to LPs</dt>
                  <dd className="num">{free ? "Nothing extra" : `${formatAmount(q.charge, chargeTok.decimals)} ${chargeTok.symbol}`}</dd>
                </div>
                <div className="row">
                  <dt>Moves the price</dt>
                  <dd className="num">{(((q.u1 - q.u0) / BPS) / 100).toFixed(3)}%</dd>
                </div>
                <div className="row">
                  <dt>Last block's move</dt>
                  <dd>{q.delta === 0 ? "None to continue" : q.withMove ? "Your swap continues it" : "Your swap goes against it"}</dd>
                </div>
                <div className="row">
                  <dt>Max slippage</dt>
                  <dd className="num">{(slip * 100).toFixed(2)}%</dd>
                </div>
              </dl>
              <p className="tl-note num">Simulated at block {q.block.toString()}. Nothing was sent.</p>
              <Dialog.Close asChild>
                <button type="button" className="btn btn-primary btn-block">
                  Done
                </button>
              </Dialog.Close>
            </>
          ) : null}
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}
