/**
 * Minimal GitHub API client for the firmware editor, plus the PAT storage
 * helpers. Only the endpoints the editor needs are implemented:
 *
 * - read / write `config/keymap.keymap` in the config repository
 *   (Contents API, requires Contents: Read and write),
 * - find the Actions run a commit triggered and wait for it
 *   (Actions: Read-only),
 * - download the run's `firmware` artifact and unpack the UF2 files.
 *
 * The token is a fine-grained personal access token the user pastes into
 * the settings card. It is stored only in this browser's localStorage and
 * is never sent anywhere except api.github.com.
 */

import { unzipSync } from "fflate";
import {
  COMMIT_MESSAGE,
  CONFIG_REPO_NAME,
  CONFIG_REPO_OWNER,
  FIRMWARE_ARTIFACT_NAME,
  GITHUB_API_BASE,
  KEYMAP_FILE_PATH,
  PAT_STORAGE_KEY,
} from "./config";

/* ------------------------------------------------------------------ */
/* Token storage                                                       */
/* ------------------------------------------------------------------ */

export function loadStoredToken(): string {
  try {
    return localStorage.getItem(PAT_STORAGE_KEY) ?? "";
  } catch {
    return "";
  }
}

export function storeToken(token: string): void {
  try {
    if (token) {
      localStorage.setItem(PAT_STORAGE_KEY, token);
    } else {
      localStorage.removeItem(PAT_STORAGE_KEY);
    }
  } catch {
    // Storage may be unavailable (private mode, quotas); the token then
    // simply does not persist across reloads.
  }
}

/* ------------------------------------------------------------------ */
/* HTTP plumbing                                                       */
/* ------------------------------------------------------------------ */

export class GitHubError extends Error {
  readonly status: number;

  constructor(status: number, message: string) {
    super(message);
    this.name = "GitHubError";
    this.status = status;
  }
}

type FetchFn = typeof fetch;

