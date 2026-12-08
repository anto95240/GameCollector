/**
 * src/theme-engine/bricks/particles/BubblesBrick.ts
 *
 * Brique de Particules : Bulles Aquatiques & Neige Marine (Couche 3 : Particles).
 * Bulles translucides sous-marines à paroi fine Fresnel, irisation subtile et
 * reflet spéculaire brillant orienté vers la source lumineuse.
 * Montée par flottabilité par défaut (`buoyancy: 1.0`, de -1 à 1 ; avec une valeur
 * négative, descente lente de type neige marine en eau profonde), vitesse non-linéaire
 * dépendant de la taille (poussée d'Archimède vs traînée), balancement latéral
 * hydrodynamique sans rotation du reflet, dilatation hydrostatique en montée,
 * et parallaxe verticale discrète au défilement de la page (`scrollY`).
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
import { simplex2D } from '../../utils/noise'
import { BrickRegistry } from '../registry'

export interface BubblesProps {
  /** Teinte du corps et du liseré irisé de la bulle (défaut: '#38bdf8'). */
  bubbleColor?: string
  /** Multiplicateur de densité/nombre de bulles (0.2 à 2.5, défaut: 1.0 -> 95 bulles). */
  density?: number
  /** Vitesse verticale de référence (0.1 à 2.0, défaut: 0.5). */
  speed?: number
  /** Étalement en profondeur Z et parallaxe (0.1 à 1.0, défaut: 0.5). */
  depth?: number
  /** Netteté et brillance du reflet spéculaire (0.2 à 2.0, défaut: 1.0). */
  intensity?: number
  /** Variabilité des rayons et asymétrie (0.0 à 1.0, défaut: 0.4). */
  randomness?: number
  /** Amplitude du balancement latéral hydrodynamique (0.1 à 1.5, défaut: 0.4). */
  wobbleAmount?: number
  /** Taux de dilatation pendant l'ascension (0.5 à 2.0, défaut: 1.25). */
  expansionRate?: number
  /** Flottabilité verticale (-1.0 à 1.0, défaut: 1.0 = montée ; < 0 = descente lente type neige marine). */
  buoyancy?: number
}

const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(25)) // Caméra 50° FOV

