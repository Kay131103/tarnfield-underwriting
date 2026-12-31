"use client";

import { useCallback, useEffect, useState } from "react";
import Dashboard from "@/components/Dashboard";
import Workspace from "@/components/Workspace";
import Compliance from "@/components/Compliance";
import Metrics from "@/components/Metrics";
import { api, TOKEN_KEY } from "@/lib/client";
import type { UserRow } from "@/lib/auth";

function Login({ onAuthed }: { onAuthed: (token: string) => void }) {
  const [email, setEmail] = useState("");
  const [password, setPassword] = useState("");
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  const doLogin = async (em: string, pw: string) => {
    setBusy(true);
    setError("");
    try {
      const res = await fetch("/api/auth/login", {
        method: "POST",
        headers: { "content-type": "application/json" },
        body: JSON.stringify({ email: em, password: pw }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error || "Login failed");
      localStorage.setItem(TOKEN_KEY, data.token);
      onAuthed(data.token);
    } catch (err) {
      setError((err as Error).message);
    } finally {
      setBusy(false);
    }
  };

  const demoLogin = (em: string) => doLogin(em, "tarnfield");

  const submit = (e: React.FormEvent) => {
    e.preventDefault();
    doLogin(email, password);
  };

  return (
    <div className="flex min-h-screen items-center justify-center bg-slate-100 p-4">
      <div className="w-full max-w-sm rounded-xl border border-slate-200 bg-white p-8 shadow-sm">
        <div className="mb-6">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">Tarnfield</p>
          <h1 className="text-xl font-bold">Underwriting Workspace</h1>
          <p className="mt-1 text-xs text-slate-500">Commercial submission intake & triage</p>
        </div>
        <form onSubmit={submit} className="space-y-3">
          <input
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Email"
            type="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
          />
          <input
            className="w-full rounded-lg border border-slate-300 px-3 py-2 text-sm"
            placeholder="Password"
            type="password"
            value={password}
            onChange={(e) => setPassword(e.target.value)}
          />
          {error && <p className="text-xs text-red-600">{error}</p>}
          <button className="w-full rounded-lg bg-blue-700 py-2 text-sm font-semibold text-white hover:bg-blue-800" disabled={busy}>
            {busy ? "..." : "Sign in"}
          </button>
        </form>
        <div className="mt-6 rounded-lg border border-amber-200 bg-amber-50 p-3">
          <p className="text-[11px] font-semibold text-amber-900">
            Demo accounts — shown for demonstration purposes only. One click to sign in.
          </p>
          <div className="mt-2 grid gap-1.5">
            {[
              ["assistant@tarnfield.com", "Priya Nair · Underwriting Assistant"],
              ["underwriter@tarnfield.com", "Mark Ellison · Underwriter (≤$10M)"],
              ["senior@tarnfield.com", "Dana Whitfield · Senior Underwriter (≤$50M)"],
              ["cuo@tarnfield.com", "Alan Tarnfield · Chief Underwriting Officer"],
              ["compliance@tarnfield.com", "Compliance / Audit"],
            ].map(([email, label]) => (
              <button
                key={email}
                type="button"
                onClick={() => demoLogin(email)}
                disabled={busy}
                className="flex items-center justify-between rounded-lg border border-slate-200 bg-white px-3 py-2 text-left text-xs hover:border-blue-500 hover:bg-blue-50 disabled:opacity-50"
              >
                <span className="font-medium text-slate-700">{label}</span>
                <span className="text-slate-400">{email.split("@")[0]}</span>
              </button>
            ))}
          </div>
          <p className="mt-2 text-[10px] text-amber-700">
            Password for all demo accounts: tarnfield. In production these would be SSO identities.
          </p>
        </div>
      </div>
    </div>
  );
}

export default function Page() {
  const [token, setToken] = useState<string | null>(null);
  const [user, setUser] = useState<UserRow | null>(null);
  const [ready, setReady] = useState(false);
  const [view, setView] = useState<"dashboard" | "compliance" | "metrics">("dashboard");
  const [openId, setOpenId] = useState<string | null>(null);

  useEffect(() => {
    const t = localStorage.getItem(TOKEN_KEY);
    if (t) {
      setToken(t);
      api(t, "/api/me").then((d) => setUser(d.user)).catch(() => {
        localStorage.removeItem(TOKEN_KEY);
      }).finally(() => setReady(true));
    } else setReady(true);
  }, []);

  if (!ready) return null;
  if (!token || !user) return <Login onAuthed={(t) => { setToken(t); api(t, "/api/me").then((d) => setUser(d.user)); }} />;

  const canDecide = user.role === "underwriter" || user.role === "admin";
  const canWork = user.role === "assistant" || user.role === "underwriter" || user.role === "admin";

  return (
    <div className="mx-auto flex min-h-screen max-w-7xl flex-col p-4">
      <header className="mb-4 flex items-center justify-between">
        <div className="flex items-center gap-3">
          <p className="text-xs font-semibold uppercase tracking-widest text-blue-700">Tarnfield</p>
          <nav className="flex gap-1 text-sm">
            {(["dashboard", "compliance", "metrics"] as const).map((v) => (
              <button
                key={v}
                onClick={() => { setView(v); setOpenId(null); }}
                className={`rounded-md px-3 py-1.5 capitalize ${view === v && !openId ? "bg-blue-700 text-white" : "text-slate-600 hover:bg-slate-200"}`}
              >
                {v}
              </button>
            ))}
          </nav>
        </div>
        <div className="flex items-center gap-3 text-sm">
          <span className="text-slate-500">
            {user.name} · <span className="rounded bg-slate-200 px-1.5 py-0.5 text-[11px] font-medium">{user.role}</span>
          </span>
          <button
            className="text-xs text-slate-500 underline hover:text-blue-700"
            onClick={() => { localStorage.removeItem(TOKEN_KEY); location.reload(); }}
          >
            log out
          </button>
        </div>
      </header>

      {view === "dashboard" && !openId && (
        <Dashboard token={token} user={user} onOpen={setOpenId} />
      )}
      {openId && (
        <Workspace
          token={token}
          user={user}
          submissionId={openId}
          canDecide={canDecide}
          canWork={canWork}
          onBack={() => setOpenId(null)}
        />
      )}
      {view === "compliance" && !openId && <Compliance token={token} />}
      {view === "metrics" && !openId && <Metrics token={token} />}
    </div>
  );
}
