"use client";

import { api, TOKEN_KEY } from "@/lib/client";
import { useEffect, useState } from "react";

export default function Compliance({ token }: { token: string }) {
  const [events, setEvents] = useState<any[]>([]);
  const [q, setQ] = useState("");

  useEffect(() => {
    api(token, "/api/audit?q=" + encodeURIComponent(q)).then((d) => setEvents(d.events));
  }, [token, q]);

  return (
    <div className="rounded-xl border border-slate-200 bg-white p-4">
      <div className="mb-3 flex items-center justify-between">
        <h2 className="text-sm font-semibold">Compliance — audit records</h2>
        <input
          className="w-64 rounded-lg border border-slate-300 px-3 py-1.5 text-sm"
          placeholder="Filter by ref, event, actor…"
          value={q}
          onChange={(e) => setQ(e.target.value)}
        />
      </div>
      <div className="max-h-[70vh] space-y-1 overflow-y-auto">
        {events.map((e: any) => (
          <details key={e.seq} className="rounded-lg border border-slate-100 px-3 py-1.5 text-xs">
            <summary className="cursor-pointer">
              <span className="text-slate-400">{new Date(e.at).toLocaleString("en-US")}</span>{" "}
              <span className="font-mono">{e.submission_id?.slice(0, 10)}…</span>{" "}
              <span className={`rounded px-1 text-[10px] ${e.actor_type === "human" ? "bg-violet-100 text-violet-800" : e.actor_type === "agent" ? "bg-blue-100 text-blue-800" : "bg-slate-100"}`}>
                {e.actor_type}
              </span>{" "}
              <span className="font-medium">{e.event}</span> <span className="text-slate-400">({e.actor_name})</span>
            </summary>
            <pre className="mt-1 whitespace-pre-wrap rounded bg-slate-50 p-2 text-[10px]">{JSON.stringify(JSON.parse(e.payload_json), null, 1)}</pre>
          </details>
        ))}
      </div>
    </div>
  );
}
