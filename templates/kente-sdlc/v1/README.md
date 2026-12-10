# KENTE SDLC Lifecycle Template Pack

Version 1.0.0 | Proposed for Admin review | 2026-10-18

Twenty blank templates cover eight lifecycle stages. One separate fictional example demonstrates lineage, not actual execution or approval. This pack is not an official MTN standard.

## Start here

1. Select the template for your task from the index below.
2. Make a project working copy; keep global Standards and patterns under Admin control.
3. Read and remove the Authoring guide before publication. Fill placeholders, document non-applicability and retain control/history fields.
4. Verify source revisions, required evidence and human approvals. Do not treat templates or example content as completed work.
5. Publish only through an authorized project workflow. This pack performs no uploads or ADO writes.

## Template index

| ID | Stage | Template | Word | Markdown |
| --- | --- | --- | --- | --- |
| KENTE-TPL-01 | Standards | Standards Baseline and Governance | [Word](word/standards/kente-tpl-01-standards-baseline.docx) | [Markdown](markdown/standards/kente-tpl-01-standards-baseline.md) |
| KENTE-TPL-02 | Standards | Reusable Solution Pattern | [Word](word/standards/kente-tpl-02-solution-pattern.docx) | [Markdown](markdown/standards/kente-tpl-02-solution-pattern.md) |
| KENTE-TPL-03 | Business | Business Requirements Specification | [Word](word/business/kente-tpl-03-brs.docx) | [Markdown](markdown/business/kente-tpl-03-brs.md) |
| KENTE-TPL-04 | Business | Functional Requirements Specification | [Word](word/business/kente-tpl-04-frs.docx) | [Markdown](markdown/business/kente-tpl-04-frs.md) |
| KENTE-TPL-05 | Business | API Contract and Test Fixture Specification | [Word](word/business/kente-tpl-05-api-contract.docx) | [Markdown](markdown/business/kente-tpl-05-api-contract.md) |
| KENTE-TPL-06 | Business | Epic Feature Story and Task Specification | [Word](word/business/kente-tpl-06-backlog.docx) | [Markdown](markdown/business/kente-tpl-06-backlog.md) |
| KENTE-TPL-07 | High Level Architecture | High Level Architecture Pack | [Word](word/hla/kente-tpl-07-hla.docx) | [Markdown](markdown/hla/kente-tpl-07-hla.md) |
| KENTE-TPL-08 | High Level Architecture | Architecture Decision Record | [Word](word/hla/kente-tpl-08-adr.docx) | [Markdown](markdown/hla/kente-tpl-08-adr.md) |
| KENTE-TPL-09 | Solution Design | Low Level Design | [Word](word/solution-design/kente-tpl-09-lld.docx) | [Markdown](markdown/solution-design/kente-tpl-09-lld.md) |
| KENTE-TPL-10 | Solution Design | OpenSpec Baseline and Change Proposal | [Word](word/solution-design/kente-tpl-10-openspec-change.docx) | [Markdown](markdown/solution-design/kente-tpl-10-openspec-change.md) |
| KENTE-TPL-11 | Quality Engineering | Test Strategy and Scope | [Word](word/quality/kente-tpl-11-test-strategy.docx) | [Markdown](markdown/quality/kente-tpl-11-test-strategy.md) |
| KENTE-TPL-12 | Quality Engineering | BDD Test Cases and Data | [Word](word/quality/kente-tpl-12-bdd-cases.docx) | [Markdown](markdown/quality/kente-tpl-12-bdd-cases.md) |
| KENTE-TPL-13 | Quality Engineering | Execution Evidence and Defect Retest Record | [Word](word/quality/kente-tpl-13-run-evidence.docx) | [Markdown](markdown/quality/kente-tpl-13-run-evidence.md) |
| KENTE-TPL-14 | Quality Engineering | Independent QA Review and Signoff | [Word](word/quality/kente-tpl-14-qa-signoff.docx) | [Markdown](markdown/quality/kente-tpl-14-qa-signoff.md) |
| KENTE-TPL-15 | Execution | Implementation and TDD Plan | [Word](word/execution/kente-tpl-15-implementation-tdd.docx) | [Markdown](markdown/execution/kente-tpl-15-implementation-tdd.md) |
| KENTE-TPL-16 | Execution | Implementation Conformance and Handoff | [Word](word/execution/kente-tpl-16-conformance-handoff.docx) | [Markdown](markdown/execution/kente-tpl-16-conformance-handoff.md) |
| KENTE-TPL-17 | Delivery | Release Readiness and Residual Risk Decision | [Word](word/delivery/kente-tpl-17-release-readiness.docx) | [Markdown](markdown/delivery/kente-tpl-17-release-readiness.md) |
| KENTE-TPL-18 | Delivery | Deployment and Operational Handover | [Word](word/delivery/kente-tpl-18-deployment-handover.docx) | [Markdown](markdown/delivery/kente-tpl-18-deployment-handover.md) |
| KENTE-TPL-19 | Feedback | Defect and Incident Analysis | [Word](word/feedback/kente-tpl-19-incident-analysis.docx) | [Markdown](markdown/feedback/kente-tpl-19-incident-analysis.md) |
| KENTE-TPL-20 | Feedback | Improvement and Change Request | [Word](word/feedback/kente-tpl-20-improvement-change.docx) | [Markdown](markdown/feedback/kente-tpl-20-improvement-change.md) |

