# Implementation Conformance and Handoff

Template KENTE-TPL-16 | Version 1.0.0 | Execution
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Compare the implemented change with its approved specification and hand over verifiable execution evidence.
- Accountable author role: Implementing engineer.
- Reviewer role: Architect and independent QA. Approver role: Technical Lead.
- Report deviations as decisions to resolve, not as silently accepted design changes.
- Keep review of code, conformance and independent QA evidence separate even when they share source links.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Implemented commit and build artifacts
- Approved specification and design
- Test results and review decisions

Suggested ADO Wiki path: `/Execution/Conformance and Handoff`. Confirm the path in the active ADO project before publishing.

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

### Implementation identity

Commit build repository and deployment artifact: {{implemented_identity}}


### Conformance matrix

| FR AC NFR and design | Implementation location | Verification and deviation |
| --- | --- | --- |
| {{conformance_source}} | {{code_location}} | {{verification_deviation}} |


### Test and review evidence

Run IDs reports and review decisions: {{conformance_evidence}}

Unverified behavior and waived checks: {{conformance_gaps}}


### Design and contract deviations

Difference impact ADR and change approval: {{design_deviations}}


### Operational handoff

Migration configuration observability and recovery: {{operations_handoff}}

Known issues ownership and support links: {{known_issues_owner}}


### Handoff decision

Receiving owner scope and acceptance evidence: {{handoff_acceptance}}


## Completion review

- [ ] Implemented source and artifact versions are immutable and identifiable.
- [ ] Every behavior and deviation has a disposition.
- [ ] Independent QA can reproduce checks from the evidence package.
- [ ] Receiving owners acknowledge remaining work and operational constraints.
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

- `qa/verify-design-conformance`
- `qa/verify-backlog-evidence-links`
