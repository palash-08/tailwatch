import { useEffect, useMemo, useState } from "react";
import { BentoDeck } from "./components/BentoDeck";
import { CommandPalette } from "./components/CommandPalette";
import { FleetConsole } from "./components/FleetConsole";
import { Header } from "./components/Header";
import { MachineGrid } from "./components/MachineGrid";
import { NodeDrawer } from "./components/NodeDrawer";
import { useFleet } from "./hooks/useFleet";
import { fetchHistory } from "./lib/api";
import { clientDemoHistory } from "./lib/clientDemo";
import type { HistoryPoint, RangeKey } from "./lib/types";

export function App() {
  const { snapshot, error, live, setLive, refresh } = useFleet();
  const [focusId, setFocusId] = useState("omen");
  const [drawerId, setDrawerId] = useState<string | null>(null);
  const [palette, setPalette] = useState(false);
  const [range, setRange] = useState<RangeKey>("1h");
  const [history, setHistory] = useState<Record<string, HistoryPoint[]>>({});
  const [privacyLocal, setPrivacyLocal] = useState(false);
  const [pollMs, setPollMs] = useState(10000);

  const nodes = snapshot?.nodes ?? [];
  const viewNodes = useMemo(() => {
    if (!privacyLocal) return nodes;
    return nodes.map((n) => ({
      ...n,
      tailscale: n.tailscale ? { ...n.tailscale, ipv4: n.tailscale.ipv4 ? "100.x.x.x" : null, ipv6: n.tailscale.ipv6 ? "fd7a:…" : null } : null,
    }));
  }, [nodes, privacyLocal]);

  useEffect(() => {
    if (snapshot?.pollIntervalMs) setPollMs(snapshot.pollIntervalMs);
  }, [snapshot?.pollIntervalMs]);

  useEffect(() => {
    let cancelled = false;
    async function load() {
      const linux = nodes.filter((n) => n.kind === "linux");
      const entries = await Promise.all(
        linux.map(async (n) => {
          try {
            return [n.id, await fetchHistory(n.id, range)] as const;
          } catch {
            return [n.id, clientDemoHistory(n.id, range)] as const;
          }
        }),
      );
      if (!cancelled) setHistory(Object.fromEntries(entries));
    }
    if (nodes.length) load().catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [nodes, range, snapshot?.generatedAt]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const meta = e.metaKey || e.ctrlKey;
      if ((meta && e.key.toLowerCase() === "k") || (e.key === "/" && !(e.target instanceof HTMLInputElement))) {
        e.preventDefault();
        setPalette(true);
      }
      if (e.key === "Escape") {
        setPalette(false);
        setDrawerId(null);
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, []);

  const focus = viewNodes.find((n) => n.id === focusId) ?? viewNodes.find((n) => n.kind === "linux");
  const drawer = viewNodes.find((n) => n.id === drawerId) ?? null;
  const online = viewNodes.filter((n) => n.status !== "offline").length;

  return (
    <div className="page">
      <Header
        online={online}
        total={viewNodes.length || 6}
        demo={Boolean(snapshot?.demo)}
        locationLabel={snapshot?.locationLabel ?? "Trichy"}
        onSearch={() => setPalette(true)}
        onRefresh={() => refresh()}
      />
      <main className="shell">
        <section className="hero" id="fleet">
          <div className="availability">
            <span className="availability-new">LIVE</span>
            <span>4 Linux · 2 Android · Tailscale</span>
          </div>
          <h1>Tailnet</h1>
          <p>
            Live status for the HP Omen PC, Oracle Cloud VM, AWS VM, Raspberry Pi 4, OnePlus 12, and Galaxy S22.
          </p>
          <div className="hero-actions">
            <button className="landing-button landing-button-primary" type="button" onClick={() => document.getElementById("machines")?.scrollIntoView()}>
              Inspect fleet
            </button>
            <button className="landing-button landing-button-secondary" type="button" onClick={() => setPalette(true)}>
              Search ⌘K
            </button>
          </div>
        </section>

        {error && !snapshot ? <p className="empty">Collector unavailable: {error}</p> : null}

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
            <h2>Six machines</h2>
            <p>Linux cards show CPU, memory, disk, and host-specific load. Phones show Tailscale reachability only.</p>
          </div>
          <MachineGrid
            nodes={viewNodes}
            onOpen={(id) => {
              setDrawerId(id);
              if (viewNodes.find((n) => n.id === id)?.kind === "linux") setFocusId(id);
            }}
          />
        </section>

        <section className="section" id="telemetry">
          <div className="section-heading">
            <h2>Telemetry</h2>
            <p>History, services, disks, GPU, and peer paths for the current fleet.</p>
          </div>
          <BentoDeck nodes={viewNodes} focus={focus} history={history} range={range} onRange={setRange} />
        </section>

        <section className="section" id="topology">
          <div className="section-heading">
            <h2>Reachability</h2>
            <p>Direct paths stay on the tailnet. Relayed peers show the DERP region when known.</p>
          </div>
          <div className="stack">
            {viewNodes.map((n, i) => (
              <article className="stack-card" key={n.id} style={{ ["--card" as string]: n.color, ["--i" as string]: String(i) }}>
                <div className="idx">{String(i + 1).padStart(2, "0")} / 06</div>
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
          <span className="mono">{snapshot ? new Date(snapshot.generatedAt).toISOString() : "—"}</span>
        </footer>
      </main>

      <NodeDrawer node={drawer} history={history[drawer?.id ?? ""] ?? []} onClose={() => setDrawerId(null)} />
      <CommandPalette
        open={palette}
        nodes={viewNodes}
        onClose={() => setPalette(false)}
        onOpenNode={(id) => {
          setDrawerId(id);
          if (viewNodes.find((n) => n.id === id)?.kind === "linux") setFocusId(id);
        }}
        onRefresh={() => refresh()}
        onTogglePrivacy={() => setPrivacyLocal((v) => !v)}
        onPoll={setPollMs}
      />
    </div>
  );
}
