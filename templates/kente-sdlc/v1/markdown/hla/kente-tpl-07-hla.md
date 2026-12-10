# High Level Architecture Pack

Template KENTE-TPL-07 | Version 1.0.0 | High Level Architecture
Proposed KENTE template for Admin review. Not an official MTN standard.

## Authoring guide

- Purpose: Describe the architecture needed to realize approved requirements, including migration states and decision evidence.
- Accountable author role: Architect.
- Reviewer role: Domain architects and QA. Approver role: Architecture Lead.
- For every applicable view capture baseline, transition and target with linked requirement IDs. Record a rationale for non-applicable views.
- The application groups Application/Integration, Technology/Deployment and Security notes. Preserve those headings while recording all eight views.
- Keep Mermaid or PlantUML source with captions and alt text. PlantUML publication needs an approved renderer; never send sensitive source to a public service.

Required inputs:

- Approved BR FR AC and NFR revisions
- Current system and integration inventory
- Global principles patterns and risk constraints

Suggested ADO Wiki path: `/Architecture/HLA`. Confirm the path in the active ADO project before publishing.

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

### Architecture Context

Problem boundaries systems and external actors: {{architecture_context}}


### Business Drivers

Measurable drivers and linked BRs: {{business_drivers}}


### Scope

Architecture boundaries and exclusions: {{architecture_scope}}


### Architecture Principles

Principles and adopted pattern versions: {{architecture_principles}}


### Requirements Traceability

| BR FR AC and NFR | Impacted views and ADRs | Stories tests and evidence |
| --- | --- | --- |
| {{source_requirements}} | {{views_adrs}} | {{stories_tests_evidence}} |


### As-Is Architecture

Current landscape and constraints: {{baseline_landscape}}


### Transition Architecture

Migration increments coexistence and rollback: {{transition_architecture}}


### Target Architecture

Intended end state and success criteria: {{target_architecture}}


### Business Architecture

| State and requirement links | Capabilities processes and actors | eTOM mapping and review |
| --- | --- | --- |
| {{business_state_links}} | {{capabilities_processes}} | {{etom_review}} |


### Information Architecture

| State and requirement links | SID entities flows and owners | Lifecycle and privacy |
| --- | --- | --- |
| {{information_state_links}} | {{sid_flows_owners}} | {{lifecycle_privacy}} |


### Application and Integration Architecture

| View state and FR links | Services APIs events and owners | Compatibility and failure handling |
| --- | --- | --- |
| {{app_integration_state}} | {{services_apis_events}} | {{compatibility_failure}} |


### Technology and Deployment Architecture

| View state and NFR links | Compute data network and topology | Capacity recovery and environments |
| --- | --- | --- |
| {{tech_deploy_state}} | {{runtime_topology}} | {{capacity_recovery_env}} |


### Security and Technology Notes

| Security state and source | Trust identity and threats | Controls evidence and residual risk |
| --- | --- | --- |
| {{security_state_links}} | {{identity_threats}} | {{controls_risk}} |


### Operations Architecture

| State and SLO links | Monitoring support and ownership | Incident recovery and evidence |
| --- | --- | --- |
| {{operations_state_links}} | {{support_observability}} | {{incident_recovery}} |


### Risks, Assumptions, Issues, Dependencies

| RAID ID and description | Impact owner and mitigation | Decision expiry and evidence |
| --- | --- | --- |
| {{raid_description}} | {{impact_mitigation_owner}} | {{raid_decision_evidence}} |


### Architecture Decisions / ADRs

Decision register and canonical ADR links: {{adr_register}}


### Approval Section

Reviewed basis and architecture decision: {{hla_approval_basis}}

Conditions and residual risks: {{hla_conditions}}


### View state coverage register

Recommended extension to the current workbench outline.

| View | Baseline transition target | Source revision and reviewer |
| --- | --- | --- |
| Business | {{states_or_na}} | {{source_revision_reviewer}} |
| Information | {{states_or_na}} | {{source_revision_reviewer}} |
| Application | {{states_or_na}} | {{source_revision_reviewer}} |
| Integration | {{states_or_na}} | {{source_revision_reviewer}} |
| Security | {{states_or_na}} | {{source_revision_reviewer}} |
| Technology | {{states_or_na}} | {{source_revision_reviewer}} |
| Deployment | {{states_or_na}} | {{source_revision_reviewer}} |
| Operations | {{states_or_na}} | {{source_revision_reviewer}} |


## Completion review

- [ ] All applicable views have baseline, transition and target plus current source links.
- [ ] Unresolved or changed source requirements are reviewed before approval.
- [ ] ADRs explain alternatives, consequences and verification.
- [ ] Security, deployment, recovery and operational ownership are explicit.
- [ ] Diagram renders and source match the approved revision.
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

- [The Open Group TOGAF Standard](https://www.opengroup.org/togaf)
- [TM Forum Open Digital Architecture](https://www.tmforum.org/oda/about-oda/)
- [Azure DevOps Wiki Markdown guidance](https://learn.microsoft.com/en-us/azure/devops/project/wiki/markdown-guidance?view=azure-devops)

Related workbench skills:

- `hla/bmad-architecture-design`
- `hla/architecture-impact-review`
