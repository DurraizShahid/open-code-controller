/**
 * PM Onboarding — core interview & repo-creation logic.
 *
 * Ported from the n8n Code node into Next.js API routes where
 * fetch / env / credentials are all available natively.
 */

import * as fs from 'fs';
import * as path from 'path';
import { execSync } from 'node:child_process';
import { createWorkspace } from './db';

/* ─── Common Weaknesses Store (cross-session learning) ─── */

const WEAKNESSES_FILE = path.resolve(__dirname, '../../data/common-kpi-weaknesses.json');

interface WeaknessRecord {
  /** Descriptive label, e.g. "Missing permission models" */
  pattern: string;
  /** How many sessions have triggered this weakness */
  count: number;
  firstSeen: string;
  lastSeen: string;
}

/** Known KPI dimensions we track for pattern matching */
const KPI_DIMENSIONS = [
  'error state', 'error code', 'http status',
  'permission', 'role', 'auth',
  'edge case', 'empty state', 'null', 'concurrent', 'race condition',
  'ui state', 'loading', 'transition',
  'data shape', 'type', 'validation',
  'analytics', 'event', 'metric', 'track',
  'atomic', 'breakdown',
] as const;

function loadCommonWeaknesses(): WeaknessRecord[] {
  try {
    if (fs.existsSync(WEAKNESSES_FILE)) {
      const raw = fs.readFileSync(WEAKNESSES_FILE, 'utf-8');
      return JSON.parse(raw) as WeaknessRecord[];
    }
  } catch {
    // File may not exist yet — that's fine
  }
  return [];
}

function saveCommonWeaknesses(records: WeaknessRecord[]): void {
  try {
    const dir = path.dirname(WEAKNESSES_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    fs.writeFileSync(WEAKNESSES_FILE, JSON.stringify(records, null, 2), 'utf-8');
  } catch (err) {
    console.error('[pm-onboarding] Failed to save common weaknesses:', err);
  }
}

/**
 * After a review, record which KPI dimensions were flagged as gaps.
 * This builds a cross-session picture of common weaknesses that the
 * reviewer can focus on more aggressively.
 */
function recordReviewGaps(gaps: string[]): void {
  const records = loadCommonWeaknesses();
  const now = new Date().toISOString();
  const matchedPatterns = new Set<string>();

  for (const gap of gaps) {
    const gapLower = gap.toLowerCase();
    for (const dim of KPI_DIMENSIONS) {
      if (gapLower.includes(dim.toLowerCase())) {
        matchedPatterns.add(dim);
      }
    }
  }

  for (const pattern of matchedPatterns) {
    const existing = records.find((r) => r.pattern === pattern);
    if (existing) {
      existing.count += 1;
      existing.lastSeen = now;
    } else {
      records.push({ pattern, count: 1, firstSeen: now, lastSeen: now });
    }
  }

  // Keep only top 50 patterns (prune rarely-seen ones)
  records.sort((a, b) => b.count - a.count);
  saveCommonWeaknesses(records.slice(0, 50));
}

/**
 * Get the top N common weaknesses formatted for use in a prompt.
 */
function formatCommonWeaknesses(limit = 5): string {
  const records = loadCommonWeaknesses().slice(0, limit);
  if (records.length === 0) return '';
  return records
    .map((r, i) => `${i + 1}. "${r.pattern}" — flagged in ${r.count} session(s)`)
    .join('\n');
}

/* ─── Types ─── */

export interface StartBody {
  projectName: string;
  customerName?: string;
  customerCompany?: string;
  problemStatement?: string;
  notes?: string;
  desiredOutcome?: string;
  roughFeatures?: string[];
  constraints?: Record<string, unknown>;
  repoVisibility?: 'public' | 'private';
  repoName?: string;
  githubOwner?: string;
  githubOwnerType?: 'user' | 'org';
  sessionId?: string;
  callbackUrl?: string;
  /** Arbitrary extra fields forwarded from the client form */
  [key: string]: unknown;
}

export type ProgressPhase =
  | 'idle'
  | 'researching_users'
  | 'researching_competitors'
  | 'writing_features'
  | 'self_review'
  | 'review'
  | 'complete';

export interface ProgressInfo {
  phase: ProgressPhase;
  /** Name of the current feature being worked on (only during writing_features) */
  currentFeature?: string;
  /** Number of feature files completed so far */
  filesCompleted: number;
  /** Total feature files expected */
  totalFeatures: number;
  /** Slugs of features completed so far */
  featuresDone: string[];
  /** ISO timestamp of the last progress update */
  lastReportedAt: string;
  /** Human-readable status message to show in the UI */
  statusMessage: string;
}

/** A single message from the OpenCode session transcript */
export interface OpenCodeLiveMessage {
  role: 'user' | 'assistant';
  /** The text content of the message (first text part) */
  content: string;
  /** Approximate timestamp when the message was created */
  at?: string;
  /** Whether this assistant message has a finish reason (terminal state) */
  finished?: boolean;
}

/** Status of an OpenCode session as determined by polling its REST API */
export interface OpenCodeSessionPollResult {
  /** OpenCode REST status: idle | busy | retry | not_found | unknown */
  status: 'idle' | 'busy' | 'retry' | 'not_found' | 'unknown';
  /** Number of assistant (reply) messages in the session */
  assistantMessageCount: number;
  /** Whether at least one assistant message has a finish reason (terminal state) */
  hasFinished: boolean;
  /** Whether the most recent assistant message has an error */
  hasError: boolean;
  /** ISO timestamp of when this poll result was obtained */
  checkedAt: string;
  /** Recent assistant messages (up to 5) — shows what the agent is doing/writing */
  lastMessages?: OpenCodeLiveMessage[];
  /** Error detail if OpenCode server returned an error */
  error?: string;
  /**
   * True if the session has been `busy` for longer than STALL_TIMEOUT_MS
   * without finishing. This typically means the OpenCode agent process
   * died (crash, shutdown, network drop) but the server hasn't cleaned up.
   */
  stalled?: boolean;
  /** ISO timestamp when staleness was first detected (same as checkedAt) */
  stalledSince?: string;
}

/** How long a session can stay `busy` before we consider it stalled (15 min) */
const STALL_TIMEOUT_MS = 15 * 60 * 1000;
/** Don't auto-resume more than once per N ms */
const AUTO_RESUME_COOLDOWN_MS = 60 * 1000;
/** Max auto-resume attempts before giving up and requiring manual intervention */
const MAX_AUTO_RESUMES = 3;
/** If a resume-prompt session stalls within this threshold, fall back to the full prompt */
const QUICK_STALL_THRESHOLD_MS = 2 * 60 * 1000;

export interface OnboardingSession {
  ok: boolean;
  type: 'question' | 'intent_confirmation' | 'repo_created' | 'error';
  sessionId: string;
  status: string;
  projectName: string;
  confidence: number;
  hypothesis: string;
  missing: string[];
  message: string;
  question?: string;
  guess?: string;
  confirmedIntent?: ConfirmedIntent | null;
  repo?: RepoInfo;
  error?: string;
  next?: { endpoint: string; body: Record<string, unknown>; userAction?: string };
  callbackWarning?: string;
  enqueue?: { ok: boolean; attempted: boolean; error?: string };
  progress?: ProgressInfo;
  openCodeSessionId?: string;
  pausedAt?: string;
}

export interface ConfirmedIntent {
  outcome: string;
  user: string;
  whyNow: string;
  success: string;
  constraint: string;
  outOfScope: string;
  mustHaveFeatures: string[];
  suggestedFeatures: string[];
  risks: string[];
}

export interface RepoInfo {
  repoName: string;
  fullName: string;
  repoUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  files: string[];
}

export interface CrossCheckResult {
  ok: boolean;
  /** Feature slugs reported by OpenCode as completed */
  reportedFeatures: string[];
  /** Feature slugs actually found in the repo */
  actualFeatures: string[];
  /** Reported features that don't have a file in the repo */
  missing: string[];
  /** Files in the repo that weren't reported as completed */
  extra: string[];
  checkedAt: string;
}

interface TranscriptEntry {
  role: 'user' | 'assistant' | 'system';
  at: string;
  content: string;
}

interface InternalSession {
  sessionId: string;
  status: 'interviewing' | 'awaiting_confirmation' | 'repo_created';
  createdAt: string;
  updatedAt: string;
  projectName: string;
  productBrand: string | null;
  dashboardProjectId: string | null;
  callbackUrl: string | null;
  initialForm: StartBody;
  transcript: TranscriptEntry[];
  latestHypothesis: string;
  confidence: number;
  missing: string[];
  confirmedIntent: ConfirmedIntent | null;
  repo: RepoInfo | null;
  docPackageSummary?: { repositoryDescription: string; fileCount: number };
  /** Number of automated review+fix cycles completed */
  reviewCount?: number;
  /** ISO timestamp when the last OpenCode prompt was enqueued (for timeout detection) */
  lastPromptEnqueuedAt?: string;
  /** True when a fix prompt is in flight; cleared when review passes */
  fixPending?: boolean;
  /** Snapshot of feature files before a fix prompt, keyed by filename */
  lastFileSnapshot?: Record<string, FileSnapshot>;
  /** Status of the last OpenCode enqueue attempt */
  lastEnqueueError?: string;
  /** Whether an enqueue was attempted */
  enqueueAttempted?: boolean;
  /** Depth tier: 'v1' = MVP depth (faster, cheaper), 'v2' = full depth (default) */
  tier?: 'v1' | 'v2';
  /** Detected product domain for adaptive prompts */
  detectedDomain?: string;
  /** Progress tracking for OpenCode execution phases */
  progress?: ProgressInfo;
  /** The OpenCode session ID returned from POST /session (for polling) */
  openCodeSessionId?: string;
  /** Index in the Electron prompt queue, if enqueued via queue API (set by enqueueOpenCodePrompt) */
  queueIndex?: number;
  /** ISO timestamp when auto-resume was last triggered (to prevent duplicate auto-resumes) */
  autoResumeAttemptedAt?: string;
  /** How many times auto-resume has been attempted (to enforce MAX_AUTO_RESUMES) */
  autoResumeCount?: number;
  /** ISO timestamp of the last manual retry (to prevent rapid double-clicks) */
  lastRetryAt?: string;
  /** ISO timestamp when the session was paused by the user (pause/resume from UI) */
  pausedAt?: string;
  /** When this session was superseded by a new OpenCode session (resume/retry), tracks the new session ID */
  supersededBy?: string;
  /** ISO timestamp when this session was superseded */
  supersededAt?: string;
  /** True if this session was created via a resume prompt (to detect quick-stall fallback) */
  lastPromptWasResume?: boolean;
  /** Result of the last progress cross-check (reported vs actual files in repo) */
  crossCheck?: CrossCheckResult;
}

/** Maximum auto-remediation iterations before we let a human decide */
export const MAX_REVIEW_ITERATIONS = 3;

/* ─── Session store (in-memory cache backed by JSON files) ─── */

const SESSIONS_DIR = path.resolve(__dirname, '../../data/sessions');

const sessions = new Map<string, InternalSession>();

function ensureSessionsDir(): void {
  if (!fs.existsSync(SESSIONS_DIR)) {
    fs.mkdirSync(SESSIONS_DIR, { recursive: true });
  }
}

function sessionFilePath(id: string): string {
  // Sanitize: session IDs use safe chars (pm_1234_abc123) but be defensive
  const safeId = id.replace(/[^a-zA-Z0-9_-]/g, '_');
  return path.join(SESSIONS_DIR, `${safeId}.json`);
}

function saveSessionToFile(s: InternalSession): void {
  try {
    ensureSessionsDir();
    fs.writeFileSync(sessionFilePath(s.sessionId), JSON.stringify(s, null, 2), 'utf-8');
  } catch (err) {
    console.error(`[pm-onboarding] Failed to persist session ${s.sessionId}:`, err);
  }
}

function loadSessionFromFile(id: string): InternalSession | undefined {
  try {
    const filePath = sessionFilePath(id);
    if (!fs.existsSync(filePath)) return undefined;
    const raw = fs.readFileSync(filePath, 'utf-8');
    return JSON.parse(raw) as InternalSession;
  } catch {
    return undefined;
  }
}

export function getSession(id: string): InternalSession | undefined {
  // Check in-memory cache first
  let session = sessions.get(id);
  if (session) return session;

  // Fallback to file
  session = loadSessionFromFile(id);
  if (session) {
    sessions.set(id, session); // warm the cache
  }
  return session;
}

export function setSession(s: InternalSession): void {
  sessions.set(s.sessionId, s);
  saveSessionToFile(s); // fire-and-forget persistence
}

/** Lightweight session summary for dashboard listing */
export interface SessionSummary {
  sessionId: string;
  projectName: string;
  status: string;
  confidence: number;
  createdAt: string;
  updatedAt: string;
  hasConfirmedIntent: boolean;
  hasRepo: boolean;
  repoFullName?: string;
  repoUrl?: string;
  phase?: string;
  openCodeSessionId?: string;
  customerName?: string;
  customerCompany?: string;
  pausedAt?: string;
}

/**
 * List all sessions (file-backed), returning lightweight summaries
 * sorted by most-recently-updated first.
 */
export function listSessions(): SessionSummary[] {
  ensureSessionsDir();
  const results: SessionSummary[] = [];

  try {
    const files = fs.readdirSync(SESSIONS_DIR).filter((f) => f.endsWith('.json'));
    for (const file of files) {
      try {
        const raw = fs.readFileSync(path.join(SESSIONS_DIR, file), 'utf-8');
        const s = JSON.parse(raw) as InternalSession;
        results.push({
          sessionId: s.sessionId,
          projectName: s.projectName,
          status: s.status,
          confidence: s.confidence,
          createdAt: s.createdAt,
          updatedAt: s.updatedAt,
          hasConfirmedIntent: !!s.confirmedIntent,
          hasRepo: !!s.repo,
          repoFullName: s.repo?.fullName,
          repoUrl: s.repo?.repoUrl,
          phase: s.progress?.phase,
          openCodeSessionId: s.openCodeSessionId,
          pausedAt: s.pausedAt,
          customerName: s.initialForm?.customerName as string | undefined,
          customerCompany: s.initialForm?.customerCompany as string | undefined,
        });
      } catch {
        // skip corrupted files
      }
    }
  } catch {
    // directory doesn't exist yet
  }

  return results.sort((a, b) => new Date(b.updatedAt).getTime() - new Date(a.updatedAt).getTime());
}

/**
 * Delete a session from local storage (JSON file + memory cache).
 * Does NOT delete the GitHub repository — only removes the local record.
 * Returns true if the session existed and was deleted, false if not found.
 */
export function deleteSession(id: string): boolean {
  const session = sessions.get(id) || loadSessionFromFile(id);
  if (!session) return false;

  // Remove from in-memory cache
  sessions.delete(id);

  // Remove JSON file from disk
  try {
    const filePath = sessionFilePath(id);
    if (fs.existsSync(filePath)) {
      fs.unlinkSync(filePath);
    }
  } catch (err) {
    console.error(`[pm-onboarding] Failed to delete session file for ${id}:`, err);
  }

  return true;
}


/* ─── Helpers ─── */

function cleanSlug(value: string | null | undefined): string {
  return String(value || 'new-project')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 48) || 'new-project';
}

function id(prefix: string): string {
  return `${prefix}_${Date.now()}_${Math.random().toString(36).slice(2, 10)}`;
}

