import { ago, diskPct, memPct, pct, temp, uptime } from "../lib/format";
import type { NodeSnapshot } from "../lib/types";
import { ArrowIcon, NodeIcon } from "./Icons";

function Bar({ value }: { value: number }) {
  const width = Number.isFinite(value) ? Math.max(0, Math.min(100, value)) : 0;
  return (
    <div className="bar" aria-hidden="true">
      <i style={{ width: `${width}%` }} />
    </div>
  );
}

function Metric({ label, value, bar }: { label: string; value: string; bar?: number }) {
  return (
    <div className="metric-row">
      <span>{label}</span>
      {bar == null ? <span className="metric-spacer" /> : <Bar value={bar} />}
      <b>{value}</b>
    </div>
  );
}

function Kv({
  label,
  value,
  tone,
}: {
  label: string;
  value: string;
  tone?: "ok" | "warn" | "bad" | "idle";
}) {
  return (
    <div className="kv-row">
      <span>{label}</span>
      <b>
        {tone ? <i className="kv-dot" data-tone={tone} /> : null}
        {value}
      </b>
    </div>
  );
}

function linuxMetrics(node: NodeSnapshot) {
  const m = node.metrics;
  if (!m) {
    return (
      <div className="kv-rows">
        <Kv label="SEEN" value={ago(node.lastSeen)} tone={node.status === "offline" ? "bad" : "warn"} />
        <Kv label="IP" value={node.tailscale?.ipv4 ?? "—"} />
        <Kv label="PATH" value={(node.tailscale?.path ?? "unknown").toUpperCase()} tone={node.tailscale?.path === "direct" ? "ok" : "warn"} />
        <Kv label="STATE" value={node.status.toUpperCase()} tone={node.status === "online" ? "ok" : node.status === "degraded" ? "warn" : "bad"} />
      </div>
    );
  }
  const ram = memPct(m.memUsedBytes, m.memTotalBytes);
  const disk = diskPct(m.disks[0]?.usedBytes ?? 0, m.disks[0]?.totalBytes ?? 0);
  const activeServices = m.services.filter((s) => s.state === "active").length;
  return (
    <div className="metric-rows">
      <Metric label="CPU" value={pct(m.cpuPct)} bar={m.cpuPct} />
      <Metric label="RAM" value={pct(ram)} bar={ram} />
      <Metric label="DISK" value={pct(disk)} bar={disk} />
      {m.gpu ? (
        <Metric label="GPU" value={pct(m.gpu.utilPct)} bar={m.gpu.utilPct} />
      ) : node.id === "rpi" ? (
        <Metric label="TEMP" value={temp(m.tempC)} bar={Math.min(100, ((m.tempC ?? 0) / 85) * 100)} />
      ) : (
        <Metric
          label="LOAD"
          value={m.load1.toFixed(2)}
          bar={Math.min(100, (m.load1 / Math.max(1, m.cores)) * 100)}
        />
      )}
      {m.gpu ? <Metric label="TEMP" value={temp(m.tempC)} bar={Math.min(100, ((m.tempC ?? 0) / 95) * 100)} /> : null}
      {node.id === "oracle" ? (
        <Metric
          label="SVC"
          value={`${activeServices}/${m.services.length}`}
          bar={(activeServices / Math.max(1, m.services.length)) * 100}
        />
      ) : null}
      {node.id === "aws" || node.id === "rpi" || (node.id !== "omen" && node.id !== "oracle") ? (
        <Metric label="UP" value={uptime(m.uptimeSec)} />
      ) : null}
    </div>
  );
}

function phoneMeta(node: NodeSnapshot) {
  const path = (node.tailscale?.path ?? "unknown").toUpperCase();
  return (
    <div className="kv-rows">
      <Kv
        label="SEEN"
        value={ago(node.lastSeen)}
        tone={node.status === "online" ? "ok" : "bad"}
      />
      <Kv label="IP" value={node.tailscale?.ipv4 ?? "—"} />
      <Kv label="OS" value={node.tailscale?.os ?? "Android"} />
      <Kv
        label="PATH"
        value={path}
        tone={path === "DIRECT" ? "ok" : path === "DERP" ? "warn" : "idle"}
      />
      <Kv label="APP" value={node.tailscale?.clientVersion ?? "—"} />
    </div>
  );
}

export function MachineGrid({
  nodes,
  onOpen,
}: {
  nodes: NodeSnapshot[];
  onOpen: (id: string) => void;
}) {
  return (
    <div className="machine-grid">
      {nodes.map((node) => (
        <button
          key={node.id}
          type="button"
          className="machine-card"
          style={{ ["--card" as string]: node.color }}
          onClick={() => onOpen(node.id)}
          aria-label={`${node.name}, ${node.status}`}
        >
          <div className="machine-card-top">
            <div className="machine-icon" data-phone={node.kind === "android" ? "true" : undefined}>
              <NodeIcon id={node.id} icon={node.icon} photo={node.photo} />
            </div>
            <span className="machine-status" data-status={node.status}>
              {node.status}
            </span>
          </div>
          <div className="machine-card-copy">
            <h3>{node.name}</h3>
            <p className="sub">{node.subtitle}</p>
            {node.kind === "linux" && node.status !== "offline" && node.metrics?.gpu ? (
              <p className="sub">
                VRAM {node.metrics.gpu.memUsedMiB}/{node.metrics.gpu.memTotalMiB} MiB
              </p>
            ) : null}
            {node.kind === "linux" && node.status === "offline" ? (
              <p className="sub">Last seen {ago(node.lastSeen)}</p>
            ) : null}
          </div>
          {node.kind === "linux" ? linuxMetrics(node) : phoneMeta(node)}
          <span className="card-link">
            {node.kind === "linux" ? "Inspect node" : "View status"}
            <ArrowIcon />
          </span>
        </button>
      ))}
    </div>
  );
}
