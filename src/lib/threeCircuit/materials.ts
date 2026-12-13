import * as THREE from 'three';

export interface SharedCircuitMaterials {
  goldPin: THREE.MeshStandardMaterial;
  silverMetal: THREE.MeshStandardMaterial;
  brushedShield: THREE.MeshStandardMaterial;
  copperPad: THREE.MeshStandardMaterial;
  heatsinkDark: THREE.MeshStandardMaterial;
  icPackage: THREE.MeshStandardMaterial;
  headerPlastic: THREE.MeshStandardMaterial;
  pcbArduino: THREE.MeshStandardMaterial;
  pcbRaspberry: THREE.MeshStandardMaterial;
  pcbEspDark: THREE.MeshStandardMaterial;
  pcbRedDriver: THREE.MeshStandardMaterial;
  pcbBlueModule: THREE.MeshStandardMaterial;
  pcbGreenModule: THREE.MeshStandardMaterial;
  breadboardBody: THREE.MeshStandardMaterial;
  screwTerminalBlue: THREE.MeshStandardMaterial;
  screwTerminalGreen: THREE.MeshStandardMaterial;
  relayBlue: THREE.MeshStandardMaterial;
  servoBlue: THREE.MeshPhysicalMaterial;
  gearYellow: THREE.MeshStandardMaterial;
  whiteHorn: THREE.MeshStandardMaterial;
  dupontBoot: THREE.MeshStandardMaterial;
  ceramicCap: THREE.MeshStandardMaterial;
  polyfuseGold: THREE.MeshStandardMaterial;
  heatAuraTexture: THREE.Texture;
  dispose: () => void;
}

function makeCanvas(w: number, h: number): { canvas: HTMLCanvasElement | null; ctx: CanvasRenderingContext2D | null } {
  if (typeof document === 'undefined') return { canvas: null, ctx: null };
  const canvas = document.createElement('canvas');
  canvas.width = w;
  canvas.height = h;
  return { canvas, ctx: canvas.getContext('2d') };
}

