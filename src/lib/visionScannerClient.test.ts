import assert from 'node:assert/strict';
import test from 'node:test';
import { MentorApiError } from './aiMentorClient';
import { normalizeScannedCartList, assessCartInventory } from './visionProjectBuilder';
import {
  assessCanvasImageQuality,
  generateProjectsFromCart,
  normalizeProjectGenerationResponse,
  normalizeVisionScanResponse,
  scanComponentImage,
} from './visionScannerClient';

function makeMockCanvasContext(width: number, height: number, fillFn: (x: number, y: number) => [number, number, number]): CanvasRenderingContext2D {
  const data = new Uint8ClampedArray(width * height * 4);
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const [r, g, b] = fillFn(x, y);
      const idx = (y * width + x) * 4;
      data[idx] = r;
      data[idx + 1] = g;
      data[idx + 2] = b;
      data[idx + 3] = 255;
    }
  }
  return {
    getImageData: () => ({ data, width, height } as ImageData),
  } as unknown as CanvasRenderingContext2D;
}

test('assessCanvasImageQuality detects dark, overexposed, low-res, and sharp scenes accurately', () => {
  const darkCtx = makeMockCanvasContext(320, 240, () => [12, 12, 12]);
  const darkReport = assessCanvasImageQuality(darkCtx, 320, 240);
  assert.equal(darkReport.acceptable, false);
  assert.ok(darkReport.warnings.some((w) => /dark/i.test(w)));

  const brightCtx = makeMockCanvasContext(320, 240, () => [250, 250, 250]);
  const brightReport = assessCanvasImageQuality(brightCtx, 320, 240);
  assert.equal(brightReport.acceptable, false);
  assert.ok(brightReport.warnings.some((w) => /overexposed/i.test(w)));

  const tinyCtx = makeMockCanvasContext(100, 80, (x, y) => ((x + y) % 2 === 0 ? [180, 180, 180] : [80, 80, 80]));
  const tinyReport = assessCanvasImageQuality(tinyCtx, 100, 80);
  assert.equal(tinyReport.acceptable, false);
  assert.ok(tinyReport.warnings.some((w) => /low/i.test(w)));

  const sharpCtx = makeMockCanvasContext(320, 240, (x, y) =>
    ((x >> 2) + (y >> 2)) % 2 === 0 ? [180, 180, 180] : [90, 90, 90]
  );
  const sharpReport = assessCanvasImageQuality(sharpCtx, 320, 240);
  assert.equal(sharpReport.acceptable, true);
  assert.equal(sharpReport.warnings.length, 0);
});

