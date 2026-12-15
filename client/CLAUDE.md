You are an expert in TypeScript, Angular, and scalable web application development. You write functional, maintainable, performant, and accessible code following Angular and TypeScript best practices.

## TypeScript Best Practices

- Use strict type checking
- Prefer type inference when the type is obvious
- Avoid the `any` type; use `unknown` when type is uncertain

## Angular Best Practices

- Always use standalone components over NgModules
- Must NOT set `standalone: true` inside Angular decorators. It's the default in Angular v20+.
- Do NOT set `changeDetection: ChangeDetectionStrategy.OnPush` explicitly. `OnPush` is the default in Angular v22+.
- Use signals for state management
- Implement lazy loading for feature routes
- A lazy page whose code cannot load (an old tab after a deploy) is reloaded once by `core/navigation/page-load-recovery.ts` (router `withNavigationErrorHandler`, loop guard `qa.pageLoadRetry`); leaving for `/login` goes through `AuthSession`'s private `goToLogin()`. Do not add a second navigation error handler.
- Do NOT use the `@HostBinding` and `@HostListener` decorators. Put host bindings inside the `host` object of the `@Component` or `@Directive` decorator instead
- Use `NgOptimizedImage` for all static images.
  - `NgOptimizedImage` does not work for inline base64 images.
- To check deploy-dependent behavior (missing lazy chunk, old tab) on TEST, block the page's `chunk-*.js` in Chrome DevTools (Network → Block request URL) instead of waiting for another deploy.

## Accessibility Requirements

- It MUST pass all AXE checks.
- It MUST follow all WCAG AA minimums, including focus management, color contrast, and ARIA attributes.

### Components

- Keep components small and focused on a single responsibility
- Use `input()` and `output()` functions instead of decorators
- Use `model()` for two-way bound properties with `[(prop)]` syntax instead of pairing `input()` with `output()`
- Use `computed()` for derived state
- Use `linkedSignal()` for state derived from multiple reactive sources that must stay synchronized
- Prefer inline templates for small components
- Prefer Signal Forms (`@angular/forms/signals`) for new forms. They are stable in Angular v22+ and provide signal-based state, type-safe field access, and schema-based validation
- When not using Signal Forms, prefer Reactive forms instead of Template-driven ones
- Do NOT use `ngClass`, use `class` bindings instead
- Do NOT use `ngStyle`, use `style` bindings instead
- Do NOT import `CommonModule`, import only the directives and pipes the template uses, such as `AsyncPipe` or `DatePipe`
- When using external templates/styles, use paths relative to the component TS file.

## Loading states (fixed rule, 2026-10-28)

Kit: `src/app/ui/loading/qa-loading.ts` + `qaBtn [loading]` (`src/app/ui/button/qa-button.ts`). Every screen and every button, no exceptions:

- A view waiting for data shows a **skeleton with the shape of what is coming** (same frame, header, grid and row height as the real view), wrapped in `<qa-loading label="…">`. Never a "Loading…" line or a lone spinner. Lists show 10 placeholder rows (`skeletonRows()`). One `<feature>-skeleton.ts` per view; reuse the real view's layout classes (e.g. `assessors-table.ts`).
- When the data lands, items come in **one after another** (1, 2, 3…): `[qaReveal]="$index"` on the root element of each item.
- A button that runs an action passes **`[loading]`** while it runs: it spins and is disabled, so a second tap does nothing. Keep `[disabled]` for the other reasons.
- Screens still on mock data (`*.mock.ts`) adopt this the day they connect to the API.

## Form controls: one shared component per kind (2026-12-11)

One shared component per kind of field: time → `qa-time-picker` (wrapping the `<input qaTimeMask>`), date → `qa-date-picker`, select → `qa-select` / `qa-multi-select`, on/off → `qa-switch`, options → `qa-segmented`. A new field reuses it; never a native `<select>`, `type="date|time"`, checkbox or radio, and never the same kind built by hand. The ratchet spec `src/app/ui/form-controls.ratchet.spec.ts` guards it; a native control kept on purpose goes in its `ALLOWED` list with the reason.

## State Management

- Use signals for local component state
- Use `computed()` for derived state
- Keep state transformations pure and predictable
- Do NOT use `mutate` on signals, use `update` or `set` instead

## Templates

- Keep templates simple and avoid complex logic
- Use native control flow (`@if`, `@for`, `@switch`) instead of `*ngIf`, `*ngFor`, `*ngSwitch`
- Use the async pipe to handle observables
- Do not assume globals like (`new Date()`) are available.

## Services

- Design services around a single responsibility
- Use the `providedIn: 'root'` option for singleton services
- Prefer the `@Service` decorator over `@Injectable({providedIn: 'root'})` for new singleton services (Angular v22+)
- Use the `inject()` function instead of constructor injection
