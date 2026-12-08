/**
 * src/theme-engine/bricks/particles/SmokeBrick.ts
 *
 * Brique de Particules : Volutes de Fumée Vaporeuses (Couche 3 : Particles).
 * Panache ascendant par flottabilité thermique avec volutes turbulentes de type curl
 * (advection Simplex 3D + sculpture FBM rotative et plis tourbillonnaires en shader GPU),
 * expansion continue suivie d'une dissipation par érosion filamenteuse, dégradé naturel
 * du sombre (base dense) vers le clair (sommet dilué), cisaillement du vent croissant
 * avec l'altitude, et éclairage volumétrique par dessous lorsqu'une source lumineuse
 * éclaire la base du panache.
 */

import * as THREE from 'three'

import type {
  BrickContext,
  IBrickDefinition,
  IBrickInstance,
  InteractionState,
  QualityTier,
  RareEventTrigger,
} from '../../types'
import { simplex3D } from '../../utils/noise'
import { BrickRegistry } from '../registry'

export interface SmokeProps {
  /** Teinte dominante de la fumée vaporeuse (défaut: '#94a3b8'). */
  smokeColor?: string
  /** Teinte secondaire sombre de base et d'ombrage interne (défaut: '#64748b'). */
  tintColor?: string
  /** Multiplicateur de densité/nombre de volutes (0.2 à 2.5, défaut: 1.0 -> 110 volutes). */
  density?: number
  /** Vitesse d'ascension lente (0.1 à 2.0, défaut: 0.35). */
  speed?: number
  /** Étalement en profondeur Z et parallaxe (0.1 à 1.0, défaut: 0.45). */
  depth?: number
  /** Opacité générale des volutes vaporeuses (0.2 à 2.0, défaut: 0.7). */
  intensity?: number
  /** Turbulence chaotique et dispersion des vortex (0.0 à 1.0, défaut: 0.5). */
  randomness?: number
  /** Facteur d'expansion des volutes au fil de leur vie (0.5 à 2.5, défaut: 1.4). */
  expansionRate?: number
  /** Cadence d'estompement et dissipation (0.5 à 2.0, défaut: 1.0). */
  dissipationSpeed?: number
  /** Dérive horizontale sous le vent (-1.5 à 1.5, défaut: 0.25). */
  windDrift?: number
  /** Position horizontale X de la source lumineuse de la scène (-1.0 à 1.0, défaut: 0.0). */
  lightSourceX?: number
  /** Position verticale Y de la source lumineuse de la scène (-1.5 à 1.5, défaut: -0.85 = éclairage par dessous). */
  lightSourceY?: number
  /** Intensité de l'éclairage par dessous / directionnel (0.0 à 1.5, défaut: 0.45). */
  underLightIntensity?: number
  /** Teinte optionnelle de l'éclairage par dessous (défaut: dérivée de l'accent du thème). */
  underLightColor?: string
  /** Largeur relative du panache à sa base (0.15 = colonne étroite, 1.0 = nappe large, défaut: 0.42). */
  plumeSpread?: number
  /** Intensité du cisaillement du vent en altitude (0.0 à 1.5, défaut: 0.65). */
  windShear?: number
}

const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(25)) // Caméra 50° FOV

