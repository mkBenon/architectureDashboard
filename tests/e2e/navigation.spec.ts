import { expect, test } from "@playwright/test";

test.use({ reducedMotion: "reduce" });

const artifacts = [
  { name: "Standards", stage: "standards", doc: "standards-os", section: "standards-library" },
  { name: "BRS", stage: "business", doc: "brs", section: "exec-summary" },
  { name: "FRS", stage: "business", doc: "frs", section: "overview" },
  { name: "API", stage: "business", doc: "api-contracts", section: "api-contract-library", toggle: "Contract specification" },
  { name: "HLA", stage: "hla", doc: "hla-pack", section: "context" },
  { name: "QA", stage: "quality", doc: "qa-assurance", section: "qa-strategy", toggle: "Strategy & documents" },
];

for (const artifact of artifacts) {
  for (const view of ["document", "assistant"]) {
    const widths = artifact.name === "BRS" ? [390, 800, 1280, 1600] : [1280];
    for (const width of widths) {
      test(`${artifact.name} scrolls both directions and changes section in ${view} at ${width}px`, async ({ page }, testInfo) => {
        await page.setViewportSize({ width, height: 900 });
        await page.route("**/api/projects/default-project/workbench", async route => {
          const response = await route.fetch();
          const snapshot = await response.json();
          const doc = snapshot.documents.find((item: { id: string }) => item.id === artifact.doc);
          const section = doc.sections.find((item: { id: string }) => item.id === artifact.section);
          section.body = Array.from({ length: 32 }, (_, index) => `Scroll paragraph ${index + 1}. ${"Customers review the price and confirm their bundle purchase before payment is collected. ".repeat(3)}`);
          await route.fulfill({ response, json: snapshot });
        });
        await page.goto(`/?project=default-project&stage=${artifact.stage}&doc=${artifact.doc}&section=${artifact.section}&view=${view}`);
        if (artifact.toggle) await page.getByRole("button", { name: artifact.toggle, exact: true }).click();
        const workspace = page.getByRole("region", { name: "Document review workspace", exact: true });
        const paragraph = page.getByText(/^Scroll paragraph 1\./);
        await expect(paragraph).toBeVisible();
        const canvas = page.locator(".document-canvas");
        // Wheel over content, then over the workspace edge. Both must reach the same document.
        await paragraph.scrollIntoViewIfNeeded();
        const canvasBox = await canvas.boundingBox();
        await page.mouse.move(canvasBox!.x + canvasBox!.width / 2, Math.min(650, canvasBox!.y + 200));
        const position = () => workspace.evaluate(element => window.innerWidth <= 900 ? window.scrollY : element.scrollTop);
        const before = await position();
        await page.mouse.wheel(0, 700);
        await expect.poll(position).toBeGreaterThan(before + 100);
        const box = await workspace.boundingBox();
        await page.mouse.move(box!.x + 5, 500);
        const middle = await position();
        await page.mouse.wheel(0, 700);
        await expect.poll(position).toBeGreaterThan(middle + 100);
        const lastParagraph = page.getByText(/^Scroll paragraph 32\./);
        const lastBox = await lastParagraph.boundingBox();
        await page.mouse.wheel(0, Math.max(0, lastBox!.y + lastBox!.height - 700));
        await expect(lastParagraph).toBeInViewport();
        await page.mouse.wheel(0, -(await position()) - 1000);
        await expect.poll(position).toBeLessThan(middle);

        const picker = page.getByRole("combobox", { name: "Selected document section", exact: true });
        let nextTitle: string;
        if (await picker.isVisible()) {
          const options = await picker.locator("option").allTextContents();
          nextTitle = options[1].split(" · ")[0];
          await picker.selectOption({ index: 1 });
        } else {
          const next = page.getByRole("navigation", { name: "Document outline" }).getByRole("button").nth(1);
          nextTitle = (await next.locator("span").first().innerText()).trim();
          await next.click();
        }
        await expect(page.getByRole("heading", { name: nextTitle, exact: true })).toBeInViewport();
        expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
        if (artifact.name === "BRS") await page.screenshot({ path: testInfo.outputPath("section-navigation.png") });
      });
    }
  }
}

