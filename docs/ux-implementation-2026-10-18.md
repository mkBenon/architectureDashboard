# Workbench Journey Implementation

Date: 2026-10-18

This records the delivered increment against `ux-review-2026-10-18.md`. It is not a declaration that every item in that roadmap is complete.

## Delivered

### Shared Work Surface

- Document content stays visible beside the assistant instead of disappearing when conversation opens.
- Compact document metadata, readiness summaries and captured-input disclosures reduce competing panels. A laptop-width assistant layout uses a section selector rather than a cramped outline.
- Role changes preserve the user's work location. My Work is an explicit transition; the main queue is not permanently limited to three items.
- Browser Back/Forward and deep links restore document/section, workspace, selected QA case/tab, architecture view and structured requirement selection.
- Project switching is searchable. ADO import and project maintenance are secondary disclosures, not always-visible destructive controls.

### Save, Review and Approval Integrity

- Sections have revision-aware saves, visible saving/saved/failed state, retained local drafts and retry.
- Concurrent edits expose the latest saved revision for comparison; the user explicitly selects the saved version or continues with their own draft. A retry cannot silently overwrite a newer revision.
- Edits and visual changes reopen reviewed/approved content as draft, clear current approval metadata, and distinguish unposted local changes from the prior publication.
- Approvals target the reviewed revision. Business and functional approval authority is document-specific. Request-changes records a reason.
- Typed requirement approval cannot be bypassed by approving its containing requirements/criteria section.
- Stage readiness includes operational QA and actual document gates; a full set of approval badges cannot override failed execution.

### Global Standards

- Specialists can read templates/patterns; mutation remains Admin-owned, including generic uploads into global scope.
- Quality Rules exposes a versioned typed policy: QA design coverage before FRS approval, reviewed eTOM mapping, and required architecture views.
- Draft policies have no effect until explicitly approved. Stale policy revisions cannot replace a newer approved baseline.
- These rules are global and apply to every project. Existing prose rules remain available; no typed baseline is silently approved during migration.

### Business and Functional Analysis

- BR/FR/NFR records have project-local keys, internal IDs, accountable owner, outcome, priority, source BR and reviewed eTOM/SID mappings.
- Acceptance criteria are independent Given/When/Then records linked to their requirement. Each criterion generates an independently linked QA case.
- Record edits project into the document without discarding unrelated paragraphs. Legacy IDs are retained and reserved so creating a new typed record cannot silently replace narrative content.
- Changed business intent reopens dependent functional requirements. Changed criteria or divergent manual document edits flag downstream tests for reconciliation.
- A searchable traceability matrix replaces the decorative graph. Sources, destinations and missing links navigate to the relevant requirement, criterion or QA case.
- ADO mapping includes typed requirements, source BRs, criteria and BDD tags, with scoped document wiki links. Empty contract collections no longer manufacture a Customer Order story.

### Architecture and Visuals

- Eight persisted project-specific architecture views support baseline, transition and target, including Technology, Deployment and Operations.
- Changes preserve other views sharing the same HLA section. Requirement source signatures expose stale or unresolved links and block affected approval.
- Direct image, Mermaid and PlantUML authoring complements governed assistant proposals. Visuals can be edited, positioned and removed.
- Image preview validates project ownership and serves the uploaded file correctly. Changing PlantUML source invalidates its previous rendered output and attachment metadata.
- QA strategy/document sections are reachable separately from the operational test workbench.
- Markdown download, Word-compatible HTML `.doc`, and printable HTML/PDF paths are functional. Unimplemented OpenSpec export is disabled with an explicit reason rather than appearing to work.

### Contracts and QA

- New projects are blank structures, not fabricated delivery content. QA generation and contracts are project-isolated.
- Entering the contract workspace does not execute requests. Saves, parity comparison and runs are explicit; run records persist. Production execution requires explicit confirmation.
- Risk evidence upload remains pending until a Business Lead/Admin accepts the contract-version-bound risk with rationale and evidence.
- QA generation previews before Apply and preserves authored test design on regeneration.
- QA design is editable; manual runs collect environment and observations. Evidence remains attached to its run.
- Defects support assignment, triage, resolution and closure against a passing current retest, or authorized risk acceptance.
- QA sign-off requires current passing executions, applicable evidence, approved structured sources and an explicit lead decision. A generic UAT note or a filename is not sign-off.

## Validation

All runtime/browser checks use a separate SQLite database under `/private/tmp`, backend port 5194 and UI port 5195. Test projects and synthetic images do not modify the user's workbench database. OpenAI credentials and ADO PATs are not used by this test instance.

- Unit/helper/repository checks cover project isolation, revision lifecycle, contract runs/risk, QA sign-off/retest, structured requirements/criteria, global policies, traceability and architecture source changes.
- Browser journeys cover save failure/retry, concurrent-save recovery, BR-to-FR-to-criteria-to-QA, preview/Apply, manual failure/defect/retest/closure, global policy roles, project creation/switching and actual image decoding after refresh.
- Visual regressions cover every stage in light/dark, 390/800/1024/1600px layouts, plus artifact-and-chat layouts at 390/800/1280px.
- Frontend/backend TypeScript and production Vite build are required, plus `git diff --check`.

Final verification results:

- `node --import tsx --test --test-reporter=spec tests/*.mjs tests/*.test.ts`: **180 passed**.
- `PLAYWRIGHT_BASE_URL=http://127.0.0.1:5195 node node_modules/@playwright/test/cli.js test --reporter=list --workers=1`: **36 passed**.
- The Back/Forward section journey also passed ten consecutive independent runs after fixing the initial-loading/history race.
- `npm run build`: **passed** frontend/server TypeScript checks and production build.
- `git diff --check`: **passed**.

Slow-loading and failed-backend tests confirm that editable sample content is not exposed before hydration, the original deep link survives, and Retry connection recovers the workbench. Project switching also participates in browser history.

The detached preview is available at `http://127.0.0.1:5195/` with the sample project **Sample: Checkout Quality Journey**. It uses `/private/tmp/kente-journeys-20261018.sqlite`, not the user's workbench database. OpenAI and ADO secrets are disabled in that preview. Its backend is on port 5194; server logs are `/private/tmp/kente-preview-api-20261018.log` and `/private/tmp/kente-preview-web-20261018.log`.

## Remaining Roadmap

1. Complete the backend-owned Playwright automation workspace with explicit safe targets, approved executable steps, bounded execution, durable artifacts and cancellation. Existing scaffolding is not yet a working in-product runner.
2. Add ADO scope/revision preview, conflict-aware idempotent Board/Test Plan updates, and target-scoped global Standards publication/attachment metadata. Do not treat current full-project publishing as idempotent.
3. Add reviewed legacy-document import into structured requirement records, AI proposal actions for those records, formal QA design review and typed ADR records. Existing narrative/ADR editing is retained.
4. Finish provenance distinctions between model generation, rule-based templates, relevant references and actually consulted source evidence. The offline semantic fallback still needs work beyond the instruction-leak/placeholder guards in this increment.
5. Produce portable DOCX/PDF packages with embedded visuals and a real OpenSpec export package; current Word/print outputs are explicitly simpler formats.
6. Validate real OpenAI, approved internal PlantUML and ADO operations in a designated test project. No live external publish or model-quality evaluation is claimed here.

Before production rollout, back up the application database, verify the migration on a copy, and run the same role-based journeys against representative project data. This increment is single-user/local-role-switcher functionality, not a replacement for production authorization or a full accessibility audit.
