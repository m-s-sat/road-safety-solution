/**
 * Tailwind class strings shared by the phone screens (Report, Ride mode, Alert, Ambulance).
 * Plain strings: join them with cx() and add one-off utilities beside them. A constant here
 * never carries a colour that a screen changes per state; those are added where used, so two
 * utilities for the same property never meet on one element.
 */

/** Heading block at the top of a screen: kicker, title, sub line. */
export const hero = 'grid gap-1.5';

/** Small mono line above a title. Add the colour where used: text-amber, text-cyan, text-red. */
export const kicker = 'font-mono text-[11.5px] leading-[normal] font-semibold uppercase tracking-[0.08em]';

export const h1 = 'text-[26px] leading-[1.1] wrap-break-word';

export const sub = 'text-[14px] leading-normal text-muted';

/** Small print. smallBase has no colour, for lines coloured by state. */
export const smallBase = 'text-[12px] leading-normal';
export const small = `${smallBase} text-dim`;

/** Plain panel holding a group of controls. */
export const box = 'grid gap-2.5 rounded-card border border-line bg-panel p-3.5';

export const boxTitle = 'text-[12px] font-bold uppercase tracking-[0.06em] text-muted';

/** Items in a line that wrap on a narrow phone (pills, badges). */
export const row = 'flex flex-wrap items-center gap-2.5';

/** Two ends of a line, pushed apart. The left item shrinks and wraps its text. */
export const spread = 'flex items-center justify-between gap-2.5';

/** Like spread, but the right item drops below when the line is too narrow. */
export const spreadWrap = 'flex flex-wrap items-center justify-between gap-x-2.5 gap-y-1.5';

/** Two equal columns, for paired buttons or figures. */
export const pair = 'grid w-full grid-cols-2 gap-2';

/** Wrapping row of ui <Chip>s, each lifted to a 44 px touch target. */
export const chips = 'flex flex-wrap gap-1.5 [&>button]:min-h-11!';

export const statusTitle = 'font-display text-[22px] font-bold leading-[normal]';

/** Frame for a map: rounded, clipped, and Leaflet's own z-indexes kept inside it. */
export const mapFrame = 'isolate overflow-hidden rounded-[14px] border border-line';

/** On the wrapper of a ui <Toggle>: makes its label a 44 px tall touch target. */
export const toggleTap = '[&>label]:min-h-11';

/**
 * Extra classes for ui <Button>s (important, so they win over the button's own styles).
 * tap: medium and small buttons grow to a 44 px touch target (large ones already are 56 px).
 * wrapText: long labels wrap onto a second line instead of running out of a narrow phone.
 */
export const tap = 'min-h-11!';
export const wrapText = 'whitespace-normal! py-2! text-center leading-snug';
