/**
 * Hosting/Spark capability guard for Express backend routes (/api/*).
 *
 * On classic static Firebase Hosting (Spark plan), server.ts routes are not
 * deployed and the SPA rewrite returns index.html (HTTP 200 HTML) for /api/*.
 * Set VITE_ENABLE_SERVER_API=true only when a matching backend server is live.
 */

export const SERVER_API_UNAVAILABLE = 'SERVER_API_UNAVAILABLE' as const;

export const SERVER_API_UNAVAILABLE_MESSAGE =
  'Unavailable on static Firebase Hosting; requires backend deployment.';

export const VITE_ENABLE_SERVER_API: boolean =
  String((import.meta as any).env?.VITE_ENABLE_SERVER_API ?? 'false')
    .trim()
    .toLowerCase() === 'true';

export function isServerApiEnabled(): boolean {
  return VITE_ENABLE_SERVER_API;
}

export class ServerApiUnavailableError extends Error {
  readonly code = SERVER_API_UNAVAILABLE;

  constructor(message: string = SERVER_API_UNAVAILABLE_MESSAGE) {
    super(message);
    this.name = 'ServerApiUnavailableError';
  }
}

export function isServerApiUnavailableError(
  error: unknown
): error is ServerApiUnavailableError {
  if (error instanceof ServerApiUnavailableError) return true;
  return (
    typeof error === 'object' &&
    error !== null &&
    (error as { code?: unknown }).code === SERVER_API_UNAVAILABLE
  );
}

/**
 * Shared fetch wrapper for /api/* routes served by server.ts.
 * Short-circuits with ServerApiUnavailableError when static Hosting mode is
 * active or when an SPA catch-all rewrite unexpectedly responds with HTML.
 */
export async function apiFetch(
  input: string,
  init?: RequestInit
): Promise<Response> {
  if (!isServerApiEnabled()) {
    throw new ServerApiUnavailableError();
  }

  const response = await fetch(input, init);
  const contentType = response.headers.get('content-type') || '';
  if (
    input.startsWith('/api/') &&
    contentType.toLowerCase().includes('text/html')
  ) {
    throw new ServerApiUnavailableError();
  }

  return response;
}
