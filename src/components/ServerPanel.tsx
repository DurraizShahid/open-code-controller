'use client';

import { useState } from 'react';

interface ServerPanelProps {
  status: any;
  onStatusChange: (status: any) => void;
}

export function ServerPanel({ status, onStatusChange }: ServerPanelProps) {
  const [projectPath, setProjectPath] = useState('');
  const [port, setPort] = useState('4096');
  const [loading, setLoading] = useState(false);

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
    <div className="bg-gray-800 rounded-lg p-6">
      <h2 className="text-xl font-semibold mb-4 text-green-400">OpenCode Server</h2>
      
      <div className="space-y-4">
        <div>
          <label className="block text-sm text-gray-400 mb-1">Project Path</label>
          <input
            type="text"
            value={projectPath}
            onChange={(e) => setProjectPath(e.target.value)}
            placeholder="C:\path\to\your\project"
            className="w-full bg-gray-700 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>

        <div>
          <label className="block text-sm text-gray-400 mb-1">Port</label>
          <input
            type="number"
            value={port}
            onChange={(e) => setPort(e.target.value)}
            className="w-full bg-gray-700 rounded px-3 py-2 text-sm focus:outline-none focus:ring-2 focus:ring-green-500"
          />
        </div>

        <div className="flex items-center justify-between">
          <div className="flex items-center space-x-2">
            <div className={`w-3 h-3 rounded-full ${status?.isRunning ? 'bg-green-500' : 'bg-red-500'}`} />
            <span className="text-sm">{status?.isRunning ? 'Running' : 'Stopped'}</span>
          </div>
          
          <button
            onClick={status?.isRunning ? handleStop : handleStart}
            disabled={loading}
            className={`px-4 py-2 rounded font-medium ${
              status?.isRunning
                ? 'bg-red-600 hover:bg-red-700'
                : 'bg-green-600 hover:bg-green-700'
            } disabled:opacity-50`}
          >
            {loading ? 'Loading...' : status?.isRunning ? 'Stop Server' : 'Start Server'}
          </button>
        </div>

        {status?.isRunning && (
          <div className="text-xs text-gray-500 mt-2">
            Port: {status.port} | PID: {status.pid}
          </div>
        )}
      </div>
    </div>
  );
}
