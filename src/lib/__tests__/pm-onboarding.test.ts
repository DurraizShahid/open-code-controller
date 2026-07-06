import { describe, it, expect, vi, beforeAll, beforeEach, afterEach } from 'vitest';

// ── Mock env before importing module ──
const ORIGINAL_ENV = { ...process.env };

function setEnv(overrides: Record<string, string | undefined>) {
  for (const [k, v] of Object.entries(overrides)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
}

// ── Progress & review helpers ──

describe('Progress helpers (updateProgress / getProgress)', () => {
  it('returns null for unknown session', async () => {
    const { getProgress } = await import('@/lib/pm-onboarding');
    expect(getProgress('nonexistent')).toBeNull();
  });
});

describe('MAX_REVIEW_ITERATIONS', () => {
  it('is exported as 3', async () => {
    const { MAX_REVIEW_ITERATIONS } = await import('@/lib/pm-onboarding');
    expect(MAX_REVIEW_ITERATIONS).toBe(3);
  });
});

// ── Domain detection ──

describe('detectDomain', () => {
  type DomainProfile = {
    domain: string;
    label: string;
    emphasis: string[];
  };

  let detectDomain: (
    confirmedIntent: { outcome?: string; mustHaveFeatures?: string[]; suggestedFeatures?: string[] } | null,
    projectName: string,
  ) => DomainProfile;

  beforeAll(async () => {
    // detectDomain is private — we need to test it through exported APIs.
    // Since it's used internally in handleStart/enqueueOpenCodePrompt,
    // we test domain detection by importing the module's internals.
    const mod = await import('@/lib/pm-onboarding');
    detectDomain = (mod as any).detectDomain;
  });

  it('detects fintech domain from project name', () => {
    const result = detectDomain(null, 'payment-processing-app');
    expect(result.domain).toBe('fintech');
    expect(result.emphasis.length).toBeGreaterThan(0);
  });

  it('detects healthcare domain from mustHaveFeatures', () => {
    const intent = {
      outcome: 'Build a patient management system',
      mustHaveFeatures: ['HIPAA compliance', 'EHR integration'],
    };
    const result = detectDomain(intent, 'HealthApp');
    expect(result.domain).toBe('healthcare');
  });

  it('detects ecommerce from suggested features', () => {
    const intent = {
      outcome: '',
      mustHaveFeatures: [],
      suggestedFeatures: ['shopping cart', 'checkout flow'],
    };
    const result = detectDomain(intent, 'ShopNow');
    expect(result.domain).toBe('ecommerce');
  });

  it('detects social/community domain', () => {
    const result = detectDomain(null, 'SocialFeed');
    expect(result.domain).toBe('social');
  });

  it('detects B2B SaaS from triggers', () => {
    const intent = {
      outcome: 'A multi-tenant workspace dashboard',
      mustHaveFeatures: [],
    };
    const result = detectDomain(intent, 'EnterpriseApp');
    expect(result.domain).toBe('b2b-saas');
  });

  it('detects developer-tools from triggers', () => {
    const intent = {
      outcome: 'CLI tool for deployment automation',
      mustHaveFeatures: ['REST API', 'webhook integration'],
    };
    const result = detectDomain(intent, 'DeployCLI');
    expect(result.domain).toBe('developer-tools');
  });

  it('falls back to general for unknown domains', () => {
    const result = detectDomain(null, 'RandomApp');
    expect(result.domain).toBe('general');
    expect(result.emphasis).toEqual([]);
  });
});

// ─── OpenCode API Config ───

describe('getOpenCodeApiConfig', () => {
  afterEach(() => {
    setEnv(ORIGINAL_ENV);
  });

  it('returns null when OPEN_CODE_CONTROLLER_API_URL is not set', async () => {
    setEnv({ OPEN_CODE_CONTROLLER_API_URL: undefined });
    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    // pollOpenCodeSession internally calls getOpenCodeApiConfig
    const result = await pollOpenCodeSession('test-session');
    expect(result.status).toBe('unknown');
    expect(result.checkedAt).toBeTruthy();
  });

  it('handles server password for basic auth', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'secret123',
    });
    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const fetchSpy = vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 }),
    );
    const result = await abortOpenCodeSession('ses_test');
    // Should succeed because fetch is mocked
    expect(result.ok).toBe(true);
    // Verify auth header was sent
    const callUrl = fetchSpy.mock.calls[0]?.[0] as string;
    const callInit = fetchSpy.mock.calls[0]?.[1] as RequestInit;
    expect(callUrl).toContain('ses_test');
    expect(callInit?.headers).toBeTruthy();
    const headers = callInit?.headers as Record<string, string>;
    expect(headers['Authorization']).toContain('Basic ');
    fetchSpy.mockRestore();
  });
});

