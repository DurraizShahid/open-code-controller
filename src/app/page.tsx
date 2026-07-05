'use client';

import { useState, useEffect } from 'react';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Alert, AlertTitle, AlertDescription, AlertAction } from '@/components/ui/alert';
import { Badge } from '@/components/ui/badge';
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs';
import { ServerPanel } from '@/components/ServerPanel';
import { PromptUploader } from '@/components/PromptUploader';
import { QueueManager } from '@/components/QueueManager';
import { ResultsViewer } from '@/components/ResultsViewer';

export default function Home() {
  const [serverStatus, setServerStatus] = useState<any>(null);
  const [queueStatus, setQueueStatus] = useState<any>(null);
  const [vpnStatus, setVpnStatus] = useState<any>(null);
  const [tokenState, setTokenState] = useState<string>('ok');
  const [tokenDetail, setTokenDetail] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<string>('prompts');

  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api) return; // Not running in Electron

    const pollStatus = async () => {
      try {
        const [server, queue, vpn] = await Promise.all([
          api.getServerStatus(),
          api.getQueueStatus(),
          api.getVpnStatus().catch(() => null)
        ]);
        setServerStatus(server);
        setQueueStatus(queue);
        setVpnStatus(vpn);
        // Track token state from both sources
        const serverTokenState = server?.tokenState || 'ok';
        const queueTokenExhausted = queue?.tokenExhausted || false;
        setTokenState(queueTokenExhausted ? 'exhausted' : serverTokenState);
        setTokenDetail(queue?.tokenErrorDetail || null);
      } catch (err) {
        console.error('Failed to poll status:', err);
      }
    };

    pollStatus();
    const interval = setInterval(pollStatus, 2000);
    return () => clearInterval(interval);
  }, []);

  const handleAddPrompts = async (prompts: any[]) => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.addPrompts(prompts);
    setActiveTab('queue');
  };

  const handleResumeAfterTokenReset = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.resetTokenStatus();
    setTokenState('ok');
    setTokenDetail(null);
    // Refresh queue status
    const queue = await api.getQueueStatus();
    setQueueStatus(queue);
    // If queue was paused and has items, resume it
    if (queue?.total > 0 && !queue?.isRunning) {
      await api.startQueue();
      const updatedQueue = await api.getQueueStatus();
      setQueueStatus(updatedQueue);
    }
  };

  const handleSwitchVpn = async () => {
    const api = (window as any).electronAPI;
    if (!api) return;
    // Optimistically show switching state
    setVpnStatus((prev: any) => ({ ...prev, switching: true }));
    const result = await api.switchVpn();
    if (!result.success) {
      console.error('VPN switch failed:', result.error);
    }
    // Refresh VPN status after a moment
    setTimeout(async () => {
      try {
        const vpn = await api.getVpnStatus();
        setVpnStatus(vpn);
      } catch {}
    }, 3000);
  };

  return (
    <div className="min-h-screen bg-background text-foreground p-6">
      {/* Global Token Exhaustion Banner */}
      {tokenState === 'exhausted' && (
        <Alert variant="destructive" className="mb-6">
          <div className="flex flex-col gap-3">
            <div>
              <AlertTitle className="text-destructive">API Token Quota Exhausted</AlertTitle>
              <AlertDescription>
                OpenCode&apos;s API token quota has been reached. The queue has been automatically paused
                to prevent further failures.
              </AlertDescription>

              {/* VPN auto-switch status */}
              {vpnStatus?.installed && (
                <div className="mt-2 rounded-lg bg-muted p-2 text-xs">
                  {vpnStatus.switching ? (
                    <p className="text-yellow-500">🔄 Switching VPN server…</p>
                  ) : vpnStatus.connected ? (
                    <p className="text-green-500">🔒 VPN connected — IP address changed</p>
                  ) : (
                    <p className="text-destructive">🔓 VPN disconnected
                      <button
                        onClick={handleSwitchVpn}
                        className="ml-2 text-green-500 hover:text-green-400 underline"
                      >
                        Switch now
                      </button>
                    </p>
                  )}
                  {vpnStatus.lastError && (
                    <p className="text-destructive mt-1">VPN error: {vpnStatus.lastError}</p>
                  )}
                </div>
              )}
              {!vpnStatus?.installed && (
                <p className="text-xs text-muted-foreground mt-2">
                  ℹ️ VPN auto-switch unavailable — Proton VPN not detected.
                </p>
              )}

              {tokenDetail?.source && (
                <p className="text-xs text-destructive/60 mt-1">
                  Source: {tokenDetail.source}
                  {tokenDetail.statusCode && ` (HTTP ${tokenDetail.statusCode})`}
                  {tokenDetail.label && ` — ${tokenDetail.label}`}
                </p>
              )}
            </div>
            <div className="flex gap-3">
              <Button onClick={handleResumeAfterTokenReset} size="sm">
                Resume Queue
              </Button>
              {vpnStatus?.installed && !vpnStatus.switching && (
                <Button
                  onClick={handleSwitchVpn}
                  variant="secondary"
                  size="sm"
                >
                  {vpnStatus.connected ? 'Switch VPN Server' : 'Reconnect VPN'}
                </Button>
              )}
            </div>
          </div>
        </Alert>
      )}

      {/* Token Warning Banner */}
      {tokenState === 'warning' && (
        <Alert className="mb-6">
          <AlertTitle>API Token Warning</AlertTitle>
          <AlertDescription>
            API usage limits are being approached. The queue will be paused automatically
            if tokens become exhausted.
          </AlertDescription>
        </Alert>
      )}

      <header className="mb-8">
        <h1 className="text-3xl font-bold text-green-400">OpenCode Controller</h1>
        <p className="text-muted-foreground mt-2">Automate your AI coding workflows</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Server & Config */}
        <div className="lg:col-span-1 space-y-6">
          <ServerPanel
            status={serverStatus}
            onStatusChange={setServerStatus}
          />

          {/* VPN Status Panel */}
          {vpnStatus?.installed && (
            <Card>
              <CardHeader>
                <CardTitle className="text-green-400">Proton VPN</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                <div className="flex items-center gap-2">
                  {vpnStatus.switching ? (
                    <span className="text-yellow-500 text-sm">🔄 Switching server…</span>
                  ) : vpnStatus.connected ? (
                    <>
                      <span className="inline-block size-3 rounded-full bg-green-500" />
                      <span className="text-sm text-green-500">Connected</span>
                    </>
                  ) : (
                    <>
                      <span className="inline-block size-3 rounded-full bg-destructive" />
                      <span className="text-sm text-destructive">Disconnected</span>
                    </>
                  )}
                </div>
                {vpnStatus.lastError && (
                  <p className="text-xs text-destructive">{vpnStatus.lastError}</p>
                )}
                <div className="flex gap-2">
                  {!vpnStatus.switching && (
                    <>
                      {vpnStatus.connected ? (
                        <Button
                          onClick={handleSwitchVpn}
                          variant="secondary"
                          size="sm"
                        >
                          Switch Server
                        </Button>
                      ) : (
                        <Button
                          onClick={handleSwitchVpn}
                          size="sm"
                        >
                          Reconnect
                        </Button>
                      )}
                    </>
                  )}
                  {vpnStatus.switching && (
                    <span className="text-xs text-yellow-500">Switching…</span>
                  )}
                </div>
                <p className="text-xs text-muted-foreground">
                  Auto-switches when API tokens are exhausted
                </p>
              </CardContent>
            </Card>
          )}
        </div>

        {/* Right: Main Content */}
        <div className="lg:col-span-2">
          <Tabs value={activeTab} onValueChange={setActiveTab}>
            <TabsList className="w-full mb-4">
              <TabsTrigger value="prompts" className="flex-1">
                Add Prompts
              </TabsTrigger>
              <TabsTrigger value="queue" className="flex-1">
                Queue ({queueStatus?.total || 0})
              </TabsTrigger>
              <TabsTrigger value="results" className="flex-1">
                Results ({queueStatus?.results?.length || 0})
              </TabsTrigger>
            </TabsList>

            <TabsContent value="prompts">
              <Card>
                <CardContent className="p-6">
                  <PromptUploader onAdd={handleAddPrompts} />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="queue">
              <Card>
                <CardContent className="p-6">
                  <QueueManager
                    status={queueStatus}
                    onStatusChange={setQueueStatus}
                  />
                </CardContent>
              </Card>
            </TabsContent>

            <TabsContent value="results">
              <Card>
                <CardContent className="p-6">
                  <ResultsViewer results={queueStatus?.results || []} />
                </CardContent>
              </Card>
            </TabsContent>
          </Tabs>
        </div>
      </div>
    </div>
  );
}
