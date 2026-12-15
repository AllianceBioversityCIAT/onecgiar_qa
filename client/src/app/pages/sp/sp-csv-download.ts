import { DOCUMENT } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SpApi } from '../../core/api/sp-api';
import { fileNameFrom, saveBlob } from '../../core/http/save-file';

export { fileNameFrom } from '../../core/http/save-file';

/**
 * "Export comments" of the SP view: the CSV comes through the SP client (it needs the bearer, so a
 * plain link cannot fetch it), then the browser saves it through a short-lived object URL.
 * Reporting's iframe must allow downloads (contract § 3).
 */
@Service()
export class SpCsvDownload {
  private readonly api = inject(SpApi);
  private readonly document = inject(DOCUMENT);

  /** Resolves when the file was handed to the browser; rejects with an `ApiError`. */
  async download(timelineId: number, resultCode: number, programId: number | null): Promise<void> {
    const response: HttpResponse<Blob> = await firstValueFrom(this.api.commentsCsv(timelineId, resultCode, programId));
    const blob = response.body ?? new Blob([], { type: 'text/csv' });
    const name = fileNameFrom(response.headers.get('Content-Disposition'), `result-${resultCode}-qa-comments.csv`);
    saveBlob(this.document, blob, name);
  }
}
