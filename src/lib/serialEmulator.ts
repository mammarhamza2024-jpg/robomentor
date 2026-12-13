import { Project } from '../types/workspace';

export type SerialLogLevel = 'build' | 'boot' | 'info' | 'warn' | 'error' | 'tx' | 'rx';

export interface SerialLine {
  id: string;
  uptimeMs: number;
  level: SerialLogLevel;
  text: string;
}

export interface FirmwareHints {
  boardName: string;
  toolchain: string;
  baudRate: number;
  i2cAddresses: string[];
  detectedPins: string[];
  sensorsList: string[];
  railsSummary: string;
  hasFirmwareCode: boolean;
  codeSymbolCount: number;
}

export interface SerialSimState {
  uptimeMs: number;
  tickCount: number;
  faultActive: boolean;
  supplyMv: number;
  rail33Mv: number;
  actuatorActive: boolean;
}

export function createInitialSimState(project?: Project): SerialSimState {
  const rails = (project?.context.powerSourceAndRails || '').toLowerCase();
  const supplyMv = rails.includes('24') ? 24000 : rails.includes('12') ? 12000 : rails.includes('2s') || rails.includes('7.4') ? 7400 : 5000;
  return {
    uptimeMs: 0,
    tickCount: 0,
    faultActive: false,
    supplyMv,
    rail33Mv: 3302,
    actuatorActive: false,
  };
}

