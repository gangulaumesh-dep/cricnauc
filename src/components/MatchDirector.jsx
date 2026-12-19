import React, { useState, useEffect, useMemo, useRef } from 'react';
import confetti from 'canvas-confetti';
import {
  ArrowLeft,
  Play,
  Pause,
  FastForward,
  SkipForward,
  Trophy,
  Volume2,
  VolumeX,
  TrendingUp,
} from 'lucide-react';
import { api } from '../lib/api.js';
import { sound } from '../lib/sound.js';
import { simulateClientBall } from '../lib/simClient.js';
import { formatOvers, getRoleFromSet, TEAM_MAP } from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';

const INTENTS = [
  { id: 'AUTO', label: 'Auto' },
  { id: 'DEFEND', label: 'Def' },
  { id: 'STEADY', label: 'Std' },
  { id: 'ATTACK', label: 'Atk' },
  { id: 'ALL_OUT_ATTACK', label: 'Max' },
];

function createFreshInningsState(battingTeam, bowlingTeam, batXI, bowlXI, target = null) {
  const battingMap = {};
  for (const p of batXI) {
    battingMap[p.id] = {
      player_id: Number(p.id),
      name: p.name,
      runs: 0,
      balls: 0,
      fours: 0,
      sixes: 0,
      batted: false,
      out: false,
      dismissal: 'not out',
    };
  }
  if (batXI[0]) battingMap[batXI[0].id].batted = true;
  if (batXI[1]) battingMap[batXI[1].id].batted = true;

  const bowlPool = [...bowlXI].sort((a, b) => Number(b.bowl_rating) - Number(a.bowl_rating));
  const bowlingMap = {};
  for (const p of bowlPool) {
    bowlingMap[p.id] = {
      player_id: Number(p.id),
      name: p.name,
      balls: 0,
      runs: 0,
      wickets: 0,
      dots: 0,
    };
  }

  return {
    team_code: battingTeam,
    bowling_team: bowlingTeam,
    target,
    runs: 0,
    wickets: 0,
    extras: 0,
    legalBalls: 0,
    lineup: [...batXI],
    bowlLineup: [...bowlXI],
    strikerId: batXI[0]?.id,
    nonStrikerId: batXI[1]?.id,
    nextBatIdx: 2,
    bowlerId: bowlPool[0]?.id,
    lastBowlerId: null,
    needBowlerPick: false,
    currentOverBalls: [],
    battingMap,
    bowlingMap,
    fow: [],
    catches: {},
    commentary: [],
    impactUsed: false,
    completed: false,
  };
}

function toPersistedInnings(inn) {
  const batting = Object.values(inn.battingMap)
    .filter((b) => b.batted)
    .map((b) => ({
      player_id: b.player_id,
      name: b.name,
      runs: b.runs,
      balls: b.balls,
      fours: b.fours,
      sixes: b.sixes,
      out: b.out,
      dismissal: b.dismissal,
    }));
  const didNotBat = inn.lineup
    .filter((p) => !inn.battingMap[p.id]?.batted)
    .map((p) => p.name);
  const bowling = Object.values(inn.bowlingMap)
    .filter((bw) => bw.balls > 0)
    .map((bw) => ({
      player_id: bw.player_id,
      name: bw.name,
      balls: bw.balls,
      overs: formatOvers(bw.balls),
      runs: bw.runs,
      wickets: bw.wickets,
      dots: bw.dots,
      economy: bw.balls > 0 ? Number(((bw.runs / bw.balls) * 6).toFixed(2)) : 0,
    }));
  return {
    team_code: inn.team_code,
    runs: inn.runs,
    wickets: inn.wickets,
    balls: inn.legalBalls,
    overs: formatOvers(inn.legalBalls),
    extras: inn.extras,
    batting,
    did_not_bat: didNotBat,
    bowling,
    fow: inn.fow,
    catches: inn.catches,
    commentary: inn.commentary.slice(0, 60),
  };
}

