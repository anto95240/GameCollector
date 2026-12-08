/**
 * src/theme-engine/bricks/particles/SnowBrick.ts
 *
 * Brique de Particules : Flocons de Neige & Tempête Hivernale (Couche 3 : Particles).
 * Chute de flocons sur 3 plans de profondeur réels calés sur le frustum :
 * - arrière-plan lointain : simples points discrets et lents,
 * - plan médian/proche net : cristaux dendritiques à 6 branches aux morphologies variées (réseau 60°)
 *   avec culbute 3D, rotation et scintillement spéculaire couplé à l'inclinaison,
 * - premier plan très proche : gros flocons flous en bokeh optique doux.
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

export interface SnowProps {
  /** Teinte dominante des flocons de neige (défaut: '#f8fafc'). */
  snowColor?: string
  /** Multiplicateur de densité/nombre de flocons (0.2 à 2.5, défaut: 1.0 -> 340 flocons). */
  density?: number
  /** Vitesse moyenne de chute verticale (0.1 à 2.0, défaut: 0.45). */
  speed?: number
  /** Étalement en profondeur Z et parallaxe (0.1 à 1.0, défaut: 0.6). */
  depth?: number
  /** Échelle générale et luminosité des flocons (0.2 à 2.0, défaut: 1.0). */
  intensity?: number
  /** Turbulence aléatoire et dispersion de masse (0.0 à 1.0, défaut: 0.45). */
  randomness?: number
  /** Force de dérive sous le vent latéral (0.0 à 1.5, défaut: 0.25). */
  windStrength?: number
  /** Fréquence d'oscillation pendulaire gauche-droite (0.5 à 3.0, défaut: 1.5). */
  swayFrequency?: number
  /** Intensité du scintillement cristallin spéculaire (0.0 à 1.5, défaut: 0.45). */
  sparkleIntensity?: number
  /** Détail des cristaux hexagonaux sur les flocons proches/nets (0.0 à 1.0, défaut: 0.7). */
  crystalDetail?: number
  /** Vitesse de culbute et basculement 3D des flocons (0.0 à 2.5, défaut: 1.0). */
  tumbleSpeed?: number
}

const TAN_HALF_FOV = Math.tan(THREE.MathUtils.degToRad(25)) // Caméra 50° FOV

