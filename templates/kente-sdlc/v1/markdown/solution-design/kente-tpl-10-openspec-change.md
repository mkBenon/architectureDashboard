# OpenSpec Baseline and Change Proposal

Template KENTE-TPL-10 | Version 1.0.0 | Solution Design
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Describe a proposed specification delta against a known baseline with behavioral verification and review evidence.
- Accountable author role: Solution designer or Functional Analyst.
- Reviewer role: Architect QA and affected owners. Approver role: Accountable change authority.
- This companion document is not an executable OpenSpec package. Use the approved OpenSpec toolchain and version to produce native artifacts.
- Separate normative specifications from discussion and preserve the baseline until the change is accepted.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Current specification revision and repository
- Approved change intent and source requirements
- LLD and affected contracts

Suggested ADO Wiki path: `/Solution Design/OpenSpec Changes/{{change_id}}`. Confirm the path in the active ADO project before publishing.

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

### Baseline and change identity

Change ID repository and baseline commit: {{change_baseline}}

Toolchain version and artifact locations: {{openspec_toolchain}}


### Why the change is needed

Business outcome and approved source links: {{change_reason}}


### Specification delta

| Requirement or capability | Added changed or removed behavior | Compatibility and impact |
| --- | --- | --- |
| {{spec_requirement}} | {{spec_delta}} | {{compatibility_impact}} |


### Behavior scenarios

Given When Then and examples references: {{change_scenarios}}


### Design and implementation plan

LLD ADRs and migration: {{change_design}}

Tasks dependencies and owners: {{change_tasks}}


### Verification and archive

Validation commands and semantic checks: {{change_verification}}

Evidence review and archive condition: {{change_archive}}


## Completion review

- [ ] Baseline and change artifacts are identifiable by revision.
- [ ] All changed behaviors have scenarios and verification.
- [ ] Compatibility and rollback impacts are reviewed.
- [ ] Native artifacts are validated with the approved toolchain before merge or archive.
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

- `business/openspec-functional-delta`
- `hla/openspec-detailed-design`
