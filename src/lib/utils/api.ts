export function getApiErrorMessage(
  response: { status?: number } | null | undefined,
  data: any,
  fallback: string
): string {
  const status = response?.status;
  const retryAfter = data?.retryAfter;

  if (status === 429) {
    if (typeof retryAfter === 'number' && Number.isFinite(retryAfter) && retryAfter > 0) {
      const seconds = Math.ceil(retryAfter);
      return `Too many requests. Please wait ${seconds}s and try again.`;
    }
    return 'Too many requests. Please wait a moment and try again.';
  }

  const message =
    data?.error?.message ||
    (typeof data?.error === 'string' ? data.error : null) ||
    data?.message ||
    fallback;

  return typeof message === 'string' && message.trim() ? message : fallback;
}
