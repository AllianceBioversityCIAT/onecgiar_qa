import { existsSync, readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { MySqlDialect, getTableConfig } from 'drizzle-orm/mysql-core';
import type { SQL } from 'drizzle-orm';
import * as schema from './index.js';
import {
  aiSuggestionUsage,
  idempotencyKeys,
  roleAssignments,
  roles,
  users,
} from './index.js';

// Schema metadata and the committed migration are checked against the
// requirements (FR-1), not against each other: removing a rule from the
// schema must fail here even after the migration is regenerated.
// Presence is not enforcement (premise P-15): the DB behavior itself is
// settled at the HITL step by running the inserts against a migrated DB.

const migrationsDir = fileURLToPath(
  new URL('../../../../drizzle/', import.meta.url),
);

function uniqueColumnSets(table: Parameters<typeof getTableConfig>[0]) {
  const config = getTableConfig(table);
  return [
    // Column-level `.unique()`
    ...config.columns.filter((c) => c.isUnique).map((c) => [c.name]),
    // Table-level unique constraints and unique indexes
    ...config.uniqueConstraints.map((u) => u.columns.map((c) => c.name)),
    ...config.indexes
      .filter((i) => i.config.unique)
      .map((i) => i.config.columns.map((c) => ('name' in c ? c.name : ''))),
  ];
}

const dialect = new MySqlDialect();
// Renders a CHECK / generated expression exactly as the migration emits it.
const render = (expr: SQL) => dialect.sqlToQuery(expr).sql;
const names = (cols: ReadonlyArray<object>) =>
  cols.map((c) => ('name' in c ? c.name : ''));

describe('users schema', () => {
  it('keeps email unique and cognito_sub unique (nullable until first login)', () => {
    const sets = uniqueColumnSets(users);
    expect(sets).toContainEqual(['email']);
    expect(sets).toContainEqual(['cognito_sub']);
    const columns = getTableConfig(users).columns;
    expect(columns.find((c) => c.name === 'cognito_sub')?.notNull).toBe(false);
    expect(columns.find((c) => c.name === 'email')?.notNull).toBe(true);
  });

  it('adds nickname (varchar(50), nullable, unique), invitation and invited_at (design 5)', () => {
    const config = getTableConfig(users);
    const col = (n: string) => config.columns.find((c) => c.name === n);
    expect(col('nickname')?.getSQLType()).toBe('varchar(50)');
    expect(col('nickname')?.notNull).toBe(false);
    expect(uniqueColumnSets(users)).toContainEqual(['nickname']);
    expect(col('invitation')?.getSQLType()).toBe(
      "enum('none','sent','existing_account')",
    );
    expect(col('invitation')?.notNull).toBe(true);
    expect(col('invitation')?.default).toBe('none');
    expect(col('invited_at')?.getSQLType()).toBe('datetime');
    expect(col('invited_at')?.notNull).toBe(false);
  });

  it('declares the lowercase email CHECK', () => {
    expect(getTableConfig(users).checks.map((c) => c.name)).toContain(
      'chk_users_email_lowercase',
    );
  });
});

describe('roles schema', () => {
  it('keeps code unique', () => {
    expect(uniqueColumnSets(roles)).toContainEqual(['code']);
  });
});

describe('role_assignments schema', () => {
  const config = getTableConfig(roleAssignments);

  it('declares active_key as a stored generated column', () => {
    const activeKey = config.columns.find((c) => c.name === 'active_key');
    expect(activeKey?.generated).toBeDefined();
    expect(activeKey?.generated?.mode).toBe('stored');
  });

  it('has a unique index on active_key only', () => {
    expect(uniqueColumnSets(roleAssignments)).toContainEqual(['active_key']);
  });

  it('indexes (user_id, is_active)', () => {
    const names = config.indexes.map((i) => [
      i.config.name,
      i.config.columns.map((c) => ('name' in c ? c.name : '')),
    ]);
    expect(names).toContainEqual([
      'idx_role_assignments_user_active',
      ['user_id', 'is_active'],
    ]);
  });

  it('declares the single-scope and revocation CHECKs', () => {
    expect(config.checks.map((c) => c.name)).toEqual(
      expect.arrayContaining([
        'chk_role_assignments_one_scope',
        'chk_role_assignments_revocation',
      ]),
    );
  });

  it('references users for user, creator and revoker, and roles for the role', () => {
    const targets = config.foreignKeys.map((fk) => {
      const ref = fk.reference();
      return [
        ref.columns.map((c) => c.name)[0],
        getTableConfig(ref.foreignTable).name,
      ];
    });
    expect(targets).toEqual(
      expect.arrayContaining([
        ['user_id', 'users'],
        ['role_id', 'roles'],
        ['created_by', 'users'],
        ['revoked_by', 'users'],
      ]),
    );
  });
});

describe('user_programs schema', () => {
  it('exists with the composite primary key (user_id, program_id) and a users FK', () => {
    expect(schema.userPrograms).toBeDefined();
    const config = getTableConfig(schema.userPrograms);
    expect(config.name).toBe('user_programs');
    expect(config.primaryKeys).toHaveLength(1);
    expect(names(config.primaryKeys[0].columns)).toEqual([
      'user_id',
      'program_id',
    ]);
    expect(
      config.foreignKeys.map((fk) => fk.reference().columns[0].name),
    ).toEqual(['user_id']);
  });
});

describe('user_program_exclusions schema', () => {
  const get = () => {
    expect(schema.userProgramExclusions).toBeDefined();
    return getTableConfig(schema.userProgramExclusions);
  };
  const check = (name: string) => {
    const found = get().checks.find((c) => c.name === name);
    expect(found, `CHECK ${name}`).toBeDefined();
    return render(found!.value);
  };

  it('exists with origin, status and the ended_* history columns', () => {
    expect(schema.userProgramExclusions).toBeDefined();
    const cols = Object.fromEntries(get().columns.map((c) => [c.name, c]));
    expect(cols['origin'].getSQLType()).toBe("enum('manual','reporting')");
    expect(cols['status'].getSQLType()).toBe(
      "enum('active','removed','dismissed')",
    );
    expect(cols['status'].default).toBe('active');
    expect(cols['reason'].getSQLType()).toBe('varchar(500)');
    expect(cols['reporting_role'].getSQLType()).toBe('varchar(100)');
    expect(cols['reporting_role'].notNull).toBe(false);
    expect(cols['created_by'].notNull).toBe(false);
    for (const n of ['ended_at', 'ended_by', 'end_reason']) {
      expect(cols[n]?.notNull, n).toBe(false);
    }
  });

  it('declares active_key as a stored generated column that depends on status', () => {
    const activeKey = get().columns.find((c) => c.name === 'active_key');
    expect(activeKey?.generated?.mode).toBe('stored');
    const expr = render(activeKey!.generated!.as as SQL);
    expect(expr).toContain("`status` = 'active'");
    expect(expr).toContain('`user_id`');
    expect(expr).toContain('`program_id`');
    expect(expr).toContain('NULL');
  });

  it('has a unique index on active_key only', () => {
    expect(uniqueColumnSets(schema.userProgramExclusions)).toContainEqual([
      'active_key',
    ]);
  });

  it('references users for user, creator and ender', () => {
    const targets = get().foreignKeys.map((fk) => {
      const ref = fk.reference();
      return [ref.columns[0].name, getTableConfig(ref.foreignTable).name];
    });
    expect(targets).toEqual(
      expect.arrayContaining([
        ['user_id', 'users'],
        ['created_by', 'users'],
        ['ended_by', 'users'],
      ]),
    );
  });

  it('CHECK: a manual exclusion requires a non-empty reason', () => {
    const expr = check('chk_user_program_exclusions_manual_reason');
    expect(expr).toContain("`origin` <> 'manual'");
    expect(expr).toContain('`reason` IS NOT NULL');
    expect(expr).toMatch(/TRIM\(`reason`\) <> ''/);
  });

  it('CHECK: dismissed requires origin reporting and a non-empty end_reason', () => {
    const expr = check('chk_user_program_exclusions_dismissed');
    expect(expr).toContain("`status` <> 'dismissed'");
    expect(expr).toContain("`origin` = 'reporting'");
    expect(expr).toContain('`end_reason` IS NOT NULL');
    expect(expr).toMatch(/TRIM\(`end_reason`\) <> ''/);
  });

  it('CHECK: ended fields are set if and only if the status is not active', () => {
    const expr = check('chk_user_program_exclusions_ended');
    expect(expr).toContain(
      "`status` = 'active' AND `ended_at` IS NULL AND `ended_by` IS NULL AND `end_reason` IS NULL",
    );
    // ended_at is mandatory once ended; ended_by is mandatory too, except for
    // a system end: origin reporting AND status removed (DD-12).
    expect(expr).toContain(
      "`status` <> 'active' AND `ended_at` IS NOT NULL AND (`ended_by` IS NOT NULL OR (`origin` = 'reporting' AND `status` = 'removed'))",
    );
    // A NULL ended_by must never be allowed outside that one exception.
    expect(expr.match(/`ended_by` IS NULL/g)).toHaveLength(1);
    expect(expr).not.toMatch(/`ended_by` IS NOT NULL OR `origin`/);
    expect(expr).not.toContain("`origin` = 'manual'");
    expect(expr).not.toContain("`status` = 'dismissed'");
  });
});

describe('user_audit_events schema', () => {
  const get = () => {
    expect(schema.userAuditEvents).toBeDefined();
    return getTableConfig(schema.userAuditEvents);
  };

  it('stores who, what, when and before/after, and nothing mutable', () => {
    expect(schema.userAuditEvents).toBeDefined();
    const cols = Object.fromEntries(get().columns.map((c) => [c.name, c]));
    // Append-only: no updated_at / ended_* / revoked_* columns to mutate.
    expect(Object.keys(cols).sort()).toEqual(
      [
        'action',
        'actor_id',
        'changes',
        'created_at',
        'id',
        'request_id',
        'user_id',
      ].sort(),
    );
    expect(cols['changes'].getSQLType()).toBe('json');
    expect(cols['changes'].notNull).toBe(true);
    expect(cols['user_id'].notNull).toBe(true);
    expect(cols['actor_id'].notNull).toBe(true);
    expect(cols['created_at'].notNull).toBe(true);
    expect(cols['request_id'].notNull).toBe(false);
    expect(cols['action'].getSQLType()).toMatch(/^enum\(/);
  });

  it('covers every audited change of FR-13', () => {
    const action = get().columns.find((c) => c.name === 'action');
    expect(action?.enumValues).toEqual(
      expect.arrayContaining([
        'create',
        'update',
        'role_grant',
        'role_revoke',
        'scope_change',
        'exclusion_add',
        'exclusion_remove',
        'exclusion_dismiss',
        'deactivate',
        'reactivate',
        'invitation_resend',
      ]),
    );
  });

  it('indexes (user_id, created_at) and references users twice', () => {
    expect(
      get().indexes.map((i) => [i.config.name, names(i.config.columns)]),
    ).toContainEqual([
      'idx_user_audit_events_user_created',
      ['user_id', 'created_at'],
    ]);
    expect(
      get()
        .foreignKeys.map((fk) => fk.reference().columns[0].name)
        .sort(),
    ).toEqual(['actor_id', 'user_id']);
  });
});

describe('committed migrations', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();

  // dev only: one more than staging's twenty-nine. dev keeps
  // 0022_reopen_step_one, the first version of 0029, because TEST applied it
  // (see the 0029 block at the end of this file).
  it('are exactly thirty SQL files', () => {
    expect(files).toHaveLength(30);
  });

  // @akili-spec bugfix/ai-usage-admin-role-code NFR-2: 0018 swaps the once-key in ONE statement each way.
  describe('0018 ai_usage_role_key', () => {
    const wideKey =
      'ALTER TABLE `ai_suggestion_usage` DROP INDEX `uq_ai_usage_once`, ADD CONSTRAINT `uq_ai_usage_once` UNIQUE(`suggestion_id`,`timeline_result_id`,`step_position`,`dedupe_action`,`role_code`);';
    const narrowKey =
      'ALTER TABLE `ai_suggestion_usage` DROP INDEX `uq_ai_usage_once`, ADD CONSTRAINT `uq_ai_usage_once` UNIQUE(`suggestion_id`,`timeline_result_id`,`step_position`,`dedupe_action`);';
    const statements = (sqlText: string) =>
      sqlText
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
        .split(';')
        .map((s) => s.trim())
        .filter((s) => s !== '');

    it('the up file is exactly one ALTER that drops the old once-key and adds the one with role_code', () => {
      const up = readFileSync(
        `${migrationsDir}0018_ai_usage_role_key.sql`,
        'utf8',
      );
      expect(up.trim()).toBe(wideKey);
      // A second statement (drop, then add) would leave a moment without a once-key.
      expect(statements(up)).toHaveLength(1);
      expect(up.match(/ALTER TABLE/g)).toHaveLength(1);
      expect(up).not.toContain('statement-breakpoint');
    });

    it('the down file pre-checks the Admin + reviewer pairs (not comment_saved) and is one mirror ALTER', () => {
      const down = readFileSync(
        `${migrationsDir}rollback/0018_ai_usage_role_key.down.sql`,
        'utf8',
      );
      const header = down
        .split('\n')
        .filter((line) => line.trimStart().startsWith('--'))
        .join('\n');
      expect(header).toContain('`dedupe_action` IS NOT NULL');
      expect(header).toContain('HAVING COUNT(DISTINCT `role_code`) > 1');
      expect(statements(down)).toEqual([narrowKey.replace(/;$/, '')]);
      expect(statements(down)[0]!.match(/ALTER TABLE/g)).toHaveLength(1);
    });

    it('the schema and the 0018 snapshot hold role_code as the last column of uq_ai_usage_once', () => {
      const config = getTableConfig(schema.aiSuggestionUsage);
      const unique = config.uniqueConstraints.find(
        (u) => u.name === 'uq_ai_usage_once',
      );
      expect(unique?.columns.map((c) => c.name)).toEqual([
        'suggestion_id',
        'timeline_result_id',
        'step_position',
        'dedupe_action',
        'role_code',
      ]);
      const snapshot = JSON.parse(
        readFileSync(`${migrationsDir}meta/0018_snapshot.json`, 'utf8'),
      ) as {
        tables: Record<
          string,
          { uniqueConstraints: Record<string, { columns: string[] }> }
        >;
      };
      expect(
        snapshot.tables['ai_suggestion_usage']!.uniqueConstraints[
          'uq_ai_usage_once'
        ]!.columns,
      ).toEqual([
        'suggestion_id',
        'timeline_result_id',
        'step_position',
        'dedupe_action',
        'role_code',
      ]);
    });
  });

  // changes/cycle-reporting-phase NFR-1, NFR-3: 0017 is one additive ALTER, and its down script drops the column.
  it('0017 only adds reporting_phase_id to cycles, and its down script drops it', () => {
    const up = readFileSync(
      `${migrationsDir}0017_cycle_reporting_phase.sql`,
      'utf8',
    ).trim();
    expect(up).toBe(
      'ALTER TABLE `cycles` ADD `reporting_phase_id` int unsigned;',
    );
    const down = readFileSync(
      `${migrationsDir}rollback/0017_cycle_reporting_phase.down.sql`,
      'utf8',
    );
    expect(down).toContain(
      'ALTER TABLE `cycles` DROP COLUMN `reporting_phase_id`',
    );
  });

  // bugfix/open-in-reporting-ipsr NFR-2: 0020 is one additive ALTER, and its down script drops the column.
  it('0020 only adds reporting_ipsr_phase_id to cycles, and its down script drops it', () => {
    const up = readFileSync(
      `${migrationsDir}0020_cycle_reporting_ipsr_phase.sql`,
      'utf8',
    ).trim();
    expect(up).toBe(
      'ALTER TABLE `cycles` ADD `reporting_ipsr_phase_id` int unsigned;',
    );
    const down = readFileSync(
      `${migrationsDir}rollback/0020_cycle_reporting_ipsr_phase.down.sql`,
      'utf8',
    );
    expect(down).toContain(
      'ALTER TABLE `cycles` DROP COLUMN `reporting_ipsr_phase_id`',
    );
  });

  // changes/move-ahead-early MAE-NFR-4: 0023 adds two nullable columns; the
  // down script drops both. Reads the generated SQL files, not only the schema.
  it('0023 adds early_cells and moved_early_at as nullable columns with no default, and its down script drops both', () => {
    const upRaw = readFileSync(
      `${migrationsDir}0023_move_ahead_early.sql`,
      'utf8',
    );
    const statements = upRaw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    expect(statements).toEqual([
      'ALTER TABLE `timeline_loads` ADD `early_cells` json;',
      'ALTER TABLE `timeline_results` ADD `moved_early_at` datetime;',
    ]);
    // Neither statement may carry NOT NULL or a DEFAULT: existing rows must
    // read NULL (a normal load, a membership not moved early).
    for (const s of statements) {
      expect(s).not.toMatch(/NOT NULL/i);
      expect(s).not.toMatch(/DEFAULT/i);
    }
    const down = readFileSync(
      `${migrationsDir}rollback/0023_move_ahead_early.down.sql`,
      'utf8',
    );
    expect(down).toContain(
      'ALTER TABLE `timeline_loads` DROP COLUMN `early_cells`;',
    );
    expect(down).toContain(
      'ALTER TABLE `timeline_results` DROP COLUMN `moved_early_at`;',
    );
  });

  it('declares early_cells and moved_early_at nullable with no default on the schema', () => {
    const loads = getTableConfig(schema.timelineLoads).columns.find(
      (c) => c.name === 'early_cells',
    );
    const results = getTableConfig(schema.timelineResults).columns.find(
      (c) => c.name === 'moved_early_at',
    );
    for (const c of [loads, results]) {
      expect(c).toBeDefined();
      expect(c!.notNull).toBe(false);
      expect(c!.hasDefault).toBe(false);
    }
  });

  // changes/result-origin-new-updated ROU-NFR-3: 0024 adds one nullable boolean
  // to timeline_results; the down script drops it. Reads the generated SQL files.
  it('0024 adds is_replicated as a nullable boolean with no default, and its down script drops it', () => {
    const upRaw = readFileSync(
      `${migrationsDir}0024_result_origin.sql`,
      'utf8',
    );
    const statements = upRaw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    expect(statements).toEqual([
      'ALTER TABLE `timeline_results` ADD `is_replicated` boolean;',
    ]);
    // No NOT NULL and no DEFAULT: existing rows must read NULL (unknown), never
    // new or updated.
    expect(statements[0]).not.toMatch(/NOT NULL/i);
    expect(statements[0]).not.toMatch(/DEFAULT/i);
    const down = readFileSync(
      `${migrationsDir}rollback/0024_result_origin.down.sql`,
      'utf8',
    );
    expect(down).toContain(
      'ALTER TABLE `timeline_results` DROP COLUMN `is_replicated`;',
    );
  });

  it('declares is_replicated nullable with no default on the schema', () => {
    const c = getTableConfig(schema.timelineResults).columns.find(
      (col) => col.name === 'is_replicated',
    );
    expect(c).toBeDefined();
    expect(c!.notNull).toBe(false);
    expect(c!.hasDefault).toBe(false);
  });

  // changes/move-ahead-early-step-two MAS-NFR-3 (design 5, P-15): 0025 adds the
  // step_two_moves table and two nullable marks on timeline_results. Reads the
  // generated SQL files, not only the Drizzle objects.
  describe('0025 move_ahead_early_step_two', () => {
    const upRaw = readFileSync(
      `${migrationsDir}0025_move_ahead_early_step_two.sql`,
      'utf8',
    );
    const up = upRaw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    const down = readFileSync(
      `${migrationsDir}rollback/0025_move_ahead_early_step_two.down.sql`,
      'utf8',
    );

    it('creates step_two_moves with the audit columns and both foreign keys in the SQL', () => {
      const create = up.find((s) => s.startsWith('CREATE TABLE'))!;
      expect(create).toContain('CREATE TABLE `step_two_moves`');
      expect(create).toContain('`cells` json NOT NULL');
      expect(create).toContain('`counts` json NOT NULL');
      expect(create).toContain('`moved_by` int unsigned NOT NULL');
      expect(create).toContain('`moved_at` datetime NOT NULL');
      expect(create).toContain('`request_id` varchar(64),');
      expect(upRaw).toContain(
        'FOREIGN KEY (`timeline_id`) REFERENCES `timelines`(`id`)',
      );
      expect(upRaw).toContain(
        'FOREIGN KEY (`moved_by`) REFERENCES `users`(`id`)',
      );
      expect(upRaw).toContain(
        'FOREIGN KEY (`step_two_move_id`) REFERENCES `step_two_moves`(`id`)',
      );
    });

    it('adds moved_to_step_two_at and step_two_move_id as nullable columns with no default in the SQL', () => {
      const adds = up.filter((s) =>
        s.startsWith('ALTER TABLE `timeline_results` ADD `'),
      );
      expect(adds).toEqual([
        'ALTER TABLE `timeline_results` ADD `moved_to_step_two_at` datetime;',
        'ALTER TABLE `timeline_results` ADD `step_two_move_id` int unsigned;',
      ]);
      for (const s of adds) {
        expect(s).not.toMatch(/NOT NULL/i);
        expect(s).not.toMatch(/DEFAULT/i);
      }
    });

    it('declares the same shape on the schema, both new columns nullable with no default', () => {
      const cols = getTableConfig(schema.timelineResults).columns;
      for (const name of ['moved_to_step_two_at', 'step_two_move_id']) {
        const c = cols.find((col) => col.name === name);
        expect(c).toBeDefined();
        expect(c!.notNull).toBe(false);
        expect(c!.hasDefault).toBe(false);
      }
      const moves = getTableConfig(schema.stepTwoMoves);
      expect(moves.columns.map((c) => c.name)).toEqual([
        'id',
        'timeline_id',
        'cells',
        'counts',
        'moved_by',
        'moved_at',
        'request_id',
      ]);
      expect(
        moves.foreignKeys.map((fk) => fk.reference().columns[0].name).sort(),
      ).toEqual(['moved_by', 'timeline_id']);
      expect(
        getTableConfig(schema.timelineResults).foreignKeys.map(
          (fk) => fk.reference().columns[0].name,
        ),
      ).toContain('step_two_move_id');
    });

    it('rolls back by dropping the foreign key and the columns, then the table', () => {
      const lines = down
        .split(/\r?\n/)
        .filter((l) => !l.startsWith('--') && l.trim() !== '');
      expect(lines).toEqual([
        'ALTER TABLE `timeline_results` DROP FOREIGN KEY `timeline_results_step_two_move_id_step_two_moves_id_fk`;',
        'ALTER TABLE `timeline_results` DROP COLUMN `step_two_move_id`;',
        'ALTER TABLE `timeline_results` DROP COLUMN `moved_to_step_two_at`;',
        'DROP TABLE `step_two_moves`;',
      ]);
    });

    it('keeps every identifier within MySQL 64 characters and ends the journal on 0025', () => {
      for (const id of upRaw.match(/`[^`]+`/g) ?? []) {
        expect(id.length - 2).toBeLessThanOrEqual(64);
      }
      const journal = JSON.parse(
        readFileSync(`${migrationsDir}meta/_journal.json`, 'utf8'),
      ) as { entries: { tag: string }[] };
      const tags = journal.entries.map((e) => e.tag);
      expect(tags.filter((t) => t.startsWith('0025'))).toHaveLength(1);
      expect(tags[tags.indexOf('0025_move_ahead_early_step_two') - 1]).toBe(
        '0024_result_origin',
      );
    });
  });

  // changes/sp-view-filters-export SVF-R-4, design 5: 0028 adds three nullable
  // columns; the down script drops them. Reads the SQL files, not only the schema.
  it('0028 adds the three lead center columns as nullable with no default, and its down script drops them', () => {
    const upRaw = readFileSync(
      `${migrationsDir}0028_sp_lead_center.sql`,
      'utf8',
    );
    const statements = upRaw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    expect(statements).toEqual([
      'ALTER TABLE `timeline_results` ADD `lead_center_id` varchar(32) COLLATE utf8mb4_0900_ai_ci;',
      'ALTER TABLE `timeline_results` ADD `lead_center_label` varchar(255) COLLATE utf8mb4_0900_ai_ci;',
      'ALTER TABLE `timeline_results` ADD `lead_center_read_at` datetime;',
    ]);
    for (const s of statements) {
      expect(s).not.toMatch(/NOT NULL/i);
      expect(s).not.toMatch(/DEFAULT/i);
    }
    const down = readFileSync(
      `${migrationsDir}rollback/0028_sp_lead_center.down.sql`,
      'utf8',
    );
    for (const column of [
      'lead_center_id',
      'lead_center_label',
      'lead_center_read_at',
    ]) {
      expect(down).toContain(
        `ALTER TABLE \`timeline_results\` DROP COLUMN \`${column}\`;`,
      );
    }
  });

  it('declares the lead center columns nullable with no default on the schema', () => {
    const columns = getTableConfig(schema.timelineResults).columns.filter((c) =>
      c.name.startsWith('lead_center_'),
    );
    expect(columns.map((c) => c.name).sort()).toEqual([
      'lead_center_id',
      'lead_center_label',
      'lead_center_read_at',
    ]);
    for (const c of columns) {
      expect(c.notNull).toBe(false);
      expect(c.hasDefault).toBe(false);
    }
  });

  it('0028 is journal idx 28 and is later than every entry before it in the journal', () => {
    const journal = JSON.parse(
      readFileSync(`${migrationsDir}meta/_journal.json`, 'utf8'),
    ) as { entries: Array<{ idx: number; when: number; tag: string }> };
    const last = journal.entries.find((e) => e.idx === 28)!;
    expect(last.tag).toBe('0028_sp_lead_center');
    expect(last.idx).toBe(28);
    // 0027 sits after 0028 in the journal (its when is greater), so compare only
    // with the entries that come before 0028 in the array.
    for (const e of journal.entries.slice(0, journal.entries.indexOf(last))) {
      expect(last.when).toBeGreaterThan(e.when);
    }
  });

  // changes/worklist-kp-type-melia KPM-NFR-3: 0027 adds three nullable columns
  // to timeline_results (design 5, DD-9); the down script drops them. Reads the
  // generated SQL files, not only the schema.
  it('0027 adds kp_type, kp_type_key and kp_is_melia as nullable columns with no default, and its down script drops all three', () => {
    const upRaw = readFileSync(`${migrationsDir}0027_worklist_kp.sql`, 'utf8');
    const statements = upRaw
      .split('--> statement-breakpoint')
      .map((s) => s.trim())
      .filter((s) => s.length > 0);
    expect(statements).toEqual([
      'ALTER TABLE `timeline_results` ADD `kp_type` varchar(255) COLLATE utf8mb4_bin;',
      'ALTER TABLE `timeline_results` ADD `kp_type_key` varchar(64) COLLATE utf8mb4_bin;',
      'ALTER TABLE `timeline_results` ADD `kp_is_melia` boolean;',
    ]);
    // Existing rows must read NULL: no NOT NULL, no DEFAULT.
    for (const s of statements) {
      expect(s).not.toMatch(/NOT NULL/i);
      expect(s).not.toMatch(/DEFAULT/i);
    }
    const down = readFileSync(
      `${migrationsDir}rollback/0027_worklist_kp.down.sql`,
      'utf8',
    );
    for (const column of ['kp_type', 'kp_type_key', 'kp_is_melia']) {
      expect(down).toContain(
        `ALTER TABLE \`timeline_results\` DROP COLUMN \`${column}\`;`,
      );
    }
  });

  it('declares kp_type, kp_type_key and kp_is_melia nullable with no default and the binary collation on the schema', () => {
    for (const name of ['kp_type', 'kp_type_key', 'kp_is_melia']) {
      const c = columnOf(schema.timelineResults, name);
      expect(c.notNull).toBe(false);
      expect(c.hasDefault).toBe(false);
    }
    const sqlTypes = shape(schema.timelineResults);
    expect(sqlTypes['kp_type']).toBe('varchar(255) COLLATE utf8mb4_bin');
    expect(sqlTypes['kp_type_key']).toBe('varchar(64) COLLATE utf8mb4_bin');
    expect(sqlTypes['kp_is_melia']).toBe('boolean');
  });

  // P2-3917 AC6 (DD-P6): 0015 adds one table, keyed once per (membership, field).
  it('0015 creates reporting_field_changes, unique per membership and field, tied to the membership', () => {
    const last = readFileSync(
      `${migrationsDir}0015_reporting_field_changes.sql`,
      'utf8',
    );
    expect(last).toContain('CREATE TABLE `reporting_field_changes`');
    expect(last).toContain(
      'CONSTRAINT `uq_reporting_field_changes_membership_field` UNIQUE(`timeline_result_id`,`field_key`)',
    );
    expect(last).toContain(
      'FOREIGN KEY (`timeline_result_id`) REFERENCES `timeline_results`(`id`)',
    );
    expect(last).not.toMatch(
      /\b(ALTER TABLE `(?!reporting_field_changes)|DROP)\b/,
    );
  });

  // round-2-live-result-list LRL-NFR-4: 0016 only adds the two Reporting-state columns.
  it('0016 only adds reporting_state and reporting_checked_at to timeline_results, and its down script drops both', () => {
    const up = readFileSync(`${migrationsDir}0016_reporting_state.sql`, 'utf8');
    expect(up).toContain(
      "ALTER TABLE `timeline_results` ADD `reporting_state` enum('removed','not_submitted')",
    );
    expect(up).toContain(
      'ALTER TABLE `timeline_results` ADD `reporting_checked_at` datetime',
    );
    expect(up).not.toMatch(/\b(UPDATE|DELETE|DROP|INSERT)\b/);
    const down = readFileSync(
      `${migrationsDir}rollback/0016_reporting_state.down.sql`,
      'utf8',
    );
    expect(down).toContain(
      'ALTER TABLE `timeline_results` DROP COLUMN `reporting_state`',
    );
    expect(down).toContain(
      'ALTER TABLE `timeline_results` DROP COLUMN `reporting_checked_at`',
    );
  });

  const sql = readFileSync(`${migrationsDir}${files[0]}`, 'utf8');

  it('creates the three tables', () => {
    for (const table of ['users', 'roles', 'role_assignments']) {
      expect(sql).toContain(`CREATE TABLE \`${table}\``);
    }
  });

  it('carries the unique constraints', () => {
    expect(sql).toMatch(/UNIQUE\(`email`\)/);
    expect(sql).toMatch(/UNIQUE\(`cognito_sub`\)/);
    expect(sql).toMatch(/UNIQUE\(`code`\)/);
    expect(sql).toMatch(/UNIQUE\(`active_key`\)/);
  });

  it('carries the active_key generated expression of design section 5', () => {
    expect(sql).toContain(
      "`active_key` varchar(128) GENERATED ALWAYS AS (IF(`is_active`, CONCAT_WS(':', `user_id`, `role_id`, COALESCE(`result_type_key`, ''), COALESCE(`program_id`, '')), NULL)) STORED",
    );
  });

  it('carries the CHECK constraints', () => {
    expect(sql).toMatch(
      /CONSTRAINT `chk_users_email_lowercase` CHECK\(CAST\(`email` AS BINARY\) = CAST\(LOWER\(`email`\) AS BINARY\)\)/,
    );
    expect(sql).toMatch(
      /CONSTRAINT `chk_role_assignments_one_scope` CHECK\(`result_type_key` IS NULL OR `program_id` IS NULL\)/,
    );
    expect(sql).toMatch(/CONSTRAINT `chk_role_assignments_revocation` CHECK\(/);
  });
});

describe('committed migration 0001 (user management)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const sql = files[1]
    ? readFileSync(`${migrationsDir}${files[1]}`, 'utf8')
    : '';

  it('is additive only: no drop, no data rewrite, only ADD on users', () => {
    expect(files[1]).toMatch(/^0001_/);
    expect(sql).not.toMatch(
      /\bDROP\b|\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bMODIFY\b|\bRENAME\b/,
    );
    const alters = sql.match(/ALTER TABLE `users` [^;]*/g) ?? [];
    expect(alters.length).toBeGreaterThan(0);
    for (const a of alters) {
      expect(a).toMatch(/ADD (`|CONSTRAINT)/);
    }
  });

  it('adds the users columns and the nickname unique constraint', () => {
    expect(sql).toContain('ALTER TABLE `users` ADD `nickname` varchar(50)');
    expect(sql).toContain(
      "ALTER TABLE `users` ADD `invitation` enum('none','sent','existing_account') DEFAULT 'none' NOT NULL",
    );
    expect(sql).toContain('ALTER TABLE `users` ADD `invited_at` datetime');
    expect(sql).toContain(
      'ALTER TABLE `users` ADD CONSTRAINT `uq_users_nickname` UNIQUE(`nickname`)',
    );
  });

  it('creates the three tables with their keys', () => {
    for (const t of [
      'user_programs',
      'user_program_exclusions',
      'user_audit_events',
    ]) {
      expect(sql).toContain(`CREATE TABLE \`${t}\``);
    }
    expect(sql).toMatch(/PRIMARY KEY\(`user_id`,`program_id`\)/);
    expect(sql).toMatch(/UNIQUE\(`active_key`\)/);
    expect(sql).toContain(
      "`active_key` varchar(64) GENERATED ALWAYS AS (IF(`status` = 'active', CONCAT_WS(':', `user_id`, `program_id`), NULL)) STORED",
    );
    expect(sql).toMatch(
      /CREATE INDEX `idx_user_audit_events_user_created` ON `user_audit_events` \(`user_id`,`created_at`\)/,
    );
  });

  it('carries the three exclusion CHECKs', () => {
    for (const n of ['manual_reason', 'dismissed', 'ended']) {
      expect(sql).toContain(
        `CONSTRAINT \`chk_user_program_exclusions_${n}\` CHECK(`,
      );
    }
    expect(sql).toMatch(/`status` <> 'dismissed' OR \(`origin` = 'reporting'/);
  });
});

describe('idempotency_keys schema (users-admin-write-safety design 5)', () => {
  const config = getTableConfig(idempotencyKeys);
  const col = (n: string) => config.columns.find((c) => c.name === n);

  it('uses (actor_id, idem_key) as the composite primary key: per admin (FR-6)', () => {
    expect(config.primaryKeys).toHaveLength(1);
    expect(names(config.primaryKeys[0].columns)).toEqual([
      'actor_id',
      'idem_key',
    ]);
    // No single-column PK: a key alone must never identify a row.
    expect(config.columns.filter((c) => c.primary)).toHaveLength(0);
  });

  it('references users from actor_id', () => {
    const fks = config.foreignKeys.map((f) => {
      const ref = f.reference();
      return [names(ref.columns), getTableConfig(ref.foreignTable).name];
    });
    expect(fks).toContainEqual([['actor_id'], 'users']);
    expect(col('actor_id')?.notNull).toBe(true);
    expect(col('actor_id')?.getSQLType()).toBe('int unsigned');
  });

  it('types the key, fingerprint and owner token', () => {
    // Opaque, case-sensitive key (FR-6): ascii_bin, so keys that differ only
    // by case never collide in the PK.
    expect(col('idem_key')?.getSQLType()).toBe(
      'varchar(128) CHARACTER SET ascii COLLATE ascii_bin',
    );
    expect(col('fingerprint')?.getSQLType()).toBe('char(64)');
    expect(col('owner_token')?.getSQLType()).toBe('char(36)');
    for (const n of ['idem_key', 'fingerprint', 'owner_token']) {
      expect(col(n)?.notNull).toBe(true);
    }
  });

  it('declares the three states (FR-2, FR-5)', () => {
    expect(col('state')?.getSQLType()).toBe(
      "enum('in_progress','executed','completed')",
    );
    expect(col('state')?.notNull).toBe(true);
  });

  it('keeps lease, route status and expiry mandatory', () => {
    expect(col('lease_until')?.getSQLType()).toBe('datetime');
    expect(col('lease_until')?.notNull).toBe(true);
    expect(col('route_status')?.getSQLType()).toBe('smallint');
    expect(col('route_status')?.notNull).toBe(true);
    expect(col('created_at')?.notNull).toBe(true);
    expect(col('expires_at')?.getSQLType()).toBe('datetime');
    expect(col('expires_at')?.notNull).toBe(true);
  });

  it('leaves the answer columns nullable until the answer is stored', () => {
    expect(col('target_user_id')?.notNull).toBe(false);
    expect(col('response_status')?.notNull).toBe(false);
    expect(col('response_body')?.notNull).toBe(false);
    expect(col('response_body')?.getSQLType()).toBe('json');
  });

  it('indexes expires_at for the retention purge (NFR-5)', () => {
    const idx = config.indexes.find((i) => !i.config.unique);
    expect(idx).toBeDefined();
    expect(names(idx!.config.columns)).toEqual(['expires_at']);
  });
});

describe('committed migration 0002 (idempotency keys)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const sql = files[2]
    ? readFileSync(`${migrationsDir}${files[2]}`, 'utf8')
    : '';

  it('is additive only: one new table, no change to any existing table', () => {
    expect(files[2]).toMatch(/^0002_/);
    // drizzle emits the FK as ALTER ... ADD CONSTRAINT on the new table; every
    // ALTER must target idempotency_keys and only add.
    for (const a of sql.match(/\bALTER TABLE [^;]*/g) ?? []) {
      expect(a).toMatch(/^ALTER TABLE `idempotency_keys` ADD CONSTRAINT /);
    }
    expect(sql).not.toMatch(
      /\bDROP\b|\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bMODIFY\b|\bRENAME\b/,
    );
    expect(sql.match(/CREATE TABLE/g) ?? []).toHaveLength(1);
    expect(sql).toContain('CREATE TABLE `idempotency_keys`');
  });

  it('carries the composite primary key, the user FK and the expiry index', () => {
    expect(sql).toMatch(/PRIMARY KEY\(`actor_id`,`idem_key`\)/);
    expect(sql).toContain(
      '`idem_key` varchar(128) CHARACTER SET ascii COLLATE ascii_bin NOT NULL,',
    );
    expect(sql).toMatch(
      /FOREIGN KEY \(`actor_id`\) REFERENCES `users`\(`id`\)/,
    );
    expect(sql).toMatch(
      /CREATE INDEX `idx_idempotency_keys_expires` ON `idempotency_keys` \(`expires_at`\)/,
    );
  });
});

// ---------------------------------------------------------------------------
// cycle-timelines (design 5): six tables, migration 0003.
// ---------------------------------------------------------------------------

type AnyTable = Parameters<typeof getTableConfig>[0];

// A pin on a table that does not exist yet fails as an assertion, not as a
// TypeError from inside drizzle.
const tableConfig = (table: AnyTable | undefined) => {
  expect(table, 'the table is exported by schema/index.ts').toBeDefined();
  return getTableConfig(table!);
};

// `name -> "<sql type>[ NOT NULL]"`, compared whole so a column added, dropped
// or retyped fails here.
function shape(table: AnyTable) {
  return Object.fromEntries(
    tableConfig(table).columns.map((c) => [
      c.name,
      `${c.getSQLType()}${c.notNull ? ' NOT NULL' : ''}`,
    ]),
  );
}
const columnOf = (table: AnyTable, name: string) => {
  const found = tableConfig(table).columns.find((c) => c.name === name);
  expect(found, `column ${name}`).toBeDefined();
  return found!;
};
const checkOf = (table: AnyTable, name: string) => {
  const found = tableConfig(table).checks.find((c) => c.name === name);
  expect(found, `CHECK ${name}`).toBeDefined();
  return render(found!.value);
};
const checkNames = (table: AnyTable) =>
  tableConfig(table)
    .checks.map((c) => c.name)
    .sort();
// Every unique key of the table: constraint name -> column list.
const uniqueKeys = (table: AnyTable) => {
  const config = tableConfig(table);
  return {
    ...Object.fromEntries(
      config.uniqueConstraints.map((u) => [u.name, names(u.columns)]),
    ),
    ...Object.fromEntries(
      config.indexes
        .filter((i) => i.config.unique)
        .map((i) => [i.config.name, names(i.config.columns)]),
    ),
  };
};
const plainIndexes = (table: AnyTable) =>
  Object.fromEntries(
    tableConfig(table)
      .indexes.filter((i) => !i.config.unique)
      .map((i) => [i.config.name, names(i.config.columns)]),
  );
const foreignKeys = (table: AnyTable) =>
  tableConfig(table)
    .foreignKeys.map((fk) => {
      const ref = fk.reference();
      return `${ref.columns[0].name} -> ${tableConfig(ref.foreignTable).name}.${ref.foreignColumns[0].name}`;
    })
    .sort();
const generatedSql = (table: AnyTable, name: string) => {
  const column = columnOf(table, name);
  expect(column.generated?.mode, `${name} is stored`).toBe('stored');
  return render(column.generated!.as as SQL);
};

describe('cycles schema (cycle-timelines design 5, FR-1, FR-3)', () => {
  it('has exactly these columns and types', () => {
    expect(schema.cycles).toBeDefined();
    expect(shape(schema.cycles)).toEqual({
      id: 'int unsigned NOT NULL',
      year: 'smallint unsigned NOT NULL',
      status: "enum('draft','active','closed') NOT NULL",
      active_key: 'tinyint',
      created_at: 'datetime NOT NULL',
      created_by: 'int unsigned NOT NULL',
      activated_at: 'datetime',
      activated_by: 'int unsigned',
      closed_at: 'datetime',
      closed_by: 'int unsigned',
      reporting_phase_id: 'int unsigned',
      reporting_ipsr_phase_id: 'int unsigned',
    });
  });

  it('starts a cycle as draft: never active by being created (FR-1)', () => {
    expect(columnOf(schema.cycles, 'status').default).toBe('draft');
    expect(columnOf(schema.cycles, 'status').enumValues).toEqual([
      'draft',
      'active',
      'closed',
    ]);
    expect(columnOf(schema.cycles, 'id').primary).toBe(true);
  });

  it('keeps one cycle per year and at most one active cycle (FR-1, FR-3, NFR-3)', () => {
    expect(uniqueKeys(schema.cycles)).toEqual({
      uq_cycles_year: ['year'],
      uq_cycles_active_key: ['active_key'],
    });
  });

  it('derives active_key as 1 only while the status is active', () => {
    expect(generatedSql(schema.cycles, 'active_key')).toBe(
      "IF(`status` = 'active', 1, NULL)",
    );
  });

  it('declares exactly the year and lifecycle CHECKs', () => {
    expect(checkNames(schema.cycles)).toEqual([
      'chk_cycles_lifecycle',
      'chk_cycles_year',
    ]);
  });

  it('CHECK: the year is 2020-2100 (FR-1)', () => {
    expect(checkOf(schema.cycles, 'chk_cycles_year')).toBe(
      '`year` BETWEEN 2020 AND 2100',
    );
  });

  it('CHECK: draft has no lifecycle data, active is activated and not closed, closed is closed', () => {
    expect(checkOf(schema.cycles, 'chk_cycles_lifecycle')).toBe(
      "(`status` = 'draft' AND `activated_at` IS NULL AND `activated_by` IS NULL AND `closed_at` IS NULL AND `closed_by` IS NULL) OR (`status` = 'active' AND `activated_at` IS NOT NULL AND `activated_by` IS NOT NULL AND `closed_at` IS NULL AND `closed_by` IS NULL) OR (`status` = 'closed' AND `closed_at` IS NOT NULL AND `closed_by` IS NOT NULL)",
    );
  });

  it('references users for the creator, the activator and the closer', () => {
    expect(foreignKeys(schema.cycles)).toEqual([
      'activated_by -> users.id',
      'closed_by -> users.id',
      'created_by -> users.id',
    ]);
  });
});

describe('timelines schema (design 5, FR-5, FR-6)', () => {
  it('has exactly these columns and types', () => {
    expect(schema.timelines).toBeDefined();
    expect(shape(schema.timelines)).toEqual({
      id: 'int unsigned NOT NULL',
      cycle_id: 'int unsigned NOT NULL',
      name: 'varchar(120) COLLATE utf8mb4_0900_ai_ci NOT NULL',
      kind: "enum('official','additional') NOT NULL",
      official_key: 'int unsigned',
      all_programs: 'boolean NOT NULL',
      all_result_types: 'boolean NOT NULL',
      created_at: 'datetime NOT NULL',
      created_by: 'int unsigned NOT NULL',
      version: 'int unsigned NOT NULL',
      updated_at: 'datetime',
      updated_by: 'int unsigned',
    });
  });

  it('compares the name case-insensitively: an explicit _ci collation (FR-6)', () => {
    const type = columnOf(schema.timelines, 'name').getSQLType();
    expect(type).toBe('varchar(120) COLLATE utf8mb4_0900_ai_ci');
    // Neither binary nor case-sensitive: "July 2026" and "july 2026" collide.
    expect(type).toMatch(/COLLATE utf8mb4_\w+_ci$/);
    expect(type).not.toMatch(/_bin|_cs/);
  });

  it('names the kind enum with exactly official and additional', () => {
    expect(columnOf(schema.timelines, 'kind').enumValues).toEqual([
      'official',
      'additional',
    ]);
  });

  it('has no default on the scope flags: a missing flag is refused, never false (DD-6, FR-6)', () => {
    for (const n of ['all_programs', 'all_result_types']) {
      expect(columnOf(schema.timelines, n).hasDefault, n).toBe(false);
      expect(columnOf(schema.timelines, n).notNull, n).toBe(true);
    }
  });

  it('derives official_key as the cycle id while official, NULL for additional (FR-5, DD-3)', () => {
    expect(generatedSql(schema.timelines, 'official_key')).toBe(
      "IF(`kind` = 'official', `cycle_id`, NULL)",
    );
  });

  it('keeps one name per cycle and one official per cycle (FR-5, FR-6, NFR-3)', () => {
    expect(uniqueKeys(schema.timelines)).toEqual({
      uq_timelines_cycle_name: ['cycle_id', 'name'],
      uq_timelines_official_key: ['official_key'],
    });
  });

  it('indexes cycle_id', () => {
    expect(plainIndexes(schema.timelines)).toEqual({
      idx_timelines_cycle: ['cycle_id'],
    });
  });

  it('references cycles, the creator and the last editor (timeline-edit FR-10)', () => {
    expect(foreignKeys(schema.timelines)).toEqual([
      'created_by -> users.id',
      'cycle_id -> cycles.id',
      'updated_by -> users.id',
    ]);
  });

  it('carries a version that starts at 1 for every row, existing ones included (timeline-edit FR-9, design 5)', () => {
    const version = columnOf(schema.timelines, 'version');
    expect(version.getSQLType()).toBe('int unsigned');
    expect(version.notNull).toBe(true);
    expect(version.hasDefault).toBe(true);
    expect(version.default).toBe(1);
  });

  it('keeps the last-edit columns nullable: a never-edited timeline has neither (timeline-edit FR-10)', () => {
    for (const n of ['updated_at', 'updated_by']) {
      expect(columnOf(schema.timelines, n).notNull, n).toBe(false);
      expect(columnOf(schema.timelines, n).hasDefault, n).toBe(false);
    }
    expect(columnOf(schema.timelines, 'updated_at').getSQLType()).toBe(
      'datetime',
    );
    expect(columnOf(schema.timelines, 'updated_by').getSQLType()).toBe(
      'int unsigned',
    );
  });

  it('declares exactly the last-edit CHECK: updated_at and updated_by both set or both NULL (timeline-edit FR-10)', () => {
    expect(checkNames(schema.timelines)).toEqual(['chk_timelines_updated']);
    expect(checkOf(schema.timelines, 'chk_timelines_updated')).toBe(
      '(`updated_at` IS NULL AND `updated_by` IS NULL) OR (`updated_at` IS NOT NULL AND `updated_by` IS NOT NULL)',
    );
  });
});

describe('timeline_programs and timeline_result_types schema (design 5, DD-6)', () => {
  it('timeline_programs: (timeline_id, program_id) key, a timelines FK and no FK on the CLARISA id', () => {
    expect(schema.timelinePrograms).toBeDefined();
    const config = getTableConfig(schema.timelinePrograms);
    expect(config.name).toBe('timeline_programs');
    expect(shape(schema.timelinePrograms)).toEqual({
      timeline_id: 'int unsigned NOT NULL',
      program_id: 'int unsigned NOT NULL',
    });
    expect(config.primaryKeys).toHaveLength(1);
    expect(names(config.primaryKeys[0].columns)).toEqual([
      'timeline_id',
      'program_id',
    ]);
    expect(foreignKeys(schema.timelinePrograms)).toEqual([
      'timeline_id -> timelines.id',
    ]);
  });

  it('timeline_result_types: (timeline_id, result_type_key) key, a timelines FK and no FK on the catalog key', () => {
    expect(schema.timelineResultTypes).toBeDefined();
    const config = getTableConfig(schema.timelineResultTypes);
    expect(config.name).toBe('timeline_result_types');
    expect(shape(schema.timelineResultTypes)).toEqual({
      timeline_id: 'int unsigned NOT NULL',
      result_type_key: 'varchar(64) NOT NULL',
    });
    expect(config.primaryKeys).toHaveLength(1);
    expect(names(config.primaryKeys[0].columns)).toEqual([
      'timeline_id',
      'result_type_key',
    ]);
    expect(foreignKeys(schema.timelineResultTypes)).toEqual([
      'timeline_id -> timelines.id',
    ]);
  });
});

describe('timeline_steps schema (design 5, FR-8, FR-9)', () => {
  it('has exactly these columns and types', () => {
    expect(schema.timelineSteps).toBeDefined();
    expect(shape(schema.timelineSteps)).toEqual({
      id: 'int unsigned NOT NULL',
      timeline_id: 'int unsigned NOT NULL',
      position: 'tinyint unsigned NOT NULL',
      name: 'varchar(120) NOT NULL',
      audience:
        "enum('assessors','programs','lead_assessors','tpb','ppu') NOT NULL",
      opens_at: 'datetime NOT NULL',
      closes_at: 'datetime NOT NULL',
      round: 'tinyint unsigned NOT NULL',
      requires_load: 'boolean NOT NULL',
    });
  });

  it('reads and writes opens_at and closes_at as Rome minutes, never a Date (DD-3, P-2)', () => {
    for (const n of ['opens_at', 'closes_at']) {
      const column = columnOf(schema.timelineSteps, n);
      // A custom column: the application sees `YYYY-MM-DDTHH:mm`, the database `YYYY-MM-DD HH:mm:00`.
      expect(column.columnType, n).toBe('MySqlCustomColumn');
      expect(column.mapFromDriverValue('2026-11-10 14:00:00'), n).toBe(
        '2026-11-10T14:00',
      );
      expect(column.mapFromDriverValue('2026-11-02 00:00:00'), n).toBe(
        '2026-11-02T00:00',
      );
      expect(column.mapToDriverValue('2026-11-12T17:30'), n).toBe(
        '2026-11-12 17:30:00',
      );
      expect(column.mapToDriverValue('2026-11-06T23:59'), n).toBe(
        '2026-11-06 23:59:00',
      );
    }
  });

  it('lists the audiences in order (S-2, D-3)', () => {
    expect(columnOf(schema.timelineSteps, 'audience').enumValues).toEqual([
      'assessors',
      'programs',
      'lead_assessors',
      'tpb',
      'ppu',
    ]);
  });

  it('keeps one step per position and one per audience in a timeline', () => {
    expect(uniqueKeys(schema.timelineSteps)).toEqual({
      uq_timeline_steps_position: ['timeline_id', 'position'],
      uq_timeline_steps_audience: ['timeline_id', 'audience'],
    });
  });

  it('declares exactly the four step CHECKs', () => {
    expect(checkNames(schema.timelineSteps)).toEqual([
      'chk_timeline_steps_dates',
      'chk_timeline_steps_first_load',
      'chk_timeline_steps_position',
      'chk_timeline_steps_round',
    ]);
  });

  it('CHECK: position is 1-5', () => {
    expect(checkOf(schema.timelineSteps, 'chk_timeline_steps_position')).toBe(
      '`position` BETWEEN 1 AND 5',
    );
  });

  it('CHECK: a step closes strictly after it opens; the same day is valid, the same minute is not (timeline-step-times FR-3)', () => {
    // `>`, not `>=`: with minutes, "the same moment" is the invalid case.
    expect(checkOf(schema.timelineSteps, 'chk_timeline_steps_dates')).toBe(
      '`closes_at` > `opens_at`',
    );
  });

  it('CHECK: the round is at least 1', () => {
    expect(checkOf(schema.timelineSteps, 'chk_timeline_steps_round')).toBe(
      '`round` >= 1',
    );
  });

  it('CHECK: the first step requires a load, refused rather than defaulted (FR-9)', () => {
    expect(checkOf(schema.timelineSteps, 'chk_timeline_steps_first_load')).toBe(
      '`position` <> 1 OR `requires_load`',
    );
    expect(columnOf(schema.timelineSteps, 'requires_load').hasDefault).toBe(
      false,
    );
  });

  it('references timelines', () => {
    expect(foreignKeys(schema.timelineSteps)).toEqual([
      'timeline_id -> timelines.id',
    ]);
  });
});

describe('timeline_users schema (design 5, FR-14, FR-15)', () => {
  it('has exactly these columns and types', () => {
    expect(schema.timelineUsers).toBeDefined();
    expect(shape(schema.timelineUsers)).toEqual({
      id: 'int unsigned NOT NULL',
      timeline_id: 'int unsigned NOT NULL',
      user_id: 'int unsigned NOT NULL',
      role_id: 'smallint unsigned NOT NULL',
      assigned_at: 'datetime NOT NULL',
      assigned_by: 'int unsigned NOT NULL',
      removed_at: 'datetime',
      removed_by: 'int unsigned',
      active_key: 'varchar(64)',
    });
  });

  it('derives active_key as timeline:user:role while not removed, NULL once removed', () => {
    expect(generatedSql(schema.timelineUsers, 'active_key')).toBe(
      "IF(`removed_at` IS NULL, CONCAT_WS(':', `timeline_id`, `user_id`, `role_id`), NULL)",
    );
  });

  it('keeps a single active row per (timeline, user, role); a removed row never blocks (FR-14, FR-15)', () => {
    expect(uniqueKeys(schema.timelineUsers)).toEqual({
      uq_timeline_users_active_key: ['active_key'],
    });
  });

  it('indexes timeline_id', () => {
    expect(plainIndexes(schema.timelineUsers)).toEqual({
      idx_timeline_users_timeline: ['timeline_id'],
    });
  });

  it('declares exactly the removal CHECK: both set or both NULL, the row is kept (FR-15)', () => {
    expect(checkNames(schema.timelineUsers)).toEqual([
      'chk_timeline_users_removed',
    ]);
    expect(checkOf(schema.timelineUsers, 'chk_timeline_users_removed')).toBe(
      '(`removed_at` IS NULL AND `removed_by` IS NULL) OR (`removed_at` IS NOT NULL AND `removed_by` IS NOT NULL)',
    );
  });

  it('references timelines, users (user, assigner, remover) and roles', () => {
    expect(foreignKeys(schema.timelineUsers)).toEqual([
      'assigned_by -> users.id',
      'removed_by -> users.id',
      'role_id -> roles.id',
      'timeline_id -> timelines.id',
      'user_id -> users.id',
    ]);
  });
});

describe('timeline_audit_events schema (timeline-edit design 5, DD-10, FR-10, NFR-8)', () => {
  it('has exactly these columns and types, and nothing mutable', () => {
    expect(schema.timelineAuditEvents).toBeDefined();
    expect(shape(schema.timelineAuditEvents)).toEqual({
      id: 'bigint unsigned NOT NULL',
      timeline_id: 'int unsigned NOT NULL',
      actor_id: 'int unsigned NOT NULL',
      action:
        "enum('update','load_start','load_end','reopen_step_one') NOT NULL",
      changes: 'json NOT NULL',
      request_id: 'varchar(64)',
      created_at: 'datetime NOT NULL',
    });
  });

  it('is append-only: no column that an update, a removal or a revocation would set (FR-10)', () => {
    const cols = tableConfig(schema.timelineAuditEvents).columns.map(
      (c) => c.name,
    );
    expect(
      cols.filter((n) => /^(updated|ended|revoked|removed|deleted)_/.test(n)),
    ).toEqual([]);
    expect(cols).not.toContain('version');
  });

  it('records the actions of an edit and of a load: update, load_start, load_end (step-1-loads § 5.3)', () => {
    expect(columnOf(schema.timelineAuditEvents, 'action').enumValues).toEqual([
      'update',
      'load_start',
      'load_end',
      'reopen_step_one',
    ]);
  });

  it('keys the event by an auto-increment bigint and stamps the time by default', () => {
    const config = tableConfig(schema.timelineAuditEvents);
    const id = columnOf(schema.timelineAuditEvents, 'id');
    expect(id.primary).toBe(true);
    expect((id as unknown as { autoIncrement: boolean }).autoIncrement).toBe(
      true,
    );
    expect(columnOf(schema.timelineAuditEvents, 'created_at').hasDefault).toBe(
      true,
    );
    expect(config.primaryKeys).toHaveLength(0);
  });

  it('leaves only the request id optional (an event always names its timeline, actor, change and time)', () => {
    const notNull = Object.fromEntries(
      tableConfig(schema.timelineAuditEvents).columns.map((c) => [
        c.name,
        c.notNull,
      ]),
    );
    expect(notNull).toEqual({
      id: true,
      timeline_id: true,
      actor_id: true,
      action: true,
      changes: true,
      request_id: false,
      created_at: true,
    });
  });

  it('indexes (timeline_id, created_at) for the history read, with no unique key', () => {
    expect(plainIndexes(schema.timelineAuditEvents)).toEqual({
      idx_timeline_audit_events_timeline_created: ['timeline_id', 'created_at'],
    });
    expect(uniqueKeys(schema.timelineAuditEvents)).toEqual({});
  });

  it('references timelines and users (the acting admin)', () => {
    expect(foreignKeys(schema.timelineAuditEvents)).toEqual([
      'actor_id -> users.id',
      'timeline_id -> timelines.id',
    ]);
  });
});

describe('committed migration 0003 (cycle timelines)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const sql = files[3]
    ? readFileSync(`${migrationsDir}${files[3]}`, 'utf8')
    : '';
  const newTables = [
    'cycles',
    'timelines',
    'timeline_programs',
    'timeline_result_types',
    'timeline_steps',
    'timeline_users',
  ];

  it('is named 0003_cycle_timelines and registered in the journal', () => {
    expect(files[3]).toBe('0003_cycle_timelines.sql');
    const journal = JSON.parse(
      readFileSync(`${migrationsDir}meta/_journal.json`, 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
  });

  it('is additive only: it creates exactly the six new tables and nothing else', () => {
    expect(sql).not.toMatch(
      /\bDROP\b|\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bMODIFY\b|\bRENAME\b/,
    );
    expect(
      [...sql.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1]).sort(),
    ).toEqual([...newTables].sort());
    // Every ALTER adds a foreign key to a new table, and never touches an
    // existing one (users, roles, role_assignments, ...).
    const alters = sql.match(/\bALTER TABLE [^;]*/g) ?? [];
    expect(alters.length).toBeGreaterThan(0);
    for (const a of alters) {
      expect(a).toMatch(
        new RegExp(
          `^ALTER TABLE \`(${newTables.join('|')})\` ADD CONSTRAINT \`\\w+\` FOREIGN KEY `,
        ),
      );
    }
    // Every CREATE INDEX is on a new table too.
    for (const i of sql.match(/\bCREATE (?:UNIQUE )?INDEX [^;]*/g) ?? []) {
      expect(i).toMatch(new RegExp(`ON \`(${newTables.join('|')})\` `));
    }
  });

  it('does not create the load tables reserved for P2-3905 / P2-3906 (NFR-6)', () => {
    expect(sql).not.toContain('timeline_loads');
    expect(sql).not.toContain('timeline_results');
  });

  it('carries the generated keys of design 5 verbatim', () => {
    expect(sql).toContain(
      "`active_key` tinyint GENERATED ALWAYS AS (IF(`status` = 'active', 1, NULL)) STORED",
    );
    expect(sql).toContain(
      "`official_key` int unsigned GENERATED ALWAYS AS (IF(`kind` = 'official', `cycle_id`, NULL)) STORED",
    );
    expect(sql).toContain(
      "`active_key` varchar(64) GENERATED ALWAYS AS (IF(`removed_at` IS NULL, CONCAT_WS(':', `timeline_id`, `user_id`, `role_id`), NULL)) STORED",
    );
  });

  it('carries every unique key', () => {
    for (const u of [
      'CONSTRAINT `uq_cycles_year` UNIQUE(`year`)',
      'CONSTRAINT `uq_cycles_active_key` UNIQUE(`active_key`)',
      'CONSTRAINT `uq_timelines_cycle_name` UNIQUE(`cycle_id`,`name`)',
      'CONSTRAINT `uq_timelines_official_key` UNIQUE(`official_key`)',
      'CONSTRAINT `uq_timeline_steps_position` UNIQUE(`timeline_id`,`position`)',
      'CONSTRAINT `uq_timeline_steps_audience` UNIQUE(`timeline_id`,`audience`)',
      'CONSTRAINT `uq_timeline_users_active_key` UNIQUE(`active_key`)',
    ]) {
      expect(sql, u).toContain(u);
    }
  });

  it('carries every CHECK verbatim', () => {
    for (const c of [
      'CONSTRAINT `chk_cycles_year` CHECK(`year` BETWEEN 2020 AND 2100)',
      "CONSTRAINT `chk_cycles_lifecycle` CHECK((`status` = 'draft' AND `activated_at` IS NULL AND `activated_by` IS NULL AND `closed_at` IS NULL AND `closed_by` IS NULL) OR (`status` = 'active' AND `activated_at` IS NOT NULL AND `activated_by` IS NOT NULL AND `closed_at` IS NULL AND `closed_by` IS NULL) OR (`status` = 'closed' AND `closed_at` IS NOT NULL AND `closed_by` IS NOT NULL))",
      'CONSTRAINT `chk_timeline_steps_position` CHECK(`position` BETWEEN 1 AND 5)',
      'CONSTRAINT `chk_timeline_steps_dates` CHECK(`closes_on` >= `opens_on`)',
      'CONSTRAINT `chk_timeline_steps_round` CHECK(`round` >= 1)',
      'CONSTRAINT `chk_timeline_steps_first_load` CHECK(`position` <> 1 OR `requires_load`)',
      'CONSTRAINT `chk_timeline_users_removed` CHECK((`removed_at` IS NULL AND `removed_by` IS NULL) OR (`removed_at` IS NOT NULL AND `removed_by` IS NOT NULL))',
    ]) {
      expect(sql, c).toContain(c);
    }
  });

  it('carries the case-insensitive name collation, the date columns and the scope flags without defaults', () => {
    expect(sql).toContain(
      '`name` varchar(120) COLLATE utf8mb4_0900_ai_ci NOT NULL,',
    );
    expect(sql).toContain('`opens_on` date NOT NULL,');
    expect(sql).toContain('`closes_on` date NOT NULL,');
    expect(sql).toContain('`all_programs` boolean NOT NULL,');
    expect(sql).toContain('`all_result_types` boolean NOT NULL,');
    expect(sql).toContain('`requires_load` boolean NOT NULL,');
    expect(sql).toContain(
      "`status` enum('draft','active','closed') NOT NULL DEFAULT 'draft',",
    );
  });

  it('carries the composite keys and the two plain indexes', () => {
    expect(sql).toMatch(
      /CONSTRAINT `timeline_programs_timeline_id_program_id_pk` PRIMARY KEY\(`timeline_id`,`program_id`\)/,
    );
    expect(sql).toMatch(
      /CONSTRAINT `timeline_result_types_timeline_id_result_type_key_pk` PRIMARY KEY\(`timeline_id`,`result_type_key`\)/,
    );
    expect(sql).toContain(
      'CREATE INDEX `idx_timelines_cycle` ON `timelines` (`cycle_id`)',
    );
    expect(sql).toContain(
      'CREATE INDEX `idx_timeline_users_timeline` ON `timeline_users` (`timeline_id`)',
    );
  });

  it('gives the four entity tables an auto-increment unsigned id', () => {
    expect(
      sql.match(/`id` int unsigned AUTO_INCREMENT NOT NULL,/g),
    ).toHaveLength(4);
  });

  it('carries the 13 foreign keys (3 + 2 + 1 + 1 + 1 + 5)', () => {
    expect(sql.match(/ADD CONSTRAINT `\w+_fk` FOREIGN KEY/g)).toHaveLength(13);
    expect(sql).toContain('FOREIGN KEY (`cycle_id`) REFERENCES `cycles`(`id`)');
    expect(sql).toContain('FOREIGN KEY (`role_id`) REFERENCES `roles`(`id`)');
  });
});

describe('committed migration 0004 (timeline edit)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const sql = files[4]
    ? readFileSync(`${migrationsDir}${files[4]}`, 'utf8')
    : '';

  it('is named 0004_timeline_edit and registered in the journal', () => {
    expect(files[4]).toBe('0004_timeline_edit.sql');
    const journal = JSON.parse(
      readFileSync(`${migrationsDir}meta/_journal.json`, 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
    expect(journal.entries.map((e) => e.idx).slice(0, 5)).toEqual([
      0, 1, 2, 3, 4,
    ]);
  });

  it('is additive only: ALTER TABLE ... ADD on timelines and one CREATE TABLE, no rewrite (design 5)', () => {
    expect(sql).not.toBe('');
    expect(sql).not.toMatch(
      /\bDROP\b|\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bMODIFY\b|\bRENAME\b/,
    );
    expect(sql).not.toMatch(/\bCHANGE\b/);
    // Every ALTER adds something, to `timelines` or to the new table.
    const alters = sql.match(/\bALTER TABLE [^;]*/g) ?? [];
    expect(alters.length).toBeGreaterThan(0);
    for (const a of alters) {
      expect(a).toMatch(
        /^ALTER TABLE `(timelines|timeline_audit_events)` ADD (`|CONSTRAINT )/,
      );
    }
    // Statements are only ALTER TABLE and CREATE TABLE (plus CREATE INDEX on
    // the new table); nothing else can reach an existing table.
    const statements = sql
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);
    for (const st of statements) {
      expect(st).toMatch(/^(ALTER TABLE|CREATE TABLE|CREATE INDEX) /);
    }
    expect(sql.match(/\bCREATE TABLE\b/g) ?? []).toHaveLength(1);
    expect(sql).toContain('CREATE TABLE `timeline_audit_events`');
    for (const i of sql.match(/\bCREATE (?:UNIQUE )?INDEX [^;]*/g) ?? []) {
      expect(i).toMatch(/ON `timeline_audit_events` /);
    }
  });

  it('adds exactly version, updated_at, updated_by and the last-edit CHECK to timelines', () => {
    const onTimelines = (sql.match(/\bALTER TABLE `timelines` [^;]*/g) ?? [])
      .map((a) => a.replace(/\s+/g, ' ').trim())
      .sort();
    expect(onTimelines).toEqual(
      [
        'ALTER TABLE `timelines` ADD `version` int unsigned DEFAULT 1 NOT NULL',
        'ALTER TABLE `timelines` ADD `updated_at` datetime',
        'ALTER TABLE `timelines` ADD `updated_by` int unsigned',
        'ALTER TABLE `timelines` ADD CONSTRAINT `timelines_updated_by_users_id_fk` FOREIGN KEY (`updated_by`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action',
        'ALTER TABLE `timelines` ADD CONSTRAINT `chk_timelines_updated` CHECK ((`updated_at` IS NULL AND `updated_by` IS NULL) OR (`updated_at` IS NOT NULL AND `updated_by` IS NOT NULL))',
      ].sort(),
    );
  });

  it('gives existing rows version 1: NOT NULL with DEFAULT 1, so no data rewrite is needed (FR-9)', () => {
    expect(sql).toContain('`version` int unsigned DEFAULT 1 NOT NULL');
  });

  it('creates timeline_audit_events with its columns, index and two foreign keys (FR-10, NFR-8)', () => {
    expect(sql).toContain('`id` bigint unsigned AUTO_INCREMENT NOT NULL,');
    expect(sql).toContain("`action` enum('update') NOT NULL,");
    expect(sql).toContain('`changes` json NOT NULL,');
    expect(sql).toContain('`request_id` varchar(64),');
    expect(sql).toContain(
      '`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP',
    );
    expect(sql).toContain(
      'CREATE INDEX `idx_timeline_audit_events_timeline_created` ON `timeline_audit_events` (`timeline_id`,`created_at`)',
    );
    expect(sql).toContain(
      'FOREIGN KEY (`timeline_id`) REFERENCES `timelines`(`id`)',
    );
    expect(sql).toContain('FOREIGN KEY (`actor_id`) REFERENCES `users`(`id`)');
    expect(sql.match(/ADD CONSTRAINT `\w+_fk` FOREIGN KEY/g)).toHaveLength(3);
  });

  it('gives the audit table no update columns (append-only, FR-10)', () => {
    const create =
      sql.match(/CREATE TABLE `timeline_audit_events` \([^;]*\);/)?.[0] ?? '';
    expect(create).not.toBe('');
    expect(create).not.toMatch(/`(updated|ended|revoked|removed|deleted)_\w+`/);
  });
});

// ---------------------------------------------------------------------------
// field-configuration (design 5): five tables, migration 0005.
// ---------------------------------------------------------------------------

// Every column that an update, a removal or a revocation would set. Versions,
// version items and audit events are append-only (FR-12, NFR-8): none of these
// exists on them, so nothing in the schema can record a change to a row.
const mutationColumns = (table: AnyTable) =>
  tableConfig(table)
    .columns.map((c) => c.name)
    .filter((n) => /^(updated|ended|revoked|removed|deleted)_/.test(n));
const primaryKeyOf = (table: AnyTable) =>
  tableConfig(table).primaryKeys.map((pk) => ({
    name: pk.getName(),
    columns: names(pk.columns),
  }));
const notNullOf = (table: AnyTable) =>
  Object.fromEntries(
    tableConfig(table).columns.map((c) => [c.name, c.notNull]),
  );

const FLAGS_CHECK =
  "(`is_core` = 0 AND `is_ai_input` = 0) OR `visibility` = 'assessed'";

describe('field_config_drafts schema (field-configuration design 5, FR-5, FR-8, DD-10)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.fieldConfigDrafts)).toEqual({
      cycle_id: 'int unsigned NOT NULL',
      revision: 'int unsigned NOT NULL',
      updated_at: 'datetime',
      updated_by: 'int unsigned',
    });
  });

  it('is keyed by the cycle: one draft per cycle, created on the first write (DD-10)', () => {
    const cycle = columnOf(schema.fieldConfigDrafts, 'cycle_id');
    expect(cycle.primary).toBe(true);
    expect(primaryKeyOf(schema.fieldConfigDrafts)).toEqual([]);
  });

  it('starts the revision at 0 for a draft created by its first write (FR-8)', () => {
    const revision = columnOf(schema.fieldConfigDrafts, 'revision');
    expect(revision.hasDefault).toBe(true);
    expect(revision.default).toBe(0);
  });

  it('keeps the last-edit columns nullable with no default: a never-edited draft has neither', () => {
    for (const n of ['updated_at', 'updated_by']) {
      expect(columnOf(schema.fieldConfigDrafts, n).notNull, n).toBe(false);
      expect(columnOf(schema.fieldConfigDrafts, n).hasDefault, n).toBe(false);
    }
  });

  it('declares exactly the last-edit CHECK: updated_at and updated_by both set or both NULL', () => {
    expect(checkNames(schema.fieldConfigDrafts)).toEqual([
      'chk_field_config_drafts_updated',
    ]);
    expect(
      checkOf(schema.fieldConfigDrafts, 'chk_field_config_drafts_updated'),
    ).toBe(
      '(`updated_at` IS NULL AND `updated_by` IS NULL) OR (`updated_at` IS NOT NULL AND `updated_by` IS NOT NULL)',
    );
  });

  it('references cycles and the last editor, and has no other key or index', () => {
    expect(foreignKeys(schema.fieldConfigDrafts)).toEqual([
      'cycle_id -> cycles.id',
      'updated_by -> users.id',
    ]);
    expect(uniqueKeys(schema.fieldConfigDrafts)).toEqual({});
    expect(plainIndexes(schema.fieldConfigDrafts)).toEqual({});
  });
});

describe('field_config_draft_items schema (design 5, FR-4, FR-5)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.fieldConfigDraftItems)).toEqual({
      cycle_id: 'int unsigned NOT NULL',
      result_type_key: 'varchar(64) NOT NULL',
      field_key: 'varchar(128) NOT NULL',
      visibility: "enum('hidden','view_only','assessed') NOT NULL",
      is_core: 'boolean NOT NULL',
      is_ai_input: 'boolean NOT NULL',
    });
  });

  it('is keyed by (cycle_id, result_type_key, field_key): one option set per field', () => {
    expect(primaryKeyOf(schema.fieldConfigDraftItems)).toEqual([
      {
        name: 'field_config_draft_items_pk',
        columns: ['cycle_id', 'result_type_key', 'field_key'],
      },
    ]);
  });

  it('has no default on the flags: a missing flag is refused, never read as false', () => {
    for (const n of ['is_core', 'is_ai_input', 'visibility']) {
      expect(columnOf(schema.fieldConfigDraftItems, n).hasDefault, n).toBe(
        false,
      );
      expect(columnOf(schema.fieldConfigDraftItems, n).notNull, n).toBe(true);
    }
  });

  it('names the visibility enum with exactly hidden, view_only and assessed', () => {
    expect(
      columnOf(schema.fieldConfigDraftItems, 'visibility').enumValues,
    ).toEqual(['hidden', 'view_only', 'assessed']);
  });

  it('CHECK: core and AI input are possible only when assessed, so the contradiction cannot be stored (FR-4)', () => {
    expect(checkNames(schema.fieldConfigDraftItems)).toEqual([
      'chk_field_config_draft_items_flags',
    ]);
    expect(
      checkOf(
        schema.fieldConfigDraftItems,
        'chk_field_config_draft_items_flags',
      ),
    ).toBe(FLAGS_CHECK);
  });

  it('references cycles only, with no other key or index', () => {
    expect(foreignKeys(schema.fieldConfigDraftItems)).toEqual([
      'cycle_id -> cycles.id',
    ]);
    expect(uniqueKeys(schema.fieldConfigDraftItems)).toEqual({});
    expect(plainIndexes(schema.fieldConfigDraftItems)).toEqual({});
  });
});

