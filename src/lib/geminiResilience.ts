export interface RetryAttemptContext {
  model: string;
  attemptForModel: number;
  totalAttempt: number;
  signal: AbortSignal;
}

export interface ResilienceOptions<T> {
  models: string[];
  maxAttemptsPerModel?: number;
  baseDelayMs?: number;
  maxDelayMs?: number;
  timeoutMs?: number;
  totalBudgetMs?: number;
  sleepFn?: (ms: number) => Promise<void>;
  jitterFn?: () => number;
  isRetryableError: (err: unknown) => {
    retryable: boolean;
    status: number;
    message: string;
    isTimeout?: boolean;
    shouldSwitchModelImmediately?: boolean;
  };
  runAttempt: (ctx: RetryAttemptContext) => Promise<T>;
  onAttemptLog?: (info: {
    model: string;
    attemptForModel: number;
    totalAttempt: number;
    outcome: 'success' | 'retry' | 'fallback' | 'fail';
    status?: number;
    delayMs?: number;
    latencyMs: number;
  }) => void;
}

export interface ResilienceResult<T> {
  value: T;
  modelUsed: string;
  totalAttempts: number;
  usedFallbackModel: boolean;
}

export class ResilienceExhaustedError extends Error {
  status: number;
  attempts: number;
  modelsTried: string[];
  origin: 'backend_timeout' | 'gemini_rate_limit' | 'gemini_unavailable' | 'gemini_error';

  constructor(
    message: string,
    status: number,
    attempts: number,
    modelsTried: string[],
    origin: 'backend_timeout' | 'gemini_rate_limit' | 'gemini_unavailable' | 'gemini_error'
  ) {
    super(message);
    this.name = 'ResilienceExhaustedError';
    this.status = status;
    this.attempts = attempts;
    this.modelsTried = modelsTried;
    this.origin = origin;
  }
}

export function computeExponentialBackoffMs(
  attemptIndex: number,
  baseDelayMs = 850,
  maxDelayMs = 8000,
  jitterFn: () => number = Math.random
): number {
  const exp = baseDelayMs * Math.pow(2, Math.max(0, attemptIndex));
  const jitter = Math.round(Math.max(0, Math.min(1, jitterFn())) * 350);
  return Math.min(maxDelayMs, exp + jitter);
}

const defaultSleep = (ms: number) => new Promise<void>((resolve) => setTimeout(resolve, ms));

