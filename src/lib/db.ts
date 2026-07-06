import { Pool } from 'pg';

const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl:
    process.env.NODE_ENV === 'development'
      ? { rejectUnauthorized: false }
      : undefined,
  max: 5,
  idleTimeoutMillis: 30000,
});

/* ─── Auto-migrate: ensure the workspaces table exists ─── */

const CREATE_WORKSPACES_TABLE = `
CREATE TABLE IF NOT EXISTS workspaces (
  id                UUID PRIMARY KEY DEFAULT gen_random_uuid(),
  name              TEXT NOT NULL,
  session_id        TEXT,
  status            TEXT NOT NULL DEFAULT 'repo_created',
  github_repo_name  TEXT,
  github_repo_full_name TEXT,
  github_repo_url   TEXT,
  confidence        NUMERIC(5,2),
  file_count        INTEGER DEFAULT 0,
  customer_name     TEXT,
  customer_company  TEXT,
  confirmed_intent  JSONB,
  initial_form      JSONB,
  created_at        TIMESTAMPTZ NOT NULL DEFAULT now(),
  updated_at        TIMESTAMPTZ NOT NULL DEFAULT now()
);
`;

let migrated = false;

async function ensureTable(): Promise<void> {
  if (migrated) return;
  await pool.query(CREATE_WORKSPACES_TABLE);
  migrated = true;
}

/* ─── Types ─── */

export interface WorkspaceInput {
  name: string;
  sessionId?: string;
  status?: string;
  githubRepoName?: string;
  githubRepoFullName?: string;
  githubRepoUrl?: string;
  confidence?: number;
  fileCount?: number;
  customerName?: string;
  customerCompany?: string;
  confirmedIntent?: Record<string, unknown> | null;
  initialForm?: Record<string, unknown> | null;
}

export interface Workspace extends WorkspaceInput {
  id: string;
  createdAt: Date;
  updatedAt: Date;
}

/* ─── Create workspace ─── */

export async function createWorkspace(input: WorkspaceInput): Promise<Workspace> {
  await ensureTable();

  const {
    name,
    sessionId,
    status = 'repo_created',
    githubRepoName,
    githubRepoFullName,
    githubRepoUrl,
    confidence,
    fileCount = 0,
    customerName,
    customerCompany,
    confirmedIntent,
    initialForm,
  } = input;

  const result = await pool.query(
    `INSERT INTO workspaces
      (name, session_id, status, github_repo_name, github_repo_full_name,
       github_repo_url, confidence, file_count, customer_name,
       customer_company, confirmed_intent, initial_form)
     VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12)
     RETURNING *`,
    [
      name,
      sessionId || null,
      status,
      githubRepoName || null,
      githubRepoFullName || null,
      githubRepoUrl || null,
      confidence ?? null,
      fileCount,
      customerName || null,
      customerCompany || null,
      confirmedIntent ? JSON.stringify(confirmedIntent) : null,
      initialForm ? JSON.stringify(initialForm) : null,
    ],
  );

  const row = result.rows[0];
  return {
    id: row.id,
    name: row.name,
    sessionId: row.session_id,
    status: row.status,
    githubRepoName: row.github_repo_name,
    githubRepoFullName: row.github_repo_full_name,
    githubRepoUrl: row.github_repo_url,
    confidence: row.confidence ? Number(row.confidence) : undefined,
    fileCount: row.file_count ?? 0,
    customerName: row.customer_name,
    customerCompany: row.customer_company,
    confirmedIntent: row.confirmed_intent,
    initialForm: row.initial_form,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  };
}

/* ─── Get all workspaces (for future use) ─── */

export async function listWorkspaces(): Promise<Workspace[]> {
  await ensureTable();
  const result = await pool.query(
    'SELECT * FROM workspaces ORDER BY created_at DESC',
  );
  return result.rows.map(row => ({
    id: row.id,
    name: row.name,
    sessionId: row.session_id,
    status: row.status,
    githubRepoName: row.github_repo_name,
    githubRepoFullName: row.github_repo_full_name,
    githubRepoUrl: row.github_repo_url,
    confidence: row.confidence ? Number(row.confidence) : undefined,
    fileCount: row.file_count ?? 0,
    customerName: row.customer_name,
    customerCompany: row.customer_company,
    confirmedIntent: row.confirmed_intent,
    initialForm: row.initial_form,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }));
}

/* ─── Delete workspace by session_id ─── */

export async function deleteWorkspaceBySessionId(sessionId: string): Promise<void> {
  await ensureTable();
  await pool.query('DELETE FROM workspaces WHERE session_id = $1', [sessionId]);
}

/* ─── Update workspace status (for future use) ─── */

export async function updateWorkspaceStatus(
  id: string,
  status: string,
): Promise<void> {
  await ensureTable();
  await pool.query(
    'UPDATE workspaces SET status = $1, updated_at = now() WHERE id = $2',
    [status, id],
  );
}
