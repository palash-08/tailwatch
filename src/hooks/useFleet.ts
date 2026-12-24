import { useCallback, useEffect, useState } from "react";
import { fetchSnapshot, openStream, postRefresh } from "../lib/api";
import { clientDemoSnapshot } from "../lib/clientDemo";
import type { FleetSnapshot } from "../lib/types";

export function useFleet() {
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [offlineDemo, setOfflineDemo] = useState(false);

  useEffect(() => {
    let closed = false;
    fetchSnapshot()
      .then((snap) => {
        if (!closed) {
          setSnapshot(snap);
          setOfflineDemo(false);
        }
      })
      .catch(() => {
        if (!closed) {
          setOfflineDemo(true);
          setSnapshot(clientDemoSnapshot());
          setError(null);
        }
      });

    const stop = openStream((snap) => {
      if (!closed && live) {
        setOfflineDemo(false);
        setSnapshot(snap);
      }
    });

    const tick = window.setInterval(() => {
      if (!closed && live && offlineDemo) setSnapshot(clientDemoSnapshot());
    }, 4000);

    return () => {
      closed = true;
      stop();
      window.clearInterval(tick);
    };
  }, [live, offlineDemo]);

  const refresh = useCallback(async () => {
    try {
      const snap = await postRefresh();
      setSnapshot(snap);
      setOfflineDemo(false);
      setError(null);
    } catch {
      try {
        const snap = await fetchSnapshot();
        setSnapshot(snap);
        setOfflineDemo(false);
      } catch {
        setOfflineDemo(true);
        setSnapshot(clientDemoSnapshot());
      }
    }
  }, []);

  return { snapshot, error, live, setLive, refresh };
}
