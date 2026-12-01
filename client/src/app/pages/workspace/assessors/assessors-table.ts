/**
 * Responsive team table, driven by the width of the table container (`@container`):
 * - < 40rem (640px at normal text): stacked person cards (no header row; ⋯ pinned top-right, role + result types on one
 *   line, progress below). Under 20rem (a narrow phone, or large text) role and result types take a line each.
 * Breakpoints are in rem so large text moves to the simpler layout instead of squeezing it.
 * - 640–949px: four columns; the role sits under the person.
 * - >= 950px: the five mockup columns.
 */
export const CELL = {
  row:
    'relative grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-3 gap-y-2 bg-(--surface) px-4 py-3 hover:bg-(--surface-2) ' +
    '@min-[40rem]:min-h-24 @min-[40rem]:grid-cols-[minmax(0,1fr)_minmax(0,200px)_minmax(0,210px)_32px] @min-[40rem]:gap-y-0.5 @min-[40rem]:px-5 @min-[40rem]:py-2 ' +
    '@min-[59.375rem]:grid-cols-[minmax(0,1fr)_160px_220px_260px_32px] @min-[59.375rem]:gap-y-0',
  person:
    'col-span-2 row-start-1 pr-10 @min-[40rem]:col-span-1 @min-[40rem]:col-start-1 @min-[40rem]:self-end @min-[40rem]:pr-0 @min-[59.375rem]:self-stretch',
  role:
    'col-start-1 row-start-2 ml-[30px] max-w-[calc(100%-30px)] justify-self-start @max-[20rem]:col-span-2 @min-[40rem]:self-start ' +
    '@min-[59.375rem]:col-start-2 @min-[59.375rem]:row-start-1 @min-[59.375rem]:ml-0 @min-[59.375rem]:max-w-none @min-[59.375rem]:self-center @min-[59.375rem]:justify-self-stretch',
  types:
    'col-start-2 row-start-2 @max-[20rem]:col-span-2 @max-[20rem]:col-start-1 @max-[20rem]:row-start-3 @max-[20rem]:ml-[30px] @min-[40rem]:col-start-2 @min-[40rem]:row-span-2 @min-[40rem]:row-start-1 ' +
    '@min-[59.375rem]:col-start-3 @min-[59.375rem]:row-span-1',
  progress:
    'col-span-2 row-start-3 ml-[38px] max-w-[360px] @max-[20rem]:row-start-4 @min-[40rem]:col-span-1 @min-[40rem]:col-start-3 @min-[40rem]:row-span-2 @min-[40rem]:row-start-1 @min-[40rem]:ml-0 @min-[40rem]:max-w-none ' +
    '@min-[59.375rem]:col-start-4 @min-[59.375rem]:row-span-1',
  menu:
    'absolute top-2 right-2 @min-[40rem]:relative @min-[40rem]:col-start-4 @min-[40rem]:row-span-2 @min-[40rem]:row-start-1 @min-[40rem]:justify-self-end ' +
    '@min-[59.375rem]:col-start-5 @min-[59.375rem]:row-span-1',
} as const;
