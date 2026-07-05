'use client';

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
            <div className="bg-gray-700/50 rounded px-3 py-2 text-xs text-gray-400 flex flex-wrap gap-x-4 gap-y-1">
              {status.config.agent && <span>Agent: <span className="text-gray-300">{status.config.agent}</span></span>}
              {status.config.model && <span>Model: <span className="text-gray-300">{status.config.model}</span></span>}
              {status.config.skillRefs?.length > 0 && <span>Skills: <span className="text-gray-300">{status.config.skillRefs.join(', ')}</span></span>}
              {status.config.tools && Object.keys(status.config.tools).length > 0 && <span>Tools: <span className="text-gray-300">{Object.keys(status.config.tools).length} configured</span></span>}
            </div>
          )
        )}

        {/* Controls */}
        <div className="flex space-x-4">
          {!status?.isRunning ? (
            <button
              onClick={handleStart}
              disabled={!status?.total || status.total === 0}
              className="px-4 py-2 bg-green-600 hover:bg-green-700 rounded disabled:opacity-50"
            >
              Start Queue
            </button>
          ) : (
            <>
              <button
                onClick={handlePause}
                className="px-4 py-2 bg-yellow-600 hover:bg-yellow-700 rounded"
              >
                {status?.isPaused ? 'Resume' : 'Pause'}
              </button>
              <button
                onClick={handleStop}
                className="px-4 py-2 bg-red-600 hover:bg-red-700 rounded"
              >
                Stop
              </button>
            </>
          )}
          <button
            onClick={handleClear}
            className="px-4 py-2 bg-gray-600 hover:bg-gray-700 rounded"
          >
            Clear All
          </button>
        </div>

        {/* SSE Status */}
        <div className="flex items-center space-x-2 text-sm">
          <div className={`w-2 h-2 rounded-full ${status?.sseConnected ? 'bg-green-500' : 'bg-gray-500'}`} />
          <span className="text-gray-400">
            {status?.sseConnected ? 'Real-time updates active' : 'Polling mode'}
          </span>
        </div>

        {/* Progress */}
        {status?.total > 0 && (
          <div className="bg-gray-700 rounded p-4">
            <div className="flex justify-between text-sm mb-2">
              <span>Progress</span>
              <span>{status.currentIndex} / {status.total}</span>
            </div>
            <div className="w-full bg-gray-600 rounded-full h-2">
              <div
                className="bg-green-500 h-2 rounded-full transition-all"
                style={{ width: `${(status.currentIndex / status.total) * 100}%` }}
              />
            </div>
          </div>
        )}

        {/* Current Prompt */}
        {status?.isRunning && status?.currentPrompt && (
          <div className="bg-gray-700 rounded p-4">
            <h3 className="text-sm text-gray-400 mb-2">Currently Processing:</h3>
            <p className="text-sm whitespace-pre-wrap">
              {status.currentPrompt.text.substring(0, 500)}
              {status.currentPrompt.text.length > 500 && '...'}
            </p>
          </div>
        )}

        {/* Live Events */}
        {status?.isRunning && status?.currentSessionEvents?.length > 0 && (
          <div className="bg-gray-700 rounded p-4">
            <h3 className="text-sm text-gray-400 mb-2">Live Events:</h3>
            <div className="max-h-32 overflow-y-auto space-y-1">
              {status.currentSessionEvents.slice(-5).map((event: any, i: number) => (
                <div key={i} className="text-xs text-gray-300">
                  <span className="text-gray-500">{event.timestamp}</span>
                  <span className="ml-2 text-blue-400">{event.type}</span>
                </div>
              ))}
            </div>
          </div>
        )}

        {/* Queue List */}
        {status?.total > 0 && (
          <div className="mt-4">
            <h3 className="text-lg font-medium mb-2">Queue Items</h3>
            <div className="space-y-2 max-h-60 overflow-y-auto">
              {status.results?.map((result: any, index: number) => (
                <div
                  key={index}
                  className={`bg-gray-700 rounded p-3 flex justify-between items-center ${
                    result.status === 'completed' ? 'border-l-4 border-green-500' :
                    result.status === 'failed' ? 'border-l-4 border-red-500' :
                    result.status === 'running' ? 'border-l-4 border-yellow-500' : ''
                  }`}
                >
                  <div className="flex-1 mr-4">
                    <p className="text-sm">
                      {result.prompt.text.substring(0, 100)}
                      {result.prompt.text.length > 100 && '...'}
                    </p>
                    <p className="text-xs text-gray-400 mt-1">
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
          <div className="mt-4 text-sm text-gray-400">
            Completed: {status.completedCount || 0} | Failed: {status.failedCount || 0}
          </div>
        )}

        {/* Error Display */}
        {status?.startError && (
          <div className="mt-4 bg-red-900/30 rounded p-3 text-sm text-red-300">
            Queue error: {status.startError}
          </div>
        )}

        {status?.total === 0 && (
          <div className="text-center text-gray-500 py-8">
            No prompts in queue. Add some prompts to get started.
          </div>
        )}
      </div>
    </div>
  );
}
