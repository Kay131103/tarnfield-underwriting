"use client";

/** Client helpers shared across UI components. */

export const TOKEN_KEY = "tarnfield_token";

export function api(token: string, path: string, init?: RequestInit) {
  return fetch(path, {
    ...init,
    headers: {
      "content-type": "application/json",
      authorization: `Bearer ${token}`,
      ...(init?.headers ?? {}),
    },
  }).then(async (res) => {
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || res.statusText);
    return data;
  });
}

export function usd(n: number | null | undefined): string {
  return n == null ? "—" : "$" + Number(n).toLocaleString("en-US");
}
