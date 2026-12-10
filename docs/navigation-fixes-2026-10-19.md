# Navigation, scrolling and template discovery

Date: 19 October 2026
Status: Implemented and verified locally. Changes are uncommitted.

## Acceptance criteria

- Scroll up and down through long content in Standards, BRS, FRS, API specification, HLA and QA documents, with Conversation open or closed.
- Scrolling over the document or outline area advances the document workspace instead of trapping wheel input in separate panes.
- Keep sections reachable on phone, tablet and desktop widths. Selecting another section exposes its heading; browser Back/Forward restores the selected section.
- Explain template availability, distinguish missing imports from drafts awaiting approval and lookup failures, and provide direct navigation to the global library.
- Preserve explicit template import, approval, proposal review and Apply actions.

## Changes

`src/studio.css` gives the document workspace responsibility for scrolling and lets document content, outline and inspector grow naturally. At widths up to 1400px, a section picker replaces the long outline. Conversation retains the full document column at that breakpoint. On mobile the page owns scrolling and reserves room for the persistent composer.

`src/App.tsx` makes the workspace keyboard-focusable, resets its scroll position when the document or selected section changes, and brings offscreen mobile navigation back into view. The template library appears before section notes. The section template dialog navigates directly to Global Standards → Document Templates.

`src/TemplateWorkbench.tsx` shows approved-template availability or setup status beside the Template control. The dialog distinguishes loading, failed lookup, missing compatible imports, pending approval and retired versions. Draft definitions can be reviewed, while selection and drafting still require an approved version and an authorized author.

## Validation plan and results

| Check | Result |
| --- | --- |
| `npm test` | 190 passed; zero failures/skips |
| `npm run build` | Frontend/server TypeScript and production Vite build passed |
| `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5295 node node_modules/@playwright/test/cli.js test --reporter=list,json,html --workers=1` | 66 passed; zero failures/skips/retries |
| `git diff --check` | Passed |
| Manual in-app browser smoke | Verified BRS layout, scrolling, template explanation, direct library navigation and stage switching |

The 22 new navigation checks cover long-document wheel scrolling in both directions, reaching the last paragraph, section switching, keyboard scrolling with the inspector open, empty/draft/error template states, error recovery and library navigation without importing. BRS is checked at 390, 800, 1280 and 1600px in Document and Conversation; all other document workspaces are checked at 1280px in both modes. Existing browser tests cover light/dark layouts, role restrictions, save/retry/conflict recovery, project switching, structured requirement/QA journeys, template approval and preview/Apply/persistence/isolation. History tests use the visible compact picker.

Browser/API writes used `/private/tmp/kente-navigation-20261019.sqlite`, backend port 5294 and UI port 5295. OpenAI and ADO credentials were disabled; ADO and PlantUML mock modes were enabled. Final read-only verification of `data/workbench.sqlite` found zero managed templates: no working template baseline was imported or approved by these checks.

Saved report: `data/navigation-validation/report/index.html`.
Machine-readable results: `data/navigation-validation/results.json`.
Screenshots: `data/navigation-validation/template-setup.png` and `data/navigation-validation/section-navigation.png`.

## Using templates in the working app

Open Template beside an artifact title, then Open template library. As Admin, use Import KENTE pack, review the proposed definitions, import as drafts and approve the versions to use. Return to an artifact to preview and select a compatible approved version. Generated changes still require Apply.

This work is local and has not been deployed. Live model generation, external ADO publishing and production data migration were outside this navigation fix.
