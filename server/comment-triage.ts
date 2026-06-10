import {
  buildChatContext,
  createAuditEvent,
  getChatSession,
  HttpError,
  getProposedAction,
  insertChatMessage,
  insertProposedAction,
  markWebhookCommentTriaged,
  type WorkbenchDb,
} from "./db.js";
import { generateAssistantText } from "./openai-service.js";
import type { ProposedAction, StageKey } from "./types.js";

export async function triageWebhookCommentAction(
  db: WorkbenchDb,
  actionId: string,
  actorRole = "Functional Analyst",
): Promise<{ action: ProposedAction; generatedAction: ProposedAction }> {
  const action = getProposedAction(db, actionId);
  if (action.status !== "pending") {
    throw new HttpError(409, "Action is no longer pending.");
  }
  if (action.type !== "triage_webhook_comment") {
    throw new HttpError(400, "Action is not a webhook comment triage action.");
  }

  const session = getChatSession(db, String(action.sessionId));
  const projectId = String(action.projectId);
  const documentId =
    action.payload.documentId ??
    action.payload.targetDocumentId ??
    (typeof session.document_id === "string" ? session.document_id : undefined);
  const sectionId =
    action.payload.sectionId ??
    action.payload.targetSectionId ??
    (typeof session.section_id === "string" ? session.section_id : undefined);
  const comment = action.payload.comment ?? action.payload.webhookSource?.comment;

  if (!documentId || !sectionId) {
    throw new HttpError(400, "Webhook comment triage action is missing documentId or sectionId.");
  }
  if (!comment?.trim()) {
    throw new HttpError(400, "Webhook comment triage action is missing comment text.");
  }

  const prompt = buildWebhookCommentTriagePrompt(action, comment);
  const context = buildChatContext(db, {
    activeStage: normalizeStageKey(session.stage_key),
    currentDocumentId: documentId,
    currentRole: actorRole,
    pendingProposal: {
      text: comment,
      title: action.title,
      type: action.type,
    },
    projectId,
    selectedSectionId: sectionId,
  });

  insertChatMessage(db, {
    role: "user",
    sessionId: String(action.sessionId),
    text: prompt,
  });
  const result = await generateAssistantText(db, prompt, context);
  const assistantMessage = insertChatMessage(db, {
    role: "assistant",
    sessionId: String(action.sessionId),
    text: result.text,
  });

  const triagedAt = new Date().toISOString();
  const generatedAction = insertProposedAction(db, {
    messageId: assistantMessage.id,
    payload: {
      ...result.action.payload,
      commentInteraction: {
        status: "triaged",
        triagedAt,
        triagedByRole: actorRole,
      },
      documentId: result.action.payload.documentId ?? documentId,
      sectionId: result.action.payload.sectionId ?? sectionId,
      targetDocumentId: result.action.payload.targetDocumentId ?? documentId,
      targetSectionId: result.action.payload.targetSectionId ?? sectionId,
      webhookSource: action.payload.webhookSource,
    },
    projectId,
    rationale: `${result.action.rationale} Drafted after human triage of an ADO comment.`,
    sessionId: String(action.sessionId),
    title: result.action.title,
    type: result.action.type,
  });
  const triagedAction = markWebhookCommentTriaged(db, action.id, {
    actorRole,
    generatedActionId: generatedAction.id,
    triagedAt,
  });
  createAuditEvent(db, {
    action: "workflow.proposal_created",
    actorRole,
    details: {
      actionIds: [generatedAction.id],
      sourceActionId: action.id,
      source: "webhook_comment_triage",
      webhookSource: action.payload.webhookSource,
    },
    projectId,
    targetId: generatedAction.id,
    targetType: "proposed_action",
  });

  return { action: triagedAction, generatedAction };
}

function buildWebhookCommentTriagePrompt(action: ProposedAction, comment: string) {
  const source = action.payload.webhookSource;
  return [
    "Append a concise document-ready governance note for the selected workbench section based on this Azure DevOps comment.",
    "Do not approve architecture gates, mark decisions approved, or imply QA sign-off has happened.",
    "Keep the output suitable for human review as a pending proposal.",
    `Source comment: ${comment}`,
    source?.workItemId ? `ADO work item: ${source.workItemType ?? "Work item"} #${source.workItemId}` : undefined,
    source?.workItemTitle ? `Work item title: ${source.workItemTitle}` : undefined,
    source?.workItemState ? `Work item state: ${source.workItemState}` : undefined,
    source?.reason ? `Routing reason: ${source.reason}` : undefined,
  ]
    .filter(Boolean)
    .join("\n");
}

function normalizeStageKey(value: unknown): StageKey {
  if (
    value === "standards" ||
    value === "business" ||
    value === "hla" ||
    value === "quality"
  ) {
    return value;
  }
  return "business";
}
