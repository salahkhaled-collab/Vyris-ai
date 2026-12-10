export async function getJson(url: string, init?: RequestInit, fetcher: typeof fetch = fetch): Promise<unknown> {
  const res = await fetcher(url, init);
  if (!res.ok) throw new Error(`${url} failed: ${res.status}`);
  return res.json();
}

export async function confirmSignedOut(fetcher: typeof fetch = fetch): Promise<boolean> {
  try {
    const data = (await getJson("/api/auth/session", { cache: "no-store" }, fetcher)) as { user?: unknown } | null;
    return !data?.user;
  } catch {
    return false;
  }
}
