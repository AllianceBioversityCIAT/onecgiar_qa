import { DOCUMENT } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { AssessmentApi } from '../../../core/api/assessment-api';
import { CommentsExportQuery } from '../../../core/api/assessment.models';
import { fileNameFrom, saveBlob } from '../../../core/http/save-file';

const XLSX = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * F-061: "Export comments" of a timeline (Admin). The .xlsx comes through the API client (it needs the bearer, so a
 * plain link cannot fetch it) and the browser saves it under the name the server sent.
 */
@Service()
export class CommentsExportDownload {
  private readonly api = inject(AssessmentApi);
  private readonly document = inject(DOCUMENT);

  /** Resolves when the file was handed to the browser; rejects with an `ApiError`. */
  async download(timelineId: number, query: CommentsExportQuery): Promise<void> {
    const response: HttpResponse<Blob> = await firstValueFrom(this.api.commentsExport(timelineId, query));
    const blob = response.body ?? new Blob([], { type: XLSX });
    const name = fileNameFrom(response.headers.get('Content-Disposition'), `qa-comments-timeline-${timelineId}.xlsx`);
    saveBlob(this.document, blob, name);
  }
}
