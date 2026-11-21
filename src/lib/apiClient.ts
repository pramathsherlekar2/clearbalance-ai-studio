import { auth } from './firebase';

export class ApiError extends Error {
  status: number;
  retryable: boolean;

  constructor(message: string, status: number) {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.retryable = status === 503 || status === 429 || status === 408 || status >= 500;
  }
}

export async function apiPost<TResponse>(
  endpoint: string,
  body: unknown,
  options?: { signal?: AbortSignal; timeoutMs?: number }
): Promise<TResponse> {
  const user = auth.currentUser;
  if (!user) {
    throw new ApiError('You must be signed in to use AI features.', 401);
  }
  const token = await user.getIdToken();

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? 30000;
  const timer = setTimeout(() => controller.abort(), timeoutMs);

  const forwardAbort = () => controller.abort();
  if (options?.signal) {
    if (options.signal.aborted) {
      clearTimeout(timer);
      throw new DOMException('Request aborted', 'AbortError');
    }
    options.signal.addEventListener('abort', forwardAbort, { once: true });
  }

  try {
    const res = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${token}`,
      },
      body: JSON.stringify(body),
      signal: controller.signal,
    });

    const data = (await res.json().catch(() => ({}))) as { error?: string } & TResponse;
    if (!res.ok) {
      const msg =
        data.error ||
        (res.status === 503
          ? 'The AI service is temporarily unavailable (HTTP 503). Please try again in a moment.'
          : res.status === 404
            ? `Requested AI endpoint or model was not found (HTTP 404).`
            : `Request failed with status ${res.status}`);
      throw new ApiError(msg, res.status);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (options?.signal?.aborted) throw err;
      throw new ApiError('Request timed out while waiting for the AI assistant.', 503);
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Network error reaching the ClearBalance server.',
      503
    );
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', forwardAbort);
  }
}
