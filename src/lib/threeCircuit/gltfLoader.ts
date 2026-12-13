import * as THREE from 'three';
import { GLTFLoader } from 'three/examples/jsm/loaders/GLTFLoader.js';

const cachedScenes = new Map<string, THREE.Group>();
const inFlightLoads = new Map<string, Promise<THREE.Group | null>>();

/**
 * Lazy-loads an external GLTF/GLB 3D model when a component supplies `gltfUrl`,
 * normalizes its footprint to fit `(targetWidth, targetDepth)` resting at `y >= 0`,
 * and safely returns `null` (never throwing) so procedural Three.js hardware models
 * remain 100% reliable in offline or assetless builds.
 */
export async function loadOptionalGltfModel(
  url: string,
  targetWidth: number,
  targetDepth: number
): Promise<THREE.Group | null> {
  if (!url) return null;

  const existing = cachedScenes.get(url);
  if (existing) {
    return existing.clone(true);
  }

  let pending = inFlightLoads.get(url);
  if (!pending) {
    pending = (async () => {
      try {
        const loader = new GLTFLoader();
        const gltf = await loader.loadAsync(url);
        const root = new THREE.Group();
        root.add(gltf.scene);

        // Compute bounds and scale uniformly to match physical board footprint
        const box = new THREE.Box3().setFromObject(root);
        const size = new THREE.Vector3();
        box.getSize(size);
        const maxXZ = Math.max(size.x, size.z, 0.001);
        const targetSpan = Math.max(targetWidth, targetDepth);
        const scale = targetSpan / maxXZ;
        root.scale.setScalar(scale);

        // Recompute bounds and ground at y = 0.08
        const scaledBox = new THREE.Box3().setFromObject(root);
        const center = new THREE.Vector3();
        scaledBox.getCenter(center);
        root.position.set(-center.x, 0.08 - scaledBox.min.y, -center.z);

        const normalizedWrapper = new THREE.Group();
        normalizedWrapper.add(root);
        normalizedWrapper.traverse((obj) => {
          if ((obj as THREE.Mesh).isMesh) {
            obj.castShadow = true;
            obj.receiveShadow = true;
          }
        });

        cachedScenes.set(url, normalizedWrapper);
        return normalizedWrapper;
      } catch {
        return null;
      } finally {
        inFlightLoads.delete(url);
      }
    })();
    inFlightLoads.set(url, pending);
  }

  const template = await pending;
  return template ? template.clone(true) : null;
}

export function disposeGltfSceneObject(root: THREE.Object3D): void {
  root.traverse((obj) => {
    const mesh = obj as THREE.Mesh;
    if (mesh.isMesh) {
      mesh.geometry?.dispose();
      const mats = Array.isArray(mesh.material) ? mesh.material : [mesh.material];
      for (const m of mats) {
        if (!m) continue;
        const std = m as THREE.MeshStandardMaterial;
        std.map?.dispose();
        std.normalMap?.dispose();
        std.roughnessMap?.dispose();
        std.metalnessMap?.dispose();
        m.dispose();
      }
    }
  });
}
