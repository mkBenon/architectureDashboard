# Reusable Solution Pattern

Template KENTE-TPL-02 | Version 1.0.0 | Standards
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Capture a reusable solution decision with applicability, constraints and verifiable implementation guidance.
- Accountable author role: Pattern owner.
- Reviewer role: Architecture and security reviewers. Approver role: Architecture Governance.
- A pattern is reusable guidance, not approval of every implementation. Projects must record fit, deviations and linked ADRs.
- Keep example endpoints, credentials and deployment identifiers synthetic. Never embed production secrets.

Required inputs:

- Problem and known uses
- Relevant architecture principles and NFRs
- Design and verification evidence

Suggested ADO Wiki path: `/Standards/Patterns/{{pattern_id}}`. Confirm the path in the active ADO project before publishing.

## Document control

Baseline name: {{scope_name}}
Artifact ID and revision: {{artifact_id_revision}}
Author and review date: {{author_review_date}}
Global baseline and source revisions: {{baseline_sources}}
Status and classification: {{status_classification}}
Local project ID and ADO project ID: {{local_ado_project_ids}}
ADO project URL and Wiki page URL: {{ado_project_wiki_urls}}
Canonical repository or evidence URL: {{canonical_evidence_url}}

## Document body

### Pattern identity and context

Pattern ID and version: {{pattern_version}}

Problem and forces: {{problem_forces}}

Applicable contexts and exclusions: {{applicability_exclusions}}


### Solution structure

Components and responsibilities: {{components}}

Interaction and data flow: {{flow}}

Diagram source and approved render link: {{diagram_source_render}}


### Constraints and tradeoffs

| Concern | Decision and consequence | Required control |
| --- | --- | --- |
| {{concern}} | {{decision_consequence}} | {{control}} |


### Security and operations

Identity and data protection: {{security_controls}}

Failure recovery and observability: {{recovery_observability}}


### Adoption and verification

Project fit and variation checks: {{fit_variation_checks}}

Tests and semantic success criteria: {{verification_criteria}}

Reference implementations and known limitations: {{references_limitations}}


### Ownership and retirement

Review date and change owner: {{review_owner}}

Compatibility and retirement plan: {{retirement_plan}}


## Completion review

- [ ] Applicability and non-applicability are explicit.
- [ ] Security, resilience and operational constraints are testable.
- [ ] Projects can trace adoption to an ADR and the exact pattern version.
- [ ] Replace every placeholder; mark non-applicable items with a reason and reviewer.
- [ ] Remove the Authoring guide before publication; retain document control, content and decision history.
- [ ] Verify current source revisions, traceability links and access to evidence.
- [ ] Leave unmade decisions unsigned. Publish only the reviewed revision after authorized approval.

## Approval history

| Role and accountable person | Revision decision and timestamp | Comment and evidence URL |
| --- | --- | --- |
| {{approver_role_name}} | {{decision_revision_at}} | {{decision_evidence}} |

## References

Reference links may require licensed access. No standards content is reproduced.

- [The Open Group TOGAF Standard](https://www.opengroup.org/togaf)
- [TM Forum Open Digital Architecture](https://www.tmforum.org/oda/about-oda/)

Related workbench skills:

- `standards/standards-governance-review`
