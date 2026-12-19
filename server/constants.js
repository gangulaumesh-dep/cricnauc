export const IPL_TEAMS = [
  {
    code: 'CSK',
    name: 'Chennai Super Kings',
    shortName: 'Chennai',
    city: 'Chennai',
    venue: 'M. A. Chidambaram Stadium, Chennai',
    pitchType: 'TURN',
    primary: '#facc15',
    secondary: '#1e3a8a',
    accent: '#eab308',
    textOnPrimary: '#0f172a',
  },
  {
    code: 'MI',
    name: 'Mumbai Indians',
    shortName: 'Mumbai',
    city: 'Mumbai',
    venue: 'Wankhede Stadium, Mumbai',
    pitchType: 'FLAT',
    primary: '#0066b3',
    secondary: '#d4af37',
    accent: '#38bdf8',
    textOnPrimary: '#ffffff',
  },
  {
    code: 'RCB',
    name: 'Royal Challengers Bengaluru',
    shortName: 'Bengaluru',
    city: 'Bengaluru',
    venue: 'M. Chinnaswamy Stadium, Bengaluru',
    pitchType: 'FLAT',
    primary: '#dc2626',
    secondary: '#18181b',
    accent: '#f59e0b',
    textOnPrimary: '#ffffff',
  },
  {
    code: 'KKR',
    name: 'Kolkata Knight Riders',
    shortName: 'Kolkata',
    city: 'Kolkata',
    venue: 'Eden Gardens, Kolkata',
    pitchType: 'BALANCED',
    primary: '#6d28d9',
    secondary: '#facc15',
    accent: '#a78bfa',
    textOnPrimary: '#facc15',
  },
  {
    code: 'SRH',
    name: 'Sunrisers Hyderabad',
    shortName: 'Hyderabad',
    city: 'Hyderabad',
    venue: 'Rajiv Gandhi Intl. Stadium, Hyderabad',
    pitchType: 'FLAT',
    primary: '#f97316',
    secondary: '#18181b',
    accent: '#fb923c',
    textOnPrimary: '#0f172a',
  },
  {
    code: 'RR',
    name: 'Rajasthan Royals',
    shortName: 'Rajasthan',
    city: 'Jaipur',
    venue: 'Sawai Mansingh Stadium, Jaipur',
    pitchType: 'BALANCED',
    primary: '#ec4899',
    secondary: '#1d4ed8',
    accent: '#f472b6',
    textOnPrimary: '#ffffff',
  },
  {
    code: 'DC',
    name: 'Delhi Capitals',
    shortName: 'Delhi',
    city: 'New Delhi',
    venue: 'Arun Jaitley Stadium, Delhi',
    pitchType: 'FLAT',
    primary: '#2563eb',
    secondary: '#dc2626',
    accent: '#60a5fa',
    textOnPrimary: '#ffffff',
  },
  {
    code: 'PBKS',
    name: 'Punjab Kings',
    shortName: 'Punjab',
    city: 'Chandigarh',
    venue: 'Maharaja Yadavindra Singh Stadium, Mullanpur',
    pitchType: 'GREEN',
    primary: '#ef4444',
    secondary: '#e5e7eb',
    accent: '#f87171',
    textOnPrimary: '#ffffff',
  },
  {
    code: 'LSG',
    name: 'Lucknow Super Giants',
    shortName: 'Lucknow',
    city: 'Lucknow',
    venue: 'Ekana Cricket Stadium, Lucknow',
    pitchType: 'TURN',
    primary: '#0ea5e9',
    secondary: '#f97316',
    accent: '#38bdf8',
    textOnPrimary: '#ffffff',
  },
  {
    code: 'GT',
    name: 'Gujarat Titans',
    shortName: 'Gujarat',
    city: 'Ahmedabad',
    venue: 'Narendra Modi Stadium, Ahmedabad',
    pitchType: 'GREEN',
    primary: '#1e3a5f',
    secondary: '#d4af37',
    accent: '#93c5fd',
    textOnPrimary: '#facc15',
  },
];

