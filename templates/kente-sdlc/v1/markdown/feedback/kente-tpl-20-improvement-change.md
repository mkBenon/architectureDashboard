# Improvement and Change Request

Template KENTE-TPL-20 | Version 1.0.0 | Feedback
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Turn evidence-backed feedback into a controlled change to requirements, design, quality strategy or global standards.
- Accountable author role: Change requester.
- Reviewer role: Affected business architecture and QA owners. Approver role: Accountable change authority.
- Project changes remain project-scoped. Global template, pattern, policy or skill changes require Admin governance and adoption review.
- A skill change needs evaluation, redacted traces and version-bound verification before activation. Do not approve the same change solely from its author's assertion.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Observed gap and source evidence
- Affected baseline versions and owners
- Candidate improvement and success measure

Suggested ADO Wiki path: `/Feedback/Improvement Requests/{{change_id}}`. Confirm the path in the active ADO project before publishing.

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

### Improvement context

Gap evidence impact and requester: {{improvement_context}}


### Proposed change and outcome

Change hypothesis and measurable benefit: {{improvement_outcome}}

Global or project scope and exclusions: {{change_scope}}


### Impact and dependencies

| Affected artifact and version | Change and compatibility impact | Owner and required review |
| --- | --- | --- |
| {{affected_artifact}} | {{change_impact}} | {{change_owner_review}} |


### Validation and skill improvement

Tests behavioral evaluations and independent verifier: {{improvement_validation}}

Skill agent tool model policy and redacted trace references: {{improvement_provenance}}

Retest triggers attestation and activation criteria: {{skill_activation_criteria}}


### Adoption and rollback

Version rollout communication and rollback plan: {{improvement_adoption}}


### Change decision and follow-up

Decision rationale authority and effective date: {{improvement_decision}}

Benefit measurement date and accountable owner: {{benefit_review}}


## Completion review

- [ ] Change scope and affected baselines are explicit.
- [ ] Tests and semantic success criteria verify the intended benefit.
- [ ] Global changes follow Admin review; projects do not silently adopt new rules.
- [ ] Skill changes preserve version evidence and require re-evaluation and attestation.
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
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `shared/governed-proposal`
- `qa/issue-skill-verification-attestation`