describe('field_config_versions schema (design 5, FR-8, FR-9, FR-12, DD-6)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.fieldConfigVersions)).toEqual({
      id: 'int unsigned NOT NULL',
      cycle_id: 'int unsigned NOT NULL',
      number: 'smallint unsigned NOT NULL',
      catalog_version: 'varchar(32) NOT NULL',
      published_at: 'datetime NOT NULL',
      published_by: 'int unsigned NOT NULL',
      request_id: 'varchar(64)',
    });
  });

  it('keys a version by an auto-increment unsigned id', () => {
    const id = columnOf(schema.fieldConfigVersions, 'id');
    expect(id.primary).toBe(true);
    expect((id as unknown as { autoIncrement: boolean }).autoIncrement).toBe(
      true,
    );
  });

  it('backstops the publish race: one version number per cycle (FR-8, DD-6)', () => {
    expect(uniqueKeys(schema.fieldConfigVersions)).toEqual({
      uq_field_config_versions_cycle_number: ['cycle_id', 'number'],
    });
  });

  it('indexes (cycle_id, published_at) for the latest-version read', () => {
    expect(plainIndexes(schema.fieldConfigVersions)).toEqual({
      idx_field_config_versions_cycle_published: ['cycle_id', 'published_at'],
    });
  });

  it('references cycles and the publisher', () => {
    expect(foreignKeys(schema.fieldConfigVersions)).toEqual([
      'cycle_id -> cycles.id',
      'published_by -> users.id',
    ]);
  });

  it('is append-only: no update columns and no revision (FR-12)', () => {
    expect(mutationColumns(schema.fieldConfigVersions)).toEqual([]);
    const cols = tableConfig(schema.fieldConfigVersions).columns.map(
      (c) => c.name,
    );
    expect(cols).not.toContain('revision');
    expect(cols).not.toContain('version');
  });

  it('leaves only the request id optional', () => {
    expect(notNullOf(schema.fieldConfigVersions)).toEqual({
      id: true,
      cycle_id: true,
      number: true,
      catalog_version: true,
      published_at: true,
      published_by: true,
      request_id: false,
    });
    expect(tableConfig(schema.fieldConfigVersions).checks).toEqual([]);
  });
});