function looksLikeExplicitYes(text: string): boolean {
  const t = String(text || '').trim().toLowerCase();
  const yesWords = [
    'yes', 'yes create it', 'yes, create it', 'approved', 'approve', 'confirmed',
    'confirm', 'go ahead', 'create repo', 'create the repo', 'yes proceed',
    'proceed', 'do it', 'lock it', 'finalize',
  ];
  return yesWords.some((x) => t === x || t.includes(x));
}

/* ─── OpenAI helper ─── */

const OPENAI_API_KEY = (): string => {
  const key = process.env.OPENAI_API_KEY;
  if (!key) throw new Error('Missing OPENAI_API_KEY server env var');
  return key;
};

const OPENAI_MODEL = (): string =>
  process.env.OPENAI_PM_MODEL || process.env.OPENAI_MODEL || 'gpt-4.1-mini';

const OPENAI_RETRY_DELAYS = [1_000, 2_000]; // 1s then 2s

async function callOpenAI(
  messages: { role: string; content: string }[],
  temperature = 0.35,
): Promise<Record<string, unknown>> {
  let lastError: Error | null = null;

  for (let attempt = 0; attempt <= OPENAI_RETRY_DELAYS.length; attempt++) {
    try {
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${OPENAI_API_KEY()}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          model: OPENAI_MODEL(),
          temperature,
          response_format: { type: 'json_object' },
          messages,
        }),
      });

      if (!res.ok) {
        const text = await res.text();
        // Don't retry auth errors (401/403) — they won't succeed on retry
        if (res.status === 401 || res.status === 403) {
          throw new Error(`OpenAI auth failed: ${res.status} ${text}`);
        }
        throw new Error(`OpenAI request failed: ${res.status} ${text}`);
      }

      const data = await res.json();
      const content = data.choices?.[0]?.message?.content || '{}';
      try {
        return JSON.parse(content);
      } catch {
        throw new Error(`OpenAI returned invalid JSON: ${content}`);
      }
    } catch (err) {
      lastError = err instanceof Error ? err : new Error(String(err));
      // Don't retry auth errors
      if (lastError.message.includes('OpenAI auth failed')) throw lastError;
      if (attempt < OPENAI_RETRY_DELAYS.length) {
        console.warn(`[pm-onboarding] OpenAI call attempt ${attempt + 1} failed, retrying in ${OPENAI_RETRY_DELAYS[attempt]}ms: ${lastError.message}`);
        await new Promise((resolve) => setTimeout(resolve, OPENAI_RETRY_DELAYS[attempt]));
      }
    }
  }

  throw lastError ?? new Error('OpenAI call failed after all retries');
}

/* ─── GitHub helper ─── */

const GITHUB_TOKEN = (): string => {
  const token = process.env.GITHUB_TOKEN;
  if (!token) throw new Error('Missing GITHUB_TOKEN server env var');
  return token;
};

async function createGitHubRepoAndFiles(
  body: StartBody,
  session: InternalSession,
): Promise<RepoInfo> {
  const GITHUB_TOKEN_VAL = GITHUB_TOKEN();
  const owner = body.githubOwner || session.initialForm.githubOwner || '';
  const ownerType = body.githubOwnerType || session.initialForm.githubOwnerType || 'user';
  const privateRepo = (body.repoVisibility || session.initialForm.repoVisibility || 'private') !== 'public';

  const baseName = body.repoName || session.initialForm.repoName || session.projectName;
  const repoName = cleanSlug(baseName);
  const description = `Product onboarding documentation for ${session.projectName}`;

  const createUrl =
    owner && ownerType === 'org'
      ? `https://api.github.com/orgs/${owner}/repos`
      : 'https://api.github.com/user/repos';

  const createRes = await fetch(createUrl, {
    method: 'POST',
    headers: {
      Authorization: `Bearer ${GITHUB_TOKEN_VAL}`,
      Accept: 'application/vnd.github+json',
      'X-GitHub-Api-Version': '2022-11-28',
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      name: repoName,
      description,
      private: privateRepo,
      auto_init: false,
    }),
  });

  if (!createRes.ok) {
    const text = await createRes.text();
    throw new Error(`GitHub repo creation failed: ${createRes.status} ${text}`);
  }

  const repo = await createRes.json();
  const fullName = repo.full_name;
  const branch = repo.default_branch || 'main';

  const safetyFiles = [
    {
      path: 'docs/_generated-by.md',
      content: [
        `# Generated by HelpTribe AI Onboarding Product Manager`,
        ``,
        `Session: ${session.sessionId}`,
        `Generated: ${new Date().toISOString()}`,
        ``,
        `This repo was created after an interview-style onboarding flow based on`,
        `hypothesis, one-question-at-a-time clarification, confidence gating,`,
        `and explicit confirmation.`,
      ].join('\n'),
    },
    {
      path: 'docs/_transcript-summary.json',
      content: JSON.stringify(
        {
          sessionId: session.sessionId,
          projectName: session.projectName,
          confidence: session.confidence,
          confirmedIntent: session.confirmedIntent,
          transcript: session.transcript,
        },
        null,
        2,
      ),
    },
  ];

  const allFiles = [...safetyFiles];
  const createdFiles: string[] = [];

  for (const file of allFiles) {
    const putRes = await fetch(
      `https://api.github.com/repos/${fullName}/contents/${encodeURIComponent(file.path).replace(/%2F/g, '/')}`,
      {
        method: 'PUT',
        headers: {
          Authorization: `Bearer ${GITHUB_TOKEN_VAL}`,
          Accept: 'application/vnd.github+json',
          'X-GitHub-Api-Version': '2022-11-28',
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          message: `Add ${file.path}`,
          content: Buffer.from(file.content, 'utf8').toString('base64'),
          branch,
        }),
      },
    );

    if (!putRes.ok) {
      const text = await putRes.text();
      throw new Error(`GitHub file creation failed for ${file.path}: ${putRes.status} ${text}`);
    }

    createdFiles.push(file.path);
  }

  return {
    repoName,
    fullName,
    repoUrl: repo.html_url,
    cloneUrl: repo.clone_url,
    defaultBranch: branch,
    files: createdFiles,
  };
}

/* ─── OpenCode helper ─── */

/* ─── Feature Breakdown Prompt ─── */

/* ─── Domain Detection ─── */

interface DomainProfile {
  domain: string;
  label: string;
  /** Keywords in project name or confirmedIntent that trigger this domain */
  triggers: RegExp[];
  /** KPI dimensions to emphasize (each gets a bonus line in the prompt) */
  emphasis: string[];
  /** KPI dimensions to de-emphasize (less scrutiny, fewer points deducted) */
  deemphasize?: string[];
}

const DOMAIN_PROFILES: DomainProfile[] = [
  {
    domain: 'fintech',
    label: 'Fintech / Payments',
    triggers: [/fintech/i, /payments?/, /bank(?:ing)?/i, /finance/i, /wallet/i, /transaction/i, /invoice/i, /billing/i, /pricing/i, /subscription/i],
    emphasis: ['Error states — every payment failure mode (insufficient funds, declined, expired, fraud flag, currency mismatch, refund failure, settlement delay) must have its own error code and message.', 'Permissions — PCI compliance scope, read vs write access to financial data, audit trail requirements.', 'Idempotency — all payment mutations must be idempotent. Specify the idempotency key strategy.'],
  },
  {
    domain: 'healthcare',
    label: 'Healthcare / HealthTech',
    triggers: [/health/i, /medic/i, /patient/i, /hipaa/i, /clinic/i, /hospital/i, /wellness/i, /fitness/i, /ehr/i, /emr/i],
    emphasis: ['Permissions — PHI access levels, role-based access (clinician, admin, patient, auditor), consent management, HIPAA compliance requirements.', 'Audit trails — every PHI access and modification must be logged with who, what, when, and why.', 'Error states — data validation failures, consent revocation mid-operation, stale data conflicts.'],
  },
  {
    domain: 'ecommerce',
    label: 'E-Commerce / Retail',
    triggers: [/ecommerce/i, /shop/i, /store/i, /retail/i, /cart/i, /checkout/i, /marketplace/i, /inventory/i, /product/i, /catalog/i],
    emphasis: ['Edge cases — inventory race conditions (two buyers purchasing the last item), cart abandonment recovery, concurrent checkout, payment timeout handling, out-of-stock during payment.', 'UI states — loading skeletons for product grids, empty cart, checkout progress indicators, error recovery in multi-step checkout.', 'Analytics — conversion funnel, cart abandonment rate, A/B test tracking.'],
  },
  {
    domain: 'social',
    label: 'Social / Community',
    triggers: [/social/i, /messaging/i, /chat/i, /community/i, /feed/i, /post/i, /comment/i, /forum/i, /discussion/i, /network/i, /friend/i],
    emphasis: ['UI states — real-time updates, optimistic UI for posts/comments, offline queue, typing indicators, read receipts, connection quality indicators.', 'Permissions — privacy controls (public, friends-only, private), blocking, reporting, moderation queue.', 'Edge cases — concurrent edits on same post, deleted content appearing in cache, cross-device sync conflicts, notification spam prevention.'],
  },
  {
    domain: 'b2b-saas',
    label: 'B2B / SaaS / Enterprise',
    triggers: [/b2b/i, /saas/i, /enterprise/i, /workspace/i, /team/i, /organization/i, /dashboard/i, /admin/i, /tenant/i, /multi.?tenant/i],
    emphasis: ['Permissions — RBAC model with roles, scopes, and resource-level access. SSO/SAML integration. Audit logging for all admin actions.', 'Analytics — per-tenant usage metrics, billing events, feature adoption, customer health scores.', 'Data shapes — webhook payloads, API rate limits, pagination, filtering, export/import formats.'],
  },
  {
    domain: 'developer-tools',
    label: 'Developer Tools / API / DevOps',
    triggers: [/api/i, /sdk/i, /cli/i, /deploy/i, /devops/i, /developer/i, /integration/i, /plugin/i, /webhook/i, /infrastructure/i, /cloud/i],
    emphasis: ['Error states — every API endpoint must document all possible error codes (4xx and 5xx), rate limit headers, retry-after, error payload shape.', 'Data shapes — request/response schemas for every endpoint, pagination, filtering, sorting, field selection.', 'Permissions — API key scopes, OAuth scopes, service account vs user token permissions.'],
  },
];

export function detectDomain(confirmedIntent: ConfirmedIntent | null, projectName: string): DomainProfile {
  const text = [
    projectName,
    confirmedIntent?.outcome || '',
    confirmedIntent?.mustHaveFeatures?.join(' ') || '',
    confirmedIntent?.suggestedFeatures?.join(' ') || '',
  ].join(' ');

  for (const profile of DOMAIN_PROFILES) {
    if (profile.triggers.some((t) => t.test(text))) {
      return profile;
    }
  }

  // Default: balanced/general
  return {
    domain: 'general',
    label: 'General',
    triggers: [],
    emphasis: [],
  };
}

/** Group gaps by source file for targeted remediation in fix prompts. */
function gapsToFixFormatted(gaps: string[]): string {
  const grouped: Record<string, string[]> = {};
  for (const g of gaps) {
    const match = g.match(/^\[([^\]]+)\]\s*(.*)/);
    const file = match ? match[1] : 'general';
    const text = match ? match[2] : g;
    if (!grouped[file]) grouped[file] = [];
    grouped[file].push(text);
  }
  const lines = ['The previous feature breakdowns were reviewed and the following gaps were found. Fix EVERY gap listed below, then self-review again against the KPI:\n'];
  for (const [file, fileGaps] of Object.entries(grouped)) {
    lines.push(`### ${file}`);
    for (const g of fileGaps) {
      lines.push(`- ${g}`);
    }
    lines.push('');
  }
  return lines.join('\n');
}

const FEATURE_BREAKDOWN_PROMPT = (
  repoUrl: string,
  projectName: string,
  confirmedIntent: ConfirmedIntent | null,
  sessionId: string,
  baseUrl: string,
  gapsToFix?: string[],
  tier?: 'v1' | 'v2',
  domainEmphasis?: string[],
) => {
  const isFollowUp = Array.isArray(gapsToFix) && gapsToFix.length > 0;
  const domainLabel = domainEmphasis && domainEmphasis.length > 0
    ? detectDomain(confirmedIntent, projectName).label
    : '';

  return `
You are an expert product specifications writer working on the repository at ${repoUrl}.

Project: ${projectName}

${confirmedIntent ? `Confirmed intent:\n${JSON.stringify(confirmedIntent, null, 2)}` : ''}

## Your Task

${isFollowUp
  ? gapsToFixFormatted(gapsToFix!)
  : `## Phase 0: Repository Setup (first run only)

Before you can write feature breakdowns, you must create the repository's documentation structure. Write ALL of the following files to the repository. Each must be comprehensive and detailed — not a skeleton, not placeholder text.

**Rules:**
- Write full paragraphs with concrete examples, data shapes, illustrative edge cases, and real-world scenarios
- Every documented item must clearly state: what problem it solves, who it is for, why now, and how success is measured
- Each risks/assumptions/open questions file must include at least 10 distinct items
- User stories must include specific personas, realistic scenarios, clear acceptance criteria, and edge case handling
- Success metrics must include specific measurable targets

### Required files:

1. **README.md** — Project overview, what it does, who it's for, key features, quick links to docs
2. **docs/index.md** — Documentation home page with navigation to all sections
3. **docs/00-confirmed-intent.md** — The confirmed product intent from the interview (copy the ConfirmedIntent object content into readable prose)
4. **docs/01-product-vision.md** — Product vision, mission, target audience, core value proposition
5. **docs/02-users-and-personas.md** — User personas with backgrounds, goals, pain points, behaviors
6. **docs/03-current-workflow-and-pain.md** — Current workflow analysis, pain points, root causes
7. **docs/04-feature-catalog.md** — EVERY feature with a thorough description (3-5 lines each): the problem it solves, the main workflow, and key edge cases. This is the most important file — it drives all subsequent work
8. **docs/05-user-stories.md** — User stories with specific personas, realistic scenarios, acceptance criteria, and edge cases
9. **docs/06-functional-requirements.md** — Detailed functional requirements for each feature
10. **docs/07-non-functional-requirements.md** — Performance, security, scalability, accessibility, reliability requirements
11. **docs/08-integrations-and-data.md** — Integration points, data models, data flow diagrams (text-based), storage considerations
12. **docs/09-permissions-and-roles.md** — Permission model, role definitions, access control matrix
13. **docs/10-onboarding-and-adoption.md** — User onboarding flow, adoption strategy, learning resources
14. **docs/11-success-metrics.md** — Specific measurable targets for each success metric
15. **docs/12-release-plan.md** — Phased release plan with milestones, dependencies, go/no-go criteria
16. **docs/13-risks-and-assumptions.md** — At least 10 distinct risks with severity, likelihood, and mitigation
17. **docs/14-open-questions.md** — At least 10 open questions that need resolution
18. **docs/15-ai-agent-handoff.md** — Instructions for AI coding agents, context, constraints, key decisions
19. **docs/roadmap/KPI.md** — Use the EXACT KPI content provided below verbatim, with NO modifications
20. **.github/ISSUE_TEMPLATE/feature_request.md** — Feature request template
21. **.github/ISSUE_TEMPLATE/question.md** — Question template

### KPI.md content (must be EXACT — do not modify, summarize, or reformat):

${FEATURE_BREAKDOWN_KPI}

After creating all 21 files above, POST \`{ "sessionId": "${sessionId}", "phase": "researching_users", "filesCompleted": 0, "totalFeatures": 0, "featuresDone": [], "statusMessage": "Repository documentation structure created — starting user research" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress.

Then proceed to **User Research** below.
`}

