import type {
  AdminMachine,
  AdminStatus,
  DiscoverPeer,
  FleetSnapshot,
  HistoryPoint,
  RangeKey,
  TestResult,
} from "./types";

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

async function adminFetch(path: string, init: RequestInit = {}): Promise<Response> {
  const headers = new Headers(init.headers);
  const token = getAdminToken();
  if (token) headers.set("Authorization", `Bearer ${token}`);
  if (init.body && !headers.has("Content-Type")) headers.set("Content-Type", "application/json");
  return fetch(path, { ...init, headers });
}

async function readError(res: Response): Promise<string> {
  try {
    const json = (await res.json()) as { error?: string };
    return json.error || `request ${res.status}`;
  } catch {
    return `request ${res.status}`;
  }
}

export async function fetchAdminStatus(): Promise<AdminStatus> {
  const res = await adminFetch("/api/admin/status");
  if (!res.ok) throw new Error(`admin status ${res.status}`);
  return (await res.json()) as AdminStatus;
}

export async function fetchAdminMachines(): Promise<AdminMachine[]> {
  const res = await adminFetch("/api/admin/machines");
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { nodes: AdminMachine[] };
  return json.nodes ?? [];
}

export async function createAdminMachine(machine: Partial<AdminMachine>): Promise<AdminMachine[]> {
  const res = await adminFetch("/api/admin/machines", { method: "POST", body: JSON.stringify(machine) });
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { nodes: AdminMachine[] };
  return json.nodes ?? [];
}

export async function updateAdminMachine(id: string, machine: Partial<AdminMachine>): Promise<AdminMachine[]> {
  const res = await adminFetch(`/api/admin/machines/${encodeURIComponent(id)}`, {
    method: "PUT",
    body: JSON.stringify(machine),
  });
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { nodes: AdminMachine[] };
  return json.nodes ?? [];
}

export async function deleteAdminMachine(id: string): Promise<AdminMachine[]> {
  const res = await adminFetch(`/api/admin/machines/${encodeURIComponent(id)}`, { method: "DELETE" });
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { nodes: AdminMachine[] };
  return json.nodes ?? [];
}

export async function reorderAdminMachines(ids: string[]): Promise<AdminMachine[]> {
  const res = await adminFetch("/api/admin/machines/reorder", { method: "POST", body: JSON.stringify({ ids }) });
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { nodes: AdminMachine[] };
  return json.nodes ?? [];
}

export async function testAdminMachine(machine: Partial<AdminMachine>): Promise<TestResult> {
  const res = await adminFetch("/api/admin/machines/test", { method: "POST", body: JSON.stringify(machine) });
  if (!res.ok) throw new Error(await readError(res));
  return (await res.json()) as TestResult;
}

export async function discoverAdminPeers(): Promise<DiscoverPeer[]> {
  const res = await adminFetch("/api/admin/tailscale/discover");
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { peers: DiscoverPeer[] };
  return json.peers ?? [];
}

export async function resetAdminMachines(): Promise<AdminMachine[]> {
  const res = await adminFetch("/api/admin/machines/reset", { method: "POST", body: "{}" });
  if (!res.ok) throw new Error(await readError(res));
  const json = (await res.json()) as { nodes: AdminMachine[] };
  return json.nodes ?? [];
}

export async function exportAdminMachines(): Promise<void> {
  const res = await adminFetch("/api/admin/machines/export");
  if (!res.ok) throw new Error(await readError(res));
  const blob = await res.blob();
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "machines.json";
  a.click();
  URL.revokeObjectURL(url);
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
