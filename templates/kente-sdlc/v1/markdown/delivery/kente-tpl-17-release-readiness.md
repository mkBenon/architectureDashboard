# Release Readiness and Residual Risk Decision

Template KENTE-TPL-17 | Version 1.0.0 | Delivery
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Make a release-specific go or no-go decision from current scope, independent assurance and residual risk.
- Accountable author role: Release owner.
- Reviewer role: QA security architecture and operations leads. Approver role: Authorized release authority.
- This is a lifecycle asset. A document or QA approval alone never authorizes a production release.
- Risk acceptance must identify a named authorized approver, evidence, expiry and affected release.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Release scope and immutable build
- QA verdict and conformance evidence
- Deployment rollback and support plans

Suggested ADO Wiki path: `/Delivery/Release Readiness`. Confirm the path in the active ADO project before publishing.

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

### Release identity and scope

Release ID build environments and window: {{release_identity}}

Epics Features Stories and exclusions: {{release_scope}}


### Readiness evidence

| Gate or concern | Evidence and reviewed revision | Finding owner and blocker |
| --- | --- | --- |
| {{release_gate}} | {{release_evidence}} | {{release_blocker_owner}} |


### Residual risks and exceptions

| Risk and consequence | Mitigation evidence and expiry | Authorized acceptance |
| --- | --- | --- |
| {{release_risk}} | {{mitigation_evidence_expiry}} | {{risk_acceptance}} |


### Deployment and rollback readiness

Runbook rehearsal recovery criteria and owner: {{release_recovery}}


### Business and operations acceptance

UAT support monitoring and communications: {{release_acceptance}}


### Release decision

Go no-go or conditional decision and rationale: {{release_decision}}

Named approver actual time and conditions: {{release_authorization}}


## Completion review

- [ ] Release scope matches the tested build and current approved revisions.
- [ ] Blocking quality, security and operational findings are resolved.
- [ ] Residual risks have valid acceptance and tracked expiry.
- [ ] Rollback and support owners are ready before explicit release authorization.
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

- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `qa/verify-release-slice-readiness`
- `qa/verify-azure-deployment-readiness`
