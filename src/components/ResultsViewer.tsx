'use client';

import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { ClipboardList, CheckCircle2, XCircle, Clock, FileText, AlertTriangle } from 'lucide-react';

interface ResultsViewerProps {
  results: any[];
}

export function ResultsViewer({ results }: ResultsViewerProps) {
  if (results.length === 0) {
    return (
      <div className="flex flex-col items-center justify-center py-12 text-center animate-fade-in">
        <div className="size-12 rounded-full bg-muted/50 flex items-center justify-center mb-3">
          <ClipboardList className="size-5 text-muted-foreground/50" />
        </div>
        <p className="text-sm text-muted-foreground">No results yet</p>
        <p className="text-xs text-muted-foreground/60 mt-1 max-w-xs">
          Start the queue to see results here.
        </p>
      </div>
    );
  }

  return (
    <div>
      {/* Header */}
      <div className="flex items-center gap-2.5 mb-5">
        <div className="size-7 rounded-md bg-primary/15 flex items-center justify-center">
          <ClipboardList className="size-3.5 text-primary" />
        </div>
        <h2 className="text-base font-semibold">Results</h2>
      </div>

      <div className="space-y-4">
        {results.map((result, index) => (
          <Card
            key={index}
            className={`animate-fade-in-up ${
              result.status === 'completed'
                ? 'ring-1 ring-green-500/20 bg-green-500/[0.02]'
                : result.status === 'failed'
                ? 'ring-1 ring-destructive/20 bg-destructive/[0.02]'
                : ''
            }`}
            style={{ animationDelay: `${index * 50}ms` }}
          >
            <CardHeader>
              <div className="flex items-start justify-between gap-3">
                <div className="flex items-center gap-2.5 min-w-0">
                  <div className={`size-7 rounded-md flex items-center justify-center shrink-0 ${
                    result.status === 'completed'
                      ? 'bg-green-500/15'
                      : result.status === 'failed'
                      ? 'bg-destructive/15'
                      : 'bg-muted'
                  }`}>
                    {result.status === 'completed' ? (
                      <CheckCircle2 className="size-3.5 text-green-400" />
                    ) : result.status === 'failed' ? (
                      <XCircle className="size-3.5 text-destructive" />
                    ) : (
                      <Clock className="size-3.5 text-muted-foreground" />
                    )}
                  </div>
                  <div className="min-w-0">
                    <CardTitle className="text-sm font-medium">
                      Prompt {index + 1}
                    </CardTitle>
                  </div>
                </div>
                <Badge
                  variant={
                    result.status === 'completed' ? 'default' :
                    result.status === 'failed' ? 'destructive' : 'outline'
                  }
                  className="shrink-0 capitalize"
                >
                  {result.status === 'completed' && <CheckCircle2 className="size-3 mr-1" />}
                  {result.status === 'failed' && <XCircle className="size-3 mr-1" />}
                  {result.status}
                </Badge>
              </div>
            </CardHeader>

            <CardContent className="space-y-3">
              {/* Prompt text */}
              <div className="rounded-lg bg-muted/40 px-3 py-2">
                <p className="text-xs text-muted-foreground mb-1 flex items-center gap-1.5">
                  <FileText className="size-3" />
                  Prompt
                </p>
                <p className="text-sm text-foreground/90 whitespace-pre-wrap leading-relaxed">
                  {result.prompt.text}
                </p>
              </div>

              {/* Response */}
              {result.response && (
                <div className="rounded-lg bg-[oklch(0.12_0.02_260)] ring-1 ring-primary/10 px-3.5 py-3">
                  <p className="text-xs text-primary/70 mb-2 flex items-center gap-1.5 font-medium">
                    <FileText className="size-3" />
                    Response
                  </p>
                  <pre className="text-xs leading-relaxed text-foreground/80 whitespace-pre-wrap overflow-x-auto font-mono">
                    {typeof result.response === 'string'
                      ? result.response
                      : JSON.stringify(result.response, null, 2)}
                  </pre>
                </div>
              )}

              {/* Error */}
              {result.error && (
                <div className="rounded-lg bg-destructive/5 ring-1 ring-destructive/20 px-3.5 py-2.5">
                  <div className="flex items-start gap-2">
                    <AlertTriangle className="size-3.5 mt-0.5 text-destructive shrink-0" />
                    <div>
                      <p className="text-xs text-destructive font-medium mb-0.5">Error</p>
                      <p className="text-xs text-destructive/80">{result.error}</p>
                    </div>
                  </div>
                </div>
              )}

              {/* Meta info */}
              <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-muted-foreground">
                {result.startTime && (
                  <span className="tabular-nums">
                    Started: {new Date(result.startTime).toLocaleString()}
                  </span>
                )}
                {result.endTime && (
                  <span className="tabular-nums">
                    Ended: {new Date(result.endTime).toLocaleString()}
                  </span>
                )}
                {result.sessionId && (
                  <span className="text-muted-foreground/60 font-mono">
                    {result.sessionId.substring(0, 16)}&hellip;
                  </span>
                )}
              </div>
            </CardContent>
          </Card>
        ))}
      </div>
    </div>
  );
}
