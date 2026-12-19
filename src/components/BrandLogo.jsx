import React from 'react';
import { Gavel } from 'lucide-react';

export function BrandLogo({ size = 'md', subtitle = 'Auction & Match Director', showIcon = true }) {
  const textSize =
    size === 'lg'
      ? 'text-2xl'
      : size === 'sm'
      ? 'text-sm'
      : 'text-base';
  const nSize =
    size === 'lg'
      ? 'text-3xl'
      : size === 'sm'
      ? 'text-base'
      : 'text-lg';
  const iconBox =
    size === 'lg'
      ? 'w-11 h-11 rounded-2xl'
      : size === 'sm'
      ? 'w-7 h-7 rounded-lg'
      : 'w-9 h-9 rounded-xl';
  const iconSize = size === 'lg' ? 'w-5 h-5' : size === 'sm' ? 'w-3.5 h-3.5' : 'w-4 h-4';

  return (
    <div className="inline-flex items-center gap-2.5 select-none group">
      {showIcon && (
        <div
          className={`${iconBox} bg-emerald-500/15 border border-emerald-500/30 flex items-center justify-center text-emerald-400 shrink-0 transition-transform duration-300 group-hover:scale-105 group-hover:rotate-[-4deg]`}
        >
          <Gavel className={iconSize} />
        </div>
      )}
      <div className="min-w-0">
        <div className={`font-black tracking-tight text-white leading-none flex items-baseline ${textSize}`}>
          <span>cric</span>
          <span className={`cricnauc-special-n mx-[0.5px] ${nSize}`}>
            N
          </span>
          <span>auc</span>
        </div>
        {subtitle && (
          <div className="text-[10px] text-zinc-500 font-medium mt-0.5 truncate">
            {subtitle}
          </div>
        )}
      </div>
    </div>
  );
}