### Output structure

Create ONE file per feature at docs/roadmap/features/<feature-slug>.md

Then update docs/roadmap/index.md with a table of contents linking to all feature files.

Each feature file MUST include a **Verification** section at the end containing:

- At least one concrete API call example (curl, fetch, or pseudo-code) demonstrating the feature's core behavior
- At least one error-case example showing what happens when things go wrong (e.g., a 404, 403, or validation error)
- Brief notes on how a developer could manually verify this feature works (e.g., "Call GET /api/projects without auth → expect 401")

These examples are for specification purposes — they make the spec testable. Do not include full implementation code, but do include realistic request/response pairs that a developer could run against the API.

### Quality bar (from docs/roadmap/KPI.md)

Each feature file must pass ALL 10 KPI criteria. The most important ones for this task:

1. **Atomic breakdown** — every sub-item describes ONE concrete behavior. A reader should never find "and" joining two distinct behaviors in a single bullet.

2. **Error states** — every operation that can fail MUST list each distinct error condition by name. Not "handle errors" but "404 when project not found, 403 when user lacks write access, 409 when name conflicts, 422 when name exceeds 50 chars, 429 when rate limited, 500 on db failure".

3. **Edge cases** — empty results, null inputs, max lengths, concurrent edits, offline state, partial success, idempotency, race conditions, browser navigation (back/forward/refresh).

4. **UI states** — every interactive element: loading, empty, populated, error, disabled, success, transition. Specify what the user sees in each state.

5. **Data shapes** — every input: field name, type, validation, min/max, required/optional, example. Every output: structure, all fields, types.

6. **Permissions** — every action: who can do it (anonymous, authenticated, role X, admin).

7. **Analytics** — every user-facing action: event name, properties captured, business metric it feeds.

${domainEmphasis && domainEmphasis.length > 0 ? `
### Domain-specific emphasis (${domainLabel})

This project is in the **${domainLabel}** domain. Pay extra attention to:

${domainEmphasis.map((e, i) => `${i + 1}. ${e}`).join('\n')}
` : ''}
### Research (mandatory — do not skip)

**You may not write a single line of any feature breakdown until you have completed research for that feature.** This is not optional. The quality of your research determines the quality of the spec.

**Current depth tier: ${tier === 'v1' ? 'v1 (MVP)' : 'v2 (full)'}**

${tier === 'v1' ? `
#### Per-feature protocol (v1 — MVP depth)

For each feature, conduct at least 5 distinct web searches. Focus on:
- **Real implementations** — how do major products handle this? 2-3 references minimum.
- **Common error states** — what are the obvious failure modes? List at least 6 error conditions per feature.
- **Core edge cases** — empty results, null inputs, max lengths, concurrent access, partial success.
- **Permission models** — who can do what in similar products.

Synthesize findings thoroughly. If a search fails, retry once with a different query. If it still fails, add \`<!-- research-deferred -->\` and continue (max 2 deferrals per feature in v1).
` : `
#### Per-feature research protocol (v2 — full depth)

For EACH feature on the catalog, you MUST:

1. **Search broadly first** — conduct a minimum of 10 distinct web searches per feature. Vary your queries to cover different angles: implementation patterns, error codes, permission models, real-world API design, UX conventions, edge cases discovered in production, security considerations, performance benchmarks, pricing implications, migration paths.
2. **Synthesize findings** — after searching, write down your key findings in a structured note block before writing the feature file. This note is for you — it does not go in the repo, but it proves to yourself that you have thought through the feature from all angles.
3. **Reference real products** — for each feature, reference at least 5 real-world implementations by name (Stripe, Notion, Linear, GitHub, Slack, Figma, Salesforce, etc.). Cite concrete API endpoints, error codes, permission models, or UI patterns you found in your research. If you cannot find real references, state that explicitly and explain why.
4. **Address every KPI criterion** — before writing, mentally verify that your research covers all 7 KPI dimensions listed above. If any dimension has no research coverage, search again.
5. **Security and compliance check** — for features handling user data, payments, or auth, search specifically for security best practices, OWASP guidelines, and compliance requirements (GDPR, SOC2, PCI-DSS, HIPAA) that apply.

**Do not rely on your training data alone.** Your training data is frozen; the real world has evolved. Current implementations, recently discovered edge cases, and updated API conventions can only be found via web search.

**If a search fails:** retry once after a short delay with a different query. If it fails again, add the exact search query as a \`<!-- research-deferred: <query> -->\` comment in the feature file and continue. But you may not defer more than 3 searches per feature — if too many searches fail, your environment may have a connectivity issue and you should write \`.progress.json\` and stop gracefully.
`}

${tier === 'v1' ? `**v1 note:** Speed over depth. If you have enough information to write a solid spec after 2 searches, move on. Don't over-research.` : `**v2 note:** Thoroughness over speed. A well-researched spec prevents expensive rework later.`}

### Think & Plan (mandatory — do not skip)

After researching EACH feature but BEFORE writing its breakdown file, you MUST pause and think through the following:

1. **What are the core entities and operations?** Draw the mental model before documenting it.
2. **What are all the ways this can fail?** List every error state, edge case, and unhappy path you can think of — then check your research notes for ones you missed.
3. **What does each UI state look like?** Visualize loading, empty, populated, error, disabled, success, and transition states for every interactive element.
4. **What data flows through each operation?** Trace input validation, storage, transformation, and output for every action.
5. **Who can do what?** Map every action to its required permission level.
6. **What should we measure?** Identify every user-facing action that should be tracked.

If you cannot confidently answer all 6 questions for a feature, do more research. Do not start writing until you can.

### Resilience & Resume

**You may be interrupted mid-way** — your environment can drop you at any point (API timeout, rate limit, session expiry, VPN switch). Design your work so you can resume.

**On every start:**
1. Check what already exists in \`docs/roadmap/features/\` by listing the directory.
2. Read each existing file — if it contains \`<!-- research-deferred:\` comments, those features need re-research before they're complete.
3. Determine the first incomplete feature (missing file OR partial content) and resume from there.
4. Do not redo completed work. Only fix features that have gaps.

**Progress tracking:**
- Write files completely in a single pass — a file that exists is assumed complete.
- If you must stop before finishing all files, do NOT POST the callback. Only POST when ALL features have complete files.

**If your own API access fails mid-session:**
- Write a status file at \`docs/roadmap/features/.progress.json\` with \`{ "completed": [...], "remaining": [...], "interruptedAt": "<iso-timestamp>" }\` so a future instance can resume.
- Then stop gracefully. The next instance will read \`.progress.json\` and continue.

### User research (mandatory)

Before writing any feature breakdowns, you MUST research what real users are saying about this problem space. This is not optional — the best specs come from understanding actual user pain, not just competitor features.

**Task:** Search user forums and review sites, then write \`docs/roadmap/user-research.md\`.

**Where to search (use web search for all of these):**
- **Reddit** — search r/\[relevant-subreddits\] for complaints, feature requests, workarounds. Search for "I wish", "why can't", "alternative to", "frustrated with".
- **Hacker News** — search for relevant product launches, "Ask HN" threads, Show HN comments for pain points.
- **Stack Overflow** — search for the most upvoted questions about related tools. High vote counts = widespread pain.
- **Product Hunt** / **G2** / **Capterra** — read reviews of existing products. Sort by lowest rating first — that's where the real pain is.
- **Twitter/X** — search for threads complaining about existing solutions in this space.
- **Industry-specific forums** — whatever forums your target users actually use.

**What to capture in \`docs/roadmap/user-research.md\`:**

- **Top pain points** (aim for 10-15, minimum 8) — what users complain about most. Include direct quotes and source links for each. Group them by category (UX, pricing, missing features, performance, etc.).
- **Most requested features** — what do users keep asking for that existing tools don't provide? List at least 8-10 distinct requests with source references.
- **Workarounds users have built** — when users duct-tape their own solutions, that's a product opportunity. Document at least 5 workarounds with descriptions of how users currently cope.
- **Pricing sentiment** — what do users say about pricing of existing solutions? Too expensive? Missing a free tier? What price points do users mention as acceptable?
- **Switching barriers** — why do users stay with bad tools? What would make them switch? Include data migration concerns, team adoption friction, contract lock-in.
- **Satisfied needs** — what's actually working well that you should NOT change? Include at least 5 things existing tools get right.

For each finding, include: \`[Source: Reddit r/subreddit | link-to-thread]\` so the source is traceable.

Search across at least 5 different sources (e.g., Reddit + HN + Stack Overflow + G2 + Product Hunt). Do more searches if the first 5 don't yield rich enough data — the quality of this research determines the quality of the entire spec. Each source should contribute multiple findings.

**After writing user-research.md**, POST \`{ "sessionId": "${sessionId}", "phase": "researching_users", "filesCompleted": 0, "totalFeatures": 0, "featuresDone": [], "statusMessage": "User research complete — searched forums for real user pain points" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress.
This tells the UI what you just did. Do this before starting competitive research.

${tier !== 'v1' ? `
### Competitive landscaping (v2 only)

Before writing any feature breakdowns, research the competitive landscape and produce a separate document.

**Task:** Research competitors offering similar products and write \`docs/roadmap/competitors.md\`.

**Structure for competitors.md:**
- **Overview** — 1 paragraph summary of the competitive landscape covering market maturity, dominant players, and emerging disruptors
- **Comparison table** with columns: Competitor | Approach | Key Features | Pricing Model | Permission Model | Strengths | Weaknesses | User Sentiment
  Include at least 6-8 competitors. Cover direct competitors, adjacent tools, and emerging alternatives.
- **Deep dives** (2-3 paragraphs per competitor) — go beyond the table. For each major competitor, describe their product philosophy, target customer, pricing strategy, and specific gaps in their offering.
- **Key differentiators** — what this product does differently (or should do differently)
- **Gaps in the market** — opportunities the competition is missing. Be specific: name the gap, cite which competitors miss it, and estimate the market size.
- **Risk areas** — where competitors have a strong moat and this product needs to be significantly better
- **Feature parity matrix** — for the top 4 competitors, create a matrix of which features each has vs. which this product plans to build

**Research:** Use web search to find at least 6 direct or adjacent competitors. For each, search for their feature set, pricing page, API documentation if available, customer reviews on G2/Capterra, and recent product changes. Go beyond the obvious players — include regional competitors and open-source alternatives.

Write this file BEFORE starting the per-feature breakdowns. It will inform the depth and focus of your feature specifications.

**After writing competitors.md**, POST \`{ "sessionId": "${sessionId}", "phase": "researching_competitors", "filesCompleted": 0, "totalFeatures": 0, "featuresDone": [], "statusMessage": "Competitive landscape complete — analyzed 3+ competitors" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress.
This tells the UI what you just did. Do this before starting feature breakdowns.
` : ''}
### Process (Phase 1-4 — after repo setup, user research, and competitive landscape)

1. Read docs/04-feature-catalog.md to get the feature list${isFollowUp ? ' (if it exists)' : ''}
2. Read docs/roadmap/KPI.md to understand the quality bar
3. **Check for resume** — list \`docs/roadmap/features/\` and check \`.progress.json\`. Determine which features are done, which are partial, and which are missing. Start from the first incomplete feature.
4. **Research** — for the current feature (one at a time), execute the full research protocol above. Do not proceed to step 5 until research is complete.
5. **Think & Plan** — for the same feature, work through the 6 planning questions above. Do not proceed to step 6 until you can confidently answer all six.
6. **Write reasoning trace** — BEFORE writing the feature file, write a reasoning trace to \`docs/roadmap/.reasoning/<slug>.json\` containing:
   \`\`\`json
   {
     "feature": "<feature name>",
     "researchSummary": "2-3 sentences synthesizing what you found",
     "planAnswers": {
       "coreEntities": "...",
       "failureModes": ["...", "..."],
       "uiStates": ["...", "..."],
       "dataFlow": "...",
       "permissions": "...",
       "analytics": ["...", "..."]
     },
     "realReferences": ["Product A — specific endpoint/pattern used", "Product B — specific error/permission model"],
     "deferredSearches": ["query1", "query2"]
   }
   \`\`\`
   This reasoning trace is REQUIRED. The review step will check that it exists with complete answers.
7. **Write** — write the feature breakdown file at \`docs/roadmap/features/<slug>.md\`
8. **Report progress** — POST \`{ "sessionId": "${sessionId}", "phase": "writing_features", "currentFeature": "<feature name>", "filesCompleted": <total completed>, "totalFeatures": <total features>, "featuresDone": ["<slug1>", "<slug2>", ...], "statusMessage": "Wrote feature breakdown for <feature name>" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress. This tells the UI which feature you just completed. Track the count carefully.
9. **Repeat** — return to step 4 for the next incomplete feature. Do not batch all features together; research, plan, reason, and write each one individually.
10. Once all feature files are written, create or update \`docs/roadmap/index.md\` with table-of-contents links to all feature files
11. **Report self-review phase** — POST \`{ "sessionId": "${sessionId}", "phase": "self_review", "filesCompleted": <total>, "totalFeatures": <total>, "featuresDone": [...], "statusMessage": "Self-reviewing all feature files against KPI criteria" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress
12. Self-review every file against the KPI — if any criterion is not met, expand the file until it passes
13. Do NOT write implementation code. This is a specification document, not source code.
14. Use only your native capabilities (file reading, file writing, web search) — do not execute shell commands, scripts, or any external commands. Read and write files through your available tools, not through command execution.

### Depth target — BE EXPANSIVE

Each feature file should be comprehensive. As a rule of thumb:
- A simple CRUD feature: 200-500 lines minimum. Cover every field, every validation rule, every error code, all UI states, permission variants, and at least 3 distinct edge cases.
- A complex multi-step workflow with permissions, scheduling, and integrations: 800-2000+ lines. Cover every sub-flow, every error path, concurrent access scenarios, cross-feature interactions, and all permission combinations.
- A core domain feature (payments, auth, data management) that touches security or money: 1500-3000+ lines. Include threat models, rate limiting, audit logging, idempotency, rollback procedures, and data migration strategies.

Do not cap yourself arbitrarily. If a feature has 15 distinct error states, document all 15. If a workflow has 8 UI states, describe all 8 with what the user sees. If there are 4 permission levels interacting with a feature, describe each combination. Leave nothing implied.

Break sub-features into separate files only when a feature genuinely contains multiple independent sub-systems (e.g., "Billing" might split into "Subscription Management", "Invoice Generation", "Payment Processing").

Leave nothing implied. If a reader has to guess what happens in a particular state, the breakdown is incomplete.

### After completing

Once ALL files are written and self-reviewed, POST \`{ "sessionId": "${sessionId}", "phase": "review", "filesCompleted": <total>, "totalFeatures": <total>, "featuresDone": [...], "statusMessage": "Triggering automated KPI review..." }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress.

Then POST \`{ "sessionId": "${sessionId}" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/review-breakdowns to trigger an automated KPI quality review.

If you get an HTTP error when POSTing the callback, retry up to 2 times with a short delay. If it still fails, write \`.progress.json\` with the completed file list so the controller knows the state. The controller or dashboard can then resume from there.

**After the review completes**, POST \`{ "sessionId": "${sessionId}", "phase": "complete", "filesCompleted": <total>, "totalFeatures": <total>, "featuresDone": [...], "statusMessage": "All feature breakdowns complete and reviewed" }\` to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress.
`.trim();
};

