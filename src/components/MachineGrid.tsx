import { ago, diskPct, memPct, pct, temp, uptime } from "../lib/format";
import type { NodeSnapshot } from "../lib/types";
import { ArrowIcon, NodeIcon } from "./Icons";

function Bar({ value }: { value: number }) {
  return (
    <div className="bar" aria-hidden="true">
      <i style={{ width: `${Math.max(0, Math.min(100, value))}%` }} />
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
        >
          <div className="machine-card-top">
            <div className="machine-icon">
              <NodeIcon id={node.id} />
            </div>
            <span className="machine-status">{node.status}</span>
          </div>
          {node.kind === "linux" && node.metrics ? (
              <div className="metric-rows">
                <div className="metric-row">
                  <span>CPU</span>
                  <Bar value={node.metrics.cpuPct} />
                  <b>{pct(node.metrics.cpuPct)}</b>
                </div>
                <div className="metric-row">
                  <span>RAM</span>
                  <Bar value={memPct(node.metrics.memUsedBytes, node.metrics.memTotalBytes)} />
                  <b>{pct(memPct(node.metrics.memUsedBytes, node.metrics.memTotalBytes))}</b>
                </div>
                <div className="metric-row">
                  <span>DISK</span>
                  <Bar
                    value={diskPct(
                      node.metrics.disks[0]?.usedBytes ?? 0,
                      node.metrics.disks[0]?.totalBytes ?? 0,
                    )}
                  />
                  <b>
                    {pct(
                      diskPct(
                        node.metrics.disks[0]?.usedBytes ?? 0,
                        node.metrics.disks[0]?.totalBytes ?? 0,
                      ),
                    )}
                  </b>
                </div>
                <div className="metric-row">
                  <span>{node.id === "omen" ? "GPU" : node.id === "rpi" ? "SOC" : "LOAD"}</span>
                  <Bar
                    value={
                      node.id === "omen"
                        ? node.metrics.gpu?.utilPct ?? 0
                        : node.id === "rpi"
                          ? Math.min(100, ((node.metrics.tempC ?? 0) / 85) * 100)
                          : Math.min(100, (node.metrics.load1 / Math.max(1, node.metrics.cores)) * 100)
                    }
                  />
                  <b>
                    {node.id === "omen"
                      ? pct(node.metrics.gpu?.utilPct)
                      : node.id === "rpi"
                        ? temp(node.metrics.tempC)
                        : node.metrics.load1.toFixed(2)}
                  </b>
                </div>
                {node.id === "omen" ? (
                  <div className="metric-row">
                    <span>TEMP</span>
                    <Bar value={Math.min(100, ((node.metrics.tempC ?? 0) / 95) * 100)} />
                    <b>{temp(node.metrics.tempC)}</b>
                  </div>
                ) : null}
                {node.id === "oracle" ? (
                  <div className="metric-row">
                    <span>SVC</span>
                    <Bar
                      value={
                        (node.metrics.services.filter((s) => s.state === "active").length /
                          Math.max(1, node.metrics.services.length)) *
                        100
                      }
                    />
                    <b>
                      {node.metrics.services.filter((s) => s.state === "active").length}/
                      {node.metrics.services.length}
                    </b>
                  </div>
                ) : null}
                {node.id === "aws" ? (
                  <div className="metric-row">
                    <span>UP</span>
                    <Bar value={70} />
                    <b>{uptime(node.metrics.uptimeSec)}</b>
                  </div>
                ) : null}
              </div>
            ) : (
              <div className="metric-rows">
                <div className="metric-row">
                  <span>SEEN</span>
                  <Bar value={node.status === "online" ? 100 : 12} />
                  <b>{ago(node.lastSeen)}</b>
                </div>
                <div className="metric-row">
                  <span>IP</span>
                  <Bar value={node.tailscale?.ipv4 ? 100 : 8} />
                  <b className="mono">{node.tailscale?.ipv4 ?? "—"}</b>
                </div>
                <div className="metric-row">
                  <span>OS</span>
                  <Bar value={80} />
                  <b>{node.tailscale?.os ?? "Android"}</b>
                </div>
                <div className="metric-row">
                  <span>PATH</span>
                  <Bar value={node.tailscale?.path === "direct" ? 100 : 55} />
                  <b>{(node.tailscale?.path ?? "unknown").toUpperCase()}</b>
                </div>
                <div className="metric-row">
                  <span>APP</span>
                  <Bar value={70} />
                  <b className="mono">{node.tailscale?.clientVersion ?? "—"}</b>
                </div>
              </div>
            )}
          <div className="machine-card-copy">
            <h3>{node.name}</h3>
            <p className="sub">{node.subtitle}</p>
            {node.kind === "linux" && node.metrics?.gpu ? (
              <p className="sub">
                VRAM {node.metrics.gpu.memUsedMiB}/{node.metrics.gpu.memTotalMiB} MiB · {temp(node.metrics.tempC)}
              </p>
            ) : null}
            <span className="card-link">
              {node.kind === "linux" ? "Inspect node" : "View status"}
              <ArrowIcon />
            </span>
          </div>
        </button>
      ))}
    </div>
  );
}
