import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef, type ComponentRef, type RefObject } from 'react';
import { MathUtils, Mesh, Raycaster, Vector3, type Intersection } from 'three';
import { getTerrainHeightAtPosition, TERRAIN_SIZE } from '../simulation/systems/environment';
import type { WaterBasin } from '../types/waterSource';

const FIELD_EDGE = TERRAIN_SIZE / 2;
const GROUND_CLEARANCE = 0.85;
const HILLSIDE_CLEARANCE = 9;
const HILLSIDE_LOOK_AHEAD = [8, 22];
const MAX_POLAR_ANGLE = 85 * Math.PI / 180;

type ObservationCameraProps = {
  waterBasins: WaterBasin[];
  distantTerrain: RefObject<Mesh | null>;
};

type GroundProbe = {
  lastRequest: Vector3;
  lastTarget: Vector3;
  minimumHeight: number;
  raycaster: Raycaster;
  hits: Intersection[];
};

export default function ObservationCamera({ waterBasins, distantTerrain }: ObservationCameraProps) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const camera = useThree((state) => state.camera);
  // OrbitControls keeps the requested angle and zoom even when a hill raises the view.
  const orbitCamera = useMemo(() => camera.clone(), [camera]);
  const groundProbe = useRef<GroundProbe>(null);

  // Run after OrbitControls (-1) and before the layers read the camera.
  useFrame(({ camera: renderCamera }) => {
    if (!controls.current) return;

    const probe = groundProbe.current ??= {
      lastRequest: new Vector3(Infinity, Infinity, Infinity),
      lastTarget: new Vector3(Infinity, Infinity, Infinity),
      minimumHeight: GROUND_CLEARANCE,
      raycaster: new Raycaster(new Vector3(), new Vector3(0, -1, 0)),
      hits: [],
    };
    const { lastRequest, lastTarget, raycaster, hits } = probe;
    const { x, y, z } = orbitCamera.position;
    const { target } = controls.current;
    if (!lastRequest.equals(orbitCamera.position) || !lastTarget.equals(target)) {
      const getGroundHeight = (sampleX: number, sampleZ: number) => {
        if (Math.max(Math.abs(sampleX), Math.abs(sampleZ)) <= FIELD_EDGE) {
          return getTerrainHeightAtPosition(sampleX, sampleZ, waterBasins);
        }
        const terrain = distantTerrain.current;
        if (!terrain) return 0;

        // Probe the rendered mesh directly, keeping it out of pointer picking.
        raycaster.ray.origin.set(sampleX, Math.max(200, y), sampleZ);
        hits.length = 0;
        Mesh.prototype.raycast.call(terrain, raycaster, hits);
        return hits.reduce((height, hit) => Math.max(height, hit.point.y), 0);
      };
      const outside = Math.max(Math.abs(x), Math.abs(z)) - FIELD_EDGE;
      const hillside = MathUtils.smoothstep(outside, 0, 50);
      const clearance = MathUtils.lerp(GROUND_CLEARANCE, HILLSIDE_CLEARANCE, hillside);
      let minimumHeight = getGroundHeight(x, z) + clearance;
      const distanceToTarget = Math.hypot(target.x - x, target.z - z);
      if (hillside > 0 && distanceToTarget > 50) {
        for (const distance of HILLSIDE_LOOK_AHEAD) {
          const fraction = distance / distanceToTarget;
          const heightAhead = getGroundHeight(
            MathUtils.lerp(x, target.x, fraction),
            MathUtils.lerp(z, target.z, fraction),
          );
          // Find the camera height that keeps the line toward the target above this slope.
          const heightForView = (heightAhead + clearance * 0.5 - target.y * fraction) / (1 - fraction);
          minimumHeight = Math.max(minimumHeight, MathUtils.lerp(minimumHeight, heightForView, hillside));
        }
      }
      probe.minimumHeight = minimumHeight;
      lastRequest.copy(orbitCamera.position);
      lastTarget.copy(target);
    }

    const { minimumHeight } = probe;
    renderCamera.position.set(x, Math.max(y, minimumHeight), z);
    renderCamera.quaternion.copy(orbitCamera.quaternion);
    if (y < minimumHeight) {
      renderCamera.lookAt(target);
    }
  }, -0.5);

  return (
    <OrbitControls
      ref={controls}
      camera={orbitCamera}
      minDistance={4}
      maxDistance={TERRAIN_SIZE + 5}
      maxPolarAngle={MAX_POLAR_ANGLE}
      screenSpacePanning={false}
    />
  );
}
