import { useEffect, useState } from 'react';

interface TimerRingProps {
  endsAt: number | null;
  totalSeconds: number;
  serverOffsetMs: number;
  size?: number;
}

export function TimerRing({ endsAt, totalSeconds, serverOffsetMs, size = 50 }: TimerRingProps) {
  const [now, setNow] = useState(() => Date.now() + serverOffsetMs);

  useEffect(() => {
    if (!endsAt) return;
    setNow(Date.now() + serverOffsetMs);
    const id = window.setInterval(() => {
      setNow(Date.now() + serverOffsetMs);
    }, 200);
    return () => window.clearInterval(id);
  }, [endsAt, serverOffsetMs]);

  const remainingMs = endsAt ? Math.max(0, endsAt - now) : 0;
  const remainingSec = Math.ceil(remainingMs / 1000);
  const totalMs = Math.max(1000, totalSeconds * 1000);
  const ratio = endsAt ? Math.min(1, Math.max(0, remainingMs / totalMs)) : 0;

  const stroke = 5;
  const radius = (size - stroke) / 2;
  const circumference = 2 * Math.PI * radius;
  const dashOffset = circumference * (1 - ratio);

  const urgent = remainingSec <= 10 && endsAt !== null;
  const warn = remainingSec <= 20 && !urgent;
  const color = urgent ? '#ff4d79' : warn ? '#ffb800' : '#00c48c';

  return (
    <div
      className={`timer-ring ${urgent ? 'timer-ring--urgent' : ''}`}
      style={{ width: size, height: size }}
      aria-label={`${remainingSec} seconds remaining`}
      role="timer"
    >
      <svg width={size} height={size} viewBox={`0 0 ${size} ${size}`}>
        <circle
          className="timer-ring__track"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
        />
        <circle
          className="timer-ring__progress"
          cx={size / 2}
          cy={size / 2}
          r={radius}
          strokeWidth={stroke}
          stroke={color}
          strokeDasharray={circumference}
          strokeDashoffset={dashOffset}
        />
      </svg>
      <span className="timer-ring__label" style={{ color: urgent ? '#ff4d79' : undefined }}>
        {endsAt ? remainingSec : '—'}
      </span>
    </div>
  );
}
