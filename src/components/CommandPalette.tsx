import { useEffect, useMemo, useState } from "react";
import type { NodeSnapshot } from "../lib/types";

export interface Command {
  id: string;
  label: string;
  hint?: string;
  run: () => void;
}

export function CommandPalette({
  open,
  nodes,
  onClose,
  onOpenNode,
  onRefresh,
  onTogglePrivacy,
  onPoll,
}: {
  open: boolean;
  nodes: NodeSnapshot[];
  onClose: () => void;
  onOpenNode: (id: string) => void;
  onRefresh: () => void;
  onTogglePrivacy: () => void;
  onPoll: (ms: number) => void;
}) {
  const [q, setQ] = useState("");
  const [idx, setIdx] = useState(0);

  const commands = useMemo<Command[]>(() => {
    const list: Command[] = [
      ...nodes.map((n) => ({
        id: `node-${n.id}`,
        label: n.name,
        hint: n.status,
        run: () => onOpenNode(n.id),
      })),
      { id: "refresh", label: "Refresh now", hint: "R", run: onRefresh },
      { id: "privacy", label: "Toggle IP redaction", run: onTogglePrivacy },
      { id: "poll-10", label: "Poll every 10s", run: () => onPoll(10000) },
      { id: "poll-30", label: "Poll every 30s", run: () => onPoll(30000) },
      { id: "poll-60", label: "Poll every 60s", run: () => onPoll(60000) },
    ];
    const needle = q.trim().toLowerCase();
    return needle ? list.filter((c) => c.label.toLowerCase().includes(needle)) : list;
  }, [nodes, q, onOpenNode, onRefresh, onTogglePrivacy, onPoll]);

  useEffect(() => {
    if (!open) {
      setQ("");
      setIdx(0);
    }
  }, [open]);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      if (e.key === "ArrowDown") {
        e.preventDefault();
        setIdx((i) => Math.min(commands.length - 1, i + 1));
      }
      if (e.key === "ArrowUp") {
        e.preventDefault();
        setIdx((i) => Math.max(0, i - 1));
      }
      if (e.key === "Enter") {
        e.preventDefault();
        commands[idx]?.run();
        onClose();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open, commands, idx, onClose]);

  if (!open) return null;
  return (
    <div className="palette" onClick={onClose}>
      <div className="palette-panel" onClick={(e) => e.stopPropagation()}>
        <input
          autoFocus
          value={q}
          placeholder="Jump to a machine or run a command"
          onChange={(e) => {
            setQ(e.target.value);
            setIdx(0);
          }}
        />
        <ul className="palette-list">
          {commands.map((c, i) => (
            <li key={c.id}>
              <button
                type="button"
                data-active={i === idx}
                onMouseEnter={() => setIdx(i)}
                onClick={() => {
                  c.run();
                  onClose();
                }}
              >
                <span>{c.label}</span>
                <span className="tag">{c.hint ?? ""}</span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}
