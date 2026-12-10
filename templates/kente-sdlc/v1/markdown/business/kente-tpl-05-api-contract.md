# API Contract and Test Fixture Specification

Template KENTE-TPL-05 | Version 1.0.0 | Business
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Define environment-compatible API behavior and repeatable fixture-based tests tied to acceptance criteria.
- Accountable author role: Functional Analyst.
- Reviewer role: API owner and QA. Approver role: FA Lead with Business Lead for risk acceptance.
- 200 and 201 are distinct. Enable only outcomes supported by the operation; justify non-applicable defaults.
- Only base server URLs may differ. Review schema, operation, parameter and response differences.
- Use secret references and approved targets. Production execution needs explicit consent.
- Replace the illustrative fixture data and assertions before execution.

Required inputs:

- Linked FRs and acceptance criteria
- Preprod and prod OpenAPI documents
- Approved environment endpoints and synthetic fixtures

Suggested ADO Wiki path: `/Business/API Contracts`. Confirm the path in the active ADO project before publishing.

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

### API Contract Library

| Contract FR AC and use case | Method path and owner | OpenAPI revisions |
| --- | --- | --- |
| {{contract_fr_ac}} | {{method_path_owner}} | {{openapi_revisions}} |


### Environment requests

| Environment | Approved base URL | Curl with secret references |
| --- | --- | --- |
| {{environment}} | {{base_url}} | {{curl_reference}} |


### JSON Test Data

| Case and applicability | Fixture and expected status | Response assertions |
| --- | --- | --- |
| {{case_applicability}} | {{fixture_status}} | {{response_assertions}} |

```json
{"headers": {"X-Correlation-Id": "synthetic-case-001"},
 "query": {"scenario": "200"}, "body": {"productOfferingId": "SYNTHETIC-OFFER"},
 "expectedStatus": 200,
 "assertions": {"responseContains": ["eligible"]}}
```


### Default outcome coverage

| Status | Behavior | Applicability decision |
| --- | --- | --- |
| 200 | Successful existing-resource response | {{case_200_applicability}} |
| 201 | Resource created | {{case_201_applicability}} |
| 400 | Invalid or disallowed input | {{case_400_applicability}} |
| 401 | Missing or invalid authentication | {{case_401_applicability}} |


### Contract Risk Gate

| Difference and impact | Evidence and rationale | Approver date and expiry |
| --- | --- | --- |
| {{variance_impact}} | {{risk_evidence_rationale}} | {{risk_approver_date_expiry}} |


### Execution record

| Run environment and revision | Expected actual and assertions | Evidence and linked QA case |
| --- | --- | --- |
| {{run_env_revision}} | {{expected_actual_assertions}} | {{evidence_qa_case}} |


## Completion review

- [ ] Both contracts and curls are versioned and linked to FR/AC IDs.
- [ ] Enabled fixtures assert status and response content using safe test data.
- [ ] Uploading evidence is not risk acceptance; a named authorized decision is required.
- [ ] Run results identify tested revision, environment and failed assertions.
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

- [TM Forum Open APIs](https://engage.tmforum.org/oda/open-apis)
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `testing/author-contract-tests`
- `qa/verify-api-event-contracts`
