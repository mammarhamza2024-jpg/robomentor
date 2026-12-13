import { PinnedArtifact, ProjectContext } from '../types/workspace';
import { classifyClientMentorError, MentorApiError } from './aiMentorClient';
import {
  InventoryAllocation,
  InventoryBuildPackage,
  InventoryEventRecord,
  InventoryRecord,
  ProjectBomRecord,
  ProjectReadinessSummary,
} from './inventoryEngine';
import {
  InventoryIntelligenceSummary,
  InventoryProjectFeasibility,
} from './inventoryIntelligence';
import { VirtualLabWorkspaceState } from './virtualLabLibrary';
import { CustomComponentRecord } from './visionComponentDb';

export interface AiGeneratedBomResult {
  bomItems: ProjectBomRecord[];
  modelUsed: string;
  groundedCount: number;
  unverifiedCount: number;
}

export interface InventoryBuildPackageResult {
  buildPackage: InventoryBuildPackage;
  readiness: ProjectReadinessSummary;
  modelUsed: string;
}

export interface AiInventoryIntelligenceResult {
  summary: InventoryIntelligenceSummary;
  aiRecommendations: InventoryProjectFeasibility[];
  advisorSummary: string;
  modelUsed: string;
}

export async function requestAiGeneratedBom(params: {
  projectId: string;
  projectContext: ProjectContext;
  inventory: InventoryRecord[];
  customCatalog?: CustomComponentRecord[];
  pinnedArtifacts?: PinnedArtifact[];
  labState?: VirtualLabWorkspaceState;
  signal?: AbortSignal;
}): Promise<AiGeneratedBomResult> {
  try {
    const res = await fetch('/api/inventory-bom-generate', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: params.projectId,
        projectContext: params.projectContext,
        inventory: params.inventory,
        customCatalog: params.customCatalog || [],
        pinnedArtifacts: params.pinnedArtifacts || [],
        labState: params.labState,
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
          `AI BOM generation failed (HTTP ${effectiveStatus}).`,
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

    return payload as unknown as AiGeneratedBomResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  }
}

export async function requestInventoryBuildPackage(params: {
  projectId: string;
  projectContext: ProjectContext;
  bomItems: ProjectBomRecord[];
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  language?: 'en' | 'ur';
  signal?: AbortSignal;
}): Promise<InventoryBuildPackageResult> {
  try {
    const res = await fetch('/api/inventory-build-from-stock', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        projectId: params.projectId,
        projectContext: params.projectContext,
        bomItems: params.bomItems,
        inventory: params.inventory,
        allocations: params.allocations,
        language: params.language || 'en',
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
          `Project build generation failed (HTTP ${effectiveStatus}).`,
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

    return payload as unknown as InventoryBuildPackageResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  }
}

export async function requestAiInventoryIntelligence(params: {
  inventory: InventoryRecord[];
  allocations: InventoryAllocation[];
  inventoryEvents?: InventoryEventRecord[];
  customCatalog?: CustomComponentRecord[];
  focusGoal?: string;
  language?: 'en' | 'ur';
  signal?: AbortSignal;
}): Promise<AiInventoryIntelligenceResult> {
  try {
    const res = await fetch('/api/inventory-intelligence', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        inventory: params.inventory,
        allocations: params.allocations,
        inventoryEvents: params.inventoryEvents || [],
        customCatalog: params.customCatalog || [],
        focusGoal: params.focusGoal || '',
        language: params.language || 'en',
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
          `AI Inventory Intelligence failed (HTTP ${effectiveStatus}).`,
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

    return payload as unknown as AiInventoryIntelligenceResult;
  } catch (err) {
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  }
}