export class SnowInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'snow'

  private mesh: THREE.InstancedMesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private capacity: number
  private activeCount: number

  private positions: Float32Array
  private fallSpeedFactors: Float32Array
  private swayAmplitudes: Float32Array
  private swayPhases: Float32Array
  private rotAngles: Float32Array
  private rotSpeeds: Float32Array
  private tumblePhases: Float32Array
  private tumbleRates: Float32Array
  private life: Float32Array
  private maxLife: Float32Array
  private baseScales: Float32Array
  private depthPlanes: Uint8Array // 0 = far points, 1 = mid/near crisp dendrites, 2 = near blurred bokeh
  private crystalWeights: Float32Array
  private seeds: Float32Array
  private instanceColors: Float32Array
  private instanceData: Float32Array // [alpha, seed, dofBlur, crystalAmount]

  private snowColor: THREE.Color
  private density: number
  private speed: number
  private depthFactor: number
  private intensity: number
  private randomness: number
  private windStrength: number
  private swayFrequency: number
  private sparkleIntensity: number
  private crystalDetail: number
  private tumbleSpeed: number
  private currentQuality: QualityTier
  private aspectRatio = 1.77

  private dummy = new THREE.Object3D()
  private surgeMultiplier = 1.0

  constructor(id: string, props: SnowProps = {}, context: BrickContext) {
    this.id = id
    this.scene = context.scene

    this.snowColor = new THREE.Color(props.snowColor ?? '#f8fafc')
    this.density = props.density ?? 1.0
    this.speed = props.speed ?? 0.45
    this.depthFactor = props.depth ?? 0.6
    this.intensity = props.intensity ?? 1.0
    this.randomness = props.randomness ?? 0.45
    this.windStrength = props.windStrength ?? 0.25
    this.swayFrequency = props.swayFrequency ?? 1.5
    this.sparkleIntensity = props.sparkleIntensity ?? 0.45
    this.crystalDetail = props.crystalDetail ?? 0.7
    this.tumbleSpeed = props.tumbleSpeed ?? 1.0
    this.currentQuality = context.quality ?? 'HIGH'

    const res = context.sharedUniforms.uResolution.value
    if (res && res.y > 0) {
      this.aspectRatio = res.x / res.y
    }

    this.capacity = Math.max(360, Math.floor(340 * Math.max(this.density, 2.5)))
    this.activeCount = Math.min(this.capacity, Math.floor(340 * this.density))

    this.positions = new Float32Array(this.capacity * 3)
    this.fallSpeedFactors = new Float32Array(this.capacity)
    this.swayAmplitudes = new Float32Array(this.capacity)
    this.swayPhases = new Float32Array(this.capacity)
    this.rotAngles = new Float32Array(this.capacity)
    this.rotSpeeds = new Float32Array(this.capacity)
    this.tumblePhases = new Float32Array(this.capacity)
    this.tumbleRates = new Float32Array(this.capacity)
    this.life = new Float32Array(this.capacity)
    this.maxLife = new Float32Array(this.capacity)
    this.baseScales = new Float32Array(this.capacity)
    this.depthPlanes = new Uint8Array(this.capacity)
    this.crystalWeights = new Float32Array(this.capacity)
    this.seeds = new Float32Array(this.capacity)
    this.instanceColors = new Float32Array(this.capacity * 3)
    this.instanceData = new Float32Array(this.capacity * 4)

    const geometry = new THREE.PlaneGeometry(1, 1)
    const colorAttr = new THREE.InstancedBufferAttribute(this.instanceColors, 3)
    colorAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aColor', colorAttr)

    const dataAttr = new THREE.InstancedBufferAttribute(this.instanceData, 4)
    dataAttr.setUsage(THREE.DynamicDrawUsage)
    geometry.setAttribute('aData', dataAttr)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uCrystalDetail: { value: this.crystalDetail },
        uQualityLevel: {
          value: this.currentQuality === 'HIGH' ? 2 : this.currentQuality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        attribute vec3 aColor;
        attribute vec4 aData;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec4 vData;

        void main() {
          vUv = uv;
          vColor = aColor;
          vData = aData;
          vec4 mvPosition = modelViewMatrix * instanceMatrix * vec4(position, 1.0);
          gl_Position = projectionMatrix * mvPosition;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uCrystalDetail;
        uniform int uQualityLevel;
        varying vec2 vUv;
        varying vec3 vColor;
        varying vec4 vData;

        // Branche dendritique orientée à 60° (réseau cristallin hexagonal)
        float hexBranch(vec2 q, float x0, float len, float halfW) {
          vec2 d = vec2(q.x - x0, q.y);
          float proj = d.x * 0.5 + d.y * 0.8660254;
          float perp = abs(d.x * 0.8660254 - d.y * 0.5);
          float along = step(0.0, proj) * (1.0 - smoothstep(len * 0.72, len, proj));
          float thickness = halfW * mix(1.0, 0.55, clamp(proj / max(0.001, len), 0.0, 1.0));
          return (1.0 - smoothstep(thickness * 0.45, thickness * 1.6, perp)) * along;
        }

        void main() {
          vec2 p = (vUv - 0.5) * 2.0;
          float alpha = vData.x;
          float seed = vData.y;
          float dofBlur = vData.z;
          float crystalAmount = vData.w * uCrystalDetail;

          if (alpha <= 0.004) discard;

          float r = length(p);
          if (r > 1.0) discard;

          float shapeAlpha = 0.0;

          if (dofBlur > 0.55) {
            // Premier plan flou : bokeh optique doux et crémeux (sans anneau dur)
            float softCore = 1.0 - smoothstep(0.18, 0.96, r);
            float bokehEdge = smoothstep(0.32, 0.68, r) * (1.0 - smoothstep(0.70, 0.99, r));
            shapeAlpha = softCore * 0.58 + bokehEdge * 0.12;
          } else if (crystalAmount <= 0.12) {
            // Flocons lointains (simples points doux) ou petits grains neigeux
            float sharpness = mix(6.8, 3.8, clamp(dofBlur * 2.0, 0.0, 1.0));
            shapeAlpha = exp(-r * r * sharpness) * (1.0 - smoothstep(0.68, 1.0, r));
          } else {
            // Cristaux dendritiques à 6 branches aux formes variées (réseau 60°)
            float angle = atan(p.y, p.x);
            float sector = 1.04719755; // PI / 3
            float a = abs(mod(angle + sector * 0.5, sector) - sector * 0.5);
            vec2 q = vec2(r * cos(a), r * sin(a));
            float hexDist = q.x * 0.8660254 + q.y * 0.5;
            float variant = fract(seed * 0.6180339887);

            float feather = mix(0.018, 0.045, clamp(dofBlur * 2.2, 0.0, 1.0));
            float crystal = 0.0;

            if (uQualityLevel == 0) {
              // LOW : cristal étoilé 6 branches léger avec 1 paire de chevrons
              float spine = (1.0 - smoothstep(0.028, 0.068, q.y)) * (1.0 - smoothstep(0.75, 0.94, q.x));
              float chevron = hexBranch(q, 0.36, 0.28, 0.032);
              float core = 1.0 - smoothstep(0.12, 0.22, hexDist);
              crystal = max(spine, max(chevron * 0.9, core * 0.85));
            } else if (variant < 0.28) {
              // Forme 1 : Dendrite stellaire classique à ramifications multiples (fougère)
              float spineW = mix(0.030, 0.016, r);
              float spine = (1.0 - smoothstep(spineW, spineW + feather, q.y)) * (1.0 - smoothstep(0.80, 0.95, q.x));
              float b1 = hexBranch(q, 0.22, 0.28, 0.024);
              float b2 = hexBranch(q, 0.44, 0.24, 0.021);
              float b3 = uQualityLevel >= 2 ? hexBranch(q, 0.64, 0.14, 0.017) : 0.0;
              float center = (1.0 - smoothstep(0.09, 0.14, hexDist)) * 0.85;
              crystal = clamp(max(spine, max(max(b1, b2), max(b3, center))), 0.0, 1.0);
            } else if (variant < 0.56) {
              // Forme 2 : Cristal à larges branches & plaques hexagonales aux extrémités
              float spine = (1.0 - smoothstep(0.034, 0.034 + feather, q.y)) * (1.0 - smoothstep(0.76, 0.92, q.x));
              float innerRing = (1.0 - smoothstep(0.016, 0.016 + feather, abs(hexDist - 0.23))) * 0.9;
              float centerPlate = (1.0 - smoothstep(0.11, 0.16, hexDist)) * 0.78;
              float b1 = hexBranch(q, 0.34, 0.26, 0.028);
              float b2 = hexBranch(q, 0.56, 0.17, 0.024);
              // Facette diamantée près de la pointe
              vec2 tipD = abs(vec2(q.x - 0.73, q.y));
              float tipPlate = uQualityLevel >= 2
                ? (1.0 - smoothstep(0.08, 0.12, tipD.x * 0.866 + tipD.y * 0.85)) * 0.82
                : 0.0;
              crystal = clamp(max(max(spine, innerRing), max(centerPlate, max(b1, max(b2, tipPlate)))), 0.0, 1.0);
            } else if (variant < 0.80) {
              // Forme 3 : Étoile fine à aiguilles fourchues et pointes acérées
              float spine = (1.0 - smoothstep(0.022, 0.022 + feather, q.y)) * (1.0 - smoothstep(0.84, 0.97, q.x));
              float b1 = hexBranch(q, 0.30, 0.32, 0.019);
              float b2 = hexBranch(q, 0.54, 0.22, 0.018);
              float b3 = uQualityLevel >= 2 ? hexBranch(q, 0.72, 0.11, 0.014) : 0.0;
              float starCore = (1.0 - smoothstep(0.06, 0.12, r)) * 0.95;
              crystal = clamp(max(max(spine, starCore), max(b1, max(b2, b3))), 0.0, 1.0);
            } else {
              // Forme 4 : Rosette hexagonale sectorisée avec pointes dendritiques
              float plate = (1.0 - smoothstep(0.34, 0.39, hexDist)) * 0.62;
              float plateRim = (1.0 - smoothstep(0.02, 0.02 + feather, abs(hexDist - 0.35))) * 0.92;
              float etched = (1.0 - smoothstep(0.018, 0.018 + feather, abs(hexDist - 0.19))) * 0.8;
              float outerArm = (1.0 - smoothstep(0.028, 0.028 + feather, q.y)) * (1.0 - smoothstep(0.78, 0.94, q.x));
              float outerBarb = uQualityLevel >= 2 ? hexBranch(q, 0.52, 0.20, 0.021) : 0.0;
              crystal = clamp(max(max(plate, plateRim), max(etched, max(outerArm, outerBarb))), 0.0, 1.0);
            }

            // Légère lueur douce au cœur du cristal pour un rendu naturel
            float softPoint = exp(-r * r * 5.2) * (1.0 - smoothstep(0.65, 1.0, r));
            shapeAlpha = mix(softPoint, max(crystal, softPoint * 0.32), crystalAmount);
          }

          if (shapeAlpha <= 0.005) discard;
          gl_FragColor = vec4(vColor, clamp(shapeAlpha * alpha, 0.0, 1.0));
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
      this.seeds[i] = Math.random() * 1000
      this.resetParticle(i, true)
    }

    this.applyQuality(this.currentQuality)
    this.scene.add(this.mesh)
  }

  private getHalfHeightAtZ(z: number): number {
    return Math.max(1.2, (5.0 - z) * TAN_HALF_FOV)
  }

  private resetParticle(i: number, randomAge = false): void {
    const idx3 = i * 3

    // 3 plans de profondeur distincts calés sur la perspective réelle :
    // ~40% arrière-plan lointain (simples points fins et lents)
    // ~45% plan médian/proche net (cristaux dendritiques à 6 branches variés + grains nets)
    // ~15% premier plan très proche (flou bokeh large et doux)
    const planeRand = Math.random()
    let plane = 1
    let pz = -5 * this.depthFactor
    let size = 0.16
    let speedFactor = 1.0
    let crystal = 0.0

    if (planeRand < 0.4) {
      plane = 0
      pz = -13.5 * this.depthFactor + Math.random() * (5.0 * this.depthFactor)
      size = 0.055 + Math.random() * 0.045
      speedFactor = 0.52 + Math.random() * 0.25
      crystal = 0.0
    } else if (planeRand < 0.85) {
      plane = 1
      pz = -6.8 * this.depthFactor + Math.random() * (5.2 * this.depthFactor)
      const isDendrite = Math.random() > 0.32
      size = isDendrite ? 0.22 + Math.random() * 0.15 : 0.11 + Math.random() * 0.07
      // Vitesses de chute différentes selon taille/forme et aléatoire
      speedFactor = (isDendrite ? 0.85 : 0.72) + Math.random() * (0.35 + 0.35 * this.randomness)
      crystal = isDendrite ? 0.72 + Math.random() * 0.28 : 0.0
    } else {
      plane = 2
      pz = -0.8 * this.depthFactor + Math.random() * (2.4 * this.depthFactor)
      size = 0.32 + Math.random() * 0.24
      speedFactor = 1.2 + Math.random() * 0.42
      crystal = 0.0 // Premier plan hors-focus -> bokeh doux flouté
    }

    const halfH = this.getHalfHeightAtZ(pz)
    const halfW = halfH * this.aspectRatio * 1.22

    this.positions[idx3] = (Math.random() - 0.5) * halfW * 2.0
    this.positions[idx3 + 1] = randomAge
      ? (Math.random() - 0.5) * halfH * 2.1
      : halfH + 0.3 + Math.random() * (halfH * 0.35)
    this.positions[idx3 + 2] = pz

    this.depthPlanes[i] = plane
    this.baseScales[i] = size
    this.crystalWeights[i] = crystal
    this.fallSpeedFactors[i] = speedFactor

    this.swayAmplitudes[i] = (0.14 + Math.random() * 0.42) * (0.3 + this.randomness)
    this.swayPhases[i] = Math.random() * Math.PI * 2
    this.rotAngles[i] = Math.random() * Math.PI * 2
    this.rotSpeeds[i] = (Math.random() - 0.5) * 0.95
    this.tumblePhases[i] = Math.random() * Math.PI * 2
    this.tumbleRates[i] = 0.75 + Math.random() * 1.15

    const maxLifeSec = 14.0 + Math.random() * 9.0
    this.maxLife[i] = maxLifeSec
    this.life[i] = randomAge ? Math.random() * maxLifeSec : 0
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

    // Rafales de vent progressives non-linéaires
    const windGust =
      this.windStrength * (0.42 + 0.24 * Math.sin(time * 0.35) + 0.14 * Math.sin(time * 0.91 + 0.7))

    const isLow = this.currentQuality === 'LOW'
    const isHigh = this.currentQuality === 'HIGH'
    const eps = 0.15

    for (let i = 0; i < this.activeCount; i++) {
      const idx3 = i * 3
      const idx4 = i * 4

      this.life[i] += delta
      if (this.life[i] >= this.maxLife[i]) {
        this.resetParticle(i, false)
        continue
      }

      const px = this.positions[idx3]
      const py = this.positions[idx3 + 1]
      const pz = this.positions[idx3 + 2]
      const phase = this.swayPhases[i]
      const plane = this.depthPlanes[i]

      // Turbulence de type curl (tourbillons cohérents sans divergence) sur HIGH
      let curlX = 0
      let curlY = 0
      if (isHigh) {
        const s = 0.22
        const t = time * 0.18
        const n1 = simplex3D(px * s, (py + eps) * s, t)
        const n2 = simplex3D(px * s, (py - eps) * s, t)
        const n3 = simplex3D((px + eps) * s, py * s, t)
        const n4 = simplex3D((px - eps) * s, py * s, t)
        const dPsiDy = (n1 - n2) / (2.0 * eps)
        const dPsiDx = (n3 - n4) / (2.0 * eps)
        curlX = dPsiDy * 0.38 * this.randomness
        curlY = -dPsiDx * 0.2 * this.randomness
      } else if (!isLow) {
        const n = simplex3D(px * 0.2, py * 0.2, time * 0.18)
        curlX = n * 0.32 * this.randomness
        curlY = Math.cos(time * 0.9 + phase) * 0.08 * this.randomness
      }

      // Culbute 3D réaliste (pitch & roll aérodynamiques)
      const tRate = this.tumbleRates[i] * this.tumbleSpeed
      const tPhase = this.tumblePhases[i]
      const tiltX = Math.sin(time * tRate * 1.15 + tPhase) * 0.88
      const tiltY = Math.cos(time * tRate * 0.85 + tPhase * 1.37) * 0.84

      // Le basculement aérodynamique couple une glissade latérale réaliste à la chute
      const flutterGlide = Math.sin(tiltY) * 0.18 * (0.5 + this.randomness)
      const sway =
        Math.sin(time * this.swayFrequency + phase) * this.swayAmplitudes[i] + flutterGlide

      let repulseX = 0
      let repulseY = 0
      if (!isLow && hasMouseInteraction) {
        const dx = px - mouseWorldX
        const dy = py - mouseWorldY
        const distSq = dx * dx + dy * dy
        if (distSq < 6.0 && distSq > 0.01) {
          const dist = Math.sqrt(distSq)
          const force = (1.0 - dist / 2.45) * 0.8
          repulseX = (dx / dist) * force
          repulseY = (dy / dist) * force
        }
      }

      const planeParallax = plane === 2 ? 1.38 : plane === 1 ? 1.0 : 0.65
      const fallVy = -this.fallSpeedFactors[i] * this.speed * 0.68

      this.positions[idx3] +=
        (windGust * planeParallax + sway + curlX + repulseX) * delta * 2.0 * this.surgeMultiplier
      this.positions[idx3 + 1] += (fallVy + curlY + repulseY) * delta * 2.0 * this.surgeMultiplier

      const halfH = this.getHalfHeightAtZ(pz)
      const halfW = halfH * this.aspectRatio * 1.25

      if (this.positions[idx3 + 1] < -halfH - 0.6) {
        this.resetParticle(i, false)
        continue
      }
      if (this.positions[idx3] > halfW) this.positions[idx3] = -halfW
      if (this.positions[idx3] < -halfW) this.positions[idx3] = halfW

      this.rotAngles[i] += this.rotSpeeds[i] * (0.4 + 0.6 * this.tumbleSpeed) * delta

      const lifeProgress = this.life[i] / this.maxLife[i]
      let lifeFade = 1.0
      if (lifeProgress < 0.12) {
        lifeFade = lifeProgress / 0.12
      } else if (lifeProgress > 0.85) {
        lifeFade = (1.0 - lifeProgress) / 0.15
      }

      // Profondeur de champ (bokeh doux au premier plan, net au plan médian/proche, discret au loin)
      let dofBlur = 0.08
      let planeAlpha = 0.88
      if (plane === 0) {
        dofBlur = 0.25
        planeAlpha = 0.48
      } else if (plane === 2) {
        dofBlur = 0.86
        planeAlpha = 0.34
      }

      // Scintillement cristallin couplé à la normale du cristal qui culbute face à la lumière
      const faceFacing = Math.abs(Math.cos(tiltX) * Math.cos(tiltY))
      const glintPeak = Math.pow(Math.max(0, Math.sin(time * 2.4 + phase * 5.3) * faceFacing), 10.0)
      const sparkleBoost = 1.0 + glintPeak * this.sparkleIntensity * (plane === 1 ? 1.45 : 0.35)

      const finalAlpha = Math.min(
        1.0,
        planeAlpha * lifeFade * Math.min(1.4, 0.55 + 0.45 * this.intensity)
      )

      this.instanceColors[idx3] = Math.min(1.8, this.snowColor.r * sparkleBoost)
      this.instanceColors[idx3 + 1] = Math.min(1.8, this.snowColor.g * sparkleBoost)
      this.instanceColors[idx3 + 2] = Math.min(1.8, this.snowColor.b * sparkleBoost)

      this.instanceData[idx4] = finalAlpha
      this.instanceData[idx4 + 1] = this.seeds[i]
      this.instanceData[idx4 + 2] = dofBlur
      this.instanceData[idx4 + 3] = this.crystalWeights[i]

      const depthScale = THREE.MathUtils.mapLinear(pz, -13.5 * this.depthFactor, 2.5, 0.72, 1.32)
      const scale =
        this.baseScales[i] *
        Math.min(1.4, 0.55 + 0.45 * this.intensity) *
        depthScale *
        this.surgeMultiplier

      this.dummy.position.set(
        this.positions[idx3],
        this.positions[idx3 + 1],
        this.positions[idx3 + 2]
      )
      // Culbute 3D pour les cristaux nets ; rotation simple sur points lointains / bokeh
      if (plane === 1 && !isLow) {
        this.dummy.rotation.set(tiltX, tiltY, this.rotAngles[i])
      } else {
        this.dummy.rotation.set(0, 0, this.rotAngles[i])
      }
      this.dummy.scale.set(scale, scale, scale)
      this.dummy.updateMatrix()

      this.mesh.setMatrixAt(i, this.dummy.matrix)
    }

    this.mesh.count = this.activeCount
    this.mesh.instanceMatrix.needsUpdate = true
    const colorAttr = this.mesh.geometry.getAttribute('aColor') as THREE.InstancedBufferAttribute
    const dataAttr = this.mesh.geometry.getAttribute('aData') as THREE.InstancedBufferAttribute
    colorAttr.needsUpdate = true
    dataAttr.needsUpdate = true
  }

  public updateProps(newProps: Partial<SnowProps>): void {
    if (newProps.snowColor !== undefined) {
      this.snowColor.set(newProps.snowColor)
    }
    if (newProps.speed !== undefined) this.speed = newProps.speed
    if (newProps.depth !== undefined) this.depthFactor = newProps.depth
    if (newProps.intensity !== undefined) this.intensity = newProps.intensity
    if (newProps.randomness !== undefined) this.randomness = newProps.randomness
    if (newProps.windStrength !== undefined) this.windStrength = newProps.windStrength
    if (newProps.swayFrequency !== undefined) this.swayFrequency = newProps.swayFrequency
    if (newProps.sparkleIntensity !== undefined) this.sparkleIntensity = newProps.sparkleIntensity
    if (newProps.tumbleSpeed !== undefined) this.tumbleSpeed = newProps.tumbleSpeed
    if (newProps.crystalDetail !== undefined) {
      this.crystalDetail = newProps.crystalDetail
      if (this.material) {
        this.material.uniforms.uCrystalDetail.value = this.crystalDetail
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
      this.activeCount = Math.min(this.capacity, Math.floor(340 * this.density * mobileRatio))
    } else if (quality === 'MEDIUM') {
      this.activeCount = Math.min(this.capacity, Math.floor(180 * this.density * mobileRatio))
    } else {
      this.activeCount = Math.min(this.capacity, Math.floor(90 * this.density * mobileRatio))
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
    this.surgeMultiplier = 2.2
  }

  public triggerIntro(_introType: string, _progress: number): void {
    this.surgeMultiplier = 1.8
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

export const SnowDefinition: IBrickDefinition<SnowProps> = {
  type: 'snow',
  category: 'particles',
  create: (id, props, context) => new SnowInstance(id, props, context),
}

BrickRegistry.register(SnowDefinition)
