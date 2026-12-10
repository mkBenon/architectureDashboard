import { expect, test } from "@playwright/test";

const projectRoute = "/?project=default-project&stage=standards&doc=standards-os&section=standards-library";

test.describe.configure({ mode: "serial" });

test.afterEach(async ({ page }) => {
  const role = page.getByRole("combobox", { name: "Current role" }).first();
  if (await role.count()) {
    await role.selectOption({ label: "Architect" });
  }
});

test("changing role preserves work until My work is opened", async ({ page }) => {
  await page.goto(projectRoute);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "QA Lead" });
  await expect(page.getByRole("heading", { name: "Standards Setup", exact: true })).toBeVisible();
  await page.getByRole("button", { name: "My work", exact: true }).click();
  await expect(page.getByRole("region", { name: "My work", exact: true })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Quality approval" })).toBeVisible();
  await expect(page.getByText("Next best action")).toBeVisible();
});

test("limits section approval controls to authorized roles", async ({ page }) => {
  await page.goto("/?project=default-project&stage=business&doc=brs&section=executive-summary");
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "Business Owner" });
  await page.getByRole("navigation", { name: "Workflow stages" }).getByRole("button", { name: /^Business Requirements BRS/ }).click();
  await expect(page.getByRole("button", { name: "Draft", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Approve revision", exact: true })).toHaveCount(0);
});

test("keeps QA read-only for a business owner and guides an empty QA case", async ({ page }) => {
  await page.goto("/?project=default-project&stage=quality&doc=qa-assurance&section=qa-strategy");
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "Business Owner" });
  await page.getByRole("navigation", { name: "Workflow stages" }).getByRole("button", { name: /^Quality Engineering QA/ }).click();
  await expect(page.getByText("Business Owner has read-only QA access in this stage.")).toBeVisible();
  await expect(page.getByRole("button", { name: "Generate from FRS" })).toBeDisabled();
});

test("opens contextual references as a dedicated workspace", async ({ page }) => {
  await page.goto("/?project=default-project&stage=quality&doc=qa-assurance&section=qa-strategy");
  await page.getByRole("button", { name: "References", exact: true }).click();
  await expect(page.getByRole("region", { name: "Reference materials" })).toBeVisible();
});

test("exposes Technology alongside the architecture state views", async ({ page }) => {
  await page.goto("/?project=default-project&stage=hla&doc=hla-pack&section=architecture-context");
  await page.getByRole("navigation", { name: "Workflow stages" }).getByRole("button", { name: /^High-Level Architecture Architecture/ }).click();
  await page.getByRole("button", { name: "Technology", exact: true }).click();
  await expect(page.getByRole("heading", { name: "Technology Architecture" })).toBeVisible();
});

test("shows the enriched global OKF skill catalog to standards administrators", async ({ page }) => {
  await page.goto(projectRoute);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "Admin" });
  await page.getByRole("button", { name: "Agent skills" }).click();
  await expect(page.getByRole("region", { name: "Global agent skills" })).toBeVisible();
  await expect(page.getByRole("heading", { name: "Agent Skills" })).toBeVisible();
  await expect(page.getByText("BMAD product brief elicitation", { exact: true })).toBeVisible();
  await expect(page.getByText("OpenSpec scenario and BDD verification", { exact: true })).toBeVisible();
  await expect(page.getByRole("region", { name: "Backlog and Delivery Planning skills" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Cross-cutting Testing skills" })).toBeVisible();
  await expect(page.getByRole("region", { name: "Independent Quality Assurance skills" })).toBeVisible();
  await expect(page.getByRole("button", { name: "View Derive initiative Epic" })).toBeVisible();
  await expect(page.getByRole("button", { name: "View Issue SkillVerification attestation" })).toBeVisible();
  await expect(page.getByText("OKF valid", { exact: true })).toBeVisible();
});

test("opens the complete skill and supports an editable revision", async ({ page }) => {
  let revisionPayload: Record<string, unknown> | undefined;
  await page.route("**/api/agent-skills/revisions", async (route) => {
    revisionPayload = route.request().postDataJSON() as Record<string, unknown>;
    await route.fulfill({
      body: JSON.stringify({ skill: { id: revisionPayload.id }, validation: { findings: [], valid: true } }),
      contentType: "application/json",
      status: 200,
    });
  });
  await page.goto(projectRoute);
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "Admin" });
  await page.getByRole("button", { name: "Agent skills" }).click();
  await page.getByRole("button", { name: "View BMAD product brief elicitation" }).click();

  const dialog = page.getByRole("dialog", { name: "BMAD product brief elicitation" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText("Complete instructions", { exact: true })).toBeVisible();
  await expect(dialog.getByText(/# Purpose/)).toBeVisible();
  await expect(dialog.getByText(/# Workflow/)).toBeVisible();
  await expect(dialog.getByText("bmad-product-brief", { exact: true })).toBeVisible();
  await expect(dialog.getByText("Digest", { exact: true })).toBeVisible();
  await dialog.getByText("Canonical KENTE OKF contract", { exact: true }).click();
  await expect(dialog.getByText(/apiVersion: okf\.kente\/v1/)).toBeVisible();
  await expect(dialog.getByText(/recordModelVersions: true/)).toBeVisible();

  await dialog.getByRole("button", { name: "Edit skill" }).click();
  await expect(dialog.getByLabel("Skill ID")).toBeDisabled();
  await expect(dialog.locator("select[disabled]")).toHaveValue("business");
  const instructions = dialog.getByLabel("Instructions");
  await expect(instructions).toHaveValue(/# Purpose/);
  await instructions.fill("# Purpose\n\nBrowser-tested skill revision.\n\n# Workflow\n\n1. Preserve governance.");
  await dialog.getByRole("button", { name: "Save draft" }).click();
  await expect.poll(() => revisionPayload?.body).toContain("Browser-tested skill revision");
  await expect.poll(() => revisionPayload?.owner).toBe("business-analysis");
  await expect.poll(() => revisionPayload?.kenteDomain).toBe("microservice");

  await page.keyboard.press("Escape");
  await expect(dialog).toHaveCount(0);
});

test("shows BMAD and OpenSpec as the active FRS method stack", async ({ page }) => {
  await page.goto("/?project=default-project&stage=business&doc=frs&section=acceptance");
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "Functional Analyst" });
  await page.getByRole("button", { name: "Conversation", exact: true }).click();
  await expect(page.getByText("BMAD + OpenSpec", { exact: true })).toBeVisible();
  await page.locator("details.agent-tools-drawer").evaluate((details: HTMLDetailsElement) => { details.open = true; });
  await expect(page.getByText("BMAD functional requirements discipline", { exact: true })).toBeVisible();
  await expect(page.getByText("OpenSpec functional and API delta", { exact: true })).toBeVisible();
});

test("uses OpenSpec guided workflows in the QA assistant", async ({ page }) => {
  await page.goto("/?project=default-project&stage=quality&doc=qa-assurance&section=test-cases");
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption({ label: "Quality Engineer" });
  await page.getByRole("button", { name: "Conversation", exact: true }).click();
  await expect(page.getByText("OpenSpec", { exact: true }).first()).toBeVisible();
  await page.locator("details.agent-tools-drawer").evaluate((details: HTMLDetailsElement) => { details.open = true; });
  await expect(page.getByText("Scenario Coverage", { exact: true })).toBeVisible();
  await expect(page.getByText("Change Verification", { exact: true })).toBeVisible();
  await expect(page.getByText(/OpenSpec · Planning/)).toBeVisible();
  await expect(page.getByText("BMad Test Architect", { exact: true })).toHaveCount(0);
});
