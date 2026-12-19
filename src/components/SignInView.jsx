import React, { useState, useEffect, useRef } from 'react';
import { Trophy, ArrowRight, Users, Repeat2, Sparkles, Database, Mail, CheckCircle2 } from 'lucide-react';
import { api } from '../lib/api.js';
import { IPL_TEAMS } from '../lib/constants.js';
import { TeamBadge } from './TeamBadge.jsx';
import { BrandLogo } from './BrandLogo.jsx';

export function SignInView({ onSignIn, loading, error, dbHealth }) {
  const [email, setEmail] = useState('');
  const [name, setName] = useState('');
  const [existingAccount, setExistingAccount] = useState(null);
  const [checking, setChecking] = useState(false);
  const googleBtnRef = useRef(null);
  const googleClientId = import.meta.env.VITE_GOOGLE_CLIENT_ID || '';

  // Load real Google Identity Services button when VITE_GOOGLE_CLIENT_ID is configured
  useEffect(() => {
    if (!googleClientId || !googleBtnRef.current) return;
    const scriptId = 'google-gsi-sdk';
    const initBtn = () => {
      if (!window.google?.accounts?.id || !googleBtnRef.current) return;
      window.google.accounts.id.initialize({
        client_id: googleClientId,
        callback: (resp) => {
          if (resp?.credential) {
            onSignIn({ google_credential: resp.credential });
          }
        },
      });
      window.google.accounts.id.renderButton(googleBtnRef.current, {
        theme: 'filled_black',
        size: 'large',
        shape: 'pill',
        width: 340,
        text: 'signin_with',
      });
    };
    if (document.getElementById(scriptId)) {
      initBtn();
      return;
    }
    const s = document.createElement('script');
    s.id = scriptId;
    s.src = 'https://accounts.google.com/gsi/client';
    s.async = true;
    s.defer = true;
    s.onload = initBtn;
    document.head.appendChild(s);
  }, [googleClientId, onSignIn]);

  // Debounced lookup: detect existing Gmail account automatically
  useEffect(() => {
    const trimmed = email.trim().toLowerCase();
    if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(trimmed)) {
      setExistingAccount(null);
      return;
    }
    setChecking(true);
    const id = setTimeout(() => {
      api
        .checkEmail(trimmed)
        .then((res) => setExistingAccount(res.exists ? res : null))
        .catch(() => setExistingAccount(null))
        .finally(() => setChecking(false));
    }, 320);
    return () => clearTimeout(id);
  }, [email]);

  const handleSubmit = (e) => {
    e.preventDefault();
    const trimmedEmail = email.trim().toLowerCase();
    if (!trimmedEmail || !trimmedEmail.includes('@')) return;
    if (existingAccount) {
      onSignIn({ email: trimmedEmail });
      return;
    }
    if (name.trim().length < 2) return;
    onSignIn({ email: trimmedEmail, director_name: name.trim() });
  };

  return (
    <div className="arena-bg min-h-screen flex flex-col">
      {/* Top bar */}
      <header className="max-w-6xl w-full mx-auto px-6 py-5 flex items-center justify-between">
        <BrandLogo size="md" subtitle="Auction & Match Director" />
        <div className="flex items-center gap-2 text-xs">
          <span
            className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-full border font-medium ${
              dbHealth?.ok
                ? 'bg-emerald-500/10 border-emerald-500/30 text-emerald-300'
                : 'bg-amber-500/10 border-amber-500/30 text-amber-300'
            }`}
          >
            <Database className="w-3 h-3" />
            {dbHealth?.ok ? 'PostgreSQL Connected' : 'DB Setup Needed (.env)'}
          </span>
        </div>
      </header>

      {/* Main Split Hero */}
      <main className="flex-1 max-w-6xl w-full mx-auto px-6 py-8 md:py-16 grid lg:grid-cols-12 gap-10 items-center">
        <div className="lg:col-span-7 space-y-6">
          <div className="inline-flex items-center gap-2 px-3 py-1 rounded-full bg-emerald-500/10 border border-emerald-500/25 text-emerald-300 text-xs font-semibold">
            <Sparkles className="w-3.5 h-3.5" />
            Multiplayer + Offline • PostgreSQL Realtime
          </div>

          <h1 className="text-4xl sm:text-5xl lg:text-6xl font-black tracking-tight leading-[1.06] text-white">
            Draft Your Squad.
            <span className="block text-emerald-400 mt-1">Direct Every Ball.</span>
          </h1>

          <p className="text-zinc-400 text-base sm:text-lg max-w-xl leading-relaxed">
            Run live 10-franchise IPL auctions across <strong className="text-zinc-200">Classic 2027</strong>,{' '}
            <strong className="text-zinc-200">All-Time Legends</strong>, or <strong className="text-zinc-200">Mixed</strong> pools —
            trade players post-auction, and simulate the full 70-match season &amp; Playoffs in the Match Director.
          </p>

          {/* Feature tiles */}
          <div className="grid sm:grid-cols-3 gap-3 pt-2">
            {[
              { icon: Users, title: '10 IPL Franchises', sub: 'Friends + smart AI directors' },
              { icon: Repeat2, title: 'Live Trade Window', sub: 'Atomic swaps & cash deals' },
              { icon: Trophy, title: 'Full Season Sim', sub: 'NRR, Caps & Dynamic Ratings' },
            ].map((f) => (
              <div key={f.title} className="bg-zinc-900/70 border border-zinc-800/90 rounded-xl p-3.5">
                <f.icon className="w-4 h-4 text-emerald-400 mb-2" />
                <div className="text-xs font-bold text-white">{f.title}</div>
                <div className="text-[11px] text-zinc-500 mt-0.5">{f.sub}</div>
              </div>
            ))}
          </div>

          {/* Team badges ribbon */}
          <div className="flex flex-wrap items-center gap-2 pt-2">
            {IPL_TEAMS.map((t) => (
              <TeamBadge key={t.code} code={t.code} size="sm" />
            ))}
          </div>
        </div>

        {/* Sign-In Card */}
        <div className="lg:col-span-5">
          <div className="bg-zinc-900/90 border border-zinc-800 rounded-2xl p-7 shadow-2xl shadow-black/50 backdrop-blur">
            <div className="mb-6">
              <div className="text-xs font-bold uppercase tracking-wider text-emerald-400 mb-1.5">Step 1 of 3</div>
              <h2 className="text-2xl font-black text-white">Sign In with Google / Gmail</h2>
              <p className="text-sm text-zinc-400 mt-1">
                Sign in with the same Gmail anytime to restore your unique Director account &amp; saved rooms with zero data loss.
              </p>
            </div>

            {googleClientId && (
              <div className="mb-4">
                <div ref={googleBtnRef} className="flex justify-center" />
                <div className="flex items-center gap-3 my-4 text-[10px] font-bold uppercase tracking-wider text-zinc-600">
                  <div className="flex-1 h-px bg-zinc-800" />
                  <span>Or continue with Gmail</span>
                  <div className="flex-1 h-px bg-zinc-800" />
                </div>
              </div>
            )}

            {!dbHealth?.ok && (
              <div className="mb-4 p-3 rounded-xl bg-amber-500/10 border border-amber-500/30 text-amber-200 text-xs leading-relaxed">
                <strong>PostgreSQL not configured yet.</strong> Copy <code className="bg-black/40 px-1 py-0.5 rounded">.env.example</code> to{' '}
                <code className="bg-black/40 px-1 py-0.5 rounded">.env</code>, add your PostgreSQL password, and restart the server.
                {dbHealth?.dbError && <div className="mt-1 text-amber-300/80 font-mono text-[11px]">{dbHealth.dbError}</div>}
              </div>
            )}

            <form onSubmit={handleSubmit} className="space-y-4">
              <div>
                <label className="block text-xs font-semibold text-zinc-300 mb-2 flex items-center gap-1.5">
                  <Mail className="w-3.5 h-3.5 text-emerald-400" /> Google / Gmail Address
                </label>
                <input
                  type="email"
                  value={email}
                  onChange={(e) => setEmail(e.target.value)}
                  placeholder="yourname@gmail.com"
                  maxLength={140}
                  autoFocus
                  required
                  className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700/80 text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                />
                {checking && (
                  <div className="text-[11px] text-zinc-500 mt-1.5">Checking account...</div>
                )}
                {existingAccount && (
                  <div className="mt-2 p-2.5 rounded-xl bg-emerald-500/10 border border-emerald-500/30 text-emerald-300 text-xs flex items-center gap-2">
                    <CheckCircle2 className="w-4 h-4 shrink-0" />
                    <span>
                      Welcome back, <strong className="text-white">{existingAccount.director_name}</strong>! Your existing rooms &amp; data will be restored.
                    </span>
                  </div>
                )}
              </div>

              {!existingAccount && (
                <div>
                  <label className="block text-xs font-semibold text-zinc-300 mb-2">
                    Unique Director Name <span className="text-zinc-500 font-normal">(for new accounts or linking legacy name)</span>
                  </label>
                  <input
                    type="text"
                    value={name}
                    onChange={(e) => setName(e.target.value)}
                    placeholder="e.g., Arjun, Vikram, Captain Raj..."
                    maxLength={60}
                    required={!existingAccount}
                    className="w-full px-4 py-3 rounded-xl bg-zinc-950 border border-zinc-700/80 text-white placeholder-zinc-500 focus:outline-none focus:border-emerald-500 focus:ring-2 focus:ring-emerald-500/20 transition"
                  />
                </div>
              )}

              {error && (
                <div className="p-3 rounded-xl bg-rose-500/10 border border-rose-500/30 text-rose-300 text-xs">
                  {error}
                </div>
              )}

              <button
                type="submit"
                disabled={loading || !email.includes('@') || (!existingAccount && name.trim().length < 2)}
                className="w-full py-3.5 px-5 rounded-xl bg-emerald-500 hover:bg-emerald-400 disabled:bg-zinc-800 disabled:text-zinc-500 text-zinc-950 font-bold text-sm flex items-center justify-center gap-2 transition cursor-pointer"
              >
                {loading
                  ? 'Signing in...'
                  : existingAccount
                  ? `Continue as ${existingAccount.director_name}`
                  : 'Sign In & Save Account'}
                <ArrowRight className="w-4 h-4" />
              </button>
            </form>

            <div className="mt-5 pt-4 border-t border-zinc-800 flex items-center justify-between text-[11px] text-zinc-500">
              <span>Squad: 18–25 Players</span>
              <span>518 Seeded Players</span>
            </div>
          </div>
        </div>
      </main>
    </div>
  );
}