describe('field_config_version_items schema (design 5, DD-2, DD-3, FR-4, FR-12)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.fieldConfigVersionItems)).toEqual({
      version_id: 'int unsigned NOT NULL',
      result_type_key: 'varchar(64) NOT NULL',
      field_key: 'varchar(128) NOT NULL',
      visibility: "enum('hidden','view_only','assessed') NOT NULL",
      is_core: 'boolean NOT NULL',
      is_ai_input: 'boolean NOT NULL',
    });
  });

  it('is keyed by (version_id, result_type_key, field_key): one row per applicable field', () => {
    expect(primaryKeyOf(schema.fieldConfigVersionItems)).toEqual([
      {
        name: 'field_config_version_items_pk',
        columns: ['version_id', 'result_type_key', 'field_key'],
      },
    ]);
  });

  it('CHECK: core and AI input are possible only when assessed, on every published row too (FR-4, DD-3)', () => {
    expect(checkNames(schema.fieldConfigVersionItems)).toEqual([
      'chk_field_config_version_items_flags',
    ]);
    expect(
      checkOf(
        schema.fieldConfigVersionItems,
        'chk_field_config_version_items_flags',
      ),
    ).toBe(FLAGS_CHECK);
  });

  it('references the version it belongs to, with a name inside the 64-character identifier limit', () => {
    expect(foreignKeys(schema.fieldConfigVersionItems)).toEqual([
      'version_id -> field_config_versions.id',
    ]);
    const [fk] = tableConfig(schema.fieldConfigVersionItems).foreignKeys;
    expect(fk.getName().length).toBeLessThanOrEqual(64);
    expect(uniqueKeys(schema.fieldConfigVersionItems)).toEqual({});
    expect(plainIndexes(schema.fieldConfigVersionItems)).toEqual({});
  });

  it('has no default on the flags and is append-only: no update columns (FR-12)', () => {
    for (const n of ['is_core', 'is_ai_input', 'visibility']) {
      expect(columnOf(schema.fieldConfigVersionItems, n).hasDefault, n).toBe(
        false,
      );
    }
    expect(mutationColumns(schema.fieldConfigVersionItems)).toEqual([]);
  });
});

