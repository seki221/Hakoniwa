import { useFrame } from '@react-three/fiber';
import { useMemo, useRef } from 'react';
import * as THREE from 'three';
import { getDeterministicUnitValue } from '../simulation/systems/environment';

const MAX_RIPPLES = 64;
const RIPPLE_LIFETIME = 1.35;
const QUAD = new Float32Array([-1, -1, 0, 1, -1, 0, -1, 1, 0, 1, 1, 0]);
const QUAD_INDICES = new Uint16Array([0, 2, 1, 1, 2, 3]);

const vertexShader = /* glsl */ `
  attribute vec4 impact;
  varying vec2 vPondPosition;
  varying vec2 vWavePosition;
  varying float vAge;
  varying float vRadius;
  #include <fog_pars_vertex>

  void main() {
    vAge = impact.z;
    vRadius = mix(0.06, impact.w, vAge);
    vWavePosition = position.xy * (vRadius + 0.13);
    vPondPosition = impact.xy + vWavePosition;
    vec4 mvPosition = modelViewMatrix * vec4(vPondPosition.x, 0.0, vPondPosition.y, 1.0);
    gl_Position = projectionMatrix * mvPosition;
    #include <fog_vertex>
  }
`;

const fragmentShader = /* glsl */ `
  uniform vec2 pondRadii;
  uniform float brightness;
  varying vec2 vPondPosition;
  varying vec2 vWavePosition;
  varying float vAge;
  varying float vRadius;
  #include <fog_pars_fragment>

  void main() {
    float shore = length(vPondPosition / pondRadii);
    if (shore >= 1.0) discard;

    float distanceFromCenter = length(vWavePosition);
    float softness = clamp(fwidth(distanceFromCenter), 0.014, 0.06);
    float edge = abs(distanceFromCenter - vRadius);
    float ring = 1.0 - smoothstep(0.01, 0.034 + softness, edge);
    float echo = 1.0 - smoothstep(0.01, 0.029 + softness, abs(distanceFromCenter - vRadius * 0.76));
    float fade = smoothstep(0.0, 0.10, vAge) * (1.0 - smoothstep(0.15, 1.0, vAge));
    float alpha = max(ring, echo * 0.32) * fade * brightness
      * (1.0 - smoothstep(0.96, 1.0, shore));
    if (alpha < 0.008) discard;

    gl_FragColor = vec4(0.64, 0.77, 0.82, alpha);
    #include <tonemapping_fragment>
    #include <colorspace_fragment>
    #include <fog_fragment>
  }
`;

type Ripple = { x: number; z: number; age: number; radius: number };

type PondRainRipplesProps = {
  position: [number, number, number];
  xRadius: number;
  zRadius: number;
  rainStrength: number;
  daylight: number;
};

export default function PondRainRipples({ position, xRadius, zRadius, rainStrength, daylight }: PondRainRipplesProps) {
  const geometry = useRef<THREE.InstancedBufferGeometry>(null);
  const material = useRef<THREE.ShaderMaterial>(null);
  const state = useRef({ ripples: [] as Ripple[], pending: 0, sequence: 0 });
  const attributes = useMemo(() => new Float32Array(MAX_RIPPLES * 4), []);
  const shaderUniforms = useMemo(() => THREE.UniformsUtils.merge([
    THREE.UniformsLib.fog,
    { pondRadii: { value: new THREE.Vector2(1, 1) }, brightness: { value: 0 } },
  ]), []);

  useFrame((_, delta) => {
    if (!geometry.current || !material.current) return;
    const arrivals = state.current;
    const dt = Math.min(delta, RIPPLE_LIFETIME);
    const impacts = arrivals.ripples;
    let live = 0;
    for (const ripple of impacts) {
      ripple.age += dt;
      if (ripple.age < RIPPLE_LIFETIME) impacts[live++] = ripple;
    }
    impacts.length = live;

    if (rainStrength > 0) {
      const rate = Math.min(42, Math.PI * xRadius * zRadius * 0.16) * rainStrength;
      arrivals.pending += rate * Math.min(dt, 0.1);
      const count = Math.floor(arrivals.pending);
      arrivals.pending -= count;
      const [pondX, , pondZ] = position;
      for (let i = 0; i < count && impacts.length < MAX_RIPPLES; i += 1) {
        // Draw from a local sequence so the effect doesn't consume simulation randomness.
        const sample = arrivals.sequence++;
        const angle = getDeterministicUnitValue(pondX, pondZ, sample * 3) * Math.PI * 2;
        const distance = Math.sqrt(getDeterministicUnitValue(pondX, pondZ, sample * 3 + 1)) * 0.97;
        const size = getDeterministicUnitValue(pondX, pondZ, sample * 3 + 2);
        impacts.push({
          x: Math.cos(angle) * distance * xRadius,
          z: Math.sin(angle) * distance * zRadius,
          age: 0,
          radius: Math.min(0.52 + size * 0.66, Math.min(xRadius, zRadius) * 0.83),
        });
      }
    } else {
      arrivals.pending = 0;
    }

    const buffer = geometry.current.getAttribute('impact');
    geometry.current.instanceCount = impacts.length;
    if (!impacts.length) return;
    for (const [index, ripple] of impacts.entries()) {
      buffer.setXYZW(index, ripple.x, ripple.z, ripple.age / RIPPLE_LIFETIME, ripple.radius);
    }
    buffer.needsUpdate = true;
    const uniforms = material.current.uniforms;
    uniforms.pondRadii.value.set(xRadius, zRadius);
    uniforms.brightness.value = THREE.MathUtils.lerp(0.075, 0.52, daylight);
  });

  // The shoreline mask follows the same radii and water level as the visible pond.
  return (
    <mesh position={position} raycast={() => null} frustumCulled={false} renderOrder={3}>
      <instancedBufferGeometry ref={geometry} instanceCount={0}>
        <bufferAttribute attach="attributes-position" args={[QUAD, 3]} />
        <bufferAttribute attach="index" args={[QUAD_INDICES, 1]} />
        <instancedBufferAttribute attach="attributes-impact" args={[attributes, 4]} usage={THREE.DynamicDrawUsage} />
      </instancedBufferGeometry>
      <shaderMaterial
        ref={material}
        uniforms={shaderUniforms}
        vertexShader={vertexShader}
        fragmentShader={fragmentShader}
        fog
        transparent
        depthWrite={false}
        polygonOffset
        polygonOffsetFactor={-1}
        polygonOffsetUnits={-1}
      />
    </mesh>
  );
}