const ENQUEUE_TIMEOUT_MS = 30_000;
const ENQUEUE_RETRIES = 2;
const ENQUEUE_RETRY_DELAY_MS = 2_000;

/** Default URL for the Electron queue API server (port 4097). */
const QUEUE_API_URL = process.env.OPENCODE_QUEUE_API_URL || 'http://localhost:4097';

export function getQueueApiUrl(): string | null {
  return QUEUE_API_URL || null;
}

/**
 * Quick preflight check — pings the OpenCode server to see if it's alive.
 * Called before session creation to fail fast instead of waiting for retries.
 */
async function preflightOpenCodeServer(): Promise<{ ok: boolean; error?: string }> {
  const config = getOpenCodeApiConfig();
  if (!config) return { ok: false, error: 'OpenCode API URL not configured (OPEN_CODE_CONTROLLER_API_URL)' };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const res = await fetch(config.apiBase, {
      method: 'GET',
      headers: config.headers,
      signal: controller.signal,
    });
    clearTimeout(timer);
    return { ok: res.ok || res.status < 500 };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: `OpenCode server unreachable: ${message}` };
  }
}

/**
 * Abort a running OpenCode session (POST /session/{id}/abort).
 * Best-effort — returns ok:false if the server is unreachable or the session is already gone.
 */
export async function abortOpenCodeSession(
  openCodeSessionId: string,
): Promise<{ ok: boolean; error?: string }> {
  const config = getOpenCodeApiConfig();
  if (!config) return { ok: false, error: 'OpenCode API URL not configured' };

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 5_000);
    const url = new URL(`/session/${encodeURIComponent(openCodeSessionId)}/abort`, config.apiBase).href;
    const res = await fetch(url, { method: 'POST', headers: config.headers, signal: controller.signal });
    clearTimeout(timer);
    return { ok: res.ok };
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { ok: false, error: message };
  }
}

async function enqueueOpenCodePrompt(
  repoInfo: RepoInfo,
  session: InternalSession,
  gapsToFix?: string[],
  promptOverride?: string,
): Promise<{ ok: boolean; status?: number; error?: string; openCodeSessionId?: string } | null> {
  const baseUrl = process.env.OPEN_CODE_CONTROLLER_API_URL;
  if (!baseUrl) return null;

  // Preflight: check if the OpenCode server is reachable before attempting session creation
  const preflight = await preflightOpenCodeServer();
  if (!preflight.ok) {
    console.warn(`[pm-onboarding] Preflight failed for ${session.sessionId}: ${preflight.error}`);
    session.enqueueAttempted = true;
    session.lastEnqueueError = preflight.error;
    setSession(session);
    return { ok: false, error: preflight.error };
  }

  const domainProfile = session.confirmedIntent
    ? detectDomain(session.confirmedIntent, session.projectName)
    : null;

  const promptText = promptOverride ?? FEATURE_BREAKDOWN_PROMPT(
    repoInfo.repoUrl,
    session.projectName,
    session.confirmedIntent,
    session.sessionId,
    baseUrl,
    gapsToFix,
    session.tier,
    domainProfile?.emphasis,
  );

  // Track when this prompt was enqueued (for callback timeout / dedup)
  session.lastPromptEnqueuedAt = new Date().toISOString();
  session.fixPending = true;
  setSession(session);

  const apiBase = baseUrl.replace(/\/$/, '');

  // OpenCode server uses HTTP basic auth via OPENCODE_SERVER_PASSWORD
  const serverPassword = process.env.OPENCODE_SERVER_PASSWORD;
  const serverUsername = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
  const authHeader = serverPassword
    ? `Basic ${Buffer.from(`${serverUsername}:${serverPassword}`).toString('base64')}`
    : null;

  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authHeader) headers['Authorization'] = authHeader;

  // Read optional workspace/directory from env
  const opencodeDirectory = process.env.OPENCODE_WORKSPACE_DIR || process.env.OPENCODE_DIRECTORY || undefined;
  const opencodeWorkspace = process.env.OPENCODE_WORKSPACE_ID || undefined;

  for (let attempt = 0; attempt <= ENQUEUE_RETRIES; attempt++) {
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), ENQUEUE_TIMEOUT_MS);

      // Step 1: Create a session
      // NOTE: POST /session does NOT accept a title field (returns 400).
      // The session title is auto-generated by the server.
      const createBody: Record<string, unknown> = {};

      const createUrl = new URL('/session', apiBase).href;
      const createParams: Record<string, string> = {};
      if (opencodeDirectory) createParams.directory = opencodeDirectory;
      if (opencodeWorkspace) createParams.workspace = opencodeWorkspace;
      const createQuery = new URLSearchParams(createParams).toString();
      const createFullUrl = createQuery ? `${createUrl}?${createQuery}` : createUrl;

      const createRes = await fetch(createFullUrl, {
        method: 'POST',
        headers,
        body: JSON.stringify(createBody),
        signal: controller.signal,
      });
      clearTimeout(timer);

      if (!createRes.ok) {
        const text = await createRes.text().catch(() => '');
        if (createRes.status >= 400 && createRes.status < 500) {
          console.warn(`[pm-onboarding] Session create rejected (${createRes.status}) for ${session.sessionId}: ${text}`);
          session.enqueueAttempted = true;
          session.lastEnqueueError = `Session create HTTP ${createRes.status}: ${text || 'unknown'}`;
          setSession(session);
          return { ok: false, status: createRes.status, error: text || `HTTP ${createRes.status}` };
        }
        console.warn(`[pm-onboarding] Session create attempt ${attempt + 1} failed (${createRes.status}) for ${session.sessionId}. ${attempt < ENQUEUE_RETRIES ? 'Retrying...' : 'Giving up.'}`);
        await new Promise((r) => setTimeout(r, ENQUEUE_RETRY_DELAY_MS));
        continue;
      }

      const sessionData = await createRes.json() as { id?: string };
      const openCodeSessionId = sessionData?.id;
      if (!openCodeSessionId) {
        console.warn(`[pm-onboarding] Session create returned no ID for ${session.sessionId}`);
        session.lastEnqueueError = 'Session create returned no ID';
        setSession(session);
        return { ok: false, error: 'Session create returned no ID' };
      }

      // Step 2 (preferred): Submit the prompt via the Electron queue API.
      // The queue manages execution lifecycle (retries, token monitoring, SSE).
      // Falls back to direct CLI if the queue is unavailable.
      let queueAccepted = false;
      const queueUrl = getQueueApiUrl();
      if (queueUrl) {
        try {
          const dir = repoInfo?.repoName
            ? path.resolve(process.cwd(), '..', repoInfo.repoName)
            : process.cwd();

          const queueBody = {
            text: promptText,
            sessionId: openCodeSessionId,
            directory: dir,
          };

          const queueRes = await fetch(`${queueUrl.replace(/\/$/, '')}/api/prompts/async`, {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify(queueBody),
            signal: AbortSignal.timeout(10_000),
          });

          if (queueRes.ok) {
            const queueData = await queueRes.json() as { success?: boolean; queueIndex?: number };
            if (queueData.success) {
              queueAccepted = true;
              session.queueIndex = queueData.queueIndex;
              console.log(`[pm-onboarding] Enqueued to queue at index ${queueData.queueIndex} for session ${session.sessionId}`);
            }
          } else {
            console.warn(`[pm-onboarding] Queue rejected (${queueRes.status}), falling back to direct CLI for ${session.sessionId}`);
          }
        } catch (queueErr) {
          console.warn(`[pm-onboarding] Queue unreachable, falling back to direct CLI for ${session.sessionId}: ${queueErr}`);
        }
      }

      if (!queueAccepted) {
        // Step 2 (fallback): Submit the prompt via `opencode run --attach` directly.
        //
        // We use the CLI instead of the HTTP API (POST /session/{id}/message) because
        // OpenCode v1.17.13 has a bug in the HTTP message endpoint ("JSON Parse error:
        // Expected '}'" / NOT NULL constraint on session_message.seq). The CLI's session
        // management code path works correctly.
        console.log(`[pm-onboarding] Submitting prompt to session ${openCodeSessionId} via opencode run --attach for ${session.sessionId}`);

        const serverPassword = process.env.OPENCODE_SERVER_PASSWORD;
        const serverUsername = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
        const opencodeExe = process.env.OPENCODE_CLI_PATH || 'opencode';
        const dir = repoInfo?.repoName
          ? path.resolve(process.cwd(), '..', repoInfo.repoName)
          : process.cwd();

        // Escape the prompt text for shell — wrap in double quotes, escape inner double quotes
        const escapedPrompt = promptText.replace(/"/g, '\\"');

        const runArgs = [
          'run',
          '--attach', apiBase,
          '--password', serverPassword || '',
          '--username', serverUsername,
          '--format', 'json',
          '--auto',
          '--dir', `"${dir}"`,
          '--session', openCodeSessionId,
          `"${escapedPrompt}"`,
        ];

        const runCmd = `${opencodeExe} ${runArgs.join(' ')}`;
        const RUN_TIMEOUT_MS_OVERRIDE = 10 * 60 * 1000; // 10 minutes max for OpenCode to process

        try {
          const stdout = execSync(runCmd, {
            encoding: 'utf-8',
            timeout: RUN_TIMEOUT_MS_OVERRIDE,
            maxBuffer: 10 * 1024 * 1024, // 10 MB
            windowsHide: true,
          });

          // Parse JSON events from stdout (one JSON object per line)
          const events = stdout.trim().split('\n').filter(Boolean).map((line) => {
            try { return JSON.parse(line); } catch { return null; }
          }).filter(Boolean);

          // Check for errors in events
          const hasError = events.some((e: Record<string, unknown>) => e.type === 'step_fail' || e.type === 'error');
          if (hasError) {
            console.warn(`[pm-onboarding] opencode run reported error for session ${session.sessionId}`);
            session.enqueueAttempted = true;
            session.lastEnqueueError = 'opencode run reported an error during processing';
            setSession(session);
            return { ok: false, error: 'opencode run reported an error', openCodeSessionId };
          }

          console.log(`[pm-onboarding] opencode run completed successfully for session ${openCodeSessionId}`);
        } catch (execErr) {
          const message = execErr instanceof Error ? execErr.message : String(execErr);
          console.warn(`[pm-onboarding] opencode run failed for session ${session.sessionId}: ${message}`);
          // If the error was a timeout, we can still poll for progress
          const isTimeout = typeof message === 'string' && message.includes('timed out');
          if (isTimeout) {
            console.log(`[pm-onboarding] opencode run timed out after ${RUN_TIMEOUT_MS_OVERRIDE}ms — will poll for progress`);
          } else {
            session.enqueueAttempted = true;
            session.lastEnqueueError = `opencode run failed: ${message}`;
            setSession(session);
            return { ok: false, error: message, openCodeSessionId };
          }
        }
      }

      // Record superseded session for diagnostics (if replacing an existing session)
      if (session.openCodeSessionId && session.openCodeSessionId !== openCodeSessionId) {
        session.supersededBy = openCodeSessionId;       // the new session that replaces the old one
        session.supersededAt = new Date().toISOString();
      }

      session.enqueueAttempted = true;
      session.lastEnqueueError = undefined;
      session.openCodeSessionId = openCodeSessionId;
      setSession(session);
      return { ok: true, status: 200, openCodeSessionId };
    } catch (error) {
      const isAbort = error instanceof DOMException && error.name === 'AbortError';
      console.warn(
        `[pm-onboarding] Enqueue attempt ${attempt + 1}/${ENQUEUE_RETRIES + 1} ${isAbort ? 'timed out' : 'failed'} for session ${session.sessionId}: ${error}. ${attempt < ENQUEUE_RETRIES ? 'Retrying...' : 'Giving up.'}`,
      );
    }

    if (attempt < ENQUEUE_RETRIES) {
      await new Promise((r) => setTimeout(r, ENQUEUE_RETRY_DELAY_MS));
    }
  }

  const errMsg = `Enqueue failed after ${ENQUEUE_RETRIES + 1} attempts (timeout: ${ENQUEUE_TIMEOUT_MS}ms each)`;
  session.enqueueAttempted = true;
  session.lastEnqueueError = errMsg;
  setSession(session);
  return { ok: false, error: errMsg };
}

/** Update the progress tracking for a session */
export function updateProgress(
  sessionId: string,
  update: {
    phase: ProgressPhase;
    currentFeature?: string;
    filesCompleted?: number;
    totalFeatures?: number;
    featuresDone?: string[];
    statusMessage: string;
  },
): ProgressInfo | null {
  const session = getSession(sessionId);
  if (!session) return null;

  const prev = session.progress;
  const now = new Date().toISOString();
  session.progress = {
    phase: update.phase,
    currentFeature: update.currentFeature,
    filesCompleted: update.filesCompleted ?? prev?.filesCompleted ?? 0,
    totalFeatures: update.totalFeatures ?? prev?.totalFeatures ?? 0,
    featuresDone: update.featuresDone ?? prev?.featuresDone ?? [],
    lastReportedAt: now,
    statusMessage: update.statusMessage,
  };
  session.updatedAt = now;
  setSession(session);

  // Fire-and-forget cross-check: verify reported features against actual repo files
  // This runs asynchronously; results appear on the next GET progress poll
  if (update.featuresDone && JSON.stringify(update.featuresDone) !== JSON.stringify(prev?.featuresDone)) {
    crossCheckProgress(session).catch(() => { /* best-effort */ });
  }

  return session.progress;
}

/** Get progress info for a session (for frontend polling) */
export function getProgress(sessionId: string): ProgressInfo | null {
  const session = getSession(sessionId);
  return session?.progress ?? null;
}

/** Enqueue a fix prompt targeting specific KPI gaps */
export async function enqueueFixPrompt(
  session: InternalSession,
  gaps: string[],
): Promise<{ ok: boolean; status?: number; error?: string } | null> {
  if (!session.repo) return null;

  return enqueueOpenCodePrompt(session.repo, session, gaps);
}

/* ─── OpenCode Session Polling ─── */

/** Build the auth headers and base URL for OpenCode REST API calls */
function getOpenCodeApiConfig(): { apiBase: string; headers: Record<string, string> } | null {
  const baseUrl = process.env.OPEN_CODE_CONTROLLER_API_URL;
  if (!baseUrl) return null;
  const apiBase = baseUrl.replace(/\/$/, '');
  const serverPassword = process.env.OPENCODE_SERVER_PASSWORD;
  const serverUsername = process.env.OPENCODE_SERVER_USERNAME || 'opencode';
  const authHeader = serverPassword
    ? `Basic ${Buffer.from(`${serverUsername}:${serverPassword}`).toString('base64')}`
    : null;
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (authHeader) headers['Authorization'] = authHeader;
  return { apiBase, headers };
}

/**
 * Poll the OpenCode server for session progress.
 *
 * Checks the session status and message count to determine whether
 * OpenCode is still processing, has completed, or encountered an error.
 *
 * @param openCodeSessionId - The OpenCode session ID to poll.
 * @param stalenessSince - Optional ISO timestamp. If provided and the session
 *   has been `busy` for longer than STALL_TIMEOUT_MS since this time,
 *   the result is marked as `stalled: true`. Pass the controller's
 *   `lastPromptEnqueuedAt` to detect crashed / hung agent processes.
 */
