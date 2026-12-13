import type { AnyCircuitElement } from 'circuit-json';

export interface TscircuitCompileResult {
  schematicSvg: string;
  pcbSvg: string;
  circuitJson: AnyCircuitElement[];
}

const compileCache = new Map<string, TscircuitCompileResult>();
let queueTail: Promise<void> = Promise.resolve();

function normalizeTscircuitSource(rawCode: string): string {
  const trimmed = rawCode.trim();
  if (/^\s*export\s+default\b/.test(trimmed)) {
    return trimmed;
  }
  if (/^\s*</.test(trimmed)) {
    return `export default () => (\n${trimmed}\n)`;
  }
  return trimmed;
}

async function runSingleCompile(rawCode: string): Promise<TscircuitCompileResult> {
  const normalized = normalizeTscircuitSource(rawCode);
  const [
    { createCircuitWebWorker },
    { default: blobUrl },
    { convertCircuitJsonToPcbSvg, convertCircuitJsonToSchematicSvg },
  ] = await Promise.all([
    import('@tscircuit/eval/worker'),
    import('@tscircuit/eval/blob-url'),
    import('circuit-to-svg'),
  ]);

  const worker = await createCircuitWebWorker({
    webWorkerBlobUrl: blobUrl,
    disableCdnLoading: true,
  });

  try {
    await worker.executeWithFsMap({
      fsMap: {
        'index.tsx': normalized,
      },
      mainComponentPath: 'index.tsx',
    });
    await worker.renderUntilSettled();
    const circuitJson = await worker.getCircuitJson();

    const runtimeErrors = circuitJson.filter(
      (el) =>
        el.type === 'source_runtime_error' ||
        ('error_type' in el && typeof (el as { message?: unknown }).message === 'string')
    );
    if (runtimeErrors.length > 0) {
      const firstErr = runtimeErrors[0] as { message?: string };
      throw new Error(firstErr.message || 'tscircuit runtime compilation error.');
    }

    const schematicSvg = convertCircuitJsonToSchematicSvg(circuitJson);
    const pcbSvg = convertCircuitJsonToPcbSvg(circuitJson);

    return { schematicSvg, pcbSvg, circuitJson };
  } finally {
    await worker.kill().catch(() => undefined);
  }
}

export function compileTscircuit(rawCode: string): Promise<TscircuitCompileResult> {
  const cached = compileCache.get(rawCode);
  if (cached) {
    return Promise.resolve(cached);
  }

  const job = queueTail.then(async () => {
    const doubleCheck = compileCache.get(rawCode);
    if (doubleCheck) {
      return doubleCheck;
    }
    const result = await runSingleCompile(rawCode);
    compileCache.set(rawCode, result);
    return result;
  });

  queueTail = job.then(
    () => undefined,
    () => undefined
  );

  return job;
}
