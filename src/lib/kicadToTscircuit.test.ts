import test from 'node:test';
import assert from 'node:assert/strict';
import {
  convertKicadToTscircuit,
  detectKicadArtifact,
  parseSExpr,
} from './kicadToTscircuit';

const SAMPLE_PCB = `(kicad_pcb (version 20240108) (generator "pcbnew")
  (gr_rect (start 100 50) (end 152 86) (layer "Edge.Cuts"))
  (footprint "Package_SO:SOIC-8" (at 126 68 0)
    (property "Reference" "U1")
    (property "Value" "MCP2562")
    (pad "1" smd rect (net 1 "VCC_3V3"))
    (pad "2" smd rect (net 2 "GND"))
  )
  (footprint "Resistor_SMD:R_0805" (at 114 62 0)
    (property "Reference" "R1")
    (property "Value" "120")
    (pad "1" smd rect (net 1 "VCC_3V3"))
    (pad "2" smd rect (net 3 "CAN_H"))
  )
  (footprint "Capacitor_SMD:C_0603" (at 138 74 90)
    (property "Reference" "C1")
    (property "Value" "100nF")
    (pad "1" smd rect (net 1 "VCC_3V3"))
    (pad "2" smd rect (net 2 "GND"))
  )
)`;

const SAMPLE_SCH = `(kicad_sch (version 20231120) (generator "eeschema")
  (symbol (lib_id "Device:R") (at 120 80 0)
    (property "Reference" "R10")
    (property "Value" "4.7k")
  )
  (symbol (lib_id "Device:LED") (at 136 80 0)
    (property "Reference" "D1")
    (property "Value" "STATUS")
  )
  (symbol (lib_id "Connector_Generic:Conn_01x04") (at 152 80 0)
    (property "Reference" "J1")
    (property "Value" "I2C_HDR")
  )
  (label "SDA" (at 124 80 0))
)`;

test('detectKicadArtifact recognizes .kicad_pcb and .kicad_sch by kind, filename, or S-expression header', () => {
  assert.equal(detectKicadArtifact({ kind: 'kicad_pcb', title: 'Main Board' }), 'kicad_pcb');
  assert.equal(detectKicadArtifact({ kind: 'kicad_sch', title: 'Sensor Sheet' }), 'kicad_sch');
  assert.equal(detectKicadArtifact({ kind: 'circuit', title: 'sensor_node.kicad_pcb' }), 'kicad_pcb');
  assert.equal(detectKicadArtifact({ kind: 'circuit', title: 'power_stage.kicad_sch' }), 'kicad_sch');
  assert.equal(detectKicadArtifact({ kind: 'circuit', title: 'Board', content: SAMPLE_PCB }), 'kicad_pcb');
  assert.equal(detectKicadArtifact({ kind: 'circuit', title: 'Sheet', content: SAMPLE_SCH }), 'kicad_sch');
  assert.equal(detectKicadArtifact({ kind: 'bom', title: 'BOM Table', content: '| Ref | Part |' }), null);
});

test('parseSExpr tokenizes nested KiCad S-expressions and quoted strings accurately', () => {
  const tree = parseSExpr('(kicad_pcb (version 20240108) (property "Reference" "U1"))');
  assert.equal(tree.length, 1);
  assert.ok(Array.isArray(tree[0]));
  assert.equal(tree[0][0], 'kicad_pcb');
});

test('convertKicadToTscircuit translates .kicad_pcb board outline, footprints, and pad nets into valid tscircuit JSX', () => {
  const res = convertKicadToTscircuit(SAMPLE_PCB, 'kicad_pcb', 'controller.kicad_pcb');
  assert.equal(res.format, 'kicad_pcb');
  assert.equal(res.boardWidthMm, 52);
  assert.equal(res.boardHeightMm, 36);
  assert.equal(res.componentCount, 3);
  assert.ok(res.netCount >= 2);
  assert.ok(res.tscircuitCode.includes('<board width="52mm" height="36mm">'));
  assert.ok(res.tscircuitCode.includes('<chip name="U1"'));
  assert.ok(res.tscircuitCode.includes('<resistor name="R1" resistance="120"'));
  assert.ok(res.tscircuitCode.includes('<capacitor name="C1" capacitance="100nF"'));
  assert.ok(res.tscircuitCode.includes('<trace from=".U1 > .pin1" to=".R1 > .pin1" />'));
});

test('convertKicadToTscircuit translates .kicad_sch symbols and labels into valid tscircuit JSX', () => {
  const res = convertKicadToTscircuit(SAMPLE_SCH, 'kicad_sch', 'sheet.kicad_sch');
  assert.equal(res.format, 'kicad_sch');
  assert.equal(res.componentCount, 3);
  assert.ok(res.tscircuitCode.includes('<resistor name="R10" resistance="4.7k"'));
  assert.ok(res.tscircuitCode.includes('<led name="D1"'));
  assert.ok(res.tscircuitCode.includes('<pinheader name="J1" pinCount={4}'));
});
