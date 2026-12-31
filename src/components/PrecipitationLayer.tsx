import { MAX_ECOLOGY_TREES } from '../simulation/systems/plantEcology';
import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getDeterministicUnitValue, getTerrainHeightAtPosition } from '../simulation/systems/environment';
import { getShelters, ROOF_HEIGHT, TREE_CANOPY_RADIUS, TREE_CROWN_HEIGHT } from '../simulation/systems/rainShelter';
import { getTreeSize } from '../simulation/systems/treeGrowth';
import { MAX_REST_AREAS } from '../simulation/systems/restAreas';
import type { WorldState } from '../types/world';
import { CLOUD_BASE_HEIGHT } from '../scene/weatherScenery';

const NEAR_PARTICLES = 1800;
const FAR_PARTICLES = 6200;
const MAX_CANOPIES = MAX_ECOLOGY_TREES + MAX_REST_AREAS;
const WIND_SPEED = { CALM: 0.2, BREEZE: 1.1, GALE: 4.5, STORM: 7 };

const vertexShader = /* glsl */ `
  attribute float aVariation;
  uniform vec3 uSpan;
  uniform vec3 uOrigin;
  uniform vec3 uVelocity;
  uniform vec2 uViewport;
  uniform float uTime;
  uniform float uSnow;
  uniform float uNear;
  uniform float uCloudBase;
  uniform vec4 uCanopies[${MAX_CANOPIES}];
  uniform int uCanopyCount;
  varying float vOpacity;
  varying vec2 vDirection;

  void main() {
    float speed = mix(0.72, 1.28, aVariation);
    float phase = uTime * mix(0.65, 1.4, aVariation) + aVariation * 47.0;
    vec3 drift = uVelocity * uTime * speed;
    drift.xz += uSnow * vec2(sin(phase), cos(phase * 0.8)) * 0.62;

    // Wrap in world space so moving the camera doesn't drag the particles with it.
    vec3 offset = mod(position * uSpan + drift - uOrigin, uSpan);
    vec3 world = offset + uOrigin;
    vec4 view = viewMatrix * vec4(world, 1.0);
    vec4 clip = projectionMatrix * view;
    gl_Position = clip;

    vec4 tail = view + viewMatrix * vec4(-uVelocity, 0.0) * 0.045;
    vec4 tailClip = projectionMatrix * tail;
    vec2 direction = (tailClip.xy / max(tailClip.w, 0.01)
      - clip.xy / max(clip.w, 0.01)) * uViewport;
    vDirection = direction / max(length(direction), 0.001);
    if (length(direction) < 0.001) vDirection = vec2(0.0, 1.0);

    float distance = max(0.1, -view.z);
    float size = mix(0.6, 1.35, aVariation);
    float snowSize = clamp(86.0 * size / distance, 2.65 * size, 8.0);
    float rainSize = clamp(164.0 * size / distance, 5.2 * size, 14.0);
    gl_PointSize = mix(rainSize, snowSize, uSnow) * uViewport.y / 800.0;

    vec3 edge = min(offset, uSpan - offset);
    float seamFade = smoothstep(0.0, 5.0, min(edge.x, min(edge.y, edge.z)));
    float nearFade = smoothstep(1.5, 5.0, distance) * (1.0 - smoothstep(20.0, 35.0, distance));
    float farFade = smoothstep(9.0, 26.0, distance) * (1.0 - smoothstep(150.0, 285.0, distance));
    float belowCloud = 1.0 - smoothstep(uCloudBase - 6.0, uCloudBase, world.y);
    for (int i = 0; i < ${MAX_CANOPIES}; i++) {
      if (i >= uCanopyCount) break;
      vec4 canopy = uCanopies[i];
      float timeBelow = (canopy.y - world.y) / max(0.1, -uVelocity.y);
      vec2 crossing = world.xz - timeBelow * uVelocity.xz;
      if (timeBelow > 0.0 && length(crossing - canopy.xz) < canopy.w) {
        belowCloud = 0.0;
      }
    }
    vOpacity = belowCloud * seamFade * mix(farFade, nearFade, uNear) * mix(0.48, 0.92, aVariation);
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec3 uColor;
  uniform float uSnow;
  varying float vOpacity;
  varying vec2 vDirection;

  void main() {
    vec2 p = vec2(gl_PointCoord.x - 0.5, 0.5 - gl_PointCoord.y);
    float flake = 1.0 - smoothstep(0.14, 0.49, length(p * vec2(1.0, 1.13)));
    float across = abs(dot(p, vec2(vDirection.y, -vDirection.x)));
    float along = dot(p, vDirection);
    float streak = (1.0 - smoothstep(0.035, 0.16, across))
      * smoothstep(-0.49, -0.23, along) * (1.0 - smoothstep(0.05, 0.48, along));
    float alpha = mix(streak, flake, uSnow) * vOpacity;
    if (alpha < 0.02) discard;
    gl_FragColor = vec4(uColor, alpha);
    #include <colorspace_fragment>
  }
`;