test("empty section templates explain setup and open the global library without importing", async ({ page, request }, testInfo) => {
  const before = (await (await request.get("/api/templates")).json()).templates.length;
  await page.route("**/api/templates?**", route => route.fulfill({ json: { templates: [] } }));
  await page.goto("/?project=default-project&stage=business&doc=brs&section=exec-summary");
  await page.getByRole("combobox", { name: "Current role" }).first().selectOption("Business Owner");
  await expect(page.locator(".template-control")).toContainText("Setup needed");
  await page.locator(".template-control").click();
  const dialog = page.getByRole("dialog", { name: "Section template", exact: true });
  await expect(dialog.getByText("No compatible templates have been imported for this section.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: "Use template", exact: true })).toBeDisabled();
  await page.screenshot({ path: testInfo.outputPath("template-setup.png") });
  await dialog.getByRole("button", { name: "Open template library", exact: true }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole("region", { name: "Managed template library" })).toBeVisible();
  await expect(page).toHaveURL(/section=templates/);
  expect((await (await request.get("/api/templates")).json()).templates.length).toBe(before);
  await page.goBack();
  await expect(page.getByRole("heading", { name: "Business Requirements Specification", exact: true })).toBeVisible();
});

test("a template lookup failure is shown as an error and can recover", async ({ page }) => {
  await page.route("**/api/templates?**", route => route.fulfill({ status: 503, json: { error: "Template library is temporarily unavailable." } }));
  await page.goto("/?project=default-project&stage=business&doc=brs&section=exec-summary");
  await expect(page.locator(".template-control")).toContainText("Unavailable");
  await page.locator(".template-control").click();
  const dialog = page.getByRole("dialog", { name: "Section template", exact: true });
  await expect(dialog.getByRole("alert")).toHaveText("Template library is temporarily unavailable.");
  await expect(dialog.getByText("No compatible templates have been imported for this section.")).toHaveCount(0);
  await page.keyboard.press("Escape");
  await page.unroute("**/api/templates?**");
  await page.locator(".template-control").click();
  await expect(dialog.getByRole("alert")).toHaveCount(0);
  await expect(page.locator(".template-control")).not.toContainText(/Unavailable|Loading/);
});

test("draft templates are discoverable without being selectable before approval", async ({ page, request }) => {
  const pack = await (await request.post("/api/template-packs/kente-v1/import-preview", { headers: { "x-workbench-role": "Admin" }, data: {} })).json();
  const definition = pack.templates.find((item: { id: string }) => item.id === "KENTE-TPL-03");
  await page.route("**/api/templates?**", route => route.fulfill({ json: { templates: [{ id: "preview-draft", templateId: definition.id, title: definition.title, version: definition.version, status: "draft", definition }] } }));
  await page.goto("/?project=default-project&stage=business&doc=brs&section=exec-summary");
  await page.locator(".template-control").click();
  const dialog = page.getByRole("dialog", { name: "Section template", exact: true });
  await expect(dialog.getByText("Compatible templates are awaiting Admin approval.")).toBeVisible();
  await expect(dialog.getByRole("button", { name: /Business Requirements Specification.*Draft/ })).toBeVisible();
  await expect(dialog.getByLabel("Approved template", { exact: true })).toBeDisabled();
  await expect(dialog.getByRole("button", { name: "Use template", exact: true })).toBeDisabled();
});

test("keyboard scrolling works with the inspector open", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 768 });
  await page.goto("/?project=default-project&stage=business&doc=brs&section=exec-summary");
  await page.getByRole("button", { name: "Show inspector", exact: true }).click();
  const workspace = page.getByRole("region", { name: "Document review workspace", exact: true });
  await workspace.focus();
  await page.keyboard.press("PageDown");
  await expect.poll(() => workspace.evaluate(element => element.scrollTop)).toBeGreaterThan(100);
  await page.keyboard.press("Home");
  await expect.poll(() => workspace.evaluate(element => element.scrollTop)).toBe(0);
});