function finalizeTexture(canvas: HTMLCanvasElement | null, anisotropy = 8): THREE.Texture {
  if (!canvas) {
    const tex = new THREE.DataTexture(new Uint8Array([20, 30, 48, 255]), 1, 1);
    tex.needsUpdate = true;
    return tex;
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearMipmapLinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = anisotropy;
  return tex;
}

export function createSharedCircuitMaterials(): SharedCircuitMaterials {
  const goldPin = new THREE.MeshStandardMaterial({
    color: 0xe3b341,
    metalness: 0.9,
    roughness: 0.2,
  });
  const silverMetal = new THREE.MeshStandardMaterial({
    color: 0xd4dde7,
    metalness: 0.88,
    roughness: 0.22,
  });
  const brushedShield = new THREE.MeshStandardMaterial({
    color: 0xd9e2ec,
    metalness: 0.8,
    roughness: 0.3,
  });
  const copperPad = new THREE.MeshStandardMaterial({
    color: 0xd99b38,
    metalness: 0.86,
    roughness: 0.26,
  });
  const heatsinkDark = new THREE.MeshStandardMaterial({
    color: 0x1b212d,
    metalness: 0.72,
    roughness: 0.34,
  });
  const icPackage = new THREE.MeshStandardMaterial({
    color: 0x141820,
    metalness: 0.08,
    roughness: 0.52,
  });
  const headerPlastic = new THREE.MeshStandardMaterial({
    color: 0x171b22,
    metalness: 0.04,
    roughness: 0.7,
  });
  const pcbArduino = new THREE.MeshStandardMaterial({
    color: 0x007c88,
    metalness: 0.16,
    roughness: 0.36,
  });
  const pcbRaspberry = new THREE.MeshStandardMaterial({
    color: 0x0f753e,
    metalness: 0.16,
    roughness: 0.36,
  });
  const pcbEspDark = new THREE.MeshStandardMaterial({
    color: 0x131924,
    metalness: 0.18,
    roughness: 0.42,
  });
  const pcbRedDriver = new THREE.MeshStandardMaterial({
    color: 0x991b1b,
    metalness: 0.16,
    roughness: 0.38,
  });
  const pcbBlueModule = new THREE.MeshStandardMaterial({
    color: 0x155d80,
    metalness: 0.16,
    roughness: 0.38,
  });
  const pcbGreenModule = new THREE.MeshStandardMaterial({
    color: 0x157a3c,
    metalness: 0.16,
    roughness: 0.38,
  });
  const breadboardBody = new THREE.MeshStandardMaterial({
    color: 0xf4f1ea,
    metalness: 0.02,
    roughness: 0.46,
  });
  const screwTerminalBlue = new THREE.MeshStandardMaterial({
    color: 0x1d4ed8,
    metalness: 0.05,
    roughness: 0.5,
  });
  const screwTerminalGreen = new THREE.MeshStandardMaterial({
    color: 0x16a34a,
    metalness: 0.05,
    roughness: 0.5,
  });
  const relayBlue = new THREE.MeshStandardMaterial({
    color: 0x0284c7,
    metalness: 0.05,
    roughness: 0.44,
  });
  const servoBlue = new THREE.MeshPhysicalMaterial({
    color: 0x2563eb,
    metalness: 0.06,
    roughness: 0.25,
    clearcoat: 0.65,
    transparent: true,
    opacity: 0.9,
  });
  const gearYellow = new THREE.MeshStandardMaterial({
    color: 0xf59e0b,
    metalness: 0.05,
    roughness: 0.44,
  });
  const whiteHorn = new THREE.MeshStandardMaterial({
    color: 0xf8fafc,
    metalness: 0.04,
    roughness: 0.4,
  });
  const dupontBoot = new THREE.MeshStandardMaterial({
    color: 0x111827,
    metalness: 0.06,
    roughness: 0.62,
  });
  const ceramicCap = new THREE.MeshStandardMaterial({
    color: 0xd99b4e,
    metalness: 0.08,
    roughness: 0.38,
  });
  const polyfuseGold = new THREE.MeshStandardMaterial({
    color: 0xca8a04,
    metalness: 0.65,
    roughness: 0.28,
  });

  const all = [
    goldPin,
    silverMetal,
    brushedShield,
    copperPad,
    heatsinkDark,
    icPackage,
    headerPlastic,
    pcbArduino,
    pcbRaspberry,
    pcbEspDark,
    pcbRedDriver,
    pcbBlueModule,
    pcbGreenModule,
    breadboardBody,
    screwTerminalBlue,
    screwTerminalGreen,
    relayBlue,
    servoBlue,
    gearYellow,
    whiteHorn,
    dupontBoot,
    ceramicCap,
    polyfuseGold,
  ];

  const { canvas: heatAuraCanvas, ctx: hCtx } = makeCanvas(128, 128);
  if (hCtx) {
    const grad = hCtx.createRadialGradient(64, 64, 4, 64, 64, 62);
    grad.addColorStop(0, 'rgba(255, 255, 255, 1.0)');
    grad.addColorStop(0.45, 'rgba(255, 255, 255, 0.72)');
    grad.addColorStop(0.78, 'rgba(255, 255, 255, 0.22)');
    grad.addColorStop(1, 'rgba(255, 255, 255, 0.0)');
    hCtx.fillStyle = grad;
    hCtx.fillRect(0, 0, 128, 128);
  }
  const heatAuraTexture = finalizeTexture(heatAuraCanvas, 2);

  return {
    goldPin,
    silverMetal,
    brushedShield,
    copperPad,
    heatsinkDark,
    icPackage,
    headerPlastic,
    pcbArduino,
    pcbRaspberry,
    pcbEspDark,
    pcbRedDriver,
    pcbBlueModule,
    pcbGreenModule,
    breadboardBody,
    screwTerminalBlue,
    screwTerminalGreen,
    relayBlue,
    servoBlue,
    gearYellow,
    whiteHorn,
    dupontBoot,
    ceramicCap,
    polyfuseGold,
    heatAuraTexture,
    dispose: () => {
      for (const m of all) m.dispose();
      heatAuraTexture.dispose();
    },
  };
}

function drawPcbTraces(ctx: CanvasRenderingContext2D, w: number, h: number, traceColor: string, count = 18): void {
  ctx.save();
  ctx.strokeStyle = traceColor;
  ctx.lineWidth = 3;
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  for (let i = 0; i < count; i++) {
    const y = 40 + ((i * (h - 80)) / Math.max(1, count - 1));
    const midX = w * (0.28 + ((i * 17) % 44) / 100);
    const dy = (i % 2 === 0 ? 1 : -1) * 28;
    ctx.beginPath();
    ctx.moveTo(46, y);
    ctx.lineTo(midX, y);
    ctx.lineTo(midX + 26, y + dy);
    ctx.lineTo(w - 46, y + dy);
    ctx.stroke();
  }
  ctx.restore();
}

export function createArduinoPcbTexture(isMega: boolean): THREE.Texture {
  const { canvas, ctx } = makeCanvas(768, 1024);
  if (ctx) {
    // Rich Arduino teal solder mask gradient
    const bg = ctx.createLinearGradient(0, 0, 768, 1024);
    bg.addColorStop(0, '#008793');
    bg.addColorStop(0.55, '#007682');
    bg.addColorStop(1, '#00646e');
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, 768, 1024);

    // Subtle copper ground-plane & traces underneath solder mask
    drawPcbTraces(ctx, 768, 1024, 'rgba(45, 212, 191, 0.14)', 22);

    // Crisp silkscreen outer margin
    ctx.strokeStyle = 'rgba(248, 250, 252, 0.72)';
    ctx.lineWidth = 4;
    ctx.strokeRect(18, 18, 732, 988);

    // White Arduino silkscreen badge + infinity logo
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 6;
    ctx.beginPath();
    ctx.arc(335, 310, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(383, 310, 22, 0, Math.PI * 2);
    ctx.stroke();
    ctx.font = 'bold 24px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText('-', 335, 311);
    ctx.fillText('+', 383, 311);

    // UNO / MEGA white boxed badge
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(424, 286, 152, 52);
    ctx.fillStyle = '#006e79';
    ctx.font = '900 36px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillText(isMega ? 'MEGA' : 'UNO', 500, 314);

    ctx.fillStyle = '#e2f8fa';
    ctx.font = '700 24px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillText(isMega ? 'MEGA 2560 R3' : 'ARDUINO', 420, 368);
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillStyle = '#a5f3fc';
    ctx.fillText(isMega ? 'ATmega2560 · 5V' : 'ATmega328P · R3', 420, 398);

    // Section silkscreen headings beside female headers
    ctx.save();
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    ctx.fillText('POWER', 72, 92);
    ctx.fillText('ANALOG IN', 72, 542);
    ctx.textAlign = 'right';
    ctx.fillText('DIGITAL (PWM~)', 692, 62);
    ctx.fillText('ICSP', 485, 865);
    ctx.restore();

    // Etched left edge pin labels
    const leftPins = [
      { name: 'RST', y: 116 },
      { name: '3.3V', y: 184 },
      { name: '5V', y: 252 },
      { name: 'GND', y: 320 },
      { name: 'GND', y: 388 },
      { name: 'VIN', y: 456 },
      { name: 'A0', y: 574 },
      { name: 'A1', y: 642 },
      { name: 'A2', y: 710 },
      { name: 'A3', y: 778 },
      { name: 'A4', y: 846 },
      { name: 'A5', y: 914 },
    ];
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 19px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    for (const p of leftPins) {
      ctx.fillText(p.name, 62, p.y);
    }

    // Etched right edge pin labels
    const rightPins = [
      { name: 'SCL', y: 75 },
      { name: 'SDA', y: 123 },
      { name: 'AREF', y: 171 },
      { name: '13', y: 225 },
      { name: '12', y: 280 },
      { name: '~11', y: 334 },
      { name: '~10', y: 388 },
      { name: '~9', y: 443 },
      { name: '8', y: 498 },
      { name: '7', y: 560 },
      { name: '~6', y: 614 },
      { name: '~5', y: 668 },
      { name: '4', y: 722 },
      { name: '~3', y: 776 },
      { name: '2', y: 830 },
      { name: 'TX→1', y: 886 },
      { name: 'RX←0', y: 942 },
    ];
    ctx.textAlign = 'right';
    for (const p of rightPins) {
      ctx.fillText(p.name, 704, p.y);
    }

    // SMD LED silkscreen labels (L, TX, RX, ON)
    ctx.textAlign = 'left';
    ctx.font = 'bold 16px "JetBrains Mono", monospace';
    ctx.fillStyle = '#e0f2fe';
    ctx.fillText('L', 536, 200);
    ctx.fillText('TX', 536, 240);
    ctx.fillText('RX', 536, 276);
    ctx.fillText('ON', 558, 430);
    ctx.fillText('RESET', 98, 72);
  }
  return finalizeTexture(canvas, 8);
}

export function createEsp32PcbTexture(isCam: boolean): THREE.Texture {
  const { canvas, ctx } = makeCanvas(768, 1024);
  if (ctx) {
    ctx.fillStyle = '#141a24';
    ctx.fillRect(0, 0, 768, 1024);
    drawPcbTraces(ctx, 768, 1024, 'rgba(148, 163, 184, 0.12)', 20);

    // Matte white board boundary
    ctx.strokeStyle = 'rgba(226, 232, 240, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(16, 16, 736, 992);

    // Iconic Gold Meandering PCB Wi-Fi Antenna Trace on Top Keep-Out Zone
    ctx.save();
    ctx.strokeStyle = '#eab308';
    ctx.lineWidth = 10;
    ctx.lineCap = 'square';
    ctx.beginPath();
    ctx.moveTo(230, 120);
    ctx.lineTo(230, 52);
    ctx.lineTo(290, 52);
    ctx.lineTo(290, 96);
    ctx.lineTo(345, 96);
    ctx.lineTo(345, 52);
    ctx.lineTo(400, 52);
    ctx.lineTo(400, 96);
    ctx.lineTo(455, 96);
    ctx.lineTo(455, 52);
    ctx.lineTo(525, 52);
    ctx.stroke();
    ctx.restore();

    // Silkscreen module name
    ctx.fillStyle = '#f8fafc';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText(isCam ? 'ESP32-CAM' : 'ESP32 DEVKIT V1', 384, 540);
    ctx.fillStyle = '#38bdf8';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText('Wi-Fi + BLE · 3.3V IO', 384, 575);

    // Left/Right silkscreen GPIO names
    const leftNames = ['3V3', 'EN', 'GND', 'VIN', 'D34', 'D35', 'D32', 'D33', 'D25', 'D26', 'D27', 'D14', 'D12'];
    const rightNames = ['D23', 'D22', 'TX0', 'RX0', 'D21', 'D19', 'D18', 'D5', 'D4', 'D2', 'D13'];

    ctx.fillStyle = '#f1f5f9';
    ctx.font = 'bold 19px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    leftNames.forEach((n, idx) => {
      ctx.fillText(n, 64, 118 + idx * 72);
    });
    ctx.textAlign = 'right';
    rightNames.forEach((n, idx) => {
      ctx.fillText(n, 704, 122 + idx * 79);
    });

    if (!isCam) {
      ctx.textAlign = 'center';
      ctx.font = 'bold 16px "JetBrains Mono", monospace';
      ctx.fillStyle = '#cbd5e1';
      ctx.fillText('EN', 220, 865);
      ctx.fillText('BOOT', 548, 865);
      ctx.fillStyle = '#f87171';
      ctx.fillText('PWR', 295, 760);
      ctx.fillStyle = '#60a5fa';
      ctx.fillText('IO2', 475, 760);
    }
  }
  return finalizeTexture(canvas, 8);
}

