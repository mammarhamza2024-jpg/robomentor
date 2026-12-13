export type VirtualComponentCategory =
  | 'mcu'
  | 'digital'
  | 'sensor'
  | 'motor'
  | 'display'
  | 'power';

export type VirtualPinRole =
  | 'power'
  | 'gnd'
  | 'digital'
  | 'analog'
  | 'pwm'
  | 'i2c'
  | 'spi'
  | 'uart';

export type VirtualComponentType =
  | 'arduino-uno'
  | 'arduino-nano'
  | 'arduino-mini'
  | 'arduino-mega'
  | 'esp32-devkit'
  | 'esp32-cam'
  | 'raspberry-pi'
  | 'breadboard'
  | 'led'
  | 'rgb-led'
  | 'resistor-220'
  | 'resistor-10k'
  | 'capacitor-electrolytic'
  | 'battery-pack'
  | 'pushbutton'
  | 'toggle-switch'
  | 'seven-seg'
  | 'ultrasonic-hcsr04'
  | 'dht11'
  | 'lm35'
  | 'ldr'
  | 'mq2-gas'
  | 'moisture-sensor'
  | 'potentiometer'
  | 'l298n-driver'
  | 'dc-motor'
  | 'servo-sg90'
  | 'stepper-28byj'
  | 'lcd-16x2-i2c'
  | 'oled-ssd1306'
  | 'buzzer'
  | 'relay-module'
  | 'sd-card-spi'
  | 'custom-module';

export interface VirtualPinDef {
  id: string;
  label: string;
  role: VirtualPinRole;
  x: number; // relative offset inside component box
  y: number;
  voltage?: 3.3 | 5;
  side: 'left' | 'right' | 'top' | 'bottom';
  pinNumber?: string | number;
  functions?: string[];
  pinNote?: string;
}

export interface VirtualComponentDef {
  type: VirtualComponentType;
  name: string;
  shortLabel: string;
  category: VirtualComponentCategory;
  description: string;
  width: number;
  height: number;
  operatingVoltage: 3.3 | 5;
  maxCurrentMa: number;
  pins: VirtualPinDef[];
  hasSlider?: {
    label: string;
    unit: string;
    min: number;
    max: number;
    step: number;
    defaultValue: number;
  };
  hasSecondarySlider?: {
    label: string;
    unit: string;
    min: number;
    max: number;
    step: number;
    defaultValue: number;
  };
  hasToggleAction?: boolean;
}

export interface PlacedComponentCustomPinSpec {
  id: string;
  label: string;
  role: VirtualPinRole;
  voltage?: 0 | 3.3 | 5;
  side?: 'left' | 'right';
  functions?: string[];
}

export interface PlacedComponentCustomSpec {
  modelNumber?: string;
  category?: VirtualComponentCategory;
  description?: string;
  operatingVoltage?: 3.3 | 5;
  maxCurrentMa?: number;
  packageStyle?: 'breakout' | 'ic' | 'sensor' | 'driver' | 'power' | 'discrete' | 'relay' | 'dip-ic' | 'rf';
  pins: PlacedComponentCustomPinSpec[];
}

export interface PlacedComponent {
  id: string;
  type: VirtualComponentType;
  label: string;
  x: number;
  y: number;
  color?: string;
  sensorValue?: number;
  secondaryValue?: number;
  pressed?: boolean;
  gltfUrl?: string;
  customSpec?: PlacedComponentCustomSpec;
}

export type WireSignalColor =
  | '#ef4444' // VCC (Red)
  | '#f97316' // 3.3V Accent
  | '#1e293b' // GND (Black)
  | '#eab308' // Signal (Yellow)
  | '#16a34a' // Data (Green)
  | '#087eba' // Communication (Blue)
  | '#0284c7' // Legacy Digital/PWM
  | '#d97706' // Legacy Analog
  | '#059669' // Legacy Bus
  | string;

export interface VirtualWire {
  id: string;
  fromComponentId: string;
  fromPinId: string;
  toComponentId: string;
  toPinId: string;
  color: WireSignalColor;
  label?: string;
}

export interface VirtualLabWorkspaceState {
  presetId: string;
  components: PlacedComponent[];
  wires: VirtualWire[];
  code: string;
  hexMeta?: {
    filename: string;
    byteCount: number;
    recordCount: number;
    validChecksum: boolean;
  } | null;
}

export const CATEGORY_LABELS: Record<VirtualComponentCategory, string> = {
  mcu: 'Microcontrollers & SBCs',
  power: 'Breadboards & Power',
  digital: 'Digital & Passives',
  sensor: 'Analog & Sensors',
  motor: 'Motor Control',
  display: 'Displays, Comms & Output',
};

