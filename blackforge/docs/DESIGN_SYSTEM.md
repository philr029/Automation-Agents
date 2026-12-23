# Design system

Figma: [BLACKFORGE Cloud — Design System](https://www.figma.com/design/LxOyiWPZqsV2J4SrdynyBq). It holds the colour variables for both themes, text styles, core components and the command centre in dark and light. The code is the source of truth if the two differ: tokens live in `apps/web/app/globals.css`.

**Idea.** An anvil with one hot billet. Most of the interface is quiet and typographic, and cyan marks the one thing that matters: the primary action, the current place, or the focus ring.

| Token | Dark | Light | Use |
| --- | --- | --- | --- |
| canvas | `#080A0F` | `#F4F6F9` | Page |
| surface | `#10141D` | `#FFFFFF` | Navigation, inputs, dialogs |
| ink | `#F5F7FA` | near-black | Text. `ink-2` and `ink-3` step down |
| cyan | `#00D9FF` | darker teal | Action, focus, current item |
| good, warn, crit | `#20E3A2` `#FBBF24` `#F04455` | darker steps | State only, always with a word |
| violet | `#8B5CF6` | darker step | Second chart series |

**Type.** Archivo for text, JetBrains Mono for data such as addresses, hashes and timestamps. Seven sizes: display, title, head, body, label, cap and figure.

**Layout.** Regions divided by hairlines, not cards. A page has one `h1`, one primary action and regions below. Tables scroll inside their own region.

**Status** is a short vertical bar plus a word, never colour alone.

**Charts** have one axis, fixed series colours, a legend for two or more series, tooltips and a table view.

**Motion.** 120 to 240 ms, for arrival and change of state. Only the billet in the logo loops, and only while work is happening. With "reduce motion" set, movement stops.

**Access.** WCAG 2.2 AA in both themes, visible focus, 44 px targets on touch, every drag has a keyboard equivalent. Automated checks run on every page. See TESTING.md.

Rules for building a page are in `apps/web/CONVENTIONS.md`.