## Fictional worked example

[Word](word/examples/kente-ex-01-fictional-bundle-purchase.docx) | [Markdown](markdown/examples/kente-ex-01-fictional-bundle-purchase.md)

The example follows bundle pricing from BR/FR/AC through architecture, ADR, Epic/Feature/Story/Task, BDD and evidence requirements. Every execution and approval is pending; no result or signature is fabricated.

## Upload to the current workbench

1. Open Standards Setup and select an authorized Admin role.
2. Open Document Templates and use its document upload control to select the required `.docx` file.
3. Upload Reusable Solution Pattern under Reusable Patterns instead of Template Documents.
4. Use a title containing template ID and version; copy its purpose into the description.
5. Review the uploaded file and share the approved baseline according to your governance process.

The reference library stores global PDF, Word and PowerPoint files. Managed templates are separate: in Standards > Document Templates, Admins can preview Import KENTE pack, import drafts, review full content and approve individual immutable versions. The fictional example remains learning material. No import, activation, external indexing or ADO publication happens automatically.

Specialists use the Template control beside an artifact title to select an approved compatible version, review required inputs and evidence, and request a draft. Selection does not edit text. Drafts use Before / Proposed / Source evidence and require Apply; approval and ADO publishing remain separate. Future-stage templates remain reference-only where no workspace exists.

## Workbench alignment

Current workspace stage keys are `standards`, `business`, `hla` and `quality`. Canonical document IDs are `standards-os`, `brs`, `frs`, `api-contracts`, `hla-pack` and `qa-assurance`; project instances may prefix IDs with the project identifier.

The catalogue records exact current section IDs/titles. Additional sections are explicitly recommended extensions. Solution Design, Execution, Delivery and Feedback are lifecycle assets, not new workspaces. Wiki paths without an existing mapper are recommendations, not supported automatic publish destinations.

## Review and approval boundaries

Applying text, approving a section, accepting a contract risk, signing off QA, approving a complete document and authorizing release are separate actions. Never pre-fill a human decision or claim a generated test was executed.

## Provenance and references

Content aligns with the current workbench structures and the supplied KENTE SDLC Domain Workflows and Mandatory Skill Catalogue dated 21 July 2026. Existing testing and QA skill IDs are linked in each applicable template; source catalogue text is not redistributed wholesale.

Frameworks are reference anchors, not a claim of certification. Use your licensed catalogue editions and approved internal templates as authoritative. Public links can require membership or reject automated access; the TOGAF landing page returned HTTP 403 to automated retrieval during preparation.

- [TM Forum Open Digital Architecture](https://www.tmforum.org/oda/about-oda/)
- [TM Forum Open APIs](https://engage.tmforum.org/oda/open-apis)
- [The Open Group TOGAF Standard](https://www.opengroup.org/togaf)
- [IIBA business analysis resources](https://www.iiba.org/career-resources/a-business-analysis-professionals-foundation-for-success/)
- [Cucumber Gherkin reference](https://cucumber.io/docs/gherkin/reference/)
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)
- [OpenSpec project and documentation](https://github.com/Fission-AI/OpenSpec)
- [Playwright Test documentation](https://playwright.dev/docs/intro)

## Package and validation

`catalogue.json` is the machine-readable index; `definitions.json` separates authoring guidance, content fields, section mappings and completion checks for local managed-template integration. `manifest.txt` lists shipped files and `checksums.sha256` verifies integrity. The ZIP contains the same files as this folder, excluding the ZIP itself.

Regenerate using `scripts/build_kente_templates.py` with the bundled Python document runtime. Validate using `scripts/validate_kente_templates.py` and `node --import tsx --test tests/template-pack.test.mjs`. Render all Word files with the bundled document renderer and inspect every page before distributing a changed version.
