import type { ButtonHTMLAttributes, ReactNode } from "react";

export function Chip({
  active,
  children,
  ...rest
}: { active?: boolean; children: ReactNode } & ButtonHTMLAttributes<HTMLButtonElement>) {
  return (
    <button
      type="button"
      aria-pressed={active}
      {...rest}
      className={`min-h-11 shrink-0 rounded-full border px-4 text-[13px] font-medium transition-colors disabled:opacity-50 ${
        active ? "border-strong bg-strong text-bg" : "border-line bg-surface text-fg"
      }`}
    >
      {children}
    </button>
  );
}

/** A 26 px rounded square inside a 44 px target. Ticked, it fills with the done colour (lit in the dark theme) and draws its check once. */
export function CheckIcon({ on }: { on: boolean }) {
  return (
    <span aria-hidden="true" className="grid size-11 shrink-0 place-items-center">
      <span
        className={`grid size-[26px] place-items-center rounded-[9px] border-[1.75px] transition-colors ${
          on ? "glow-check border-done bg-done text-on-done" : "border-muted"
        }`}
      >
        {on && (
          <svg
            aria-hidden="true"
            width="16"
            height="16"
            viewBox="0 0 16 16"
            fill="none"
            stroke="currentColor"
            strokeWidth="2.4"
            strokeLinecap="round"
            strokeLinejoin="round"
          >
            <path className="check-path" d="M3.5 8.5l3 3 6-7" />
          </svg>
        )}
      </span>
    </span>
  );
}
