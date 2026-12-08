/**
 * src/theme-engine/bricks/particles/RainBrick.ts
 *
 * Brique de Particules : Pluie Battante & Averse Cinématique (Couche 3 : Particles).
 * Averse dense sur 3 plans de profondeur réels (lointain brumeux, plan médian, premier plan
 * rapide) avec longues traînées à flou de mouvement orientées strictement selon l'angle du vent
 * et les rafales apériodiques, éclaboussures et ricochets balistiques au sol, et brume fine
 * soulevée par la pluie battante.
 */

import * as THREE from 'three'

import { GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type {
  BrickContext,
  IBrickDefinition,
  IBrickInstance,
  InteractionState,
  QualityTier,
  RareEventTrigger,
} from '../../types'
import { simplex2D } from '../../utils/noise'
import { BrickRegistry } from '../registry'

export interface RainProps {
  /** Teinte des gouttes de pluie (défaut: '#93c5fd'). */
  rainColor?: string
  /** Multiplicateur de densité/nombre de gouttes (0.2 à 2.5, défaut: 1.0 -> 480 gouttes). */
  density?: number
  /** Vitesse de chute de l'averse (0.2 à 3.0, défaut: 1.6). */
  speed?: number
  /** Étalement en profondeur Z et parallaxe (0.1 à 1.0, défaut: 0.5). */
  depth?: number
  /** Opacité et éclat lumineux des gouttes (0.2 à 2.0, défaut: 0.9). */
  intensity?: number
  /** Dispersion de longueur et vitesse (0.0 à 1.0, défaut: 0.35). */
  randomness?: number
  /** Angle d'inclinaison sous le vent en radians (-0.8 à 0.8, défaut: 0.18). */
  windAngle?: number
  /** Facteur d'étirement en longueur des traits de pluie (0.4 à 2.5, défaut: 1.2). */
  streakLength?: number
  /** Intensité des éclaboussures et ricochets au sol (0.0 à 1.5, défaut: 0.85). */
  splashIntensity?: number
  /** Amplitude des rafales d'intensité et de vent (0.0 à 1.5, défaut: 0.6). */
  gustStrength?: number
  /** Intensité de la brume fine soulevée par la pluie battante (0.0 à 1.5, défaut: 0.55). */
  mistIntensity?: number
}

const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(25)) // Caméra 50° FOV

