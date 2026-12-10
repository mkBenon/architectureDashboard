# BDD Test Cases and Data

Template KENTE-TPL-12 | Version 1.0.0 | Quality Engineering
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Define observable behavior and trace each acceptance criterion to a test case and safe repeatable examples.
- Accountable author role: Quality Engineer or Functional Analyst.
- Reviewer role: Business Owner and independent QA. Approver role: QA Lead.
- Use Given for preconditions, When for the stimulus and Then for observable outcomes. Include negative and permission paths where applicable.
- Design approval is not an execution result. Keep status, actual observations and evidence blank until a run occurs.

Required inputs:

- Approved FRs and acceptance criteria
- Test strategy and business rules
- Contracts and deterministic data sets

Suggested ADO Wiki path: `/QA/Test Cases`. Confirm the path in the active ADO project before publishing.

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

### Requirement Coverage Matrix

| BR FR and AC | Scenario and case | Data contract NFR and gap |
| --- | --- | --- |
| {{coverage_br_fr_ac}} | {{scenario_case}} | {{data_contract_gap}} |


### Test Scenarios

| Scenario Feature and Rule | Source and priority | Tags and applicability |
| --- | --- | --- |
| {{scenario_feature_rule}} | {{scenario_source_priority}} | {{bdd_tags_applicability}} |


### Test Cases

Case ID scenario AC and design revision: {{case_basis}}

Given: {{bdd_given}}

When: {{bdd_when}}

Then: {{bdd_then}}

Expected result and automation suitability: {{expected_automation}}


### Test Data

| Data set and case | Inputs boundaries and expected outcome | Classification reset and owner |
| --- | --- | --- |
| {{dataset_case}} | {{inputs_expected}} | {{classification_reset_owner}} |


### API and UAT linkage

Request auth state expected status and assertions: {{api_bdd_link}}

Business acceptance owner and evidence needed: {{uat_case_link}}


### Examples and review

Scenario outline examples or fixture reference: {{bdd_examples}}

Review feedback and unresolved gaps: {{case_review_gaps}}


## Completion review

- [ ] Every behavioral AC has a linked current-revision case.
- [ ] Preconditions actions and observable outcomes are unambiguous.
- [ ] Data has boundaries, expected results and cleanup rules.
- [ ] UAT and API behavior use BDD; strategy or evidence logs need not.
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

- [Cucumber Gherkin reference](https://cucumber.io/docs/gherkin/reference/)

Related workbench skills:

- `testing/create-requirement-traceability`
- `testing/prepare-test-data`
- `qa/verify-acceptance-coverage`