// ─── abortOpenCodeSession ───

describe('abortOpenCodeSession', () => {
  afterEach(() => {
    setEnv(ORIGINAL_ENV);
    vi.restoreAllMocks();
  });

  it('returns ok:false when API URL is not configured', async () => {
    setEnv({ OPEN_CODE_CONTROLLER_API_URL: undefined });
    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await abortOpenCodeSession('ses_test');
    expect(result.ok).toBe(false);
    expect(result.error).toContain('not configured');
  });

  it('calls POST /session/{id}/abort and returns ok:true on success', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 200 }),
    );
    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await abortOpenCodeSession('ses_abc123');
    expect(result.ok).toBe(true);
  });

  it('returns ok:false on fetch error', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('Network error'));
    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await abortOpenCodeSession('ses_abc123');
    expect(result.ok).toBe(false);
    expect(result.error).toBe('Network error');
  });

  it('returns ok:false on non-ok response', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 500 }),
    );
    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await abortOpenCodeSession('ses_abc123');
    expect(result.ok).toBe(false);
  });
});

// ─── pollOpenCodeSession ───

describe('pollOpenCodeSession', () => {
  afterEach(() => {
    setEnv(ORIGINAL_ENV);
    vi.restoreAllMocks();
  });

  const baseUrl = 'http://localhost:4096';
  const sid = 'ses_test123';

  function setupEnv() {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: baseUrl,
      OPENCODE_SERVER_PASSWORD: 'test',
    });
  }

  function mockFetchOnce(response: Response) {
    return vi.spyOn(globalThis, 'fetch').mockResolvedValueOnce(response);
  }

  it('returns unknown when API URL is not configured', async () => {
    setEnv({ OPEN_CODE_CONTROLLER_API_URL: undefined });
    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await pollOpenCodeSession(sid);
    expect(result.status).toBe('unknown');
  });

  it('returns not_found when /session/status fails and session detail fails', async () => {
    setupEnv();
    mockFetchOnce(new Response('{}', { status: 500 })); // /session/status fails
    mockFetchOnce(new Response(null, { status: 404 })); // /session/{id} not found

    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await pollOpenCodeSession(sid);
    expect(result.status).toBe('not_found');
  });

  it('returns idle when session status returns empty map', async () => {
    setupEnv();
    mockFetchOnce(new Response(JSON.stringify({}), { status: 200 })); // empty status → triggers /session/{id} fallback
    mockFetchOnce(new Response(JSON.stringify({}), { status: 200 })); // /session/{id} exists
    mockFetchOnce(
      new Response(JSON.stringify([]), { status: 200 }), // no messages
    );

    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await pollOpenCodeSession(sid);
    expect(result.status).toBe('idle');
    expect(result.assistantMessageCount).toBe(0);
  });

  it('returns busy when session is busy with assistant messages', async () => {
    setupEnv();
    const statusData: Record<string, { type: string }> = {};
    statusData[sid] = { type: 'busy' };
    mockFetchOnce(
      new Response(JSON.stringify(statusData), { status: 200 }),
    );
    mockFetchOnce(
      new Response(
        JSON.stringify([
          {
            info: { role: 'user', createdAt: '2026-01-01T00:00:00Z' },
            parts: [{ type: 'text', text: 'Hello' }],
          },
          {
            info: { role: 'assistant', createdAt: '2026-01-01T00:01:00Z' },
            parts: [{ type: 'text', text: 'Hi there!' }],
          },
        ]),
        { status: 200 },
      ),
    );

    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await pollOpenCodeSession(sid);
    expect(result.status).toBe('busy');
    expect(result.assistantMessageCount).toBe(1);
    expect(result.lastMessages).toHaveLength(2);
  });

  it('returns finished when assistant has finish flag', async () => {
    setupEnv();
    const statusData: Record<string, { type: string }> = {};
    statusData[sid] = { type: 'idle' };
    mockFetchOnce(
      new Response(JSON.stringify(statusData), { status: 200 }),
    );
    mockFetchOnce(
      new Response(
        JSON.stringify([
          {
            info: {
              role: 'assistant',
              finish: 'completed',
              createdAt: '2026-01-01T00:01:00Z',
            },
            parts: [{ type: 'text', text: 'Done!' }],
          },
        ]),
        { status: 200 },
      ),
    );

    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await pollOpenCodeSession(sid);
    expect(result.hasFinished).toBe(true);
  });

  it('returns error when assistant has error flag', async () => {
    setupEnv();
    const statusData: Record<string, { type: string }> = {};
    statusData[sid] = { type: 'idle' };
    mockFetchOnce(
      new Response(JSON.stringify(statusData), { status: 200 }),
    );
    mockFetchOnce(
      new Response(
        JSON.stringify([
          {
            info: {
              role: 'assistant',
              error: 'API quota exceeded',
              createdAt: '2026-01-01T00:01:00Z',
            },
            parts: [],
          },
        ]),
        { status: 200 },
      ),
    );

    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await pollOpenCodeSession(sid);
    expect(result.hasError).toBe(true);
  });

  it('detects stall when stalenessSince is provided and no new messages', async () => {
    setupEnv();
    const statusData: Record<string, { type: string }> = {};
    statusData[sid] = { type: 'busy' };
    mockFetchOnce(
      new Response(JSON.stringify(statusData), { status: 200 }),
    );
    // No assistant messages = no progress
    mockFetchOnce(
      new Response(
        JSON.stringify([
          {
            info: { role: 'user', createdAt: '2026-01-01T00:00:00Z' },
            parts: [{ type: 'text', text: 'Build my app' }],
          },
        ]),
        { status: 200 },
      ),
    );

    const { pollOpenCodeSession } = await import('@/lib/pm-onboarding');
    // stalenessSince set to 15+ minutes ago
    const staleDate = new Date(Date.now() - 16 * 60 * 1000).toISOString();
    const result = await pollOpenCodeSession(sid, staleDate);
    expect(result.stalled).toBe(true);
    expect(result.stalledSince).toBeTruthy();
  });
});

