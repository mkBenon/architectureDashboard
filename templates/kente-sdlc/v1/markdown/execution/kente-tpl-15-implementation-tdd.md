# Implementation and TDD Plan

Template KENTE-TPL-15 | Version 1.0.0 | Execution
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Plan implementation and verification tasks from an approved design and testable Story without bypassing review gates.
- Accountable author role: Implementing engineer.
- Reviewer role: Technical peer and test reviewer. Approver role: Technical Lead.
- This is a lifecycle asset, not an implemented execution workspace.
- TDD records the failing test, minimum change and refactor evidence. Planned commands are not executed results.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Ready Story with FR AC and NFR links
- Approved LLD ADR and contract revisions
- Test strategy and authorized tools

Suggested ADO Wiki path: `/Execution/Implementation Plan`. Confirm the path in the active ADO project before publishing.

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

### Task scope and design basis

Story Task source and repository revision: {{implementation_basis}}

Included change exclusions and prerequisites: {{implementation_scope}}


### TDD increments

| Behavior and test | Red green and refactor evidence | Owner and completion rule |
| --- | --- | --- |
| {{tdd_behavior_test}} | {{tdd_evidence}} | {{tdd_owner_done}} |


### Implementation procedure

Modules contracts data and migration changes: {{implementation_steps}}

Dependencies rollback and safe retry: {{implementation_recovery}}


### Verification plan

Unit component contract integration and journey checks: {{implementation_tests}}

Applicable NFR and semantic success checks: {{implementation_nfr_checks}}


### Agent execution controls

Skill agent tool model and policy versions: {{execution_versions}}

Allowed tools authentication approval and stop conditions: {{execution_controls}}


### Review and evidence handoff

Code review pull request and run artifacts: {{implementation_review_evidence}}


## Completion review

- [ ] Each increment has an AC and verifiable output.
- [ ] Tests and business outcomes are verified, not just code compilation.
- [ ] State-changing operations follow the approved authorization policy.
- [ ] Review and evidence are complete before merge or downstream handoff.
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

- [OpenSpec project and documentation](https://github.com/Fission-AI/OpenSpec)
- [Cucumber Gherkin reference](https://cucumber.io/docs/gherkin/reference/)

Related workbench skills:

- `backlog/derive-implementation-tasks`
- `testing/author-unit-tests`
