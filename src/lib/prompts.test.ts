import test from 'node:test';
import assert from 'node:assert/strict';
import {
  assembleSystemPrompt,
  assembleWorkspaceAgentPrompt,
  DEFAULT_SECTION_PROMPTS,
  DIFFICULTY_LEVEL_GUIDANCE,
} from './prompts';
import { createBlankProject } from './seedData';

function makeTestProject() {
  const project = createBlankProject({
    name: 'Rover Node',
    goal: 'Drive 2 BLDC wheels over CAN bus and log IMU telemetry',
    targetBoards: 'STM32F405',
    powerSourceAndRails: '24V LiPo -> 5V buck -> 3.3V LDO',
    sensorsAndActuators: 'BNO085 IMU, CAN transceiver',
    constraints: '1 kHz control loop',
    experienceLevel: 'Advanced',
    toolchain: 'STM32CubeIDE',
  });

  project.pinnedArtifacts = [
    {
      id: 'pin-arch-v1',
      title: 'Rover System Architecture & CAN Map',
      sourceSection: 'system-architecture',
      kind: 'architecture',
      version: 1,
      updatedAt: '2026-11-28T00:00:00Z',
      content: 'GPIO8: I2C SDA | PB8/PB9: CAN1 1 Mbps',
    },
  ];

  project.threads['project-brief'] = [
    {
      id: 'pb-u1',
      role: 'user',
      timestamp: '2026-11-28T00:01:00Z',
      content: 'Confirm battery runtime requirement.',
    },
    {
      id: 'pb-m1',
      role: 'model',
      timestamp: '2026-11-28T00:01:10Z',
      content: 'Target >= 90 min active locomotion runtime.',
    },
  ];

  project.threads['system-architecture'] = [
    {
      id: 'sa-u1',
      role: 'user',
      timestamp: '2026-11-28T00:02:00Z',
      content: 'Lock down 24V -> 5V -> 3.3V power domains.',
    },
    {
      id: 'sa-m1',
      role: 'model',
      timestamp: '2026-11-28T00:02:10Z',
      content: 'Isolated 24V motor bus from 3.3V logic rail with common star GND.',
    },
  ];

  return project;
}

test('assembles 3-layer system prompt with Global Base, Project Context, Pinned Artifacts, and Section Prompt', () => {
  const project = makeTestProject();
  const prompt = assembleSystemPrompt(project, 'circuit-design', [
    '"Rover System Architecture & CAN Map" updated to v2',
  ]);

  assert.match(prompt, /LAYER 1: GLOBAL BASE PROMPT/);
  assert.match(prompt, /Never treat 3\.3 V and 5 V as interchangeable/);
  assert.match(prompt, /LAYER 2: PROJECT CONTEXT/);
  assert.match(prompt, /Rover Node/);
  assert.match(prompt, /STM32F405/);
  assert.match(prompt, /PINNED ARTIFACTS/);
  assert.match(prompt, /GPIO8: I2C SDA/);
  assert.match(prompt, /CROSS-SECTION SHARED CONTEXT/);
  assert.match(prompt, /01\. Project Brief/);
  assert.match(prompt, /02\. System Architecture/);
  assert.match(prompt, /UPSTREAM CHANGES SINCE LAST CHECK/);
  assert.match(prompt, /updated to v2/);
  assert.match(prompt, /LAYER 3: SECTION PROMPT/);
  assert.match(prompt, /SECTION: CIRCUIT DESIGN \(tscircuit\)/);
});

test('shares decisions and uploaded file names from Firmware into Debugging cross-section context automatically', () => {
  const project = makeTestProject();

  project.threads.firmware = [
    {
      id: 'u1',
      role: 'user',
      timestamp: '2026-11-28T00:03:00Z',
      content: 'Set up CAN1 on PB8/PB9 at 1 Mbps.',
      attachments: [
        {
          id: 'att-can',
          name: 'can_driver.c',
          mimeType: 'text/x-c',
          sizeBytes: 1200,
          kind: 'text',
        },
      ],
    },
    {
      id: 'm1',
      role: 'model',
      timestamp: '2026-11-28T00:03:05Z',
      content: 'Configured FDCAN/bxCAN on PB8 (RX) and PB9 (TX) at 1 Mbps with 120 ohm termination.',
    },
  ];

  const debugPrompt = assembleSystemPrompt(project, 'debugging');
  assert.match(debugPrompt, /CROSS-SECTION SHARED CONTEXT/);
  assert.match(debugPrompt, /05\. Firmware/);
  assert.match(debugPrompt, /can_driver\.c/);
  assert.match(debugPrompt, /PB8/);
});

test('respects custom per-project section prompt override', () => {
  const project = makeTestProject();
  project.customSectionPrompts.firmware = 'CUSTOM FIRMWARE OVERRIDE: Use Rust Embassy only.';

  const prompt = assembleSystemPrompt(project, 'firmware');
  assert.match(prompt, /CUSTOM FIRMWARE OVERRIDE: Use Rust Embassy only\./);
  assert.doesNotMatch(prompt, new RegExp(DEFAULT_SECTION_PROMPTS.firmware.slice(0, 30)));
});

test('adapts system prompt across all 3 difficulty levels and user preferences', () => {
  const levels = ['Beginner', 'Intermediate', 'Advanced'] as const;
  assert.equal(Object.keys(DIFFICULTY_LEVEL_GUIDANCE).length, 3);

  for (const level of levels) {
    const project = makeTestProject();
    project.context.experienceLevel = level;
    const prompt = assembleSystemPrompt(project, 'circuit-design', [], [], '', {
      defaultDifficulty: level,
      preferredBoards: 'ESP32-S3',
      preferredToolchain: 'PlatformIO',
      primaryFocus: 'Mobile Robotics',
      onboardingCompleted: true,
    });
    assert.match(prompt, /DIFFICULTY & ENGINEER PROFILE ADAPTATION/);
    assert.match(prompt, new RegExp(`DIFFICULTY MODE: ${level.toUpperCase()}`));
    assert.match(prompt, /Preferred Hardware Platforms: ESP32-S3/);
  }

  const emptyWorkspaceBeginner = assembleWorkspaceAgentPrompt({
    sectionId: 'project-brief',
    workspaceMode: 'chat',
    userPreferences: {
      defaultDifficulty: 'Beginner',
      preferredBoards: 'Arduino Uno R4',
      preferredToolchain: 'Arduino IDE',
      primaryFocus: 'First Robot',
      onboardingCompleted: true,
    },
  });
  assert.match(emptyWorkspaceBeginner, /DIFFICULTY MODE: BEGINNER/);
  assert.match(emptyWorkspaceBeginner, /Arduino Uno R4/);
});
