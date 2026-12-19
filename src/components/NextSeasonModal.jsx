import React from 'react';
import { ShieldCheck, Sparkles, X, Trophy, Repeat2 } from 'lucide-react';
import { TeamBadge } from './TeamBadge.jsx';

export function NextSeasonModal({ open, seasonNo, lastChampion, busy, onClose, onSelectType }) {
  if (!open) return null;
  const nextNo = (Number(seasonNo) || 1) + 1;

  return (
    <div className="fixed inset-0 z-[70] bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
      <div className="bg-zinc-900 border border-zinc-700 rounded-3xl max-w-2xl w-full p-6 space-y-5 shadow-2xl animate-slide-up">
        <div className="flex items-start justify-between gap-3">
          <div>
            <div className="inline-flex items-center gap-1.5 text-[11px] font-black uppercase tracking-wider text-purple-300">
              <Sparkles className="w-3.5 h-3.5" /> Multi-Season IPL Progression
            </div>
            <h2 className="text-xl sm:text-2xl font-black text-white mt-0.5">
              Start Season {nextNo} Auction
            </h2>
            {lastChampion && (
              <div className="flex items-center gap-2 text-xs text-amber-300 mt-1 font-semibold">
                <Trophy className="w-3.5 h-3.5" />
                <span>Season {seasonNo} Champion:</span>
                <TeamBadge code={lastChampion} size="xs" />
                <span>{lastChampion}</span>
              </div>
            )}
          </div>
          <button
            type="button"
            onClick={onClose}
            className="p-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-400 hover:text-white cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-xs text-zinc-400">
          Choose the auction format for <strong className="text-white">Season {nextNo}</strong>. Player ratings earned from Season {seasonNo} carry forward, and trades remain open anytime!
        </p>

        <div className="grid sm:grid-cols-2 gap-4">
          {/* Mega Auction */}
          <button
            type="button"
            disabled={busy}
            onClick={() => onSelectType('MEGA')}
            className="text-left p-5 rounded-2xl bg-gradient-to-br from-purple-500/15 to-zinc-950 hover:from-purple-500/25 border border-purple-500/40 hover:border-purple-400 transition space-y-3 cursor-pointer disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-xl bg-purple-500/20 text-purple-300 flex items-center justify-center">
                <ShieldCheck className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-purple-500 text-white">
                REAL IPL
              </span>
            </div>
            <div>
              <div className="text-base font-black text-white">Mega Auction</div>
              <ul className="text-[11px] text-zinc-300 mt-2 space-y-1">
                <li>• Max <strong className="text-white">6 Retentions</strong> per team</li>
                <li>• Slab costs: ₹18 / 14 / 11 / 18 / 14 / 11 Cr</li>
                <li>• Unused slots = <strong className="text-purple-300">RTM Cards (6 − retained)</strong></li>
                <li>• Live RTM match + 1 final raise rule!</li>
                <li>• Full fresh purse reset</li>
              </ul>
            </div>
            <div className="text-xs font-black text-purple-300 pt-1">
              {busy ? 'Preparing...' : 'Choose Mega Auction →'}
            </div>
          </button>

          {/* Mini Auction */}
          <button
            type="button"
            disabled={busy}
            onClick={() => onSelectType('MINI')}
            className="text-left p-5 rounded-2xl bg-gradient-to-br from-sky-500/15 to-zinc-950 hover:from-sky-500/25 border border-sky-500/40 hover:border-sky-400 transition space-y-3 cursor-pointer disabled:opacity-50"
          >
            <div className="flex items-center justify-between">
              <div className="w-10 h-10 rounded-xl bg-sky-500/20 text-sky-300 flex items-center justify-center">
                <Repeat2 className="w-5 h-5" />
              </div>
              <span className="text-[10px] font-black px-2.5 py-0.5 rounded-full bg-sky-500 text-zinc-950">
                FAST
              </span>
            </div>
            <div>
              <div className="text-base font-black text-white">Mini Auction</div>
              <ul className="text-[11px] text-zinc-300 mt-2 space-y-1">
                <li>• Keep your entire Season {seasonNo} squad</li>
                <li>• Toggle unwanted players to <strong className="text-white">Release</strong></li>
                <li>• Released prices refund to your purse</li>
                <li>• Bonus <strong className="text-sky-300">+₹5 Cr</strong> extra purse bump</li>
                <li>• Bid on released &amp; unsold stars</li>
              </ul>
            </div>
            <div className="text-xs font-black text-sky-300 pt-1">
              {busy ? 'Preparing...' : 'Choose Mini Auction →'}
            </div>
          </button>
        </div>
      </div>
    </div>
  );
}
