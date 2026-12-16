// SVF-R-7/8: the program comments export. The results are the list's own
// (`listed`), so scope, filters and 404/400 are shared. Comments come from the
// SP store's own statement, never the admin one: no assessor is ever read.
// Everything that can fail with a JSON error is settled in `prepare`.
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../../admin-config/admin-config.clock.js';
import {
  FIELD_CATALOG_SOURCE,
  FieldCatalogMissingError,
  type FieldCatalogSource,
} from '../../admin-config/field-config/field-catalog.ports.js';
import type { FieldCatalog } from '../../admin-config/field-config/field-config-catalog.js';
import { nowInRome } from '../../admin-config/rome-date.js';
import { fieldLabels } from '../comments-export/comments-export.service.js';
import type {
  ExportCell,
  ExportContext,
} from '../comments-export/comments-export.rows.js';
import {
  COMMENTS_EXPORT_STORE,
  type CommentsExportStore,
} from '../comments-export/comments-export.store.js';
import type { SpSessionPrincipal } from './sp-access.store.js';
import { spExportRows } from './sp-export.rows.js';
import { commentsVisibleIn } from './sp-thread.js';
import {
  SpViewService,
  type SpListed,
  type SpResultsFilters,
} from './sp-view.service.js';
import {
  SP_VIEW_STORE,
  type SpExportCommentRecord,
  type SpViewStore,
} from './sp-view.store.js';

/** Results per comment statement (design 7.4). */
export const SP_EXPORT_PAGE_SIZE = 200;

/** A file ready to stream: its name and its rows, read lazily page by page. */
export interface PreparedSpExport {
  fileName: string;
  rows: AsyncIterable<ExportCell[]>;
}

@Injectable()
export class SpCommentsExportService {
  private readonly logger = new Logger('SpCommentsExport');

  constructor(
    @Inject(SpViewService) private readonly sp: SpViewService,
    @Inject(SP_VIEW_STORE) private readonly store: SpViewStore,
    @Inject(COMMENTS_EXPORT_STORE)
    private readonly years: CommentsExportStore,
    @Inject(FIELD_CATALOG_SOURCE) private readonly catalogs: FieldCatalogSource,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /** Scope (404), admin without a program (400) and the catalog (503) fail here, before any byte. */
  async prepare(
    session: SpSessionPrincipal,
    timelineId: number,
    programId: number | undefined,
    filters: SpResultsFilters,
  ): Promise<PreparedSpExport> {
    const listed = await this.sp.listed(
      session,
      timelineId,
      programId,
      filters,
    );
    const year = await this.years.findCycleYear(listed.context.timeline.id);
    const fields = fieldLabels(
      year === null ? null : await this.catalogOf(year),
    );
    const code = listed.program.code.replace(/[^A-Za-z0-9-]/g, '-');
    const day = nowInRome(this.clock()).slice(0, 10);
    return {
      fileName: `sp-qa-comments-${code}-timeline-${listed.context.timeline.id}-${day}.xlsx`,
      rows: this.rows(listed, fields),
    };
  }

  private async *rows(
    { program, context, items }: SpListed,
    fields: ExportContext['fields'],
  ): AsyncGenerator<ExportCell[]> {
    const started = Date.now();
    const position = context.assessmentStepPosition;
    // JD-6: no statement before the programs step starts or without an assessors' step.
    const visible = commentsVisibleIn(context.stepState);
    // @akili-spec changes/move-ahead-early-step-two (MAS-R-4, DD-5): while the programs
    // step is `upcoming`, a result moved ahead early already shows its comments in the
    // list and the detail, so the export reads them too, for those rows only. The list
    // counts comments of a row only under that same rule, so a count above 0 marks it.
    const movedVisible = !visible && commentsVisibleIn(context.stepState, true);
    const audiences = new Map(
      context.timeline.steps.map((s) => [s.position, s.audience]),
    );
    let count = 0;
    for (let i = 0; i < items.length; i += SP_EXPORT_PAGE_SIZE) {
      const page = items.slice(i, i + SP_EXPORT_PAGE_SIZE);
      // Every round of each listed result: its round-1 and round-2 memberships (Santi, 2026-12-16).
      const codes =
        position === null
          ? []
          : visible
            ? page.map((x) => x.row.resultCode)
            : movedVisible
              ? page.filter((x) => x.record.comments > 0).map((x) => x.row.resultCode)
              : [];
      const records =
        position !== null && codes.length > 0
          ? await this.store.findExportComments(
              context.timeline.id,
              codes,
              position,
            )
          : [];
      const byResult = new Map<number, SpExportCommentRecord[]>();
      for (const record of records) {
        byResult.set(record.resultCode, [
          ...(byResult.get(record.resultCode) ?? []),
          record,
        ]);
      }
      for (const { row } of page) {
        for (const cells of spExportRows(
          row,
          byResult.get(row.resultCode) ?? [],
          fields,
          audiences,
        )) {
          count++;
          yield cells;
        }
      }
    }
    // Ids and counts only: never a title, a comment or a name.
    this.logger.log(
      JSON.stringify({
        event: 'sp_comments_export',
        timelineId: context.timeline.id,
        programId: program.id,
        results: items.length,
        rows: count,
        ms: Date.now() - started,
      }),
    );
  }

  /** No catalog for the year keeps the field keys as labels (as the admin export does). */
  private async catalogOf(year: number): Promise<FieldCatalog | null> {
    try {
      return await this.catalogs.forYear(year);
    } catch (error) {
      if (error instanceof FieldCatalogMissingError) return null;
      throw error;
    }
  }
}