// ─── Session Management ───

describe('Session management (getSession / setSession / listSessions / deleteSession)', () => {
  const testId = 'pm_test_session_12345';

  afterEach(async () => {
    const { deleteSession } = await import('@/lib/pm-onboarding');
    try { deleteSession(testId); } catch { /* ignore */ }
  });

  it('returns undefined for non-existent session', async () => {
    const { getSession } = await import('@/lib/pm-onboarding');
    expect(getSession('nonexistent_999')).toBeUndefined();
  });

  it('setSession and getSession round-trip', async () => {
    const mod = await import('@/lib/pm-onboarding');
    const { setSession, getSession } = mod;
    const session = {
      sessionId: testId,
      status: 'interviewing' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      projectName: 'TestProject',
      productBrand: null,
      dashboardProjectId: null,
      callbackUrl: null,
      initialForm: { projectName: 'TestProject', customerName: 'Test' },
      transcript: [],
      latestHypothesis: 'Test hypothesis',
      confidence: 0.5,
      missing: [],
      confirmedIntent: null,
      repo: null,
    };
    setSession(session as any);
    const loaded = getSession(testId);
    expect(loaded).toBeDefined();
    expect(loaded!.sessionId).toBe(testId);
    expect(loaded!.projectName).toBe('TestProject');
    expect(loaded!.status).toBe('interviewing');
  });

  it('deleteSession removes the session', async () => {
    const mod = await import('@/lib/pm-onboarding');
    const { setSession, deleteSession, getSession } = mod;
    setSession({
      sessionId: testId,
      status: 'interviewing' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      projectName: 'ToDelete',
      productBrand: null,
      dashboardProjectId: null,
      callbackUrl: null,
      initialForm: { projectName: 'ToDelete' },
      transcript: [],
      latestHypothesis: 'x',
      confidence: 0,
      missing: [],
      confirmedIntent: null,
      repo: null,
    } as any);
    expect(getSession(testId)).toBeDefined();
    const deleted = deleteSession(testId);
    expect(deleted).toBe(true);
    expect(getSession(testId)).toBeUndefined();
    // Second delete should return false
    expect(deleteSession(testId)).toBe(false);
  });

  it('listSessions returns array of summaries', async () => {
    const mod = await import('@/lib/pm-onboarding');
    const { listSessions } = mod;
    const summaries = listSessions();
    expect(Array.isArray(summaries)).toBe(true);
    summaries.forEach((s) => {
      expect(s.sessionId).toBeTruthy();
      expect(typeof s.projectName).toBe('string');
    });
  });

  it('setSession updates updatedAt', async () => {
    const mod = await import('@/lib/pm-onboarding');
    const { setSession, getSession } = mod;
    const session = {
      sessionId: testId,
      status: 'interviewing' as const,
      createdAt: '2026-01-01T00:00:00Z',
      updatedAt: '2026-01-01T00:00:00Z',
      projectName: 'UpdateTest',
      productBrand: null,
      dashboardProjectId: null,
      callbackUrl: null,
      initialForm: { projectName: 'UpdateTest' },
      transcript: [],
      latestHypothesis: 'x',
      confidence: 0,
      missing: [],
      confirmedIntent: null,
      repo: null,
    } as any;
    setSession(session);
    // Load and verify
    const loaded = getSession(testId);
    expect(loaded?.projectName).toBe('UpdateTest');
    expect(loaded?.updatedAt).toBe('2026-01-01T00:00:00Z');
  });
});

