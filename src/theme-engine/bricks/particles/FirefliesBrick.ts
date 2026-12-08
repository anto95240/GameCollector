/**
 * src/theme-engine/bricks/particles/FirefliesBrick.ts
 *
 * Brique de Particules : Lucioles Nocturnes & Bioluminescence (Couche 3 : Particles).
 * Petits insectes nocturnes à lueur jaune-vert chaude entourée d'un halo doux :
 * éclats brefs (~0.5 s) suivis de plusieurs secondes d'obscurité complète avec des phases
 * individuelles asynchrones, rares synchronisations temporaires de petits groupes locaux,
 * vol lent et sinueux près du sol et de la lisière des arbres (avec léger sursaut
 * ascendant pendant l'éclair), et rendu ShaderMaterial GPU sans allocation par frame.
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

export interface FirefliesProps {
  /** Teinte de la couronne bioluminescente jaune-vert chaude (défaut: '#a3e635'). */
  glowColor?: string
  /** Teinte du cœur lumineux de la luciole (défaut: '#fef08a'). */
  coreColor?: string
  /** Multiplicateur de densité/nombre de lucioles (0.2 à 2.5, défaut: 1.0 -> 45 lucioles). */
  density?: number
  /** Vitesse et vivacité de vol (0.1 à 2.0, défaut: 0.35). */
  speed?: number
  /** Étalement en profondeur Z et parallaxe (0.1 à 1.0, défaut: 0.45). */
  depth?: number
  /** Éclat lumineux de crête (0.2 à 2.0, défaut: 1.3). */
  intensity?: number
  /** Imprévisibilité des virages et trajectoires (0.0 à 1.0, défaut: 0.55). */
  randomness?: number
  /** Fréquence du rythme biologique de pulsation (0.5 à 3.0, défaut: 1.4). */
  pulseFrequency?: number
  /** Fraction du cycle modulant la durée relative des éclats (0.15 à 0.8, défaut: 0.35). */
  pulseDutyCycle?: number
  /** Concentration près du sol et de la lisière des arbres (0.0 = uniforme, 1.0 = ras du sol/lisière, défaut: 0.78). */
  groundBias?: number
  /** Probabilité / fréquence des rares synchronisations de petits groupes (0.0 à 1.0, défaut: 0.35). */
  syncChance?: number
}

const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(25)) // Caméra 50° FOV

