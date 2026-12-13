import 'dotenv/config';
import express, { Request, Response } from 'express';
import fs from 'fs';
import http from 'http';
import path from 'path';
import { pipeline } from 'stream';
import { fileURLToPath } from 'url';
import zlib from 'zlib';
import { Content, FunctionCall, FunctionDeclaration, Part, Type } from '@google/genai';
import {
  AgentMemory,
  ChatAttachment,
  PinnedArtifact,
  ProjectContext,
  SectionId,
} from './src/types/workspace';
import { AgentToolContext, executeAgentTool } from './src/lib/agentTools';
import { buildTextAttachmentPrompt } from './src/lib/fileAttachments';
import { CatalogProject, parseProjectCatalogCsv } from './src/lib/projectCatalog';
import { CrossSectionFeedItem } from './src/lib/sharedContext';
import { VirtualLabWorkspaceState } from './src/lib/virtualLabLibrary';
import {
  classifyGeminiError,
  ClassifiedAiError,
  createGeminiClient,
  executeStreamingStepWithFallback,
  getFallbackConfig,
  isApiKeyConfigured,
  sanitizeConversationTurns,
  SUPPORTED_GEMINI_MODELS,
} from './server/geminiService';
import {
  analyzeVisionComponentWithFallback,
  lookupComponentSpecsWithFallback,
  validateVisionLookupPayload,
  validateVisionPayload,
} from './server/geminiVisionService';
import {
  generateProjectsFromCartWithFallback,
  validateProjectGenerationPayload,
} from './server/geminiVisionProjectService';
import {
  analyzeAndRepairCircuitWithFallback,
  explainCircuitErrorWithFallback,
  validateCircuitRepairPayload,
} from './server/geminiCircuitRepairService';
import {
  generateBomWithFallback,
  generateBuildFromInventoryWithFallback,
  sanitizeAllocationsArray,
  sanitizeCustomCatalog,
  sanitizeInventoryArray,
  sanitizeInventoryEventsArray,
  validateInventoryBomPayload,
  validateInventoryBuildPayload,
} from './server/geminiInventoryService';
import {
  generateAiInventoryIntelligenceWithFallback,
  validateInventoryIntelligencePayload,
} from './server/geminiInventoryIntelligenceService';
import {
  buildProjectToCircuitWithFallback,
  validateCircuitProjectBuildPayload,
} from './server/geminiCircuitBuilderService';
import {
  InventoryAllocation,
  InventoryEventRecord,
  InventoryRecord,
} from './src/lib/inventoryEngine';
import { CustomComponentRecord } from './src/lib/visionComponentDb';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

