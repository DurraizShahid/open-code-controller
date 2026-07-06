/**
 * Callback route for n8n PM Onboarding workflow.
 *
 * n8n sends POST requests here with event updates during the
 * AI onboarding product-manager interview. This route logs
 * the events server-side. The main client<->n8n flow is
 * request-response via the start/message webhooks; this
 * callback is optional server-side notification.
 */

import { NextRequest, NextResponse } from 'next/server';

export async function POST(request: NextRequest) {
  try {
    const body = await request.json();
    const event = request.headers.get('x-helptribe-event') || 'unknown';

    console.log('[n8n-callback] event=%s body=%j', event, body);

    return NextResponse.json({ ok: true });
  } catch (error) {
    console.error('[n8n-callback] error:', error);
    return NextResponse.json({ ok: false, error: 'Failed to parse callback' }, { status: 400 });
  }
}
