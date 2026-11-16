import { invalidateCapabilities } from '../../shared/hooks/useCapabilities';

/** POST/GET (or DELETE) a setup endpoint with the session token; throws the server's own error text. */
export async function setupRequest<T>(path: string, body?: unknown, method?: 'DELETE'): Promise<T> {
  const token = localStorage.getItem('authToken');
  const response = await fetch(`/api/setup${path}`, {
    method: method ?? (body === undefined ? 'GET' : 'POST'),
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
    body: body === undefined ? undefined : JSON.stringify(body),
  });
  const data = await response.json().catch(() => ({}));
  if (!response.ok) {
    throw new Error((data as { error?: string }).error || `Request failed (${response.status})`);
  }
  // A setup step may have just stored an integration key.
  if (body !== undefined || method) invalidateCapabilities();
  return data as T;
}
