# Independent QA Review and Signoff

Template KENTE-TPL-14 | Version 1.0.0 | Quality Engineering
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Reach a bounded independent quality decision using current coverage, execution evidence, defects and business acceptance.
- Accountable author role: Independent QA reviewer.
- Reviewer role: Business acceptance owner and domain leads. Approver role: QA Lead and accountable business approver.
- Keep the test executor and independent verification roles distinguishable; record independence limitations and escalation.
- A QA execution sign-off, QA document approval and release authorization are different decisions.
- Approvals must bind to reviewed versions and scope; changed tests or requirements require impact review.

Required inputs:

- Approved requirements and test design
- Current run evidence and defect register
- UAT acceptance and residual risk evidence

Suggested ADO Wiki path: `/QA/QA Review and Signoff`. Confirm the path in the active ADO project before publishing.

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

### Review scope and independence

Release slice environment and reviewed revisions: {{qa_review_scope}}

Reviewers independence and conflicts: {{qa_independence}}


### Coverage and current evidence

| Requirement and criterion | Case run and evidence | Independent finding and gap |
| --- | --- | --- |
| {{review_fr_ac}} | {{review_case_run}} | {{independent_gap}} |


### Risk based verification

API security performance accessibility and resilience findings: {{qa_nfr_findings}}

Flaky tests and excluded coverage: {{flaky_exclusions}}


### Defect and residual risk review

Open critical or high defects and accepted risks: {{qa_open_risks}}

Owners evidence expiry and follow-up: {{qa_risk_follow_up}}


### UAT Evidence and Sign-off

Business acceptance scope and evidence files: {{uat_evidence_scope}}

Decision rationale conditions and revision basis: {{uat_decision_basis}}

Authorized approver and actual timestamp: {{uat_approver_timestamp}}


### Quality verdict and handoff

Pass fail or conditional recommendation: {{qa_verdict}}

Blocking conditions and next accountable owner: {{qa_handoff}}


## Completion review

- [ ] All approved behavioral criteria have tests and current execution evidence.
- [ ] API-linked behavior has passing or valid risk-accepted evidence.
- [ ] Critical defects, evidence authenticity and UAT are independently reviewed.
- [ ] Unresolved blockers prevent acceptance; exceptions have authorized evidence-backed decisions.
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
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `qa/verify-test-evidence`
- `qa/evaluate-quality-gate`
- `qa/verify-release-slice-readiness`
