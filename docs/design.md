# Design system

Docket should look like a careful public service from the Advocates Complaints Commission, not a startup landing page. It uses ACC's own colours, the flat look and motion of the Rahah repo, Emil Kowalski's published guidance on interface motion, and Geist for all text. `web/lib/design-rules.test.ts` enforces the rules marked **(tested)**.

## Sources

| Source | What we take |
| --- | --- |
| [acc.go.ke](https://www.acc.go.ke) stylesheets (read 29 Nov 2026) | The palette and what each colour is for |
| Rahah repo: README "Look and feel" and `static/style.css` | Flat fills, light theme first, 12px cards, pill buttons, layered shadows, easing curves, the 60ms list stagger, reduced motion |
| Emil Kowalski ([emilkowal.ski](https://emilkowal.ski)) | Interface motion: ease-out, short durations, scale from 0.97 not 0, animate only transform and opacity, no motion on constant actions |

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

The dark theme (`.dark` in `globals.css`) uses slate surfaces with cyan actions. Nothing switches to it yet.

## Type

- Geist Sans for all text and Geist Mono for code only **(tested)**. No Inter, no serif.
- Weights 300 to 600, never heavier **(tested)**. Page titles are large and light (300); headings 500; body 400.
- The base size is 15px (Rahah: slightly smaller on computers). Lines stay under about 70 characters.
- Money and file numbers use `tabular-nums` so digits line up, in Geist Sans, not a monospace font.
- Sentence case everywhere. Small grey capital labels name the main areas of a working screen, such as a panel or column, and nothing else: never above a page title, never as decoration.

## Layout

- A full-width slate top bar, then the synthetic-data strip, then content in a left-aligned column up to 64rem wide.
- Cards have 12px corners and a hairline edge, with a soft shadow on the pale page. Only cards you can click lift (2px) on hover.
- Buttons are pills. The primary button is brown with white text; the rest are outlined.
- Popups, menus and toasts float on the layered `--float-shadow` over a softly blurred page.
- Use cards for real objects (a case, a ledger line), not to chop a page into boxes.

## Motion

Motion answers what someone does. The only motion nobody triggers is a list of real items arriving on first load.

| Moment | Motion | Values |
| --- | --- | --- |
| A popup, menu or toast opens | Fades in from 4px and scale 0.97, growing from the control that opened it | 0.3s, spring `cubic-bezier(0.175, 0.885, 0.32, 1.1)` (`pop-in`) |
| It closes | Fades out, a little faster | 0.2s, ease-out |
| On phones, a popup opens | Slides up from the bottom | 0.3s, ease-out |
| A button is pressed | Shrinks to 0.97 | 0.15s, ease-out |
| Hover | Colour change only | 0.15s, ease-out |
| A list of cases, ledger lines or steps loads | Each item fades up 10px, 60ms apart, capped at the sixth | 0.6s, ease-out `cubic-bezier(0.22, 1, 0.36, 1)` (`stagger`), once |

- Animate only `transform` and `opacity`.
- Never ease-in. Never scale from 0.
- No motion on actions people repeat constantly, such as typing, switching a tab or ticking a checkbox.
- Reduced motion turns every animation and transition off **(tested)**.

## Words

- Concise, complete and natural, in both English and Kiswahili. Write Kiswahili as a native speaker would say it, not word for word from the English.
- Plain verbs, active voice, sentence case. A button says what happens: "Send complaint", not "Submit". An action keeps its name through the flow.
- Errors say what happened and how to fix it, without apologising.
- Use "suggestion", "flag" and "inconsistent". Never "rejected by AI", "fake", "fraud" or "verified authentic" (CLAUDE.md).
- No arrows on buttons or links, and no labels joined with middle dots.

## Not allowed

Gradients and glows, text heavier than 600, a typeface other than Geist, identical cards stacked as decoration, fade-ins on every section, capital-letter labels above headings, buttons that lead nowhere, and copying ACC's logo or crest.
