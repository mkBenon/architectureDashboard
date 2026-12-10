import assert from "node:assert/strict";
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import test from "node:test";
import { documentsSeed } from "../server/seed.ts";

const root = fileURLToPath(new URL("../", import.meta.url));
const pack = path.join(root, "templates/kente-sdlc/v1");
const catalogue = JSON.parse(fs.readFileSync(path.join(pack, "catalogue.json"), "utf8"));
const text = (item) => fs.readFileSync(path.join(pack, item.files.markdown), "utf8");

test("lifecycle pack has twenty proposed templates across eight stages and a separate fictional example", () => {
  assert.equal(catalogue.templates.length, 20);
  assert.equal(catalogue.examples.length, 1);
  assert.equal(new Set(catalogue.templates.map(item => item.stage)).size, 8);
  assert.equal(catalogue.status, "proposed");
  for (const item of catalogue.templates) {
    assert.ok(item.owner && item.reviewer && item.approver && item.version);
    assert.ok(item.requiredInputs.length);
    assert.ok(item.files.word.endsWith(".docx"));
    assert.ok(fs.statSync(path.join(pack, item.files.word)).size < 50 * 1024 * 1024);
    assert.ok(text(item).includes("Not an official MTN standard"));
    if (["solution-design", "execution", "delivery", "feedback"].includes(item.stage)) {
      assert.equal(item.workspaceAvailability, "lifecycle-asset");
    }
  }
});

test("template mappings preserve all current document section IDs and exact titles", () => {
  const mapped = new Set();
  for (const item of catalogue.templates) {
    for (const mapping of item.sectionMappings) {
      const document = documentsSeed.find(doc => doc.id === mapping.documentId);
      assert.ok(document, mapping.documentId);
      assert.equal(document.sections.find(section => section.id === mapping.sectionId)?.title, mapping.title);
      assert.ok(text(item).includes(`### ${mapping.title}\n`));
      mapped.add(`${mapping.documentId}:${mapping.sectionId}`);
    }
    for (const id of item.relatedWorkbenchDocumentIds) assert.ok(documentsSeed.some(doc => doc.id === id));
  }
  for (const document of documentsSeed) {
    for (const section of document.sections) assert.ok(mapped.has(`${document.id}:${section.id}`), `${document.id}:${section.id}`);
  }
});

test("template skill links resolve locally and generation does not masquerade as execution or activation", () => {
  for (const item of catalogue.templates) {
    for (const skill of item.skillRefs) assert.ok(fs.existsSync(path.join(root, "agent-knowledge/skills", `${skill}.md`)), skill);
    assert.ok(text(item).includes("## Approval history"));
    assert.ok(text(item).includes("{{decision_revision_at}}"));
  }
  assert.ok(text(catalogue.templates.find(item => item.slug === "standards-baseline")).includes("does not activate backend gates"));
  const example = text(catalogue.examples[0]);
  assert.ok(example.includes("No tests were executed"));
  assert.ok(example.includes("no release is authorized"));
  for (const id of ["BR-001", "FR-001", "AC-001", "ADR-001", "EPIC-001", "FEAT-001", "STORY-001", "TASK-001", "TC-001", "REL-001"]) assert.ok(example.includes(id));
});

test("API template includes valid fixture JSON, four default outcomes and governed variance", () => {
  const markdown = text(catalogue.templates.find(item => item.slug === "api-contract"));
  const fixture = JSON.parse(markdown.match(/```json\n([\s\S]+?)\n```/)[1]);
  assert.equal(fixture.expectedStatus, 200);
  assert.ok(Array.isArray(fixture.assertions.responseContains));
  for (const status of [200, 201, 400, 401]) assert.ok(markdown.includes(`| ${status} |`));
  assert.ok(markdown.toLowerCase().includes("enable only outcomes supported"));
  assert.ok(markdown.includes("Uploading evidence is not risk acceptance"));
});
