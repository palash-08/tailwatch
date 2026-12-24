import { useEffect, useMemo, useState } from "react";
import {
  createAdminMachine,
  deleteAdminMachine,
  discoverAdminPeers,
  exportAdminMachines,
  fetchAdminMachines,
  fetchAdminStatus,
  getAdminToken,
  reorderAdminMachines,
  resetAdminMachines,
  setAdminToken,
  testAdminMachine,
  updateAdminMachine,
} from "../lib/api";
import { uptime } from "../lib/format";
import {
  COLOR_PRESETS,
  type AdminMachine,
  type CollectMode,
  type DiscoverPeer,
  type LinuxIcon,
  type MachineKind,
  type PhonePhoto,
  type TestResult,
} from "../lib/types";
import { NodeIcon } from "./Icons";

type View = "list" | "form" | "discover";

const EMPTY_LINUX: AdminMachine = {
  id: "",
  name: "",
  shortName: "",
  kind: "linux",
  color: "#d6adf2",
  subtitle: "",
  icon: "generic",
  mode: "ssh",
  host: "",
  user: "",
  port: 22,
  identityFile: "",
  gpu: false,
  docker: true,
  services: [],
  tailscaleName: "",
};

const EMPTY_PHONE: AdminMachine = {
  id: "",
  name: "",
  shortName: "",
  kind: "phone",
  color: "#74b9ff",
  subtitle: "Tailscale Status Only",
  icon: "generic-phone",
  photo: "generic-phone",
  tailscaleName: "",
};

function kindOf(machine: AdminMachine): MachineKind {
  return machine.kind === "android" || machine.kind === "phone" ? "phone" : "linux";
}

function badge(machine: AdminMachine): string {
  if (kindOf(machine) === "phone") return "Phone · Tailscale";
  return machine.mode === "local" ? "Linux · Local" : "Linux · SSH";
}

function slug(value: string): string {
  return value
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 64);
}

