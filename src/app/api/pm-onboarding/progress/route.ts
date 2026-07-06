import { NextRequest, NextResponse } from 'next/server';
import { updateProgress, getProgress, getSession, pollOpenCodeSession, type ProgressPhase, type CrossCheckResult } from '@/lib/pm-onboarding';

/**
 * POST /api/pm-onboarding/progress
 *
 * Called by the OpenCode agent to report phase progress during feature breakdown generation.
 * Body: { sessionId, phase, currentFeature?, filesCompleted?, totalFeatures?, featuresDone?, statusMessage }
 */
export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { sessionId, phase, currentFeature, filesCompleted, totalFeatures, featuresDone, statusMessage } = body;

    if (!sessionId) {
      return NextResponse.json(
        { ok: false, error: 'sessionId is required' },
        { status: 400 },
      );
    }

    if (!phase) {
      return NextResponse.json(
        { ok: false, error: 'phase is required' },
        { status: 400 },
      );
    }

    // Validate phase is a known value
    const validPhases: ProgressPhase[] = [
      'idle', 'researching_users', 'researching_competitors',
      'writing_features', 'self_review', 'review', 'complete',
    ];
    if (!validPhases.includes(phase as ProgressPhase)) {
      return NextResponse.json(
        { ok: false, error: `Invalid phase: ${phase}. Must be one of: ${validPhases.join(', ')}` },
        { status: 400 },
      );
    }

    const result = updateProgress(sessionId, {
      phase: phase as ProgressPhase,
      currentFeature,
      filesCompleted: typeof filesCompleted === 'number' ? filesCompleted : undefined,
      totalFeatures: typeof totalFeatures === 'number' ? totalFeatures : undefined,
      featuresDone: Array.isArray(featuresDone) ? featuresDone : undefined,
      statusMessage: statusMessage || `Working on phase: ${phase}`,
    });

    if (!result) {
      return NextResponse.json(
        { ok: false, error: 'Unknown or missing sessionId' },
        { status: 404 },
      );
    }

    return NextResponse.json({ ok: true, progress: result });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}

/**
 * GET /api/pm-onboarding/progress?sessionId=xxx
 *
 * Polled by the frontend to show real-time progress during OpenCode execution.
 */
export async function GET(request: NextRequest) {
  try {
    const { searchParams } = new URL(request.url);
    const sessionId = searchParams.get('sessionId');

    if (!sessionId) {
      return NextResponse.json(
        { ok: false, error: 'sessionId query parameter is required' },
        { status: 400 },
      );
    }

    const progress = getProgress(sessionId);
    if (!progress) {
      return NextResponse.json(
        { ok: false, error: 'No progress found for this session (session may not exist or work has not started yet)' },
        { status: 404 },
      );
    }

    // Augment with OpenCode session status if we have an openCodeSessionId
    const session = getSession(sessionId);
    let openCodeStatus = undefined;
    if (session?.openCodeSessionId) {
      openCodeStatus = await pollOpenCodeSession(session.openCodeSessionId, session.lastPromptEnqueuedAt);
    }

    const crossCheck: CrossCheckResult | undefined = session?.crossCheck;
    return NextResponse.json({ ok: true, progress, openCodeStatus, crossCheck });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}
