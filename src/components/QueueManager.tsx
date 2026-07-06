'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';
import {
  Play, Pause, Square, Trash2, ListOrdered,
  AlertTriangle, Radio, CheckCircle2, XCircle,
  Clock, Activity, Zap
} from 'lucide-react';

interface QueueManagerProps {
  status: any;
  onStatusChange: (status: any) => void;
}

export function QueueManager({ status, onStatusChange }: QueueManagerProps) {
  const handleStart = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.startQueue();
    const newStatus = await api.getQueueStatus();
    onStatusChange(newStatus);
  };

  const handlePause = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.pauseQueue();
    const newStatus = await api.getQueueStatus();
    onStatusChange(newStatus);
  };

  const handleStop = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.stopQueue();
    const newStatus = await api.getQueueStatus();
    onStatusChange(newStatus);
  };

  const handleClear = async () => {
    if (confirm('Clear all prompts from queue?')) {
      const api = (window as any).electronAPI;
      if (!api) return;
      await api.clearQueue();
      const newStatus = await api.getQueueStatus();
      onStatusChange(newStatus);
    }
  };

  const handleRemove = async (index: number) => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.removePrompt(index);
    const newStatus = await api.getQueueStatus();
    onStatusChange(newStatus);
  };

  const progressValue = status?.total > 0
    ? (status.currentIndex / status.total) * 100
    : 0;

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-2.5 mb-5">
        <div className="size-7 rounded-md bg-primary/15 flex items-center justify-center">
          <ListOrdered className="size-3.5 text-primary" />
        </div>
        <h2 className="text-base font-semibold">Prompt Queue</h2>
      </div>

      <div className="space-y-4">
        {/* Skills/Plugins Config Status */}
        {status?.config && (
          (status.config.agent || status.config.model || (status.config.skillRefs?.length > 0)) && (
            <div className="flex flex-wrap items-center gap-x-4 gap-y-1.5 rounded-lg bg-muted/70 px-3.5 py-2.5 text-xs text-muted-foreground">
              <Activity className="size-3 text-primary shrink-0" />
              {status.config.agent && (
                <span className="flex items-center gap-1">
                  Agent: <span className="text-foreground font-medium">{status.config.agent}</span>
                </span>
              )}
              {status.config.model && (
                <span className="flex items-center gap-1">
                  Model: <span className="text-foreground font-medium">{status.config.model}</span>
                </span>
              )}
              {status.config.skillRefs?.length > 0 && (
                <span className="flex items-center gap-1">
                  Skills: <span className="text-foreground font-medium">{status.config.skillRefs.join(', ')}</span>
                </span>
              )}
              {status.config.tools && Object.keys(status.config.tools).length > 0 && (
                <span className="flex items-center gap-1">
                  Tools: <span className="text-foreground font-medium">{Object.keys(status.config.tools).length} configured</span>
                </span>
              )}
            </div>
          )
        )}

        {/* Token Exhaustion Notice */}
        {status?.tokenExhausted && (
          <Alert variant="destructive" className="border-destructive/20 bg-destructive/5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 mt-0.5 text-destructive shrink-0" />
              <div>
                <AlertTitle className="text-destructive text-sm">Queue paused &mdash; API tokens exhausted</AlertTitle>
                <AlertDescription className="text-xs mt-1">
                  The queue was automatically paused because the OpenCode API token quota has been reached.
                  Add more tokens and use the banner at the top to resume.
                </AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        {/* Controls & Status Row */}
        <div className="flex items-center justify-between">
          <div className="flex gap-2">
            {!status?.isRunning ? (
              <Button
                onClick={handleStart}
                disabled={!status?.total || status.total === 0}
                className="gap-1.5"
                size="sm"
              >
                <Play className="size-3.5" />
                Start Queue
              </Button>
            ) : (
              <>
                <Button
                  onClick={handlePause}
                  variant="secondary"
                  size="sm"
                  className="gap-1.5"
                >
                  {status?.isPaused ? <Play className="size-3.5" /> : <Pause className="size-3.5" />}
                  {status?.isPaused ? 'Resume' : 'Pause'}
                </Button>
                <Button
                  onClick={handleStop}
                  variant="destructive"
                  size="sm"
                  className="gap-1.5"
                >
                  <Square className="size-3.5" />
                  Stop
                </Button>
              </>
            )}
            <Button
              onClick={handleClear}
              variant="outline"
              size="sm"
              className="gap-1.5"
            >
              <Trash2 className="size-3.5" />
              Clear All
            </Button>
          </div>

          {/* SSE Status */}
          <div className="flex items-center gap-2">
            <span className={status?.sseConnected ? 'text-green-400' : 'text-muted-foreground'}>
              <Radio className="size-3.5" />
            </span>
            <span className="text-xs text-muted-foreground">
              {status?.sseConnected ? 'Live' : 'Polling'}
            </span>
          </div>
        </div>

        {/* Progress */}
        {status?.total > 0 && (
          <div className="space-y-1.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-muted-foreground">Progress</span>
              <span className="font-medium tabular-nums">
                {status.currentIndex} / {status.total}
              </span>
            </div>
            <div className={`relative ${status?.isRunning && !status?.isPaused ? 'progress-active' : ''}`}>
              <Progress value={progressValue} />
              {status?.isRunning && !status?.isPaused && (
                <div
                  className="progress-indicator-glow absolute top-0 left-0 h-full rounded-full bg-primary/20"
                  style={{ width: `${progressValue}%` }}
                />
              )}
            </div>
          </div>
        )}

        {/* Summary Stats */}
        {status?.results?.length > 0 && (
          <div className="flex items-center gap-3 text-xs">
            <span className="flex items-center gap-1.5 text-green-400">
              <CheckCircle2 className="size-3" />
              {status.completedCount || 0} done
            </span>
            <span className="flex items-center gap-1.5 text-destructive">
              <XCircle className="size-3" />
              {status.failedCount || 0} failed
            </span>
          </div>
        )}

        {/* Current Prompt */}
        {status?.isRunning && status?.currentPrompt && (
          <Card size="sm" className="bg-muted/40 ring-primary/10">
            <CardHeader className="pb-2">
              <div className="flex items-center gap-1.5">
                <Zap className="size-3.5 text-primary" />
                <CardTitle className="text-xs font-medium text-muted-foreground">Currently Processing</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <p className="text-xs leading-relaxed text-foreground/80">
                {status.currentPrompt.text.substring(0, 500)}
                {status.currentPrompt.text.length > 500 && (
                  <span className="text-muted-foreground">...</span>
                )}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Live Events */}
        {status?.isRunning && status?.currentSessionEvents?.length > 0 && (
          <Card size="sm" className="bg-muted/30">
            <CardHeader className="pb-2">
              <div className="flex items-center gap-1.5">
                <Activity className="size-3.5 text-primary" />
                <CardTitle className="text-xs font-medium text-muted-foreground">Live Events</CardTitle>
              </div>
            </CardHeader>
            <CardContent>
              <div className="max-h-28 overflow-y-auto space-y-1">
                {status.currentSessionEvents.slice(-5).map((event: any, i: number) => (
                  <div key={i} className="flex items-center gap-2 text-xs text-muted-foreground">
                    <span className="text-muted-foreground/40 tabular-nums shrink-0 w-16">
                      {event.timestamp}
                    </span>
                    <span className="size-1.5 rounded-full bg-primary/40 shrink-0" />
                    <span className="text-primary/80 font-medium">{event.type}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Queue List */}
        {status?.results?.length > 0 && (
          <div className="pt-2">
            <h3 className="text-sm font-medium mb-3 flex items-center gap-2">
              <ListOrdered className="size-4 text-primary" />
              Queue Items
            </h3>
            <div className="space-y-2 max-h-64 overflow-y-auto pr-1">
              {status.results.map((result: any, index: number) => (
                <div
                  key={index}
                  className={`rounded-lg px-3.5 py-2.5 flex items-center justify-between gap-3 transition-all animate-fade-in-up ${
                    result.status === 'completed'
                      ? 'bg-green-500/5 ring-1 ring-green-500/20'
                      : result.status === 'failed'
                      ? 'bg-destructive/5 ring-1 ring-destructive/20'
                      : result.status === 'running'
                      ? 'bg-primary/5 ring-1 ring-primary/20'
                      : 'bg-muted/30 ring-1 ring-foreground/5'
                  }`}
                  style={{ animationDelay: `${index * 30}ms` }}
                >
                  <div className="flex-1 min-w-0">
                    <p className="text-xs leading-relaxed truncate">
                      {result.prompt.text.substring(0, 120)}
                    </p>
                    <div className="flex items-center gap-2 mt-1.5">
                      {result.status === 'completed' ? (
                        <CheckCircle2 className="size-3 text-green-400 shrink-0" />
                      ) : result.status === 'failed' ? (
                        <XCircle className="size-3 text-destructive shrink-0" />
                      ) : result.status === 'running' ? (
                        <span className="size-3 rounded-full bg-primary/40 animate-ping shrink-0" />
                      ) : (
                        <Clock className="size-3 text-muted-foreground shrink-0" />
                      )}
                      <span className="text-[11px] text-muted-foreground capitalize">{result.status}</span>
                      {result.retryCount > 0 && (
                        <Badge variant="outline" className="text-[10px] px-1 py-0 h-4">
                          attempt {result.retryCount + 1}
                        </Badge>
                      )}
                      {result.error && (
                        <span className="text-[11px] text-destructive/80 truncate">&mdash; {result.error}</span>
                      )}
                    </div>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Error Display */}
        {status?.startError && (
          <Alert variant="destructive" className="border-destructive/20 bg-destructive/5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 mt-0.5 text-destructive shrink-0" />
              <div>
                <AlertTitle className="text-destructive text-sm">Queue error</AlertTitle>
                <AlertDescription className="text-xs mt-1">{status.startError}</AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        {/* Empty State */}
        {status?.total === 0 && !status?.startError && (
          <div className="flex flex-col items-center justify-center py-12 text-center animate-fade-in">
            <div className="size-12 rounded-full bg-muted/50 flex items-center justify-center mb-3">
              <ListOrdered className="size-5 text-muted-foreground/50" />
            </div>
            <p className="text-sm text-muted-foreground">No prompts in queue</p>
            <p className="text-xs text-muted-foreground/60 mt-1 max-w-xs">
              Add prompts from the &quot;Add Prompts&quot; tab to get started.
            </p>
          </div>
        )}
      </div>
    </div>
  );
}
