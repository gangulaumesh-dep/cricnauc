import React from 'react';
import { Trophy, Repeat2, LayoutGrid, Sparkles } from 'lucide-react';

/**
 * Persistent sleek glass bottom navigation dock with a prominent centered
 * Tournament CTA button, Always-Open Trades indicator, Summary, and Next Season trigger.
 */
export function BottomDock({
  activeTab = 'summary', // 'summary' | 'trades' | 'tournament'
  pendingTradesCount = 0,
  isHost = false,
  seasonNo = 1,
  onSelectSummary,
  onSelectTrades,
  onSelectTournament,
  onOpenNextSeason,
}) {
  return (
    <div className="fixed bottom-0 inset-x-0 z-40 pointer-events-none px-3 pb-3">
      <nav
        aria-label="Primary navigation"
        className="pointer-events-auto max-w-xl mx-auto rounded-2xl bg-zinc-950/92 backdrop-blur-xl border border-zinc-800/90 shadow-[0_-8px_32px_rgba(0,0,0,0.6)] px-2 py-1.5 flex items-center justify-between gap-1.5"
      >
        {/* Summary */}
        <button
          type="button"
          onClick={onSelectSummary}
          className={`flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-xl transition cursor-pointer ${
            activeTab === 'summary'
              ? 'bg-zinc-800/90 text-white'
              : 'text-zinc-400 hover:text-zinc-200 hover:bg-zinc-900'
          }`}
        >
          <LayoutGrid className="w-4 h-4 shrink-0" />
          <span className="text-[10px] font-bold tracking-wide truncate">Summary</span>
        </button>

        {/* Always-Open Trades */}
        <button
          type="button"
          onClick={onSelectTrades}
          className={`relative flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-xl transition cursor-pointer ${
            activeTab === 'trades'
              ? 'bg-amber-500/20 text-amber-300 border border-amber-500/40'
              : 'text-zinc-400 hover:text-amber-300 hover:bg-zinc-900'
          }`}
        >
          <div className="relative">
            <Repeat2 className="w-4 h-4 shrink-0" />
            <span
              className="absolute -top-0.5 -right-1.5 w-2 h-2 rounded-full bg-emerald-400 ring-2 ring-zinc-950"
              title="Trades Always Open"
            />
          </div>
          <span className="text-[10px] font-bold tracking-wide truncate flex items-center gap-1">
            Trades
            {pendingTradesCount > 0 && (
              <span className="px-1 rounded-full bg-amber-500 text-zinc-950 text-[9px] font-black leading-tight tabular-nums">
                {pendingTradesCount}
              </span>
            )}
          </span>
        </button>

        {/* Prominent Centered TOURNAMENT Button */}
        <button
          type="button"
          onClick={onSelectTournament}
          className={`relative -mt-4 flex flex-col items-center justify-center gap-0.5 px-5 py-2.5 rounded-2xl font-black transition cursor-pointer shadow-xl border ${
            activeTab === 'tournament'
              ? 'bg-emerald-400 text-zinc-950 border-emerald-200 shadow-emerald-500/40 scale-[1.03]'
              : 'bg-gradient-to-b from-emerald-400 to-emerald-600 text-zinc-950 border-emerald-300/80 hover:from-emerald-300 hover:to-emerald-500 shadow-emerald-500/30'
          }`}
        >
          <Trophy className="w-5 h-5 shrink-0" />
          <span className="text-[11px] font-black tracking-wide uppercase whitespace-nowrap">
            Tournament
          </span>
        </button>

        {/* Next Season (Host only) */}
        {isHost ? (
          <button
            type="button"
            onClick={onOpenNextSeason}
            className="flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-xl text-purple-300 hover:text-purple-200 hover:bg-purple-500/15 transition cursor-pointer"
            title={`Start Season ${seasonNo + 1} (Mega / Mini Auction)`}
          >
            <Sparkles className="w-4 h-4 shrink-0" />
            <span className="text-[10px] font-bold tracking-wide truncate">
              S{seasonNo + 1} Auction
            </span>
          </button>
        ) : (
          <div className="flex-1 min-w-0 flex flex-col items-center justify-center gap-0.5 py-2 px-2 rounded-xl text-zinc-500">
            <span className="text-[10px] font-black uppercase text-emerald-400/80">Season {seasonNo}</span>
            <span className="text-[9px] text-zinc-600 truncate">Live Sync</span>
          </div>
        )}
      </nav>
    </div>
  );
}