export class BubblesInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'bubbles'

  private mesh: THREE.InstancedMesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private capacity: number
  private activeCount: number

  private positions: Float32Array
  private anchorX: Float32Array
  private velocities: Float32Array
  private speedJitters: Float32Array
  private wobbleFrequencies: Float32Array
  private wobblePhases: Float32Array
  private sizeNorms: Float32Array
  private baseScales: Float32Array
  private seeds: Float32Array
  private instanceData: Float32Array // [alpha, sizeNorm, wobbleTilt, seed]

  private bubbleColor: THREE.Color
  private density: number
  private speed: number
  private depthFactor: number
  private intensity: number
  private randomness: number
  private wobbleAmount: number
  private expansionRate: number
  private buoyancy: number
  private currentQuality: QualityTier
  private aspectRatio = 1.77
  private lastScrollY = 0
  private hasScrollBaseline = false

  private dummy = new THREE.Object3D()
  private surgeMultiplier = 1.0

  constructor(id: string, props: BubblesProps = {}, context: BrickContext) {
    this.id = id
    this.scene = context.scene

    this.bubbleColor = new THREE.Color(props.bubbleColor ?? '#38bdf8')
    this.density = props.density ?? 1.0
    this.speed = props.speed ?? 0.5
    this.depthFactor = props.depth ?? 0.5
    this.intensity = props.intensity ?? 1.0
    this.randomness = props.randomness ?? 0.4
    this.wobbleAmount = props.wobbleAmount ?? 0.4
    this.expansionRate = props.expansionRate ?? 1.25
    this.buoyancy = THREE.MathUtils.clamp(props.buoyancy ?? 1.0, -1.0, 1.0)
    this.currentQuality = context.quality ?? 'HIGH'

    const res = context.sharedUniforms.uResolution.value
    if (res && res.y > 0) {
      this.aspectRatio = res.x / res.y
    }

    this.capacity = Math.max(120, Math.floor(95 * Math.max(this.density, 2.5)))
    this.activeCount = Math.min(this.capacity, Math.floor(95 * this.density))

    this.positions = new Float32Array(this.capacity * 3)
    this.anchorX = new Float32Array(this.capacity)
    this.velocities = new Float32Array(this.capacity * 3)
    this.speedJitters = new Float32Array(this.capacity)
    this.wobbleFrequencies = new Float32Array(this.capacity)
    this.wobblePhases = new Float32Array(this.capacity)
    this.sizeNorms = new Float32Array(this.capacity)
    this.baseScales = new Float32Array(this.capacity)
    this.seeds = new Float32Array(this.capacity)
    this.instanceData = new Float32Array(this.capacity * 4)

    const geometry = new THREE.PlaneGeometry(1, 1)
    const dataAttr = new THREE.InstancedBufferAttribute(this.instanceData, 4)
    dataAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aData', dataAttr)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uBubbleColor: { value: this.bubbleColor },
        uIntensity: { value: this.intensity },
        uBuoyancy: { value: this.buoyancy },
        uTime: context.sharedUniforms.uTime,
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
        uniform vec3 uBubbleColor;
        uniform float uIntensity;
        uniform float uBuoyancy;
        uniform float uTime;
        uniform int uQualityLevel;

        varying vec2 vUv;
        varying vec4 vData;

        void main() {
          float alpha = vData.x;
          if (alpha <= 0.004) discard;

          float sizeNorm = vData.y;
          float wobbleTilt = vData.z;
          float seed = vData.w;

          vec2 p = (vUv - 0.5) * 2.0;
          float marineSnowFactor = smoothstep(0.0, -0.35, uBuoyancy);

          // Déformation hydrodynamique aplatie des grosses bulles en montée (HIGH)
          if (uQualityLevel >= 2 && uBuoyancy >= 0.0) {
            float oblate = 1.0 + 0.095 * sizeNorm * clamp(uBuoyancy, 0.0, 1.0);
            float breath = 1.0 + 0.025 * sin(uTime * 4.2 + seed) * sizeNorm;
            p.y *= oblate * breath;
            p.x /= breath;
            p.x += p.y * wobbleTilt * 0.09;
          }

          // Forme légèrement irrégulière de flocons organiques en mode neige marine (HIGH / MEDIUM)
          float r = length(p);
          if (marineSnowFactor > 0.02 && uQualityLevel >= 1) {
            float ang = atan(p.y, p.x);
            float flakeJag = 1.0 + (0.14 * sin(ang * 3.0 + seed) + 0.08 * cos(ang * 5.0 - seed * 1.7)) * marineSnowFactor;
            r *= flakeJag;
          }
          if (r > 1.0) discard;

          // Paroi fine et nette par loi de Fresnel (centre quasi transparent par réflexion interne totale)
          float outerFade = 1.0 - smoothstep(0.89, 1.0, r);
          float fresnelSharp = pow(clamp(r, 0.0, 1.0), 4.2) * outerFade;
          float innerGlow = smoothstep(0.45, 0.91, r) * outerFade * 0.18;

          // En mode neige marine (buoyancy < 0), la paroi laisse place à un flocon doux et laiteux
          float snowBody = (1.0 - smoothstep(0.12, 0.95, r)) * (0.34 + 0.14 * smoothstep(0.0, 0.5, 1.0 - r));
          float bubbleFill = 0.025 * (1.0 - smoothstep(0.15, 0.92, r));
          float bodyFill = mix(bubbleFill, snowBody, marineSnowFactor);
          float rimWeight = mix(1.0, 0.18, marineSnowFactor);

          vec3 rimColor = mix(uBubbleColor, vec3(0.92, 0.98, 1.0), 0.55);
          vec3 snowColor = mix(vec3(0.84, 0.91, 0.98), uBubbleColor, 0.25);

          // Irisation chromatique subtile sur la paroi (HIGH)
          if (uQualityLevel >= 2 && marineSnowFactor < 0.95) {
            float angle = atan(p.y, p.x);
            float ripple = 1.0 + 0.018 * sin(angle * 2.0 + uTime * 3.5 + seed) * sizeNorm;
            float rIri = r * ripple;
            vec3 iridescent = 0.5 + 0.5 * cos(angle * 2.0 + rIri * 5.4 + seed + vec3(0.0, 2.09, 4.18));
            rimColor = mix(rimColor, iridescent, 0.26 * (1.0 - marineSnowFactor));
          }

          // Reflet spéculaire brillant principal (haut-gauche) verrouillé sur la source de lumière
          vec2 specCenter = vec2(-0.37, 0.43);
          vec2 dSpec = p - specCenter;
          vec2 tangent = normalize(vec2(-specCenter.y, specCenter.x));
          vec2 normalDir = normalize(specCenter);
          float along = dot(dSpec, tangent);
          float across = dot(dSpec, normalDir);
          float specArc = exp(-(along * along * 13.0 + across * across * 72.0));
          float specPinpoint = exp(-dot(p - vec2(-0.33, 0.41), p - vec2(-0.33, 0.41)) * 96.0);

          // Reflet secondaire opposé (bas-droite, caustique réfractée) sur HIGH & MEDIUM
          float specBounce = 0.0;
          if (uQualityLevel >= 1) {
            vec2 bouncePos = p - vec2(0.39, -0.43);
            specBounce = exp(-dot(bouncePos, bouncePos) * 34.0) * 0.34;
          }

          float specStrength = clamp(0.72 + 0.58 * uIntensity, 0.25, 2.3) * mix(1.0, 0.24, marineSnowFactor);
          float totalSpec = (specArc * 0.78 + specPinpoint * 1.02 + specBounce) * specStrength * outerFade;

          vec3 baseTone = mix(rimColor, snowColor, marineSnowFactor);
          vec3 col = baseTone * ((fresnelSharp * 1.22 + innerGlow) * rimWeight + bodyFill) + vec3(1.0) * totalSpec;
          float outAlpha = clamp(((fresnelSharp * 0.90 + innerGlow) * rimWeight + bodyFill + totalSpec * 0.95) * alpha, 0.0, 1.0);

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

    for (let i = 0; i < this.capacity; i++) {
      this.seeds[i] = Math.random() * 500
      this.resetParticle(i, true)
    }

    this.applyQuality(this.currentQuality)
    this.scene.add(this.mesh)
  }

  private getHalfHeightAtZ(z: number): number {
    return Math.max(1.2, (5.0 - z) * TAN_HALF_FOV)
  }

  private computeVerticalSpeed(sizeNorm: number, rising: boolean, speedJitter: number): number {
    const absBuoy = Math.abs(this.buoyancy)
    const buoyancyScale = 0.14 + 0.86 * absBuoy
    // Vitesse non-linéaire selon la taille : micro-bulles lentes, grosses bulles nettement plus rapides
    const sizeSpeedFactor = rising ? 0.28 + Math.pow(sizeNorm, 0.78) * 1.35 : 0.36 + sizeNorm * 0.52
    return (rising ? 0.62 : -0.25) * this.speed * buoyancyScale * sizeSpeedFactor * speedJitter
  }

  private resetParticle(i: number, randomY = false): void {
    const idx3 = i * 3
    const rising = this.buoyancy >= 0

    const pz = -9.8 * this.depthFactor + Math.random() * (5.2 * this.depthFactor)
    const halfH = this.getHalfHeightAtZ(pz)
    const halfW = halfH * this.aspectRatio * 1.12

    // ~35 % des bulles montent en colonnes lâches (filets de bulles), 65 % réparties dans l'eau
    const streamCenters = [-0.55, -0.12, 0.28, 0.62]
    let startX: number
    if (rising && i % 3 === 0) {
      const col = streamCenters[i % streamCenters.length] * halfW
      startX = col + (Math.random() - 0.5) * (0.9 + this.randomness * 1.1)
    } else {
      startX = (Math.random() - 0.5) * halfW * 2.0
    }

    this.anchorX[i] = startX
    this.positions[idx3] = startX
    if (randomY) {
      this.positions[idx3 + 1] = (Math.random() - 0.5) * halfH * 2.05
    } else if (rising) {
      this.positions[idx3 + 1] = -halfH - 0.35 - Math.random() * 0.95
    } else {
      this.positions[idx3 + 1] = halfH + 0.35 + Math.random() * 0.95
    }
    this.positions[idx3 + 2] = pz

    // Distribution naturelle : beaucoup de micro-bulles, moins de grandes bulles
    const sizeNorm = Math.pow(Math.random(), 2.0)
    this.sizeNorms[i] = sizeNorm
    const minScale = 0.065
    const maxScale = 0.34 + this.randomness * 0.13
    this.baseScales[i] = THREE.MathUtils.lerp(minScale, maxScale, sizeNorm)

    const speedJitter = 0.82 + Math.random() * 0.36
    this.speedJitters[i] = speedJitter

    this.velocities[idx3] = (Math.random() - 0.5) * 0.06 * this.randomness
    this.velocities[idx3 + 1] = this.computeVerticalSpeed(sizeNorm, rising, speedJitter)
    this.velocities[idx3 + 2] = 0

    this.wobbleFrequencies[i] = (1.15 + Math.random() * 1.35) * (0.85 + this.randomness * 0.4)
    this.wobblePhases[i] = Math.random() * Math.PI * 2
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
      this.surgeMultiplier = Math.max(1.0, this.surgeMultiplier - delta * 1.5)
    }

    const hasMouseInteraction =
      Math.abs(interaction.mouseX) > 1e-4 || Math.abs(interaction.mouseY) > 1e-4
    const mouseWorldX = interaction.mouseX * 6.0
    const mouseWorldY = -interaction.mouseY * 4.0

    // Défilement vertical de page : quand l'utilisateur descend (scrollY augmente),
    // la scène sous-marine glisse doucement vers le haut proportionnellement à la profondeur
    if (!this.hasScrollBaseline) {
      this.lastScrollY = interaction.scrollY
      this.hasScrollBaseline = true
    }
    const scrollDelta = interaction.scrollY - this.lastScrollY
    this.lastScrollY = interaction.scrollY

    const rising = this.buoyancy >= 0
    const isLow = this.currentQuality === 'LOW'
    const isHigh = this.currentQuality === 'HIGH'

    for (let i = 0; i < this.activeCount; i++) {
      const idx3 = i * 3
      const idx4 = i * 4
      const sizeNorm = this.sizeNorms[i]
      const pz = this.positions[idx3 + 2]
      const py = this.positions[idx3 + 1]
      const halfH = this.getHalfHeightAtZ(pz)
      const halfW = halfH * this.aspectRatio * 1.15

      const wobbleNoise = isLow ? 0 : simplex2D(py * 0.35 + this.wobblePhases[i], time * 0.35)

      // Balancement latéral hydrodynamique : plus marqué sur les grosses bulles en montée,
      // plus lent et dérivant en mode neige marine (buoyancy < 0)
      const swayScale = rising
        ? (0.18 + 0.82 * sizeNorm) * this.wobbleAmount
        : (0.22 + 0.35 * sizeNorm) * this.wobbleAmount * 0.65
      const phaseAngle =
        time * this.wobbleFrequencies[i] * (rising ? 1.0 : 0.45) +
        this.wobblePhases[i] +
        wobbleNoise * 1.25
      const harmonic = isLow ? 0 : 0.24 * Math.sin(phaseAngle * 1.85 + this.seeds[i])
      const lateralOffset = (Math.sin(phaseAngle) + harmonic) * swayScale * 0.6
      const zSwayOffset = isHigh && rising ? Math.cos(phaseAngle) * swayScale * 0.2 : 0
      const wobbleTilt = Math.cos(phaseAngle) * swayScale

      // Répulsion interactive uniquement quand l'interaction souris est active
      let repulseX = 0
      let repulseY = 0
      if (!isLow && hasMouseInteraction) {
        const dx = this.positions[idx3] - mouseWorldX
        const dy = py - mouseWorldY
        const distSq = dx * dx + dy * dy
        if (distSq < 5.5 && distSq > 0.01) {
          const dist = Math.sqrt(distSq)
          const force = (1.0 - dist / 2.35) * 1.15
          repulseX = (dx / dist) * force
          repulseY = (dy / dist) * force
        }
      }

      const depthNorm = THREE.MathUtils.clamp(
        (pz + 9.8 * this.depthFactor) / Math.max(0.2, 5.2 * this.depthFactor),
        0,
        1
      )
      const scrollShiftY = scrollDelta * (0.45 + 0.95 * depthNorm) * (0.4 + this.depthFactor)

      const driftNoise = isHigh ? wobbleNoise * 0.14 * this.randomness : 0
      this.anchorX[i] +=
        (this.velocities[idx3] + driftNoise + repulseX) * delta * 1.8 * this.surgeMultiplier
      this.positions[idx3] = this.anchorX[i] + lateralOffset
      this.positions[idx3 + 1] +=
        (this.velocities[idx3 + 1] + repulseY) * delta * 1.8 * this.surgeMultiplier + scrollShiftY

      // Recyclage aux bornes réelles du frustum selon le sens de flottabilité
      if (rising && this.positions[idx3 + 1] > halfH + 0.55) {
        this.resetParticle(i, false)
        continue
      }
      if (!rising && this.positions[idx3 + 1] < -halfH - 0.55) {
        this.resetParticle(i, false)
        continue
      }
      // Si l'utilisateur défile rapidement dans le sens opposé, recycler proprement aussi
      if (rising && this.positions[idx3 + 1] < -halfH - 1.6) {
        this.positions[idx3 + 1] = halfH + 0.3
      } else if (!rising && this.positions[idx3 + 1] > halfH + 1.6) {
        this.positions[idx3 + 1] = -halfH - 0.3
      }

      if (this.anchorX[i] > halfW + 0.6) this.anchorX[i] = -halfW - 0.6
      if (this.anchorX[i] < -halfW - 0.6) this.anchorX[i] = halfW + 0.6

      // Dilatation hydrostatique uniquement en montée ; fondu doux aux bords haut/bas du frustum
      const heightNorm = THREE.MathUtils.clamp(
        (this.positions[idx3 + 1] + halfH) / Math.max(0.5, halfH * 2.0),
        0,
        1
      )
      const expansion = rising ? 1.0 + heightNorm * (this.expansionRate - 1.0) : 1.0

      const edgeFadeBottom = THREE.MathUtils.smoothstep(
        this.positions[idx3 + 1],
        -halfH - 0.25,
        -halfH * 0.72
      )
      const edgeFadeTop =
        1.0 - THREE.MathUtils.smoothstep(this.positions[idx3 + 1], halfH * 0.72, halfH + 0.25)
      const boundaryAlpha = edgeFadeBottom * edgeFadeTop

      const depthScale = THREE.MathUtils.lerp(0.62, 1.28, depthNorm)
      const depthOpacity = THREE.MathUtils.lerp(0.55, 1.0, depthNorm)

      const scale =
        this.baseScales[i] * expansion * depthScale * (1.0 + (this.surgeMultiplier - 1.0) * 0.16)

      this.instanceData[idx4] = Math.min(
        1.0,
        boundaryAlpha * depthOpacity * (0.74 + 0.26 * Math.min(this.intensity, 1.5))
      )
      this.instanceData[idx4 + 1] = sizeNorm
      this.instanceData[idx4 + 2] = wobbleTilt
      this.instanceData[idx4 + 3] = this.seeds[i]

      this.dummy.position.set(this.positions[idx3], this.positions[idx3 + 1], pz + zSwayOffset)
      // Aucune rotation du quad : le reflet spéculaire reste aligné sur la source de lumière
      this.dummy.rotation.set(0, 0, 0)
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
    const dataAttr = this.mesh.geometry.getAttribute('aData') as THREE.InstancedBufferAttribute
    if (dataAttr) dataAttr.needsUpdate = true
  }

  public updateProps(newProps: Partial<BubblesProps>): void {
    if (newProps.bubbleColor !== undefined) {
      this.bubbleColor.set(newProps.bubbleColor)
      if (this.material) {
        this.material.uniforms.uBubbleColor.value.copy(this.bubbleColor)
      }
    }
    if (newProps.speed !== undefined) {
      this.speed = newProps.speed
      const rising = this.buoyancy >= 0
      for (let i = 0; i < this.capacity; i++) {
        this.velocities[i * 3 + 1] = this.computeVerticalSpeed(
          this.sizeNorms[i],
          rising,
          this.speedJitters[i]
        )
      }
    }
    if (newProps.depth !== undefined) this.depthFactor = newProps.depth
    if (newProps.intensity !== undefined) {
      this.intensity = newProps.intensity
      if (this.material) {
        this.material.uniforms.uIntensity.value = this.intensity
      }
    }
    if (newProps.randomness !== undefined) this.randomness = newProps.randomness
    if (newProps.wobbleAmount !== undefined) this.wobbleAmount = newProps.wobbleAmount
    if (newProps.expansionRate !== undefined) this.expansionRate = newProps.expansionRate

    if (newProps.buoyancy !== undefined) {
      const nextBuoyancy = THREE.MathUtils.clamp(newProps.buoyancy, -1.0, 1.0)
      const nextRising = nextBuoyancy >= 0
      this.buoyancy = nextBuoyancy
      if (this.material) {
        this.material.uniforms.uBuoyancy.value = this.buoyancy
      }
      for (let i = 0; i < this.capacity; i++) {
        this.velocities[i * 3 + 1] = this.computeVerticalSpeed(
          this.sizeNorms[i],
          nextRising,
          this.speedJitters[i]
        )
      }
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
      this.activeCount = Math.min(this.capacity, Math.floor(95 * this.density * mobileRatio))
    } else if (quality === 'MEDIUM') {
      this.activeCount = Math.min(this.capacity, Math.floor(52 * this.density * mobileRatio))
    } else {
      this.activeCount = Math.min(this.capacity, Math.floor(24 * this.density * mobileRatio))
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

export const BubblesDefinition: IBrickDefinition<BubblesProps> = {
  type: 'bubbles',
  category: 'particles',
  create: (id, props, context) => new BubblesInstance(id, props, context),
}

BrickRegistry.register(BubblesDefinition)