describe('field_config_audit_events schema (design 5, FR-11, NFR-8)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.fieldConfigAuditEvents)).toEqual({
      id: 'bigint unsigned NOT NULL',
      cycle_id: 'int unsigned NOT NULL',
      version_id: 'int unsigned NOT NULL',
      actor_id: 'int unsigned NOT NULL',
      action: "enum('publish') NOT NULL",
      changes: 'json NOT NULL',
      timelines: 'json NOT NULL',
      request_id: 'varchar(64)',
      created_at: 'datetime NOT NULL',
    });
  });

  it('keys the event by an auto-increment bigint and stamps the time by default', () => {
    const id = columnOf(schema.fieldConfigAuditEvents, 'id');
    expect(id.primary).toBe(true);
    expect((id as unknown as { autoIncrement: boolean }).autoIncrement).toBe(
      true,
    );
    expect(
      columnOf(schema.fieldConfigAuditEvents, 'created_at').hasDefault,
    ).toBe(true);
  });

  it('records the one action a publication has: publish', () => {
    expect(
      columnOf(schema.fieldConfigAuditEvents, 'action').enumValues,
    ).toEqual(['publish']);
  });

  it('allows exactly one record per publication: UNIQUE (version_id) (FR-11, NFR-8)', () => {
    expect(uniqueKeys(schema.fieldConfigAuditEvents)).toEqual({
      uq_field_config_audit_events_version: ['version_id'],
    });
  });

  it('indexes (cycle_id, created_at) for the history read', () => {
    expect(plainIndexes(schema.fieldConfigAuditEvents)).toEqual({
      idx_field_config_audit_events_cycle_created: ['cycle_id', 'created_at'],
    });
  });

  it('references the cycle, the version it records and the publisher', () => {
    expect(foreignKeys(schema.fieldConfigAuditEvents)).toEqual([
      'actor_id -> users.id',
      'cycle_id -> cycles.id',
      'version_id -> field_config_versions.id',
    ]);
  });

  it('leaves only the request id optional: a record always names its changes and timelines', () => {
    expect(notNullOf(schema.fieldConfigAuditEvents)).toEqual({
      id: true,
      cycle_id: true,
      version_id: true,
      actor_id: true,
      action: true,
      changes: true,
      timelines: true,
      request_id: false,
      created_at: true,
    });
  });

  it('is append-only: no update columns (FR-12, NFR-8)', () => {
    expect(mutationColumns(schema.fieldConfigAuditEvents)).toEqual([]);
    const cols = tableConfig(schema.fieldConfigAuditEvents).columns.map(
      (c) => c.name,
    );
    expect(cols).not.toContain('revision');
    expect(cols).not.toContain('version');
  });
});

describe('committed migration 0005 (field configuration)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const sql = files[5]
    ? readFileSync(`${migrationsDir}${files[5]}`, 'utf8')
    : '';
  const newTables = [
    'field_config_drafts',
    'field_config_draft_items',
    'field_config_versions',
    'field_config_version_items',
    'field_config_audit_events',
  ];
  const statements = sql
    .split('--> statement-breakpoint')
    .map((x) => x.trim())
    .filter(Boolean);

  it('is named 0005_field_configuration and registered in the journal', () => {
    expect(files[5]).toBe('0005_field_configuration.sql');
    const journal = JSON.parse(
      readFileSync(`${migrationsDir}meta/_journal.json`, 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
    expect(journal.entries.map((e) => e.idx).slice(0, 6)).toEqual([
      0, 1, 2, 3, 4, 5,
    ]);
  });

  it('is additive only: it creates exactly the five new tables and touches no existing one (design 5)', () => {
    expect(sql).not.toBe('');
    expect(sql).not.toMatch(
      /\bDROP\b|\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bMODIFY\b|\bRENAME\b/,
    );
    expect(sql).not.toMatch(/\bCHANGE\b/);
    expect(
      [...sql.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1]).sort(),
    ).toEqual([...newTables].sort());
    // Every statement is a CREATE TABLE, a CREATE INDEX or an ALTER TABLE ...
    // ADD CONSTRAINT (the foreign keys), and each one names one of the five
    // new tables. The CHECKs and keys are inside their CREATE TABLE.
    const tables = newTables.join('|');
    for (const st of statements) {
      expect(st).toMatch(
        new RegExp(
          `^(CREATE TABLE \`(${tables})\` |CREATE (UNIQUE )?INDEX \`\\w+\` ON \`(${tables})\` |ALTER TABLE \`(${tables})\` ADD CONSTRAINT \`\\w+\` FOREIGN KEY )`,
        ),
      );
    }
    // Nothing else can reach an existing table: no ALTER names one.
    for (const a of sql.match(/\bALTER TABLE `\w+`/g) ?? []) {
      expect(a).toMatch(new RegExp(`^ALTER TABLE \`(${tables})\`$`));
    }
  });

  it('carries the two flag CHECKs and the draft last-edit CHECK verbatim', () => {
    expect(sql).toContain(
      `CONSTRAINT \`chk_field_config_draft_items_flags\` CHECK(${FLAGS_CHECK})`,
    );
    expect(sql).toContain(
      `CONSTRAINT \`chk_field_config_version_items_flags\` CHECK(${FLAGS_CHECK})`,
    );
    expect(sql).toContain(
      'CONSTRAINT `chk_field_config_drafts_updated` CHECK((`updated_at` IS NULL AND `updated_by` IS NULL) OR (`updated_at` IS NOT NULL AND `updated_by` IS NOT NULL))',
    );
    expect(sql.match(/CONSTRAINT `\w+` CHECK\(/g)).toHaveLength(3);
  });

  it('carries the two unique keys and the two plain indexes', () => {
    expect(sql).toContain(
      'CONSTRAINT `uq_field_config_versions_cycle_number` UNIQUE(`cycle_id`,`number`)',
    );
    expect(sql).toContain(
      'CONSTRAINT `uq_field_config_audit_events_version` UNIQUE(`version_id`)',
    );
    expect(sql.match(/\bUNIQUE\(/g)).toHaveLength(2);
    expect(sql).toContain(
      'CREATE INDEX `idx_field_config_versions_cycle_published` ON `field_config_versions` (`cycle_id`,`published_at`)',
    );
    expect(sql).toContain(
      'CREATE INDEX `idx_field_config_audit_events_cycle_created` ON `field_config_audit_events` (`cycle_id`,`created_at`)',
    );
    expect(sql.match(/\bCREATE (?:UNIQUE )?INDEX\b/g)).toHaveLength(2);
  });

  it('carries the composite primary keys, the keyed tables and the column definitions', () => {
    expect(sql).toContain(
      'CONSTRAINT `field_config_draft_items_pk` PRIMARY KEY(`cycle_id`,`result_type_key`,`field_key`)',
    );
    expect(sql).toContain(
      'CONSTRAINT `field_config_version_items_pk` PRIMARY KEY(`version_id`,`result_type_key`,`field_key`)',
    );
    expect(sql).toContain(
      'CONSTRAINT `field_config_drafts_cycle_id` PRIMARY KEY(`cycle_id`)',
    );
    expect(sql).toContain(
      'CONSTRAINT `field_config_versions_id` PRIMARY KEY(`id`)',
    );
    expect(sql).toContain(
      'CONSTRAINT `field_config_audit_events_id` PRIMARY KEY(`id`)',
    );
    expect(sql).toContain('`revision` int unsigned NOT NULL DEFAULT 0,');
    expect(sql).toContain('`number` smallint unsigned NOT NULL,');
    expect(sql).toContain(
      "`visibility` enum('hidden','view_only','assessed') NOT NULL,",
    );
    expect(sql).toContain('`is_core` boolean NOT NULL,');
    expect(sql).toContain('`is_ai_input` boolean NOT NULL');
    expect(sql).toContain("`action` enum('publish') NOT NULL,");
    expect(sql).toContain('`timelines` json NOT NULL,');
    expect(sql).toContain(
      '`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP',
    );
  });

  it('carries the nine foreign keys, every one ON DELETE no action ON UPDATE no action', () => {
    const fks = sql.match(/ADD CONSTRAINT `\w+` FOREIGN KEY [^;]*/g) ?? [];
    expect(fks).toHaveLength(9);
    for (const fk of fks) {
      expect(fk).toMatch(/ON DELETE no action ON UPDATE no action$/);
    }
    // 2 (drafts) + 1 (draft items) + 2 (versions) + 1 (version items) + 3 (audit)
    expect(sql.match(/REFERENCES `cycles`\(`id`\)/g)).toHaveLength(4);
    expect(sql.match(/REFERENCES `users`\(`id`\)/g)).toHaveLength(3);
    expect(
      sql.match(/REFERENCES `field_config_versions`\(`id`\)/g),
    ).toHaveLength(2);
  });

  it("keeps every identifier within MySQL's 64-character limit (a longer one is refused only when applied)", () => {
    const identifiers = [...sql.matchAll(/`(\w+)`/g)].map((m) => m[1]);
    expect(identifiers.length).toBeGreaterThan(0);
    expect(identifiers.filter((i) => i.length > 64)).toEqual([]);
  });

  it('gives the append-only tables no update columns (FR-12, NFR-8)', () => {
    for (const t of [
      'field_config_versions',
      'field_config_version_items',
      'field_config_audit_events',
    ]) {
      const create =
        sql.match(new RegExp(`CREATE TABLE \`${t}\` \\([^;]*\\);`))?.[0] ?? '';
      expect(create, t).not.toBe('');
      expect(create, t).not.toMatch(
        /`(updated|ended|revoked|removed|deleted)_\w+`/,
      );
    }
  });
});

// timeline-step-times (design 5, DD-6): migration 0006 is the one that is NOT
// additive. It renames and retypes the two step columns and rewrites the
// closing time of every stored step, so it carries a manual down script (NFR-3).
describe('committed migration 0006 (timeline step times)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const statementsOf = (text: string) =>
    text
      .replace(/^--(?!>).*$/gm, '')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);
  const up = files[6] ? read(`${migrationsDir}${files[6]}`) : '';
  const downPath = `${migrationsDir}rollback/0006_timeline_step_times.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';

  it('is named 0006_timeline_step_times and registered in the journal as the seventh entry', () => {
    expect(files[6]).toBe('0006_timeline_step_times.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
    expect(journal.entries[6]).toMatchObject({
      idx: 6,
      tag: '0006_timeline_step_times',
    });
  });

  it('holds exactly the four steps of design 5, in order: drop the check, rename and retype, rewrite closes_at, add the strict check', () => {
    expect(statementsOf(up)).toEqual([
      'ALTER TABLE `timeline_steps` DROP CHECK `chk_timeline_steps_dates`;',
      'ALTER TABLE `timeline_steps` CHANGE COLUMN `opens_on` `opens_at` datetime NOT NULL, CHANGE COLUMN `closes_on` `closes_at` datetime NOT NULL;',
      "UPDATE `timeline_steps` SET `closes_at` = TIMESTAMP(DATE(`closes_at`), '23:59:00');",
      'ALTER TABLE `timeline_steps` ADD CONSTRAINT `chk_timeline_steps_dates` CHECK (`closes_at` > `opens_at`);',
    ]);
  });

  it('sets every stored closing time to 23:59 of its day, with no row filter (S-6, FR-11)', () => {
    const update = statementsOf(up).find((st) => st.startsWith('UPDATE')) ?? '';
    expect(update).toContain("'23:59:00'");
    expect(update).not.toMatch(/\bWHERE\b/);
    // The opening time is not touched: the type change already makes it 00:00:00.
    expect(update).not.toContain('`opens_at`');
  });

  it('touches only timeline_steps and stays out of the audit table (FR-12: old records are not rewritten)', () => {
    const touched = statementsOf(up).map((st) => /`(\w+)`/.exec(st)?.[1]);
    expect(touched).toEqual(Array<string>(4).fill('timeline_steps'));
    expect(up).not.toContain('timeline_audit_events');
    expect(up).not.toMatch(/\bDROP TABLE\b|\bDELETE FROM\b|\bTRUNCATE\b/);
  });

  it('has a down script that reverses the four steps: drop the strict check, retype and rename back to DATE, add the old check', () => {
    expect(statementsOf(down)).toEqual([
      'ALTER TABLE `timeline_steps` DROP CHECK `chk_timeline_steps_dates`;',
      'ALTER TABLE `timeline_steps` CHANGE COLUMN `opens_at` `opens_on` date NOT NULL, CHANGE COLUMN `closes_at` `closes_on` date NOT NULL;',
      'ALTER TABLE `timeline_steps` ADD CONSTRAINT `chk_timeline_steps_dates` CHECK (`closes_on` >= `opens_on`);',
    ]);
  });

  it('documents that the down script is lossy for times other than 00:00 and 23:59 (NFR-3)', () => {
    expect(down).toMatch(/lossy/i);
    expect(down).toMatch(/00:00/);
    expect(down).toMatch(/23:59/);
  });

  it('leaves the applied migrations alone: 0003 still creates the day columns and the old check', () => {
    const created = read(`${migrationsDir}${files[3]}`);
    expect(created).toContain('`opens_on` date NOT NULL,');
    expect(created).toContain(
      'CONSTRAINT `chk_timeline_steps_dates` CHECK(`closes_on` >= `opens_on`)',
    );
  });
});

// ---------------------------------------------------------------------------
// step-1-loads (design 5.1-5.3): timeline_loads, timeline_results and the two
// new audit actions, migration 0007.
// ---------------------------------------------------------------------------

describe('timeline_loads schema (step-1-loads design 5.1, FR-2, FR-5, NFR-6)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.timelineLoads)).toEqual({
      id: 'int unsigned NOT NULL',
      cycle_id: 'int unsigned NOT NULL',
      timeline_id: 'int unsigned NOT NULL',
      timeline_step_id: 'int unsigned NOT NULL',
      phase_year: 'smallint unsigned NOT NULL',
      scope: 'json NOT NULL',
      status: "enum('running','completed','failed') NOT NULL",
      running_key: 'int unsigned',
      total: 'int unsigned',
      processed: 'int unsigned NOT NULL',
      summary: 'json',
      failure_reason: 'varchar(64)',
      started_by: 'int unsigned NOT NULL',
      started_at: 'datetime NOT NULL',
      heartbeat_at: 'datetime NOT NULL',
      finished_at: 'datetime',
      request_id: 'varchar(64)',
      round: 'tinyint unsigned NOT NULL',
      step_position: 'tinyint unsigned NOT NULL',
      early_cells: 'json',
    });
  });

  it('derives running_key as the cycle id while running, NULL otherwise (FR-2, DD-2)', () => {
    expect(generatedSql(schema.timelineLoads, 'running_key')).toBe(
      "IF(`status` = 'running', `cycle_id`, NULL)",
    );
  });

  it('keeps one running load per cycle with a unique key over running_key (FR-2, NFR-6)', () => {
    expect(uniqueKeys(schema.timelineLoads)).toEqual({
      uq_timeline_loads_running_key: ['running_key'],
    });
  });

  it('indexes (timeline_id, id) for the list of a timeline (design 5.1)', () => {
    expect(plainIndexes(schema.timelineLoads)).toEqual({
      idx_timeline_loads_timeline_id: ['timeline_id', 'id'],
    });
  });

  it('references the cycle, the timeline, the step and the starter', () => {
    expect(foreignKeys(schema.timelineLoads)).toEqual([
      'cycle_id -> cycles.id',
      'started_by -> users.id',
      'timeline_id -> timelines.id',
      'timeline_step_id -> timeline_steps.id',
    ]);
  });

  it('leaves total, summary, failure_reason, finished_at and request_id optional; the lease clocks have no default (DD-6)', () => {
    const notNull = Object.fromEntries(
      tableConfig(schema.timelineLoads).columns.map((c) => [c.name, c.notNull]),
    );
    expect(
      Object.keys(notNull).filter((n) => !notNull[n] && n !== 'running_key'),
    ).toEqual([
      'total',
      'summary',
      'failure_reason',
      'finished_at',
      'request_id',
      'early_cells',
    ]);
    for (const n of ['started_at', 'heartbeat_at']) {
      expect(columnOf(schema.timelineLoads, n).hasDefault, n).toBe(false);
    }
  });

  // timeline-sync design 5.2, FR-2, FR-10: a load from before 0008 reads as
  // round 1, position 1, so both defaults are 1.
  it('records the round and the step position of the sync, both defaulting to 1 (FR-2, FR-10)', () => {
    for (const n of ['round', 'step_position']) {
      expect(columnOf(schema.timelineLoads, n).hasDefault, n).toBe(true);
      expect(columnOf(schema.timelineLoads, n).default, n).toBe(1);
    }
  });

  it('bounds the round to 1..2 and the position to 1..5 with CHECKs (design 5.2)', () => {
    expect(checkNames(schema.timelineLoads)).toEqual([
      'chk_timeline_loads_round',
      'chk_timeline_loads_step_position',
    ]);
    expect(checkOf(schema.timelineLoads, 'chk_timeline_loads_round')).toBe(
      '`round` IN (1, 2)',
    );
    expect(
      checkOf(schema.timelineLoads, 'chk_timeline_loads_step_position'),
    ).toBe('`step_position` BETWEEN 1 AND 5');
  });
});

describe('timeline_results schema (step-1-loads design 5.2, FR-4, FR-5, NFR-6)', () => {
  it('has exactly these columns and types', () => {
    expect(shape(schema.timelineResults)).toEqual({
      id: 'bigint unsigned NOT NULL',
      cycle_id: 'int unsigned NOT NULL',
      timeline_id: 'int unsigned NOT NULL',
      load_id: 'int unsigned NOT NULL',
      result_code: 'int unsigned NOT NULL',
      result_id: 'int unsigned NOT NULL',
      phase_year: 'smallint unsigned NOT NULL',
      program_clarisa_id: 'int unsigned NOT NULL',
      result_type_key: 'varchar(64) NOT NULL',
      status: "enum('pending','auto_validated','not_in_qa') NOT NULL",
      kp_group: "enum('not_in_qa','auto_checked','review')",
      awaits_step: 'tinyint unsigned',
      snapshot_sk: 'varchar(160) NOT NULL',
      snapshot_hash: 'char(64) NOT NULL',
      catalog_version: 'varchar(32) NOT NULL',
      created_at: 'datetime NOT NULL',
      ended_at: 'datetime',
      end_reason:
        "enum('timeline_closed','released_qaed','released_not_qaed','returned','not_finished')",
      active_key: 'varchar(32)',
      entry_round: 'tinyint unsigned NOT NULL',
      previous_membership_id: 'bigint unsigned',
      changed_fields: 'json',
      title: 'varchar(1000) COLLATE utf8mb4_0900_ai_ci',
      reporting_state: "enum('removed','not_submitted')",
      reporting_checked_at: 'datetime',
      round_one_unfinished_at: 'datetime',
      round_one_unreviewed_keys: 'json',
      moved_early_at: 'datetime',
      kp_type: 'varchar(255) COLLATE utf8mb4_bin',
      kp_type_key: 'varchar(64) COLLATE utf8mb4_bin',
      kp_is_melia: 'boolean',
      is_replicated: 'boolean',
      moved_to_step_two_at: 'datetime',
      step_two_move_id: 'int unsigned',
      lead_center_id: 'varchar(32) COLLATE utf8mb4_0900_ai_ci',
      lead_center_label: 'varchar(255) COLLATE utf8mb4_0900_ai_ci',
      lead_center_read_at: 'datetime',
    });
  });

  it('stores both the result code and the phase result id (FR-5)', () => {
    expect(columnOf(schema.timelineResults, 'result_code').notNull).toBe(true);
    expect(columnOf(schema.timelineResults, 'result_id').notNull).toBe(true);
  });

  it('derives active_key as cycle#result_code while the membership has not ended (FR-4, DD-2)', () => {
    expect(generatedSql(schema.timelineResults, 'active_key')).toBe(
      "IF(`ended_at` IS NULL, CONCAT(`cycle_id`, '#', `result_code`), NULL)",
    );
  });

  it('keeps one active membership per result and cycle, and one membership per timeline, result and round (FR-5, DD-2)', () => {
    expect(uniqueKeys(schema.timelineResults)).toEqual({
      uq_timeline_results_active_key: ['active_key'],
      uq_timeline_results_timeline_code_round: [
        'timeline_id',
        'result_code',
        'entry_round',
      ],
    });
    // The step-1 key (timeline_id, result_code) is gone: it would refuse the
    // round-2 membership.
    expect(Object.keys(uniqueKeys(schema.timelineResults))).not.toContain(
      'uq_timeline_results_timeline_code',
    );
  });

  it('stores the entry round, 1 or 2, defaulting to 1 so existing rows keep their meaning (FR-2, NFR-5)', () => {
    const col = columnOf(schema.timelineResults, 'entry_round');
    expect(col.notNull).toBe(true);
    expect(col.default).toBe(1);
    expect(
      checkOf(schema.timelineResults, 'chk_timeline_results_entry_round'),
    ).toBe('`entry_round` IN (1, 2)');
  });

  it('bounds changed_fields at 96 keys: the largest catalog type has 70 top-level fields (P-9, NFR-3)', () => {
    expect(columnOf(schema.timelineResults, 'changed_fields').notNull).toBe(
      false,
    );
    expect(
      checkOf(schema.timelineResults, 'chk_timeline_results_changed_fields'),
    ).toBe('`changed_fields` IS NULL OR JSON_LENGTH(`changed_fields`) <= 96');
    expect(checkNames(schema.timelineResults)).toEqual([
      'chk_timeline_results_changed_fields',
      'chk_timeline_results_entry_round',
    ]);
  });

  it('adds returned, then not_finished, to the end reasons and keeps released_not_qaed, reserved (FR-6, S-7)', () => {
    expect(schema.timelineResultEndReasons).toEqual([
      'timeline_closed',
      'released_qaed',
      'released_not_qaed',
      'returned',
      'not_finished',
    ]);
  });

  it('leaves previous_membership_id optional: NULL means no earlier snapshot in the cycle (FR-8)', () => {
    const col = columnOf(schema.timelineResults, 'previous_membership_id');
    expect(col.notNull).toBe(false);
    expect(col.hasDefault).toBe(false);
  });

  it('indexes result_code for the history of a result', () => {
    expect(plainIndexes(schema.timelineResults)).toEqual({
      idx_timeline_results_result_code: ['result_code'],
    });
  });

  it('references the cycle, the timeline, the load and the earlier membership (FR-8)', () => {
    expect(foreignKeys(schema.timelineResults)).toEqual([
      'cycle_id -> cycles.id',
      'load_id -> timeline_loads.id',
      'previous_membership_id -> timeline_results.id',
      'step_two_move_id -> step_two_moves.id',
      'timeline_id -> timelines.id',
    ]);
  });
});

describe('committed migration 0007 (step-1 loads)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const sql = files[7]
    ? readFileSync(`${migrationsDir}${files[7]}`, 'utf8')
    : '';
  const statements = sql
    .split('--> statement-breakpoint')
    .map((x) => x.trim())
    .filter(Boolean);

  it('is named 0007_timeline_loads and is the eighth journal entry', () => {
    expect(files[7]).toBe('0007_timeline_loads.sql');
    const journal = JSON.parse(
      readFileSync(`${migrationsDir}meta/_journal.json`, 'utf8'),
    ) as { entries: { idx: number; tag: string }[] };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
    expect(journal.entries[7]).toMatchObject({
      idx: 7,
      tag: '0007_timeline_loads',
    });
  });

  it('is additive: only CREATE TABLE, CREATE INDEX, ALTER ... ADD and the MODIFY of the audit enum (NFR-3)', () => {
    expect(sql).not.toBe('');
    expect(sql).not.toMatch(
      /\bDROP\b|\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bRENAME\b|\bCHANGE\b/,
    );
    for (const st of statements) {
      expect(st).toMatch(
        /^(CREATE TABLE|CREATE INDEX|ALTER TABLE `\w+` ADD CONSTRAINT|ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action` )/,
      );
    }
    expect(sql.match(/\bMODIFY\b/g) ?? []).toHaveLength(1);
    expect(sql.match(/\bCREATE TABLE\b/g) ?? []).toHaveLength(2);
  });

  it('only alters its own two tables, plus the action column of the audit table', () => {
    for (const a of sql.match(/\bALTER TABLE `\w+`/g) ?? []) {
      expect(a).toMatch(
        /`(timeline_loads|timeline_results|timeline_audit_events)`$/,
      );
    }
    expect(sql).toContain(
      "ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action` enum('update','load_start','load_end') NOT NULL;",
    );
  });

  it('keeps update first in the enum, so existing audit rows stay valid', () => {
    expect(sql).toContain("enum('update','load_start','load_end')");
  });

  it('carries the running_key generated column and its unique key as SQL (FR-2, NFR-6)', () => {
    expect(sql).toContain(
      "`running_key` int unsigned GENERATED ALWAYS AS (IF(`status` = 'running', `cycle_id`, NULL)) STORED",
    );
    expect(sql).toContain(
      'CONSTRAINT `uq_timeline_loads_running_key` UNIQUE(`running_key`)',
    );
  });

  it('carries the active_key generated column and its unique key as SQL (FR-4, NFR-6)', () => {
    expect(sql).toContain(
      "`active_key` varchar(32) GENERATED ALWAYS AS (IF(`ended_at` IS NULL, CONCAT(`cycle_id`, '#', `result_code`), NULL)) STORED",
    );
    expect(sql).toContain(
      'CONSTRAINT `uq_timeline_results_active_key` UNIQUE(`active_key`)',
    );
  });

  it('carries the unique (timeline_id, result_code) over all memberships (S-5, DD-3)', () => {
    expect(sql).toContain(
      'CONSTRAINT `uq_timeline_results_timeline_code` UNIQUE(`timeline_id`,`result_code`)',
    );
  });

  it('carries the two plain indexes of design 5.1 and 5.2', () => {
    expect(sql).toContain(
      'CREATE INDEX `idx_timeline_loads_timeline_id` ON `timeline_loads` (`timeline_id`,`id`)',
    );
    expect(sql).toContain(
      'CREATE INDEX `idx_timeline_results_result_code` ON `timeline_results` (`result_code`)',
    );
  });

  it('carries the foreign keys of both tables, none longer than 64 characters, all no action', () => {
    const fks = sql.match(/ADD CONSTRAINT `(\w+)` FOREIGN KEY/g) ?? [];
    expect(fks).toHaveLength(7);
    for (const m of sql.matchAll(/CONSTRAINT `(\w+)`/g)) {
      expect(m[1]!.length, m[1]).toBeLessThanOrEqual(64);
    }
    expect(sql.match(/ON DELETE no action ON UPDATE no action/g)).toHaveLength(
      7,
    );
  });

  it('gives neither new table a column that deletes or reopens a row (rows are never deleted)', () => {
    expect(sql).not.toMatch(/`(deleted|removed|revoked)_\w+`/);
  });
});

