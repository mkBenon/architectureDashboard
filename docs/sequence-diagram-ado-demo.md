# Sequence Diagram To Mock ADO Wiki Demo

This demo shows a governed agent-created PlantUML sequence diagram being applied to the Architecture Workbench and posted to a mock Azure DevOps Wiki target.

No live Azure DevOps content is created when `ADO_MOCK_MODE=true`.

## Start The Demo

Use an isolated database:

```bash
DATABASE_URL=file:./tmp/sequence-demo.sqlite \
ADO_MOCK_MODE=true \
PLANTUML_MOCK_RENDER=true \
ADO_PAT=mock-token \
API_PORT=5174 \
npm run dev:api
```

In another terminal:

```bash
npm run dev:web
```

Open `http://localhost:5173`.

## Demo Flow

1. Use the seeded default project, `Requirements-to-Architecture Control Room`.
2. Go to `Stage 3 High-Level Architecture`.
3. Select `Architecture Decisions / ADRs`.
4. Send this agent prompt:

```text
Create a PlantUML sequence diagram for bundle purchase showing Customer, Mobile App, API Gateway, Product Catalog, Order Service, Billing, Notification Service, and ADO Wiki traceability. Include success and failure paths.
```

5. Review the pending visual proposal and click `Apply`.
6. On the new visual card, click `Render`.
7. Mark the section `Approved`.
8. Click `Post section to ADO`.

## Expected Result

- The agent creates a pending `add_section_visuals` proposal.
- Apply adds a PlantUML sequence diagram to the section.
- Render creates a local mock SVG and marks the visual `rendered`.
- Posting the approved section uses the mock ADO publisher.
- The section receives posted sync metadata and the visual shows ADO attachment status.
- The success message points to a mock ADO Wiki URL under `https://dev.azure.com/mock-workbench/...`.

## Reset

Stop the API and frontend, then remove the isolated database:

```bash
rm -f ./tmp/sequence-demo.sqlite
```
