import { useQuery } from "@tanstack/react-query";
import { useEffect, useState } from "react";
import { readPool, type PoolSnapshot } from "./chain";

/** Live pool and hook state. Stale-while-revalidate: the last snapshot stays on screen while a new block is read. */
export function usePool() {
  return useQuery<PoolSnapshot>({
    queryKey: ["pool", "main"],
    queryFn: () => readPool(),
    refetchInterval: 4_000,
    staleTime: 2_000,
    placeholderData: (prev) => prev,
  });
}

/** Wall-clock seconds, ticking once a second (for data age and window state). */
export function useNow(): number {
  const [now, setNow] = useState(() => Math.floor(Date.now() / 1000));
  useEffect(() => {
    const id = setInterval(() => setNow(Math.floor(Date.now() / 1000)), 1000);
    return () => clearInterval(id);
  }, []);
  return now;
}
