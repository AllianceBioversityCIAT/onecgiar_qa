import { DOCUMENT } from '@angular/common';
import { HttpResponse } from '@angular/common/http';
import { Service, inject } from '@angular/core';
import { firstValueFrom } from 'rxjs';
import { SpApi } from '../../core/api/sp-api';
import { SpResultsQuery } from '../../core/api/sp.models';
import { fileNameFrom, saveBlob } from '../../core/http/save-file';

const XLSX_TYPE = 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet';

/**
 * "Export all comments" of the SP view (QA-24): the program's comments of the timeline as one .xlsx. Same way as
 * `SpCsvDownload`: the file comes through the SP client (it needs the bearer), then the browser saves it.
 */
@Service()
export class SpXlsxDownload {
  private readonly api = inject(SpApi);
  private readonly document = inject(DOCUMENT);

  /** Resolves when the file was handed to the browser; rejects when the server or the network fails. */
  async download(timelineId: number, query: SpResultsQuery): Promise<void> {
    const response: HttpResponse<Blob> = await firstValueFrom(this.api.programCommentsXlsx(timelineId, query));
    const blob = response.body ?? new Blob([], { type: XLSX_TYPE });
    const name = fileNameFrom(response.headers.get('Content-Disposition'), `sp-qa-comments-timeline-${timelineId}.xlsx`);
    saveBlob(this.document, blob, name);
  }
}
