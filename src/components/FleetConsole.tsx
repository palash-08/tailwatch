import { istClock, pct, temp, uptime } from "../lib/format";
import type { HistoryPoint, NodeSnapshot } from "../lib/types";
import { Sparkline } from "./Charts";

const KEY_COLORS: Record<string, string> = {
  omen: "#d6adf2",
  oracle: "#61c985",
  aws: "#e3b866",
  rpi: "#8fd4a4",
};

export function FleetConsole({
  nodes,
  focusId,
  onFocus,
  history,
  live,
  onLive,
  pollMs,
  onPoll,
}: {
  nodes: NodeSnapshot[];
  focusId: string;
  onFocus: (id: string) => void;
  history: HistoryPoint[];
  live: boolean;
  onLive: (v: boolean) => void;
  pollMs: number;
  onPoll: (ms: number) => void;
}) {
  const linux = nodes.filter((n) => n.kind === "linux");
  const focus = linux.find((n) => n.id === focusId) ?? linux[0];
  const m = focus?.metrics;
  const clock = istClock();
  const up = uptime(m?.uptimeSec).replace(/\s/g, "");

  return (
    <div className="console">
      <div className="console-keys">
        {linux.map((node) => (
          <button
            key={node.id}
            type="button"
            className="tactile-key"
            data-active={focus?.id === node.id}
            style={{ background: KEY_COLORS[node.id] }}
            onClick={() => onFocus(node.id)}
          >
            <i className="led" />
            <strong>{node.shortName}</strong>
            <span>{node.status}</span>
          </button>
        ))}
      </div>
      <div className="crt">
        <div className="crt-kicker">{focus?.status ?? "offline"} · {focus?.metrics?.os ?? "linux"}</div>
        <h3>{focus?.name ?? "No host"}</h3>
        <div className="crt-grid">
          <div className="crt-metric">
            <label>CPU</label>
            <b>{pct(m?.cpuPct, 1)}</b>
          </div>
          <div className="crt-metric">
            <label>RAM</label>
            <b>{m ? pct((m.memUsedBytes / Math.max(1, m.memTotalBytes)) * 100, 1) : "—"}</b>
          </div>
          <div className="crt-metric">
            <label>TEMP</label>
            <b>{temp(m?.tempC)}</b>
          </div>
          <div className="crt-metric">
            <label>NET</label>
            <b>{m ? `${m.rxMbps.toFixed(1)} ↓` : "—"}</b>
          </div>
        </div>
        <Sparkline values={history.map((p) => p.cpuPct ?? 0)} />
        <div className="gauge" aria-hidden="true">
          <i style={{ width: `${Math.min(100, ((m?.load1 ?? 0) / Math.max(1, m?.cores ?? 1)) * 100)}%` }} />
        </div>
      </div>
      <div className="console-side">
        <div className="flip">
          <div className="flip-label">Uptime</div>
          <div className="flip-row">
            {up.slice(0, 4).padStart(4, "0").split("").map((ch, i) => (
              <div className="flip-digit" key={`${ch}-${i}`}>{ch}</div>
            ))}
          </div>
        </div>
        <div className="flip">
          <div className="flip-label">IST</div>
          <div className="flip-row">
            {clock.replace(":", "").split("").map((ch, i) => (
              <div className="flip-digit" key={`${ch}-${i}`}>{ch}</div>
            ))}
          </div>
        </div>
        <div className="console-controls">
          <button className="chip" type="button" aria-pressed={live} onClick={() => onLive(!live)}>
            {live ? "Live" : "Paused"}
          </button>
          {[10000, 30000, 60000].map((ms) => (
            <button
              key={ms}
              className="chip"
              type="button"
              aria-pressed={pollMs === ms}
              onClick={() => onPoll(ms)}
            >
              {ms / 1000}s
            </button>
          ))}
        </div>
      </div>
    </div>
  );
}
