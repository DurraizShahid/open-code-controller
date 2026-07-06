'use client';

import { useState, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';
import { FolderOpen, Play, Square, AlertTriangle, Zap } from 'lucide-react';

interface ServerPanelProps {
  status: any;
  onStatusChange: (status: any) => void;
}

export function ServerPanel({ status, onStatusChange }: ServerPanelProps) {
  const [projectPath, setProjectPath] = useState('');
  const [port, setPort] = useState('4096');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [isElectron, setIsElectron] = useState(false);
  const dirInputRef = useRef<HTMLInputElement>(null);

  // Defer Electron detection to after hydration to avoid React error #418:
  // server-side render has no 'window', client has it, creating a mismatch.
  useEffect(() => {
    setIsElectron(!!(window as any).electronAPI);
  }, []);

  // Configure hidden input as directory picker in browser mode
  useEffect(() => {
    const el = dirInputRef.current;
    if (el) {
      el.setAttribute('webkitdirectory', '');
      el.setAttribute('directory', '');
    }
  }, []);

  const handleStart = async () => {
    const api = (window as any).electronAPI;
    if (!api) {
      setError('Server management requires the Electron app. Run "npm run dev" to launch the full application.');
      return;
    }
    setError(null);
    setLoading(true);
    try {
      const result = await api.startServer({
        port: parseInt(port),
        projectPath: projectPath || undefined
      });
      if (!result.success) {
        throw new Error(result.error || 'Unknown error starting server');
      }
      const newStatus = await api.getServerStatus();
      onStatusChange(newStatus);
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

  const handleStop = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    setError(null);
    setLoading(true);
    try {
      const result = await api.stopServer();
      if (!result.success) {
        throw new Error(result.error || 'Unknown error stopping server');
      }
      const newStatus = await api.getServerStatus();
      onStatusChange(newStatus);
    } catch (err: any) {
      setError(err.message);
    }
    setLoading(false);
  };

  return (
    <Card className="card-cyan-glow overflow-hidden">
      <CardHeader>
        <div className="flex items-center gap-2">
          <div className="size-7 rounded-md bg-primary/15 flex items-center justify-center p-1">
            <img src="/logo.svg" alt="OpenCode" className="size-full" />
          </div>
          <CardTitle className="text-sm font-medium text-foreground">OpenCode Server</CardTitle>
        </div>
      </CardHeader>
      <CardContent className="space-y-4">
        {/* Project Path */}
        <div className="space-y-1.5">
          <Label htmlFor="project-path" className="text-xs font-medium text-muted-foreground">Project Path</Label>
          <div className="flex gap-2">
            <Input
              id="project-path"
              type="text"
              value={projectPath}
              onChange={(e) => setProjectPath(e.target.value)}
              placeholder="C:\path\to\your\project"
              className="flex-1 h-8 text-xs"
            />
            <Button
              type="button"
              variant="secondary"
              size="sm"
              onClick={async () => {
                const api = (window as any).electronAPI;
                if (api) {
                  const result = await api.openDirectoryDialog();
                  if (!result.canceled && result.filePaths.length > 0) {
                    setProjectPath(result.filePaths[0]);
                  }
                } else if (dirInputRef.current) {
                  dirInputRef.current.click();
                }
              }}
            >
              <FolderOpen className="size-3.5" />
              Browse
            </Button>
            {/* Hidden input for browser folder selection fallback */}
            <input
              ref={dirInputRef}
              type="file"
              className="hidden"
              onChange={(e) => {
                const file = e.target.files?.[0];
                if (file) {
                  setProjectPath(file.webkitRelativePath.split('/')[0]);
                }
                e.target.value = '';
              }}
            />
          </div>
        </div>

        {/* Port */}
        <div className="space-y-1.5">
          <Label htmlFor="port" className="text-xs font-medium text-muted-foreground">Port</Label>
          <Input
            id="port"
            type="number"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            className="h-8 text-xs max-w-28"
          />
        </div>

        {/* Non-Electron notice */}
        {!isElectron && (
          <Alert variant="default" className="border-amber-500/30 bg-amber-500/5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 mt-0.5 text-amber-400 shrink-0" />
              <div>
                <AlertTitle className="text-xs font-medium text-amber-400">Desktop App Required</AlertTitle>
                <AlertDescription className="text-xs mt-1">
                  Server management is only available in the Electron desktop app.
                  Run <code className="text-amber-300 bg-amber-950/30 px-1 rounded text-[10px]">npm run dev</code> to launch the full application.
                </AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        {/* Error display */}
        {error && (
          <Alert variant="destructive" className="border-destructive/20 bg-destructive/5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 mt-0.5 text-destructive shrink-0" />
              <div>
                <AlertTitle className="text-xs font-medium text-destructive">Server Error</AlertTitle>
                <AlertDescription className="text-xs mt-1 break-words">{error}</AlertDescription>
              </div>
            </div>
          </Alert>
        )}

        {/* Status & Controls */}
        <div className="flex items-center justify-between rounded-lg bg-muted/50 p-3">
          <div className="flex items-center gap-2.5">
            <span className={status?.isRunning ? 'status-dot status-dot--running' : 'status-dot status-dot--stopped'} />
            <span className="text-sm font-medium">
              {status?.isRunning ? 'Running' : 'Stopped'}
            </span>
          </div>

          <Button
            onClick={status?.isRunning ? handleStop : handleStart}
            disabled={loading}
            variant={status?.isRunning ? 'destructive' : 'default'}
            size="sm"
            className="gap-1.5 min-w-[100px]"
          >
            {loading ? (
              <span className="flex items-center gap-1.5">
                <span className="size-3.5 rounded-full border-2 border-current border-t-transparent animate-spin" />
                Loading
              </span>
            ) : status?.isRunning ? (
              <><Square className="size-3.5" /> Stop Server</>
            ) : (
              <><Play className="size-3.5" /> Start Server</>
            )}
          </Button>
        </div>

        {/* Server info */}
        {status?.isRunning && (
          <p className="text-xs text-muted-foreground flex items-center gap-1.5">
            <Zap className="size-3" />
            Port: {status.port} <span className="text-muted-foreground/50">|</span> PID: {status.pid}
          </p>
        )}

        {/* Token / Quota Status */}
        {status?.isRunning && status?.tokenState && status.tokenState !== 'ok' && (
          <Alert variant={status.tokenState === 'exhausted' ? 'destructive' : 'default'} className="border-destructive/20 bg-destructive/5">
            <div className="flex items-start gap-2">
              <AlertTriangle className="size-4 mt-0.5 text-destructive shrink-0" />
              <div>
                <AlertTitle className={status.tokenState === 'exhausted' ? 'text-destructive text-xs font-medium' : 'text-xs font-medium'}>
                  {status.tokenState === 'exhausted' ? 'API Tokens Exhausted' : 'API Token Warning'}
                </AlertTitle>
                <AlertDescription className="text-xs mt-1">
                  {status.tokenState === 'exhausted'
                    ? 'The OpenCode API token quota has been reached. The queue has been paused.'
                    : 'API usage limits are approaching.'}
                </AlertDescription>
              </div>
            </div>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