export class FirefliesInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'fireflies'

  private mesh: THREE.InstancedMesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private capacity: number
  private activeCount: number

  private positions: Float32Array
  private velocities: Float32Array
  private preferredY: Float32Array
  private homeX: Float32Array
  private pulseOffsets: Float32Array
  private pulsePeriods: Float32Array
  private baseScales: Float32Array
  private seeds: Float32Array
  private syncClusters: Int8Array
  private instanceData: Float32Array // [pulseIntensity, depthAlpha, dofSoftness, flashNorm]

  private glowColor: THREE.Color
  private coreColor: THREE.Color
  private density: number
  private speed: number
  private depthFactor: number
  private intensity: number
  private randomness: number
  private pulseFrequency: number
  private pulseDutyCycle: number
  private groundBias: number
  private syncChance: number
  private currentQuality: QualityTier
  private aspectRatio = 1.77

  private dummy = new THREE.Object3D()
  private surgeMultiplier = 1.0

  constructor(id: string, props: FirefliesProps = {}, context: BrickContext) {
    this.id = id
    this.scene = context.scene

    this.glowColor = new THREE.Color(props.glowColor ?? '#a3e635')
    this.coreColor = new THREE.Color(props.coreColor ?? '#fef08a')
    this.density = props.density ?? 1.0
    this.speed = props.speed ?? 0.35
    this.depthFactor = props.depth ?? 0.45
    this.intensity = props.intensity ?? 1.3
    this.randomness = props.randomness ?? 0.55
    this.pulseFrequency = props.pulseFrequency ?? 1.4
    this.pulseDutyCycle = THREE.MathUtils.clamp(props.pulseDutyCycle ?? 0.35, 0.15, 0.8)
    this.groundBias = THREE.MathUtils.clamp(props.groundBias ?? 0.78, 0.0, 1.0)
    this.syncChance = THREE.MathUtils.clamp(props.syncChance ?? 0.35, 0.0, 1.0)
    this.currentQuality = context.quality ?? 'HIGH'

    const res = context.sharedUniforms.uResolution.value
    if (res && res.y > 0) {
      this.aspectRatio = res.x / res.y
    }

    this.capacity = Math.max(60, Math.floor(45 * Math.max(this.density, 2.5)))
    this.activeCount = Math.min(this.capacity, Math.floor(45 * this.density))

    this.positions = new Float32Array(this.capacity * 3)
    this.velocities = new Float32Array(this.capacity * 3)
    this.preferredY = new Float32Array(this.capacity)
    this.homeX = new Float32Array(this.capacity)
    this.pulseOffsets = new Float32Array(this.capacity)
    this.pulsePeriods = new Float32Array(this.capacity)
    this.baseScales = new Float32Array(this.capacity)
    this.seeds = new Float32Array(this.capacity)
    this.syncClusters = new Int8Array(this.capacity)
    this.instanceData = new Float32Array(this.capacity * 4)

    const geometry = new THREE.PlaneGeometry(1, 1)
    const dataAttr = new THREE.InstancedBufferAttribute(this.instanceData, 4)
    dataAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aData', dataAttr)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uGlowColor: { value: this.glowColor },
        uCoreColor: { value: this.coreColor },
        uQualityLevel: {
          value: this.currentQuality === 'HIGH' ? 2 : this.currentQuality === 'MEDIUM' ? 1 : 0,
        },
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
        uniform vec3 uGlowColor;
        uniform vec3 uCoreColor;
        uniform int uQualityLevel;
        varying vec2 vUv;
        varying vec4 vData;

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float pulse = vData.x;
          float depthAlpha = vData.y;
          float dofSoftness = vData.z;
          float flashNorm = vData.w;

          if (pulse <= 0.005 || depthAlpha <= 0.004) discard;

          float r = length(p);
          if (r > 1.0) discard;

          // Les lucioles très proches du premier plan ont un halo légèrement plus doux (profondeur de champ)
          float sharpness = mix(1.0, 0.48, dofSoftness);

          // Cœur bioluminescent net + couronne jaune-vert chaude + halo atmosphérique doux
          // Strictement proportionnels à pulse : obscurité complète entre les éclats
          float core = exp(-r * r * (42.0 * sharpness)) * pulse;
          float innerGlow = exp(-r * r * (10.5 * sharpness)) * pulse * 0.72;
          float softHalo = exp(-r * r * (3.2 * sharpness)) * (1.0 - smoothstep(0.60, 1.0, r)) * pulse * 0.44;

          // Légère dérive thermique : plus doré/chaud au sommet de l'éclair, plus jaune-vert en extinction
          float coreMix = clamp(core * 1.15 + innerGlow * 0.35 + flashNorm * 0.20, 0.0, 1.0);
          vec3 warmOuter = mix(uGlowColor, vec3(0.84, 0.94, 0.30), 0.25);
          vec3 col = mix(warmOuter, uCoreColor, coreMix);

          float energy = (core * 1.2 + innerGlow + softHalo) * depthAlpha;
          if (uQualityLevel == 0) {
            energy = (core + innerGlow * 0.85) * depthAlpha;
          }

          if (energy <= 0.003) discard;
          gl_FragColor = vec4(col * energy, clamp(energy, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      blending: THREE.AdditiveBlending,
      side: THREE.DoubleSide,
    })

    this.mesh = new THREE.InstancedMesh(geometry, this.material, this.capacity)
    this.mesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.mesh.frustumCulled = false

    const clusterAnchorX = [-0.45, 0.05, 0.48]

    for (let i = 0; i < this.capacity; i++) {
      const idx3 = i * 3
      const pz = -9.2 * this.depthFactor + Math.random() * (6.8 * this.depthFactor)
      const halfH = this.getHalfHeightAtZ(pz)
      const halfW = halfH * this.aspectRatio * 1.08

      // Quelques petits groupes locaux (5 individus par grappe) pour de rares synchronisations
      const clusterId = i < 15 ? Math.floor(i / 5) : -1
      this.syncClusters[i] = clusterId

      let px: number
      if (clusterId >= 0) {
        const anchor = clusterAnchorX[clusterId] * halfW
        px = anchor + (Math.random() - 0.5) * halfW * 0.38
      } else {
        px = (Math.random() - 0.5) * halfW * 2.0
      }

      const prefY = this.computePreferredY(halfH, clusterId >= 0)
      this.preferredY[i] = prefY
      this.homeX[i] = px

      this.positions[idx3] = px
      this.positions[idx3 + 1] = prefY + (Math.random() - 0.5) * (halfH * 0.28)
      this.positions[idx3 + 2] = pz

      this.velocities[idx3] = (Math.random() - 0.5) * 0.14
      this.velocities[idx3 + 1] = (Math.random() - 0.5) * 0.1
      this.velocities[idx3 + 2] = (Math.random() - 0.5) * 0.04

      // Phases et longues périodes individuelles (plusieurs secondes d'obscurité entre éclats)
      this.pulseOffsets[i] = Math.random()
      this.pulsePeriods[i] = 3.8 + Math.random() * 4.4
      this.baseScales[i] = 0.12 + Math.random() * 0.11
      this.seeds[i] = Math.random() * 1000
    }

    this.applyQuality(this.currentQuality)
    this.scene.add(this.mesh)
  }

  private getHalfHeightAtZ(z: number): number {
    return Math.max(1.2, (5.0 - z) * TAN_HALF_FOV)
  }

  private computePreferredY(halfH: number, isClusterMember: boolean): number {
    const uniformY = (Math.random() - 0.5) * halfH * 1.65

    // Distribution naturelle près du sol (herbes basses) et à hauteur de lisière des arbres
    let biasedY: number
    if (isClusterMember) {
      // Les petits groupes se tiennent près du sol et de la lisière basse
      biasedY = -halfH * (0.28 + Math.random() * 0.52)
    } else {
      const band = Math.random()
      if (band < 0.64) {
        // Près du sol / sous-bois bas
        biasedY = -halfH * (0.25 + Math.pow(Math.random(), 0.75) * 0.65)
      } else if (band < 0.92) {
        // Lisière des arbres (mi-hauteur basse à médiane)
        biasedY = -halfH * 0.25 + Math.random() * (halfH * 0.52)
      } else {
        // Rares individus montant vers la cime
        biasedY = halfH * (0.27 + Math.random() * 0.35)
      }
    }

    return THREE.MathUtils.lerp(uniformY, biasedY, this.groundBias)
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

    const isLow = this.currentQuality === 'LOW'
    const smoothLerp = 1.0 - Math.exp(-delta * 2.4)
    const freqScale = Math.max(0.35, this.pulseFrequency / 1.4)

    // Évaluation d'une rare synchronisation locale de petit groupe (~4.5 s toutes les ~14 s)
    let activeSyncCluster = -1
    let syncEnvelope = 0.0
    let groupSyncFlash = 0.0

    if (!isLow && this.syncChance > 0.01) {
      const syncSlotDuration = 14.0
      const slotIdx = Math.floor(time / syncSlotDuration)
      const slotTime = time - slotIdx * syncSlotDuration
      const slotHash =
        Math.sin((slotIdx + 1) * 78.233 + 13.7) * 43758.5453 -
        Math.floor(Math.sin((slotIdx + 1) * 78.233 + 13.7) * 43758.5453)

      // Premier créneau rare centré vers t ≈ 8.8..13.2 s si syncChance >= 0.25, puis stochastique
      const shouldSync = slotIdx === 0 ? this.syncChance >= 0.25 : slotHash < this.syncChance
      if (shouldSync && slotTime >= 8.5 && slotTime <= 13.2) {
        const localT = slotTime - 8.5
        const fadeIn = THREE.MathUtils.smoothstep(localT, 0.0, 0.7)
        const fadeOut = 1.0 - THREE.MathUtils.smoothstep(localT, 3.8, 4.7)
        syncEnvelope = fadeIn * fadeOut
        activeSyncCluster = slotIdx % 3
      }
    }

    for (let i = 0; i < this.activeCount; i++) {
      const idx3 = i * 3
      const idx4 = i * 4
      const seed = this.seeds[i]
      const pz = this.positions[idx3 + 2]
      const halfH = this.getHalfHeightAtZ(pz)
      const halfW = halfH * this.aspectRatio * 1.12

      // Cycle d'éclat biologique : ~0.5 s d'éclat doux suivi de plusieurs secondes d'obscurité
      const period = this.pulsePeriods[i] / freqScale
      const targetFlashSec = ((0.48 + (seed % 0.16)) * (this.pulseDutyCycle / 0.35)) / freqScale
      const effectiveDuty = THREE.MathUtils.clamp(targetFlashSec / period, 0.04, 0.78)
      const cyclePos = (((time / period + this.pulseOffsets[i]) % 1.0) + 1.0) % 1.0

      let flash = 0.0
      if (cyclePos < effectiveDuty) {
        const u = cyclePos / effectiveDuty
        const rise = THREE.MathUtils.smoothstep(u, 0.0, 0.22)
        const decay = Math.pow(Math.max(0.0, 1.0 - (u - 0.18) / 0.82), 2.15)
        flash = u < 0.18 ? rise : rise * decay
      }

      // Rare synchronisation temporaire d'un petit groupe de 4-5 lucioles voisines
      if (syncEnvelope > 0.005 && this.syncClusters[i] === activeSyncCluster) {
        const groupPeriod = 1.85 / freqScale
        const jitter = ((seed % 1.0) - 0.5) * 0.07
        const groupPos = ((((time + jitter) / groupPeriod) % 1.0) + 1.0) % 1.0
        const groupDuty = THREE.MathUtils.clamp(
          (0.52 / groupPeriod) * (this.pulseDutyCycle / 0.35),
          0.12,
          0.65
        )
        groupSyncFlash = 0.0
        if (groupPos < groupDuty) {
          const gu = groupPos / groupDuty
          const gRise = THREE.MathUtils.smoothstep(gu, 0.0, 0.22)
          const gDecay = Math.pow(Math.max(0.0, 1.0 - (gu - 0.18) / 0.82), 2.1)
          groupSyncFlash = gu < 0.18 ? gRise : gRise * gDecay
        }
        flash = THREE.MathUtils.lerp(flash, groupSyncFlash, syncEnvelope * 0.88)
      }

      // Vol lent et sinueux avec alternance de surplace et léger sursaut ascendant pendant l'éclair
      const hoverWave =
        0.25 +
        0.75 * (0.5 + 0.5 * Math.sin(time * 0.36 + seed * 1.7) * Math.cos(time * 0.21 - seed))
      let targetVx = 0
      let targetVy = 0
      let targetVz = 0

      if (!isLow) {
        const t = time * 0.22 * this.speed
        targetVx =
          simplex3D(t + seed, seed * 0.5, this.positions[idx3 + 1] * 0.18) *
          0.95 *
          this.randomness *
          hoverWave
        targetVy =
          simplex3D(seed + 11.0, t + seed, this.positions[idx3] * 0.18) *
          0.72 *
          this.randomness *
          hoverWave
        targetVz = simplex3D(0, seed + 23.0, t * 0.7) * 0.3 * this.randomness
      } else {
        const t = time * 0.38 * this.speed
        targetVx = Math.sin(t + seed) * 0.65 * this.randomness
        targetVy = Math.cos(t * 0.79 + seed * 1.4) * 0.45 * this.randomness
      }

      // Rappel doux vers l'altitude naturelle (ras du sol / lisière des arbres) + léger élan ascendant durant le flash
      const prefRestoring = (this.preferredY[i] - this.positions[idx3 + 1]) * 0.28
      const flashSwoopY = flash * 0.26 * Math.max(0.25, this.speed)
      targetVy += prefRestoring + flashSwoopY

      // Rappel très léger vers sa zone horizontale si c'est un membre de petit groupe local
      if (this.syncClusters[i] >= 0) {
        targetVx += (this.homeX[i] - this.positions[idx3]) * 0.12
      }

      // Curiosité / évitement envers la souris uniquement si interaction souris active
      if (!isLow && hasMouseInteraction) {
        const dx = mouseWorldX - this.positions[idx3]
        const dy = mouseWorldY - this.positions[idx3 + 1]
        const distSq = dx * dx + dy * dy
        if (distSq > 1.44 && distSq < 32.0) {
          const dist = Math.sqrt(distSq)
          targetVx += (dx / dist) * 0.28
          targetVy += (dy / dist) * 0.28
        } else if (distSq <= 1.44 && distSq > 0.0025) {
          const dist = Math.sqrt(distSq)
          targetVx -= (dx / dist) * 0.55
          targetVy -= (dy / dist) * 0.55
        }
      }

      // Lissage inertiel de la vitesse -> virages fluides et courbes sinueuses
      this.velocities[idx3] += (targetVx - this.velocities[idx3]) * smoothLerp
      this.velocities[idx3 + 1] += (targetVy - this.velocities[idx3 + 1]) * smoothLerp
      this.velocities[idx3 + 2] += (targetVz - this.velocities[idx3 + 2]) * smoothLerp

      const speedFactor = 0.65 + 0.75 * this.speed
      this.positions[idx3] += this.velocities[idx3] * delta * speedFactor
      this.positions[idx3 + 1] += this.velocities[idx3 + 1] * delta * speedFactor
      this.positions[idx3 + 2] += this.velocities[idx3 + 2] * delta * 0.8

      // Confinement souple dans le frustum visible
      if (this.positions[idx3] > halfW) this.positions[idx3] = -halfW
      if (this.positions[idx3] < -halfW) this.positions[idx3] = halfW
      if (this.positions[idx3 + 1] > halfH * 0.96) {
        this.positions[idx3 + 1] = halfH * 0.96
        this.velocities[idx3 + 1] *= -0.4
      }
      if (this.positions[idx3 + 1] < -halfH * 0.95) {
        this.positions[idx3 + 1] = -halfH * 0.95
        this.velocities[idx3 + 1] *= -0.4
      }

      const intensityScale = 0.7 + 0.35 * this.intensity
      const pulseIntensity = Math.min(
        1.5,
        flash * intensityScale * (1.0 + (this.surgeMultiplier - 1.0) * 0.25)
      )

      const minZ = -9.2 * this.depthFactor
      const maxZ = -2.4 * this.depthFactor
      const depthNorm = THREE.MathUtils.clamp((pz - minZ) / Math.max(0.2, maxZ - minZ), 0, 1)
      const depthFactor = THREE.MathUtils.lerp(0.62, 1.24, depthNorm)
      const depthAlpha = THREE.MathUtils.lerp(0.5, 1.0, depthNorm)
      const dofSoftness = THREE.MathUtils.smoothstep(depthNorm, 0.72, 1.0)

      this.instanceData[idx4] = pulseIntensity
      this.instanceData[idx4 + 1] = depthAlpha
      this.instanceData[idx4 + 2] = dofSoftness
      this.instanceData[idx4 + 3] = flash

      const scale =
        this.baseScales[i] *
        (0.68 + 0.52 * flash) *
        Math.min(1.35, 0.7 + 0.3 * this.intensity) *
        depthFactor *
        (1.0 + dofSoftness * 0.42)

      this.dummy.position.set(this.positions[idx3], this.positions[idx3 + 1], pz)
      this.dummy.scale.set(scale, scale, scale)
      this.dummy.updateMatrix()

      this.mesh.setMatrixAt(i, this.dummy.matrix)
    }

    this.mesh.count = this.activeCount
    this.mesh.instanceMatrix.needsUpdate = true
    const dataAttr = this.mesh.geometry.getAttribute('aData') as THREE.InstancedBufferAttribute
    dataAttr.needsUpdate = true
  }

  public updateProps(newProps: Partial<FirefliesProps>): void {
    if (newProps.glowColor !== undefined) this.glowColor.set(newProps.glowColor)
    if (newProps.coreColor !== undefined) this.coreColor.set(newProps.coreColor)
    if (newProps.speed !== undefined) this.speed = newProps.speed
    if (newProps.depth !== undefined) this.depthFactor = newProps.depth
    if (newProps.intensity !== undefined) this.intensity = newProps.intensity
    if (newProps.randomness !== undefined) this.randomness = newProps.randomness
    if (newProps.pulseFrequency !== undefined) this.pulseFrequency = newProps.pulseFrequency
    if (newProps.pulseDutyCycle !== undefined) {
      this.pulseDutyCycle = THREE.MathUtils.clamp(newProps.pulseDutyCycle, 0.15, 0.8)
    }
    if (newProps.groundBias !== undefined) {
      this.groundBias = THREE.MathUtils.clamp(newProps.groundBias, 0.0, 1.0)
      for (let i = 0; i < this.capacity; i++) {
        const halfH = this.getHalfHeightAtZ(this.positions[i * 3 + 2])
        this.preferredY[i] = this.computePreferredY(halfH, this.syncClusters[i] >= 0)
      }
    }
    if (newProps.syncChance !== undefined) {
      this.syncChance = THREE.MathUtils.clamp(newProps.syncChance, 0.0, 1.0)
    }

    if (newProps.density !== undefined) {
      this.density = newProps.density
      this.applyQuality(this.currentQuality)
    }
  }

  private applyQuality(quality: QualityTier): void {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
    const mobileRatio = isMobile ? 0.4 : 1.0

    if (quality === 'HIGH') {
      this.activeCount = Math.min(this.capacity, Math.floor(45 * this.density * mobileRatio))
    } else if (quality === 'MEDIUM') {
      this.activeCount = Math.min(this.capacity, Math.floor(27 * this.density * mobileRatio))
    } else {
      this.activeCount = Math.min(this.capacity, Math.floor(14 * this.density * mobileRatio))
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
  }
}

export const FirefliesDefinition: IBrickDefinition<FirefliesProps> = {
  type: 'fireflies',
  category: 'particles',
  create: (id, props, context) => new FirefliesInstance(id, props, context),
}

BrickRegistry.register(FirefliesDefinition)
