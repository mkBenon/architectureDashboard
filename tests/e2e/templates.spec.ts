import { expect, test, type APIRequestContext } from "@playwright/test";

async function importPack(request: APIRequestContext) {
  const response = await request.post("/api/template-packs/kente-v1/import", { headers: { "x-workbench-role": "Admin" }, data: {} });
  expect(response.ok()).toBeTruthy();
  return (await response.json()).templates as Array<{ id: string; templateId: string; status: string; definition: { requiredInputs: string[] } }>;
}

for (const width of [390, 800]) {
  test(`template review remains usable in light and dark mode at ${width}px`, async ({ page, request }, testInfo) => {
    const templates = await importPack(request);
    const template = templates.find(template => template.templateId === "KENTE-TPL-03")!;
    await request.post(`/api/templates/${template.id}/approve`, { headers: { "x-workbench-role": "Admin" }, data: {} });
    await page.setViewportSize({ width, height: 900 });
    await page.goto("/?project=default-project&stage=business&doc=brs&section=exec-summary");
    await page.locator(".template-control").click();
    const dialog = page.getByRole("dialog", { name: "Section template", exact: true });
    await dialog.getByLabel("Approved template", { exact: true }).selectOption(template.id);
    await expect(dialog.getByRole("button", { name: "Use template", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    expect(await dialog.evaluate(element => element.scrollWidth > element.clientWidth)).toBe(false);
    await page.screenshot({ path: testInfo.outputPath("template-review-light.png") });
    await dialog.press("Escape");
    await expect(dialog).toBeHidden();
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await page.locator(".template-control").click();
    await expect(dialog.getByRole("button", { name: "Use template", exact: true })).toBeVisible();
    await page.screenshot({ path: testInfo.outputPath("template-review-dark.png") });
  });
}

test("Admin reviews the pack, imports drafts, views full content and approves one version", async ({ page, request }) => {
  await page.goto("/?project=default-project&stage=standards&doc=standards-os&section=templates");
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Admin");
  await page.getByRole("button", { name: "Import KENTE pack", exact: true }).click();
  const dialog = page.getByRole("dialog", { name: "Review KENTE pack import" });
  await expect(dialog).toBeVisible();
  await expect(dialog.locator(".template-import-list > div")).toHaveCount(20);
  await expect(dialog.getByText(/fictional worked example/)).toBeVisible();
  await dialog.getByRole("button", { name: "Import as drafts", exact: true }).click();
  await expect(dialog).toBeHidden();
  const imported = (await (await request.get("/api/templates")).json()).templates as Array<{ templateId: string; title: string; status: string }>;
  const target = imported.find(item => item.status === "draft" && item.templateId !== "KENTE-TPL-02")!;
  const library = page.getByRole("region", { name: "Managed template library" });
  const row = library.locator("article").filter({ hasText: target.templateId });
  await row.getByRole("button", { name: target.title, exact: true }).click();
  const full = page.getByRole("dialog", { name: target.title, exact: true });
  await expect(full.locator("pre")).toContainText("Approval history");
  await expect(full.getByRole("link", { name: "Word", exact: true })).toBeVisible();
  await full.getByRole("button", { name: "Close dialog" }).click();
  await row.getByRole("button", { name: "Approve version" }).click();
  await expect(row).toContainText("approved");
  const templates = (await (await request.get("/api/templates")).json()).templates;
  expect(templates).toHaveLength(20);
  expect(templates.find((item: { templateId: string }) => item.templateId === "KENTE-TPL-02").category).toBe("patterns");
});

for (const item of [
  { type: "BRS", stage: "business", templateId: "KENTE-TPL-03", role: "Business Owner" },
  { type: "FRS", stage: "business", templateId: "KENTE-TPL-04", role: "Functional Analyst" },
  { type: "API Contracts", stage: "business", templateId: "KENTE-TPL-05", role: "Functional Analyst" },
  { type: "HLA", stage: "hla", templateId: "KENTE-TPL-07", role: "Architect" },
  { type: "QA", stage: "quality", templateId: "KENTE-TPL-11", role: "Quality Engineer" },
]) {
  test(`${item.type} specialist previews, pins and applies an evidence-led template without auto-approval`, async ({ page, request }, testInfo) => {
    const templates = await importPack(request);
    const template = templates.find(template => template.templateId === item.templateId)!;
    await request.post(`/api/templates/${template.id}/approve`, { headers: { "x-workbench-role": "Admin" }, data: {} });
    const { project } = await (await request.post("/api/projects", { data: { name: `${item.type} guided template ${Date.now()}` } })).json();
    const snapshot = await (await request.get(`/api/projects/${project.id}/workbench`)).json();
    const doc = snapshot.documents.find((doc: { type: string; stageKey: string }) => item.stage === "hla" ? doc.stageKey === "hla" : item.stage === "quality" ? doc.stageKey === "quality" : doc.type === item.type);
    const section = doc.sections[0];
    await page.goto(`/?project=${project.id}&stage=${item.stage}&doc=${encodeURIComponent(doc.id)}&section=${section.id}`);
    await page.getByRole("combobox", { name: "Current role" }).first().selectOption(item.role);
    await page.locator(".template-control").click();
    const dialog = page.getByRole("dialog", { name: "Section template", exact: true });
    await dialog.getByLabel("Approved template", { exact: true }).selectOption(template.id);
    await expect(dialog.getByRole("heading", { name: "Required inputs", exact: true })).toBeVisible();
    const fact = `The ${item.type} scope covers bundle purchase with price display and explicit customer confirmation.`;
    await dialog.getByLabel(template.definition.requiredInputs[0], { exact: true }).fill(fact);
    await dialog.getByLabel("Source evidence or revisions", { exact: true }).fill("Business owner workshop revision 2");
    const before = await (await request.get(`/api/projects/${project.id}/workbench`)).json();
    expect(before.documents.find((entry: { id: string }) => entry.id === doc.id).sections[0].body).toEqual([]);
    await dialog.getByRole("button", { name: "Use template", exact: true }).click();
    await expect(dialog).toBeHidden();
    await expect(page.locator(".apply-proposal-button").first()).toBeVisible();
    await expect(page.locator(".template-source-badge").first()).toContainText(item.templateId);
    const unmodified = await (await request.get(`/api/projects/${project.id}/workbench`)).json();
    expect(unmodified.documents.find((entry: { id: string }) => entry.id === doc.id).sections[0].body).toEqual([]);
    await page.screenshot({ path: testInfo.outputPath("template-proposal.png") });
    await page.locator(".apply-proposal-button").first().click();
    await expect.poll(async () => (await (await request.get(`/api/projects/${project.id}/workbench`)).json()).documents.find((entry: { id: string }) => entry.id === doc.id).sections[0].body).toEqual([fact]);
    await page.reload();
    await expect(page.locator(".template-control")).toContainText(item.templateId);
    const saved = await (await request.get(`/api/projects/${project.id}/workbench`)).json();
    expect(saved.documents.find((entry: { id: string }) => entry.id === doc.id).sections[0].status).not.toBe("Approved");
    const other = await (await request.post("/api/projects", { data: { name: "Separate empty project" } })).json();
    const otherDoc = `${other.project.id}::${doc.id.split("::").pop()}`;
    const isolated = await (await request.get(`/api/templates?documentId=${encodeURIComponent(otherDoc)}&sectionId=${section.id}`)).json();
    expect(isolated.selection).toBeUndefined();
  });
}
