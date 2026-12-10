# Standards Baseline and Governance

Template KENTE-TPL-01 | Version 1.0.0 | Standards
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Define the shared rules, approved references, templates and review gates used across projects.
- Accountable author role: Standards Admin.
- Reviewer role: Domain leads. Approver role: Architecture Governance.
- This baseline is global. Record its version in consuming project documents; do not make project-specific copies authoritative.
- Separate mandatory rules from advisory guidance. Every exception needs scope, owner, evidence, expiry and approval.
- Use the existing policy editor for enforceable rules. An uploaded file does not activate backend gates or change agent permissions.

Required inputs:

- Current governance policy and accountable owners
- Approved framework editions and licensed catalogues
- Existing template and skill versions

Suggested ADO Wiki path: `/Standards/Standards Setup`. Confirm the path in the active ADO project before publishing.

## Document control

Baseline name: {{scope_name}}
Artifact ID and revision: {{artifact_id_revision}}
Author and review date: {{author_review_date}}
Global baseline and source revisions: {{baseline_sources}}
Status and classification: {{status_classification}}
Local project ID and ADO project ID: {{local_ado_project_ids}}
ADO project URL and Wiki page URL: {{ado_project_wiki_urls}}
Canonical repository or evidence URL: {{canonical_evidence_url}}

## Document body

### Standards Library

| Reference and edition | Authority and access | Owner and verification |
| --- | --- | --- |
| {{reference_edition}} | {{reference_url_access}} | {{owner_verified_at}} |


### Document Templates

| Template ID and version | Artifact and owner | Review and effective date |
| --- | --- | --- |
| {{template_version}} | {{artifact_owner}} | {{approval_effective_date}} |


### Reusable Patterns

| Pattern and version | Applicability | Constraints and owner |
| --- | --- | --- |
| {{pattern_version}} | {{pattern_applicability}} | {{constraints_owner}} |


### Governance Gates

| Gate and approver | Required evidence | Blockers and escalation |
| --- | --- | --- |
| {{gate_approver}} | {{required_evidence}} | {{blockers_escalation}} |


### Quality Rules

| Rule and severity | Applicability | Validation and exception |
| --- | --- | --- |
| {{rule_severity}} | {{rule_applicability}} | {{validation_exception}} |


### Architecture Views

| View | Required states | Owner and evidence |
| --- | --- | --- |
| {{architecture_view}} | {{required_states}} | {{view_owner_evidence}} |


### Agent and skill governance

Recommended extension to the current workbench outline.

Approved skill and agent versions: {{approved_skill_versions}}

Allowed tools and approval policy: {{tool_approval_policy}}

Trace redaction and retention: {{trace_redaction_retention}}

Evaluation and attestation evidence: {{skill_eval_attestation}}


### Baseline change and exceptions

Recommended extension to the current workbench outline.

| Change or exception | Impact and validity | Decision evidence |
| --- | --- | --- |
| {{change_exception}} | {{impact_expiry}} | {{decision_evidence}} |


## Completion review

- [ ] Mandatory rules have owners, evidence and approvers.
- [ ] All eight architecture views have an explicit applicability decision.
- [ ] Skills record agent, skill, tool, model and policy versions in redacted execution evidence.
- [ ] A baseline change identifies affected projects and requires explicit adoption review.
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

- [TM Forum Open Digital Architecture](https://www.tmforum.org/oda/about-oda/)
- [The Open Group TOGAF Standard](https://www.opengroup.org/togaf)
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `standards/bmad-standards-baseline`
- `standards/standards-governance-review`
