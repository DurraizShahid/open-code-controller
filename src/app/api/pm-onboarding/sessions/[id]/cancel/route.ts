import { NextRequest, NextResponse } from 'next/server';
import { getSession, abortOpenCodeSession } from '@/lib/pm-onboarding';

/**
 * POST /api/pm-onboarding/sessions/:id/cancel
 *
 * Aborts the currently running OpenCode session (if any) by calling
 * POST /session/{openCodeSessionId}/abort on the OpenCode server.
 * This stops the agent mid-processing — useful when the agent is stuck,
 * looping, or taking too long on a prompt.
 *
 * Returns ok:true even if there's nothing to abort (idempotent).
 */
export async function POST(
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

    if (!session.openCodeSessionId) {
      return NextResponse.json({
        ok: true,
        aborted: false,
        message: 'No OpenCode session in progress. Nothing to cancel.',
      });
    }

    const result = await abortOpenCodeSession(session.openCodeSessionId);

    if (!result.ok) {
      // Abort failed — but the session might already be done or gone, so
      // still report success if it's a cleanup scenario.
      return NextResponse.json({
        ok: true,
        aborted: false,
        error: result.error,
        message: `OpenCode abort returned an error (${result.error ?? 'unknown'}), but the session may already be idle.`,
      });
    }

    return NextResponse.json({
      ok: true,
      aborted: true,
      openCodeSessionId: session.openCodeSessionId,
      message: 'OpenCode session aborted.',
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}
