import { PinnedArtifact } from '../types/workspace';

export type KicadArtifactFormat = 'kicad_pcb' | 'kicad_sch';

export type SExprNode = string | SExprNode[];

export interface KicadParsedComponent {
  ref: string;
  value: string;
  footprintOrLib: string;
  x: number;
  y: number;
  rotation: number;
  nets: Array<{ padNumber: string; netName: string }>;
}

export interface KicadConversionResult {
  format: KicadArtifactFormat;
  tscircuitCode: string;
  boardWidthMm: number;
  boardHeightMm: number;
  componentCount: number;
  netCount: number;
  components: KicadParsedComponent[];
}

/**
 * Lightweight deterministic S-expression parser for KiCad `.kicad_pcb` and `.kicad_sch` files.
 */
export function parseSExpr(input: string): SExprNode[] {
  const roots: SExprNode[] = [];
  const stack: SExprNode[][] = [roots];
  let i = 0;
  const n = input.length;

  while (i < n) {
    const ch = input[i];
    if (ch === ' ' || ch === '\t' || ch === '\n' || ch === '\r') {
      i++;
      continue;
    }
    if (ch === '(') {
      const list: SExprNode[] = [];
      stack[stack.length - 1].push(list);
      stack.push(list);
      i++;
      continue;
    }
    if (ch === ')') {
      if (stack.length > 1) {
        stack.pop();
      }
      i++;
      continue;
    }
    if (ch === '"') {
      i++;
      let str = '';
      while (i < n) {
        if (input[i] === '\\' && i + 1 < n) {
          str += input[i + 1];
          i += 2;
        } else if (input[i] === '"') {
          i++;
          break;
        } else {
          str += input[i];
          i++;
        }
      }
      stack[stack.length - 1].push(str);
      continue;
    }
    let atom = '';
    while (i < n) {
      const c = input[i];
      if (c === ' ' || c === '\t' || c === '\n' || c === '\r' || c === '(' || c === ')') {
        break;
      }
      atom += c;
      i++;
    }
    if (atom.length > 0) {
      stack[stack.length - 1].push(atom);
    }
  }

  return roots;
}

function isList(node: SExprNode | undefined): node is SExprNode[] {
  return Array.isArray(node);
}

function headTag(node: SExprNode | undefined): string {
  return isList(node) && typeof node[0] === 'string' ? node[0] : '';
}

function findChild(list: SExprNode[], tag: string): SExprNode[] | undefined {
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    if (isList(item) && headTag(item) === tag) {
      return item;
    }
  }
  return undefined;
}

function findChildren(list: SExprNode[], tag: string): SExprNode[][] {
  const out: SExprNode[][] = [];
  for (let i = 1; i < list.length; i++) {
    const item = list[i];
    if (isList(item) && headTag(item) === tag) {
      out.push(item);
    }
  }
  return out;
}

function toNum(val: SExprNode | undefined, fallback = 0): number {
  if (typeof val !== 'string') return fallback;
  const parsed = Number(val);
  return Number.isFinite(parsed) ? parsed : fallback;
}