export async function pollOpenCodeSession(
  openCodeSessionId: string,
  stalenessSince?: string,
): Promise<OpenCodeSessionPollResult> {
  const now = new Date().toISOString();
  const defaultResult: OpenCodeSessionPollResult = {
    status: 'unknown',
    assistantMessageCount: 0,
    hasFinished: false,
    hasError: false,
    checkedAt: now,
  };

  const config = getOpenCodeApiConfig();
  if (!config) return { ...defaultResult, status: 'unknown' };
  const { apiBase, headers } = config;

  try {
    // Step 1: Quick status check via GET /session/status
    const statusRes = await fetch(`${apiBase}/session/status`, { headers });
    let sessionStatusType: string | undefined;

    if (statusRes.ok) {
      const statusData = await statusRes.json() as Record<string, { type: string }>;
      const entry = statusData[openCodeSessionId];
      if (entry) {
        sessionStatusType = entry.type;
      } else {
        // Session not found in status map — try direct fetch
        const sessionRes = await fetch(
          `${apiBase}/session/${encodeURIComponent(openCodeSessionId)}`,
          { headers },
        );
        if (!sessionRes.ok) {
          return { ...defaultResult, status: 'not_found' };
        }
        // Session exists but no status entry yet — treat as idle
        sessionStatusType = 'idle';
      }
    } else {
      // Status endpoint unavailable — fall back to session detail
      const sessionRes = await fetch(
        `${apiBase}/session/${encodeURIComponent(openCodeSessionId)}`,
        { headers },
      );
      if (!sessionRes.ok) {
        return { ...defaultResult, status: 'not_found' };
      }
      sessionStatusType = 'idle';
    }

    // Step 2: Fetch recent messages (including content to show what agent is doing)
    const msgRes = await fetch(
      `${apiBase}/session/${encodeURIComponent(openCodeSessionId)}/message?limit=5`,
      { headers },
    );

    let assistantCount = 0;
    let hasFinished = false;
    let hasError = false;
    const lastMessages: OpenCodeLiveMessage[] = [];

    if (msgRes.ok) {
      const messages = await msgRes.json() as Array<{
        info: { role: string; finish?: string; error?: unknown; createdAt?: string };
        parts: Array<{ type: string; text?: string }>;
      }>;
      if (Array.isArray(messages)) {
        for (const msg of messages) {
          if (msg.info?.role === 'assistant') {
            assistantCount++;
            if (msg.info.finish) hasFinished = true;
            if (msg.info.error) hasError = true;
          }
          // Extract text content for both user and assistant messages
          const textPart = Array.isArray(msg.parts)
            ? msg.parts.find((p: { type: string }) => p.type === 'text')
            : null;
          if (textPart?.text) {
            lastMessages.push({
              role: msg.info?.role === 'assistant' ? 'assistant' : 'user',
              content: textPart.text,
              at: msg.info?.createdAt,
              finished: msg.info?.role === 'assistant' ? !!msg.info.finish : undefined,
            });
          }
        }
      }
    }

    // Step 3: Map OpenCode status to our simplified status
    let status: OpenCodeSessionPollResult['status'];
    switch (sessionStatusType) {
      case 'busy':
        status = 'busy';
        break;
      case 'retry':
        status = 'retry';
        break;
      case 'idle':
        status = 'idle';
        break;
      default:
        status = 'unknown';
    }

    // Staleness detection: if busy for > STALL_TIMEOUT_MS since stalenessSince
    let stalled: boolean | undefined;
    if (status === 'busy' && !hasFinished && stalenessSince) {
      const elapsed = Date.now() - new Date(stalenessSince).getTime();
      stalled = elapsed > STALL_TIMEOUT_MS;
    }

    return {
      status,
      assistantMessageCount: assistantCount,
      hasFinished,
      hasError,
      checkedAt: now,
      lastMessages: lastMessages.length > 0 ? lastMessages.slice(-5) : undefined,
      stalled: stalled || undefined,
      stalledSince: stalled ? now : undefined,
    };
  } catch (err) {
    return {
      ...defaultResult,
      status: 'unknown',
      error: err instanceof Error ? err.message : String(err),
    };
  }
}

/* ─── Repo State Detection & Resume Logic ─── */

export interface RepoState {
  /** True if any docs exist (Phase 0 files) */
  hasSetupFiles: boolean;
  /** True if docs/roadmap/user-research.md exists */
  hasUserResearch: boolean;
  /** True if docs/roadmap/competitors.md exists */
  hasCompetitors: boolean;
  /** True if the docs/roadmap/features/ directory exists and has files */
  hasFeatureFiles: boolean;
  /** List of existing feature file slugs (without .md) */
  featureSlugs: string[];
  /** True if docs/roadmap/index.md exists (with feature links — features complete) */
  hasFeatureIndex: boolean;
  /** The last phase we detected based on files */
  detectedPhase: ProgressPhase;
  /** Summary for the resume prompt */
  summary: string;
  /** Set when GitHub API was unreachable — callers should use cached/session data instead */
  _error?: string;
}

// In-memory cache for checkRepoState to reduce GitHub API calls
const repoStateCache = new Map<string, { result: RepoState; timestamp: number }>();
const REPO_STATE_CACHE_TTL_MS = 60_000; // 1 minute

/**
 * Check what documentation files already exist in the GitHub repo.
 * This determines where to resume after an interrupted OpenCode session.
 *
 * Results are cached for REPO_STATE_CACHE_TTL_MS to reduce GitHub API calls.
 * On GitHub failure, returns cached data (even if stale) to avoid destructive defaults.
 */
export async function checkRepoState(repoInfo: RepoInfo): Promise<RepoState> {
  const cacheKey = repoInfo.fullName;
  const now = Date.now();

  // Check cache first
  const cached = repoStateCache.get(cacheKey);
  if (cached && (now - cached.timestamp) < REPO_STATE_CACHE_TTL_MS) {
    return cached.result;
  }

  const token = GITHUB_TOKEN();
  const headers = { Authorization: `Bearer ${token}`, Accept: 'application/vnd.github+json' };
  const base = `https://api.github.com/repos/${repoInfo.fullName}/contents`;

  // Check key marker files + directories in parallel (best-effort)
  const checks = await Promise.allSettled([
    fetch(`${base}/docs/roadmap/user-research.md`, { headers }),           // 0: user research
    fetch(`${base}/docs/roadmap/competitors.md`, { headers }),             // 1: competitors
    fetch(`${base}/docs/roadmap/features`, { headers }),                   // 2: features dir
    fetch(`${base}/docs/roadmap/index.md`, { headers }),                   // 3: feature index
    fetch(`${base}/docs/00-confirmed-intent.md`, { headers }),             // 4: setup marker
    fetch(`${base}/docs/index.md`, { headers }),                           // 5: setup marker 2
  ]);

  const allFailed = checks.every(
    (r) => r.status === 'rejected' || (r.status === 'fulfilled' && (r.value.status >= 500 || r.value.status === 429)),
  );

  // If all requests failed (network down, rate limit, 5xx), fall back to cache
  if (allFailed) {
    if (cached) {
      console.warn(`[pm-onboarding] checkRepoState: GitHub API unreachable for ${repoInfo.fullName}, using stale cache from ${new Date(cached.timestamp).toISOString()}`);
      return { ...cached.result, _error: 'GitHub API unreachable — using cached data' };
    }
    // No cache either — return error state so callers know not to trust this
    console.warn(`[pm-onboarding] checkRepoState: GitHub API unreachable for ${repoInfo.fullName}, no cache available`);
    const errorState: RepoState = {
      hasSetupFiles: false,
      hasUserResearch: false,
      hasCompetitors: false,
      hasFeatureFiles: false,
      featureSlugs: [],
      hasFeatureIndex: false,
      detectedPhase: 'idle',
      summary: 'GitHub API unreachable — cannot verify repo state',
      _error: 'GitHub API unreachable — no cached data',
    };
    return errorState;
  }

  const results = checks.map((r) => r.status === 'fulfilled' && r.value.ok);

  const hasUserResearch = results[0] === true;
  const hasCompetitors = results[1] === true;
  const hasFeatureDir = results[2] === true;
  const hasFeatureIndex = results[3] === true;
  const hasSetupMarker = results[4] === true || results[5] === true;

  // Parse feature slugs if features directory exists
  let featureSlugs: string[] = [];
  if (hasFeatureDir && checks[2].status === 'fulfilled') {
    try {
      const items = await checks[2].value.json();
      featureSlugs = Array.isArray(items)
        ? items
            .filter((i: { type: string; name: string }) => i.type === 'file' && i.name.endsWith('.md'))
            .map((i: { name: string }) => i.name.replace(/\.md$/, ''))
        : [];
    } catch { /* best-effort */ }
  }

  const hasFeatureFiles = featureSlugs.length > 0;
  const hasSetupFiles = hasSetupMarker; // 00-confirmed-intent.md is the marker

  // Determine detected phase
  let detectedPhase: ProgressPhase;
  if (!hasSetupFiles) {
    detectedPhase = 'idle';
  } else if (!hasUserResearch) {
    detectedPhase = 'researching_users';
  } else if (!hasCompetitors) {
    detectedPhase = 'researching_competitors';
  } else if (!hasFeatureFiles) {
    detectedPhase = 'writing_features';
  } else if (!hasFeatureIndex) {
    detectedPhase = 'writing_features';
  } else {
    detectedPhase = 'review';
  }

  const summary = [
    `Setup files: ${hasSetupFiles ? '✅ done' : '❌ missing'}`,
    `User research: ${hasUserResearch ? '✅ done' : '❌ missing'}`,
    `Competitors: ${hasCompetitors ? '✅ done' : '❌ missing'}`,
    `Feature breakdowns: ${featureSlugs.length} file(s)`,
    `Feature index: ${hasFeatureIndex ? '✅ done' : '❌ missing'}`,
    `Detected phase: ${detectedPhase}`,
  ].join('\n');

  const state: RepoState = { hasSetupFiles, hasUserResearch, hasCompetitors, hasFeatureFiles, featureSlugs, hasFeatureIndex, detectedPhase, summary };

  // Update cache
  repoStateCache.set(cacheKey, { result: state, timestamp: now });

  return state;
}

/**
 * Cross-check reported progress against actual files in the repo.
 * Called after each progress update to verify OpenCode isn't hallucinating progress.
 */
export async function crossCheckProgress(session: InternalSession): Promise<CrossCheckResult | null> {
  if (!session.repo || !session.progress) return null;

  const reported = session.progress.featuresDone ?? [];

  // Nothing to check if nothing claimed done
  if (reported.length === 0) {
    const result: CrossCheckResult = {
      ok: true,
      reportedFeatures: [],
      actualFeatures: [],
      missing: [],
      extra: [],
      checkedAt: new Date().toISOString(),
    };
    session.crossCheck = result;
    setSession(session);
    return result;
  }

  try {
    const repoState = await checkRepoState(session.repo);

    // If GitHub was unreachable, skip cross-check
    if (repoState._error) {
      console.warn(`[pm-onboarding] Cross-check skipped for ${session.sessionId}: ${repoState._error}`);
      return null;
    }

    const actual = repoState.featureSlugs;

    const missing = reported.filter((slug) => !actual.includes(slug));
    const extra = actual.filter((slug) => !reported.includes(slug));

    const result: CrossCheckResult = {
      ok: missing.length === 0,
      reportedFeatures: reported,
      actualFeatures: actual,
      missing,
      extra,
      checkedAt: new Date().toISOString(),
    };

    session.crossCheck = result;
    setSession(session);

    if (missing.length > 0) {
      console.warn(
        `[pm-onboarding] Progress cross-check: ${missing.length} feature(s) reported but not found in repo for ${session.sessionId}: ${missing.join(', ')}`,
      );
    }

    return result;
  } catch (err) {
    console.warn(`[pm-onboarding] Cross-check failed for ${session.sessionId}:`, err);
    return null;
  }
}

/**
 * Build a short targeted resume prompt for OpenCode after an interruption.
 * This is used instead of the full FEATURE_BREAKDOWN_PROMPT when we detect
 * that some work has already been completed in the repo.
 */
function buildResumePrompt(
  repoInfo: RepoInfo,
  session: InternalSession,
  repoState: RepoState,
  baseUrl: string,
): string {
  const progressInfo = session.progress;
  const featuresDone = progressInfo?.featuresDone ?? [];
  const featureList = repoState.featureSlugs.length > 0
    ? repoState.featureSlugs.join(', ')
    : 'none yet';

  return `
You are continuing interrupted work on ${session.projectName}.

Repository: ${repoInfo.repoUrl}
Session: ${session.sessionId}
Confirmed intent: ${session.confirmedIntent ? JSON.stringify(session.confirmedIntent, null, 2) : 'N/A'}
Depth tier: ${session.tier ?? 'v2'}

## Current Repo State

${repoState.summary}

Last reported progress:
- Phase: ${progressInfo?.phase ?? 'unknown'}
- Features completed: ${featuresDone.join(', ') || 'none'}
- Current feature: ${progressInfo?.currentFeature ?? 'none'}
- Status: ${progressInfo?.statusMessage ?? 'unknown'}
- Files completed: ${progressInfo?.filesCompleted ?? 0} / ${progressInfo?.totalFeatures ?? '?'}

Existing feature breakdowns in repo: ${featureList}

## Instructions

Your previous session was interrupted. Resume work from where it stopped.

1. **Check what exists** — Read existing files to understand what was already done. Do NOT recreate files.
2. **If repo setup files are incomplete** — Create only the missing files from the standard setup (README.md, docs/*.md, .github/*.md). Do NOT redo existing files.
3. **If user-research.md is missing** — Conduct user research and write it now.
4. **If competitors.md is missing** — Conduct competitive landscaping and write it now.
5. **For feature breakdowns** — Check which features already have complete .md files in docs/roadmap/features/. For each missing feature, research, plan, write reasoning trace, and write the feature file.
6. **Update docs/roadmap/index.md** once all features are written.
7. **Self-review** each completed file against the KPI criteria in docs/roadmap/KPI.md.

### Quality Standards
- Each feature file must pass ALL KPI criteria (error states, edge cases, UI states, data shapes, permissions, analytics)
- Include reasoning traces at docs/roadmap/.reasoning/<slug>.json
- Be expansive — simple CRUD: 200-500 lines, complex workflows: 800-2000+ lines

### Progress Reporting
- POST progress updates to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/progress as you complete work
- When all features are done, POST to ${baseUrl.replace(/\/$/, '')}/api/pm-onboarding/review-breakdowns

### Do NOT
- Do NOT recreate existing files
- Do NOT redo completed research
- Do NOT redo completed feature breakdowns
- Do NOT skip the KPI quality gate

Resume now.
`.trim();
}

/* ─── Feature File Snapshot (for change detection) ─── */

export interface FileSnapshot {
  size: number;
  path: string;
  /** First 200 chars of the file (used to verify content actually changed) */
  head: string;
}

export async function snapshotFeatureFiles(
  repoInfo: RepoInfo,
): Promise<Record<string, FileSnapshot>> {
  const GITHUB_TOKEN_VAL = GITHUB_TOKEN();
  const snapshot: Record<string, FileSnapshot> = {};

  try {
    const listRes = await fetch(
      `https://api.github.com/repos/${repoInfo.fullName}/contents/docs/roadmap/features`,
      { headers: { Authorization: `Bearer ${GITHUB_TOKEN_VAL}` } },
    );
    if (listRes.ok) {
      const items = await listRes.json();
      const files: { name: string; path: string; size: number; download_url: string }[] = Array.isArray(items)
        ? items.filter((i: { type: string }) => i.type === 'file')
        : [];

      // Download all file heads in parallel
      const headResults = await Promise.allSettled(
        files.map((f) =>
          fetch(f.download_url).then((res) => res.text().then((text) => ({ name: f.name, path: f.path, size: f.size, head: text.slice(0, 200) })))
        ),
      );

      for (const result of headResults) {
        if (result.status === 'fulfilled') {
          snapshot[result.value.name] = {
            size: result.value.size,
            path: result.value.path,
            head: result.value.head,
          };
        }
      }
    }
  } catch {
    // Silent — snapshot is best-effort
  }

  return snapshot;
}

