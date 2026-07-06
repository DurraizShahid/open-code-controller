import { NextRequest, NextResponse } from 'next/server';
import { handleStart, type StartBody } from '@/lib/pm-onboarding';

export async function POST(request: NextRequest) {
  try {
    const body: StartBody = await request.json();

    if (!body.projectName) {
      return NextResponse.json(
        { ok: false, error: 'projectName is required' },
        { status: 400 },
      );
    }

    const result = await handleStart(body);
    const status = result.ok ? 200 : 500;
    return NextResponse.json(result, { status });
  } catch (error) {
    const message = error instanceof Error ? error.message : String(error);
    return NextResponse.json(
      { ok: false, type: 'error', sessionId: null, error: message },
      { status: 500 },
    );
  }
}
