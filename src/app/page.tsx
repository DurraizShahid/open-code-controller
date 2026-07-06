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
import ProjectsPanel from '@/components/ProjectsPanel';
import { RefreshCw, Shield, AlertTriangle, AlertOctagon, Wifi, WifiOff, Notebook, FolderKanban } from 'lucide-react';
import { SalesHandoffPanel } from '@/app/sales-handoff-specialist/page';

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

  const serverDotClass = serverStatus?.isRunning
    ? 'status-dot status-dot--running'
    : 'status-dot status-dot--stopped';

  return (
    <div className="relative min-h-screen bg-background text-foreground">
      {/* Animated background grid */}
      <div className="fixed inset-0 bg-grid-pattern pointer-events-none" />

      {/* Cyan glow orbs for depth */}
      <div className="fixed top-[-200px] left-[-200px] w-[500px] h-[500px] rounded-full bg-primary/5 blur-[120px] pointer-events-none" />
      <div className="fixed bottom-[-200px] right-[-200px] w-[400px] h-[400px] rounded-full bg-accent/5 blur-[100px] pointer-events-none" />

      <div className="relative z-10 p-6 max-w-7xl mx-auto">
        {/* ───── Token Exhaustion Banner ───── */}
        {tokenState === 'exhausted' && (
          <div className="mb-6 animate-fade-in-down">
            <Alert variant="destructive" className="border-destructive/30 bg-destructive/5 glow-cyan-sm">
              <div className="flex flex-col gap-3">
                <div>
                  <div className="flex items-center gap-2">
                    <AlertOctagon className="size-4 text-destructive" />
                    <AlertTitle className="text-destructive">API Token Quota Exhausted</AlertTitle>
                  </div>
                  <AlertDescription className="mt-2">
                    OpenCode&apos;s API token quota has been reached. The queue has been automatically paused
                    to prevent further failures.
                  </AlertDescription>

                  {/* VPN auto-switch status */}
                  {vpnStatus?.installed && (
                    <div className="mt-3 rounded-lg bg-muted/80 p-3 text-xs space-y-1.5">
                      {vpnStatus.switching ? (
                        <p className="flex items-center gap-2 text-amber-400">
                          <RefreshCw className="size-3 animate-spin" />
                          Switching VPN server&hellip;
                        </p>
                      ) : vpnStatus.connected ? (
                        <p className="flex items-center gap-2 text-green-400">
                          <Shield className="size-3" />
                          VPN connected &mdash; IP address changed
                        </p>
                      ) : (
                        <p className="flex items-center gap-2 text-destructive">
                          <Shield className="size-3" />
                          VPN disconnected
                          <button
                            onClick={handleSwitchVpn}
                            className="ml-auto text-green-400 hover:text-green-300 underline underline-offset-2"
                          >
                            Switch now
                          </button>
                        </p>
                      )}
                      {vpnStatus.lastError && (
                        <p className="flex items-center gap-2 text-destructive/80">{vpnStatus.lastError}</p>
                      )}
                    </div>
                  )}
                  {!vpnStatus?.installed && (
                    <p className="flex items-center gap-2 text-xs text-muted-foreground mt-2">
                      <Shield className="size-3" />
                      VPN auto-switch unavailable &mdash; Proton VPN not detected.
                    </p>
                  )}

                  {tokenDetail?.source && (
                    <p className="text-xs text-destructive/60 mt-2 flex items-center gap-1">
                      <AlertTriangle className="size-3" />
                      Source: {tokenDetail.source}
                      {tokenDetail.statusCode && ` (HTTP ${tokenDetail.statusCode})`}
                      {tokenDetail.label && ` — ${tokenDetail.label}`}
                    </p>
                  )}
                </div>
                <div className="flex gap-3">
                  <Button onClick={handleResumeAfterTokenReset} size="sm" className="gap-1.5">
                    <RefreshCw className="size-3.5" />
                    Resume Queue
                  </Button>
                  {vpnStatus?.installed && !vpnStatus.switching && (
                    <Button
                      onClick={handleSwitchVpn}
                      variant="secondary"
                      size="sm"
                      className="gap-1.5"
                    >
                      <RefreshCw className="size-3.5" />
                      {vpnStatus.connected ? 'Switch VPN Server' : 'Reconnect VPN'}
                    </Button>
                  )}
                </div>
              </div>
            </Alert>
          </div>
        )}

        {/* ───── Token Warning Banner ───── */}
        {tokenState === 'warning' && (
          <div className="mb-6 animate-fade-in-down">
            <Alert className="border-amber-500/30 bg-amber-500/5">
              <div className="flex items-center gap-2 mb-1">
                <AlertTriangle className="size-4 text-amber-400" />
                <AlertTitle>API Token Warning</AlertTitle>
              </div>
              <AlertDescription className="ml-6">
                API usage limits are being approached. The queue will be paused automatically
                if tokens become exhausted.
              </AlertDescription>
            </Alert>
          </div>
        )}

        {/* ───── Header ───── */}
        <header className="mb-8 relative animate-fade-in">
          <div className="flex items-start justify-between gap-3 mb-2">
            <div className="flex items-center gap-3">
              <div className="size-9 rounded-lg bg-primary/15 flex items-center justify-center ring-1 ring-primary/20 p-1.5">
                <img src="/logo.svg" alt="OpenCode Controller" className="size-full" />
              </div>
              <div>
                <h1 className="text-2xl font-semibold tracking-tight">OpenCode Controller</h1>
                <p className="text-sm text-muted-foreground">Automate your AI coding workflows</p>
              </div>
            </div>

          </div>
          {/* Accent line */}
          <div className="mt-4 h-px bg-gradient-to-r from-primary/40 via-primary/20 to-transparent" />
        </header>

        {/* ───── Main Grid ───── */}
        <div className="grid grid-cols-1 lg:grid-cols-3 gap-6 stagger-1">
          {/* Left: Server & Config */}
          <div className="lg:col-span-1 space-y-6">
            <ServerPanel
              status={serverStatus}
              onStatusChange={setServerStatus}
            />

            {/* VPN Status Panel */}
            {vpnStatus?.installed && (
              <Card className="card-cyan-glow overflow-hidden">
                <CardHeader>
                  <div className="flex items-center gap-2">
                    <Shield className="size-4 text-primary" />
                    <CardTitle className="text-sm font-medium text-foreground">Proton VPN</CardTitle>
                  </div>
                </CardHeader>
                <CardContent className="space-y-3">
                  <div className="flex items-center gap-2.5">
                    {vpnStatus.switching ? (
                      <>
                        <RefreshCw className="size-4 text-amber-400 animate-spin" />
                        <span className="text-sm text-amber-400">Switching server&hellip;</span>
                      </>
                    ) : vpnStatus.connected ? (
                      <>
                        <span className="status-dot status-dot--running" />
                        <span className="text-sm text-green-400">Connected</span>
                        <Badge variant="outline" className="ml-auto text-[10px] px-1.5 py-0 h-4">
                          <Wifi className="size-2.5 mr-1" />
                          Secure
                        </Badge>
                      </>
                    ) : (
                      <>
                        <span className="status-dot status-dot--stopped" />
                        <span className="text-sm text-destructive">Disconnected</span>
                      </>
                    )}
                  </div>
                  {vpnStatus.lastError && (
                    <p className="text-xs text-destructive/80 flex items-center gap-1.5">
                      <AlertTriangle className="size-3" />
                      {vpnStatus.lastError}
                    </p>
                  )}
                  {vpnStatus.adminChecked && !vpnStatus.hasAdminRights && (
                    <p className="text-xs text-amber-400 flex items-center gap-1.5">
                      <AlertTriangle className="size-3" />
                      VPN operations require running as Administrator
                    </p>
                  )}
                  <div className="flex gap-2 pt-1">
                    {!vpnStatus.switching && vpnStatus.hasAdminRights && (
                      <>
                        {vpnStatus.connected ? (
                          <Button
                            onClick={handleSwitchVpn}
                            variant="secondary"
                            size="sm"
                            className="gap-1.5"
                          >
                            <RefreshCw className="size-3.5" />
                            Switch Server
                          </Button>
                        ) : (
                          <Button
                            onClick={handleSwitchVpn}
                            size="sm"
                            className="gap-1.5"
                          >
                            <RefreshCw className="size-3.5" />
                            Reconnect
                          </Button>
                        )}
                      </>
                    )}
                  </div>
                  <p className="text-xs text-muted-foreground flex items-center gap-1.5">
                    <Shield className="size-3" />
                    Auto-switches when API tokens are exhausted
                  </p>
                </CardContent>
              </Card>
            )}
          </div>

          {/* Right: Main Content */}
          <div className="lg:col-span-2">
            <Tabs value={activeTab} onValueChange={setActiveTab}>
              <TabsList className="w-full mb-5 bg-muted/80 backdrop-blur-sm">
                <TabsTrigger value="prompts" className="flex-1 data-active:glow-cyan-sm">
                  Add Prompts
                </TabsTrigger>
                <TabsTrigger value="queue" className="flex-1 data-active:glow-cyan-sm">
                  Queue
                  {queueStatus?.total > 0 && (
                    <span className="ml-1.5 inline-flex items-center justify-center size-4 rounded-full bg-primary/20 text-primary text-[10px] font-medium">
                      {queueStatus.total}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="results" className="flex-1 data-active:glow-cyan-sm">
                  Results
                  {queueStatus?.results?.length > 0 && (
                    <span className="ml-1.5 inline-flex items-center justify-center size-4 rounded-full bg-primary/20 text-primary text-[10px] font-medium">
                      {queueStatus.results.length}
                    </span>
                  )}
                </TabsTrigger>
                <TabsTrigger value="projects" className="flex-1 data-active:glow-cyan-sm">
                  <FolderKanban className="size-3.5 mr-1" />
                  Projects
                </TabsTrigger>
                <TabsTrigger value="sales-handoff" className="flex-1 data-active:glow-cyan-sm">
                  <Notebook className="size-3.5 mr-1" />
                  Sales Handoff
                </TabsTrigger>
              </TabsList>

              <TabsContent value="prompts" className="animate-fade-in">
                <Card className="card-cyan-glow">
                  <CardContent className="p-6">
                    <PromptUploader onAdd={handleAddPrompts} />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="queue" className="animate-fade-in">
                <Card className="card-cyan-glow">
                  <CardContent className="p-6">
                    <QueueManager
                      status={queueStatus}
                      onStatusChange={setQueueStatus}
                    />
                  </CardContent>
                </Card>
              </TabsContent>

              <TabsContent value="results" className="animate-fade-in">
                <Card className="card-cyan-glow">
                  <CardContent className="p-6">
                    <ResultsViewer results={queueStatus?.results || []} />
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="projects" className="animate-fade-in">
                <Card className="card-cyan-glow">
                  <CardContent className="p-6">
                    <ProjectsPanel />
                  </CardContent>
                </Card>
              </TabsContent>
              <TabsContent value="sales-handoff" className="animate-fade-in">
                <Card className="card-cyan-glow">
                  <CardContent className="p-6">
                    <SalesHandoffPanel />
                  </CardContent>
                </Card>
              </TabsContent>
            </Tabs>
          </div>
        </div>
      </div>
    </div>
  );
}
