# Epic Feature Story and Task Specification

Template KENTE-TPL-06 | Version 1.0.0 | Business
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Derive deliverable work from approved requirements and architecture without losing testability or source lineage.
- Accountable author role: Functional Analyst or delivery planner.
- Reviewer role: Architect and QA. Approver role: Product owner and accountable domain lead.
- Use Epic > Feature > User Story > Task for the Agile process. Preserve existing remote IDs when updating work.
- Architecture enablers, integration work and testing tasks need explicit source requirements or decisions.
- A draft backlog plan is not authorization to create ADO work items. Review scope, duplicates and hierarchy before publishing.

Required inputs:

- Approved BRS and FRS revisions
- Architecture decisions and NFRs
- Existing ADO backlog and release scope

Suggested ADO Wiki path: `/Traceability/Matrix`. Confirm the path in the active ADO project before publishing.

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

### Initiative Epic

Epic ID title and outcome: {{epic_outcome}}

Value measures and release boundaries: {{epic_measures_scope}}


### Capability Features

| Feature and Epic | Capability and benefit | BR HLA and owner |
| --- | --- | --- |
| {{feature_epic}} | {{capability_benefit}} | {{br_hla_owner}} |


### Testable User Stories

| Story Feature and persona | Behavior and value | FR AC and readiness |
| --- | --- | --- |
| {{story_feature_persona}} | {{behavior_value}} | {{fr_ac_readiness}} |


### Implementation and test Tasks

| Task and Story | Output and owner | Verification and dependencies |
| --- | --- | --- |
| {{task_story}} | {{output_owner}} | {{verification_dependencies}} |


### Architecture and quality work

ADR NFR and integration enablers: {{enablers}}

Automation accessibility security and performance tasks: {{quality_tasks}}


### Sequencing and definition of done

Dependencies and delivery slices: {{sequence_slices}}

Acceptance tests review and evidence required: {{definition_of_done}}


### ADO reconciliation

| Local ID and remote ID | Type parent and tags | Source Wiki URL and action |
| --- | --- | --- |
| {{local_remote_ids}} | {{type_parent_tags}} | {{wiki_planned_action}} |


## Completion review

- [ ] Each Story traces to FR/AC IDs and has observable completion criteria.
- [ ] Each Feature belongs to an Epic; each Task belongs to a Story.
- [ ] NFR and test work is owned and estimated without fabricated commitments.
- [ ] Existing ADO items are reconciled before a human approves publication.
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

- [IIBA business analysis resources](https://www.iiba.org/career-resources/a-business-analysis-professionals-foundation-for-success/)
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `backlog/derive-initiative-epic`
- `backlog/derive-capability-features`
- `backlog/slice-user-stories`
- `backlog/derive-implementation-tasks`
- `backlog/derive-test-work-items`
