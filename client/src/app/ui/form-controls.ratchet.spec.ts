import { readFileSync, readdirSync, statSync } from 'node:fs';

/**
 * Ratchet: one shared component per kind of form field (client/CLAUDE.md § Form controls).
 * Reads every template under src/app (outside ui/ and specs) and fails when a field kind is built by hand or with the
 * native control while the kit has one: a time field outside `qa-time-picker`, a native date/time input, a native
 * `<select>`, a native checkbox, a native radio. A native control that stays on purpose goes in ALLOWED with its reason.
 */
const ROOT = `${process.cwd()}/src/app`;

/** file (relative to src/app) → why the native control stays. Every entry must still match something. */
const ALLOWED: Record<string, Partial<Record<Rule, string>>> = {
  'pages/sp/sp-response-form.ts': {
    radio: 'Answer kinds are cards with a hint line under each label; qa-segmented has no description slot.',
  },
};

type Rule = 'timeOutsidePicker' | 'nativeDateTime' | 'nativeSelect' | 'checkbox' | 'radio';

const RULES: Record<Rule, string> = {
  timeOutsidePicker: 'qaTimeMask input outside <qa-time-picker>',
  nativeDateTime: 'native type="date|time|datetime-local|month|week" input (use qa-date-picker / qa-time-picker)',
  nativeSelect: 'native <select> (use qa-select / qa-multi-select)',
  checkbox: 'native checkbox (on/off → qa-switch; several options → qa-multi-select)',
  radio: 'native radio (options → qa-segmented / qa-select)',
};

/** Rules a template breaks, one entry per offending tag. */
function formControlIssues(source: string): Rule[] {
  const issues: Rule[] = [];
  const tags = source.matchAll(/<(input|select)\b[^>]*>/g);
  for (const m of tags) {
    const tag = m[0];
    if (m[1] === 'select') {
      issues.push('nativeSelect');
      continue;
    }
    if (/\bqaTimeMask\b/.test(tag)) {
      const before = source.slice(0, m.index);
      const opened = (before.match(/<qa-time-picker\b/g) ?? []).length - (before.match(/<\/qa-time-picker>/g) ?? []).length;
      if (opened <= 0) issues.push('timeOutsidePicker');
    }
    const type = /\btype="([^"]+)"/.exec(tag)?.[1];
    if (type && ['date', 'time', 'datetime-local', 'month', 'week'].includes(type)) issues.push('nativeDateTime');
    if (type === 'checkbox') issues.push('checkbox');
    if (type === 'radio') issues.push('radio');
  }
  return issues;
}

function templates(dir: string): string[] {
  return readdirSync(dir).flatMap((name) => {
    const path = `${dir}/${name}`;
    if (statSync(path).isDirectory()) return name === 'ui' && dir === ROOT ? [] : templates(path);
    return /\.(ts|html)$/.test(name) && !name.endsWith('.spec.ts') ? [path] : [];
  });
}

describe('Form controls ratchet: one shared component per kind of field', () => {
  it('flags the hand-made and native field kinds (detector self-check)', () => {
    expect(formControlIssues('<input hlmInput qaTimeMask type="text" />')).toEqual(['timeOutsidePicker']);
    expect(formControlIssues('<qa-time-picker label="x"><input qaTimeMask type="text" /></qa-time-picker>')).toEqual([]);
    expect(formControlIssues('<qa-time-picker label="x"><input qaTimeMask /></qa-time-picker><input qaTimeMask />')).toEqual(['timeOutsidePicker']);
    expect(formControlIssues('<input type="date" /><input type="time" />')).toEqual(['nativeDateTime', 'nativeDateTime']);
    expect(formControlIssues('<select #s (change)="go(s.value)"><option>1</option></select>')).toEqual(['nativeSelect']);
    expect(formControlIssues('<input type="checkbox" /><input\n  type="radio"\n  [name]="g" />')).toEqual(['checkbox', 'radio']);
    expect(formControlIssues('<input hlmInput type="text" /><qa-select label="x" />')).toEqual([]);
  });

  it('no page builds a field kind by hand when the ui kit has it', () => {
    const offenders: string[] = [];
    const used = new Set<string>();
    for (const path of templates(ROOT)) {
      const rel = path.slice(ROOT.length + 1);
      for (const rule of formControlIssues(readFileSync(path, 'utf8'))) {
        if (ALLOWED[rel]?.[rule]) used.add(`${rel}:${rule}`);
        else offenders.push(`${rel}: ${RULES[rule]}`);
      }
    }
    expect(offenders).toEqual([]);
    // A stale exception hides the next real one: drop it when its native control goes.
    const listed = Object.entries(ALLOWED).flatMap(([file, rules]) => Object.keys(rules).map((r) => `${file}:${r}`));
    expect(listed.filter((k) => !used.has(k))).toEqual([]);
  });
});
