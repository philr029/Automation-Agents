# Building pages in the web app

**Shape.** A page is `app/(app)/<area>/page.tsx`: a small server file that renders a client component from `components/<area>/`. Areas do not import from each other. Shared code lives in `components/*.tsx` and `lib/`.

**Data.** `useGet("/path")` reads, `useSend("POST", "/path", { refresh: ["/path"] })` writes, `<Load q={q}>{(d) => …}</Load>` covers loading and failure. Paths are the API's `/v1` paths without the prefix. List resources return `{ items, total }` and accept `q`, `limit`, `offset` and `field=value,value`. Create and edit typed records with `RecordDialog`; delete with `DeleteDialog`. Upload with `upload()`, download with `download(fileId)`. Hide writes with `useCan()` (`records.write`), `useCan("evidence.manage")` and so on.

**Design.** The Figma library is the source of truth.
- Regions are separated by hairlines (`Region`, `Table`, `Strip`, `Facts`). Do not wrap things in cards. No gradients, glow, decorative icons, emoji or hacker imagery.
- State is `<Status value="…">`: a small bar plus a word. Colour never carries meaning alone. Cyan is for the primary action, selection and links only.
- One primary button per view. Buttons say what happens ("Escalate to incident"), and the confirmation uses the same words.
- Charts come from `components/charts.tsx`. One axis, `--bf-chart-*` colours in order, labels in text colours.
- Machine data (hashes, addresses, ids, log lines) uses the `data` class and `[overflow-wrap:anywhere]`.
- British English, sentence case, plain words. Empty states say what to do next. Never imply something worked, is live or is confirmed when it is not. An alert is suspicious activity, not a compromise.

**Links into pages.** `?tab=` selects a tab and `?new=1` opens that page's create dialog. Use `useParam` from `lib/params.ts` so the URL and the view agree.

**Untrusted content.** Everything from logs, files, evidence, advisories and notes is hostile. Render it as text, or with `<Markdown>`. Never auto-open, prefetch or embed a URL found in content. External links are `https:` only, `rel="noopener noreferrer"`. Never use `dangerouslySetInnerHTML`.

**Fits.** 375 px to 1920 px with no sideways page scroll, touch targets 44 px on touch screens, full keyboard use, visible focus, both themes, no console errors.

**Try it.** `scripts/dev.sh` runs everything. `tests/session.cjs` signs a script in: `const s = await require("…/tests/session.cjs").open({ user: "owner" })`.
