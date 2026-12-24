import { useCallback, useEffect, useState } from "react";

export async function api(method, url, body) {
  const file = body instanceof Blob;
  let res;
  try {
    res = await fetch(`/api${url}`, {
      method,
      headers: body ? { "Content-Type": file ? body.type : "application/json" } : undefined,
      body: file ? body : body && JSON.stringify(body),
    });
  } catch {
    throw new Error("Can't reach the server. Check your connection and try again.");
  }
  const data = await res.json().catch(() => null);
  if (!res.ok) throw Object.assign(new Error(data?.error ?? "Something went wrong. Please try again."), { status: res.status });
  return data;
}

export function useApi(url) {
  const [state, setState] = useState({ data: null, error: null });
  const reload = useCallback(
    () => api("GET", url).then((data) => setState({ data, error: null }), (error) => setState((s) => ({ ...s, error }))),
    [url],
  );
  useEffect(() => { reload(); }, [reload]);
  return { ...state, reload };
}

export const list = (s) => (s ?? "").split(",").map((x) => x.trim()).filter(Boolean);
export const STAGES = { planning: "Planning", in_progress: "In progress", review: "Ready for review", done: "Done" };
export const fileSize = (n) => (n < 1048576 ? `${Math.max(1, Math.round(n / 1024))} KB` : `${(n / 1048576).toFixed(1)} MB`);
export const MODES = { zoom: "Zoom", in_person: "In person", phone: "Phone call" };
export const lengthText = (m) => (m < 60 ? `${m} minutes` : m % 60 ? `${Math.floor(m / 60)} hr ${m % 60} min` : m === 60 ? "1 hour" : `${m / 60} hours`);

/** One real round trip to the server, in milliseconds. */
export async function ping() {
  const start = performance.now();
  const res = await fetch("/api/ping", { cache: "no-store" }).catch(() => null);
  if (!res?.ok) throw new Error("Request timed out. Check your connection and try again.");
  return Math.max(1, Math.round(performance.now() - start));
}

/** Lets the browser fetch a copy of a photo that suits the screen instead of the full-size original. */
export const photo = (url, sizes) => ({ src: `${url}?w=960`, srcSet: [480, 960, 1600].map((w) => `${url}?w=${w} ${w}w`).join(", "), sizes });
