import {
  AssemblyStep,
  buildAssemblyTutorial,
  DEFAULT_WIRE_COLOR_CONFIG,
  resolveConfigurableWireColor,
} from './circuit3DGenerator';
import { runCircuitDiagnostics } from './virtualLabEngine';
import {
  COMPONENT_DEF_MAP,
  PlacedComponent,
  VirtualComponentType,
  VirtualLabWorkspaceState,
  VirtualWire,
} from './virtualLabLibrary';

export type VisionLanguage = 'en' | 'ur-latn';

export interface TrustedPinSpec {
  pinName: string;
  pinFunction: string;
  voltage: string;
  direction: 'power' | 'ground' | 'input' | 'output' | 'bidirectional' | 'bus';
}

export type VisionComponentCategory =
  | 'Microcontroller'
  | 'Motor Driver'
  | 'Sensor'
  | 'Actuator'
  | 'Display'
  | 'Discrete / Passive'
  | 'Power & Prototyping'
  | 'Switching'
  | 'Communication'
  | 'Connector'
  | 'IC / Logic';

export type VerificationStatus =
  | 'verified-catalog'
  | 'verified-saved-db'
  | 'ai-search-grounded'
  | 'ai-knowledge-verify'
  | 'user-confirmed'
  | 'unverified-estimate';

export interface TrustedComponentSpec {
  id: string;
  name: string;
  modelNumber: string;
  category: VisionComponentCategory;
  manufacturer: string;
  operatingVoltage: string;
  logicVoltage: string;
  currentRating?: string;
  electricalSpecs: string;
  externalPowerRequired: boolean;
  externalPowerNote: string;
  virtualLabType: VirtualComponentType | null;
  visuallySimilarVariants: string[];
  requiredLibraries: string[];
  estimatedPricePkr?: number;
  datasheetUrl?: string;
  compatibilityNotes?: string;
  visibleMarkings?: string[];
  isCustomCatalog?: boolean;
  pins: TrustedPinSpec[];
  safetyWarnings: {
    en: string[];
    'ur-latn': string[];
  };
  description: {
    en: string;
    'ur-latn': string;
  };
}

