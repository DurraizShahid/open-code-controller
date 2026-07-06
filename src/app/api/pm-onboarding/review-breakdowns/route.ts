/**
 * POST /api/pm-onboarding/review-breakdowns
 *
 * Triggers or processes a KPI review of feature breakdown files.
 *
 * OpenCode is expected to POST here after writing feature files (callback).
 * The dashboard can also call this as a polling endpoint after ~60s.
 *
 * Guards:
 *  - Duplicate callback detection (< 30s since last enqueue)
 *  - Polling fallback (>= 5 min since last enqueue without a real callback)
 *  - File-change verification (detects stuck OpenCode)
 *  - Max auto-remediation iterations (3)
 *
 * Body: { sessionId: string }
 */

import { NextRequest, NextResponse } from 'next/server';
import {
  getSession,
  setSession,
  reviewFeatureBreakdowns,
  enqueueFixPrompt,
  MAX_REVIEW_ITERATIONS,
  snapshotFeatureFiles,
} from '../../../../lib/pm-onboarding';

const DUPLICATE_WINDOW_MS = 30_000;   // reject rapid duplicate callbacks
const POLLING_TIMEOUT_MS = 300_000;   // 5 min — treat as polling override

function minutesSince(isoPast: string | undefined): number {
  if (!isoPast) return Infinity;
  return (Date.now() - new Date(isoPast).getTime()) / 60_000;
}

/**
 * GET /api/pm-onboarding/review-breakdowns?sessionId=xxx
 *
 * Preview-only review: runs the KPI review and returns gaps WITHOUT
 * enqueuing any fix prompts. Use this to let a human inspect gaps
 * before deciding which to remediate.
 */
