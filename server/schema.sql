-- RCG Arena: Multiplayer + Offline Cricket Auction & Tournament Management Schema
-- Currency amounts (purse_cap, remaining_purse, base_price, sold_price, bid_amount, cash_adjustment)
-- are stored as INTEGER in Lakhs (e.g., 12000 = ₹120.00 Cr, 200 = ₹2.00 Cr, 20 = ₹20L) to avoid float drift.

CREATE TABLE IF NOT EXISTS users_directors (
  id BIGSERIAL PRIMARY KEY,
  director_name VARCHAR(80) NOT NULL,
  email VARCHAR(160),
  google_sub VARCHAR(128),
  avatar_url TEXT,
  session_token VARCHAR(128) UNIQUE,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS players (
  id BIGSERIAL PRIMARY KEY,
  name VARCHAR(120) NOT NULL,
  nationality_type VARCHAR(16) NOT NULL CHECK (nationality_type IN ('INDIAN', 'OVERSEAS')),
  country VARCHAR(50) NOT NULL DEFAULT 'India',
  pool_category VARCHAR(24) NOT NULL CHECK (pool_category IN ('CLASSIC_IPL_2027', 'LEGENDS')),
  auction_set VARCHAR(32) NOT NULL CHECK (auction_set IN (
    'INDIAN_BATSMEN',
    'OVERSEAS_BATSMEN',
    'INDIAN_WK',
    'OVERSEAS_WK',
    'INDIAN_ALLROUNDERS',
    'OVERSEAS_ALLROUNDERS',
    'INDIAN_FAST',
    'OVERSEAS_FAST',
    'INDIAN_SPIN',
    'OVERSEAS_SPIN'
  )),
  base_price INTEGER NOT NULL DEFAULT 100, -- Lakhs (100 = ₹1 Cr)
  bat_rating INTEGER NOT NULL CHECK (bat_rating BETWEEN 1 AND 99),
  bowl_rating INTEGER NOT NULL CHECK (bowl_rating BETWEEN 1 AND 99),
  field_rating INTEGER NOT NULL CHECK (field_rating BETWEEN 1 AND 99),
  batting_style VARCHAR(40) NOT NULL DEFAULT 'Right-hand bat',
  bowling_style VARCHAR(60) NOT NULL DEFAULT 'Right-arm medium',
  age INTEGER NOT NULL DEFAULT 26,
  career_matches INTEGER NOT NULL DEFAULT 0,
  career_runs INTEGER NOT NULL DEFAULT 0,
  career_avg NUMERIC(5,2) NOT NULL DEFAULT 0,
  career_sr NUMERIC(6,2) NOT NULL DEFAULT 0,
  career_wickets INTEGER NOT NULL DEFAULT 0,
  career_econ NUMERIC(4,2) NOT NULL DEFAULT 0,
  UNIQUE (name, pool_category)
);

CREATE TABLE IF NOT EXISTS auction_rooms (
  id BIGSERIAL PRIMARY KEY,
  room_code VARCHAR(6) NOT NULL UNIQUE,
  room_name VARCHAR(120) NOT NULL,
  creator_id BIGINT NOT NULL REFERENCES users_directors(id) ON DELETE CASCADE,
  pool_type VARCHAR(24) NOT NULL DEFAULT 'CLASSIC_IPL_2027'
    CHECK (pool_type IN ('CLASSIC_IPL_2027', 'LEGENDS', 'MIXED')),
  status VARCHAR(16) NOT NULL DEFAULT 'LOBBY'
    CHECK (status IN ('LOBBY', 'LIVE', 'PAUSED', 'TRADING', 'COMPLETED')),
  purse_cap INTEGER NOT NULL DEFAULT 12000,        -- Lakhs (₹120 Cr)
  max_squad_size INTEGER NOT NULL DEFAULT 25 CHECK (max_squad_size BETWEEN 18 AND 25),
  max_overseas_squad INTEGER NOT NULL DEFAULT 8 CHECK (max_overseas_squad BETWEEN 6 AND 8),
  max_overseas_xi INTEGER NOT NULL DEFAULT 4 CHECK (max_overseas_xi BETWEEN 1 AND 4),
  current_set VARCHAR(32),
  current_player_id BIGINT REFERENCES players(id) ON DELETE SET NULL,
  current_bid_amount INTEGER NOT NULL DEFAULT 0,
  current_bid_team VARCHAR(10),
  timer_seconds INTEGER NOT NULL DEFAULT 12,
  timer_expires_at TIMESTAMPTZ,
  paused_remaining_ms INTEGER,
  auction_order JSONB NOT NULL DEFAULT '[]'::jsonb,
  auction_sets_meta JSONB NOT NULL DEFAULT '[]'::jsonb,
  auction_cursor INTEGER NOT NULL DEFAULT 0,
  unsold_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  updated_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS room_franchises (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  team_code VARCHAR(10) NOT NULL CHECK (team_code IN (
    'CSK','MI','RCB','KKR','SRH','RR','DC','PBKS','LSG','GT'
  )),
  director_user_id BIGINT REFERENCES users_directors(id) ON DELETE SET NULL,
  franchise_director_name VARCHAR(80),
  remaining_purse INTEGER NOT NULL,
  is_ai BOOLEAN NOT NULL DEFAULT TRUE,
  joined_at TIMESTAMPTZ,
  UNIQUE (room_id, team_code)
);

CREATE TABLE IF NOT EXISTS room_rosters (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  team_code VARCHAR(10) NOT NULL,
  player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  sold_price INTEGER NOT NULL DEFAULT 0,
  acquired_via VARCHAR(16) NOT NULL DEFAULT 'AUCTION'
    CHECK (acquired_via IN ('AUCTION', 'TRADE', 'RETENTION')),
  is_in_playing_xi BOOLEAN NOT NULL DEFAULT FALSE,
  is_impact_sub BOOLEAN NOT NULL DEFAULT FALSE,
  batting_order INTEGER,
  is_captain BOOLEAN NOT NULL DEFAULT FALSE,
  is_wk BOOLEAN NOT NULL DEFAULT FALSE,
  opening_bowler_slot INTEGER CHECK (opening_bowler_slot IN (1, 2) OR opening_bowler_slot IS NULL),
  bonus_bat_rating INTEGER NOT NULL DEFAULT 0,
  bonus_bowl_rating INTEGER NOT NULL DEFAULT 0,
  bonus_field_rating INTEGER NOT NULL DEFAULT 0,
  acquired_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (room_id, player_id)
);

CREATE TABLE IF NOT EXISTS auction_bids (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_code VARCHAR(10) NOT NULL,
  bid_amount INTEGER NOT NULL,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS trade_proposals (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL REFERENCES auction_rooms(id) ON DELETE CASCADE,
  proposing_team VARCHAR(10) NOT NULL,
  receiving_team VARCHAR(10) NOT NULL,
  offered_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  requested_player_ids JSONB NOT NULL DEFAULT '[]'::jsonb,
  cash_adjustment INTEGER NOT NULL DEFAULT 0, -- Positive = proposing pays receiving; Negative = receiving pays proposing
  status VARCHAR(16) NOT NULL DEFAULT 'PENDING'
    CHECK (status IN ('PENDING', 'ACCEPTED', 'REJECTED')),
  message TEXT,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  resolved_at TIMESTAMPTZ
);

CREATE TABLE IF NOT EXISTS tournaments (
  id BIGSERIAL PRIMARY KEY,
  room_id BIGINT NOT NULL UNIQUE REFERENCES auction_rooms(id) ON DELETE CASCADE,
  mode VARCHAR(24) NOT NULL DEFAULT 'OFFLINE_SINGLE_DEVICE'
    CHECK (mode IN ('OFFLINE_SINGLE_DEVICE', 'ONLINE_MULTI_DEVICE')),
  status VARCHAR(16) NOT NULL DEFAULT 'LEAGUE'
    CHECK (status IN ('LEAGUE', 'PLAYOFFS', 'COMPLETED')),
  current_match_no INTEGER NOT NULL DEFAULT 1,
  champion_team VARCHAR(10),
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW()
);

CREATE TABLE IF NOT EXISTS tournament_matches (
  id BIGSERIAL PRIMARY KEY,
  tournament_id BIGINT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  match_no INTEGER NOT NULL,
  stage VARCHAR(16) NOT NULL DEFAULT 'LEAGUE'
    CHECK (stage IN ('LEAGUE', 'QUALIFIER_1', 'ELIMINATOR', 'QUALIFIER_2', 'FINAL')),
  home_team VARCHAR(10),
  away_team VARCHAR(10),
  venue VARCHAR(120) NOT NULL,
  pitch_type VARCHAR(24) NOT NULL DEFAULT 'BALANCED',
  status VARCHAR(16) NOT NULL DEFAULT 'SCHEDULED'
    CHECK (status IN ('SCHEDULED', 'LIVE', 'COMPLETED')),
  winner_team VARCHAR(10),
  result_summary TEXT,
  home_runs INTEGER NOT NULL DEFAULT 0,
  home_wickets INTEGER NOT NULL DEFAULT 0,
  home_balls INTEGER NOT NULL DEFAULT 0,
  away_runs INTEGER NOT NULL DEFAULT 0,
  away_wickets INTEGER NOT NULL DEFAULT 0,
  away_balls INTEGER NOT NULL DEFAULT 0,
  scorecard_json JSONB,
  created_at TIMESTAMPTZ NOT NULL DEFAULT NOW(),
  UNIQUE (tournament_id, match_no)
);

CREATE TABLE IF NOT EXISTS tournament_player_stats (
  tournament_id BIGINT NOT NULL REFERENCES tournaments(id) ON DELETE CASCADE,
  player_id BIGINT NOT NULL REFERENCES players(id) ON DELETE CASCADE,
  team_code VARCHAR(10) NOT NULL,
  matches INTEGER NOT NULL DEFAULT 0,
  runs INTEGER NOT NULL DEFAULT 0,
  balls_faced INTEGER NOT NULL DEFAULT 0,
  fours INTEGER NOT NULL DEFAULT 0,
  sixes INTEGER NOT NULL DEFAULT 0,
  highest_score INTEGER NOT NULL DEFAULT 0,
  wickets INTEGER NOT NULL DEFAULT 0,
  overs_bowled NUMERIC(6,1) NOT NULL DEFAULT 0,
  runs_conceded INTEGER NOT NULL DEFAULT 0,
  best_bowling_wkts INTEGER NOT NULL DEFAULT 0,
  best_bowling_runs INTEGER NOT NULL DEFAULT 999,
  catches INTEGER NOT NULL DEFAULT 0,
  mvp_points INTEGER NOT NULL DEFAULT 0,
  rating_boost INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (tournament_id, player_id)
);

-- Performance indexes
CREATE INDEX IF NOT EXISTS idx_auction_rooms_code ON auction_rooms(room_code);
CREATE INDEX IF NOT EXISTS idx_room_franchises_room ON room_franchises(room_id);
CREATE INDEX IF NOT EXISTS idx_room_rosters_room_team ON room_rosters(room_id, team_code);
CREATE INDEX IF NOT EXISTS idx_auction_bids_room_player ON auction_bids(room_id, player_id, created_at DESC);
CREATE INDEX IF NOT EXISTS idx_trade_proposals_room ON trade_proposals(room_id, status);
CREATE INDEX IF NOT EXISTS idx_tournament_matches_tid ON tournament_matches(tournament_id, match_no);
CREATE INDEX IF NOT EXISTS idx_players_pool_set ON players(pool_category, auction_set);
