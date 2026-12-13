import { ExperienceLevel, ProjectContext } from '../types/workspace';

export const PROJECT_CATALOG_CSV_PATH =
  '/assets/aistudio/RoboMentor_AI_400_Projects_1287e044.csv';

export type CatalogBoard = 'Arduino' | 'ESP32' | 'Raspberry Pi' | 'ESP32-CAM';

export interface CatalogProject {
  id: number;
  board: CatalogBoard;
  projectNo: number;
  category: string;
  name: string;
}

export interface CatalogPinMapping {
  pin: string;
  peripheral: string;
  signal: string;
  notes: string;
}

export interface CatalogProjectDetails {
  project: CatalogProject;
  difficulty: ExperienceLevel;
  voltageRail: string;
  estimatedTime: string;
  toolchain: string;
  overview: string;
  keyComponents: string[];
  pinMap: CatalogPinMapping[];
  implementationSteps: string[];
  safetyNote: string;
  suggestedContext: ProjectContext;
  agentPrompt: string;
  virtualLabPresetId?: string;
}

function parseCsvLine(line: string): string[] {
  const fields: string[] = [];
  let current = '';
  let inQuotes = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i];
    if (ch === '"') {
      if (inQuotes && line[i + 1] === '"') {
        current += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === ',' && !inQuotes) {
      fields.push(current.trim());
      current = '';
    } else {
      current += ch;
    }
  }
  fields.push(current.trim());
  return fields;
}

function normalizeBoard(raw: string): CatalogBoard {
  const cleaned = raw.trim();
  if (cleaned === 'ESP32') return 'ESP32';
  if (cleaned === 'Raspberry Pi') return 'Raspberry Pi';
  if (cleaned === 'ESP32-CAM') return 'ESP32-CAM';
  return 'Arduino';
}

export function parseProjectCatalogCsv(csvText: string): CatalogProject[] {
  const cleaned = csvText.replace(/^\uFEFF/, '');
  const lines = cleaned.split(/\r?\n/).filter((l) => l.trim().length > 0);
  if (lines.length === 0) return [];

  const projects: CatalogProject[] = [];
  for (let i = 0; i < lines.length; i++) {
    const cols = parseCsvLine(lines[i]);
    if (cols.length < 5) continue;
    const id = Number(cols[0]);
    const projectNo = Number(cols[2]);
    if (!Number.isFinite(id) || !Number.isFinite(projectNo)) {
      // Skip header row
      continue;
    }
    projects.push({
      id,
      board: normalizeBoard(cols[1]),
      projectNo,
      category: cols[3],
      name: cols[4],
    });
  }

  return projects.sort((a, b) => a.id - b.id);
}

export function getCatalogProjectHash(projectId: number): string {
  return `#catalog-project-${projectId}`;
}

export function parseCatalogProjectHash(hash: string): number | null {
  const match = /^#?catalog-project-(\d+)$/i.exec(hash.trim());
  if (!match) return null;
  const id = Number(match[1]);
  return Number.isInteger(id) && id > 0 ? id : null;
}

interface BoardProfile {
  boardName: string;
  voltageRail: string;
  powerSource: string;
  toolchain: string;
  safetyNote: string;
}

