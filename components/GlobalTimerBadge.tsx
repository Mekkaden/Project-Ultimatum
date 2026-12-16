"use client";

import React, { useState, useEffect } from 'react';
import { Timer } from 'lucide-react';
import { globalTimerStore, TimerState } from '@/lib/timerStore';
import { montserrat } from '@/app/fonts';

export default function GlobalTimerBadge({ 
  onClick, 
  idleIconSize = 24,
  onlyShowWhenActive = false
}: { 
  onClick?: () => void,
  idleIconSize?: number,
  onlyShowWhenActive?: boolean
}) {
  const [mounted, setMounted] = useState(false);
  const [timerState, setTimerState] = useState<TimerState>(globalTimerStore.state);

  useEffect(() => {
    setMounted(true);
    return globalTimerStore.subscribe(setTimerState);
  }, []);

  if (!mounted) {
    if (onlyShowWhenActive) return null;
    if (onClick) {
      return (
        <button onClick={onClick} className="text-neutral-500 hover:text-white transition-colors flex items-center">
          <Timer size={idleIconSize} />
        </button>
      );
    }
    return <Timer size={idleIconSize} className="text-neutral-500" />;
  }

  const { timeLeft, initialTime, status } = timerState;

  if (status === 'idle') {
    if (onlyShowWhenActive) return null;
    
    if (onClick) {
      return (
        <button onClick={onClick} className="text-neutral-500 hover:text-white transition-colors flex items-center">
          <Timer size={idleIconSize} />
        </button>
      );
    }
    return <Timer size={idleIconSize} className="text-neutral-500" />;
  }

  const mins = Math.floor(timeLeft / 60).toString().padStart(2, '0');
  const secs = (timeLeft % 60).toString().padStart(2, '0');
  const isRunning = status === 'running';

  const FlipTile = ({ value }: { value: string }) => (
    <span
      className={`relative inline-flex items-center justify-center min-w-[24px] h-[24px] px-1 rounded-[6px] text-[12px] font-bold tracking-[-0.03em] tabular-nums select-none overflow-hidden ${montserrat.className} ${
        isRunning ? 'text-[#09090b]' : 'text-white/60'
      }`}
      style={{
        background: isRunning
          ? 'linear-gradient(180deg, #f1f5f9 0%, #e2e8f0 49%, #bae6fd 100%)'
          : 'linear-gradient(180deg, #222327 0%, #16171a 100%)',
        boxShadow: isRunning
          ? 'inset 0 1px 0 rgba(255,255,255,0.85), 0 2px 8px rgba(125,211,252,0.22)'
          : 'inset 0 1px 0 rgba(255,255,255,0.08)',
      }}
    >
      <span className="relative z-10 leading-none">{value}</span>
      {/* Subtle flip-clock split line */}
      <span
        aria-hidden="true"
        className={`pointer-events-none absolute inset-x-0 top-1/2 h-[1px] -translate-y-1/2 ${
          isRunning ? 'bg-black/15' : 'bg-black/50'
        }`}
      />
    </span>
  );

  const badge = (
    <div className="inline-flex items-center gap-1">
      <FlipTile value={mins} />
      <span
        className={`text-[11px] font-bold leading-none ${
          isRunning ? 'text-sky-200/90 animate-pulse' : 'text-white/30'
        }`}
      >
        :
      </span>
      <FlipTile value={secs} />
    </div>
  );

  if (onClick) {
    return (
      <button onClick={onClick} className="transition-opacity hover:opacity-80 flex items-center">
        {badge}
      </button>
    );
  }

  return badge;
}
