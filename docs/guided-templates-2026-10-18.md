# Guided Templates in the Workbench

## Using the Library

1. As Admin, open Global Standards > Document Templates > Import KENTE pack.
2. Review the 20 definitions and import dispositions, then select Import as drafts.
3. Open a template title to review its complete Markdown content, or download Word/Markdown. Approve each version separately. The solution pattern is listed under Reusable Patterns.
4. As the relevant specialist, open a compatible artifact/section and select Template beside its title.
5. Review purpose, available project evidence, draft scope and required inputs. The selected section is the default; Choose sections explicitly expands scope.
6. Select version only pins the definition without editing content. Use template requests a proposal. Missing facts are clarification questions, not fabricated content.
7. Review Before / Proposed / Source evidence centrally, then Apply or Reject. Section/document approval and ADO publication remain separate actions.

The example is downloadable under Learning material and is never imported or activated as a template. Existing uploaded PDF, Word and PowerPoint references remain separate.

## Boundaries

- No import, approval, project adoption, external indexing, content replacement or publishing occurs on startup.
- A managed version snapshots its definition, Word file and Markdown file in SQLite. Content is immutable; the database also rejects direct content updates through a trigger.
- Import identity is template ID + semantic version + checksum. Repeat identical imports reuse the same rows. A same-version change fails the entire import transaction. Increment the version for a revision.
- Approve/retire are Admin-only server routes with decision history and audit events. A retired version is unavailable for new selections; existing pins remain unchanged.
- Managed files cannot be replaced/deleted through legacy Standards reference endpoints. Retire a version or import a new draft instead.
- Selections belong to exact document/section IDs, isolating local projects. Standards selections remain global, consistent with the global Standards baseline.
- Draft proposals record the selected template ID, version, checksum and captured section revision. Apply checks the revision again, refuses approved-section replacement until the section is reopened, and never auto-applies template proposals even in agent act mode.
- Template provenance remains in action payloads, audit events and section-version summaries after Apply.
- Placeholder and authoring-guidance checks run at proposal readiness, Apply, section/document approval and existing ADO publication guards.
- API Contracts includes Contract specification / Contract tests views so template text can be reviewed without replacing the operational testing workbench. QA similarly uses its existing Strategy & documents view.
- Pattern and ADR templates guide their existing aggregate Standards/HLA sections. The backlog template and eight later-stage assets remain downloadable references where no compatible document artifact exists.
- QA authoring does not insert run evidence, accepted risks or human sign-off records.
- No OpenAI upload occurs during import. The specialist receives the exact local pinned definition; managed-template drafting does not depend on vector-search indexing. Existing reference upload/indexing behaviour is unchanged.
- With model generation unavailable, template drafting proposes supplied factual input verbatim for review, or asks for facts. It does not manufacture a substantive AI draft from generic placeholders.

## Implementation

- `scripts/kente_template_content.py` remains the canonical authoring source.
- `scripts/build_kente_templates.py` exports `templates/kente-sdlc/v1/definitions.json` independently of Word formatting. `--definitions-only` refreshes definitions/package checksums without reauthoring Word files.
- `template_versions`, `template_decisions`, and `template_selections` are additive, lazy-created SQLite tables; there is no automatic template seed/import.
- `server/template-library.ts` handles pack validation, immutable snapshots, lifecycle, compatibility, pins and local agent context.
- `server/template-routes.ts` exposes the planned library/import/approval/preview/selection interfaces plus downloads and the separate fictional example.
- `src/TemplateWorkbench.tsx` supplies the global library, full preview and contextual control.

## Validation

- `npm test`: 190 passed, zero failed. Includes six template-focused tests spanning pack integrity, collision rollback, new-version drafts, immutable content, global storage, project isolation, persistence after reopening, clarification, streamed proposals, Apply, stale/approved-section guards, legacy endpoint protection and API role restrictions.
- `npm run build`: frontend/backend typechecks and production Vite build passed.
- Chromium: 44 passed, zero failed, one worker, no retries. Covers the original 36 tests plus Admin import/review/approval, BRS/FRS/API/HLA/QA template use, preview-before-Apply, refresh/project isolation and light/dark mobile/tablet dialogs.
- Isolated final database: `/private/tmp/kente-template-final-20261018.sqlite`; live OpenAI/ADO credentials disabled, ADO mock mode enabled. Working project content was not used for test writes.
- Browser report: `data/template-validation/verified-html/index.html`; JSON: `data/template-validation/verified-results.json`; screenshots/artifacts: `data/template-validation/verified-artifacts/`.
- Package validator checks all 21 existing Word/Markdown pairs, asset checksums and the 47-file distribution. Word binaries were unchanged by this integration; their prior page-by-page visual validation still applies.
- Responsive validation found and fixed initial dialog focus when fields start disabled. Focus now enters the dialog and Escape dismisses it. The initial Admin test also required correction to use the full template title rather than its acronym.
- Exclusions: no live model generation, real ADO publishing or internal PlantUML rendering. No automatic template activation in the working database.
