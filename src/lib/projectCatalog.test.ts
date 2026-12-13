import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import test from 'node:test';
import {
  buildCatalogProjectDetails,
  getCatalogProjectHash,
  parseCatalogProjectHash,
  parseProjectCatalogCsv,
} from './projectCatalog';

test('parseProjectCatalogCsv parses all 400 projects including quoted category names from CSV', () => {
  const csvPath = path.resolve(
    process.cwd(),
    'public/assets/aistudio/RoboMentor_AI_400_Projects_1287e044.csv'
  );
  const raw = fs.readFileSync(csvPath, 'utf-8');
  const projects = parseProjectCatalogCsv(raw);

  assert.equal(projects.length, 400);
  assert.deepEqual(projects[0], {
    id: 1,
    board: 'Arduino',
    projectNo: 1,
    category: 'LED & Basic Electronics',
    name: 'LED Blinking Project',
  });

  // Quoted category containing commas ("OLED, LCD & Display Projects")
  const p151 = projects.find((p) => p.id === 151);
  assert.ok(p151);
  assert.equal(p151.board, 'ESP32');
  assert.equal(p151.category, 'OLED, LCD & Display Projects');
  assert.equal(p151.name, 'ESP32 Digital Clock');

  const p400 = projects[399];
  assert.equal(p400.id, 400);
  assert.equal(p400.board, 'ESP32-CAM');
  assert.equal(p400.name, 'ESP32-CAM Robotics Assistant');
});

test('catalog project hash helpers encode and decode #catalog-project-{id} links', () => {
  assert.equal(getCatalogProjectHash(42), '#catalog-project-42');
  assert.equal(parseCatalogProjectHash('#catalog-project-42'), 42);
  assert.equal(parseCatalogProjectHash('catalog-project-301'), 301);
  assert.equal(parseCatalogProjectHash('#other-hash'), null);
});

test('buildCatalogProjectDetails builds tailored specs, BOM, and pin maps for every board type', () => {
  const arduinoRobot = buildCatalogProjectDetails({
    id: 21,
    board: 'Arduino',
    projectNo: 21,
    category: 'Robotics Projects',
    name: 'Basic Obstacle Avoiding Robot',
  });
  assert.ok(arduinoRobot.keyComponents.some((c) => c.includes('HC-SR04')));
  assert.ok(arduinoRobot.keyComponents.some((c) => c.includes('L298N')));
  assert.equal(arduinoRobot.virtualLabPresetId, 'obstacle-robot');

  const espCam = buildCatalogProjectDetails({
    id: 321,
    board: 'ESP32-CAM',
    projectNo: 21,
    category: 'Face & Image Recognition',
    name: 'Face Detection System',
  });
  assert.ok(espCam.keyComponents.some((c) => c.includes('OV2640')));
  assert.ok(espCam.pinMap.some((p) => p.pin.includes('GPIO0')));
});