// ---------------------------------------------------------------------------
// timeline-sync (design 5.1, 5.2, DD-2, DD-5): migration 0008. The expected SQL
// below is written from the design, not copied from the generated file.
// ---------------------------------------------------------------------------

describe('committed migration 0008 (timeline sync rounds)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[8] ? read(`${migrationsDir}${files[8]}`) : '';
  const statementsOf = (text: string) =>
    text
      .replace(/^--(?!>).*$/gm, '')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);
  const statements = statementsOf(up);
  const downPath = `${migrationsDir}rollback/0008_timeline_sync_rounds.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';
  // Index of the statement that contains `fragment`; fails when none does.
  const at = (fragment: string) => {
    const i = statements.findIndex((s) => s.includes(fragment));
    expect(i, `a statement containing ${fragment}`).toBeGreaterThanOrEqual(0);
    return i;
  };

  it('is named 0008_timeline_sync_rounds and is the ninth journal entry', () => {
    expect(files[8]).toBe('0008_timeline_sync_rounds.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
    expect(journal.entries[8]).toMatchObject({
      idx: 8,
      tag: '0008_timeline_sync_rounds',
    });
  });

  it('adds the round and the step position to timeline_loads, defaulting to 1 (design 5.2, FR-10)', () => {
    expect(up).toMatch(
      /ALTER TABLE `timeline_loads` ADD `round` tinyint unsigned (NOT NULL DEFAULT 1|DEFAULT 1 NOT NULL);/,
    );
    expect(up).toMatch(
      /ALTER TABLE `timeline_loads` ADD `step_position` tinyint unsigned (NOT NULL DEFAULT 1|DEFAULT 1 NOT NULL);/,
    );
    expect(up).toMatch(
      /ADD CONSTRAINT `chk_timeline_loads_round` CHECK ?\(`round` IN \(1, 2\)\)/,
    );
    expect(up).toMatch(
      /ADD CONSTRAINT `chk_timeline_loads_step_position` CHECK ?\(`step_position` BETWEEN 1 AND 5\)/,
    );
  });

  it('adds entry_round to timeline_results, NOT NULL, default 1, CHECK 1 or 2, so every existing row becomes round 1 (design 5.1, NFR-5)', () => {
    expect(up).toMatch(
      /ALTER TABLE `timeline_results` ADD `entry_round` tinyint unsigned (NOT NULL DEFAULT 1|DEFAULT 1 NOT NULL);/,
    );
    expect(up).toMatch(
      /ADD CONSTRAINT `chk_timeline_results_entry_round` CHECK ?\(`entry_round` IN \(1, 2\)\)/,
    );
  });

  it('adds previous_membership_id (NULL) as a self foreign key and changed_fields (json NULL) with a 96-key CHECK (design 5.1, P-9)', () => {
    expect(up).toContain(
      'ALTER TABLE `timeline_results` ADD `previous_membership_id` bigint unsigned;',
    );
    expect(up).toContain(
      'ALTER TABLE `timeline_results` ADD `changed_fields` json;',
    );
    expect(up).toMatch(
      /ADD CONSTRAINT `chk_timeline_results_changed_fields` CHECK ?\(`changed_fields` IS NULL OR JSON_LENGTH\(`changed_fields`\) <= 96\)/,
    );
    expect(up).toMatch(
      /ADD CONSTRAINT `timeline_results_previous_membership_id_timeline_results_id_fk` FOREIGN KEY \(`previous_membership_id`\) REFERENCES `timeline_results`\(`id`\) ON DELETE no action ON UPDATE no action/,
    );
  });

  it('adds returned to the end_reason enum at the end, keeping released_not_qaed and the order of the old values (FR-6, S-7)', () => {
    expect(up).toContain(
      "ALTER TABLE `timeline_results` MODIFY COLUMN `end_reason` enum('timeline_closed','released_qaed','released_not_qaed','returned');",
    );
  });

  it('swaps the unique key: the (timeline_id, result_code, entry_round) key is added, then the old one dropped (FR-5, DD-2)', () => {
    expect(up).toMatch(
      /`uq_timeline_results_timeline_code_round` UNIQUE ?\(`timeline_id`,\s?`result_code`,\s?`entry_round`\)/,
    );
    expect(up.match(/\bDROP\b/g) ?? []).toHaveLength(1);
    expect(up).toContain(
      'ALTER TABLE `timeline_results` DROP INDEX `uq_timeline_results_timeline_code`;',
    );
    // timeline_id carries a foreign key that needs an index starting with it:
    // dropping first would fail, or leave the table uncovered.
    expect(
      at('ADD CONSTRAINT `uq_timeline_results_timeline_code_round`'),
    ).toBeLessThan(at('DROP INDEX `uq_timeline_results_timeline_code`'));
    // The entry_round column exists before the key that names it.
    expect(at('ADD `entry_round`')).toBeLessThan(
      at('uq_timeline_results_timeline_code_round'),
    );
  });

  it('keeps every row and every other key: no data statement, nothing dropped but the old unique key, no table created', () => {
    expect(up).not.toMatch(
      /\bINSERT INTO\b|\bUPDATE `\w+` SET\b|\bDELETE FROM\b|\bTRUNCATE\b|\bRENAME\b|\bCHANGE\b|\bCREATE TABLE\b/,
    );
    expect(up).not.toMatch(/active_key|idx_timeline_results_result_code/);
    for (const a of up.match(/\bALTER TABLE `\w+`/g) ?? []) {
      expect(a).toMatch(/`(timeline_loads|timeline_results)`$/);
    }
    for (const m of up.matchAll(/CONSTRAINT `(\w+)`/g)) {
      expect(m[1]!.length, m[1]).toBeLessThanOrEqual(64);
    }
  });

  it('leaves the applied migration 0007 alone: it still creates the step-1 key', () => {
    expect(read(`${migrationsDir}${files[7]}`)).toContain(
      'CONSTRAINT `uq_timeline_results_timeline_code` UNIQUE(`timeline_id`,`result_code`)',
    );
  });

  describe('manual down script (NFR-5)', () => {
    it('exists and is applied by a human, never by drizzle-kit', () => {
      expect(down).not.toBe('');
      expect(down).toMatch(/human/i);
      expect(down).toMatch(/backup/i);
    });

    it('refuses when any (timeline_id, result_code) has two rows: a pre-check SELECT, and the old key is re-added first so the engine refuses the duplicate', () => {
      expect(down).toMatch(
        /SELECT[^;]*`timeline_id`,\s*`result_code`[^;]*GROUP BY `timeline_id`,\s*`result_code`[^;]*HAVING COUNT\(\*\) > 1/i,
      );
      const st = statementsOf(down);
      expect(st[0]).toBe(
        'ALTER TABLE `timeline_results` ADD CONSTRAINT `uq_timeline_results_timeline_code` UNIQUE(`timeline_id`, `result_code`);',
      );
    });

    it('says it is lossy for the round columns and refuses while a returned row exists', () => {
      expect(down).toMatch(/lossy/i);
      expect(down).toMatch(/returned/);
      expect(down).toMatch(
        /SELECT COUNT\(\*\) FROM `?timeline_results`? WHERE `?end_reason`? = 'returned';/,
      );
      // The MODIFY is statement index 1: both refusals happen before anything is lost.
      expect(statementsOf(down)[1]).toBe(
        "ALTER TABLE `timeline_results` MODIFY COLUMN `end_reason` enum('timeline_closed','released_qaed','released_not_qaed');",
      );
    });

    it('tells the human to delete the 0008 row of __drizzle_migrations after a rollback', () => {
      expect(down).toMatch(/__drizzle_migrations/);
    });

    it('reverses every forward change, in an order MySQL accepts', () => {
      const st = statementsOf(down);
      expect(st.slice(1)).toEqual([
        "ALTER TABLE `timeline_results` MODIFY COLUMN `end_reason` enum('timeline_closed','released_qaed','released_not_qaed');",
        'ALTER TABLE `timeline_results` DROP FOREIGN KEY `timeline_results_previous_membership_id_timeline_results_id_fk`;',
        'ALTER TABLE `timeline_results` DROP CHECK `chk_timeline_results_changed_fields`;',
        'ALTER TABLE `timeline_results` DROP CHECK `chk_timeline_results_entry_round`;',
        'ALTER TABLE `timeline_results` DROP INDEX `uq_timeline_results_timeline_code_round`;',
        'ALTER TABLE `timeline_results` DROP COLUMN `previous_membership_id`, DROP COLUMN `changed_fields`, DROP COLUMN `entry_round`;',
        'ALTER TABLE `timeline_loads` DROP CHECK `chk_timeline_loads_round`;',
        'ALTER TABLE `timeline_loads` DROP CHECK `chk_timeline_loads_step_position`;',
        'ALTER TABLE `timeline_loads` DROP COLUMN `round`, DROP COLUMN `step_position`;',
      ]);
    });
  });
});

// step-1-assessment (design 5): migration 0009. The expected SQL below is
// written from the design and read from the GENERATED file, never from the TS
// schema objects, so a schema that drizzle-kit renders differently fails here.
// ---------------------------------------------------------------------------

describe('committed migration 0009 (assessment)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[9] ? read(`${migrationsDir}${files[9]}`) : '';
  const statementsOf = (text: string) =>
    text
      .replace(/^--(?!>).*$/gm, '')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);
  const downPath = `${migrationsDir}rollback/0009_assessment.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';
  // The CREATE TABLE statement of one table.
  const tableSql = (name: string) => {
    const found = statementsOf(up).find((s) =>
      s.startsWith(`CREATE TABLE \`${name}\` (`),
    );
    expect(found, `CREATE TABLE ${name}`).toBeDefined();
    return found!;
  };
  const enumOf = (members: readonly string[]) =>
    `enum(${members.map((m) => `'${m}'`).join(',')})`;
  const COMMENT_STATES = [
    'open',
    'withdrawn',
    'clarification_requested',
    'accepted',
    'accepted_with_comment',
    'disagreed',
    'escalated',
    'tpb_sided_program',
    'tpb_sided_assessor',
    'done',
  ];

  it('is named 0009_assessment and is the tenth journal entry', () => {
    expect(files[9]).toBe('0009_assessment.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    // Journal order is apply order: 0028 precedes 0027 there (its when is lower), so compare the set of tags.
    expect(
      journal.entries.map((e) => e.tag).sort((a, b) => a.localeCompare(b)),
    ).toEqual(
      files.map((f) => f.replace(/\.sql$/, '')),
    );
    expect(journal.entries[9]).toMatchObject({
      idx: 9,
      tag: '0009_assessment',
    });
  });

  it('creates exactly the seven assessment tables and drops nothing', () => {
    expect(
      [...up.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1]).sort(),
    ).toEqual(
      [
        'assessment_audit_events',
        'assessment_comments',
        'assessment_field_validations',
        'assessment_releases',
        'comment_events',
        'quick_comments',
        'result_assessments',
      ].sort(),
    );
    expect(up).not.toMatch(/\bDROP\b/);
  });

  it('allows one assessment per membership and step (FR-17)', () => {
    expect(tableSql('result_assessments')).toMatch(
      /CONSTRAINT `uq_result_assessments_membership_step` UNIQUE\(`timeline_result_id`,\s?`step_position`\)/,
    );
  });

  it('keeps finished_at, finished_by and the status in step (chk_result_assessments_finished)', () => {
    expect(tableSql('result_assessments')).toContain(
      "CONSTRAINT `chk_result_assessments_finished` CHECK((`status` = 'pending' AND `finished_at` IS NULL AND `finished_by` IS NULL) OR (`status` <> 'pending' AND `finished_at` IS NOT NULL AND `finished_by` IS NOT NULL))",
    );
  });

  it('types the assessment status exactly as design 5 (FR-19)', () => {
    expect(tableSql('result_assessments')).toContain(
      `\`status\` ${enumOf(['pending', 'quality_assessed', 'returned'])} NOT NULL DEFAULT 'pending'`,
    );
  });

  it('keys the validations by assessment and field (FR-10)', () => {
    expect(tableSql('assessment_field_validations')).toMatch(
      /PRIMARY KEY\(`assessment_id`,\s?`field_key`\)/,
    );
  });

  it('allows one release per end (FR-18, NFR-3)', () => {
    expect(tableSql('assessment_releases')).toMatch(
      /CONSTRAINT `uq_assessment_releases_assessment` UNIQUE\(`assessment_id`\)/,
    );
  });

  it('allows one quick comment per role and body hash (FR-12)', () => {
    expect(tableSql('quick_comments')).toMatch(
      /CONSTRAINT `uq_quick_comments_role_hash` UNIQUE\(`role_code`,\s?`body_hash`\)/,
    );
  });

  it('ties withdrawn_at to the withdrawn state (chk_comment_withdrawn)', () => {
    expect(tableSql('assessment_comments')).toContain(
      "CONSTRAINT `chk_comment_withdrawn` CHECK((`withdrawn_at` IS NULL AND `state` <> 'withdrawn') OR (`withdrawn_at` IS NOT NULL AND `state` = 'withdrawn'))",
    );
  });

  it('caps the stored value copy at 64 KiB (NFR-7, chk_value_copy_size)', () => {
    expect(tableSql('assessment_comments')).toContain(
      'CONSTRAINT `chk_value_copy_size` CHECK(LENGTH(`value_copy`) <= 65536)',
    );
  });

  it('declares every TRD 7.3 comment state, in comments and in their events (DD-10)', () => {
    expect(tableSql('assessment_comments')).toContain(
      `\`state\` ${enumOf(COMMENT_STATES)} NOT NULL DEFAULT 'open'`,
    );
    expect(tableSql('comment_events')).toContain(
      `\`from_state\` ${enumOf(COMMENT_STATES)},`,
    );
    expect(tableSql('comment_events')).toContain(
      `\`to_state\` ${enumOf(COMMENT_STATES)} NOT NULL`,
    );
  });

  it('types the audit action exactly as design 5 (FR-21)', () => {
    expect(tableSql('assessment_audit_events')).toContain(
      `\`action\` ${enumOf([
        'validate',
        'unvalidate',
        'check_all',
        'uncheck_all',
        'comment_add',
        'comment_withdraw',
        'quick_comment_save',
        'end_quality_assessed',
        'end_returned',
        'release_sent',
        'release_refused',
      ])} NOT NULL`,
    );
  });

  it('types the release outcome and status exactly as design 5 (FR-18)', () => {
    const t = tableSql('assessment_releases');
    expect(t).toContain(`\`outcome\` ${enumOf(['qaed', 'not_qaed'])} NOT NULL`);
    expect(t).toContain(
      `\`status\` ${enumOf(['pending', 'sent', 'refused'])} NOT NULL DEFAULT 'pending'`,
    );
  });

  it('adds title varchar(1000) with an explicit _ci collation to timeline_results (FR-24)', () => {
    expect(up).toContain(
      'ALTER TABLE `timeline_results` ADD `title` varchar(1000) COLLATE utf8mb4_0900_ai_ci;',
    );
  });

  it('makes every foreign key ON DELETE no action and keeps every identifier within 64 characters', () => {
    const fks = [...up.matchAll(/ADD CONSTRAINT `(\w+)` FOREIGN KEY[^;]*;/g)];
    expect(fks.length).toBeGreaterThan(0);
    for (const m of fks) {
      expect(m[0], m[1]).toContain('ON DELETE no action ON UPDATE no action');
    }
    for (const m of up.matchAll(/CONSTRAINT `(\w+)`/g)) {
      expect(m[1].length, m[1]).toBeLessThanOrEqual(64);
    }
  });

  describe('rollback/0009_assessment.down.sql', () => {
    it('drops exactly the seven tables, child first, and then the title column', () => {
      expect(statementsOf(down)).toEqual([
        'DROP TABLE `assessment_releases`;',
        'DROP TABLE `assessment_audit_events`;',
        'DROP TABLE `comment_events`;',
        'DROP TABLE `assessment_comments`;',
        'DROP TABLE `assessment_field_validations`;',
        'DROP TABLE `quick_comments`;',
        'DROP TABLE `result_assessments`;',
        'ALTER TABLE `timeline_results` DROP COLUMN `title`;',
      ]);
    });

    it('tells the human it is lossy and to delete the 0009 row of __drizzle_migrations', () => {
      expect(down).toMatch(/LOSSY/);
      expect(down).toMatch(/__drizzle_migrations/);
    });
  });
});