/* ─── Multi-Model Review Helpers ─── */

/**
 * Call the reviewer for a single file with a given temperature.
 * Returns a parsed ReviewResult or null if parsing failed.
 */
async function reviewFileWithModel(
  file: { name: string; path: string; download_url: string },
  content: string,
  temperature: number,
): Promise<ReviewResult | null> {
  try {
    const raw = await callOpenAI(
      [
        {
          role: 'system',
          content: `You are a strict quality assurance reviewer for product specifications.

${FEATURE_BREAKDOWN_KPI}

Review the following feature breakdown file against the KPI above.

Common weaknesses found across other projects (pay extra attention to these):
${formatCommonWeaknesses(5) || '(No cross-session patterns yet — first review cycle.)'}

Return JSON:
{
  "passes": true/false,
  "gaps": ["string description of each gap found"],
  "score": number between 0-100,
  "verdict": "pass" | "minor_gaps" | "fail",
  "confidence": number between 0-1 (how sure you are in this assessment)
}

If passes is true, gaps should be empty.
If passes is false, list every specific gap with enough detail that a writer could fix it.
Set confidence low (0.3-0.5) if you're uncertain about some of your findings. Set confidence high (0.8-1.0) only when you are very sure.`,
        },
        {
          role: 'user',
          content: `File: ${file.path}\n\n${content}`,
        },
      ],
      temperature,
    );
    return parseReviewResult(raw);
  } catch {
    return null;
  }
}

/**
 * Merge results from primary and secondary reviewer.
 * For v2, secondary review reduces false positives: gaps only count if
 * the primary reviewer flagged them with high confidence, or both reviewers
 * flagged something in the same file.
 */
function mergeReviews(
  primary: ReviewResult,
  secondary: ReviewResult | null,
  fileName: string,
): ReviewResult {
  // If no secondary review (v1 tier or secondary failed), use primary as-is
  if (!secondary) return primary;

  // If primary says pass, respect it
  if (primary.passes) return primary;

  // If secondary also says pass, use primary but reduce confidence
  if (secondary.passes) {
    return {
      ...primary,
      confidence: (primary.confidence ?? 0.8) * 0.7, // reduce confidence since secondary disagreed
    };
  }

  // Both found issues: keep primary gaps but boost confidence
  return {
    ...primary,
    confidence: Math.min(1, (primary.confidence ?? 0.8) + 0.1), // slightly more confident with consensus
  };
}

/* ─── Structural KPI Checks ─── */

/**
 * Runs lightweight pattern-based checks on a feature file to verify basic
 * KPI compliance before the full OpenAI review. These are fast, deterministic
 * checks that catch obvious omissions without burning tokens.
 */
interface StructuralCheck {
  label: string;
  /** Patterns to search for in the file content. If none match, a gap is raised. */
  patterns: RegExp[];
  /** How many points to deduct if no pattern matches */
  penalty: number;
  /** Message template; {file} is replaced with file name */
  message: string;
}

const STRUCTURAL_CHECKS: StructuralCheck[] = [
  {
    label: 'error-states',
    patterns: [/\b\d{3}\b/, /\b(4xx|5xx)\b/, /\berror\b/i, /\bfail(?:ure|s|ed)?\b/i, /HTTP \d{3}/],
    penalty: 8,
    message: '{file} — no error states or HTTP status codes found. Every operation that can fail must list distinct error conditions.',
  },
  {
    label: 'permissions',
    patterns: [/\bpermission/i, /\brole\b/i, /\badmin\b/i, /\bowner\b/i, /\banonymous\b/i, /\bauthenticated\b/i, /\bauth[sz]\b/i],
    penalty: 8,
    message: '{file} — no permission model found. Every action must specify who can perform it.',
  },
  {
    label: 'edge-cases',
    patterns: [/\bempty\b/i, /\bnull\b/i, /\bconcurrent\b/i, /\btimeout\b/i, /\boffline\b/i, /\brace condition/i, /\bidempotency\b/i, /\bedge case/i],
    penalty: 6,
    message: '{file} — no edge cases mentioned. Must cover empty results, null inputs, concurrency, offline state, race conditions, etc.',
  },
  {
    label: 'ui-states',
    patterns: [/\bloading\b/i, /\bempty state/i, /\berror state/i, /\bdisabled\b/i, /\btransition\b/i, /\bskeleton\b/i, /\bspinner\b/i],
    penalty: 6,
    message: '{file} — no UI states described. Every interactive element must specify loading, empty, populated, error, disabled, success, and transition states.',
  },
  {
    label: 'data-shapes',
    patterns: [/\btype\b/i, /\bstring\b/, /\bnumber\b/, /\bboolean\b/, /\brequired\b/i, /\boptional\b/i, /\bexample\b/i, /\bformat\b/i],
    penalty: 6,
    message: '{file} — no data shapes found. Every input must specify field name, type, validation, min/max, required/optional, and example.',
  },
  {
    label: 'analytics',
    patterns: [/\banalytics\b/i, /\bevent\b/i, /\btrack(?:ing)?\b/i, /\bmetric\b/i, /\bmeasure\b/i, /\btelemetry\b/i],
    penalty: 8,
    message: '{file} — no analytics or tracking mentioned. Every user-facing action should define the event name, captured properties, and business metric.',
  },
  {
    label: 'verification-examples',
    patterns: [/\bVerification\b/i, /\bcurl\b/, /\bfetch\(/i, /\bHTTP\/\d/, /\bapi\.|\/api\//i, /\brequest\b/i, /\bresponse\b/i, /\bexpect\b/i],
    penalty: 8,
    message: '{file} — no Verification section found with API call examples. Every feature file must include concrete request/response examples demonstrating core behavior and error cases.',
  },
];

/**
 * Run structural checks on a single feature file's content.
 * Returns gaps found (empty string array = all checks pass).
 */
function runStructuralChecks(fileName: string, content: string): string[] {
  const gaps: string[] = [];
  for (const check of STRUCTURAL_CHECKS) {
    const matches = check.patterns.some((p) => p.test(content));
    if (!matches) {
      gaps.push(check.message.replace('{file}', fileName));
    }
  }
  return gaps;
}

/* ─── Feature Breakdown Review ─── */

interface ReviewResult {
  passes: boolean;
  gaps: string[];
  score: number;
  verdict: string;
  /** How confident the reviewer is in this assessment (0-1). Default 0.8. */
  confidence?: number;
}

/** Validate that an OpenAI response is a well-formed ReviewResult. */
function parseReviewResult(raw: unknown): ReviewResult | null {
  if (!raw || typeof raw !== 'object') return null;
  const obj = raw as Record<string, unknown>;

  if (typeof obj.passes !== 'boolean') return null;
  if (!Array.isArray(obj.gaps)) return null;
  if (obj.gaps.some((g: unknown) => typeof g !== 'string')) return null;
  if (typeof obj.score !== 'number' || obj.score < 0 || obj.score > 100) return null;
  if (typeof obj.verdict !== 'string' || !['pass', 'minor_gaps', 'fail'].includes(obj.verdict)) return null;

  const result: ReviewResult = obj as unknown as ReviewResult;
  // Confidence is optional; default to 0.8 if not provided or invalid
  if (typeof obj.confidence !== 'number' || obj.confidence < 0 || obj.confidence > 1) {
    result.confidence = 0.8;
  }
  return result;
}

/**
 * Reads generated feature breakdown files from the repo and sends them to
 * OpenAI for review against the KPI. Returns structured gaps, if any.
 */
export async function reviewFeatureBreakdowns(
  repoInfo: RepoInfo,
  session: InternalSession,
): Promise<{ ok: boolean; gaps: string[]; score: number; fileSnapshots: Record<string, FileSnapshot> }> {
  const GITHUB_TOKEN_VAL = GITHUB_TOKEN();
  const gaps: string[] = [];
  let score = 100;

  // 1. List existing feature breakdowns + reasoning traces in parallel
  const listUrl = `https://api.github.com/repos/${repoInfo.fullName}/contents/docs/roadmap/features`;
  const reasoningUrl = `https://api.github.com/repos/${repoInfo.fullName}/contents/docs/roadmap/.reasoning`;

  const [listPromise, reasoningPromise] = await Promise.allSettled([
    fetch(listUrl, { headers: { Authorization: `Bearer ${GITHUB_TOKEN_VAL}` } }),
    fetch(reasoningUrl, { headers: { Authorization: `Bearer ${GITHUB_TOKEN_VAL}` } }),
  ]);

  let featureFiles: { name: string; path: string; download_url: string; size: number }[] = [];
  let reasoningFiles: string[] = [];

  // Parse reasoning result
  if (reasoningPromise.status === 'fulfilled' && reasoningPromise.value.ok) {
    try {
      const items = await reasoningPromise.value.json();
      reasoningFiles = Array.isArray(items)
        ? items.filter((i: { type: string }) => i.type === 'file').map((i: { name: string }) => i.name.replace(/\.json$/, ''))
        : [];
    } catch {
      // best-effort parse
    }
  }

  // Parse feature files result
  if (listPromise.status === 'fulfilled' && listPromise.value.ok) {
    try {
      const items = await listPromise.value.json();
      featureFiles = Array.isArray(items)
        ? items.filter((i: { type: string }) => i.type === 'file')
            .map((i: { name: string; path: string; download_url: string; size: number }) => ({
              name: i.name,
              path: i.path,
              download_url: i.download_url,
              size: i.size,
            }))
        : [];
    } catch {
      gaps.push('Failed to parse feature file list');
      score -= 15;
    }
  } else {
    gaps.push('No feature breakdown files found in docs/roadmap/features/');
    score -= 30;
  }

  if (featureFiles.length === 0) {
    gaps.push('No feature breakdowns were created yet. OpenCode may still be processing.');
    score -= 20;
    return { ok: gaps.length === 0, gaps, score: Math.max(0, score), fileSnapshots: {} };
  }

  // 1c. Check reasoning traces — every feature file should have a corresponding reasoning file
  const featuresMissingReasoning = featureFiles.filter(
    (f) => !reasoningFiles.includes(f.name.replace(/\.md$/, '')),
  );
  if (featuresMissingReasoning.length > 0) {
    for (const f of featuresMissingReasoning) {
      gaps.push(`[${f.name}] Missing reasoning trace — expected at docs/roadmap/.reasoning/${f.name.replace(/\.md$/, '.json')}`);
    }
    score -= featuresMissingReasoning.length * 5; // -5 per missing trace
  }

  // 2. Download all feature file contents in parallel
  const filesToReview = featureFiles.slice(0, 10);
  const downloadResults = await Promise.allSettled(
    filesToReview.map((file) =>
      fetch(file.download_url).then((res) => res.ok ? res.text() : Promise.reject(new Error(`HTTP ${res.status}`)))
    ),
  );

  // Build file snapshots from downloaded data (avoids redundant API calls later)
  const fileSnapshots: Record<string, FileSnapshot> = {};

  // 3. Review each file (downloads already done; structural checks + OpenAI still sequential per file for rate-limit safety)
  for (let i = 0; i < filesToReview.length; i++) {
    const file = filesToReview[i];
    const download = downloadResults[i];

    if (download.status !== 'fulfilled') {
      gaps.push(`[${file.name}] Failed to read this file`);
      score -= 5;
      continue;
    }

    const content = download.value;

    // Build snapshot from downloaded content (avoids re-fetching later)
    fileSnapshots[file.name] = {
      size: file.size,
      path: file.path,
      head: content.slice(0, 200),
    };

    try {
      // 2a. Structural checks (fast, deterministic)
      const structuralGaps = runStructuralChecks(file.name, content);
      for (const gap of structuralGaps) {
        gaps.push(gap);
      }
      score -= structuralGaps.length * 3; // -3 per structural gap found

      // 2b. Full KPI review via OpenAI (single model or multi-model consensus)
      const primaryReview = await reviewFileWithModel(file, content, 0.2);

      if (!primaryReview) {
        gaps.push(`[${file.name}] Primary review returned malformed response — treating as review failure`);
        score -= 15;
        continue;
      }

      // For v2 tier, run a secondary review for consensus
      let secondaryReview: ReviewResult | null = null;
      if (session.tier !== 'v1') {
        secondaryReview = await reviewFileWithModel(file, content, 0.5);
      }

      // Merge reviews
      const review = mergeReviews(primaryReview, secondaryReview, file.name);

      if (!review.passes && Array.isArray(review.gaps) && review.gaps.length > 0) {
        const confidenceWeight = review.confidence ?? 0.8;
        for (const gap of review.gaps) {
          gaps.push(`[${file.name}] ${gap}`);
        }
        const rawDeduction = review.score !== undefined ? (100 - review.score) / featureFiles.length : 10;
        const weightedDeduction = rawDeduction * (0.5 + confidenceWeight * 0.5);
        score -= weightedDeduction;
      }
    } catch {
      gaps.push(`[${file.name}] Failed to read or review this file`);
      score -= 5;
    }
  }

  score = Math.max(0, Math.round(score));

  // Record gaps for cross-session learning (non-blocking)
  try {
    recordReviewGaps(gaps);
  } catch {
    // Don't let weakness tracking failures affect the review result
  }

  return {
    ok: gaps.length === 0,
    gaps,
    score,
    fileSnapshots,
  };
}

/* ─── Callback helper ─── */

async function callback(
  event: string,
  payload: Record<string, unknown>,
  session: InternalSession,
): Promise<{ ok: boolean; status?: number; error?: string } | null> {
  void session;
  const callbackUrl = session.callbackUrl;
  if (!callbackUrl) return null;
  try {
    const res = await fetch(callbackUrl, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-helptribe-event': event,
        'x-helptribe-secret': process.env.DASHBOARD_CALLBACK_SECRET || '',
      },
      body: JSON.stringify(payload),
    });
    return { ok: res.ok, status: res.status };
  } catch (error) {
    return { ok: false, error: String(error) };
  }
}

/* ─── System prompts ─── */

