// F-061: the timeline comments export (Admin). It reads the worklist page by
// page through `WorklistService.list` (so the rows, the scope, the QA status and
// "Assessed by" are exactly what Results shows with the same filters) and, per
// page, ONE statement of comments. Everything that can fail with a clean JSON
// error (permission, timeline, first page, catalog) is settled in `prepare`,
// before the controller sends a single byte of the file.
import { Inject, Injectable, Logger } from '@nestjs/common';
import {
  ADMIN_CONFIG_CLOCK,
  type AdminConfigClock,
} from '../../admin-config/admin-config.clock.js';
import { TimelineNotFoundError } from '../../admin-config/admin-config.errors.js';
import {
  FIELD_CATALOG_SOURCE,
  FieldCatalogMissingError,
  type FieldCatalogSource,
} from '../../admin-config/field-config/field-catalog.ports.js';
import type { FieldCatalog } from '../../admin-config/field-config/field-config-catalog.js';
import { nowInRome } from '../../admin-config/rome-date.js';
import { PermissionDeniedError } from '../../auth/guards/permission.guard.js';
import { AuthorizationService } from '../../users/authorization.service.js';
import type { AuthenticatedUser } from '../../users/current-user.cache.js';
import { Permission } from '../../users/permissions.js';
import type { QaStatus } from '../qa-status.js';
import {
  MAX_WORKLIST_LIMIT,
  WorklistService,
  type WorklistPage,
  type WorklistQuery,
} from '../worklist.service.js';
import { WORKLIST_STORE, type WorklistStore } from '../worklist.store.js';
import {
  commentsExportFileName,
  rowsFor,
  type CommentExportRecord,
  type ExportCell,
  type ExportContext,
} from './comments-export.rows.js';
import {
  COMMENTS_EXPORT_STORE,
  type CommentsExportFilter,
  type CommentsExportStore,
} from './comments-export.store.js';

export interface CommentsExportQuery {
  /** A step POSITION of the timeline, 1..5. Absent = every step. */
  step?: number;
  /** Withdrawn and deleted comments too. Default false. */
  includeDeleted?: boolean;
  statuses?: readonly QaStatus[];
  programIds?: readonly number[];
  resultTypeKeys?: readonly string[];
}

/** A file ready to stream: its name and its rows, read lazily page by page. */
export interface PreparedCommentsExport {
  fileName: string;
  rows: AsyncIterable<ExportCell[]>;
}

@Injectable()
export class CommentsExportService {
  private readonly logger = new Logger('CommentsExport');

  constructor(
    @Inject(WorklistService) private readonly worklist: WorklistService,
    @Inject(WORKLIST_STORE) private readonly timelines: WorklistStore,
    @Inject(COMMENTS_EXPORT_STORE) private readonly store: CommentsExportStore,
    @Inject(FIELD_CATALOG_SOURCE) private readonly catalogs: FieldCatalogSource,
    @Inject(AuthorizationService)
    private readonly authorization: AuthorizationService,
    @Inject(ADMIN_CONFIG_CLOCK) private readonly clock: AdminConfigClock,
  ) {}

  /**
   * Admin only (the route guard says so too). 404 `TIMELINES_NOT_FOUND` for a
   * timeline that is not in the active cycle; 503 when the catalog of Reporting
   * cannot be read. A cycle year Reporting has no catalog for keeps the field
   * keys as labels instead of failing.
   */
  async prepare(
    user: AuthenticatedUser,
    timelineId: number,
    query: CommentsExportQuery = {},
  ): Promise<PreparedCommentsExport> {
    if (!this.authorization.can(user, Permission.ADMIN_ACCESS)) {
      throw new PermissionDeniedError();
    }
    const base: WorklistQuery = {
      statuses: query.statuses,
      programIds: query.programIds,
      resultTypeKeys: query.resultTypeKeys,
      sort: 'code',
      dir: 'asc',
      limit: MAX_WORKLIST_LIMIT,
    };
    const first = await this.worklist.list(user, timelineId, base);
    const [timeline] = await this.timelines.findTimelines(user.id, timelineId);
    if (timeline === undefined) throw new TimelineNotFoundError(timelineId);
    const year = await this.store.findCycleYear(timelineId);
    const catalog = year === null ? null : await this.catalogOf(year);
    const context: ExportContext = {
      timelineName: timeline.name,
      stepNames: new Map(timeline.steps.map((s) => [s.position, s.name])),
      fields: fieldLabels(catalog),
    };
    const filter: CommentsExportFilter = {
      ...stepFilter(timeline.steps, query.step),
      includeDeleted: query.includeDeleted ?? false,
    };
    const day = nowInRome(this.clock()).slice(0, 10);
    return {
      fileName: commentsExportFileName(timelineId, day),
      rows: this.rows(user, timelineId, base, first, filter, context),
    };
  }

