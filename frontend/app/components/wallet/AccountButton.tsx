import * as Dropdown from "@radix-ui/react-dropdown-menu";
import { Link } from "react-router";
import { toast } from "sonner";
import { useAccount } from "wagmi";
import { ADDR, EXPLORER } from "../../lib/contracts";
import { useConnectSheet, useDisconnectAll } from "./Providers";

const short = (a: string) => `${a.slice(0, 6)}…${a.slice(-4)}`;

export function AccountButton() {
  const { address, isConnected, connector } = useAccount();
  const { open } = useConnectSheet();
  const disconnectAll = useDisconnectAll();

  if (!isConnected || !address)
    return (
      <button type="button" className="btn btn-primary btn-sm" onClick={() => open()}>
        Connect
      </button>
    );

  return (
    <Dropdown.Root>
      <Dropdown.Trigger asChild>
        <button type="button" className="btn btn-sm account-btn">
          <span className="account-dot" aria-hidden />
          <span className="tnum">{short(address)}</span>
        </button>
      </Dropdown.Trigger>
      <Dropdown.Portal>
        <Dropdown.Content className="menu" align="end" sideOffset={8} collisionPadding={12}>
          <Dropdown.Label className="menu-label">{connector?.name ?? "Wallet"}</Dropdown.Label>
          <Dropdown.Item
            className="menu-item"
            onSelect={() => {
              navigator.clipboard?.writeText(address);
              toast("Address copied");
            }}
          >
            Copy address
          </Dropdown.Item>
          <Dropdown.Item className="menu-item" asChild>
            <Link to={`/dashboard/${address}`}>Your dashboard</Link>
          </Dropdown.Item>
          {/* A submenu, so pointer aiming uses Radix's safe triangle toward its items. */}
          <Dropdown.Sub>
            <Dropdown.SubTrigger className="menu-item menu-sub">On the explorer</Dropdown.SubTrigger>
            <Dropdown.Portal>
              <Dropdown.SubContent className="menu" sideOffset={6} alignOffset={-4}>
                <Dropdown.Item className="menu-item" asChild>
                  <a href={`${EXPLORER}/address/${address}`} target="_blank" rel="noreferrer">
                    Your address
                  </a>
                </Dropdown.Item>
                <Dropdown.Item className="menu-item" asChild>
                  <a href={`${EXPLORER}/address/${ADDR.hook}`} target="_blank" rel="noreferrer">
                    Pawtom hook
                  </a>
                </Dropdown.Item>
                <Dropdown.Item className="menu-item" asChild>
                  <a href={`${EXPLORER}/address/${ADDR.router}`} target="_blank" rel="noreferrer">
                    Swap router
                  </a>
                </Dropdown.Item>
              </Dropdown.SubContent>
            </Dropdown.Portal>
          </Dropdown.Sub>
          <Dropdown.Separator className="menu-sep" />
          <Dropdown.Item className="menu-item" onSelect={() => disconnectAll()}>
            Disconnect
          </Dropdown.Item>
        </Dropdown.Content>
      </Dropdown.Portal>
    </Dropdown.Root>
  );
}