export function createHcsr04PcbTexture(): THREE.Texture {
  const { canvas, ctx } = makeCanvas(768, 512);
  if (ctx) {
    const grad = ctx.createLinearGradient(0, 0, 768, 512);
    grad.addColorStop(0, '#166389');
    grad.addColorStop(1, '#0f4764');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, 768, 512);
    drawPcbTraces(ctx, 768, 512, 'rgba(125, 211, 252, 0.14)', 10);

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.65)';
    ctx.lineWidth = 4;
    ctx.strokeRect(14, 14, 740, 484);

    // Transducer silkscreen rings + T / R markings
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = 4;
    ctx.beginPath();
    ctx.arc(240, 224, 138, 0, Math.PI * 2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(544, 224, 138, 0, Math.PI * 2);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.fillText('HC-SR04', 392, 434);
    ctx.font = 'bold 22px "JetBrains Mono", monospace';
    ctx.fillText('T', 240, 405);
    ctx.fillText('R', 544, 405);
    ctx.font = 'bold 18px "JetBrains Mono", monospace';
    ctx.fillStyle = '#bae6fd';
    ctx.fillText('4.000MHz', 392, 54);

    // Left pin labels
    ctx.textAlign = 'left';
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 20px "JetBrains Mono", monospace';
    ['VCC', 'TRIG', 'ECHO', 'GND'].forEach((label, i) => {
      ctx.fillText(label, 52, 120 + i * 106);
    });
  }
  return finalizeTexture(canvas, 8);
}

