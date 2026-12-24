import type { FleetSnapshot, HistoryPoint, RangeKey } from "./types";

const TOKEN_KEY = "tnm.admin";

export function getAdminToken(): string {
  try {
    return sessionStorage.getItem(TOKEN_KEY) ?? "";
  } catch {
    return "";
  }
}

export function setAdminToken(token: string): void {
  try {
    if (token) sessionStorage.setItem(TOKEN_KEY, token);
    else sessionStorage.removeItem(TOKEN_KEY);
  } catch {
    /* ignore */
  }
}

function headers(): HeadersInit {
  const token = getAdminToken();
  return token ? { Authorization: `Bearer ${token}` } : {};
}

export async function fetchSnapshot(): Promise<FleetSnapshot> {
  const res = await fetch("/api/snapshot", { headers: headers() });
  if (!res.ok) throw new Error(`snapshot ${res.status}`);
  return (await res.json()) as FleetSnapshot;
}

export async function fetchHistory(id: string, range: RangeKey): Promise<HistoryPoint[]> {
  const res = await fetch(`/api/nodes/${encodeURIComponent(id)}/history?range=${range}`, {
    headers: headers(),
  });
  if (!res.ok) throw new Error(`history ${res.status}`);
  const json = (await res.json()) as { points: HistoryPoint[] };
  return json.points ?? [];
}

export async function postRefresh(): Promise<FleetSnapshot> {
  const res = await fetch("/api/refresh", { method: "POST", headers: headers() });
  if (!res.ok) throw new Error(`refresh ${res.status}`);
  return (await res.json()) as FleetSnapshot;
}

export function openStream(onSnap: (snap: FleetSnapshot) => void): () => void {
  const es = new EventSource("/api/stream");
  es.onmessage = (ev) => {
    try {
      onSnap(JSON.parse(ev.data) as FleetSnapshot);
    } catch {
      /* ignore malformed frames */
    }
  };
  return () => es.close();
}