function resolveServerPort(): number {
  const portFlagIdx = process.argv.findIndex((a) => a === '--port' || a.startsWith('--port='));
  if (portFlagIdx !== -1) {
    const raw = process.argv[portFlagIdx].includes('=')
      ? process.argv[portFlagIdx].split('=')[1]
      : process.argv[portFlagIdx + 1];
    const parsed = Number(raw);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  const envPort = Number(process.env.PORT);
  const nginxPort = Number(process.env.NGINX_PORT);
  if (Number.isFinite(envPort) && envPort > 0 && envPort !== nginxPort) {
    return envPort;
  }
  return Number(process.env.DEFAULT_APP_PORT || 3000);
}

const PORT = resolveServerPort();
const isProduction = process.env.NODE_ENV === 'production';

let cachedCatalogProjects: CatalogProject[] | null = null;
function getCatalogProjects(): CatalogProject[] {
  if (cachedCatalogProjects) return cachedCatalogProjects;
  try {
    const csvPath = path.resolve(
      __dirname,
      'public/assets/aistudio/RoboMentor_AI_400_Projects_1287e044.csv'
    );
    if (fs.existsSync(csvPath)) {
      cachedCatalogProjects = parseProjectCatalogCsv(fs.readFileSync(csvPath, 'utf-8'));
      return cachedCatalogProjects;
    }
  } catch {
    // Catalog optional fallback
  }
  cachedCatalogProjects = [];
  return cachedCatalogProjects;
}

const AGENT_TOOL_DECLARATIONS: FunctionDeclaration[] = [
  {
    name: 'recall_engineering_memories',
    description:
      'Search persistent engineering memories (user preferences, prior hardware decisions, pinout conventions, constraints, and debugging lessons) for personalization across sections and projects.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Keywords to match in stored memories (e.g. MOSFET, ESP32-S3, MQTT, I2C).',
        },
        category: {
          type: Type.STRING,
          description:
            'Optional category filter: preference | hardware-decision | pinout | constraint | lesson-learned',
        },
        scope: {
          type: Type.STRING,
          description: 'Optional scope filter: all | project | global',
        },
      },
      required: ['query'],
    },
  },
  {
    name: 'save_engineering_memory',
    description:
      'Save a durable engineer preference, locked-in hardware decision, GPIO pinout rule, constraint, or debugging lesson learned so the agent remembers it in future sections and sessions.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        scope: {
          type: Type.STRING,
          description: 'Use "global" for cross-project engineer preferences/style, or "project" for project-specific facts.',
        },
        category: {
          type: Type.STRING,
          description: 'One of: preference, hardware-decision, pinout, constraint, lesson-learned',
        },
        title: {
          type: Type.STRING,
          description: 'Concise 3-10 word summary title (max 140 chars).',
        },
        content: {
          type: Type.STRING,
          description: 'Exact engineering detail, constraint, or preference to remember (max 2000 chars).',
        },
        confidence: {
          type: Type.STRING,
          description: 'explicit (user stated directly) or inferred (derived from technical discussion)',
        },
      },
      required: ['scope', 'category', 'title', 'content'],
    },
  },
  {
    name: 'get_project_pins_and_context',
    description:
      'Inspect the active project context form and pinned engineering artifacts (source of truth for pinouts, power tree, BOM, architecture).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        kind: {
          type: Type.STRING,
          description: 'Optional artifact kind filter: architecture | pin-map | power-budget | bom | circuit | firmware | notes',
        },
      },
    },
  },
  {
    name: 'calculate_hardware_params',
    description:
      'Run deterministic hardware engineering formulas (RC filter cutoff, voltage divider, LiPo battery runtime, I2C pull-up range, or IPC-2221 PCB trace width).',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'One of: rc_filter, voltage_divider, battery_runtime, i2c_pullup, pcb_trace_width',
        },
        r_ohms: { type: Type.NUMBER, description: 'Resistor R or top divider R1 in Ohms' },
        r2_ohms: { type: Type.NUMBER, description: 'Bottom divider resistor R2 in Ohms' },
        c_farads: { type: Type.NUMBER, description: 'Capacitance in Farads (e.g. 1e-7 for 100nF)' },
        vin_volts: { type: Type.NUMBER, description: 'Input voltage in Volts' },
        vbus_volts: { type: Type.NUMBER, description: 'I2C bus pull-up rail voltage (3.3 or 5.0)' },
        bus_capacitance_pf: { type: Type.NUMBER, description: 'Total I2C bus capacitance in pF' },
        rise_time_ns: { type: Type.NUMBER, description: 'Max I2C rise time in ns (1000 for 100kHz, 300 for 400kHz)' },
        battery_mah: { type: Type.NUMBER, description: 'Battery capacity in mAh' },
        avg_current_ma: { type: Type.NUMBER, description: 'Average system current draw in mA' },
        efficiency: { type: Type.NUMBER, description: 'Regulator efficiency 0.1..1.0 (default 0.85)' },
        current_amps: { type: Type.NUMBER, description: 'Trace current in Amps for IPC-2221' },
        temp_rise_c: { type: Type.NUMBER, description: 'Allowed trace temp rise in C (default 10)' },
        copper_oz: { type: Type.NUMBER, description: 'PCB copper weight in oz (default 1)' },
      },
      required: ['mode'],
    },
  },
  {
    name: 'check_mcu_pin_safety',
    description:
      'Validate proposed MCU GPIO pins against strapping/boot pins, ADC2 vs Wi-Fi conflicts, SPI flash pins, USB pins, or debug SWD pins.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        board_family: {
          type: Type.STRING,
          description: 'Target board or MCU family (e.g. ESP32-S3 DevKitC, ESP32, STM32F4, RP2040).',
        },
        proposed_pins: {
          type: Type.ARRAY,
          items: { type: Type.STRING },
          description: 'List of pin identifiers to check (e.g. ["GPIO0", "GPIO4", "GPIO8", "GPIO12"]).',
        },
      },
      required: ['board_family', 'proposed_pins'],
    },
  },
  {
    name: 'search_project_catalog',
    description:
      'Search the built-in 400-project robotics & embedded library (Arduino, ESP32, Raspberry Pi, ESP32-CAM) by keyword, board, category, or exact catalog_id (#1..#400). Returns matching projects with BOM, pin maps, and safety notes.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        query: {
          type: Type.STRING,
          description: 'Search keywords (e.g. obstacle, weather, smart home, mqtt, face detection).',
        },
        board: {
          type: Type.STRING,
          description: 'Optional board filter: Arduino | ESP32 | Raspberry Pi | ESP32-CAM',
        },
        category: {
          type: Type.STRING,
          description: 'Optional category substring filter.',
        },
        catalog_id: {
          type: Type.NUMBER,
          description: 'Exact catalog project ID (1..400) to inspect full hardware specs.',
        },
      },
    },
  },
  {
    name: 'analyze_inventory_projects',
    description:
      'Inspect the user’s real scanned and owned component inventory (including free unallocated stock across projects) and calculate exact counts for possible project ideas, build-ready projects, and projects needing additional components.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        filter_status: {
          type: Type.STRING,
          description: 'Optional status filter: all | build-ready | needs-parts',
        },
        board: {
          type: Type.STRING,
          description: 'Optional board filter: Arduino | ESP32 | Raspberry Pi | ESP32-CAM',
        },
        query: {
          type: Type.STRING,
          description: 'Optional keyword filter across project titles or component names.',
        },
        limit: {
          type: Type.NUMBER,
          description: 'Max projects per bucket to return (default 12, max 24).',
        },
      },
    },
  },
  {
    name: 'create_or_update_project',
    description:
      'Autonomously create a new RoboMentor.Ai hardware project (optionally seeded from catalog_project_id 1..400) or update the active project context fields live in the workspace.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        mode: {
          type: Type.STRING,
          description: 'create | update (defaults to create if no project is active, otherwise update).',
        },
        catalog_project_id: {
          type: Type.NUMBER,
          description: 'Optional 1..400 catalog project ID to prefill board, sensors, power rails, and toolchain.',
        },
        name: { type: Type.STRING, description: 'Project title' },
        goal: { type: Type.STRING, description: 'Engineering goal / problem statement' },
        targetBoards: { type: Type.STRING, description: 'Target MCU / SBC board(s)' },
        powerSourceAndRails: { type: Type.STRING, description: 'Power supply & voltage rails (e.g. 5V USB / 3.3V)' },
        sensorsAndActuators: { type: Type.STRING, description: 'Key sensors, displays, drivers, and actuators' },
        constraints: { type: Type.STRING, description: 'Latency, budget, safety, or physical constraints' },
        experienceLevel: { type: Type.STRING, description: 'Beginner | Intermediate | Advanced' },
        toolchain: { type: Type.STRING, description: 'IDE / SDK / framework (e.g. PlatformIO, Arduino IDE, ESP-IDF, Python)' },
      },
    },
  },
  {
    name: 'pin_project_artifact',
    description:
      'Pin a durable engineering artifact (pin-map, bom, power-budget, architecture, circuit, firmware, or notes) directly into the active project shared source of truth.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        title: { type: Type.STRING, description: 'Clear artifact title (e.g. "ESP32 GPIO Pin Map v1")' },
        kind: {
          type: Type.STRING,
          description: 'One of: architecture | pin-map | power-budget | bom | circuit | firmware | notes',
        },
        content: { type: Type.STRING, description: 'Complete Markdown, table, tscircuit, or code artifact content' },
        sourceSection: {
          type: Type.STRING,
          description: 'Optional section ID: project-brief | system-architecture | components-bom | circuit-design | firmware | robotics-control | debugging | test-bringup | pcb-manufacturing',
        },
      },
      required: ['title', 'kind', 'content'],
    },
  },
  {
    name: 'inspect_virtual_lab',
    description:
      'Inspect the current Virtual Lab circuit components, wire netlist, sensor slider values, firmware .ino sketch, and run deterministic Electrical Rules Checks (ERC).',
    parameters: {
      type: Type.OBJECT,
      properties: {},
    },
  },
  {
    name: 'configure_virtual_lab',
    description:
      'Autonomously configure the 3D Virtual Lab or navigate the workspace: either build ANY custom 3D circuit using structured components + pin-to-pin connections, load a built-in preset (obstacle-robot, esp32-env-monitor, traffic-light, fault-check-demo, blank-bench), update firmware_code, set a sensor slider, auto_fix_erc wiring faults, or switch views.',
    parameters: {
      type: Type.OBJECT,
      properties: {
        preset_id: {
          type: Type.STRING,
          description: 'Optional Virtual Lab preset ID: obstacle-robot | esp32-env-monitor | traffic-light | fault-check-demo | blank-bench',
        },
        circuit_title: {
          type: Type.STRING,
          description: 'Optional title when building a custom 3D circuit via components and connections.',
        },
        board: {
          type: Type.STRING,
          description: 'Controller board for custom circuit: Arduino UNO | Arduino Mega | Arduino Nano | Arduino Mini | ESP32 | ESP32-CAM | Raspberry Pi',
        },
        components: {
          type: Type.ARRAY,
          description: 'Custom 3D circuit components list. Include the controller, breadboard, sensors, resistors, LEDs, motors, displays, etc.',
          items: {
            type: Type.OBJECT,
            properties: {
              id: { type: Type.STRING, description: 'Unique short ID e.g. mcu-1, res-1, led-1' },
              type: { type: Type.STRING, description: 'Component type e.g. arduino-uno, esp32-devkit, breadboard, led, resistor-220, ultrasonic-hcsr04, servo-sg90, l298n-driver, dc-motor, lcd-16x2-i2c, oled-ssd1306, dht11, buzzer, pushbutton' },
              label: { type: Type.STRING, description: 'Display name on 3D PCB' },
              color: { type: Type.STRING, description: 'Optional LED hex color e.g. #ef4444' },
            },
            required: ['type'],
          },
        },
        connections: {
          type: Type.ARRAY,
          description: 'Exact pin-to-pin 3D wires matching the wiring table and firmware.',
          items: {
            type: Type.OBJECT,
            properties: {
              from: { type: Type.STRING, description: 'Source component id or label' },
              from_pin: { type: Type.STRING, description: 'Exact source pin (e.g. D13, 5V, GND1, A4, GPIO4)' },
              to: { type: Type.STRING, description: 'Destination component id or label' },
              to_pin: { type: Type.STRING, description: 'Exact destination pin (e.g. P1, A, K, VCC, GND, SDA, SCL)' },
              label: { type: Type.STRING, description: 'Signal name e.g. LED_SIG, TRIG, I2C_SDA' },
            },
            required: ['from', 'from_pin', 'to', 'to_pin'],
          },
        },
        firmware_code: {
          type: Type.STRING,
          description: 'Optional complete Arduino/ESP32 .ino sketch to load into the Virtual Lab code editor.',
        },
        sensor_key: {
          type: Type.STRING,
          description: 'Optional sensor slider key (e.g. ultrasonic_cm, temperature_c, moisture_pct, light_pct).',
        },
        sensor_value: {
          type: Type.NUMBER,
          description: 'Numeric value for sensor_key.',
        },
        auto_fix_erc: {
          type: Type.BOOLEAN,
          description: 'Set true to automatically repair fixable ERC faults (missing LED series resistors, missing GND connections).',
        },
        navigate_to: {
          type: Type.STRING,
          description: 'Optional workspace mode to open: chat | virtual-lab | vision-scanner | projects-catalog',
        },
        section_id: {
          type: Type.STRING,
          description: 'Optional specialist section ID when navigating to chat (e.g. firmware, circuit-design).',
        },
        catalog_project_id: {
          type: Type.NUMBER,
          description: 'Optional catalog project ID (1..400) to open when navigating to projects-catalog.',
        },
      },
    },
  },
];

