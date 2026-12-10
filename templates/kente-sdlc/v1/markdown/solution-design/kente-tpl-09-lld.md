# Low Level Design

Template KENTE-TPL-09 | Version 1.0.0 | Solution Design
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Translate accepted architecture and behavior into implementable component, data and interface design.
- Accountable author role: Solution designer or engineer.
- Reviewer role: Architect security and QA. Approver role: Technical design authority.
- This is a lifecycle asset; the workbench has no separate Solution Design workspace today.
- Reference authoritative API schemas and OpenSpec artifacts instead of copying a divergent contract into prose.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Approved HLA and ADRs
- FRs ACs NFRs and API contracts
- Existing component design and source repository

Suggested ADO Wiki path: `/Solution Design/LLD`. Confirm the path in the active ADO project before publishing.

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

### Design context and boundaries

Component responsibility and source revisions: {{design_context}}


### Modules and interfaces

| Module and owner | Inputs outputs and contract | Failure and idempotency |
| --- | --- | --- |
| {{module_owner}} | {{module_contract}} | {{failure_idempotency}} |


### Data and state

Schema ownership transactions and lifecycle: {{data_state}}

Concurrency consistency and migration: {{consistency_migration}}


### Behavior and interaction

Sequence state transitions and BDD links: {{design_behavior}}

Diagram source render and placement: {{design_diagram}}


### Security and runtime

Trust permissions and secret references: {{design_security}}

Topology capacity SLOs and observability: {{design_runtime}}


### Implementation and verification

Story Task and test design links: {{design_tasks_tests}}

Compatibility rollback and conformance checks: {{design_rollback_checks}}


## Completion review

- [ ] Design realizes FR/ACs and honors recorded ADRs.
- [ ] Failure, retry, idempotency and data protection are explicit.
- [ ] Tasks and tests cover functional behavior and applicable NFRs.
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
- [The Open Group TOGAF Standard](https://www.opengroup.org/togaf)

Related workbench skills:

- `hla/openspec-detailed-design`
