import {
  buildProjectWebUrl,
  pullWikiPages,
  resolveAdoProject,
  searchAdoProjects,
} from "../ado-client.mjs";
import {
  createAuditEvent,
  createOrUpdateProjectFromAdoIntake,
  getWorkbench,
  HttpError,
  setProjectAdoMetadata,
  upsertAdoRemoteRefs,
  type AdoRemoteRef,
  type WorkbenchDb,
} from "./db.js";
import type { ProjectIntakeEvent } from "./types.js";

type AdoClientOptions = {
  fetchImpl?: unknown;
  token?: string;
};

type AdoProjectSearchInput = {
  limit?: number;
  organizationUrl?: string;
  query?: string;
};

type AdoProjectPullInput = {
  organizationUrl?: string;
  projectId?: string;
  projectReference?: string;
};

type NormalizedAdoProject = {
  description?: string;
  id?: string;
  name: string;
  restUrl?: string;
  state?: string;
  visibility?: string;
  webUrl?: string;
};

type AdoRemoteRefs = {
  bugs?: AdoRemoteRef[];
  project?: AdoRemoteRef;
  sectionPublish?: AdoRemoteRef;
  testCases?: AdoRemoteRef[];
  testPlans?: AdoRemoteRef[];
  testRuns?: AdoRemoteRef[];
  testSuites?: AdoRemoteRef[];
  visualAttachments?: AdoRemoteRef[];
  wiki?: AdoRemoteRef;
  wikiPages?: AdoRemoteRef[];
  workItems?: AdoRemoteRef[];
};

export async function searchAdoProjectsForWorkbench(
  input: AdoProjectSearchInput,
  clientOptions: AdoClientOptions = {},
) {
  const result = (await searchAdoProjects(input, clientOptions)) as Record<string, unknown>;
  return {
    organizationUrl: String(result.organizationUrl ?? input.organizationUrl ?? ""),
    projects: Array.isArray(result.projects) ? result.projects : [],
    query: String(result.query ?? input.query ?? ""),
  };
}

export async function pullAdoProjectIntoWorkbench(
  db: WorkbenchDb,
  input: AdoProjectPullInput,
  clientOptions: AdoClientOptions = {},
) {
  const organizationUrl = String(input.organizationUrl ?? "").trim();
  const requestedReference = String(input.projectReference ?? input.projectId ?? "").trim();

  if (!requestedReference) {
    throw new HttpError(400, "projectReference or projectId is required to pull an ADO project.");
  }

  const resolved = (await resolveAdoProject(
    {
      organizationUrl,
      projectReference: requestedReference,
    },
    clientOptions,
  )) as Record<string, unknown>;

  if (resolved.status === "missing" || !isRecord(resolved.project)) {
    throw new HttpError(404, "ADO project was not found.");
  }

  const normalizedProject = normalizeAdoProject(resolved.project, String(resolved.organizationUrl ?? organizationUrl));
  const projectReference = normalizedProject.name || requestedReference;
  const intake: ProjectIntakeEvent = {
    adoOrgUrl: String(resolved.organizationUrl ?? organizationUrl),
    adoProjectId: normalizedProject.id,
    adoProjectName: projectReference,
    adoProjectRestUrl: normalizedProject.restUrl,
    adoProjectWebUrl: normalizedProject.webUrl,
    createdAt: new Date().toISOString(),
    createdBy: "Workbench ADO project search",
    eventId: `ado-project-pull:${normalizedProject.id ?? projectReference}`,
  };
  const intakeResult = createOrUpdateProjectFromAdoIntake(db, intake);
  const localProjectId = String(intakeResult.project.id);
  const pullResult = (await pullWikiPages(
    {
      organizationUrl: intake.adoOrgUrl,
      projectId: localProjectId,
      projectReference,
    },
    clientOptions,
  )) as Record<string, unknown>;
  const remoteRefs = isRecord(pullResult.remoteRefs) ? (pullResult.remoteRefs as AdoRemoteRefs) : undefined;

  if (remoteRefs) {
    upsertAdoRemoteRefs(db, localProjectId, remoteRefs);
  }

  setProjectAdoMetadata(db, localProjectId, {
    adoOrgUrl: intake.adoOrgUrl,
    adoProjectId: remoteRefs?.project?.adoId ?? normalizedProject.id,
    adoProjectName: remoteRefs?.project?.name ?? normalizedProject.name,
    adoProjectReference: projectReference,
    adoProjectRestUrl: remoteRefs?.project?.restUrl ?? normalizedProject.restUrl,
    adoProjectWebUrl: remoteRefs?.project?.webUrl ?? normalizedProject.webUrl,
    lastAdoSyncAt: new Date().toISOString(),
    syncStatus: "synced",
    wikiId: remoteRefs?.wiki?.adoId,
    wikiName: remoteRefs?.wiki?.name,
    wikiRestUrl: remoteRefs?.wiki?.restUrl,
    wikiWebUrl: remoteRefs?.wiki?.webUrl,
  });
  createAuditEvent(db, {
    action: "ado.project.pulled",
    actorRole: "Workbench",
    details: {
      adoProjectId: normalizedProject.id,
      adoProjectName: normalizedProject.name,
      importedDraftCount: Array.isArray(pullResult.importedDrafts) ? pullResult.importedDrafts.length : 0,
      organizationUrl: intake.adoOrgUrl,
    },
    projectId: localProjectId,
    targetId: localProjectId,
    targetType: "project",
  });

  const workbench = getWorkbench(db, localProjectId);
  return {
    created: intakeResult.created,
    importedDrafts: Array.isArray(pullResult.importedDrafts) ? pullResult.importedDrafts : [],
    project: workbench.project,
    projectId: localProjectId,
    remoteRefs: workbench.remoteRefs,
    workbench,
  };
}

function normalizeAdoProject(project: Record<string, unknown>, organizationUrl: string): NormalizedAdoProject {
  const name = String(project.name ?? project.projectName ?? project.id ?? "");
  return {
    description: typeof project.description === "string" ? project.description : undefined,
    id: typeof project.id === "string" ? project.id : undefined,
    name,
    restUrl: typeof project.url === "string" ? project.url : undefined,
    state: typeof project.state === "string" ? project.state : undefined,
    visibility: typeof project.visibility === "string" ? project.visibility : undefined,
    webUrl:
      typeof project.webUrl === "string"
        ? project.webUrl
        : name
          ? buildProjectWebUrl({ organizationUrl, projectReference: name })
          : undefined,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value && typeof value === "object" && !Array.isArray(value));
}
