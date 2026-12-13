import {
  AgentMemory,
  AgentStepTrace,
  AgentWorkspaceAction,
  ChatAttachment,
  PinnedArtifact,
  ProjectContext,
  SectionId,
} from '../types/workspace';
import { CrossSectionFeedItem } from './sharedContext';
import { VirtualLabWorkspaceState } from './virtualLabLibrary';
import {
  InventoryAllocation,
  InventoryEventRecord,
  InventoryRecord,
} from './inventoryEngine';
import { CustomComponentRecord } from './visionComponentDb';

export type MentorErrorCode =
  | 'INVALID_API_KEY'
  | 'QUOTA_EXCEEDED'
  | 'RATE_LIMIT'
  | 'MODEL_UNAVAILABLE'
  | 'NETWORK_ERROR'
  | 'REQUEST_TIMEOUT'
  | 'BAD_REQUEST'
  | 'SERVER_ERROR'
  | 'CANCELLED';

export interface MentorChatTurn {
  role: 'user' | 'model';
  content: string;
  attachments?: ChatAttachment[];
}

export interface MentorStreamRequest {
  systemPrompt: string;
  messages: MentorChatTurn[];
  attachments?: ChatAttachment[];
  crossSectionNotes?: CrossSectionFeedItem[];
  projectId?: string;
  sectionId?: SectionId;
  projectContext?: ProjectContext;
  pinnedArtifacts?: PinnedArtifact[];
  memories?: AgentMemory[];
  virtualLabState?: VirtualLabWorkspaceState;
  inventory?: InventoryRecord[];
  allocations?: InventoryAllocation[];
  inventoryEvents?: InventoryEventRecord[];
  customComponents?: CustomComponentRecord[];
  enableTools?: boolean;
  signal?: AbortSignal;
  timeoutMs?: number;
  onText?: (chunk: string, accumulated: string) => void;
  onAgentStep?: (step: AgentStepTrace) => void;
  onSavedMemory?: (memory: AgentMemory) => void;
  onRecalledMemoryIds?: (ids: string[]) => void;
  onAgentAction?: (action: AgentWorkspaceAction) => void;
}

export interface MentorStreamResult {
  text: string;
  modelUsed?: string;
}

export class MentorApiError extends Error {
  code: MentorErrorCode;
  statusCode?: number;

  constructor(message: string, code: MentorErrorCode, statusCode?: number) {
    super(message);
    this.name = 'MentorApiError';
    this.code = code;
    this.statusCode = statusCode;
  }
}

export function classifyClientMentorError(err: unknown): MentorApiError {
  if (err instanceof MentorApiError) return err;
  if (err instanceof DOMException && err.name === 'AbortError') {
    return new MentorApiError('Generation cancelled.', 'CANCELLED', 499);
  }
  const msg = err instanceof Error ? err.message : String(err);
  const lower = msg.toLowerCase();

  if (lower.includes('timed out') || lower.includes('timeout')) {
    return new MentorApiError(
      'Request timed out waiting for the AI mentor backend. Please retry.',
      'REQUEST_TIMEOUT',
      504
    );
  }
  if (
    lower.includes('failed to fetch') ||
    lower.includes('networkerror') ||
    lower.includes('network error') ||
    lower.includes('load failed') ||
    lower.includes('err_network')
  ) {
    return new MentorApiError(
      'Network connection failed while reaching the RoboMentor AI backend. Check your connection and retry.',
      'NETWORK_ERROR',
      502
    );
  }
  if (lower.includes('api key') || lower.includes('unauthorized') || lower.includes('403')) {
    return new MentorApiError(msg, 'INVALID_API_KEY', 401);
  }
  if (lower.includes('quota')) {
    return new MentorApiError(msg, 'QUOTA_EXCEEDED', 429);
  }
  if (lower.includes('rate limit') || lower.includes('429')) {
    return new MentorApiError(msg, 'RATE_LIMIT', 429);
  }
  if (lower.includes('unavailable') || lower.includes('503') || lower.includes('404')) {
    return new MentorApiError(msg, 'MODEL_UNAVAILABLE', 503);
  }
  return new MentorApiError(msg || 'Unexpected AI mentor error.', 'SERVER_ERROR', 500);
}

/**
 * Reliable SSE streaming client used by all RoboMentor.Ai mentor sections,
 * Ask RoboMentor copilot, Catalog guide generator, and Virtual Lab AI ERC assistant.
 */
