# RCG Arena — Multiplayer + Offline IPL Auction & Match Director

Full-stack **React + Express + Socket.io + PostgreSQL** cricket auction, trading, and tournament management system combining the best UX patterns from `crickauction.in` and `cricketdirector.com`.

## Quick Start

1. **Install dependencies:**
   ```bash
   npm install
   ```

2. **Configure PostgreSQL 18 (`.env`):**
   Copy `.env.example` to `.env` and fill in your local PostgreSQL password:
   ```env
   DATABASE_URL=postgres://postgres:YOUR_PASSWORD@localhost:5432/rcg_auction
   PORT=4000
   CLIENT_ORIGIN=http://localhost:5173
   ```

3. **Create database, apply schema & seed 394 players:**
   ```bash
   npm run db:setup
   ```
   *(The server also auto-migrates and seeds on startup once `.env` is configured.)*

4. **Start API + Socket.io + Vite dev server:**
   ```bash
   npm run dev
   ```
   Open `http://localhost:5173` (or share `http://<YOUR_LAN_IP>:5173/?room=XXXXXX` with friends on the same network).

## Features Included

- **PostgreSQL Schema (`server/schema.sql`):**
  `users_directors`, `auction_rooms`, `room_franchises`, `players`, `room_rosters`, `auction_bids`, `trade_proposals`, `tournaments`, `tournament_matches`, `tournament_player_stats` (currency stored as integer Lakhs to prevent float drift).
- **394 Seeded Players (`server/seedData.js`):**
  - `CLASSIC_IPL_2027`: **210 players** across all 10 Indian & Overseas role sets
  - `LEGENDS`: **184 all-time greats** across all 10 Indian & Overseas role sets
  - `MIXED`: **394 players** combined
- **Sign-In, Lobby & Host Admin:**
  Director Name sign-in → Create Room (custom name, pool, purse ₹100–₹150 Cr, max squad 15–18, max OS 6–8, timer 8–20s) or Join by 6-char code → 10 IPL franchises with Franchise Director Name prompt → Host-only **Kick Director** and **Swap / Reassign Teams**.
- **Live Auction Room:**
  Synchronized countdown timer via Socket.io, dynamic increments (`+₹20L` / `+₹25L` / `+₹50L`), animated paddle, gavel `SOLD!` / `UNSOLD` overlay + confetti + Web Audio sound effects, smart AI bidding, and Host-only **Pause/Resume**, **Skip Player**, **Skip Set**, and **End Auction**.
- **Post-Auction Trade Window:**
  Dual-pane multi-player swap + optional cash adjustment, live purse/squad/OS validation, opponent notification & **Agree / Disagree** approval UI, atomic PostgreSQL swaps, AI auto-evaluation, live trade ticker banner, and Host **Close Trade Window**.
- **Tournament Mode & Interactive Match Director:**
  - **Offline Mode (Single Device / Pass-and-Play):** Control all 10 teams on one device.
  - **Online Mode (Multi-Device Sync):** Every Director manages their own XI & Impact Player live.
  - Full 70-match IPL league (or 45-match quick mode) + Playoffs (`Qualifier 1`, `Eliminator`, `Qualifier 2`, `Grand Final`).
  - Accurate **NRR** Points Table, **Orange Cap**, **Purple Cap**, **MVP Leaderboard**, **Highest Score**, **Best Bowling**.
  - Ball-by-ball Match Director with Toss coin flip, 5-level batter Intent, Bowler picker, **Impact Player** modal (enforces 4-OS rule), Auto Play speed toggle, Sim Innings/Match, and PostgreSQL-persisted scorecards.
