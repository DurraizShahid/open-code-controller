import { NextRequest, NextResponse } from 'next/server';
import { handleMessage } from '@/lib/pm-onboarding';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const { sessionId, message } = body;

    if (!sessionId) {
      return NextResponse.json(
        { ok: false, type: 'error', error: 'sessionId is required' },
        { status: 400 },
      );
    }

    if (!message || typeof message !== 'string') {
      return NextResponse.json(
        { ok: false, type: 'error', sessionId, error: 'message is required' },
        { status: 400 },
      );
    }

    const result = await handleMessage(sessionId, message);
    const status = result.ok ? 200 : 500;
    return NextResponse.json(result, { status });
  } catch (error) {
    const msg = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, type: 'error', sessionId: null, error: msg },
      { status: 500 },
    );
  }
}
