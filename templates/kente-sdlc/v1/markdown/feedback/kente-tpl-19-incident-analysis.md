# Defect and Incident Analysis

Template KENTE-TPL-19 | Version 1.0.0 | Feedback
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Explain an observed failure, its impact and evidence, and convert corrective work into traceable improvements.
- Accountable author role: Incident or defect owner.
- Reviewer role: Service owner and independent QA. Approver role: Problem management owner.
- Distinguish observed facts from hypotheses. Avoid blame and do not infer root cause from timing alone.
- Route escaped defects back to requirement, design, test and operational gaps where the evidence supports that link.
- Lifecycle asset only: there is no dedicated workspace for this stage in the current application.

Required inputs:

- Incident or defect record and affected build
- Redacted logs traces and user impact evidence
- Relevant requirements tests and changes

Suggested ADO Wiki path: `/Feedback/Incident Analysis/{{incident_id}}`. Confirm the path in the active ADO project before publishing.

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

### Issue and business impact

Incident defect severity affected users and duration: {{incident_impact}}


### Timeline and evidence

| Time and event | Evidence and source | Confidence and gap |
| --- | --- | --- |
| {{event_time}} | {{event_evidence}} | {{confidence_gap}} |


### Cause and contributing conditions

Verified cause hypotheses and disproving evidence: {{cause_analysis}}

Requirement design test and operational gaps: {{escape_analysis}}


### Containment and correction

Immediate mitigation change and verification: {{containment_correction}}


### Preventive actions

| Action and source gap | Owner due date and work item | Verification and effectiveness measure |
| --- | --- | --- |
| {{prevention_action}} | {{prevention_owner_due}} | {{effectiveness_measure}} |


### Closure and learning

Retest evidence recurrence review and communication: {{incident_closure}}


## Completion review

- [ ] Impact and cause are supported by evidence.
- [ ] Corrective actions have owners, work items and verification.
- [ ] Regression coverage addresses the escaped behavior.
- [ ] Closure includes a recurrence or effectiveness review.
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

- `qa/triage-defect`
- `backlog/derive-defect-retest-work`