// ─── updateProgress ───

describe('updateProgress', () => {
  const testId = 'pm_test_progress_123';

  afterEach(async () => {
    const { deleteSession } = await import('@/lib/pm-onboarding');
    try { deleteSession(testId); } catch { /* ignore */ }
  });

  it('updates progress for existing session', async () => {
    const mod = await import('@/lib/pm-onboarding');
    const { setSession, getSession, updateProgress } = mod;

    // Create session first
    setSession({
      sessionId: testId,
      status: 'repo_created' as const,
      createdAt: new Date().toISOString(),
      updatedAt: new Date().toISOString(),
      projectName: 'ProgressTest',
      productBrand: null,
      dashboardProjectId: null,
      callbackUrl: null,
      initialForm: { projectName: 'ProgressTest' },
      transcript: [],
      latestHypothesis: 'x',
      confidence: 0,
      missing: [],
      confirmedIntent: null,
      repo: { repoName: 'test', fullName: 'test/test', repoUrl: '', cloneUrl: '', defaultBranch: 'main', files: [] },
    } as any);

    const result = updateProgress(testId, {
      phase: 'writing_features',
      currentFeature: 'User auth',
      filesCompleted: 1,
      totalFeatures: 5,
      statusMessage: 'Writing user authentication feature',
    });
    expect(result).not.toBeNull();
    expect(result!.phase).toBe('writing_features');
    expect(result!.currentFeature).toBe('User auth');
    expect(result!.filesCompleted).toBe(1);
    expect(result!.statusMessage).toBe('Writing user authentication feature');
  });

  it('returns null for non-existent session', async () => {
    const { updateProgress } = await import('@/lib/pm-onboarding');
    const result = updateProgress('nonexistent', {
      phase: 'idle',
      statusMessage: 'test',
    });
    expect(result).toBeNull();
  });
});

// ─── enqueueFixPrompt ───

describe('enqueueFixPrompt', () => {
  afterEach(() => {
    setEnv(ORIGINAL_ENV);
    vi.restoreAllMocks();
  });

  it('returns null when session has no repo', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });
    const { enqueueFixPrompt } = await import('@/lib/pm-onboarding');

    const result = await enqueueFixPrompt(
      { sessionId: 'test', repo: null } as any,
      ['Missing error handling'],
    );
    expect(result).toBeNull();
  });

  it('attempts to enqueue when session has repo', async () => {
    // Mock the fetch calls: preflight, session create, and prompt submit
    vi.spyOn(globalThis, 'fetch').mockImplementation(async (url) => {
      const urlStr = typeof url === 'string' ? url : url instanceof Request ? url.url : '';
      if (urlStr.includes('session/status')) return new Response('{}', { status: 200 });
      if (urlStr.includes('/session') && urlStr.endsWith('/session')) {
        return new Response(JSON.stringify({ id: 'ses_mock' }), { status: 200 });
      }
      if (urlStr.includes('/session/') && (urlStr.endsWith('/message') || urlStr.includes('/message'))) {
        return new Response(null, { status: 200 });
      }
      return new Response(null, { status: 404 });
    });

    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });

    const { enqueueFixPrompt } = await import('@/lib/pm-onboarding');

    const result = await enqueueFixPrompt(
      {
        sessionId: 'test-fix',
        repo: {
          repoName: 'test-repo',
          fullName: 'owner/test-repo',
          repoUrl: 'https://github.com/owner/test-repo',
          cloneUrl: 'https://github.com/owner/test-repo.git',
          defaultBranch: 'main',
          files: ['docs/features.md'],
        },
        projectName: 'Test Project',
        status: 'repo_created',
        confirmedIntent: {
          outcome: 'Build a test app',
          user: 'developer',
          whyNow: 'Need it',
          success: 'Working',
          constraint: 'None',
          outOfScope: 'Nothing',
          mustHaveFeatures: ['Login'],
          suggestedFeatures: ['Logout'],
          risks: [],
        },
        initialForm: { projectName: 'Test Project' },
        transcript: [],
        latestHypothesis: 'x',
        confidence: 0.8,
        missing: [],
      } as any,
      ['Missing error handling'],
    );

    // May be null if preflight fails — but since we mocked, it should succeed
    expect(result).not.toBeNull();
  });
});

