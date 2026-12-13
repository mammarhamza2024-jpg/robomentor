import assert from 'node:assert/strict';
import test from 'node:test';
import { classifyClientMentorError, MentorApiError, streamMentorChat } from './aiMentorClient';

test('classifyClientMentorError preserves explicit server error codes and categorizes network/timeout errors', () => {
  const net = classifyClientMentorError(new TypeError('Failed to fetch'));
  assert.equal(net.code, 'NETWORK_ERROR');
  assert.match(net.message, /Network connection failed/i);

  const timeout = classifyClientMentorError(new Error('Request timed out after 95s'));
  assert.equal(timeout.code, 'REQUEST_TIMEOUT');

  const existing = new MentorApiError('Quota exceeded', 'QUOTA_EXCEEDED', 429);
  assert.equal(classifyClientMentorError(existing), existing);
});

test('streamMentorChat parses SSE streams, handles chunk splits, and throws typed MentorApiError on error events', async () => {
  const origFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(encoder.encode('data: {"text":"Hello "}\n\ndata: {"text":"Mentor"'));
          controller.enqueue(encoder.encode('}\n\ndata: {"done":true,"modelUsed":"gemini-4-hydrogen"}\n\n'));
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as typeof fetch;

    let streamed = '';
    const res = await streamMentorChat({
      systemPrompt: 'System',
      messages: [{ role: 'user', content: 'Hi' }],
      onText: (_c, acc) => {
        streamed = acc;
      },
    });
    assert.equal(res.text, 'Hello Mentor');
    assert.equal(streamed, 'Hello Mentor');
    assert.equal(res.modelUsed, 'gemini-4-hydrogen');

    // Error event propagation
    globalThis.fetch = (async () => {
      const encoder = new TextEncoder();
      const stream = new ReadableStream({
        start(controller) {
          controller.enqueue(
            encoder.encode(
              'data: {"error":"Gemini API rate limit reached","errorCode":"RATE_LIMIT","statusCode":429}\n\n'
            )
          );
          controller.close();
        },
      });
      return new Response(stream, { status: 200 });
    }) as typeof fetch;

    await assert.rejects(
      () =>
        streamMentorChat({
          systemPrompt: 'System',
          messages: [{ role: 'user', content: 'Hi' }],
        }),
      (err: unknown) => err instanceof MentorApiError && err.code === 'RATE_LIMIT' && err.statusCode === 429
    );
  } finally {
    globalThis.fetch = origFetch;
  }
});
