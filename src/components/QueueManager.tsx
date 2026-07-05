'use client';

import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { Progress } from '@/components/ui/progress';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { Separator } from '@/components/ui/separator';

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

  return (
    <div>
      <h2 className="text-xl font-semibold mb-4 text-green-400">Prompt Queue</h2>

      <div className="space-y-4">
        {/* Skills/Plugins Config Status */}
        {status?.config && (
          (status.config.agent || status.config.model || (status.config.skillRefs?.length > 0)) && (
            <div className="rounded-lg bg-muted px-3 py-2 text-xs text-muted-foreground flex flex-wrap gap-x-4 gap-y-1">
              {status.config.agent && <span>Agent: <span className="text-foreground">{status.config.agent}</span></span>}
              {status.config.model && <span>Model: <span className="text-foreground">{status.config.model}</span></span>}
              {status.config.skillRefs?.length > 0 && <span>Skills: <span className="text-foreground">{status.config.skillRefs.join(', ')}</span></span>}
              {status.config.tools && Object.keys(status.config.tools).length > 0 && <span>Tools: <span className="text-foreground">{Object.keys(status.config.tools).length} configured</span></span>}
            </div>
          )
        )}

        {/* Token Exhaustion Notice */}
        {status?.tokenExhausted && (
          <Alert variant="destructive">
            <AlertTitle>Queue paused — API tokens exhausted</AlertTitle>
            <AlertDescription>
              The queue was automatically paused because the OpenCode API token quota has been reached.
              Add more tokens and use the banner at the top to resume.
            </AlertDescription>
          </Alert>
        )}

        {/* Controls */}
        <div className="flex gap-4">
          {!status?.isRunning ? (
            <Button
              onClick={handleStart}
              disabled={!status?.total || status.total === 0}
            >
              Start Queue
            </Button>
          ) : (
            <>
              <Button
                onClick={handlePause}
                variant="secondary"
              >
                {status?.isPaused ? 'Resume' : 'Pause'}
              </Button>
              <Button
                onClick={handleStop}
                variant="destructive"
              >
                Stop
              </Button>
            </>
          )}
          <Button
            onClick={handleClear}
            variant="outline"
          >
            Clear All
          </Button>
        </div>

        {/* SSE Status */}
        <div className="flex items-center gap-2 text-sm">
          <span className={`inline-block size-2 rounded-full ${status?.sseConnected ? 'bg-green-500' : 'bg-muted-foreground'}`} />
          <span className="text-muted-foreground">
            {status?.sseConnected ? 'Real-time updates active' : 'Polling mode'}
          </span>
        </div>

        {/* Progress */}
        {status?.total > 0 && (
          <div className="space-y-2">
            <div className="flex justify-between text-sm">
              <span>Progress</span>
              <span className="text-muted-foreground">{status.currentIndex} / {status.total}</span>
            </div>
            <Progress value={status.total > 0 ? (status.currentIndex / status.total) * 100 : 0} />
          </div>
        )}

        {/* Current Prompt */}
        {status?.isRunning && status?.currentPrompt && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm text-muted-foreground">Currently Processing:</CardTitle>
            </CardHeader>
            <CardContent>
              <p className="text-sm whitespace-pre-wrap">
                {status.currentPrompt.text.substring(0, 500)}
                {status.currentPrompt.text.length > 500 && '...'}
              </p>
            </CardContent>
          </Card>
        )}

        {/* Live Events */}
        {status?.isRunning && status?.currentSessionEvents?.length > 0 && (
          <Card>
            <CardHeader>
              <CardTitle className="text-sm text-muted-foreground">Live Events:</CardTitle>
            </CardHeader>
            <CardContent>
              <div className="max-h-32 overflow-y-auto space-y-1">
                {status.currentSessionEvents.slice(-5).map((event: any, i: number) => (
                  <div key={i} className="text-xs text-muted-foreground">
                    <span className="text-muted-foreground/50">{event.timestamp}</span>
                    <span className="ml-2 text-blue-400">{event.type}</span>
                  </div>
                ))}
              </div>
            </CardContent>
          </Card>
        )}

        {/* Queue List */}
        {status?.total > 0 && (
          <div className="mt-4">
            <h3 className="text-lg font-medium mb-2">Queue Items</h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {status.results?.map((result: any, index: number) => (
                <div
                  key={index}
                  className={`rounded-lg bg-card p-3 flex justify-between items-center ring-1 ring-foreground/10 ${
                    result.status === 'completed' ? 'border-l-4 border-l-green-500' :
                    result.status === 'failed' ? 'border-l-4 border-l-destructive' :
                    result.status === 'running' ? 'border-l-4 border-l-yellow-500' : ''
                  }`}
                >
                  <div className="flex-1 mr-4">
                    <p className="text-sm">
                      {result.prompt.text.substring(0, 100)}
                      {result.prompt.text.length > 100 && '...'}
                    </p>
                    <p className="text-xs text-muted-foreground mt-1">
                      {result.status}
                      {result.retryCount > 0 && ` (attempt ${result.retryCount + 1})`}
                      {result.error && ` - ${result.error}`}
                    </p>
                  </div>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Summary Stats */}
        {status?.results?.length > 0 && (
          <div className="mt-4 text-sm text-muted-foreground">
            Completed: {status.completedCount || 0} | Failed: {status.failedCount || 0}
          </div>
        )}

        {/* Error Display */}
        {status?.startError && (
          <Alert variant="destructive">
            <AlertTitle>Queue error</AlertTitle>
            <AlertDescription>{status.startError}</AlertDescription>
          </Alert>
        )}

        {status?.total === 0 && (
          <p className="text-center text-muted-foreground py-8">
            No prompts in queue. Add some prompts to get started.
          </p>
        )}
      </div>
    </div>
  );
}
