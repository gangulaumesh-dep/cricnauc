// Client-side single-ball simulator mirroring server/matchEngine.js
// so interactive ball-by-ball Match Director feels instantaneous.
export function simulateClientBall({
  batter,
  bowler,
  overIndex,
  pitchType = 'BALANCED',
  intent = 'AUTO',
  chasing = false,
  rrr = 8.5,
}) {
  const bat = Number(batter.bat_rating) || 65;
  const bowl = Number(bowler.bowl_rating) || 65;
  const isPace = !/OB|LB|SLA|LWC|Mystery|Spin/i.test(bowler.bowling_style || '');

  let runShift = 0;
  let wktShift = 0;
  if (pitchType === 'FLAT') {
    runShift += 0.24;
    wktShift -= 0.009;
  } else if (pitchType === 'GREEN' && isPace) {
    runShift -= 0.14;
    wktShift += 0.012;
  } else if (pitchType === 'TURN' && !isPace) {
    runShift -= 0.18;
    wktShift += 0.014;
  }

  let phaseAgg = 1.0;
  if (overIndex < 6) phaseAgg = 1.08;
  else if (overIndex < 15) phaseAgg = 0.94;
  else phaseAgg = 1.24;

  const resolvedIntent =
    intent === 'AUTO'
      ? chasing && rrr > 11.5
        ? 'ALL_OUT_ATTACK'
        : chasing && rrr > 9.5
        ? 'ATTACK'
        : overIndex >= 16
        ? 'ATTACK'
        : 'STEADY'
      : intent;

  let intentRunMult = 1.0;
  let intentWktMult = 1.0;
  if (resolvedIntent === 'DEFEND') {
    intentRunMult = 0.72;
    intentWktMult = 0.62;
  } else if (resolvedIntent === 'STEADY') {
    intentRunMult = 0.98;
    intentWktMult = 0.92;
  } else if (resolvedIntent === 'ATTACK') {
    intentRunMult = 1.2;
    intentWktMult = 1.28;
  } else if (resolvedIntent === 'ALL_OUT_ATTACK') {
    intentRunMult = 1.38;
    intentWktMult = 1.62;
  }

  const diff = Math.max(-35, Math.min(35, bat - bowl)) / 75;
  const extraRoll = Math.random();
  if (extraRoll < 0.03) return { isLegal: false, type: 'WD', runs: 1, extras: 1, isWicket: false };
  if (extraRoll < 0.036) return { isLegal: false, type: 'NB', runs: 1, extras: 1, isWicket: false };

  const wktProb = Math.max(
    0.018,
    Math.min(0.14, (0.048 - diff * 0.022 + wktShift) * intentWktMult * (overIndex >= 16 ? 1.25 : 1.0))
  );
  if (Math.random() < wktProb) {
    const modes = ['c', 'c', 'b', 'lbw', 'run out', 'st'];
    const dismissalMode = modes[Math.floor(Math.random() * modes.length)];
    return { isLegal: true, type: 'W', runs: 0, extras: 0, isWicket: true, dismissalMode };
  }

  const boost = (diff * 0.55 + runShift) * phaseAgg * intentRunMult;
  const w0 = Math.max(0.15, 0.34 - boost * 0.18);
  const w1 = 0.36;
  const w2 = 0.09 + Math.max(0, boost * 0.02);
  const w3 = 0.01;
  const w4 = Math.max(0.05, 0.12 + boost * 0.09);
  const w6 = Math.max(0.02, 0.06 + boost * 0.075);

  const sum = w0 + w1 + w2 + w3 + w4 + w6;
  let r = Math.random() * sum;
  let runs = 0;
  if (r < w0) runs = 0;
  else if (r < w0 + w1) runs = 1;
  else if (r < w0 + w1 + w2) runs = 2;
  else if (r < w0 + w1 + w2 + w3) runs = 3;
  else if (r < w0 + w1 + w2 + w3 + w4) runs = 4;
  else runs = 6;

  return { isLegal: true, type: String(runs), runs, extras: 0, isWicket: false };
}
