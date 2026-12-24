import { useCallback, useEffect, useRef, useState } from "react";
import { fetchSnapshot, openStream, postRefresh } from "../lib/api";
import { clientDemoSnapshot } from "../lib/clientDemo";
import type { FleetSnapshot } from "../lib/types";

export function useFleet() {
  const [snapshot, setSnapshot] = useState<FleetSnapshot | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [live, setLive] = useState(true);
  const [pollMs, setPollMs] = useState(10000);
  const [refreshing, setRefreshing] = useState(false);
  const [authEpoch, setAuthEpoch] = useState(0);
  const liveRef = useRef(true);
  const pollRef = useRef(10000);
  const lastApplied = useRef(0);
  const offlineRef = useRef(false);

  liveRef.current = live;
  pollRef.current = pollMs;

  const apply = useCallback((snap: FleetSnapshot, force = false) => {
    const now = Date.now();
    if (!force && lastApplied.current && now - lastApplied.current < pollRef.current - 200) return;
    lastApplied.current = now;
    offlineRef.current = false;
    setSnapshot(snap);
    setError(null);
  }, []);

  useEffect(() => {
    let closed = false;

    fetchSnapshot()
      .then((snap) => {
        if (!closed) apply(snap, true);
      })
      .catch(() => {
        if (!closed) {
          offlineRef.current = true;
          setSnapshot(clientDemoSnapshot());
          setError("Collector unavailable. Showing local demo telemetry.");
        }
      });

    const stop = openStream((snap) => {
      if (closed || !liveRef.current) return;
      apply(snap);
    });

    const tick = window.setInterval(() => {
      if (!closed && liveRef.current && offlineRef.current) setSnapshot(clientDemoSnapshot());
    }, 4000);

    return () => {
      closed = true;
      stop();
      window.clearInterval(tick);
    };
  }, [apply, authEpoch]);

  const refresh = useCallback(async () => {
    setRefreshing(true);
    try {
      const snap = await postRefresh();
      apply(snap, true);
    } catch {
      try {
        const snap = await fetchSnapshot();
        apply(snap, true);
      } catch {
        offlineRef.current = true;
        setSnapshot(clientDemoSnapshot());
        setError("Collector unavailable. Showing local demo telemetry.");
      }
    } finally {
      setRefreshing(false);
    }
  }, [apply]);

  const reconnect = useCallback(() => {
    setAuthEpoch((n) => n + 1);
  }, []);

  return { snapshot, error, live, setLive, pollMs, setPollMs, refresh, refreshing, reconnect };
}
