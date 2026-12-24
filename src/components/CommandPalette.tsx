import { useEffect, useMemo, useState } from "react";
import type { NodeSnapshot, RangeKey } from "../lib/types";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  keywords?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  nodes,
  admin,
  authRequired,
  onClose,
  onOpenNode,
  onRefresh,
  onTogglePrivacy,
  onPoll,
  onRange,
  onUnlock,
  onLock,
  onAdmin,
}: {
  open: boolean;
  nodes: NodeSnapshot[];
  admin: boolean;
  authRequired: boolean;
  onClose: () => void;
  onOpenNode: (id: string) => void;
  onRefresh: () => void;
  onTogglePrivacy: () => void;
  onPoll: (ms: number) => void;
  onRange: (range: RangeKey) => void;
  onUnlock: (token: string) => void;
  onLock: () => void;
  onAdmin: () => void;
}) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);
  const [tokenMode, setTokenMode] = useState(false);
  const [token, setToken] = useState("");

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      ...nodes.map((n) => ({
        id: `node-${n.id}`,
        label: n.name,
        hint: n.status,
        keywords: `${n.shortName} ${n.subtitle} ${n.id} ${n.kind}`,
        run: () => onOpenNode(n.id),
      })),
      { id: "refresh", label: "Refresh now", hint: "R", keywords: "reload", run: onRefresh },
      { id: "admin", label: "Manage machines (Admin)", keywords: "admin machines inventory", run: onAdmin },
      { id: "privacy", label: "Toggle IP redaction", keywords: "privacy mask", run: onTogglePrivacy },
      { id: "range-15m", label: "History range 15m", keywords: "chart", run: () => onRange("15m") },
      { id: "range-1h", label: "History range 1h", keywords: "chart", run: () => onRange("1h") },
      { id: "range-6h", label: "History range 6h", keywords: "chart", run: () => onRange("6h") },
      { id: "range-24h", label: "History range 24h", keywords: "chart", run: () => onRange("24h") },
      { id: "poll-10", label: "Poll every 10s", run: () => onPoll(10000) },
      { id: "poll-30", label: "Poll every 30s", run: () => onPoll(30000) },
      { id: "poll-60", label: "Poll every 60s", run: () => onPoll(60000) },
    ];
    if (authRequired && !admin) {
      list.push({
        id: "unlock",
        label: "Unlock admin details",
        keywords: "token auth",
        run: () => setTokenMode(true),
      });
    }
    if (admin) {
      list.push({ id: "lock", label: "Clear admin token", keywords: "lock", run: onLock });
    }
    const needle = q.trim().toLowerCase();
    return needle
      ? list.filter((c) => `${c.label} ${c.hint ?? ""} ${c.keywords ?? ""}`.toLowerCase().includes(needle))
      : list;
  }, [nodes, q, admin, authRequired, onOpenNode, onRefresh, onTogglePrivacy, onPoll, onRange, onLock, onAdmin]);

  useEffect(() => {
    if (!open) {
      setQ("");
      setIdx(0);
      setTokenMode(false);
      setToken("");
    }
  }, [open]);

  useEffect(() => {
    setIdx(0);
  }, [q]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (tokenMode) return;
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setIdx((i) => Math.min(Math.max(commands.length - 1, 0), i + 1));
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setIdx((i) => Math.max(0, i - 1));
      }
      if (e.key === "Enter") {
        e.preventDefault();
        const cmd = commands[idx];
        if (!cmd) return;
        cmd.run();
        if (cmd.id !== "unlock") onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, commands, idx, onClose, tokenMode]);

  if (!open) return null;
  return (
    <div className="palette" onClick={onClose} role="presentation">
      <div
        className="palette-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Command palette"
        onClick={(e) => e.stopPropagation()}
      >
        {tokenMode ? (
          <form
            className="palette-token"
            onSubmit={(e) => {
              e.preventDefault();
              onUnlock(token.trim());
              onClose();
            }}
          >
            <input
              autoFocus
              type="password"
              value={token}
              placeholder="Admin token"
              onChange={(e) => setToken(e.target.value)}
            />
            <button className="chip" type="submit">
              Unlock
            </button>
          </form>
        ) : (
          <>
            <input
              autoFocus
              value={q}
              placeholder="Jump to a machine or run a command"
              onChange={(e) => setQ(e.target.value)}
            />
            <ul className="palette-list">
              {commands.length === 0 ? <li className="palette-empty">No matches</li> : null}
              {commands.map((c, i) => (
                <li key={c.id}>
                  <button
                    type="button"
                    data-active={i === idx}
                    onMouseEnter={() => setIdx(i)}
                    onClick={() => {
                      c.run();
                      if (c.id !== "unlock") onClose();
                    }}
                  >
                    <span>{c.label}</span>
                    {c.hint ? <span className="tag">{c.hint}</span> : null}
                  </button>
                </li>
              ))}
            </ul>
          </>
        )}
      </div>
    </div>
  );
}
