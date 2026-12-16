# Design system

Docket should look like a careful public service from the Advocates Complaints Commission, not a startup landing page. It uses ACC's own colours, the flat look and motion of the Rahah repo, Emil Kowalski's design-engineering skills for motion, and Geist for all text. `web/lib/design-rules.test.ts` enforces the rules marked **(tested)**.

## Sources

| Source | What we take |
| --- | --- |
| [acc.go.ke](https://www.acc.go.ke) stylesheets (read 29 Nov 2026) | The palette and what each colour is for |
| Rahah repo: README "Look and feel" and `static/style.css` | Flat fills, light theme first, 12px cards, pill buttons, layered shadows, easing curves, the 60ms list stagger, reduced motion |
| Emil Kowalski's skills ([github.com/emilkowalski/skills](https://github.com/emilkowalski/skills): `emil-design-eng`, `choreograph`, `ui-cheatsheet.md`) | When to animate, easing and durations, press feedback, popover origin, choreographing a group, gentler reduced motion |

## Colour

Flat fills only: no gradients, no glows **(tested)**. Every colour in `web/app/globals.css` comes from this palette **(tested)**.

| Token | Hex | Role on acc.go.ke | Use in Docket |
| --- | --- | --- | --- |
| `slate` | `#2a2c38` | Top bar, header, footer | Top bar, body text |
| `primary` | `#684035` | Links, active and hover states | Actions, links, focus ring, the step you are on (8.9:1 with white text) |
| `cyan` | `#28b8dc` | Primary buttons | Accents on slate only: focus and active marks in the top bar. Never with white text (2.3:1) |
| `muted-foreground` | `#5f6b78` | Body text was `#788592` | Secondary text. ACC's grey reached 3.8:1, so it is darkened to 5.4:1 for WCAG AA |
| `background` | `#f8f9fa` | Light sections | The page |
| `card` | `#ffffff` | Page | Cards, popups, inputs |
| `border` | `#dee2e6` | Borders | Hairlines and card edges |
| `muted` | `#e9ecef` | Light fills | The synthetic-data strip, hover fills |
| `destructive` | `#dc3545` | Errors | Errors only |

Light mode only: there is no dark theme and no theme switch **(tested)**.

## Type

- Geist Sans for all text and Geist Mono for code only **(tested)**. No Inter, no serif.
- Weights 300 to 600, never heavier **(tested)**. Page and section titles 600; labels and buttons 500 to 600; body 400.
- The base size is 15px (Rahah: slightly smaller on computers). Lines stay under about 70 characters.
- Money and file numbers use `tabular-nums` so digits line up, in Geist Sans, not a monospace font.
- Sentence case everywhere. Small grey capital labels name the main areas of a working screen, such as a panel or column, and nothing else: never above a page title, never as decoration.

## Layout

- A slate top bar 64px tall, then the synthetic-data strip, then the content. All three use the full width of the screen through the shared `page` container: one side margin that grows with the screen (24px on a phone, up to 80px), and nothing centred in a narrow column **(tested)**. Long paragraphs stop at about 75 characters.
- On a wide screen, pages use two columns instead of one long one: the home headline beside the five steps, the tracker and sign-in text beside their forms, the intake assistant beside the questions.
- The bar is one row: the title on the left; on the right the language switch and then, on public pages, staff sign-in. On a phone the controls wrap under the title. The language switch is two pills, English and Kiswahili, each written in its own language, with the current one filled white. Each page shows one language only, never a translation underneath.
- Cards have 12px corners and a hairline edge, with a soft shadow on the pale page. Only cards you can click lift (2px) on hover.
- Buttons are pills at every size, 44px tall with 600-weight text **(tested)**, spaced 12px apart. The primary button is brown with white text; the rest have a clear dark outline. Links that act as buttons use the same shared style.
- Popups, menus and toasts float on the layered `--float-shadow` over a softly blurred page.
- Use cards for real objects (a case, a ledger line), not to chop a page into boxes.

## Motion

Motion answers what someone does. Before animating anything, ask how often people will see it:

| How often | Decision | Docket examples |
| --- | --- | --- |
| Many times a day | No animation | Officer queue, ledger rows, tabs, keyboard shortcuts, the language switch |
| Occasionally | Standard motion | Menus, dialogs, sheets, toasts |
| Rarely, or once | A choreographed entrance is allowed | The public home page |

| Moment | Motion | Values |
| --- | --- | --- |
| A menu or popover opens | Fades in from scale 0.97, growing from its trigger (`transform-origin: var(--transform-origin)` in Base UI) | 180ms `--ease-out`; closes in 140ms |
| A dialog opens | Fades in from scale 0.97, centred | 300ms `--ease-spring` (Rahah's small spring); closes in 200ms `--ease-out` |
| A sheet opens on a phone | Slides up from the bottom by its own height (`translateY(100%)`) | 300ms `--ease-drawer`; closes in 200ms |
| A button or other pressable thing is pressed | Shrinks to 0.97 | 160ms `--ease-out` |
| Hover | Colour change only | 150ms ease |
| Something on screen moves or morphs | Moves | 200–300ms `--ease-in-out` |

- Interface motion stays under 300ms, except dialogs and sheets (up to 500ms) and one-time entrances.
- Ease-out for anything entering or leaving; never ease-in. Exits are faster than entrances. Never scale from 0.
- Animate only `transform` and `opacity`, and name the properties: never `transition: all`.
- Menus, dialogs and toasts use CSS transitions (Base UI's `data-starting-style` and `data-ending-style`), not keyframes, so they can be interrupted.
- After the first tooltip in a group opens, the next ones open instantly.

**One-time entrances** use the `enter` utility, with each element setting its own `--delay`, `--rise` and `--dur`:
- One entrance per container. A card that holds animated items stays still itself.
- The lead (usually the page title) moves first and furthest. Supporting items follow with delays that shrink, never evenly spaced.
- Nothing waits for the animation to finish: everything can be clicked as soon as it shows.

The home page timeline:

| Element | Role | Starts | Duration | Motion |
| --- | --- | --- | --- | --- |
| Headline | Lead | 0ms | 600ms | Fade and 12px rise |
| Lead sentence | Support | 80ms | 500ms | Fade and 8px rise |
| Steps 1 to 5 | Support | 160, 260, 345, 415, 475ms | 500ms | Fade and rise: 8px for step 1, 6px for the rest |
| Top bar, data strip, card, section heading | Static | | | None |

**Reduced motion is gentler, not none (tested).** Movement and delays go; fades and colour changes stay; a group appears together in a 200ms fade. Pressed buttons don't shrink.

## Words

- Concise, complete and natural, in both English and Kiswahili. Write Kiswahili as a native speaker would say it, not word for word from the English.
- Plain verbs, active voice, sentence case. A button says what happens: "Send complaint", not "Submit". An action keeps its name through the flow.
- Errors say what happened and how to fix it, without apologising.
- Use "suggestion", "flag" and "inconsistent". Never "rejected by AI", "fake", "fraud" or "verified authentic" (CLAUDE.md).
- No arrows on buttons or links, and no labels joined with middle dots.

## Not allowed

A dark theme or theme switch, a translation stacked under the original text, gradients and glows, text heavier than 600, a typeface other than Geist, identical cards stacked as decoration, fade-ins on every section, capital-letter labels above headings, buttons that lead nowhere, and copying ACC's logo or crest.
