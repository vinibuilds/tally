import type { ReactNode } from "react";

function Icon({ children, size = 24 }: { children: ReactNode; size?: number }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="1.75"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      {children}
    </svg>
  );
}

/** A calendar that shows the date number it is given, so the tab says which day it opens on. */
export function CalendarIcon({ date }: { date: number }) {
  return (
    <Icon>
      <rect x="3.5" y="5" width="17" height="15.5" rx="2" />
      <path d="M3.5 9.5h17M8 3v3.5M16 3v3.5" />
      <text
        x="12"
        y="17.6"
        textAnchor="middle"
        fontSize="8"
        fontWeight="700"
        fontFamily="var(--font-mono)"
        fill="currentColor"
        stroke="none"
      >
        {date}
      </text>
    </Icon>
  );
}

export function TagIcon() {
  return (
    <Icon>
      <path d="M3.5 4.5h8.2l8.8 8.8-7.2 7.2-8.8-8.8z" />
      <circle cx="8" cy="9" r="1.2" />
    </Icon>
  );
}

export function GridIcon() {
  return (
    <Icon>
      {[4, 10, 16].flatMap((x) =>
        [4, 10, 16].map((y) => <rect key={`${x}-${y}`} x={x} y={y} width="4" height="4" rx="1" />),
      )}
    </Icon>
  );
}

export function PlusIcon() {
  return (
    <Icon>
      <path d="M12 5v14M5 12h14" />
    </Icon>
  );
}

export function SlidersIcon() {
  return (
    <Icon size={20}>
      <path d="M4 8h9M17 8h3M4 16h3M11 16h9" />
      <circle cx="15" cy="8" r="2" />
      <circle cx="9" cy="16" r="2" />
    </Icon>
  );
}

export function CloseIcon() {
  return (
    <Icon size={20}>
      <path d="M6 6l12 12M18 6L6 18" />
    </Icon>
  );
}
