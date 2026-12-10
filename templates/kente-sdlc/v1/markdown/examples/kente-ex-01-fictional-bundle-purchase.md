# Fictional Bundle Purchase Worked Example

Template KENTE-EX-01 | Version 1.0.0 | Worked Example
Illustrative example only. Not executed or approved.

## Authoring guide

- Purpose: Demonstrate consistent identifiers and evidence expectations across the lifecycle without claiming implementation, executed tests or approval.
- Accountable author role: Illustrative roles only.
- Reviewer role: Not assigned. Approver role: Not assigned.
- This example is not a reusable blank template or an approved project artifact.
- No tests were executed. No deployment occurred. No risk or human approval is asserted. All results and decisions remain pending.
- Suggested eTOM and SID concepts must be checked against the organization's licensed catalogue and approved by a human.

Required inputs:

- None: every business value, endpoint, ID and role below is fictional.

## Document control

This is fictional training content. There is no real project ID, ADO URL, execution evidence, approval or release authorization.

## Document body

### Business intent

BR-001: Customers must see the complete bundle price before confirming purchase. Proposed business measure: reduce price-related checkout abandonment from a fictional 20 percent baseline to 15 percent within 90 days. These values are illustrative, not measured results.

Scope includes quote display and order submission. Payment settlement, stock policy changes and production rollout are excluded. Suggested process alignment: Selling and Order Handling, pending catalogue and human review.


### Functional behavior and information

FR-001 derives from BR-001: display the authoritative quote, including taxes and fees, before confirmation. FR-002 derives from BR-001: reject a purchase if its quote has expired, without creating an order.

AC-001 (FR-001): Given a valid quote for a selected bundle, when the customer reviews checkout, then the total price and currency are displayed before confirmation.

AC-002 (FR-002): Given an expired quote, when the customer submits the purchase, then a quote-expired response is shown and no order is created.

Suggested information references: Product Offering, Customer and Customer Order. Exact SID entities, ownership and catalogue edition are pending review.


### Architecture and decision

HLA-APP-001: baseline channels calculate totals independently; transition introduces a shared quote API; target uses an authoritative quote service and idempotent order API. HLA-INFO-001 assigns quote and order ownership separately and records expiry and currency.

ADR-001 proposes server-owned quote totals instead of client-side calculation. Drivers are consistent pricing, auditability and expiry enforcement. Acceptance is pending. NFR-001 proposes p95 quote latency at or below 500 ms under an explicitly defined test workload; the workload and threshold still require owner approval.


### Contract and design

API-001: GET /quotes/{quoteId}, proposed 200 and 401 behavior. API-002: POST /orders, proposed 201, 400 and 401 behavior. Fictional environment URLs use preprod.example.test and prod.example.test; they must not be executed.

Fixture FX-001 contains a synthetic valid quote. FX-002 contains an expired quote. Preprod/prod operation and schema parity must be compared before acceptance. No mismatch, acceptance decision or passing execution is asserted.

LLD-001 defines quote retrieval, expiry checks and idempotent order creation. CHANGE-001 proposes the specification delta and links AC-001 and AC-002 to native OpenSpec artifacts that still need to be authored and validated.


### Backlog decomposition

| Local work ID and parent | Purpose | Source links |
| --- | --- | --- |
| EPIC-001 | Transparent bundle purchasing | BR-001 |
| FEAT-001 / EPIC-001 | Authoritative checkout pricing | BR-001; HLA-APP-001 |
| STORY-001 / FEAT-001 | Show the complete quote before confirmation | FR-001; AC-001; API-001 |
| STORY-002 / FEAT-001 | Prevent orders with an expired quote | FR-002; AC-002; API-002; ADR-001 |
| TASK-001 / STORY-001 | Implement quote display with component tests | LLD-001; TC-001 |
| TASK-002 / STORY-002 | Implement expiry validation with contract tests | LLD-001; TC-002 |
| TASK-003 / STORY-002 | Add controlled API and journey automation | TC-002; FX-002; NFR-001 |


### BDD design and expected evidence

TC-001 covers AC-001 using FX-001: Given a synthetic customer and valid quote, When checkout opens, Then the complete price and currency appear before confirmation.

TC-002 covers AC-002 using FX-002: Given an expired quote, When POST /orders is submitted, Then HTTP 400 with a quote-expired code is returned and no order exists.

TC-001 and TC-002 are planned only. Actual status, duration and run IDs are not recorded. Required evidence includes case/design revision, build commit, environment, actual assertions and run-linked screenshots or redacted API output. Evidence must be uploaded after a real execution.


### Defect retest and independent QA

DEF-001 is an illustrative potential defect: an expired quote incorrectly creates an order. It is a teaching scenario, not an observed defect. If observed, link it to TC-002, record reproduction evidence and resolution, then require a passing current-revision retest before closure.

Independent QA must verify coverage, evidence authenticity, applicable NFRs and residual risks. QA sign-off remains pending because no test execution or UAT evidence exists.


### Release decision and feedback

REL-001 decision: pending; no release is authorized. Prerequisites include reviewed requirements/design, valid contract evidence, passing current tests, operational readiness and named human release authority.

IMP-001 proposes adding an explicit quote-expiry boundary case to shared testing guidance if a real escape demonstrates that gap. A global skill or template change would need Admin review, evaluation evidence, versioning and explicit project adoption.


### Traceability chain

| Behavior | Design and delivery work | QA and decision |
| --- | --- | --- |
| BR-001 > FR-001 > AC-001 | HLA-APP-001 > ADR-001 > LLD-001 > STORY-001 > TASK-001 | API-001 > FX-001 > TC-001 > evidence pending > REL-001 pending |
| BR-001 > FR-002 > AC-002 | HLA-INFO-001 > ADR-001 > STORY-002 > TASK-002 / TASK-003 | API-002 > FX-002 > TC-002 > potential DEF-001 > retest pending |


## References

Reference links may require licensed access. No standards content is reproduced.

- [TM Forum Open Digital Architecture](https://www.tmforum.org/oda/about-oda/)
- [Cucumber Gherkin reference](https://cucumber.io/docs/gherkin/reference/)
- [OpenSpec project and documentation](https://github.com/Fission-AI/OpenSpec)
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)