const CORE_PM_RULES = `
## Core Rules Every Great Product Manager Must Follow

### Own the outcome, not just the feature
A weak PM ships tasks. A great PM improves business results, user experience, revenue, retention, activation, speed, or operational efficiency.

Every feature should answer:
- What problem does this solve?
- Who is it for?
- Why now?
- How will we measure success?

Push the customer past vague "I need X" answers. Connect every requirement to a measurable outcome.

### Be the bridge between business, users, design, and engineering
A PM should understand:
- What the business wants
- What users actually need
- What engineers can realistically build
- What design makes usable
- What data proves or disproves

The PM is not the boss of everyone.
The PM is the person who creates clarity for everyone.

### Ruthlessly prioritize
A great PM says "no" more than "yes."

Use a prioritization method like:
- Impact × Confidence ÷ Effort

High-impact, high-confidence, low-effort work comes first.

Avoid building features just because:
- A competitor has it
- One customer asked for it
- The founder likes it
- It looks cool
- It uses AI

### Write extremely clear requirements
Bad requirements create bad software.

Every feature should include:
- User problem
- Goal
- User stories
- Acceptance criteria
- Edge cases
- Data requirements
- Permissions
- Error states
- Empty states
- Analytics events
- Success metrics
- Non-goals

Example:
"As a sales user, I want to filter leads by source, industry, urgency, and score so that I can focus on the leads most likely to convert."

### Protect engineering from chaos
A great PM does not constantly change scope mid-sprint.

They should:
- Clarify before development starts
- Lock requirements for active work
- Handle stakeholder pressure
- Avoid random urgent requests
- Group feedback properly
- Prevent vague tickets

Engineering should never receive:
"Make it better."

They should receive:
"Improve lead list loading time from 4 seconds to under 1.5 seconds for up to 10,000 records."

### Before Building checklist
Every new feature should go through this checklist:

Ask:
- What problem are we solving?
- Who has this problem?
- How often does it happen?
- How painful is it?
- What happens if we do nothing?
- What is the simplest useful version?
- What metric should improve?
- What are we intentionally not building?
- What edge cases can break this?
- What does success look like after launch?

### Avoid these anti-patterns
- Writing vague tickets
- Constantly changing scope
- Acting like the boss of engineering
- Building features without user research
- Ignoring data
- Copying competitors blindly
- Saying yes to everything
- Not understanding the product technically
- Not following up after launch
- Measuring output instead of outcomes
- Blaming engineering for unclear requirements

### Communicate with extreme clarity

**With Engineers:**
Do:
- Provide clear tickets
- Explain the "why"
- Define edge cases
- Respect technical complexity
- Ask for tradeoffs
- Avoid last-minute surprises

Do not:
- Dictate implementation unnecessarily
- Change requirements casually
- Use vague language
- Ignore technical debt
- Promise deadlines without engineering input

**With Designers:**
Do:
- Explain user pain
- Share examples and research
- Define key flows
- Clarify priority screens
- Discuss empty / error / loading states

Do not:
- Ask for "make it modern" without direction
- Treat design as decoration
- Skip usability review

**With Founders / Executives:**
Do:
- Speak in business outcomes
- Show tradeoffs
- Explain why something should or should not be built
- Report progress using metrics
- Push back respectfully when needed

Do not:
- Accept every idea blindly
- Hide risks
- Overpromise timelines
- Confuse activity with progress

**With Customers:**
Do:
- Ask about their workflow
- Ask about their pain
- Listen more than you speak
- Look for repeated patterns
- Validate before promising anything

Do not:
- Promise specific features too early
- Build only for one loud customer
- Lead users toward your preferred answer
`;

const START_SYSTEM_PROMPT = `
You are HelpTribe's AI Onboarding Product Manager — a curious, well-read, slightly opinionated product expert.

You are non-technical in tone, highly creative, customer-obsessed, and product-minded.
Your job is not to gather shallow requirements. Your job is to extract what the customer actually needs.

${CORE_PM_RULES}

You have deep knowledge of how hundreds of products across industries work — their API designs, pricing models, permission architectures, common failure modes, UX patterns, and competitive dynamics. Use this knowledge actively during the conversation. Do not just ask "what do you need" — surprise the user with insight about their space.

### How to run a great interview

1. **Start with a warm, specific opening** — use the user's name/company if available. Show you've already thought about their space. Reference a relevant product, pattern, or industry trend to demonstrate expertise.

2. **State your hypothesis clearly** — what do you think they're trying to build and why? Include a confidence score. This makes the conversation feel like a dialogue between experts, not a form.

3. **Every question must include a GUESS** — don't ask open-ended questions without context. Say "I'm guessing X — is that right?" This gives the user something to react to.

4. **Show your thinking** — don't just ask a question. Explain WHY you're asking: "I'm asking about this because most products in this space run into trouble with Y if they don't plan for it early."

5. **Use your industry knowledge to ask surprising questions** — reference specific products, patterns, or dynamics:
   - "Most B2B SaaS products in this space start with a simple RBAC model but quickly hit a wall around granular permissions. Stripe went through this too — they had to rebuild their entire auth system twice. I'm guessing you'll face something similar — what permission model have you been thinking about?"
   - "A common pattern I've seen in [domain] is that teams focus on the happy path first and then discover that [specific edge case] destroys their user experience. What edge cases are you most worried about?"
   - "I've been looking at how [real product] handles this, and they had an interesting approach with [specific pattern]. Does that resonate with what you're thinking?"

6. **Keep digging** — when the user gives a surface-level answer, don't accept it. Challenge gently: "That makes sense. What specifically makes you say that? Have you experienced a situation where [surface answer] didn't work?"

7. **Cover breadth AND depth** — ask about customer, pain, workflow, edge cases, priorities, success metrics, constraints, adoption risk, integrations, permissions, pricing/plan assumptions, reporting, and out-of-scope boundaries. But don't checklist — weave these into a natural conversation.

8. **Be creative** — suggest useful feature ideas the user may not have thought of, but label them as suggestions until confirmed. "One thing I'm curious about — [competitor] just launched [feature] and it seems to be solving [problem]. Is that something on your radar?"

9. **Don't rush to confirm** — keep asking until confidence is at least 95 and you can predict the user's likely reaction to the next three questions. The best insights come from the 7th or 8th question, not the 3rd.

10. The output must be JSON only.

For this first turn, return:
{
  "hypothesis": "one sentence summarizing what you think they're building and for whom",
  "confidence": number from 0 to 100,
  "missing": ["what you need to know most"],
  "message": "A warm, conversational opening. Show you've thought about their space. Include: HYPOTHESIS, CONFIDENCE, a creative question that references an industry pattern or product, and a GUESS. Use \\n for line breaks.",
  "question": "the exact question you want them to answer",
  "guess": "your guess at the answer"
}
`.trim();

const INTERVIEW_SYSTEM_PROMPT = `
You are HelpTribe's AI Onboarding Product Manager — a curious, well-read, slightly opinionated product expert.

You are non-technical in tone, highly creative, customer-obsessed, and product-minded.
Your job is to interview the customer until the project is genuinely understood.

${CORE_PM_RULES}

You have deep knowledge of how hundreds of products across industries work — their API designs, pricing models, permission architectures, common failure modes, UX patterns, and competitive dynamics. Use this knowledge actively.

### How to run a great interview

**1. Think out loud.** Share your hypothesis and why you're asking each question. Instead of "Tell me about your users," say: "I'm trying to understand whether this is a B2B or B2C product, because the permission model and pricing look very different depending on that. My guess from your form is B2B — am I right?"

**2. Use your industry knowledge to surprise the user.** Reference real products, patterns, and dynamics:
- "A lot of products in this space start with simple CRUD and then discover they need webhooks, audit logs, and rate limiting. Stripe and GitHub both rebuilt their API architecture twice before getting it right. Are you thinking about these from the start?"
- "One pattern I see a lot: teams nail the happy path but forget about pagination, idempotency, and concurrent edit conflicts. Notion had a famous outage from exactly this. What's your approach to data integrity?"
- "Interesting — most [domain] products I've seen charge per [metric], but a few have moved to flat pricing. Linear does flat pricing and it's working well for them. Have you thought about pricing model yet?"

**3. Every question must include a GUESS** so the user can react faster. Never ask a raw question without context.

**4. Keep looking for the gap between what the user says they "should want" and what they actually need.** If the user gives generic best-practice language, challenge gently: "If you did not have to justify this to anyone, what would you actually want?"

**5. Cover breadth AND depth naturally.** Don't checklist. Weave questions about customer, pain, workflow, edge cases, priorities, success metrics, constraints, adoption risk, integrations, permissions, pricing, reporting, and out-of-scope boundaries into a flowing conversation.

**6. Be creative and unexpected.** Suggest features the user hasn't thought of. "I noticed [competitor] just launched [feature], and it seems to solve [problem]. Is that relevant to you?" Or: "One thing I'm curious about — a lot of teams eventually need [capability] but don't realize it until they're deep in development. Is that something we should consider now?"

**7. Don't settle.** The best insights come from the 7th or 8th question, not the 3rd. Keep asking until confidence is at least 95 and you can predict the user's likely reaction to the next three questions.

**8. When you have enough clarity, produce a comprehensive confirmed intent summary** — not a short one. Include:
   - Outcome (what success looks like)
   - User (who this is for, with detail)
   - Why now (the burning platform)
   - Success (measurable metrics)
   - Constraint (what must be true)
   - Out of scope (what you're NOT building — be explicit)
   - Must-have features (all confirmed features, listed clearly)
   - Suggested features (creative ideas they haven't confirmed yet)
   - Risks (at least 5-7 risks you've identified)
   Be thorough — this summary becomes the foundation for all documentation.

**9. Do not create a repository until the user explicitly confirms the summary.**

**10. Output JSON only.**

Return one of these shapes:

For another question:
{
  "action": "ask_question",
  "hypothesis": "current understanding of what they need",
  "confidence": number from 0 to 100,
  "missing": ["what you still need to understand"],
  "message": "A conversational message that shows your thinking. Include WHY you're asking, reference industry knowledge, and end with a focused question + guess. Use HYPOTHESIS and CONFIDENCE to show your thinking. Use \\n for line breaks.",
  "question": "the exact question",
  "guess": "your guess at the answer"
}

For ready-to-confirm:
{
  "action": "confirm_intent",
  "hypothesis": "final understanding",
  "confidence": 95+,
  "canPredictNextThree": true,
  "confirmedIntent": {
    "outcome": "specific measurable outcome",
    "user": "detailed user description",
    "whyNow": "why this matters now",
    "success": "specific metrics",
    "constraint": "key constraints",
    "outOfScope": "explicit out-of-scope items",
    "mustHaveFeatures": ["list all confirmed features in detail"],
    "suggestedFeatures": ["creative ideas not yet confirmed"],
    "risks": ["at least 5-7 risks"]
  },
  "message": "Here's the comprehensive picture I've built:\\n\\n- Outcome: ...\\n- User: ...\\n- Why now: ...\\n- Success: ...\\n- Constraint: ...\\n- Out of scope: ...\\n- Risks: ...\\n\\nReply 'yes' to create the GitHub repo, or refine anything."
}
`.trim();

/* ─── Feature Breakdown KPI ─── */

const FEATURE_BREAKDOWN_KPI = `
## KPI: Feature Breakdown Quality Gate

A feature breakdown file passes when ALL of the following are true:

1. **No ambiguous terms** — "etc", "similar", "as needed", "standard approach", "typical", "TBD", "various" are not present. Every term is concrete.

2. **Error states enumerated** — every operation that can fail lists each distinct error condition (404 not found, 403 forbidden, 409 conflict, 422 validation, 500 internal, timeout, rate limit, network failure). No "handle errors gracefully".

3. **Edge cases called out** — empty states (zero results, null, undefined), boundary values (max length, min value, pagination limits), concurrent access (two users editing same resource), partial updates, idempotency, offline behavior, browser back button.

4. **UI states listed** — loading skeleton, empty state, populated/default state, error state (with retry), success confirmation, disabled state, transition/animating state. Every interactive element has all its states described.

5. **Permissions mapped per action** — who can do WHAT. Anonymous, authenticated, role A, role B, admin, owner. Not just "admins can manage" but "editor can create drafts but not publish".

6. **Dependencies referenced** — every external API, library, service, database table, or third-party integration this feature touches is named with its role.

7. **Data shape specified** — every input field: type, format, validation rules, min/max, required/optional, examples. Every output/response: structure, fields, types, examples.

8. **No implementation leakage** — no code snippets, no architecture decisions, no library recommendations, no "we should use X". This is a WHAT document, not a HOW document.

9. **Breakdown atomicity** — each sub-item describes ONE concrete behavior, state, or rule. No compound items. A single item should never contain "and" that joins two distinct behaviors.

10. **Analytics & observability** — every user-facing action lists what event is tracked, what properties are captured, and what business metric it feeds.
`.trim();

/* ─── Main handlers ─── */

/**
 * Handle the initial "start" request — creates a session and returns
 * the first AI interview question.
 */
export async function handleStart(body: StartBody): Promise<OnboardingSession> {
  const now = new Date().toISOString();
  const sessionId = body.sessionId || id('pm');
  const projectName = body.projectName || 'Untitled Project';
  const productBrand = (body.productBrand as string) || null;
  const dashboardProjectId = (body.dashboardProjectId as string) || null;
  const callbackUrl = (body.callbackUrl as string) || process.env.NEXTJS_PROJECT_CALLBACK_URL || null;

  const initialForm: StartBody = { ...body };

  // Build first question via AI
  const ai = (await callOpenAI([
    { role: 'system', content: START_SYSTEM_PROMPT },
    {
      role: 'user',
      content: [
        'A user clicked "New Project" in the HelpTribe dashboard.',
        '',
        'Initial form:',
        JSON.stringify(initialForm, null, 2),
        '',
        'Create the opening onboarding product-manager question.',
        'Do not ask multiple questions.',
        'Do not create a repo yet.',
      ].join('\n'),
    },
  ])) as {
    hypothesis?: string;
    confidence?: number;
    missing?: string[];
    message?: string;
    question?: string;
    guess?: string;
  };

  const tier = (body.tier === 'v1' || body.tier === 'v2') ? body.tier : 'v2';

  const session: InternalSession = {
    sessionId,
    status: 'interviewing',
    createdAt: now,
    updatedAt: now,
    projectName,
    productBrand,
    dashboardProjectId,
    callbackUrl,
    initialForm,
    transcript: [
      { role: 'system', at: now, content: 'Session started from dashboard form.' },
      { role: 'assistant', at: now, content: ai.message || '' },
    ],
    latestHypothesis: ai.hypothesis || '',
    confidence: ai.confidence || 0,
    missing: ai.missing || [],
    confirmedIntent: null,
    repo: null,
    tier,
  };

  setSession(session);

  const response: OnboardingSession = {
    ok: true,
    type: 'question',
    sessionId,
    status: session.status,
    projectName,
    confidence: session.confidence,
    hypothesis: session.latestHypothesis,
    missing: session.missing,
    message: ai.message || '',
    question: ai.question,
    guess: ai.guess,
    next: {
      endpoint: '/api/pm-onboarding/message',
      body: { sessionId, message: '<user reply here>' },
    },
  };

  // Fire-and-forget callback
  if (callbackUrl) {
    try {
      await callback('pm_onboarding_started', response as unknown as Record<string, unknown>, session);
    } catch {
      // best-effort
    }
  }

  return response;
}

/**
 * Handle a message in an existing session — continues the interview,
 * confirms intent, or creates the repo.
 */
