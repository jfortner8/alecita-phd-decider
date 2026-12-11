"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";

const icon = {
  map: (
    <path d="M9 4 3 6.5v13.5l6-2.5 6 2.5 6-2.5V4l-6 2.5L9 4Zm0 0v13.5m6-11v13.5" />
  ),
  list: <path d="M8 6h13M8 12h13M8 18h13M3.5 6h.01M3.5 12h.01M3.5 18h.01" />,
  settings: (
    <>
      <circle cx="12" cy="12" r="3" />
      <path d="M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.6 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.6-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1Z" />
    </>
  ),
};

const TABS = [
  { href: "/map", label: "Map", icon: icon.map },
  { href: "/list", label: "List", icon: icon.list },
  { href: "/settings", label: "Settings", icon: icon.settings },
] as const;

/**
 * Wide screens: a sidebar that's always open (an icon rail on a phone held
 * sideways). Phones upright: a top bar whose menu button slides the same
 * links in from the left.
 */
export default function SideNav() {
  const pathname = usePathname();
  const [open, setOpen] = useState(false);

  useEffect(() => {
    if (!open) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") setOpen(false);
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [open]);

  const links = TABS.map((tab) => {
    const active = pathname === tab.href || pathname.startsWith(`${tab.href}/`);
    return (
      <Link
        key={tab.href}
        href={tab.href}
        onClick={() => setOpen(false)}
        aria-current={active ? "page" : undefined}
        title={tab.label}
        className={`flex items-center gap-3 rounded-lg px-3 py-2.5 text-sm transition md:py-2 short:justify-center short:px-0 ${
          active
            ? "bg-foreground/10 font-medium"
            : "text-muted hover:bg-foreground/5 hover:text-foreground"
        }`}
      >
        <svg
          viewBox="0 0 24 24"
          className="size-4.5"
          fill="none"
          stroke="currentColor"
          strokeWidth={1.8}
          strokeLinecap="round"
          strokeLinejoin="round"
          aria-hidden
        >
          {tab.icon}
        </svg>
        <span className="short:sr-only">{tab.label}</span>
      </Link>
    );
  });
  const brand = (
    <div>
      <div className="text-lg font-semibold tracking-tight">Alecita</div>
      <div className="text-xs text-muted">PhD Tracker</div>
    </div>
  );
  const current = TABS.find((t) => pathname === t.href || pathname.startsWith(`${t.href}/`));

  return (
    <>
      {/* Wide screens; on a phone held sideways, a slim rail of icons so the map gets the room. */}
      <nav className="hidden w-56 shrink-0 flex-col gap-1 border-r border-line bg-nav p-4 md:flex short:flex short:w-14 short:p-2">
        <div className="mb-6 px-2 pt-1 short:hidden">{brand}</div>
        {links}
      </nav>

      {/* Phones: top bar */}
      <header className="flex h-12 shrink-0 items-center gap-2 border-b border-line bg-nav px-2 md:hidden short:hidden">
        <button
          type="button"
          onClick={() => setOpen(true)}
          aria-label="Open menu"
          aria-expanded={open}
          className="rounded-lg p-2 text-foreground transition hover:bg-foreground/5"
        >
          <svg
            viewBox="0 0 24 24"
            className="size-5"
            fill="none"
            stroke="currentColor"
            strokeWidth={1.8}
            strokeLinecap="round"
            aria-hidden
          >
            <path d="M4 7h16M4 12h16M4 17h16" />
          </svg>
        </button>
        <span className="font-semibold tracking-tight">Alecita</span>
        {current && <span className="text-sm text-muted">· {current.label}</span>}
      </header>

      {/* Phones: slide-out menu */}
      <div
        className="nav-layer fixed inset-0 z-50 md:hidden short:hidden"
        data-open={open || undefined}
        aria-hidden={!open}
        inert={!open}
      >
        <div
          className="nav-backdrop absolute inset-0 bg-black/40"
          onClick={() => setOpen(false)}
        />
        <nav className="nav-drawer absolute inset-y-0 left-0 flex w-64 max-w-[80vw] flex-col gap-1 border-r border-line bg-nav p-4 shadow-xl">
          <div className="mb-6 flex items-start justify-between px-2 pt-1">
            {brand}
            <button
              type="button"
              onClick={() => setOpen(false)}
              aria-label="Close menu"
              className="-mr-2 -mt-1 rounded-lg p-2 text-muted transition hover:bg-foreground/5 hover:text-foreground"
            >
              ✕
            </button>
          </div>
          {links}
        </nav>
      </div>
    </>
  );
}