const BOARD_PROFILES: Record<CatalogBoard, BoardProfile> = {
  Arduino: {
    boardName: 'Arduino UNO R3 / Nano (ATmega328P)',
    voltageRail: '5V Logic (7–12V barrel / USB 5V)',
    powerSource: 'USB 5V or 7.4V 2S LiPo via VIN/5V buck',
    toolchain: 'Arduino IDE / PlatformIO (avr-gcc)',
    safetyNote:
      'Limit each ATmega328P GPIO pin to 20 mA continuous (40 mA max). Always use 220–330 ohm series resistors on LEDs and external driver rails for motors/relays.',
  },
  ESP32: {
    boardName: 'ESP32-WROOM-32 DevKitC (Dual-Core Wi-Fi/BLE)',
    voltageRail: '3.3V Logic (5V USB VIN -> AMS1117 3.3V)',
    powerSource: '5V USB-C / 3.7V LiPo + 3.3V LDO (>=600 mA peak for Wi-Fi)',
    toolchain: 'Arduino-ESP32 / ESP-IDF / PlatformIO',
    safetyNote:
      'ESP32 GPIOs are strictly 3.3V tolerant—never connect 5V sensor outputs (like HC-SR04 ECHO) directly without a 1k/2k resistor divider. Avoid strapping pins GPIO0, GPIO2, GPIO12, and GPIO15 for heavy loads.',
  },
  'Raspberry Pi': {
    boardName: 'Raspberry Pi 4 / 5 (40-Pin BCM GPIO, Linux)',
    voltageRail: '3.3V Logic (5V 3A–5A USB-C Power Supply)',
    powerSource: '5V 3A+ USB-C PSU (separate 6–12V rail for motors/servos)',
    toolchain: 'Python 3 (gpiozero / RPi.GPIO / OpenCV / ROS 2)',
    safetyNote:
      'Raspberry Pi GPIO pins are unbuffered 3.3V CMOS (16 mA max per pin, ~50 mA total). Use level shifters for 5V devices and external motor drivers or opto-isolated relays.',
  },
  'ESP32-CAM': {
    boardName: 'AI-Thinker ESP32-CAM (OV2640 + microSD)',
    voltageRail: '3.3V Logic / 5V Stable Supply (>=2A recommended)',
    powerSource: 'Dedicated 5V >=2A regulated PSU + FTDI USB-UART adapter',
    toolchain: 'Arduino-ESP32 / ESP-IDF (esp_camera)',
    safetyNote:
      'Camera pins occupy GPIO0, GPIO5, GPIO18–27, GPIO32, GPIO34–39. Connect GPIO0 to GND only during flashing, then disconnect and reset to boot; weak USB power causes brownout resets.',
  },
};

interface HardwareKeywordMatch {
  components: string[];
  pinMap: (board: CatalogBoard) => CatalogPinMapping[];
  presetId?: string;
}

