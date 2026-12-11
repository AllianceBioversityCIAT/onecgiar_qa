import { HttpErrorResponse } from '@angular/common/http';
import { ApiError, toApiError } from './api-envelope';

/** A `blob` request gets its error body as a Blob: read it so the envelope (code, message) is kept. */
export async function blobError(error: unknown): Promise<ApiError> {
  if (error instanceof HttpErrorResponse && error.error instanceof Blob) {
    try {
      const body: unknown = JSON.parse(await error.error.text());
      return toApiError(
        new HttpErrorResponse({ error: body, status: error.status, statusText: error.statusText, headers: error.headers, url: error.url ?? undefined }),
      );
    } catch {
      return toApiError(error);
    }
  }
  return toApiError(error);
}