// @akili-spec assessment/ai-suggestions
describe('committed migration 0010 (ai_suggestion_usage)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[10] ? read(`${migrationsDir}${files[10]}`) : '';
  const downPath = `${migrationsDir}rollback/0010_ai_suggestion_usage.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';
  const columns = Object.values(getTableConfig(aiSuggestionUsage).columns).map(
    (c) => c.name,
  );

  it('is named 0010_ai_suggestion_usage and is the eleventh journal entry', () => {
    expect(files[10]).toBe('0010_ai_suggestion_usage.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    expect(journal.entries[10]).toMatchObject({
      idx: 10,
      tag: '0010_ai_suggestion_usage',
    });
  });

  it('creates only ai_suggestion_usage and alters no other table', () => {
    expect([...up.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1])).toEqual([
      'ai_suggestion_usage',
    ]);
    expect(up).not.toMatch(/ALTER TABLE `(?!ai_suggestion_usage)/);
    expect(up).not.toMatch(/DROP /);
  });

  it('has no user column: it measures the AI, never the reviewers (NFR-3)', () => {
    for (const name of columns) {
      expect(name, name).not.toMatch(
        /user|author|actor|_by$|created_by|email|nickname/,
      );
    }
    expect(columns).not.toContain('body');
    expect(columns).not.toContain('comment_text');
  });

  it('dedupes shown, copied and validated_above_ai per suggestion, membership and step, and comment_saved per comment', () => {
    expect(up).toContain(
      "`dedupe_action` varchar(32) GENERATED ALWAYS AS (IF(`action` = 'comment_saved', NULL, `action`)) STORED",
    );
    expect(up).toContain(
      'CONSTRAINT `uq_ai_usage_once` UNIQUE(`suggestion_id`,`timeline_result_id`,`step_position`,`dedupe_action`)',
    );
    expect(up).toContain(
      'CONSTRAINT `uq_ai_usage_comment` UNIQUE(`comment_id`)',
    );
  });

  it('refuses a validated_above_ai row without a reason or with a difference under 2', () => {
    expect(up).toContain(
      "CHECK(`action` <> 'validated_above_ai' OR (`reason` IS NOT NULL AND `validated_level` >= `ai_level` + 2))",
    );
  });

  it('makes every foreign key ON DELETE no action', () => {
    const fks = [...up.matchAll(/ADD CONSTRAINT `(\w+)` FOREIGN KEY[^;]*;/g)];
    expect(fks.map((m) => m[1]).sort()).toEqual([
      'fk_ai_usage_comment',
      'fk_ai_usage_membership',
    ]);
    for (const m of fks) {
      expect(m[0]).toContain('ON DELETE no action ON UPDATE no action');
    }
  });

  it('has a lossy manual down script that drops the one table', () => {
    expect(down).toMatch(/LOSSY/);
    expect(down).toMatch(/__drizzle_migrations/);
    expect(down.replace(/^--.*$/gm, '').trim()).toBe(
      'DROP TABLE `ai_suggestion_usage`;',
    );
  });
});

// P2-3911 (SP view)
describe('committed migration 0011 (sp_view)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[11] ? read(`${migrationsDir}${files[11]}`) : '';
  const downPath = `${migrationsDir}rollback/0011_sp_view.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';
  const statementsOf = (text: string) =>
    text
      .replace(/^--(?!>).*$/gm, '')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);
  const tableSql = (name: string) => {
    const found = statementsOf(up).find((s) =>
      s.startsWith(`CREATE TABLE \`${name}\` (`),
    );
    expect(found, `CREATE TABLE ${name}`).toBeDefined();
    return found!;
  };

  it('is named 0011_sp_view and is the twelfth journal entry', () => {
    expect(files[11]).toBe('0011_sp_view.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    expect(journal.entries[11]).toMatchObject({
      idx: 11,
      tag: '0011_sp_view',
    });
  });

  it('creates the four SP tables, alters only comment_events among the old tables, and drops nothing', () => {
    expect(
      [...up.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1]).sort(),
    ).toEqual(
      [
        'comment_clarification_answers',
        'sp_comment_responses',
        'sp_link_codes',
        'sp_sessions',
      ].sort(),
    );
    const altered = new Set(
      [...up.matchAll(/ALTER TABLE `(\w+)`/g)].map((m) => m[1]),
    );
    expect([...altered].sort()).toEqual(
      [
        'comment_clarification_answers',
        'comment_events',
        'sp_comment_responses',
      ].sort(),
    );
    expect(up).not.toMatch(/\bDROP\b/);
  });

  it('stores only the SHA-256 of a code or a token, unique', () => {
    const codes = tableSql('sp_link_codes');
    expect(codes).toContain('`code_hash` char(64) NOT NULL');
    expect(codes).toContain(
      'CONSTRAINT `uq_sp_link_codes_code_hash` UNIQUE(`code_hash`)',
    );
    expect(codes).toContain('`used_at` datetime,');
    expect(codes).not.toMatch(/`code`\s/);
    const sessions = tableSql('sp_sessions');
    expect(sessions).toContain('`token_hash` char(64) NOT NULL');
    expect(sessions).toContain(
      'CONSTRAINT `uq_sp_sessions_token_hash` UNIQUE(`token_hash`)',
    );
    expect(sessions).not.toMatch(/`token`\s/);
  });

  it('keeps an accept without text and every other response kind with text (chk_sp_responses_body)', () => {
    const t = tableSql('sp_comment_responses');
    expect(t).toContain(
      "`kind` enum('accept','accept_with_comment','disagree','request_clarification') NOT NULL",
    );
    expect(t).toContain(
      "CONSTRAINT `chk_sp_responses_body` CHECK((`kind` = 'accept' AND `body` IS NULL) OR (`kind` <> 'accept' AND `body` IS NOT NULL))",
    );
    expect(up).toContain(
      'CREATE INDEX `idx_sp_comment_responses_comment` ON `sp_comment_responses` (`comment_id`,`id`);',
    );
  });

  it('answers one clarification request at most once', () => {
    expect(tableSql('comment_clarification_answers')).toContain(
      'CONSTRAINT `uq_clarification_answers_response` UNIQUE(`response_id`)',
    );
  });

  it('lets a comment event come from an SP response instead of a QA user, never from neither', () => {
    expect(up).toContain(
      'ALTER TABLE `comment_events` MODIFY COLUMN `actor_id` int unsigned;',
    );
    expect(up).toContain(
      'ALTER TABLE `comment_events` ADD `sp_response_id` bigint unsigned;',
    );
    expect(up).toContain(
      'ALTER TABLE `comment_events` ADD CONSTRAINT `chk_comment_events_actor` CHECK (`actor_id` IS NOT NULL OR `sp_response_id` IS NOT NULL);',
    );
  });

  it('makes every foreign key ON DELETE no action and keeps identifiers within 64 characters', () => {
    const fks = [...up.matchAll(/ADD CONSTRAINT `(\w+)` FOREIGN KEY[^;]*;/g)];
    expect(fks.map((m) => m[1]).sort()).toEqual(
      [
        'fk_clarification_answers_author',
        'fk_clarification_answers_comment',
        'fk_clarification_answers_response',
        'fk_comment_events_sp_response',
        'fk_sp_responses_comment',
      ].sort(),
    );
    for (const m of fks) {
      expect(m[0]).toContain('ON DELETE no action ON UPDATE no action');
    }
    for (const m of up.matchAll(/CONSTRAINT `(\w+)`/g)) {
      expect(m[1].length, m[1]).toBeLessThanOrEqual(64);
    }
  });

  it('has a lossy manual down script that restores comment_events and drops the four tables, child first', () => {
    expect(down).toMatch(/LOSSY/);
    expect(down).toMatch(/__drizzle_migrations/);
    expect(statementsOf(down)).toEqual([
      'ALTER TABLE `comment_events` DROP CONSTRAINT `chk_comment_events_actor`;',
      'ALTER TABLE `comment_events` DROP FOREIGN KEY `fk_comment_events_sp_response`;',
      'DELETE FROM `comment_events` WHERE `actor_id` IS NULL;',
      'ALTER TABLE `comment_events` DROP COLUMN `sp_response_id`;',
      'ALTER TABLE `comment_events` MODIFY COLUMN `actor_id` int unsigned NOT NULL;',
      'DROP TABLE `comment_clarification_answers`;',
      'DROP TABLE `sp_comment_responses`;',
      'DROP TABLE `sp_sessions`;',
      'DROP TABLE `sp_link_codes`;',
    ]);
  });
});

describe('committed migration 0012 (ai_usage_indicative)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[12] ? read(`${migrationsDir}${files[12]}`) : '';
  const downPath = `${migrationsDir}rollback/0012_ai_usage_indicative.down.sql`;

  it('is named 0012_ai_usage_indicative and is the thirteenth journal entry', () => {
    expect(files[12]).toBe('0012_ai_usage_indicative.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    expect(journal.entries[12]).toMatchObject({
      idx: 12,
      tag: '0012_ai_usage_indicative',
    });
  });

  it('only widens ai_signal with indicative (contract 2.0.0), nothing else', () => {
    expect(up.trim()).toBe(
      "ALTER TABLE `ai_suggestion_usage` MODIFY COLUMN `ai_signal` enum('green','amber','red','indicative') NOT NULL;",
    );
  });

  it('has a manual down script that narrows it back', () => {
    expect(existsSync(downPath)).toBe(true);
    expect(read(downPath)).toContain(
      "MODIFY COLUMN `ai_signal` enum('green','amber','red') NOT NULL;",
    );
  });
});

// @akili-spec escalation/round-2
describe('round two schema (escalation/round-2 design 5)', () => {
  const colOf = (table: Parameters<typeof getTableConfig>[0], n: string) =>
    getTableConfig(table).columns.find((c) => c.name === n);

  it('appends escalated to the assessment statuses and lead_sided_program to the comment states, in order', () => {
    expect(schema.resultAssessmentStatuses).toEqual([
      'pending',
      'quality_assessed',
      'returned',
      'escalated',
    ]);
    expect(schema.commentStates).toEqual([
      'open',
      'withdrawn',
      'clarification_requested',
      'accepted',
      'accepted_with_comment',
      'disagreed',
      'escalated',
      'tpb_sided_program',
      'tpb_sided_assessor',
      'done',
      'lead_sided_program',
      'not_implemented', // 0030 appends it last (changes/lead-not-implemented-highlight)
    ]);
    expect(colOf(schema.commentEvents, 'to_state')?.getSQLType()).toContain(
      "'lead_sided_program'",
    );
    expect(colOf(schema.commentEvents, 'from_state')?.getSQLType()).toContain(
      "'lead_sided_program'",
    );
  });

  it('appends the four audit actions', () => {
    // Migration 0019 appends eight more after these (round-one-shared-assessment); 0029 appends reopen.
    expect(schema.assessmentAuditActions.slice(11, 15)).toEqual([
      'decision_set',
      'decision_clear',
      'comment_delete',
      'end_escalated',
    ]);
    expect(schema.assessmentAuditActions).toHaveLength(24);
    expect(schema.assessmentAuditActions.slice(15)).toEqual([
      'signoff',
      'close_quality_assessed',
      'close_returned',
      'release_as_is',
      'flag_set',
      'flag_clear',
      'first_end',
      'validate_first',
      'reopen',
    ]);
  });

  it('adds the soft-delete columns with a both-or-neither CHECK', () => {
    const config = getTableConfig(schema.assessmentComments);
    expect(colOf(schema.assessmentComments, 'deleted_at')?.getSQLType()).toBe(
      'datetime',
    );
    expect(colOf(schema.assessmentComments, 'deleted_at')?.notNull).toBe(false);
    expect(colOf(schema.assessmentComments, 'deleted_by')?.getSQLType()).toBe(
      'int unsigned',
    );
    expect(colOf(schema.assessmentComments, 'deleted_by')?.notNull).toBe(false);
    const chk = config.checks.find((c) => c.name === 'chk_comment_deleted');
    expect(chk).toBeDefined();
    expect(render(chk!.value)).toBe(
      '(`deleted_at` IS NULL AND `deleted_by` IS NULL) OR (`deleted_at` IS NOT NULL AND `deleted_by` IS NOT NULL)',
    );
    expect(config.foreignKeys.map((fk) => fk.getName())).toContain(
      'fk_assessment_comments_deleted_by',
    );
  });

  it('declares comment_decisions with a unique (comment_id, role_code) and the body CHECK', () => {
    const t = (schema as Record<string, unknown>).commentDecisions as
      Parameters<typeof getTableConfig>[0] | undefined;
    expect(t).toBeDefined();
    const config = getTableConfig(t!);
    expect(config.name).toBe('comment_decisions');
    expect(colOf(t!, 'decision')?.getSQLType()).toBe(
      "enum('agree_program','escalate','tpb_agree_program','tpb_agree_assessor','ppu_done','not_implemented')",
    );
    expect(colOf(t!, 'role_code')?.getSQLType()).toBe('varchar(32)');
    expect(colOf(t!, 'body')?.getSQLType()).toBe('varchar(2000)');
    expect(colOf(t!, 'body')?.notNull).toBe(false);
    for (const n of [
      'comment_id',
      'assessment_id',
      'role_code',
      'decision',
      'decided_by',
      'decided_at',
      'updated_at',
    ]) {
      expect(colOf(t!, n)?.notNull, n).toBe(true);
    }
    expect(uniqueColumnSets(t!)).toContainEqual(['comment_id', 'role_code']);
    expect(config.foreignKeys.map((fk) => fk.getName()).sort()).toEqual([
      'fk_comment_decisions_assessment',
      'fk_comment_decisions_comment',
      'fk_comment_decisions_decided_by',
    ]);
    const chk = config.checks.find(
      (c) => c.name === 'chk_comment_decisions_body',
    );
    expect(render(chk!.value)).toBe(
      "`body` IS NOT NULL OR `decision` = 'ppu_done'",
    );
  });
});

describe('committed migration 0013 (round_two)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[13] ? read(`${migrationsDir}${files[13]}`) : '';
  const downPath = `${migrationsDir}rollback/0013_round_two.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';
  const statementsOf = (text: string) =>
    text
      .replace(/^--(?!>).*$/gm, '')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);

  it('is named 0013_round_two and is the fourteenth journal entry', () => {
    expect(files[13]).toBe('0013_round_two.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    expect(journal.entries[13]).toMatchObject({
      idx: 13,
      tag: '0013_round_two',
    });
  });

  it('holds exactly the design 5 changes and drops nothing', () => {
    expect(up).not.toMatch(/\bDROP\b/);
    expect([...up.matchAll(/CREATE TABLE `(\w+)`/g)].map((m) => m[1])).toEqual([
      'comment_decisions',
    ]);
    expect(up).toContain(
      "ALTER TABLE `result_assessments` MODIFY COLUMN `status` enum('pending','quality_assessed','returned','escalated') NOT NULL DEFAULT 'pending';",
    );
    expect(up).toContain("'done','lead_sided_program'");
    expect(up).toContain(
      'ALTER TABLE `assessment_comments` ADD `deleted_at` datetime;',
    );
    expect(up).toContain(
      'ALTER TABLE `assessment_comments` ADD `deleted_by` int unsigned;',
    );
    expect(up).toContain(
      'ALTER TABLE `assessment_comments` ADD CONSTRAINT `chk_comment_deleted` CHECK',
    );
    expect(up).toContain(
      "enum('agree_program','escalate','tpb_agree_program','tpb_agree_assessor','ppu_done') NOT NULL",
    );
    expect(up).toContain(
      'CONSTRAINT `uq_comment_decisions_comment_role` UNIQUE(`comment_id`,`role_code`)',
    );
    expect(up).toContain(
      "CONSTRAINT `chk_comment_decisions_body` CHECK(`body` IS NOT NULL OR `decision` = 'ppu_done')",
    );
    expect(up).toContain(
      "'release_refused','decision_set','decision_clear','comment_delete','end_escalated'",
    );
    for (const table of ['assessment_comments', 'comment_events']) {
      expect(up).toContain(`ALTER TABLE \`${table}\``);
    }
    expect(up).toContain('ALTER TABLE `assessment_audit_events`');
  });

  it('makes every foreign key ON DELETE no action and keeps identifiers within 64 characters', () => {
    const fks = [...up.matchAll(/ADD CONSTRAINT `(\w+)` FOREIGN KEY[^;]*;/g)];
    expect(fks.map((m) => m[1]).sort()).toEqual(
      [
        'fk_assessment_comments_deleted_by',
        'fk_comment_decisions_assessment',
        'fk_comment_decisions_comment',
        'fk_comment_decisions_decided_by',
      ].sort(),
    );
    for (const m of fks) {
      expect(m[0]).toContain('ON DELETE no action ON UPDATE no action');
    }
    for (const m of up.matchAll(/CONSTRAINT `(\w+)`/g)) {
      expect(m[1].length, m[1]).toBeLessThanOrEqual(64);
    }
  });

  it('has a lossy manual down script, child first', () => {
    expect(down).toMatch(/LOSSY/);
    expect(down).toMatch(/__drizzle_migrations/);
    const s = statementsOf(down);
    expect(s[0]).toBe('DROP TABLE `comment_decisions`;');
    expect(s.join('\n')).toContain(
      'ALTER TABLE `assessment_comments` DROP CONSTRAINT `chk_comment_deleted`;',
    );
    expect(s.join('\n')).toContain(
      'ALTER TABLE `assessment_comments` DROP FOREIGN KEY `fk_assessment_comments_deleted_by`;',
    );
    expect(s.join('\n')).toContain(
      'ALTER TABLE `assessment_comments` DROP COLUMN `deleted_by`;',
    );
    expect(s.join('\n')).toContain(
      "`status` enum('pending','quality_assessed','returned') NOT NULL DEFAULT 'pending';",
    );
  });
});

describe('committed migration 0014 (admin_acts_as_reviewer)', () => {
  const files = readdirSync(migrationsDir)
    .filter((f) => f.endsWith('.sql'))
    .sort();
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = files[14] ? read(`${migrationsDir}${files[14]}`) : '';
  const downPath = `${migrationsDir}rollback/0014_admin_acts_as_reviewer.down.sql`;
  const down = existsSync(downPath) ? read(downPath) : '';
  const statementsOf = (text: string) =>
    text
      .replace(/^--(?!>).*$/gm, '')
      .split('--> statement-breakpoint')
      .map((x) => x.trim())
      .filter(Boolean);

  it('is named 0014_admin_acts_as_reviewer and is the fifteenth journal entry', () => {
    expect(files[14]).toBe('0014_admin_acts_as_reviewer.sql');
    const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
      entries: { idx: number; tag: string }[];
    };
    expect(journal.entries[14]).toMatchObject({
      idx: 14,
      tag: '0014_admin_acts_as_reviewer',
    });
  });

  it('only adds the three NOT NULL DEFAULT false flags', () => {
    expect(up).not.toMatch(/\bDROP\b|\bMODIFY\b|CREATE TABLE/);
    expect(statementsOf(up).sort()).toEqual(
      [
        'ALTER TABLE `assessment_comments` ADD `acted_as_admin` boolean DEFAULT false NOT NULL;',
        'ALTER TABLE `comment_decisions` ADD `acted_as_admin` boolean DEFAULT false NOT NULL;',
        'ALTER TABLE `result_assessments` ADD `finished_as_admin` boolean DEFAULT false NOT NULL;',
      ].sort(),
    );
  });

  it('declares the flags on the schema', () => {
    const tables = schema as unknown as Record<
      string,
      Parameters<typeof getTableConfig>[0]
    >;
    const colOf = (table: Parameters<typeof getTableConfig>[0], n: string) =>
      getTableConfig(table).columns.find((c) => c.name === n);
    expect(colOf(tables.assessmentComments, 'acted_as_admin')?.notNull).toBe(
      true,
    );
    expect(colOf(tables.commentDecisions, 'acted_as_admin')?.notNull).toBe(
      true,
    );
    expect(colOf(tables.resultAssessments, 'finished_as_admin')?.notNull).toBe(
      true,
    );
  });

  it('has a lossy manual down script that drops the three columns', () => {
    expect(down).toMatch(/LOSSY/);
    expect(down).toMatch(/__drizzle_migrations/);
    expect(statementsOf(down)).toEqual([
      'ALTER TABLE `comment_decisions` DROP COLUMN `acted_as_admin`;',
      'ALTER TABLE `assessment_comments` DROP COLUMN `acted_as_admin`;',
      'ALTER TABLE `result_assessments` DROP COLUMN `finished_as_admin`;',
    ]);
  });
});

// ---------------------------------------------------------------------------
// changes/round-one-shared-assessment (NFR-6, design 5 and 7.10): migration 0019.
// Everything below reads the COMMITTED SQL, journal and snapshot, never a table
// built by the spec: the CHECK expression is lifted out of the SQL file and
// evaluated, and the backfill statement is run as written.
// ---------------------------------------------------------------------------

