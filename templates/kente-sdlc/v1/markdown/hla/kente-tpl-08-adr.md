# Architecture Decision Record

Template KENTE-TPL-08 | Version 1.0.0 | High Level Architecture
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Record a single consequential architecture choice and why it satisfies the approved requirement basis.
- Accountable author role: Decision architect.
- Reviewer role: Affected domain owners. Approver role: Architecture Lead.
- Keep one decision per record. Distinguish a proposed choice from an accepted decision.
- Link superseded decisions rather than erasing history. Record who owns consequences and follow-up tests.

Required inputs:

- Decision context and requirement revisions
- Candidate options and constraints
- Relevant standards and patterns

Suggested ADO Wiki path: `/Architecture/ADRs`. Confirm the path in the active ADO project before publishing.

## Document control

Project name: {{scope_name}}
Artifact ID and revision: {{artifact_id_revision}}
Author and review date: {{author_review_date}}
Global baseline and source revisions: {{baseline_sources}}
Status and classification: {{status_classification}}
Local project ID and ADO project ID: {{local_ado_project_ids}}
ADO project URL and Wiki page URL: {{ado_project_wiki_urls}}
Canonical repository or evidence URL: {{canonical_evidence_url}}

## Document body

### Decision identity

ADR ID status and date: {{adr_id_status_date}}

Source BR FR NFR and HLA links: {{adr_sources}}


### Context and decision drivers

Problem constraints and forces: {{adr_context}}


### Options considered

| Option | Benefits and costs | Risk and constraint fit |
| --- | --- | --- |
| {{option}} | {{benefits_costs}} | {{option_risk_fit}} |


### Proposed decision

Chosen option and rationale: {{proposed_decision}}

Tradeoffs and consequences: {{decision_consequences}}


### Verification and ownership

Tests metrics and evidence needed: {{decision_verification}}

Actions owners and review trigger: {{decision_follow_up}}


### Decision lifecycle

Supersedes or is superseded by: {{adr_supersession}}

Authorized acceptance record: {{adr_acceptance}}


## Completion review

- [ ] Alternatives and rejection reasons are recorded.
- [ ] Consequences have owners and testable verification.
- [ ] Acceptance references the reviewed revision and accountable approver.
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

Related workbench skills:

- `hla/architecture-impact-review`