test('scanComponentImage handles structured API responses, partial payloads, non-JSON 200s, and HTTP errors cleanly', async () => {
  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          imageQuality: { acceptable: true, lighting: 'good', sharpness: 'sharp', framing: 'clear', issues: [] },
          detectedComponents: [],
          overallSummary: 'Scanned cleanly',
          modelUsed: 'gemini-4-hydrogen',
          disclaimer: 'Test disclaimer',
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const ok = await scanComponentImage({
      imageBase64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5',
      mimeType: 'image/jpeg',
      language: 'en',
    });
    assert.equal(ok.modelUsed, 'gemini-4-hydrogen');
    assert.deepEqual(ok.detectedComponents, []);

    // Partial payload missing imageQuality, issues, pinFunctions, and safetyNotes must normalize safely
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          detectedComponents: [
            {
              componentName: 'Unknown Wire Module',
              confidence: 65,
            },
          ],
        }),
        { status: 200, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    const partialRes = await scanComponentImage({
      imageBase64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5',
      mimeType: 'image/jpeg',
      language: 'en',
    });
    assert.equal(partialRes.detectedComponents.length, 1);
    assert.deepEqual(partialRes.detectedComponents[0].pinFunctions, []);
    assert.deepEqual(partialRes.detectedComponents[0].pinNames, []);
    assert.deepEqual(partialRes.imageQuality.issues, []);

    // Non-JSON 200 HTML warmup/proxy page must throw MentorApiError MODEL_UNAVAILABLE (503)
    globalThis.fetch = (async () =>
      new Response('<!doctype html><html><body>Warming up</body></html>', {
        status: 200,
        headers: { 'Content-Type': 'text/html' },
      })) as typeof fetch;

    await assert.rejects(
      () =>
        scanComponentImage({
          imageBase64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5',
          mimeType: 'image/jpeg',
          language: 'en',
        }),
      (err: unknown) =>
        err instanceof MentorApiError && err.code === 'MODEL_UNAVAILABLE' && err.statusCode === 503
    );

    // Non-HTML invalid text payload on 200 must throw MentorApiError SERVER_ERROR (502)
    globalThis.fetch = (async () =>
      new Response('not-json-plain-text', {
        status: 200,
        headers: { 'Content-Type': 'text/plain' },
      })) as typeof fetch;

    await assert.rejects(
      () =>
        scanComponentImage({
          imageBase64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5',
          mimeType: 'image/jpeg',
          language: 'en',
        }),
      (err: unknown) =>
        err instanceof MentorApiError && err.code === 'SERVER_ERROR' && err.statusCode === 502
    );

    // HTTP 500 transport wrapper carrying logical statusCode: 503 must preserve 503
    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          errorCode: 'MODEL_UNAVAILABLE',
          statusCode: 503,
          error: 'Vision model temporarily unavailable.',
        }),
        { status: 500, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    await assert.rejects(
      () =>
        scanComponentImage({
          imageBase64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5',
          mimeType: 'image/jpeg',
          language: 'en',
        }),
      (err: unknown) =>
        err instanceof MentorApiError && err.code === 'MODEL_UNAVAILABLE' && err.statusCode === 503
    );

    globalThis.fetch = (async () =>
      new Response(
        JSON.stringify({
          errorCode: 'RATE_LIMIT',
          error: 'Too many scan requests right now.',
        }),
        { status: 429, headers: { 'Content-Type': 'application/json' } }
      )) as typeof fetch;

    await assert.rejects(
      () =>
        scanComponentImage({
          imageBase64: 'QUJDREVGR0hJSktMTU5PUFFSU1RVVldYWVowMTIzNDU2Nzg5',
          mimeType: 'image/jpeg',
          language: 'en',
        }),
      (err: unknown) =>
        err instanceof MentorApiError && err.code === 'RATE_LIMIT' && err.statusCode === 429
    );
  } finally {
    globalThis.fetch = originalFetch;
  }
});

test('normalizeVisionScanResponse, normalizeProjectGenerationResponse, and normalizeScannedCartList never yield undefined arrays', async () => {
  const emptyScan = normalizeVisionScanResponse({});
  assert.deepEqual(emptyScan.detectedComponents, []);
  assert.deepEqual(emptyScan.imageQuality.issues, []);

  const partialGen = normalizeProjectGenerationResponse({
    projects: [{ overview: { name: 'Blink Test' } }],
  });
  assert.equal(partialGen.projects.length, 1);
  assert.deepEqual(partialGen.projects[0].missingComponents, []);
  assert.deepEqual(partialGen.projects[0].bom, []);
  assert.deepEqual(partialGen.projects[0].wiringTable, []);
  assert.deepEqual(partialGen.projects[0].arduinoCode.librariesRequired, []);
  assert.deepEqual(partialGen.projects[0].ercIssues, []);

  const cleanedCart = normalizeScannedCartList([
    null,
    { catalogId: 'arduino-uno', name: 'Arduino UNO R3' },
    { name: 'Mystery Part' },
  ]);
  assert.equal(cleanedCart.length, 2);
  assert.ok(cleanedCart[0].pinFunctions.length > 0);
  assert.deepEqual(cleanedCart[1].pinFunctions, []);

  const assessment = assessCartInventory(cleanedCart);
  assert.equal(assessment.distinctItems, 2);

  const originalFetch = globalThis.fetch;
  try {
    globalThis.fetch = (async () =>
      new Response(JSON.stringify({ projects: [{}] }), {
        status: 200,
        headers: { 'Content-Type': 'application/json' },
      })) as typeof fetch;

    const genRes = await generateProjectsFromCart({
      cartItems: cleanedCart,
      language: 'en',
    });
    assert.equal(genRes.projects.length, 1);
    assert.deepEqual(genRes.projects[0].labState.components, []);
  } finally {
    globalThis.fetch = originalFetch;
  }
});