describe('committed migration 0019 (round-one shared assessment)', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = read(`${migrationsDir}0019_round_one_shared_assessment.sql`);
  const down = read(
    `${migrationsDir}rollback/0019_round_one_shared_assessment.down.sql`,
  );
  const statementsOf = (text: string) =>
    text
      .split('--> statement-breakpoint')
      .map((x) =>
        x
          .split('\n')
          .filter((line) => !line.trimStart().startsWith('--'))
          .join('\n')
          .trim(),
      )
      .filter(Boolean);
  const upStatements = statementsOf(up);
  const indexOfStatement = (prefix: string) =>
    upStatements.findIndex((s) => s.startsWith(prefix));
  const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
    entries: { idx: number; when: number; tag: string }[];
  };
  // The superseded 0019 (round-one-second-assessment) applied on qatest (P-9).
  const SUPERSEDED_0019_WHEN = 1796667429621;

  type Row = {
    status: string;
    finished_at: string | null;
    finished_by: number | null;
    ended_by_system: number;
  };
  // The CHECK as the committed SQL states it, turned into a JS predicate.
  const checkExpr = (() => {
    const stmt = upStatements.find((s) =>
      s.includes('ADD CONSTRAINT `chk_result_assessments_finished` CHECK'),
    );
    expect(stmt).toBeDefined();
    const match = /CHECK \((.*)\);?$/s.exec(stmt!);
    return match![1]!;
  })();
  // A small evaluator for the committed predicate: AND binds tighter than OR,
  // atoms are `col` IS [NOT] NULL, `col` <> literal and `col` = literal.
  const accepts = (row: Row) => {
    const tokens =
      checkExpr.match(
        /\(|\)|\bAND\b|\bOR\b|`\w+` IS NOT NULL|`\w+` IS NULL|`\w+` <> (?:'[^']*'|\d+)|`\w+` = (?:'[^']*'|\d+)/g,
      ) ?? [];
    // Every character of the expression is a token or a space.
    expect(tokens.join(' ').replace(/\s+/g, '')).toBe(
      checkExpr.replace(/\s+/g, ''),
    );
    let at = 0;
    const atom = (text: string): boolean => {
      const [, col, op, lit] =
        /^`(\w+)` (IS NOT NULL|IS NULL|<>|=)(?: ('[^']*'|\d+))?$/.exec(text)!;
      const value = row[col as keyof Row];
      if (op === 'IS NULL') return value === null;
      if (op === 'IS NOT NULL') return value !== null;
      const expected = lit!.startsWith("'") ? lit!.slice(1, -1) : Number(lit);
      return op === '=' ? value === expected : value !== expected;
    };
    const primary = (): boolean => {
      const token = tokens[at++]!;
      if (token !== '(') return atom(token);
      const inner = or();
      expect(tokens[at++]).toBe(')');
      return inner;
    };
    const and = (): boolean => {
      let result = primary();
      while (tokens[at] === 'AND') {
        at++;
        const next = primary();
        result = result && next;
      }
      return result;
    };
    const or = (): boolean => {
      let result = and();
      while (tokens[at] === 'OR') {
        at++;
        const next = and();
        result = result || next;
      }
      return result;
    };
    const result = or();
    expect(at).toBe(tokens.length);
    return result;
  };
  const when = '2026-07-10 12:00:00';

  it('rejects an ended row with finished_by NULL and ended_by_system = 0', () => {
    expect(
      accepts({
        status: 'quality_assessed',
        finished_at: when,
        finished_by: null,
        ended_by_system: 0,
      }),
    ).toBe(false);
  });

  it('rejects a pending row with ended_by_system = 1', () => {
    expect(
      accepts({
        status: 'pending',
        finished_at: null,
        finished_by: null,
        ended_by_system: 1,
      }),
    ).toBe(false);
  });

  it('accepts a system end, an Admin end and an untouched pending row', () => {
    expect(
      accepts({
        status: 'quality_assessed',
        finished_at: when,
        finished_by: null,
        ended_by_system: 1,
      }),
    ).toBe(true);
    expect(
      accepts({
        status: 'returned',
        finished_at: when,
        finished_by: 7,
        ended_by_system: 0,
      }),
    ).toBe(true);
    expect(
      accepts({
        status: 'pending',
        finished_at: null,
        finished_by: null,
        ended_by_system: 0,
      }),
    ).toBe(true);
  });

  it('keeps the finished_at invariants and refuses a system end that names a person (judgment W-1)', () => {
    expect(
      accepts({
        status: 'quality_assessed',
        finished_at: null,
        finished_by: null,
        ended_by_system: 1,
      }),
    ).toBe(false);
    expect(
      accepts({
        status: 'quality_assessed',
        finished_at: when,
        finished_by: 7,
        ended_by_system: 1,
      }),
    ).toBe(false);
    expect(
      accepts({
        status: 'pending',
        finished_at: when,
        finished_by: null,
        ended_by_system: 0,
      }),
    ).toBe(false);
  });

  it('declares the same CHECK on the schema as the committed SQL', () => {
    const check = getTableConfig(schema.resultAssessments).checks.find(
      (c) => c.name === 'chk_result_assessments_finished',
    );
    expect(check).toBeDefined();
    expect(render(check!.value)).toBe(checkExpr);
  });

  it('puts 0020 at the greatest when of the entries up to it, strictly above the superseded 0019', () => {
    // Later migrations (0021) append after it, so 0020 is no longer the last entry.
    const last = journal.entries.find(
      (e) => e.tag === '0020_cycle_reporting_ipsr_phase',
    )!;
    expect(last.idx).toBe(20);
    expect(last.when).toBe(
      Math.max(
        ...journal.entries.filter((e) => e.idx <= 20).map((e) => e.when),
      ),
    );
    // drizzle skips an equal value too: strictly greater.
    expect(last.when).toBeGreaterThan(SUPERSEDED_0019_WHEN);
  });

  it('puts 0027 at the greatest when of the entries up to it, strictly above the superseded 0019', () => {
    const entry = journal.entries.find((e) => e.tag === '0027_worklist_kp')!;
    expect(entry.idx).toBe(27);
    expect(entry.when).toBe(
      Math.max(
        ...journal.entries.filter((e) => e.idx <= 27).map((e) => e.when),
      ),
    );
    // drizzle skips an equal value too: strictly greater.
    expect(entry.when).toBeGreaterThan(SUPERSEDED_0019_WHEN);
  });

  it('puts the last journal entry (0030) at the greatest when, strictly above the superseded 0019', () => {
    const last = journal.entries[journal.entries.length - 1]!;
    expect(last.tag).toBe('0030_lead_not_implemented');
    expect(last.idx).toBe(30);
    expect(last.when).toBe(Math.max(...journal.entries.map((e) => e.when)));
    // drizzle skips an equal value too: strictly greater.
    expect(last.when).toBeGreaterThan(SUPERSEDED_0019_WHEN);
  });

  it('keeps the four legacy audit actions as never-written enum values (DD-9)', () => {
    const legacy = ['flag_set', 'flag_clear', 'first_end', 'validate_first'];
    const added = [
      'signoff',
      'close_quality_assessed',
      'close_returned',
      'release_as_is',
    ];
    const actions: readonly string[] = schema.assessmentAuditActions;
    const modify = upStatements.find((s) =>
      s.startsWith(
        'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action`',
      ),
    );
    expect(modify).toBeDefined();
    for (const value of [...legacy, ...added]) {
      expect(actions).toContain(value);
      expect(modify).toContain(`'${value}'`);
    }
  });

  it('makes actor_id nullable and adds ended_by_system NOT NULL default false', () => {
    expect(
      upStatements.filter(
        (s) =>
          s ===
          'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `actor_id` int unsigned;',
      ),
    ).toHaveLength(1);
    const actor = getTableConfig(schema.assessmentAuditEvents).columns.find(
      (c) => c.name === 'actor_id',
    );
    expect(actor?.notNull).toBe(false);
    const ended = getTableConfig(schema.resultAssessments).columns.find(
      (c) => c.name === 'ended_by_system',
    );
    expect(ended?.notNull).toBe(true);
    expect(ended?.default).toBe(false);
    expect(up).toContain(
      'ALTER TABLE `result_assessments` ADD `ended_by_system` boolean DEFAULT false NOT NULL;',
    );
  });

  it('adds not_finished and the two round-one columns to timeline_results', () => {
    expect(up).toContain(
      "ALTER TABLE `timeline_results` MODIFY COLUMN `end_reason` enum('timeline_closed','released_qaed','released_not_qaed','returned','not_finished');",
    );
    expect(up).toContain(
      'ALTER TABLE `timeline_results` ADD `round_one_unfinished_at` datetime;',
    );
    expect(up).toContain(
      'ALTER TABLE `timeline_results` ADD `round_one_unreviewed_keys` json;',
    );
  });

  it('creates assessment_reviewers keyed by assessment and user, indexed for the first-reviewer order', () => {
    const config = getTableConfig(schema.assessmentReviewers);
    expect(config.primaryKeys).toHaveLength(1);
    expect(config.primaryKeys[0]!.columns.map((c) => c.name)).toEqual([
      'assessment_id',
      'user_id',
    ]);
    expect(
      config.indexes
        .find(
          (i) => i.config.name === 'idx_assessment_reviewers_assessment_first',
        )
        ?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['assessment_id', 'first_at']);
    expect(config.columns.find((c) => c.name === 'signed_at')?.notNull).toBe(
      false,
    );
    // Amended 2026-12-09: the last write that is not a sign-off, NULL for a user who only signed.
    expect(
      config.columns.find((c) => c.name === 'last_change_at')?.notNull,
    ).toBe(false);
    expect(up).toContain('`last_change_at` datetime,');
    expect(
      config.foreignKeys.map((fk) => fk.reference().columns[0]!.name).sort(),
    ).toEqual(['assessment_id', 'user_id']);
    expect(up).toContain('CREATE TABLE `assessment_reviewers`');
    expect(up).toContain(
      'CREATE INDEX `idx_assessment_reviewers_assessment_first` ON `assessment_reviewers` (`assessment_id`,`first_at`)',
    );
  });

  it('creates timeline_step_jobs with one row per timeline, step and job', () => {
    const config = getTableConfig(schema.timelineStepJobs);
    expect(
      config.uniqueConstraints
        .find((u) => u.name === 'uq_timeline_step_jobs_step_job')
        ?.columns.map((c) => c.name),
    ).toEqual(['timeline_id', 'step_position', 'job']);
    expect(config.columns.find((c) => c.name === 'job')?.getSQLType()).toBe(
      "enum('reminder','close')",
    );
    expect(up).toContain(
      'CONSTRAINT `uq_timeline_step_jobs_step_job` UNIQUE(`timeline_id`,`step_position`,`job`)',
    );
  });

  it('keeps every identifier within MySQL 64 characters', () => {
    const identifiers = up.match(/`[A-Za-z0-9_]+`/g) ?? [];
    expect(identifiers.length).toBeGreaterThan(0);
    for (const identifier of identifiers) {
      expect(identifier.length - 2).toBeLessThanOrEqual(64);
    }
  });

  it('runs the enum and the nullable actor before the backfill (design 7.10)', () => {
    const enumAt = indexOfStatement(
      'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action`',
    );
    const actorAt = indexOfStatement(
      'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `actor_id`',
    );
    const backfillAt = indexOfStatement('INSERT INTO `assessment_reviewers`');
    expect(enumAt).toBeGreaterThanOrEqual(0);
    expect(actorAt).toBeGreaterThanOrEqual(0);
    expect(backfillAt).toBeGreaterThan(enumAt);
    expect(backfillAt).toBeGreaterThan(actorAt);
    // Also after the table it fills.
    expect(backfillAt).toBeGreaterThan(
      indexOfStatement('CREATE TABLE `assessment_reviewers`'),
    );
  });

  it('backfills from exactly the seven round-1 write actions', () => {
    const insert =
      upStatements[indexOfStatement('INSERT INTO `assessment_reviewers`')]!;
    const list = /`e`\.`action` IN \(([^)]*)\)/.exec(insert)![1]!;
    expect(list.split(',').map((x) => x.trim().replace(/'/g, ''))).toEqual([
      'validate',
      'unvalidate',
      'check_all',
      'uncheck_all',
      'comment_add',
      'comment_withdraw',
      'quick_comment_save',
    ]);
  });

  describe('backfill, run as written over seeded rows', () => {
    // The committed INSERT ... SELECT, run on seeded source rows. node:sqlite
    // takes the MySQL backticks and the CASE / MIN / MAX / GROUP BY unchanged;
    // only the source tables are stubbed, with the columns the statement reads.
    // Both committed statements run, in the committed order: the write-derived
    // rows first, then the finisher statement (design 7.10).
    const inserts = upStatements.filter((s) =>
      s.startsWith('INSERT INTO `assessment_reviewers`'),
    );

    it('has the finisher statement second, after the seven-action statement', () => {
      expect(inserts).toHaveLength(2);
      expect(inserts[0]).toContain('`e`.`action` IN');
      expect(inserts[1]).not.toContain('assessment_audit_events');
      expect(inserts[1]).toContain('NOT EXISTS');
    });

    async function run() {
      const { DatabaseSync } = await import('node:sqlite');
      const db = new DatabaseSync(':memory:');
      db.exec(`
        CREATE TABLE timeline_results (id INTEGER PRIMARY KEY, entry_round INTEGER NOT NULL);
        CREATE TABLE result_assessments (id INTEGER PRIMARY KEY, timeline_result_id INTEGER NOT NULL, step_position INTEGER NOT NULL, finished_by INTEGER, finished_at TEXT, finished_as_admin INTEGER NOT NULL DEFAULT 0);
        CREATE TABLE assessment_audit_events (id INTEGER PRIMARY KEY, assessment_id INTEGER, actor_id INTEGER, action TEXT NOT NULL, created_at TEXT NOT NULL);
        CREATE TABLE assessment_reviewers (assessment_id INTEGER NOT NULL, user_id INTEGER NOT NULL, as_admin INTEGER NOT NULL DEFAULT 0, first_at TEXT NOT NULL, last_at TEXT NOT NULL, last_change_at TEXT, signed_at TEXT, PRIMARY KEY (assessment_id, user_id));
      `);
      // Memberships 1, 3 and 4 are round 1, membership 2 is a round-2 re-entry.
      db.exec(`
        INSERT INTO timeline_results VALUES (1, 1), (2, 2), (3, 1), (4, 1), (5, 1), (6, 1);
        INSERT INTO result_assessments VALUES
          (1, 1, 1, 10, '${when}', 0),
          (2, 3, 1, 20, '${when}', 1),
          (3, 2, 1, 30, '${when}', 0),
          (4, 1, 2, 10, '${when}', 0),
          (5, 4, 1, NULL, NULL, 0),
          (6, 5, 1, 50, '${when}', 1),
          (7, 5, 2, 51, '${when}', 0),
          (8, 2, 1, 52, '${when}', 0),
          (9, 6, 1, NULL, '${when}', 0);
      `);
      const event = db.prepare(
        'INSERT INTO assessment_audit_events (assessment_id, actor_id, action, created_at) VALUES (?, ?, ?, ?)',
      );
      // Assessment 1: user 10 wrote twice then finished, user 11 wrote once,
      // user 12 only released (not a write action), user 13 holds a legacy
      // action, and the system close has no actor.
      event.run(1, 10, 'validate', '2026-07-10 09:00:00');
      event.run(1, 10, 'comment_add', '2026-07-10 10:00:00');
      event.run(1, 11, 'unvalidate', '2026-07-10 09:30:00');
      event.run(1, 10, 'end_quality_assessed', '2026-07-10 12:00:00');
      event.run(1, 12, 'release_sent', '2026-07-10 12:05:00');
      event.run(1, null, 'close_quality_assessed', '2026-07-10 12:06:00');
      event.run(1, 13, 'first_end', '2026-07-10 12:07:00');
      // Assessment 2: ended by an Admin acting as a reviewer.
      event.run(2, 20, 'check_all', '2026-07-09 08:00:00');
      // Assessment 3 sits on a round-2 membership, assessment 4 is step 2.
      event.run(3, 30, 'validate', '2026-07-10 09:00:00');
      event.run(4, 10, 'validate', '2026-07-10 09:00:00');
      // Assessment 5 is still pending, with one write.
      event.run(5, 40, 'quick_comment_save', '2026-07-11 07:00:00');
      // Assessment 6 was ended by Admin 50 who wrote nothing, assessment 7 is
      // an ended step 2 and assessment 8 an ended round-2 one (finishers 51
      // and 52 wrote nothing), assessment 9 was ended by the system.
      for (const statement of inserts) db.exec(statement);
      const rows = db
        .prepare(
          'SELECT assessment_id, user_id, as_admin, first_at, last_at, last_change_at, signed_at FROM assessment_reviewers ORDER BY assessment_id, user_id',
        )
        .all();
      db.close();
      return rows.map((r) => ({ ...r }));
    }

    it('writes one row per assessment and actor with min, max and the finisher sign-off', async () => {
      expect(await run()).toEqual([
        {
          assessment_id: 1,
          user_id: 10,
          as_admin: 0,
          first_at: '2026-07-10 09:00:00',
          last_at: '2026-07-10 10:00:00',
          last_change_at: '2026-07-10 10:00:00',
          signed_at: when,
        },
        {
          assessment_id: 1,
          user_id: 11,
          as_admin: 0,
          first_at: '2026-07-10 09:30:00',
          last_at: '2026-07-10 09:30:00',
          last_change_at: '2026-07-10 09:30:00',
          signed_at: null,
        },
        {
          assessment_id: 2,
          user_id: 20,
          as_admin: 1,
          first_at: '2026-07-09 08:00:00',
          last_at: '2026-07-09 08:00:00',
          last_change_at: '2026-07-09 08:00:00',
          signed_at: when,
        },
        {
          assessment_id: 5,
          user_id: 40,
          as_admin: 0,
          first_at: '2026-07-11 07:00:00',
          last_at: '2026-07-11 07:00:00',
          last_change_at: '2026-07-11 07:00:00',
          signed_at: null,
        },
        // The finisher statement: Admin 50 wrote nothing, so the row is built
        // from the assessment itself. Finishers 10 (assessment 1) and 20
        // (assessment 2) wrote, keep one row each, and assessments 3, 4, 7, 8
        // (out of scope), 5 (pending) and 9 (system end) add none.
        {
          assessment_id: 6,
          user_id: 50,
          as_admin: 1,
          first_at: when,
          last_at: when,
          // They wrote nothing: a sign-off alone is not a change (FR-4, amended 2026-12-09).
          last_change_at: null,
          signed_at: when,
        },
      ]);
    });
  });

  it('has a lossy manual down script with a guard first and the original CHECK restored last', () => {
    expect(down).toMatch(/LOSSY/);
    expect(down).toMatch(/__drizzle_migrations/);
    const statements = statementsOf(down);
    expect(statements[0]).toBe(
      'ALTER TABLE `result_assessments` ADD CONSTRAINT `chk_result_assessments_no_system_end` CHECK (`ended_by_system` = 0);',
    );
    expect(statements).toContain('DROP TABLE `timeline_step_jobs`;');
    expect(statements).toContain('DROP TABLE `assessment_reviewers`;');
    expect(statements).toContain(
      'ALTER TABLE `result_assessments` DROP COLUMN `ended_by_system`;',
    );
    expect(statements).toContain(
      'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `actor_id` int unsigned NOT NULL;',
    );
    expect(statements[statements.length - 1]).toBe(
      "ALTER TABLE `result_assessments` ADD CONSTRAINT `chk_result_assessments_finished` CHECK ((`status` = 'pending' AND `finished_at` IS NULL AND `finished_by` IS NULL) OR (`status` <> 'pending' AND `finished_at` IS NOT NULL AND `finished_by` IS NOT NULL));",
    );
    // The enum goes back to the 15 values before 0019.
    const restored = statements.find((s) =>
      s.includes('MODIFY COLUMN `action`'),
    )!;
    for (const value of ['signoff', 'flag_set', 'validate_first']) {
      expect(restored).not.toContain(`'${value}'`);
    }
    expect(restored).toContain("'end_escalated'");
  });
});

// ---------------------------------------------------------------------------
// changes/review-live-presence (design 5, DD-1, NFR-2): migration 0021. Reads the
// COMMITTED SQL, journal and snapshot, never a table built by the spec.
// ---------------------------------------------------------------------------

describe('committed migration 0021 (review presence)', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = read(`${migrationsDir}0021_review_presence.sql`);
  const down = read(`${migrationsDir}rollback/0021_review_presence.down.sql`);
  const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
    entries: { idx: number; when: number; tag: string }[];
  };

  it('creates review_presence and nothing else, in the shape of design 5', () => {
    const tables = up.match(/CREATE TABLE/g) ?? [];
    expect(tables).toHaveLength(1);
    expect(up).toContain('CREATE TABLE `review_presence`');
    expect(up).not.toMatch(/ALTER TABLE `(?!review_presence`)/);
    expect(up).not.toMatch(/DROP |MODIFY |INSERT /);
    for (const column of [
      '`membership_id` bigint unsigned NOT NULL',
      '`user_id` int unsigned NOT NULL',
      '`as_admin` boolean NOT NULL',
      '`arrived_at` datetime NOT NULL',
      '`seen_at` datetime NOT NULL',
    ]) {
      expect(up).toContain(column);
    }
    expect(up).toContain('PRIMARY KEY(`membership_id`,`user_id`)');
    expect(up).toContain(
      'CREATE INDEX `idx_review_presence_seen` ON `review_presence` (`seen_at`)',
    );
  });

  it('keys by membership and user, with FKs to timeline_results and users (no action) and an index on seen_at', () => {
    const config = getTableConfig(schema.reviewPresence);
    expect(config.primaryKeys).toHaveLength(1);
    expect(config.primaryKeys[0]!.columns.map((c) => c.name)).toEqual([
      'membership_id',
      'user_id',
    ]);
    expect(
      config.indexes
        .find((i) => i.config.name === 'idx_review_presence_seen')
        ?.config.columns.map((c) => ('name' in c ? c.name : '')),
    ).toEqual(['seen_at']);
    expect(
      config.foreignKeys
        .map((fk) => {
          const ref = fk.reference();
          return [ref.columns[0]!.name, getTableConfig(ref.foreignTable).name];
        })
        .sort(),
    ).toEqual([
      ['membership_id', 'timeline_results'],
      ['user_id', 'users'],
    ]);
    // The default action on both keys, as every FK in the repo (database/AGENTS.md).
    expect(up).toContain(
      'FOREIGN KEY (`membership_id`) REFERENCES `timeline_results`(`id`) ON DELETE no action ON UPDATE no action',
    );
    expect(up).toContain(
      'FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE no action ON UPDATE no action',
    );
    expect(config.columns.every((c) => c.notNull)).toBe(true);
  });

  it('adds the journal entry 0021_review_presence at the greatest when up to it, after 0020', () => {
    const entry = journal.entries.find((e) => e.tag === '0021_review_presence');
    expect(entry).toBeDefined();
    // drizzle numbers by journal position, so idx 21 holds the file named 0021 (0020 is the cycle reporting phase).
    expect(entry!.idx).toBe(21);
    // Later migrations (0022, 0023) append after it: 0021 is the greatest of the entries up to it.
    expect(entry!.when).toBe(
      Math.max(
        ...journal.entries.filter((e) => e.idx <= 21).map((e) => e.when),
      ),
    );
    expect(journal.entries.map((e) => e.tag)).not.toContain(
      '0020_review_presence',
    );
  });

  it('holds the table in the 0021 snapshot', () => {
    const snapshot = JSON.parse(
      read(`${migrationsDir}meta/0021_snapshot.json`),
    ) as { tables: Record<string, { columns: Record<string, unknown> }> };
    expect(Object.keys(snapshot.tables['review_presence']!.columns)).toEqual([
      'membership_id',
      'user_id',
      'as_admin',
      'arrived_at',
      'seen_at',
    ]);
  });

  it('has a down script that only drops review_presence', () => {
    const statements = down
      .split('\n')
      .filter((line) => !line.trimStart().startsWith('--'))
      .join('\n')
      .split(';')
      .map((s) => s.trim())
      .filter(Boolean);
    expect(statements).toEqual(['DROP TABLE `review_presence`']);
    expect(down).toContain('__drizzle_migrations');
  });
});

// ---------------------------------------------------------------------------
// @akili-spec changes/reopen-step-one (NFR-6, design 5, DD-7): migration 0029.
// Everything below reads the COMMITTED SQL, journal and snapshot, never a table
// built by the spec. The `live_key` expression is lifted out of the SQL file and
// evaluated, and the unique key over it is simulated in process (no MySQL exists
// in this org: the real engine is only reached by the qatest walk).
// 0029 is the regenerated 0022: same end effect, but a newer journal timestamp
// than staging's 0023-0028 and safe to run twice (TEST already has the objects).
// `upStatements` below is the EFFECTIVE DDL: each information_schema guard
// wrapper is unwrapped to the statement it runs, so the step-order and content
// assertions read the DDL itself. The wrapper has its own tests further down.
// ---------------------------------------------------------------------------