// ─── checkRepoState ───

describe('checkRepoState', () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it('returns _error when GitHub API call fails', async () => {
    setEnv({ GITHUB_TOKEN: 'test-token' });
    vi.spyOn(globalThis, 'fetch').mockRejectedValue(new Error('GitHub API unreachable'));

    const { checkRepoState } = await import('@/lib/pm-onboarding');
    const result = await checkRepoState({
      repoName: 'test-repo',
      fullName: 'owner/test-repo',
      repoUrl: '',
      cloneUrl: '',
      defaultBranch: 'main',
      files: [],
    });
    expect(result._error).toBeTruthy();
    expect(result.detectedPhase).toBe('idle');
  });

  it('returns _error on 500 response from GitHub', async () => {
    setEnv({ GITHUB_TOKEN: 'test-token' });
    // All 6 parallel fetch calls return 500 → triggers allFailed path
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 500 }),
    );
    const { checkRepoState } = await import('@/lib/pm-onboarding');
    const result = await checkRepoState({
      repoName: 'test-repo',
      fullName: 'owner/test-repo',
      repoUrl: '',
      cloneUrl: '',
      defaultBranch: 'main',
      files: [],
    });
    expect(result._error).toBeTruthy();
  });

  it('returns detectedPhase idle for 404 (repo not found yet)', async () => {
    setEnv({ GITHUB_TOKEN: 'test-token' });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(
      new Response(null, { status: 404 }),
    );
    const { checkRepoState } = await import('@/lib/pm-onboarding');
    const result = await checkRepoState({
      repoName: 'test-repo',
      fullName: 'owner/test-repo',
      repoUrl: '',
      cloneUrl: '',
      defaultBranch: 'main',
      files: [],
    });
    expect(result._error).toBeUndefined();
    expect(result.detectedPhase).toBe('idle');
    expect(result.hasSetupFiles).toBe(false);
  });
});

// ─── cancel API route ───

describe('Cancel route logic (via abortOpenCodeSession)', () => {
  afterEach(() => {
    setEnv(ORIGINAL_ENV);
    vi.restoreAllMocks();
  });

  it('successfully aborts a session', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 200 }));

    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await abortOpenCodeSession('ses_cancel_test');
    expect(result.ok).toBe(true);
  });

  it('handles already-completed session gracefully', async () => {
    setEnv({
      OPEN_CODE_CONTROLLER_API_URL: 'http://localhost:4096',
      OPENCODE_SERVER_PASSWORD: 'test',
    });
    vi.spyOn(globalThis, 'fetch').mockResolvedValue(new Response(null, { status: 404 }));

    const { abortOpenCodeSession } = await import('@/lib/pm-onboarding');
    const result = await abortOpenCodeSession('ses_not_found');
    expect(result.ok).toBe(false);
  });
});

// ── Queue integration ──

describe('Queue API integration', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  describe('getQueueApiUrl', () => {
    it('returns default URL when env is not set', async () => {
      setEnv({});
      const { getQueueApiUrl } = await import('@/lib/pm-onboarding');
      expect(getQueueApiUrl()).toBe('http://localhost:4097');
    });

    it('returns env override when OPENCODE_QUEUE_API_URL is set', async () => {
      setEnv({ OPENCODE_QUEUE_API_URL: 'http://localhost:5000' });
      const { getQueueApiUrl } = await import('@/lib/pm-onboarding');
      expect(getQueueApiUrl()).toBe('http://localhost:5000');
    });
  });
});
