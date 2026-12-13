import { extendTailwindMerge } from 'tailwind-merge';

// Teach tailwind-merge this app's own theme names (src/app/globals.css), so a class passed in
// from outside replaces the matching default instead of fighting it: cx('rounded-card', 'rounded-none').
const merge = extendTailwindMerge({
  extend: {
    theme: {
      radius: ['card', 'card-sm'],
      shadow: ['card'],
      animate: ['pulse-soft', 'blink', 'radar', 'breathe'],
      breakpoint: ['xs', '3xl'],
    },
  },
});

/**
 * Joins class names, skipping false, null and undefined, and lets later classes win over
 * earlier ones that set the same thing: cx('p-4 text-muted', on && 'text-amber', className).
 */
export function cx(...classes: Array<string | false | null | undefined>): string {
  return merge(classes.filter(Boolean).join(' '));
}
