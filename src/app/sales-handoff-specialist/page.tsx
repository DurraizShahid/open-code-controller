'use client';

import { useState, useRef, useEffect, useCallback } from 'react';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Textarea } from '@/components/ui/textarea';
import { Label } from '@/components/ui/label';
import {
  Card,
  CardContent,
  CardHeader,
  CardTitle,
  CardDescription,
} from '@/components/ui/card';
import {
  Select,
  SelectTrigger,
  SelectValue,
  SelectContent,
  SelectItem,
} from '@/components/ui/select';
import { Badge } from '@/components/ui/badge';
import { cn } from '@/lib/utils';
import {
  AlertCircle,
  AlertTriangle,
  AppWindow,
  ArrowLeft,
  Brain,
  Building2,
  CalendarDays,
  CheckCircle,
  DollarSign,
  ExternalLink,
  FileText,
  Globe,
  GripHorizontal,
  Loader2,
  Mail,
  MessageSquare,
  Notebook,
  Phone,
  Rocket,
  RotateCcw,
  Send,
  Sparkles,
  Tag,
  ThumbsUp,
  User,
  X,
} from 'lucide-react';

/* ─── Types ─── */

type HandoffType = 'existing-app' | 'new-project' | null;

interface ExistingAppData {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  appName: string;
  appUrl: string;
  description: string;
  priority: string;
  notes: string;
}

interface NewProjectData {
  companyName: string;
  contactPerson: string;
  email: string;
  phone: string;
  projectName: string;
  projectDescription: string;
  approvedBudget: string;
  expectedStartDate: string;
  notes: string;
}

/* ─── n8n AI Onboarding PM types ─── */

type OnboardingStatus =
  | 'idle'
  | 'starting'
  | 'interviewing'
  | 'awaiting_confirmation'
  | 'creating_repo'
  | 'repo_created'
  | 'error';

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
  status: 'idle' | 'busy' | 'retry' | 'not_found' | 'unknown';
  assistantMessageCount: number;
  hasFinished: boolean;
  hasError: boolean;
  checkedAt: string;
  lastMessages?: OpenCodeLiveMessage[];
  error?: string;
  stalled?: boolean;
  stalledSince?: string;
}

interface OnboardingSession {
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
  confirmedIntent?: ConfirmedIntent;
  repo?: RepoInfo;
  error?: string;
  next?: {
    endpoint: string;
    body: Record<string, unknown>;
    userAction?: string;
  };
  openCodeSessionId?: string;
  progress?: ProgressInfo;
  enqueue?: { ok: boolean; attempted: boolean; error?: string };
}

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
  fullName: string;
  repoUrl: string;
  cloneUrl: string;
  defaultBranch: string;
  files: string[];
}

interface TranscriptEntry {
  role: 'user' | 'assistant';
  content: string;
  guess?: string;
  confidence?: number;
}

/* ─── Local PM Onboarding API client ─── */