export class SmokeInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'smoke'

  private mesh: THREE.InstancedMesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private capacity: number
  private activeCount: number

  private positions: Float32Array
  private velocities: Float32Array
  private baseUpwardSpeeds: Float32Array
  private rotations: Float32Array
  private rotVelocities: Float32Array
  private life: Float32Array
  private maxLife: Float32Array
  private baseScales: Float32Array
  private seeds: Float32Array
  private colorVariations: Float32Array
  private instanceColors: Float32Array
  private instanceData: Float32Array // [alpha, progress, seed, underLightAmount]
  private instanceLightInfo: Float32Array // [dirX, dirY, shearTilt]

  private smokeColor: THREE.Color
  private tintColor: THREE.Color
  private underLightColor: THREE.Color
  private darkBaseColor = new THREE.Color()
  private lightMistColor = new THREE.Color()
  private paleMistTarget = new THREE.Color('#e2e8f0')
  private density: number
  private speed: number
  private depthFactor: number
  private intensity: number
  private randomness: number
  private expansionRate: number
  private dissipationSpeed: number
  private windDrift: number
  private lightSourceX: number
  private lightSourceY: number
  private underLightIntensity: number
  private plumeSpread: number
  private windShear: number
  private currentQuality: QualityTier
  private aspectRatio = 1.77

  private dummy = new THREE.Object3D()
  private tempColor = new THREE.Color()
  private fallbackWarmLight = new THREE.Color('#fdba74')
  private surgeMultiplier = 1.0

  constructor(id: string, props: SmokeProps = {}, context: BrickContext) {
    this.id = id
    this.scene = context.scene

    this.smokeColor = new THREE.Color(props.smokeColor ?? '#94a3b8')
    this.tintColor = new THREE.Color(props.tintColor ?? '#64748b')
    this.density = props.density ?? 1.0
    this.speed = props.speed ?? 0.35
    this.depthFactor = props.depth ?? 0.45
    this.intensity = props.intensity ?? 0.7
    this.randomness = props.randomness ?? 0.5
    this.expansionRate = props.expansionRate ?? 1.4
    this.dissipationSpeed = props.dissipationSpeed ?? 1.0
    this.windDrift = props.windDrift ?? 0.25
    this.lightSourceX = props.lightSourceX ?? 0.0
    this.lightSourceY = props.lightSourceY ?? -0.85
    this.underLightIntensity = THREE.MathUtils.clamp(props.underLightIntensity ?? 0.45, 0.0, 1.5)
    this.plumeSpread = THREE.MathUtils.clamp(props.plumeSpread ?? 0.42, 0.15, 1.0)
    this.windShear = THREE.MathUtils.clamp(props.windShear ?? 0.65, 0.0, 1.5)
    this.currentQuality = context.quality ?? 'HIGH'

    const res = context.sharedUniforms.uResolution.value
    if (res && res.y > 0) {
      this.aspectRatio = res.x / res.y
    }

    this.underLightColor = new THREE.Color()
    this.resolveUnderLightColor(props.underLightColor, context.sharedUniforms.uPaletteAccent.value)
    this.refreshGradientEndpoints()

    this.capacity = Math.max(140, Math.floor(110 * Math.max(this.density, 2.5)))
    this.activeCount = Math.min(this.capacity, Math.floor(110 * this.density))

    this.positions = new Float32Array(this.capacity * 3)
    this.velocities = new Float32Array(this.capacity * 3)
    this.baseUpwardSpeeds = new Float32Array(this.capacity)
    this.rotations = new Float32Array(this.capacity)
    this.rotVelocities = new Float32Array(this.capacity)
    this.life = new Float32Array(this.capacity)
    this.maxLife = new Float32Array(this.capacity)
    this.baseScales = new Float32Array(this.capacity)
    this.seeds = new Float32Array(this.capacity)
    this.colorVariations = new Float32Array(this.capacity)
    this.instanceColors = new Float32Array(this.capacity * 3)
    this.instanceData = new Float32Array(this.capacity * 4)
    this.instanceLightInfo = new Float32Array(this.capacity * 3)

    const geometry = new THREE.PlaneGeometry(1, 1)
    const colorAttr = new THREE.InstancedBufferAttribute(this.instanceColors, 3)
    colorAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aColor', colorAttr)

    const dataAttr = new THREE.InstancedBufferAttribute(this.instanceData, 4)
    dataAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aData', dataAttr)

    const lightAttr = new THREE.InstancedBufferAttribute(this.instanceLightInfo, 3)
    lightAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aLightInfo', lightAttr)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uIntensity: { value: this.intensity },
        uUnderLightColor: { value: this.underLightColor },
        uUnderLightIntensity: { value: this.underLightIntensity },
        uQualityLevel: {
          value: this.currentQuality === 'HIGH' ? 2 : this.currentQuality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec4 aData;
        attribute vec3 aLightInfo;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec4 vData;
        varying vec3 vLightInfo;

        void main() {
          vUv = uv;
          vColor = aColor;
          vData = aData;
          vLightInfo = aLightInfo;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        uniform vec3 uUnderLightColor;
        uniform float uUnderLightIntensity;
        uniform int uQualityLevel;

        varying vec2 vUv;
        varying vec3 vColor;
        varying vec4 vData;
        varying vec3 vLightInfo;

        const mat2 OCT_ROT = mat2(0.80, 0.60, -0.60, 0.80);

        float hash21(vec2 p) {
          p = fract(p * vec2(123.34, 456.21));
          p += dot(p, p + 45.32);
          return fract(p.x * p.y);
        }

        float valueNoise(vec2 p) {
          vec2 i = floor(p);
          vec2 f = fract(p);
          f = f * f * (3.0 - 2.0 * f);
          float a = hash21(i);
          float b = hash21(i + vec2(1.0, 0.0));
          float c = hash21(i + vec2(0.0, 1.0));
          float d = hash21(i + vec2(1.0, 1.0));
          return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
        }

        float smokeFbm(vec2 p, int octaves) {
          float sum = 0.0;
          float amp = 0.54;
          for (int i = 0; i < 3; i++) {
            if (i >= octaves) break;
            sum += amp * valueNoise(p);
            p = OCT_ROT * p * 2.06 + vec2(17.1, 31.7);
            amp *= 0.5;
          }
          return sum;
        }

        // Champ tourbillonnaire à plis roulés (billow + curl) pour des volutes crédibles
        float wispField(vec2 p, float t, float seed, float progress, int octaves) {
          vec2 q = p * 1.95 + vec2(seed * 0.71, -t * 0.55);
          float n1 = valueNoise(q);
          float n2 = valueNoise(q + vec2(3.7, 5.2) + t * 0.28);
          vec2 curlWarp = vec2(n2 - 0.5, 0.5 - n1) * (0.72 + 0.55 * progress);

          vec2 np = p * 2.25 + curlWarp + vec2(seed * 1.31, -t * 0.36);
          float fbm = smokeFbm(np, octaves);
          float ridge = 1.0 - abs(fbm * 2.0 - 1.0);
          return mix(fbm, ridge * 0.85 + 0.15 * fbm, 0.42);
        }

        void main() {
          float alpha = vData.x;
          if (alpha <= 0.004) discard;

          float progress = vData.y;
          float seed = vData.z;
          float underLightAmt = vData.w;
          vec2 lightDir = vLightInfo.xy;
          float shearTilt = vLightInfo.z;

          vec2 p = (vUv - 0.5) * 2.0;
          // Cisaillement subtil de la silhouette selon le gradient de vent en altitude
          p.x -= p.y * shearTilt * 0.22;

          float baseR = length(p);
          if (baseR > 1.05) discard;

          float t = uTime * 0.22 + seed * 0.13;
          float wispDensity = 0.0;
          float selfShadow = 0.5;
          float r = baseR;

          if (uQualityLevel >= 1) {
            int octaves = uQualityLevel >= 2 ? 3 : 2;
            float field = wispField(p, t, seed, progress, octaves);

            // Déformation du contour radial par le curl pour briser toute forme circulaire
            vec2 warpedP = p + vec2(field - 0.5, valueNoise(p * 1.6 - t * 0.4 + seed) - 0.5) * (0.34 + 0.26 * progress);
            r = length(warpedP);
            float radial = exp(-r * r * 2.35) * (1.0 - smoothstep(0.62, 1.02, r));
            if (radial <= 0.004) discard;

            // Érosion progressive : dense et compact à la base, filamenteux avant dissipation
            float erodeFloor = mix(0.14, 0.64, smoothstep(0.32, 1.0, progress));
            float wispMask = smoothstep(erodeFloor, erodeFloor + 0.44, field * 0.85 + radial * 0.38);
            wispDensity = radial * wispMask;

            // Auto-ombrage directionnel le long des plis de la volute (HIGH)
            if (uQualityLevel >= 2) {
              float dLight = wispField(p + lightDir * 0.14, t, seed, progress, 2);
              selfShadow = clamp(0.5 + (dLight - field) * 2.4, 0.0, 1.0);
            } else {
              selfShadow = clamp(dot(p, lightDir) * 0.35 + 0.55, 0.0, 1.0);
            }
          } else {
            // LOW : déformation légère sans FBM lourd
            float swirl = sin(p.x * 3.1 + p.y * 2.3 + seed + t * 1.4) * 0.14;
            r = length(p + vec2(swirl, -swirl * 0.6));
            if (r > 1.0) discard;
            float radial = exp(-r * r * 2.6) * (1.0 - smoothstep(0.58, 1.0, r));
            float erode = mix(1.0, 0.55, smoothstep(0.45, 1.0, progress));
            wispDensity = radial * erode;
            selfShadow = clamp(dot(p, lightDir) * 0.4 + 0.5, 0.0, 1.0);
          }

          if (wispDensity <= 0.005) discard;

          // Dégradé interne : cœur dense plus sombre, bords fins plus clairs et diffus
          float thinEdgeLift = mix(0.84, 1.18, 1.0 - clamp(wispDensity * 1.25, 0.0, 1.0));
          float dirAlign = clamp(dot(p, lightDir) * 0.5 + 0.5, 0.0, 1.0);
          float foldLight = mix(selfShadow, dirAlign, 0.35);

          vec3 col = vColor * thinEdgeLift * mix(0.80, 1.16, foldLight);

          // Éclairage par dessous et diffusion sur les bords fins face à la source lumineuse
          float rimScatter = smoothstep(0.22, 0.96, foldLight) * (0.45 + 0.55 * (1.0 - clamp(wispDensity * 1.1, 0.0, 1.0)));
          col += uUnderLightColor * rimScatter * underLightAmt * uUnderLightIntensity * 0.92;

          // Opacité vaporeuse calibrée pour superposer les volutes avec du relief sans saturer
          float lowOpacity = 0.36 * clamp(uIntensity, 0.15, 2.0);
          float outAlpha = clamp(wispDensity * alpha * lowOpacity, 0.0, 0.74);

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

    for (let i = 0; i < this.capacity; i++) {
      this.seeds[i] = Math.random() * 500
      this.colorVariations[i] = Math.random()
      this.resetParticle(i, true)
    }

    this.applyQuality(this.currentQuality)
    this.scene.add(this.mesh)
  }

  private getHalfHeightAtZ(z: number): number {
    return Math.max(1.2, (5.0 - z) * TAN_HALF_FOV)
  }

  private refreshGradientEndpoints(): void {
    // Base sombre (suie / fumée dense) vers sommet plus clair et aérien
    this.darkBaseColor.copy(this.tintColor).multiplyScalar(0.68)
    this.lightMistColor.copy(this.smokeColor).lerp(this.paleMistTarget, 0.32)
  }

  private resolveUnderLightColor(
    explicitHex: string | undefined,
    paletteAccent: THREE.Color
  ): void {
    if (explicitHex) {
      this.underLightColor.set(explicitHex)
      return
    }
    const lum = 0.2126 * paletteAccent.r + 0.7152 * paletteAccent.g + 0.0722 * paletteAccent.b
    if (lum > 0.22) {
      this.underLightColor.copy(paletteAccent)
    } else {
      this.underLightColor.copy(this.fallbackWarmLight)
    }
  }

  private resetParticle(i: number, randomAge = false): void {
    const idx3 = i * 3
    const pz = -9.6 * this.depthFactor + Math.random() * (4.8 * this.depthFactor)
    const halfH = this.getHalfHeightAtZ(pz)
    const halfW = halfH * this.aspectRatio

    // Décaler légèrement l'origine contre le vent pour que le panache cisaillé reste centré
    const sourceCenterX = THREE.MathUtils.clamp(-this.windDrift * 1.35, -halfW * 0.45, halfW * 0.45)
    const baseSpread = (0.75 + this.plumeSpread * 4.2) * (0.65 + 0.5 * this.randomness)
    const bellRandom = Math.random() + Math.random() - 1.0 // Distribution en cloche [-1, 1]
    const baseX = sourceCenterX + bellRandom * baseSpread

    const maxLifeSec = (8.5 + Math.random() * 4.8) / Math.max(0.3, this.dissipationSpeed)
    this.maxLife[i] = maxLifeSec
    const ageProgress = randomAge ? Math.random() : 0
    this.life[i] = ageProgress * maxLifeSec

    let py: number
    let px = baseX
    if (randomAge) {
      py = THREE.MathUtils.lerp(-halfH * 0.96, halfH * 0.98, ageProgress)
      const hNorm = THREE.MathUtils.clamp((py + halfH) / Math.max(0.5, halfH * 2.0), 0, 1)
      // Reconstituer le cisaillement et l'évasement du panache dès l'image initiale
      const shearOffset = this.windDrift * Math.pow(hNorm, 1.45) * (1.1 + 2.1 * this.windShear)
      const turbulentFan = (Math.random() - 0.5) * ageProgress * (1.4 + 2.4 * this.randomness)
      px += shearOffset + turbulentFan
    } else {
      py = -halfH * 0.96 - Math.random() * 0.55
    }

    this.positions[idx3] = px
    this.positions[idx3 + 1] = py
    this.positions[idx3 + 2] = pz

    this.baseUpwardSpeeds[i] = 0.42 + Math.random() * 0.28
    this.velocities[idx3] = (Math.random() - 0.5) * 0.14 * this.randomness
    this.velocities[idx3 + 1] = this.baseUpwardSpeeds[i] * this.speed
    this.velocities[idx3 + 2] = (Math.random() - 0.5) * 0.04

    this.rotations[i] = Math.random() * Math.PI * 2
    this.rotVelocities[i] = (Math.random() - 0.5) * 0.14 * (0.4 + this.randomness)

    // Volutes compactes à la base, s'élargissant ensuite en montant
    const tierRand = Math.random()
    let size = 0
    if (tierRand < 0.42) {
      size = 0.72 + Math.random() * 0.32
    } else if (tierRand < 0.82) {
      size = 1.08 + Math.random() * 0.42
    } else {
      size = 1.52 + Math.random() * 0.48
    }
    this.baseScales[i] = size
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
      this.surgeMultiplier = Math.max(1.0, this.surgeMultiplier - delta * 1.2)
    }

    const hasMouseInteraction =
      Math.abs(interaction.mouseX) > 1e-4 || Math.abs(interaction.mouseY) > 1e-4
    const mouseWorldX = interaction.mouseX * 6.0
    const mouseWorldY = -interaction.mouseY * 4.0
    const lightX = this.lightSourceX * 5.0
    const lightY = this.lightSourceY * 4.2
    const isLow = this.currentQuality === 'LOW'
    const isHigh = this.currentQuality === 'HIGH'
    const eps = 0.14

    // Vent doux modulé par rafales lentes
    const windBase =
      this.windDrift * (0.74 + 0.32 * Math.sin(time * 0.32) + 0.16 * Math.sin(time * 0.81))

    for (let i = 0; i < this.activeCount; i++) {
      const idx3 = i * 3
      const idx4 = i * 4

      this.life[i] += delta
      if (this.life[i] >= this.maxLife[i]) {
        this.resetParticle(i, false)
        continue
      }

      const progress = this.life[i] / this.maxLife[i]
      const px = this.positions[idx3]
      const py = this.positions[idx3 + 1]
      const pz = this.positions[idx3 + 2]
      const seed = this.seeds[i]
      const halfH = this.getHalfHeightAtZ(pz)

      // Mouvement tourbillonnaire de type curl croissant avec l'expansion du panache
      let curlVx = 0
      let curlVy = 0
      const eddyGrowth = 0.38 + 0.78 * progress
      if (!isLow) {
        const sx = px * 0.18
        const sy = py * 0.18
        const st = time * 0.17 + seed * 0.1
        const nTop = simplex3D(sx, sy + eps, st)
        const nBot = simplex3D(sx, sy - eps, st)
        const nRight = simplex3D(sx + eps, sy, st)
        const nLeft = simplex3D(sx - eps, sy, st)
        curlVx = ((nTop - nBot) / (2 * eps)) * 0.4 * (0.4 + this.randomness) * eddyGrowth
        curlVy = -((nRight - nLeft) / (2 * eps)) * 0.24 * (0.4 + this.randomness) * eddyGrowth
      } else {
        curlVx = Math.sin(time * 0.55 + seed + py * 0.32) * 0.24 * this.randomness * eddyGrowth
      }

      // Répulsion douce au passage de la souris uniquement si interaction active
      let repulseX = 0
      let repulseY = 0
      if (!isLow && hasMouseInteraction) {
        const dx = px - mouseWorldX
        const dy = py - mouseWorldY
        const distSq = dx * dx + dy * dy
        if (distSq < 7.0 && distSq > 0.01) {
          const dist = Math.sqrt(distSq)
          const force = (1.0 - dist / 2.65) * 0.85
          repulseX = (dx / dist) * force
          repulseY = (dy / dist) * force
        }
      }

      // Cisaillement du vent croissant avec l'altitude (couche limite au sol -> vent rapide en haut)
      const heightNorm = THREE.MathUtils.clamp((py + halfH) / Math.max(0.5, halfH * 2.0), 0, 1)
      const shearProfile = 0.18 + Math.pow(heightNorm, 1.35) * (0.95 + 1.35 * this.windShear)
      const shearVx = windBase * shearProfile

      // Flottabilité thermique : plus vive à la base chaude, ralentit doucement en refroidissant
      const buoyantFactor = 0.72 + 0.52 * (1.0 - progress)
      const vyBuoyant = this.baseUpwardSpeeds[i] * this.speed * buoyantFactor

      const vx = (this.velocities[idx3] + shearVx + curlVx + repulseX) * this.surgeMultiplier
      const vy = (vyBuoyant + curlVy + repulseY) * this.surgeMultiplier

      this.positions[idx3] += vx * delta * 1.75
      this.positions[idx3 + 1] += vy * delta * 1.75
      this.positions[idx3 + 2] += this.velocities[idx3 + 2] * delta * 1.6

      if (this.positions[idx3 + 1] > halfH + 2.2) {
        this.resetParticle(i, false)
        continue
      }

      // Roulis organique couplé au tourbillon curl et au cisaillement du vent
      const shearSpin = -shearVx * 0.08 + curlVx * 0.14
      this.rotations[i] += (this.rotVelocities[i] + shearSpin) * delta

      // Expansion progressive des volutes puis dissipation vaporeuse
      const expansion = 1.0 + Math.pow(progress, 0.76) * (this.expansionRate * 1.48)

      let lifeFade = 1.0
      if (progress < 0.14) {
        lifeFade = progress / 0.14
      } else if (progress > 0.42) {
        lifeFade = Math.max(0.0, 1.0 - THREE.MathUtils.smoothstep(progress, 0.42, 1.0))
      }

      const depthNorm = THREE.MathUtils.clamp(
        (pz + 9.6 * this.depthFactor) / Math.max(0.2, 4.8 * this.depthFactor),
        0,
        1
      )
      const depthScale = THREE.MathUtils.lerp(0.65, 1.24, depthNorm)
      const depthOpacity = THREE.MathUtils.lerp(0.56, 1.0, depthNorm)

      // Dégradé du sombre (base dense) vers le clair (sommet dilaté et éclairé)
      const gradT = THREE.MathUtils.smoothstep(Math.max(progress, heightNorm * 0.85), 0.05, 0.92)
      const jitterTint = (this.colorVariations[i] - 0.5) * 0.18
      const colorProgress = THREE.MathUtils.clamp(gradT + jitterTint, 0, 1)
      if (colorProgress < 0.45) {
        this.tempColor.copy(this.darkBaseColor).lerp(this.tintColor, colorProgress / 0.45)
      } else if (colorProgress < 0.82) {
        this.tempColor.copy(this.tintColor).lerp(this.smokeColor, (colorProgress - 0.45) / 0.37)
      } else {
        this.tempColor
          .copy(this.smokeColor)
          .lerp(this.lightMistColor, (colorProgress - 0.82) / 0.18)
      }

      // Éclairage par la source lumineuse (fort sous la base du panache quand source en bas)
      const ldx = lightX - this.positions[idx3]
      const ldy = lightY - this.positions[idx3 + 1]
      const lDist = Math.hypot(ldx, ldy) || 1.0
      const dirX = ldx / lDist
      const dirY = ldy / lDist
      const cosR = Math.cos(-this.rotations[i])
      const sinR = Math.sin(-this.rotations[i])
      this.instanceLightInfo[idx3] = dirX * cosR - dirY * sinR
      this.instanceLightInfo[idx3 + 1] = dirX * sinR + dirY * cosR
      this.instanceLightInfo[idx3 + 2] =
        isHigh || !isLow ? THREE.MathUtils.clamp(shearVx * 0.65, -0.85, 0.85) : 0

      const proximity = Math.exp(-lDist * 0.21)
      const underLightAmt = THREE.MathUtils.clamp(proximity * (1.22 - progress * 0.65), 0.0, 1.25)

      this.instanceColors[idx3] = this.tempColor.r * depthOpacity
      this.instanceColors[idx3 + 1] = this.tempColor.g * depthOpacity
      this.instanceColors[idx3 + 2] = this.tempColor.b * depthOpacity

      this.instanceData[idx4] = Math.max(0, Math.min(1, lifeFade * depthOpacity))
      this.instanceData[idx4 + 1] = progress
      this.instanceData[idx4 + 2] = seed
      this.instanceData[idx4 + 3] = underLightAmt

      const scale = this.baseScales[i] * expansion * depthScale
      this.dummy.position.set(
        this.positions[idx3],
        this.positions[idx3 + 1],
        this.positions[idx3 + 2]
      )
      this.dummy.rotation.set(0, 0, this.rotations[i])
      this.dummy.scale.set(scale, scale, scale)
      this.dummy.updateMatrix()

      this.mesh.setMatrixAt(i, this.dummy.matrix)
    }

    for (let i = this.activeCount; i < this.capacity; i++) {
      this.instanceData[i * 4] = 0
      this.dummy.position.set(0, -999, 0)
      this.dummy.scale.set(0, 0, 0)
      this.dummy.updateMatrix()
      this.mesh.setMatrixAt(i, this.dummy.matrix)
    }

    this.mesh.instanceMatrix.needsUpdate = true
    const colorAttr = this.mesh.geometry.getAttribute('aColor') as THREE.InstancedBufferAttribute
    if (colorAttr) colorAttr.needsUpdate = true
    const dataAttr = this.mesh.geometry.getAttribute('aData') as THREE.InstancedBufferAttribute
    if (dataAttr) dataAttr.needsUpdate = true
    const lightAttr = this.mesh.geometry.getAttribute(
      'aLightInfo'
    ) as THREE.InstancedBufferAttribute
    if (lightAttr) lightAttr.needsUpdate = true
  }

  public updateProps(newProps: Partial<SmokeProps>): void {
    let colorsChanged = false
    if (newProps.smokeColor !== undefined) {
      this.smokeColor.set(newProps.smokeColor)
      colorsChanged = true
    }
    if (newProps.tintColor !== undefined) {
      this.tintColor.set(newProps.tintColor)
      colorsChanged = true
    }
    if (colorsChanged) {
      this.refreshGradientEndpoints()
    }

    if (newProps.underLightColor !== undefined) {
      this.underLightColor.set(newProps.underLightColor)
      if (this.material) {
        this.material.uniforms.uUnderLightColor.value.copy(this.underLightColor)
      }
    }
    if (newProps.underLightIntensity !== undefined) {
      this.underLightIntensity = THREE.MathUtils.clamp(newProps.underLightIntensity, 0.0, 1.5)
      if (this.material) {
        this.material.uniforms.uUnderLightIntensity.value = this.underLightIntensity
      }
    }
    if (newProps.lightSourceX !== undefined) this.lightSourceX = newProps.lightSourceX
    if (newProps.lightSourceY !== undefined) this.lightSourceY = newProps.lightSourceY
    if (newProps.windDrift !== undefined) this.windDrift = newProps.windDrift
    if (newProps.plumeSpread !== undefined) {
      this.plumeSpread = THREE.MathUtils.clamp(newProps.plumeSpread, 0.15, 1.0)
    }
    if (newProps.windShear !== undefined) {
      this.windShear = THREE.MathUtils.clamp(newProps.windShear, 0.0, 1.5)
    }

    if (newProps.speed !== undefined) {
      this.speed = newProps.speed
      for (let i = 0; i < this.capacity; i++) {
        this.velocities[i * 3 + 1] = this.baseUpwardSpeeds[i] * this.speed
      }
    }
    if (newProps.depth !== undefined) this.depthFactor = newProps.depth
    if (newProps.intensity !== undefined) {
      this.intensity = newProps.intensity
      if (this.material) this.material.uniforms.uIntensity.value = this.intensity
    }
    if (newProps.randomness !== undefined) this.randomness = newProps.randomness
    if (newProps.expansionRate !== undefined) this.expansionRate = newProps.expansionRate
    if (newProps.dissipationSpeed !== undefined) this.dissipationSpeed = newProps.dissipationSpeed

    if (newProps.density !== undefined) {
      this.density = newProps.density
      this.applyQuality(this.currentQuality)
    }
  }

  private applyQuality(quality: QualityTier): void {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
    const mobileRatio = isMobile ? 0.5 : 1.0

    if (quality === 'HIGH') {
      this.activeCount = Math.min(this.capacity, Math.floor(110 * this.density * mobileRatio))
    } else if (quality === 'MEDIUM') {
      this.activeCount = Math.min(this.capacity, Math.floor(65 * this.density * mobileRatio))
    } else {
      this.activeCount = Math.min(this.capacity, Math.floor(32 * this.density * mobileRatio))
    }

    if (this.mesh) {
      this.mesh.count = this.activeCount
    }
    if (this.material) {
      this.material.uniforms.uQualityLevel.value =
        quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    }
  }

  public onQualityChange(quality: QualityTier): void {
    this.currentQuality = quality
    this.applyQuality(quality)
  }

  public triggerEvent(_event: RareEventTrigger): void {
    this.surgeMultiplier = 1.8
  }

  public triggerIntro(_introType: string, _progress: number): void {
    this.surgeMultiplier = 1.5
  }

  public dispose(): void {
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.material) {
        this.material.dispose()
        this.material = null
      }
      this.mesh = null
    }
  }
}

export const SmokeDefinition: IBrickDefinition<SmokeProps> = {
  type: 'smoke',
  category: 'particles',
  create: (id, props, context) => new SmokeInstance(id, props, context),
}

BrickRegistry.register(SmokeDefinition)
