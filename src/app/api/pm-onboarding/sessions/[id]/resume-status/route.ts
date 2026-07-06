import { NextRequest, NextResponse } from 'next/server';
import { getSession, checkRepoState, type RepoState } from '@/lib/pm-onboarding';

/**
 * GET /api/pm-onboarding/sessions/:id/resume-status
 *
 * Checks the GitHub repo to determine what documentation already exists,
 * so the frontend can show whether a resume is available or if the
 * previous OpenCode session completed successfully.
 *
 * Called:
 *   - On page load to detect prior completion
 *   - When stalled is detected (to show resume details)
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

    // Need repo info to check state
    if (!session.repo) {
      return NextResponse.json({
        ok: true,
        repoState: null,
        previousCompleted: false,
        resumeAvailable: false,
        resumePhase: null,
        warning: 'No repository created yet. Nothing to resume.',
      });
    }

    // Check what files exist in the repo
    const repoState: RepoState = await checkRepoState(session.repo);

    // If GitHub is unreachable, fall back to session progress tracking
    if (repoState._error) {
      const progressPhase = session.progress?.phase ?? 'idle';
      return NextResponse.json({
        ok: true,
        repoState,
        previousCompleted: false,
        resumeAvailable: progressPhase !== 'idle',
        resumePhase: progressPhase,
        warning: 'GitHub API unreachable — using last known progress.',
        _error: repoState._error,
      });
    }

    // Determine if previous session completed successfully
    // Completed means: setup files + research + competitors + at least some features
    const previousCompleted = repoState.detectedPhase === 'review' || repoState.detectedPhase === 'complete';

    // Resume is available if there's partial work done (something exists but not everything)
    const resumeAvailable = !previousCompleted && repoState.detectedPhase !== 'idle';

    // Most advanced phase from progress tracking (if newer than file detection)
    const progressPhase = session.progress?.phase ?? 'idle';
    const resumePhase = progressPhase !== 'idle' && progressPhase !== repoState.detectedPhase
      ? progressPhase
      : repoState.detectedPhase;

    return NextResponse.json({
      ok: true,
      repoState,
      previousCompleted,
      resumeAvailable,
      resumePhase,
    });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message },
      { status: 500 },
    );
  }
}
