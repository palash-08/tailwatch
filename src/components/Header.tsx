import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { istClock } from "../lib/format";
import { RefreshIcon, SearchIcon, ShieldIcon } from "./Icons";

const LINKS = [
  { id: "fleet", label: "Fleet" },
  { id: "console", label: "Console" },
  { id: "machines", label: "Machines" },
  { id: "telemetry", label: "Telemetry" },
  { id: "topology", label: "Topology" },
];

function sectionAtScroll(): string {
  const header = document.querySelector(".landing-header");
  const offset = (header?.getBoundingClientRect().height ?? 96) + 16;
  let current = LINKS[0]!.id;
  for (const link of LINKS) {
    const el = document.getElementById(link.id);
    if (!el) continue;
    if (el.getBoundingClientRect().top - offset <= 0) current = link.id;
  }
  return current;
}

export function Header({
  online,
  total,
  demo,
  locationLabel,
  refreshing,
  onSearch,
  onRefresh,
  onAdmin,
}: {
  online: number;
  total: number;
  demo: boolean;
  locationLabel: string;
  refreshing: boolean;
  onSearch: () => void;
  onRefresh: () => void;
  onAdmin: () => void;
}) {
  const [stuck, setStuck] = useState(false);
  const [clock, setClock] = useState(istClock());
  const [active, setActive] = useState("fleet");
  const trackRef = useRef<HTMLDivElement>(null);
  const hovering = useRef(false);
  const [pill, setPill] = useState({ x: 0, w: 0, show: false });

  function movePill(el: HTMLElement | null) {
    const track = trackRef.current;
    if (!el || !track) return;
    const a = el.getBoundingClientRect();
    const b = track.getBoundingClientRect();
    setPill({ x: a.left - b.left - 4, w: a.width, show: true });
  }

  function restPill() {
    const track = trackRef.current;
    const current = track?.querySelector<HTMLElement>('[aria-current="true"]') ?? null;
    movePill(current);
  }

  useEffect(() => {
    const onScroll = () => {
      setStuck(window.scrollY > 8);
      setActive(sectionAtScroll());
    };
    onScroll();
    window.addEventListener("scroll", onScroll, { passive: true });
    window.addEventListener("resize", onScroll);
    const t = setInterval(() => setClock(istClock()), 1000);
    return () => {
      window.removeEventListener("scroll", onScroll);
      window.removeEventListener("resize", onScroll);
      clearInterval(t);
    };
  }, []);

  useLayoutEffect(() => {
    if (!hovering.current) restPill();
  }, [active, stuck]);

  const tone = online === total ? "ok" : online === 0 ? "bad" : "warn";

  return (
    <header className="landing-header" data-stuck={stuck ? "" : undefined}>
      <a className="landing-brand" href="#fleet">
        <span className="brand-mark" aria-hidden="true">
          <span />
        </span>
        palash.pro
      </a>
      <nav className="site-nav" aria-label="Dashboard">
        <div
          className="site-nav-track"
          ref={trackRef}
          onMouseLeave={() => {
            hovering.current = false;
            restPill();
          }}
        >
          <span
            className="site-nav-pill"
            data-shown={pill.show ? "" : undefined}
            style={{ ["--site-nav-pill-x" as string]: `${pill.x}px`, ["--site-nav-pill-width" as string]: `${pill.w}px` }}
          />
          <ul className="site-nav-list">
            {LINKS.map((link) => (
              <li key={link.id}>
                <a
                  className="site-nav-link"
                  href={`#${link.id}`}
                  aria-current={active === link.id ? "true" : undefined}
                  onMouseEnter={(e) => {
                    hovering.current = true;
                    movePill(e.currentTarget);
                  }}
                  onClick={() => setActive(link.id)}
                >
                  {link.label}
                </a>
              </li>
            ))}
          </ul>
        </div>
      </nav>
      <div className="site-header-actions">
        {demo ? <span className="demo-pill">DEMO</span> : null}
        <span className="status-pill">
          <i className="status-dot" data-tone={tone === "ok" ? undefined : tone} />
          <span className="label">
            {online}/{total} online
          </span>
        </span>
        <span className="clock-pill">
          {locationLabel} · {clock} IST
        </span>
        <button className="admin-pill" type="button" onClick={onAdmin} aria-label="Admin">
          <ShieldIcon />
          <span>Admin</span>
        </button>
        <button className="icon-btn" type="button" onClick={onSearch} aria-label="Search">
          <SearchIcon />
        </button>
        <button
          className="icon-btn"
          type="button"
          onClick={onRefresh}
          aria-label="Refresh"
          aria-busy={refreshing}
          disabled={refreshing}
        >
          <RefreshIcon />
        </button>
      </div>
      <nav className="mobile-nav" aria-label="Sections">
        {LINKS.map((link) => (
          <a key={link.id} href={`#${link.id}`} aria-current={active === link.id ? "true" : undefined}>
            {link.label}
          </a>
        ))}
      </nav>
    </header>
  );
}
