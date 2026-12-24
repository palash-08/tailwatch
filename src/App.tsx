import { useCallback, useEffect, useMemo, useState } from "react";
import { AdminPanel } from "./components/AdminPanel";
import { BentoDeck } from "./components/BentoDeck";
import { CommandPalette } from "./components/CommandPalette";
import { FleetConsole } from "./components/FleetConsole";
import { Header } from "./components/Header";
import { MachineGrid } from "./components/MachineGrid";
import { NodeDrawer } from "./components/NodeDrawer";
import { useFleet } from "./hooks/useFleet";
import { fetchHealth, fetchHistory, getAdminToken, setAdminToken } from "./lib/api";
import { clientDemoHistory } from "./lib/clientDemo";
import { appendHistoryPoint } from "./lib/history";
import type { HistoryPoint, RangeKey } from "./lib/types";

function pointFromNode(node: { metrics: { cpuPct: number; memUsedBytes: number; memTotalBytes: number; tempC: number | null; rxMbps: number; txMbps: number; load1: number; gpu: { utilPct: number } | null } | null }, t: number): HistoryPoint | null {
  const m = node.metrics;
  if (!m) return null;
  return {
    t,
    cpuPct: m.cpuPct,
    memPct: m.memTotalBytes ? (m.memUsedBytes / m.memTotalBytes) * 100 : null,
    tempC: m.tempC,
    rxMbps: m.rxMbps,
    txMbps: m.txMbps,
    load1: m.load1,
    gpuUtilPct: m.gpu?.utilPct ?? null,
  };
}

