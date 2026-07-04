'use client';

import { useState, useEffect } from 'react';
import { ServerPanel } from '@/components/ServerPanel';
import { PromptUploader } from '@/components/PromptUploader';
import { QueueManager } from '@/components/QueueManager';
import { ResultsViewer } from '@/components/ResultsViewer';

export default function Home() {
  const [serverStatus, setServerStatus] = useState<any>(null);
  const [queueStatus, setQueueStatus] = useState<any>(null);
  const [activeTab, setActiveTab] = useState<'prompts' | 'queue' | 'results'>('prompts');

  useEffect(() => {
    const api = (window as any).electronAPI;
    if (!api) return; // Not running in Electron

    const pollStatus = async () => {
      try {
        const server = await api.getServerStatus();
        const queue = await api.getQueueStatus();
        setServerStatus(server);
        setQueueStatus(queue);
      } catch (err) {
        console.error('Failed to poll status:', err);
      }
    };

    pollStatus();
    const interval = setInterval(pollStatus, 2000);
    return () => clearInterval(interval);
  }, []);

  const handleAddPrompts = async (prompts: { text: string; label?: string }[]) => {
    const api = (window as any).electronAPI;
    if (!api) return;
    await api.addPrompts(prompts);
    setActiveTab('queue');
  };

  return (
    <div className="min-h-screen bg-gray-900 text-white p-6">
      <header className="mb-8">
        <h1 className="text-3xl font-bold text-green-400">OpenCode Controller</h1>
        <p className="text-gray-400 mt-2">Automate your AI coding workflows</p>
      </header>

      <div className="grid grid-cols-1 lg:grid-cols-3 gap-6">
        {/* Left: Server & Config */}
        <div className="lg:col-span-1 space-y-6">
          <ServerPanel 
            status={serverStatus} 
            onStatusChange={setServerStatus} 
          />
        </div>

        {/* Right: Main Content */}
        <div className="lg:col-span-2">
          <div className="bg-gray-800 rounded-lg p-4 mb-4">
            <div className="flex space-x-4">
              <button
                onClick={() => setActiveTab('prompts')}
                className={`px-4 py-2 rounded ${
                  activeTab === 'prompts' 
                    ? 'bg-green-600' 
                    : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Add Prompts
              </button>
              <button
                onClick={() => setActiveTab('queue')}
                className={`px-4 py-2 rounded ${
                  activeTab === 'queue' 
                    ? 'bg-green-600' 
                    : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Queue ({queueStatus?.total || 0})
              </button>
              <button
                onClick={() => setActiveTab('results')}
                className={`px-4 py-2 rounded ${
                  activeTab === 'results' 
                    ? 'bg-green-600' 
                    : 'bg-gray-700 hover:bg-gray-600'
                }`}
              >
                Results ({queueStatus?.results?.length || 0})
              </button>
            </div>
          </div>

          <div className="bg-gray-800 rounded-lg p-6">
            {activeTab === 'prompts' && (
              <PromptUploader onAdd={handleAddPrompts} />
            )}
            {activeTab === 'queue' && (
              <QueueManager 
                status={queueStatus} 
                onStatusChange={setQueueStatus} 
              />
            )}
            {activeTab === 'results' && (
              <ResultsViewer results={queueStatus?.results || []} />
            )}
          </div>
        </div>
      </div>
    </div>
  );
}
