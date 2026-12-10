import assert from "node:assert/strict";
import test from "node:test";
import { mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { reviewParagraphs } from "../src/change-review.js";
import { applyProposedAction, createChatSession, createDatabase, createProject, getSection, insertProposedAction, listDocuments, patchSection } from "../server/db.js";

test("review separates changed paragraphs from leading and trailing context", () => {
  assert.deepEqual(reviewParagraphs(["Header", "Before", "Footer"], ["Header", "After", "Footer"]), [
    { kind: "unchanged", text: "Header" }, { kind: "removed", text: "Before" },
    { kind: "added", text: "After" }, { kind: "unchanged", text: "Footer" },
  ]);
  assert.deepEqual(reviewParagraphs([], ["new"]), [{ kind: "added", text: "new" }]);
  assert.deepEqual(reviewParagraphs(["old"], []), [{ kind: "removed", text: "old" }]);
  assert.deepEqual(reviewParagraphs(["same"], ["same"]), [{ kind: "unchanged", text: "same" }]);
});

test("review cannot replace a newer saved revision", t => {
  const dir = mkdtempSync(join(tmpdir(), "kente-change-workspace-"));
  const db = createDatabase("file:" + join(dir, "test.sqlite"));
  t.after(() => { db.close(); rmSync(dir, { recursive: true, force: true }); });
  const projectId = String(createProject(db, "Change workspace test").id);
  const doc = listDocuments(db, projectId).find(document => document.type === "BRS")!;
  const choice = doc.sections[0];
  const reviewed = getSection(db, doc.id, choice.id);
  const session = createChatSession(db, { projectId, documentId: doc.id, sectionId: choice.id, stageKey: "business" });
  const proposal = insertProposedAction(db, {
    projectId, sessionId: String(session.id), type: "replace_section_body",
    title: "Update bundle confirmation", rationale: "Clarify the purchase outcome.",
    payload: { documentId: doc.id, sectionId: choice.id, body: ["Customers receive an explicit confirmation immediately after completing a bundle purchase."] },
  });
  const newer = patchSection(db, doc.id, choice.id, ["A separate reviewer added new text after the diff was opened."], "Admin");
  assert.throws(() => applyProposedAction(db, proposal.id, "Admin", { expectedReviewRevision: reviewed.revision }), /changed since you reviewed/);
  assert.deepEqual(getSection(db, doc.id, choice.id).body, newer.body);
  const result = applyProposedAction(db, proposal.id, "Admin", { expectedReviewRevision: newer.revision });
  assert.equal(result.action.status, "applied");
});
