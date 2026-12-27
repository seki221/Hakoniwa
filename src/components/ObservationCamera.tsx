import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useMemo, useRef, type ComponentRef, type RefObject } from 'react';
import { Mesh, Raycaster, Vector3, type Intersection } from 'three';
import { getTerrainHeightAtPosition, TERRAIN_SIZE } from '../simulation/systems/environment';
import type { WaterBasin } from '../types/waterSource';

const FIELD_EDGE = TERRAIN_SIZE / 2;
const GROUND_CLEARANCE = 0.85;
const MAX_POLAR_ANGLE = 85 * Math.PI / 180;

type ObservationCameraProps = {
  waterBasins: WaterBasin[];
  distantTerrain: RefObject<Mesh | null>;
};

type GroundProbe = {
  lastRequest: Vector3;
  groundHeight: number;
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
      groundHeight: 0,
      raycaster: new Raycaster(new Vector3(), new Vector3(0, -1, 0)),
      hits: [],
    };
    const { lastRequest, raycaster, hits } = probe;
    const { x, y, z } = orbitCamera.position;
    if (!lastRequest.equals(orbitCamera.position)) {
      let groundHeight = 0;
      if (Math.abs(x) <= FIELD_EDGE && Math.abs(z) <= FIELD_EDGE) {
        groundHeight = getTerrainHeightAtPosition(x, z, waterBasins);
      } else if (distantTerrain.current) {
        // Probe the rendered mesh directly, keeping it out of pointer picking.
        raycaster.ray.origin.set(x, Math.max(200, y), z);
        hits.length = 0;
        Mesh.prototype.raycast.call(distantTerrain.current, raycaster, hits);
        for (const hit of hits) groundHeight = Math.max(groundHeight, hit.point.y);
      }
      probe.groundHeight = groundHeight;
      lastRequest.copy(orbitCamera.position);
    }

    const minimumHeight = probe.groundHeight + GROUND_CLEARANCE;
    renderCamera.position.set(x, Math.max(y, minimumHeight), z);
    renderCamera.quaternion.copy(orbitCamera.quaternion);
    if (y < minimumHeight) {
      renderCamera.lookAt(controls.current.target);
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
