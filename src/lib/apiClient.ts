import { auth } from './firebase';

export type ApiErrorOrigin =
  | 'client_timeout'
  | 'backend_timeout'
  | 'gemini_rate_limit'
  | 'gemini_unavailable'
  | 'gemini_error'
  | 'network'
  | 'server';

export class ApiError extends Error {
  status: number;
  retryable: boolean;
  origin: ApiErrorOrigin;

  constructor(message: string, status: number, origin: ApiErrorOrigin = 'server') {
    super(message);
    this.name = 'ApiError';
    this.status = status;
    this.origin = origin;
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
    throw new ApiError('You must be signed in to use AI features.', 401, 'server');
  }
  const token = await user.getIdToken();

  const controller = new AbortController();
  const timeoutMs = options?.timeoutMs ?? 35000;
  let clientTimedOut = false;
  const timer = setTimeout(() => {
    clientTimedOut = true;
    controller.abort();
  }, timeoutMs);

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

    const data = (await res.json().catch(() => ({}))) as {
      error?: string;
      origin?: ApiErrorOrigin;
    } & TResponse;
    if (!res.ok) {
      const origin: ApiErrorOrigin =
        data.origin ??
        (res.status === 429
          ? 'gemini_rate_limit'
          : res.status === 503
            ? 'gemini_unavailable'
            : 'server');
      const msg =
        data.error ||
        (res.status === 503
          ? 'The AI service is temporarily unavailable (HTTP 503). Please try again in a moment.'
          : res.status === 404
            ? 'Requested AI endpoint or model was not found (HTTP 404).'
            : `Request failed with status ${res.status}`);
      throw new ApiError(msg, res.status, origin);
    }
    return data;
  } catch (err) {
    if (err instanceof ApiError) throw err;
    if (err instanceof DOMException && err.name === 'AbortError') {
      if (options?.signal?.aborted && !clientTimedOut) throw err;
      throw new ApiError(
        `Client request timed out after ${Math.round(timeoutMs / 1000)}s while waiting for server OCR response. Click Retry to try again.`,
        503,
        'client_timeout'
      );
    }
    throw new ApiError(
      err instanceof Error ? err.message : 'Network error reaching the ClearBalance server.',
      503,
      'network'
    );
  } finally {
    clearTimeout(timer);
    options?.signal?.removeEventListener('abort', forwardAbort);
  }
}
