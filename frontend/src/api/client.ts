const API_BASE_URL = import.meta.env.VITE_API_BASE_URL || '';

let tokenGetter: (() => Promise<string | null>) | null = null;

/** Register the function that retrieves the current JWT token */
export function setTokenGetter(getter: () => Promise<string | null>) {
  tokenGetter = getter;
}

interface RequestOptions extends Omit<RequestInit, 'body'> {
  body?: unknown;
}

/**
 * Fetch wrapper that injects the JWT Authorization header and
 * prepends the API base URL to all requests.
 */
export async function apiClient<T = unknown>(
  path: string,
  options: RequestOptions = {},
): Promise<{ data: T; status: number }> {
  const { body, headers: extraHeaders, ...rest } = options;

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...(extraHeaders as Record<string, string>),
  };

  if (tokenGetter) {
    const token = await tokenGetter();
    if (token) {
      headers['Authorization'] = `Bearer ${token}`;
    }
  }

  const res = await fetch(`${API_BASE_URL}${path}`, {
    ...rest,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });

  // Try to parse JSON; fall back to null for empty bodies
  let data: T;
  const text = await res.text();
  try {
    data = text ? JSON.parse(text) : (null as T);
  } catch {
    data = text as unknown as T;
  }

  if (!res.ok) {
    const error = new Error(
      (data as { message?: string })?.message || `Request failed: ${res.status}`,
    );
    (error as { status?: number }).status = res.status;
    (error as { data?: unknown }).data = data;
    throw error;
  }

  return { data, status: res.status };
}