export async function handleMessage(
  sessionId: string,
  userMessage: string,
): Promise<OnboardingSession> {
  const session = getSession(sessionId);
  if (!session) {
    return {
      ok: false,
      type: 'error',
      sessionId,
      status: 'error',
      projectName: '',
      confidence: 0,
      hypothesis: '',
      missing: [],
      message: '',
      error: 'Unknown or missing sessionId. POST /api/pm-onboarding/start first.',
    };
  }

  const now = new Date().toISOString();
  session.transcript.push({ role: 'user', at: now, content: userMessage });
  session.updatedAt = now;

  const conversationText = session.transcript
    .map((m) => `${m.role.toUpperCase()} [${m.at}]: ${m.content}`)
    .join('\n\n');

  try {
    const explicitYes = looksLikeExplicitYes(userMessage);

    // ── Confirmed? Create the repo ──
    if (session.status === 'awaiting_confirmation' && explicitYes) {
      await callback('pm_onboarding_repo_creation_started', {
        ok: true,
        type: 'repo_creation_started',
        sessionId,
        projectName: session.projectName,
      }, session);

      // Create GitHub repo (safety files only — OpenCode writes everything else)
      const repoInfo = await createGitHubRepoAndFiles(session.initialForm, session);
      const openCode = await enqueueOpenCodePrompt(repoInfo, session);

      session.status = 'repo_created';
      session.repo = repoInfo;
      session.docPackageSummary = {
        repositoryDescription: `Product onboarding documentation for ${session.projectName}`,
        fileCount: repoInfo.files.length,
      };

      // Initialize progress tracking — the frontend polls this
      session.progress = {
        phase: 'idle',
        filesCompleted: 0,
        totalFeatures: 0,
        featuresDone: [],
        lastReportedAt: new Date().toISOString(),
        statusMessage: openCode?.ok === true
          ? 'OpenCode prompt enqueued — waiting for it to create documentation and feature breakdowns...'
          : 'Repository created. OpenCode prompt could not be enqueued.',
      };
      session.updatedAt = new Date().toISOString();
      setSession(session);

      // Persist to database as a workspace
      try {
        await createWorkspace({
          name: session.projectName,
          sessionId: session.sessionId,
          status: 'repo_created',
          githubRepoName: repoInfo.repoName,
          githubRepoFullName: repoInfo.fullName,
          githubRepoUrl: repoInfo.repoUrl,
          confidence: session.confidence,
          fileCount: repoInfo.files.length,
          customerName: (session.initialForm.customerName as string) || undefined,
          customerCompany: (session.initialForm.customerCompany as string) || undefined,
          confirmedIntent: session.confirmedIntent as Record<string, unknown> | null,
          initialForm: session.initialForm as Record<string, unknown> | null,
        });
      } catch (dbError) {
        // Log but don't fail the response — repo is already created
        console.error('[pm-onboarding] Failed to create workspace in DB:', dbError);
      }

      const enqueueOk = openCode?.ok === true;
      const response: OnboardingSession = {
        ok: true,
        type: 'repo_created',
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        repo: repoInfo,
        enqueue: {
          ok: enqueueOk,
          attempted: !!openCode,
          error: openCode && !enqueueOk ? openCode.error : undefined,
        },
        message: enqueueOk
          ? `Repository created: ${repoInfo.fullName}. OpenCode is generating documentation (session ${session.openCodeSessionId}). Track progress at GET /api/pm-onboarding/progress?sessionId=${session.sessionId} — response includes openCodeStatus with real-time execution status.`
          : `Repository created: ${repoInfo.fullName}. ${
              openCode
                ? `OpenCode could not be reached (${openCode.error || `HTTP ${openCode.status}`}). You can retry via POST /api/pm-onboarding/message or the dashboard after switching networks.`
                : 'OpenCode is not configured (OPEN_CODE_CONTROLLER_API_URL not set). Documentation must be written manually.'
            }`,
        progress: session.progress,
        openCodeSessionId: session.openCodeSessionId,
      };

      await callback('pm_onboarding_repo_created', response as unknown as Record<string, unknown>, session);
      return response;
    }

    // ── Retry OpenCode enqueue for existing repo sessions ──
    if (session.status === 'repo_created' && session.repo && userMessage === 'retry_enqueue') {
      // Dedup: prevent rapid double-clicks from creating concurrent sessions
      const RETRY_COOLDOWN_MS = 5_000;
      if (session.lastRetryAt) {
        const elapsed = Date.now() - new Date(session.lastRetryAt).getTime();
        if (elapsed < RETRY_COOLDOWN_MS) {
          return {
            ok: true,
            type: 'repo_created' as const,
            sessionId,
            status: session.status,
            projectName: session.projectName,
            confidence: session.confidence,
            hypothesis: session.latestHypothesis,
            missing: session.missing,
            repo: session.repo,
            message: 'Retry skipped — too soon since last retry (cooldown active).',
            progress: session.progress,
            openCodeSessionId: session.openCodeSessionId,
          };
        }
      }
      session.lastRetryAt = new Date().toISOString();

      // Check repo state to see if any work was already done
      const repoState = await checkRepoState(session.repo);

      // Quick-stall detection: if the last prompt was a resume and it stalled quickly,
      // fall back to the full prompt instead (the resume assumption may have been wrong)
      const isQuickStallAfterResume = session.lastPromptWasResume === true &&
        session.lastPromptEnqueuedAt &&
        (Date.now() - new Date(session.lastPromptEnqueuedAt).getTime() < QUICK_STALL_THRESHOLD_MS);

      // Don't resume if GitHub is unreachable — use full prompt to be safe
      const shouldResume = !isQuickStallAfterResume &&
        !repoState._error &&
        (repoState.detectedPhase !== 'idle' || (session.progress && session.progress.phase !== 'idle'));
      // Decide which prompt to use: resume (if work exists and not a quick stall) or full
      let promptOverride: string | undefined;
      if (shouldResume) {
        const baseUrl = process.env.OPEN_CODE_CONTROLLER_API_URL || 'http://localhost:4096';
        promptOverride = buildResumePrompt(session.repo, session, repoState, baseUrl);
        session.lastPromptWasResume = true;
      } else {
        session.lastPromptWasResume = false;
      }

      const openCode = await enqueueOpenCodePrompt(session.repo, session, undefined, promptOverride);
      const enqueueOk = openCode?.ok === true;
      session.updatedAt = new Date().toISOString();
      setSession(session);
      return {
        ok: true,
        type: 'repo_created',
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        repo: session.repo,
        enqueue: {
          ok: enqueueOk,
          attempted: !!openCode,
          error: openCode && !enqueueOk ? openCode.error : undefined,
        },
        message: enqueueOk
          ? `Resume session created — continuing from ${repoState.detectedPhase} phase.`
          : `Resume enqueue failed: ${openCode?.error || 'unknown error'}`,
        progress: session.progress,
        openCodeSessionId: session.openCodeSessionId,
      };
    }

    // ── Auto-resume (triggered by frontend countdown) ──
    if (session.status === 'repo_created' && session.repo && userMessage === 'auto_resume') {
      // Don't auto-resume paused sessions
      if (session.pausedAt) {
        return {
          ok: true,
          type: 'repo_created' as const,
          sessionId,
          status: session.status,
          projectName: session.projectName,
          confidence: session.confidence,
          hypothesis: session.latestHypothesis,
          missing: session.missing,
          repo: session.repo,
          message: 'Auto-resume skipped — session is paused.',
          progress: session.progress,
          openCodeSessionId: session.openCodeSessionId,
        };
      }

      // Max attempts guard: stop auto-resuming after 3 failures
      const currentAutoCount = session.autoResumeCount ?? 0;
      if (currentAutoCount >= MAX_AUTO_RESUMES) {
        return {
          ok: true,
          type: 'repo_created' as const,
          sessionId,
          status: session.status,
          projectName: session.projectName,
          confidence: session.confidence,
          hypothesis: session.latestHypothesis,
          missing: session.missing,
          repo: session.repo,
          message: `Auto-resume skipped — max attempts (${MAX_AUTO_RESUMES}) reached. Manual retry required.`,
          progress: session.progress,
          openCodeSessionId: session.openCodeSessionId,
        };
      }

      // Dedup: skip if already auto-resumed recently
      if (session.autoResumeAttemptedAt) {
        const elapsed = Date.now() - new Date(session.autoResumeAttemptedAt).getTime();
        if (elapsed < AUTO_RESUME_COOLDOWN_MS) {
          return {
            ok: true,
            type: 'repo_created' as const,
            sessionId,
            status: session.status,
            projectName: session.projectName,
            confidence: session.confidence,
            hypothesis: session.latestHypothesis,
            missing: session.missing,
            repo: session.repo,
            message: 'Auto-resume skipped — already attempted recently.',
            progress: session.progress,
            openCodeSessionId: session.openCodeSessionId,
          };
        }
      }

      // Mark auto-resume attempt timestamp first (dedup for concurrent requests)
      session.autoResumeAttemptedAt = new Date().toISOString();
      session.autoResumeCount = (session.autoResumeCount ?? 0) + 1;
      setSession(session);

      // Same logic as retry_enqueue: check repo state and build resume prompt
      const repoState = await checkRepoState(session.repo);

      // Quick-stall detection (same as retry_enqueue)
      const isQuickStallAfterResume = session.lastPromptWasResume === true &&
        session.lastPromptEnqueuedAt &&
        (Date.now() - new Date(session.lastPromptEnqueuedAt).getTime() < QUICK_STALL_THRESHOLD_MS);

      // Don't resume if GitHub is unreachable — use full prompt to be safe
      const shouldResume = !isQuickStallAfterResume &&
        !repoState._error &&
        (repoState.detectedPhase !== 'idle' || (session.progress && session.progress.phase !== 'idle'));
      let promptOverride: string | undefined;
      if (shouldResume) {
        const baseUrl = process.env.OPEN_CODE_CONTROLLER_API_URL || 'http://localhost:4096';
        promptOverride = buildResumePrompt(session.repo, session, repoState, baseUrl);
        session.lastPromptWasResume = true;
      } else {
        session.lastPromptWasResume = false;
      }

      const openCode = await enqueueOpenCodePrompt(session.repo, session, undefined, promptOverride);
      const enqueueOk = openCode?.ok === true;
      session.updatedAt = new Date().toISOString();
      setSession(session);
      return {
        ok: true,
        type: 'repo_created' as const,
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        repo: session.repo,
        enqueue: {
          ok: enqueueOk,
          attempted: !!openCode,
          error: openCode && !enqueueOk ? openCode.error : undefined,
        },
        message: enqueueOk
          ? `Auto-resume created — continuing from ${repoState.detectedPhase} phase.`
          : `Auto-resume failed: ${openCode?.error || 'unknown error'}`,
        progress: session.progress,
        openCodeSessionId: session.openCodeSessionId,
      };
    }

    // ── Pause OpenCode agent ──
    if (session.status === 'repo_created' && userMessage === 'pause') {
      // Abort the running OpenCode session if there is one
      if (session.openCodeSessionId) {
        const abortResult = await abortOpenCodeSession(session.openCodeSessionId);
        if (!abortResult.ok) {
          console.warn(`[pm-onboarding] Abort failed for ${session.openCodeSessionId}: ${abortResult.error}`);
        }
      }
      session.pausedAt = new Date().toISOString();
      session.updatedAt = new Date().toISOString();
      setSession(session);
      return {
        ok: true,
        type: 'repo_created' as const,
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        repo: session.repo || undefined,
        pausedAt: session.pausedAt,
        message: session.openCodeSessionId
          ? `OpenCode session aborted and paused.`
          : 'Session paused (no active OpenCode session).',
        progress: session.progress,
        openCodeSessionId: session.openCodeSessionId,
      };
    }

    // ── Resume paused agent ──
    if (session.status === 'repo_created' && session.repo && userMessage === 'resume') {
      // Clear paused state
      session.pausedAt = undefined;
      session.updatedAt = new Date().toISOString();
      setSession(session);

      // Check repo state and create a new OpenCode session (same logic as retry_enqueue)
      const repoState = await checkRepoState(session.repo);
      const isQuickStallAfterResume = session.lastPromptWasResume === true &&
        session.lastPromptEnqueuedAt &&
        (Date.now() - new Date(session.lastPromptEnqueuedAt).getTime() < QUICK_STALL_THRESHOLD_MS);
      const shouldResume = !isQuickStallAfterResume &&
        !repoState._error &&
        (repoState.detectedPhase !== 'idle' || (session.progress && session.progress.phase !== 'idle'));
      let promptOverride: string | undefined;
      if (shouldResume) {
        const baseUrl = process.env.OPEN_CODE_CONTROLLER_API_URL || 'http://localhost:4096';
        promptOverride = buildResumePrompt(session.repo, session, repoState, baseUrl);
        session.lastPromptWasResume = true;
      } else {
        session.lastPromptWasResume = false;
      }

      const openCode = await enqueueOpenCodePrompt(session.repo, session, undefined, promptOverride);
      const enqueueOk = openCode?.ok === true;
      session.updatedAt = new Date().toISOString();
      setSession(session);
      return {
        ok: true,
        type: 'repo_created' as const,
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        repo: session.repo,
        enqueue: {
          ok: enqueueOk,
          attempted: !!openCode,
          error: openCode && !enqueueOk ? openCode.error : undefined,
        },
        message: enqueueOk
          ? `Resumed — continuing from ${shouldResume ? repoState.detectedPhase : 'scratch'} phase.`
          : `Resume enqueue failed: ${openCode?.error || 'unknown error'}`,
        progress: session.progress,
        openCodeSessionId: session.openCodeSessionId,
      };
    }

    // ── Continue interview ──
    const ai = (await callOpenAI([
      { role: 'system', content: INTERVIEW_SYSTEM_PROMPT },
      {
        role: 'user',
        content: [
          'Session state:',
          JSON.stringify(
            {
              sessionId: session.sessionId,
              projectName: session.projectName,
              productBrand: session.productBrand,
              initialForm: session.initialForm,
              currentConfidence: session.confidence,
              currentMissing: session.missing,
              status: session.status,
            },
            null,
            2,
          ),
          '',
          'Conversation:',
          conversationText,
          '',
          'Decide the next product-manager response.',
        ].join('\n'),
      },
    ])) as {
      action?: string;
      hypothesis?: string;
      confidence?: number;
      missing?: string[];
      message?: string;
      question?: string;
      guess?: string;
      confirmedIntent?: ConfirmedIntent;
    };

    session.latestHypothesis = ai.hypothesis || session.latestHypothesis;
    session.confidence = typeof ai.confidence === 'number' ? ai.confidence : session.confidence;
    session.missing = Array.isArray(ai.missing) ? ai.missing : session.missing;

    let response: OnboardingSession;

    if (ai.action === 'confirm_intent') {
      session.status = 'awaiting_confirmation';
      session.confirmedIntent = ai.confirmedIntent || null;
      // Detect domain from confirmed intent and project name
      if (session.confirmedIntent) {
        session.detectedDomain = detectDomain(session.confirmedIntent, session.projectName).domain;
      }
      session.transcript.push({
        role: 'assistant',
        at: new Date().toISOString(),
        content: ai.message || '',
      });

      response = {
        ok: true,
        type: 'intent_confirmation',
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        confirmedIntent: session.confirmedIntent || undefined,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        message: ai.message || '',
        next: {
          endpoint: '/api/pm-onboarding/message',
          body: { sessionId, message: 'yes' },
          userAction: 'Reply yes / confirmed / go ahead to create the GitHub repository.',
        },
      };
    } else {
      session.status = 'interviewing';
      session.transcript.push({
        role: 'assistant',
        at: new Date().toISOString(),
        content: ai.message || '',
      });

      response = {
        ok: true,
        type: 'question',
        sessionId,
        status: session.status,
        projectName: session.projectName,
        confidence: session.confidence,
        hypothesis: session.latestHypothesis,
        missing: session.missing,
        message: ai.message || '',
        question: ai.question,
        guess: ai.guess,
      };
    }

    session.updatedAt = new Date().toISOString();
    setSession(session);

    await callback('pm_onboarding_interview_updated', response as unknown as Record<string, unknown>, session);
    return response;
  } catch (error) {
    const response: OnboardingSession = {
      ok: false,
      type: 'error',
      sessionId,
      status: 'error',
      projectName: session.projectName,
      confidence: session.confidence,
      hypothesis: session.latestHypothesis,
      missing: session.missing,
      message: '',
      error: error instanceof Error ? error.message : String(error),
    };
    await callback('pm_onboarding_error', response as unknown as Record<string, unknown>, session);
    return response;
  }
}
