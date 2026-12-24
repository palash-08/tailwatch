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

export async function fetchHealth(): Promise<{ ok: boolean; demo: boolean; authRequired: boolean }> {
  const res = await fetch("/api/health");
  if (!res.ok) throw new Error(`health ${res.status}`);
  return (await res.json()) as { ok: boolean; demo: boolean; authRequired: boolean };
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
  const abort = new AbortController();
  let stopped = false;
  let attempt = 0;

  async function pump(): Promise<void> {
    while (!stopped) {
      try {
        const res = await fetch("/api/stream", { headers: headers(), signal: abort.signal });
        if (!res.ok || !res.body) throw new Error(`stream ${res.status}`);
        attempt = 0;
        const reader = res.body.getReader();
        const decoder = new TextDecoder();
        let buf = "";
        while (!stopped) {
          const { value, done } = await reader.read();
          if (done) break;
          buf += decoder.decode(value, { stream: true });
          const frames = buf.split("\n\n");
          buf = frames.pop() ?? "";
          for (const frame of frames) {
            const line = frame.split("\n").find((l) => l.startsWith("data:"));
            if (!line) continue;
            try {
              onSnap(JSON.parse(line.slice(5).trim()) as FleetSnapshot);
            } catch {
              /* ignore malformed frames */
            }
          }
        }
      } catch {
        if (stopped || abort.signal.aborted) return;
      }
      attempt += 1;
      const wait = Math.min(8000, 400 * 2 ** Math.min(attempt, 4));
      await new Promise((r) => setTimeout(r, wait));
    }
  }

  void pump();
  return () => {
    stopped = true;
    abort.abort();
  };
}
