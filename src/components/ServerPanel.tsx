'use client';

import { useState, useRef, useEffect } from 'react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Alert, AlertDescription, AlertTitle } from '@/components/ui/alert';

interface ServerPanelProps {
  status: any;
  onStatusChange: (status: any) => void;
}

export function ServerPanel({ status, onStatusChange }: ServerPanelProps) {
  const [projectPath, setProjectPath] = useState('');
  const [port, setPort] = useState('4096');
  const [loading, setLoading] = useState(false);
  const dirInputRef = useRef<HTMLInputElement>(null);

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
    if (!api) return;
    setLoading(true);
    try {
      await api.startServer({
        port: parseInt(port),
        projectPath: projectPath || undefined
      });
      const newStatus = await api.getServerStatus();
      onStatusChange(newStatus);
    } catch (err: any) {
      alert(`Failed to start server: ${err.message}`);
    }
    setLoading(false);
  };

  const handleStop = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    setLoading(true);
    await api.stopServer();
    const newStatus = await api.getServerStatus();
    onStatusChange(newStatus);
    setLoading(false);
  };

  return (
    <Card>
      <CardHeader>
        <CardTitle className="text-green-400">OpenCode Server</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="space-y-2">
          <Label htmlFor="project-path">Project Path</Label>
          <div className="flex gap-2">
            <Input
              id="project-path"
              type="text"
              value={projectPath}
              onChange={(e) => setProjectPath(e.target.value)}
              placeholder="C:\path\to\your\project"
              className="flex-1"
            />
            <Button
              type="button"
              variant="secondary"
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

        <div className="space-y-2">
          <Label htmlFor="port">Port</Label>
          <Input
            id="port"
            type="number"
            value={port}
            onChange={(e) => setPort(e.target.value)}
          />
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center gap-2">
            <span className={`inline-block size-3 rounded-full ${status?.isRunning ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className="text-sm">{status?.isRunning ? 'Running' : 'Stopped'}</span>
          </div>

          <Button
            onClick={status?.isRunning ? handleStop : handleStart}
            disabled={loading}
            variant={status?.isRunning ? 'destructive' : 'default'}
          >
            {loading ? 'Loading...' : status?.isRunning ? 'Stop Server' : 'Start Server'}
          </Button>
        </div>

        {status?.isRunning && (
          <p className="text-xs text-muted-foreground">
            Port: {status.port} | PID: {status.pid}
          </p>
        )}

        {/* Token / Quota Status */}
        {status?.isRunning && status?.tokenState && status.tokenState !== 'ok' && (
          <Alert variant={status.tokenState === 'exhausted' ? 'destructive' : 'default'}>
            <AlertTitle className={status.tokenState === 'exhausted' ? 'text-destructive' : ''}>
              {status.tokenState === 'exhausted' ? 'API Tokens Exhausted' : 'API Token Warning'}
            </AlertTitle>
            <AlertDescription>
              {status.tokenState === 'exhausted'
                ? 'The OpenCode API token quota has been reached. The queue has been paused. Add more tokens or wait for the next cycle, then click "Resume Queue".'
                : 'API usage limits are approaching. Monitor your token consumption.'}
            </AlertDescription>
          </Alert>
        )}
      </CardContent>
    </Card>
  );
}