export const TEAM_MAP = Object.fromEntries(IPL_TEAMS.map((t) => [t.code, t]));

export const AUCTION_SETS = [
  { key: 'INDIAN_BATSMEN', label: 'Indian Batsmen', role: 'BAT', nationality: 'INDIAN' },
  { key: 'OVERSEAS_BATSMEN', label: 'Overseas Batsmen', role: 'BAT', nationality: 'OVERSEAS' },
  { key: 'INDIAN_WK', label: 'Indian Wicket-Keepers', role: 'WK', nationality: 'INDIAN' },
  { key: 'OVERSEAS_WK', label: 'Overseas Wicket-Keepers', role: 'WK', nationality: 'OVERSEAS' },
  { key: 'INDIAN_ALLROUNDERS', label: 'Indian All-Rounders', role: 'AR', nationality: 'INDIAN' },
  { key: 'OVERSEAS_ALLROUNDERS', label: 'Overseas All-Rounders', role: 'AR', nationality: 'OVERSEAS' },
  { key: 'INDIAN_FAST', label: 'Indian Fast Bowlers', role: 'FAST', nationality: 'INDIAN' },
  { key: 'OVERSEAS_FAST', label: 'Overseas Fast Bowlers', role: 'FAST', nationality: 'OVERSEAS' },
  { key: 'INDIAN_SPIN', label: 'Indian Spin Bowlers', role: 'SPIN', nationality: 'INDIAN' },
  { key: 'OVERSEAS_SPIN', label: 'Overseas Spin Bowlers', role: 'SPIN', nationality: 'OVERSEAS' },
];

export const SET_MAP = Object.fromEntries(AUCTION_SETS.map((s) => [s.key, s]));

export function getRoleFromSet(auctionSet) {
  return SET_MAP[auctionSet]?.role || 'BAT';
}

export function getBidIncrement(currentBidLakhs) {
  if (currentBidLakhs < 200) return 20;      // < ₹2 Cr -> +₹20L
  if (currentBidLakhs < 500) return 25;      // ₹2–5 Cr -> +₹25L
  return 50;                                  // ₹5 Cr+ -> +₹50L
}

export function formatMoneyLakhs(lakhs) {
  const n = Math.round(Number(lakhs) || 0);
  const sign = n < 0 ? '-' : '';
  const abs = Math.abs(n);
  if (abs >= 100) {
    const cr = abs / 100;
    return `${sign}₹${cr.toFixed(cr % 1 === 0 ? 0 : 2)} Cr`;
  }
  return `${sign}₹${abs}L`;
}

export function overallRating(player) {
  const role = getRoleFromSet(player.auction_set);
  const bat = Number(player.bat_rating) || 50;
  const bowl = Number(player.bowl_rating) || 30;
  const field = Number(player.field_rating) || 60;
  if (role === 'BAT' || role === 'WK') return Math.round(bat * 0.72 + field * 0.2 + bowl * 0.08);
  if (role === 'AR') return Math.round(bat * 0.44 + bowl * 0.44 + field * 0.12);
  return Math.round(bowl * 0.74 + field * 0.16 + bat * 0.1);
}

export const AI_DIRECTOR_NAMES = [
  'Coach Vikram',
  'Analyst Rhea',
  'Scout Kabir',
  'Tactician Arjun',
  'Mentor Meera',
  'Director Dev',
  'Strategist Ananya',
  'Selector Karan',
  'Skipper Nikhil',
  'Boss Tara',
];

export const PLAYOFF_VENUES = {
  QUALIFIER_1: { venue: 'Narendra Modi Stadium, Ahmedabad', pitchType: 'BALANCED' },
  ELIMINATOR: { venue: 'M. A. Chidambaram Stadium, Chennai', pitchType: 'TURN' },
  QUALIFIER_2: { venue: 'Eden Gardens, Kolkata', pitchType: 'BALANCED' },
  FINAL: { venue: 'Wankhede Stadium, Mumbai', pitchType: 'FLAT' },
};
