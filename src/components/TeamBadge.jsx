import React from 'react';
import { TEAM_MAP } from '../lib/constants.js';

export function TeamBadge({ code, size = 'md', className = '' }) {
  const team = TEAM_MAP[code] || { code: code || '?', primary: '#27272a', secondary: '#52525b', text: '#fff' };
  const dims = {
    xs: 'w-6 h-6 text-[9px] rounded-md',
    sm: 'w-8 h-8 text-[10px] rounded-lg',
    md: 'w-10 h-10 text-xs rounded-xl',
    lg: 'w-12 h-12 text-sm rounded-xl',
    xl: 'w-16 h-16 text-lg rounded-2xl',
  }[size] || 'w-10 h-10 text-xs rounded-xl';

  return (
    <div
      className={`inline-flex shrink-0 items-center justify-center font-black tracking-tight shadow-inner ring-1 ring-white/15 select-none ${dims} ${className}`}
      style={{
        background: `linear-gradient(135deg, ${team.primary} 0%, ${team.secondary} 140%)`,
        color: team.text,
      }}
      title={team.name}
    >
      {team.code}
    </div>
  );
}
