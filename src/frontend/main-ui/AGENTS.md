# Frontend (main-ui)

Guidance for AI coding agents working on the React frontend. The [repository's AGENTS.md](../../../AGENTS.md) still applies: branches, worktrees, commits and the CI checks are covered there.

The app is built with Vite (React 19, TypeScript, React Router 7, Sass); `vite.config.ts` holds the dev server, build and test settings. Run it with `npm run dev` from the repository root (the whole stack, http://localhost) or `npm start -w main-ui` (the UI alone on http://localhost:3000, with no backend behind it).

## Layout of the code

- `src/components/App.tsx` only mounts the router. `src/components/layout/Layout.tsx` is the page shell every route renders in: skip link, header, `<main>`, footer and notifications.
- `src/router/router.tsx` lists the routes. A route that needs the whole viewport (the chat page) sets `handle: { fullBleed: true }`: the layout then drops the centred container and the footer, and the page fills the space under the header and scrolls inside itself.
- `src/pages/<name>Page/` holds one folder per route; `src/components/<name>/` holds shared components. Each folder has the component, its `.scss` and an `index.tsx` that re-exports it.
- `src/styles/` holds the design system: `_tokens.scss` (colours, spacing, radii, shadows, type), `_breakpoints.scss` (media query mixins), `_mixins.scss` (shared snippets such as `visually-hidden` and `focus-ring`) and `_base.scss` (element defaults). `src/index.scss` loads them once.
- `src/helpers/theme.ts` reads, stores and applies the light/dark theme; `index.html` applies it before React starts so the page never flashes the wrong theme. Keep the two in step (storage key and `theme-color` values).
- `src/hooks/` holds shared hooks: `useDocumentTitle` and `useMediaQuery`.

## Styling

- **Use the tokens, never raw values.** Colours are CSS custom properties (`var(--color-text-muted)`, `var(--color-accent)`), as are spacing (`var(--space-4)`), radii, shadows and font sizes. A hex code or `rgba()` in a component stylesheet will be wrong in one of the two themes. If no token fits, add one to `_tokens.scss` with a value for **both** themes.
- **Both themes must work.** Every token has a light value in `:root` and a dark value in the `dark-theme` mixin, which applies when `data-theme="dark"` is on `<html>`, or when the OS prefers dark and the user hasn't chosen. Check any change in both themes.
- Load shared Sass with `@use`, not `@import` (deprecated): `@use "../../styles/breakpoints" as bp;` then `@include bp.up(md) { ... }`.
- Name classes after the component in BEM style: `.composer`, `.composer__input`, `.composer--busy`. Scope every rule under the component's root class so nothing leaks between pages. (A few older stylesheets, such as the model info popover's, use plain camelCase names; follow BEM in anything new.)
- Reach for the mixins before writing a block by hand: `mixins.card` for a bordered panel, `mixins.callout(warning)` for a tinted notice (`success`, `warning` or `danger`), `mixins.truncate` for one line with an ellipsis.
- Prefer flex/grid with `gap` over margins between siblings, and `min-width: 0` on flex children that hold long text.

## Responsive design

Design mobile first: write the base styles for a phone, then add `bp.up(...)` blocks for larger screens.

| Name | Min width | Typical device                 |
| ---- | --------- | ------------------------------ |
| `sm` | 640px     | large phone, landscape         |
| `md` | 768px     | tablet, portrait               |
| `lg` | 1024px    | tablet landscape, small laptop |
| `xl` | 1280px    | desktop                        |

- Check every change at 375px, 768px and 1280px wide. Nothing may scroll sideways at 320px.
- Use `dvh` rather than `vh` for full-height layouts, so mobile browser toolbars don't hide content.
- Touch targets are at least 44×44px on touch screens. The `--control-height` token already grows to 44px under `(pointer: coarse)`; use it for buttons and inputs.
- Don't rely on hover: anything revealed on hover (such as the delete button on a chat) must also show on focus, and always on touch screens (`@media (hover: none)`).
- Text inputs use a font size of at least 16px, or iOS zooms the page when they're focused.

## Accessibility

Aim for WCAG 2.2 AA. In practice:

- **Semantic HTML first.** Buttons are `<button type="button">` (or `type="submit"` in a form), links that change the route are React Router `<Link>`/`<NavLink>`, not `<a href>` (a plain link reloads the whole app). One `<h1>` per page (visually hidden if the design has no visible title), headings in order, and one `<main>` (the layout's).
- **Every control has an accessible name.** Inputs have a `<label>` (use `TextInput`/`TextArea`, which wire it up); icon-only buttons have an `aria-label` and their `<Icon>` stays `aria-hidden`.
- **Keyboard.** Everything works with the keyboard alone, in a sensible order, with a visible focus ring: don't remove `:focus-visible` outlines. Popovers and drawers close on Esc and give focus back to the control that opened them. Scrollable regions that hold content (the conversation) have `tabIndex={0}` and a label.
- **Hide closed panels properly.** Something off screen or collapsed must be `inert` (or unmounted), so keyboard and screen reader users can't land in it. An element can't take focus in the same tick it stops being inert or hidden, so move focus in a `setTimeout` after opening or closing (see `Sidebar` and `ChatPage`).
- **State in ARIA.** Toggles use `aria-pressed` or `aria-expanded` (with `aria-controls`), the current item in a list or nav uses `aria-current`, invalid fields use `aria-invalid` with the error linked by `aria-describedby`.
- **Announce changes that happen out of sight** through a live region that is already on the page (the notification centre, the chat's status line). Don't put fast-changing text, such as a streaming answer or animated dots, inside a live region.
- **Colour.** Text contrast at least 4.5:1 (3:1 for large text and for borders that identify a control), in both themes. Don't convey anything by colour alone.
- **Motion.** Animations are short and decorative, and `_base.scss` turns them off under `prefers-reduced-motion`.
- Give each page a title with `useDocumentTitle("...")`.

## Components to reuse

- `Button`: `variant` is `primary`, `secondary`, `ghost` or `danger`; `icon` adds an icon; `loading` shows a spinner and sets `aria-busy`; `iconOnly` makes a square button (give it an `aria-label`). It takes a `ref`.
- `Form`: wraps `<form>`, submits on Enter, renders the submit button.
- `TextInput`, `TextArea`: label, hint, error and `required` marker, with the ARIA attributes wired up. Pass `autoComplete` on sign-in and sign-up fields.
- `Icon`: inline SVG icons from one set, sized with the text and hidden from screen readers. Add new ones to `icons.ts`.
- `LoadingText`: a status message with animated dots that screen readers read once.
- `Sidebar`: a column on large screens and a slide-over drawer below `lg` (pass `modal` for the drawer), inert while closed.
- `AuthLayout`: the centred card used by the log in, sign up and account pages.
- Notifications: call `addNotification` from `useNotifications()`. Success and warning notifications go after 5 seconds; errors stay until dismissed, so there's time to read them.
- `ThemeToggle`: the light/dark switch in the header.

## Tests

Tests use Vitest with jsdom and React Testing Library (`npm test -w main-ui`, or `npm run test:watch -w main-ui`). Import `describe`, `it`, `expect` and `vi` from `vitest`: there are no globals. Query by role and accessible name (`getByRole("button", { name: "Send" })`) so the tests also check the accessible names. jsdom has no `matchMedia`, Cookie Store API or Popover API: code that uses them must cope with them missing, and `App.test.tsx` shows how to stub the cookie store. jsdom does hide a closed popover, so `ModelInfo.test.tsx` shows one by removing its `popover` attribute.