export async function streamMentorChat(
  req: MentorStreamRequest
): Promise<MentorStreamResult> {
  const timeoutMs = req.timeoutMs ?? 120_000;
  const internalController = new AbortController();
  let timedOut = false;

  const onExternalAbort = () => {
    internalController.abort(req.signal?.reason);
  };
  if (req.signal) {
    if (req.signal.aborted) {
      throw new DOMException('Aborted', 'AbortError');
    }
    req.signal.addEventListener('abort', onExternalAbort, { once: true });
  }

  const timeoutTimer = setTimeout(() => {
    timedOut = true;
    internalController.abort(new Error(`AI mentor request timed out after ${Math.round(timeoutMs / 1000)}s.`));
  }, timeoutMs);

  let accumulated = '';
  let modelUsed: string | undefined;
  let receivedDone = false;

  try {
    const response = await fetch('/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemPrompt: req.systemPrompt,
        messages: req.messages,
        attachments: req.attachments,
        crossSectionNotes: req.crossSectionNotes,
        projectId: req.projectId,
        sectionId: req.sectionId,
        projectContext: req.projectContext,
        pinnedArtifacts: req.pinnedArtifacts,
        memories: req.memories,
        virtualLabState: req.virtualLabState,
        inventory: req.inventory,
        allocations: req.allocations,
        inventoryEvents: req.inventoryEvents,
        customComponents: req.customComponents,
        enableTools: req.enableTools,
      }),
      signal: internalController.signal,
    });

    if (!response.ok || !response.body) {
      const rawText = await response.text().catch(() => '');
      let parsedMsg = rawText;
      let parsedCode: MentorErrorCode =
        response.status >= 500 ? 'SERVER_ERROR' : 'BAD_REQUEST';
      if (rawText) {
        try {
          const json = JSON.parse(rawText) as { error?: string; errorCode?: MentorErrorCode };
          if (json.error) parsedMsg = json.error;
          if (json.errorCode) parsedCode = json.errorCode;
        } catch {
          // Use raw text fallback
        }
      }
      throw new MentorApiError(
        parsedMsg || `AI backend returned HTTP ${response.status}`,
        parsedCode,
        response.status
      );
    }

    const reader = response.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';

    const processSseFrame = (frame: string) => {
      for (const rawLine of frame.split('\n')) {
        const line = rawLine.trim();
        if (!line.startsWith('data:')) continue;
        const jsonStr = line.slice(5).trim();
        if (!jsonStr) continue;

        let evt: {
          text?: string;
          done?: boolean;
          modelUsed?: string;
          error?: string;
          errorCode?: MentorErrorCode;
          statusCode?: number;
          agentStep?: AgentStepTrace;
          savedMemory?: AgentMemory;
          recalledMemoryIds?: string[];
          agentAction?: AgentWorkspaceAction;
        };
        try {
          evt = JSON.parse(jsonStr);
        } catch {
          continue;
        }

        if (evt.modelUsed) {
          modelUsed = evt.modelUsed;
        }
        if (evt.error) {
          throw new MentorApiError(
            evt.error,
            evt.errorCode || 'SERVER_ERROR',
            evt.statusCode
          );
        }
        if (evt.agentStep) {
          req.onAgentStep?.(evt.agentStep);
        }
        if (evt.agentAction) {
          req.onAgentAction?.(evt.agentAction);
        }
        if (evt.savedMemory) {
          req.onSavedMemory?.(evt.savedMemory);
        }
        if (Array.isArray(evt.recalledMemoryIds)) {
          req.onRecalledMemoryIds?.(evt.recalledMemoryIds);
        }
        if (evt.text) {
          accumulated += evt.text;
          req.onText?.(evt.text, accumulated);
        }
        if (evt.done) {
          receivedDone = true;
        }
      }
    };

    while (true) {
      const { done, value } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const frames = buffer.split('\n\n');
      buffer = frames.pop() || '';
      for (const frame of frames) {
        processSseFrame(frame);
      }
    }

    if (buffer.trim()) {
      processSseFrame(buffer);
    }

    if (!receivedDone && !accumulated.trim()) {
      throw new MentorApiError(
        'The AI stream closed unexpectedly before any response was received. Please retry.',
        'NETWORK_ERROR',
        502
      );
    }

    return { text: accumulated, modelUsed };
  } catch (err) {
    if (timedOut) {
      throw new MentorApiError(
        `AI mentor request timed out after ${Math.round(timeoutMs / 1000)} seconds. Please retry.`,
        'REQUEST_TIMEOUT',
        504
      );
    }
    if (err instanceof DOMException && err.name === 'AbortError') {
      throw err;
    }
    throw classifyClientMentorError(err);
  } finally {
    clearTimeout(timeoutTimer);
    if (req.signal) {
      req.signal.removeEventListener('abort', onExternalAbort);
    }
  }
}
