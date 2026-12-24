import { bytes, diskPct, mbps, pct, temp } from "../lib/format";
import type { HistoryPoint, NodeSnapshot, RangeKey } from "../lib/types";
import { HistoryChart } from "./Charts";

const RANGES: RangeKey[] = ["15m", "1h", "6h", "24h"];
const COLORS = ["#6d6aff", "#f8c735", "#b67aee", "#86a2a9"];

export function BentoDeck({
  nodes,
  focus,
  history,
  range,
  loading,
  onRange,
}: {
  nodes: NodeSnapshot[];
  focus: NodeSnapshot | undefined;
  history: Record<string, HistoryPoint[]>;
  range: RangeKey;
  loading: boolean;
  onRange: (r: RangeKey) => void;
}) {
  const linux = nodes.filter((n) => n.kind === "linux");
  const labels = Object.fromEntries(linux.map((n) => [n.id, n.shortName]));
  const series = Object.fromEntries(linux.map((n) => [n.id, history[n.id] ?? []]));
  const metrics = focus?.status === "offline" ? null : focus?.metrics;
  const gpuHost = focus?.metrics?.gpu ? focus : nodes.find((n) => n.metrics?.gpu);

  return (
    <div className="bento">
      <article className="bento-card span-7">
        <div className="card-head">
          <div>
            <h3>CPU history</h3>
            <p className="muted">Linux hosts, sampled on the collector interval.</p>
          </div>
          <div className="range-pills">
            {RANGES.map((r) => (
              <button key={r} className="chip" type="button" aria-pressed={range === r} onClick={() => onRange(r)}>
                {r}
              </button>
            ))}
          </div>
        </div>
        <HistoryChart series={series} labels={labels} metric="cpuPct" loading={loading} />
        <div className="legend">
          {linux.map((n, i) => (
            <span key={n.id}>
              <i style={{ background: COLORS[i % COLORS.length] }} />
              {n.shortName}
            </span>
          ))}
        </div>
      </article>

      <article className="bento-card span-5">
        <h3>Memory history</h3>
        <p className="muted">Used memory as a share of installed RAM.</p>
        <HistoryChart series={series} labels={labels} metric="memPct" loading={loading} />
        <div className="legend">
          {linux.map((n, i) => (
            <span key={n.id}>
              <i style={{ background: COLORS[i % COLORS.length] }} />
              {n.shortName}
            </span>
          ))}
        </div>
      </article>

      <article className="bento-card span-6">
        <h3>Services and containers</h3>
        <p className="muted">{focus ? focus.name : "Select a Linux host"} · systemd and Docker</p>
        <ul className="svc-list">
          {(metrics?.services ?? []).map((s) => (
            <li key={s.name}>
              <span>{s.name}</span>
              <span className="tag" data-ok={s.state === "active"}>{s.state}</span>
            </li>
          ))}
          {(metrics?.containers ?? []).map((c) => (
            <li key={c.name}>
              <span>{c.name}</span>
              <span className="mono">{pct(c.cpuPct, 1)} · {bytes(c.memBytes)}</span>
            </li>
          ))}
          {!metrics ? <li>{focus?.status === "offline" ? "Host offline" : "No service data"}</li> : null}
        </ul>
      </article>

      <article className="bento-card span-6">
        <h3>Storage, network, GPU</h3>
        <p className="muted">
          RX {mbps(metrics?.rxMbps)} · TX {mbps(metrics?.txMbps)}
        </p>
        {(metrics?.disks ?? []).map((d) => (
          <div className="disk-row" key={d.mount}>
            <header>
              <span>{d.mount}</span>
              <span className="mono">{bytes(d.usedBytes)} / {bytes(d.totalBytes)}</span>
            </header>
            <div className="bar">
              <i style={{ width: `${diskPct(d.usedBytes, d.totalBytes)}%` }} />
            </div>
          </div>
        ))}
        {gpuHost?.status !== "offline" && gpuHost?.metrics?.gpu ? (
          <div className="gpu-tile">
            <strong>{gpuHost.metrics.gpu.name}</strong>
            <div className="sub">
              {pct(gpuHost.metrics.gpu.utilPct)} · {gpuHost.metrics.gpu.memUsedMiB}/{gpuHost.metrics.gpu.memTotalMiB} MiB · {temp(gpuHost.metrics.gpu.tempC)}
            </div>
          </div>
        ) : (
          <p className="muted">GPU telemetry appears when a GPU-enabled host is online.</p>
        )}
      </article>

      <article className="bento-card span-12">
        <h3>Tailnet topology</h3>
        <p className="muted">Peer reachability, path, and Tailscale ping.</p>
        <ul className="peer-list">
          {nodes.map((n) => (
            <li key={n.id}>
              <span>{n.name}</span>
              <span className="mono">
                {(n.tailscale?.path ?? "unknown").toUpperCase()}
                {n.tailscale?.relay ? ` · ${n.tailscale.relay}` : ""}
                {" · "}
                {n.tailscale?.pingMs != null ? `${n.tailscale.pingMs.toFixed(0)} ms` : "—"}
                {" · "}
                {n.tailscale?.ipv4 ?? "—"}
              </span>
            </li>
          ))}
        </ul>
      </article>
    </div>
  );
}
