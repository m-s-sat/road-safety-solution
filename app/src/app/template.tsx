import { ViewTransition } from 'react';

/**
 * Screen changes animate: the old page fades out and the new one rises into place
 * (the `.page` rules in globals.css). A template, unlike the layout, is new for every page,
 * so React sees one page leave and the next arrive.
 *
 * Parts that should stay still are named on their own and kept out of this animation:
 * the navbar (site-header) and the phone frame's header and tab bar.
 * Browsers without view transitions simply switch pages, as before.
 */
export default function Template({ children }: { children: React.ReactNode }) {
  return (
    <ViewTransition enter="page" exit="page" default="none">
      {/* one box, so React names the whole page as one piece */}
      <div>{children}</div>
    </ViewTransition>
  );
}
