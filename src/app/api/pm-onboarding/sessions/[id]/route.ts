import { NextRequest, NextResponse } from 'next/server';
import { getSession, deleteSession, pollOpenCodeSession } from '@/lib/pm-onboarding';
import { deleteWorkspaceBySessionId } from '@/lib/db';

/**
 * GET /api/pm-onboarding/sessions/:id
 *
 * Returns full session details for the project detail page.
 * Includes progress and OpenCode status when available.
 */
export async function GET(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;
    const session = getSession(id);
    if (!session) {
      return NextResponse.json(
        { ok: false, error: 'Session not found' },
        { status: 404 },
      );
    }

    // Poll OpenCode status if there's an active session
    let openCodeStatus = undefined;
    if (session.openCodeSessionId) {
      openCodeStatus = await pollOpenCodeSession(session.openCodeSessionId, session.lastPromptEnqueuedAt);
    }

    return NextResponse.json({
      ok: true,
      session: {
        sessionId: session.sessionId,
        projectName: session.projectName,
        status: session.status,
        confidence: session.confidence,
        createdAt: session.createdAt,
        updatedAt: session.updatedAt,
        latestHypothesis: session.latestHypothesis,
        missing: session.missing,
        confirmedIntent: session.confirmedIntent,
        repo: session.repo,
        progress: session.progress,
        openCodeSessionId: session.openCodeSessionId,
        reviewCount: session.reviewCount ?? 0,
        fixPending: session.fixPending ?? false,
        lastEnqueueError: session.lastEnqueueError,
        enqueueAttempted: session.enqueueAttempted,
        enqueue: session.enqueueAttempted !== undefined ? {
          ok: !session.lastEnqueueError && session.enqueueAttempted === true,
          attempted: session.enqueueAttempted,
          error: session.lastEnqueueError,
        } : undefined,
        tier: session.tier ?? 'v2',
        crossCheck: session.crossCheck,
        pausedAt: session.pausedAt,
        transcript: session.transcript.slice(-20), // last 20 messages for context
        customerName: session.initialForm?.customerName as string | undefined,
        customerCompany: session.initialForm?.customerCompany as string | undefined,
      },
      openCodeStatus,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}

/**
 * DELETE /api/pm-onboarding/sessions/:id
 *
 * Deletes a project session locally (JSON file + memory cache + DB workspace record).
 * Does NOT delete the GitHub repository.
 */
export async function DELETE(
  _request: NextRequest,
  { params }: { params: Promise<{ id: string }> },
) {
  try {
    const { id } = await params;

    const deleted = deleteSession(id);
    if (!deleted) {
      return NextResponse.json(
        { ok: false, error: 'Session not found' },
        { status: 404 },
      );
    }

    // Best-effort cleanup of the DB workspace record
    try {
      await deleteWorkspaceBySessionId(id);
    } catch {
      // Non-critical — the session file is already gone
    }

    return NextResponse.json({ ok: true });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}