function inferHardwareForProject(project: CatalogProject): {
  components: string[];
  pinMap: CatalogPinMapping[];
  presetId?: string;
} {
  const title = project.name.toLowerCase();
  const cat = project.category.toLowerCase();
  const b = project.board;
  const components = new Set<string>();
  const pinMap: CatalogPinMapping[] = [];
  let presetId: string | undefined;

  components.add(BOARD_PROFILES[b].boardName);

  const addPin = (pin: string, peripheral: string, signal: string, notes: string) => {
    if (!pinMap.some((p) => p.pin === pin && p.peripheral === peripheral)) {
      pinMap.push({ pin, peripheral, signal, notes });
    }
  };

  const isPi = b === 'Raspberry Pi';
  const isEsp32 = b === 'ESP32';
  const isCam = b === 'ESP32-CAM';
  const isArduinoOrEsp32 = (board: CatalogBoard) =>
    board === 'Arduino' || board === 'ESP32';

  // Camera specifics for ESP32-CAM or camera projects
  if (isCam || title.includes('camera') || title.includes('vision') || title.includes('face') || title.includes('qr') || title.includes('barcode')) {
    if (isCam) {
      components.add('OV2640 2MP Camera Module (onboard)');
      components.add('FT232RL USB-to-TTL Programmer (3.3V/5V)');
      components.add('microSD Card (FAT32, optional frame logging)');
      addPin('U0TXD / U0RXD (GPIO1 / GPIO3)', 'FTDI USB-UART', 'UART TX/RX (115200 baud)', 'Cross TX->RX & RX->TX during flash & serial monitor');
      addPin('GPIO0', 'Programming Jumper', 'Flash Boot Select', 'Tie to GND while uploading; leave floating to run');
      addPin('GPIO4', 'Onboard Flash LED', 'PWM / Illumination', 'Shared with SD data line in 4-bit mode');
    } else if (isPi) {
      components.add('Raspberry Pi Camera Module v2 / USB Webcam');
      components.add('OpenCV / Picamera2 Python Runtime');
      addPin('CSI Ribbon Port / USB 3.0', 'Camera Sensor', 'MIPI CSI-2 / UVC Video', 'Enable camera interface via raspi-config');
    } else {
      components.add('OV2640 / ESP32-CAM Co-Processor Module');
      addPin('GPIO16 / GPIO17', 'Camera / UART Bridge', 'RX2 / TX2 Frame Link', '3.3V UART or Wi-Fi MJPEG stream');
    }
  }

  // Ultrasonic / Radar / Dustbin / Parking / Water level
  if (
    title.includes('ultrasonic') ||
    title.includes('obstacle') ||
    title.includes('radar') ||
    title.includes('dustbin') ||
    title.includes('parking') ||
    title.includes('distance')
  ) {
    components.add('HC-SR04 Ultrasonic Distance Sensor');
    if (isArduinoOrEsp32(b)) presetId = 'obstacle-robot';
    if (b === 'Arduino') {
      addPin('D9 / D10', 'HC-SR04 Ultrasonic', 'TRIG / ECHO', '10 us trigger pulse; measure echo with pulseIn()');
    } else if (isEsp32) {
      addPin('GPIO5 / GPIO18', 'HC-SR04 Ultrasonic', 'TRIG / ECHO (via 1k/2k divider)', 'Divider drops 5V ECHO safely to 3.3V');
    } else if (isPi) {
      addPin('GPIO23 / GPIO24 (Pins 16, 18)', 'HC-SR04 Ultrasonic', 'TRIG / ECHO (via voltage divider)', 'Step 5V ECHO down to 3.3V before GPIO24');
    } else {
      addPin('GPIO12 / GPIO13', 'HC-SR04 Ultrasonic', 'TRIG / ECHO (level shifted)', 'Keep free of SD card 1-bit conflicts');
    }
  }

  // Robotics, cars, motors, arms, conveyor, CNC, 3D printer, balancing
  if (
    title.includes('robot') ||
    title.includes('car') ||
    title.includes('rover') ||
    title.includes('motor') ||
    title.includes('cnc') ||
    title.includes('printer') ||
    title.includes('conveyor') ||
    title.includes('sorting') ||
    title.includes('fan')
  ) {
    components.add('L298N / TB6612FNG Dual H-Bridge Motor Driver');
    components.add('2x DC Gear Motors + Wheels / Chassis + 7.4V Battery Pack');
    if (isArduinoOrEsp32(b) && !presetId) presetId = 'obstacle-robot';
    if (b === 'Arduino') {
      addPin('D5, D6 (PWM) & D2, D3, D4, D7', 'L298N Motor Driver', 'ENA/ENB + IN1..IN4', 'Common GND between 7.4V motor pack and Arduino');
    } else if (isEsp32) {
      addPin('GPIO25, GPIO26, GPIO27, GPIO14', 'L298N Motor Driver', 'IN1..IN4 + LEDC PWM', 'Use dedicated 6–9V supply for VMOT');
    } else if (isPi) {
      addPin('GPIO17, GPIO27, GPIO22, GPIO23', 'L298N Motor Driver', 'IN1..IN4 + Hardware PWM', 'Never power DC motors from Pi 5V header');
    } else {
      addPin('GPIO12, GPIO13, GPIO14, GPIO15', 'Motor Driver Bridge', '4-Bit Direction + PWM', 'External 6–9V motor battery + shared GND');
    }
  }

  if (title.includes('servo') || title.includes('arm') || title.includes('hand') || title.includes('pick and place') || title.includes('door') || title.includes('dustbin') || title.includes('solar') || title.includes('feeder') || title.includes('curtain') || title.includes('radar') || title.includes('sorting') || title.includes('lock')) {
    components.add('SG90 / MG996R Servo Motor(s) + External 5V 2A Servo BEC');
    if (b === 'Arduino') {
      addPin('D11 (PWM)', 'Servo Actuator', '50 Hz PWM Signal', 'Power servo VCC from external 5V rail, share GND');
    } else if (isEsp32) {
      addPin('GPIO13', 'Servo Actuator', '50 Hz LEDC PWM', 'Use ESP32Servo library with external 5V supply');
    } else if (isPi) {
      addPin('GPIO18 (Pin 12)', 'Servo Actuator', 'Hardware PWM (pigpio)', 'Software PWM jitters servos; use pigpio');
    } else {
      addPin('GPIO16', 'Servo Actuator', '50 Hz PWM Control', 'External 5V supply required to avoid brownout');
    }
  }

  // Temperature / Humidity / Weather / Greenhouse / Aquarium
  if (
    title.includes('temperature') ||
    title.includes('humidity') ||
    title.includes('weather') ||
    title.includes('greenhouse') ||
    title.includes('aquarium') ||
    title.includes('thermometer')
  ) {
    components.add('DHT22 / BME280 Temperature & Humidity Sensor');
    if (isArduinoOrEsp32(b) && !presetId) presetId = 'esp32-env-monitor';
    if (b === 'Arduino') {
      addPin('D4 (or A4/A5 I2C)', 'DHT22 / BME280', '1-Wire Data / I2C SDA-SCL', 'Add 4.7k–10k pull-up resistor on DHT DATA');
    } else if (isEsp32) {
      addPin('GPIO21 / GPIO22 (or GPIO4)', 'BME280 / DHT22', 'I2C SDA/SCL / 1-Wire', 'Native 3.3V pull-ups to 3V3 rail');
    } else if (isPi) {
      addPin('GPIO2 / GPIO3 (Pins 3, 5)', 'BME280 / DHT22', 'I2C1 SDA/SCL / 1-Wire', 'Enable I2C in raspi-config');
    } else {
      addPin('GPIO14', 'DHT22 / DS18B20', '1-Wire Sensor Bus', 'Avoid SD card conflict pins if logging locally');
    }
  }

  // OLED / LCD / Clock / Display / Kiosk / Mirror / Dashboard
  if (
    title.includes('oled') ||
    title.includes('lcd') ||
    title.includes('display') ||
    title.includes('clock') ||
    title.includes('stopwatch') ||
    title.includes('counter') ||
    title.includes('piano') ||
    title.includes('dice') ||
    title.includes('kiosk') ||
    title.includes('mirror') ||
    title.includes('dashboard') ||
    cat.includes('display')
  ) {
    components.add('0.96" SSD1306 I2C OLED (128x64) or 16x2 I2C LCD (0x27/0x3C)');
    if (b === 'Arduino') {
      addPin('A4 / A5', 'I2C Display (0x3C / 0x27)', 'SDA / SCL', '4.7k pull-ups to 5V; scan address before init');
    } else if (isEsp32) {
      addPin('GPIO21 / GPIO22', 'SSD1306 I2C OLED', 'SDA / SCL (3.3V)', 'Runs cleanly at 400 kHz Fast I2C');
    } else if (isPi) {
      addPin('GPIO2 / GPIO3 (or HDMI)', 'I2C OLED / Display', 'I2C1 SDA / SCL', 'Use luma.oled or web dashboard over HDMI');
    } else {
      addPin('GPIO14 / GPIO15', 'Software I2C Display', 'SDA / SCL', 'Alt I2C pins when camera takes GPIO21/22');
    }
  }

  // RFID / Attendance / Locker / Access
  if (title.includes('rfid') || title.includes('locker') || title.includes('attendance')) {
    components.add('MFRC522 13.56 MHz RFID Reader + Key Fobs (3.3V SPI)');
    if (b === 'Arduino') {
      addPin('D10 (SS), D11 (MOSI), D12 (MISO), D13 (SCK), D9 (RST)', 'MFRC522 RFID', 'SPI Bus (3.3V VCC!)', 'Power MFRC522 from 3.3V pin—never 5V');
    } else if (isEsp32) {
      addPin('GPIO5 (SS), GPIO23, GPIO19, GPIO18, GPIO22 (RST)', 'MFRC522 RFID', 'VSPI Bus (3.3V)', 'Native 3.3V SPI match');
    } else if (isPi) {
      addPin('GPIO8 (CE0), GPIO10, GPIO9, GPIO11, GPIO25 (RST)', 'MFRC522 RFID', 'SPI0 Bus', 'Enable SPI interface in raspi-config');
    }
  }

  // Gas / Smoke / Air Quality / Soil / Rain / Moisture / Water
  if (
    title.includes('gas') ||
    title.includes('smoke') ||
    title.includes('air quality') ||
    title.includes('soil') ||
    title.includes('rain') ||
    title.includes('water') ||
    title.includes('plant') ||
    title.includes('irrigation') ||
    title.includes('flame') ||
    title.includes('light') ||
    title.includes('street light')
  ) {
    if (title.includes('gas') || title.includes('smoke') || title.includes('air')) {
      components.add('MQ-2 / MQ-135 Gas & Air Quality Sensor Module');
    }
    if (title.includes('soil') || title.includes('plant') || title.includes('irrigation')) {
      components.add('Capacitive Soil Moisture Sensor v1.2 + 5V Mini Submersible Pump');
    }
    if (title.includes('light') || title.includes('solar') || title.includes('street')) {
      components.add('LDR Photoresistor + 10k Voltage Divider (or BH1750 Lux Sensor)');
    }
    if (title.includes('rain') || title.includes('water')) {
      components.add('Raindrop / Water Level Sensor Board');
    }
    if (title.includes('flame')) {
      components.add('IR Flame Detection Sensor Module');
    }

    if (b === 'Arduino') {
      addPin('A0 / A1 + D8', 'Analog/Digital Environmental Sensor', 'ADC (0–5V) + Trigger', '10-bit ADC 0..1023; calibrate dry/wet thresholds');
    } else if (isEsp32) {
      addPin('GPIO34 / GPIO35 (ADC1)', 'Analog Sensor Input', '12-bit ADC1', 'Always pick ADC1 (GPIO32–39) when Wi-Fi is active; ADC2 conflicts with Wi-Fi');
    } else if (isPi) {
      addPin('SPI0 + MCP3008 ADC (or Digital DO)', 'Sensor Interface', '10-bit External ADC / Digital IN', 'Raspberry Pi has no built-in analog ADC pins');
    } else {
      addPin('GPIO12 / GPIO13', 'Digital Threshold / Relay', 'Sensor Input + Actuator', 'Use digital comparator output DO at 3.3V');
    }
  }

  // Bluetooth / Wi-Fi / IoT / MQTT / Telegram / GPS / Gesture / Voice
  if (title.includes('bluetooth') || title.includes('ble') || title.includes('smartphone')) {
    components.add(b === 'Arduino' ? 'HC-05 / HM-10 Bluetooth UART Module' : 'Onboard Dual-Mode BLE/Bluetooth Radio');
    if (b === 'Arduino') {
      addPin('D2 / D3 (SoftwareSerial)', 'HC-05 Bluetooth', 'TX / RX (3.3V RX divider)', 'Use 1k/2k divider on Arduino TX -> HC-05 RX');
    }
  }
  if (title.includes('gps')) {
    components.add('NEO-6M GPS UART Module + Ceramic Patch Antenna');
    if (b === 'Arduino') {
      addPin('D4 / D3', 'NEO-6M GPS', 'UART 9600 baud (NMEA)', 'Place antenna with clear sky view');
    } else if (isEsp32) {
      addPin('GPIO16 / GPIO17', 'NEO-6M GPS', 'Hardware UART2', 'Hardware Serial2 avoids SoftwareSerial jitter');
    } else if (isPi) {
      addPin('GPIO14 / GPIO15 (Pins 8, 10)', 'NEO-6M GPS', 'UART /dev/serial0', 'Disable serial login console in raspi-config');
    }
  }
  if (title.includes('gesture') || title.includes('balancing') || title.includes('pose')) {
    components.add('MPU6050 6-Axis Accelerometer & Gyroscope (I2C 0x68)');
    if (b === 'Arduino') addPin('A4 / A5', 'MPU6050 IMU', 'I2C SDA / SCL', 'Mount rigidly near chassis center of mass');
    if (isEsp32) addPin('GPIO21 / GPIO22', 'MPU6050 IMU', 'I2C SDA / SCL', 'Use DMP or complementary filter at >=100 Hz');
  }
  if (title.includes('relay') || title.includes('home automation') || title.includes('fan') || title.includes('pump') || title.includes('room light') || title.includes('switch')) {
    components.add('Opto-Isolated Relay Module (5V / 3.3V Low-Level Trigger)');
    if (b === 'Arduino') addPin('D8', 'Opto-Isolated Relay', 'Active-Low Control', 'Keep high-voltage loads isolated; test with low-voltage load first');
    if (isEsp32) addPin('GPIO26', 'Relay Driver Stage', '3.3V Control Output', 'Use transistor/opto driver so coil current never loads GPIO');
  }
  if (title.includes('line following') || title.includes('ir ') || title.includes('maze')) {
    components.add('IR Line/Obstacle Array Sensor Modules (Digital + Analog)');
    if (b === 'Arduino') addPin('D8, D9 (or A0..A4)', 'IR Sensor Array', 'Reflectance Digital/Analog', 'Tune trimmer pots 1 cm above surface');
    if (isEsp32) addPin('GPIO32, GPIO33', 'IR Sensor Array', '3.3V Sensor Inputs', 'Power IR boards from 3.3V for safe logic levels');
  }

  // LEDs / Buzzer / Button fallbacks so every single project has concrete hardware & pins
  if (
    title.includes('led') ||
    title.includes('traffic') ||
    title.includes('police') ||
    title.includes('rgb') ||
    title.includes('ws2812') ||
    title.includes('piano') ||
    title.includes('simon') ||
    title.includes('buzzer') ||
    title.includes('alarm') ||
    title.includes('doorbell') ||
    title.includes('quiz') ||
    title.includes('reaction') ||
    pinMap.length <= 1
  ) {
    if (title.includes('ws2812')) {
      components.add('WS2812B Addressable RGB LED Strip + 330 ohm Data Resistor + 1000 uF Cap');
    } else if (title.includes('rgb')) {
      components.add('Common-Cathode RGB LED + 3x 220 ohm Resistors');
    } else if (title.includes('7-segment')) {
      components.add('Common-Cathode 7-Segment Display + 7x 220 ohm Current-Limiting Resistors');
    } else {
      components.add('High-Brightness Indicator LED(s) + 220 ohm Resistors + Active Piezo Buzzer');
    }
    if (title.includes('button') || title.includes('touch') || title.includes('quiz') || title.includes('reaction') || title.includes('piano') || title.includes('password')) {
      components.add('Tactile Pushbuttons / Keypad / TTP223 Touch Sensor');
    }

    if (b === 'Arduino') {
      addPin('D13 / D11 / D10', 'LED / Output Indicator', 'Digital / PWM via 220 ohm', 'Series resistor prevents overcurrent on GPIO');
      addPin('D2 / D3', 'Button / Sensor Input', 'INPUT_PULLUP / Interrupt', 'Wire button to GND with internal pull-up');
      if (title.includes('buzzer') || title.includes('alarm') || title.includes('piano') || title.includes('quiz')) {
        addPin('D8', 'Piezo Buzzer', 'tone() Square Wave', 'Drive through 100 ohm resistor or NPN transistor');
      }
    } else if (isEsp32) {
      addPin('GPIO2 / GPIO4 / GPIO16', 'LED / PWM Indicator', '3.3V Output via 220 ohm', 'Use ledcWrite() for smooth dimming');
      addPin('GPIO15 / GPIO27', 'Button / Touch Input', 'Capacitive Touch / INPUT_PULLUP', 'ESP32 hardware touch pins support touchRead()');
    } else if (isPi) {
      addPin('GPIO17 / GPIO27 (Pins 11, 13)', 'LED / Indicator Array', '3.3V Output via 330 ohm', 'Use gpiozero LED / PWMLED classes');
      addPin('GPIO18 / GPIO22 (Pins 12, 15)', 'Button / Buzzer', 'Digital I/O', 'Debounce button events in Python');
    } else {
      addPin('GPIO4 / GPIO33', 'Flash LED / Status LED', 'Onboard Indicators', 'GPIO33 is active-low red status LED on AI-Thinker board');
    }
  }

  components.add('Breadboard, Male-Female Jumper Wires, 100 nF Decoupling Capacitor');

  return {
    components: Array.from(components),
    pinMap,
    presetId,
  };
}