export const COMPONENT_LIBRARY: VirtualComponentDef[] = [
  {
    type: 'arduino-uno',
    name: 'Arduino UNO R3',
    shortLabel: 'UNO R3',
    category: 'mcu',
    description: 'ATmega328P 5V microcontroller with 14 digital I/O, 6 PWM, 6 analog inputs, UART & I2C.',
    width: 216,
    height: 300,
    operatingVoltage: 5,
    maxCurrentMa: 500,
    pins: [
      { id: 'RESET', label: 'RESET', role: 'digital', voltage: 5, x: 0, y: 34, side: 'left', pinNumber: 'PC6/RST', functions: ['Active-LOW Hardware Reset'] },
      { id: '3V3', label: '3.3V', role: 'power', voltage: 3.3, x: 0, y: 54, side: 'left', pinNumber: '3V3', functions: ['Regulated 3.3V Output (50mA max)'] },
      { id: '5V', label: '5V', role: 'power', voltage: 5, x: 0, y: 74, side: 'left', pinNumber: '5V', functions: ['Regulated 5V Rail Output (500mA USB)'] },
      { id: 'GND1', label: 'GND', role: 'gnd', x: 0, y: 94, side: 'left', pinNumber: 'GND', functions: ['0V Ground Reference'] },
      { id: 'GND2', label: 'GND2', role: 'gnd', x: 0, y: 114, side: 'left', pinNumber: 'GND', functions: ['0V Ground Reference'] },
      { id: 'VIN', label: 'VIN', role: 'power', voltage: 5, x: 0, y: 134, side: 'left', pinNumber: 'VIN', functions: ['Unregulated External Input (7–12V)'] },
      { id: 'A0', label: 'A0', role: 'analog', voltage: 5, x: 0, y: 168, side: 'left', pinNumber: '14 / PC0', functions: ['10-bit ADC Input', 'Digital I/O'] },
      { id: 'A1', label: 'A1', role: 'analog', voltage: 5, x: 0, y: 188, side: 'left', pinNumber: '15 / PC1', functions: ['10-bit ADC Input', 'Digital I/O'] },
      { id: 'A2', label: 'A2', role: 'analog', voltage: 5, x: 0, y: 208, side: 'left', pinNumber: '16 / PC2', functions: ['10-bit ADC Input', 'Digital I/O'] },
      { id: 'A3', label: 'A3', role: 'analog', voltage: 5, x: 0, y: 228, side: 'left', pinNumber: '17 / PC3', functions: ['10-bit ADC Input', 'Digital I/O'] },
      { id: 'A4', label: 'A4/SDA', role: 'i2c', voltage: 5, x: 0, y: 248, side: 'left', pinNumber: '18 / PC4', functions: ['I2C SDA', '10-bit ADC', 'Digital I/O'] },
      { id: 'A5', label: 'A5/SCL', role: 'i2c', voltage: 5, x: 0, y: 268, side: 'left', pinNumber: '19 / PC5', functions: ['I2C SCL', '10-bit ADC', 'Digital I/O'] },
      { id: 'SCL', label: 'SCL', role: 'i2c', voltage: 5, x: 216, y: 22, side: 'right', pinNumber: 'SCL / A5', functions: ['I2C Clock Bus (TWI)'] },
      { id: 'SDA', label: 'SDA', role: 'i2c', voltage: 5, x: 216, y: 36, side: 'right', pinNumber: 'SDA / A4', functions: ['I2C Data Bus (TWI)'] },
      { id: 'AREF', label: 'AREF', role: 'analog', voltage: 5, x: 216, y: 50, side: 'right', pinNumber: 'AREF', functions: ['External Analog Reference (0–5V)'] },
      { id: 'D13', label: 'D13', role: 'digital', voltage: 5, x: 216, y: 66, side: 'right', pinNumber: '13 / PB5', functions: ['Digital I/O', 'SPI SCK', 'Onboard LED L'] },
      { id: 'D12', label: 'D12', role: 'spi', voltage: 5, x: 216, y: 82, side: 'right', pinNumber: '12 / PB4', functions: ['SPI MISO', 'Digital I/O'] },
      { id: 'D11', label: 'D11~', role: 'pwm', voltage: 5, x: 216, y: 98, side: 'right', pinNumber: '11 / PB3', functions: ['PWM (8-bit Timer2)', 'SPI MOSI', 'Digital I/O'] },
      { id: 'D10', label: 'D10~', role: 'spi', voltage: 5, x: 216, y: 114, side: 'right', pinNumber: '10 / PB2', functions: ['SPI SS/CS', 'PWM (Timer1)', 'Digital I/O'] },
      { id: 'D9', label: 'D9~', role: 'pwm', voltage: 5, x: 216, y: 130, side: 'right', pinNumber: '9 / PB1', functions: ['PWM (Timer1)', 'Digital I/O'] },
      { id: 'D8', label: 'D8', role: 'digital', voltage: 5, x: 216, y: 146, side: 'right', pinNumber: '8 / PB0', functions: ['Digital I/O', 'ICP1 Input Capture'] },
      { id: 'D7', label: 'D7', role: 'digital', voltage: 5, x: 216, y: 164, side: 'right', pinNumber: '7 / PD7', functions: ['Digital I/O', 'AIN1 Comparator'] },
      { id: 'D6', label: 'D6~', role: 'pwm', voltage: 5, x: 216, y: 180, side: 'right', pinNumber: '6 / PD6', functions: ['PWM (Timer0)', 'Digital I/O'] },
      { id: 'D5', label: 'D5~', role: 'pwm', voltage: 5, x: 216, y: 196, side: 'right', pinNumber: '5 / PD5', functions: ['PWM (Timer0)', 'Digital I/O'] },
      { id: 'D4', label: 'D4', role: 'digital', voltage: 5, x: 216, y: 212, side: 'right', pinNumber: '4 / PD4', functions: ['Digital I/O', 'T0 External Clock'] },
      { id: 'D3', label: 'D3~', role: 'pwm', voltage: 5, x: 216, y: 228, side: 'right', pinNumber: '3 / PD3', functions: ['PWM (Timer2)', 'External Interrupt INT1'] },
      { id: 'D2', label: 'D2', role: 'digital', voltage: 5, x: 216, y: 244, side: 'right', pinNumber: '2 / PD2', functions: ['Digital I/O', 'External Interrupt INT0'] },
      { id: 'D1', label: 'D1/TX', role: 'uart', voltage: 5, x: 216, y: 260, side: 'right', pinNumber: '1 / PD1', functions: ['UART Serial TX', 'Digital I/O'] },
      { id: 'D0', label: 'D0/RX', role: 'uart', voltage: 5, x: 216, y: 276, side: 'right', pinNumber: '0 / PD0', functions: ['UART Serial RX', 'Digital I/O'] },
    ],
  },
  {
    type: 'arduino-nano',
    name: 'Arduino Nano',
    shortLabel: 'Nano',
    category: 'mcu',
    description: 'Compact ATmega328P 5V breadboard controller.',
    width: 150,
    height: 200,
    operatingVoltage: 5,
    maxCurrentMa: 500,
    pins: [
      { id: '5V', label: '5V', role: 'power', voltage: 5, x: 0, y: 36, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 60, side: 'left' },
      { id: 'A0', label: 'A0', role: 'analog', voltage: 5, x: 0, y: 96, side: 'left' },
      { id: 'A4', label: 'SDA', role: 'i2c', voltage: 5, x: 0, y: 126, side: 'left' },
      { id: 'A5', label: 'SCL', role: 'i2c', voltage: 5, x: 0, y: 150, side: 'left' },
      { id: 'D2', label: 'D2', role: 'digital', voltage: 5, x: 150, y: 36, side: 'right' },
      { id: 'D3', label: 'D3~', role: 'pwm', voltage: 5, x: 150, y: 64, side: 'right' },
      { id: 'D5', label: 'D5~', role: 'pwm', voltage: 5, x: 150, y: 92, side: 'right' },
      { id: 'D6', label: 'D6~', role: 'pwm', voltage: 5, x: 150, y: 120, side: 'right' },
      { id: 'D9', label: 'D9~', role: 'pwm', voltage: 5, x: 150, y: 148, side: 'right' },
      { id: 'D13', label: 'D13', role: 'digital', voltage: 5, x: 150, y: 176, side: 'right' },
    ],
  },
  {
    type: 'arduino-mini',
    name: 'Arduino Pro Mini',
    shortLabel: 'Pro Mini',
    category: 'mcu',
    description: 'Ultra-compact ATmega328P 5V module without onboard USB; programs via FTDI header.',
    width: 140,
    height: 184,
    operatingVoltage: 5,
    maxCurrentMa: 450,
    pins: [
      { id: '5V', label: 'VCC', role: 'power', voltage: 5, x: 0, y: 34, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 58, side: 'left' },
      { id: 'A0', label: 'A0', role: 'analog', voltage: 5, x: 0, y: 92, side: 'left' },
      { id: 'A4', label: 'A4/SDA', role: 'i2c', voltage: 5, x: 0, y: 120, side: 'left' },
      { id: 'A5', label: 'A5/SCL', role: 'i2c', voltage: 5, x: 0, y: 148, side: 'left' },
      { id: 'D2', label: 'D2', role: 'digital', voltage: 5, x: 140, y: 34, side: 'right' },
      { id: 'D3', label: 'D3~', role: 'pwm', voltage: 5, x: 140, y: 60, side: 'right' },
      { id: 'D5', label: 'D5~', role: 'pwm', voltage: 5, x: 140, y: 86, side: 'right' },
      { id: 'D6', label: 'D6~', role: 'pwm', voltage: 5, x: 140, y: 112, side: 'right' },
      { id: 'D9', label: 'D9~', role: 'pwm', voltage: 5, x: 140, y: 138, side: 'right' },
      { id: 'D13', label: 'D13', role: 'digital', voltage: 5, x: 140, y: 164, side: 'right' },
    ],
  },
  {
    type: 'arduino-mega',
    name: 'Arduino Mega 2560',
    shortLabel: 'Mega 2560',
    category: 'mcu',
    description: 'ATmega2560 5V controller with expanded PWM, UART, and analog banks.',
    width: 210,
    height: 240,
    operatingVoltage: 5,
    maxCurrentMa: 800,
    pins: [
      { id: '5V', label: '5V', role: 'power', voltage: 5, x: 0, y: 40, side: 'left' },
      { id: '3V3', label: '3.3V', role: 'power', voltage: 3.3, x: 0, y: 64, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 88, side: 'left' },
      { id: 'A0', label: 'A0', role: 'analog', voltage: 5, x: 0, y: 124, side: 'left' },
      { id: 'A1', label: 'A1', role: 'analog', voltage: 5, x: 0, y: 148, side: 'left' },
      { id: 'D20', label: 'SDA20', role: 'i2c', voltage: 5, x: 0, y: 180, side: 'left' },
      { id: 'D21', label: 'SCL21', role: 'i2c', voltage: 5, x: 0, y: 204, side: 'left' },
      { id: 'D2', label: 'D2~', role: 'pwm', voltage: 5, x: 210, y: 40, side: 'right' },
      { id: 'D3', label: 'D3~', role: 'pwm', voltage: 5, x: 210, y: 68, side: 'right' },
      { id: 'D5', label: 'D5~', role: 'pwm', voltage: 5, x: 210, y: 96, side: 'right' },
      { id: 'D6', label: 'D6~', role: 'pwm', voltage: 5, x: 210, y: 124, side: 'right' },
      { id: 'D9', label: 'D9~', role: 'pwm', voltage: 5, x: 210, y: 152, side: 'right' },
      { id: 'D18', label: 'TX1', role: 'uart', voltage: 5, x: 210, y: 180, side: 'right' },
      { id: 'D19', label: 'RX1', role: 'uart', voltage: 5, x: 210, y: 204, side: 'right' },
    ],
  },
  {
    type: 'esp32-devkit',
    name: 'ESP32 DevKit V1',
    shortLabel: 'ESP32 3.3V',
    category: 'mcu',
    description: 'Dual-core 3.3V Wi-Fi/BLE MCU. GPIOs are strictly 3.3V (not 5V tolerant).',
    width: 206,
    height: 294,
    operatingVoltage: 3.3,
    maxCurrentMa: 600,
    pins: [
      { id: '3V3', label: '3V3', role: 'power', voltage: 3.3, x: 0, y: 32, side: 'left' },
      { id: 'EN', label: 'EN', role: 'digital', voltage: 3.3, x: 0, y: 52, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 72, side: 'left' },
      { id: 'VIN', label: 'VIN 5V', role: 'power', voltage: 5, x: 0, y: 92, side: 'left' },
      { id: 'GPIO34', label: 'IO34(IN)', role: 'analog', voltage: 3.3, x: 0, y: 120, side: 'left' },
      { id: 'GPIO35', label: 'IO35(IN)', role: 'analog', voltage: 3.3, x: 0, y: 140, side: 'left' },
      { id: 'GPIO32', label: 'IO32/ADC', role: 'analog', voltage: 3.3, x: 0, y: 160, side: 'left' },
      { id: 'GPIO33', label: 'IO33/ADC', role: 'analog', voltage: 3.3, x: 0, y: 180, side: 'left' },
      { id: 'GPIO25', label: 'IO25/DAC', role: 'pwm', voltage: 3.3, x: 0, y: 200, side: 'left' },
      { id: 'GPIO26', label: 'IO26/DAC', role: 'pwm', voltage: 3.3, x: 0, y: 220, side: 'left' },
      { id: 'GPIO27', label: 'IO27', role: 'pwm', voltage: 3.3, x: 0, y: 240, side: 'left' },
      { id: 'GPIO14', label: 'IO14', role: 'pwm', voltage: 3.3, x: 0, y: 260, side: 'left' },
      { id: 'GPIO12', label: 'IO12(MTDI)', role: 'digital', voltage: 3.3, x: 0, y: 278, side: 'left' },
      { id: 'GPIO23', label: 'IO23/MOSI', role: 'spi', voltage: 3.3, x: 206, y: 32, side: 'right' },
      { id: 'GPIO22', label: 'IO22/SCL', role: 'i2c', voltage: 3.3, x: 206, y: 54, side: 'right' },
      { id: 'GPIO1', label: 'TX0/IO1', role: 'uart', voltage: 3.3, x: 206, y: 76, side: 'right' },
      { id: 'GPIO3', label: 'RX0/IO3', role: 'uart', voltage: 3.3, x: 206, y: 98, side: 'right' },
      { id: 'GPIO21', label: 'IO21/SDA', role: 'i2c', voltage: 3.3, x: 206, y: 120, side: 'right' },
      { id: 'GPIO19', label: 'IO19/MISO', role: 'pwm', voltage: 3.3, x: 206, y: 142, side: 'right' },
      { id: 'GPIO18', label: 'IO18/SCK', role: 'spi', voltage: 3.3, x: 206, y: 164, side: 'right' },
      { id: 'GPIO5', label: 'IO5/CS', role: 'spi', voltage: 3.3, x: 206, y: 186, side: 'right' },
      { id: 'GPIO4', label: 'IO4', role: 'pwm', voltage: 3.3, x: 206, y: 210, side: 'right' },
      { id: 'GPIO2', label: 'IO2(LED)', role: 'pwm', voltage: 3.3, x: 206, y: 234, side: 'right' },
      { id: 'GPIO13', label: 'IO13', role: 'digital', voltage: 3.3, x: 206, y: 258, side: 'right' },
    ],
  },
  {
    type: 'esp32-cam',
    name: 'AI-Thinker ESP32-CAM',
    shortLabel: 'ESP32-CAM',
    category: 'mcu',
    description: '3.3V Wi-Fi camera board with OV2640 2MP lens, microSD slot & flash LED (requires 5V PSU).',
    width: 174,
    height: 218,
    operatingVoltage: 3.3,
    maxCurrentMa: 650,
    pins: [
      { id: '5V', label: '5V IN', role: 'power', voltage: 5, x: 0, y: 36, side: 'left' },
      { id: '3V3', label: '3.3V', role: 'power', voltage: 3.3, x: 0, y: 62, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 88, side: 'left' },
      { id: 'GPIO1', label: 'U0TXD', role: 'uart', voltage: 3.3, x: 0, y: 124, side: 'left' },
      { id: 'GPIO3', label: 'U0RXD', role: 'uart', voltage: 3.3, x: 0, y: 152, side: 'left' },
      { id: 'GPIO0', label: 'IO0(BOOT)', role: 'digital', voltage: 3.3, x: 0, y: 180, side: 'left' },
      { id: 'GPIO4', label: 'IO4(FLASH)', role: 'pwm', voltage: 3.3, x: 174, y: 42, side: 'right' },
      { id: 'GPIO12', label: 'IO12', role: 'digital', voltage: 3.3, x: 174, y: 74, side: 'right' },
      { id: 'GPIO13', label: 'IO13', role: 'digital', voltage: 3.3, x: 174, y: 106, side: 'right' },
      { id: 'GPIO14', label: 'IO14/SDA', role: 'i2c', voltage: 3.3, x: 174, y: 138, side: 'right' },
      { id: 'GPIO15', label: 'IO15/SCL', role: 'i2c', voltage: 3.3, x: 174, y: 170, side: 'right' },
    ],
  },
  {
    type: 'raspberry-pi',
    name: 'Raspberry Pi 4 / 5',
    shortLabel: 'Raspberry Pi',
    category: 'mcu',
    description: 'Quad-core Linux SBC with 40-pin 3.3V GPIO header, hardware PWM, I2C, SPI & CSI camera.',
    width: 224,
    height: 244,
    operatingVoltage: 3.3,
    maxCurrentMa: 1500,
    pins: [
      { id: '5V', label: '5V (Pin2)', role: 'power', voltage: 5, x: 0, y: 38, side: 'left' },
      { id: '3V3', label: '3.3V (Pin1)', role: 'power', voltage: 3.3, x: 0, y: 62, side: 'left' },
      { id: 'GND', label: 'GND (Pin6)', role: 'gnd', x: 0, y: 86, side: 'left' },
      { id: 'GPIO2', label: 'IO2/SDA', role: 'i2c', voltage: 3.3, x: 0, y: 122, side: 'left' },
      { id: 'GPIO3', label: 'IO3/SCL', role: 'i2c', voltage: 3.3, x: 0, y: 148, side: 'left' },
      { id: 'GPIO14', label: 'IO14/TXD', role: 'uart', voltage: 3.3, x: 0, y: 178, side: 'left' },
      { id: 'GPIO15', label: 'IO15/RXD', role: 'uart', voltage: 3.3, x: 0, y: 204, side: 'left' },
      { id: 'GPIO17', label: 'IO17', role: 'digital', voltage: 3.3, x: 224, y: 40, side: 'right' },
      { id: 'GPIO18', label: 'IO18~PWM', role: 'pwm', voltage: 3.3, x: 224, y: 68, side: 'right' },
      { id: 'GPIO27', label: 'IO27', role: 'digital', voltage: 3.3, x: 224, y: 96, side: 'right' },
      { id: 'GPIO22', label: 'IO22', role: 'digital', voltage: 3.3, x: 224, y: 124, side: 'right' },
      { id: 'GPIO23', label: 'IO23', role: 'digital', voltage: 3.3, x: 224, y: 152, side: 'right' },
      { id: 'GPIO24', label: 'IO24', role: 'digital', voltage: 3.3, x: 224, y: 180, side: 'right' },
      { id: 'GPIO8', label: 'IO8/CE0', role: 'spi', voltage: 3.3, x: 224, y: 208, side: 'right' },
    ],
  },
  {
    type: 'breadboard',
    name: 'Solderless Breadboard (400-Tie)',
    shortLabel: 'Breadboard',
    category: 'power',
    description: '400-point solderless prototype breadboard with dual +/- power rails.',
    width: 196,
    height: 120,
    operatingVoltage: 5,
    maxCurrentMa: 1500,
    pins: [
      { id: 'VCC_IN', label: '+RAIL IN', role: 'power', voltage: 5, x: 0, y: 26, side: 'left' },
      { id: 'GND_IN', label: '-RAIL IN', role: 'gnd', x: 0, y: 94, side: 'left' },
      { id: 'VCC_OUT', label: '+RAIL OUT', role: 'power', voltage: 5, x: 196, y: 26, side: 'right' },
      { id: 'GND_OUT', label: '-RAIL OUT', role: 'gnd', x: 196, y: 94, side: 'right' },
    ],
  },
  {
    type: 'battery-pack',
    name: '7.4V Li-Ion / 9V Battery Module',
    shortLabel: 'Battery 7.4V',
    category: 'power',
    description: 'External regulated battery pack with ON switch for motors and standalone builds.',
    width: 136,
    height: 88,
    operatingVoltage: 5,
    maxCurrentMa: 2500,
    pins: [
      { id: 'VCC', label: '+VOUT', role: 'power', voltage: 5, x: 136, y: 28, side: 'right' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 136, y: 60, side: 'right' },
    ],
  },
  {
    type: 'capacitor-electrolytic',
    name: '100µF Electrolytic Capacitor',
    shortLabel: '100µF Cap',
    category: 'digital',
    description: 'Bulk decoupling capacitor across VCC & GND rails to suppress motor/Wi-Fi voltage dips.',
    width: 96,
    height: 64,
    operatingVoltage: 5,
    maxCurrentMa: 1,
    pins: [
      { id: 'POS', label: '(+)', role: 'power', x: 0, y: 32, side: 'left' },
      { id: 'NEG', label: '(-)', role: 'gnd', x: 96, y: 32, side: 'right' },
    ],
  },
  {
    type: 'led',
    name: 'LED Indicator',
    shortLabel: 'LED',
    category: 'digital',
    description: 'Standard 5mm LED (requires 220Ω–330Ω series resistor to limit current <20 mA).',
    width: 96,
    height: 76,
    operatingVoltage: 3.3,
    maxCurrentMa: 20,
    pins: [
      { id: 'A', label: 'A(+)', role: 'digital', x: 0, y: 38, side: 'left' },
      { id: 'K', label: 'K(-)', role: 'gnd', x: 96, y: 38, side: 'right' },
    ],
  },
  {
    type: 'rgb-led',
    name: 'RGB LED (Common Cathode)',
    shortLabel: 'RGB LED',
    category: 'digital',
    description: '3-channel PWM color LED with common ground cathode.',
    width: 120,
    height: 92,
    operatingVoltage: 3.3,
    maxCurrentMa: 60,
    pins: [
      { id: 'R', label: 'R', role: 'pwm', x: 0, y: 24, side: 'left' },
      { id: 'G', label: 'G', role: 'pwm', x: 0, y: 46, side: 'left' },
      { id: 'B', label: 'B', role: 'pwm', x: 0, y: 68, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 120, y: 46, side: 'right' },
    ],
  },
  {
    type: 'resistor-220',
    name: '220Ω Resistor',
    shortLabel: '220Ω',
    category: 'digital',
    description: 'Current-limiting resistor for LEDs and signal protection.',
    width: 100,
    height: 54,
    operatingVoltage: 5,
    maxCurrentMa: 25,
    pins: [
      { id: 'P1', label: '1', role: 'digital', x: 0, y: 27, side: 'left' },
      { id: 'P2', label: '2', role: 'digital', x: 100, y: 27, side: 'right' },
    ],
  },
  {
    type: 'resistor-10k',
    name: '10kΩ Pull-up/Down Resistor',
    shortLabel: '10kΩ',
    category: 'digital',
    description: 'Pull-up or pull-down resistor for buttons, switches, and I2C lines.',
    width: 100,
    height: 54,
    operatingVoltage: 5,
    maxCurrentMa: 1,
    pins: [
      { id: 'P1', label: '1', role: 'digital', x: 0, y: 27, side: 'left' },
      { id: 'P2', label: '2', role: 'digital', x: 100, y: 27, side: 'right' },
    ],
  },
  {
    type: 'pushbutton',
    name: 'Tactile Pushbutton',
    shortLabel: 'Button',
    category: 'digital',
    description: 'Momentary switch; click during simulation to trigger digital input.',
    width: 104,
    height: 76,
    operatingVoltage: 5,
    maxCurrentMa: 5,
    hasToggleAction: true,
    pins: [
      { id: 'IN', label: 'VCC', role: 'power', x: 0, y: 38, side: 'left' },
      { id: 'OUT', label: 'OUT', role: 'digital', x: 104, y: 38, side: 'right' },
    ],
  },
  {
    type: 'toggle-switch',
    name: 'Slide Toggle Switch',
    shortLabel: 'Switch',
    category: 'digital',
    description: 'Latching SPDT slide switch for mode or power selection.',
    width: 104,
    height: 76,
    operatingVoltage: 5,
    maxCurrentMa: 10,
    hasToggleAction: true,
    pins: [
      { id: 'COM', label: 'COM', role: 'power', x: 0, y: 38, side: 'left' },
      { id: 'NO', label: 'OUT', role: 'digital', x: 104, y: 38, side: 'right' },
    ],
  },
  {
    type: 'seven-seg',
    name: '7-Segment Display',
    shortLabel: '7-Seg',
    category: 'digital',
    description: 'Single-digit 7-segment LED display driven by GPIO/counter.',
    width: 112,
    height: 114,
    operatingVoltage: 5,
    maxCurrentMa: 80,
    pins: [
      { id: 'IN', label: 'DATA', role: 'digital', x: 0, y: 40, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 74, side: 'left' },
    ],
  },
  {
    type: 'ultrasonic-hcsr04',
    name: 'Ultrasonic HC-SR04',
    shortLabel: 'HC-SR04',
    category: 'sensor',
    description: '5V ultrasonic distance sensor (2–400 cm) with TRIG & ECHO pulse pins.',
    width: 148,
    height: 104,
    operatingVoltage: 5,
    maxCurrentMa: 15,
    hasSlider: {
      label: 'Target Distance',
      unit: 'cm',
      min: 4,
      max: 250,
      step: 1,
      defaultValue: 65,
    },
    pins: [
      { id: 'VCC', label: 'VCC(5V)', role: 'power', voltage: 5, x: 0, y: 24, side: 'left' },
      { id: 'TRIG', label: 'TRIG', role: 'digital', voltage: 5, x: 0, y: 46, side: 'left' },
      { id: 'ECHO', label: 'ECHO', role: 'digital', voltage: 5, x: 0, y: 68, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 90, side: 'left' },
    ],
  },
  {
    type: 'dht11',
    name: 'DHT11 Temp & Humidity',
    shortLabel: 'DHT11',
    category: 'sensor',
    description: 'Digital temperature & relative humidity sensor (3.3V–5V tolerant).',
    width: 132,
    height: 98,
    operatingVoltage: 3.3,
    maxCurrentMa: 3,
    hasSlider: {
      label: 'Temperature',
      unit: '°C',
      min: 0,
      max: 60,
      step: 1,
      defaultValue: 26,
    },
    hasSecondarySlider: {
      label: 'Humidity',
      unit: '%',
      min: 15,
      max: 95,
      step: 1,
      defaultValue: 54,
    },
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', x: 0, y: 26, side: 'left' },
      { id: 'DATA', label: 'DATA', role: 'digital', x: 0, y: 50, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 74, side: 'left' },
    ],
  },
  {
    type: 'lm35',
    name: 'LM35 Analog Temp Sensor',
    shortLabel: 'LM35',
    category: 'sensor',
    description: 'Linear 10 mV/°C analog temperature transducer.',
    width: 122,
    height: 86,
    operatingVoltage: 5,
    maxCurrentMa: 1,
    hasSlider: {
      label: 'Temperature',
      unit: '°C',
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 28,
    },
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', voltage: 5, x: 0, y: 22, side: 'left' },
      { id: 'VOUT', label: 'VOUT', role: 'analog', x: 0, y: 44, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 66, side: 'left' },
    ],
  },
  {
    type: 'ldr',
    name: 'LDR Photoresistor Module',
    shortLabel: 'LDR Light',
    category: 'sensor',
    description: 'Ambient light sensor outputting analog voltage proportional to lux.',
    width: 124,
    height: 86,
    operatingVoltage: 3.3,
    maxCurrentMa: 2,
    hasSlider: {
      label: 'Ambient Light',
      unit: 'lux',
      min: 0,
      max: 1000,
      step: 10,
      defaultValue: 420,
    },
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', x: 0, y: 22, side: 'left' },
      { id: 'AO', label: 'AO', role: 'analog', x: 0, y: 44, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 66, side: 'left' },
    ],
  },
  {
    type: 'mq2-gas',
    name: 'MQ-2 Smoke / Gas Sensor',
    shortLabel: 'MQ-2 Gas',
    category: 'sensor',
    description: '5V heated chemiresistor gas sensor with analog output.',
    width: 132,
    height: 88,
    operatingVoltage: 5,
    maxCurrentMa: 150,
    hasSlider: {
      label: 'Gas Level',
      unit: 'ppm',
      min: 50,
      max: 1000,
      step: 10,
      defaultValue: 180,
    },
    pins: [
      { id: 'VCC', label: 'VCC(5V)', role: 'power', voltage: 5, x: 0, y: 22, side: 'left' },
      { id: 'AO', label: 'AO', role: 'analog', voltage: 5, x: 0, y: 46, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 70, side: 'left' },
    ],
  },
  {
    type: 'moisture-sensor',
    name: 'Soil Moisture Sensor',
    shortLabel: 'Moisture',
    category: 'sensor',
    description: 'Capacitive soil moisture probe (3.3V–5V).',
    width: 128,
    height: 86,
    operatingVoltage: 3.3,
    maxCurrentMa: 5,
    hasSlider: {
      label: 'Moisture',
      unit: '%',
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 48,
    },
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', x: 0, y: 22, side: 'left' },
      { id: 'AOUT', label: 'AOUT', role: 'analog', x: 0, y: 44, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 66, side: 'left' },
    ],
  },
  {
    type: 'potentiometer',
    name: '10kΩ Potentiometer',
    shortLabel: 'Pot 10k',
    category: 'sensor',
    description: 'Rotary voltage divider for ADC setpoint & PWM speed control.',
    width: 118,
    height: 86,
    operatingVoltage: 3.3,
    maxCurrentMa: 1,
    hasSlider: {
      label: 'Dial Position',
      unit: '%',
      min: 0,
      max: 100,
      step: 1,
      defaultValue: 50,
    },
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', x: 0, y: 22, side: 'left' },
      { id: 'WIPER', label: 'SIG', role: 'analog', x: 0, y: 44, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 66, side: 'left' },
    ],
  },
  {
    type: 'l298n-driver',
    name: 'L298N Dual H-Bridge',
    shortLabel: 'L298N',
    category: 'motor',
    description: 'Dual H-bridge motor driver separating MCU logic signals from high-current DC motors.',
    width: 168,
    height: 152,
    operatingVoltage: 5,
    maxCurrentMa: 2000,
    pins: [
      { id: 'VCC', label: '5V', role: 'power', voltage: 5, x: 0, y: 24, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 46, side: 'left' },
      { id: 'ENA', label: 'ENA~', role: 'pwm', x: 0, y: 68, side: 'left' },
      { id: 'IN1', label: 'IN1', role: 'digital', x: 0, y: 90, side: 'left' },
      { id: 'IN2', label: 'IN2', role: 'digital', x: 0, y: 112, side: 'left' },
      { id: 'IN3', label: 'IN3', role: 'digital', x: 0, y: 134, side: 'left' },
      { id: 'OUT1', label: 'M1+', role: 'power', x: 168, y: 36, side: 'right' },
      { id: 'OUT2', label: 'M1-', role: 'gnd', x: 168, y: 60, side: 'right' },
      { id: 'OUT3', label: 'M2+', role: 'power', x: 168, y: 96, side: 'right' },
      { id: 'OUT4', label: 'M2-', role: 'gnd', x: 168, y: 120, side: 'right' },
    ],
  },
  {
    type: 'dc-motor',
    name: 'DC Geared Motor',
    shortLabel: 'DC Motor',
    category: 'motor',
    description: 'High-current brushed DC motor (requires L298N / MOSFET driver, never drive directly from MCU pin).',
    width: 122,
    height: 82,
    operatingVoltage: 5,
    maxCurrentMa: 450,
    pins: [
      { id: 'M_POS', label: 'M+', role: 'power', x: 0, y: 28, side: 'left' },
      { id: 'M_NEG', label: 'M-', role: 'gnd', x: 0, y: 54, side: 'left' },
    ],
  },
  {
    type: 'servo-sg90',
    name: 'SG90 Servo Motor',
    shortLabel: 'Servo 180°',
    category: 'motor',
    description: 'Positional 180° micro servo controlled via 50 Hz PWM signal.',
    width: 134,
    height: 92,
    operatingVoltage: 5,
    maxCurrentMa: 250,
    pins: [
      { id: 'PWM', label: 'SIG~', role: 'pwm', x: 0, y: 24, side: 'left' },
      { id: 'VCC', label: 'VCC(5V)', role: 'power', voltage: 5, x: 0, y: 48, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 72, side: 'left' },
    ],
  },
  {
    type: 'stepper-28byj',
    name: '28BYJ-48 Stepper',
    shortLabel: 'Stepper',
    category: 'motor',
    description: 'Unipolar 4-phase stepper motor with phase sequence indicator.',
    width: 136,
    height: 102,
    operatingVoltage: 5,
    maxCurrentMa: 240,
    pins: [
      { id: 'IN1', label: 'IN1', role: 'digital', x: 0, y: 24, side: 'left' },
      { id: 'IN2', label: 'IN2', role: 'digital', x: 0, y: 46, side: 'left' },
      { id: 'VCC', label: 'VCC', role: 'power', voltage: 5, x: 0, y: 68, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 90, side: 'left' },
    ],
  },
  {
    type: 'lcd-16x2-i2c',
    name: '16x2 I2C LCD',
    shortLabel: '16x2 LCD',
    category: 'display',
    description: 'Character LCD (PCF8574 I2C backpack @ 0x27) showing live telemetry lines.',
    width: 174,
    height: 108,
    operatingVoltage: 5,
    maxCurrentMa: 45,
    pins: [
      { id: 'VCC', label: 'VCC(5V)', role: 'power', voltage: 5, x: 0, y: 22, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 44, side: 'left' },
      { id: 'SDA', label: 'SDA', role: 'i2c', x: 0, y: 66, side: 'left' },
      { id: 'SCL', label: 'SCL', role: 'i2c', x: 0, y: 88, side: 'left' },
    ],
  },
  {
    type: 'oled-ssd1306',
    name: 'SSD1306 I2C OLED',
    shortLabel: 'OLED 128x64',
    category: 'display',
    description: '0.96" 3.3V-compatible I2C OLED display (@ 0x3C) for telemetry and graphs.',
    width: 164,
    height: 106,
    operatingVoltage: 3.3,
    maxCurrentMa: 20,
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', x: 0, y: 22, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 44, side: 'left' },
      { id: 'SDA', label: 'SDA', role: 'i2c', x: 0, y: 66, side: 'left' },
      { id: 'SCL', label: 'SCL', role: 'i2c', x: 0, y: 88, side: 'left' },
    ],
  },
  {
    type: 'buzzer',
    name: 'Piezo Buzzer',
    shortLabel: 'Buzzer',
    category: 'display',
    description: 'Acoustic piezo transducer driven by tone() or PWM pin.',
    width: 108,
    height: 76,
    operatingVoltage: 5,
    maxCurrentMa: 18,
    pins: [
      { id: 'SIG', label: '+', role: 'pwm', x: 0, y: 26, side: 'left' },
      { id: 'GND', label: '-', role: 'gnd', x: 0, y: 50, side: 'left' },
    ],
  },
  {
    type: 'relay-module',
    name: '1-Ch Relay Module',
    shortLabel: 'Relay',
    category: 'display',
    description: 'Opto-isolated relay module with active indicator and NO/NC switching.',
    width: 124,
    height: 88,
    operatingVoltage: 5,
    maxCurrentMa: 70,
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', voltage: 5, x: 0, y: 22, side: 'left' },
      { id: 'IN', label: 'IN', role: 'digital', x: 0, y: 46, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 70, side: 'left' },
    ],
  },
  {
    type: 'sd-card-spi',
    name: 'MicroSD SPI Module',
    shortLabel: 'SD (SPI)',
    category: 'display',
    description: '3.3V SPI flash logger for telemetry capture.',
    width: 132,
    height: 98,
    operatingVoltage: 3.3,
    maxCurrentMa: 50,
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', x: 0, y: 24, side: 'left' },
      { id: 'CS', label: 'CS', role: 'spi', x: 0, y: 48, side: 'left' },
      { id: 'SCK', label: 'SCK', role: 'spi', x: 0, y: 72, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 132, y: 48, side: 'right' },
    ],
  },
  {
    type: 'custom-module',
    name: 'Universal Breakout / IC Module',
    shortLabel: 'Universal Module',
    category: 'sensor',
    description: 'User-scanned or custom electronic module with custom silkscreen pinout.',
    width: 144,
    height: 102,
    operatingVoltage: 3.3,
    maxCurrentMa: 25,
    pins: [
      { id: 'VCC', label: 'VCC', role: 'power', voltage: 3.3, x: 0, y: 26, side: 'left' },
      { id: 'GND', label: 'GND', role: 'gnd', x: 0, y: 50, side: 'left' },
      { id: 'SDA', label: 'SDA', role: 'i2c', voltage: 3.3, x: 0, y: 74, side: 'left' },
      { id: 'SCL', label: 'SCL', role: 'i2c', voltage: 3.3, x: 144, y: 50, side: 'right' },
    ],
  },
];