export function createRaspberryPiPcbTexture(): THREE.Texture {
  const { canvas, ctx } = makeCanvas(768, 768);
  if (ctx) {
    ctx.fillStyle = '#0f7640';
    ctx.fillRect(0, 0, 768, 768);
    drawPcbTraces(ctx, 768, 768, 'rgba(134, 239, 172, 0.14)', 18);

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.55)';
    ctx.lineWidth = 4;
    ctx.strokeRect(16, 16, 736, 736);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px "Plus Jakarta Sans", Inter, sans-serif';
    ctx.fillText('Raspberry Pi 4B / 5', 56, 675);
    ctx.fillStyle = '#bbf7d0';
    ctx.font = '600 18px "JetBrains Mono", monospace';
    ctx.fillText('40-PIN GPIO HEADER · 3.3V LOGIC', 56, 708);
    ctx.fillText('J8 GPIO', 140, 148);
  }
  return finalizeTexture(canvas, 8);
}

export function createGenericModulePcbTexture(
  title: string,
  subtitle: string,
  pcbHex: string,
  accentHex = '#bae6fd',
  pinLabelsLeft: string[] = [],
  pinLabelsRight: string[] = []
): THREE.Texture {
  const { canvas, ctx } = makeCanvas(512, 384);
  if (ctx) {
    ctx.fillStyle = pcbHex;
    ctx.fillRect(0, 0, 512, 384);
    drawPcbTraces(ctx, 512, 384, 'rgba(255, 255, 255, 0.08)', 9);

    ctx.strokeStyle = 'rgba(248, 250, 252, 0.45)';
    ctx.lineWidth = 3;
    ctx.strokeRect(10, 10, 492, 364);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 28px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.slice(0, 18), 256, 48);

    ctx.fillStyle = accentHex;
    ctx.font = '600 19px "JetBrains Mono", monospace';
    ctx.fillText(subtitle.slice(0, 24), 256, 340);

    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 18px "JetBrains Mono", monospace';
    ctx.textAlign = 'left';
    pinLabelsLeft.forEach((lbl, idx) => {
      const y = 92 + idx * Math.min(72, 220 / Math.max(1, pinLabelsLeft.length));
      ctx.fillText(lbl, 28, y);
    });
    ctx.textAlign = 'right';
    pinLabelsRight.forEach((lbl, idx) => {
      const y = 92 + idx * Math.min(72, 220 / Math.max(1, pinLabelsRight.length));
      ctx.fillText(lbl, 484, y);
    });
  }
  return finalizeTexture(canvas, 8);
}

