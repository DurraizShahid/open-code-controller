'use client';

interface ResultsViewerProps {
  results: any[];
}

export function ResultsViewer({ results }: ResultsViewerProps) {
  if (results.length === 0) {
    return (
      <div className="text-center text-gray-500 py-8">
        No results yet. Start the queue to see results here.
      </div>
    );
  }

  return (
    <div>
      <h2 className="text-xl font-semibold mb-4 text-green-400">Results</h2>
      
      <div className="space-y-4">
        {results.map((result, index) => (
          <div
            key={index}
            className={`bg-gray-700 rounded p-4 border-l-4 ${
              result.status === 'completed' ? 'border-green-500' :
              result.status === 'failed' ? 'border-red-500' : 'border-gray-500'
            }`}
          >
            <div className="flex justify-between items-start mb-2">
              <h3 className="font-medium">Prompt {index + 1}</h3>
              <span className={`text-sm px-2 py-1 rounded ${
                result.status === 'completed' ? 'bg-green-600' :
                result.status === 'failed' ? 'bg-red-600' : 'bg-gray-600'
              }`}>
                {result.status}
              </span>
            </div>
            
            <p className="text-sm text-gray-300 mb-3 whitespace-pre-wrap">
              {result.prompt.text}
            </p>

            {result.response && (
              <div className="bg-gray-800 rounded p-3 mt-2">
                <h4 className="text-xs text-gray-400 mb-2">Response:</h4>
                <pre className="text-sm whitespace-pre-wrap overflow-x-auto">
                  {typeof result.response === 'string' 
                    ? result.response 
                    : JSON.stringify(result.response, null, 2)}
                </pre>
              </div>
            )}

            {result.error && (
              <div className="bg-red-900/30 rounded p-3 mt-2">
                <h4 className="text-xs text-red-400 mb-2">Error:</h4>
                <p className="text-sm text-red-300">{result.error}</p>
              </div>
            )}

            <div className="text-xs text-gray-500 mt-2">
              {result.startTime && (
                <span>Started: {new Date(result.startTime).toLocaleString()}</span>
              )}
              {result.endTime && (
                <span className="ml-4">Ended: {new Date(result.endTime).toLocaleString()}</span>
              )}
              {result.sessionId && (
                <span className="ml-4">Session: {result.sessionId}</span>
              )}
            </div>
          </div>
        ))}
      </div>
    </div>
  );
}
