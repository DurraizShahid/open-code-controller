'use client';

import { useState, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Input } from '@/components/ui/input';
import {
  Plus,
  ExternalLink,
  RefreshCw,
  Loader2,
  FileText,
  User,
  Building2,
  CalendarDays,
  Sparkles,
  CheckCircle,
  Clock,
  AlertCircle,
  MessageSquare,
  GitBranch,
  ArrowRight,
  Search,
  Trash2,
} from 'lucide-react';

/* ─── Types ─── */

interface SessionSummary {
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
}

/* ─── Status helpers ─── */

const STATUS_CONFIG: Record<string, { label: string; variant: 'default' | 'secondary' | 'destructive' | 'outline'; icon: typeof Clock }> = {
  interviewing: { label: 'Interviewing', variant: 'default', icon: MessageSquare },
  awaiting_confirmation: { label: 'Ready to Confirm', variant: 'secondary', icon: Sparkles },
  repo_created: { label: 'Repository Created', variant: 'outline', icon: GitBranch },
  complete: { label: 'Complete', variant: 'outline', icon: CheckCircle },
  error: { label: 'Error', variant: 'destructive', icon: AlertCircle },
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

function statusBadge(status: string, phase?: string) {
  const config = STATUS_CONFIG[status] || STATUS_CONFIG.error;
  const Icon = config.icon;
  const phaseLabel = phase ? PHASE_LABELS[phase] || phase : null;

  return (
    <div className="flex items-center gap-2">
      <Badge variant={config.variant} className="gap-1.5 capitalize">
        <Icon className="size-3" />
        {config.label}
      </Badge>
      {phaseLabel && (
        <span className="text-[11px] text-muted-foreground bg-muted/60 px-2 py-0.5 rounded-full">
          {phaseLabel}
        </span>
      )}
    </div>
  );
}

function formatDate(iso: string) {
  try {
    const d = new Date(iso);
    return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric', hour: '2-digit', minute: '2-digit' });
  } catch {
    return iso;
  }
}

/* ─── Main component ─── */

export default function ProjectsPanel() {
  const [sessions, setSessions] = useState<SessionSummary[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [search, setSearch] = useState('');
  const [polling, setPolling] = useState(false);
  const [deleting, setDeleting] = useState<string | null>(null);

  const handleDelete = useCallback(async (e: React.MouseEvent, sessionId: string, projectName: string) => {
    e.preventDefault();
    e.stopPropagation();

    if (!confirm(`Delete project "${projectName}"?\n\nThis will remove the project from the dashboard. The GitHub repository will NOT be deleted.`)) return;

    setDeleting(sessionId);
    try {
      const res = await fetch(`/api/pm-onboarding/sessions/${sessionId}`, { method: 'DELETE' });
      const data = await res.json();
      if (data.ok) {
        setSessions((prev) => prev.filter((s) => s.sessionId !== sessionId));
      } else {
        alert(`Failed to delete project: ${data.error}`);
      }
    } catch (err) {
      alert(`Failed to delete project: ${err instanceof Error ? err.message : 'Unknown error'}`);
    } finally {
      setDeleting(null);
    }
  }, []);

  const fetchSessions = useCallback(async () => {
    try {
      setError(null);
      const res = await fetch('/api/pm-onboarding/sessions');
      const data = await res.json();
      if (data.ok) {
        setSessions(data.sessions);
        // Check if any session is active (needs polling)
        const hasActive = data.sessions.some(
          (s: SessionSummary) => s.status === 'interviewing' || s.status === 'awaiting_confirmation' || (s.phase && s.phase !== 'complete'),
        );
        setPolling(hasActive);
      } else {
        setError(data.error || 'Failed to load projects');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to load projects');
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    fetchSessions();
  }, [fetchSessions]);

  // Poll when sessions are active
  useEffect(() => {
    if (!polling) return;
    const interval = setInterval(fetchSessions, 5000);
    return () => clearInterval(interval);
  }, [polling, fetchSessions]);

  const filtered = sessions.filter((s) =>
    !search || s.projectName.toLowerCase().includes(search.toLowerCase()) ||
    s.repoFullName?.toLowerCase().includes(search.toLowerCase()) ||
    s.customerName?.toLowerCase().includes(search.toLowerCase()),
  );

  if (loading) {
    return (
      <div className="flex items-center justify-center py-16">
        <Loader2 className="size-6 animate-spin text-muted-foreground" />
      </div>
    );
  }

  return (
    <div className="space-y-6">
      {/* ── Header ── */}
      <div className="flex items-center justify-between gap-3">
        <div>
          <h2 className="text-lg font-medium text-foreground">Projects</h2>
          <p className="text-sm text-muted-foreground">
            {sessions.length === 0
              ? 'No projects yet. Start a new onboarding to create your first project.'
              : `${sessions.length} project${sessions.length !== 1 ? 's' : ''} — ${sessions.filter((s) => s.status === 'repo_created' || s.status === 'complete').length} with repositories`}
          </p>
        </div>
        <a href="/sales-handoff-specialist">
          <Button className="gap-2">
            <Plus className="size-4" />
            New Project
          </Button>
        </a>
      </div>

      {/* ── Search ── */}
      {sessions.length > 0 && (
        <div className="relative">
          <Search className="absolute left-3 top-1/2 -translate-y-1/2 size-4 text-muted-foreground" />
          <Input
            placeholder="Search projects by name, repo, or customer..."
            value={search}
            onChange={(e) => setSearch(e.target.value)}
            className="pl-9 h-9 text-sm"
          />
        </div>
      )}

      {/* ── Error ── */}
      {error && (
        <Card className="border-destructive/30 bg-destructive/5">
          <CardContent className="p-4 flex items-center gap-2">
            <AlertCircle className="size-4 text-destructive shrink-0" />
            <p className="text-sm text-destructive">{error}</p>
            <Button variant="ghost" size="sm" onClick={fetchSessions} className="ml-auto gap-1.5">
              <RefreshCw className="size-3" />
              Retry
            </Button>
          </CardContent>
        </Card>
      )}

      {/* ── Empty state ── */}
      {!error && filtered.length === 0 && (
        <Card className="border-dashed border-muted-foreground/30">
          <CardContent className="p-12 flex flex-col items-center gap-4 text-center">
            <div className="size-12 rounded-full bg-muted/50 flex items-center justify-center">
              <FileText className="size-6 text-muted-foreground" />
            </div>
            <div>
              <p className="text-sm font-medium text-foreground">
                {search ? 'No projects match your search' : 'No projects yet'}
              </p>
              <p className="text-xs text-muted-foreground mt-1">
                {search
                  ? 'Try a different search term.'
                  : 'Create your first project to start the PM onboarding workflow.'}
              </p>
            </div>
            {!search && (
              <a href="/sales-handoff-specialist">
                <Button variant="default" size="sm" className="gap-2">
                  <Plus className="size-4" />
                  New Project
                </Button>
              </a>
            )}
          </CardContent>
        </Card>
      )}

      {/* ── Project list ── */}
      <div className="space-y-3">
        {filtered.map((session) => (
          <a
            key={session.sessionId}
            href={`/projects/${session.sessionId}`}
            className="block"
          >
            <Card className="card-cyan-glow hover:border-primary/40 transition-colors cursor-pointer group">
              <CardContent className="p-4">
                <div className="flex items-start justify-between gap-4">
                  <div className="min-w-0 flex-1">
                    {/* Project name + status */}
                    <div className="flex items-center gap-3 mb-2">
                      <h3 className="text-sm font-medium text-foreground truncate">
                        {session.projectName}
                      </h3>
                      {statusBadge(session.status, session.phase)}
                    </div>

                    {/* Meta info */}
                    <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted-foreground">
                      {session.customerName && (
                        <span className="flex items-center gap-1">
                          <User className="size-3" />
                          {session.customerName}
                          {session.customerCompany && ` — ${session.customerCompany}`}
                        </span>
                      )}
                      {session.repoFullName && (
                        <span className="flex items-center gap-1">
                          <GitBranch className="size-3" />
                          {session.repoFullName}
                        </span>
                      )}
                      <span className="flex items-center gap-1">
                        <CalendarDays className="size-3" />
                        {formatDate(session.updatedAt)}
                      </span>
                      {session.confidence > 0 && (
                        <span className="flex items-center gap-1">
                          <Sparkles className="size-3" />
                          {session.confidence}% confidence
                        </span>
                      )}
                    </div>
                  </div>

                  {/* Right side: action indicator */}
                  <div className="shrink-0 flex items-center gap-2">
                    {session.openCodeSessionId && (
                      <span className="size-2 rounded-full bg-green-500 animate-pulse" title="OpenCode active" />
                    )}
                    <button
                      type="button"
                      onClick={(e) => handleDelete(e, session.sessionId, session.projectName)}
                      disabled={deleting === session.sessionId}
                      className="p-1.5 rounded-md text-muted-foreground/50 hover:text-destructive hover:bg-destructive/10 transition-colors opacity-0 group-hover:opacity-100 focus:opacity-100"
                      title="Delete project (repo will NOT be affected)"
                    >
                      <Trash2 className="size-3.5" />
                    </button>
                    <ArrowRight className="size-4 text-muted-foreground group-hover:text-primary transition-colors" />
                  </div>
                </div>
              </CardContent>
            </Card>
          </a>
        ))}
      </div>
    </div>
  );
}
