import { listDocuments, listTraceabilityLinks, logicalArtifactId, type WorkbenchDb } from "./db.js";

// Deterministic BRS completeness and BRS→FRS coverage analysis. These power the
// agent's clarify-with-the-owner loop (BRS) and the cover-or-descope loop (FRS):
// the agent reads these results through tools, the UI renders uncovered BR items
// in red as descope candidates, and humans stay the decision-makers.

export type BrsGap = {
  hint: string;
  sectionId: string;
  sectionTitle: string;
  severity: "critical" | "recommended";
};

export type BrsCompleteness = {
  complete: boolean;
  criticalGaps: number;
  gaps: BrsGap[];
};

export type BrsCoverageRow = {
  brId: string;
  coveredBy: string[];
  excerpt: string;
  status: "covered" | "uncovered";
};

export type BrsFrsCoverage = {
  brsDocumentId?: string;
  coverage: BrsCoverageRow[];
  frsDocumentId?: string;
  note?: string;
  totalBrs: number;
  uncovered: string[];
};

const INTAKE_PLACEHOLDER = /waiting for source-document intake/i;

type SectionLike = { body: string[]; id: string; title: string };
type DocumentLike = { id: string; sections: SectionLike[]; stageKey: string };

function sectionText(section: SectionLike | undefined) {
  if (!section) {
    return "";
  }
  const text = section.body.map((paragraph) => paragraph.trim()).filter(Boolean).join("\n");
  return INTAKE_PLACEHOLDER.test(text) ? "" : text;
}

function findDocument(db: WorkbenchDb, projectId: string, logicalId: string): DocumentLike | undefined {
  return (listDocuments(db, projectId) as unknown as DocumentLike[]).find(
    (document) => logicalArtifactId(document.id) === logicalId,
  );
}

export function checkBrsCompleteness(db: WorkbenchDb, projectId: string): BrsCompleteness {
  const brs = findDocument(db, projectId, "brs");
  const gaps: BrsGap[] = [];

  if (!brs) {
    return {
      complete: false,
      criticalGaps: 1,
      gaps: [
        {
          hint: "No BRS document exists for this project yet.",
          sectionId: "brs",
          sectionTitle: "Business Requirements Specification",
          severity: "critical",
        },
      ],
    };
  }

  const bySection = new Map(brs.sections.map((section) => [section.id, section]));
  const requireContent = (
    sectionId: string,
    severity: BrsGap["severity"],
    hint: string,
  ) => {
    const section = bySection.get(sectionId);
    if (!sectionText(section)) {
      gaps.push({
        hint,
        sectionId,
        sectionTitle: section?.title ?? sectionId,
        severity,
      });
      return false;
    }
    return true;
  };

  requireContent("exec-summary", "critical", "Ask the BRS owner for a short summary of the initiative and its business outcome.");
  requireContent("problem", "critical", "Ask the BRS owner what business problem or opportunity this initiative addresses.");
  requireContent("scope", "critical", "Ask the BRS owner what is in scope and explicitly out of scope.");
  requireContent("stakeholders", "recommended", "Ask the BRS owner who the business owner, approver, and impacted stakeholders are.");
  requireContent("risks", "recommended", "Ask the BRS owner about known business risks and external dependencies.");

  const objectivesSection = bySection.get("objectives");
  const objectivesText = sectionText(objectivesSection);
  if (!objectivesText) {
    gaps.push({
      hint: "Ask the BRS owner for the business objectives and the definition of success.",
      sectionId: "objectives",
      sectionTitle: objectivesSection?.title ?? "Business Objectives",
      severity: "critical",
    });
  } else {
    const hasNumbers = /\d/.test(objectivesText);
    const hasTimeOrUnit = /%|percent|month|week|day|year|quarter|p9\d|ms|seconds?|launch|baseline/i.test(objectivesText);
    if (!hasNumbers || !hasTimeOrUnit) {
      gaps.push({
        hint: "Ask the BRS owner to make success measurable: targets, units, and timeframes (the definition of success).",
        sectionId: "objectives",
        sectionTitle: objectivesSection?.title ?? "Business Objectives",
        severity: "critical",
      });
    }
  }

  const requirementsSection = bySection.get("requirements");
  const requirementsText = sectionText(requirementsSection);
  if (!requirementsText) {
    gaps.push({
      hint: "Ask the BRS owner to list the business requirements this initiative must deliver.",
      sectionId: "requirements",
      sectionTitle: requirementsSection?.title ?? "Business Requirements",
      severity: "critical",
    });
  } else if (!/\bBR[- ]?\d{1,4}\b/i.test(requirementsText)) {
    gaps.push({
      hint: "Itemise business requirements with BR-IDs (BR-001, BR-002, …) so FRS coverage can be traced and gaps can be descoped explicitly.",
      sectionId: "requirements",
      sectionTitle: requirementsSection?.title ?? "Business Requirements",
      severity: "critical",
    });
  }

  const criticalGaps = gaps.filter((gap) => gap.severity === "critical").length;
  return { complete: criticalGaps === 0, criticalGaps, gaps };
}