export function createSilkscreenLabelTexture(
  title: string,
  subtitle?: string,
  bgColor = '#0f172a',
  fgColor = '#f8fafc',
  accentColor = '#38bdf8'
): THREE.Texture {
  const { canvas, ctx } = makeCanvas(512, 192);
  if (ctx) {
    ctx.fillStyle = bgColor;
    ctx.fillRect(0, 0, canvas!.width, canvas!.height);

    ctx.strokeStyle = accentColor;
    ctx.lineWidth = 4;
    ctx.strokeRect(8, 8, canvas!.width - 16, canvas!.height - 16);

    ctx.fillStyle = fgColor;
    ctx.font = '700 40px "Plus Jakarta Sans", Inter, system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(title.slice(0, 22), canvas!.width / 2, subtitle ? 76 : 96);

    if (subtitle) {
      ctx.fillStyle = accentColor;
      ctx.font = '600 24px "JetBrains Mono", monospace';
      ctx.fillText(subtitle.slice(0, 30), canvas!.width / 2, 134);
    }
  }
  return finalizeTexture(canvas, 8);
}

export function createBreadboardTopTexture(): THREE.Texture {
  const { canvas, ctx } = makeCanvas(1024, 512);
  if (ctx) {
    ctx.fillStyle = '#f5f2eb';
    ctx.fillRect(0, 0, 1024, 512);

    // Outer recessed bezel border
    ctx.strokeStyle = '#d3cdc0';
    ctx.lineWidth = 8;
    ctx.strokeRect(4, 4, 1016, 504);

    // Top + (Red) and - (Blue) power rail lines
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(46, 26, 932, 6);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(46, 98, 932, 6);

    // Bottom + and - power rail lines
    ctx.fillStyle = '#dc2626';
    ctx.fillRect(46, 512 - 104, 932, 6);
    ctx.fillStyle = '#2563eb';
    ctx.fillRect(46, 512 - 32, 932, 6);

    // + and - rail polarity markers
    ctx.font = 'bold 22px "JetBrains Mono", monospace';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillStyle = '#dc2626';
    ctx.fillText('+', 26, 52);
    ctx.fillText('+', 26, 512 - 78);
    ctx.fillStyle = '#2563eb';
    ctx.fillText('-', 26, 78);
    ctx.fillText('-', 26, 512 - 52);

    // Central DIP IC groove channel with shaded bevel depth
    ctx.fillStyle = '#dfd9cb';
    ctx.fillRect(24, 240, 976, 32);
    ctx.fillStyle = '#c4bdb0';
    ctx.fillRect(24, 240, 976, 5);
    ctx.fillStyle = '#ece8dd';
    ctx.fillRect(24, 268, 976, 4);

    // Row letters A-E and F-J on both edges
    ctx.fillStyle = '#475569';
    ctx.font = 'bold 14px "JetBrains Mono", monospace';
    const topRows = ['A', 'B', 'C', 'D', 'E'];
    const botRows = ['F', 'G', 'H', 'I', 'J'];
    for (let row = 0; row < 5; row++) {
      ctx.fillText(topRows[row], 26, 134 + row * 22);
      ctx.fillText(topRows[row], 998, 134 + row * 22);
      ctx.fillText(botRows[row], 26, 288 + row * 22);
      ctx.fillText(botRows[row], 998, 288 + row * 22);
    }

    const drawHole = (x: number, y: number) => {
      // Chamfered ABS rim
      ctx.fillStyle = '#d6d1c4';
      ctx.fillRect(x - 7, y - 7, 14, 14);
      // Dark interior socket
      ctx.fillStyle = '#181e27';
      ctx.fillRect(x - 5, y - 5, 10, 10);
      // Metallic spring clip glint
      ctx.fillStyle = '#94a3b8';
      ctx.fillRect(x - 2, y - 2, 4, 4);
    };

    for (let col = 0; col < 30; col++) {
      const x = 62 + col * 31;
      if (col === 0 || (col + 1) % 5 === 0) {
        ctx.fillStyle = '#334155';
        ctx.font = 'bold 13px "JetBrains Mono", monospace';
        ctx.fillText(String(col + 1), x, 114);
        ctx.fillText(String(col + 1), x, 398);
      }
      if (col % 6 !== 5) {
        drawHole(x, 52);
        drawHole(x, 76);
        drawHole(x, 512 - 76);
        drawHole(x, 512 - 52);
      }
      for (let row = 0; row < 5; row++) {
        drawHole(x, 134 + row * 22);
        drawHole(x, 288 + row * 22);
      }
    }
  }
  return finalizeTexture(canvas, 8);
}

