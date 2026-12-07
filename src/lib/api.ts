/**
 * Calls one of our own JSON routes from the browser. Never throws: the
 * caller gets the data or an error code it can show a sentence for.
 */
export type ApiResult<T> = ({ ok: true } & T) | { ok: false; error: string };

export async function api<T = Record<string, never>>(
  method: "GET" | "POST" | "PUT" | "PATCH" | "DELETE",
  path: string,
  body?: unknown,
): Promise<ApiResult<T>> {
  try {
    const response = await fetch(path, {
      method,
      ...(method === "GET"
        ? { cache: "no-store" as const }
        : { headers: { "content-type": "application/json" }, body: JSON.stringify(body ?? {}) }),
    });
    const data: unknown = await response.json().catch(() => null);
    if (response.ok && typeof data === "object" && data !== null) return data as ApiResult<T>;
    const error =
      typeof data === "object" && data !== null && typeof (data as { error?: unknown }).error === "string"
        ? (data as { error: string }).error
        : "server";
    return { ok: false, error };
  } catch {
    return { ok: false, error: "network" };
  }
}
