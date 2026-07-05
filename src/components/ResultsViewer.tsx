'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';

interface ResultsViewerProps {
  results: any[];
}

export function ResultsViewer({ results }: ResultsViewerProps) {
  if (results.length === 0) {
    return (
      <Card>
        <CardContent className="py-8 text-center text-muted-foreground">
          No results yet. Start the queue to see results here.
        </CardContent>
      </Card>
    );
  }

  return (
    <div>
      <h2 className="text-xl font-semibold mb-4 text-green-400">Results</h2>

      <div className="space-y-4">
        {results.map((result, index) => (
          <Card key={index} className={result.status === 'completed' ? 'border-l-4 border-l-green-500' : result.status === 'failed' ? 'border-l-4 border-l-destructive' : ''}>
            <CardHeader>
              <div className="flex items-start justify-between">
                <CardTitle>Prompt {index + 1}</CardTitle>
                <Badge
                  variant={
                    result.status === 'completed' ? 'default' :
                    result.status === 'failed' ? 'destructive' : 'outline'
                  }
                >
                  {result.status}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              <p className="text-sm text-foreground whitespace-pre-wrap">
                {result.prompt.text}
              </p>

              {result.response && (
                <div className="rounded-lg bg-muted p-3">
                  <p className="text-xs text-muted-foreground mb-2">Response:</p>
                  <pre className="text-sm whitespace-pre-wrap overflow-x-auto">
                    {typeof result.response === 'string'
                      ? result.response
                      : JSON.stringify(result.response, null, 2)}
                  </pre>
                </div>
              )}

              {result.error && (
                <div className="rounded-lg bg-destructive/10 p-3">
                  <p className="text-xs text-destructive mb-2">Error:</p>
                  <p className="text-sm text-destructive">{result.error}</p>
                </div>
              )}

              <div className="text-xs text-muted-foreground">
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
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