export function AdminPanel({
  open,
  onClose,
  onChanged,
  onUnlock,
  onLock,
}: {
  open: boolean;
  onClose: () => void;
  onChanged: () => void;
  onUnlock: (token: string) => void;
  onLock: () => void;
}) {
  const [status, setStatus] = useState({ adminEnabled: false, authenticated: false });
  const [ready, setReady] = useState(false);
  const [token, setToken] = useState("");
  const [machines, setMachines] = useState<AdminMachine[]>([]);
  const [view, setView] = useState<View>("list");
  const [editingId, setEditingId] = useState<string | null>(null);
  const [form, setForm] = useState<AdminMachine>(EMPTY_LINUX);
  const [errors, setErrors] = useState<string[]>([]);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState<string | null>(null);
  const [test, setTest] = useState<TestResult | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [confirmReset, setConfirmReset] = useState(false);
  const [peers, setPeers] = useState<DiscoverPeer[]>([]);
  const unlocked = Boolean(getAdminToken()) && status.authenticated;

  async function reload() {
    const next = await fetchAdminStatus();
    setStatus(next);
    if (next.authenticated) {
      setMachines(await fetchAdminMachines());
    } else {
      setMachines([]);
    }
  }

  useEffect(() => {
    if (!open) {
      setView("list");
      setEditingId(null);
      setConfirmId(null);
      setConfirmReset(false);
      setMessage(null);
      setTest(null);
      setErrors([]);
      return;
    }
    setReady(false);
    reload()
      .catch((err: unknown) => setMessage(err instanceof Error ? err.message : "admin unavailable"))
      .finally(() => setReady(true));
  }, [open]);

  const previewKind = kindOf(form);

  const servicesText = useMemo(() => (form.services ?? []).join(", "), [form.services]);

  function patch(partial: Partial<AdminMachine>) {
    setForm((prev) => ({ ...prev, ...partial }));
  }

  function startAdd(kind: MachineKind = "linux") {
    setEditingId(null);
    setForm(kind === "phone" ? { ...EMPTY_PHONE } : { ...EMPTY_LINUX });
    setErrors([]);
    setTest(null);
    setView("form");
  }

  function startEdit(machine: AdminMachine) {
    setEditingId(machine.id);
    setForm({
      ...machine,
      kind: kindOf(machine),
      services: machine.services ?? [],
      docker: machine.docker ?? true,
    });
    setErrors([]);
    setTest(null);
    setView("form");
  }

  async function unlock(nextToken: string) {
    setBusy(true);
    setMessage(null);
    try {
      setAdminToken(nextToken);
      onUnlock(nextToken);
      const next = await fetchAdminStatus();
      setStatus(next);
      if (!next.authenticated) {
        setAdminToken("");
        onLock();
        setMessage("That token was rejected.");
        return;
      }
      setMachines(await fetchAdminMachines());
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "unlock failed");
    } finally {
      setBusy(false);
    }
  }

  function clientValidate(): string[] {
    const next: string[] = [];
    if (!form.name.trim()) next.push("Name is required.");
    if (previewKind === "linux" && form.mode !== "local" && !form.host?.trim()) next.push("SSH host is required.");
    if (previewKind === "phone" && !form.tailscaleName?.trim()) next.push("Tailscale hostname or IP is required.");
    if (form.port != null && (form.port < 1 || form.port > 65535)) next.push("SSH port must be 1-65535.");
    return next;
  }

  function payload(): Partial<AdminMachine> {
    const kind = previewKind;
    return {
      ...form,
      id: form.id.trim() || slug(form.name),
      kind,
      shortName: form.shortName.trim() || form.name.trim().slice(0, 16),
      services: (form.services ?? []).map((s) => s.trim()).filter(Boolean),
    };
  }

  async function save() {
    const local = clientValidate();
    if (local.length) {
      setErrors(local);
      return;
    }
    setBusy(true);
    setErrors([]);
    setMessage(null);
    try {
      const nodes = editingId ? await updateAdminMachine(editingId, payload()) : await createAdminMachine(payload());
      setMachines(nodes);
      setView("list");
      onChanged();
    } catch (err) {
      setErrors([err instanceof Error ? err.message : "save failed"]);
    } finally {
      setBusy(false);
    }
  }

  async function runTest(machine: Partial<AdminMachine> = payload()) {
    setBusy(true);
    setTest(null);
    try {
      setTest(await testAdminMachine(machine));
    } catch (err) {
      setTest({ ok: false, latencyMs: 0, error: err instanceof Error ? err.message : "test failed" });
    } finally {
      setBusy(false);
    }
  }

  async function move(id: string, dir: -1 | 1) {
    const index = machines.findIndex((m) => m.id === id);
    const next = index + dir;
    if (index < 0 || next < 0 || next >= machines.length) return;
    const ids = machines.map((m) => m.id);
    [ids[index], ids[next]] = [ids[next]!, ids[index]!];
    setBusy(true);
    try {
      setMachines(await reorderAdminMachines(ids));
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "reorder failed");
    } finally {
      setBusy(false);
    }
  }

  async function remove(id: string) {
    setBusy(true);
    try {
      setMachines(await deleteAdminMachine(id));
      setConfirmId(null);
      onChanged();
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "remove failed");
    } finally {
      setBusy(false);
    }
  }

  async function discover() {
    setBusy(true);
    setMessage(null);
    try {
      setPeers(await discoverAdminPeers());
      setView("discover");
    } catch (err) {
      setMessage(err instanceof Error ? err.message : "discover failed");
    } finally {
      setBusy(false);
    }
  }

  function addPeer(peer: DiscoverPeer) {
    const phone = peer.suggestedKind === "phone";
    setEditingId(null);
    setForm({
      ...(phone ? EMPTY_PHONE : EMPTY_LINUX),
      name: peer.hostname,
      shortName: peer.hostname.slice(0, 16),
      id: slug(peer.hostname),
      host: phone ? undefined : peer.hostname,
      tailscaleName: peer.hostname,
      subtitle: peer.os ? `${peer.os} · Tailscale` : phone ? "Tailscale Status Only" : "Linux host",
    });
    setView("form");
    setTest(null);
    setErrors([]);
  }

  if (!open) return null;

  return (
    <>
      <div className="scrim" data-open="true" onClick={onClose} />
      <aside className="drawer admin-drawer" data-open="true" aria-label="Admin panel">
        <div className="drawer-head">
          <div>
            <span className="machine-status drawer-status">Admin</span>
            <h2>Machines</h2>
            <p className="muted">Add, edit, reorder, test, and remove Tailnet hosts.</p>
          </div>
          <button className="icon-btn" type="button" onClick={onClose} aria-label="Close admin">
            ×
          </button>
        </div>
        <div className="drawer-body admin-body">
          {ready && !status.adminEnabled ? (
            <p className="admin-note">
              ADMIN_TOKEN must be configured in .env to use the web admin panel. Set a token, restart the collector, then
              unlock this panel.
            </p>
          ) : null}

          {ready && status.adminEnabled && !unlocked ? (
            <form
              className="admin-unlock"
              onSubmit={(e) => {
                e.preventDefault();
                void unlock(token.trim());
              }}
            >
              <label>
                Admin token
                <input
                  autoFocus
                  type="password"
                  value={token}
                  onChange={(e) => setToken(e.target.value)}
                  placeholder="Paste ADMIN_TOKEN"
                  autoComplete="off"
                />
              </label>
              <button className="landing-button landing-button-primary" type="submit" disabled={busy || !token.trim()}>
                Unlock
              </button>
              {message ? <p className="admin-error">{message}</p> : null}
            </form>
          ) : null}

          {unlocked ? (
            <>
              {view === "list" ? (
              <div className="admin-toolbar">
                <button className="chip" type="button" onClick={() => startAdd("linux")}>
                  + Add machine
                </button>
                <button className="chip" type="button" onClick={() => void discover()} disabled={busy}>
                  Discover from Tailscale
                </button>
                <button className="chip" type="button" onClick={() => void exportAdminMachines()}>
                  Export
                </button>
                {confirmReset ? (
                  <span className="admin-confirm">
                    Reset to defaults?
                    <button className="chip" type="button" onClick={() => void resetAdminMachines().then((nodes) => { setMachines(nodes); setConfirmReset(false); onChanged(); })}>
                      Confirm
                    </button>
                    <button className="chip" type="button" onClick={() => setConfirmReset(false)}>
                      Cancel
                    </button>
                  </span>
                ) : (
                  <button className="chip" type="button" onClick={() => setConfirmReset(true)}>
                    Reset
                  </button>
                )}
                <button
                  className="chip"
                  type="button"
                  onClick={() => {
                    setAdminToken("");
                    onLock();
                    setStatus((s) => ({ ...s, authenticated: false }));
                    setMachines([]);
                    setToken("");
                  }}
                >
                  Lock / Sign out
                </button>
              </div>
              ) : null}
              {message ? <p className="admin-error">{message}</p> : null}

              {view === "list" ? (
                <ul className="admin-list">
                  {machines.map((machine, index) => (
                    <li key={machine.id} className="admin-row" style={{ ["--card" as string]: machine.color }}>
                      <i className="admin-swatch" />
                      <div className="admin-row-copy">
                        <strong>{machine.name}</strong>
                        <span>{badge(machine)}</span>
                      </div>
                      <div className="admin-row-actions">
                        <button className="chip" type="button" disabled={index === 0 || busy} onClick={() => void move(machine.id, -1)} aria-label={`Move ${machine.name} up`}>
                          Up
                        </button>
                        <button className="chip" type="button" disabled={index === machines.length - 1 || busy} onClick={() => void move(machine.id, 1)} aria-label={`Move ${machine.name} down`}>
                          Down
                        </button>
                        <button className="chip" type="button" onClick={() => void runTest(machine)}>
                          Test
                        </button>
                        <button className="chip" type="button" onClick={() => startEdit(machine)}>
                          Edit
                        </button>
                        {confirmId === machine.id ? (
                          <span className="admin-confirm">
                            Remove?
                            <button className="chip" type="button" onClick={() => void remove(machine.id)}>
                              Confirm
                            </button>
                            <button className="chip" type="button" onClick={() => setConfirmId(null)}>
                              Cancel
                            </button>
                          </span>
                        ) : (
                          <button className="chip" type="button" onClick={() => setConfirmId(machine.id)}>
                            Remove
                          </button>
                        )}
                      </div>
                    </li>
                  ))}
                </ul>
              ) : null}

              {view === "list" && test ? (
                <p className={test.ok ? "admin-ok" : "admin-error"}>
                  {test.ok
                    ? `Pass · ${Math.round(test.latencyMs)} ms${test.os ? ` · ${test.os}` : ""}${test.uptimeSec != null ? ` · up ${uptime(test.uptimeSec)}` : ""}`
                    : `Fail · ${test.error ?? "unreachable"}`}
                </p>
              ) : null}

              {view === "discover" ? (
                <div className="admin-discover">
                  <button className="chip" type="button" onClick={() => setView("list")}>
                    Back
                  </button>
                  {peers.length === 0 ? <p className="muted">No unconfigured Tailnet peers found.</p> : null}
                  <ul className="admin-list">
                    {peers.map((peer) => (
                      <li key={peer.hostname} className="admin-row">
                        <div className="admin-row-copy">
                          <strong>{peer.hostname}</strong>
                          <span>
                            {peer.os ?? "unknown"} · {peer.online ? "online" : "offline"}
                            {peer.ipv4 ? ` · ${peer.ipv4}` : ""}
                          </span>
                        </div>
                        <button className="chip" type="button" onClick={() => addPeer(peer)}>
                          Add
                        </button>
                      </li>
                    ))}
                  </ul>
                </div>
              ) : null}

              {view === "form" ? (
                <form
                  className="admin-form"
                  onSubmit={(e) => {
                    e.preventDefault();
                    void save();
                  }}
                >
                  <div className="admin-preview machine-card" style={{ ["--card" as string]: form.color }}>
                    <div className="machine-card-top">
                      <div className="machine-icon" data-phone={previewKind === "phone" ? "true" : undefined}>
                        <NodeIcon id={form.id || "preview"} icon={form.icon} photo={form.photo} />
                      </div>
                      <span className="machine-status">preview</span>
                    </div>
                    <div className="machine-card-copy">
                      <h3>{form.name || "Machine name"}</h3>
                      <p className="sub">{form.subtitle || "Subtitle"}</p>
                    </div>
                  </div>
                  <div className="admin-toolbar">
                    <button className="chip" type="button" onClick={() => void runTest()} disabled={busy}>
                      Test connection
                    </button>
                    {test ? (
                      <span className={test.ok ? "admin-ok" : "admin-error"}>
                        {test.ok
                          ? `Pass · ${Math.round(test.latencyMs)} ms${test.os ? ` · ${test.os}` : ""}`
                          : `Fail · ${test.error ?? "unreachable"}`}
                      </span>
                    ) : null}
                  </div>

                  <div className="admin-kind">
                    <button className="chip" type="button" aria-pressed={previewKind === "linux"} onClick={() => patch({ kind: "linux", icon: form.icon && form.icon !== "generic-phone" ? form.icon : "generic" })}>
                      Linux
                    </button>
                    <button className="chip" type="button" aria-pressed={previewKind === "phone"} onClick={() => patch({ kind: "phone", photo: form.photo ?? "generic-phone", icon: form.photo ?? "generic-phone", color: form.color || "#74b9ff" })}>
                      Phone
                    </button>
                  </div>

                  <label>
                    Name
                    <input value={form.name} onChange={(e) => patch({ name: e.target.value, id: form.id || slug(e.target.value) })} />
                  </label>
                  <label>
                    Short name
                    <input value={form.shortName} onChange={(e) => patch({ shortName: e.target.value })} />
                  </label>
                  <label>
                    Subtitle
                    <input value={form.subtitle} onChange={(e) => patch({ subtitle: e.target.value })} />
                  </label>
                  <label>
                    ID
                    <input value={form.id} onChange={(e) => patch({ id: e.target.value })} disabled={Boolean(editingId)} />
                  </label>

                  <div className="admin-swatches" role="listbox" aria-label="Color preset">
                    {COLOR_PRESETS.map((preset) => (
                      <button
                        key={preset.id}
                        type="button"
                        className="admin-swatch-btn"
                        aria-pressed={form.color === preset.color}
                        style={{ background: preset.color }}
                        onClick={() => patch({ color: preset.color })}
                      >
                        {preset.label}
                      </button>
                    ))}
                  </div>

                  {previewKind === "linux" ? (
                    <>
                      <label>
                        Icon
                        <select value={form.icon ?? "generic"} onChange={(e) => patch({ icon: e.target.value as LinuxIcon })}>
                          <option value="laptop">Laptop</option>
                          <option value="server">Server</option>
                          <option value="cloud">Cloud</option>
                          <option value="pi">Pi</option>
                          <option value="generic">Generic</option>
                        </select>
                      </label>
                      <label>
                        Connection
                        <select value={form.mode ?? "ssh"} onChange={(e) => patch({ mode: e.target.value as CollectMode })}>
                          <option value="ssh">SSH</option>
                          <option value="local">Local</option>
                        </select>
                      </label>
                      {form.mode !== "local" ? (
                        <>
                          <label>
                            SSH host
                            <input value={form.host ?? ""} onChange={(e) => patch({ host: e.target.value })} />
                          </label>
                          <label>
                            SSH user
                            <input value={form.user ?? ""} onChange={(e) => patch({ user: e.target.value })} placeholder="default from config" />
                          </label>
                          <label>
                            SSH port
                            <input
                              type="number"
                              min={1}
                              max={65535}
                              value={form.port ?? 22}
                              onChange={(e) => patch({ port: Number(e.target.value) })}
                            />
                          </label>
                          <label>
                            Identity file
                            <input value={form.identityFile ?? ""} onChange={(e) => patch({ identityFile: e.target.value })} placeholder="~/.ssh/id_ed25519" />
                          </label>
                        </>
                      ) : null}
                      <label>
                        systemd services
                        <input
                          value={servicesText}
                          onChange={(e) => patch({ services: e.target.value.split(/[,\s]+/).filter(Boolean) })}
                          placeholder="docker, sshd"
                        />
                      </label>
                      <label className="admin-check">
                        <input type="checkbox" checked={Boolean(form.docker)} onChange={(e) => patch({ docker: e.target.checked })} />
                        Collect Docker
                      </label>
                      <label className="admin-check">
                        <input type="checkbox" checked={Boolean(form.gpu)} onChange={(e) => patch({ gpu: e.target.checked })} />
                        NVIDIA GPU
                      </label>
                    </>
                  ) : (
                    <label>
                      Photo
                      <select
                        value={form.photo ?? "generic-phone"}
                        onChange={(e) => patch({ photo: e.target.value as PhonePhoto, icon: e.target.value as PhonePhoto })}
                      >
                        <option value="oneplus-12-white">OnePlus 12 white</option>
                        <option value="galaxy-s22-white">Galaxy S22 white</option>
                        <option value="generic-phone">Generic phone</option>
                      </select>
                    </label>
                  )}

                  <label>
                    Tailscale hostname or IP
                    <input value={form.tailscaleName ?? ""} onChange={(e) => patch({ tailscaleName: e.target.value })} />
                  </label>

                  {errors.length ? (
                    <ul className="admin-errors">
                      {errors.map((err) => (
                        <li key={err}>{err}</li>
                      ))}
                    </ul>
                  ) : null}
                  <div className="admin-form-actions">
                    {test ? (
                      <p className={test.ok ? "admin-ok" : "admin-error"}>
                        {test.ok
                          ? `Pass · ${Math.round(test.latencyMs)} ms${test.os ? ` · ${test.os}` : ""}${test.uptimeSec != null ? ` · up ${uptime(test.uptimeSec)}` : ""}`
                          : `Fail · ${test.error ?? "unreachable"}`}
                      </p>
                    ) : null}
                    <div className="admin-toolbar">
                      <button className="landing-button landing-button-primary" type="submit" disabled={busy}>
                        {editingId ? "Save changes" : "Add machine"}
                      </button>
                      <button className="chip" type="button" onClick={() => void runTest()} disabled={busy}>
                        Test connection
                      </button>
                      <button className="chip" type="button" onClick={() => setView("list")}>
                        Cancel
                      </button>
                    </div>
                  </div>
                </form>
              ) : null}
            </>
          ) : null}
        </div>
      </aside>
    </>
  );
}