type PrecipitationProps = Pick<WorldState, 'weather' | 'trees' | 'waterBasins' | 'restAreas'>;

function PrecipitationField({ weather, trees, restAreas, waterBasins, near }: PrecipitationProps & { near: boolean }) {
  const material = useRef<THREE.ShaderMaterial>(null);
  const capacity = near ? NEAR_PARTICLES : FAR_PARTICLES;
  const snow = weather.condition === 'SNOW';
  const drift = WIND_SPEED[weather.wind] ?? WIND_SPEED.BREEZE;
  const { positions, variations } = useMemo(() => {
    const positions = new Float32Array(capacity * 3);
    const variations = new Float32Array(capacity);
    const seed = near ? 2971 : 4799;
    for (let i = 0; i < capacity; i += 1) {
      positions[i * 3] = getDeterministicUnitValue(i, 0, seed);
      positions[i * 3 + 1] = getDeterministicUnitValue(i, 1, seed);
      positions[i * 3 + 2] = getDeterministicUnitValue(i, 2, seed);
      variations[i] = getDeterministicUnitValue(i, 3, seed);
    }
    return { positions, variations };
  }, [capacity, near]);

  const shelters = useMemo(() => getShelters(trees ?? [], restAreas ?? []), [trees, restAreas]);
  const canopies = useMemo(() => Array.from({ length: MAX_CANOPIES }, (_, index) => {
    const shelter = shelters[index];
    if (!shelter) return new THREE.Vector4();
    const { x, z } = shelter;
    const roof = shelter.id.startsWith('roof_');
    const size = getTreeSize(shelter);
    const height = roof ? ROOF_HEIGHT : TREE_CROWN_HEIGHT * size.height;
    const radius = TREE_CANOPY_RADIUS * (roof ? 1 : size.crown);
    return new THREE.Vector4(x, getTerrainHeightAtPosition(x, z, waterBasins) + height, z, radius);
  }), [shelters, waterBasins]);

  const uniforms = useMemo(() => ({
    uSpan: { value: near ? new THREE.Vector3(58, 56, 58) : new THREE.Vector3(360, CLOUD_BASE_HEIGHT + 4, 360) },
    uOrigin: { value: near ? new THREE.Vector3() : new THREE.Vector3(-180, -4, -180) },
    uVelocity: { value: new THREE.Vector3() },
    uViewport: { value: new THREE.Vector2() },
    uTime: { value: 0 },
    uSnow: { value: Number(snow) },
    uNear: { value: Number(near) },
    uCloudBase: { value: CLOUD_BASE_HEIGHT },
    uCanopies: { value: canopies },
    uCanopyCount: { value: snow ? 0 : shelters.length },
    uColor: { value: new THREE.Color(snow ? '#f6faff' : '#d4e5f2') },
  }), [canopies, near, snow, shelters.length]);

  useFrame(({ camera, gl }, delta) => {
    if (!material.current) return;
    const { uTime, uViewport, uVelocity, uOrigin } = material.current.uniforms;
    uTime.value += Math.min(delta, 0.1);
    gl.getDrawingBufferSize(uViewport.value);
    uVelocity.value.set(drift, snow ? -3 : -24, drift * 0.38);
    if (near) {
      const { x, y, z } = camera.position;
      uOrigin.value.set(x - 29, y - 28, z - 29);
    }
  });

  const count = Math.round(capacity * THREE.MathUtils.clamp(weather.precipitation, 0, 1));
  return (
    <points raycast={() => null} frustumCulled={false}>
      <bufferGeometry drawRange={{ start: 0, count }}>
        <bufferAttribute attach="attributes-position" args={[positions, 3]} />
        <bufferAttribute attach="attributes-aVariation" args={[variations, 1]} />
      </bufferGeometry>
      <shaderMaterial
        ref={material}
        uniforms={uniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        transparent
        depthWrite={false}
      />
    </points>
  );
}

export default function PrecipitationLayer(props: PrecipitationProps) {
  const { weather } = props;
  if (weather.condition !== 'RAIN' && weather.condition !== 'SNOW') return null;

  return (
    <>
      <PrecipitationField key={`${weather.condition}-far`} {...props} near={false} />
      <PrecipitationField key={`${weather.condition}-near`} {...props} near />
    </>
  );
}
