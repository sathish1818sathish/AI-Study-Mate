import { useEffect, useState, type ReactNode } from 'react';

interface HudPanelProps {
  children: ReactNode;
  className?: string;
  glow?: boolean;
  corners?: boolean;
  hover?: boolean;
}

export function HudPanel({
  children,
  className = '',
  glow = false,
  corners = false,
  hover = false,
}: HudPanelProps) {
  return (
    <div
      className={`relative rounded-xl ${glow ? 'hud-panel-glow' : 'hud-panel'} ${
        hover ? 'hud-panel-hover' : ''
      } ${className}`}
    >
      {corners && (
        <>
          <span className="pointer-events-none absolute top-0 left-0 h-2.5 w-2.5 rounded-tl-xl border-t border-l border-[#00E5FF]/65" />
          <span className="pointer-events-none absolute top-0 right-0 h-2.5 w-2.5 rounded-tr-xl border-t border-r border-[#00E5FF]/65" />
          <span className="pointer-events-none absolute bottom-0 left-0 h-2.5 w-2.5 rounded-bl-xl border-b border-l border-[#00E5FF]/65" />
          <span className="pointer-events-none absolute right-0 bottom-0 h-2.5 w-2.5 rounded-br-xl border-r border-b border-[#00E5FF]/65" />
        </>
      )}
      {children}
    </div>
  );
}

interface CircularGaugeProps {
  value: number;
  max?: number;
  size?: number;
  strokeWidth?: number;
  color?: string;
  label?: string;
  sublabel?: string;
}

export function CircularGauge({
  value,
  max = 100,
  size = 96,
  strokeWidth = 7,
  color = '#00E5FF',
  label,
  sublabel,
}: CircularGaugeProps) {
  const pct = Math.max(0, Math.min(100, max > 0 ? (value / max) * 100 : 0));
  const r = (size - strokeWidth * 2) / 2;
  const circ = 2 * Math.PI * r;
  const offset = circ - (pct / 100) * circ;

  return (
    <div className="relative inline-flex shrink-0 items-center justify-center" style={{ width: size, height: size }}>
      <svg width={size} height={size} className="-rotate-90">
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke="rgba(0, 229, 255, 0.14)"
          strokeWidth={strokeWidth}
        />
        <circle
          cx={size / 2}
          cy={size / 2}
          r={r}
          fill="none"
          stroke={color}
          strokeWidth={strokeWidth}
          strokeLinecap="round"
          strokeDasharray={circ}
          strokeDashoffset={offset}
          style={{
            transition: 'stroke-dashoffset 700ms cubic-bezier(0.22, 1, 0.36, 1)',
            filter: `drop-shadow(0 0 6px ${color}80)`,
          }}
        />
      </svg>
      <div className="pointer-events-none absolute inset-0 flex flex-col items-center justify-center text-center">
        <span className="font-mono text-base font-bold tabular-nums text-[#EAFBFF]">
          {label ?? `${Math.round(pct)}%`}
        </span>
        {sublabel && (
          <span className="mt-0.5 font-mono text-[9px] tracking-[0.12em] text-[#8BA8B8] uppercase">
            {sublabel}
          </span>
        )}
      </div>
    </div>
  );
}

interface AnimatedCounterProps {
  value: number;
  suffix?: string;
  duration?: number;
  className?: string;
}

export function AnimatedCounter({
  value,
  suffix = '',
  duration = 550,
  className = '',
}: AnimatedCounterProps) {
  const [display, setDisplay] = useState(value);

  useEffect(() => {
    const startVal = 0;
    const startTime = performance.now();
    let raf = 0;

    const tick = (now: number) => {
      const elapsed = now - startTime;
      const progress = Math.min(1, elapsed / duration);
      const eased = 1 - Math.pow(1 - progress, 3);
      setDisplay(Math.round(startVal + (value - startVal) * eased));
      if (progress < 1) {
        raf = requestAnimationFrame(tick);
      }
    };
    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [value, duration]);

  return (
    <span className={`font-mono tabular-nums ${className}`}>
      {display}
      {suffix}
    </span>
  );
}

export function HudSectionHeader({
  eyebrow,
  title,
  subtitle,
  action,
}: {
  eyebrow?: string;
  title: string;
  subtitle?: string;
  action?: ReactNode;
}) {
  return (
    <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-end">
      <div>
        {eyebrow && (
          <p className="font-mono text-[11px] font-medium tracking-[0.2em] text-[#00E5FF] uppercase">
            {eyebrow}
          </p>
        )}
        <h2 className="mt-1 font-display text-2xl font-bold tracking-wide text-[#EAFBFF] sm:text-3xl">
          {title}
        </h2>
        {subtitle && <p className="mt-1 max-w-2xl text-sm text-[#8BA8B8]">{subtitle}</p>}
      </div>
      {action && <div className="shrink-0">{action}</div>}
    </div>
  );
}

export function TypingIndicator({ label = 'Synthesizing response' }: { label?: string }) {
  return (
    <div className="inline-flex items-center gap-3">
      <div className="flex items-center gap-1.5">
        <span className="animate-typing-dot h-2 w-2 rounded-full bg-[#00E5FF]" />
        <span
          className="animate-typing-dot h-2 w-2 rounded-full bg-[#00E5FF]"
          style={{ animationDelay: '0.18s' }}
        />
        <span
          className="animate-typing-dot h-2 w-2 rounded-full bg-[#00E5FF]"
          style={{ animationDelay: '0.36s' }}
        />
      </div>
      <span className="font-mono text-xs tracking-wider text-[#9CEFFF] uppercase">{label}</span>
    </div>
  );
}
