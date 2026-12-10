# KENTE Lifecycle Template Pack Validation

Date: 2026-10-18
Pack: `templates/kente-sdlc/v1`
Status: Proposed templates for Admin review, not official MTN standards.

## Delivered Assets

- Twenty reusable templates across Standards, Business, High Level Architecture, Solution Design, Quality Engineering, Execution, Delivery and Feedback.
- One separate fictional bundle-purchase worked example.
- Twenty-one editable Word files and twenty-one Markdown equivalents.
- An index/upload guide, machine-readable catalogue, SHA-256 checksums and file manifest.
- A ZIP containing all 46 distribution files, with no render intermediates or source secrets.
- Regeneration, render and validation scripts plus four package-specific regression tests.

## Content Checks

All current seeded Standards, BRS, FRS, API Contracts, HLA and QA section IDs and exact titles are covered by catalogue mappings. Recommended additions are labelled separately. Existing local skill references resolve to actual skill files.

Global Standards and patterns remain globally reusable. Project document instances are separate from the authoritative template files. Future-stage templates are explicitly labelled as lifecycle assets rather than implemented workspaces.

Every blank template identifies author, reviewer and approver roles, purpose, required inputs, document control, traceability fields, completion checks, approval history and references. Human decision, identity and timestamp fields remain placeholders.

The worked example links BR, FR, AC, HLA, ADR, LLD, specification change, Epic, Feature, Story, Task, API, fixture and BDD case identifiers. Its execution, QA acceptance and release decision remain pending. Illustrative process/data mappings require human catalogue review; no results, signatures, risk acceptance or production activity are fabricated.

The API fixture example parses as JSON and includes status/content assertions. The template covers 200, 201, 400 and 401 while requiring explicit applicability decisions. Variance evidence upload is distinguished from authorized business risk acceptance.

## Automated Validation

| Check | Result |
| --- | --- |
| `npm test` | 184 passed, 0 failed, 0 skipped, including 4 new template-pack tests |
| `npm run build` | Frontend/backend TypeScript and Vite build passed |
| `scripts/validate_kente_templates.py --renders /private/tmp/kente-template-qa/verified` | Passed all 21 assets and 49 rendered pages |
| Word and Markdown headings | Matching for every asset |
| Word and Markdown placeholder sets | Matching for every asset |
| Rendered placeholders | All present in the rendered PDF text |
| Current section mappings | All exact IDs/titles checked against `server/seed.ts` |
| Skill links | All resolve to existing workbench skills |
| DOCX integrity and upload restrictions | ZIP/OOXML valid; `.docx` extension; below existing 50 MB limit |
| Package integrity | All 46 manifest entries and checksums verified; archive bytes match distributed files |
| Index links | Every local Word/Markdown download target exists |
| `git diff --check` | Passed |

## Visual Review

Rendered each of the 21 Word files with the bundled document renderer and LibreOffice. Opened and visually inspected all 49 final pages at 100 DPI. Checked readable type, black headings, yellow table headers, visible light-gray borders, wrapped cell content, repeated table headers, section pagination and page numbers.

Corrected the inherited blue title border, oversized empty table spacers, split recommended-section guidance and excessive subtitle character spacing. No clipping, overlapping content or missing placeholder text was observed in the final inspected pages. Rendered PNG/PDF intermediates remain outside the shipped pack under `/private/tmp/kente-template-qa/verified`.

## Boundaries and Remaining Review

- No backend/frontend behavior or database schema was changed for this task.
- No template was automatically uploaded, adopted, approved or published to Azure DevOps.
- DOCX compatibility was checked against the existing upload contract; a live library upload was intentionally not performed.
- Uploading a Word file stores a global reference. It does not automatically instantiate document sections, activate a governance rule or change agent behavior.
- New/future Wiki paths are recommendations unless the current application already maps them.
- Framework links reference official sources; licensed text is not copied. The Open Group landing page returned HTTP 403 to automated retrieval; user access can differ.
- OpenSpec content is a companion proposal template, not a generated native OpenSpec package or certification.
- Template headings and suggested roles do not override the platform's actual authorization and approval rules.
- Admin/domain-owner review is required before making these templates an organizational baseline.

## Source and Reproduction

Content source: `scripts/kente_template_content.py`. Generator: `scripts/build_kente_templates.py`. Render helper: `scripts/render_kente_templates.py`. Artifact validator: `scripts/validate_kente_templates.py`. Workbench mapping regression: `tests/template-pack.test.mjs`.

Use the bundled document Python runtime for generation, rendering and validation. `render_kente_templates.py` accepts an explicit bundled renderer path and output directory, with `--only KENTE-TPL-05` available for targeted re-rendering. After any content/layout change, regenerate the pack, rerun the checks and inspect every affected rendered page before distribution.