export function paintScreenCanvas(
  canvas: HTMLCanvasElement,
  kind: 'lcd' | 'oled',
  line1: string,
  line2: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (kind === 'lcd') {
    ctx.fillStyle = '#15803d';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.strokeStyle = 'rgba(0,0,0,0.16)';
    ctx.lineWidth = 1;
    for (let c = 1; c < 16; c++) {
      const x = (c * canvas.width) / 16;
      ctx.beginPath();
      ctx.moveTo(x, 0);
      ctx.lineTo(x, canvas.height);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(0, canvas.height / 2);
    ctx.lineTo(canvas.width, canvas.height / 2);
    ctx.stroke();

    ctx.fillStyle = '#dcfce7';
    ctx.font = 'bold 42px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText((line1 || 'READY').slice(0, 16), 18, canvas.height * 0.31);
    ctx.fillStyle = '#bbf7d0';
    ctx.font = '600 36px "JetBrains Mono", monospace';
    ctx.fillText((line2 || 'I2C 0x27 ACTIVE').slice(0, 16), 18, canvas.height * 0.72);
  } else {
    ctx.fillStyle = '#030712';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.fillStyle = '#0c4a6e';
    ctx.fillRect(0, 0, canvas.width, 46);
    ctx.fillStyle = '#e0f2fe';
    ctx.font = 'bold 26px "JetBrains Mono", monospace';
    ctx.textBaseline = 'middle';
    ctx.fillText('SSD1306 128x64 I2C', 18, 24);

    ctx.fillStyle = '#38bdf8';
    ctx.font = 'bold 40px "JetBrains Mono", monospace';
    ctx.fillText((line1 || 'ESP32 NODE').slice(0, 16), 18, 96);
    ctx.fillStyle = '#bae6fd';
    ctx.font = '600 34px "JetBrains Mono", monospace';
    ctx.fillText((line2 || 'I2C BUS 0x3C').slice(0, 16), 18, 152);
  }
}

export function createPinLabelSpriteTexture(
  label: string,
  accentHex: string,
  highlighted = false
): THREE.Texture {
  const { canvas, ctx } = makeCanvas(280, 76);
  if (ctx) {
    ctx.clearRect(0, 0, 280, 76);

    const padX = 6;
    const padY = 6;
    const w = 280 - padX * 2;
    const h = 76 - padY * 2;
    const r = 10;

    ctx.beginPath();
    ctx.moveTo(padX + r, padY);
    ctx.lineTo(padX + w - r, padY);
    ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
    ctx.lineTo(padX + w, padY + h - r);
    ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
    ctx.lineTo(padX + r, padY + h);
    ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
    ctx.lineTo(padX, padY + r);
    ctx.quadraticCurveTo(padX, padY, padX + r, padY);
    ctx.closePath();

    ctx.fillStyle = highlighted ? '#0369a1' : 'rgba(9, 14, 26, 0.94)';
    ctx.fill();
    ctx.lineWidth = highlighted ? 5 : 3;
    ctx.strokeStyle = highlighted ? '#bae6fd' : accentHex;
    ctx.stroke();

    // Accent dot
    ctx.beginPath();
    ctx.arc(padX + 20, 38, 7, 0, Math.PI * 2);
    ctx.fillStyle = highlighted ? '#ffffff' : accentHex;
    ctx.fill();

    // Sharp high-contrast monospace pin name
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 31px "JetBrains Mono", ui-monospace, monospace';
    ctx.textAlign = 'left';
    ctx.textBaseline = 'middle';
    ctx.fillText(label.slice(0, 11), padX + 36, 39);
  }

  if (!canvas) {
    return finalizeTexture(null);
  }
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.minFilter = THREE.LinearFilter;
  tex.magFilter = THREE.LinearFilter;
  tex.anisotropy = 4;
  return tex;
}

export function paintThermalBadgeCanvas(
  canvas: HTMLCanvasElement,
  tempText: string,
  powerText: string,
  severityLabel: string,
  accentHex: string
): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const padX = 8;
  const padY = 6;
  const w = canvas.width - padX * 2;
  const h = canvas.height - padY * 2;
  const r = 14;

  ctx.beginPath();
  ctx.moveTo(padX + r, padY);
  ctx.lineTo(padX + w - r, padY);
  ctx.quadraticCurveTo(padX + w, padY, padX + w, padY + r);
  ctx.lineTo(padX + w, padY + h - r);
  ctx.quadraticCurveTo(padX + w, padY + h, padX + w - r, padY + h);
  ctx.lineTo(padX + r, padY + h);
  ctx.quadraticCurveTo(padX, padY + h, padX, padY + h - r);
  ctx.lineTo(padX, padY + r);
  ctx.quadraticCurveTo(padX, padY, padX + r, padY);
  ctx.closePath();

  ctx.fillStyle = 'rgba(10, 15, 26, 0.94)';
  ctx.fill();
  ctx.lineWidth = 4;
  ctx.strokeStyle = accentHex;
  ctx.stroke();

  ctx.fillStyle = accentHex;
  ctx.fillRect(padX + 12, padY + 12, 10, h - 24);

  ctx.fillStyle = '#f8fafc';
  ctx.font = 'bold 30px "JetBrains Mono", ui-monospace, monospace';
  ctx.textAlign = 'left';
  ctx.textBaseline = 'middle';
  ctx.fillText(`${tempText} · ${powerText}`, padX + 32, canvas.height * 0.36);

  ctx.fillStyle = accentHex;
  ctx.font = 'bold 21px "JetBrains Mono", ui-monospace, monospace';
  ctx.fillText(severityLabel.toUpperCase(), padX + 32, canvas.height * 0.72);
}