describe('committed migration 0029 (reopen step one)', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = read(`${migrationsDir}0029_reopen_step_one.sql`);
  const down = read(`${migrationsDir}rollback/0029_reopen_step_one.down.sql`);
  const statementsOf = (text: string) =>
    text
      .split('--> statement-breakpoint')
      .map((x) =>
        x
          .split('\n')
          .filter((line) => !line.trimStart().startsWith('--'))
          .join('\n')
          .trim(),
      )
      .filter(Boolean);
  const downStatements = statementsOf(down);
  // Every breakpoint chunk, comments stripped, empty ones kept (drizzle sends an
  // empty chunk as an empty query, which MySQL refuses).
  const upChunks = up
    .split('--> statement-breakpoint')
    .map((x) =>
      x
        .split('\n')
        .filter((line) => !line.trimStart().startsWith('--'))
        .join('\n')
        .trim(),
    );
  type Guard = {
    condition: string;
    ddl: string;
    // 'absent': the DDL runs when the object is missing; 'present': only when it exists.
    runsWhen: 'absent' | 'present';
  };
  const unquote = (s: string) => s.replace(/''/g, "'");
  const guardPattern =
    /^SET @ddl := \(SELECT IF\(EXISTS\((.*?)\), '((?:[^']|'')*)', '((?:[^']|'')*)'\)\);$/s;
  const parseGuard = (chunk: string): Guard | null => {
    const m = guardPattern.exec(chunk);
    if (!m) return null;
    const [, condition, first, second] = m;
    return first === 'DO 0'
      ? { condition: condition!, ddl: unquote(second!), runsWhen: 'absent' }
      : { condition: condition!, ddl: unquote(first!), runsWhen: 'present' };
  };
  const isRunner = (chunk: string) =>
    /^(PREPARE ddl_stmt FROM @ddl|EXECUTE ddl_stmt|DEALLOCATE PREPARE ddl_stmt);$/.test(
      chunk,
    );
  const guards = upChunks.flatMap((c) => parseGuard(c) ?? []);
  const upStatements = upChunks
    .filter((c) => c !== '' && !isRunner(c))
    .map((c) => {
      const guard = parseGuard(c);
      return guard ? `${guard.ddl};` : c.replace('IF NOT EXISTS ', '');
    });
  const at = (list: string[], prefix: string) =>
    list.findIndex((s) => s.startsWith(prefix));
  const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
    entries: { idx: number; when: number; tag: string }[];
  };

  it('creates the plain index before the old unique key is dropped (P-17)', () => {
    const plain = at(
      upStatements,
      'CREATE INDEX `ix_assessment_releases_assessment` ON `assessment_releases` (`assessment_id`)',
    );
    const drop = at(
      upStatements,
      'ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_assessment`',
    );
    expect(plain).toBeGreaterThanOrEqual(0);
    expect(drop).toBeGreaterThanOrEqual(0);
    expect(plain).toBeLessThan(drop);
    // The drop is the last statement of the migration (step 7).
    expect(drop).toBe(upStatements.length - 1);
  });

  it('follows the seven-step order of design 5', () => {
    const order = [
      'CREATE TABLE `timeline_reopens`',
      'CREATE TABLE `assessment_relocks`',
      'ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action`',
      'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action`',
      'CREATE INDEX `ix_assessment_releases_assessment`',
      'ALTER TABLE `assessment_releases` MODIFY COLUMN `status`',
      'ALTER TABLE `assessment_releases` ADD `reopen_id`',
      'ALTER TABLE `assessment_releases` ADD `superseded_at`',
      'ALTER TABLE `assessment_releases` ADD CONSTRAINT `fk_assessment_releases_reopen`',
      'ALTER TABLE `assessment_releases` ADD `live_key`',
      'ALTER TABLE `assessment_releases` ADD CONSTRAINT `uq_assessment_releases_live`',
      'ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_assessment`',
    ].map((prefix) => {
      const index = at(upStatements, prefix);
      expect(index, prefix).toBeGreaterThanOrEqual(0);
      return index;
    });
    expect(order).toEqual([...order].sort((a, b) => a - b));
    // timeline_reopens is referenced by assessment_relocks and by the release FK.
    expect(
      at(
        upStatements,
        'ALTER TABLE `assessment_relocks` ADD CONSTRAINT `assessment_relocks_reopen_id',
      ),
    ).toBeGreaterThan(at(upStatements, 'CREATE TABLE `assessment_relocks`'));
  });

  // The generated expression as the committed SQL states it.
  const liveKeyExpr = (() => {
    const stmt = upStatements.find((s) =>
      s.startsWith('ALTER TABLE `assessment_releases` ADD `live_key`'),
    );
    expect(stmt).toBeDefined();
    expect(stmt).toMatch(
      /bigint unsigned GENERATED ALWAYS AS \(.*\) STORED;?$/s,
    );
    const match = /GENERATED ALWAYS AS \((IF\(.*\))\) STORED/s.exec(stmt!);
    return match![1]!;
  })();

  type ReleaseRow = {
    assessment_id: number;
    status: string;
    superseded_at: string | null;
  };
  // Evaluates IF(<cond>, NULL, `assessment_id`) over a row, where <cond> is a
  // chain of OR over `col` = 'literal' and `col` IS [NOT] NULL atoms.
  const liveKeyOf = (row: ReleaseRow): number | null => {
    const shape = /^IF\((.*), NULL, `assessment_id`\)$/s.exec(liveKeyExpr);
    expect(
      shape,
      'live_key must be IF(<cond>, NULL, `assessment_id`)',
    ).not.toBe(null);
    const atoms = shape![1]!.split(' OR ');
    const holds = (atom: string): boolean => {
      const eq = /^`(\w+)` = '([^']*)'$/.exec(atom);
      if (eq) return row[eq[1] as keyof ReleaseRow] === eq[2];
      const isNull = /^`(\w+)` IS (NOT )?NULL$/.exec(atom);
      expect(isNull, `unsupported atom ${atom}`).not.toBe(null);
      const empty = row[isNull![1] as keyof ReleaseRow] === null;
      return isNull![2] ? !empty : empty;
    };
    return atoms.some(holds) ? null : row.assessment_id;
  };
  // The committed unique key over live_key: the engine allows many NULLs and
  // one of each other value, so an insert is refused on a repeated live_key.
  const uniqueLive = upStatements.some((s) =>
    s.endsWith(
      'ADD CONSTRAINT `uq_assessment_releases_live` UNIQUE(`live_key`);',
    ),
  );
  const insertAll = (rows: ReleaseRow[]): { ok: boolean; error?: string } => {
    expect(uniqueLive).toBe(true);
    const seen = new Set<number>();
    for (const row of rows) {
      const key = liveKeyOf(row);
      if (key === null) continue;
      if (seen.has(key)) {
        return { ok: false, error: `duplicate live_key ${key}` };
      }
      seen.add(key);
    }
    return { ok: true };
  };
  const live = (assessment_id: number): ReleaseRow => ({
    assessment_id,
    status: 'sent',
    superseded_at: null,
  });

  it('gives live_key NULL for a cancelled release', () => {
    expect(
      liveKeyOf({ assessment_id: 7, status: 'cancelled', superseded_at: null }),
    ).toBeNull();
  });

  it('gives live_key NULL for a release with superseded_at set', () => {
    expect(
      liveKeyOf({
        assessment_id: 7,
        status: 'sent',
        superseded_at: '2026-12-11 10:00:00',
      }),
    ).toBeNull();
  });

  it('gives live_key the assessment id for a live release (pending, sent, refused)', () => {
    for (const status of ['pending', 'sent', 'refused']) {
      expect(liveKeyOf({ assessment_id: 7, status, superseded_at: null })).toBe(
        7,
      );
    }
  });

  it('rejects two live releases for one assessment', () => {
    expect(insertAll([live(7), live(7)]).ok).toBe(false);
    expect(
      insertAll([
        { assessment_id: 7, status: 'pending', superseded_at: null },
        { assessment_id: 7, status: 'refused', superseded_at: null },
      ]).ok,
    ).toBe(false);
  });

  it('accepts a cancelled or superseded release plus a live one, and any number of dead rows', () => {
    expect(
      insertAll([
        { assessment_id: 7, status: 'cancelled', superseded_at: null },
        live(7),
      ]).ok,
    ).toBe(true);
    expect(
      insertAll([
        {
          assessment_id: 7,
          status: 'sent',
          superseded_at: '2026-12-11 10:00:00',
        },
        live(7),
      ]).ok,
    ).toBe(true);
    expect(
      insertAll([
        { assessment_id: 7, status: 'cancelled', superseded_at: null },
        {
          assessment_id: 7,
          status: 'sent',
          superseded_at: '2026-12-11 10:00:00',
        },
        { assessment_id: 7, status: 'cancelled', superseded_at: null },
        live(7),
        live(8),
      ]).ok,
    ).toBe(true);
  });

  it('declares on the schema the same live_key expression, unique key and plain index as the committed SQL', () => {
    const config = getTableConfig(schema.assessmentReleases);
    const liveKey = config.columns.find((c) => c.name === 'live_key') as
      { generated?: { as: SQL; type: string } } | undefined;
    expect(liveKey?.generated?.type).toBe('always');
    expect(render(liveKey!.generated!.as)).toBe(liveKeyExpr);
    const unique = config.indexes.find(
      (i) => i.config.name === 'uq_assessment_releases_live',
    );
    expect(unique?.config.unique).toBe(true);
    expect(names(unique!.config.columns)).toEqual(['live_key']);
    const plain = config.indexes.find(
      (i) => i.config.name === 'ix_assessment_releases_assessment',
    );
    expect(plain?.config.unique).toBeFalsy();
    expect(names(plain!.config.columns)).toEqual(['assessment_id']);
    // The old unique key is gone from the schema too.
    expect(config.uniqueConstraints.map((u) => u.name)).not.toContain(
      'uq_assessment_releases_assessment',
    );
    expect(uniqueColumnSets(schema.assessmentReleases)).toEqual([['live_key']]);
    expect(config.foreignKeys.map((f) => f.getName())).toContain(
      'fk_assessment_releases_reopen',
    );
  });

  it('holds the new enum values in the schema and in the committed SQL', () => {
    expect(schema.releaseStatuses).toEqual([
      'pending',
      'sent',
      'refused',
      'cancelled',
    ]);
    expect(schema.timelineAuditActions).toContain('reopen_step_one');
    expect(schema.assessmentAuditActions).toContain('reopen');
    const status = upStatements.find((s) =>
      s.startsWith('ALTER TABLE `assessment_releases` MODIFY COLUMN `status`'),
    );
    expect(status).toContain("enum('pending','sent','refused','cancelled')");
    const timeline = upStatements.find((s) =>
      s.startsWith(
        'ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action`',
      ),
    );
    expect(timeline).toContain("'reopen_step_one'");
    const assessment = upStatements.find((s) =>
      s.startsWith(
        'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action`',
      ),
    );
    for (const value of schema.assessmentAuditActions) {
      expect(assessment).toContain(`'${value}'`);
    }
  });

  it('creates the re-lock outbox and the reopen record with their keys', () => {
    expect(up).toContain(
      'CONSTRAINT `uq_assessment_relocks_reopen_result` UNIQUE(`reopen_id`,`timeline_result_id`)',
    );
    expect(up).toContain(
      'CREATE INDEX `idx_assessment_relocks_result_status` ON `assessment_relocks` (`timeline_result_id`,`status`)',
    );
    expect(up).toContain(
      'CREATE INDEX `idx_timeline_reopens_timeline` ON `timeline_reopens` (`timeline_id`,`id`)',
    );
    expect(schema.relockStatuses).toEqual([
      'pending',
      'taken',
      'not_taken',
      'superseded',
    ]);
    expect(
      getTableConfig(schema.timelineReopens).columns.map((c) => c.name),
    ).toEqual([
      'id',
      'timeline_id',
      'actor_id',
      'old_closes_at',
      'new_closes_at',
      'old_step2_opens_at',
      'new_step2_opens_at',
      'counts',
      'settled_counts',
      'settled_at',
      'request_id',
      'created_at',
    ]);
    expect(
      getTableConfig(schema.assessmentRelocks).columns.map((c) => c.name),
    ).toEqual([
      'id',
      'reopen_id',
      'timeline_result_id',
      'result_id',
      'phase_year',
      'status',
      'attempts',
      'lease_until',
      'reason',
      'created_at',
      'answered_at',
      'changes_checked_at',
    ]);
  });

  it('keeps every identifier within 64 characters', () => {
    const identifiers = [...up.matchAll(/`(\w+)`/g)].map((m) => m[1]!);
    expect(identifiers.filter((i) => i.length > 64)).toEqual([]);
  });

  it('puts 0029 at idx 29, newer than every entry before it, and chains its snapshot to the 0028 one', () => {
    // 0030 appends after it, so 0029 is no longer the last entry.
    const last = journal.entries.find((e) => e.idx === 29)!;
    expect(last.tag).toBe('0029_reopen_step_one');
    // Drizzle runs a migration only when its `when` is above the last applied
    // one: 0029 must be the strict maximum of the entries up to it.
    for (const e of journal.entries.filter((x) => x.idx < 29)) {
      expect(last.when, e.tag).toBeGreaterThan(e.when);
    }
    // dev only (the dev journal rule in the reopen-step-one execution log):
    // TEST applied the first version as 0022, so dev keeps that row with its
    // exact `when`, and 0029 comes after dev's last entry. staging and main
    // have no 0022 row.
    expect(journal.entries.find((e) => e.idx === 22)).toMatchObject({
      tag: ['0022', 'reopen_step_one'].join('_'),
      when: 1797077932211,
    });
    const snapshot = (n: string) =>
      JSON.parse(read(`${migrationsDir}meta/${n}_snapshot.json`)) as {
        id: string;
        prevId: string;
      };
    expect(snapshot('0029').prevId).toBe(snapshot('0028').id);
  });

  // dev only: 0029 is, statement for statement, the DDL that TEST applied as
  // 0022, so on TEST every guard finds its object and the run changes nothing.
  it('holds the same DDL, in the same order, as the 0022 file TEST applied', () => {
    expect(upStatements).toEqual(
      statementsOf(read(`${migrationsDir}0022_reopen_step_one.sql`)),
    );
  });

  // The migration must be safe to run twice (TEST applied it as 0022 already).
  // Drizzle's migrator sends each breakpoint chunk as one query on one
  // connection, with no multipleStatements: one statement per chunk.
  describe('is safe to run twice', () => {
    const literalsAndIdentifiers = (chunk: string) =>
      chunk.replace(/'(?:[^']|'')*'/g, "''").replace(/`[^`]*`/g, '``');

    it('has no empty chunk and exactly one statement in every chunk', () => {
      expect(upChunks.filter((c) => c === '')).toEqual([]);
      for (const chunk of upChunks) {
        const bare = literalsAndIdentifiers(chunk);
        expect(bare.match(/;/g)?.length, chunk.slice(0, 80)).toBe(1);
        expect(bare.endsWith(';'), chunk.slice(0, 80)).toBe(true);
      }
    });

    it('creates the two tables with CREATE TABLE IF NOT EXISTS', () => {
      const creates = upChunks.filter((c) => c.startsWith('CREATE TABLE'));
      expect(creates).toHaveLength(2);
      for (const c of creates) {
        expect(c).toMatch(/^CREATE TABLE IF NOT EXISTS `\w+` \(/);
      }
    });

    it('guards every other DDL with an information_schema check, run by PREPARE / EXECUTE / DEALLOCATE', () => {
      const unguarded = upChunks.filter(
        (c) =>
          !c.startsWith('CREATE TABLE IF NOT EXISTS ') &&
          parseGuard(c) === null &&
          !isRunner(c),
      );
      expect(unguarded).toEqual([]);
      // Each guard is followed by its three runner chunks, in order.
      const kinds = upChunks.map((c) =>
        parseGuard(c)
          ? 'guard'
          : c.startsWith('CREATE TABLE')
            ? 'table'
            : c.split(' ')[0],
      );
      const runner = ['PREPARE', 'EXECUTE', 'DEALLOCATE'];
      kinds.forEach((kind, i) => {
        if (kind === 'guard') {
          expect(kinds.slice(i + 1, i + 4)).toEqual(runner);
        }
      });
      expect(kinds.filter((k) => k === 'guard')).toHaveLength(15);
      for (const g of guards) {
        expect(g.condition).toMatch(
          /^SELECT 1 FROM information_schema\.(COLUMNS|STATISTICS|TABLE_CONSTRAINTS) WHERE TABLE_SCHEMA = DATABASE\(\) AND TABLE_NAME = '\w+' AND /,
        );
      }
    });

    // The object a statement creates (or drops) and the object its guard looks for.
    const objectOfDdl = (ddl: string): string => {
      let m: RegExpExecArray | null;
      if ((m = /^ALTER TABLE `(\w+)` ADD `(\w+)` /.exec(ddl)))
        return `COLUMNS:${m[1]}:${m[2]}`;
      if ((m = /^CREATE INDEX `(\w+)` ON `(\w+)`/.exec(ddl)))
        return `STATISTICS:${m[2]}:${m[1]}`;
      if ((m = /^ALTER TABLE `(\w+)` ADD CONSTRAINT `(\w+)` FOREIGN KEY/.exec(ddl)))
        return `TABLE_CONSTRAINTS:${m[1]}:${m[2]}`;
      if ((m = /^ALTER TABLE `(\w+)` ADD CONSTRAINT `(\w+)` UNIQUE/.exec(ddl)))
        return `STATISTICS:${m[1]}:${m[2]}`;
      if ((m = /^ALTER TABLE `(\w+)` DROP INDEX `(\w+)`$/.exec(ddl)))
        return `STATISTICS:${m[1]}:${m[2]}`;
      if (
        (m = /^ALTER TABLE `(\w+)` MODIFY COLUMN `(\w+)` enum\(.*,'(\w+)'\)/.exec(
          ddl,
        ))
      )
        return `ENUM:${m[1]}.${m[2]}:${m[3]}`;
      throw new Error(`unrecognised DDL ${ddl}`);
    };
    const objectOfCondition = (condition: string): string => {
      const table = /TABLE_NAME = '(\w+)'/.exec(condition)![1]!;
      const source = /information_schema\.(\w+)/.exec(condition)![1]!;
      let m: RegExpExecArray | null;
      if ((m = /COLUMN_NAME = '(\w+)' AND COLUMN_TYPE LIKE '%''(\w+)''%'$/.exec(condition)))
        return `ENUM:${table}.${m[1]}:${m[2]}`;
      if ((m = /COLUMN_NAME = '(\w+)'$/.exec(condition)))
        return `${source}:${table}:${m[1]}`;
      if ((m = /INDEX_NAME = '(\w+)'$/.exec(condition)))
        return `${source}:${table}:${m[1]}`;
      if (
        (m = /CONSTRAINT_NAME = '(\w+)' AND CONSTRAINT_TYPE = 'FOREIGN KEY'$/.exec(
          condition,
        ))
      )
        return `${source}:${table}:${m[1]}`;
      throw new Error(`unrecognised guard ${condition}`);
    };

    it('makes every guard look for exactly the object its statement creates', () => {
      for (const g of guards) {
        expect(objectOfCondition(g.condition), g.ddl).toBe(objectOfDdl(g.ddl));
      }
    });

    it('drops the old unique key only when it exists, and every other statement only when its object is missing', () => {
      const runsOnlyWhenPresent = guards.filter((g) => g.runsWhen === 'present');
      expect(runsOnlyWhenPresent.map((g) => g.ddl)).toEqual([
        'ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_assessment`',
      ]);
    });

    it('changes nothing on a second run and on a TEST that already has the objects, and runs all 15 statements on a fresh database', () => {
      const run = (catalog: Set<string>): number => {
        let executed = 0;
        for (const g of guards) {
          const found = catalog.has(objectOfCondition(g.condition));
          if (found === (g.runsWhen === 'present')) {
            executed += 1;
            const key = objectOfDdl(g.ddl);
            if (g.runsWhen === 'present') catalog.delete(key);
            else catalog.add(key);
          }
        }
        return executed;
      };
      const oldUnique =
        'STATISTICS:assessment_releases:uq_assessment_releases_assessment';
      // PROD / staging: only the old unique key exists.
      const prod = new Set([oldUnique]);
      expect(run(prod)).toBe(15);
      expect(prod.has(oldUnique)).toBe(false);
      expect(run(prod)).toBe(0);
      // TEST: the whole 0022 result is already there.
      const test = new Set(prod);
      expect(run(test)).toBe(0);
    });
  });

  it('has a down script that lists the seven reverse steps, flagged safe only before the first reopen', () => {
    expect(down).toMatch(/SAFE ONLY BEFORE THE FIRST REOPEN/);
    expect(down).toMatch(/__drizzle_migrations/);
    const order = [
      'ALTER TABLE `assessment_releases` ADD CONSTRAINT `uq_assessment_releases_assessment` UNIQUE(`assessment_id`)',
      'ALTER TABLE `assessment_releases` DROP INDEX `uq_assessment_releases_live`',
      'ALTER TABLE `assessment_releases` DROP COLUMN `live_key`',
      'ALTER TABLE `assessment_releases` DROP FOREIGN KEY `fk_assessment_releases_reopen`',
      'ALTER TABLE `assessment_releases` DROP COLUMN `reopen_id`',
      'ALTER TABLE `assessment_releases` DROP COLUMN `superseded_at`',
      "ALTER TABLE `assessment_releases` MODIFY COLUMN `status` enum('pending','sent','refused')",
      'DROP INDEX `ix_assessment_releases_assessment` ON `assessment_releases`',
      'ALTER TABLE `assessment_audit_events` MODIFY COLUMN `action`',
      'ALTER TABLE `timeline_audit_events` MODIFY COLUMN `action`',
      'DROP TABLE `assessment_relocks`',
      'DROP TABLE `timeline_reopens`',
    ].map((prefix) => {
      const index = at(downStatements, prefix);
      expect(index, prefix).toBeGreaterThanOrEqual(0);
      return index;
    });
    expect(order).toEqual([...order].sort((a, b) => a - b));
    const restoredAudit = downStatements[order[8]!]!;
    expect(restoredAudit).not.toContain("'reopen'");
    expect(restoredAudit).toContain("'validate_first'");
    expect(downStatements[order[9]!]!).not.toContain("'reopen_step_one'");
  });
});

// @akili-spec changes/lead-not-implemented-highlight (LNI-NFR-1, LNI-R-8, DD-1): migration 0030.
// Read from the committed SQL: the schema constants alone do not prove what the migration runs.
describe('committed migration 0030 (lead not implemented)', () => {
  const read = (path: string) => readFileSync(path, 'utf8');
  const up = read(`${migrationsDir}0030_lead_not_implemented.sql`);
  const down = read(
    `${migrationsDir}rollback/0030_lead_not_implemented.down.sql`,
  );
  const journal = JSON.parse(read(`${migrationsDir}meta/_journal.json`)) as {
    entries: Array<{ idx: number; when: number; tag: string }>;
  };
  const snapshot = (n: string) =>
    JSON.parse(read(`${migrationsDir}meta/${n}_snapshot.json`)) as {
      id: string;
      prevId: string;
    };
  const statementsOf = (text: string) =>
    text
      .split('--> statement-breakpoint')
      .map((x) =>
        x
          .split(/\r?\n/)
          .filter((line) => !line.trimStart().startsWith('--'))
          .join('\n')
          .trim(),
      )
      .filter(Boolean);
  const STATES_BEFORE = [
    'open',
    'withdrawn',
    'clarification_requested',
    'accepted',
    'accepted_with_comment',
    'disagreed',
    'escalated',
    'tpb_sided_program',
    'tpb_sided_assessor',
    'done',
    'lead_sided_program',
  ];
  const DECISIONS_BEFORE = [
    'agree_program',
    'escalate',
    'tpb_agree_program',
    'tpb_agree_assessor',
    'ppu_done',
  ];
  const enumOf = (values: string[]) =>
    `enum(${values.map((v) => `'${v}'`).join(',')})`;

  it('is journal idx 30, tagged 0030_lead_not_implemented, appended after 0029 (dev also keeps the 0022 reopen row) and above every other entry', () => {
    const entry = journal.entries.find((e) => e.idx === 30)!;
    expect(entry.tag).toBe('0030_lead_not_implemented');
    expect(journal.entries[journal.entries.indexOf(entry) - 1]!.tag).toBe(
      '0029_reopen_step_one',
    );
    expect(journal.entries.find((e) => e.idx === 22)!.tag).toBe(
      '0022_reopen_step_one',
    );
    // Strictly above: drizzle skips an older or equal `when`.
    for (const e of journal.entries.filter((x) => x.idx < 30)) {
      expect(entry.when, e.tag).toBeGreaterThan(e.when);
    }
    // The 0030 snapshot chains to the 0029 one, which dev now carries too.
    expect(snapshot('0030').prevId).toBe(snapshot('0029').id);
    expect(snapshot('0030').id).not.toBe(snapshot('0030').prevId);
  });

  it('appends not_implemented last to the state and decision enums', () => {
    expect(schema.commentStates.at(-1)).toBe('not_implemented');
    expect(schema.commentStates.slice(0, -1)).toEqual(STATES_BEFORE);
    expect(schema.commentDecisionKinds.at(-1)).toBe('not_implemented');
    expect(schema.commentDecisionKinds.slice(0, -1)).toEqual(DECISIONS_BEFORE);
  });

  it('runs four MODIFY COLUMN statements that keep the old members in order and end with not_implemented', () => {
    const states = enumOf([...STATES_BEFORE, 'not_implemented']);
    expect(statementsOf(up)).toEqual([
      `ALTER TABLE \`assessment_comments\` MODIFY COLUMN \`state\` ${states} NOT NULL DEFAULT 'open';`,
      `ALTER TABLE \`comment_events\` MODIFY COLUMN \`from_state\` ${states};`,
      `ALTER TABLE \`comment_events\` MODIFY COLUMN \`to_state\` ${states} NOT NULL;`,
      `ALTER TABLE \`comment_decisions\` MODIFY COLUMN \`decision\` ${enumOf([...DECISIONS_BEFORE, 'not_implemented'])} NOT NULL;`,
    ]);
  });

  it('keeps from_state nullable and to_state NOT NULL (read from the SQL, and from the table definition)', () => {
    const statements = statementsOf(up);
    const from = statements.find((x) => x.includes('`from_state`'))!;
    const to = statements.find((x) => x.includes('`to_state`'))!;
    expect(from).not.toContain('NOT NULL');
    expect(to).toMatch(/NOT NULL;$/);
    const cols = getTableConfig(schema.commentEvents).columns;
    expect(cols.find((c) => c.name === 'from_state')?.notNull).toBe(false);
    expect(cols.find((c) => c.name === 'to_state')?.notNull).toBe(true);
  });

  it('has a down script that narrows the enums back, with the four preflight COUNT(*) queries and the lossy note', () => {
    const counts = [...down.matchAll(/^--\s+SELECT COUNT\(\*\) FROM .*$/gm)].map(
      (m) => m[0].trimEnd(),
    );
    expect(counts).toEqual([
      "--   SELECT COUNT(*) FROM `comment_decisions` WHERE `decision` = 'not_implemented';",
      "--   SELECT COUNT(*) FROM `assessment_comments` WHERE `state` = 'not_implemented';",
      "--   SELECT COUNT(*) FROM `comment_events` WHERE `to_state` = 'not_implemented';",
      "--   SELECT COUNT(*) FROM `comment_events` WHERE `from_state` = 'not_implemented';",
    ]);
    expect(down).toContain('LOSSY');
    const states = enumOf(STATES_BEFORE);
    expect(statementsOf(down)).toEqual([
      `ALTER TABLE \`assessment_comments\` MODIFY COLUMN \`state\` ${states} NOT NULL DEFAULT 'open';`,
      `ALTER TABLE \`comment_events\` MODIFY COLUMN \`from_state\` ${states};`,
      `ALTER TABLE \`comment_events\` MODIFY COLUMN \`to_state\` ${states} NOT NULL;`,
      `ALTER TABLE \`comment_decisions\` MODIFY COLUMN \`decision\` ${enumOf(DECISIONS_BEFORE)} NOT NULL;`,
    ]);
  });
});