export async function executeWithRetryAndFallback<T>(
  options: ResilienceOptions<T>
): Promise<ResilienceResult<T>> {
  const uniqueModels = Array.from(new Set(options.models.filter(Boolean)));
  const maxAttemptsPerModel = Math.max(1, options.maxAttemptsPerModel ?? 2);
  const baseDelayMs = options.baseDelayMs ?? 850;
  const maxDelayMs = options.maxDelayMs ?? 8000;
  const perAttemptTimeoutMs = options.timeoutMs ?? 28000;
  const totalBudgetMs = options.totalBudgetMs ?? 105000;
  const sleepFn = options.sleepFn ?? defaultSleep;
  const jitterFn = options.jitterFn ?? Math.random;

  const startedAt = Date.now();
  let totalAttempt = 0;
  const modelsTried: string[] = [];
  let lastErrorInfo: {
    status: number;
    message: string;
    isTimeout?: boolean;
  } | null = null;

  for (let modelIdx = 0; modelIdx < uniqueModels.length; modelIdx++) {
    const model = uniqueModels[modelIdx];
    modelsTried.push(model);
    const hasNextModel = modelIdx < uniqueModels.length - 1;

    for (let attempt = 0; attempt < maxAttemptsPerModel; attempt++) {
      const elapsed = Date.now() - startedAt;
      const remainingBudget = totalBudgetMs - elapsed;
      if (remainingBudget <= 1000) {
        break;
      }

      totalAttempt += 1;
      const attemptTimeout = Math.min(perAttemptTimeoutMs, Math.max(1000, remainingBudget - 250));
      const controller = new AbortController();
      const attemptStart = Date.now();
      let timer: ReturnType<typeof setTimeout> | null = null;
      let timedOut = false;

      try {
        const timeoutPromise = new Promise<never>((_, reject) => {
          timer = setTimeout(() => {
            timedOut = true;
            controller.abort();
            reject(
              Object.assign(new Error(`Gemini request timed out after ${Math.round(attemptTimeout / 1000)}s (HTTP 503).`), {
                status: 503,
                isTimeout: true,
              })
            );
          }, attemptTimeout);
        });

        const value = await Promise.race([
          options.runAttempt({
            model,
            attemptForModel: attempt + 1,
            totalAttempt,
            signal: controller.signal,
          }),
          timeoutPromise,
        ]);

        if (timer) clearTimeout(timer);
        options.onAttemptLog?.({
          model,
          attemptForModel: attempt + 1,
          totalAttempt,
          outcome: 'success',
          latencyMs: Date.now() - attemptStart,
        });

        return {
          value,
          modelUsed: model,
          totalAttempts: totalAttempt,
          usedFallbackModel: modelIdx > 0,
        };
      } catch (err) {
        if (timer) clearTimeout(timer);
        const parsed = options.isRetryableError(err);
        const isTimeoutError = Boolean(timedOut || parsed.isTimeout);
        lastErrorInfo = {
          status: parsed.status,
          message: parsed.message,
          isTimeout: isTimeoutError,
        };

        // 404 or model-specific failure: jump directly to fallback model if available
        if (parsed.status === 404 || parsed.shouldSwitchModelImmediately) {
          options.onAttemptLog?.({
            model,
            attemptForModel: attempt + 1,
            totalAttempt,
            outcome: hasNextModel ? 'fallback' : 'fail',
            status: parsed.status,
            latencyMs: Date.now() - attemptStart,
          });
          break;
        }

        // Non-retryable error (400, 401, 403, etc.): stop immediately
        if (!parsed.retryable) {
          options.onAttemptLog?.({
            model,
            attemptForModel: attempt + 1,
            totalAttempt,
            outcome: 'fail',
            status: parsed.status,
            latencyMs: Date.now() - attemptStart,
          });
          throw new ResilienceExhaustedError(
            parsed.message,
            parsed.status,
            totalAttempt,
            modelsTried,
            'gemini_error'
          );
        }

        // If the primary model timed out on a heavy multimodal payload and we have a faster fallback model,
        // switch straight to the fallback model rather than timing out again on the primary model.
        if (isTimeoutError && hasNextModel) {
          options.onAttemptLog?.({
            model,
            attemptForModel: attempt + 1,
            totalAttempt,
            outcome: 'fallback',
            status: parsed.status,
            latencyMs: Date.now() - attemptStart,
          });
          break;
        }

        const hasMoreAttemptsOnCurrent = attempt < maxAttemptsPerModel - 1;
        const canContinue = hasMoreAttemptsOnCurrent || hasNextModel;
        if (!canContinue) {
          options.onAttemptLog?.({
            model,
            attemptForModel: attempt + 1,
            totalAttempt,
            outcome: 'fail',
            status: parsed.status,
            latencyMs: Date.now() - attemptStart,
          });
          break;
        }

        const delayMs = computeExponentialBackoffMs(attempt, baseDelayMs, maxDelayMs, jitterFn);
        const budgetLeftAfterDelay = totalBudgetMs - (Date.now() - startedAt) - delayMs;
        if (budgetLeftAfterDelay <= 1500) {
          options.onAttemptLog?.({
            model,
            attemptForModel: attempt + 1,
            totalAttempt,
            outcome: 'fail',
            status: parsed.status,
            latencyMs: Date.now() - attemptStart,
          });
          break;
        }

        options.onAttemptLog?.({
          model,
          attemptForModel: attempt + 1,
          totalAttempt,
          outcome: hasMoreAttemptsOnCurrent ? 'retry' : 'fallback',
          status: parsed.status,
          delayMs,
          latencyMs: Date.now() - attemptStart,
        });
        await sleepFn(delayMs);
      }
    }
  }

  const finalStatus = lastErrorInfo?.status ?? 503;
  const origin: ResilienceExhaustedError['origin'] = lastErrorInfo?.isTimeout
    ? 'backend_timeout'
    : finalStatus === 429
      ? 'gemini_rate_limit'
      : finalStatus === 503
        ? 'gemini_unavailable'
        : 'gemini_error';

  const fallbackMessage =
    origin === 'backend_timeout'
      ? 'OCR processing timed out across primary and fallback Gemini models. Your uploaded image has been preserved — please retry or upload a cropped/compressed screenshot.'
      : origin === 'gemini_rate_limit'
        ? 'AI service rate limit (HTTP 429) persisted across retries. Please wait a few seconds and click Retry.'
        : lastErrorInfo?.message || 'AI service is temporarily unavailable (HTTP 503). Please retry.';

  throw new ResilienceExhaustedError(
    fallbackMessage,
    finalStatus,
    totalAttempt,
    modelsTried,
    origin
  );
}