async function callPmStart(formData: NewProjectData): Promise<OnboardingSession> {
  const res = await fetch('/api/pm-onboarding/start', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      projectName: formData.projectName,
      customerName: formData.contactPerson,
      customerCompany: formData.companyName,
      problemStatement: formData.projectDescription,
      notes: formData.notes,
      desiredOutcome: formData.projectDescription,
      roughFeatures: [],
      constraints: {
        approvedBudget: formData.approvedBudget,
        expectedStartDate: formData.expectedStartDate,
      },
      repoVisibility: 'private',
      callbackUrl:
        process.env.NEXT_PUBLIC_APP_URL
          ? `${process.env.NEXT_PUBLIC_APP_URL}/api/n8n/project-onboarding/callback`
          : undefined,
    }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PM start failed (${res.status}): ${text}`);
  }

  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'PM start returned error');
  }

  return data as OnboardingSession;
}

async function callPmMessage(
  sessionId: string,
  message: string
): Promise<OnboardingSession> {
  const res = await fetch('/api/pm-onboarding/message', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ sessionId, message }),
  });

  if (!res.ok) {
    const text = await res.text();
    throw new Error(`PM message failed (${res.status}): ${text}`);
  }

  const data = await res.json();
  if (!data.ok) {
    throw new Error(data.error || 'PM message returned error');
  }

  return data as OnboardingSession;
}

/* ─── Initial state ─── */

const initialExistingApp: ExistingAppData = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  appName: '',
  appUrl: '',
  description: '',
  priority: 'medium',
  notes: '',
};

const initialNewProject: NewProjectData = {
  companyName: '',
  contactPerson: '',
  email: '',
  phone: '',
  projectName: '',
  projectDescription: '',
  approvedBudget: '',
  expectedStartDate: '',
  notes: '',
};

/* ─── Shared field wrapper ─── */

function FieldRow({
  icon: Icon,
  label,
  required,
  children,
}: {
  icon: React.ElementType;
  label: string;
  required?: boolean;
  children: React.ReactNode;
}) {
  return (
    <div className="space-y-1.5 group/field">
      <Label className="flex items-center gap-1.5 text-sm font-medium text-zinc-300 group-focus-within/field:text-green-400 transition-colors duration-200">
        <Icon className="size-3.5 text-zinc-500 group-focus-within/field:text-green-400/70 transition-colors duration-200" />
        {label}
        {required && <span className="text-green-400/70">*</span>}
      </Label>
      {children}
    </div>
  );
}

/* ─── Existing App Form ─── */

function ExistingAppForm() {
  const [formData, setFormData] = useState<ExistingAppData>(initialExistingApp);
  const [submitted, setSubmitted] = useState(false);

  const handleChange = (field: keyof ExistingAppData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  const handleSubmit = (e: React.FormEvent) => {
    e.preventDefault();
    console.log('Existing App Handoff Submitted:', formData);
    setSubmitted(true);
  };

  const handleReset = () => {
    setFormData(initialExistingApp);
    setSubmitted(false);
  };

  if (submitted) {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <Card className="relative overflow-hidden border-green-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900/95 to-zinc-950 p-8 text-center shadow-2xl shadow-green-500/5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-green-500/8 via-transparent to-transparent" />
          <CardHeader className="relative">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-green-500/10 ring-1 ring-green-400/20">
              <CheckCircle className="size-8 text-green-400" />
            </div>
            <CardTitle className="text-2xl font-semibold text-green-400">
              Handoff Submitted
            </CardTitle>
            <CardDescription className="mt-2 text-base text-zinc-400">
              The handoff for{' '}
              <span className="font-medium text-zinc-200">
                {formData.companyName}
              </span>{' '}
              &mdash;{' '}
              <span className="font-medium text-zinc-200">
                {formData.appName}
              </span>{' '}
              has been recorded.
            </CardDescription>
          </CardHeader>
          <CardContent className="relative pt-2">
            <Button
              onClick={handleReset}
              className="bg-green-500/10 text-green-400 ring-1 ring-green-400/20 hover:bg-green-500/20 hover:ring-green-400/30 transition-all duration-300"
            >
              <RotateCcw className="mr-2 size-4" />
              Submit Another
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  return (
    <form onSubmit={handleSubmit} className="animate-in fade-in slide-in-from-bottom-4 duration-700">
      <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
        <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/20 to-transparent" />

        <CardHeader className="relative">
          <div className="flex items-center gap-3">
            <div className="flex size-10 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-400/15">
              <AppWindow className="size-5 text-green-400" />
            </div>
            <div>
              <CardTitle className="text-lg font-semibold text-zinc-100">
                Existing App Handoff
              </CardTitle>
              <CardDescription className="text-sm text-zinc-500">
                Hand off work for an app that is already live or in development
              </CardDescription>
            </div>
          </div>
        </CardHeader>

        <CardContent className="relative space-y-5">
          <div className="grid gap-5 sm:grid-cols-2">
            <FieldRow icon={Building2} label="Company Name" required>
              <Input
                id="ea-companyName"
                value={formData.companyName}
                onChange={(e) => handleChange('companyName', e.target.value)}
                placeholder="Acme Corp"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={User} label="Contact Person" required>
              <Input
                id="ea-contactPerson"
                value={formData.contactPerson}
                onChange={(e) => handleChange('contactPerson', e.target.value)}
                placeholder="John Doe"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Mail} label="Email">
              <Input
                id="ea-email"
                type="email"
                value={formData.email}
                onChange={(e) => handleChange('email', e.target.value)}
                placeholder="john@acme.com"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Phone} label="Phone">
              <Input
                id="ea-phone"
                type="tel"
                value={formData.phone}
                onChange={(e) => handleChange('phone', e.target.value)}
                placeholder="+1 555-123-4567"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>
          </div>

          <div className="grid gap-5 sm:grid-cols-2">
            <FieldRow icon={Tag} label="Existing App Name" required>
              <Input
                id="ea-appName"
                value={formData.appName}
                onChange={(e) => handleChange('appName', e.target.value)}
                placeholder="e.g. Customer Portal"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={Globe} label="App URL / Identifier">
              <Input
                id="ea-appUrl"
                value={formData.appUrl}
                onChange={(e) => handleChange('appUrl', e.target.value)}
                placeholder="https://app.acme.com"
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>
          </div>

          <FieldRow icon={FileText} label="Description of Changes Needed" required>
            <Textarea
              id="ea-description"
              value={formData.description}
              onChange={(e) => handleChange('description', e.target.value)}
              placeholder="Describe the changes, features, or fixes required..."
              className="min-h-32 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
              required
            />
          </FieldRow>

          <FieldRow icon={GripHorizontal} label="Priority">
            <Select
              value={formData.priority}
              onValueChange={(v) => handleChange('priority', v ?? 'medium')}
            >
              <SelectTrigger className="h-10 w-full border-zinc-800 bg-zinc-900/50 text-zinc-100 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200">
                <SelectValue placeholder="Select priority" />
              </SelectTrigger>
              <SelectContent className="border-zinc-800 bg-zinc-900 text-zinc-100">
                <SelectItem value="low">Low</SelectItem>
                <SelectItem value="medium">Medium</SelectItem>
                <SelectItem value="high">High</SelectItem>
                <SelectItem value="urgent">Urgent</SelectItem>
              </SelectContent>
            </Select>
          </FieldRow>

          <FieldRow icon={Notebook} label="Additional Notes">
            <Textarea
              id="ea-notes"
              value={formData.notes}
              onChange={(e) => handleChange('notes', e.target.value)}
              placeholder="Any additional context or special instructions..."
              className="min-h-24 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
            />
          </FieldRow>

          <div className="flex gap-3 pt-2">
            <Button
              type="submit"
              className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-lg shadow-green-500/20 hover:from-green-400 hover:to-emerald-500 hover:shadow-green-500/30 transition-all duration-300"
            >
              <Send className="mr-2 size-4" />
              Submit Handoff
            </Button>
            <Button
              type="button"
              variant="outline"
              onClick={handleReset}
              className="border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300 transition-all duration-200"
            >
              <RotateCcw className="mr-2 size-4" />
              Clear
            </Button>
          </div>
        </CardContent>
      </Card>
    </form>
  );
}

/* ─── New Project Form — AI Onboarding PM ─── */

function NewProjectForm() {
  const [formData, setFormData] = useState<NewProjectData>(initialNewProject);
  const [status, setStatus] = useState<OnboardingStatus>('idle');
  const [session, setSession] = useState<OnboardingSession | null>(null);
  const [transcript, setTranscript] = useState<TranscriptEntry[]>([]);
  const [userInput, setUserInput] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const chatEndRef = useRef<HTMLDivElement>(null);

  const [openCodeStatus, setOpenCodeStatus] = useState<OpenCodeStatus | null>(null);
  const [openCodeProgress, setOpenCodeProgress] = useState<ProgressInfo | null>(null);
  const [crossCheck, setCrossCheck] = useState<{
    ok: boolean;
    reportedFeatures: string[];
    actualFeatures: string[];
    missing: string[];
    extra: string[];
    checkedAt: string;
  } | null>(null);
  const [retrying, setRetrying] = useState(false);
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

  const fetchResumeStatus = useCallback(async (sessionId: string) => {
    try {
      const res = await fetch(`/api/pm-onboarding/sessions/${sessionId}/resume-status`);
      if (res.ok) {
        const data = await res.json();
        if (data.ok) {
          setResumeInfo(data);
        }
      }
    } catch { /* best-effort */ }
  }, []);

  const handleRetryEnqueue = useCallback(async (sessionId: string, message = 'retry_enqueue') => {
    setRetrying(true);
    setResumeInfo(null);
    setAutoResumeCountdown(null);
    setAutoResumeCancelled(false);
    try {
      const res = await fetch('/api/pm-onboarding/message', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ sessionId, message }),
      });
      if (res.ok) {
        const data = await res.json();
        setSession((prev) => prev ? { ...prev, ...data } : null);
        setOpenCodeStatus(null);
        setOpenCodeProgress(null);
        // Reset enqueue error state on session
        if (data.openCodeSessionId) {
          // Trigger re-poll
          setTimeout(() => {
            setSession((prev) => prev ? {
              ...prev,
              openCodeSessionId: data.openCodeSessionId,
              enqueue: { ok: true, attempted: true },
              lastEnqueueError: undefined,
            } : null);
          }, 100);
        }
      }
    } catch {
      // best-effort
    } finally {
      setRetrying(false);
    }
  }, []);

  /* ── Poll OpenCode progress when repo is created ── */
  useEffect(() => {
    if (status !== 'repo_created' || !session?.openCodeSessionId) return;

    const pollProgress = async () => {
      try {
        const res = await fetch(`/api/pm-onboarding/progress?sessionId=${session.sessionId}`);
        if (res.ok) {
          const data = await res.json();
          if (data.ok) {
            setOpenCodeStatus(data.openCodeStatus || null);
            setOpenCodeProgress(data.progress || null);
            setCrossCheck(data.crossCheck || null);

            // When stall is detected, check repo state for resume info
            if (data.openCodeStatus?.stalled && session.sessionId) {
              fetchResumeStatus(session.sessionId);
            }
          }
        }
      } catch (err) {
        console.error('Failed to poll OpenCode progress:', err);
      }
    };

    // Also check resume status on mount (for previously completed sessions)
    if (session.sessionId) {
      fetchResumeStatus(session.sessionId);
    }

    pollProgress();
    const interval = setInterval(pollProgress, 3000);
    return () => clearInterval(interval);
  }, [status, session?.sessionId, session?.openCodeSessionId, fetchResumeStatus]);

  /* ── Auto-resume countdown when stalled ── */
  const isOCStalled = openCodeStatus?.stalled === true;
  const prevStalledRef = useRef(false);

  useEffect(() => {
    // Stall just appeared && not user-cancelled && countdown not yet started
    if (isOCStalled && !autoResumeCancelled && autoResumeCountdown === null && !prevStalledRef.current) {
      setAutoResumeCountdown(20); // 20 seconds grace period
    }
    prevStalledRef.current = isOCStalled;
  }, [isOCStalled, autoResumeCancelled, autoResumeCountdown]);

  // Tick countdown every second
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

  // When countdown hits 0, trigger auto-resume
  useEffect(() => {
    if (autoResumeCountdown === 0 && session?.sessionId && isOCStalled && !autoResumeCancelled) {
      handleRetryEnqueue(session.sessionId, 'auto_resume');
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoResumeCountdown]);

  /* ── Auto-scroll chat ── */
  useEffect(() => {
    chatEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [transcript, session]);

  /* ── Field handlers ── */
  const handleChange = (field: keyof NewProjectData, value: string) => {
    setFormData((prev) => ({ ...prev, [field]: value }));
  };

  /* ── Start onboarding ── */
  const handleStart = async (e: React.FormEvent) => {
    e.preventDefault();
    setStatus('starting');
    setError(null);

    try {
      const result = await callPmStart(formData);
      setSession(result);
      setTranscript([
        {
          role: 'assistant',
          content: result.message,
          guess: result.guess,
          confidence: result.confidence,
        },
      ]);
      setStatus('interviewing');
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to start onboarding');
      setStatus('error');
    }
  };

  /* ── Send message ── */
  const handleSendMessage = async () => {
    const text = userInput.trim();
    if (!text || !session || sending) return;

    setSending(true);
    setTranscript((prev) => [
      ...prev,
      { role: 'user', content: text },
    ]);
    setUserInput('');

    try {
      const result = await callPmMessage(session.sessionId, text);
      setSession(result);

      const newEntry: TranscriptEntry = {
        role: 'assistant',
        content: result.message,
        guess: result.guess,
        confidence: result.confidence,
      };
      setTranscript((prev) => [...prev, newEntry]);

      if (result.type === 'intent_confirmation') {
        setStatus('awaiting_confirmation');
      } else if (result.type === 'repo_created') {
        setStatus('repo_created');
      } else if (result.type === 'error') {
        setError(result.error || 'n8n returned an error');
        setStatus('error');
      }
    } catch (err) {
      setTranscript((prev) => [
        ...prev,
        {
          role: 'assistant',
          content: `**Error:** ${err instanceof Error ? err.message : 'Something went wrong'}`,
        },
      ]);
    } finally {
      setSending(false);
    }
  };

  /* ── Confirm (approve intent) ── */
  const handleConfirm = async () => {
    if (!session) return;
    setStatus('creating_repo');
    setError(null);

    try {
      const result = await callPmMessage(session.sessionId, 'yes');
      setSession(result);
      if (result.type === 'repo_created') {
        setTranscript((prev) => [
          ...prev,
          { role: 'assistant', content: result.message || 'Repository created successfully.' },
        ]);
        setStatus('repo_created');
      } else {
        setStatus('awaiting_confirmation');
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Failed to create repository');
      setStatus('error');
    }
  };

  /* ── Refine (go back to interviewing) ── */
  const handleRefine = () => {
    setStatus('interviewing');
  };

  /* ── Reset everything ── */
  const handleReset = () => {
    setFormData(initialNewProject);
    setStatus('idle');
    setSession(null);
    setTranscript([]);
    setUserInput('');
    setError(null);
    setSending(false);
  };

  /* ── Keyboard handler ── */
  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Enter' && !e.shiftKey) {
      e.preventDefault();
      handleSendMessage();
    }
  };

  /* =================================================================
     RENDER: IDLE (Initial Form)
     ================================================================= */
  if (status === 'idle') {
    return (
      <form onSubmit={handleStart} className="animate-in fade-in slide-in-from-bottom-4 duration-700">
        <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/20 to-transparent" />

          <CardHeader className="relative">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-400/15">
                <Rocket className="size-5 text-green-400" />
              </div>
              <div>
                <CardTitle className="text-lg font-semibold text-zinc-100">
                  New Project Onboarding
                </CardTitle>
                <CardDescription className="text-sm text-zinc-500">
                  Start an AI-led interview to capture project requirements
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="relative space-y-5">
            <div className="grid gap-5 sm:grid-cols-2">
              <FieldRow icon={Building2} label="Company Name" required>
                <Input
                  id="np-companyName"
                  value={formData.companyName}
                  onChange={(e) => handleChange('companyName', e.target.value)}
                  placeholder="Acme Corp"
                  required
                  className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
              </FieldRow>

              <FieldRow icon={User} label="Contact Person" required>
                <Input
                  id="np-contactPerson"
                  value={formData.contactPerson}
                  onChange={(e) => handleChange('contactPerson', e.target.value)}
                  placeholder="John Doe"
                  required
                  className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
              </FieldRow>

              <FieldRow icon={Mail} label="Email">
                <Input
                  id="np-email"
                  type="email"
                  value={formData.email}
                  onChange={(e) => handleChange('email', e.target.value)}
                  placeholder="john@acme.com"
                  className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
              </FieldRow>

              <FieldRow icon={Phone} label="Phone">
                <Input
                  id="np-phone"
                  type="tel"
                  value={formData.phone}
                  onChange={(e) => handleChange('phone', e.target.value)}
                  placeholder="+1 555-123-4567"
                  className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
              </FieldRow>
            </div>

            <FieldRow icon={Tag} label="Project Name" required>
              <Input
                id="np-projectName"
                value={formData.projectName}
                onChange={(e) => handleChange('projectName', e.target.value)}
                placeholder="e.g. E-Commerce Platform"
                required
                className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
              />
            </FieldRow>

            <FieldRow icon={FileText} label="Project Description" required>
              <Textarea
                id="np-projectDescription"
                value={formData.projectDescription}
                onChange={(e) => handleChange('projectDescription', e.target.value)}
                placeholder="Describe the project scope, objectives, and key deliverables..."
                className="min-h-32 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
                required
              />
            </FieldRow>

            <div className="grid gap-5 sm:grid-cols-2">
              <FieldRow icon={DollarSign} label="Approved Budget">
                <Input
                  id="np-approvedBudget"
                  value={formData.approvedBudget}
                  onChange={(e) => handleChange('approvedBudget', e.target.value)}
                  placeholder="$50,000"
                  className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
              </FieldRow>

              <FieldRow icon={CalendarDays} label="Expected Start Date">
                <Input
                  id="np-expectedStartDate"
                  type="date"
                  value={formData.expectedStartDate}
                  onChange={(e) => handleChange('expectedStartDate', e.target.value)}
                  className="h-10 border-zinc-800 bg-zinc-900/50 text-zinc-100 [color-scheme:dark] focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
              </FieldRow>
            </div>

            <FieldRow icon={Notebook} label="Additional Notes">
              <Textarea
                id="np-notes"
                value={formData.notes}
                onChange={(e) => handleChange('notes', e.target.value)}
                placeholder="Any additional context or special instructions..."
                className="min-h-24 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200 resize-none"
              />
            </FieldRow>

            <div className="flex gap-3 pt-2">
              <Button
                type="submit"
                className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-lg shadow-green-500/20 hover:from-green-400 hover:to-emerald-500 hover:shadow-green-500/30 transition-all duration-300"
              >
                <Sparkles className="mr-2 size-4" />
                Start AI Onboarding
              </Button>
              <Button
                type="button"
                variant="outline"
                onClick={handleReset}
                className="border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300 transition-all duration-200"
              >
                <RotateCcw className="mr-2 size-4" />
                Clear
              </Button>
            </div>
          </CardContent>
        </Card>
      </form>
    );
  }

  /* =================================================================
     RENDER: STARTING
     ================================================================= */
  if (status === 'starting') {
    return (
      <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
        <CardContent className="flex flex-col items-center justify-center py-20">
          <Loader2 className="size-10 text-green-400 animate-spin mb-4" />
          <p className="text-zinc-400 text-sm">Connecting to AI Product Manager...</p>
        </CardContent>
      </Card>
    );
  }

  /* =================================================================
     RENDER: INTERVIEWING
     ================================================================= */
  if (status === 'interviewing') {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
        {/* Chat header */}
        <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl mb-4">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/20 to-transparent" />
          <CardHeader className="relative py-4">
            <div className="flex items-center gap-3">
              <div className="flex size-9 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-400/15">
                <Brain className="size-5 text-green-400" />
              </div>
              <div className="flex-1">
                <CardTitle className="text-base font-semibold text-zinc-100">
                  AI Onboarding &mdash; {session?.projectName || 'Interview'}
                </CardTitle>
                <CardDescription className="text-xs text-zinc-500">
                  {session?.confidence != null && (
                    <span className="inline-flex items-center gap-1">
                      <span
                        className={`inline-block size-1.5 rounded-full ${
                          session.confidence >= 70
                            ? 'bg-green-400'
                            : session.confidence >= 40
                              ? 'bg-amber-400'
                              : 'bg-zinc-500'
                        }`}
                      />
                      Confidence: {session.confidence}%
                    </span>
                  )}
                </CardDescription>
              </div>
              <button
                onClick={handleReset}
                className="text-zinc-600 hover:text-zinc-400 transition-colors"
                title="Cancel and restart"
              >
                <X className="size-4" />
              </button>
            </div>
          </CardHeader>
        </Card>

        {/* Chat messages */}
        <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/4 via-transparent to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/15 to-transparent" />

          <CardContent className="relative p-0">
            {/* Messages area */}
            <div className="max-h-[500px] overflow-y-auto space-y-4 p-5">
              {transcript.map((entry, i) => (
                <div
                  key={i}
                  className={`flex ${entry.role === 'user' ? 'justify-end' : 'justify-start'}`}
                >
                  <div
                    className={`max-w-[85%] rounded-2xl px-4 py-3 text-sm leading-relaxed ${
                      entry.role === 'user'
                        ? 'bg-green-500/15 text-zinc-200 border border-green-500/20'
                        : 'bg-zinc-800/60 text-zinc-300 border border-zinc-700/50'
                    }`}
                  >
                    {/* Assistant message extras */}
                    {entry.role === 'assistant' && entry.confidence != null && (
                      <div className="flex items-center gap-2 mb-2">
                        <span
                          className={`inline-block size-2 rounded-full ${
                            entry.confidence >= 70
                              ? 'bg-green-400'
                              : entry.confidence >= 40
                                ? 'bg-amber-400'
                                : 'bg-zinc-500'
                          }`}
                        />
                        <span className="text-[11px] font-medium text-zinc-500 uppercase tracking-wider">
                          Confidence: {entry.confidence}%
                        </span>
                      </div>
                    )}
                    {/* Message content — handle \n for line breaks */}
                    <div className="whitespace-pre-wrap break-words">
                      {entry.content}
                    </div>
                    {/* Guess badge */}
                    {entry.role === 'assistant' && entry.guess && (
                      <div className="mt-2 pt-2 border-t border-zinc-700/30">
                        <span className="text-[11px] text-zinc-500 font-medium uppercase tracking-wider">
                          My guess:
                        </span>{' '}
                        <span className="text-[12px] text-zinc-400 italic">
                          {entry.guess}
                        </span>
                      </div>
                    )}
                  </div>
                </div>
              ))}

              {/* Typing indicator */}
              {sending && (
                <div className="flex justify-start">
                  <div className="bg-zinc-800/60 text-zinc-400 border border-zinc-700/50 rounded-2xl px-4 py-3 text-sm flex items-center gap-2">
                    <Loader2 className="size-3.5 animate-spin" />
                    Thinking...
                  </div>
                </div>
              )}

              <div ref={chatEndRef} />
            </div>

            {/* Input area */}
            <div className="border-t border-zinc-800 p-4">
              <div className="flex gap-2">
                <Input
                  value={userInput}
                  onChange={(e) => setUserInput(e.target.value)}
                  onKeyDown={handleKeyDown}
                  placeholder="Type your reply... (Enter to send)"
                  disabled={sending}
                  className="flex-1 h-11 border-zinc-800 bg-zinc-900/50 text-zinc-100 placeholder:text-zinc-600 focus-visible:border-green-500/50 focus-visible:ring-green-500/20 transition-all duration-200"
                />
                <Button
                  onClick={handleSendMessage}
                  disabled={!userInput.trim() || sending}
                  size="sm"
                  className="h-11 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-lg shadow-green-500/20 hover:from-green-400 hover:to-emerald-500 hover:shadow-green-500/30 transition-all duration-300 px-4"
                >
                  <Send className="size-4" />
                </Button>
              </div>
            </div>
          </CardContent>
        </Card>
      </div>
    );
  }

  /* =================================================================
     RENDER: AWAITING CONFIRMATION
     ================================================================= */
  if (status === 'awaiting_confirmation') {
    const intent = session?.confirmedIntent;
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-500 space-y-4">
        {/* Confirmation summary */}
        <Card className="relative overflow-hidden border-green-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900/95 to-zinc-950 shadow-2xl shadow-green-500/5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-green-500/8 via-transparent to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/30 to-transparent" />

          <CardHeader className="relative">
            <div className="flex items-center gap-3">
              <div className="flex size-10 items-center justify-center rounded-xl bg-green-500/10 ring-1 ring-green-400/20">
                <ThumbsUp className="size-5 text-green-400" />
              </div>
              <div>
                <CardTitle className="text-lg font-semibold text-zinc-100">
                  Does this look right?
                </CardTitle>
                <CardDescription className="text-sm text-zinc-500">
                  Confidence: {session?.confidence ?? '?'}% &mdash; I can predict your reactions.
                  Confirm or refine below.
                </CardDescription>
              </div>
            </div>
          </CardHeader>

          <CardContent className="relative space-y-4">
            {intent && (
              <div className="space-y-4 rounded-xl bg-zinc-900/50 border border-zinc-800 p-5">
                {/* Outcome */}
                <SummaryLine label="Outcome" value={intent.outcome} />
                {/* User */}
                <SummaryLine label="User" value={intent.user} />
                {/* Why now */}
                <SummaryLine label="Why now" value={intent.whyNow} />
                {/* Success */}
                <SummaryLine label="Success" value={intent.success} />
                {/* Constraint */}
                <SummaryLine label="Constraint" value={intent.constraint} />
                {/* Out of scope */}
                <div>
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Out of scope
                  </span>
                  <p className="mt-0.5 text-sm text-zinc-300">{intent.outOfScope}</p>
                </div>

                {/* Must-have features */}
                {intent.mustHaveFeatures.length > 0 && (
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-green-400/80">
                      Must-have features
                    </span>
                    <ul className="mt-1 space-y-1">
                      {intent.mustHaveFeatures.map((f, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-zinc-300">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-green-400/60" />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Suggested features */}
                {intent.suggestedFeatures.length > 0 && (
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-amber-400/80">
                      Suggested / optional
                    </span>
                    <ul className="mt-1 space-y-1">
                      {intent.suggestedFeatures.map((f, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-zinc-400">
                          <span className="mt-1.5 size-1.5 shrink-0 rounded-full bg-amber-400/50" />
                          {f}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}

                {/* Risks */}
                {intent.risks.length > 0 && (
                  <div>
                    <span className="text-xs font-semibold uppercase tracking-wider text-red-400/80">
                      Risks &amp; assumptions
                    </span>
                    <ul className="mt-1 space-y-1">
                      {intent.risks.map((r, i) => (
                        <li key={i} className="flex items-start gap-2 text-sm text-zinc-400">
                          <AlertCircle className="mt-0.5 size-3.5 shrink-0 text-red-400/60" />
                          {r}
                        </li>
                      ))}
                    </ul>
                  </div>
                )}
              </div>
            )}

            {/* Transcript preview */}
            <details className="group">
              <summary className="cursor-pointer text-xs text-zinc-600 hover:text-zinc-400 transition-colors select-none">
                Show interview transcript ({transcript.length} messages)
              </summary>
              <div className="mt-2 max-h-48 overflow-y-auto space-y-2 rounded-lg bg-zinc-900/80 border border-zinc-800 p-3">
                {transcript.map((entry, i) => (
                  <div key={i} className="text-xs">
                    <span
                      className={`font-semibold ${
                        entry.role === 'user' ? 'text-green-400/70' : 'text-zinc-400'
                      }`}
                    >
                      {entry.role === 'user' ? 'You' : 'PM'}:
                    </span>{' '}
                    <span className="text-zinc-500">
                      {entry.content.length > 200
                        ? entry.content.slice(0, 200) + '...'
                        : entry.content}
                    </span>
                  </div>
                ))}
              </div>
            </details>
          </CardContent>
        </Card>

        {/* Actions */}
        <div className="flex gap-3">
          <Button
            onClick={handleConfirm}
            className="flex-1 bg-gradient-to-r from-green-500 to-emerald-600 text-white shadow-lg shadow-green-500/20 hover:from-green-400 hover:to-emerald-500 hover:shadow-green-500/30 transition-all duration-300"
          >
            <ThumbsUp className="mr-2 size-4" />
            Yes, Create Repository
          </Button>
          <Button
            onClick={handleRefine}
            variant="outline"
            className="border-zinc-800 text-zinc-400 hover:border-zinc-700 hover:text-zinc-300 transition-all duration-200"
          >
            <RotateCcw className="mr-2 size-4" />
            Refine
          </Button>
          <Button
            onClick={handleReset}
            variant="outline"
            className="border-zinc-800 text-zinc-500 hover:border-red-800/50 hover:text-red-400 transition-all duration-200"
          >
            <X className="mr-2 size-4" />
            Cancel
          </Button>
        </div>
      </div>
    );
  }

  /* =================================================================
     RENDER: CREATING REPO
     ================================================================= */
  if (status === 'creating_repo') {
    return (
      <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
        <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-green-500/5 via-transparent to-transparent" />
        <CardContent className="flex flex-col items-center justify-center py-20">
          <Loader2 className="size-10 text-green-400 animate-spin mb-4" />
          <p className="text-zinc-300 text-sm font-medium">Creating GitHub repository...</p>
          <p className="text-zinc-600 text-xs mt-1">Writing documentation files</p>
        </CardContent>
      </Card>
    );
  }

  /* =================================================================
     RENDER: REPO CREATED
     ================================================================= */
  if (status === 'repo_created') {
    const repo = session?.repo;
    const isOpenCodeActive = !!session?.openCodeSessionId;
    const hasOCFinished = openCodeStatus?.hasFinished === true;
    const hasOCError = openCodeStatus?.hasError === true;
    const isOCStalled = openCodeStatus?.stalled === true;

    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-700 space-y-4">
        <Card className="relative overflow-hidden border-green-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900/95 to-zinc-950 p-8 text-center shadow-2xl shadow-green-500/5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-green-500/8 via-transparent to-transparent" />
          <CardHeader className="relative">
            <div className="mx-auto mb-4 flex size-16 items-center justify-center rounded-full bg-green-500/10 ring-1 ring-green-400/20">
              <CheckCircle className="size-8 text-green-400" />
            </div>
            <CardTitle className="text-2xl font-semibold text-green-400">
              Onboarding Complete
            </CardTitle>
            <CardDescription className="mt-2 text-base text-zinc-400">
              Repository created successfully.
            </CardDescription>
          </CardHeader>
          <CardContent className="relative space-y-4 pt-2">
            {repo && (
              <div className="mx-auto max-w-md rounded-xl bg-zinc-900/50 border border-zinc-800 p-4 text-left space-y-2">
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Repository
                  </span>
                  <span className="text-xs text-zinc-600">{repo.fullName}</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Files created
                  </span>
                  <span className="text-xs text-zinc-400">{repo.files.length} files</span>
                </div>
                <div className="flex items-center justify-between">
                  <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
                    Branch
                  </span>
                  <span className="text-xs text-zinc-400">{repo.defaultBranch}</span>
                </div>
                {repo.repoUrl && (
                  <a
                    href={repo.repoUrl}
                    target="_blank"
                    rel="noopener noreferrer"
                    className="flex items-center justify-center gap-2 mt-3 rounded-lg bg-green-500/10 border border-green-500/20 px-4 py-2.5 text-sm text-green-400 hover:bg-green-500/15 hover:border-green-400/30 transition-all duration-200"
                  >
                    <ExternalLink className="size-4" />
                    Open on GitHub
                  </a>
                )}
              </div>
            )}

              {session?.enqueue && !session.enqueue.ok && (
                <div className="mx-auto max-w-md rounded-xl bg-amber-500/5 border border-amber-500/20 p-3 text-left space-y-2">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <AlertCircle className="size-3 shrink-0" />
                    <span className="font-medium">OpenCode not reached</span>
                  </p>
                  <p className="text-[11px] text-amber-400/70">
                    The repository was created successfully, but OpenCode could not be contacted to start documentation generation.
                    {session.enqueue.error && <span className="block mt-1">Error: {session.enqueue.error}</span>}
                  </p>
                </div>
              )}
              <Button
              onClick={handleReset}
              className="bg-green-500/10 text-green-400 ring-1 ring-green-400/20 hover:bg-green-500/20 hover:ring-green-400/30 transition-all duration-300"
            >
              <RotateCcw className="mr-2 size-4" />
              Onboard Another Project
            </Button>
          </CardContent>
        </Card>

        {/* ── OpenCode Live Status Panel ── */}
        {isOpenCodeActive && (
          <Card className="relative overflow-hidden border-zinc-800 bg-gradient-to-br from-zinc-900/95 via-zinc-900/80 to-zinc-950/95 shadow-2xl shadow-black/40 backdrop-blur-xl">
            <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_top_right,_var(--tw-gradient-stops))] from-cyan-500/5 via-transparent to-transparent" />
            <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-cyan-400/20 to-transparent" />
            <CardHeader className="relative pb-3">
              <div className="flex items-center gap-2">
                {hasOCFinished ? (
                  <CheckCircle className="size-4 text-green-400" />
                ) : hasOCError ? (
                  <AlertCircle className="size-4 text-red-400" />
                ) : isOCStalled ? (
                  <AlertTriangle className="size-4 text-amber-400" />
                ) : (
                  <Loader2 className="size-4 text-cyan-400 animate-spin" />
                )}
                <CardTitle className="text-sm font-medium text-zinc-100">
                  OpenCode Documentation Generation
                </CardTitle>
                <Badge
                  variant="outline"
                  className={`ml-auto text-[10px] px-1.5 py-0 h-4 ${
                    isOCStalled
                      ? 'border-amber-400/30 text-amber-400'
                      : hasOCFinished
                        ? 'border-green-400/30 text-green-400'
                        : hasOCError
                          ? 'border-red-400/30 text-red-400'
                          : openCodeStatus?.status === 'busy'
                            ? 'border-cyan-400/30 text-cyan-400'
                            : openCodeStatus?.status === 'not_found'
                              ? 'border-orange-400/30 text-orange-400'
                              : openCodeStatus?.status === 'unknown' || openCodeStatus?.status === 'retry'
                                ? 'border-amber-400/30 text-amber-400'
                                : 'border-zinc-600/30 text-zinc-500'
                  }`}
                >
                  {isOCStalled
                    ? 'Stalled'
                    : hasOCFinished
                      ? 'Done'
                      : hasOCError
                        ? 'Error'
                        : openCodeStatus?.status === 'busy'
                          ? 'Running'
                          : openCodeStatus?.status === 'not_found'
                            ? 'Not Found'
                            : openCodeStatus?.status === 'unknown'
                              ? 'Unreachable'
                              : openCodeStatus?.status === 'retry'
                                ? 'Retrying'
                                : openCodeStatus?.status || 'Pending'}
                </Badge>
              </div>
            </CardHeader>
            <CardContent className="relative space-y-3 pt-0">
              {/* Phase progress */}
              {openCodeProgress && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-zinc-400">Phase</span>
                    <span className="text-zinc-300 font-medium capitalize">
                      {openCodeProgress.phase.replace(/_/g, ' ')}
                    </span>
                  </div>

                  {/* Progress bar for feature writing */}
                  {openCodeProgress.totalFeatures > 0 && (
                    <div>
                      <div className="flex items-center justify-between text-xs mb-1">
                        <span className="text-zinc-400">
                          {openCodeProgress.currentFeature
                            ? `Writing: ${openCodeProgress.currentFeature}`
                            : 'Features'}
                        </span>
                        <span className="text-zinc-500">
                          {openCodeProgress.filesCompleted} / {openCodeProgress.totalFeatures}
                        </span>
                      </div>
                      <div className="h-1.5 rounded-full bg-zinc-800 overflow-hidden">
                        <div
                          className="h-full rounded-full bg-gradient-to-r from-cyan-500 to-blue-500 transition-all duration-500"
                          style={{
                            width: `${Math.min(100, (openCodeProgress.filesCompleted / openCodeProgress.totalFeatures) * 100)}%`,
                          }}
                        />
                      </div>
                    </div>
                  )}

                  {/* Status message */}
                  <p className="text-xs text-zinc-500 flex items-center gap-1.5">
                    {!hasOCFinished && !hasOCError && !isOCStalled && (
                      <Loader2 className="size-3 animate-spin text-cyan-400/70" />
                    )}
                    {openCodeProgress.statusMessage}
                  </p>
                </div>
              )}

              {/* Progress cross-check */}
              {crossCheck && crossCheck.reportedFeatures.length > 0 && (
                <div className={`rounded-lg border p-2.5 ${crossCheck.ok ? 'bg-green-500/5 border-green-500/20' : 'bg-amber-500/5 border-amber-500/20'}`}>
                  <div className="flex items-center gap-1.5">
                    {crossCheck.ok ? (
                      <CheckCircle className="size-3 text-green-400 shrink-0" />
                    ) : (
                      <AlertTriangle className="size-3 text-amber-400 shrink-0" />
                    )}
                    <span className={`text-xs font-medium ${crossCheck.ok ? 'text-green-400' : 'text-amber-400'}`}>
                      Progress {crossCheck.ok ? 'Verified' : 'Mismatch'}
                    </span>
                    <span className="text-[10px] text-zinc-500 ml-auto">
                      {crossCheck.reportedFeatures.length} reported / {crossCheck.actualFeatures.length} in repo
                    </span>
                  </div>
                  {!crossCheck.ok && crossCheck.missing.length > 0 && (
                    <p className="text-[11px] text-amber-400/80 mt-1">
                      Missing files: {crossCheck.missing.join(', ')}
                    </p>
                  )}
                  {!crossCheck.ok && crossCheck.extra.length > 0 && (
                    <p className="text-[11px] text-zinc-400 mt-0.5">
                      Extra files (not in report): {crossCheck.extra.join(', ')}
                    </p>
                  )}
                </div>
              )}

              {/* Live transcript — what the agent is doing/writing */}
              {openCodeStatus?.lastMessages && openCodeStatus.lastMessages.length > 0 && (
                <div className="space-y-1.5">
                  <p className="text-[10px] font-medium text-zinc-500 uppercase tracking-wider flex items-center gap-1">
                    <MessageSquare className="size-3" />
                    Live Transcript
                  </p>
                  <div className="max-h-40 overflow-y-auto space-y-1.5 rounded-lg bg-zinc-900/50 border border-zinc-800 p-2">
                    {openCodeStatus.lastMessages.map((msg, i) => (
                      <div key={i} className="text-[11px] leading-relaxed">
                        <span className={`font-medium ${msg.role === 'assistant' ? 'text-emerald-400' : 'text-zinc-400'}`}>
                          {msg.role === 'assistant' ? 'Agent' : 'User'}
                          {msg.finished && <span className="text-green-500 ml-1">✓</span>}
                        </span>
                        <p className="text-zinc-300 whitespace-pre-wrap line-clamp-3 mt-0.5">
                          {msg.content.length > 250 ? msg.content.slice(0, 250) + '…' : msg.content}
                        </p>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {/* Session info */}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-zinc-600 pt-1 border-t border-zinc-800/50">
                <span>
                  Session: <span className="text-zinc-500 font-mono">{session?.openCodeSessionId?.slice(0, 20)}&hellip;</span>
                </span>
                {openCodeStatus && (
                  <>
                    <span>
                      Messages: <span className="text-zinc-500">{openCodeStatus.assistantMessageCount}</span>
                    </span>
                    <span>
                      Checked: <span className="text-zinc-500">{new Date(openCodeStatus.checkedAt).toLocaleTimeString()}</span>
                    </span>
                  </>
                )}
              </div>

              {/* Status descriptions */}
              {openCodeStatus?.status === 'not_found' && (
                <div className="rounded-lg bg-orange-500/5 border border-orange-500/20 p-2.5">
                  <p className="text-xs text-orange-400 flex items-center gap-1.5">
                    <AlertCircle className="size-3 shrink-0" />
                    OpenCode session not found — it may have expired or been terminated.
                  </p>
                </div>
              )}
              {openCodeStatus?.status === 'unknown' && (
                <div className="rounded-lg bg-amber-500/5 border border-amber-500/20 p-2.5">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <AlertTriangle className="size-3 shrink-0" />
                    Unable to reach OpenCode server — check that it is running on port 4096.
                  </p>
                </div>
              )}
              {openCodeStatus?.status === 'retry' && (
                <div className="rounded-lg bg-amber-500/5 border border-amber-500/20 p-2.5">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <RotateCcw className="size-3 shrink-0" />
                    OpenCode is retrying — may be rate-limited or recovering from an error.
                  </p>
                </div>
              )}
              {isOCStalled && (
                <div className="rounded-lg bg-amber-500/5 border border-amber-500/20 p-2.5 space-y-2">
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
                          You can retry if you need to regenerate anything.
                        </p>
                      )}
                    </>
                  )}
                </div>
              )}

              {/* Session completed successfully */}
              {hasOCFinished && !hasOCError && (
                <div className="rounded-lg bg-green-500/5 border border-green-500/20 p-2.5">
                  <p className="text-xs text-green-400 flex items-center gap-1.5">
                    <CheckCircle className="size-3 shrink-0" />
                    OpenCode session completed successfully.
                    {resumeInfo?.previousCompleted && ' All documentation appears to be up to date.'}
                  </p>
                </div>
              )}

              {/* Error detail */}
              {openCodeStatus?.error && (
                <div className="rounded-lg bg-red-500/5 border border-red-500/20 p-2.5">
                  <p className="text-xs text-red-400 flex items-center gap-1.5">
                    <AlertCircle className="size-3 shrink-0" />
                    {openCodeStatus.error}
                  </p>
                </div>
              )}

              {/* Enqueue error (if OpenCode prompt submission failed) */}
              {session?.enqueue && !session.enqueue.ok && (
                <div className="rounded-lg bg-amber-500/5 border border-amber-500/20 p-2.5">
                  <p className="text-xs text-amber-400 flex items-center gap-1.5">
                    <AlertCircle className="size-3 shrink-0" />
                    OpenCode prompt submission: {session.enqueue.error || 'failed'}
                  </p>
                </div>
              )}

              {/* Retry button for failed OpenCode sessions */}
              {(session?.enqueue && !session.enqueue.ok) || openCodeStatus?.status === 'not_found' || openCodeStatus?.status === 'unknown' || isOCStalled ? (
                <button
                  onClick={() => {
                    setAutoResumeCancelled(true);
                    handleRetryEnqueue?.(session.sessionId);
                  }}
                  disabled={retrying}
                  className="w-full flex items-center justify-center gap-1.5 rounded-lg border border-zinc-700/50 bg-zinc-900/50 px-3 py-2 text-xs text-zinc-300 hover:bg-zinc-800/50 hover:border-zinc-600/50 transition-all disabled:opacity-50"
                >
                  {retrying ? (
                    <Loader2 className="size-3 animate-spin" />
                  ) : (
                    <RotateCcw className="size-3" />
                  )}
                  {retrying
                    ? 'Retrying...'
                    : isOCStalled && resumeInfo?.resumeAvailable
                      ? 'Abort & Resume Session'
                      : isOCStalled
                        ? 'Abort & Restart OpenCode Session'
                        : 'Retry OpenCode Prompt'}
                </button>
              ) : null}
            </CardContent>
          </Card>
        )}
      </div>
    );
  }

  /* =================================================================
     RENDER: ERROR
     ================================================================= */
  if (status === 'error') {
    return (
      <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
        <Card className="relative overflow-hidden border-red-500/20 bg-gradient-to-br from-zinc-900 via-zinc-900/95 to-zinc-950 shadow-2xl shadow-red-500/5">
          <div className="pointer-events-none absolute inset-0 bg-[radial-gradient(ellipse_at_center,_var(--tw-gradient-stops))] from-red-500/8 via-transparent to-transparent" />
          <div className="pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-red-400/20 to-transparent" />
          <CardHeader className="relative">
            <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-full bg-red-500/10 ring-1 ring-red-400/20">
              <AlertCircle className="size-7 text-red-400" />
            </div>
            <CardTitle className="text-xl font-semibold text-red-400 text-center">
              Onboarding Failed
            </CardTitle>
            <CardDescription className="mt-2 text-sm text-zinc-400 text-center max-w-md mx-auto">
              {error || 'An unexpected error occurred.'}
            </CardDescription>
          </CardHeader>
          <CardContent className="relative flex justify-center gap-3 pt-2">
            <Button
              onClick={handleReset}
              className="bg-green-500/10 text-green-400 ring-1 ring-green-400/20 hover:bg-green-500/20 hover:ring-green-400/30 transition-all duration-300"
            >
              <RotateCcw className="mr-2 size-4" />
              Try Again
            </Button>
          </CardContent>
        </Card>
      </div>
    );
  }

  /* Fallback — should never reach here */
  return null;
}

/* ─── Summary line helper ─── */

function SummaryLine({ label, value }: { label: string; value: string }) {
  return (
    <div>
      <span className="text-xs font-semibold uppercase tracking-wider text-zinc-500">
        {label}
      </span>
      <p className="mt-0.5 text-sm text-zinc-300">{value}</p>
    </div>
  );
}

/* ─── Selection cards ─── */

function SelectionCard({
  icon: Icon,
  title,
  description,
  features,
  isHovered,
  onHover,
  onClick,
}: {
  icon: React.ElementType;
  title: string;
  description: string;
  features: string[];
  isHovered: boolean;
  onHover: (v: boolean) => void;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      onMouseEnter={() => onHover(true)}
      onMouseLeave={() => onHover(false)}
      className={cn(
        'group relative w-full overflow-hidden rounded-2xl border p-6 text-left text-base shadow-2xl backdrop-blur-xl transition-all duration-500 outline-none',
        'border-zinc-800 bg-zinc-900/40',
        isHovered && 'border-green-500/40 bg-zinc-900/60 shadow-green-500/10',
        'focus-visible:ring-2 focus-visible:ring-green-400/50 focus-visible:ring-offset-2 focus-visible:ring-offset-zinc-950',
      )}
    >
      {/* Hover glow */}
      <div
        className={cn(
          'pointer-events-none absolute -inset-1 opacity-0 blur-2xl transition-opacity duration-500',
          isHovered && 'opacity-100',
        )}
        style={{
          background:
            'radial-gradient(600px circle at var(--mouse-x, 50%) var(--mouse-y, 50%), rgba(34, 197, 94, 0.06), transparent 40%)',
        }}
      />

      {/* Top accent line */}
      <div
        className={cn(
          'pointer-events-none absolute inset-x-0 top-0 h-px bg-gradient-to-r from-transparent via-green-400/0 to-transparent transition-all duration-500',
          isHovered && 'via-green-400/30',
        )}
      />

      {/* Icon */}
      <div
        className={cn(
          'relative mb-5 flex size-12 items-center justify-center rounded-xl bg-zinc-800/50 ring-1 ring-zinc-700/50 transition-all duration-500',
          isHovered && 'bg-green-500/10 ring-green-400/20 scale-110',
        )}
      >
        <Icon
          className={cn(
            'size-6 text-zinc-400 transition-all duration-500',
            isHovered && 'text-green-400',
          )}
        />
      </div>

      {/* Content */}
      <div className="relative space-y-3">
        <h3
          className={cn(
            'text-xl font-semibold text-zinc-100 transition-colors duration-300',
            isHovered && 'text-green-400',
          )}
        >
          {title}
        </h3>
        <p className="text-sm leading-relaxed text-zinc-500">{description}</p>

        <ul className="space-y-1.5 pt-1">
          {features.map((f) => (
            <li
              key={f}
              className="flex items-center gap-2 text-sm text-zinc-600"
            >
              <span
                className={cn(
                  'size-1 rounded-full bg-zinc-700 transition-colors duration-300',
                  isHovered && 'bg-green-400/50',
                )}
              />
              {f}
            </li>
          ))}
        </ul>
      </div>

      {/* Arrow */}
      <div className="relative mt-6 flex items-center gap-1 text-sm font-medium text-zinc-600 transition-all duration-300 group-hover:text-green-400">
        Select
        <ArrowLeft className="size-3.5 rotate-180 transition-transform duration-300 group-hover:translate-x-0.5" />
      </div>

      {/* Corner decoration */}
      <div
        className={cn(
          'pointer-events-none absolute -bottom-8 -right-8 size-24 rounded-full bg-green-500/0 blur-3xl transition-all duration-700',
          isHovered && 'bg-green-500/8',
        )}
      />
    </button>
  );
}

/* ─── Panel for embedding in dashboard tabs ─── */

export function SalesHandoffPanel() {
  const [selectedType, setSelectedType] = useState<HandoffType>(null);
  const [hoveredCard, setHoveredCard] = useState<HandoffType>(null);

  return (
    <div>
      {!selectedType && (
        <div className="animate-in fade-in slide-in-from-bottom-6 duration-700">
          <p className="mb-6 text-center text-sm font-medium uppercase tracking-widest text-muted-foreground">
            Choose handoff type
          </p>
          <div className="grid gap-5 md:grid-cols-2">
            <SelectionCard
              icon={AppWindow}
              title="Existing App"
              description="Hand off work for an app that is already live or in development — changes, features, or fixes."
              features={[
                'Changes & enhancements',
                'Bug fixes & maintenance',
                'Feature requests',
              ]}
              isHovered={hoveredCard === 'existing-app'}
              onHover={(v) => setHoveredCard(v ? 'existing-app' : null)}
              onClick={() => setSelectedType('existing-app')}
            />
            <SelectionCard
              icon={Rocket}
              title="New Project"
              description="Hand off a new project we&apos;ve closed — scope, budget, and timeline for engineering."
              features={[
                'Greenfield development',
                'Fixed-budget projects',
                'Timeline & milestones',
              ]}
              isHovered={hoveredCard === 'new-project'}
              onHover={(v) => setHoveredCard(v ? 'new-project' : null)}
              onClick={() => setSelectedType('new-project')}
            />
          </div>
        </div>
      )}

      {selectedType && (
        <div className="animate-in fade-in slide-in-from-bottom-4 duration-500">
          <button
            onClick={() => setSelectedType(null)}
            className="group mb-5 flex items-center gap-1.5 text-sm font-medium text-muted-foreground transition-all duration-200 hover:text-foreground"
          >
            <ArrowLeft className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" />
            Back to selection
          </button>
          {selectedType === 'existing-app' && <ExistingAppForm />}
          {selectedType === 'new-project' && <NewProjectForm />}
        </div>
      )}
    </div>
  );
}

/* ─── Main page ─── */

export default function SalesHandoffSpecialist() {
  return (
    <div className="relative min-h-screen overflow-hidden bg-zinc-950">
      {/* ── Ambient background glow ── */}
      <div className="pointer-events-none fixed inset-0">
        {/* Top-right orb */}
        <div className="absolute -top-48 -right-48 size-[36rem] animate-pulse rounded-full bg-emerald-500/5 blur-[120px] [animation-duration:8s]" />
        {/* Bottom-left orb */}
        <div className="absolute -bottom-48 -left-48 size-[36rem] animate-pulse rounded-full bg-green-500/4 blur-[120px] [animation-duration:10s] [animation-delay:2s]" />
        {/* Center subtle glow */}
        <div className="absolute top-1/3 left-1/2 size-96 -translate-x-1/2 animate-pulse rounded-full bg-green-400/3 blur-[100px] [animation-duration:12s] [animation-delay:4s]" />
        {/* Grid pattern */}
        <div
          className="absolute inset-0 opacity-[0.015]"
          style={{
            backgroundImage:
              'radial-gradient(circle at 1px 1px, rgb(255 255 255 / 0.15) 1px, transparent 0)',
            backgroundSize: '40px 40px',
          }}
        />
      </div>

      {/* ── Header ── */}
      <header className="relative pt-12 pb-8 text-center">
        <div className="mx-auto mb-4 flex size-14 items-center justify-center rounded-2xl bg-gradient-to-br from-green-500/15 to-emerald-500/10 ring-1 ring-green-400/15 shadow-lg shadow-green-500/5">
          <Sparkles className="size-7 text-green-400" />
        </div>
        <h1 className="bg-gradient-to-r from-green-300 via-green-400 to-emerald-400 bg-clip-text text-4xl font-bold text-transparent sm:text-5xl">
          Sales Handoff Specialist
        </h1>
        <p className="mx-auto mt-3 max-w-lg text-base text-zinc-500">
          Record and route sales handoffs to the engineering team with all the
          context they need.
        </p>
        <div className="mx-auto mt-4 h-px max-w-sm bg-gradient-to-r from-transparent via-green-400/15 to-transparent" />
      </header>

      {/* ── Body ── */}
      <main className="relative mx-auto max-w-4xl px-4 pb-20">
        <SalesHandoffPanel />
      </main>
    </div>
  );
}
