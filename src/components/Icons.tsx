export function ArrowIcon() {
  return (
    <svg className="card-arrow" viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M4 12L12 4M12 4H6.5M12 4V9.5" stroke="currentColor" strokeWidth="1.6" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

export function SearchIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <circle cx="7" cy="7" r="4.2" stroke="currentColor" strokeWidth="1.5" />
      <path d="M10.2 10.2L13.5 13.5" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
    </svg>
  );
}

export function RefreshIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M13 8A5 5 0 1 1 11.2 4.2" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" />
      <path d="M13 3.2V6.4H9.8" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const PHONE_PHOTOS: Record<string, string> = {
  oneplus: "/phones/oneplus-12-white-back.png",
  galaxy: "/phones/galaxy-s22-white-back.png",
  "oneplus-12-white": "/phones/oneplus-12-white-back.png",
  "galaxy-s22-white": "/phones/galaxy-s22-white-back.png",
};

export function ShieldIcon() {
  return (
    <svg viewBox="0 0 16 16" fill="none" aria-hidden="true">
      <path d="M8 2.2 13 4v4.1c0 3-2.1 5.1-5 5.9-2.9-.8-5-2.9-5-5.9V4l5-1.8Z" stroke="currentColor" strokeWidth="1.5" strokeLinejoin="round" />
    </svg>
  );
}

export function NodeIcon({ id, icon, photo }: { id: string; icon?: string; photo?: string }) {
  const photoSrc = PHONE_PHOTOS[photo ?? ""] ?? PHONE_PHOTOS[icon ?? ""] ?? PHONE_PHOTOS[id];
  if (photoSrc) {
    return <img className="machine-photo" src={photoSrc} alt="" draggable={false} />;
  }
  const kind = icon ?? (id === "omen" ? "laptop" : id === "oracle" ? "server" : id === "aws" ? "cloud" : id === "rpi" ? "pi" : "");
  if (kind === "laptop" || id === "omen") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="6" y="10" width="52" height="34" rx="4" fill="#141414" />
        <rect x="11" y="15" width="42" height="24" rx="2" fill="currentColor" opacity="0.18" />
        <path d="M18 52h28" stroke="#141414" strokeWidth="4" strokeLinecap="round" />
        <path d="M32 44v8" stroke="#141414" strokeWidth="4" />
      </svg>
    );
  }
  if (kind === "server" || id === "oracle") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="16" y="8" width="32" height="48" rx="4" fill="#141414" />
        <rect x="22" y="16" width="20" height="4" rx="1" fill="#ffffff" opacity="0.28" />
        <rect x="22" y="26" width="20" height="4" rx="1" fill="#ffffff" opacity="0.28" />
        <rect x="22" y="36" width="12" height="4" rx="1" fill="#ffffff" opacity="0.28" />
      </svg>
    );
  }
  if (kind === "cloud" || id === "aws") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <path d="M14 38c10 12 26 12 36 0" fill="none" stroke="#141414" strokeWidth="4" strokeLinecap="round" />
        <path d="M18 30c6-14 22-14 28 0" fill="none" stroke="#141414" strokeWidth="4" strokeLinecap="round" />
        <circle cx="32" cy="30" r="5" fill="#141414" />
      </svg>
    );
  }
  if (kind === "pi" || id === "rpi") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="10" y="14" width="44" height="36" rx="5" fill="#141414" />
        <circle cx="22" cy="26" r="3" fill="#ffffff" opacity="0.3" />
        <circle cx="32" cy="26" r="3" fill="#ffffff" opacity="0.3" />
        <circle cx="42" cy="26" r="3" fill="#ffffff" opacity="0.3" />
        <rect x="20" y="36" width="24" height="5" rx="1.5" fill="#ffffff" opacity="0.3" />
      </svg>
    );
  }
  if (kind === "generic") {
    return (
      <svg viewBox="0 0 64 64" aria-hidden="true">
        <rect x="12" y="14" width="40" height="28" rx="4" fill="#141414" />
        <rect x="18" y="20" width="28" height="16" rx="2" fill="#ffffff" opacity="0.22" />
        <path d="M22 50h20" stroke="#141414" strokeWidth="4" strokeLinecap="round" />
      </svg>
    );
  }
  return (
    <svg viewBox="0 0 64 64" aria-hidden="true">
      <rect x="20" y="6" width="24" height="52" rx="6" fill="#141414" />
      <rect x="27" y="12" width="10" height="3" rx="1.5" fill="#fff" opacity="0.35" />
      <circle cx="32" cy="50" r="2.4" fill="#fff" opacity="0.45" />
    </svg>
  );
}
