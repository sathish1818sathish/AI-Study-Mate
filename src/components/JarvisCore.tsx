import { useId } from 'react';

export type JarvisCoreState = 'idle' | 'processing' | 'responding' | 'completed' | 'error';

interface JarvisCoreProps {
  state?: JarvisCoreState;
  size?: 'xs' | 'sm' | 'md' | 'lg' | 'xl';
  showTelemetry?: boolean;
  label?: string;
  className?: string;
}

const SIZE_MAP: Record<NonNullable<JarvisCoreProps['size']>, string> = {
  xs: 'h-9 w-9',
  sm: 'h-16 w-16',
  md: 'h-32 w-32',
  lg: 'h-44 w-44 sm:h-52 sm:w-52',
  xl: 'h-56 w-56 sm:h-64 sm:w-64',
};

const STATE_META: Record<
  JarvisCoreState,
  { color: string; secondary: string; status: string; engine: string; proc: string }
> = {
  idle: {
    color: '#00E5FF',
    secondary: '#168BFF',
    status: 'ONLINE',
    engine: 'READY',
    proc: 'STANDBY',
  },
  processing: {
    color: '#00E5FF',
    secondary: '#9CEFFF',
    status: 'ACTIVE',
    engine: 'ANALYZING',
    proc: 'EXECUTING',
  },
  responding: {
    color: '#9CEFFF',
    secondary: '#00E5FF',
    status: 'ONLINE',
    engine: 'STREAMING',
    proc: 'SYNTHESIZING',
  },
  completed: {
    color: '#00F5B0',
    secondary: '#00E5FF',
    status: 'OPTIMAL',
    engine: 'READY',
    proc: 'COMPLETE',
  },
  error: {
    color: '#FF5263',
    secondary: '#FFC857',
    status: 'ALERT',
    engine: 'DEGRADED',
    proc: 'CHECK LOGS',
  },
};