export const COMPONENT_DEF_MAP: Record<VirtualComponentType, VirtualComponentDef> =
  COMPONENT_LIBRARY.reduce((acc, item) => {
    acc[item.type] = item;
    return acc;
  }, {} as Record<VirtualComponentType, VirtualComponentDef>);

export function inferPinRoleFromLabel(rawPin: string, pinFunctionHint?: string): VirtualPinRole {
  const u = String(rawPin || '').trim().toUpperCase();
  const hint = String(pinFunctionHint || '').trim().toLowerCase();
  if (!u && !hint) return 'digital';
  if (/^(GND|VSS|0V|NEG|-|K)$/.test(u) || u.includes('GND') || /\bground\b/.test(hint)) return 'gnd';
  if (
    /^(VCC|VDD|VIN|VM|VS|VOUT|3V3|3\.3V|5V|12V|VBAT|POS|\+)$/.test(u) ||
    u.includes('VCC') ||
    u.includes('VDD') ||
    /\bsupply\b|\bpower input\b/.test(hint)
  ) {
    return 'power';
  }
  if (/^(SDA|SCL)/.test(u) || u.includes('SDA') || u.includes('SCL') || /\bi2c\b/.test(hint)) return 'i2c';
  if (/^(MOSI|MISO|SCK|SCLK|CS|SS|CE|SDIO)/.test(u) || /\bspi\b/.test(hint)) return 'spi';
  if (/^(TX|RX|TXD|RXD|UART)/.test(u) || /\buart\b|\bserial\b/.test(hint)) return 'uart';
  if (/^(PWM|ENA|ENB|SERVO|SIG)/.test(u) || /\bpwm\b/.test(hint)) return 'pwm';
  if (/^(A0|A1|A2|A3|AOUT|AO|ADC|ANALOG|VOUT)/.test(u) || /\banalog\b|\badc\b/.test(hint)) return 'analog';
  return 'digital';
}

