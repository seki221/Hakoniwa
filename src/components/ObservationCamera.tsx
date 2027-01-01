import { OrbitControls } from '@react-three/drei';
import { useFrame, useThree } from '@react-three/fiber';
import { useEffect, useMemo, useRef, type ComponentRef, type RefObject } from 'react';
import { MathUtils, Mesh, Raycaster, Vector3, type Intersection } from 'three';
import { getTerrainHeightAtPosition, TERRAIN_SIZE } from '../simulation/systems/environment';
import type { WaterBasin } from '../types/waterSource';

const FIELD_EDGE = TERRAIN_SIZE / 2;
// Together these keep the camera inside the outer terrain in every direction.
const MAX_ZOOM_DISTANCE = 560;
const MAX_TARGET_RADIUS = 460;
const GROUND_CLEARANCE = 0.85;
const HILLSIDE_CLEARANCE = 9;
const HILLSIDE_LOOK_AHEAD = [8, 22];
const MAX_POLAR_ANGLE = 85 * Math.PI / 180;

type ObservationCameraProps = {
  waterBasins: WaterBasin[];
  distantTerrain: RefObject<Mesh | null>;
  focusTree: { x: number; z: number } | null;
};

type GroundProbe = {
  lastRequest: Vector3;
  lastTarget: Vector3;
  minimumHeight: number;
  targetHeight: number;
  renderTarget: Vector3;
  raycaster: Raycaster;
  hits: Intersection[];
};

export default function ObservationCamera({ waterBasins, distantTerrain, focusTree }: ObservationCameraProps) {
  const controls = useRef<ComponentRef<typeof OrbitControls>>(null);
  const camera = useThree((state) => state.camera);
  const canvas = useThree((state) => state.gl.domElement);
  // OrbitControls keeps the requested angle and zoom even when a hill raises the view.
  const orbitCamera = useMemo(() => camera.clone(), [camera]);
  const groundProbe = useRef<GroundProbe>(null);

  useEffect(() => {
    const orbit = controls.current;
    if (!orbit) return;

    const previousTabIndex = canvas.getAttribute('tabindex');
    canvas.setAttribute('tabindex', '0');
    orbit.listenToKeyEvents(canvas);
    return () => {
      orbit.stopListenToKeyEvents();
      if (previousTabIndex === null) canvas.removeAttribute('tabindex');
      else canvas.setAttribute('tabindex', previousTabIndex);
    };
  }, [canvas, orbitCamera]);

  useEffect(() => {
    const orbit = controls.current;
    if (!orbit || !focusTree) return;
    const height = getTerrainHeightAtPosition(focusTree.x, focusTree.z, waterBasins);
    orbit.target.set(focusTree.x, height + 1.5, focusTree.z);
    orbitCamera.position.set(focusTree.x + 10, height + 10, focusTree.z + 18);
    orbit.update();
    groundProbe.current = null;
  }, [focusTree, orbitCamera, waterBasins]);

  // Run after OrbitControls (-1) and before the layers read the camera.
  useFrame(({ camera: renderCamera }) => {
    if (!controls.current) return;

    const probe = groundProbe.current ??= {
      lastRequest: new Vector3(Infinity, Infinity, Infinity),
      lastTarget: new Vector3(Infinity, Infinity, Infinity),
      minimumHeight: GROUND_CLEARANCE,
      targetHeight: 0,
      renderTarget: new Vector3(),
      raycaster: new Raycaster(new Vector3(), new Vector3(0, -1, 0)),
      hits: [],
    };
    const { lastRequest, lastTarget, raycaster, hits } = probe;
    const { target } = controls.current;
    const targetRadius = Math.hypot(target.x, target.z);
    if (targetRadius > MAX_TARGET_RADIUS) {
      const scale = MAX_TARGET_RADIUS / targetRadius;
      const boundedX = target.x * scale;
      const boundedZ = target.z * scale;
      // Move the orbit with its target so panning at the edge does not change zoom.
      orbitCamera.position.set(
        orbitCamera.position.x + boundedX - target.x,
        orbitCamera.position.y,
        orbitCamera.position.z + boundedZ - target.z,
      );
      target.set(boundedX, target.y, boundedZ);
    }
    const { x, y, z } = orbitCamera.position;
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
      const distanceToTarget = Math.hypot(target.x - x, target.z - z);
      const clearance = MathUtils.lerp(GROUND_CLEARANCE, HILLSIDE_CLEARANCE,
        hillside * MathUtils.smoothstep(distanceToTarget, 8, 90));
      const targetOutside = Math.max(Math.abs(target.x), Math.abs(target.z)) - FIELD_EDGE;
      // Keep looking at the hillside when the player pans off the original field.
      const targetHeight = targetOutside > 0
        ? getGroundHeight(target.x, target.z) * MathUtils.smoothstep(targetOutside, 0, 20)
        : target.y;
      let minimumHeight = getGroundHeight(x, z) + clearance;
      if (hillside > 0 && distanceToTarget > 50) {
        for (const distance of HILLSIDE_LOOK_AHEAD) {
          const fraction = distance / distanceToTarget;
          const heightAhead = getGroundHeight(
            MathUtils.lerp(x, target.x, fraction),
            MathUtils.lerp(z, target.z, fraction),
          );
          // Find the camera height that keeps the line toward the target above this slope.
          const heightForView = (heightAhead + clearance * 0.5 - targetHeight * fraction) / (1 - fraction);
          minimumHeight = Math.max(minimumHeight, MathUtils.lerp(minimumHeight, heightForView, hillside));
        }
      }
      probe.minimumHeight = minimumHeight;
      probe.targetHeight = targetHeight;
      lastRequest.copy(orbitCamera.position);
      lastTarget.copy(target);
    }

    const { minimumHeight, targetHeight, renderTarget } = probe;
    const requestedHeight = y + targetHeight - target.y;
    renderCamera.position.set(x, Math.max(requestedHeight, minimumHeight), z);
    renderCamera.quaternion.copy(orbitCamera.quaternion);
    if (requestedHeight < minimumHeight) {
      renderCamera.lookAt(renderTarget.set(target.x, targetHeight, target.z));
    }
  }, -0.5);

  return (
    <OrbitControls
      ref={controls}
      camera={orbitCamera}
      minDistance={4}
      maxDistance={MAX_ZOOM_DISTANCE}
      maxPolarAngle={MAX_POLAR_ANGLE}
      screenSpacePanning={false}
      keyPanSpeed={28}
    />
  );
}
