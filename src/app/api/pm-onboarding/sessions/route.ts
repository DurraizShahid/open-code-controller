import { NextResponse } from 'next/server';
import { listSessions } from '@/lib/pm-onboarding';

/**
 * GET /api/pm-onboarding/sessions
 *
 * Returns all PM onboarding sessions as lightweight summaries,
 * sorted by most-recently-updated first.
 */
export async function GET() {
  try {
    const sessions = listSessions();
    return NextResponse.json({ ok: true, sessions });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, error: message, sessions: [] },
      { status: 500 },
    );
  }
}
