/**
 * Shared Tailwind class strings for the role dashboards (ambulances, people, live demo).
 * Plain strings, so any screen can use them: className={item} or cx(item, on && itemOn).
 */

/**
 * The tone-* class of each role colour, written out in full so Tailwind sees every one of
 * them (it cannot see a class built at runtime such as `tone-${tone}`).
 */
export const toneClass = {
  brand: 'tone-brand',
  amber: 'tone-amber',
  blue: 'tone-blue',
  cyan: 'tone-cyan',
  green: 'tone-green',
  red: 'tone-red',
  violet: 'tone-violet',
} as const;

/** The page body under the navbar: one column of blocks, never wider than the screen. */
/** stagger: its blocks arrive one after another. */
export const page = 'stagger mx-auto grid w-full max-w-[1560px] grid-cols-[minmax(0,1fr)] gap-[18px] px-3.5 pt-4 pb-12 sm:px-6 sm:pt-[22px] sm:pb-14';

/* ---------- list | map | phone ---------- */

/**
 * Phones: list, map, phone stacked. Tablets: map beside the phone, the list across the top.
 * xl and up: the three columns side by side. Give the first block `threeFirst`.
 */
export const three =
  'grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] md:grid-cols-[minmax(0,1fr)_300px] lg:grid-cols-[minmax(0,1fr)_340px] xl:grid-cols-[330px_minmax(0,1fr)_340px]';
/** The first block of `three` (the list): full width on tablets, its own column on xl. */
export const threeFirst = 'md:col-span-2 xl:col-span-1';

/** Two cards side by side on desktop, stacked below. */
export const two = 'grid grid-cols-[minmax(0,1fr)] items-start gap-[18px] lg:grid-cols-2';

/** A column of cards or controls. */
export const side = 'grid min-w-0 content-start gap-3.5';

/* ---------- map ---------- */

export const mapCard = 'relative min-w-0 overflow-hidden rounded-card border border-line bg-panel shadow-card';
/** Height of the map itself (the LiveMap className). */
export const map = 'h-[55vh] min-h-[300px] max-h-[520px] md:h-[620px] md:max-h-none';
/** Chips floating over the top of the map. */
export const mapTop = 'pointer-events-none absolute inset-x-3 top-3 z-[500] flex flex-wrap gap-2 *:pointer-events-auto';
export const legend =
  'flex flex-wrap gap-x-3.5 gap-y-1.5 border-t border-line px-3.5 py-2.5 text-xs text-muted *:inline-flex *:items-center *:gap-1.5';
/** A colour swatch in the legend; its colour comes from an inline style. */
export const sw = 'inline-block size-2.5 shrink-0 rounded-full';

/* ---------- lists ---------- */

/** A list of item buttons. Each screen adds its own columns and (xl only) its own max height. */
export const list = 'grid gap-2';
export const item =
  // fades in as it appears (a new ambulance job, a new crash); presses in slightly when tapped
  'grid w-full min-w-0 animate-fade-in gap-1.5 rounded-[14px] border bg-panel px-[13px] py-3 text-left transition-[border-color,background-color,box-shadow,scale] duration-200 active:scale-[0.99]';
/** The chosen item, in the colour of the tone-* class on it. */
export const itemOn = 'border-tone bg-[linear-gradient(180deg,var(--tone-soft),transparent_90%)] shadow-[0_0_22px_-10px_var(--tone)]';
export const itemOff = 'border-line hover:border-line-2';
export const itemTop = 'flex flex-wrap items-center gap-2';
export const itemId = 'min-w-0 font-mono text-[17px] leading-[normal] font-bold wrap-anywhere';
export const itemMeta = 'text-[12.5px] text-muted';

const tag = 'inline-flex items-center rounded-md border px-[7px] py-0.5 font-mono text-[10px] leading-[normal] font-bold tracking-[0.06em] whitespace-nowrap';
export const tagGreen = `${tag} border-green/50 text-green`;
export const tagViolet = `${tag} border-violet/50 text-violet`;

/* ---------- tables ---------- */

/** Wrapper of a table: scrolls sideways on small screens, and down from md. */
export const scroll = 'overflow-x-auto md:max-h-[340px] md:overflow-y-auto';
/** On phones and tablets every cell stays on one line and the wrapper scrolls sideways. */
export const table =
  'w-full min-w-max border-collapse text-[13px] lg:min-w-0 ' +
  '[&_th]:border-b [&_th]:border-line [&_th]:px-2.5 [&_th]:pb-2 [&_th]:text-left [&_th]:font-mono [&_th]:text-[11px] [&_th]:leading-[normal] [&_th]:font-semibold [&_th]:tracking-[0.06em] [&_th]:text-dim [&_th]:uppercase ' +
  '[&_td]:border-b [&_td]:border-line/60 [&_td]:px-2.5 [&_td]:py-[9px] [&_td]:align-middle [&_tr:last-child_td]:border-b-0';

/** A bulleted list of short points, with <b> lead-ins in full white. */
export const points = 'grid list-disc gap-[7px] pl-[18px] text-[13px] leading-[1.45] text-muted [&_b]:text-text';
