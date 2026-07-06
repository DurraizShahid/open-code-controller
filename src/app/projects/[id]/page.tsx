'use client';

import { useState, useEffect, useCallback, useRef } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Separator } from '@/components/ui/separator';
import { Progress } from '@/components/ui/progress';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';
import {
  ArrowLeft,
  ExternalLink,
  RefreshCw,
  Loader2,
  CheckCircle,
  Clock,
  AlertCircle,
  AlertTriangle,
  MessageSquare,
  GitBranch,
  Sparkles,
  FileText,
  User,
  Building2,
  CalendarDays,
  Flag,
  Target,
  Shield,
  Bug,
  Lightbulb,
  ThumbsUp,
  Send,
  RotateCcw,
  PauseCircle,
  Play,
  Square,
  Trash2,
} from 'lucide-react';

/* ─── Types ─── */

interface ConfirmedIntent {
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

interface RepoInfo {
  repoName: string;
  fullName: string;
  repoUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  files: string[];
}

interface ProgressInfo {
  phase: string;
  currentFeature?: string;
  filesCompleted: number;
  totalFeatures: number;
  featuresDone: string[];
  lastReportedAt: string;
  statusMessage: string;
}

interface OpenCodeLiveMessage {
  role: 'user' | 'assistant';
  content: string;
  at?: string;
  finished?: boolean;
}

interface OpenCodeStatus {
  status: string;
  assistantMessageCount: number;
  hasFinished: boolean;
  hasError: boolean;
  checkedAt: string;
  lastMessages?: OpenCodeLiveMessage[];
  error?: string;
  stalled?: boolean;
  stalledSince?: string;
}

interface TranscriptEntry {
  role: string;
  at: string;
  content: string;
}

interface SessionDetail {
  sessionId: string;
  projectName: string;
  status: string;
  confidence: number;
  createdAt: string;
  updatedAt: string;
  latestHypothesis: string;
  missing: string[];
  confirmedIntent: ConfirmedIntent | null;
  repo: RepoInfo | null;
  progress: ProgressInfo | null;
  openCodeSessionId?: string;
  reviewCount: number;
  fixPending: boolean;
  lastEnqueueError?: string;
  enqueueAttempted?: boolean;
  enqueue?: { ok: boolean; attempted: boolean; error?: string };
  tier: string;
  transcript: TranscriptEntry[];
  customerName?: string;
  customerCompany?: string;
  pausedAt?: string;
}

interface ReviewResult {
  ok: boolean;
  gaps: string[];
  allGaps?: string[];
  score: number;
  iteration: number;
  maxIterations: number;
  fixQueued: boolean;
  stuck?: boolean;
  stuckFiles?: string[];
  filtered?: boolean;
  message: string;
  duplicated?: boolean;
}

const MAX_REVIEW_ITERATIONS = 3;

/* ─── Helpers ─── */

const STATUS_LABELS: Record<string, string> = {
  interviewing: 'Interviewing',
  awaiting_confirmation: 'Ready to Confirm',
  repo_created: 'Repository Created',
  complete: 'Complete',
  error: 'Error',
};

const PHASE_LABELS: Record<string, string> = {
  idle: 'Waiting',
  researching_users: 'User Research',
  researching_competitors: 'Competitive Analysis',
  writing_features: 'Writing Features',
  self_review: 'Self Review',
  review: 'KPI Review',
  complete: 'Complete',
};

function formatDate(iso: string) {
  try {
    return new Date(iso).toLocaleDateString('en-US', {
      month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit',
    });
  } catch { return iso; }
}

function gapFilePrefix(gap: string): string | null {
  const match = gap.match(/^\[(.+?)\]/);
  return match ? match[1] : null;
}

function gapDescription(gap: string): string {
  return gap.replace(/^\[.+?\]\s*/, '');
}

/* ─── Page ─── */

export default function ProjectDetailPage() {
  const params = useParams();
  const router = useRouter();
  const sessionId = params.id as string;

  const [session, setSession] = useState<SessionDetail | null>(null);
  const [openCodeStatus, setOpenCodeStatus] = useState<OpenCodeStatus | null>(null);
  const [crossCheck, setCrossCheck] = useState<{
    ok: boolean;
    reportedFeatures: string[];
    actualFeatures: string[];
    missing: string[];
    extra: string[];
    checkedAt: string;
  } | null>(null);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [deleting, setDeleting] = useState(false);

  // Review state
  const [reviewResult, setReviewResult] = useState<ReviewResult | null>(null);
  const [reviewLoading, setReviewLoading] = useState(false);
  const [reviewError, setReviewError] = useState<string | null>(null);
  const [selectedGaps, setSelectedGaps] = useState<number[]>([]);
  const [fixingMode, setFixingMode] = useState<'idle' | 'fixing' | 'accepting'>('idle');
  const [fixResult, setFixResult] = useState<ReviewResult | null>(null);
  const [retrying, setRetrying] = useState(false);
  const [pausing, setPausing] = useState(false);
  const [cancelling, setCancelling] = useState(false);
  const [resumeInfo, setResumeInfo] = useState<{
    repoState: {
      hasSetupFiles: boolean;
      hasUserResearch: boolean;
      hasCompetitors: boolean;
      hasFeatureFiles: boolean;
      featureSlugs: string[];
      detectedPhase: string;
      summary: string;
    } | null;
    previousCompleted: boolean;
    resumeAvailable: boolean;
    resumePhase: string | null;
  } | null>(null);

  const [autoResumeCountdown, setAutoResumeCountdown] = useState<number | null>(null);
  const [autoResumeCancelled, setAutoResumeCancelled] = useState(false);

  const fetchResumeStatus = useCallback(async (sid: string) => {
    try {
      const res = await fetch(`/api/pm-onboarding/sessions/${sid}/resume-status`);
      if (res.ok) {
        const data = await res.json();
        if (data.ok) setResumeInfo(data);
      }
    } catch { /* best-effort */ }
  }, []);

  const handleRetryEnqueue = useCallback(async (overrideMessage?: string) => {
    if (!session?.sessionId) return;
    setRetrying(true);
    setResumeInfo(null);
    setCrossCheck(null);
    setAutoResumeCountdown(null);
    setAutoResumeCancelled(false);
    try {
      const res = await fetch('/api/pm-onboarding/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.sessionId, message: overrideMessage || 'retry_enqueue' }),
      });
      if (res.ok) {
        const data = await res.json();
        setSession((prev) => prev ? { ...prev, ...data } : null);
        if (data.openCodeSessionId) {
          // Re-fetch to get updated status
          setTimeout(fetchSession, 1000);
        }
      }
    } catch {
      // best-effort
    } finally {
      setRetrying(false);
    }
  }, [session?.sessionId]);

