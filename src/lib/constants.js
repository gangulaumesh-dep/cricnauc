export const IPL_TEAMS = [
  { code: 'CSK', name: 'Chennai Super Kings', shortName: 'Chennai', primary: '#facc15', secondary: '#1e3a8a', text: '#0f172a', venue: 'M. A. Chidambaram Stadium, Chennai', pitch: 'TURN' },
  { code: 'MI', name: 'Mumbai Indians', shortName: 'Mumbai', primary: '#0066b3', secondary: '#d4af37', text: '#ffffff', venue: 'Wankhede Stadium, Mumbai', pitch: 'FLAT' },
  { code: 'RCB', name: 'Royal Challengers Bengaluru', shortName: 'Bengaluru', primary: '#dc2626', secondary: '#18181b', text: '#ffffff', venue: 'M. Chinnaswamy Stadium, Bengaluru', pitch: 'FLAT' },
  { code: 'KKR', name: 'Kolkata Knight Riders', shortName: 'Kolkata', primary: '#6d28d9', secondary: '#facc15', text: '#facc15', venue: 'Eden Gardens, Kolkata', pitch: 'BALANCED' },
  { code: 'SRH', name: 'Sunrisers Hyderabad', shortName: 'Hyderabad', primary: '#f97316', secondary: '#18181b', text: '#0f172a', venue: 'Rajiv Gandhi Intl. Stadium, Hyderabad', pitch: 'FLAT' },
  { code: 'RR', name: 'Rajasthan Royals', shortName: 'Rajasthan', primary: '#ec4899', secondary: '#1d4ed8', text: '#ffffff', venue: 'Sawai Mansingh Stadium, Jaipur', pitch: 'BALANCED' },
  { code: 'DC', name: 'Delhi Capitals', shortName: 'Delhi', primary: '#2563eb', secondary: '#dc2626', text: '#ffffff', venue: 'Arun Jaitley Stadium, Delhi', pitch: 'FLAT' },
  { code: 'PBKS', name: 'Punjab Kings', shortName: 'Punjab', primary: '#ef4444', secondary: '#e5e7eb', text: '#ffffff', venue: 'Mullanpur Stadium, Chandigarh', pitch: 'GREEN' },
  { code: 'LSG', name: 'Lucknow Super Giants', shortName: 'Lucknow', primary: '#0ea5e9', secondary: '#f97316', text: '#ffffff', venue: 'Ekana Cricket Stadium, Lucknow', pitch: 'TURN' },
  { code: 'GT', name: 'Gujarat Titans', shortName: 'Gujarat', primary: '#1e3a5f', secondary: '#d4af37', text: '#facc15', venue: 'Narendra Modi Stadium, Ahmedabad', pitch: 'GREEN' },
];

export const TEAM_MAP = Object.fromEntries(IPL_TEAMS.map((t) => [t.code, t]));

export const AUCTION_SETS = [
  { key: 'INDIAN_BATSMEN', label: 'Indian Batsmen', short: 'IND BAT', role: 'BAT', nat: 'INDIAN' },
  { key: 'OVERSEAS_BATSMEN', label: 'Overseas Batsmen', short: 'OS BAT', role: 'BAT', nat: 'OVERSEAS' },
  { key: 'INDIAN_WK', label: 'Indian Wicket-Keepers', short: 'IND WK', role: 'WK', nat: 'INDIAN' },
  { key: 'OVERSEAS_WK', label: 'Overseas Wicket-Keepers', short: 'OS WK', role: 'WK', nat: 'OVERSEAS' },
  { key: 'INDIAN_ALLROUNDERS', label: 'Indian All-Rounders', short: 'IND AR', role: 'AR', nat: 'INDIAN' },
  { key: 'OVERSEAS_ALLROUNDERS', label: 'Overseas All-Rounders', short: 'OS AR', role: 'AR', nat: 'OVERSEAS' },
  { key: 'INDIAN_FAST', label: 'Indian Fast Bowlers', short: 'IND FAST', role: 'FAST', nat: 'INDIAN' },
  { key: 'OVERSEAS_FAST', label: 'Overseas Fast Bowlers', short: 'OS FAST', role: 'FAST', nat: 'OVERSEAS' },
  { key: 'INDIAN_SPIN', label: 'Indian Spin Bowlers', short: 'IND SPIN', role: 'SPIN', nat: 'INDIAN' },
  { key: 'OVERSEAS_SPIN', label: 'Overseas Spin Bowlers', short: 'OS SPIN', role: 'SPIN', nat: 'OVERSEAS' },
];

export const SET_MAP = Object.fromEntries(AUCTION_SETS.map((s) => [s.key, s]));

export const ROLE_BADGE_STYLES = {
  BAT: 'bg-sky-500/15 text-sky-300 border-sky-500/30',
  WK: 'bg-amber-500/15 text-amber-300 border-amber-500/30',
  AR: 'bg-purple-500/15 text-purple-300 border-purple-500/30',
  FAST: 'bg-rose-500/15 text-rose-300 border-rose-500/30',
  SPIN: 'bg-teal-500/15 text-teal-300 border-teal-500/30',
};

export const POOL_LABELS = {
  CLASSIC_IPL_2027: 'Classic IPL 2027',
  LEGENDS: 'All-Time Legends',
  MIXED: 'Mixed (2027 + Legends)',
};

export function getRoleFromSet(auctionSet) {
  return SET_MAP[auctionSet]?.role || 'BAT';
}

export function formatMoney(lakhs) {
  const n = Math.round(Number(lakhs) || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 100) {
    const cr = abs / 100;
    return `${sign}₹${cr.toFixed(cr % 1 === 0 ? 0 : 2)} Cr`;
  }
  return `${sign}₹${abs}L`;
}

export function formatOvers(balls) {
  const b = Math.max(0, Math.round(Number(balls) || 0));
  return `${Math.floor(b / 6)}.${b % 6}`;
}

export function formatNRR(nrr) {
  const v = Number(nrr) || 0;
  return `${v > 0 ? '+' : ''}${v.toFixed(3)}`;
}

export function playerInitials(name = '') {
  const parts = String(name).replace(/\(.*\)/g, '').trim().split(/\s+/);
  if (parts.length === 1) return parts[0].slice(0, 2).toUpperCase();
  return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
}
