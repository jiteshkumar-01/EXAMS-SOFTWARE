export class ApiError extends Error {
  status: number;
  code: string;

  constructor(message: string, status: number, code = 'ERROR') {
    super(message);
    this.status = status;
    this.code = code;
  }
}

let refreshInFlight: Promise<boolean> | null = null;

export async function refreshAuthSession(): Promise<boolean> {
  if (refreshInFlight) return refreshInFlight;

  refreshInFlight = (async () => {
    try {
      const res = await fetch('/api/auth/refresh', {
        method: 'POST',
        credentials: 'include',
        headers: { 'Content-Type': 'application/json' }
      });
      if (!res.ok) return false;
      const json = await res.json().catch(() => null);
      return Boolean(json?.success);
    } catch {
      return false;
    } finally {
      refreshInFlight = null;
    }
  })();

  return refreshInFlight;
}

export async function verifyAndRefreshSession(): Promise<boolean> {
  try {
    const res = await fetch('/api/auth/me', {
      method: 'GET',
      credentials: 'include'
    });
    if (res.ok) return true;
    if (res.status === 401) {
      return await refreshAuthSession();
    }
    return false;
  } catch {
    return false;
  }
}

async function request<T>(url: string, options: RequestInit = {}, allowRetry = true): Promise<T> {
  const isFormData = options.body instanceof FormData;
  const headers: Record<string, string> = {
    ...(options.headers as Record<string, string>)
  };

  if (!isFormData && !headers['Content-Type']) {
    headers['Content-Type'] = 'application/json';
  }

  const res = await fetch(url, {
    ...options,
    headers,
    credentials: 'include'
  });

  const isAuthEndpoint =
    url.startsWith('/api/auth/login') ||
    url.startsWith('/api/auth/register') ||
    url.startsWith('/api/auth/refresh');

  if (res.status === 401 && allowRetry && !isAuthEndpoint) {
    const refreshed = await refreshAuthSession();
    if (refreshed) {
      return request<T>(url, options, false);
    }
    if (typeof window !== 'undefined') {
      window.dispatchEvent(new CustomEvent('auth:session-expired'));
    }
  }

  const contentType = res.headers.get('content-type') || '';
  if (!contentType.includes('application/json')) {
    if (!res.ok) {
      const text = await res.text().catch(() => '');
      throw new ApiError(text.slice(0, 160) || `Request failed (${res.status})`, res.status);
    }
    return undefined as T;
  }

  const json = await res.json();
  if (!res.ok || json.success === false) {
    throw new ApiError(
      json?.error?.message || 'An unexpected error occurred.',
      res.status,
      json?.error?.code || 'ERROR'
    );
  }

  return json.data as T;
}

export const api = {
  get: <T>(url: string) => request<T>(url),
  post: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'POST',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined
    }),
  put: <T>(url: string, body?: unknown) =>
    request<T>(url, {
      method: 'PUT',
      body: body instanceof FormData ? body : body !== undefined ? JSON.stringify(body) : undefined
    }),
  delete: <T>(url: string) => request<T>(url, { method: 'DELETE' })
};