export async function GET(req: NextRequest) {
  try {
    const sessionId = req.nextUrl.searchParams.get('sessionId');
    if (!sessionId) {
      return NextResponse.json({ ok: false, error: 'Missing sessionId query param' }, { status: 400 });
    }

    const session = getSession(sessionId);
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 });
    }
    if (!session.repo) {
      return NextResponse.json({ ok: false, error: 'No repo found' }, { status: 400 });
    }

    const result = await reviewFeatureBreakdowns(session.repo, session);
    return NextResponse.json({
      ok: result.ok,
      gaps: result.gaps,
      score: result.score,
      featureCount: result.gaps.length,
      preview: true,
      fixUrl: '/api/pm-onboarding/review-breakdowns',
      fixMethod: 'POST',
      fixBody: { sessionId, filter: '<array of gap indices to fix>' },
      message: result.ok
        ? 'All feature breakdowns pass the KPI quality gate.'
        : `Found ${result.gaps.length} gap(s) (score: ${result.score}/100). Use POST with filter to remediate selected gaps.`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const body = await req.json();
    const { sessionId, filter } = body;

    if (!sessionId) {
      return NextResponse.json({ ok: false, error: 'Missing sessionId' }, { status: 400 });
    }

    const session = getSession(sessionId);
    if (!session) {
      return NextResponse.json({ ok: false, error: 'Session not found' }, { status: 404 });
    }

    if (!session.repo) {
      return NextResponse.json(
        { ok: false, error: 'No repo found for this session. Has repo been created?' },
        { status: 400 },
      );
    }

    // ── Guard 1: Duplicate callback detection ──
    // If a prompt was just enqueued (<30s ago) and no review cycle has completed,
    // this is likely a duplicate callback. Reject it to prevent double-enqueue.
    const elapsedMs = session.lastPromptEnqueuedAt
      ? Date.now() - new Date(session.lastPromptEnqueuedAt).getTime()
      : Infinity;

    if (session.fixPending && elapsedMs < DUPLICATE_WINDOW_MS) {
      return NextResponse.json({
        ok: false,
        gaps: [],
        score: 0,
        iteration: session.reviewCount ?? 0,
        maxIterations: MAX_REVIEW_ITERATIONS,
        fixQueued: false,
        duplicated: true,
        message: `Duplicate callback detected (${Math.round(elapsedMs / 1000)}s since last enqueue). Ignoring to prevent double-enqueue.`,
      });
    }

    // ── Guard 2: File-change verification ──
    // If we have a snapshot from a previous fix enqueue, check that files actually changed.
    // Now enhanced with per-file head content comparison for more accurate diff detection.
    if (session.fixPending && session.lastFileSnapshot) {
      const currentSnapshot = await snapshotFeatureFiles(session.repo);
      const previousSnapshot = session.lastFileSnapshot;

      const unchangedFiles: string[] = [];
      const changedFiles: string[] = [];

      for (const [name, curr] of Object.entries(currentSnapshot)) {
        const prev = previousSnapshot[name];
        if (!prev) {
          // New file appeared — that's a change
          changedFiles.push(name);
        } else if (curr.size !== prev.size || (curr.head && prev.head && curr.head !== prev.head)) {
          // Size changed OR content head changed
          changedFiles.push(name);
        } else {
          unchangedFiles.push(name);
        }
      }

      // Also check for files that disappeared
      for (const name of Object.keys(previousSnapshot)) {
        if (!currentSnapshot[name]) {
          changedFiles.push(name); // File was deleted — that's a change
        }
      }

      if (changedFiles.length === 0 && unchangedFiles.length > 0) {
        // Every tracked file is unchanged — model is stuck
        return NextResponse.json({
          ok: false,
          gaps: [`Feature files unchanged after fix prompt iteration ${session.reviewCount ?? 0}: ${unchangedFiles.join(', ')}`],
          score: 0,
          iteration: session.reviewCount ?? 0,
          maxIterations: MAX_REVIEW_ITERATIONS,
          fixQueued: false,
          stuck: true,
          stuckFiles: unchangedFiles,
          message: `Files unchanged since fix prompt (${unchangedFiles.length} file(s)). Breaking auto-remediation — manual review needed.`,
        });
      }
    }

    // ── Run the review ──
    const result = await reviewFeatureBreakdowns(session.repo, session);

    // ── Apply human filter (if provided) ──
    // A human can call POST with `filter: [0, 2, 3]` to only fix specific gaps.
    // This allows the dashboard to show gaps for preview and let the user cherry-pick.
    const filteredGaps = Array.isArray(body.filter) && body.filter.length > 0
      ? body.filter
          .filter((i: unknown) => typeof i === 'number' && i >= 0 && i < result.gaps.length)
          .map((i: number) => result.gaps[i])
      : result.gaps;

    const wasFiltered = filteredGaps.length < result.gaps.length;

    // Increment review iteration counter (only on actual review processing)
    session.reviewCount = (session.reviewCount ?? 0) + 1;
    session.updatedAt = new Date().toISOString();
    setSession(session);

    // If review passes: clear fixPending and return success
    if (result.ok) {
      session.fixPending = false;
      session.lastFileSnapshot = undefined;
      session.updatedAt = new Date().toISOString();
      setSession(session);

      return NextResponse.json({
        ok: true,
        gaps: [],
        score: result.score,
        iteration: session.reviewCount,
        maxIterations: MAX_REVIEW_ITERATIONS,
        fixQueued: false,
        message: `All feature breakdowns pass the KPI quality gate after ${session.reviewCount} iteration(s).`,
      });
    }

    // ── Gaps found: decide next action ──
    const iterationsExhausted = session.reviewCount >= MAX_REVIEW_ITERATIONS;

    if (iterationsExhausted) {
      // Clear flags — manual intervention needed
      session.fixPending = false;
      session.lastFileSnapshot = undefined;
      session.updatedAt = new Date().toISOString();
      setSession(session);

      return NextResponse.json({
        ok: false,
        gaps: filteredGaps,
        score: result.score,
        iteration: session.reviewCount,
        maxIterations: MAX_REVIEW_ITERATIONS,
        fixQueued: false,
        filtered: wasFiltered,
        message: `Max auto-remediation iterations (${MAX_REVIEW_ITERATIONS}) reached. ${filteredGaps.length} gap(s) remain (score: ${result.score}/100). Manual review needed.`,
      });
    }

    // ── Snapshot files before sending fix prompt (for change detection) ──
    // Use the snapshots from the review result (avoids redundant API calls)
    session.lastFileSnapshot = result.fileSnapshots;

    // ── Enqueue fix prompt (only for selected gaps) ──
    const fixResult = await enqueueFixPrompt(session, filteredGaps);

    // Note: enqueueFixPrompt already sets lastPromptEnqueuedAt and fixPending = true
    session.updatedAt = new Date().toISOString();
    setSession(session);

    return NextResponse.json({
      ok: false,
      gaps: filteredGaps,
      allGaps: wasFiltered ? result.gaps : undefined,
      score: result.score,
      iteration: session.reviewCount,
      maxIterations: MAX_REVIEW_ITERATIONS,
      fixQueued: fixResult?.ok === true,
      filtered: wasFiltered,
      message: fixResult?.ok
        ? `${wasFiltered ? `${filteredGaps.length} selected gap(s) out of ${result.gaps.length} total` : `Found ${filteredGaps.length} gap(s)`} (score: ${result.score}/100). Auto-remediation iteration ${session.reviewCount}/${MAX_REVIEW_ITERATIONS} — fix prompt enqueued. OpenCode will call back when done.`
        : `${wasFiltered ? `${filteredGaps.length} selected gap(s) out of ${result.gaps.length} total` : `Found ${filteredGaps.length} gap(s)`} (score: ${result.score}/100). Auto-remediation iteration ${session.reviewCount}/${MAX_REVIEW_ITERATIONS} — but failed to enqueue fix prompt (${fixResult?.error || 'unknown'}).`,
    });
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return NextResponse.json({ ok: false, error: message }, { status: 500 });
  }
}