export function getPlacedComponentDef(comp: PlacedComponent): VirtualComponentDef {
  const base = COMPONENT_DEF_MAP[comp.type] || COMPONENT_DEF_MAP['custom-module'];
  if (comp.type !== 'custom-module' || !comp.customSpec || !Array.isArray(comp.customSpec.pins) || comp.customSpec.pins.length === 0) {
    return base;
  }

  const spec = comp.customSpec;
  const opV: 3.3 | 5 = spec.operatingVoltage === 5 ? 5 : 3.3;
  const maxPinsPerSide = Math.max(2, Math.ceil(spec.pins.length / 2));
  const useTwoSides = spec.pins.length > 5;
  const width = useTwoSides ? 164 : 144;
  const rowCount = useTwoSides ? maxPinsPerSide : spec.pins.length;
  const height = Math.max(88, 34 + rowCount * 22);

  const builtPins: VirtualPinDef[] = spec.pins.map((p, idx) => {
    const cleanId = String(p.id || p.label || `P${idx + 1}`).trim() || `P${idx + 1}`;
    const cleanLabel = String(p.label || cleanId).trim() || cleanId;
    const role: VirtualPinRole = p.role || inferPinRoleFromLabel(cleanLabel);
    const side: 'left' | 'right' =
      p.side === 'right' || p.side === 'left'
        ? p.side
        : useTwoSides && idx >= Math.ceil(spec.pins.length / 2)
        ? 'right'
        : 'left';
    const sideIdx =
      side === 'right' && useTwoSides
        ? idx - Math.ceil(spec.pins.length / 2)
        : idx;
    const totalOnSide =
      side === 'right' && useTwoSides
        ? spec.pins.length - Math.ceil(spec.pins.length / 2)
        : useTwoSides
        ? Math.ceil(spec.pins.length / 2)
        : spec.pins.length;
    const step = (height - 28) / Math.max(1, totalOnSide);
    const y = Math.round(20 + sideIdx * step + step * 0.35);
    const normalizedVoltage: 3.3 | 5 | undefined =
      p.voltage === 3.3 || p.voltage === 5 ? p.voltage : role === 'gnd' ? undefined : opV;
    return {
      id: cleanId,
      label: cleanLabel,
      role,
      voltage: normalizedVoltage,
      x: side === 'right' ? width : 0,
      y,
      side,
      functions: p.functions,
    };
  });

  return {
    type: 'custom-module',
    name: comp.label || spec.modelNumber || 'Universal Component',
    shortLabel: (comp.label || spec.modelNumber || 'Module').slice(0, 18),
    category: spec.category || 'sensor',
    description: spec.description || 'Universal scanned hardware module.',
    width,
    height,
    operatingVoltage: opV,
    maxCurrentMa: typeof spec.maxCurrentMa === 'number' && spec.maxCurrentMa > 0 ? spec.maxCurrentMa : 30,
    pins: builtPins,
  };
}