export const TRUSTED_COMPONENT_SPECS: Record<string, TrustedComponentSpec> = {
  'arduino-uno': {
    id: 'arduino-uno',
    name: 'Arduino UNO R3',
    modelNumber: 'ATmega328P / A000066',
    category: 'Microcontroller',
    manufacturer: 'Arduino / Compatible (ATmega328P + ATmega16U2 or CH340)',
    operatingVoltage: '5V regulated (7–12V VIN barrel)',
    logicVoltage: '5V TTL',
    electricalSpecs: '14 Digital I/O (6 PWM: D3,D5,D6,D9,D10,D11), 6 Analog (A0–A5), 20mA max recommended per I/O pin, 500mA USB polyfuse',
    externalPowerRequired: false,
    externalPowerNote: 'Powered via 5V USB-B for logic; use external supply for motors, servos, or relays.',
    virtualLabType: 'arduino-uno',
    visuallySimilarVariants: [
      'Arduino UNO R3 DIP (socketed ATmega328P + ATmega16U2)',
      'Arduino UNO R3 SMD Clone (QFP ATmega328P + CH340G USB chip)',
      'Arduino UNO WiFi R4 (RA4M1 — verify silkscreen before flashing)',
    ],
    requiredLibraries: ['Built-in Arduino Core (AVR)'],
    pins: [
      { pinName: '5V', pinFunction: 'Regulated 5V power output/rail', voltage: '5V', direction: 'power' },
      { pinName: '3.3V', pinFunction: 'Onboard 3.3V LDO output (50mA max)', voltage: '3.3V', direction: 'power' },
      { pinName: 'VIN', pinFunction: 'Unregulated DC input (7–12V)', voltage: '7–12V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'System ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'D0 / RX, D1 / TX', pinFunction: 'Hardware UART Serial', voltage: '5V', direction: 'bus' },
      { pinName: 'D2–D13', pinFunction: 'Digital I/O (~PWM on 3,5,6,9,10,11)', voltage: '5V', direction: 'bidirectional' },
      { pinName: 'A0–A5', pinFunction: '10-bit ADC analog inputs (A4=SDA, A5=SCL)', voltage: '0–5V', direction: 'input' },
      { pinName: 'RESET, AREF', pinFunction: 'Active-LOW Reset & External Analog Reference', voltage: '5V', direction: 'input' },
    ],
    safetyWarnings: {
      en: [
        'Disconnect USB and barrel jack power before inserting or moving jumper wires.',
        'Do not draw more than 20 mA continuous from any GPIO pin; never drive DC motors directly from D0–D13.',
      ],
      'ur-latn': [
        'Wires lagane ya badalne se pehle USB aur battery power zaroor disconnect karein.',
        'Kisi bhi digital pin se 20 mA se zyada current na lein; DC motor ko kabhi seedha Arduino pin se na jodein.',
      ],
    },
    description: {
      en: '5V ATmega328P microcontroller board ideal for beginners, motor controllers, and 5V sensors.',
      'ur-latn': 'Yeh 5V ATmega328P microcontroller board hai jo sensors, LEDs aur motor drivers chalane ke liye istemal hota hai.',
    },
  },
  'arduino-mega': {
    id: 'arduino-mega',
    name: 'Arduino Mega 2560',
    modelNumber: 'ATmega2560 / A000067',
    category: 'Microcontroller',
    manufacturer: 'Arduino / Compatible',
    operatingVoltage: '5V regulated (7–12V VIN)',
    logicVoltage: '5V TTL',
    electricalSpecs: '54 Digital I/O (15 PWM), 16 Analog inputs, 4 Hardware UARTs, 256KB Flash, 8KB SRAM',
    externalPowerRequired: false,
    externalPowerNote: 'USB 5V supports logic; heavy actuators need an external supply with common GND.',
    virtualLabType: 'arduino-mega',
    visuallySimilarVariants: ['Arduino Mega 2560 R3 (16U2)', 'Mega 2560 CH340 Pro Compact', 'Arduino Due (3.3V ARM — NOT 5V tolerant!)'],
    requiredLibraries: ['Built-in Arduino Core (AVR Mega)'],
    pins: [
      { pinName: '5V / 3.3V / VIN', pinFunction: 'Power rails', voltage: '5V / 3.3V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Common Ground', voltage: '0V', direction: 'ground' },
      { pinName: 'D2–D13, D44–D46', pinFunction: 'PWM & Digital I/O', voltage: '5V', direction: 'bidirectional' },
      { pinName: 'D20 (SDA), D21 (SCL)', pinFunction: 'Hardware I2C Bus', voltage: '5V', direction: 'bus' },
      { pinName: 'TX1/RX1 (18/19)', pinFunction: 'Hardware Serial1–Serial3', voltage: '5V', direction: 'bus' },
      { pinName: 'A0–A15', pinFunction: '16 Analog ADC channels', voltage: '0–5V', direction: 'input' },
    ],
    safetyWarnings: {
      en: [
        'Confirm board silkscreen says Mega 2560 (5V) and NOT Arduino Due (3.3V only).',
        'Always turn off power before wiring expansion shields or motor drivers.',
      ],
      'ur-latn': [
        'Board par confirm karein ke yeh Mega 2560 (5V) hai, Arduino Due (3.3V) nahi.',
        'Wiring change karne se pehle power supply hamesha band rakhein.',
      ],
    },
    description: {
      en: 'Expanded 5V ATmega2560 board for multi-axis robotics, 3D printers, and multi-UART sensor arrays.',
      'ur-latn': 'Zyada pins aur multiple serial ports wala 5V board jo baray robotics projects ke liye best hai.',
    },
  },
  'arduino-nano': {
    id: 'arduino-nano',
    name: 'Arduino Nano',
    modelNumber: 'ATmega328P Nano V3',
    category: 'Microcontroller',
    manufacturer: 'Arduino / Compatible (FT232RL or CH340)',
    operatingVoltage: '5V (VIN 7–12V)',
    logicVoltage: '5V TTL',
    electricalSpecs: '14 Digital I/O (6 PWM), 8 Analog inputs (A0–A7; A6/A7 are analog-input only)',
    externalPowerRequired: false,
    externalPowerNote: 'Breadboard-mountable 5V controller; keep motors on separate power.',
    virtualLabType: 'arduino-nano',
    visuallySimilarVariants: ['Arduino Nano V3 (ATmega328P 5V)', 'Arduino Nano Every (ATmega4809)', 'Arduino Nano 33 IoT/BLE (3.3V only!)'],
    requiredLibraries: ['Built-in Arduino Core (AVR)'],
    pins: [
      { pinName: '5V / 3V3 / VIN', pinFunction: 'Power rails', voltage: '5V / 3.3V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'D2–D13', pinFunction: 'Digital I/O & PWM (D3,D5,D6,D9,D10,D11)', voltage: '5V', direction: 'bidirectional' },
      { pinName: 'A0–A5, A6–A7', pinFunction: 'ADC Inputs (A4=SDA, A5=SCL; A6/A7 analog only)', voltage: '0–5V', direction: 'input' },
    ],
    safetyWarnings: {
      en: [
        'Nano 33 series boards are strictly 3.3V—verify silkscreen before applying 5V to I/O.',
        'Disconnect USB before seating or removing the Nano from a breadboard.',
      ],
      'ur-latn': [
        'Check karein ke yeh Nano V3 (5V) hai; Nano 33 sirf 3.3V support karta hai.',
        'Breadboard mein lagane ya nikalne se pehle USB cable disconnect karein.',
      ],
    },
    description: {
      en: 'Compact breadboard-friendly ATmega328P 5V board with identical core capability to the UNO.',
      'ur-latn': 'Chota breadboard-friendly 5V Arduino board jo UNO ki tarah kaam karta hai lekin kam jagah leta hai.',
    },
  },
  'esp32-devkit': {
    id: 'esp32-devkit',
    name: 'ESP32 DevKit V1',
    modelNumber: 'ESP-WROOM-32',
    category: 'Microcontroller',
    manufacturer: 'Espressif Systems / Generic DevKit',
    operatingVoltage: '3.3V logic (5V USB / VIN input)',
    logicVoltage: '3.3V CMOS (NOT 5V tolerant)',
    electricalSpecs: 'Dual-core 240MHz Xtensa, Wi-Fi + BLE, 12-bit ADC, hardware I2C/SPI/PWM; GPIOs max 3.3V / ~12–20mA',
    externalPowerRequired: false,
    externalPowerNote: 'Wi-Fi TX bursts draw up to ~500mA; use quality USB cable or 5V 1A+ supply on VIN.',
    virtualLabType: 'esp32-devkit',
    visuallySimilarVariants: [
      'ESP32 DevKit V1 (30-pin)',
      'ESP32 DevKitC (38-pin)',
      'ESP32-S3 DevKitC (dual USB-C — different GPIO pinout)',
      'ESP8266 NodeMCU v2/v3 (single-core)',
    ],
    requiredLibraries: ['ESP32 Arduino Core (WiFi.h / Wire.h)'],
    pins: [
      { pinName: '3V3', pinFunction: 'Regulated 3.3V output rail', voltage: '3.3V', direction: 'power' },
      { pinName: 'VIN (5V)', pinFunction: '5V regulated board input', voltage: '5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'System Ground', voltage: '0V', direction: 'ground' },
      { pinName: 'EN', pinFunction: 'Chip Enable / Reset (Active LOW)', voltage: '3.3V', direction: 'input' },
      { pinName: 'GPIO21 (SDA), GPIO22 (SCL)', pinFunction: 'Default I2C Bus', voltage: '3.3V', direction: 'bus' },
      { pinName: 'GPIO34, GPIO35, VP, VN', pinFunction: 'Input-only ADC1 pins (no internal pull-up)', voltage: '0–3.3V', direction: 'input' },
      { pinName: 'GPIO4, 13, 18, 19, 23, 25–27, 32, 33', pinFunction: 'Safe 3.3V GPIO / PWM / SPI pins', voltage: '3.3V', direction: 'bidirectional' },
      { pinName: 'GPIO0, GPIO2, GPIO5, GPIO12, GPIO15', pinFunction: 'Boot strapping pins (avoid pulling wrong level at boot)', voltage: '3.3V', direction: 'bidirectional' },
    ],
    safetyWarnings: {
      en: [
        'ESP32 GPIOs are strictly 3.3V — never connect a 5V ECHO/TX signal without a level shifter or voltage divider.',
        'Avoid driving GPIO12 HIGH at boot (causes flash voltage mismatch) and remember GPIO34/35/36/39 are input-only.',
      ],
      'ur-latn': [
        'ESP32 ki pins sirf 3.3V hain — 5V sensor signal direct na lagayein, voltage divider ya level shifter use karein.',
        'Boot pins (GPIO0, GPIO12) aur input-only pins (GPIO34, GPIO35) ka dhyan rakhein.',
      ],
    },
    description: {
      en: 'Dual-core 3.3V Wi-Fi & Bluetooth microcontroller ideal for IoT nodes, telemetry, and wireless robotics.',
      'ur-latn': 'Built-in Wi-Fi aur Bluetooth wala tez 3.3V microcontroller jo IoT aur smart robotics ke liye best hai.',
    },
  },
  'esp32-cam': {
    id: 'esp32-cam',
    name: 'ESP32-CAM AI-Thinker',
    modelNumber: 'ESP32-S + OV2640',
    category: 'Microcontroller',
    manufacturer: 'AI-Thinker',
    operatingVoltage: '5V on 5V pin (3.3V internal logic)',
    logicVoltage: '3.3V CMOS',
    electricalSpecs: 'OV2640 2MP Camera, microSD slot, Flash LED on GPIO4; requires stable 5V >= 1A to prevent brownouts',
    externalPowerRequired: true,
    externalPowerNote: 'Requires clean 5V (>=1A) on 5V/GND; USB-TTL 3.3V pins often cause brownout resets.',
    virtualLabType: 'esp32-cam',
    visuallySimilarVariants: ['AI-Thinker ESP32-CAM', 'ESP32-CAM-MB (with USB base)', 'ESP32-S3-EYE / Xiao Sense'],
    requiredLibraries: ['esp_camera.h', 'WiFi.h'],
    pins: [
      { pinName: '5V', pinFunction: 'Primary 5V power input (>=1A recommended)', voltage: '5V', direction: 'power' },
      { pinName: '3V3', pinFunction: '3.3V rail (output or clean input)', voltage: '3.3V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'System Ground', voltage: '0V', direction: 'ground' },
      { pinName: 'U0TXD (GPIO1) / U0RXD (GPIO3)', pinFunction: 'FTDI programming UART', voltage: '3.3V', direction: 'bus' },
      { pinName: 'IO0 (GPIO0)', pinFunction: 'Bridge to GND only while uploading firmware', voltage: '3.3V', direction: 'input' },
      { pinName: 'IO4, IO12–IO15', pinFunction: 'Camera flash LED (IO4) & SD/spare GPIOs', voltage: '3.3V', direction: 'bidirectional' },
    ],
    safetyWarnings: {
      en: [
        'Use a 3.3V UART-to-USB programmer; 5V TX from an adapter can damage GPIO3 (U0RXD).',
        'Remove the IO0-to-GND jumper and press RESET after uploading code.',
      ],
      'ur-latn': [
        'Program karne ke liye 3.3V FTDI adapter use karein aur flash karte waqt IO0 ko GND se jodein.',
        'Kamzor power supply se brownout error aata hai, isliye kam az kam 5V 1A supply dein.',
      ],
    },
    description: {
      en: 'Compact Wi-Fi camera board with OV2640 sensor for wireless video streaming and vision bots.',
      'ur-latn': 'Camera aur Wi-Fi wala compact 3.3V board jo live video streaming aur smart vision projects ke liye hai.',
    },
  },
  'raspberry-pi': {
    id: 'raspberry-pi',
    name: 'Raspberry Pi (40-Pin GPIO SBC)',
    modelNumber: 'Raspberry Pi 3B+ / 4B / 5',
    category: 'Microcontroller',
    manufacturer: 'Raspberry Pi Ltd',
    operatingVoltage: '5V USB-C / 3A+ PSU (3.3V GPIO)',
    logicVoltage: '3.3V CMOS (NO 5V tolerance)',
    electricalSpecs: '40-pin GPIO header, hardware I2C (GPIO2/3), SPI, UART, ~16mA max per GPIO, 50mA total GPIO bank limit',
    externalPowerRequired: true,
    externalPowerNote: 'Requires dedicated 5V 3A–5A PSU; never back-power via unregulated motor rails.',
    virtualLabType: 'raspberry-pi',
    visuallySimilarVariants: ['Raspberry Pi 4 Model B', 'Raspberry Pi 5', 'Raspberry Pi 3B+', 'Raspberry Pi Zero 2 W'],
    requiredLibraries: ['gpiozero / RPi.GPIO (Python)', 'smbus2 (I2C)'],
    pins: [
      { pinName: 'Pin 2 & 4 (5V)', pinFunction: '5V rail directly from USB-C input', voltage: '5V', direction: 'power' },
      { pinName: 'Pin 1 & 17 (3.3V)', pinFunction: 'Regulated 3.3V rail', voltage: '3.3V', direction: 'power' },
      { pinName: 'Pin 6, 9, 14, 20, 25, 30, 34, 39', pinFunction: 'Ground (GND)', voltage: '0V', direction: 'ground' },
      { pinName: 'GPIO2 (SDA), GPIO3 (SCL)', pinFunction: 'Hardware I2C1 (1.8kΩ onboard pull-up)', voltage: '3.3V', direction: 'bus' },
      { pinName: 'GPIO14 (TXD), GPIO15 (RXD)', pinFunction: 'Hardware UART', voltage: '3.3V', direction: 'bus' },
      { pinName: 'GPIO17, 18(PWM), 22, 23, 24, 27', pinFunction: 'General 3.3V GPIO', voltage: '3.3V', direction: 'bidirectional' },
    ],
    safetyWarnings: {
      en: [
        'Raspberry Pi GPIOs have NO 5V protection and NO onboard ADC; applying 5V permanently damages the SoC.',
        'Shut down Linux cleanly before cutting power or changing jumper wires.',
      ],
      'ur-latn': [
        'Raspberry Pi ki GPIO pins sirf 3.3V hain — 5V lagne se processor kharab ho sakta hai.',
        'Wires badalne se pehle Raspberry Pi ko properly shutdown karein.',
      ],
    },
    description: {
      en: 'Single-board computer running Linux for computer vision, robotics autonomy, and high-level control.',
      'ur-latn': 'Linux chalane wala mukammal mini-computer jo vision, AI aur advanced robotics ke liye istemal hota hai.',
    },
  },
  'l298n-driver': {
    id: 'l298n-driver',
    name: 'L298N Dual H-Bridge Motor Driver',
    modelNumber: 'L298N',
    category: 'Motor Driver',
    manufacturer: 'STMicroelectronics / Breakout Module',
    operatingVoltage: 'Motor VMS: 5V–35V (recommended 7–12V); Logic VSS: 5V',
    logicVoltage: '5V TTL (accepts 3.3V HIGH >= 2.3V)',
    electricalSpecs: 'Dual H-Bridge, 2A peak per channel (~1.2A continuous), ~1.8V–2.4V internal voltage drop across drivers',
    externalPowerRequired: true,
    externalPowerNote: 'Requires external 7.4V–12V battery pack on VMS/12V screw terminal + Common GND to Arduino!',
    virtualLabType: 'l298n-driver',
    visuallySimilarVariants: [
      'Red L298N Dual H-Bridge Module (with 78M05 5V regulator jumper)',
      'L298N Mini (no heatsink — lower current capacity)',
      'TB6612FNG (MOSFET driver, much lower voltage drop)',
    ],
    requiredLibraries: ['None (Standard digitalWrite / analogWrite)'],
    pins: [
      { pinName: '12V / VMS', pinFunction: 'External Motor Battery (+) input (7–12V)', voltage: '7–35V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Common Ground (MUST connect to BOTH battery- and Arduino GND)', voltage: '0V', direction: 'ground' },
      { pinName: '5V', pinFunction: '5V logic rail (remove 5V-EN jumper if VMS > 12V)', voltage: '5V', direction: 'power' },
      { pinName: 'ENA / ENB', pinFunction: 'PWM speed control for Motor A / B (remove jumper for PWM)', voltage: '5V PWM', direction: 'input' },
      { pinName: 'IN1, IN2', pinFunction: 'Direction control for Motor A (OUT1/OUT2)', voltage: '5V TTL', direction: 'input' },
      { pinName: 'IN3, IN4', pinFunction: 'Direction control for Motor B (OUT3/OUT4)', voltage: '5V TTL', direction: 'input' },
      { pinName: 'OUT1, OUT2 & OUT3, OUT4', pinFunction: 'Motor A & Motor B power outputs', voltage: 'VMS - ~2V', direction: 'output' },
    ],
    safetyWarnings: {
      en: [
        'NEVER power DC motors from the Arduino 5V pin — always connect an external 7.4V–12V battery to VMS and share Common GND.',
        'Do not exceed 2A peak per channel; if VMS > 12V, remove the onboard 5V regulator jumper and supply external 5V logic.',
      ],
      'ur-latn': [
        'DC motors ko kabhi Arduino ki 5V pin se power na dein — hamesha alag 7.4V–12V battery L298N par lagayein aur GND common rakhein.',
        'Har channel par 2A se zyada load na dalein aur wiring badalne se pehle battery switch off karein.',
      ],
    },
    description: {
      en: 'Classic dual H-bridge driver module for bidirectional speed & direction control of two DC motors.',
      'ur-latn': 'Do DC motors ki speed aur direction (aage/peeche) control karne wala mazboot H-Bridge motor driver module.',
    },
  },
  'l293d-driver': {
    id: 'l293d-driver',
    name: 'L293D Quad Half-H Motor Driver',
    modelNumber: 'L293D / L293D Shield',
    category: 'Motor Driver',
    manufacturer: 'Texas Instruments / Compatible',
    operatingVoltage: 'Motor VCC2: 4.5V–36V; Logic VCC1: 5V',
    logicVoltage: '5V TTL',
    electricalSpecs: '600mA continuous / 1.2A peak per channel; internal flyback clamp diodes included',
    externalPowerRequired: true,
    externalPowerNote: 'Use an external battery pack on VCC2/EXT_PWR with Common GND; max 600mA/channel continuous.',
    virtualLabType: 'l298n-driver',
    visuallySimilarVariants: ['L293D 16-pin DIP IC', 'L293D Arduino Motor Shield', 'SN754410NE (higher 1A current, no internal clamp diodes)'],
    requiredLibraries: ['None (or AFMotor for Shield)'],
    pins: [
      { pinName: 'VCC1 (Pin 16)', pinFunction: '5V Logic supply', voltage: '5V', direction: 'power' },
      { pinName: 'VCC2 (Pin 8)', pinFunction: 'External Motor supply (4.5–36V)', voltage: '5–12V', direction: 'power' },
      { pinName: 'GND (Pins 4,5,12,13)', pinFunction: 'Heatsink & Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'EN1,2 (Pin 1) & EN3,4 (Pin 9)', pinFunction: 'PWM enable pins', voltage: '5V PWM', direction: 'input' },
      { pinName: '1A, 2A, 3A, 4A', pinFunction: 'Logic direction inputs', voltage: '5V', direction: 'input' },
      { pinName: '1Y, 2Y, 3Y, 4Y', pinFunction: 'Motor outputs', voltage: 'VCC2', direction: 'output' },
    ],
    safetyWarnings: {
      en: [
        'L293D supports max 600mA continuous per channel — high-torque motors will overheat it (use L298N or TB6612FNG instead).',
        'Verify Pin 1 notch orientation before powering a bare 16-pin DIP IC.',
      ],
      'ur-latn': [
        'L293D har channel par sirf 600mA continuous current de sakta hai — zyada heavy motor par IC garam ho jati hai.',
        'IC lagane se pehle notch aur Pin 1 ki direction zaroor check karein.',
      ],
    },
    description: {
      en: 'Compact 16-pin dual H-bridge driver IC for small low-current DC motors (<600mA).',
      'ur-latn': 'Choti DC motors chalane ke liye 16-pin IC ya shield jo 600mA tak current handle karti hai.',
    },
  },
  'tb6612fng-driver': {
    id: 'tb6612fng-driver',
    name: 'TB6612FNG Dual MOSFET Motor Driver',
    modelNumber: 'TB6612FNG',
    category: 'Motor Driver',
    manufacturer: 'Toshiba / SparkFun / Pololu',
    operatingVoltage: 'VM: 2.5V–13.5V; VCC Logic: 2.7V–5.5V',
    logicVoltage: '3.3V or 5V',
    electricalSpecs: '1.2A continuous / 3.2A peak per channel; low RDS(on) MOSFETs (minimal voltage loss)',
    externalPowerRequired: true,
    externalPowerNote: 'Supply motor VM from 4.5–13.5V battery; connect STBY HIGH (to VCC or GPIO) to enable outputs.',
    virtualLabType: 'l298n-driver',
    visuallySimilarVariants: ['Red/Purple SparkFun TB6612FNG Breakout', 'Pololu TB6612FNG Carrier', 'DRV8833 (different pin order!)'],
    requiredLibraries: ['None (digitalWrite / analogWrite)'],
    pins: [
      { pinName: 'VM', pinFunction: 'External Motor supply (max 13.5V)', voltage: '4.5–13.5V', direction: 'power' },
      { pinName: 'VCC', pinFunction: 'Logic supply (matches MCU 3.3V or 5V)', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Common Ground', voltage: '0V', direction: 'ground' },
      { pinName: 'STBY', pinFunction: 'Standby pin (must be HIGH to run)', voltage: '3.3–5V', direction: 'input' },
      { pinName: 'PWMA, AIN1, AIN2', pinFunction: 'Channel A speed & direction', voltage: 'Logic', direction: 'input' },
      { pinName: 'PWMB, BIN1, BIN2', pinFunction: 'Channel B speed & direction', voltage: 'Logic', direction: 'input' },
      { pinName: 'AO1/AO2 & BO1/BO2', pinFunction: 'Motor A & B outputs', voltage: 'VM', direction: 'output' },
    ],
    safetyWarnings: {
      en: [
        'Do NOT exceed 13.5V on VM (unlike L298N, 15V+ destroys TB6612FNG).',
        'Verify pin labels carefully — TB6612FNG and DRV8833 look very similar but have different pinouts.',
      ],
      'ur-latn': [
        'VM par 13.5V se zyada voltage kabhi na dein warna driver jal sakta hai.',
        'TB6612FNG aur DRV8833 ek jaise dikhte hain, isliye pins par likhe naam lazmi check karein.',
      ],
    },
    description: {
      en: 'High-efficiency MOSFET dual motor driver ideal for 3.3V and 5V battery-powered robots.',
      'ur-latn': 'Zyada efficient aur kam garmi paida karne wala MOSFET motor driver jo 3.3V ESP32 aur Arduino dono ke sath chalta hai.',
    },
  },
  'ultrasonic-hcsr04': {
    id: 'ultrasonic-hcsr04',
    name: 'HC-SR04 Ultrasonic Distance Sensor',
    modelNumber: 'HC-SR04',
    category: 'Sensor',
    manufacturer: 'Generic / Elecfreaks',
    operatingVoltage: '5V DC (standard HC-SR04)',
    logicVoltage: '5V TTL (ECHO outputs 5V)',
    electricalSpecs: 'Range 2–400 cm, ~15 mA draw, 40 kHz acoustic burst, ~3 mm resolution',
    externalPowerRequired: false,
    externalPowerNote: 'Powered from 5V rail (~15 mA). Needs 1kΩ/2kΩ voltage divider on ECHO when used with 3.3V ESP32/RPi!',
    virtualLabType: 'ultrasonic-hcsr04',
    visuallySimilarVariants: [
      'Standard 5V HC-SR04 (4 pins: VCC, TRIG, ECHO, GND)',
      'HC-SR04P / RCWL-1601 (wide-voltage 3V–5.5V variant)',
      'HY-SRF05 (5-pin module)',
    ],
    requiredLibraries: ['None (pulseIn) or NewPing.h'],
    pins: [
      { pinName: 'VCC', pinFunction: '5V DC supply', voltage: '5V', direction: 'power' },
      { pinName: 'TRIG', pinFunction: '10µs HIGH trigger input pulse', voltage: '3.3–5V', direction: 'input' },
      { pinName: 'ECHO', pinFunction: 'Distance-proportional HIGH pulse output', voltage: '5V (divide to 3.3V for ESP32)', direction: 'output' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'Standard HC-SR04 ECHO pin outputs 5V! Use a resistor divider before connecting ECHO to ESP32 or Raspberry Pi.',
        'Disconnect power before reversing VCC/GND — reversed polarity damages the onboard comparator.',
      ],
      'ur-latn': [
        'Standard HC-SR04 ki ECHO pin 5V output deti hai; ESP32 ya Raspberry Pi ke sath resistor divider lagayein.',
        'VCC aur GND ulta lagane se sensor kharab ho sakta hai, power band kar ke wiring karein.',
      ],
    },
    description: {
      en: 'Non-contact sonar ranging module (2–400 cm) widely used in obstacle-avoiding robots and level gauges.',
      'ur-latn': 'Awaz ki lehron se 2 se 400 cm tak fasla napne wala sensor jo obstacle robot mein use hota hai.',
    },
  },
  'ir-sensor': {
    id: 'ir-sensor',
    name: 'IR Obstacle Avoidance Sensor Module',
    modelNumber: 'FC-51 / HW-201',
    category: 'Sensor',
    manufacturer: 'Generic (LM393 Comparator)',
    operatingVoltage: '3.3V–5V DC',
    logicVoltage: 'Matches VCC (Active-LOW OUT)',
    electricalSpecs: '2–30 cm adjustable via blue potentiometer, ~20 mA, active LOW digital output on detection',
    externalPowerRequired: false,
    externalPowerNote: 'Runs cleanly from 3.3V or 5V MCU rail.',
    virtualLabType: 'pushbutton',
    visuallySimilarVariants: ['FC-51 / HW-201 3-pin Digital IR Obstacle', 'TCRT5000 4-pin Line Tracking Module (DO + AO)'],
    requiredLibraries: ['None (digitalRead)'],
    pins: [
      { pinName: 'VCC', pinFunction: '3.3V or 5V power supply', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'OUT', pinFunction: 'Digital obstacle flag (LOW when obstacle detected)', voltage: '0V / VCC', direction: 'output' },
    ],
    safetyWarnings: {
      en: [
        'Bright sunlight saturates the IR photodiode; shield or tune the potentiometer indoors.',
        'Do not bend the IR emitter/receiver LED leads until they short against each other.',
      ],
      'ur-latn': [
        'Tez dhoop mein IR sensor ghalat reading de sakta hai; sensitivity neele potentiometer se adjust karein.',
        'Samne lagi dono LEDs ki legs aapas mein touch na hone dein.',
      ],
    },
    description: {
      en: 'Short-range infrared proximity sensor with onboard LM393 comparator and sensitivity trimpot.',
      'ur-latn': 'Qareebi rukawat ya line detect karne wala infrared sensor module.',
    },
  },
  'pir-sensor': {
    id: 'pir-sensor',
    name: 'PIR Motion Sensor',
    modelNumber: 'HC-SR501',
    category: 'Sensor',
    manufacturer: 'Generic (BISS0001)',
    operatingVoltage: '4.5V–20V DC (typically 5V)',
    logicVoltage: '3.3V digital output',
    electricalSpecs: '5–7m range, 120° Fresnel dome, OUT goes 3.3V HIGH on warm motion; 30–60s initial warm-up',
    externalPowerRequired: false,
    externalPowerNote: 'Power VCC from 5V rail; its OUT pin is already 3.3V safe for ESP32/RPi/Arduino.',
    virtualLabType: 'toggle-switch',
    visuallySimilarVariants: ['HC-SR501 Standard PIR', 'AM312 Mini 3.3V PIR (smaller dome, fixed delay)'],
    requiredLibraries: ['None (digitalRead)'],
    pins: [
      { pinName: 'VCC', pinFunction: '5V DC input (onboard 3.3V regulator)', voltage: '5V', direction: 'power' },
      { pinName: 'OUT', pinFunction: '3.3V HIGH when motion detected', voltage: '3.3V', direction: 'output' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'Wait 30–60 seconds after power-up for the PIR element to calibrate before reading false triggers.',
        'Check silkscreen under the Fresnel dome before applying power — VCC and GND swap positions on some clones.',
      ],
      'ur-latn': [
        'Power on karne ke baad 30–60 seconds wait karein taa ke sensor calibrate ho jaye.',
        'White dome ke neeche VCC aur GND pins ka order lazmi check karein.',
      ],
    },
    description: {
      en: 'Passive infrared human/animal motion detector outputting a clean 3.3V digital trigger.',
      'ur-latn': 'Insaan ya jaandar ki harkat (motion) detect karne wala sensor.',
    },
  },
  dht11: {
    id: 'dht11',
    name: 'DHT11 Temperature & Humidity Sensor',
    modelNumber: 'DHT11',
    category: 'Sensor',
    manufacturer: 'Aosong / Breakout PCB',
    operatingVoltage: '3.3V–5.5V DC',
    logicVoltage: 'Single-wire open-drain digital',
    electricalSpecs: 'Temp 0–50°C (±2°C), Humidity 20–90% RH (±5%), 1 Hz max sampling rate',
    externalPowerRequired: false,
    externalPowerNote: 'Breakout PCBs usually include a 10kΩ pull-up; bare 4-pin sensors require an external 4.7kΩ–10kΩ pull-up.',
    virtualLabType: 'dht11',
    visuallySimilarVariants: ['DHT11 3-Pin Blue PCB Module', 'DHT11 4-Pin Bare Blue Sensor', 'DHT22 / AM2302 (White, higher accuracy)'],
    requiredLibraries: ['DHT sensor library (Adafruit_Sensor + DHT.h)'],
    pins: [
      { pinName: 'VCC (+)', pinFunction: '3.3V–5V supply', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'DATA (OUT)', pinFunction: 'Single-wire bidirectional data', voltage: '3.3–5V', direction: 'bidirectional' },
      { pinName: 'GND (-)', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        '3-pin DHT11 breakout boards vary in pin order (+/OUT/- vs OUT/+/-) — read PCB markings before wiring.',
        'Poll no faster than once every 1.5–2 seconds.',
      ],
      'ur-latn': [
        'DHT11 modules mein VCC aur DATA ki jagah alag ho sakti hai — board par likhe labels dekh kar wire lagayein.',
        'Har 2 second se jaldi reading na lein warna sensor NaN error dega.',
      ],
    },
    description: {
      en: 'Beginner-friendly digital ambient temperature & humidity sensor.',
      'ur-latn': 'Hawa ka darja-e-hararat (temperature) aur nami (humidity) napne wala sensor.',
    },
  },
  dht22: {
    id: 'dht22',
    name: 'DHT22 / AM2302 Temp & Humidity Sensor',
    modelNumber: 'DHT22 (AM2302)',
    category: 'Sensor',
    manufacturer: 'Aosong',
    operatingVoltage: '3.3V–5.5V DC',
    logicVoltage: 'Single-wire digital',
    electricalSpecs: 'Temp -40 to 80°C (±0.5°C), Humidity 0–100% RH (±2%), 0.5 Hz max sampling',
    externalPowerRequired: false,
    externalPowerNote: 'Needs 4.7kΩ–10kΩ pull-up resistor between DATA and VCC if bare 4-pin package.',
    virtualLabType: 'dht11',
    visuallySimilarVariants: ['DHT22 White Housing', 'AM2302 Wired Module', 'DHT11 Blue Housing (lower accuracy)'],
    requiredLibraries: ['DHT sensor library (DHT22 mode)'],
    pins: [
      { pinName: 'VCC', pinFunction: '3.3V–5V supply', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'DATA', pinFunction: 'Single-wire digital data', voltage: '3.3–5V', direction: 'bidirectional' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'Do not poll DHT22 faster than once every 2 seconds.',
        'Check pinout order before connecting power; reversed VCC/GND destroys the IC.',
      ],
      'ur-latn': [
        'Har 2 second mein ek dafa reading lein aur code mein DHT22 select karein.',
        'Power ulta lagane se sensor foran kharab ho jata hai.',
      ],
    },
    description: {
      en: 'High-precision temperature and humidity sensor supporting sub-zero measurements.',
      'ur-latn': 'Zyada durust temperature aur humidity napne wala white sensor.',
    },
  },
  mpu6050: {
    id: 'mpu6050',
    name: 'MPU6050 6-Axis IMU (GY-521)',
    modelNumber: 'MPU-6050 / GY-521',
    category: 'Sensor',
    manufacturer: 'InvenSense / TDK',
    operatingVoltage: 'VCC 3.3V–5V (GY-521 has LDO); I2C Logic 3.3V',
    logicVoltage: '3.3V I2C (addr 0x68 / 0x69)',
    electricalSpecs: '3-axis Gyroscope + 3-axis Accelerometer + temp, 400kHz Fast I2C, 3.9mA draw',
    externalPowerRequired: false,
    externalPowerNote: 'GY-521 board includes onboard 3.3V LDO and pull-ups to 3.3V.',
    virtualLabType: 'potentiometer',
    visuallySimilarVariants: ['GY-521 (Blue PCB, 8 pins)', 'MPU9250 / QMC5883L (different chips — verify marking on QFN IC!)'],
    requiredLibraries: ['Wire.h', 'MPU6050 / Adafruit_MPU6050'],
    pins: [
      { pinName: 'VCC', pinFunction: '3.3V–5V (via GY-521 regulator)', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'SCL', pinFunction: 'I2C Clock', voltage: '3.3V', direction: 'bus' },
      { pinName: 'SDA', pinFunction: 'I2C Data', voltage: '3.3V', direction: 'bus' },
      { pinName: 'AD0, INT', pinFunction: 'I2C address select (LOW=0x68) & Motion Interrupt', voltage: '3.3V', direction: 'bidirectional' },
    ],
    safetyWarnings: {
      en: [
        'Bare MPU-6050 silicon is strictly 3.3V; only GY-521 modules with an onboard 5-pin LDO accept 5V on VCC.',
        'Solder header pins cleanly — loose breadboard contacts freeze I2C communication.',
      ],
      'ur-latn': [
        'Header pins achi tarah solder karein warna I2C bus hang ho jati hai.',
        'Sirf GY-521 module ki VCC par 5V lagayein; SDA aur SCL 3.3V logic par kaam karte hain.',
      ],
    },
    description: {
      en: '6-DOF MEMS accelerometer & gyroscope over I2C for balancing robots, drones, and gesture tracking.',
      'ur-latn': 'Balancing robot, drone aur tilt angle napne ke liye I2C gyro aur accelerometer sensor.',
    },
  },
  'moisture-sensor': {
    id: 'moisture-sensor',
    name: 'Soil Moisture Sensor',
    modelNumber: 'Capacitive v1.2 / YL-69',
    category: 'Sensor',
    manufacturer: 'Generic',
    operatingVoltage: '3.3V–5V DC',
    logicVoltage: 'Analog output (0–3.0V / VCC)',
    electricalSpecs: 'Analog output inversely proportional to water content (~5mA draw)',
    externalPowerRequired: false,
    externalPowerNote: 'Runs directly from MCU 3.3V or 5V rail.',
    virtualLabType: 'moisture-sensor',
    visuallySimilarVariants: ['Capacitive Soil Moisture v1.2/v2.0 (black corrosion-resistant)', 'YL-69 Fork Resistive Probe + LM393 board'],
    requiredLibraries: ['None (analogRead)'],
    pins: [
      { pinName: 'VCC', pinFunction: '3.3V or 5V supply', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'AOUT', pinFunction: 'Analog moisture voltage output', voltage: '0–3.3V', direction: 'output' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'Do not submerge the top PCB electronics in water; only insert the fork/capacitive blade up to the safety line.',
        'Calibrate dry-air and wet-water ADC values in code before automating pumps.',
      ],
      'ur-latn': [
        'Upar wale electronic components ko paani mein geela na karein, sirf neeche ki blade mitti mein lagayein.',
        'Water pump chalane se pehle dry aur wet values serial monitor par calibrate karein.',
      ],
    },
    description: {
      en: 'Measures soil volumetric moisture via analog ADC for automated plant irrigation.',
      'ur-latn': 'Mitti ki nami napne wala sensor jo automatic plant watering system mein lagta hai.',
    },
  },
  'servo-sg90': {
    id: 'servo-sg90',
    name: 'SG90 Micro Servo Motor',
    modelNumber: 'SG90 / MG90S',
    category: 'Actuator',
    manufacturer: 'TowerPro / Compatible',
    operatingVoltage: '4.8V–6.0V DC',
    logicVoltage: '50 Hz PWM (1000–2000µs pulse; 3.3V & 5V signal compatible)',
    electricalSpecs: '180° rotation, ~100–250mA typical, up to 650mA stall current',
    externalPowerRequired: true,
    externalPowerNote: 'One unloaded SG90 can run briefly for bench test, but 2+ servos or loaded arms MUST use an external 5V PSU sharing Common GND.',
    virtualLabType: 'servo-sg90',
    visuallySimilarVariants: ['SG90 Plastic Gear (Blue)', 'MG90S Metal Gear (Black)', 'FS90R Continuous 360° Rotation Servo'],
    requiredLibraries: ['Servo.h (Arduino) or ESP32Servo.h'],
    pins: [
      { pinName: 'Orange / Yellow (SIG)', pinFunction: '50Hz PWM position pulse', voltage: '3.3–5V', direction: 'input' },
      { pinName: 'Red (VCC)', pinFunction: '5V servo power (+)', voltage: '4.8–6V', direction: 'power' },
      { pinName: 'Brown / Black (GND)', pinFunction: 'Common Ground (-)', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'Check wire colors: Red = 5V, Brown = GND, Orange = Signal. Reversing Red/Brown burns the servo control PCB.',
        'Use an external 5V supply with Common GND if driving more than one servo or mechanical load.',
      ],
      'ur-latn': [
        'Taron ke rang check karein: Red = 5V, Brown = GND, Orange = Signal.',
        'Ek se zyada servo ya load par hamesha external 5V supply aur Common GND use karein.',
      ],
    },
    description: {
      en: 'Closed-loop 180° geared micro-actuator for robotic grippers, steering, and sensor scanners.',
      'ur-latn': '0 se 180 degree tak exact angle par ghoomne wali mini servo motor.',
    },
  },
  'dc-motor': {
    id: 'dc-motor',
    name: 'Brushed DC Geared Motor (TT / 130)',
    modelNumber: 'TT Yellow Geared Motor / RS-385',
    category: 'Actuator',
    manufacturer: 'Generic',
    operatingVoltage: '3V–9V DC (6V nominal for TT motor)',
    logicVoltage: 'High-current inductive load (Requires H-Bridge or MOSFET)',
    electricalSpecs: '150–450mA running, 800mA–1.8A stall current + inductive flyback spikes',
    externalPowerRequired: true,
    externalPowerNote: 'NEVER connect directly to an MCU GPIO pin; always drive via L298N / TB6612FNG + external battery.',
    virtualLabType: 'dc-motor',
    visuallySimilarVariants: ['Yellow Dual-Shaft TT Geared Motor', 'N20 Micro Metal Gear Motor', 'Bare 130 Hobby DC Motor'],
    requiredLibraries: ['None (driven via H-Bridge pins)'],
    pins: [
      { pinName: 'M+ (Terminal 1)', pinFunction: 'H-Bridge motor drive A', voltage: '5–12V', direction: 'power' },
      { pinName: 'M- (Terminal 2)', pinFunction: 'H-Bridge motor drive B', voltage: '0–12V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'NEVER connect a DC motor directly to an Arduino or ESP32 GPIO pin — stall current and flyback spikes will destroy the MCU.',
        'Always route through an L298N / TB6612FNG / MOSFET driver powered by an external battery.',
      ],
      'ur-latn': [
        'DC motor ko kabhi bhi direct Arduino ya ESP32 pin se na lagayein — microcontroller jal sakta hai.',
        'Hamesha L298N motor driver aur alag battery pack ke zariye motor chalayein.',
      ],
    },
    description: {
      en: 'High-torque geared DC drive motor requiring an external H-bridge driver and battery.',
      'ur-latn': 'Robot wheels chalane wali DC motor jise chalane ke liye motor driver zaroori hai.',
    },
  },
  led: {
    id: 'led',
    name: '5mm Light Emitting Diode (LED)',
    modelNumber: 'Standard 5mm LED',
    category: 'Discrete / Passive',
    manufacturer: 'Generic',
    operatingVoltage: '1.8V–3.3V forward drop (requires 220Ω–330Ω series resistor)',
    logicVoltage: 'Current-driven diode (~10–20mA)',
    electricalSpecs: 'Vf ~2.0V (Red/Yellow), ~3.1V (Green/Blue/White), max 20mA continuous',
    externalPowerRequired: false,
    externalPowerNote: 'Always place a 220Ω–330Ω resistor in series from 3.3V/5V GPIO.',
    virtualLabType: 'led',
    visuallySimilarVariants: ['Red/Green/Yellow 5mm LED', 'Blue/White 5mm LED', 'RGB 4-Pin Common Cathode/Anode LED'],
    requiredLibraries: ['None (digitalWrite / analogWrite)'],
    pins: [
      { pinName: 'Anode (+, Long Leg)', pinFunction: 'Connect through 220Ω resistor to GPIO/VCC', voltage: '5V via R', direction: 'input' },
      { pinName: 'Cathode (-, Flat Edge)', pinFunction: 'Connect to GND', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: ['Always connect a 220Ω–330Ω series resistor; connecting an LED directly to 5V/GPIO burns out the LED or GPIO pin.'],
      'ur-latn': ['LED ke sath hamesha 220Ω ya 330Ω resistor lagayein warna LED jal sakti hai.'],
    },
    description: {
      en: 'Polarized indicator diode requiring a series current-limiting resistor.',
      'ur-latn': 'Light indicator LED jiski lambi leg positive aur choti/flat side negative (GND) hoti hai.',
    },
  },
  'resistor-220': {
    id: 'resistor-220',
    name: 'Through-Hole Carbon/Metal Film Resistor',
    modelNumber: 'Axial Resistor (e.g., 220Ω / 1kΩ / 10kΩ)',
    category: 'Discrete / Passive',
    manufacturer: 'Generic',
    operatingVoltage: 'Passive non-polarized (1/4W rated)',
    logicVoltage: 'Passive ohmic element',
    electricalSpecs: 'Verify exact ohms from color bands (Red-Red-Brown = 220Ω; Brown-Black-Orange = 10kΩ) or multimeter',
    externalPowerRequired: false,
    externalPowerNote: 'Non-polarized; limit dissipation below 250mW.',
    virtualLabType: 'resistor-220',
    visuallySimilarVariants: ['220Ω 4-band (Red-Red-Brown)', '1kΩ (Brown-Black-Red)', '10kΩ (Brown-Black-Orange)'],
    requiredLibraries: ['None'],
    pins: [
      { pinName: 'Lead 1 (P1)', pinFunction: 'Non-polarized terminal 1', voltage: 'Passive', direction: 'bidirectional' },
      { pinName: 'Lead 2 (P2)', pinFunction: 'Non-polarized terminal 2', voltage: 'Passive', direction: 'bidirectional' },
    ],
    safetyWarnings: {
      en: ['Camera lighting shifts color bands — confirm exact resistance with a multimeter before use as a voltage divider.'],
      'ur-latn': ['Camera light mein color bands badal sakte hain — exact value multimeter se confirm karein.'],
    },
    description: {
      en: 'Current-limiting / pull-up resistor protecting LEDs, inputs, and signal dividers.',
      'ur-latn': 'Current control karne aur LEDs ko jalne se bachane wala passive resistor.',
    },
  },
  'capacitor-electrolytic': {
    id: 'capacitor-electrolytic',
    name: 'Electrolytic / Ceramic Capacitor',
    modelNumber: 'Radial Electrolytic (e.g., 100µF 25V)',
    category: 'Discrete / Passive',
    manufacturer: 'Generic',
    operatingVoltage: 'Rated voltage printed on sleeve (e.g., 16V / 25V / 50V)',
    logicVoltage: 'Polarized DC power rail decoupling',
    electricalSpecs: 'Observe negative stripe (-) polarity; keeps 3.3V/5V rails stable during current spikes',
    externalPowerRequired: false,
    externalPowerNote: 'Place across VCC and GND rails near ESP32 or motor drivers.',
    virtualLabType: 'capacitor-electrolytic',
    visuallySimilarVariants: ['Radial Electrolytic (polarized stripe)', 'Ceramic Disc 104 / 100nF (non-polarized)'],
    requiredLibraries: ['None'],
    pins: [
      { pinName: 'Positive (+, Long Leg)', pinFunction: 'Connect to VCC rail', voltage: '5V / 3.3V', direction: 'power' },
      { pinName: 'Negative (-, Stripe)', pinFunction: 'Connect to GND rail', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: ['Reverse-polarizing or over-volting an electrolytic capacitor can cause it to vent or burst.'],
      'ur-latn': [
        'White stripe wali leg hamesha GND par lagayein; ulta lagane se capacitor phat sakta hai.',
      ],
    },
    description: {
      en: 'Bulk decoupling capacitor stabilizing supply rails against voltage dips.',
      'ur-latn': 'Power supply voltage ko stable rakhne wala decoupling capacitor.',
    },
  },
  'relay-module': {
    id: 'relay-module',
    name: '1-Channel Opto-Isolated Relay Module',
    modelNumber: 'SRD-05VDC-SL-C (5V Relay)',
    category: 'Switching',
    manufacturer: 'Songle / Generic Breakout',
    operatingVoltage: '5V DC coil (~70mA)',
    logicVoltage: '3.3V–5V trigger (usually Active-LOW)',
    electricalSpecs: 'Contact rating typically 10A 250VAC / 30VDC; check if module is Active-LOW or Active-HIGH',
    externalPowerRequired: false,
    externalPowerNote: 'Single 5V relay draws ~70mA; multi-channel relay boards need external 5V PSU.',
    virtualLabType: 'relay-module',
    visuallySimilarVariants: ['1-Channel Blue 5V Relay Module', '1-Channel 3.3V Relay Module', '2-Channel / 4-Channel Relay Board'],
    requiredLibraries: ['None (digitalWrite)'],
    pins: [
      { pinName: 'VCC', pinFunction: '5V coil supply', voltage: '5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'IN', pinFunction: 'Control trigger (often Active-LOW)', voltage: '3.3–5V', direction: 'input' },
      { pinName: 'COM / NO / NC', pinFunction: 'Isolated switch output terminals', voltage: 'Load Isolated', direction: 'output' },
    ],
    safetyWarnings: {
      en: [
        'DANGER WITH MAINS AC: Never touch or wire AC mains (110V/230V) on COM/NO/NC without proper isolation & supervision; test logic first with DC low voltage.',
        'Disconnect all power before touching screw terminals.',
      ],
      'ur-latn': [
        'KHABARDAR: Pehle DC low voltage par logic test karein; AC 220V wiring bina proper isolation aur safety ke hargiz na karein.',
        'Screw terminals chune se pehle har power supply band karein.',
      ],
    },
    description: {
      en: 'Electromechanical switch allowing microcontrollers to safely isolate and toggle high-power loads.',
      'ur-latn': 'Low-voltage microcontroller se pump, fan ya heavy load on/off karne wala relay switch.',
    },
  },
  'oled-ssd1306': {
    id: 'oled-ssd1306',
    name: '0.96" I2C OLED Display',
    modelNumber: 'SSD1306 128x64 I2C',
    category: 'Display',
    manufacturer: 'Solomon Systech / Generic Module',
    operatingVoltage: '3.3V–5V DC',
    logicVoltage: '3.3V I2C (usually addr 0x3C)',
    electricalSpecs: '128x64 monochrome OLED, ~15–25mA draw, 4-pin I2C (GND, VCC, SCL, SDA)',
    externalPowerRequired: false,
    externalPowerNote: 'Runs cleanly from 3.3V or 5V MCU power rail.',
    virtualLabType: 'oled-ssd1306',
    visuallySimilarVariants: [
      '4-Pin SSD1306 (VCC, GND, SCL, SDA — note: VCC/GND swap between boards!)',
      '4-Pin GND-VCC-SCL-SDA variant',
      '7-Pin SPI SSD1306 / 1.3" SH1106 OLED',
    ],
    requiredLibraries: ['Wire.h', 'Adafruit_GFX.h', 'Adafruit_SSD1306.h'],
    pins: [
      { pinName: 'VCC', pinFunction: '3.3V–5V supply', voltage: '3.3–5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'SCL', pinFunction: 'I2C Clock (A5 on UNO, GPIO22 on ESP32)', voltage: '3.3–5V', direction: 'bus' },
      { pinName: 'SDA', pinFunction: 'I2C Data (A4 on UNO, GPIO21 on ESP32)', voltage: '3.3–5V', direction: 'bus' },
    ],
    safetyWarnings: {
      en: [
        'CRITICAL: Many SSD1306 modules swap Pin 1 and Pin 2 (GND/VCC vs VCC/GND). Always verify the silkscreen text before applying power!',
      ],
      'ur-latn': [
        'BOHAT ZAROORI: Kuch OLED boards par VCC aur GND ki jagah ulti hoti hai — power lagane se pehle pin names zaroor parhein.',
      ],
    },
    description: {
      en: 'Crisp 128x64 I2C OLED screen for live sensor values, menus, and graphics.',
      'ur-latn': 'Sensor readings aur text dikhane wali 128x64 I2C OLED screen.',
    },
  },
  'lcd-16x2-i2c': {
    id: 'lcd-16x2-i2c',
    name: '16x2 Character LCD (with I2C Backpack)',
    modelNumber: 'HD44780 + PCF8574 I2C',
    category: 'Display',
    manufacturer: 'Generic',
    operatingVoltage: '5V DC',
    logicVoltage: '5V I2C (addr 0x27 or 0x3F)',
    electricalSpecs: '16 cols x 2 rows backlit LCD, ~45mA draw; contrast pot on blue PCF8574 backpack',
    externalPowerRequired: false,
    externalPowerNote: 'Requires 5V VCC for clear backlight & contrast; use I2C level shifter with 3.3V MCUs.',
    virtualLabType: 'lcd-16x2-i2c',
    visuallySimilarVariants: ['16x2 Green/Blue LCD with PCF8574 I2C Backpack (4 wires)', 'Bare 16-pin Parallel HD44780 LCD', '20x4 I2C LCD'],
    requiredLibraries: ['Wire.h', 'LiquidCrystal_I2C.h'],
    pins: [
      { pinName: 'VCC', pinFunction: '5V supply', voltage: '5V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Ground reference', voltage: '0V', direction: 'ground' },
      { pinName: 'SDA', pinFunction: 'I2C Data (A4 on UNO)', voltage: '5V', direction: 'bus' },
      { pinName: 'SCL', pinFunction: 'I2C Clock (A5 on UNO)', voltage: '5V', direction: 'bus' },
    ],
    safetyWarnings: {
      en: [
        'Verify whether your 16x2 LCD has the 4-pin PCF8574 I2C backpack mounted on the back; if characters look blank, rotate the blue contrast trimpot.',
      ],
      'ur-latn': [
        'Agar text nazar na aaye to peeche lage neele potentiometer se contrast adjust karein.',
      ],
    },
    description: {
      en: 'Classic 16x2 character display driven over just 2 I2C signal wires.',
      'ur-latn': '2 lines aur 16 characters dikhane wali LCD screen jo sirf 4 wires par chalti hai.',
    },
  },
  breadboard: {
    id: 'breadboard',
    name: 'Solderless Prototype Breadboard',
    modelNumber: 'MB-102 (830-Tie) / 400-Tie',
    category: 'Power & Prototyping',
    manufacturer: 'Generic',
    operatingVoltage: 'Up to 5V–12V low-power prototyping (<1.5A)',
    logicVoltage: 'Passive bus matrix',
    electricalSpecs: 'Horizontal +/- outer power rails; vertical 5-hole terminal columns separated by center DIP ravine',
    externalPowerRequired: false,
    externalPowerNote: 'On 830-tie MB-102 boards, check if the center of the +/- rail has a break in the painted red/blue line.',
    virtualLabType: 'breadboard',
    visuallySimilarVariants: ['400-Tie Half-Size Breadboard', '830-Tie Full-Size Breadboard', '170-Tie Mini Breadboard'],
    requiredLibraries: ['None'],
    pins: [
      { pinName: '+ Red Rail', pinFunction: 'Positive supply bus (VCC)', voltage: '5V / 3.3V', direction: 'power' },
      { pinName: '- Blue Rail', pinFunction: 'Ground bus (GND)', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: ['Do not route high motor stall currents (>1.5A) through thin breadboard spring clips.'],
      'ur-latn': ['Bari motors ka heavy current breadboard ke andar se na guzarein.'],
    },
    description: {
      en: 'Solderless prototyping grid for quick, reusable circuit assembly.',
      'ur-latn': 'Bina soldering ke circuits banane aur test karne wala prototype board.',
    },
  },
  'battery-pack': {
    id: 'battery-pack',
    name: 'Power Module / Battery Supply',
    modelNumber: 'MB102 Breadboard PSU / LM2596 / 2S 7.4V Li-Ion',
    category: 'Power & Prototyping',
    manufacturer: 'Generic',
    operatingVoltage: 'Input 6.5–12V (or 7.4V 2S Li-Ion) -> 5V / 3.3V regulated',
    logicVoltage: 'Power rail source',
    electricalSpecs: 'Verify output voltage with multimeter before connecting to 3.3V or 5V boards',
    externalPowerRequired: false,
    externalPowerNote: 'Always connect battery/PSU GND to MCU GND (Common Ground).',
    virtualLabType: 'battery-pack',
    visuallySimilarVariants: ['MB102 3.3V/5V Breadboard Power Supply', 'LM2596 Adjustable Buck Converter', '2x 18650 7.4V Battery Holder'],
    requiredLibraries: ['None'],
    pins: [
      { pinName: '+VOUT / 5V', pinFunction: 'Positive power output', voltage: '5V / 7.4V', direction: 'power' },
      { pinName: 'GND', pinFunction: 'Common Ground return', voltage: '0V', direction: 'ground' },
    ],
    safetyWarnings: {
      en: [
        'For adjustable buck modules (LM2596) or MB102 jumpers, ALWAYS measure output voltage with a multimeter BEFORE connecting an MCU!',
        'Never short-circuit Li-Ion battery leads.',
      ],
      'ur-latn': [
        'Power module ko Arduino ya ESP32 se jorne se pehle multimeter se voltage check karein.',
        'Battery ki positive aur negative wires ko kabhi aapas mein touch na karein.',
      ],
    },
    description: {
      en: 'Regulated external power rail or battery module for motors and standalone builds.',
      'ur-latn': 'Circuit aur motors ko alag se power dene wala battery ya voltage regulator module.',
    },
  },
  'jumper-wires': {
    id: 'jumper-wires',
    name: 'Dupont Jumper Wires',
    modelNumber: '20cm Male-to-Male / Male-to-Female 26AWG',
    category: 'Power & Prototyping',
    manufacturer: 'Generic',
    operatingVoltage: 'Low-voltage DC signals & breadboard rails (<2A)',
    logicVoltage: 'Passive copper-clad / copper conductor',
    electricalSpecs: '2.54mm pitch female/male headers, ~0.1–0.3Ω lead resistance, ideal for logic & sensor patching',
    externalPowerRequired: false,
    externalPowerNote: 'Use thicker silicone wires (18–20AWG) for high-current motor battery leads.',
    virtualLabType: null,
    visuallySimilarVariants: [
      'Male-to-Male (M-M) Breadboard Patch Leads',
      'Male-to-Female (M-F) Sensor-to-Arduino Leads',
      'Female-to-Female (F-F) Module-to-Module Leads',
    ],
    requiredLibraries: ['None'],
    estimatedPricePkr: 15,
    pins: [
      { pinName: 'End A (2.54mm Header)', pinFunction: 'Source pin or breadboard tie point', voltage: 'Passive', direction: 'bidirectional' },
      { pinName: 'End B (2.54mm Header)', pinFunction: 'Destination pin or breadboard tie point', voltage: 'Passive', direction: 'bidirectional' },
    ],
    safetyWarnings: {
      en: ['Do not carry high motor or heater currents (>2A) through thin 26AWG Dupont jumper leads.'],
      'ur-latn': ['Motor ki high current supply ke liye patli jumper wires ke bajaye moti power wire istemal karein.'],
    },
    description: {
      en: '2.54mm solderless patch leads for connecting microcontrollers, sensors, and breadboards.',
      'ur-latn': 'Arduino, breadboard aur sensors ko aapas mein connect karne wali Dupont jumper wires.',
    },
  },
};

export const COMPONENT_ESTIMATED_PKR: Record<string, number> = {
  'arduino-uno': 1450,
  'arduino-mega': 2850,
  'arduino-nano': 950,
  'esp32-devkit': 1350,
  'esp32-cam': 1750,
  'raspberry-pi': 18500,
  'l298n-driver': 480,
  'l293d-driver': 280,
  'tb6612fng-driver': 650,
  'ultrasonic-hcsr04': 240,
  'ir-sensor': 140,
  'pir-sensor': 290,
  dht11: 250,
  dht22: 680,
  mpu6050: 450,
  'moisture-sensor': 180,
  'servo-sg90': 380,
  'dc-motor': 260,
  led: 10,
  'resistor-220': 10,
  'capacitor-electrolytic': 25,
  'relay-module': 260,
  'oled-ssd1306': 690,
  'lcd-16x2-i2c': 620,
  breadboard: 320,
  'battery-pack': 420,
  'jumper-wires': 15,
};

export const TRUSTED_COMPONENT_LIST: TrustedComponentSpec[] = Object.values(TRUSTED_COMPONENT_SPECS);

export interface DetectedComponentResult {
  localId: string;
  componentName: string;
  modelNumber: string;
  matchedCatalogId: string;
  category: string;
  manufacturer: string;
  confidence: number;
  isUncertain: boolean;
  isUnknown: boolean;
  needsUserConfirmation: boolean;
  confirmationPrompt?: string;
  visuallySimilarVariants: string[];
  pinCount: number;
  pinNames: string[];
  pinFunctions: Array<{ pinName: string; pinFunction: string; voltage: string }>;
  pinCountVerified?: boolean;
  operatingVoltage: string;
  currentRating?: string;
  electricalSpecs: string;
  externalPowerRequired: boolean;
  estimatedPricePkr?: number;
  datasheetUrl?: string;
  groundingSources?: Array<{ title: string; url: string }>;
  compatibilityNotes?: string;
  visibleMarkings?: string[];
  visualFeatures?: string;
  verificationStatus?: VerificationStatus;
  isCustomCatalog?: boolean;
  safetyNotes: string[];
  notes: string;
}

export interface CustomComponentRecord {
  id: string;
  name: string;
  modelNumber: string;
  category: VisionComponentCategory;
  manufacturer: string;
  operatingVoltage: string;
  logicVoltage: string;
  currentRating: string;
  electricalSpecs: string;
  pins: TrustedPinSpec[];
  datasheetUrl: string;
  compatibilityNotes: string;
  visibleMarkings: string[];
  visuallySimilarVariants: string[];
  requiredLibraries: string[];
  externalPowerRequired: boolean;
  estimatedPricePkr: number;
  verificationSource: 'user-confirmed' | 'ai-lookup' | 'manual-entry';
  createdAt: string;
  updatedAt: string;
}

export interface VisionScanResponse {
  imageQuality: {
    acceptable: boolean;
    lighting: 'good' | 'dim' | 'overexposed';
    sharpness: 'sharp' | 'slightly-blurry' | 'blurry';
    framing: 'clear' | 'partial' | 'cluttered';
    issues: string[];
  };
  detectedComponents: DetectedComponentResult[];
  overallSummary: string;
  modelUsed?: string;
  disclaimer: string;
}

export interface ClientImageQualityReport {
  width: number;
  height: number;
  meanBrightness: number;
  sharpnessScore: number;
  acceptable: boolean;
  warnings: string[];
}

export interface WiringTableRow {
  fromDevice: string;
  fromPin: string;
  toDevice: string;
  toPin: string;
  signalRole: string;
  wireColorName: string;
  note: string;
}

export interface VisionGeneratedCircuitBundle {
  title: string;
  verifiedSpec: TrustedComponentSpec;
  targetBoard: VirtualComponentType;
  labState: VirtualLabWorkspaceState;
  assemblySteps: AssemblyStep[];
  wiringTable: WiringTableRow[];
  stepByStepInstructions: string[];
  powerRequirements: string;
  requiredLibraries: string[];
  troubleshootingGuide: Array<{ symptom: string; causeAndFix: string }>;
  safetyWarnings: string[];
  ercPassed: boolean;
  ercIssuesCount: number;
}

/**
 * Matches an arbitrary component name/model string returned by vision AI to our trusted database.
 */
export function matchTrustedComponentId(rawIdOrName: string): string | null {
  const clean = String(rawIdOrName || '').trim().toLowerCase();
  if (!clean || clean === 'unknown') return null;
  if (clean in TRUSTED_COMPONENT_SPECS) return clean;

  if (clean.includes('esp32-cam') || clean.includes('esp32 cam') || clean.includes('ov2640')) {
    return 'esp32-cam';
  }
  if (clean.includes('raspberry') || /\brpi\b/.test(clean)) return 'raspberry-pi';
  if (clean.includes('esp32')) return 'esp32-devkit';
  if (/\bmega\b|mega\s*2560|atmega2560/.test(clean)) return 'arduino-mega';
  if (/\bnano\b/.test(clean)) return 'arduino-nano';
  if (/\buno\b|atmega328/.test(clean)) return 'arduino-uno';
  if (clean.includes('l298')) return 'l298n-driver';
  if (clean.includes('l293')) return 'l293d-driver';
  if (clean.includes('tb6612')) return 'tb6612fng-driver';
  if (clean.includes('hc-sr04') || clean.includes('hcsr04') || clean.includes('ultrasonic')) {
    return 'ultrasonic-hcsr04';
  }
  if (clean.includes('pir') || clean.includes('hc-sr501') || clean.includes('hcsr501')) {
    return 'pir-sensor';
  }
  if (clean.includes('fc-51') || clean.includes('hw-201') || /\bir sensor\b|\binfrared\b/.test(clean)) {
    return 'ir-sensor';
  }
  if (clean.includes('dht22') || clean.includes('am2302')) return 'dht22';
  if (clean.includes('dht11') || clean.includes('dht')) return 'dht11';
  if (clean.includes('mpu6050') || clean.includes('mpu-6050') || clean.includes('gy-521')) {
    return 'mpu6050';
  }
  if (clean.includes('moisture') || clean.includes('soil') || clean.includes('yl-69')) {
    return 'moisture-sensor';
  }
  if (clean.includes('servo') || clean.includes('sg90') || clean.includes('mg90')) return 'servo-sg90';
  if (clean.includes('dc motor') || clean.includes('geared motor') || clean.includes('tt motor')) {
    return 'dc-motor';
  }
  if (clean.includes('oled') || clean.includes('ssd1306')) return 'oled-ssd1306';
  if (clean.includes('lcd') || clean.includes('16x2') || clean.includes('pcf8574')) return 'lcd-16x2-i2c';
  if (clean.includes('relay')) return 'relay-module';
  if (clean.includes('breadboard')) return 'breadboard';
  if (clean.includes('capacitor')) return 'capacitor-electrolytic';
  if (clean.includes('resistor')) return 'resistor-220';
  if (/\bled\b/.test(clean)) return 'led';
  if (clean.includes('battery') || clean.includes('power module') || clean.includes('mb102') || clean.includes('lm2596')) {
    return 'battery-pack';
  }
  if (clean.includes('jumper') || clean.includes('dupont') || /\bwire[s]?\b/.test(clean)) {
    return 'jumper-wires';
  }
  return null;
}

export const CUSTOM_COMPONENTS_STORAGE_KEY = 'robomentor_custom_components_v1';

export function slugifyComponentId(raw: string): string {
  const clean = String(raw || '')
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
  return clean || 'custom-component';
}

export function normalizeTrustedCategory(raw: string): VisionComponentCategory {
  const c = String(raw || '').toLowerCase();
  if (c.includes('microcontroller') || c.includes('mcu') || c.includes('sbc') || c.includes('board')) {
    return 'Microcontroller';
  }
  if (c.includes('motor driver') || c.includes('h-bridge') || c.includes('stepper driver')) {
    return 'Motor Driver';
  }
  if (c.includes('sensor') || c.includes('imu') || c.includes('gps') || c.includes('lidar')) {
    return 'Sensor';
  }
  if (c.includes('actuator') || c.includes('motor') || c.includes('servo') || c.includes('solenoid') || c.includes('pump')) {
    return 'Actuator';
  }
  if (c.includes('display') || c.includes('oled') || c.includes('lcd') || c.includes('tft') || c.includes('e-ink')) {
    return 'Display';
  }
  if (c.includes('resistor') || c.includes('capacitor') || c.includes('diode') || c.includes('led') || c.includes('transistor') || c.includes('mosfet') || c.includes('passive')) {
    return 'Discrete / Passive';
  }
  if (c.includes('power') || c.includes('battery') || c.includes('charger') || c.includes('regulator') || c.includes('buck') || c.includes('boost') || c.includes('breadboard')) {
    return 'Power & Prototyping';
  }
  if (c.includes('relay') || c.includes('switch')) {
    return 'Switching';
  }
  if (c.includes('comm') || c.includes('wifi') || c.includes('bluetooth') || c.includes('lora') || c.includes('rf') || c.includes('can') || c.includes('rs485') || c.includes('transceiver')) {
    return 'Communication';
  }
  if (c.includes('connector') || c.includes('header') || c.includes('terminal') || c.includes('jack')) {
    return 'Connector';
  }
  return 'IC / Logic';
}

export function safeDatasheetUrl(rawUrl: unknown): string | undefined {
  if (typeof rawUrl !== 'string') return undefined;
  const trimmed = rawUrl.trim();
  if (!trimmed) return undefined;
  try {
    const parsed = new URL(trimmed);
    if (parsed.protocol === 'https:' || parsed.protocol === 'http:') {
      return parsed.toString().slice(0, 512);
    }
  } catch {
    return undefined;
  }
  return undefined;
}

export function inferPinDirection(pinName: string, pinFunction: string): TrustedPinSpec['direction'] {
  const u = `${pinName} ${pinFunction}`.toUpperCase();
  if (/\b(GND|VSS|0V|GROUND|NEG|CATHODE)\b/.test(u)) return 'ground';
  if (/\b(VCC|VDD|VIN|VMOT|VM|5V|3V3|3\.3V|12V|VBAT|PWR|POWER)\b/.test(u)) return 'power';
  if (/\b(SDA|SCL|MOSI|MISO|SCK|CS|TX|RX|I2C|SPI|UART|CANH|CANL)\b/.test(u)) return 'bus';
  if (/\b(OUT|DOUT|AOUT|VOUT|ECHO|TXD|Q\d|OUTPUT)\b/.test(u)) return 'output';
  if (/\b(IN|TRIG|RXD|EN|STEP|DIR|PWM|CLK|INPUT)\b/.test(u)) return 'input';
  return 'bidirectional';
}

export function customRecordToTrustedSpec(rec: CustomComponentRecord): TrustedComponentSpec {
  const existingMatch = matchTrustedComponentId(`${rec.id} ${rec.modelNumber} ${rec.name}`);
  const inferredLabType: VirtualComponentType | null =
    existingMatch && TRUSTED_COMPONENT_SPECS[existingMatch]?.virtualLabType
      ? TRUSTED_COMPONENT_SPECS[existingMatch].virtualLabType
      : rec.pins.length > 0
      ? 'custom-module'
      : null;

  const normalizedPins: TrustedPinSpec[] = Array.isArray(rec.pins)
    ? rec.pins.map((p) => ({
        pinName: p.pinName,
        pinFunction: p.pinFunction,
        voltage: p.voltage,
        direction: p.direction || inferPinDirection(p.pinName, p.pinFunction),
      }))
    : [];

  return {
    id: rec.id,
    name: rec.name,
    modelNumber: rec.modelNumber || rec.name,
    category: normalizeTrustedCategory(rec.category),
    manufacturer: rec.manufacturer || 'User Verified / Generic',
    operatingVoltage: rec.operatingVoltage || '3.3V–5V (verify datasheet)',
    logicVoltage: rec.logicVoltage || rec.operatingVoltage || '3.3V / 5V',
    currentRating: rec.currentRating || undefined,
    electricalSpecs: rec.electricalSpecs || 'User-confirmed component specifications.',
    externalPowerRequired: Boolean(rec.externalPowerRequired),
    externalPowerNote: rec.compatibilityNotes || 'Verify polarity and voltage rail before applying power.',
    virtualLabType: inferredLabType,
    visuallySimilarVariants: Array.isArray(rec.visuallySimilarVariants) ? [...rec.visuallySimilarVariants] : [],
    requiredLibraries: Array.isArray(rec.requiredLibraries) ? [...rec.requiredLibraries] : [],
    estimatedPricePkr: Number.isFinite(rec.estimatedPricePkr) ? rec.estimatedPricePkr : 350,
    datasheetUrl: safeDatasheetUrl(rec.datasheetUrl),
    compatibilityNotes: rec.compatibilityNotes || undefined,
    visibleMarkings: Array.isArray(rec.visibleMarkings) ? [...rec.visibleMarkings] : [],
    isCustomCatalog: true,
    pins: normalizedPins,
    safetyWarnings: {
      en: [
        'Disconnect power before wiring custom modules and verify silkscreen pin labels against the datasheet.',
        ...(rec.compatibilityNotes ? [rec.compatibilityNotes] : []),
      ],
      'ur-latn': [
        'Wiring se pehle power disconnect karein aur module par likhi pins ko datasheet se verify karein.',
      ],
    },
    description: {
      en: rec.electricalSpecs || `${rec.name} (${rec.modelNumber}) saved in your component library.`,
      'ur-latn': `${rec.name} (${rec.modelNumber}) aapki saved component database mein mehfooz hai.`,
    },
  };
}

export function matchCustomComponentRecord(
  rawIdOrName: string,
  customComponents?: CustomComponentRecord[]
): CustomComponentRecord | null {
  if (!Array.isArray(customComponents) || customComponents.length === 0) return null;
  const clean = String(rawIdOrName || '').trim().toLowerCase();
  if (!clean || clean === 'unknown') return null;

  const exactId = customComponents.find((c) => c.id.toLowerCase() === clean);
  if (exactId) return exactId;

  const cleanSlug = slugifyComponentId(clean);
  const bySlugOrModel = customComponents.find((c) => {
    const cSlug = slugifyComponentId(c.id);
    const mSlug = slugifyComponentId(c.modelNumber);
    const nSlug = slugifyComponentId(c.name);
    if (cleanSlug && (cSlug === cleanSlug || mSlug === cleanSlug || nSlug === cleanSlug)) return true;
    const mLower = c.modelNumber.trim().toLowerCase();
    const nLower = c.name.trim().toLowerCase();
    if (mLower.length >= 3 && clean.includes(mLower)) return true;
    if (nLower.length >= 4 && clean.includes(nLower)) return true;
    return (c.visibleMarkings || []).some((mk) => mk.trim().length >= 3 && clean.includes(mk.trim().toLowerCase()));
  });
  return bySlugOrModel || null;
}

export function loadCustomComponentsLocal(): CustomComponentRecord[] {
  if (typeof window === 'undefined') return [];
  try {
    const raw = window.localStorage.getItem(CUSTOM_COMPONENTS_STORAGE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function saveCustomComponentsLocal(records: CustomComponentRecord[]): void {
  if (typeof window === 'undefined') return;
  try {
    window.localStorage.setItem(CUSTOM_COMPONENTS_STORAGE_KEY, JSON.stringify(records.slice(0, 200)));
  } catch {
    // ignore storage quota errors
  }
}

export function upsertCustomComponentLocal(record: CustomComponentRecord): CustomComponentRecord[] {
  const current = loadCustomComponentsLocal();
  const next = [record, ...current.filter((item) => item.id !== record.id)].slice(0, 200);
  saveCustomComponentsLocal(next);
  return next;
}

export function deleteCustomComponentLocal(id: string): CustomComponentRecord[] {
  const current = loadCustomComponentsLocal();
  const next = current.filter((item) => item.id !== id);
  saveCustomComponentsLocal(next);
  return next;
}

function isVagueOrUnidentifiedName(rawName: string): boolean {
  const lower = String(rawName || '').trim().toLowerCase();
  if (!lower) return true;
  if (/^(unknown|unidentified|uncertain|blurry|blurry black|unreadable|clutter|none|n\/a|object)/.test(lower)) {
    return true;
  }
  return false;
}

/**
 * Authoritatively hydrates detected AI components against TRUSTED_COMPONENT_SPECS,
 * user-saved custom components, and universal AI OCR/lookup results so component pinouts
 * are NEVER invented and uncertain identifications require confirmation.
 */
export function hydrateAndDeduplicateDetections(
  rawDetections: Array<Partial<DetectedComponentResult>>,
  customComponents?: CustomComponentRecord[]
): DetectedComponentResult[] {
  const deduped = new Map<string, DetectedComponentResult>();
  const list = Array.isArray(rawDetections) ? rawDetections : [];

  list.forEach((raw, idx) => {
    if (!raw || typeof raw !== 'object') {
      return;
    }
    const rawCatalogId = typeof raw.matchedCatalogId === 'string' ? raw.matchedCatalogId : '';
    const rawModelNumber = typeof raw.modelNumber === 'string' ? raw.modelNumber : '';
    const rawComponentName = typeof raw.componentName === 'string' ? raw.componentName : '';
    const rawManufacturer = typeof raw.manufacturer === 'string' ? raw.manufacturer : '';
    const rawCategory = typeof raw.category === 'string' ? raw.category : '';

    const rawMarkings = Array.isArray(raw.visibleMarkings)
      ? raw.visibleMarkings.filter((m): m is string => typeof m === 'string' && m.trim().length > 0).slice(0, 16)
      : [];
    const searchKey = `${rawCatalogId} ${rawModelNumber} ${rawComponentName} ${rawMarkings.join(' ')}`;

    const candidateMatch =
      matchTrustedComponentId(rawCatalogId) ||
      matchTrustedComponentId(`${rawModelNumber} ${rawComponentName}`);
    const customMatch = !candidateMatch ? matchCustomComponentRecord(searchKey, customComponents) : null;

    const rawConfidence = Number(raw.confidence ?? 0);
    const confidence = Number.isFinite(rawConfidence)
      ? Math.max(0, Math.min(100, Math.round(rawConfidence)))
      : 0;

    const spec = candidateMatch
      ? TRUSTED_COMPONENT_SPECS[candidateMatch]
      : customMatch
      ? customRecordToTrustedSpec(customMatch)
      : undefined;

    const hasConcreteUniversalName =
      !isVagueOrUnidentifiedName(rawComponentName) ||
      (!isVagueOrUnidentifiedName(rawModelNumber) && rawModelNumber.trim().length >= 2);
    const explicitUnknownFlag = Boolean(raw.isUnknown);
    const canTreatAsUniversalRecognized =
      !spec && !explicitUnknownFlag && confidence >= 40 && hasConcreteUniversalName;

    const isUnknown = (!spec && !canTreatAsUniversalRecognized) || confidence < 35 || explicitUnknownFlag;
    const isUncertain = isUnknown || Boolean(raw.isUncertain) || confidence < 72;

    const dedupKey = spec
      ? spec.id
      : canTreatAsUniversalRecognized
      ? `universal-${slugifyComponentId(rawModelNumber || rawComponentName || String(idx))}`
      : `unknown-${(rawComponentName || String(idx)).toLowerCase().trim()}`;
    const existing = deduped.get(dedupKey);
    if (existing && existing.confidence >= confidence) {
      return;
    }

    const localId =
      typeof raw.localId === 'string' && raw.localId.trim() ? raw.localId.trim() : `det-${idx + 1}`;
    const rawNotes = typeof raw.notes === 'string' ? raw.notes : '';
    const rawVisualFeatures =
      typeof raw.visualFeatures === 'string' && raw.visualFeatures.trim() ? raw.visualFeatures.trim() : undefined;
    const rawCurrentRating =
      typeof raw.currentRating === 'string' && raw.currentRating.trim() ? raw.currentRating.trim() : undefined;
    const rawDatasheet = safeDatasheetUrl(raw.datasheetUrl);
    const rawCompatibility =
      typeof raw.compatibilityNotes === 'string' && raw.compatibilityNotes.trim()
        ? raw.compatibilityNotes.trim()
        : undefined;

    if (spec && !isUnknown) {
      deduped.set(dedupKey, {
        localId,
        componentName: spec.name,
        modelNumber: rawModelNumber && rawModelNumber !== 'Unknown' ? rawModelNumber : spec.modelNumber,
        matchedCatalogId: spec.id,
        category: spec.category,
        manufacturer:
          rawManufacturer && rawManufacturer !== 'Unknown' ? rawManufacturer : spec.manufacturer,
        confidence,
        isUncertain,
        isUnknown: false,
        needsUserConfirmation: isUncertain,
        confirmationPrompt: isUncertain
          ? `Confidence is ${confidence}% or similar module variants exist. Please confirm this is ${spec.name} (${spec.modelNumber}) before adding to Virtual Lab.`
          : undefined,
        visuallySimilarVariants: [...spec.visuallySimilarVariants],
        pinCount: spec.pins.length,
        pinNames: spec.pins.map((p) => p.pinName),
        pinFunctions: spec.pins.map((p) => ({
          pinName: p.pinName,
          pinFunction: p.pinFunction,
          voltage: p.voltage,
        })),
        pinCountVerified: spec.pins.length > 0,
        operatingVoltage: spec.operatingVoltage,
        currentRating: spec.currentRating || rawCurrentRating,
        electricalSpecs: spec.electricalSpecs,
        externalPowerRequired: spec.externalPowerRequired,
        estimatedPricePkr: spec.estimatedPricePkr ?? COMPONENT_ESTIMATED_PKR[spec.id] ?? 350,
        datasheetUrl: spec.datasheetUrl || rawDatasheet,
        compatibilityNotes: spec.compatibilityNotes || rawCompatibility || spec.logicVoltage,
        visibleMarkings: rawMarkings.length > 0 ? rawMarkings : spec.visibleMarkings,
        visualFeatures: rawVisualFeatures,
        verificationStatus: spec.isCustomCatalog ? 'verified-saved-db' : 'verified-catalog',
        isCustomCatalog: Boolean(spec.isCustomCatalog),
        safetyNotes: [...spec.safetyWarnings.en],
        notes: rawNotes || spec.description.en,
      });
    } else if (canTreatAsUniversalRecognized) {
      const cleanName = rawComponentName.trim() || rawModelNumber.trim();
      const cleanModel =
        rawModelNumber.trim() && rawModelNumber.toLowerCase() !== 'unknown'
          ? rawModelNumber.trim()
          : cleanName;
      const slugId = slugifyComponentId(
        rawCatalogId && rawCatalogId !== 'unknown' ? rawCatalogId : cleanModel || cleanName
      );

      const safePinFunctions = Array.isArray(raw.pinFunctions)
        ? raw.pinFunctions
            .filter(
              (pf): pf is { pinName: string; pinFunction: string; voltage: string } =>
                Boolean(pf && typeof pf === 'object' && typeof pf.pinName === 'string' && pf.pinName.trim())
            )
            .slice(0, 40)
            .map((pf) => ({
              pinName: pf.pinName.trim(),
              pinFunction: typeof pf.pinFunction === 'string' && pf.pinFunction.trim() ? pf.pinFunction.trim() : 'Signal / I/O',
              voltage: typeof pf.voltage === 'string' && pf.voltage.trim() ? pf.voltage.trim() : 'Verify datasheet',
            }))
        : [];
      const safePinNames =
        safePinFunctions.length > 0
          ? safePinFunctions.map((p) => p.pinName)
          : Array.isArray(raw.pinNames)
          ? raw.pinNames.filter((s): s is string => typeof s === 'string' && s.trim().length > 0).slice(0, 40)
          : [];

      const safeVariants = Array.isArray(raw.visuallySimilarVariants)
        ? raw.visuallySimilarVariants.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : [];

      const opVoltage =
        typeof raw.operatingVoltage === 'string' &&
        raw.operatingVoltage.trim() &&
        !/unknown/i.test(raw.operatingVoltage)
          ? raw.operatingVoltage.trim()
          : 'Unverified — check datasheet/silkscreen before powering';
      const hasPins = safePinFunctions.length > 0 || safePinNames.length > 0;

      deduped.set(dedupKey, {
        localId,
        componentName: cleanName,
        modelNumber: cleanModel,
        matchedCatalogId: slugId,
        category: rawCategory.trim() ? normalizeTrustedCategory(rawCategory) : 'IC / Logic',
        manufacturer:
          rawManufacturer.trim() && rawManufacturer.toLowerCase() !== 'unknown'
            ? rawManufacturer.trim()
            : 'Verify IC markings / Vendor',
        confidence,
        isUncertain: confidence < 78 || Boolean(raw.isUncertain) || !hasPins,
        isUnknown: false,
        needsUserConfirmation: true,
        confirmationPrompt:
          typeof raw.confirmationPrompt === 'string' && raw.confirmationPrompt.trim()
            ? raw.confirmationPrompt.trim()
            : `Universal component detected (${cleanModel}) outside the built-in 27-part catalog. Confirm model & pinout or run "Lookup Specs" to save it to your Component DB.`,
        visuallySimilarVariants: safeVariants,
        pinCount: Math.max(Number(raw.pinCount || 0) || 0, safePinNames.length),
        pinNames: safePinNames,
        pinFunctions:
          safePinFunctions.length > 0
            ? safePinFunctions
            : safePinNames.map((n) => ({
                pinName: n,
                pinFunction: 'Observed on silkscreen — confirm function',
                voltage: opVoltage,
              })),
        pinCountVerified: hasPins && confidence >= 72,
        operatingVoltage: opVoltage,
        currentRating: rawCurrentRating,
        electricalSpecs:
          typeof raw.electricalSpecs === 'string' && raw.electricalSpecs.trim()
            ? raw.electricalSpecs.trim()
            : 'Detected via visual features & OCR. Run "Lookup Specs" or confirm datasheet ratings before powering.',
        externalPowerRequired: Boolean(raw.externalPowerRequired),
        estimatedPricePkr:
          typeof raw.estimatedPricePkr === 'number' && Number.isFinite(raw.estimatedPricePkr) && raw.estimatedPricePkr > 0
            ? Math.round(raw.estimatedPricePkr)
            : 350,
        datasheetUrl: rawDatasheet,
        groundingSources: Array.isArray(raw.groundingSources) ? raw.groundingSources : undefined,
        compatibilityNotes:
          rawCompatibility ||
          'Verify logic voltage (3.3V vs 5V) against your target controller before connecting GPIO lines.',
        visibleMarkings: rawMarkings,
        visualFeatures: rawVisualFeatures,
        verificationStatus: hasPins ? 'ai-knowledge-verify' : 'unverified-estimate',
        isCustomCatalog: false,
        safetyNotes:
          Array.isArray(raw.safetyNotes) && raw.safetyNotes.length > 0
            ? raw.safetyNotes.filter((s): s is string => typeof s === 'string' && s.trim().length > 0)
            : [
                'Universal component recognized outside static catalog — double-check VCC/GND silkscreen and voltage rating before applying power.',
              ],
        notes:
          rawNotes ||
          `${cleanName} (${cleanModel}) identified from visual & OCR analysis. Confirm details and save to your Component DB.`,
      });
    } else {
      const safeVariants = Array.isArray(raw.visuallySimilarVariants)
        ? raw.visuallySimilarVariants.filter((v): v is string => typeof v === 'string' && v.trim().length > 0)
        : [];
      deduped.set(dedupKey, {
        localId,
        componentName: rawComponentName.trim() || 'Unidentified Electronic Component',
        modelNumber: rawModelNumber.trim() || 'Uncertain / Unconfirmed',
        matchedCatalogId: candidateMatch || 'unknown',
        category: rawCategory.trim() || 'Uncertain',
        manufacturer: rawManufacturer.trim() || 'Unidentifiable',
        confidence,
        isUncertain: true,
        isUnknown: true,
        needsUserConfirmation: true,
        confirmationPrompt:
          typeof raw.confirmationPrompt === 'string' && raw.confirmationPrompt.trim()
            ? raw.confirmationPrompt
            : 'Exact component model could not be verified reliably from the image. Enter visible part markings below to Lookup Specs, upload a clearer close-up, or add details manually.',
        visuallySimilarVariants:
          safeVariants.length > 0 ? safeVariants : spec?.visuallySimilarVariants ? [...spec.visuallySimilarVariants] : [],
        pinCount: 0,
        pinNames: [],
        pinFunctions: [],
        pinCountVerified: false,
        operatingVoltage: 'Unverified — check datasheet/silkscreen before powering',
        currentRating: undefined,
        electricalSpecs:
          typeof raw.electricalSpecs === 'string' && raw.electricalSpecs.trim()
            ? raw.electricalSpecs
            : 'Pinout withheld intentionally because model could not be verified.',
        externalPowerRequired: Boolean(raw.externalPowerRequired),
        datasheetUrl: undefined,
        compatibilityNotes: rawCompatibility,
        visibleMarkings: rawMarkings,
        visualFeatures: rawVisualFeatures,
        verificationStatus: 'unverified-estimate',
        safetyNotes: [
          'Model identification is uncertain — do NOT apply power until you verify the exact PCB silkscreen and datasheet.',
        ],
        notes:
          rawNotes ||
          'Could not confidently confirm this component. Retake photo in brighter light focusing on chip markings, or enter the model number for spec lookup.',
      });
    }
  });

  return Array.from(deduped.values());
}

/**
 * Generates an ERC-verified 3D Virtual Lab circuit + complete pin table + bilingual guide
 * for ANY verified component from the Vision Scanner (built-in catalog or saved custom DB).
 */
export function generateVisionCircuitPackage(
  specId: string,
  preferredBoard: VirtualComponentType = 'arduino-uno',
  language: VisionLanguage = 'en',
  customSpec?: TrustedComponentSpec
): VisionGeneratedCircuitBundle {
  const spec = customSpec || TRUSTED_COMPONENT_SPECS[specId] || TRUSTED_COMPONENT_SPECS['arduino-uno'];
  const isUr = language === 'ur-latn';

  // If scanned item IS an MCU/SBC, make that scanned item the primary controller
  const scannedIsMcu = spec.category === 'Microcontroller' && spec.virtualLabType;
  const boardType: VirtualComponentType = scannedIsMcu
    ? (spec.virtualLabType as VirtualComponentType)
    : preferredBoard;
  const mcuDef = COMPONENT_DEF_MAP[boardType] || COMPONENT_DEF_MAP['arduino-uno'];
  const is3v3Mcu = mcuDef.operatingVoltage === 3.3;

  const components: PlacedComponent[] = [];
  const wires: VirtualWire[] = [];
  let wireSeq = 1;

  const mcu: PlacedComponent = {
    id: 'vis-mcu',
    type: boardType,
    label: mcuDef.shortLabel,
    x: 340,
    y: 85,
  };
  components.push(mcu);

  const bb: PlacedComponent = {
    id: 'vis-bb',
    type: 'breadboard',
    label: '400-Tie Breadboard',
    x: 318,
    y: 430,
  };
  components.push(bb);

  const mcuVccPin =
    is3v3Mcu
      ? mcuDef.pins.find((p) => p.id === '3V3')?.id || '3V3'
      : mcuDef.pins.find((p) => p.id === '5V')?.id || '5V';
  const mcu5vPin =
    mcuDef.pins.find((p) => p.id === '5V')?.id ||
    mcuDef.pins.find((p) => p.id === 'VIN')?.id ||
    mcuVccPin;
  const mcuGndPin = mcuDef.pins.find((p) => p.role === 'gnd')?.id || 'GND';
  const i2cPins = mcuDef.pins.filter((p) => p.role === 'i2c');
  const i2cSdaPin =
    i2cPins.find((p) => p.id.includes('SDA') || p.label.includes('SDA'))?.id ||
    i2cPins[0]?.id ||
    'A4';
  const i2cSclPin =
    i2cPins.find((p) => p.id.includes('SCL') || p.label.includes('SCL'))?.id ||
    i2cPins[1]?.id ||
    'A5';

  const assignedMcuPins = new Set<string>();
  const pickPin = (roles: string[], avoid: string[] = []): string => {
    const usedIds = new Set([
      ...assignedMcuPins,
      ...wires.flatMap((w) => [
        w.fromComponentId === mcu.id ? w.fromPinId : '',
        w.toComponentId === mcu.id ? w.toPinId : '',
      ]),
    ]);
    const avoidSet = new Set(['RESET', 'EN', 'GPIO0', 'GPIO12', 'GPIO34', 'GPIO35', ...avoid]);
    for (const r of roles) {
      const found = mcuDef.pins.find(
        (p) => p.role === r && !usedIds.has(p.id) && !avoidSet.has(p.id)
      );
      if (found) {
        assignedMcuPins.add(found.id);
        return found.id;
      }
    }
    const fallback = mcuDef.pins.find(
      (p) =>
        (p.role === 'digital' || p.role === 'pwm' || p.role === 'analog') &&
        !usedIds.has(p.id) &&
        !avoidSet.has(p.id)
    );
    const chosen = fallback?.id || mcuDef.pins[mcuDef.pins.length - 1].id;
    assignedMcuPins.add(chosen);
    return chosen;
  };

  const wirePair = (
    fromComp: PlacedComponent,
    fromPinId: string,
    toComp: PlacedComponent,
    toPinId: string,
    label: string
  ) => {
    const compMap = new Map(components.map((c) => [c.id, c]));
    const draft: VirtualWire = {
      id: `vw-${wireSeq++}`,
      fromComponentId: fromComp.id,
      fromPinId,
      toComponentId: toComp.id,
      toPinId,
      color: DEFAULT_WIRE_COLOR_CONFIG.signal,
      label,
    };
    draft.color = resolveConfigurableWireColor(draft, compMap, DEFAULT_WIRE_COLOR_CONFIG);
    wires.push(draft);
  };

  wirePair(mcu, mcuVccPin, bb, 'VCC_IN', is3v3Mcu ? '3.3V RAIL' : '5V RAIL');
  wirePair(mcu, mcuGndPin, bb, 'GND_IN', 'GND RAIL');

  let firmwareCode = '';
  const stepByStepInstructions: string[] = [];
  const troubleshootingGuide: Array<{ symptom: string; causeAndFix: string }> = [];
  let title = `${mcuDef.shortLabel} + ${spec.name}`;

  if (spec.id === 'l298n-driver' || spec.id === 'l293d-driver' || spec.id === 'tb6612fng-driver' || spec.id === 'dc-motor') {
    title = `${mcuDef.shortLabel} + ${spec.name} Dual DC Motor Drive`;
    const battery: PlacedComponent = {
      id: 'vis-bat',
      type: 'battery-pack',
      label: '7.4V Battery Pack',
      x: 40,
      y: 430,
    };
    const drv: PlacedComponent = {
      id: 'vis-drv',
      type: 'l298n-driver',
      label: spec.id === 'dc-motor' ? 'L298N Motor Driver' : spec.modelNumber.split('/')[0].trim(),
      x: 630,
      y: 110,
    };
    const m1: PlacedComponent = {
      id: 'vis-m1',
      type: 'dc-motor',
      label: 'DC Motor A (Left)',
      x: 870,
      y: 65,
    };
    const m2: PlacedComponent = {
      id: 'vis-m2',
      type: 'dc-motor',
      label: 'DC Motor B (Right)',
      x: 870,
      y: 205,
    };
    components.push(battery, drv, m1, m2);

    const enaPin = pickPin(['pwm', 'digital']);
    const in1Pin = pickPin(['digital', 'pwm']);
    const in2Pin = pickPin(['digital', 'pwm']);
    const in3Pin = pickPin(['digital', 'pwm']);

    // Battery -> L298N power & Common Ground to Breadboard/MCU
    wirePair(battery, 'VCC', drv, 'VCC', 'VMOT 7.4V');
    wirePair(battery, 'GND', bb, 'GND_IN', 'BATTERY GND');
    wirePair(bb, 'GND_OUT', drv, 'GND', 'COMMON GND');

    // Control signals MCU -> L298N (with 220Ω GPIO protection when driven from 3.3V ESP32/Pi)
    if (is3v3Mcu) {
      const rEna: PlacedComponent = { id: 'vis-rena', type: 'resistor-220', label: 'R ENA 220Ω', x: 505, y: 95 };
      const rIn1: PlacedComponent = { id: 'vis-rin1', type: 'resistor-220', label: 'R IN1 220Ω', x: 505, y: 155 };
      const rIn2: PlacedComponent = { id: 'vis-rin2', type: 'resistor-220', label: 'R IN2 220Ω', x: 505, y: 215 };
      const rIn3: PlacedComponent = { id: 'vis-rin3', type: 'resistor-220', label: 'R IN3 220Ω', x: 505, y: 275 };
      components.push(rEna, rIn1, rIn2, rIn3);
      wirePair(mcu, enaPin, rEna, 'P1', 'ENA PWM');
      wirePair(rEna, 'P2', drv, 'ENA', 'ENA~');
      wirePair(mcu, in1Pin, rIn1, 'P1', 'IN1 DIR');
      wirePair(rIn1, 'P2', drv, 'IN1', 'IN1');
      wirePair(mcu, in2Pin, rIn2, 'P1', 'IN2 DIR');
      wirePair(rIn2, 'P2', drv, 'IN2', 'IN2');
      wirePair(mcu, in3Pin, rIn3, 'P1', 'IN3 DIR');
      wirePair(rIn3, 'P2', drv, 'IN3', 'IN3');
    } else {
      wirePair(mcu, enaPin, drv, 'ENA', 'ENA PWM');
      wirePair(mcu, in1Pin, drv, 'IN1', 'IN1 DIR');
      wirePair(mcu, in2Pin, drv, 'IN2', 'IN2 DIR');
      wirePair(mcu, in3Pin, drv, 'IN3', 'IN3 DIR');
    }

    // Motors A & B
    wirePair(drv, 'OUT1', m1, 'M_POS', 'M1+');
    wirePair(drv, 'OUT2', m1, 'M_NEG', 'M1-');
    wirePair(drv, 'OUT3', m2, 'M_POS', 'M2+');
    wirePair(drv, 'OUT4', m2, 'M_NEG', 'M2-');

    const num = (p: string) => p.replace(/[^\d]/g, '') || '5';
    firmwareCode = `// ${title} — Generated from AI Vision Scanner
const int ENA_PIN = ${num(enaPin)};
const int IN1_PIN = ${num(in1Pin)};
const int IN2_PIN = ${num(in2Pin)};
const int IN3_PIN = ${num(in3Pin)};

void setup() {
  Serial.begin(115200);
  pinMode(ENA_PIN, OUTPUT);
  pinMode(IN1_PIN, OUTPUT);
  pinMode(IN2_PIN, OUTPUT);
  pinMode(IN3_PIN, OUTPUT);
}

void loop() {
  // Forward Cruise
  digitalWrite(IN1_PIN, HIGH);
  digitalWrite(IN2_PIN, LOW);
  digitalWrite(IN3_PIN, HIGH);
  analogWrite(ENA_PIN, 210);
  Serial.println("DRIVE: Motors forward @ PWM 210");
  delay(2000);

  // Reverse Check
  digitalWrite(IN1_PIN, LOW);
  digitalWrite(IN2_PIN, HIGH);
  digitalWrite(IN3_PIN, LOW);
  analogWrite(ENA_PIN, 165);
  Serial.println("DRIVE: Motors reverse @ PWM 165");
  delay(1500);
}`;

    if (isUr) {
      stepByStepInstructions.push(
        'Power band rakhein: Wiring shuru karne se pehle USB aur Battery switch off kar dein.',
        'Common Ground (GND) jodein: 7.4V Battery (-) aur Arduino GND ko Breadboard (-) rail par aapas mein connect karein, aur wahan se L298N GND jodein.',
        'Motor Battery lagayein: 7.4V Battery (+) ko L298N ke 12V/VMS terminal se connect karein (Arduino 5V pin se motor na chalayein).',
        `Enable aur Input pins jodein: ${mcuDef.shortLabel} ki ${enaPin} ko ENA (jumper hata kar), ${in1Pin} ko IN1, ${in2Pin} ko IN2, aur ${in3Pin} ko IN3 se connect karein.`,
        'Dono DC Motors lagayein: Left motor ko OUT1/OUT2 aur Right motor ko OUT3/OUT4 screw terminals par tight karein.',
        'Virtual Lab mein "Run" dabayein aur motors ki direction aur speed test karein.'
      );
      troubleshootingGuide.push(
        {
          symptom: 'Motor bilkul nahi ghoom rahi ya sirf buzz kar rahi hai',
          causeAndFix: 'ENA jumper laga hai ya PWM signal missing hai; check karein ke Battery GND aur Arduino GND common rail par jude hain.',
        },
        {
          symptom: 'Motor ulta ghoom rahi hai',
          causeAndFix: 'OUT1 aur OUT2 par motor ki dono wires aapas mein swap kar dein ya code mein IN1/IN2 HIGH/LOW palat dein.',
        }
      );
    } else {
      stepByStepInstructions.push(
        'Disconnect all power: Unplug USB and switch OFF the 7.4V battery pack before touching wires.',
        'Establish Common Ground: Connect Battery (-), Arduino GND, and L298N GND together on the breadboard (-) rail.',
        'Wire Motor Power Supply: Connect the 7.4V Battery (+) exclusively to the driver VMS/12V input — never draw motor current from Arduino 5V.',
        `Connect Enable & Direction pins: Wire ${mcuDef.shortLabel} ${enaPin} → ENA (remove plastic jumper), ${in1Pin} → IN1, ${in2Pin} → IN2, ${in3Pin} → IN3.`,
        'Attach both DC motors: Secure Motor A leads into OUT1/OUT2 and Motor B leads into OUT3/OUT4.',
        'Press Run in Virtual Lab to verify PWM duty cycle and bidirectional motor rotation before testing hardware.'
      );
      troubleshootingGuide.push(
        {
          symptom: 'Motors hum without spinning or Arduino resets',
          causeAndFix: 'Missing Common GND between battery and MCU, or motors are drawing power from USB instead of the external 7.4V battery.',
        },
        {
          symptom: 'Motors spin at full speed ignoring PWM',
          causeAndFix: 'Remove the plastic shunt jumper over ENA/ENB on the L298N header before wiring your PWM pin.',
        }
      );
    }
  } else if (spec.id === 'ultrasonic-hcsr04') {
    const us: PlacedComponent = {
      id: 'vis-us',
      type: 'ultrasonic-hcsr04',
      label: 'HC-SR04 Ultrasonic',
      x: 50,
      y: 110,
      sensorValue: 55,
    };
    const rAlert: PlacedComponent = {
      id: 'vis-res',
      type: 'resistor-220',
      label: 'R1 220Ω',
      x: 655,
      y: 120,
    };
    const ledAlert: PlacedComponent = {
      id: 'vis-led',
      type: 'led',
      label: 'Proximity LED',
      x: 820,
      y: 110,
      color: '#ef4444',
    };
    components.push(us, rAlert, ledAlert);

    const trigPin = pickPin(['digital', 'pwm']);
    const echoPin = pickPin(['digital', 'pwm']);
    const ledPin = pickPin(['digital', 'pwm']);

    // HC-SR04 requires 5V VCC
    wirePair(mcu, mcu5vPin, us, 'VCC', '5V VCC');
    wirePair(bb, 'GND_OUT', us, 'GND', 'GND');
    if (is3v3Mcu) {
      const rTrig: PlacedComponent = {
        id: 'vis-rtrig',
        type: 'resistor-220',
        label: 'TRIG 220Ω Guard',
        x: 205,
        y: 165,
      };
      const rLvl: PlacedComponent = {
        id: 'vis-rlvl',
        type: 'resistor-10k',
        label: 'ECHO 3.3V Level Divider',
        x: 205,
        y: 235,
      };
      components.push(rTrig, rLvl);
      wirePair(mcu, trigPin, rTrig, 'P1', 'TRIG');
      wirePair(rTrig, 'P2', us, 'TRIG', 'TRIG 3.3V');
      wirePair(us, 'ECHO', rLvl, 'P1', '5V ECHO');
      wirePair(rLvl, 'P2', mcu, echoPin, '3.3V SAFE ECHO');
    } else {
      wirePair(mcu, trigPin, us, 'TRIG', 'TRIG');
      wirePair(mcu, echoPin, us, 'ECHO', 'ECHO');
    }

    wirePair(mcu, ledPin, rAlert, 'P1', 'ALERT');
    wirePair(rAlert, 'P2', ledAlert, 'A', 'LED+');
    wirePair(ledAlert, 'K', bb, 'GND_OUT', 'GND');

    const num = (p: string) => p.replace(/[^\d]/g, '') || '7';
    firmwareCode = `// ${title} — Generated from AI Vision Scanner
const int TRIG_PIN = ${num(trigPin)};
const int ECHO_PIN = ${num(echoPin)};
const int ALERT_LED = ${num(ledPin)};

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(ALERT_LED, OUTPUT);
}

void loop() {
  digitalWrite(TRIG_PIN, LOW);
  delayMicroseconds(2);
  digitalWrite(TRIG_PIN, HIGH);
  delayMicroseconds(10);
  digitalWrite(TRIG_PIN, LOW);

  long durationUs = pulseIn(ECHO_PIN, HIGH, 25000UL);
  long distanceCm = durationUs == 0 ? 400 : (durationUs * 0.0343) / 2;
  digitalWrite(ALERT_LED, distanceCm < 30 ? HIGH : LOW);
  Serial.print("Distance cm: ");
  Serial.println(distanceCm);
  delay(120);
}`;

    if (isUr) {
      stepByStepInstructions.push(
        'Power band karein aur HC-SR04 ko Breadboard par lagayein.',
        `VCC ko ${mcuDef.shortLabel} ki 5V pin aur GND ko common (-) rail se jodein.`,
        `TRIG ko ${trigPin} aur ECHO ko ${echoPin}${is3v3Mcu ? ' (10kΩ voltage-divider protection ke sath)' : ''} se jodein.`,
        `220Ω resistor ke zariye ${ledPin} ko Alert LED se connect karein.`,
        'Virtual Lab mein slider hilakar distance change karein aur LED trigger test karein.'
      );
      troubleshootingGuide.push({
        symptom: 'Distance hamesha 0 cm ya 400 cm show ho raha hai',
        causeAndFix: 'Check karein TRIG aur ECHO pins swap to nahi ho gayin, aur HC-SR04 ko poori 5V supply mil rahi hai.',
      });
    } else {
      stepByStepInstructions.push(
        'Disconnect USB power before seating HC-SR04 onto the breadboard.',
        `Connect HC-SR04 VCC to 5V (${mcu5vPin}) and GND to the breadboard GND rail.`,
        `Wire TRIG to ${trigPin} and ECHO to ${echoPin}${is3v3Mcu ? ' via a 3.3V protection resistor divider' : ''}.`,
        `Wire the 220Ω resistor and status LED from ${ledPin} to GND.`,
        'Run the simulation and drag the Ultrasonic Distance slider to verify threshold alerts.'
      );
      troubleshootingGuide.push({
        symptom: 'Sensor always reads 0 cm or max range',
        causeAndFix: 'Ensure HC-SR04 is fed 5V (not 3.3V) and verify TRIG and ECHO are not swapped.',
      });
    }
  } else if (spec.id === 'dht11' || spec.id === 'dht22') {
    const dht: PlacedComponent = {
      id: 'vis-dht',
      type: 'dht11',
      label: spec.name.split(' ')[0],
      x: 55,
      y: 120,
      sensorValue: 26,
      secondaryValue: 55,
    };
    const disp: PlacedComponent = {
      id: 'vis-disp',
      type: is3v3Mcu ? 'oled-ssd1306' : 'lcd-16x2-i2c',
      label: is3v3Mcu ? 'SSD1306 OLED' : '16x2 I2C LCD',
      x: 660,
      y: 120,
    };
    components.push(dht, disp);
    const dataPin = pickPin(['digital', 'pwm']);

    wirePair(bb, 'VCC_OUT', dht, 'VCC', is3v3Mcu ? '3.3V' : '5V');
    wirePair(bb, 'GND_OUT', dht, 'GND', 'GND');
    wirePair(dht, 'DATA', mcu, dataPin, 'DHT DATA');

    wirePair(is3v3Mcu ? bb : mcu, is3v3Mcu ? 'VCC_OUT' : mcu5vPin, disp, 'VCC', 'VCC');
    wirePair(bb, 'GND_OUT', disp, 'GND', 'GND');
    wirePair(mcu, i2cSdaPin, disp, 'SDA', 'I2C SDA');
    wirePair(mcu, i2cSclPin, disp, 'SCL', 'I2C SCL');

    const num = (p: string) => p.replace(/[^\d]/g, '') || '4';
    firmwareCode = `// ${title} — Generated from AI Vision Scanner
#include <DHT.h>
const int DHT_PIN = ${num(dataPin)};
DHT dht(DHT_PIN, ${spec.id === 'dht22' ? 'DHT22' : 'DHT11'});

void setup() {
  Serial.begin(115200);
  dht.begin();
}

void loop() {
  float t = dht.readTemperature();
  float h = dht.readHumidity();
  Serial.print("Temp C: "); Serial.print(t);
  Serial.print(" | Humidity %: "); Serial.println(h);
  delay(2000);
}`;
    stepByStepInstructions.push(
      isUr
        ? `Power band kar ke ${spec.name} ki VCC, GND aur DATA (${dataPin}) pins connect karein.`
        : `Disconnect power, then connect ${spec.name} VCC, GND, and DATA to ${dataPin}.`,
      isUr
        ? `I2C display ko ${i2cSdaPin} (SDA) aur ${i2cSclPin} (SCL) se jodein.`
        : `Wire the I2C display SDA → ${i2cSdaPin} and SCL → ${i2cSclPin}.`
    );
    troubleshootingGuide.push({
      symptom: isUr ? 'Serial Monitor par NaN aa raha hai' : 'Serial Monitor prints NaN',
      causeAndFix: isUr
        ? 'PCB par VCC/DATA ka order check karein aur delay kam az kam 2000ms rakhein.'
        : 'Confirm breakout VCC/DATA pin order and keep polling interval >= 2000ms.',
    });
  } else if (spec.id === 'servo-sg90') {
    const bat: PlacedComponent = { id: 'vis-bat', type: 'battery-pack', label: '5V External Supply', x: 40, y: 430 };
    const srv: PlacedComponent = { id: 'vis-srv', type: 'servo-sg90', label: 'SG90 Servo', x: 660, y: 140 };
    components.push(bat, srv);
    const pwmPin = pickPin(['pwm', 'digital']);
    wirePair(bat, 'VCC', srv, 'VCC', 'SERVO 5V');
    wirePair(bat, 'GND', bb, 'GND_IN', 'COMMON GND');
    wirePair(bb, 'GND_OUT', srv, 'GND', 'GND');
    if (is3v3Mcu) {
      const rPwm: PlacedComponent = {
        id: 'vis-rpwm',
        type: 'resistor-220',
        label: 'PWM 220Ω Guard',
        x: 560,
        y: 145,
      };
      components.push(rPwm);
      wirePair(mcu, pwmPin, rPwm, 'P1', 'SERVO PWM');
      wirePair(rPwm, 'P2', srv, 'PWM', 'PWM SIG');
    } else {
      wirePair(mcu, pwmPin, srv, 'PWM', 'SERVO PWM');
    }

    const num = (p: string) => p.replace(/[^\d]/g, '') || '9';
    firmwareCode = `// ${title} — Generated from AI Vision Scanner
#include <Servo.h>
Servo servo1;
const int SERVO_PIN = ${num(pwmPin)};

void setup() {
  Serial.begin(115200);
  servo1.attach(SERVO_PIN);
}

void loop() {
  servo1.write(30);  delay(800);
  servo1.write(90);  delay(800);
  servo1.write(150); delay(800);
}`;
    stepByStepInstructions.push(
      isUr
        ? 'Power off kar ke external 5V supply ka GND aur Arduino GND Breadboard par common karein.'
        : 'Power off first, then tie external 5V supply GND and MCU GND together on the breadboard.',
      isUr
        ? `Servo ki Orange wire ${pwmPin} par, Red +5V par aur Brown GND par jodein.`
        : `Connect Orange Signal → ${pwmPin}, Red → +5V external rail, Brown → Common GND.`
    );
    troubleshootingGuide.push({
      symptom: isUr ? 'Servo jhatke kha rahi hai ya board reset ho raha hai' : 'Servo jitters or MCU resets during sweep',
      causeAndFix: isUr
        ? 'Common GND missing hai ya supply current kam hai.'
        : 'Ensure external 5V supply shares Common GND with the MCU.',
    });
  } else if (spec.id === 'oled-ssd1306' || spec.id === 'lcd-16x2-i2c') {
    const isOled = spec.id === 'oled-ssd1306';
    const disp: PlacedComponent = {
      id: 'vis-disp',
      type: isOled ? 'oled-ssd1306' : 'lcd-16x2-i2c',
      label: spec.name,
      x: 660,
      y: 140,
    };
    components.push(disp);
    wirePair(isOled ? bb : mcu, isOled ? 'VCC_OUT' : mcu5vPin, disp, 'VCC', isOled ? 'VCC' : '5V');
    wirePair(bb, 'GND_OUT', disp, 'GND', 'GND');
    if (!isOled && is3v3Mcu) {
      const rSda: PlacedComponent = { id: 'vis-rsda', type: 'resistor-220', label: 'SDA Guard', x: 550, y: 145 };
      const rScl: PlacedComponent = { id: 'vis-rscl', type: 'resistor-220', label: 'SCL Guard', x: 550, y: 215 };
      components.push(rSda, rScl);
      wirePair(mcu, i2cSdaPin, rSda, 'P1', 'SDA');
      wirePair(rSda, 'P2', disp, 'SDA', 'SDA');
      wirePair(mcu, i2cSclPin, rScl, 'P1', 'SCL');
      wirePair(rScl, 'P2', disp, 'SCL', 'SCL');
    } else {
      wirePair(mcu, i2cSdaPin, disp, 'SDA', 'SDA');
      wirePair(mcu, i2cSclPin, disp, 'SCL', 'SCL');
    }

    firmwareCode = isOled
      ? `// ${title} — SSD1306 I2C OLED Demo
#include <Wire.h>
#include <Adafruit_GFX.h>
#include <Adafruit_SSD1306.h>
Adafruit_SSD1306 display(128, 64, &Wire, -1);

void setup() {
  Serial.begin(115200);
  display.begin(SSD1306_SWITCHCAPVCC, 0x3C);
  display.clearDisplay();
  display.setTextSize(1);
  display.setTextColor(WHITE);
  display.setCursor(0, 10);
  display.println("RoboMentor Vision OK");
  display.display();
}
void loop() {}`
      : `// ${title} — 16x2 I2C LCD Demo
#include <Wire.h>
#include <LiquidCrystal_I2C.h>
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  Serial.begin(115200);
  lcd.init();
  lcd.backlight();
  lcd.setCursor(0, 0);
  lcd.print("RoboMentor OK");
}
void loop() {}`;

    stepByStepInstructions.push(
      isUr
        ? `Power off kar ke Display ki VCC/GND pins verify karein aur SDA → ${i2cSdaPin}, SCL → ${i2cSclPin} jodein.`
        : `Verify VCC/GND silkscreen polarity first, then connect SDA → ${i2cSdaPin} and SCL → ${i2cSclPin}.`
    );
    troubleshootingGuide.push({
      symptom: isUr ? 'Screen blank hai' : 'Display stays blank',
      causeAndFix: isUr
        ? 'I2C address 0x3C/0x27 ya SDA/SCL swap check karein.'
        : 'Confirm I2C address (0x3C OLED / 0x27 or 0x3F LCD) and verify SDA/SCL aren’t swapped.',
    });
  } else {
    // Generic verified integration: MCU + Breadboard + Decoupling Cap + Verified component (or Sensor/Relay/LED)
    const cap: PlacedComponent = {
      id: 'vis-cap',
      type: 'capacitor-electrolytic',
      label: '100µF Decoupling',
      x: 645,
      y: 440,
    };
    components.push(cap);
    wirePair(bb, 'VCC_OUT', cap, 'POS', '+RAIL');
    wirePair(cap, 'NEG', bb, 'GND_OUT', '-RAIL');

    const compType = spec.virtualLabType;
    if (compType && compType !== boardType && compType !== 'breadboard' && compType !== 'capacitor-electrolytic') {
      const customPins =
        compType === 'custom-module'
          ? spec.pins.slice(0, 12).map((p, pidx) => {
              const role =
                p.direction === 'ground'
                  ? 'gnd'
                  : p.direction === 'power'
                  ? 'power'
                  : /SDA|SCL/i.test(p.pinName)
                  ? 'i2c'
                  : /MOSI|MISO|SCK|CS/i.test(p.pinName)
                  ? 'spi'
                  : /TX|RX/i.test(p.pinName)
                  ? 'uart'
                  : /A0|AO|ANALOG/i.test(p.pinName)
                  ? 'analog'
                  : 'digital';
              return {
                id: p.pinName.replace(/\s+/g, '_').slice(0, 16) || `P${pidx + 1}`,
                label: p.pinName.slice(0, 14),
                role: role as 'power' | 'gnd' | 'i2c' | 'spi' | 'uart' | 'analog' | 'digital',
                voltage: /3\.3|3V3/i.test(p.voltage || spec.operatingVoltage) ? (3.3 as const) : (5 as const),
                functions: [p.pinFunction],
              };
            })
          : [];
      const parsedMaxMa = Number((spec.currentRating || spec.electricalSpecs || '').match(/(\d+)\s*mA/i)?.[1] || 30);
      const is5vCustom = /5v/i.test(spec.operatingVoltage) && !/3\.3v/i.test(spec.operatingVoltage);
      const targetComp: PlacedComponent = {
        id: 'vis-part',
        type: compType,
        label: spec.name.split('(')[0].trim(),
        x: compType === 'led' ? 810 : 50,
        y: 130,
        color: compType === 'led' ? '#ef4444' : undefined,
        sensorValue: COMPONENT_DEF_MAP[compType]?.hasSlider?.defaultValue,
        ...(compType === 'custom-module'
          ? {
              customSpec: {
                modelNumber: spec.modelNumber,
                description: spec.electricalSpecs,
                operatingVoltage: is5vCustom ? 5 : 3.3,
                maxCurrentMa: Math.max(5, Math.min(800, parsedMaxMa)),
                packageStyle: spec.category === 'Motor Driver' ? 'driver' : 'breakout',
                pins: customPins.length > 0 ? customPins : [{ id: 'VCC', label: 'VCC', role: 'power' }, { id: 'GND', label: 'GND', role: 'gnd' }],
              },
            }
          : {}),
      };
      components.push(targetComp);

      if (compType === 'led' || compType === 'resistor-220') {
        const resPin = pickPin(['digital', 'pwm']);
        const rSeries: PlacedComponent = {
          id: 'vis-r220',
          type: 'resistor-220',
          label: 'R1 220Ω',
          x: 645,
          y: 140,
        };
        const ledComp =
          compType === 'led'
            ? targetComp
            : ({
                id: 'vis-led-demo',
                type: 'led',
                label: 'Indicator LED',
                x: 810,
                y: 130,
                color: '#16a34a',
              } as PlacedComponent);
        if (compType !== 'led') {
          components.pop();
          components.push(rSeries, ledComp);
        } else {
          components.push(rSeries);
        }
        wirePair(mcu, resPin, rSeries, 'P1', 'LED SIG');
        wirePair(rSeries, 'P2', ledComp, 'A', 'ANODE');
        wirePair(ledComp, 'K', bb, 'GND_OUT', 'GND');
        const num = (p: string) => p.replace(/[^\d]/g, '') || '13';
        firmwareCode = `// ${title}\nconst int LED_PIN = ${num(resPin)};\nvoid setup() { Serial.begin(115200); pinMode(LED_PIN, OUTPUT); }\nvoid loop() { digitalWrite(LED_PIN, HIGH); delay(500); digitalWrite(LED_PIN, LOW); delay(500); }`;
      } else {
        const def =
          compType === 'custom-module' && targetComp.customSpec
            ? {
                ...COMPONENT_DEF_MAP['custom-module'],
                operatingVoltage: targetComp.customSpec.operatingVoltage || 3.3,
                pins: targetComp.customSpec.pins.map((cp) => ({
                  id: cp.id,
                  label: cp.label,
                  role: cp.role,
                  voltage: cp.voltage,
                  x: 0,
                  y: 0,
                  side: 'left' as const,
                })),
              }
            : COMPONENT_DEF_MAP[compType];
        const vccP = def.pins.find((p) => p.role === 'power')?.id;
        const gndP = def.pins.find((p) => p.role === 'gnd')?.id;
        const sigPins = def.pins.filter((p) => p.role !== 'power' && p.role !== 'gnd').slice(0, 4);
        if (vccP) {
          wirePair(
            def.operatingVoltage === 5 && !is3v3Mcu ? bb : is3v3Mcu && def.operatingVoltage === 5 ? mcu : bb,
            def.operatingVoltage === 5 && is3v3Mcu ? mcu5vPin : 'VCC_OUT',
            targetComp,
            vccP,
            `${def.operatingVoltage}V`
          );
        }
        if (gndP) wirePair(bb, 'GND_OUT', targetComp, gndP, 'GND');
        let assignedMcuPin = '';
        for (const sp of sigPins) {
          if (sp.role === 'i2c') {
            const targetI2cPin = /SCL/i.test(sp.id) || /SCL/i.test(sp.label) ? i2cSclPin : i2cSdaPin;
            wirePair(mcu, targetI2cPin, targetComp, sp.id, sp.label);
            assignedMcuPin = assignedMcuPin || targetI2cPin;
          } else {
            const mPin = sp.role === 'analog' ? pickPin(['analog']) : pickPin(['digital', 'pwm']);
            assignedMcuPin = assignedMcuPin || mPin;
            if (is3v3Mcu && def.operatingVoltage === 5) {
              const rGuard: PlacedComponent = {
                id: `vis-rguard-${sp.id}`,
                type: 'resistor-220',
                label: `${sp.label} 3.3V Guard`,
                x: 195,
                y: 165,
              };
              components.push(rGuard);
              wirePair(mcu, mPin, rGuard, 'P1', sp.label);
              wirePair(rGuard, 'P2', targetComp, sp.id, sp.label);
            } else {
              wirePair(mcu, mPin, targetComp, sp.id, sp.label);
            }
          }
        }
        const sigP = sigPins[0];
        const num = (p: string) => p.replace(/[^\d]/g, '') || '2';
        firmwareCode = `// ${title} — Generated from AI Vision Scanner\nconst int SIG_PIN = ${num(assignedMcuPin || 'D2')};\nvoid setup() {\n  Serial.begin(115200);\n  pinMode(SIG_PIN, ${sigP?.role === 'digital' && compType === 'relay-module' ? 'OUTPUT' : 'INPUT'});\n}\nvoid loop() {\n  Serial.println("Module active: ${spec.name}");\n  delay(500);\n}`;
      }
    } else {
      // MCU / Breadboard / Power module bring-up circuit with protected status LED
      const rStat: PlacedComponent = { id: 'vis-rstat', type: 'resistor-220', label: 'R1 220Ω', x: 645, y: 140 };
      const lStat: PlacedComponent = { id: 'vis-lstat', type: 'led', label: 'Heartbeat LED', x: 815, y: 130, color: '#16a34a' };
      components.push(rStat, lStat);
      const hbPin = mcuDef.pins.find((p) => p.id === 'D13' || p.id === 'GPIO2')?.id || pickPin(['digital', 'pwm']);
      wirePair(mcu, hbPin, rStat, 'P1', 'HEARTBEAT');
      wirePair(rStat, 'P2', lStat, 'A', 'LED+');
      wirePair(lStat, 'K', bb, 'GND_OUT', 'GND');
      const num = (p: string) => p.replace(/[^\d]/g, '') || '13';
      firmwareCode = `// ${title} — Hardware Bring-Up Test\nconst int STATUS_LED = ${num(hbPin)};\nvoid setup() {\n  Serial.begin(115200);\n  pinMode(STATUS_LED, OUTPUT);\n}\nvoid loop() {\n  digitalWrite(STATUS_LED, HIGH);\n  Serial.println("${mcuDef.shortLabel}: Heartbeat ON");\n  delay(500);\n  digitalWrite(STATUS_LED, LOW);\n  delay(500);\n}`;
    }

    stepByStepInstructions.push(
      isUr
        ? `Power band kar ke ${mcuDef.shortLabel} aur ${spec.name} ko breadboard par mount karein.`
        : `Disconnect power first, then mount ${mcuDef.shortLabel} and ${spec.name} onto the workbench.`,
      isUr
        ? 'Har VCC, GND aur signal wire ko niche diye gaye table ke mutabiq verify karein aur phir Virtual Lab mein Run karein.'
        : 'Verify every VCC, GND, and signal wire against the pin table below, then click Run in Virtual Lab.'
    );
    troubleshootingGuide.push({
      symptom: isUr ? 'Board ya module response nahi de raha' : 'Board or module fails to respond',
      causeAndFix: isUr
        ? 'Common GND aur supply rail voltage (3.3V vs 5V) multimeter se check karein.'
        : 'Confirm Common GND continuity and verify 3.3V vs 5V voltage compatibility.',
    });
  }

  const labState: VirtualLabWorkspaceState = {
    presetId: `vision-${spec.id}`,
    components,
    wires,
    code: firmwareCode,
  };

  const wiringTable: WiringTableRow[] = wires.map((w) => {
    const cA = components.find((c) => c.id === w.fromComponentId);
    const cB = components.find((c) => c.id === w.toComponentId);
    const pinsA = cA?.type === 'custom-module' && cA.customSpec ? cA.customSpec.pins : cA ? COMPONENT_DEF_MAP[cA.type]?.pins : undefined;
    const pinsB = cB?.type === 'custom-module' && cB.customSpec ? cB.customSpec.pins : cB ? COMPONENT_DEF_MAP[cB.type]?.pins : undefined;
    const pA = pinsA?.find((p) => p.id === w.fromPinId);
    const pB = pinsB?.find((p) => p.id === w.toPinId);
    const role = pA?.role === 'gnd' || pB?.role === 'gnd'
      ? 'Ground (0V)'
      : pA?.role === 'power' || pB?.role === 'power'
      ? 'Power Supply'
      : pA?.role === 'i2c' || pB?.role === 'i2c'
      ? 'I2C Bus'
      : pA?.role === 'pwm' || pB?.role === 'pwm'
      ? 'PWM Control'
      : 'Signal / Data';

    const wireColorName =
      w.color === '#ef4444'
        ? 'Red'
        : w.color === '#f97316'
        ? 'Orange (3.3V)'
        : w.color === '#1e293b'
        ? 'Black'
        : w.color === '#16a34a'
        ? 'Green'
        : w.color === '#087eba' || w.color === '#059669' || w.color === '#0284c7'
        ? 'Blue'
        : 'Yellow';

    return {
      fromDevice: cA?.label || w.fromComponentId,
      fromPin: pA?.label || w.fromPinId,
      toDevice: cB?.label || w.toComponentId,
      toPin: pB?.label || w.toPinId,
      signalRole: role,
      wireColorName,
      note: w.label || role,
    };
  });

  const ercReport = runCircuitDiagnostics(components, wires, firmwareCode);
  const criticalErcCount = ercReport.issues.filter((i) => i.severity === 'error').length;

  const baseWarnings = isUr ? spec.safetyWarnings['ur-latn'] : spec.safetyWarnings.en;
  const disconnectWarning = isUr
    ? 'Wiring shuru karne ya change karne se pehle har USB aur battery power supply disconnect karein.'
    : 'Disconnect all power (USB and external battery) before connecting or moving any wire.';
  const safetyWarnings = baseWarnings.some((w) => /disconnect/i.test(w))
    ? baseWarnings
    : [disconnectWarning, ...baseWarnings];

  return {
    title,
    verifiedSpec: spec,
    targetBoard: boardType,
    labState,
    assemblySteps: buildAssemblyTutorial(labState),
    wiringTable,
    stepByStepInstructions,
    powerRequirements: `${spec.operatingVoltage} — ${spec.externalPowerNote}`,
    requiredLibraries: spec.requiredLibraries,
    troubleshootingGuide,
    safetyWarnings,
    ercPassed: criticalErcCount === 0,
    ercIssuesCount: ercReport.issues.length,
  };
}
