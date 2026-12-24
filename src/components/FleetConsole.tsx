import { useEffect, useState } from "react";
import { istClock, pct, temp } from "../lib/format";
import type { HistoryPoint, NodeSnapshot } from "../lib/types";
import { Sparkline } from "./Charts";

const KEY_COLORS: Record<string, string> = {
  omen: "#d6adf2",
  oracle: "#61c985",
  aws: "#e3b866",
  rpi: "#8fd4a4",
};

function pad2(n: number): string {
  return String(Math.max(0, n)).padStart(2, "0").slice(-2);
}

function uptimeDigits(sec: number | null | undefined): { digits: string[]; labels: [string, string] } {
  if (sec == null || !Number.isFinite(sec)) return { digits: ["0", "0", "0", "0"], labels: ["d", "h"] };
  const s = Math.max(0, Math.floor(sec));
  const days = Math.floor(s / 86400);
  if (days > 0) {
    const hours = Math.floor((s % 86400) / 3600);
    return { digits: [...pad2(Math.min(days, 99)), ...pad2(hours)], labels: ["d", "h"] };
  }
  const hours = Math.floor(s / 3600);
  const mins = Math.floor((s % 3600) / 60);
  return { digits: [...pad2(hours), ...pad2(mins)], labels: ["h", "m"] };
}

function Flip({ digits, labels }: { digits: string[]; labels?: [string, string] }) {
  return (
    <div className="flip-row">
      {digits.map((ch, i) =>
        ch === ":" ? (
          <span className="flip-sep" key={`${i}-sep`} aria-hidden="true">
            :
          </span>
        ) : (
          <div className="flip-digit" key={`${i}-${ch}`}>
            <span>{ch}</span>
          </div>
        ),
      )}
      {labels ? (
        <div className="flip-units" aria-hidden="true">
          <span>{labels[0]}</span>
          <span>{labels[1]}</span>
        </div>
      ) : null}
    </div>
  );
}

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
  const m = focus?.status === "offline" ? null : focus?.metrics;
  const [clock, setClock] = useState(istClock());
  const up = uptimeDigits(focus?.metrics?.uptimeSec);

  useEffect(() => {
    const t = window.setInterval(() => setClock(istClock()), 1000);
    return () => window.clearInterval(t);
  }, []);

  return (
    <div className="console">
      <div className="console-keys">
        {linux.map((node, i) => (
          <button
            key={node.id}
            type="button"
            className="tactile-key"
            data-active={focus?.id === node.id}
            style={{ background: KEY_COLORS[node.id] ?? node.color }}
            onClick={() => onFocus(node.id)}
            aria-pressed={focus?.id === node.id}
            aria-label={`${node.name} (${i + 1})`}
          >
            <i className="led" data-on={node.status !== "offline"} data-focus={focus?.id === node.id} />
            <strong>{node.shortName}</strong>
            <span>{node.status}</span>
          </button>
        ))}
      </div>
      <div className="crt">
        <div className="crt-kicker">
          {focus?.status ?? "offline"} · {focus?.metrics?.os ?? "linux"}
        </div>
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
            <b className="crt-net">
              {m ? (
                <>
                  <span>
                    {m.rxMbps.toFixed(1)} ↓ / {m.txMbps.toFixed(1)} ↑
                  </span>
                  <small>Mbps</small>
                </>
              ) : (
                "—"
              )}
            </b>
          </div>
        </div>
        <Sparkline values={history.map((p) => p.cpuPct).filter((v): v is number => v != null)} />
        <div className="gauge-wrap">
          <span>LOAD</span>
          <div className="gauge" aria-hidden="true">
            <i style={{ width: `${Math.min(100, ((m?.load1 ?? 0) / Math.max(1, m?.cores ?? 1)) * 100)}%` }} />
          </div>
        </div>
      </div>
      <div className="console-side">
        <div className="flip">
          <div className="flip-label">Uptime</div>
          <Flip digits={up.digits} labels={up.labels} />
        </div>
        <div className="flip">
          <div className="flip-label">IST</div>
          <Flip digits={clock.split("")} />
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