  /** The sheet rows, one worklist page and one comment statement at a time. */
  private async *rows(
    user: AuthenticatedUser,
    timelineId: number,
    base: WorklistQuery,
    first: WorklistPage,
    filter: CommentsExportFilter,
    context: ExportContext,
  ): AsyncGenerator<ExportCell[]> {
    const started = Date.now();
    let page = first;
    let pages = 0;
    let rows = 0;
    for (;;) {
      pages++;
      const ids = page.rows.map((row) => row.membershipId);
      const records =
        ids.length === 0 ? [] : await this.store.findRows(ids, filter);
      const byMembership = new Map<number, CommentExportRecord[]>();
      for (const record of records) {
        const list = byMembership.get(record.membershipId) ?? [];
        list.push(record);
        byMembership.set(record.membershipId, list);
      }
      for (const row of page.rows) {
        for (const cells of rowsFor(
          row,
          byMembership.get(row.membershipId) ?? [],
          context,
        )) {
          rows++;
          yield cells;
        }
      }
      if (page.nextCursor === null) break;
      page = await this.worklist.list(user, timelineId, {
        ...base,
        cursor: page.nextCursor,
      });
    }
    // Ids and counts only: never a title, a comment or a name.
    this.logger.log(
      JSON.stringify({
        event: 'comments_export',
        timelineId,
        userId: user.id,
        pages,
        rows,
        ms: Date.now() - started,
      }),
    );
  }

  private async catalogOf(year: number): Promise<FieldCatalog | null> {
    try {
      return await this.catalogs.forYear(year);
    } catch (error) {
      if (error instanceof FieldCatalogMissingError) return null;
      throw error;
    }
  }
}

/**
 * The asked position as the store reads it. The Programs step is found by its
 * audience (like `sp-view.service.ts`), never assumed at position 2: a timeline
 * may skip it. Programs writes no comments of its own, so it reads the comments
 * of the assessors step (position 1 when the timeline has none) the program saw.
 */
function stepFilter(
  steps: readonly { position: number; audience: string }[],
  position: number | undefined,
): Pick<CommentsExportFilter, 'step' | 'programsView'> {
  if (position === undefined) return {};
  const asked = steps.find((s) => s.position === position);
  if (asked?.audience !== 'programs') return { step: position };
  const assessors = steps.find((s) => s.audience === 'assessors');
  return { step: assessors?.position ?? 1, programsView: true };
}

/** Field key -> label, section label and catalog order; empty without a catalog (the sheet then shows the keys). */
export function fieldLabels(
  catalog: FieldCatalog | null,
): ExportContext['fields'] {
  if (catalog === null) return new Map();
  const sections = new Map(catalog.sections.map((s) => [s.key, s]));
  const sectionOrder = (key: string) =>
    sections.get(key)?.order ?? Number.MAX_SAFE_INTEGER;
  // Section order first, then the field's own order, then its catalog position: the rank is the field's order.
  const ranked = catalog.fields
    .map((field, index) => ({ field, index }))
    .sort(
      (a, b) =>
        sectionOrder(a.field.section) - sectionOrder(b.field.section) ||
        a.field.order - b.field.order ||
        a.index - b.index,
    );
  return new Map(
    ranked.map(({ field }, rank) => [
      field.key,
      {
        label: field.label,
        section: sections.get(field.section)?.label ?? field.section,
        order: rank,
      },
    ]),
  );
}