export interface VirtualLabPreset {
  id: string;
  name: string;
  subtitle: string;
  state: VirtualLabWorkspaceState;
}

export const VIRTUAL_LAB_PRESETS: VirtualLabPreset[] = [
  {
    id: 'obstacle-robot',
    name: 'Obstacle Avoiding Robot',
    subtitle: 'Arduino UNO · HC-SR04 · L298N Dual Motors · Servo · 16x2 LCD · Status LED',
    state: {
      presetId: 'obstacle-robot',
      components: [
        { id: 'mcu-1', type: 'arduino-uno', label: 'Arduino UNO', x: 340, y: 110 },
        {
          id: 'us-1',
          type: 'ultrasonic-hcsr04',
          label: 'HC-SR04 Front',
          x: 40,
          y: 60,
          sensorValue: 58,
        },
        { id: 'lcd-1', type: 'lcd-16x2-i2c', label: '16x2 Status LCD', x: 30, y: 245 },
        { id: 'drv-1', type: 'l298n-driver', label: 'L298N Motor Driver', x: 640, y: 55 },
        { id: 'm-left', type: 'dc-motor', label: 'Left Wheel', x: 890, y: 35 },
        { id: 'm-right', type: 'dc-motor', label: 'Right Wheel', x: 890, y: 175 },
        { id: 'srv-1', type: 'servo-sg90', label: 'Scanner Servo', x: 650, y: 270 },
        { id: 'r-1', type: 'resistor-220', label: 'R1 220Ω', x: 315, y: 465 },
        { id: 'led-1', type: 'led', label: 'Alert LED', x: 495, y: 455, color: '#ef4444' },
      ],
      wires: [
        { id: 'w1', fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'us-1', toPinId: 'VCC', color: '#ef4444', label: '5V' },
        { id: 'w2', fromComponentId: 'mcu-1', fromPinId: 'GND1', toComponentId: 'us-1', toPinId: 'GND', color: '#1e293b', label: 'GND' },
        { id: 'w3', fromComponentId: 'mcu-1', fromPinId: 'D7', toComponentId: 'us-1', toPinId: 'TRIG', color: '#0284c7', label: 'TRIG' },
        { id: 'w4', fromComponentId: 'mcu-1', fromPinId: 'D8', toComponentId: 'us-1', toPinId: 'ECHO', color: '#0284c7', label: 'ECHO' },
        { id: 'w5', fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'lcd-1', toPinId: 'VCC', color: '#ef4444', label: '5V' },
        { id: 'w6', fromComponentId: 'mcu-1', fromPinId: 'GND1', toComponentId: 'lcd-1', toPinId: 'GND', color: '#1e293b', label: 'GND' },
        { id: 'w7', fromComponentId: 'mcu-1', fromPinId: 'A4', toComponentId: 'lcd-1', toPinId: 'SDA', color: '#059669', label: 'SDA' },
        { id: 'w8', fromComponentId: 'mcu-1', fromPinId: 'A5', toComponentId: 'lcd-1', toPinId: 'SCL', color: '#059669', label: 'SCL' },
        { id: 'w9', fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'drv-1', toPinId: 'VCC', color: '#ef4444', label: '5V' },
        { id: 'w10', fromComponentId: 'mcu-1', fromPinId: 'GND1', toComponentId: 'drv-1', toPinId: 'GND', color: '#1e293b', label: 'GND' },
        { id: 'w11', fromComponentId: 'mcu-1', fromPinId: 'D5', toComponentId: 'drv-1', toPinId: 'ENA', color: '#0284c7', label: 'PWM' },
        { id: 'w12', fromComponentId: 'mcu-1', fromPinId: 'D3', toComponentId: 'drv-1', toPinId: 'IN1', color: '#0284c7', label: 'IN1' },
        { id: 'w13', fromComponentId: 'mcu-1', fromPinId: 'D4', toComponentId: 'drv-1', toPinId: 'IN2', color: '#0284c7', label: 'IN2' },
        { id: 'w14', fromComponentId: 'mcu-1', fromPinId: 'D6', toComponentId: 'drv-1', toPinId: 'IN3', color: '#0284c7', label: 'IN3' },
        { id: 'w15', fromComponentId: 'drv-1', fromPinId: 'OUT1', toComponentId: 'm-left', toPinId: 'M_POS', color: '#ef4444' },
        { id: 'w16', fromComponentId: 'drv-1', fromPinId: 'OUT2', toComponentId: 'm-left', toPinId: 'M_NEG', color: '#1e293b' },
        { id: 'w17', fromComponentId: 'drv-1', fromPinId: 'OUT3', toComponentId: 'm-right', toPinId: 'M_POS', color: '#ef4444' },
        { id: 'w18', fromComponentId: 'drv-1', fromPinId: 'OUT4', toComponentId: 'm-right', toPinId: 'M_NEG', color: '#1e293b' },
        { id: 'w19', fromComponentId: 'mcu-1', fromPinId: 'D9', toComponentId: 'srv-1', toPinId: 'PWM', color: '#0284c7', label: 'SERVO' },
        { id: 'w20', fromComponentId: 'mcu-1', fromPinId: '5V', toComponentId: 'srv-1', toPinId: 'VCC', color: '#ef4444' },
        { id: 'w21', fromComponentId: 'mcu-1', fromPinId: 'GND1', toComponentId: 'srv-1', toPinId: 'GND', color: '#1e293b' },
        { id: 'w22', fromComponentId: 'mcu-1', fromPinId: 'D13', toComponentId: 'r-1', toPinId: 'P1', color: '#0284c7' },
        { id: 'w23', fromComponentId: 'r-1', fromPinId: 'P2', toComponentId: 'led-1', toPinId: 'A', color: '#0284c7' },
        { id: 'w24', fromComponentId: 'led-1', fromPinId: 'K', toComponentId: 'mcu-1', toPinId: 'GND1', color: '#1e293b' },
      ],
      code: `// Obstacle Avoiding Robot — RoboMentor.Ai Virtual Lab
#include <Servo.h>
#include <LiquidCrystal_I2C.h>

const int TRIG_PIN = 7;
const int ECHO_PIN = 8;
const int ENA_PIN = 5;
const int IN1_PIN = 3;
const int IN2_PIN = 4;
const int IN3_PIN = 6;
const int SERVO_PIN = 9;
const int ALERT_LED = 13;

Servo scanner;
LiquidCrystal_I2C lcd(0x27, 16, 2);

void setup() {
  Serial.begin(115200);
  pinMode(TRIG_PIN, OUTPUT);
  pinMode(ECHO_PIN, INPUT);
  pinMode(ENA_PIN, OUTPUT);
  pinMode(IN1_PIN, OUTPUT);
  pinMode(IN2_PIN, OUTPUT);
  pinMode(IN3_PIN, OUTPUT);
  pinMode(ALERT_LED, OUTPUT);
  scanner.attach(SERVO_PIN);
  lcd.init();
}

void loop() {
  long distanceCm = readUltrasonic(TRIG_PIN, ECHO_PIN);
  if (distanceCm < 30) {
    // Obstacle detected: stop/reverse, blink alert LED, pan scanner servo
    digitalWrite(ALERT_LED, HIGH);
    digitalWrite(IN1_PIN, LOW);
    digitalWrite(IN2_PIN, HIGH);
    digitalWrite(IN3_PIN, LOW);
    analogWrite(ENA_PIN, 145);
    scanner.write(145);
    lcd.setCursor(0, 0);
    lcd.print("OBSTACLE AVOID");
    Serial.println("WARN: Obstacle < 30cm -> pivoting");
  } else {
    // Path clear: cruise forward
    digitalWrite(ALERT_LED, LOW);
    digitalWrite(IN1_PIN, HIGH);
    digitalWrite(IN2_PIN, LOW);
    digitalWrite(IN3_PIN, HIGH);
    analogWrite(ENA_PIN, 220);
    scanner.write(90);
    lcd.setCursor(0, 0);
    lcd.print("CRUISE FORWARD");
    Serial.println("OK: Path clear, cruising");
  }
  delay(80);
}

long readUltrasonic(int trigPin, int echoPin) {
  digitalWrite(trigPin, LOW);
  delayMicroseconds(2);
  digitalWrite(trigPin, HIGH);
  delayMicroseconds(10);
  digitalWrite(trigPin, LOW);
  long durationUs = pulseIn(echoPin, HIGH, 25000UL);
  if (durationUs == 0) return 400; // Out of range timeout fallback
  return (durationUs * 0.0343) / 2;
}`,
    },
  },
  {
    id: 'esp32-env-monitor',
    name: 'ESP32 Environmental Node',
    subtitle: 'ESP32 3.3V · DHT11 · LDR · SSD1306 OLED · Piezo Buzzer · Pushbutton',
    state: {
      presetId: 'esp32-env-monitor',
      components: [
        { id: 'esp-1', type: 'esp32-devkit', label: 'ESP32 DevKit', x: 340, y: 80 },
        { id: 'dht-1', type: 'dht11', label: 'DHT11 Sensor', x: 45, y: 65, sensorValue: 27, secondaryValue: 58 },
        { id: 'ldr-1', type: 'ldr', label: 'LDR Lux', x: 45, y: 240, sensorValue: 480 },
        { id: 'oled-1', type: 'oled-ssd1306', label: 'OLED 128x64', x: 645, y: 65 },
        { id: 'buz-1', type: 'buzzer', label: 'Alarm Buzzer', x: 655, y: 245 },
        { id: 'btn-1', type: 'pushbutton', label: 'Mute Button', x: 385, y: 425, pressed: false },
      ],
      wires: [
        { id: 'ew1', fromComponentId: 'esp-1', fromPinId: '3V3', toComponentId: 'dht-1', toPinId: 'VCC', color: '#f97316' },
        { id: 'ew2', fromComponentId: 'esp-1', fromPinId: 'GND', toComponentId: 'dht-1', toPinId: 'GND', color: '#1e293b' },
        { id: 'ew3', fromComponentId: 'esp-1', fromPinId: 'GPIO4', toComponentId: 'dht-1', toPinId: 'DATA', color: '#0284c7' },
        { id: 'ew4', fromComponentId: 'esp-1', fromPinId: '3V3', toComponentId: 'ldr-1', toPinId: 'VCC', color: '#f97316' },
        { id: 'ew5', fromComponentId: 'esp-1', fromPinId: 'GND', toComponentId: 'ldr-1', toPinId: 'GND', color: '#1e293b' },
        { id: 'ew6', fromComponentId: 'esp-1', fromPinId: 'GPIO34', toComponentId: 'ldr-1', toPinId: 'AO', color: '#d97706' },
        { id: 'ew7', fromComponentId: 'esp-1', fromPinId: '3V3', toComponentId: 'oled-1', toPinId: 'VCC', color: '#f97316' },
        { id: 'ew8', fromComponentId: 'esp-1', fromPinId: 'GND', toComponentId: 'oled-1', toPinId: 'GND', color: '#1e293b' },
        { id: 'ew9', fromComponentId: 'esp-1', fromPinId: 'GPIO21', toComponentId: 'oled-1', toPinId: 'SDA', color: '#059669' },
        { id: 'ew10', fromComponentId: 'esp-1', fromPinId: 'GPIO22', toComponentId: 'oled-1', toPinId: 'SCL', color: '#059669' },
        { id: 'ew11', fromComponentId: 'esp-1', fromPinId: 'GPIO25', toComponentId: 'buz-1', toPinId: 'SIG', color: '#0284c7' },
        { id: 'ew12', fromComponentId: 'esp-1', fromPinId: 'GND', toComponentId: 'buz-1', toPinId: 'GND', color: '#1e293b' },
        { id: 'ew13', fromComponentId: 'esp-1', fromPinId: '3V3', toComponentId: 'btn-1', toPinId: 'IN', color: '#f97316' },
        { id: 'ew14', fromComponentId: 'btn-1', fromPinId: 'OUT', toComponentId: 'esp-1', toPinId: 'GPIO19', color: '#0284c7' },
      ],
      code: `// ESP32 Environmental Monitor — RoboMentor.Ai Virtual Lab
const int DHT_PIN = 4;
const int LDR_PIN = 34;
const int BUZZER_PIN = 25;
const int MUTE_BTN = 19;

void setup() {
  Serial.begin(115200);
  pinMode(DHT_PIN, INPUT);
  pinMode(BUZZER_PIN, OUTPUT);
  pinMode(MUTE_BTN, INPUT);
}

void loop() {
  int tempC = readTemp(DHT_PIN);
  int lux = analogRead(LDR_PIN);
  if (tempC >= 38 && digitalRead(MUTE_BTN) == LOW) {
    tone(BUZZER_PIN, 2400);
    Serial.println("ALERT: High temperature threshold exceeded");
  } else {
    noTone(BUZZER_PIN);
    Serial.println("NOMINAL: Environmental telemetry streamed");
  }
}`,
    },
  },
  {
    id: 'fault-check-demo',
    name: 'Fault Check Training Bench',
    subtitle: 'Intentional wiring faults (5V→3.3V mismatch, missing LED resistor, direct motor pin) for ERC & AI debugging',
    state: {
      presetId: 'fault-check-demo',
      components: [
        { id: 'esp-f', type: 'esp32-devkit', label: 'ESP32 (3.3V)', x: 340, y: 100 },
        { id: 'us-f', type: 'ultrasonic-hcsr04', label: '5V HC-SR04', x: 40, y: 90, sensorValue: 40 },
        { id: 'led-f', type: 'led', label: 'Unprotected LED', x: 660, y: 90, color: '#ef4444' },
        { id: 'mot-f', type: 'dc-motor', label: 'Direct GPIO Motor', x: 660, y: 245 },
      ],
      wires: [
        { id: 'fw1', fromComponentId: 'esp-f', fromPinId: 'VIN', toComponentId: 'us-f', toPinId: 'VCC', color: '#ef4444' },
        { id: 'fw2', fromComponentId: 'esp-f', fromPinId: 'GND', toComponentId: 'us-f', toPinId: 'GND', color: '#1e293b' },
        { id: 'fw3', fromComponentId: 'esp-f', fromPinId: 'GPIO4', toComponentId: 'us-f', toPinId: 'ECHO', color: '#0284c7' },
        { id: 'fw4', fromComponentId: 'esp-f', fromPinId: 'GPIO2', toComponentId: 'led-f', toPinId: 'A', color: '#0284c7' },
        { id: 'fw5', fromComponentId: 'esp-f', fromPinId: 'GND', toComponentId: 'led-f', toPinId: 'K', color: '#1e293b' },
        { id: 'fw6', fromComponentId: 'esp-f', fromPinId: 'GPIO19', toComponentId: 'mot-f', toPinId: 'M_POS', color: '#0284c7' },
        { id: 'fw7', fromComponentId: 'esp-f', fromPinId: 'GND', toComponentId: 'mot-f', toPinId: 'M_NEG', color: '#1e293b' },
      ],
      code: `// Fault Check Demo — click "Check Circuit" or "AI Circuit Check"
void setup() {
  Serial.begin(115200);
  pinMode(2, OUTPUT);
  pinMode(19, OUTPUT);
}
void loop() {
  digitalWrite(2, HIGH);
  digitalWrite(19, HIGH);
}`,
    },
  },
  {
    id: 'traffic-light',
    name: 'Traffic Light Controller',
    subtitle: 'Arduino UNO · Breadboard · Red/Yellow/Green LEDs + 220Ω Resistors · Pedestrian Button',
    state: {
      presetId: 'traffic-light',
      components: [
        { id: 'mcu-tl', type: 'arduino-uno', label: 'Arduino UNO', x: 90, y: 65 },
        { id: 'bb-tl', type: 'breadboard', label: '400-Tie Breadboard', x: 75, y: 425 },
        { id: 'r-red', type: 'resistor-220', label: 'R1 220Ω', x: 430, y: 65 },
        { id: 'led-red', type: 'led', label: 'Red Signal LED', x: 635, y: 58, color: '#ef4444' },
        { id: 'r-yel', type: 'resistor-220', label: 'R2 220Ω', x: 430, y: 175 },
        { id: 'led-yel', type: 'led', label: 'Yellow Signal LED', x: 635, y: 168, color: '#eab308' },
        { id: 'r-grn', type: 'resistor-220', label: 'R3 220Ω', x: 430, y: 285 },
        { id: 'led-grn', type: 'led', label: 'Green Signal LED', x: 635, y: 278, color: '#16a34a' },
        { id: 'btn-ped', type: 'pushbutton', label: 'Pedestrian Button', x: 470, y: 435, pressed: false },
      ],
      wires: [
        { id: 'tlw1', fromComponentId: 'mcu-tl', fromPinId: '5V', toComponentId: 'bb-tl', toPinId: 'VCC_IN', color: '#ef4444', label: '5V' },
        { id: 'tlw2', fromComponentId: 'mcu-tl', fromPinId: 'GND1', toComponentId: 'bb-tl', toPinId: 'GND_IN', color: '#1e293b', label: 'GND' },
        { id: 'tlw3', fromComponentId: 'mcu-tl', fromPinId: 'D10', toComponentId: 'r-red', toPinId: 'P1', color: '#eab308', label: 'SIG RED' },
        { id: 'tlw4', fromComponentId: 'r-red', fromPinId: 'P2', toComponentId: 'led-red', toPinId: 'A', color: '#eab308' },
        { id: 'tlw5', fromComponentId: 'led-red', fromPinId: 'K', toComponentId: 'bb-tl', toPinId: 'GND_OUT', color: '#1e293b', label: 'GND' },
        { id: 'tlw6', fromComponentId: 'mcu-tl', fromPinId: 'D9', toComponentId: 'r-yel', toPinId: 'P1', color: '#eab308', label: 'SIG YEL' },
        { id: 'tlw7', fromComponentId: 'r-yel', fromPinId: 'P2', toComponentId: 'led-yel', toPinId: 'A', color: '#eab308' },
        { id: 'tlw8', fromComponentId: 'led-yel', fromPinId: 'K', toComponentId: 'bb-tl', toPinId: 'GND_OUT', color: '#1e293b', label: 'GND' },
        { id: 'tlw9', fromComponentId: 'mcu-tl', fromPinId: 'D8', toComponentId: 'r-grn', toPinId: 'P1', color: '#eab308', label: 'SIG GRN' },
        { id: 'tlw10', fromComponentId: 'r-grn', fromPinId: 'P2', toComponentId: 'led-grn', toPinId: 'A', color: '#eab308' },
        { id: 'tlw11', fromComponentId: 'led-grn', fromPinId: 'K', toComponentId: 'bb-tl', toPinId: 'GND_OUT', color: '#1e293b', label: 'GND' },
        { id: 'tlw12', fromComponentId: 'bb-tl', fromPinId: 'VCC_OUT', toComponentId: 'btn-ped', toPinId: 'IN', color: '#ef4444', label: '5V' },
        { id: 'tlw13', fromComponentId: 'btn-ped', fromPinId: 'OUT', toComponentId: 'mcu-tl', toPinId: 'D2', color: '#eab308', label: 'PED REQ' },
      ],
      code: `// 3-Light Traffic Signal Sequencer — RoboMentor.Ai Virtual Lab
const int RED_LED = 10;
const int YELLOW_LED = 9;
const int GREEN_LED = 8;
const int PED_BTN = 2;

void setup() {
  Serial.begin(115200);
  pinMode(RED_LED, OUTPUT);
  pinMode(YELLOW_LED, OUTPUT);
  pinMode(GREEN_LED, OUTPUT);
  pinMode(PED_BTN, INPUT);
}

void loop() {
  // Sequenced phase logic (supports pedestrian priority press)
  if (digitalRead(PED_BTN) == HIGH) {
    digitalWrite(RED_LED, HIGH);
    digitalWrite(YELLOW_LED, LOW);
    digitalWrite(GREEN_LED, LOW);
    Serial.println("TRAFFIC: PEDESTRIAN CROSS -> RED STOP");
  } else {
    // Auto sequence handled across ticks: GREEN -> YELLOW -> RED
    digitalWrite(GREEN_LED, HIGH);
    delay(2500);
    digitalWrite(GREEN_LED, LOW);
    digitalWrite(YELLOW_LED, HIGH);
    delay(900);
    digitalWrite(YELLOW_LED, LOW);
    digitalWrite(RED_LED, HIGH);
    delay(2200);
    digitalWrite(RED_LED, LOW);
    Serial.println("TRAFFIC: SEQUENCE CYCLE ACTIVE");
  }
}`,
    },
  },
  {
    id: 'led-blinking',
    name: 'LED Blinking Project',
    subtitle: 'Arduino UNO · Breadboard · 220Ω Current-Limiting Resistor · Red Status LED (D13)',
    state: {
      presetId: 'led-blinking',
      components: [
        { id: 'mcu-blink', type: 'arduino-uno', label: 'Arduino UNO', x: 140, y: 90 },
        { id: 'bb-blink', type: 'breadboard', label: '400-Tie Breadboard', x: 130, y: 420 },
        { id: 'r-blink', type: 'resistor-220', label: 'R1 220Ω', x: 460, y: 120 },
        { id: 'led-blink', type: 'led', label: 'Blink LED', x: 640, y: 110, color: '#ef4444' },
      ],
      wires: [
        { id: 'bw1', fromComponentId: 'mcu-blink', fromPinId: '5V', toComponentId: 'bb-blink', toPinId: 'VCC_IN', color: '#ef4444', label: '5V' },
        { id: 'bw2', fromComponentId: 'mcu-blink', fromPinId: 'GND1', toComponentId: 'bb-blink', toPinId: 'GND_IN', color: '#1e293b', label: 'GND' },
        { id: 'bw3', fromComponentId: 'mcu-blink', fromPinId: 'D13', toComponentId: 'r-blink', toPinId: 'P1', color: '#eab308', label: 'LED_SIG' },
        { id: 'bw4', fromComponentId: 'r-blink', fromPinId: 'P2', toComponentId: 'led-blink', toPinId: 'A', color: '#eab308', label: 'LED_A' },
        { id: 'bw5', fromComponentId: 'led-blink', fromPinId: 'K', toComponentId: 'bb-blink', toPinId: 'GND_OUT', color: '#1e293b', label: 'GND' },
      ],
      code: `// LED Blinking Project — RoboMentor.Ai Virtual Lab
const int LED_PIN = 13;

void setup() {
  Serial.begin(9600);
  pinMode(LED_PIN, OUTPUT);
}

void loop() {
  digitalWrite(LED_PIN, HIGH);
  Serial.println("LED ON");
  delay(500);
  digitalWrite(LED_PIN, LOW);
  Serial.println("LED OFF");
  delay(500);
}`,
    },
  },
  {
    id: 'blank-bench',
    name: 'Blank Breadboard Workbench',
    subtitle: 'Empty canvas with Arduino UNO + 400-tie Breadboard ready for custom wiring',
    state: {
      presetId: 'blank-bench',
      components: [
        { id: 'mcu-blank', type: 'arduino-uno', label: 'Arduino UNO', x: 170, y: 120 },
        { id: 'bb-blank', type: 'breadboard', label: '400-Tie Breadboard', x: 480, y: 195 },
      ],
      wires: [],
      code: `// Custom Virtual Lab Sketch
void setup() {
  Serial.begin(115200);
  pinMode(13, OUTPUT);
}

void loop() {
  digitalWrite(13, HIGH);
  Serial.println("LED ON");
}`,
    },
  },
];