function normalizeBrId(raw: string) {
  const digits = raw.replace(/\D/g, "");
  return `BR-${digits.padStart(3, "0")}`;
}

function extractBrItems(section: SectionLike | undefined): Array<{ brId: string; excerpt: string }> {
  if (!section) {
    return [];
  }
  const items: Array<{ brId: string; excerpt: string }> = [];
  const seen = new Set<string>();
  for (const paragraph of section.body) {
    const match = paragraph.match(/\bBR[- ]?(\d{1,4})\b/i);
    if (!match) {
      continue;
    }
    const brId = normalizeBrId(match[1]);
    if (seen.has(brId)) {
      continue;
    }
    seen.add(brId);
    items.push({ brId, excerpt: paragraph.trim().slice(0, 160) });
  }
  return items;
}

export function checkBrsFrsCoverage(db: WorkbenchDb, projectId: string): BrsFrsCoverage {
  const brs = findDocument(db, projectId, "brs");
  const frs = findDocument(db, projectId, "frs");
  const brItems = extractBrItems(brs?.sections.find((section) => section.id === "requirements"));

  if (!brItems.length) {
    return {
      brsDocumentId: brs?.id,
      coverage: [],
      frsDocumentId: frs?.id,
      note: "No BR-ID items found in the BRS Business Requirements section. Itemise them as BR-001, BR-002, … to enable coverage tracking.",
      totalBrs: 0,
      uncovered: [],
    };
  }

  const frsText = (frs?.sections ?? [])
    .map((section) => sectionText(section))
    .filter(Boolean)
    .join("\n");
  const traceability = listTraceabilityLinks(db, projectId);

  const coverage: BrsCoverageRow[] = brItems.map(({ brId, excerpt }) => {
    const digits = String(Number(brId.replace(/\D/g, "")));
    const direct = new RegExp(`\\bBR[- ]?0*${digits}\\b`, "i").test(frsText);
    const linked = traceability.some(
      (link) =>
        link.status === "complete" &&
        [link.fromLabel, link.toLabel].some((label) => new RegExp(`\\bBR[- ]?0*${digits}\\b`, "i").test(label)),
    );
    const coveredBy: string[] = [];
    if (direct) {
      coveredBy.push("FRS reference");
    }
    if (linked) {
      coveredBy.push("traceability link");
    }
    return {
      brId,
      coveredBy,
      excerpt,
      status: direct || linked ? "covered" : "uncovered",
    };
  });

  return {
    brsDocumentId: brs?.id,
    coverage,
    frsDocumentId: frs?.id,
    totalBrs: brItems.length,
    uncovered: coverage.filter((row) => row.status === "uncovered").map((row) => row.brId),
  };
}