interface ChatTurn {
  role: 'user' | 'model';
  content: string;
  attachments?: ChatAttachment[];
}

interface ChatRequestBody {
  systemPrompt: string;
  messages: ChatTurn[];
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
}

function safeApiErrorHttpStatus(statusCode: number | undefined): number {
  const code = Number(statusCode) || 500;
  // Nginx proxy_intercept_errors replaces 403, 502, 503, and 504 with HTML pages at HTTP 200.
  if (code === 502 || code === 503 || code === 504) return 500;
  if (code === 403) return 401;
  return code;
}

async function startServer() {
  const app = express();
  app.use(express.json({ limit: '20mb' }));

  app.get('/api/health', (_req: Request, res: Response) => {
    const cfg = getFallbackConfig();
    res.json({
      ok: true,
      hasApiKey: isApiKeyConfigured(),
      primaryModel: cfg.primaryModel,
      fallbackModels: cfg.fallbackModels.filter((m) => Boolean(SUPPORTED_GEMINI_MODELS[m])),
    });
  });

  app.post('/api/vision-scan', async (req: Request, res: Response) => {
    const validated = validateVisionPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      const result = await analyzeVisionComponentWithFallback({
        ai,
        imageBase64: validated.imageBase64,
        mimeType: validated.mimeType,
        language: validated.language,
        userHint: validated.userHint,
        customCatalog: validated.customCatalog,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Vision Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/vision-lookup', async (req: Request, res: Response) => {
    const validated = validateVisionLookupPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      const result = await lookupComponentSpecsWithFallback({
        ai,
        query: validated.query,
        visibleMarkings: validated.visibleMarkings,
        categoryHint: validated.categoryHint,
        language: validated.language,
        customCatalog: validated.customCatalog,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Vision Lookup Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/vision-project-generate', async (req: Request, res: Response) => {
    const validated = validateProjectGenerationPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      const result = await generateProjectsFromCartWithFallback({
        ai,
        cartItems: validated.cartItems,
        language: validated.language,
        preferredBoard: validated.preferredBoard,
        goalHint: validated.goalHint,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Vision Project Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/circuit-project-build', async (req: Request, res: Response) => {
    const validated = validateCircuitProjectBuildPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      const result = await buildProjectToCircuitWithFallback({
        ai,
        request: validated.data,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Circuit Builder Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/virtual-lab-repair', async (req: Request, res: Response) => {
    const validated = validateCircuitRepairPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      if (validated.mode === 'explain_error' && validated.issue) {
        const result = await explainCircuitErrorWithFallback({
          ai,
          labState: validated.labState,
          issue: validated.issue,
          projectContext: validated.projectContext,
          abortSignal: requestController.signal,
          isClientDisconnected: () => clientDisconnected,
        });
        if (!clientDisconnected && !res.writableEnded) {
          res.json(result);
        }
        return;
      }

      const result = await analyzeAndRepairCircuitWithFallback({
        ai,
        labState: validated.labState,
        projectContext: validated.projectContext,
        selectedRemovalIds: validated.selectedRemovalIds,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Circuit Repair Failure] mode=${validated.mode} code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/inventory-bom-generate', async (req: Request, res: Response) => {
    const validated = validateInventoryBomPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      const result = await generateBomWithFallback({
        ai,
        projectId: validated.projectId,
        projectContext: validated.projectContext,
        inventory: validated.inventory,
        customCatalog: validated.customCatalog,
        pinnedArtifacts: validated.pinnedArtifacts,
        labState: validated.labState,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Inventory BOM Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/inventory-build-from-stock', async (req: Request, res: Response) => {
    const validated = validateInventoryBuildPayload((req.body || {}) as Record<string, unknown>);
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = createGeminiClient();
      const result = await generateBuildFromInventoryWithFallback({
        ai,
        projectId: validated.projectId,
        projectContext: validated.projectContext,
        bomItems: validated.bomItems,
        inventory: validated.inventory,
        allocations: validated.allocations,
        language: validated.language,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Inventory Build Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/inventory-intelligence', async (req: Request, res: Response) => {
    const validated = validateInventoryIntelligencePayload(
      (req.body || {}) as Record<string, unknown>
    );
    if (!validated.ok) {
      res.status(validated.statusCode).json({
        error: validated.error,
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (validated.inventory.length > 0 && !isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    let clientDisconnected = false;
    const requestController = new AbortController();
    res.on('close', () => {
      if (!res.writableEnded && !res.writableFinished) {
        clientDisconnected = true;
        requestController.abort(new Error('Client disconnected'));
      }
    });

    try {
      const ai = isApiKeyConfigured() ? createGeminiClient() : (null as never);
      const result = await generateAiInventoryIntelligenceWithFallback({
        ai,
        inventory: validated.inventory,
        allocations: validated.allocations,
        inventoryEvents: validated.inventoryEvents,
        catalogProjects: getCatalogProjects(),
        customCatalog: validated.customCatalog,
        focusGoal: validated.focusGoal,
        language: validated.language,
        abortSignal: requestController.signal,
        isClientDisconnected: () => clientDisconnected,
      });
      if (!clientDisconnected && !res.writableEnded) {
        res.json(result);
      }
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.status(499).end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini Inventory Intelligence Failure] code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      res.status(safeApiErrorHttpStatus(classified.statusCode)).json({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
    }
  });

  app.post('/api/chat', async (req: Request, res: Response) => {
    const body = req.body as Partial<ChatRequestBody>;
    if (!body || !Array.isArray(body.messages) || body.messages.length === 0) {
      res.status(400).json({
        error: 'Request must include a non-empty messages array.',
        errorCode: 'BAD_REQUEST',
      });
      return;
    }

    if (!isApiKeyConfigured()) {
      res.status(401).json({
        error:
          'Invalid or missing Gemini API key. Configure GEMINI_API_KEY in Settings > Secrets.',
        errorCode: 'INVALID_API_KEY',
      });
      return;
    }

    const systemPrompt = typeof body.systemPrompt === 'string' ? body.systemPrompt : '';

    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('Connection', 'keep-alive');
    res.setHeader('X-Accel-Buffering', 'no');
    res.flushHeaders?.();

    let clientDisconnected = false;
    let activeAbortController: AbortController | null = null;
    const heartbeatTimer = setInterval(() => {
      if (!res.writableEnded && !clientDisconnected) {
        res.write(': keepalive\n\n');
      }
    }, 10_000);

    res.on('close', () => {
      clearInterval(heartbeatTimer);
      if (!res.writableEnded) {
        clientDisconnected = true;
        activeAbortController?.abort(new Error('Client disconnected'));
      }
    });

    const sendEvent = (payload: Record<string, unknown>) => {
      if (!res.writableEnded && !clientDisconnected) {
        res.write(`data: ${JSON.stringify(payload)}\n\n`);
      }
    };

    try {
      const ai = createGeminiClient();

      const toolContext: AgentToolContext = {
        projectId: typeof body.projectId === 'string' ? body.projectId : '',
        sectionId: body.sectionId || 'circuit-design',
        projectContext: body.projectContext || {
          name: 'Hardware Project',
          goal: '',
          targetBoards: '',
          powerSourceAndRails: '',
          sensorsAndActuators: '',
          constraints: '',
          experienceLevel: 'Intermediate',
          toolchain: '',
        },
        pinnedArtifacts: Array.isArray(body.pinnedArtifacts) ? body.pinnedArtifacts : [],
        memories: Array.isArray(body.memories) ? [...body.memories] : [],
        crossSectionNotes: Array.isArray(body.crossSectionNotes) ? body.crossSectionNotes : [],
        catalogProjects: getCatalogProjects(),
        virtualLabState: body.virtualLabState,
        inventory: sanitizeInventoryArray(body.inventory),
        allocations: sanitizeAllocationsArray(body.allocations),
        inventoryEvents: sanitizeInventoryEventsArray(body.inventoryEvents),
        customComponents: sanitizeCustomCatalog(body.customComponents),
      };

      const incomingMessages = body.messages;
      const latestTurnAttachments = Array.isArray(body.attachments) ? body.attachments.slice(0, 4) : [];
      const rawTurns: Array<{ role: 'user' | 'model'; parts: Part[] }> = incomingMessages.map((m, idx) => {
        const parts: Part[] = [];
        const textContent = String(m.content || '');
        if (textContent.trim()) {
          parts.push({ text: textContent });
        }
        const isLastUserTurn = idx === incomingMessages.length - 1 && m.role !== 'model';

        const mergedAttachments: ChatAttachment[] = [];
        const seenAttIds = new Set<string>();
        if (m.role !== 'model' && Array.isArray(m.attachments)) {
          for (const att of m.attachments) {
            if (att && att.id && !seenAttIds.has(att.id)) {
              seenAttIds.add(att.id);
              mergedAttachments.push(att);
            }
          }
        }
        if (isLastUserTurn) {
          for (const att of latestTurnAttachments) {
            if (att && att.id && !seenAttIds.has(att.id)) {
              seenAttIds.add(att.id);
              mergedAttachments.push(att);
            }
          }
        }

        for (const att of mergedAttachments.slice(0, 4)) {
          if (!att || typeof att.content !== 'string' || !att.content) continue;
          if (att.kind === 'text') {
            parts.push({ text: buildTextAttachmentPrompt(att) });
          } else if (att.kind === 'binary' && att.mimeType) {
            parts.push({ text: `Attached file for inspection: ${att.name} (${att.mimeType})` });
            parts.push({
              inlineData: {
                mimeType: att.mimeType,
                data: att.content,
              },
            });
          }
        }

        return {
          role: m.role === 'model' ? 'model' : 'user',
          parts,
        };
      });

      const contents: Content[] = sanitizeConversationTurns(rawTurns);
      if (contents.length === 0) {
        sendEvent({
          error: 'Message history contained no valid prompt content.',
          errorCode: 'BAD_REQUEST',
          statusCode: 400,
        });
        res.end();
        return;
      }

      const MAX_AGENT_STEPS = 7;
      let emittedAnyText = false;
      let needsSeparatorBeforeText = false;
      let lastModelUsed: string | undefined;

      const streamStepWithRetry = async (includeTools: boolean) => {
        const resStep = await executeStreamingStepWithFallback({
          ai,
          contents,
          systemInstruction: systemPrompt,
          includeTools,
          tools: AGENT_TOOL_DECLARATIONS,
          isClientDisconnected: () => clientDisconnected,
          onActiveControllerChange: (c) => {
            activeAbortController = c;
          },
          onTextChunk: (chunkText) => {
            if (needsSeparatorBeforeText) {
              sendEvent({ text: '\n\n' });
              needsSeparatorBeforeText = false;
            }
            sendEvent({ text: chunkText });
            emittedAnyText = true;
          },
        });
        lastModelUsed = resStep.modelUsed;
        return resStep;
      };

      const toolsEnabled = body.enableTools !== false;

      for (let step = 0; step < (toolsEnabled ? MAX_AGENT_STEPS : 1); step++) {
        const { modelParts, stepFunctionCalls, emittedTextInStep } =
          await streamStepWithRetry(toolsEnabled);

        if (!toolsEnabled || stepFunctionCalls.length === 0) {
          break;
        }

        if (emittedTextInStep) {
          needsSeparatorBeforeText = true;
        }

        if (modelParts.length > 0) {
          contents.push({
            role: 'model',
            parts: modelParts,
          });
        }

        const functionResponseParts: Part[] = [];

        for (let i = 0; i < stepFunctionCalls.length; i++) {
          const call = stepFunctionCalls[i];
          const toolName = call.name || 'unknown_tool';
          const stepId = `step-${Date.now()}-${step}-${i}`;

          sendEvent({
            agentStep: {
              id: stepId,
              toolName,
              status: 'running',
              summary: `Running ${toolName.replace(/_/g, ' ')}...`,
            },
          });

          const outcome = executeAgentTool(
            toolName,
            (call.args || {}) as Record<string, unknown>,
            toolContext
          );

          if (outcome.savedMemory) {
            toolContext.memories = [outcome.savedMemory, ...toolContext.memories];
            sendEvent({ savedMemory: outcome.savedMemory });
          }

          if (outcome.recalledMemoryIds && outcome.recalledMemoryIds.length > 0) {
            sendEvent({ recalledMemoryIds: outcome.recalledMemoryIds });
          }

          if (outcome.agentActions && outcome.agentActions.length > 0) {
            for (const action of outcome.agentActions) {
              sendEvent({ agentAction: action });
            }
          }

          sendEvent({
            agentStep: {
              id: stepId,
              toolName,
              status: 'completed',
              summary: outcome.stepSummary,
              detail: outcome.stepDetail,
            },
          });

          functionResponseParts.push({
            functionResponse: {
              id: call.id,
              name: toolName,
              response: outcome.response,
            },
          });
        }

        contents.push({
          role: 'user',
          parts: functionResponseParts,
        });
      }

      if (!emittedAnyText) {
        // Final text-only streaming pass if all MAX_AGENT_STEPS executed tool calls
        await streamStepWithRetry(false);
      }

      sendEvent({ done: true, modelUsed: lastModelUsed });
      res.end();
    } catch (err) {
      if (clientDisconnected || res.writableEnded) {
        if (!res.writableEnded) res.end();
        return;
      }
      const errMeta = err as {
        classified?: ClassifiedAiError;
        attemptTrace?: unknown[];
      } | null;
      const classified = errMeta?.classified || classifyGeminiError(err);
      console.error(
        `[Gemini API Failure] section=${String(body.sectionId || 'unknown')} code=${classified.code} status=${classified.statusCode} model=${classified.modelName || 'unknown'} detail=${classified.rawMessage}`
      );
      sendEvent({
        error: classified.userMessage,
        errorCode: classified.code,
        statusCode: classified.statusCode,
        attempts: errMeta?.attemptTrace,
      });
      res.end();
    } finally {
      clearInterval(heartbeatTimer);
    }
  });

  const httpServer = http.createServer(app);

  if (!isProduction) {
    const disableHmr = process.env.DISABLE_HMR === 'true';
    const vitePromise = import('vite').then(({ createServer: createViteServer }) =>
      createViteServer({
        server: {
          middlewareMode: true,
          ws: disableHmr ? false : undefined,
          hmr: disableHmr ? false : { server: httpServer },
        },
        appType: 'spa',
      })
    );
    vitePromise.catch((err) => {
      console.error('Failed to initialize Vite dev middleware:', err);
    });
    app.use(async (req, res, next) => {
      try {
        const vite = await vitePromise;
        vite.middlewares(req, res, next);
      } catch (err) {
        next(err);
      }
    });
  } else {
    const distPath = path.resolve(__dirname, 'dist');
    const MIME_TYPES: Record<string, string> = {
      '.js': 'application/javascript; charset=utf-8',
      '.mjs': 'application/javascript; charset=utf-8',
      '.css': 'text/css; charset=utf-8',
      '.html': 'text/html; charset=utf-8',
      '.svg': 'image/svg+xml; charset=utf-8',
      '.json': 'application/json; charset=utf-8',
      '.txt': 'text/plain; charset=utf-8',
    };

    app.use((req: Request, res: Response, next) => {
      if (req.method !== 'GET' || req.headers.range) {
        next();
        return;
      }
      const acceptEncoding = String(req.headers['accept-encoding'] || '');
      if (!/\bgzip\b/i.test(acceptEncoding)) {
        next();
        return;
      }

      const cleanPath = req.path === '/' ? '/index.html' : req.path;
      const ext = path.extname(cleanPath).toLowerCase();
      const contentType = MIME_TYPES[ext];
      if (!contentType) {
        next();
        return;
      }

      const resolved = path.resolve(distPath, `.${cleanPath}`);
      if (!resolved.startsWith(distPath + path.sep)) {
        next();
        return;
      }

      fs.stat(resolved, (err, stat) => {
        if (err || !stat.isFile() || stat.size < 1024) {
          next();
          return;
        }
        res.setHeader('Content-Type', contentType);
        res.setHeader('Content-Encoding', 'gzip');
        res.setHeader('Vary', 'Accept-Encoding');
        res.setHeader(
          'Cache-Control',
          cleanPath.startsWith('/assets/')
            ? 'public, max-age=31536000, immutable'
            : 'no-cache'
        );
        pipeline(fs.createReadStream(resolved), zlib.createGzip({ level: 6 }), res, (pipeErr) => {
          if (pipeErr && !res.headersSent) {
            res.status(500).end();
          }
        });
      });
    });

    app.use(
      express.static(distPath, {
        setHeaders(res, filePath) {
          if (filePath.includes(`${path.sep}assets${path.sep}`)) {
            res.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
          } else if (filePath.endsWith(`${path.sep}index.html`)) {
            res.setHeader('Cache-Control', 'no-cache');
          }
        },
      })
    );

    app.get('*', (req: Request, res: Response) => {
      if (
        req.path.startsWith('/assets/') ||
        req.path.startsWith('/src/assets/') ||
        req.path.startsWith('/api/')
      ) {
        res.status(404).end();
        return;
      }
      res.setHeader('Cache-Control', 'no-cache');
      res.sendFile(path.join(distPath, 'index.html'));
    });
  }

  httpServer.listen(PORT, '0.0.0.0', () => {
    console.log(`RoboMentor.Ai workspace server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer().catch((err) => {
  console.error('Failed to start server:', err);
  process.exit(1);
});
