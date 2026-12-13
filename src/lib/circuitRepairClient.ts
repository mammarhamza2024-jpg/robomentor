import { ProjectContext } from '../types/workspace';
import {
  PreferredBoardChoice,
  ProjectDifficulty,
  StudioProjectBuildResult,
} from './circuitProjectStudio';
import { AiRepairOverlay, CircuitRepairPlan } from './circuitRepairEngine';
import { classifyClientMentorError, MentorApiError } from './aiMentorClient';
import { InventoryRecord } from './inventoryEngine';
import { CircuitIssue } from './virtualLabEngine';
import { VirtualLabWorkspaceState } from './virtualLabLibrary';

export interface CircuitErrorExplanationResult {
  mode: 'explain_error';
  issueId: string;
  explanation: {
    whatIsWrong: string;
    electricalRisk: string;
    whyItMatters: string;
    howToFix: string;
  };
  modelUsed: string;
}

export interface AutoFixCircuitResult {
  mode: 'auto_fix';
  plan: CircuitRepairPlan;
  aiOverlay: AiRepairOverlay;
  modelUsed: string;
}

export async function requestCircuitProjectBuild(params: {
  prompt: string;
  preferredBoard: PreferredBoardChoice;
  difficulty: ProjectDifficulty;
  availableComponents: string[];
  includeRomanUrdu: boolean;
  inventory?: InventoryRecord[];
  referenceImage?: { mimeType: 'image/png' | 'image/jpeg' | 'image/webp'; data: string };
  signal?: AbortSignal;
}): Promise<StudioProjectBuildResult> {
  try {
    const res = await fetch('/api/circuit-project-build', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        prompt: params.prompt,
        preferredBoard: params.preferredBoard,
        difficulty: params.difficulty,
        availableComponents: params.availableComponents,
        includeRomanUrdu: params.includeRomanUrdu,
        inventory: params.inventory || [],
        referenceImage: params.referenceImage,
      }),
      signal: params.signal,
    });

    const rawText = await res.text().catch(() => '');
    let payload: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        payload = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        payload = null;
      }
    }

    if (!res.ok) {
      const effectiveStatus = typeof payload?.statusCode === 'number' ? payload.statusCode : res.status;
      throw new MentorApiError(
        (typeof payload?.error === 'string' && payload.error) ||
          `AI project-to-circuit build failed (HTTP ${effectiveStatus}).`,
        (payload?.errorCode as MentorApiError['code']) ||
          (effectiveStatus >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST'),
        effectiveStatus
      );
    }

    if (!payload) {
      throw new MentorApiError(
        'The AI backend is warming up or temporarily unreachable. Please retry.',
        'MODEL_UNAVAILABLE',
        503
      );
    }

    return payload as unknown as StudioProjectBuildResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  }
}

export async function requestAiCircuitRepair(params: {
  labState: VirtualLabWorkspaceState;
  projectContext?: Partial<ProjectContext>;
  selectedRemovalIds?: string[];
  signal?: AbortSignal;
}): Promise<AutoFixCircuitResult> {
  try {
    const res = await fetch('/api/virtual-lab-repair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'auto_fix',
        labState: params.labState,
        projectContext: params.projectContext,
        selectedRemovalIds: params.selectedRemovalIds,
      }),
      signal: params.signal,
    });

    const rawText = await res.text().catch(() => '');
    let payload: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        payload = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        payload = null;
      }
    }

    if (!res.ok) {
      const effectiveStatus = typeof payload?.statusCode === 'number' ? payload.statusCode : res.status;
      throw new MentorApiError(
        (typeof payload?.error === 'string' && payload.error) ||
          `Circuit auto-repair request failed (HTTP ${effectiveStatus}).`,
        (payload?.errorCode as MentorApiError['code']) ||
          (effectiveStatus >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST'),
        effectiveStatus
      );
    }

    if (!payload) {
      throw new MentorApiError(
        'The AI backend is warming up or temporarily unreachable. Please retry.',
        'MODEL_UNAVAILABLE',
        503
      );
    }

    return payload as unknown as AutoFixCircuitResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  }
}

export async function requestExplainCircuitError(params: {
  labState: VirtualLabWorkspaceState;
  issue: CircuitIssue;
  projectContext?: Partial<ProjectContext>;
  signal?: AbortSignal;
}): Promise<CircuitErrorExplanationResult> {
  try {
    const res = await fetch('/api/virtual-lab-repair', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        mode: 'explain_error',
        labState: params.labState,
        issue: params.issue,
        projectContext: params.projectContext,
      }),
      signal: params.signal,
    });

    const rawText = await res.text().catch(() => '');
    let payload: Record<string, unknown> | null = null;
    if (rawText) {
      try {
        payload = JSON.parse(rawText) as Record<string, unknown>;
      } catch {
        payload = null;
      }
    }

    if (!res.ok) {
      const effectiveStatus = typeof payload?.statusCode === 'number' ? payload.statusCode : res.status;
      throw new MentorApiError(
        (typeof payload?.error === 'string' && payload.error) ||
          `Explain Error request failed (HTTP ${effectiveStatus}).`,
        (payload?.errorCode as MentorApiError['code']) ||
          (effectiveStatus >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST'),
        effectiveStatus
      );
    }

    if (!payload) {
      throw new MentorApiError(
        'The AI backend is warming up or temporarily unreachable. Please retry.',
        'MODEL_UNAVAILABLE',
        503
      );
    }

    return payload as unknown as CircuitErrorExplanationResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  }
}