function inferDifficulty(project: CatalogProject): {
  difficulty: ExperienceLevel;
  estimatedTime: string;
} {
  const cat = project.category.toLowerCase();
  const title = project.name.toLowerCase();

  if (
    cat.includes('advanced') ||
    title.includes('pid') ||
    title.includes('self-balancing') ||
    title.includes('self balancing') ||
    title.includes('ros 2') ||
    title.includes('cnc') ||
    title.includes('3d printer') ||
    title.includes('mqtt') ||
    title.includes('humanoid') ||
    title.includes('sign language') ||
    title.includes('defect') ||
    title.includes('mapping') ||
    title.includes('maze')
  ) {
    return { difficulty: 'Advanced', estimatedTime: '4–8 hours' };
  }

  if (
    cat.includes('led & basic') ||
    cat.includes('basic python') ||
    project.projectNo <= 15
  ) {
    return { difficulty: 'Beginner', estimatedTime: '45–90 mins' };
  }

  return { difficulty: 'Intermediate', estimatedTime: '2–4 hours' };
}

export function buildCatalogProjectDetails(
  project: CatalogProject
): CatalogProjectDetails {
  const profile = BOARD_PROFILES[project.board];
  const { components, pinMap, presetId } = inferHardwareForProject(project);
  const { difficulty, estimatedTime } = inferDifficulty(project);

  const overview = `Build "${project.name}" on the ${profile.boardName} platform under ${project.category}. This blueprint defines the hardware bill of materials, safe GPIO pin allocations (${profile.voltageRail}), wiring checklist, and firmware bring-up sequence so you can prototype and verify the circuit reliably.`;

  const implementationSteps = [
    `Verify power rails first: ensure ${profile.powerSource} is regulated and share a single common ground (GND) across the ${project.board} and all modules.`,
    `Wire the primary peripherals (${pinMap.map((p) => p.peripheral).slice(0, 3).join(', ')}) on a breadboard following the pin table before applying power.`,
    `Run an electrical rules check on voltage levels (${profile.voltageRail}) and verify current limits on every output pin.`,
    `Flash a minimal bring-up sketch in ${profile.toolchain} to verify sensor readings or actuator motion over serial monitor (115200 baud) before integrating full project logic.`,
  ];

  const suggestedContext: ProjectContext = {
    name: `${project.name} (${project.board})`,
    goal: `Design, wire, and program ${project.name} using ${project.board} (${project.category}).`,
    targetBoards: profile.boardName,
    powerSourceAndRails: profile.powerSource,
    sensorsAndActuators: components.slice(1, 5).join(', '),
    constraints: `${profile.voltageRail}; ${difficulty} build (${estimatedTime})`,
    experienceLevel: difficulty,
    toolchain: profile.toolchain,
  };

  const agentPrompt = `Help me engineer Project #${project.id}: "${project.name}" on ${profile.boardName} (${project.category}).\n\nInclude:\n1. Complete wiring table and safe voltage/current checks\n2. Recommended BOM with exact part values\n3. Complete, ready-to-run starter firmware code with serial debugging output\n4. Step-by-step bench bring-up & troubleshooting checklist.`;

  return {
    project,
    difficulty,
    voltageRail: profile.voltageRail,
    estimatedTime,
    toolchain: profile.toolchain,
    overview,
    keyComponents: components,
    pinMap,
    implementationSteps,
    safetyNote: profile.safetyNote,
    suggestedContext,
    agentPrompt,
    virtualLabPresetId: presetId,
  };
}
