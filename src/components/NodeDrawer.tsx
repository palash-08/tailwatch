import { ago, bytes, diskPct, mbps, pct, temp, uptime } from "../lib/format";
import type { HistoryPoint, NodeSnapshot } from "../lib/types";
import { Sparkline } from "./Charts";

export function NodeDrawer({
  node,
  history,
  onClose,
}: {
  node: NodeSnapshot | null;
  history: HistoryPoint[];
  onClose: () => void;
}) {
  const open = Boolean(node);
  const m = node?.metrics;
  const linux = node?.kind === "linux";
  return (
    <>
      <div className="scrim" data-open={open} onClick={onClose} />
      <aside className="drawer" data-open={open} aria-hidden={!open} aria-label={node ? `${node.name} details` : "Node details"}>
        {node ? (
          <>
            <div className="drawer-head">
              <div>
                <span className="machine-status drawer-status" data-status={node.status}>
                  {node.status}
                </span>
                <h2>{node.name}</h2>
                <p className="muted">{node.subtitle}</p>
              </div>
              <button className="icon-btn" type="button" onClick={onClose} aria-label="Close">
                ×
              </button>
            </div>
            <div className="drawer-body">
              {linux && m ? (
                <>
                  {node.status === "offline" ? (
                    <p className="muted">Last known metrics · seen {ago(node.lastSeen)}</p>
                  ) : null}
                  <div className="crt-grid">
                    <div className="crt-metric"><label>CPU</label><b>{pct(m.cpuPct, 1)}</b></div>
                    <div className="crt-metric"><label>RAM</label><b>{bytes(m.memUsedBytes)}</b></div>
                    <div className="crt-metric"><label>TEMP</label><b>{temp(m.tempC)}</b></div>
                    <div className="crt-metric"><label>UPTIME</label><b>{uptime(m.uptimeSec)}</b></div>
                  </div>
                  <Sparkline values={history.map((p) => p.cpuPct).filter((v): v is number => v != null)} color="#6d6aff" />
                  <p className="muted">{m.os} · {m.kernel} · load {m.load1.toFixed(2)} / {m.load5.toFixed(2)} / {m.load15.toFixed(2)}</p>
                  <p className="muted">RX {mbps(m.rxMbps)} · TX {mbps(m.txMbps)}</p>
                  {m.gpu ? (
                    <p className="muted">{m.gpu.name}: {pct(m.gpu.utilPct)} · {m.gpu.memUsedMiB}/{m.gpu.memTotalMiB} MiB</p>
                  ) : null}
                  <ul className="svc-list">
                    {m.disks.map((d) => (
                      <li key={d.mount}>
                        <span>{d.mount}</span>
                        <span className="mono">{pct(diskPct(d.usedBytes, d.totalBytes))}</span>
                      </li>
                    ))}
                  </ul>
                  <ul className="svc-list">
                    {m.services.map((s) => (
                      <li key={s.name}>
                        <span>{s.name}</span>
                        <span className="tag" data-ok={s.state === "active"}>{s.state}</span>
                      </li>
                    ))}
                    {m.containers.map((c) => (
                      <li key={c.name}>
                        <span>{c.name}</span>
                        <span className="mono">{pct(c.cpuPct, 1)}</span>
                      </li>
                    ))}
                  </ul>
                  <ul className="proc-list">
                    {m.processes.map((p) => (
                      <li key={p.pid}>
                        <span className="mono">{p.pid} {p.comm}</span>
                        <span className="mono">{pct(p.cpuPct, 1)}</span>
                      </li>
                    ))}
                  </ul>
                </>
              ) : linux ? (
                <ul className="svc-list">
                  <li><span>Status</span><span>{node.status}</span></li>
                  <li><span>Last seen</span><span>{ago(node.lastSeen)}</span></li>
                  <li><span>Tailscale IP</span><span className="mono">{node.tailscale?.ipv4 ?? "—"}</span></li>
                  <li><span>Path</span><span>{(node.tailscale?.path ?? "unknown").toUpperCase()}</span></li>
                  <li><span>Ping</span><span className="mono">{node.tailscale?.pingMs != null ? `${node.tailscale.pingMs} ms` : "—"}</span></li>
                </ul>
              ) : (
                <ul className="svc-list">
                  <li><span>Last seen</span><span>{ago(node.lastSeen)}</span></li>
                  <li><span>Tailscale IP</span><span className="mono">{node.tailscale?.ipv4 ?? "—"}</span></li>
                  <li><span>OS</span><span>{node.tailscale?.os ?? "—"}</span></li>
                  <li><span>Client</span><span className="mono">{node.tailscale?.clientVersion ?? "—"}</span></li>
                  <li><span>Path</span><span>{(node.tailscale?.path ?? "unknown").toUpperCase()}</span></li>
                  <li><span>Ping</span><span className="mono">{node.tailscale?.pingMs != null ? `${node.tailscale.pingMs} ms` : "—"}</span></li>
                </ul>
              )}
              {node.tailscale ? (
                <p className="muted" style={{ marginTop: 16 }}>
                  Tailscale {node.tailscale.online ? "online" : "offline"} · {node.tailscale.ipv4 ?? "no address"}
                </p>
              ) : null}
              {node.error ? <p className="muted">{node.error}</p> : null}
            </div>
          </>
        ) : null}
      </aside>
    </>
  );
}
