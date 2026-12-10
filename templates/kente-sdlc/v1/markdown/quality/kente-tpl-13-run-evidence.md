# Execution Evidence and Defect Retest Record

Template KENTE-TPL-13 | Version 1.0.0 | Quality Engineering
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Record what actually ran, preserve run-specific evidence and connect failures to defects and verified retests.
- Accountable author role: Test executor.
- Reviewer role: Independent evidence reviewer. Approver role: QA Lead.
- Each attachment belongs to a specific run and test case. A screenshot alone is not proof of all assertions.
- Record actual observations and tested versions. Do not infer a pass from test generation or a file name.
- Redact PII, tokens, cookies and sensitive request bodies. Preserve the original locally when remote upload fails.

Required inputs:

- Versioned test cases and expected results
- Approved environment and synthetic data
- Run reports screenshots traces or API results

Suggested ADO Wiki path: `/QA/Test Evidence`. Confirm the path in the active ADO project before publishing.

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

### Run identity and conditions

Run ID case revision and environment: {{run_case_revision_env}}

Build commit browser target and time window: {{run_build_target_time}}

Executor and authorized scope: {{run_executor_scope}}


### Observed results

| Step or assertion | Expected and actual | Result duration and evidence |
| --- | --- | --- |
| {{assertion}} | {{expected_actual}} | {{result_duration_evidence}} |


### Evidence register

| Evidence and run IDs | File MIME size and checksum | Storage URL access and retention |
| --- | --- | --- |
| {{evidence_run_ids}} | {{file_integrity}} | {{evidence_access_retention}} |


### API Contract Test Evidence

Contract fixture environment and revision: {{api_run_basis}}

Expected actual status and failed assertions: {{api_actual_assertions}}

Parity or accepted variance evidence: {{api_parity_evidence}}


### Defects, Retest, and Closure

| Defect source and severity | Reproduction owner and resolution | Passing retest and closure decision |
| --- | --- | --- |
| {{defect_source_severity}} | {{reproduction_resolution}} | {{retest_closure}} |


### Automation provenance

Suite harness skill agent tool and model versions: {{automation_versions}}

Report trace screenshot and ADO links: {{automation_artifact_links}}


## Completion review

- [ ] Evidence identifies the exact case revision, build and environment.
- [ ] Results contain actual observations and failed assertion details.
- [ ] High or critical defects are resolved or explicitly risk accepted.
- [ ] Closure names a passing current retest and accountable reviewer.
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
- [Playwright Test documentation](https://playwright.dev/docs/intro)

Related workbench skills:

- `testing/execute-test-suite`
- `testing/publish-test-evidence`
- `qa/verify-test-evidence`
- `qa/triage-defect`