async function githubFetch(
  token: string,
  path: string,
  init: RequestInit = {},
  fetchFn: FetchFn = fetch,
): Promise<Response> {
  const response = await fetchFn(`${GITHUB_API_BASE}${path}`, {
    ...init,
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${token}`,
      "X-GitHub-Api-Version": "2022-11-28",
      ...(init.headers ?? {}),
    },
  });
  if (!response.ok) {
    let detail = response.statusText;
    try {
      const body = (await response.json()) as { message?: string };
      if (body.message) detail = body.message;
    } catch {
      // Keep the status text when the body is not JSON.
    }
    throw new GitHubError(
      response.status,
      `GitHub API ${response.status}: ${detail}`,
    );
  }
  return response;
}

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let binary = "";
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

function decodeBase64Utf8(base64: string): string {
  const binary = atob(base64.replace(/\s/g, ""));
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return new TextDecoder().decode(bytes);
}

const repoPath = `/repos/${CONFIG_REPO_OWNER}/${CONFIG_REPO_NAME}`;

/* ------------------------------------------------------------------ */
/* Contents API                                                        */
/* ------------------------------------------------------------------ */

export interface KeymapFileContent {
  content: string;
  sha: string;
}

export async function fetchKeymapFile(
  token: string,
  fetchFn: FetchFn = fetch,
): Promise<KeymapFileContent> {
  const response = await githubFetch(
    token,
    `${repoPath}/contents/${KEYMAP_FILE_PATH}`,
    {},
    fetchFn,
  );
  const body = (await response.json()) as { content: string; sha: string };
  return { content: decodeBase64Utf8(body.content), sha: body.sha };
}

export async function commitKeymapFile(
  token: string,
  content: string,
  sha: string,
  fetchFn: FetchFn = fetch,
): Promise<{ commitSha: string }> {
  const response = await githubFetch(
    token,
    `${repoPath}/contents/${KEYMAP_FILE_PATH}`,
    {
      method: "PUT",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        message: COMMIT_MESSAGE,
        content: encodeBase64Utf8(content),
        sha,
      }),
    },
    fetchFn,
  );
  const body = (await response.json()) as { commit: { sha: string } };
  return { commitSha: body.commit.sha };
}

/* ------------------------------------------------------------------ */
/* Actions API                                                         */
/* ------------------------------------------------------------------ */

export interface WorkflowRun {
  id: number;
  status: string;
  conclusion: string | null;
  headSha: string;
  htmlUrl: string;
}

interface WorkflowRunJson {
  id: number;
  status: string;
  conclusion: string | null;
  head_sha: string;
  html_url: string;
}

function toWorkflowRun(json: WorkflowRunJson): WorkflowRun {
  return {
    id: json.id,
    status: json.status,
    conclusion: json.conclusion,
    headSha: json.head_sha,
    htmlUrl: json.html_url,
  };
}

/** Most recent workflow runs of the config repository, newest first. */
export async function listWorkflowRuns(
  token: string,
  fetchFn: FetchFn = fetch,
): Promise<WorkflowRun[]> {
  const response = await githubFetch(
    token,
    `${repoPath}/actions/runs?per_page=20`,
    {},
    fetchFn,
  );
  const body = (await response.json()) as {
    workflow_runs: WorkflowRunJson[];
  };
  return body.workflow_runs.map(toWorkflowRun);
}

export async function getWorkflowRun(
  token: string,
  runId: number,
  fetchFn: FetchFn = fetch,
): Promise<WorkflowRun> {
  const response = await githubFetch(
    token,
    `${repoPath}/actions/runs/${runId}`,
    {},
    fetchFn,
  );
  return toWorkflowRun((await response.json()) as WorkflowRunJson);
}

/* ------------------------------------------------------------------ */
/* Artifact download                                                   */
/* ------------------------------------------------------------------ */

export interface FirmwareFiles {
  left: Uint8Array;
  right: Uint8Array;
  leftName: string;
  rightName: string;
}

/** Pick the left / right UF2 entries out of an unzipped artifact. */
export function extractFirmwareFiles(
  files: Record<string, Uint8Array>,
): FirmwareFiles {
  let left: { name: string; data: Uint8Array } | null = null;
  let right: { name: string; data: Uint8Array } | null = null;
  for (const [name, data] of Object.entries(files)) {
    if (!name.toLowerCase().endsWith(".uf2")) continue;
    if (name.toLowerCase().includes("left")) left = { name, data };
    else if (name.toLowerCase().includes("right")) right = { name, data };
  }
  if (!left || !right) {
    throw new Error("firmware artifact does not contain left/right UF2 files");
  }
  return {
    left: left.data,
    right: right.data,
    leftName: left.name.split("/").pop() ?? left.name,
    rightName: right.name.split("/").pop() ?? right.name,
  };
}

export async function downloadFirmwareArtifact(
  token: string,
  runId: number,
  fetchFn: FetchFn = fetch,
): Promise<FirmwareFiles> {
  const listResponse = await githubFetch(
    token,
    `${repoPath}/actions/runs/${runId}/artifacts`,
    {},
    fetchFn,
  );
  const list = (await listResponse.json()) as {
    artifacts: { id: number; name: string }[];
  };
  const artifact =
    list.artifacts.find((entry) => entry.name === FIRMWARE_ARTIFACT_NAME) ??
    list.artifacts[0];
  if (!artifact) {
    throw new Error("the workflow run has no artifacts");
  }
  // This endpoint redirects to a short-lived signed URL; fetch follows it.
  const zipResponse = await githubFetch(
    token,
    `${repoPath}/actions/artifacts/${artifact.id}/zip`,
    {},
    fetchFn,
  );
  const zipBytes = new Uint8Array(await zipResponse.arrayBuffer());
  return extractFirmwareFiles(unzipSync(zipBytes));
}