export function JarvisCore({
  state = 'idle',
  size = 'md',
  showTelemetry = false,
  label,
  className = '',
}: JarvisCoreProps) {
  const uid = useId().replace(/:/g, '');
  const meta = STATE_META[state];
  const isBusy = state === 'processing' || state === 'responding';
  const ticks = Array.from({ length: 36 }, (_, i) => i * 10);

  return (
    <div className={`inline-flex flex-col items-center justify-center ${className}`}>
      <div className={`relative flex items-center justify-center ${SIZE_MAP[size]}`}>
        {/* Outer soft radial glow */}
        <div
          className={`pointer-events-none absolute inset-0 rounded-full opacity-35 blur-2xl ${
            isBusy ? 'animate-jarvis-pulse' : ''
          }`}
          style={{
            background: `radial-gradient(circle, ${meta.color} 0%, transparent 70%)`,
          }}
        />

        <svg
          viewBox="0 0 240 240"
          className="relative h-full w-full overflow-visible"
          role="img"
          aria-label={`JARVIS AI Core ${meta.status}`}
        >
          <defs>
            <radialGradient id={`core-glow-${uid}`} cx="50%" cy="50%" r="50%">
              <stop offset="0%" stopColor="#EAFBFF" stopOpacity="1" />
              <stop offset="28%" stopColor={meta.color} stopOpacity="0.92" />
              <stop offset="68%" stopColor={meta.secondary} stopOpacity="0.3" />
              <stop offset="100%" stopColor="#02070D" stopOpacity="0" />
            </radialGradient>
            <filter id={`glow-${uid}`} x="-30%" y="-30%" width="160%" height="160%">
              <feGaussianBlur stdDeviation="2.5" result="blur" />
              <feMerge>
                <feMergeNode in="blur" />
                <feMergeNode in="SourceGraphic" />
              </feMerge>
            </filter>
          </defs>

          {/* Expanding energy ripple */}
          <circle
            cx="120"
            cy="120"
            r="96"
            fill="none"
            stroke={meta.color}
            strokeWidth="0.9"
            className="animate-jarvis-ripple"
            opacity="0.4"
          />

          {/* Outermost fine degree tick ring */}
          <g className={isBusy ? 'animate-jarvis-cw-fast' : 'animate-jarvis-cw'}>
            <circle
              cx="120"
              cy="120"
              r="110"
              fill="none"
              stroke={meta.color}
              strokeOpacity="0.24"
              strokeWidth="1"
              strokeDasharray="6 6 20 6"
            />
            {ticks.map((deg) => {
              const major = deg % 30 === 0;
              return (
                <line
                  key={deg}
                  x1="120"
                  y1={major ? '12' : '15'}
                  x2="120"
                  y2={major ? '22' : '19'}
                  stroke={meta.color}
                  strokeOpacity={major ? '0.85' : '0.4'}
                  strokeWidth={major ? '1.6' : '1'}
                  transform={`rotate(${deg} 120 120)`}
                />
              );
            })}
          </g>

          {/* Counter-rotating segmented arc ring */}
          <g
            className={isBusy ? 'animate-jarvis-ccw-fast' : 'animate-jarvis-ccw'}
            filter={`url(#glow-${uid})`}
          >
            <circle
              cx="120"
              cy="120"
              r="88"
              fill="none"
              stroke={meta.color}
              strokeWidth="2.4"
              strokeDasharray="48 18 12 18 72 22"
              strokeLinecap="round"
            />
            <circle
              cx="120"
              cy="120"
              r="80"
              fill="none"
              stroke={meta.secondary}
              strokeOpacity="0.5"
              strokeWidth="1"
              strokeDasharray="4 8"
            />
          </g>

          {/* Rotating orbital node ring */}
          <g className={isBusy ? 'animate-jarvis-cw-fast' : 'animate-jarvis-cw'}>
            <circle
              cx="120"
              cy="120"
              r="68"
              fill="none"
              stroke={meta.color}
              strokeOpacity="0.35"
              strokeWidth="1.2"
              strokeDasharray="24 14 6 14"
            />
            <circle cx="120" cy="52" r="3" fill="#EAFBFF" filter={`url(#glow-${uid})`} />
            <circle cx="179" cy="154" r="2.6" fill={meta.color} filter={`url(#glow-${uid})`} />
            <circle cx="61" cy="154" r="2.6" fill={meta.secondary} filter={`url(#glow-${uid})`} />
          </g>

          {/* Scanning radar beam */}
          <g className={isBusy ? 'animate-jarvis-ccw-fast' : 'animate-jarvis-cw'}>
            <path
              d="M 120 120 L 120 46 A 74 74 0 0 1 174 70 Z"
              fill={meta.color}
              fillOpacity={isBusy ? '0.18' : '0.09'}
            />
          </g>

          {/* Inner technical aperture ring */}
          <circle
            cx="120"
            cy="120"
            r="46"
            fill="rgba(6, 19, 33, 0.85)"
            stroke={meta.color}
            strokeOpacity="0.72"
            strokeWidth="1.6"
          />
          <circle
            cx="120"
            cy="120"
            r="38"
            fill="none"
            stroke={meta.color}
            strokeOpacity="0.45"
            strokeWidth="1"
            strokeDasharray="8 4"
          />

          {/* Arc reactor glowing core */}
          <circle
            cx="120"
            cy="120"
            r="34"
            fill={`url(#core-glow-${uid})`}
            className="animate-jarvis-pulse"
          />
          <circle
            cx="120"
            cy="120"
            r="14"
            fill="#EAFBFF"
            fillOpacity="0.92"
            filter={`url(#glow-${uid})`}
          />
          <circle
            cx="120"
            cy="120"
            r="22"
            fill="none"
            stroke="#EAFBFF"
            strokeOpacity="0.6"
            strokeWidth="1.2"
          />
        </svg>

        {label && (size === 'lg' || size === 'xl') && (
          <span className="pointer-events-none absolute -bottom-1 rounded bg-[#02070D]/90 px-2 py-0.5 font-mono text-[10px] font-semibold tracking-[0.22em] text-[#9CEFFF] uppercase border border-[#00E5FF]/30">
            {label}
          </span>
        )}
      </div>

      {showTelemetry && (
        <div className="mt-4 text-center font-mono">
          <p className="font-display text-sm font-bold tracking-[0.24em] text-[#EAFBFF] uppercase">
            {label || 'JARVIS AI CORE'}
          </p>
          <div className="mt-1.5 flex flex-wrap items-center justify-center gap-x-3 gap-y-1 text-[10px] tracking-[0.14em] uppercase">
            <span className="text-[#8BA8B8]">
              SYSTEM STATUS:{' '}
              <span style={{ color: meta.color }} className="font-semibold">
                {meta.status}
              </span>
            </span>
            <span className="text-[#00E5FF]/30">|</span>
            <span className="text-[#8BA8B8]">
              KNOWLEDGE ENGINE:{' '}
              <span className="font-semibold text-[#9CEFFF]">{meta.engine}</span>
            </span>
            <span className="text-[#00E5FF]/30">|</span>
            <span className="text-[#8BA8B8]">
              AI PROCESSING:{' '}
              <span style={{ color: meta.color }} className="font-semibold">
                {meta.proc}
              </span>
            </span>
          </div>
        </div>
      )}
    </div>
  );
}
