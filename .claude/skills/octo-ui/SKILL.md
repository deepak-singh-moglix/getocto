---
name: octo-ui
description: Rules for any OCTO web UI work (website, admin portal, owner portal /dash, login and chat pages). Use before adding or changing a page, component or style in apps/web.
---

# OCTO UI rules

## Every screen must be responsive

All UI must work on a phone first. Owners, supervisors and dealers open OCTO from a WhatsApp link on a phone; the admin also checks it on the move. A page is not done until it works at every width below.

**Widths to check:** 360px (small Android), 768px (tablet), 1024px (small laptop) and a wide desktop.

**At every width:**
- No sideways scroll on the page itself: `document.documentElement.scrollWidth` must equal the viewport width.
- Nothing cut off or overlapping: text wraps, buttons stay tappable (at least ~36px tall), inputs fit the screen.
- Wide tables scroll inside their own wrapper (`overflow-x: auto`), never the whole page.
- Navigation stays reachable: long nav bars scroll sideways, sidebars become a drawer or a top bar.
- Dialogs and side panels fit the screen (full width or a bottom sheet on phones).

**How to build it:**
- Mobile-first CSS: base styles for the phone, `@media (min-width…)` or `max-width` overrides for larger screens.
- Grids: `repeat(auto-fit, minmax(min(280px, 100%), 1fr))` so a column never forces a width wider than the screen.
- Grid and flex children that hold tables or long text need `min-width: 0` (a grid item grows to its content by default and pushes the page wide).
- Use `clamp()` for headings and page padding; avoid fixed pixel widths on containers.
- Prefer `flex-wrap: wrap` for toolbars, filter rows and action buttons.
- Images: `max-width: 100%; height: auto`; photos in grids use `aspect-ratio` + `object-fit: cover`.

- Fixed minimums must be capped: `minmax(min(380px, 100%), 1fr)`, `min-width: min(180px, 100%)`. A bare `minmax(380px, 1fr)` is wider than a phone.
- Single-column grids that hold text, selects or tables: `grid-template-columns: minmax(0, 1fr)` (plain `1fr` still grows to the widest child, such as a long `<option>`).
- App shells with a sidebar: below 900px the sidebar becomes a slide-in drawer (see `pages/admin-console.ts`); two-pane screens (list + detail) show one pane at a time with a back button (see `pages/admin/conversations.ts`).
- Segmented buttons, card-header actions and toolbars must wrap (`flex-wrap: wrap; max-width: 100%`).

**How to check it:** build with `npx ng build`, open the page in the browser pane, and for each width above confirm nothing sticks out:

```js
// Run in the page: elements past the right edge that are not inside a deliberate sideways scroller.
// Note: the admin <main> scrolls (overflow:auto), which hides page overflow, so it does not count as a scroller.
const vw = document.documentElement.clientWidth;
const scroller = (p) => !['HTML', 'BODY', 'MAIN'].includes(p.tagName) && ['auto', 'scroll'].includes(getComputedStyle(p).overflowX);
const inScroller = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (scroller(p)) return true; return false; };
[...document.body.querySelectorAll('*')].filter(e => e.getBoundingClientRect().right > vw + 1 && !inScroller(e))
```

An empty list is the goal. Sideways scrolling is fine only for tables and for nav pills or tabs that are meant to scroll. Then take a screenshot at 360px and look at it: overflow checks don't catch cramped or overlapping text. Check desktop again afterwards so the phone fix didn't change it.

## Other conventions
- Angular 22, standalone components, signals, zoneless; template control flow (`@if`, `@for`).
- Owner portal styles live in `pages/portal/portal.scss`, scoped under `.pt`; admin pages use the `o-` classes from the admin console.
- Money is shown in Indian format (`₹1,23,456`; lakh for big totals). Dates are IST.
- Plain, friendly language for site owners; no internal codes (show "Disputed", not `DISPUTED`).