  const isPaused = !!session?.pausedAt;

  const handlePause = useCallback(async () => {
    if (!session?.sessionId) return;
    setPausing(true);
    try {
      const res = await fetch('/api/pm-onboarding/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.sessionId, message: 'pause' }),
      });
      if (res.ok) {
        const data = await res.json();
        setSession((prev) => prev ? { ...prev, pausedAt: data.pausedAt } : null);
        setAutoResumeCountdown(null);
        setAutoResumeCancelled(true);
      }
    } catch { /* best-effort */ }
    finally { setPausing(false); }
  }, [session?.sessionId]);

  const handleCancel = useCallback(async () => {
    if (!session?.sessionId) return;
    setCancelling(true);
    try {
      await fetch(`/api/pm-onboarding/sessions/${session.sessionId}/cancel`, {
        method: 'POST',
      });
      // Polling will pick up the new state automatically
    } catch { /* best-effort */ }
    finally { setCancelling(false); }
  }, [session?.sessionId]);

  const handleResume = useCallback(async () => {
    if (!session?.sessionId) return;
    setRetrying(true);
    setResumeInfo(null);
    try {
      const res = await fetch('/api/pm-onboarding/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId: session.sessionId, message: 'resume' }),
      });
      if (res.ok) {
        const data = await res.json();
        setSession((prev) => prev ? { ...prev, ...data, pausedAt: undefined } : null);
        if (data.openCodeSessionId) {
          setTimeout(fetchSession, 1000);
        }
      }
    } catch { /* best-effort */ }
    finally { setRetrying(false); }
  }, [session?.sessionId]);

  const handleDelete = useCallback(async () => {
    if (!session?.sessionId) return;
    if (!confirm(`Delete project "${session.projectName}"?\n\nThis will remove the project from the dashboard. The GitHub repository will NOT be deleted.`)) return;

    setDeleting(true);
    try {
      const res = await fetch(`/api/pm-onboarding/sessions/${session.sessionId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.ok) {
        router.push('/');
      } else {
        alert(`Failed to delete project: ${data.error}`);
      }
    } catch (err) {
      alert(`Failed to delete project: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setDeleting(false);
    }
  }, [session?.sessionId, session?.projectName, router]);

  const fetchSession = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch(`/api/pm-onboarding/sessions/${sessionId}`);
      const data = await res.json();
      if (data.ok) {
        setSession(data.session);
        setOpenCodeStatus(data.openCodeStatus || null);
        setCrossCheck(data.session?.crossCheck || null);
        // Check resume status on load and when stalled
        if (data.openCodeStatus?.stalled || data.session?.status === 'repo_created') {
          fetchResumeStatus(sessionId);
        }
      } else {
        setError(data.error || 'Session not found');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load project');
    } finally {
      setLoading(false);
    }
  }, [sessionId, fetchResumeStatus]);

  useEffect(() => {
    fetchSession();
    // Also check resume status on mount (for previously completed/crashed sessions)
    fetchResumeStatus(sessionId);
  }, [fetchSession, fetchResumeStatus, sessionId]);

  // Poll progress when OpenCode is active
  useEffect(() => {
    if (!session?.openCodeSessionId || session.status !== 'repo_created') return;
    const interval = setInterval(fetchSession, 5000);
    return () => clearInterval(interval);
  }, [session?.openCodeSessionId, session?.status, fetchSession]);

  /* ── Auto-resume countdown when stalled ── */
  const prevStalledRef = useRef(false);

  useEffect(() => {
    // Don't auto-resume if the session is paused by the user
    if (isPaused) return;
    const stalled = openCodeStatus?.stalled === true;
    if (stalled && !autoResumeCancelled && autoResumeCountdown === null && !prevStalledRef.current) {
      setAutoResumeCountdown(20);
    }
    prevStalledRef.current = stalled;
  }, [openCodeStatus?.stalled, autoResumeCancelled, autoResumeCountdown]);

  useEffect(() => {
    if (autoResumeCountdown === null || autoResumeCountdown <= 0) return;
    const timer = setInterval(() => {
      setAutoResumeCountdown((prev) => {
        if (prev === null || prev <= 1) {
          clearInterval(timer);
          return 0;
        }
        return prev - 1;
      });
    }, 1000);
    return () => clearInterval(timer);
  }, [autoResumeCountdown !== null]);

  useEffect(() => {
    if (autoResumeCountdown === 0 && session?.sessionId && openCodeStatus?.stalled === true && !autoResumeCancelled) {
      handleRetryEnqueue('auto_resume');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResumeCountdown]);

  /* ── Run Review ── */
  const handleRunReview = async () => {
    setReviewLoading(true);
    setReviewError(null);
    setReviewResult(null);
    setSelectedGaps([]);
    setFixResult(null);

    try {
      const res = await fetch('/api/pm-onboarding/review-breakdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId }),
      });
      const data = await res.json();
      if (res.ok) {
        setReviewResult(data);
        // Refresh session to get updated review count
        fetchSession();
      } else {
        setReviewError(data.error || 'Review failed');
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setReviewLoading(false);
    }
  };

  /* ── Preview Review (no fix enqueue) ── */
  const handlePreviewReview = async () => {
    setReviewLoading(true);
    setReviewError(null);
    setSelectedGaps([]);
    setFixResult(null);

    try {
      const res = await fetch(`/api/pm-onboarding/review-breakdowns?sessionId=${sessionId}`);
      const data = await res.json();
      if (res.ok) {
        setReviewResult(data);
      } else {
        setReviewError(data.error || 'Preview failed');
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Network error');
    } finally {
      setReviewLoading(false);
    }
  };

  /* ── Fix Selected Gaps ── */
  const handleFixSelected = async () => {
    if (selectedGaps.length === 0) return;
    setFixingMode('fixing');
    setFixResult(null);

    try {
      const res = await fetch('/api/pm-onboarding/review-breakdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, filter: selectedGaps }),
      });
      const data = await res.json();
      setFixResult(data);
      // Refresh
      fetchSession();
      if (data.fixQueued) {
        setSelectedGaps([]);
      }
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Fix request failed');
    } finally {
      setFixingMode('idle');
    }
  };

  /* ── Accept All (mark remaining gaps as acceptable = stop auto-remediation) ── */
  const handleAcceptAll = async () => {
    setFixingMode('accepting');
    try {
      // Accept all remaining gaps by sending filter=[] which will still run the review
      // but not send any fix prompts since filteredGaps will be empty
      const res = await fetch('/api/pm-onboarding/review-breakdowns', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, filter: [] }),
      });
      const data = await res.json();
      setFixResult(data);
      fetchSession();
    } catch (err) {
      setReviewError(err instanceof Error ? err.message : 'Accept request failed');
    } finally {
      setFixingMode('idle');
    }
  };

  const toggleGap = (index: number) => {
    setSelectedGaps((prev) =>
      prev.includes(index) ? prev.filter((i) => i !== index) : [...prev, index],
    );
  };

  if (loading) {
    return (
      <div className="min-h-screen bg-background flex items-center justify-center">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  if (error || !session) {
    return (
      <div className="min-h-screen bg-background p-6">
        <div className="max-w-4xl mx-auto">
          <a href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground mb-6">
            <ArrowLeft className="size-4" />
            Back to Dashboard
          </a>
          <Card className="border-destructive/30 bg-destructive/5">
            <CardContent className="p-8 flex flex-col items-center gap-3 text-center">
              <AlertCircle className="size-8 text-destructive" />
              <p className="text-destructive font-medium">{error || 'Project not found'}</p>
              <Button variant="outline" size="sm" onClick={fetchSession} className="gap-1.5">
                <RefreshCw className="size-3" />
                Retry
              </Button>
            </CardContent>
          </Card>
        </div>
      </div>
    );
  }

  const phaseLabel = session.progress?.phase ? (PHASE_LABELS[session.progress.phase] || session.progress.phase) : null;
  const isRunning = session.status === 'repo_created' && session.openCodeSessionId && !openCodeStatus?.hasFinished;
  const isComplete = session.status === 'repo_created' && openCodeStatus?.hasFinished;
  const isNotFound = openCodeStatus?.status === 'not_found';
  const isUnknown = openCodeStatus?.status === 'unknown';
  const isRetryStatus = openCodeStatus?.status === 'retry';
  const isStalled = openCodeStatus?.stalled === true;
  const enqueueFailed = session.enqueue && !session.enqueue.ok;
  const hasRepo = !!session.repo;
  const iterationsLeft = MAX_REVIEW_ITERATIONS - (session.reviewCount ?? 0);
  const maxedOut = (session.reviewCount ?? 0) >= MAX_REVIEW_ITERATIONS;

  return (
    <div className="min-h-screen bg-background">
      {/* Background effects */}
      <div className="fixed inset-0 bg-grid-pattern pointer-events-none" />
      <div className="fixed top-[-200px] left-[-200px] w-[500px] h-[500px] rounded-full bg-primary/5 blur-[120px] pointer-events-none" />

      <div className="relative z-10 p-4 sm:p-6 max-w-5xl mx-auto space-y-6">
        {/* ── Back button ── */}
        <a href="/" className="inline-flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors">
          <ArrowLeft className="size-4" />
          Back to Dashboard
        </a>

        {/* ── Header ── */}
        <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-4">
          <div className="space-y-2">
            <div className="flex items-center gap-3 flex-wrap">
              <h1 className="text-2xl font-semibold tracking-tight text-foreground">
                {session.projectName}
              </h1>
              <Badge variant={session.status === 'repo_created' ? 'outline' : session.status === 'awaiting_confirmation' ? 'secondary' : 'default'} className="gap-1.5 capitalize">
                {session.status === 'repo_created' && <GitBranch className="size-3" />}
                {session.status === 'interviewing' && <MessageSquare className="size-3" />}
                {session.status === 'awaiting_confirmation' && <Sparkles className="size-3" />}
                {STATUS_LABELS[session.status] || session.status}
              </Badge>
              {session.tier === 'v1' && (
                <Badge variant="outline" className="text-[10px]">MVP</Badge>
              )}
            </div>
            <p className="text-sm text-muted-foreground">{session.latestHypothesis}</p>
          </div>

          {/* Actions */}
          <div className="flex items-center gap-2 shrink-0">
            {hasRepo && session.repo?.repoUrl && (
              <a href={session.repo.repoUrl} target="_blank" rel="noopener noreferrer">
                <Button variant="outline" size="sm" className="gap-1.5">
                  <ExternalLink className="size-3.5" />
                  Open Repo
                </Button>
              </a>
            )}
            <Button variant="ghost" size="sm" onClick={fetchSession} className="gap-1.5">
              <RefreshCw className="size-3.5" />
              Refresh
            </Button>
            <Button
              variant="ghost"
              size="sm"
              onClick={handleDelete}
              disabled={deleting}
              className="gap-1.5 text-muted-foreground hover:text-destructive hover:bg-destructive/10"
            >
              <Trash2 className="size-3.5" />
              {deleting ? 'Deleting...' : 'Delete'}
            </Button>
          </div>
        </div>

        {/* ── Meta bar ── */}
        <div className="flex flex-wrap items-center gap-x-5 gap-y-2 text-xs text-muted-foreground bg-muted/30 rounded-lg px-4 py-2.5">
          {session.customerName && (
            <span className="flex items-center gap-1.5">
              <User className="size-3.5" />
              {session.customerName}
              {session.customerCompany && ` — ${session.customerCompany}`}
            </span>
          )}
          <span className="flex items-center gap-1.5">
            <CalendarDays className="size-3.5" />
            Created {formatDate(session.createdAt)}
          </span>
          <span className="flex items-center gap-1.5">
            <Sparkles className="size-3.5" />
            {session.confidence}% confidence
          </span>
          {session.repo?.fullName && (
            <span className="flex items-center gap-1.5">
              <GitBranch className="size-3.5" />
              {session.repo.fullName}
            </span>
          )}
          {session.reviewCount > 0 && (
            <span className="flex items-center gap-1.5">
              <RotateCcw className="size-3.5" />
              {session.reviewCount} review iteration{session.reviewCount !== 1 ? 's' : ''}
            </span>
          )}
          {phaseLabel && (
            <span className="flex items-center gap-1.5">
              <Clock className="size-3.5" />
              {phaseLabel}
            </span>
          )}
        </div>

        {/* ── OpenCode Live Status ── */}
        {session.openCodeSessionId && (
          <Card className={`${
            isStalled ? 'border-amber-500/40' :
            openCodeStatus?.hasError ? 'border-destructive/30' :
            isNotFound ? 'border-orange-500/30' :
            isUnknown || isRetryStatus ? 'border-amber-500/30' :
            'card-cyan-glow'
          }`}>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  {isStalled ? (
                    <AlertTriangle className="size-4 text-amber-500" />
                  ) : isRunning ? (
                    <Loader2 className="size-4 text-primary animate-spin" />
                  ) : isComplete ? (
                    <CheckCircle className="size-4 text-green-500" />
                  ) : isNotFound ? (
                    <AlertCircle className="size-4 text-orange-500" />
                  ) : isUnknown ? (
                    <AlertTriangle className="size-4 text-amber-500" />
                  ) : isRetryStatus ? (
                    <RotateCcw className="size-4 text-amber-500" />
                  ) : openCodeStatus?.hasError ? (
                    <AlertCircle className="size-4 text-destructive" />
                  ) : (
                    <Clock className="size-4 text-muted-foreground" />
                  )}
                  <CardTitle className="text-sm font-medium">
                    OpenCode {isStalled ? 'Stalled' : isRunning ? 'Running' : isComplete ? 'Finished' : isNotFound ? 'Session Not Found' : isUnknown ? 'Unreachable' : isRetryStatus ? 'Retrying' : openCodeStatus?.hasError ? 'Error' : 'Pending'}
                  </CardTitle>
                </div>
                <Badge variant="outline" className="text-[10px] font-mono">
                  ID: {session.openCodeSessionId.slice(0, 16)}&hellip;
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3">
              {session.progress && (
                <>
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">{session.progress.statusMessage}</span>
                    {session.progress.totalFeatures > 0 && (
                      <span className="text-muted-foreground">
                        {session.progress.filesCompleted} / {session.progress.totalFeatures} features
                      </span>
                    )}
                  </div>
                  {session.progress.totalFeatures > 0 && (
                    <Progress
                      value={(session.progress.filesCompleted / session.progress.totalFeatures) * 100}
                      className="h-1.5"
                    />
                  )}
                  {session.progress.currentFeature && (
                    <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                      <FileText className="size-3" />
                      Current: {session.progress.currentFeature}
                    </p>
                  )}
                </>
              )}
              {openCodeStatus && (
                <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                  <span>Messages: {openCodeStatus.assistantMessageCount}</span>
                  <span>Status: {openCodeStatus.status}</span>
                  {openCodeStatus.checkedAt && (
                    <span>Last check: {formatDate(openCodeStatus.checkedAt)}</span>
                  )}
                </div>
              )}

              {/* Error state descriptions */}
              {isNotFound && (
                <div className="rounded-md bg-orange-500/5 border border-orange-500/20 p-2.5">
                  <p className="text-xs text-orange-400 flex items-center gap-1.5">
                    <AlertCircle className="size-3 shrink-0" />
                    OpenCode session not found — it may have expired or been terminated.
                  </p>
                </div>
              )}
              {isUnknown && (
                <div className="rounded-md bg-amber-500/5 border border-amber-500/20 p-2.5">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="size-3 shrink-0" />
                    Unable to reach OpenCode server — check that it is running on port 4096.
                  </p>
                </div>
              )}
              {isRetryStatus && (
                <div className="rounded-md bg-amber-500/5 border border-amber-500/20 p-2.5">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <RotateCcw className="size-3 shrink-0" />
                    OpenCode is retrying — may be rate-limited or recovering from an error.
                  </p>
                </div>
              )}
              {isStalled && (
                <div className="rounded-md bg-amber-500/5 border border-amber-500/20 p-2.5 space-y-1.5">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="size-3 shrink-0" />
                    OpenCode appears stuck or crashed — it has been running without progress for over 15 minutes.
                    The agent process may have died.
                  </p>
                  {autoResumeCountdown !== null && autoResumeCountdown > 0 && !autoResumeCancelled && (
                    <div className="flex items-center justify-between gap-2 rounded bg-amber-500/10 px-2.5 py-1.5">
                      <div className="flex items-center gap-2">
                        <div className="relative size-5">
                          <Loader2 className="size-5 animate-spin text-amber-400" />
                          <span className="absolute inset-0 flex items-center justify-center text-[9px] font-mono text-amber-400">
                            {autoResumeCountdown}
                          </span>
                        </div>
                        <span className="text-xs text-amber-300">
                          Auto-resuming in {autoResumeCountdown}s{resumeInfo?.resumeAvailable && resumeInfo.resumePhase ? ` from ${resumeInfo.resumePhase.replace(/_/g, ' ')}` : ''}
                        </span>
                      </div>
                      <button
                        onClick={() => setAutoResumeCancelled(true)}
                        className="text-[11px] text-amber-400/70 hover:text-amber-300 underline underline-offset-2 transition-colors"
                      >
                        Cancel
                      </button>
                    </div>
                  )}
                  {autoResumeCancelled && (
                    <p className="text-xs text-amber-400/70 flex items-center gap-1.5">
                      <RotateCcw className="size-3 shrink-0" />
                      Auto-resume cancelled. Resume manually when ready.
                    </p>
                  )}
                  {resumeInfo && (
                    <>
                      {resumeInfo.resumeAvailable && (
                        <p className="text-xs text-amber-300 flex items-center gap-1.5">
                          <RotateCcw className="size-3 shrink-0" />
                          Detected partial work — resume from{' '}
                          <span className="font-medium capitalize">
                            {resumeInfo.resumePhase?.replace(/_/g, ' ') || 'unknown'}
                          </span>
                          {resumeInfo.repoState?.featureSlugs && resumeInfo.repoState.featureSlugs.length > 0 && (
                            <>, {resumeInfo.repoState.featureSlugs.length} feature(s) already done</>
                          )}
                        </p>
                      )}
                      {resumeInfo.previousCompleted && (
                        <p className="text-xs text-green-400 flex items-center gap-1.5">
                          <CheckCircle className="size-3 shrink-0" />
                          Previous session appears to have completed successfully — all documentation is in the repo.
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Session completed successfully */}
              {isComplete && !openCodeStatus?.hasError && (
                <div className="rounded-md bg-green-500/5 border border-green-500/20 p-2.5">
                  <p className="text-xs text-green-400 flex items-center gap-1.5">
                    <CheckCircle className="size-3 shrink-0" />
                    OpenCode session completed successfully.
                    {resumeInfo?.previousCompleted && ' All documentation is in the repo.'}
                  </p>
                </div>
              )}

              {/* Progress cross-check */}
              {crossCheck && crossCheck.reportedFeatures.length > 0 && (
                <div className={`rounded-md border p-2.5 ${crossCheck.ok ? 'bg-green-500/5 border-green-500/20' : 'bg-amber-500/5 border-amber-500/20'}`}>
                  <div className="flex items-center gap-1.5">
                    {crossCheck.ok ? (
                      <CheckCircle className="size-3 text-green-500 shrink-0" />
                    ) : (
                      <AlertTriangle className="size-3 text-amber-400 shrink-0" />
                    )}
                    <span className={`text-xs font-medium ${crossCheck.ok ? 'text-green-500' : 'text-amber-400'}`}>
                      Progress {crossCheck.ok ? 'Verified' : 'Mismatch'}
                    </span>
                    <span className="text-[10px] text-muted-foreground ml-auto">
                      {crossCheck.reportedFeatures.length} reported / {crossCheck.actualFeatures.length} in repo
                    </span>
                  </div>
                  {!crossCheck.ok && crossCheck.missing.length > 0 && (
                    <p className="text-[11px] text-amber-400/80 mt-1">
                      Missing files: {crossCheck.missing.join(', ')}
                    </p>
                  )}
                  {!crossCheck.ok && crossCheck.extra.length > 0 && (
                    <p className="text-[11px] text-muted-foreground mt-0.5">
                      Extra files (not in report): {crossCheck.extra.join(', ')}
                    </p>
                  )}
                </div>
              )}

              {openCodeStatus?.lastMessages && openCodeStatus.lastMessages.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-medium text-muted-foreground uppercase tracking-wider flex items-center gap-1">
                    <MessageSquare className="size-3" />
                    Live Transcript
                  </p>
                  <div className="max-h-48 overflow-y-auto space-y-1.5 rounded-md border border-border/40 bg-muted/30 p-2">
                    {openCodeStatus.lastMessages.map((msg, i) => (
                      <div key={i} className="text-[11px] leading-relaxed">
                        <span className={`font-medium ${msg.role === 'assistant' ? 'text-primary' : 'text-muted-foreground'}`}>
                          {msg.role === 'assistant' ? 'Assistant' : 'User'}
                          {msg.finished && <span className="text-green-500 ml-1">✓</span>}
                          {msg.at && <span className="text-[9px] text-muted-foreground ml-1.5">{formatDate(msg.at)}</span>}
                        </span>
                        <p className="text-foreground/80 whitespace-pre-wrap line-clamp-3 mt-0.5">
                          {msg.content.length > 300 ? msg.content.slice(0, 300) + '…' : msg.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}
              {openCodeStatus?.error && (
                <p className="text-xs text-destructive flex items-center gap-1.5">
                  <AlertTriangle className="size-3" />
                  {openCodeStatus.error}
                </p>
              )}
              {session.lastEnqueueError && (
                <p className="text-xs text-amber-400 flex items-center gap-1.5">
                  <AlertTriangle className="size-3" />
                  Enqueue: {session.lastEnqueueError}
                </p>
              )}
              {/* Pause/Resume controls */}
              <div className="flex gap-2">
                {isPaused ? (
                  <Button
                    variant="default"
                    size="sm"
                    onClick={handleResume}
                    className="gap-1.5 text-xs flex-1"
                    disabled={retrying}
                  >
                    {retrying ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <Play className="size-3" />
                    )}
                    {retrying ? 'Resuming...' : 'Resume Agent'}
                  </Button>
                ) : isRunning || isRetryStatus ? (
                  <>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handlePause}
                      className="gap-1.5 text-xs flex-1"
                      disabled={pausing}
                    >
                      {pausing ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <PauseCircle className="size-3" />
                      )}
                      {pausing ? 'Pausing...' : 'Pause Agent'}
                    </Button>
                    <Button
                      variant="outline"
                      size="sm"
                      onClick={handleCancel}
                      className="gap-1.5 text-xs flex-1 text-destructive hover:text-destructive"
                      disabled={cancelling}
                    >
                      {cancelling ? (
                        <Loader2 className="size-3 animate-spin" />
                      ) : (
                        <Square className="size-3" />
                      )}
                      {cancelling ? 'Stopping...' : 'Stop'}
                    </Button>
                  </>
                ) : null}
                {(enqueueFailed || isNotFound || isUnknown || isStalled || isPaused) && (
                  <Button
                    variant="outline"
                    size="sm"
                    onClick={() => {
                      setAutoResumeCancelled(true);
                      handleRetryEnqueue();
                    }}
                    className="gap-1.5 text-xs flex-1"
                    disabled={retrying}
                  >
                    {retrying ? (
                      <Loader2 className="size-3 animate-spin" />
                    ) : (
                      <RotateCcw className="size-3" />
                    )}
                    {retrying
                      ? 'Retrying...'
                      : isStalled && resumeInfo?.resumeAvailable
                        ? 'Abort & Resume Session'
                        : isStalled
                          ? 'Abort & Restart'
                          : isPaused
                            ? 'Restart from Scratch'
                            : 'Retry OpenCode Prompt'}
                  </Button>
                )}
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── Confirmed Intent ── */}
        {session.confirmedIntent && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <Target className="size-4 text-primary" />
                <CardTitle className="text-sm font-medium">Confirmed Intent</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-4 text-sm">
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Outcome</Label>
                  <p className="text-foreground">{session.confirmedIntent.outcome}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">User</Label>
                  <p className="text-foreground">{session.confirmedIntent.user}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Why Now</Label>
                  <p className="text-foreground">{session.confirmedIntent.whyNow}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Success Metrics</Label>
                  <p className="text-foreground">{session.confirmedIntent.success}</p>
                </div>
              </div>

              <Separator />

              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Constraint</Label>
                  <p className="text-foreground">{session.confirmedIntent.constraint}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Out of Scope</Label>
                  <p className="text-foreground">{session.confirmedIntent.outOfScope}</p>
                </div>
              </div>

              <Separator />

              <div>
                <Label className="text-[11px] text-muted-foreground uppercase tracking-wider mb-2 block">Must-Have Features</Label>
                <div className="flex flex-wrap gap-2">
                  {session.confirmedIntent.mustHaveFeatures.map((f, i) => (
                    <Badge key={i} variant="secondary" className="text-xs">{f}</Badge>
                  ))}
                </div>
              </div>

              {session.confirmedIntent.suggestedFeatures.length > 0 && (
                <>
                  <Separator />
                  <div>
                    <Label className="text-[11px] text-muted-foreground uppercase tracking-wider mb-2 block flex items-center gap-1.5">
                      <Lightbulb className="size-3" />
                      Suggested Features
                    </Label>
                    <div className="flex flex-wrap gap-2">
                      {session.confirmedIntent.suggestedFeatures.map((f, i) => (
                        <Badge key={i} variant="outline" className="text-xs">{f}</Badge>
                      ))}
                    </div>
                  </div>
                </>
              )}

              {session.confirmedIntent.risks.length > 0 && (
                <>
                  <Separator />
                  <div>
                    <Label className="text-[11px] text-muted-foreground uppercase tracking-wider mb-2 block flex items-center gap-1.5">
                      <AlertTriangle className="size-3" />
                      Risks ({session.confirmedIntent.risks.length})
                    </Label>
                    <ul className="space-y-1">
                      {session.confirmedIntent.risks.map((r, i) => (
                        <li key={i} className="flex items-start gap-2 text-xs text-muted-foreground">
                          <span className="text-destructive mt-0.5">•</span>
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                </>
              )}
            </CardContent>
          </Card>
        )}

        {/* ── Repository Info ── */}
        {session.repo && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <GitBranch className="size-4 text-primary" />
                <CardTitle className="text-sm font-medium">Repository</CardTitle>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 text-sm">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Name</Label>
                  <p className="text-foreground font-mono text-xs">{session.repo.fullName}</p>
                </div>
                <div className="space-y-1">
                  <Label className="text-[11px] text-muted-foreground uppercase tracking-wider">Branch</Label>
                  <p className="text-foreground font-mono text-xs">{session.repo.defaultBranch}</p>
                </div>
              </div>
              <div className="flex gap-2">
                <a href={session.repo.repoUrl} target="_blank" rel="noopener noreferrer">
                  <Button variant="outline" size="sm" className="gap-1.5">
                    <ExternalLink className="size-3.5" />
                    Open Repository
                  </Button>
                </a>
              </div>
            </CardContent>
          </Card>
        )}

        {/* ── KPI Review Panel ── */}
        {hasRepo && (
          <Card className={maxedOut && reviewResult && !reviewResult.ok ? 'border-amber-500/30' : 'card-cyan-glow'}>
            <CardHeader className="pb-3">
              <div className="flex items-center justify-between">
                <div className="flex items-center gap-2">
                  <Shield className="size-4 text-primary" />
                  <CardTitle className="text-sm font-medium">KPI Quality Review</CardTitle>
                </div>
                <div className="flex items-center gap-2">
                  {session.reviewCount > 0 && (
                    <Badge variant="outline" className="text-[10px]">
                      Iteration {session.reviewCount}/{MAX_REVIEW_ITERATIONS}
                    </Badge>
                  )}
                </div>
              </div>
              <CardDescription>
                {maxedOut
                  ? 'Auto-remediation exhausted. Review remaining gaps manually.'
                  : 'Check feature breakdowns against KPI quality criteria.'}
              </CardDescription>
            </CardHeader>
            <CardContent className="space-y-4">
              {/* Review actions */}
              <div className="flex flex-wrap items-center gap-2">
                <Button
                  onClick={handleRunReview}
                  disabled={reviewLoading || fixingMode !== 'idle'}
                  size="sm"
                  className="gap-1.5"
                >
                  {reviewLoading ? (
                    <Loader2 className="size-3.5 animate-spin" />
                  ) : (
                    <Shield className="size-3.5" />
                  )}
                  {reviewLoading ? 'Reviewing...' : 'Run Full Review'}
                </Button>
                <Button
                  onClick={handlePreviewReview}
                  disabled={reviewLoading || fixingMode !== 'idle'}
                  variant="outline"
                  size="sm"
                  className="gap-1.5"
                >
                  <FileText className="size-3.5" />
                  Preview (No Fix Enqueue)
                </Button>
                {session.fixPending && (
                  <Badge variant="secondary" className="gap-1.5">
                    <Loader2 className="size-3 animate-spin" />
                    Fix in progress...
                  </Badge>
                )}
              </div>

              {/* Review Error */}
              {reviewError && (
                <div className="flex items-center gap-2 text-sm text-destructive bg-destructive/5 rounded-lg p-3">
                  <AlertCircle className="size-4 shrink-0" />
                  {reviewError}
                </div>
              )}

              {/* Duplicate notification */}
              {reviewResult?.duplicated && (
                <div className="flex items-center gap-2 text-sm text-amber-400 bg-amber-500/5 rounded-lg p-3">
                  <Clock className="size-4 shrink-0" />
                  {reviewResult.message}
                </div>
              )}

              {/* Stuck notification */}
              {reviewResult?.stuck && (
                <div className="border border-amber-500/30 bg-amber-500/5 rounded-lg p-4 space-y-2">
                  <div className="flex items-center gap-2 text-sm text-amber-400 font-medium">
                    <AlertTriangle className="size-4" />
                    Files Not Updating
                  </div>
                  <p className="text-xs text-muted-foreground">{reviewResult.message}</p>
                  {reviewResult.stuckFiles && reviewResult.stuckFiles.length > 0 && (
                    <div className="flex flex-wrap gap-1.5">
                      {reviewResult.stuckFiles.map((f, i) => (
                        <Badge key={i} variant="outline" className="text-[10px]">{f}</Badge>
                      ))}
                    </div>
                  )}
                  <p className="text-xs text-muted-foreground">Manual intervention required. Review the files directly on GitHub.</p>
                </div>
              )}

              {/* Review Result: passed */}
              {reviewResult && reviewResult.ok && !reviewResult.duplicated && (
                <div className="flex items-center gap-2 text-sm text-green-500 bg-green-500/5 rounded-lg p-3">
                  <CheckCircle className="size-4 shrink-0" />
                  {reviewResult.message}
                </div>
              )}

              {/* Review Result: gaps found */}
              {reviewResult && !reviewResult.ok && !reviewResult.duplicated && !reviewResult.stuck && (
                <div className="space-y-4">
                  {/* Score + Summary */}
                  <div className="flex items-center gap-4">
                    <div className="flex items-center gap-2">
                      <span className={`text-2xl font-bold ${reviewResult.score >= 70 ? 'text-green-500' : reviewResult.score >= 40 ? 'text-amber-400' : 'text-destructive'}`}>
                        {reviewResult.score}
                      </span>
                      <span className="text-xs text-muted-foreground">/ 100</span>
                    </div>
                    <div className="flex-1">
                      <Progress
                        value={reviewResult.score}
                        className={`h-2 ${
                          reviewResult.score >= 70 ? 'text-green-500' :
                          reviewResult.score >= 40 ? 'text-amber-400' :
                          'text-destructive'
                        }`}
                      />
                    </div>
                    <p className="text-xs text-muted-foreground">
                      {reviewResult.gaps.length} gap{reviewResult.gaps.length !== 1 ? 's' : ''} found
                      {reviewResult.filtered && reviewResult.allGaps && ` (${reviewResult.allGaps.length} total)`}
                    </p>
                  </div>

                  {/* Gap list with checkboxes */}
                  <div className="space-y-1 max-h-96 overflow-y-auto border rounded-lg divide-y">
                    {reviewResult.gaps.map((gap, i) => {
                      const file = gapFilePrefix(gap);
                      const desc = gapDescription(gap);
                      return (
                        <label
                          key={i}
                          className={`flex items-start gap-3 p-3 hover:bg-muted/50 transition-colors cursor-pointer ${
                            selectedGaps.includes(i) ? 'bg-primary/5' : ''
                          }`}
                        >
                          <Checkbox
                            checked={selectedGaps.includes(i)}
                            onCheckedChange={() => toggleGap(i)}
                            className="mt-0.5"
                          />
                          <div className="min-w-0 flex-1">
                            {file && (
                              <span className="text-[11px] font-mono text-primary block mb-0.5">{file}</span>
                            )}
                            <span className="text-xs text-foreground">{desc}</span>
                          </div>
                        </label>
                      );
                    })}
                  </div>

                  {/* Action buttons */}
                  {!maxedOut && (
                    <div className="flex flex-wrap items-center gap-2">
                      <Button
                        onClick={handleFixSelected}
                        disabled={selectedGaps.length === 0 || fixingMode !== 'idle'}
                        size="sm"
                        className="gap-1.5"
                      >
                        {fixingMode === 'fixing' ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <Send className="size-3.5" />
                        )}
                        Fix Selected ({selectedGaps.length})
                      </Button>
                      <Button
                        onClick={handleAcceptAll}
                        disabled={fixingMode !== 'idle'}
                        variant="outline"
                        size="sm"
                        className="gap-1.5"
                      >
                        {fixingMode === 'accepting' ? (
                          <Loader2 className="size-3.5 animate-spin" />
                        ) : (
                          <ThumbsUp className="size-3.5" />
                        )}
                        Accept All & Complete
                      </Button>
                    </div>
                  )}

                  {maxedOut && (
                    <div className="flex items-start gap-3 p-3 bg-amber-500/5 rounded-lg border border-amber-500/20">
                      <AlertTriangle className="size-4 text-amber-400 shrink-0 mt-0.5" />
                      <div>
                        <p className="text-sm text-amber-400 font-medium">Auto-remediation exhausted</p>
                        <p className="text-xs text-muted-foreground mt-1">
                          Maximum iterations ({MAX_REVIEW_ITERATIONS}) reached. The remaining gaps need manual review.
                          You can fix files directly on GitHub and re-run the review, or accept the current state.
                        </p>
                        <div className="flex gap-2 mt-3">
                          {session.repo?.repoUrl && (
                            <a href={session.repo.repoUrl} target="_blank" rel="noopener noreferrer">
                              <Button variant="outline" size="sm" className="gap-1.5">
                                <ExternalLink className="size-3.5" />
                                Open Repo on GitHub
                              </Button>
                            </a>
                          )}
                          <Button
                            onClick={handleAcceptAll}
                            disabled={fixingMode !== 'idle'}
                            variant="secondary"
                            size="sm"
                            className="gap-1.5"
                          >
                            <ThumbsUp className="size-3.5" />
                            Accept Current State
                          </Button>
                        </div>
                      </div>
                    </div>
                  )}
                </div>
              )}

              {/* Fix result message */}
              {fixResult && (
                <div className={`p-3 rounded-lg text-sm flex items-start gap-2 ${
                  fixResult.fixQueued
                    ? 'bg-green-500/5 text-green-500'
                    : fixResult.ok
                      ? 'bg-green-500/5 text-green-500'
                      : 'bg-amber-500/5 text-amber-400'
                }`}>
                  {fixResult.fixQueued ? (
                    <Send className="size-4 shrink-0 mt-0.5" />
                  ) : fixResult.ok ? (
                    <CheckCircle className="size-4 shrink-0 mt-0.5" />
                  ) : (
                    <AlertTriangle className="size-4 shrink-0 mt-0.5" />
                  )}
                  <p className="text-xs">{fixResult.message}</p>
                </div>
              )}
            </CardContent>
          </Card>
        )}

        {/* ── Interview Transcript ── */}
        {session.transcript.length > 0 && (
          <Card>
            <CardHeader className="pb-3">
              <div className="flex items-center gap-2">
                <MessageSquare className="size-4 text-primary" />
                <CardTitle className="text-sm font-medium">Interview Transcript</CardTitle>
                <Badge variant="outline" className="text-[10px] ml-auto">
                  Last {session.transcript.length} messages
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="space-y-3 max-h-96 overflow-y-auto">
              {session.transcript.map((entry, i) => (
                <div key={i} className={`p-3 rounded-lg text-sm ${
                  entry.role === 'assistant'
                    ? 'bg-primary/5 border border-primary/10'
                    : entry.role === 'user'
                      ? 'bg-muted/50 border border-muted'
                      : 'bg-muted/30'
                }`}>
                  <div className="flex items-center gap-2 mb-1">
                    <Badge variant={entry.role === 'assistant' ? 'default' : entry.role === 'user' ? 'secondary' : 'outline'} className="text-[10px] uppercase">
                      {entry.role}
                    </Badge>
                    <span className="text-[10px] text-muted-foreground">{formatDate(entry.at)}</span>
                  </div>
                  <p className="text-xs text-foreground/90 whitespace-pre-wrap line-clamp-4">
                    {entry.content}
                  </p>
                </div>
              ))}
            </CardContent>
          </Card>
        )}
      </div>
    </div>
  );
}
