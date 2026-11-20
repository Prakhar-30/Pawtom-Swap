import "../styles/command.css";

import * as Dialog from "@radix-ui/react-dialog";
import { Command } from "cmdk";
import { createContext, use, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { useNavigate } from "react-router";
import { notify } from "../lib/notify";
import { useAccount } from "wagmi";
import { ADDR, USDC, WETH } from "../lib/contracts";
import { useTheme } from "../lib/theme";
import { useFaucet } from "../lib/useFaucet";
import { useConnect } from "./wallet/Providers";

type Ctx = { open: () => void; openShortcuts: () => void };
const CommandContext = createContext<Ctx>({ open: () => {}, openShortcuts: () => {} });
export const useCommandMenu = () => use(CommandContext);

const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || ["INPUT", "TEXTAREA", "SELECT"].includes(el.tagName));
};

const isMac = () => typeof navigator !== "undefined" && /Mac|iPhone|iPad/.test(navigator.platform);
export const modKey = () => (isMac() ? "⌘" : "Ctrl");

export const SHORTCUTS: [string, string][] = [
  ["⌘K or Ctrl K", "Open the command menu"],
  ["G then S", "Go to Swap"],
  ["G then P", "Go to Pool"],
  ["G then O", "Go to Portfolio"],
  ["G then A", "Go to Analytics"],
  ["F", "Flip the swap direction (on Swap)"],
  ["Esc", "Close a menu, sheet or dialog"],
  ["?", "Show these shortcuts"],
];

export function CommandProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [help, setHelp] = useState(false);
  const nav = useNavigate();
  const pendingG = useRef(0);
  const { theme, toggle } = useTheme();
  const { address, isConnected } = useAccount();
  const faucet = useFaucet();
  const { connect } = useConnect();

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        setOpen((o) => !o);
        return;
      }
      if (typing(e.target) || e.metaKey || e.ctrlKey || e.altKey) return;
      if (e.key === "?") {
        e.preventDefault();
        setHelp(true);
        return;
      }
      const k = e.key.toLowerCase();
      if (k === "g") {
        pendingG.current = Date.now();
        return;
      }
      if (Date.now() - pendingG.current < 1200) {
        const to = { s: "/swap", p: "/pool", o: "/portfolio", a: "/analytics" }[k];
        pendingG.current = 0;
        if (to) {
          e.preventDefault();
          nav(to, { viewTransition: true });
        }
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [nav]);

  const run = useCallback((fn: () => void) => {
    setOpen(false);
    // Let the dialog close before navigating, so focus returns cleanly.
    requestAnimationFrame(fn);
  }, []);
  const go = (to: string) => run(() => nav(to, { viewTransition: true }));
  const copy = (label: string, value: string) =>
    run(() => {
      navigator.clipboard?.writeText(value);
      notify.info(`${label} copied`);
    });

  // A stable value: consumers (the search pill, shortcut hints) don't re-render when the menu's own state changes.
  const ctx = useMemo(() => ({ open: () => setOpen(true), openShortcuts: () => setHelp(true) }), []);
  return (
    <CommandContext value={ctx}>
      {children}
      <Command.Dialog open={open} onOpenChange={setOpen} label="Command menu" className="cmdk" overlayClassName="cmdk-overlay">
        <Command.Input placeholder="Search pages and actions" className="cmdk-input" />
        <Command.List className="cmdk-list scroll-mask">
          <Command.Empty className="cmdk-empty">Nothing matches.</Command.Empty>
          <Command.Group heading="Go to">
            <Item onSelect={() => go("/swap")} hint="G S">Swap</Item>
            <Item onSelect={() => go(isConnected && address ? `/portfolio/${address}` : "/portfolio")} hint="G O">
              {isConnected ? "Your portfolio" : "Portfolio"}
            </Item>
            <Item onSelect={() => go("/pool")} hint="G P">Pool: provide liquidity</Item>
            <Item onSelect={() => go("/analytics")} hint="G A">Analytics</Item>
            <Item onSelect={() => go("/")}>Home</Item>
          </Command.Group>
          <Command.Group heading="Swap">
            <Item onSelect={() => go(`/swap?in=${USDC.symbol}&amount=100`)}>Swap 100 USDC for WETH</Item>
            <Item onSelect={() => go(`/swap?in=${WETH.symbol}&amount=0.1`)}>Swap 0.1 WETH for USDC</Item>
            <Item onSelect={() => go(`/swap?in=${USDC.symbol}&amount=5000`)}>Swap 5,000 USDC for WETH (charged)</Item>
          </Command.Group>
          <Command.Group heading="Actions">
            {!isConnected ? <Item onSelect={() => run(() => connect())}>Connect a wallet</Item> : null}
            {isConnected ? (
              <Item onSelect={() => run(() => void faucet.claim())} keywords={["faucet", "test", "tokens", "usdc", "weth"]}>
                Get test USDC and WETH
              </Item>
            ) : null}
            <Item onSelect={() => run(toggle)} keywords={["dark", "light", "mode"]}>
              Switch to {theme === "dark" ? "light" : "dark"} theme
            </Item>
            <Item onSelect={() => copy("Hook address", ADDR.hook)} keywords={["contract"]}>Copy hook address</Item>
            <Item onSelect={() => copy("Router address", ADDR.router)} keywords={["contract"]}>Copy router address</Item>
            <Item onSelect={() => run(() => setHelp(true))} hint="?">Keyboard shortcuts</Item>
          </Command.Group>
        </Command.List>
      </Command.Dialog>

      <Dialog.Root open={help} onOpenChange={setHelp}>
        <Dialog.Portal>
          <Dialog.Overlay className="cmdk-overlay" />
          <Dialog.Content className="shortcuts" aria-describedby={undefined}>
            <Dialog.Title className="shortcuts-title">Keyboard shortcuts</Dialog.Title>
            <dl>
              {SHORTCUTS.map(([k, v]) => (
                <div key={k}>
                  <dt>
                    {k.split(" ").map((part, i) =>
                      ["then", "or"].includes(part) ? <span key={i} className="kbd-sep">{part}</span> : <kbd key={i}>{part}</kbd>,
                    )}
                  </dt>
                  <dd>{v}</dd>
                </div>
              ))}
            </dl>
          </Dialog.Content>
        </Dialog.Portal>
      </Dialog.Root>
    </CommandContext>
  );
}

function Item({ children, onSelect, hint, keywords }: { children: ReactNode; onSelect: () => void; hint?: string; keywords?: string[] }) {
  return (
    <Command.Item onSelect={onSelect} className="cmdk-item" keywords={keywords}>
      <span>{children}</span>
      {hint ? (
        <span className="cmdk-hint">
          {hint.split(" ").map((h) => (
            <kbd key={h}>{h}</kbd>
          ))}
        </span>
      ) : null}
    </Command.Item>
  );
}
