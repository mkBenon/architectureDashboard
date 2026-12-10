import { expect, test } from "@playwright/test";

const businessRoute = "/?project=default-project&stage=business&doc=brs&section=exec-summary";

test.use({ reducedMotion: "reduce" });

test("search opens real workbench actions and navigates to references", async ({ page }) => {
  await page.goto(businessRoute);
  await page.getByRole("button", { name: "Search workbench actions", exact: true }).click();
  const launcher = page.getByRole("dialog", { name: "Command launcher" });
  await expect(launcher).toBeVisible();
  await launcher.getByRole("textbox", { name: "Search workbench actions" }).fill("references");
  await launcher.getByRole("button", { name: /Open references/ }).click();
  await expect(page.getByRole("region", { name: "Reference materials" })).toBeVisible();
  await expect(page.getByRole("navigation", { name: "Workspace utilities" })
    .getByRole("button", { name: "References", exact: true })).toHaveAttribute("aria-current", "page");
  await page.keyboard.press("Control+k");
  await expect(launcher).toBeVisible();
  await page.keyboard.press("Escape");
  await expect(launcher).toHaveCount(0);
});

test("create opens the existing project manager without creating a project", async ({ page }) => {
  await page.goto(businessRoute);
  await page.getByRole("button", { name: "Create project", exact: true }).click();
  await expect(page.getByRole("dialog", { name: "Project switcher" })).toBeVisible();
  await expect(page.getByRole("listbox", { name: "Local projects" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "New local project name" })).toBeFocused();
});

test("focus mode retains project context and the chat controls", async ({ page }) => {
  await page.setViewportSize({ width: 1024, height: 768 });
  await page.goto(businessRoute);
  const project = page.locator(".project-context-button");
  await expect(project).toContainText("Project:");
  await page.getByRole("button", { name: "Enter focus mode", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Workbench navigation" })).toBeHidden();
  await expect(project).toBeVisible();
  await expect(page.getByRole("button", { name: "Upload documents", exact: true })).toBeVisible();
  await expect(page.getByRole("button", { name: "Send message", exact: true })).toBeVisible();
  const columns = await page.locator(".app-shell").evaluate((element) => getComputedStyle(element).gridTemplateColumns);
  expect(columns.split(" ")).toHaveLength(1);
  await page.getByRole("button", { name: "Exit focus mode", exact: true }).click();
  await expect(page.getByRole("complementary", { name: "Workbench navigation" })).toBeVisible();
});

for (const stage of [
  { name: "Standards Setup", query: "stage=standards&doc=standards-os&section=standards-library" },
  { name: "Business Requirements", query: "stage=business&doc=brs&section=exec-summary" },
  { name: "High-Level Architecture", query: "stage=hla&doc=hla-pack&section=architecture-context" },
  { name: "Quality Engineering", query: "stage=quality&doc=qa-assurance&section=qa-strategy" },
]) {
  test(`${stage.name} keeps the stage, project and working surface visible`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 1600, height: 1000 });
    const errors: string[] = [];
    page.on("pageerror", (error) => errors.push(error.message));
    await page.goto(`/?project=default-project&${stage.query}`);
    await expect(page.getByRole("heading", { name: stage.name, exact: true })).toBeVisible();
    await expect(page.locator(".project-context-button")).toBeVisible();
    await expect(page.getByRole("region", { name: "Document review workspace" })).toBeVisible();
    if (stage.name === "Quality Engineering") {
      await expect(page.getByRole("tablist", { name: "QA workbench tabs" })).toBeVisible();
      await page.getByRole("tab", { name: "Runs & Evidence", exact: true }).click();
      await expect(page.getByRole("tab", { name: "Runs & Evidence", exact: true })).toHaveAttribute("aria-selected", "true");
    }
    await page.screenshot({ path: testInfo.outputPath("stage-light.png") });
    await page.getByRole("button", { name: "Switch to dark mode" }).click();
    await expect(page.locator(".app-shell")).toHaveAttribute("data-theme", "dark");
    await expect(page.locator(".theme-toggle")).toHaveCSS("color", "rgb(238, 238, 238)");
    await page.screenshot({ path: testInfo.outputPath("stage-dark.png") });
    expect(errors).toEqual([]);
  });
}

for (const width of [390, 800, 1024, 1600]) {
  test(`canvas and composer use the available width at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(businessRoute);
    await expect(page.getByRole("region", { name: "Document review workspace" })).toBeVisible();
    const composer = await page.getByRole("region", { name: "Persistent stage assistant" }).boundingBox();
    expect(composer).not.toBeNull();
    expect(composer!.width).toBeGreaterThan(width <= 900 ? width - 40 : width * 0.6);
    expect(composer!.y + composer!.height).toBeLessThanOrEqual(901);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth > innerWidth);
    expect(overflow).toBe(false);
    if (width <= 900) {
      await expect(page.getByRole("region", { name: "Compact workbench navigation" })).toBeVisible();
      await page.getByRole("combobox", { name: "Stage", exact: true }).selectOption("quality");
      await expect(page.getByRole("heading", { name: "Quality Engineering", exact: true })).toBeVisible();
      await expect(page.getByRole("tablist", { name: "QA workbench tabs" })).toBeVisible();
    }
    await page.screenshot({ path: testInfo.outputPath(`responsive-${width}.png`) });
  });
}

test("inspector remains accessible beside the document", async ({ page }) => {
  await page.setViewportSize({ width: 1600, height: 1000 });
  await page.goto(businessRoute);
  await page.getByRole("button", { name: "Show inspector", exact: true }).click();
  await expect(page.getByRole("button", { name: "Hide inspector", exact: true })).toHaveAttribute("aria-expanded", "true");
  const grid = page.locator(".document-grid");
  await expect(grid).toBeVisible();
  await expect.poll(() => grid.evaluate(element => {
    const columns = Array.from(element.children).map(child => child.getBoundingClientRect()).filter(rect => rect.width > 0 && rect.height > 0);
    return new Set(columns.map(rect => Math.round(rect.left))).size;
  })).toBe(3);
  await expect(page.getByRole("tab", { name: /References/ }).first()).toBeVisible();
});

for (const width of [390, 800, 1280]) {
  test(`chat preserves the document and compact section navigation at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto(`${businessRoute}&view=assistant`);
    const section = page.getByRole("combobox", { name: "Selected document section", exact: true });
    await expect(section).toBeVisible();
    await section.selectOption({ label: "Business Objectives · Reviewed" });
    await expect(page.getByRole("heading", { name: "Business Objectives", exact: true })).toBeVisible();
    await expect(page.getByRole("region", { name: "Document review workspace", exact: true })).toBeVisible();
    await expect(page.getByRole("complementary", { name: "Stage assistant workspace", exact: true })).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth > innerWidth)).toBe(false);
    if (width === 1280) {
      const canvas = await page.locator(".document-canvas").boundingBox(), assistant = await page.getByRole("complementary", { name: "Stage assistant workspace", exact: true }).boundingBox();
      expect(canvas!.width).toBeGreaterThan(550);
      expect(canvas!.x + canvas!.width).toBeLessThanOrEqual(assistant!.x);
    }
    await page.screenshot({ path: testInfo.outputPath(`chat-document-${width}.png`) });
  });
}