export function App() {
  const { snapshot, error, live, setLive, pollMs, setPollMs, refresh, refreshing, reconnect } = useFleet();
  const [focusId, setFocusId] = useState("omen");
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [range, setRange] = useState<RangeKey>("1h");
  const [history, setHistory] = useState<Record<string, HistoryPoint[]>>({});
  const [historyLoading, setHistoryLoading] = useState(false);
  const [privacyLocal, setPrivacyLocal] = useState(false);
  const [authRequired, setAuthRequired] = useState(false);
  const [adminOpen, setAdminOpen] = useState(false);

  const nodes = snapshot?.nodes ?? [];
  const linuxIds = useMemo(() => nodes.filter((n) => n.kind === "linux").map((n) => n.id), [nodes]);
  const viewNodes = useMemo(() => {
    if (!privacyLocal) return nodes;
    return nodes.map((n) => ({
      ...n,
      tailscale: n.tailscale
        ? { ...n.tailscale, ipv4: n.tailscale.ipv4 ? "100.x.x.x" : null, ipv6: n.tailscale.ipv6 ? "fd7a:…" : null }
        : null,
    }));
  }, [nodes, privacyLocal]);

  useEffect(() => {
    fetchHealth()
      .then((h) => setAuthRequired(Boolean(h.authRequired)))
      .catch(() => undefined);
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      setHistoryLoading(true);
      const ids = linuxIds.length ? linuxIds : ["omen", "oracle", "aws", "rpi"];
      const entries = await Promise.all(
        ids.map(async (id) => {
          try {
            return [id, await fetchHistory(id, range)] as const;
          } catch {
            return [id, clientDemoHistory(id, range)] as const;
          }
        }),
      );
      if (!cancelled) {
        setHistory(Object.fromEntries(entries));
        setHistoryLoading(false);
      }
    }
    load().catch(() => {
      if (!cancelled) setHistoryLoading(false);
    });
    return () => {
      cancelled = true;
    };
  }, [range, linuxIds.join("|")]);

  useEffect(() => {
    if (!snapshot || !live) return;
    const t = Date.parse(snapshot.generatedAt) || Date.now();
    setHistory((prev) => {
      const next = { ...prev };
      for (const node of snapshot.nodes) {
        if (node.kind !== "linux" || node.status === "offline") continue;
        const point = pointFromNode(node, t);
        if (!point) continue;
        const series = next[node.id] ?? [];
        next[node.id] = appendHistoryPoint(series, point, range, t);
      }
      return next;
    });
  }, [snapshot, live, range]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const target = e.target;
      const typing =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        (target instanceof HTMLElement && target.isContentEditable);
      const meta = e.metaKey || e.ctrlKey;
      if ((meta && e.key.toLowerCase() === "k") || (e.key === "/" && !typing)) {
        e.preventDefault();
        setPalette(true);
      }
      if (!typing && ["1", "2", "3", "4"].includes(e.key)) {
        const id = linuxIds[Number(e.key) - 1];
        if (id) setFocusId(id);
      }
      if (!typing && (e.key === "r" || e.key === "R") && !palette) {
        refresh();
      }
      if (e.key === "Escape") {
        setPalette(false);
        setDrawerId(null);
        setAdminOpen(false);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [palette, refresh, linuxIds]);

  useEffect(() => {
    const open = Boolean(drawerId || palette || adminOpen);
    document.documentElement.classList.toggle("modal-open", open);
    return () => document.documentElement.classList.remove("modal-open");
  }, [drawerId, palette, adminOpen]);

  const openNode = useCallback(
    (id: string) => {
      setDrawerId(id);
      if (viewNodes.find((n) => n.id === id)?.kind === "linux") setFocusId(id);
    },
    [viewNodes],
  );

  const focus = viewNodes.find((n) => n.id === focusId) ?? viewNodes.find((n) => n.kind === "linux");
  const drawer = viewNodes.find((n) => n.id === drawerId) ?? null;
  const online = viewNodes.filter((n) => n.status !== "offline").length;
  const linuxCount = viewNodes.filter((n) => n.kind === "linux").length;
  const androidCount = viewNodes.filter((n) => n.kind === "android").length;

  return (
    <div className="page">
      <Header
        online={online}
        total={viewNodes.length || 6}
        demo={Boolean(snapshot?.demo)}
        locationLabel={snapshot?.locationLabel ?? "Trichy"}
        refreshing={refreshing}
        onSearch={() => setPalette(true)}
        onRefresh={() => refresh()}
        onAdmin={() => setAdminOpen(true)}
      />
      <main className="shell">
        <section className="hero" id="fleet">
          <div className="availability">
            <span className="availability-new">LIVE</span>
            <span>
              {linuxCount || 4} Linux · {androidCount || 2} Android · Tailscale
            </span>
          </div>
          <h1>Tailnet</h1>
          <p>
            Live status for {viewNodes.length ? viewNodes.map((n) => n.name).join(", ") : "the configured Tailnet machines"}.
          </p>
          <div className="hero-actions">
            <button className="landing-button landing-button-primary" type="button" onClick={() => document.getElementById("machines")?.scrollIntoView()}>
              Inspect fleet
            </button>
            <button className="landing-button landing-button-secondary" type="button" onClick={() => setPalette(true)}>
              Search <span className="kbd-desktop">⌘K</span>
            </button>
          </div>
        </section>

        {error ? <p className="empty">{error}</p> : null}

        <section className="section" id="console">
          <div className="section-heading">
            <h2>Fleet console</h2>
            <p>Press a key to focus a Linux host. The readout follows the selected machine.</p>
          </div>
          <FleetConsole
            nodes={viewNodes}
            focusId={focus?.id ?? "omen"}
            onFocus={setFocusId}
            history={history[focus?.id ?? "omen"] ?? []}
            live={live}
            onLive={setLive}
            pollMs={pollMs}
            onPoll={setPollMs}
          />
        </section>

        <section className="section" id="machines">
          <div className="section-heading">
            <h2>{viewNodes.length || 6} machines</h2>
            <p>Linux cards show CPU, memory, disk, and host-specific load. Phones show Tailscale reachability only.</p>
          </div>
          <MachineGrid
            nodes={viewNodes}
            onOpen={openNode}
          />
        </section>

        <section className="section" id="telemetry">
          <div className="section-heading">
            <h2>Telemetry</h2>
            <p>History, services, disks, GPU, and peer paths for the current fleet.</p>
          </div>
          <BentoDeck
            nodes={viewNodes}
            focus={focus}
            history={history}
            range={range}
            loading={historyLoading}
            onRange={setRange}
          />
        </section>

        <section className="section" id="topology">
          <div className="section-heading">
            <h2>Reachability</h2>
            <p>Direct paths stay on the tailnet. Relayed peers show the DERP region when known.</p>
          </div>
          <div className="stack">
            {viewNodes.map((n, i) => (
              <article className="stack-card" key={n.id} style={{ ["--card" as string]: n.color, ["--i" as string]: String(i) }}>
                <div className="idx">{String(i + 1).padStart(2, "0")} / {String(viewNodes.length || 6).padStart(2, "0")}</div>
                <h3>{n.name}</h3>
                <p>
                  {n.status.toUpperCase()} · {(n.tailscale?.path ?? "unknown").toUpperCase()}
                  {n.tailscale?.pingMs != null ? ` · ${n.tailscale.pingMs.toFixed(0)} ms` : ""}
                  {n.kind === "android" ? " · Tailscale status only" : ""}
                </p>
              </article>
            ))}
          </div>
        </section>

        <footer className="footer">
          <span>palash.pro tailnet</span>
          <span className="mono">
            {snapshot
              ? new Intl.DateTimeFormat("en-GB", {
                  timeZone: snapshot.timezone || "Asia/Kolkata",
                  hour: "2-digit",
                  minute: "2-digit",
                  second: "2-digit",
                  hour12: false,
                }).format(new Date(snapshot.generatedAt)) + " IST"
              : "—"}
          </span>
        </footer>
      </main>

      <NodeDrawer node={drawer} history={history[drawer?.id ?? ""] ?? []} onClose={() => setDrawerId(null)} />
      <CommandPalette
        open={palette}
        nodes={viewNodes}
        admin={Boolean(snapshot?.admin) || Boolean(getAdminToken())}
        authRequired={authRequired}
        onClose={() => setPalette(false)}
        onOpenNode={openNode}
        onRefresh={() => refresh()}
        onTogglePrivacy={() => setPrivacyLocal((v) => !v)}
        onPoll={setPollMs}
        onRange={setRange}
        onUnlock={(token) => {
          setAdminToken(token);
          reconnect();
          refresh();
        }}
        onLock={() => {
          setAdminToken("");
          reconnect();
          refresh();
        }}
        onAdmin={() => {
          setPalette(false);
          setAdminOpen(true);
        }}
      />
      <AdminPanel
        open={adminOpen}
        onClose={() => setAdminOpen(false)}
        onChanged={() => {
          reconnect();
          refresh();
        }}
        onUnlock={(token) => {
          setAdminToken(token);
          reconnect();
          refresh();
        }}
        onLock={() => {
          setAdminToken("");
          reconnect();
          refresh();
        }}
      />
    </div>
  );
}