export function extractFirmwareHints(project?: Project): FirmwareHints {
  if (!project) {
    return {
      boardName: 'Generic MCU',
      toolchain: 'PlatformIO',
      baudRate: 115200,
      i2cAddresses: [],
      detectedPins: [],
      sensorsList: [],
      railsSummary: '3.3 V logic',
      hasFirmwareCode: false,
      codeSymbolCount: 0,
    };
  }

  const firmwareMessages = project.threads.firmware || [];
  const allFirmwareText = firmwareMessages.map((m) => m.content).join('\n');
  const pinnedText = project.pinnedArtifacts.map((a) => a.content).join('\n');
  const combinedSpec = `${project.context.sensorsAndActuators}\n${pinnedText}\n${allFirmwareText}`;

  const baudMatch = allFirmwareText.match(/Serial\.begin\(\s*(\d+)\s*\)|monitor_speed\s*=\s*(\d+)|baud(?:rate)?\s*[:=]\s*(\d+)/i);
  const detectedBaud = baudMatch ? Number(baudMatch[1] || baudMatch[2] || baudMatch[3]) : 115200;
  const validBauds = [9600, 19200, 38400, 57600, 115200, 230400, 460800, 921600];
  const baudRate = validBauds.includes(detectedBaud) ? detectedBaud : 115200;

  const addrMatches = combinedSpec.match(/\b0x[0-7][0-9a-fA-F]\b/g) || [];
  const i2cAddresses = Array.from(new Set(addrMatches.map((a) => a.toLowerCase())));

  const pinMatches = combinedSpec.match(/\b(?:GPIO|PA|PB|PC|PD|D)\d{1,2}\b/g) || [];
  const detectedPins = Array.from(new Set(pinMatches)).slice(0, 8);

  const sensorsList = project.context.sensorsAndActuators
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean)
    .slice(0, 6);

  const hasFirmwareCode = /```(?:c|cpp|c\+\+|ino|python|micropython|rust)/i.test(allFirmwareText);
  const codeSymbolCount = (allFirmwareText.match(/\b(?:void|fn|def|int|uint\d+_t)\s+[a-zA-Z_]\w*\s*\(/g) || []).length;

  return {
    boardName: project.context.targetBoards || 'Target MCU',
    toolchain: project.context.toolchain || 'PlatformIO',
    baudRate,
    i2cAddresses,
    detectedPins,
    sensorsList,
    railsSummary: project.context.powerSourceAndRails || '3.3 V logic',
    hasFirmwareCode,
    codeSymbolCount,
  };
}

function makeLine(seq: number, uptimeMs: number, level: SerialLogLevel, text: string): SerialLine {
  return {
    id: `ser-${uptimeMs}-${seq}-${Math.random().toString(36).slice(2, 6)}`,
    uptimeMs,
    level,
    text,
  };
}

export function generateBuildAndBootSequence(project: Project, baudRate?: number): SerialLine[] {
  const hints = extractFirmwareHints(project);
  const baud = baudRate || hints.baudRate;
  const slug = (project.context.name || 'firmware')
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_|_$/g, '') || 'firmware';
  const boardLower = hints.boardName.toLowerCase();
  const lines: SerialLine[] = [];
  let seq = 0;

  // Build & Flash phase
  lines.push(makeLine(seq++, 0, 'build', `> Executing toolchain build: ${hints.toolchain} (${hints.boardName})`));
  if (hints.hasFirmwareCode) {
    lines.push(makeLine(seq++, 14, 'build', `Compiling firmware workspace (${hints.codeSymbolCount || 3} routines detected in thread)...`));
  } else {
    lines.push(makeLine(seq++, 14, 'build', `Compiling src/main.cpp for target "${hints.boardName}"...`));
  }
  lines.push(makeLine(seq++, 42, 'build', `Linking .pio/build/${slug}/firmware.elf  [RAM: 14.2%  Flash: 21.8%]`));
  lines.push(makeLine(seq++, 68, 'build', `Flashing image & opening UART/USB-CDC monitor @ ${baud} bps (8N1)`));

  // MCU-authentic boot banner
  if (boardLower.includes('esp32')) {
    lines.push(makeLine(seq++, 85, 'boot', `ESP-ROM:esp32s3-20210327  rst:0x1 (POWERON),boot:0x8 (SPI_FAST_FLASH_BOOT)`));
    lines.push(makeLine(seq++, 112, 'boot', `I (112) boot: ${hints.boardName} ready | CPU: 240 MHz | Flash: DIO 80 MHz`));
  } else if (boardLower.includes('stm32')) {
    lines.push(makeLine(seq++, 85, 'boot', `[HAL] STM32 SystemClock_Config() OK | HSE PLL locked | SysTick 1 kHz`));
  } else if (boardLower.includes('rp2040') || boardLower.includes('pico')) {
    lines.push(makeLine(seq++, 85, 'boot', `[PICO-SDK] RP2040 Dual-Core Cortex-M0+ @ 133 MHz | USB-CDC STDIO mounted`));
  } else {
    lines.push(makeLine(seq++, 85, 'boot', `[BOOT] ${hints.boardName} Reset Vector OK | Watchdog 4000 ms armed`));
  }

  lines.push(makeLine(seq++, 138, 'info', `Project: "${project.context.name}" | Rails: ${hints.railsSummary}`));

  if (hints.detectedPins.length > 0) {
    lines.push(makeLine(seq++, 164, 'info', `Pin map bound: ${hints.detectedPins.join(', ')}`));
  }

  if (hints.i2cAddresses.length > 0) {
    lines.push(makeLine(seq++, 190, 'info', `I2C bus scan @ 100 kHz -> ACK at ${hints.i2cAddresses.join(', ')}`));
  }

  if (hints.sensorsList.length > 0) {
    lines.push(makeLine(seq++, 220, 'info', `Peripherals online: ${hints.sensorsList.join(' | ')}`));
  } else {
    lines.push(makeLine(seq++, 220, 'info', `System loop started (type "help" in TX console for hardware probe commands)`));
  }

  return lines;
}

export function generateTelemetryTick(
  project: Project,
  state: SerialSimState
): { line: SerialLine; nextState: SerialSimState } {
  const nextTick = state.tickCount + 1;
  const nextUptime = state.uptimeMs + 1000;
  const hints = extractFirmwareHints(project);

  // Deterministic micro-jitter around nominal values
  const wave = Math.sin(nextTick * 0.7);
  const railDrop = state.faultActive ? -480 : state.actuatorActive ? -35 : Math.round(wave * 6);
  const rail33Mv = 3300 + railDrop;
  const supplyMv = state.supplyMv + (state.faultActive ? -750 : Math.round(wave * 25));

  if (state.faultActive) {
    return {
      line: makeLine(
        nextTick,
        nextUptime,
        'error',
        `[FAULT] Rail droop detected: V3_3=${(rail33Mv / 1000).toFixed(2)}V (<3.00V BOD threshold) | Safe-stop engaged`
      ),
      nextState: {
        ...state,
        uptimeMs: nextUptime,
        tickCount: nextTick,
        rail33Mv,
        supplyMv,
        actuatorActive: false,
      },
    };
  }

  const sensorText = hints.sensorsList.join(' ').toLowerCase();
  const metricSegments: string[] = [`tick=${nextTick}`];

  if (sensorText.includes('sht') || sensorText.includes('temp') || sensorText.includes('bme') || sensorText.includes('dht')) {
    const tempC = (23.4 + wave * 0.4).toFixed(1);
    const rh = (58.2 - wave * 1.1).toFixed(1);
    metricSegments.push(`temp=${tempC}C`, `rh=${rh}%`);
  }
  if (sensorText.includes('soil') || sensorText.includes('moisture')) {
    const adc = Math.round(1840 + wave * 45);
    metricSegments.push(`soil_adc=${adc}`);
  }
  if (sensorText.includes('imu') || sensorText.includes('mpu') || sensorText.includes('bno') || sensorText.includes('gyro')) {
    const pitch = (wave * 1.8).toFixed(2);
    metricSegments.push(`imu_pitch=${pitch}deg`);
  }
  if (sensorText.includes('encoder') || sensorText.includes('motor') || sensorText.includes('servo') || sensorText.includes('pwm')) {
    const rpm = state.actuatorActive ? Math.round(145 + wave * 6) : 0;
    metricSegments.push(`motor_rpm=${rpm}`);
  }
  if (sensorText.includes('lidar') || sensorText.includes('ultrasonic') || sensorText.includes('tof') || sensorText.includes('vl53')) {
    const distMm = Math.round(420 + wave * 32);
    metricSegments.push(`range_mm=${distMm}`);
  }

  metricSegments.push(`v3v3=${(rail33Mv / 1000).toFixed(3)}V`);
  metricSegments.push(`vin=${(supplyMv / 1000).toFixed(2)}V`);

  return {
    line: makeLine(nextTick, nextUptime, 'rx', `[TELEMETRY] ${metricSegments.join('  ')}`),
    nextState: {
      ...state,
      uptimeMs: nextUptime,
      tickCount: nextTick,
      rail33Mv,
      supplyMv,
    },
  };
}

export function executeSerialCommand(
  rawCommand: string,
  project: Project,
  state: SerialSimState
): { lines: SerialLine[]; nextState: SerialSimState } {
  const cmd = rawCommand.trim();
  if (!cmd) return { lines: [], nextState: state };

  const normalized = cmd.toLowerCase();
  const hints = extractFirmwareHints(project);
  const nextUptime = state.uptimeMs + 25;
  const lines: SerialLine[] = [makeLine(0, nextUptime, 'tx', `> ${cmd}`)];
  let nextState: SerialSimState = { ...state, uptimeMs: nextUptime };

  if (normalized === 'help' || normalized === '?') {
    lines.push(
      makeLine(
        1,
        nextUptime + 4,
        'info',
        'Commands: status | pins | i2c_scan | read | toggle_actuator | fault_test | clear_fault | reboot'
      )
    );
  } else if (normalized === 'status') {
    lines.push(
      makeLine(
        1,
        nextUptime + 4,
        state.faultActive ? 'warn' : 'info',
        `MCU=${hints.boardName} | Uptime=${(nextUptime / 1000).toFixed(2)}s | V3_3=${(state.rail33Mv / 1000).toFixed(3)}V | Vin=${(state.supplyMv / 1000).toFixed(2)}V | Fault=${state.faultActive ? 'ACTIVE' : 'OK'}`
      )
    );
  } else if (normalized === 'pins') {
    const pinMsg =
      hints.detectedPins.length > 0
        ? `Allocated pins: ${hints.detectedPins.join(', ')}`
        : 'No explicit GPIO pins extracted yet — pin a System Architecture or Circuit table to populate.';
    lines.push(makeLine(1, nextUptime + 4, 'info', pinMsg));
  } else if (normalized === 'i2c_scan') {
    const addrs = hints.i2cAddresses.length > 0 ? hints.i2cAddresses.join(', ') : '0x44 (simulated probe)';
    lines.push(makeLine(1, nextUptime + 6, 'info', `Scanning I2C (100 kHz)... ACK devices: ${addrs}`));
  } else if (normalized === 'read') {
    const tick = generateTelemetryTick(project, nextState);
    lines.push(tick.line);
    nextState = tick.nextState;
  } else if (normalized === 'toggle_actuator') {
    const nextActive = !state.actuatorActive;
    nextState.actuatorActive = nextActive;
    lines.push(
      makeLine(
        1,
        nextUptime + 5,
        nextActive ? 'warn' : 'info',
        `Actuator driver output -> ${nextActive ? 'ENABLED (watch rail drop)' : 'DISABLED (idle)'}`
      )
    );
  } else if (normalized === 'fault_test') {
    nextState.faultActive = true;
    nextState.actuatorActive = false;
    nextState.rail33Mv = 2820;
    lines.push(
      makeLine(
        1,
        nextUptime + 5,
        'error',
        '[INJECTED FAULT] Simulated 5 V rail sag -> V3_3 dropped to 2.82 V. Use "clear_fault" or ask Debugging Agent.'
      )
    );
  } else if (normalized === 'clear_fault') {
    nextState.faultActive = false;
    nextState.rail33Mv = 3302;
    lines.push(makeLine(1, nextUptime + 5, 'info', 'Fault latch cleared; 3.3 V rail nominal (3.302 V).'));
  } else if (normalized === 'reboot') {
    nextState = createInitialSimState(project);
    const bootLines = generateBuildAndBootSequence(project, hints.baudRate);
    lines.push(...bootLines);
    nextState.uptimeMs = bootLines[bootLines.length - 1]?.uptimeMs || 220;
  } else {
    lines.push(
      makeLine(
        1,
        nextUptime + 4,
        'warn',
        `Unknown command "${cmd}". Type "help" for available serial monitor probes.`
      )
    );
  }

  return { lines, nextState };
}
