import React, { useEffect, useMemo, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/examples/jsm/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/examples/jsm/environments/RoomEnvironment.js';
import type { AnyCircuitElement } from 'circuit-json';
import { RotateCcw } from 'lucide-react';
import { createSilkscreenLabelTexture } from '../lib/threeCircuit';

interface Circuit3DPcbCanvasProps {
  circuitJson: AnyCircuitElement[];
}

export default function Circuit3DPcbCanvas({ circuitJson }: Circuit3DPcbCanvasProps) {
  const mountRef = useRef<HTMLDivElement | null>(null);
  const [camView, setCamView] = useState<'iso' | 'top'>('iso');

  const geometry = useMemo(() => {
    const board = circuitJson.find((el) => el.type === 'pcb_board') as
      | { width?: number; height?: number; center?: { x: number; y: number } }
      | undefined;

    const boardW = board?.width || 44;
    const boardH = board?.height || 32;
    const cx = board?.center?.x || 0;
    const cy = board?.center?.y || 0;

    const pads = circuitJson.filter((el) => el.type === 'pcb_smtpad') as Array<{
      x: number;
      y: number;
      width?: number;
      height?: number;
      radius?: number;
      shape?: string;
    }>;

    const holes = circuitJson.filter((el) => el.type === 'pcb_plated_hole') as Array<{
      x: number;
      y: number;
      outer_diameter?: number;
      hole_diameter?: number;
    }>;

    const traces = circuitJson.filter((el) => el.type === 'pcb_trace') as Array<{
      route?: Array<{ x: number; y: number; width?: number }>;
    }>;

    const components = circuitJson.filter((el) => el.type === 'pcb_component') as Array<{
      pcb_component_id: string;
      source_component_id?: string;
      center?: { x: number; y: number };
      width?: number;
      height?: number;
      rotation?: number;
    }>;

    const sourceNames = new Map<string, string>();
    for (const el of circuitJson) {
      if (el.type === 'source_component' && 'source_component_id' in el && 'name' in el) {
        sourceNames.set(String(el.source_component_id), String(el.name));
      }
    }

    return { boardW, boardH, cx, cy, pads, holes, traces, components, sourceNames };
  }, [circuitJson]);

  const camResetRef = useRef<(mode: 'iso' | 'top') => void>(() => {});

  useEffect(() => {
    const container = mountRef.current;
    if (!container) return;

    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, powerPreference: 'high-performance' });
    } catch {
      return;
    }

    const gl = renderer.getContext();
    const debugInfo = gl.getExtension('WEBGL_debug_renderer_info');
    const rStr = debugInfo ? String(gl.getParameter(debugInfo.UNMASKED_RENDERER_WEBGL)) : '';
    const isSoft = /SwiftShader|llvmpipe|Softpipe/i.test(rStr);

    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, isSoft ? 1 : 2));
    renderer.setSize(container.clientWidth || 640, container.clientHeight || 340, false);
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.domElement.style.position = 'absolute';
    renderer.domElement.style.inset = '0';
    renderer.domElement.style.width = '100%';
    renderer.domElement.style.height = '100%';
    renderer.domElement.style.display = 'block';
    container.appendChild(renderer.domElement);

    const scene = new THREE.Scene();
    scene.background = new THREE.Color(0x0a1310);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const roomEnv = new RoomEnvironment();
    const envTarget = pmrem.fromScene(roomEnv, 0.04);
    scene.environment = envTarget.texture;
    roomEnv.dispose();
    pmrem.dispose();

    const maxSpan = Math.max(geometry.boardW, geometry.boardH, 24);
    const scale = 14 / maxSpan;

    const camera = new THREE.PerspectiveCamera(
      42,
      Math.max(1, container.clientWidth) / Math.max(1, container.clientHeight),
      0.1,
      100
    );
    camera.position.set(0, 11.5, 13.5);

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.enableDamping = true;
    controls.dampingFactor = 0.08;
    controls.maxPolarAngle = Math.PI * 0.48;
    controls.update();

    const dirLight = new THREE.DirectionalLight(0xffffff, 1.3);
    dirLight.position.set(8, 16, 10);
    scene.add(dirLight);
    scene.add(new THREE.HemisphereLight(0xd1fae5, 0x064e3b, 0.45));

    const disposables: { geometries: THREE.BufferGeometry[]; materials: THREE.Material[]; textures: THREE.Texture[] } = {
      geometries: [],
      materials: [],
      textures: [],
    };

    const addGeo = <T extends THREE.BufferGeometry>(g: T): T => {
      disposables.geometries.push(g);
      return g;
    };
    const addMat = <T extends THREE.Material>(m: T): T => {
      disposables.materials.push(m);
      return m;
    };

    const to3DX = (mmX: number) => (mmX - geometry.cx) * scale;
    const to3DZ = (mmY: number) => -(mmY - geometry.cy) * scale;

    // FR4 Solder-mask Board Slab
    const boardW3 = geometry.boardW * scale;
    const boardD3 = geometry.boardH * scale;
    const boardGeo = addGeo(new THREE.BoxGeometry(boardW3, 0.36, boardD3));
    const boardMat = addMat(new THREE.MeshStandardMaterial({ color: 0x0f5132, roughness: 0.42, metalness: 0.14 }));
    const boardMesh = new THREE.Mesh(boardGeo, boardMat);
    boardMesh.position.set(0, 0.18, 0);
    scene.add(boardMesh);

    const topY = 0.365;

    // Copper Traces
    const traceMat = addMat(new THREE.MeshStandardMaterial({ color: 0x34d399, metalness: 0.72, roughness: 0.28 }));
    for (const tr of geometry.traces) {
      const pts = tr.route || [];
      if (pts.length < 2) continue;
      const curvePts = pts.map((p) => new THREE.Vector3(to3DX(p.x), topY + 0.02, to3DZ(p.y)));
      const curve = new THREE.CatmullRomCurve3(curvePts, false, 'catmullrom', 0.1);
      const tGeo = addGeo(new THREE.TubeGeometry(curve, Math.max(8, pts.length * 4), Math.max(0.03, 0.18 * scale), 6, false));
      scene.add(new THREE.Mesh(tGeo, traceMat));
    }

    // Gold SMT Pads
    const padMat = addMat(new THREE.MeshStandardMaterial({ color: 0xfbbf24, metalness: 0.88, roughness: 0.22 }));
    for (const pad of geometry.pads) {
      const x = to3DX(pad.x);
      const z = to3DZ(pad.y);
      if (pad.shape === 'circle' || pad.radius) {
        const r = Math.max(0.08, (pad.radius || 0.5) * scale);
        const pg = addGeo(new THREE.CylinderGeometry(r, r, 0.04, 14));
        const pm = new THREE.Mesh(pg, padMat);
        pm.position.set(x, topY + 0.015, z);
        scene.add(pm);
      } else {
        const pw = Math.max(0.12, (pad.width || 0.9) * scale);
        const pd = Math.max(0.12, (pad.height || 0.9) * scale);
        const pg = addGeo(new THREE.BoxGeometry(pw, 0.04, pd));
        const pm = new THREE.Mesh(pg, padMat);
        pm.position.set(x, topY + 0.015, z);
        scene.add(pm);
      }
    }

    // Plated Drill Holes
    const holeRingMat = addMat(new THREE.MeshStandardMaterial({ color: 0xf59e0b, metalness: 0.88, roughness: 0.24 }));
    const drillMat = addMat(new THREE.MeshBasicMaterial({ color: 0x050a08 }));
    for (const hole of geometry.holes) {
      const x = to3DX(hole.x);
      const z = to3DZ(hole.y);
      const outerR = Math.max(0.12, ((hole.outer_diameter || 1.6) * scale) / 2);
      const innerR = Math.max(0.06, ((hole.hole_diameter || 0.9) * scale) / 2);
      const ring = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(outerR, outerR, 0.4, 14)), holeRingMat);
      ring.position.set(x, 0.18, z);
      scene.add(ring);
      const bore = new THREE.Mesh(addGeo(new THREE.CylinderGeometry(innerR, innerR, 0.42, 12)), drillMat);
      bore.position.set(x, 0.18, z);
      scene.add(bore);
    }

    // Extruded 3D Electronic Component Bodies
    for (const comp of geometry.components) {
      if (!comp.center) continue;
      const w3 = Math.max(0.45, (comp.width || 2.5) * scale);
      const d3 = Math.max(0.35, (comp.height || 1.6) * scale);
      const name =
        (comp.source_component_id && geometry.sourceNames.get(comp.source_component_id)) || '';
      const isPinHeader = name.startsWith('J');
      const isIC = name.startsWith('U') || name.startsWith('Q');
      const isLed = name.startsWith('D');
      const h3 = isPinHeader ? 0.95 : isIC ? 0.46 : isLed ? 0.4 : 0.3;
      const bodyCol = isPinHeader ? 0x1e293b : isIC ? 0x0f172a : isLed ? 0x22c55e : 0x78350f;

      const bodyGeo = addGeo(new THREE.BoxGeometry(w3, h3, d3));
      const bodyMat = addMat(new THREE.MeshStandardMaterial({ color: bodyCol, roughness: 0.45, metalness: 0.1 }));
      const mesh = new THREE.Mesh(bodyGeo, bodyMat);
      mesh.position.set(to3DX(comp.center.x), topY + h3 / 2, to3DZ(comp.center.y));
      mesh.rotation.y = THREE.MathUtils.degToRad(comp.rotation || 0);
      scene.add(mesh);

      if (name) {
        const tex = createSilkscreenLabelTexture(name, undefined, '#0f172a', '#f8fafc', '#34d399');
        disposables.textures.push(tex);
        const lMat = addMat(new THREE.MeshBasicMaterial({ map: tex }));
        const lPlane = new THREE.Mesh(addGeo(new THREE.PlaneGeometry(w3 * 0.85, d3 * 0.72)), lMat);
        lPlane.rotation.x = -Math.PI / 2;
        lPlane.position.y = h3 / 2 + 0.01;
        mesh.add(lPlane);
      }
    }

    let renderNeeded = true;
    const reqRender = () => {
      renderNeeded = true;
    };
    camResetRef.current = (mode) => {
      if (mode === 'top') {
        camera.position.set(0.01, 16.5, 0.01);
      } else {
        camera.position.set(0, 11.5, 13.5);
      }
      controls.target.set(0, 0, 0);
      controls.update();
      reqRender();
    };

    controls.addEventListener('change', reqRender);
    let resizeRafId = 0;
    let lastW = container.clientWidth;
    let lastH = container.clientHeight;
    const resizeObs = new ResizeObserver(() => {
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeRafId = requestAnimationFrame(() => {
        resizeRafId = 0;
        if (!container) return;
        const wPx = Math.max(1, container.clientWidth);
        const hPx = Math.max(1, container.clientHeight);
        if (wPx === lastW && hPx === lastH) return;
        lastW = wPx;
        lastH = hPx;
        camera.aspect = wPx / hPx;
        camera.updateProjectionMatrix();
        renderer.setSize(wPx, hPx, false);
        reqRender();
      });
    });
    resizeObs.observe(container);

    let rafId = 0;
    const loop = () => {
      rafId = requestAnimationFrame(loop);
      const moved = controls.update();
      if (moved || renderNeeded) {
        renderNeeded = false;
        renderer.render(scene, camera);
      }
    };
    rafId = requestAnimationFrame(loop);

    return () => {
      cancelAnimationFrame(rafId);
      if (resizeRafId) cancelAnimationFrame(resizeRafId);
      resizeObs.disconnect();
      controls.removeEventListener('change', reqRender);
      controls.dispose();
      for (const g of disposables.geometries) g.dispose();
      for (const m of disposables.materials) m.dispose();
      for (const t of disposables.textures) t.dispose();
      envTarget.dispose();
      renderer.dispose();
      if (renderer.domElement.parentNode === container) {
        container.removeChild(renderer.domElement);
      }
    };
  }, [geometry]);

  return (
    <div className="relative h-[340px] w-full overflow-hidden bg-[#0a1310]" data-testid="tscircuit-webgl-3d">
      <div ref={mountRef} className="relative w-full h-full" />
      <div className="absolute top-2.5 left-3 z-10 flex items-center gap-2 text-[11px] font-mono text-emerald-200/90">
        <span>3D WebGL PCB</span>
        <span aria-hidden="true">·</span>
        <span className="tabular-nums">
          {geometry.boardW.toFixed(1)} × {geometry.boardH.toFixed(1)} mm
        </span>
      </div>
      <div className="absolute top-2.5 right-3 z-10 flex items-center gap-1">
        <button
          type="button"
          onClick={() => {
            setCamView('iso');
            camResetRef.current('iso');
          }}
          className={`px-2 py-1 text-[11px] font-mono rounded border ${
            camView === 'iso'
              ? 'bg-emerald-700 text-white border-emerald-500'
              : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
          }`}
        >
          Iso
        </button>
        <button
          type="button"
          onClick={() => {
            setCamView('top');
            camResetRef.current('top');
          }}
          className={`px-2 py-1 text-[11px] font-mono rounded border ${
            camView === 'top'
              ? 'bg-emerald-700 text-white border-emerald-500'
              : 'bg-slate-900/90 text-slate-200 border-slate-700 hover:bg-slate-800'
          }`}
        >
          Top
        </button>
        <button
          type="button"
          onClick={() => {
            setCamView('iso');
            camResetRef.current('iso');
          }}
          className="p-1 text-slate-200 bg-slate-900/90 border border-slate-700 rounded hover:bg-slate-800"
          aria-label="Reset 3D PCB camera"
        >
          <RotateCcw className="w-3.5 h-3.5" />
        </button>
      </div>
    </div>
  );
}