export class RainInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'rain'

  private mesh: THREE.InstancedMesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private splashMesh: THREE.InstancedMesh | null = null
  private splashMaterial: THREE.ShaderMaterial | null = null
  private mistMesh: THREE.Mesh | null = null
  private mistMaterial: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene

  private capacity: number
  private activeCount: number
  private splashCapacity = 160
  private activeSplashLimit = 135
  private splashCursor = 0

  private positions: Float32Array
  private dropSpeeds: Float32Array
  private lengths: Float32Array
  private widths: Float32Array
  private depthPlanes: Uint8Array // 0 = far, 1 = mid, 2 = fore
  private impactYs: Float32Array
  private seeds: Float32Array
  private gustThresholds: Float32Array
  private instanceData: Float32Array // [alpha, blur, spec, seed]

  // Buffers éclaboussures & ricochets
  private splashPos: Float32Array
  private splashLife: Float32Array
  private splashMaxLife: Float32Array
  private splashScales: Float32Array
  private splashSeeds: Float32Array
  private splashData: Float32Array // [progress, alpha, seed, windAngle]

  private rainColor: THREE.Color
  private density: number
  private speed: number
  private depthFactor: number
  private intensity: number
  private randomness: number
  private windAngle: number
  private streakLength: number
  private splashIntensity: number
  private gustStrength: number
  private mistIntensity: number
  private currentQuality: QualityTier
  private aspectRatio = 1.77

  private dummy = new THREE.Object3D()
  private surgeMultiplier = 1.0

  constructor(id: string, props: RainProps = {}, context: BrickContext) {
    this.id = id
    this.scene = context.scene

    this.rainColor = new THREE.Color(props.rainColor ?? '#93c5fd')
    this.density = props.density ?? 1.0
    this.speed = props.speed ?? 1.6
    this.depthFactor = props.depth ?? 0.5
    this.intensity = props.intensity ?? 0.9
    this.randomness = props.randomness ?? 0.35
    this.windAngle = props.windAngle ?? 0.18
    this.streakLength = props.streakLength ?? 1.2
    this.splashIntensity = props.splashIntensity ?? 0.85
    this.gustStrength = props.gustStrength ?? 0.6
    this.mistIntensity = props.mistIntensity ?? 0.55
    this.currentQuality = context.quality ?? 'HIGH'

    const res = context.sharedUniforms.uResolution.value
    if (res && res.y > 0) {
      this.aspectRatio = res.x / res.y
    }

    this.capacity = Math.max(520, Math.floor(480 * Math.max(this.density, 2.5)))
    this.activeCount = Math.min(this.capacity, Math.floor(480 * this.density))

    this.positions = new Float32Array(this.capacity * 3)
    this.dropSpeeds = new Float32Array(this.capacity)
    this.lengths = new Float32Array(this.capacity)
    this.widths = new Float32Array(this.capacity)
    this.depthPlanes = new Uint8Array(this.capacity)
    this.impactYs = new Float32Array(this.capacity)
    this.seeds = new Float32Array(this.capacity)
    this.gustThresholds = new Float32Array(this.capacity)
    this.instanceData = new Float32Array(this.capacity * 4)

    this.splashPos = new Float32Array(this.splashCapacity * 3)
    this.splashLife = new Float32Array(this.splashCapacity)
    this.splashMaxLife = new Float32Array(this.splashCapacity)
    this.splashScales = new Float32Array(this.splashCapacity)
    this.splashSeeds = new Float32Array(this.splashCapacity)
    this.splashData = new Float32Array(this.splashCapacity * 4)
    this.splashLife.fill(999)

    // 1. Voile de brume fine de pluie battante (embruns au sol + rideaux en rafales)
    const mistGeo = new THREE.PlaneGeometry(2, 2)
    this.mistMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uColor: { value: this.rainColor },
        uMistIntensity: { value: this.mistIntensity },
        uIntensity: { value: this.intensity },
        uWindAngle: { value: this.windAngle },
        uGustLevel: { value: 0.5 },
        uQualityLevel: {
          value: this.currentQuality === 'HIGH' ? 2 : this.currentQuality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.95, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec3 uColor;
        uniform float uMistIntensity;
        uniform float uIntensity;
        uniform float uWindAngle;
        uniform float uGustLevel;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}

        void main() {
          if (uMistIntensity <= 0.01) discard;

          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = vec2(vUv.x * aspect, vUv.y);

          // Brume fine concentrée près du sol (zone d'éclaboussures) + léger voile aérien en rafale
          float groundBand = pow(max(0.0, 1.0 - vUv.y / 0.42), 1.85);
          float upperVeil = 0.22 * (1.0 - smoothstep(0.0, 0.95, vUv.y));

          // Dérive diagonale dans la direction du vent
          vec2 windDir = vec2(sin(uWindAngle), -cos(uWindAngle));
          vec2 drift = windDir * uTime * 1.15;

          float mistNoise = 0.65;
          if (uQualityLevel >= 2) {
            // Rideaux de pluie fine en rafales (2 échelles)
            vec2 sheetUv = vec2(p.x * 2.2 - p.y * tan(uWindAngle) * 2.2, p.y * 0.8) - vec2(uTime * sin(uWindAngle) * 1.8, -uTime * 0.45);
            float n1 = snoise(sheetUv * 1.3 + drift * 0.25) * 0.5 + 0.5;
            float n2 = snoise(p * 3.8 - drift * 0.55) * 0.5 + 0.5;
            mistNoise = 0.35 + 0.65 * (n1 * 0.65 + n2 * 0.35);
          } else if (uQualityLevel == 1) {
            vec2 sheetUv = vec2(p.x * 1.9 - p.y * tan(uWindAngle) * 1.9, p.y * 0.7) - drift * 0.35;
            mistNoise = 0.42 + 0.58 * (snoise(sheetUv * 1.4) * 0.5 + 0.5);
          }

          float gustBoost = 0.65 + 0.65 * uGustLevel;
          float alpha = (groundBand * 0.19 + upperVeil * 0.14) * mistNoise * gustBoost * uMistIntensity * min(1.3, uIntensity);
          alpha = clamp(alpha, 0.0, 0.32);

          if (alpha <= 0.003) discard;
          vec3 mistCol = mix(uColor, vec3(0.84, 0.90, 0.96), 0.55);
          gl_FragColor = vec4(mistCol, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mistMesh = new THREE.Mesh(mistGeo, this.mistMaterial)
    this.mistMesh.frustumCulled = false
    this.mistMesh.renderOrder = -15

    // 2. Maillage des traînées de pluie avec flou de mouvement
    const geometry = new THREE.PlaneGeometry(1, 1)
    const dataAttr = new THREE.InstancedBufferAttribute(this.instanceData, 4)
    dataAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aData', dataAttr)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: this.rainColor },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aData;
        varying vec2 vUv;
        varying vec4 vData;

        void main() {
          vUv = uv;
          vData = aData;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec4 vData;

        void main() {
          float alpha = vData.x;
          float blur = vData.y;
          float spec = vData.z;
          float seed = vData.w;

          if (alpha <= 0.004) discard;

          // Profil transversal gaussien (flou de mouvement + cœur net)
          float dx = abs(vUv.x - 0.5) * 2.0;
          float widthSharpness = mix(5.4, 2.2, blur);
          float crossMask = exp(-dx * dx * widthSharpness) * (1.0 - smoothstep(0.68, 1.0, dx));

          // Enveloppe longitudinale avec tête dense en bas (vUv.y -> 0.12) et queue effilée en haut
          float headFade = smoothstep(0.0, 0.13, vUv.y);
          float tailFade = pow(max(0.0, 1.0 - vUv.y), 1.45);
          float microShimmer = 0.85 + 0.15 * sin(vUv.y * 18.0 + seed * 3.1);
          float longitudinal = headFade * (0.18 + 0.82 * tailFade) * microShimmer;

          // Micro-reflet spéculaire près de la tête de goutte
          float glint = exp(-pow((vUv.y - 0.13) * 6.0, 2.0)) * exp(-dx * dx * 9.0) * spec;
          vec3 col = mix(uColor, vec3(0.95, 0.98, 1.0), clamp(glint * 0.85, 0.0, 0.85));

          float outAlpha = clamp(crossMask * longitudinal * alpha + glint * alpha * 0.38, 0.0, 1.0);
          if (outAlpha <= 0.004) discard;
          gl_FragColor = vec4(col, outAlpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })

    this.mesh = new THREE.InstancedMesh(geometry, this.material, this.capacity)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -12

    // 3. Maillage des éclaboussures et ricochets au sol
    const splashGeo = new THREE.PlaneGeometry(1, 1)
    const splashAttr = new THREE.InstancedBufferAttribute(this.splashData, 4)
    splashAttr.setUsage(THREE.DynamicDrawUsage)
    splashGeo.setAttribute('aSplash', splashAttr)

    this.splashMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uColor: { value: this.rainColor },
      },
      vertexShader: /* glsl */ `
        attribute vec4 aSplash;
        varying vec2 vUv;
        varying vec4 vSplash;

        void main() {
          vUv = uv;
          vSplash = aSplash;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform vec3 uColor;
        varying vec2 vUv;
        varying vec4 vSplash;

        void main() {
          float p = vSplash.x;
          float alpha = vSplash.y;
          float seed = vSplash.z;
          float windBias = vSplash.w;

          if (alpha <= 0.004 || p >= 1.0) discard;

          vec2 uv = (vUv - 0.5) * 2.0;

          // 1. Double anneau elliptique perspectif à la surface du sol
          vec2 ringUv = vec2(uv.x, (uv.y + 0.42) * 2.5);
          float rRing = length(ringUv);
          float r1 = mix(0.10, 0.90, p);
          float w1 = mix(0.12, 0.045, p);
          float ring1 = exp(-pow((rRing - r1) / w1, 2.0));
          float r2 = mix(0.06, 0.58, p);
          float ring2 = exp(-pow((rRing - r2) / (w1 * 1.1), 2.0)) * (1.0 - p) * 0.55;

          // 2. Gerbe d'impact centrale rapide
          float spikeMask = exp(-pow(uv.x * 9.0, 2.0)) * exp(-pow((uv.y + 0.35 - sin(p * 3.14159) * 0.25) * 4.5, 2.0)) * max(0.0, 1.0 - p * 1.9);

          // 3. Ricochets balistiques de micro-gouttelettes (4 trajectoires asymétriques déviées par le vent)
          float s1 = fract(seed * 0.317) - 0.5;
          float s2 = fract(seed * 0.753) - 0.5;
          float arc1 = sin(p * 3.14159265);
          float arc2 = sin(clamp(p * 1.25, 0.0, 1.0) * 3.14159265);
          float drift = windBias * p * 0.45;

          vec2 d1 = uv - vec2(-0.18 - p * (0.28 + s1 * 0.16) + drift, -0.38 + arc1 * (0.62 + s2 * 0.2));
          vec2 d2 = uv - vec2(0.20 + p * (0.30 - s1 * 0.16) + drift, -0.38 + arc1 * (0.56 - s2 * 0.18));
          vec2 d3 = uv - vec2(s1 * 0.22 + p * 0.18 * sign(s2 + 0.01) + drift, -0.34 + arc2 * 0.72);
          vec2 d4 = uv - vec2(-s2 * 0.26 + drift * 1.2, -0.36 + arc2 * 0.48);

          // Légère élongation verticale pour donner l'effet de ricochet rapide
          float droplets =
            exp(-dot(d1 * vec2(1.4, 0.9), d1 * vec2(1.4, 0.9)) * 46.0) +
            exp(-dot(d2 * vec2(1.4, 0.9), d2 * vec2(1.4, 0.9)) * 46.0) +
            exp(-dot(d3 * vec2(1.5, 0.85), d3 * vec2(1.5, 0.85)) * 52.0) +
            exp(-dot(d4 * vec2(1.5, 0.9), d4 * vec2(1.5, 0.9)) * 56.0);

          float mask = clamp(ring1 * 0.78 + ring2 + spikeMask * 0.7 + droplets * 0.88, 0.0, 1.0);
          float fade = (1.0 - p) * (1.0 - p);
          float outAlpha = mask * fade * alpha;
          if (outAlpha <= 0.004) discard;

          vec3 col = mix(uColor, vec3(0.95, 0.98, 1.0), 0.48);
          gl_FragColor = vec4(col, clamp(outAlpha, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      side: THREE.DoubleSide,
    })

    this.splashMesh = new THREE.InstancedMesh(splashGeo, this.splashMaterial, this.splashCapacity)
    this.splashMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.splashMesh.frustumCulled = false
    this.splashMesh.renderOrder = -11

    for (let i = 0; i < this.capacity; i++) {
      this.seeds[i] = Math.random() * 100
      this.gustThresholds[i] = Math.random()
      this.resetParticle(i, true)
    }

    this.applyQuality(this.currentQuality)
    this.scene.add(this.mistMesh)
    this.scene.add(this.mesh)
    this.scene.add(this.splashMesh)
  }

  private getHalfHeightAtZ(z: number): number {
    return Math.max(1.4, (5.0 - z) * TAN_HALF_FOV)
  }

  private resetParticle(i: number, randomY = false): void {
    const idx3 = i * 3

    // 3 plans de profondeur : 0 = fond brumeux dense, 1 = médian net, 2 = premier plan rapide
    const planeRand = Math.random()
    let plane = 1
    let z = -6 * this.depthFactor
    let sizeScale = 1.0
    let speedScale = 1.0

    if (planeRand < 0.44) {
      plane = 0
      z = -12.5 * this.depthFactor + Math.random() * (4.5 * this.depthFactor)
      sizeScale = 0.65
      speedScale = 0.7
    } else if (planeRand < 0.82) {
      plane = 1
      z = -6.5 * this.depthFactor + Math.random() * (3.8 * this.depthFactor)
      sizeScale = 1.0
      speedScale = 1.0
    } else {
      plane = 2
      z = -2.0 * this.depthFactor + Math.random() * (2.5 * this.depthFactor)
      sizeScale = 1.38
      speedScale = 1.36
    }

    this.depthPlanes[i] = plane
    const halfH = this.getHalfHeightAtZ(z)
    const halfW = halfH * this.aspectRatio * 1.24

    this.positions[idx3] = (Math.random() - 0.5) * halfW * 2.0
    this.positions[idx3 + 1] = randomY
      ? (Math.random() - 0.5) * halfH * 2.2
      : halfH + 0.6 + Math.random() * 2.4
    this.positions[idx3 + 2] = z

    // Bande de sol perspective en bas d'écran pour les éclaboussures et ricochets
    this.impactYs[i] = -halfH * (0.72 + Math.random() * 0.24)

    this.dropSpeeds[i] =
      (3.6 + Math.random() * 2.2 * (0.3 + this.randomness)) * this.speed * speedScale
    this.lengths[i] =
      (0.75 + Math.random() * 0.8 * (0.4 + this.randomness)) * this.streakLength * sizeScale
    this.widths[i] = (0.015 + Math.random() * 0.019) * sizeScale
  }

  private spawnSplash(x: number, y: number, z: number, plane: number): void {
    if (this.activeSplashLimit <= 0 || this.splashIntensity <= 0.02) return
    const sIdx = this.splashCursor
    this.splashCursor = (this.splashCursor + 1) % this.activeSplashLimit

    const idx3 = sIdx * 3
    this.splashPos[idx3] = x
    this.splashPos[idx3 + 1] = y
    this.splashPos[idx3 + 2] = z
    this.splashLife[sIdx] = 0
    this.splashMaxLife[sIdx] = 0.26 + Math.random() * 0.18
    this.splashScales[sIdx] = (plane === 2 ? 0.38 : 0.26) * (0.65 + 0.35 * this.splashIntensity)
    this.splashSeeds[sIdx] = Math.random() * 100
  }

  public init(): void {}

  public onResize(width: number, height: number): void {
    if (height > 0) {
      this.aspectRatio = width / height
    }
  }

  public update(delta: number, time: number, interaction: InteractionState): void {
    if (!this.mesh) return

    if (this.surgeMultiplier > 1.0) {
      this.surgeMultiplier = Math.max(1.0, this.surgeMultiplier - delta * 2.0)
    }

    const isLow = this.currentQuality === 'LOW'
    const isHigh = this.currentQuality === 'HIGH'

    // Rafales apériodiques d'intensité et de vent (modulation organique par Simplex 2D)
    const gustField = isLow
      ? 0.5 + 0.5 * Math.sin(time * 0.52)
      : 0.5 + 0.5 * simplex2D(time * 0.24, 3.7)
    const gustWave2 = isLow ? 0.0 : 0.25 * simplex2D(time * 0.61 + 9.2, 1.4)
    const globalGust = THREE.MathUtils.clamp(gustField + gustWave2, 0.0, 1.25)

    const mouseTilt = Math.abs(interaction.mouseX) > 1e-4 ? interaction.mouseX * 0.12 : 0
    const gustTilt = this.gustStrength * 0.24 * (globalGust - 0.35)
    const baseWind = this.windAngle + mouseTilt + gustTilt

    if (this.mistMaterial) {
      this.mistMaterial.uniforms.uWindAngle.value = baseWind
      this.mistMaterial.uniforms.uGustLevel.value = globalGust
    }

    for (let i = 0; i < this.activeCount; i++) {
      const idx3 = i * 3
      const idx4 = i * 4
      const plane = this.depthPlanes[i]
      const pz = this.positions[idx3 + 2]

      // Rafale locale apériodique balayant la scène selon la position X
      const localSquall = isLow
        ? 1.0 + this.gustStrength * 0.22 * (globalGust - 0.3)
        : 1.0 +
          this.gustStrength *
            0.48 *
            Math.max(
              0.0,
              0.55 + 0.65 * simplex2D(this.positions[idx3] * 0.14 - time * 0.42, time * 0.18)
            )

      const localWind = baseWind + (localSquall - 1.0) * 0.14 * Math.sign(baseWind || 1)
      const sinW = Math.sin(localWind)
      const cosW = Math.cos(localWind)

      const dropSpd = this.dropSpeeds[i] * localSquall * this.surgeMultiplier
      const vx = sinW * dropSpd
      const vy = -cosW * dropSpd

      const prevY = this.positions[idx3 + 1]
      this.positions[idx3] += vx * delta * 2.0
      this.positions[idx3 + 1] += vy * delta * 2.0

      const impactY = this.impactYs[i]
      // Éclaboussure et ricochet quand une goutte médiane ou proche touche la bande de sol
      if (plane >= 1 && prevY >= impactY && this.positions[idx3 + 1] < impactY) {
        const splashProb = isHigh ? 0.72 : 0.45
        if (!isLow && Math.random() < splashProb) {
          this.spawnSplash(this.positions[idx3], impactY, pz, plane)
        }
        this.resetParticle(i, false)
        continue
      }

      const halfH = this.getHalfHeightAtZ(pz)
      if (this.positions[idx3 + 1] < -halfH - 1.2) {
        this.resetParticle(i, false)
        continue
      }

      const wrapW = halfH * this.aspectRatio * 1.28
      if (this.positions[idx3] > wrapW) this.positions[idx3] = -wrapW
      if (this.positions[idx3] < -wrapW) this.positions[idx3] = wrapW

      // Opacité et flou de mouvement selon le plan de profondeur + modulation par rafales
      let planeAlpha = 0.56
      let blur = 0.34
      let spec = 0.48
      if (plane === 0) {
        planeAlpha = 0.28
        blur = 0.62
        spec = 0.16
      } else if (plane === 2) {
        planeAlpha = 0.88
        blur = 0.24
        spec = 0.88
      }

      // Variation dynamique de densité apparente pendant les rafales
      const squallDensityGate = THREE.MathUtils.smoothstep(
        localSquall + (0.65 - this.gustThresholds[i]) * 0.55,
        0.55,
        1.15
      )
      const gustAlpha = (0.72 + 0.42 * (localSquall - 1.0)) * (0.45 + 0.55 * squallDensityGate)
      const finalAlpha = Math.min(0.98, planeAlpha * this.intensity * gustAlpha)

      this.instanceData[idx4] = finalAlpha
      this.instanceData[idx4 + 1] = blur
      this.instanceData[idx4 + 2] = spec
      this.instanceData[idx4 + 3] = this.seeds[i]

      const length = this.lengths[i] * (0.86 + 0.24 * localSquall) * this.surgeMultiplier
      const width = this.widths[i]

      this.dummy.position.set(this.positions[idx3], this.positions[idx3 + 1], pz)
      // +localWind : aligne exactement la traînée (0,-1) sur le vecteur vitesse (sin(localWind), -cos(localWind))
      this.dummy.rotation.set(0, 0, localWind)
      this.dummy.scale.set(width, length, 1)
      this.dummy.updateMatrix()

      this.mesh.setMatrixAt(i, this.dummy.matrix)
    }

    this.mesh.count = this.activeCount
    this.mesh.instanceMatrix.needsUpdate = true
    const dataAttr = this.mesh.geometry.getAttribute('aData') as THREE.InstancedBufferAttribute
    dataAttr.needsUpdate = true

    // Mise à jour des éclaboussures & ricochets au sol (HIGH & MEDIUM uniquement)
    if (this.splashMesh) {
      if (this.activeSplashLimit <= 0 || this.splashIntensity <= 0.02) {
        this.splashMesh.visible = false
      } else {
        this.splashMesh.visible = true
        let activeSplashes = 0
        const windBias = Math.sin(baseWind)

        for (let s = 0; s < this.activeSplashLimit; s++) {
          const life = this.splashLife[s]
          const maxLife = this.splashMaxLife[s]
          if (life >= maxLife || maxLife <= 0) continue

          this.splashLife[s] += delta
          const progress = this.splashLife[s] / maxLife
          if (progress >= 1.0) continue

          const s3 = s * 3
          const s4 = activeSplashes * 4
          this.splashData[s4] = progress
          this.splashData[s4 + 1] = Math.min(1.0, 0.78 * this.intensity * this.splashIntensity)
          this.splashData[s4 + 2] = this.splashSeeds[s]
          this.splashData[s4 + 3] = windBias

          const sc = this.splashScales[s] * (0.72 + 0.58 * progress)
          this.dummy.position.set(
            this.splashPos[s3],
            this.splashPos[s3 + 1],
            this.splashPos[s3 + 2]
          )
          this.dummy.rotation.set(0, 0, 0)
          this.dummy.scale.set(sc * 1.45, sc * 1.05, 1)
          this.dummy.updateMatrix()
          this.splashMesh.setMatrixAt(activeSplashes, this.dummy.matrix)
          activeSplashes++
        }

        this.splashMesh.count = activeSplashes
        if (activeSplashes > 0) {
          this.splashMesh.instanceMatrix.needsUpdate = true
          const splashAttr = this.splashMesh.geometry.getAttribute(
            'aSplash'
          ) as THREE.InstancedBufferAttribute
          splashAttr.needsUpdate = true
        }
      }
    }
  }

  public updateProps(newProps: Partial<RainProps>): void {
    if (newProps.rainColor !== undefined) {
      this.rainColor.set(newProps.rainColor)
    }
    if (newProps.speed !== undefined) this.speed = newProps.speed
    if (newProps.depth !== undefined) this.depthFactor = newProps.depth
    if (newProps.intensity !== undefined) {
      this.intensity = newProps.intensity
      if (this.mistMaterial) this.mistMaterial.uniforms.uIntensity.value = this.intensity
    }
    if (newProps.randomness !== undefined) this.randomness = newProps.randomness
    if (newProps.windAngle !== undefined) this.windAngle = newProps.windAngle
    if (newProps.streakLength !== undefined) this.streakLength = newProps.streakLength
    if (newProps.splashIntensity !== undefined) this.splashIntensity = newProps.splashIntensity
    if (newProps.gustStrength !== undefined) this.gustStrength = newProps.gustStrength
    if (newProps.mistIntensity !== undefined) {
      this.mistIntensity = newProps.mistIntensity
      if (this.mistMaterial) this.mistMaterial.uniforms.uMistIntensity.value = this.mistIntensity
    }

    if (newProps.density !== undefined) {
      this.density = newProps.density
      this.applyQuality(this.currentQuality)
    }
  }

  private applyQuality(quality: QualityTier): void {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
    const mobileRatio = isMobile ? 0.35 : 1.0

    if (quality === 'HIGH') {
      this.activeCount = Math.min(this.capacity, Math.floor(480 * this.density * mobileRatio))
      this.activeSplashLimit = isMobile ? 60 : 135
    } else if (quality === 'MEDIUM') {
      this.activeCount = Math.min(this.capacity, Math.floor(260 * this.density * mobileRatio))
      this.activeSplashLimit = isMobile ? 30 : 65
    } else {
      this.activeCount = Math.min(this.capacity, Math.floor(115 * this.density * mobileRatio))
      this.activeSplashLimit = 0
    }

    if (this.mesh) {
      this.mesh.count = this.activeCount
    }
    if (this.splashMesh) {
      this.splashMesh.visible = this.activeSplashLimit > 0
      if (this.activeSplashLimit === 0) {
        this.splashMesh.count = 0
      }
    }
    if (this.mistMaterial) {
      this.mistMaterial.uniforms.uQualityLevel.value =
        quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    }
  }

  public onQualityChange(quality: QualityTier): void {
    this.currentQuality = quality
    this.applyQuality(quality)
  }

  public triggerEvent(_event: RareEventTrigger): void {
    this.surgeMultiplier = 2.0
  }

  public triggerIntro(_introType: string, _progress: number): void {
    this.surgeMultiplier = 1.6
  }

  public dispose(): void {
    if (this.mistMesh) {
      this.scene.remove(this.mistMesh)
      if (this.mistMesh.geometry) this.mistMesh.geometry.dispose()
      if (this.mistMaterial) this.mistMaterial.dispose()
      this.mistMesh = null
      this.mistMaterial = null
    }
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.mesh.material) {
        if (Array.isArray(this.mesh.material)) {
          this.mesh.material.forEach((m) => m.dispose())
        } else {
          this.mesh.material.dispose()
        }
      }
      this.mesh = null
      this.material = null
    }
    if (this.splashMesh) {
      this.scene.remove(this.splashMesh)
      if (this.splashMesh.geometry) this.splashMesh.geometry.dispose()
      if (this.splashMesh.material) {
        if (Array.isArray(this.splashMesh.material)) {
          this.splashMesh.material.forEach((m) => m.dispose())
        } else {
          this.splashMesh.material.dispose()
        }
      }
      this.splashMesh = null
      this.splashMaterial = null
    }
  }
}

export const RainDefinition: IBrickDefinition<RainProps> = {
  type: 'rain',
  category: 'particles',
  create: (id, props, context) => new RainInstance(id, props, context),
}

BrickRegistry.register(RainDefinition)