export function detectKicadArtifact(params: {
  kind?: PinnedArtifact['kind'] | string;
  title?: string;
  content?: string;
}): KicadArtifactFormat | null {
  const kind = (params.kind || '').toLowerCase();
  const title = (params.title || '').toLowerCase();
  const content = (params.content || '').trim();

  if (kind === 'kicad_pcb' || title.endsWith('.kicad_pcb') || title.includes('.kicad_pcb')) {
    return 'kicad_pcb';
  }
  if (kind === 'kicad_sch' || title.endsWith('.kicad_sch') || title.includes('.kicad_sch')) {
    return 'kicad_sch';
  }
  if (/^\(\s*kicad_pcb\b/i.test(content) || /\(\s*kicad_pcb\b/i.test(content.slice(0, 600))) {
    return 'kicad_pcb';
  }
  if (/^\(\s*kicad_sch\b/i.test(content) || /\(\s*kicad_sch\b/i.test(content.slice(0, 600))) {
    return 'kicad_sch';
  }
  return null;
}

function sanitizeComponentName(raw: string, index: number): string {
  const cleaned = raw.replace(/[^a-zA-Z0-9_]/g, '_').replace(/^_+/, '');
  if (!cleaned || /^[0-9]/.test(cleaned)) {
    return `U_${cleaned || index + 1}`;
  }
  return cleaned;
}

function escapeAttr(raw: string): string {
  return raw.replace(/\\/g, '').replace(/"/g, "'").replace(/\s+/g, ' ').trim();
}

function parseKicadPcbComponents(root: SExprNode[]): {
  components: KicadParsedComponent[];
  boardWidthMm: number;
  boardHeightMm: number;
  nets: Set<string>;
} {
  const footprints = [
    ...findChildren(root, 'footprint'),
    ...findChildren(root, 'module'),
  ];
  const nets = new Set<string>();
  const components: KicadParsedComponent[] = [];

  for (let idx = 0; idx < footprints.length; idx++) {
    const fp = footprints[idx];
    const libName = typeof fp[1] === 'string' ? fp[1] : 'Generic';
    const atNode = findChild(fp, 'at');
    const x = atNode ? toNum(atNode[1], 0) : (idx % 4) * 10 - 15;
    const y = atNode ? toNum(atNode[2], 0) : Math.floor(idx / 4) * 8 - 8;
    const rotation = atNode ? toNum(atNode[3], 0) : 0;

    let ref = '';
    let value = '';

    for (const prop of findChildren(fp, 'property')) {
      const key = typeof prop[1] === 'string' ? prop[1].toLowerCase() : '';
      const val = typeof prop[2] === 'string' ? prop[2] : '';
      if (key === 'reference') ref = val;
      if (key === 'value') value = val;
    }

    for (const fpText of findChildren(fp, 'fp_text')) {
      const kind = typeof fpText[1] === 'string' ? fpText[1].toLowerCase() : '';
      const val = typeof fpText[2] === 'string' ? fpText[2] : '';
      if (kind === 'reference' && !ref) ref = val;
      if (kind === 'value' && !value) value = val;
    }

    const padNets: Array<{ padNumber: string; netName: string }> = [];
    for (const pad of findChildren(fp, 'pad')) {
      const padNumber = typeof pad[1] === 'string' ? pad[1] : '1';
      const netNode = findChild(pad, 'net');
      const netName =
        netNode && typeof netNode[2] === 'string'
          ? netNode[2]
          : netNode && typeof netNode[1] === 'string' && netNode[1] !== '0'
            ? `NET_${netNode[1]}`
            : '';
      if (netName && netName !== '""') {
        nets.add(netName);
        padNets.push({ padNumber, netName });
      }
    }

    components.push({
      ref: ref || `U${idx + 1}`,
      value: value || '10k',
      footprintOrLib: libName,
      x,
      y,
      rotation,
      nets: padNets,
    });
  }

  // Board outline from Edge.Cuts gr_rect / gr_line
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;

  const inspectEdgeNode = (node: SExprNode[]) => {
    const layerNode = findChild(node, 'layer');
    const layerName = layerNode && typeof layerNode[1] === 'string' ? layerNode[1] : '';
    if (!layerName.includes('Edge.Cuts')) return;
    for (const tag of ['start', 'end', 'xy']) {
      const pt = findChild(node, tag);
      if (pt) {
        const px = toNum(pt[1], NaN);
        const py = toNum(pt[2], NaN);
        if (Number.isFinite(px) && Number.isFinite(py)) {
          minX = Math.min(minX, px);
          maxX = Math.max(maxX, px);
          minY = Math.min(minY, py);
          maxY = Math.max(maxY, py);
        }
      }
    }
  };

  for (const rect of findChildren(root, 'gr_rect')) inspectEdgeNode(rect);
  for (const line of findChildren(root, 'gr_line')) inspectEdgeNode(line);

  let centerX = 0;
  let centerY = 0;
  let boardWidthMm = 54;
  let boardHeightMm = 38;

  if (Number.isFinite(minX) && maxX > minX && maxY > minY) {
    centerX = (minX + maxX) / 2;
    centerY = (minY + maxY) / 2;
    boardWidthMm = Math.max(24, Math.min(120, Math.round((maxX - minX) * 10) / 10));
    boardHeightMm = Math.max(20, Math.min(100, Math.round((maxY - minY) * 10) / 10));
  } else if (components.length > 0) {
    const xs = components.map((c) => c.x);
    const ys = components.map((c) => c.y);
    const cMinX = Math.min(...xs);
    const cMaxX = Math.max(...xs);
    const cMinY = Math.min(...ys);
    const cMaxY = Math.max(...ys);
    centerX = (cMinX + cMaxX) / 2;
    centerY = (cMinY + cMaxY) / 2;
    boardWidthMm = Math.max(38, Math.min(110, Math.round((cMaxX - cMinX + 22) * 10) / 10));
    boardHeightMm = Math.max(28, Math.min(90, Math.round((cMaxY - cMinY + 18) * 10) / 10));
  }

  // Normalize coordinates centered around (0, 0) for tscircuit board
  const normalized = components.map((c) => ({
    ...c,
    x: Number((c.x - centerX).toFixed(2)),
    y: Number((-(c.y - centerY)).toFixed(2)),
  }));

  return { components: normalized, boardWidthMm, boardHeightMm, nets };
}

function parseKicadSchComponents(root: SExprNode[]): {
  components: KicadParsedComponent[];
  boardWidthMm: number;
  boardHeightMm: number;
  nets: Set<string>;
} {
  const symbols = findChildren(root, 'symbol');
  const rawLabels = [
    ...findChildren(root, 'label'),
    ...findChildren(root, 'global_label'),
    ...findChildren(root, 'hierarchical_label'),
  ];
  const nets = new Set<string>();
  const parsedLabels: Array<{ name: string; x: number; y: number }> = [];

  for (const lbl of rawLabels) {
    const name = typeof lbl[1] === 'string' ? lbl[1].trim() : '';
    const atNode = findChild(lbl, 'at');
    if (name && atNode) {
      nets.add(name);
      parsedLabels.push({
        name,
        x: toNum(atNode[1], 0),
        y: toNum(atNode[2], 0),
      });
    }
  }

  const components: KicadParsedComponent[] = [];
  for (let idx = 0; idx < symbols.length; idx++) {
    const sym = symbols[idx];
    const libNode = findChild(sym, 'lib_id');
    const libId = libNode && typeof libNode[1] === 'string' ? libNode[1] : 'Device:R';
    const atNode = findChild(sym, 'at');
    const x = atNode ? toNum(atNode[1], 0) : (idx % 4) * 15;
    const y = atNode ? toNum(atNode[2], 0) : Math.floor(idx / 4) * 12;
    const rotation = atNode ? toNum(atNode[3], 0) : 0;

    let ref = '';
    let value = '';
    for (const prop of findChildren(sym, 'property')) {
      const key = typeof prop[1] === 'string' ? prop[1].toLowerCase() : '';
      const val = typeof prop[2] === 'string' ? prop[2] : '';
      if (key === 'reference') ref = val;
      if (key === 'value') value = val;
    }

    // Skip KiCad virtual power symbols like #PWR01
    if (ref.startsWith('#')) {
      if (value) nets.add(value);
      continue;
    }

    // Attach nearest labels within 28 mm schematic proximity as virtual net pins
    const attachedNets: Array<{ padNumber: string; netName: string }> = [];
    for (const lbl of parsedLabels) {
      const dist = Math.hypot(lbl.x - x, lbl.y - y);
      if (dist <= 28 && attachedNets.length < 2) {
        attachedNets.push({
          padNumber: String(attachedNets.length + 1),
          netName: lbl.name,
        });
      }
    }

    components.push({
      ref: ref || `U${components.length + 1}`,
      value: value || '10k',
      footprintOrLib: libId,
      x,
      y,
      rotation,
      nets: attachedNets,
    });
  }

  let centerX = 0;
  let centerY = 0;
  if (components.length > 0) {
    const xs = components.map((c) => c.x);
    const ys = components.map((c) => c.y);
    centerX = (Math.min(...xs) + Math.max(...xs)) / 2;
    centerY = (Math.min(...ys) + Math.max(...ys)) / 2;
  }

  // Scale Eeschema coordinates (often 20-160 mm spread) into neat PCB + Schematic coordinates
  const normalized = components.map((c, idx) => {
    const rawDx = c.x - centerX;
    const rawDy = -(c.y - centerY);
    const pcbX =
      components.length === 1
        ? 0
        : Number(Math.max(-22, Math.min(22, rawDx * 0.45)).toFixed(2));
    const pcbY =
      components.length === 1
        ? 0
        : Number(Math.max(-14, Math.min(14, rawDy * 0.45)).toFixed(2));
    return {
      ...c,
      x: pcbX || (idx % 3) * 9 - 9,
      y: pcbY || Math.floor(idx / 3) * 8 - 4,
    };
  });

  return {
    components: normalized,
    boardWidthMm: Math.max(46, Math.min(80, 32 + Math.ceil(normalized.length / 2) * 10)),
    boardHeightMm: Math.max(32, Math.min(60, 26 + Math.ceil(normalized.length / 3) * 8)),
    nets,
  };
}

function buildTscircuitElementLine(
  comp: KicadParsedComponent,
  index: number
): { jsx: string; safeName: string; maxPin: number } {
  const safeName = sanitizeComponentName(comp.ref, index);
  const val = escapeAttr(comp.value || '10k');
  const libLower = comp.footprintOrLib.toLowerCase();
  const refUpper = safeName.toUpperCase();
  const pcbX = Number(Math.max(-45, Math.min(45, comp.x)).toFixed(2));
  const pcbY = Number(Math.max(-35, Math.min(35, comp.y)).toFixed(2));
  const schX = Number((pcbX * 0.25).toFixed(2));
  const schY = Number((pcbY * 0.25).toFixed(2));
  const posAttrs = `pcbX={${pcbX}} pcbY={${pcbY}} schX={${schX}} schY={${schY}}`;

  if (refUpper.startsWith('R') || libLower.includes('resistor') || libLower.includes('device:r')) {
    const resistance = /^\d/.test(val) ? val : '10k';
    return {
      safeName,
      maxPin: 2,
      jsx: `    <resistor name="${safeName}" resistance="${resistance}" footprint="0805" ${posAttrs} />`,
    };
  }
  if (refUpper.startsWith('C') || libLower.includes('capacitor') || libLower.includes('device:c')) {
    const cap = /^\d/.test(val) ? val : '100nF';
    return {
      safeName,
      maxPin: 2,
      jsx: `    <capacitor name="${safeName}" capacitance="${cap}" footprint="0603" ${posAttrs} />`,
    };
  }
  if (libLower.includes('led') || val.toLowerCase().includes('led')) {
    return {
      safeName,
      maxPin: 2,
      jsx: `    <led name="${safeName}" color="green" footprint="0603" ${posAttrs} />`,
    };
  }
  if (refUpper.startsWith('D') || libLower.includes('diode')) {
    return {
      safeName,
      maxPin: 2,
      jsx: `    <diode name="${safeName}" footprint="sod123" ${posAttrs} />`,
    };
  }
  if (
    refUpper.startsWith('J') ||
    refUpper.startsWith('H') ||
    refUpper.startsWith('P') ||
    libLower.includes('conn') ||
    libLower.includes('header')
  ) {
    return {
      safeName,
      maxPin: 4,
      jsx: `    <pinheader name="${safeName}" pinCount={4} footprint="pinrow4" ${posAttrs} />`,
    };
  }

  return {
    safeName,
    maxPin: 8,
    jsx: `    <chip name="${safeName}" footprint="soic8" ${posAttrs} />`,
  };
}

/**
 * Converts a `.kicad_pcb` or `.kicad_sch` S-expression document into valid
 * `tscircuit` JSX code that compiles through `compileTscircuit` for interactive
 * 2D schematic, 2D PCB, and 3D board views.
 */
export function convertKicadToTscircuit(
  rawContent: string,
  hintFormat?: KicadArtifactFormat,
  title?: string
): KicadConversionResult {
  const format =
    hintFormat ||
    detectKicadArtifact({ title, content: rawContent }) ||
    'kicad_pcb';

  const parsedRoots = parseSExpr(rawContent);
  const kicadRoot =
    parsedRoots.find(
      (n) => isList(n) && (headTag(n) === 'kicad_pcb' || headTag(n) === 'kicad_sch')
    ) ||
    parsedRoots.find((n) => isList(n)) ||
    [];

  const rootList = isList(kicadRoot) ? kicadRoot : [];
  const extracted =
    format === 'kicad_sch'
      ? parseKicadSchComponents(rootList)
      : parseKicadPcbComponents(rootList);

  // Fallback parametric board when a snippet has no extracted footprint/symbol nodes
  const finalComponents: KicadParsedComponent[] =
    extracted.components.length > 0
      ? extracted.components.slice(0, 24)
      : [
          {
            ref: 'U1',
            value: 'MCU',
            footprintOrLib: 'Package_SO:SOIC-8',
            x: 0,
            y: 0,
            rotation: 0,
            nets: [
              { padNumber: '1', netName: 'VCC' },
              { padNumber: '2', netName: 'GND' },
            ],
          },
          {
            ref: 'R1',
            value: '10k',
            footprintOrLib: 'Resistor_SMD:R_0805',
            x: -11,
            y: 4,
            rotation: 0,
            nets: [{ padNumber: '1', netName: 'VCC' }],
          },
          {
            ref: 'C1',
            value: '100nF',
            footprintOrLib: 'Capacitor_SMD:C_0603',
            x: 11,
            y: -4,
            rotation: 0,
            nets: [
              { padNumber: '1', netName: 'VCC' },
              { padNumber: '2', netName: 'GND' },
            ],
          },
        ];

  const usedNames = new Set<string>();
  const builtLines: Array<{ jsx: string; safeName: string; maxPin: number; nets: KicadParsedComponent['nets'] }> = [];

  for (let idx = 0; idx < finalComponents.length; idx++) {
    const comp = finalComponents[idx];
    const line = buildTscircuitElementLine(comp, idx);
    let uniqueName = line.safeName;
    if (usedNames.has(uniqueName)) {
      uniqueName = `${line.safeName}_${idx + 1}`;
    }
    usedNames.add(uniqueName);
    const jsx = line.jsx.replace(`name="${line.safeName}"`, `name="${uniqueName}"`);
    builtLines.push({
      jsx,
      safeName: uniqueName,
      maxPin: line.maxPin,
      nets: comp.nets,
    });
  }

  // Group pins by net name and emit valid tscircuit <trace> links
  const netEndpoints = new Map<string, string[]>();
  for (const item of builtLines) {
    for (const pad of item.nets) {
      const parsedPin = parseInt(pad.padNumber, 10);
      const pinNum =
        Number.isFinite(parsedPin) && parsedPin >= 1 && parsedPin <= item.maxPin
          ? parsedPin
          : 1;
      const selector = `.${item.safeName} > .pin${pinNum}`;
      const list = netEndpoints.get(pad.netName) || [];
      if (!list.includes(selector)) {
        list.push(selector);
        netEndpoints.set(pad.netName, list);
      }
    }
  }

  const traceLines: string[] = [];
  for (const endpoints of netEndpoints.values()) {
    if (endpoints.length < 2) continue;
    for (let i = 1; i < Math.min(endpoints.length, 6); i++) {
      traceLines.push(`    <trace from="${endpoints[0]}" to="${endpoints[i]}" />`);
    }
  }

  const tscircuitCode = [
    `<board width="${extracted.boardWidthMm}mm" height="${extracted.boardHeightMm}mm">`,
    ...builtLines.map((b) => b.jsx),
    ...traceLines.slice(0, 18),
    '</board>',
  ].join('\n');

  return {
    format,
    tscircuitCode,
    boardWidthMm: extracted.boardWidthMm,
    boardHeightMm: extracted.boardHeightMm,
    componentCount: builtLines.length,
    netCount: Math.max(extracted.nets.size, traceLines.length > 0 ? 1 : 0),
    components: finalComponents,
  };
}