export function getSuggestedWireColor(roleA: VirtualPinRole, roleB: VirtualPinRole, _voltageA?: number, _voltageB?: number): WireSignalColor {
  if (roleA === 'gnd' || roleB === 'gnd') return '#1e293b';
  if (roleA === 'power' || roleB === 'power') return '#ef4444';
  if (roleA === 'i2c' || roleB === 'i2c' || roleA === 'spi' || roleB === 'spi' || roleA === 'uart' || roleB === 'uart') {
    return '#087eba';
  }
  if (roleA === 'analog' || roleB === 'analog') return '#16a34a';
  return '#eab308';
}

export interface ResolvedPinMetadata {
  pinId: string;
  pinName: string;
  pinNumber: string;
  pinType: string;
  voltageText: string;
  functions: string[];
}

const ROLE_DISPLAY_NAMES: Record<VirtualPinRole, string> = {
  power: 'Power Rail',
  gnd: 'Ground Reference',
  digital: 'Digital GPIO',
  analog: 'Analog / ADC',
  pwm: 'PWM Output',
  i2c: 'I2C Bus',
  spi: 'SPI Bus',
  uart: 'UART Serial',
};

export function resolvePinMetadata(
  compType: VirtualComponentType,
  pin: VirtualPinDef,
  comp?: PlacedComponent
): ResolvedPinMetadata {
  const def = comp ? getPlacedComponentDef(comp) : COMPONENT_DEF_MAP[compType];
  const idx = def ? def.pins.findIndex((p) => p.id === pin.id) : -1;
  const fallbackNumber = idx >= 0 ? `Pin ${idx + 1}` : pin.id;

  let pinNumber = pin.pinNumber !== undefined ? String(pin.pinNumber) : fallbackNumber;
  if (pin.pinNumber === undefined) {
    if (pin.id.startsWith('GPIO')) {
      pinNumber = pin.id;
    } else if (/^D\d+$/i.test(pin.id)) {
      pinNumber = `Pin ${pin.id.slice(1)}`;
    } else if (/^A\d+$/i.test(pin.id)) {
      pinNumber = pin.id;
    }
  }

  const nominalV = pin.role === 'gnd' ? 0 : (pin.voltage ?? def?.operatingVoltage ?? 5);
  const voltageText =
    pin.role === 'gnd'
      ? '0V Ground Reference'
      : compType === 'esp32-devkit' || compType === 'esp32-cam' || compType === 'raspberry-pi'
      ? pin.id === 'VIN' || pin.id === '5V'
        ? '5.0V Supply Input'
        : `${nominalV}V CMOS (Not 5V Tolerant)`
      : `${nominalV}V Logic / Supply`;

  let functions = pin.functions;
  if (!functions || functions.length === 0) {
    switch (pin.role) {
      case 'power':
        functions = [`${nominalV}V Power Supply Rail`];
        break;
      case 'gnd':
        functions = ['0V Common Ground Return'];
        break;
      case 'analog':
        functions = ['Analog Voltage / ADC Sampling', 'Threshold Detection'];
        break;
      case 'pwm':
        functions = ['Hardware PWM / Tone Output', 'Digital Output'];
        break;
      case 'i2c':
        functions = [pin.id.includes('SCL') || pin.label.includes('SCL') ? 'I2C Clock (SCL)' : 'I2C Data (SDA)', 'Two-Wire Serial'];
        break;
      case 'spi':
        functions = ['High-Speed SPI Bus', 'Digital I/O'];
        break;
      case 'uart':
        functions = [pin.label.includes('TX') ? 'UART Serial Transmit (TX)' : 'UART Serial Receive (RX)'];
        break;
      default:
        functions = ['Digital Input / Output', 'Logic Signal'];
        break;
    }
  }

  return {
    pinId: pin.id,
    pinName: pin.label,
    pinNumber,
    pinType: ROLE_DISPLAY_NAMES[pin.role] || pin.role.toUpperCase(),
    voltageText,
    functions,
  };
}

