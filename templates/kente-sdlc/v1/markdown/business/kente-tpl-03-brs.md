# Business Requirements Specification

Template KENTE-TPL-03 | Version 1.0.0 | Business
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Establish the business problem, measurable outcomes and agreed scope before functional elaboration.
- Accountable author role: Business Owner or Functional Analyst.
- Reviewer role: Business stakeholders. Approver role: Business Lead.
- Write business outcomes without prescribing implementation. Keep assumptions distinguishable from confirmed facts.
- Use BR IDs for business requirements. eTOM classifications are suggestions until a human confirms the catalogue edition and mapping.
- Assumptions and success measures are recommended additions to the existing outline; they are not new application sections.

Required inputs:

- Initiative brief and stakeholders
- Current process and baseline measures
- Applicable global standards

Suggested ADO Wiki path: `/Business/BRS`. Confirm the path in the active ADO project before publishing.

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

### Executive Summary

Problem and intended business outcome: {{business_summary}}


### Business Problem / Opportunity

Evidence of the current problem: {{problem_evidence}}

Opportunity and affected users: {{opportunity_users}}


### Business Objectives

| Objective | Baseline and target | Measure and accountable owner |
| --- | --- | --- |
| {{objective}} | {{baseline_target}} | {{measure_owner}} |


### Scope and Out of Scope

Included capabilities and channels: {{scope_in}}

Excluded capabilities and boundaries: {{scope_out}}


### Stakeholders

| Stakeholder and role | Need and responsibility | Decision authority |
| --- | --- | --- |
| {{stakeholder_role}} | {{need_responsibility}} | {{decision_authority}} |


### Current Business Process / As-Is

Process, pain points and evidence: {{as_is_process}}


### Target Business Process

Intended process and business controls: {{target_process}}


### Business Requirements

| BR ID and statement | Outcome and priority | Owner and source |
| --- | --- | --- |
| {{br_statement}} | {{outcome_priority}} | {{owner_source}} |


### eTOM Process Mapping

| BR and process area | Catalogue edition and rationale | Reviewer and decision |
| --- | --- | --- |
| {{br_etom}} | {{edition_rationale}} | {{mapping_review}} |


### Business Rules

| Rule ID and rule | Authority and applicability | Impacted BRs |
| --- | --- | --- |
| {{rule_statement}} | {{authority_applicability}} | {{rule_br_links}} |


### Risks and Dependencies

| Risk or dependency | Impact and owner | Mitigation and due date |
| --- | --- | --- |
| {{risk_dependency}} | {{impact_owner}} | {{mitigation_due}} |


### Approval Section

Business decision and reviewed revision: {{business_decision_revision}}

Conditions and unresolved items: {{business_conditions}}


### Assumptions

Recommended extension to the current workbench outline.

Assumption and validation owner or date: {{assumptions}}


### Success Measures

Recommended extension to the current workbench outline.

Measurement period and evidence source: {{success_measures}}


## Completion review

- [ ] Problem, scope and measurable outcomes agree.
- [ ] Each BR has a stable ID, owner and evidence source.
- [ ] eTOM mapping is human reviewed; unconfirmed catalogue codes are not invented.
- [ ] Business risks and acceptance of the exact revision are recorded.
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

Related workbench skills:

- `business/bmad-product-brief-elicitation`
- `business/requirements-analysis`
