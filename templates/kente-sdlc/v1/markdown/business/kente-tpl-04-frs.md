# Functional Requirements Specification

Template KENTE-TPL-04 | Version 1.0.0 | Business
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Turn approved business intent into testable behavior, information needs and integration obligations.
- Accountable author role: Functional Analyst.
- Reviewer role: Business Owner and technical reviewers. Approver role: FA Lead.
- Link each FR to a BR and each behavior to an acceptance criterion. Describe observable outcomes, not assistant offers or alternatives.
- Use Given/When/Then for behavioral criteria. Keep pure constraints measurable without forcing them into BDD.
- Source changes require impact review of downstream architecture, stories and QA cases.

Required inputs:

- Approved BRs and source BRS revision
- Journeys and business rules
- API contracts, NFRs and mapping references

Suggested ADO Wiki path: `/Business/FRS`. Confirm the path in the active ADO project before publishing.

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

### Functional Overview

Capabilities and source BRs: {{functional_overview}}


### Actors and Personas

| Actor | Goals and permissions | Constraints |
| --- | --- | --- |
| {{actor}} | {{goals_permissions}} | {{actor_constraints}} |


### User Journeys

Trigger and successful journey: {{journey_success}}

Alternate and failure paths: {{journey_exceptions}}


### Use Cases

| Use case and BR links | Preconditions and steps | Postconditions and exceptions |
| --- | --- | --- |
| {{use_case_br}} | {{preconditions_steps}} | {{outcomes_exceptions}} |


### Functional Requirements

| FR and source BR | Observable behavior | Owner and priority |
| --- | --- | --- |
| {{fr_br}} | {{fr_behavior}} | {{fr_owner_priority}} |


### Non-Functional Requirement References

| NFR and category | Threshold and conditions | Verification and owner |
| --- | --- | --- |
| {{nfr_category}} | {{threshold_conditions}} | {{nfr_test_owner}} |


### Data / Information Requirements Using SID

| Entity and SID reference | Owner and lifecycle | Privacy and validation |
| --- | --- | --- |
| {{entity_sid}} | {{data_owner_lifecycle}} | {{privacy_validation}} |


### Integration Requirements

| FR and contract ID | Operation and failure behavior | Evidence and parity status |
| --- | --- | --- |
| {{fr_contract}} | {{operation_failure}} | {{contract_evidence_parity}} |


### Acceptance Criteria

| AC ID and linked FR | Given and When | Then and measurable outcome |
| --- | --- | --- |
| {{ac_fr}} | {{given_when}} | {{then_outcome}} |


### Traceability Matrix

| BR to FR to AC | eTOM SID and architecture | API QA and ADO links |
| --- | --- | --- |
| {{br_fr_ac}} | {{mappings_architecture}} | {{api_qa_ado}} |


### Approval Section

Reviewed revision and decision: {{frs_decision_revision}}

Conditions and evidence: {{frs_conditions_evidence}}


### eTOM alignment

Recommended extension to the current workbench outline.

FR process mappings and human decisions: {{fr_etom_mapping}}


## Completion review

- [ ] FRs trace to approved BRs and have testable acceptance criteria.
- [ ] NFRs identify thresholds, workload, environment and verification.
- [ ] SID and eTOM mappings identify their catalogue edition and reviewer.
- [ ] Contract variance has explicit evidence-backed business acceptance.
- [ ] QA design coverage is reviewed where global policy requires it.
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
- [TM Forum Open Digital Architecture](https://www.tmforum.org/oda/about-oda/)
- [Cucumber Gherkin reference](https://cucumber.io/docs/gherkin/reference/)

Related workbench skills:

- `business/bmad-prd-functional-requirements`
- `business/openspec-functional-delta`