export function MatchDirector({ room, tournament, match, onExit, onCompleted, onSyncMatch }) {
  const homeFran = room.franchises.find((f) => f.team_code === match.home_team);
  const awayFran = room.franchises.find((f) => f.team_code === match.away_team);

  const prepSquad = (fran) => {
    const squad = (fran?.squad || []).map((p) => ({ ...p, role: getRoleFromSet(p.auction_set) }));
    let xi = squad.filter((p) => p.is_in_playing_xi);
    if (xi.length < Math.min(11, squad.length)) {
      xi = squad.slice(0, 11);
    }
    return { xi };
  };

  const homePrep = useMemo(() => prepSquad(homeFran), [homeFran]);
  const awayPrep = useMemo(() => prepSquad(awayFran), [awayFran]);

  // Phase: 'TOSS' | 'LIVE' | 'BREAK' | 'SUMMARY'
  const [phase, setPhase] = useState('TOSS');
  const [flipping, setFlipping] = useState(false);
  const [tossWinner, setTossWinner] = useState(null);
  const [tossDecision, setTossDecision] = useState(null);
  const [innIdx, setInnIdx] = useState(0);
  const [inn1, setInn1] = useState(null);
  const [inn2, setInn2] = useState(null);
  const [intentMap, setIntentMap] = useState({});
  const [autoPlay, setAutoPlay] = useState(false);
  const [autoSpeed, setAutoSpeed] = useState(320); // ms per ball
  const [scorecardTab, setScorecardTab] = useState(0);
  const [showBowlerModal, setShowBowlerModal] = useState(false);
  const [soundOn, setSoundOn] = useState(true);
  const [saving, setSaving] = useState(false);
  const [summaryData, setSummaryData] = useState(null);
  const autoRef = useRef(null);

  const activeInn = innIdx === 0 ? inn1 : inn2;
  const setActiveInn = innIdx === 0 ? setInn1 : setInn2;

  const startMatchFromToss = (winner, decision) => {
    setTossWinner(winner);
    setTossDecision(decision);
    const batFirst = decision === 'BAT' ? winner : winner === match.home_team ? match.away_team : match.home_team;
    const bowlFirst = batFirst === match.home_team ? match.away_team : match.home_team;
    const first = createFreshInningsState(
      batFirst,
      bowlFirst,
      batFirst === match.home_team ? homePrep.xi : awayPrep.xi,
      bowlFirst === match.home_team ? homePrep.xi : awayPrep.xi,
      null
    );
    setInn1(first);
    setInnIdx(0);
    setScorecardTab(0);
    setPhase('LIVE');
  };

  const handleTossCall = () => {
    if (flipping || tossWinner) return;
    setFlipping(true);
    setTimeout(() => {
      const winner = Math.random() < 0.5 ? match.home_team : match.away_team;
      setTossWinner(winner);
      setFlipping(false);
    }, 950);
  };

  const stepOneBall = (currentInn) => {
    if (!currentInn || currentInn.completed) return currentInn;
    const maxWkts = Math.max(1, currentInn.lineup.length - 1);
    if (currentInn.legalBalls >= 120 || currentInn.wickets >= maxWkts) {
      return { ...currentInn, completed: true };
    }
    if (currentInn.target != null && currentInn.runs >= currentInn.target) {
      return { ...currentInn, completed: true };
    }

    const next = {
      ...currentInn,
      currentOverBalls: [...currentInn.currentOverBalls],
      battingMap: { ...currentInn.battingMap },
      bowlingMap: { ...currentInn.bowlingMap },
      fow: [...currentInn.fow],
      catches: { ...currentInn.catches },
      commentary: [...currentInn.commentary],
    };

    // Ensure valid bowler
    let bowler = next.bowlLineup.find((p) => p.id === next.bowlerId);
    const bStatCheck = bowler ? next.bowlingMap[bowler.id] : null;
    if (!bowler || (bStatCheck && bStatCheck.balls >= 24)) {
      const eligible = next.bowlLineup
        .filter((p) => (next.bowlingMap[p.id]?.balls || 0) < 24 && p.id !== next.lastBowlerId)
        .sort((a, b) => Number(b.bowl_rating) - Number(a.bowl_rating));
      bowler = eligible[0] || next.bowlLineup[0];
      next.bowlerId = bowler.id;
    }

    const striker = next.lineup.find((p) => p.id === next.strikerId);
    if (!striker) return { ...next, completed: true };
    const batRow = { ...next.battingMap[striker.id], batted: true };
    const bowlRow = { ...(next.bowlingMap[bowler.id] || { player_id: bowler.id, name: bowler.name, balls: 0, runs: 0, wickets: 0, dots: 0 }) };

    const overIndex = Math.floor(next.legalBalls / 6);
    const ballsLeft = 120 - next.legalBalls;
    const rrr = next.target != null && ballsLeft > 0 ? ((next.target - next.runs) / ballsLeft) * 6 : 8.5;

    const ball = simulateClientBall({
      batter: striker,
      bowler,
      overIndex,
      pitchType: match.pitch_type,
      intent: intentMap[striker.id] || 'AUTO',
      chasing: next.target != null,
      rrr,
    });

    const label = `${overIndex}.${(next.legalBalls % 6) + (ball.isLegal ? 1 : 0)}`;

    if (!ball.isLegal) {
      next.runs += ball.runs;
      next.extras += ball.extras;
      bowlRow.runs += ball.runs;
      next.bowlingMap[bowler.id] = bowlRow;
      next.currentOverBalls.push(ball.type);
      next.commentary.unshift({ ball: label, text: `${ball.type === 'WD' ? 'Wide' : 'No ball'} by ${bowler.name}`, type: 'EXTRA' });
      if (next.target != null && next.runs >= next.target) next.completed = true;
      return next;
    }

    next.legalBalls++;
    batRow.balls++;
    bowlRow.balls++;

    if (ball.isWicket) {
      next.wickets++;
      batRow.out = true;
      const fielders = next.bowlLineup.filter((p) => p.role !== 'WK');
      const f = fielders[Math.floor(Math.random() * fielders.length)] || bowler;
      const wk = next.bowlLineup.find((p) => p.role === 'WK' || p.is_wk) || next.bowlLineup[0];
      if (ball.dismissalMode !== 'run out') bowlRow.wickets++;
      if (ball.dismissalMode === 'c') {
        batRow.dismissal = `c ${f.name.split(' ').pop()} b ${bowler.name.split(' ').pop()}`;
        next.catches[f.id] = (next.catches[f.id] || 0) + 1;
      } else if (ball.dismissalMode === 'b') batRow.dismissal = `b ${bowler.name.split(' ').pop()}`;
      else if (ball.dismissalMode === 'lbw') batRow.dismissal = `lbw b ${bowler.name.split(' ').pop()}`;
      else if (ball.dismissalMode === 'st') batRow.dismissal = `st ${wk.name.split(' ').pop()} b ${bowler.name.split(' ').pop()}`;
      else batRow.dismissal = `run out (${f.name.split(' ').pop()})`;

      next.currentOverBalls.push('W');
      next.fow.push({ wicket: next.wickets, score: next.runs, over: label, batter: striker.name });
      next.commentary.unshift({
        ball: label,
        text: `WICKET! ${striker.name} ${batRow.dismissal} — ${batRow.runs} (${batRow.balls})`,
        type: 'W',
      });
      if (soundOn && !autoPlay) sound.wicket();

      next.battingMap[striker.id] = batRow;
      if (next.wickets < maxWkts && next.nextBatIdx < next.lineup.length) {
        const incoming = next.lineup[next.nextBatIdx++];
        next.strikerId = incoming.id;
        next.battingMap[incoming.id] = { ...next.battingMap[incoming.id], batted: true };
      } else {
        next.completed = true;
      }
    } else {
      next.runs += ball.runs;
      batRow.runs += ball.runs;
      bowlRow.runs += ball.runs;
      if (ball.runs === 0) bowlRow.dots++;
      if (ball.runs === 4) batRow.fours++;
      if (ball.runs === 6) batRow.sixes++;
      next.currentOverBalls.push(ball.runs === 0 ? '•' : String(ball.runs));

      if (ball.runs === 4) {
        next.commentary.unshift({ ball: label, text: `FOUR! ${striker.name} cracks ${bowler.name} to the boundary`, type: '4' });
        if (soundOn && !autoPlay) sound.four();
      } else if (ball.runs === 6) {
        next.commentary.unshift({ ball: label, text: `SIX! ${striker.name} launches ${bowler.name} into the stands!`, type: '6' });
        if (soundOn && !autoPlay) sound.six();
      } else {
        next.commentary.unshift({
          ball: label,
          text: `${bowler.name} to ${striker.name}, ${ball.runs === 0 ? 'no run' : `${ball.runs} run${ball.runs > 1 ? 's' : ''}`}`,
          type: 'RUN',
        });
      }
      next.battingMap[striker.id] = batRow;
      if (ball.runs % 2 === 1) {
        const tmp = next.strikerId;
        next.strikerId = next.nonStrikerId;
        next.nonStrikerId = tmp;
      }
    }

    next.bowlingMap[bowler.id] = bowlRow;

    if (next.target != null && next.runs >= next.target) {
      next.completed = true;
    } else if (next.legalBalls >= 120 || next.wickets >= 10) {
      next.completed = true;
    } else if (next.legalBalls % 6 === 0) {
      const tmp = next.strikerId;
      next.strikerId = next.nonStrikerId;
      next.nonStrikerId = tmp;
      next.lastBowlerId = bowler.id;
      const nextBowlers = next.bowlLineup
        .filter((p) => (next.bowlingMap[p.id]?.balls || 0) < 24 && p.id !== bowler.id)
        .sort((a, b) => Number(b.bowl_rating) - Number(a.bowl_rating));
      next.bowlerId = nextBowlers[0]?.id || bowler.id;
      next.commentary.unshift({
        ball: `OV ${next.legalBalls / 6}`,
        text: `End of Over ${next.legalBalls / 6} • ${next.team_code} ${next.runs}/${next.wickets}`,
        type: 'OVER',
      });
      next.currentOverBalls = [];
    }

    return next;
  };

  const finalizeMatch = async (firstInn, secondInn) => {
    setAutoPlay(false);
    const p1 = toPersistedInnings(firstInn);
    const p2 = toPersistedInnings(secondInn);
    let winner = match.home_team;
    let summary = '';

    if (p2.runs > p1.runs) {
      winner = p2.team_code;
      const wktsLeft = 10 - p2.wickets;
      summary = `${TEAM_MAP[winner]?.shortName || winner} won by ${wktsLeft} wicket${wktsLeft === 1 ? '' : 's'}`;
    } else if (p1.runs > p2.runs) {
      winner = p1.team_code;
      summary = `${TEAM_MAP[winner]?.shortName || winner} won by ${p1.runs - p2.runs} run${p1.runs - p2.runs === 1 ? '' : 's'}`;
    } else {
      winner = match.home_team;
      summary = `${TEAM_MAP[winner]?.shortName || winner} won via Super Over`;
    }

    // Compute Player of the Match
    const map = new Map();
    const add = (pid, name, team, pts) => {
      const prev = map.get(pid) || { player_id: pid, name, team_code: team, pts: 0 };
      prev.pts += pts;
      map.set(pid, prev);
    };
    for (const inn of [p1, p2]) {
      const bowlTeam = inn.team_code === match.home_team ? match.away_team : match.home_team;
      for (const b of inn.batting) add(b.player_id, b.name, inn.team_code, b.runs + b.fours * 2 + b.sixes * 4 + (b.runs >= 50 ? 15 : 0));
      for (const bw of inn.bowling) add(bw.player_id, bw.name, bowlTeam, bw.wickets * 25 + bw.dots + (bw.wickets >= 3 ? 15 : 0));
    }
    const pom = [...map.values()].sort((a, b) => b.pts - a.pts)[0] || null;
    const homeInn = p1.team_code === match.home_team ? p1 : p2;
    const awayInn = p1.team_code === match.away_team ? p1 : p2;

    const payload = {
      winner_team: winner,
      result_summary: summary,
      home_runs: homeInn.runs,
      home_wickets: homeInn.wickets,
      home_balls: homeInn.balls,
      away_runs: awayInn.runs,
      away_wickets: awayInn.wickets,
      away_balls: awayInn.balls,
      scorecard_json: {
        innings: [p1, p2],
        toss_winner: tossWinner,
        toss_decision: tossDecision,
        player_of_match: pom,
      },
    };

    setSummaryData(payload);
    setPhase('SUMMARY');
    confetti({ particleCount: 90, spread: 70, origin: { y: 0.5 }, colors: ['#10b981', '#facc15', '#38bdf8'] });

    setSaving(true);
    try {
      const updated = await api.completeMatch(tournament.id, match.id, payload);
      const savedMatch = updated?.matches?.find((m) => m.id === match.id);
      if (savedMatch?.scorecard_json?.rating_upgrades) {
        setSummaryData((prev) => ({
          ...prev,
          scorecard_json: {
            ...prev.scorecard_json,
            rating_upgrades: savedMatch.scorecard_json.rating_upgrades,
          },
        }));
      }
      onCompleted?.(updated);
    } catch (err) {
      console.error('Failed to save match:', err);
    } finally {
      setSaving(false);
    }
  };

  const advanceBalls = (count) => {
    if (!activeInn || phase !== 'LIVE') return;
    let cur = activeInn;
    for (let i = 0; i < count; i++) {
      if (cur.completed) break;
      cur = stepOneBall(cur);
    }
    setActiveInn(cur);
    if (onSyncMatch) onSyncMatch(match.id, { innIdx, runs: cur.runs, wickets: cur.wickets, balls: cur.legalBalls });

    if (cur.completed) {
      setAutoPlay(false);
      if (innIdx === 0) {
        setPhase('BREAK');
      } else {
        finalizeMatch(inn1, cur);
      }
    }
  };

  const simMatchInstant = () => {
    setAutoPlay(false);
    let first = inn1;
    if (innIdx === 0 && first && !first.completed) {
      while (!first.completed) first = stepOneBall(first);
      setInn1(first);
    }
    let second = innIdx === 1 && inn2
      ? inn2
      : createFreshInningsState(
          first.bowling_team,
          first.team_code,
          first.bowling_team === match.home_team ? homePrep.xi : awayPrep.xi,
          first.team_code === match.home_team ? homePrep.xi : awayPrep.xi,
          first.runs + 1
        );
    while (!second.completed) second = stepOneBall(second);
    setInn2(second);
    setInnIdx(1);
    finalizeMatch(first, second);
  };

  const startSecondInnings = () => {
    const second = createFreshInningsState(
      inn1.bowling_team,
      inn1.team_code,
      inn1.bowling_team === match.home_team ? homePrep.xi : awayPrep.xi,
      inn1.team_code === match.home_team ? homePrep.xi : awayPrep.xi,
      inn1.runs + 1
    );
    setInn2(second);
    setInnIdx(1);
    setScorecardTab(1);
    setPhase('LIVE');
  };

  useEffect(() => {
    if (!autoPlay || phase !== 'LIVE') {
      if (autoRef.current) clearInterval(autoRef.current);
      return;
    }
    autoRef.current = setInterval(() => {
      advanceBalls(1);
    }, autoSpeed);
    return () => clearInterval(autoRef.current);
  }, [autoPlay, autoSpeed, phase, activeInn, innIdx]);

  const crr = activeInn && activeInn.legalBalls > 0 ? (activeInn.runs / (activeInn.legalBalls / 6)).toFixed(2) : '0.00';
  const ballsLeft = activeInn ? Math.max(0, 120 - activeInn.legalBalls) : 120;
  const runsNeeded = activeInn && activeInn.target != null ? Math.max(0, activeInn.target - activeInn.runs) : null;
  const rrr = runsNeeded != null && ballsLeft > 0 ? ((runsNeeded / ballsLeft) * 6).toFixed(2) : null;

  const strikerObj = activeInn?.lineup.find((p) => p.id === activeInn.strikerId);
  const nonStrikerObj = activeInn?.lineup.find((p) => p.id === activeInn.nonStrikerId);
  const bowlerObj = activeInn?.bowlLineup.find((p) => p.id === activeInn.bowlerId);
  const displayScoreInn = scorecardTab === 0 ? inn1 : inn2;

  return (
    <div className="arena-bg min-h-screen flex flex-col">
      {/* Top Bar */}
      <header className="border-b border-zinc-800 bg-zinc-950/90 backdrop-blur sticky top-0 z-30">
        <div className="max-w-7xl mx-auto px-4 py-2.5 flex items-center justify-between gap-3">
          <button
            onClick={onExit}
            className="flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-zinc-900 hover:bg-zinc-800 border border-zinc-800 text-xs font-semibold text-zinc-300 cursor-pointer"
          >
            <ArrowLeft className="w-3.5 h-3.5" /> Exit
          </button>
          <div className="flex items-center gap-2.5 text-sm font-black text-white">
            <TeamBadge code={match.home_team} size="xs" />
            <span>{match.home_team}</span>
            <span className="text-zinc-500 text-xs font-normal">vs</span>
            <span>{match.away_team}</span>
            <TeamBadge code={match.away_team} size="xs" />
            <span className="hidden sm:inline text-xs font-semibold text-zinc-500 ml-2">
              Match #{match.match_no} • {match.pitch_type}
            </span>
          </div>
          <button
            onClick={() => setSoundOn((v) => !v)}
            className="p-1.5 rounded-lg bg-zinc-900 border border-zinc-800 text-zinc-300 cursor-pointer"
          >
            {soundOn ? <Volume2 className="w-4 h-4 text-emerald-400" /> : <VolumeX className="w-4 h-4 text-zinc-500" />}
          </button>
        </div>
      </header>

      {/* TOSS SCREEN */}
      {phase === 'TOSS' && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl max-w-md w-full p-8 text-center space-y-6 shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">
              {match.stage.replace('_', ' ')} • Match #{match.match_no}
            </div>
            <div className="flex items-center justify-center gap-5">
              <TeamBadge code={match.home_team} size="xl" />
              <span className="text-zinc-500 font-black">VS</span>
              <TeamBadge code={match.away_team} size="xl" />
            </div>
            <div className="text-xs text-zinc-400">
              {match.venue} • Pitch: <strong className="text-amber-300">{match.pitch_type}</strong>
            </div>

            <div className={`w-24 h-24 mx-auto rounded-full bg-gradient-to-br from-amber-300 via-amber-500 to-yellow-700 border-4 border-amber-200/40 flex items-center justify-center font-black text-zinc-950 text-xl shadow-2xl ${flipping ? 'animate-coin' : ''}`}>
              {tossWinner ? tossWinner : 'TOSS'}
            </div>

            {!tossWinner ? (
              <div className="grid grid-cols-2 gap-3">
                <button
                  onClick={handleTossCall}
                  disabled={flipping}
                  className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-sm cursor-pointer"
                >
                  HEADS
                </button>
                <button
                  onClick={handleTossCall}
                  disabled={flipping}
                  className="py-3 rounded-xl bg-zinc-800 hover:bg-zinc-700 border border-zinc-700 text-white font-black text-sm cursor-pointer"
                >
                  TAILS
                </button>
              </div>
            ) : (
              <div className="space-y-3">
                <div className="text-sm font-bold text-white">
                  <span className="text-emerald-400">{tossWinner}</span> won the toss! Choose to:
                </div>
                <div className="grid grid-cols-2 gap-3">
                  <button
                    onClick={() => startMatchFromToss(tossWinner, 'BAT')}
                    className="py-3 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-sm cursor-pointer"
                  >
                    BAT FIRST
                  </button>
                  <button
                    onClick={() => startMatchFromToss(tossWinner, 'BOWL')}
                    className="py-3 rounded-xl bg-sky-500 hover:bg-sky-400 text-zinc-950 font-black text-sm cursor-pointer"
                  >
                    BOWL FIRST
                  </button>
                </div>
              </div>
            )}
          </div>
        </main>
      )}

      {/* LIVE MATCH SCREEN */}
      {phase === 'LIVE' && activeInn && (
        <main className="flex-1 max-w-7xl w-full mx-auto px-4 py-4 space-y-4 pb-24">
          {/* Top Scoreboard */}
          <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 sm:p-5 flex flex-wrap items-center justify-between gap-4">
            <div className="flex items-center gap-4">
              <TeamBadge code={activeInn.team_code} size="lg" />
              <div>
                <div className="flex items-baseline gap-2.5">
                  <span className="text-3xl sm:text-4xl font-black text-white tabular-nums">
                    {activeInn.runs}/{activeInn.wickets}
                  </span>
                  <span className="text-lg font-bold text-zinc-400 tabular-nums">
                    ({formatOvers(activeInn.legalBalls)})
                  </span>
                </div>
                <div className="text-xs text-zinc-400 mt-0.5 flex flex-wrap items-center gap-x-3">
                  <span>Innings {innIdx + 1}</span>
                  <span>CRR: <strong className="text-white tabular-nums">{crr}</strong></span>
                  {rrr && <span>RRR: <strong className="text-amber-300 tabular-nums">{rrr}</strong></span>}
                </div>
              </div>
            </div>

            {runsNeeded != null && (
              <div className="px-4 py-2 rounded-xl bg-emerald-500/15 border border-emerald-500/35 text-emerald-300 text-sm font-bold tabular-nums">
                Need {runsNeeded} from {ballsLeft} balls (Target {activeInn.target})
              </div>
            )}
          </div>

          {/* 3-Card Active Players Strip */}
          <div className="grid md:grid-cols-3 gap-3">
            {[
              { obj: strikerObj, isStriker: true, stat: strikerObj ? activeInn.battingMap[strikerObj.id] : null },
              { obj: nonStrikerObj, isStriker: false, stat: nonStrikerObj ? activeInn.battingMap[nonStrikerObj.id] : null },
            ].map((slot, i) => (
              <div
                key={i}
                className={`rounded-2xl border p-3.5 space-y-2.5 ${
                  slot.isStriker ? 'bg-emerald-500/10 border-emerald-500/40' : 'bg-zinc-900 border-zinc-800'
                }`}
              >
                <div className="flex items-center justify-between gap-2">
                  <div className="min-w-0">
                    <div className="text-[10px] font-bold uppercase text-zinc-400">
                      {slot.isStriker ? 'Striker *' : 'Non-Striker'}
                    </div>
                    <div className="text-sm font-black text-white truncate">{slot.obj?.name || '—'}</div>
                  </div>
                  <div className="text-right tabular-nums shrink-0">
                    <div className="text-base font-black text-white">
                      {slot.stat?.runs || 0} <span className="text-xs text-zinc-400 font-normal">({slot.stat?.balls || 0})</span>
                    </div>
                    <div className="text-[10px] text-zinc-500">
                      SR {slot.stat?.balls ? Math.round((slot.stat.runs / slot.stat.balls) * 100) : 0}
                    </div>
                  </div>
                </div>
                {slot.obj && (
                  <div className="grid grid-cols-5 gap-1">
                    {INTENTS.map((it) => {
                      const active = (intentMap[slot.obj.id] || 'AUTO') === it.id;
                      return (
                        <button
                          key={it.id}
                          onClick={() => setIntentMap((prev) => ({ ...prev, [slot.obj.id]: it.id }))}
                          className={`py-1 rounded text-[10px] font-bold cursor-pointer transition ${
                            active ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-950 text-zinc-400 hover:text-white'
                          }`}
                        >
                          {it.label}
                        </button>
                      );
                    })}
                  </div>
                )}
              </div>
            ))}

            {/* Bowler Card */}
            <div className="rounded-2xl border border-rose-500/40 bg-rose-500/10 p-3.5 flex flex-col justify-between">
              <div className="flex items-center justify-between gap-2">
                <div className="min-w-0">
                  <div className="text-[10px] font-bold uppercase text-rose-300">Bowler</div>
                  <div className="text-sm font-black text-white truncate">{bowlerObj?.name || '—'}</div>
                </div>
                <button
                  onClick={() => setShowBowlerModal(true)}
                  className="px-2.5 py-1 rounded-lg bg-zinc-950 hover:bg-zinc-800 border border-rose-500/40 text-[10px] font-bold text-rose-200 cursor-pointer"
                >
                  Choose
                </button>
              </div>
              <div className="flex items-center justify-between text-xs mt-2 pt-2 border-t border-rose-500/20 tabular-nums">
                <span className="text-zinc-300">
                  {activeInn.bowlingMap[bowlerObj?.id]?.wickets || 0}-{activeInn.bowlingMap[bowlerObj?.id]?.runs || 0}{' '}
                  ({formatOvers(activeInn.bowlingMap[bowlerObj?.id]?.balls || 0)})
                </span>
                <span className="text-rose-300 font-bold">BWL {bowlerObj?.bowl_rating || 0}</span>
              </div>
            </div>
          </div>

          {/* Over Strip */}
          <div className="flex items-center gap-2 bg-zinc-900 border border-zinc-800 rounded-xl px-4 py-2.5 overflow-x-auto">
            <span className="text-[11px] font-bold text-zinc-400 uppercase shrink-0 mr-1">This Over:</span>
            {activeInn.currentOverBalls.length === 0 ? (
              <span className="text-xs text-zinc-500">New over ready</span>
            ) : (
              activeInn.currentOverBalls.map((b, i) => (
                <span
                  key={i}
                  className={`w-7 h-7 rounded-full flex items-center justify-center text-xs font-black shrink-0 ${
                    b === 'W'
                      ? 'bg-rose-500 text-white'
                      : b === '4' || b === '6'
                      ? 'bg-emerald-500 text-zinc-950'
                      : b === 'WD' || b === 'NB'
                      ? 'bg-amber-500/25 text-amber-300 border border-amber-500/40 text-[10px]'
                      : 'bg-zinc-800 text-zinc-300'
                  }`}
                >
                  {b}
                </span>
              ))
            )}
          </div>

          {/* 2-Column: Commentary + Live Scorecard */}
          <div className="grid lg:grid-cols-2 gap-4">
            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex flex-col max-h-[420px]">
              <h3 className="text-xs font-bold uppercase tracking-wider text-zinc-400 mb-3">Live Commentary</h3>
              <div className="space-y-2 overflow-y-auto flex-1 pr-1">
                {activeInn.commentary.length === 0 ? (
                  <div className="text-xs text-zinc-500 py-8 text-center">Press Next Ball or Auto Play to begin!</div>
                ) : (
                  activeInn.commentary.slice(0, 40).map((c, idx) => (
                    <div
                      key={idx}
                      className={`p-2.5 rounded-xl border text-xs flex items-start gap-2.5 ${
                        c.type === 'W'
                          ? 'bg-rose-500/10 border-rose-500/30 text-rose-200'
                          : c.type === '4' || c.type === '6'
                          ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-200'
                          : c.type === 'OVER'
                          ? 'bg-zinc-800/80 border-zinc-700 text-zinc-200 font-bold'
                          : 'bg-zinc-950 border-zinc-800 text-zinc-300'
                      }`}
                    >
                      <span className="font-mono text-[10px] font-bold text-zinc-500 shrink-0 w-10 pt-0.5">
                        {c.ball}
                      </span>
                      <span>{c.text}</span>
                    </div>
                  ))
                )}
              </div>
            </div>

            <div className="bg-zinc-900 border border-zinc-800 rounded-2xl p-4 flex flex-col max-h-[420px]">
              <div className="flex items-center gap-2 mb-3">
                <button
                  onClick={() => setScorecardTab(0)}
                  className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                    scorecardTab === 0 ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-950 text-zinc-400'
                  }`}
                >
                  {inn1?.team_code} Inns 1
                </button>
                {inn2 && (
                  <button
                    onClick={() => setScorecardTab(1)}
                    className={`px-3 py-1 rounded-lg text-xs font-bold cursor-pointer ${
                      scorecardTab === 1 ? 'bg-emerald-500 text-zinc-950' : 'bg-zinc-950 text-zinc-400'
                    }`}
                  >
                    {inn2.team_code} Inns 2
                  </button>
                )}
              </div>
              <div className="overflow-y-auto flex-1 space-y-3 pr-1 text-xs">
                {displayScoreInn && (
                  <>
                    <table className="w-full text-left tabular-nums">
                      <thead className="text-[10px] uppercase text-zinc-500 border-b border-zinc-800">
                        <tr>
                          <th className="py-1.5">Batter</th>
                          <th className="py-1.5 text-right">R</th>
                          <th className="py-1.5 text-right">B</th>
                          <th className="py-1.5 text-right">4s</th>
                          <th className="py-1.5 text-right">6s</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.values(displayScoreInn.battingMap)
                          .filter((b) => b.batted)
                          .map((b) => {
                            const onCrease =
                              displayScoreInn === activeInn &&
                              (b.player_id === activeInn.strikerId || b.player_id === activeInn.nonStrikerId);
                            return (
                              <tr key={b.player_id} className="border-b border-zinc-800/40">
                                <td className="py-1.5 pr-2">
                                  <div className={`font-semibold ${onCrease ? 'text-emerald-300' : 'text-zinc-200'}`}>
                                    {b.name} {onCrease ? '*' : ''}
                                  </div>
                                  <div className="text-[10px] text-zinc-500">{b.dismissal}</div>
                                </td>
                                <td className="py-1.5 text-right font-bold text-white">{b.runs}</td>
                                <td className="py-1.5 text-right text-zinc-400">{b.balls}</td>
                                <td className="py-1.5 text-right text-zinc-400">{b.fours}</td>
                                <td className="py-1.5 text-right text-zinc-400">{b.sixes}</td>
                              </tr>
                            );
                          })}
                      </tbody>
                    </table>

                    <table className="w-full text-left tabular-nums">
                      <thead className="text-[10px] uppercase text-zinc-500 border-b border-zinc-800">
                        <tr>
                          <th className="py-1.5">Bowler</th>
                          <th className="py-1.5 text-right">O</th>
                          <th className="py-1.5 text-right">R</th>
                          <th className="py-1.5 text-right">W</th>
                          <th className="py-1.5 text-right">ECON</th>
                        </tr>
                      </thead>
                      <tbody>
                        {Object.values(displayScoreInn.bowlingMap)
                          .filter((bw) => bw.balls > 0)
                          .map((bw) => (
                            <tr key={bw.player_id} className="border-b border-zinc-800/40">
                              <td className="py-1.5 text-zinc-200 font-semibold">{bw.name}</td>
                              <td className="py-1.5 text-right text-zinc-400">{formatOvers(bw.balls)}</td>
                              <td className="py-1.5 text-right text-zinc-400">{bw.runs}</td>
                              <td className="py-1.5 text-right font-bold text-rose-400">{bw.wickets}</td>
                              <td className="py-1.5 text-right text-zinc-400">
                                {((bw.runs / bw.balls) * 6).toFixed(2)}
                              </td>
                            </tr>
                          ))}
                      </tbody>
                    </table>
                  </>
                )}
              </div>
            </div>
          </div>

          {/* Bottom Control Dock */}
          <div className="fixed bottom-0 inset-x-0 z-30 border-t border-zinc-800 bg-zinc-950/95 backdrop-blur px-4 py-3">
            <div className="max-w-7xl mx-auto flex flex-wrap items-center justify-center gap-2">
              <button
                onClick={() => advanceBalls(1)}
                className="px-4 py-2 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 text-xs font-black flex items-center gap-1.5 cursor-pointer"
              >
                <Play className="w-3.5 h-3.5 fill-current" /> Next Ball
              </button>
              <button
                onClick={() => advanceBalls(6 - (activeInn.legalBalls % 6 || 0))}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-white text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <SkipForward className="w-3.5 h-3.5" /> Next Over
              </button>
              <button
                onClick={() => setAutoPlay((v) => !v)}
                className={`px-3.5 py-2 rounded-xl text-xs font-bold flex items-center gap-1.5 border cursor-pointer ${
                  autoPlay
                    ? 'bg-amber-500/20 border-amber-500 text-amber-300'
                    : 'bg-zinc-800 border-zinc-700 text-zinc-200 hover:bg-zinc-700'
                }`}
              >
                {autoPlay ? <Pause className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5" />}
                {autoPlay ? 'Pause Auto' : 'Auto Play'}
              </button>
              <button
                onClick={() => setAutoSpeed((s) => (s === 320 ? 110 : s === 110 ? 700 : 320))}
                className="px-2.5 py-2 rounded-xl bg-zinc-900 border border-zinc-800 text-[11px] font-bold text-zinc-400 cursor-pointer"
              >
                Speed: {autoSpeed === 110 ? 'Fast' : autoSpeed === 700 ? 'Slow' : 'Normal'}
              </button>
              <button
                onClick={() => advanceBalls(120)}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold flex items-center gap-1.5 cursor-pointer"
              >
                <FastForward className="w-3.5 h-3.5" /> Sim Innings
              </button>
              <button
                onClick={simMatchInstant}
                className="px-3.5 py-2 rounded-xl bg-zinc-800 hover:bg-zinc-700 text-zinc-200 text-xs font-bold cursor-pointer"
              >
                Sim Match
              </button>
            </div>
          </div>
        </main>
      )}

      {/* INNINGS BREAK */}
      {phase === 'BREAK' && inn1 && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="bg-zinc-900 border border-zinc-800 rounded-3xl max-w-md w-full p-8 text-center space-y-5 shadow-2xl">
            <div className="text-xs font-bold uppercase tracking-wider text-amber-400">Innings Break</div>
            <TeamBadge code={inn1.team_code} size="xl" className="mx-auto" />
            <div className="text-4xl font-black text-white tabular-nums">
              {inn1.runs}/{inn1.wickets} <span className="text-lg text-zinc-400">({formatOvers(inn1.legalBalls)})</span>
            </div>
            <div className="text-sm text-zinc-300">
              <strong className="text-emerald-400">{inn1.bowling_team}</strong> need{' '}
              <strong className="text-white">{inn1.runs + 1}</strong> runs in 20 overs
              <span className="block text-xs text-amber-300 mt-1">RRR: {((inn1.runs + 1) / 20).toFixed(2)}</span>
            </div>
            <button
              onClick={startSecondInnings}
              className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-sm cursor-pointer"
            >
              Start 2nd Innings
            </button>
          </div>
        </main>
      )}

      {/* MATCH SUMMARY */}
      {phase === 'SUMMARY' && summaryData && (
        <main className="flex-1 flex items-center justify-center p-6">
          <div className="bg-zinc-900 border border-emerald-500/40 rounded-3xl max-w-2xl w-full p-7 text-center space-y-5 shadow-2xl">
            <Trophy className="w-12 h-12 text-amber-400 mx-auto" />
            <div>
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400">Match Complete</div>
              <h2 className="text-2xl font-black text-white mt-1">{summaryData.result_summary}</h2>
            </div>

            <div className="grid grid-cols-2 gap-3 text-sm">
              {summaryData.scorecard_json.innings.map((inn) => (
                <div key={inn.team_code} className="bg-zinc-950 border border-zinc-800 rounded-xl p-4">
                  <TeamBadge code={inn.team_code} size="md" className="mx-auto mb-2" />
                  <div className="font-black text-2xl text-white tabular-nums">
                    {inn.runs}/{inn.wickets}
                  </div>
                  <div className="text-xs text-zinc-400">({inn.overs} ov)</div>
                </div>
              ))}
            </div>

            {summaryData.scorecard_json.player_of_match && (
              <div className="bg-amber-500/10 border border-amber-500/30 rounded-xl px-4 py-3 text-xs">
                <span className="text-amber-300 font-bold uppercase tracking-wider">Player of the Match: </span>
                <strong className="text-white">{summaryData.scorecard_json.player_of_match.name}</strong>{' '}
                <span className="text-zinc-400">({summaryData.scorecard_json.player_of_match.team_code})</span>
              </div>
            )}

            {(summaryData.scorecard_json.rating_upgrades || []).length > 0 && (
              <div className="bg-emerald-500/10 border border-emerald-500/30 rounded-xl p-3.5 text-left space-y-2">
                <div className="text-[11px] font-black uppercase tracking-wider text-emerald-400 flex items-center gap-1.5">
                  <TrendingUp className="w-3.5 h-3.5" /> Performance Rating Upgrades!
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {summaryData.scorecard_json.rating_upgrades.map((u, i) => (
                    <span
                      key={i}
                      className="px-2.5 py-1 rounded-lg bg-zinc-950 border border-emerald-500/30 text-[11px] font-bold text-white"
                    >
                      {u.name} <span className="text-emerald-400">+{u.delta} {u.area}</span>
                    </span>
                  ))}
                </div>
              </div>
            )}

            <button
              onClick={onExit}
              disabled={saving}
              className="w-full py-3.5 rounded-xl bg-emerald-500 hover:bg-emerald-400 text-zinc-950 font-black text-sm cursor-pointer"
            >
              {saving ? 'Saving Scorecard to PostgreSQL...' : 'Return to Tournament Hub'}
            </button>
          </div>
        </main>
      )}

      {/* Choose Bowler Modal */}
      {showBowlerModal && activeInn && (
        <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4">
          <div className="bg-zinc-900 border border-zinc-700 rounded-2xl max-w-md w-full p-5 space-y-3">
            <h3 className="font-black text-white">Choose Bowler</h3>
            <div className="space-y-1.5 max-h-72 overflow-y-auto">
              {activeInn.bowlLineup
                .sort((a, b) => Number(b.bowl_rating) - Number(a.bowl_rating))
                .map((p) => {
                  const st = activeInn.bowlingMap[p.id] || { balls: 0, runs: 0, wickets: 0 };
                  const disabled = st.balls >= 24 || p.id === activeInn.lastBowlerId;
                  return (
                    <button
                      key={p.id}
                      disabled={disabled}
                      onClick={() => {
                        setActiveInn({ ...activeInn, bowlerId: p.id });
                        setShowBowlerModal(false);
                      }}
                      className="w-full px-3 py-2.5 rounded-xl bg-zinc-950 hover:bg-zinc-800 disabled:opacity-40 border border-zinc-800 flex items-center justify-between text-xs cursor-pointer"
                    >
                      <span className="font-bold text-white">{p.name}</span>
                      <span className="text-zinc-400 tabular-nums">
                        BWL {p.bowl_rating} • {st.wickets}-{st.runs} ({formatOvers(st.balls)})
                      </span>
                    </button>
                  );
                })}
            </div>
            <button onClick={() => setShowBowlerModal(false)} className="w-full py-2 rounded-xl bg-zinc-800 text-xs font-bold text-zinc-300 cursor-pointer">
              Close
            </button>
          </div>
        </div>
      )}
    </div>
  );
}
