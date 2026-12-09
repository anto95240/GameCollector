/**
 * src/theme-engine/bricks/special/LineConstellationBrick.ts
 *
 * Brique Spéciale : Voûte Céleste & Constellations (Couche : Spéciaux).
 * Simulation astronomique réaliste du ciel nocturne :
 * - Distribution de magnitudes réaliste (loi de puissance : peu d'étoiles brillantes,
 *   beaucoup d'étoiles faibles ponctuelles et fines)
 * - Couleurs spectrales fidèles selon la température de surface (O/B blanc-bleu, A blanc pur,
 *   F/G blanc-crème, K/M or-orange)
 * - Scintillement atmosphérique irrégulier multi-harmonique (plus marqué sur les étoiles faibles)
 * - Rotation céleste lente et rigide de toute la voûte autour d'un pôle (arcs de cercle)
 * - Lignes fines et discrètes reliant des étoiles proches (effilées avant les cœurs stellaires)
 * - Préréglages de constellations reconnaissables : 'ursa_major' (Grand Chariot + Polaire, défaut),
 *   'orion', 'cassiopeia', ou 'free' (astérismes procéduraux)
 * - Fond fixe par défaut (zéro réaction souris lorsque interaction.mouse == 0)
 * - Zéro allocation Garbage Collector par frame, 3 paliers de qualité (HIGH, MEDIUM, LOW).
 */

import * as THREE from 'three'

import type {
  BrickContext,
  IBrickDefinition,
  IBrickInstance,
  InteractionState,
  QualityTier,
} from '../../types'
import { BrickRegistry } from '../registry'

export type ConstellationPreset = 'ursa_major' | 'orion' | 'cassiopeia' | 'free'

/**
 * Paramètres typés et documentés pour la brique Constellation de Lignes.
 */
export interface LineConstellationProps {
  /** Couleur de teinte optionnelle des étoiles (défaut #00f0ff ou uPaletteAccent). */
  nodeColor?: string
  /** Couleur des lignes fines de constellation (défaut #38bdf8 ou uPaletteSecondary). */
  lineColor?: string
  /** Couleur des reflets / impulsions discrètes le long des lignes (défaut #ffffff). */
  pulseColor?: string
  /** Densité et nombre d'étoiles visibles dans le ciel (0.4 à 2.5, défaut 1.0). */
  density?: number
  /** Vitesse de rotation céleste lente autour du pôle (0.05 à 1.5, défaut 0.25). */
  speed?: number
  /** Amplitude de profondeur Z et parallaxe optionnelle (0.0 à 1.0, défaut 0.4). */
  depth?: number
  /** Radiance et éclat lumineux des étoiles et lignes (0.2 à 2.5, défaut 1.0). */
  intensity?: number
  /** Dispersion aléatoire des étoiles de fond et de leur scintillement (0.0 à 1.0, défaut 0.35). */
  randomness?: number
  /** Distance maximale d'interconnexion entre étoiles proches (1.5 à 5.0, défaut 2.8). */
  connectDistance?: number
  /** Taille relative des étoiles (0.4 à 2.5, défaut 1.0). */
  nodeSize?: number
  /** Vitesse des légers reflets lumineux sur les lignes en HIGH (0.5 à 4.0, défaut 1.5). */
  pulseSpeed?: number
  /** Vitesse du scintillement atmosphérique irrégulier (0.0 à 3.0, défaut 1.2). */
  twinkleSpeed?: number
  /** Ampleur du halo lumineux autour des étoiles brillantes (0.0 à 2.0, défaut 1.0). */
  haloStrength?: number
  /** Amplitude de la parallaxe souris/scroll lorsque le thème l'active (0.0 à 2.0, défaut 1.0). */
  parallaxStrength?: number
  /** Préréglage de constellation reconnaissable ('ursa_major' défaut, 'orion', 'cassiopeia', 'free'). */
  preset?: ConstellationPreset
  /** Position horizontale du pôle céleste de rotation (-0.5 à 0.5, défaut -0.22). */
  poleOffsetX?: number
  /** Position verticale du pôle céleste de rotation (-0.5 à 0.5, défaut 0.08). */
  poleOffsetY?: number
  /** Fidélité des couleurs spectrales de température (0.0 = teinte nodeColor pure, 1.0 = spectre réel, défaut 0.86). */
  starTemperatureMix?: number
}

interface PresetStar {
  /** Coordonnées locales par rapport au pôle céleste (unités scène). */
  x: number
  y: number
  /** Magnitude normalisée (0.0 faible .. 1.0 très brillante). */
  mag: number
  /** Indice spectral (0.0 = O/B blanc-bleu, 0.32 = A blanc, 0.58 = F/G crème, 0.85 = K or, 1.0 = M orange). */
  temp: number
}

interface PresetDefinition {
  stars: PresetStar[]
  edges: [number, number][]
}

const CONSTELLATION_PRESETS: Record<Exclude<ConstellationPreset, 'free'>, PresetDefinition> = {
  // Le Grand Chariot (Grande Ourse) + Étoile Polaire exactement au pôle de rotation (0, 0).
  // L'axe Merak -> Dubhe pointe géométriquement vers l'Étoile Polaire comme dans le vrai ciel boréal.
  ursa_major: {
    stars: [
      { x: 0.0, y: 0.0, mag: 0.8, temp: 0.58 }, // 0: Polaris (F7 blanc-crème)
      { x: 1.28, y: -0.58, mag: 0.92, temp: 0.86 }, // 1: Dubhe (K0 géante or-orange)
      { x: 1.78, y: -0.82, mag: 0.78, temp: 0.28 }, // 2: Merak (A1 blanc-bleu)
      { x: 2.36, y: -0.5, mag: 0.75, temp: 0.3 }, // 3: Phecda (A0 blanc)
      { x: 2.02, y: -0.04, mag: 0.56, temp: 0.34 }, // 4: Megrez (A3 plus faible)
      { x: 2.48, y: 0.3, mag: 0.94, temp: 0.26 }, // 5: Alioth (A1 très brillante)
      { x: 2.94, y: 0.56, mag: 0.82, temp: 0.28 }, // 6: Mizar (A2 blanche)
      { x: 3.48, y: 0.36, mag: 0.88, temp: 0.1 }, // 7: Alkaid (B3 blanc-bleu)
    ],
    edges: [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 1],
      [4, 5],
      [5, 6],
      [6, 7],
    ],
  },
  // Orion : sablier reconnaissable + ceinture de 3 étoiles alignées + épée
  // Bételgeuse orange-rouge chaleureuse vs Rigel blanc-bleu éclatant.
  orion: {
    stars: [
      { x: 0.0, y: 0.0, mag: 0.66, temp: 0.56 }, // 0: repère polaire discret
      { x: 1.32, y: 0.48, mag: 1.0, temp: 0.98 }, // 1: Bételgeuse (M1 orange-rouge)
      { x: 2.06, y: 0.8, mag: 0.56, temp: 0.08 }, // 2: Meissa (O8 blanc-bleu)
      { x: 2.72, y: 0.36, mag: 0.84, temp: 0.12 }, // 3: Bellatrix (B2 blanc-bleu)
      { x: 1.86, y: -0.44, mag: 0.85, temp: 0.06 }, // 4: Alnitak (ceinture)
      { x: 2.12, y: -0.36, mag: 0.89, temp: 0.08 }, // 5: Alnilam (ceinture centre)
      { x: 2.38, y: -0.28, mag: 0.76, temp: 0.06 }, // 6: Mintaka (ceinture)
      { x: 1.54, y: -1.36, mag: 0.78, temp: 0.1 }, // 7: Saiph (B0.5 blanc-bleu)
      { x: 2.88, y: -1.28, mag: 1.0, temp: 0.14 }, // 8: Rigel (B8 blanc-bleu brillant)
      { x: 2.02, y: -0.84, mag: 0.54, temp: 0.16 }, // 9: Épée d'Orion
    ],
    edges: [
      [1, 2],
      [2, 3],
      [1, 4],
      [3, 6],
      [4, 5],
      [5, 6],
      [4, 7],
      [6, 8],
      [7, 8],
      [5, 9],
    ],
  },
  // Cassiopée : le « W » emblématique en orbite autour de la Polaire
  cassiopeia: {
    stars: [
      { x: 0.0, y: 0.0, mag: 0.78, temp: 0.58 }, // 0: Polaris
      { x: 1.25, y: -0.22, mag: 0.8, temp: 0.48 }, // 1: Caph (F2 blanc-crème)
      { x: 1.88, y: -0.82, mag: 0.92, temp: 0.88 }, // 2: Schedar (K0 orange)
      { x: 2.52, y: -0.3, mag: 0.9, temp: 0.08 }, // 3: Gamma Cas (B0 blanc-bleu)
      { x: 3.12, y: -0.78, mag: 0.76, temp: 0.34 }, // 4: Ruchbah (A5 blanc)
      { x: 3.8, y: -0.16, mag: 0.68, temp: 0.12 }, // 5: Segin (B3 blanc-bleu)
    ],
    edges: [
      [1, 2],
      [2, 3],
      [3, 4],
      [4, 5],
    ],
  },
}

const MAX_NODES = 260
const MAX_LINES = 180

interface ConstellationEdge {
  a: number
  b: number
  isHero: boolean
  weight: number
  phase: number
}

interface CandidateEdge {
  a: number
  b: number
  dist: number
  score: number
}

function createSeededRng(seed: number): () => number {
  let state = seed >>> 0
  return () => {
    state = (state * 1664525 + 1013904223) >>> 0
    return state / 4294967296
  }
}

export class LineConstellationInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'line_constellation'

  private scene: THREE.Scene
  private props: LineConstellationProps
  private quality: QualityTier = 'HIGH'

  // Three.js objets
  private nodesMesh: THREE.InstancedMesh | null = null
  private nodeMaterial: THREE.ShaderMaterial | null = null
  private linesSegments: THREE.LineSegments | null = null
  private linesGeometry: THREE.BufferGeometry | null = null
  private linesMaterial: THREE.ShaderMaterial | null = null

  // Buffers pré-alloués pour zéro allocation en RAF
  // Coordonnées locales dans le référentiel tournant centré sur le pôle céleste
  private localPositions = new Float32Array(MAX_NODES * 3)
  private renderPositions = new Float32Array(MAX_NODES * 3)
  private nodeSeeds = new Float32Array(MAX_NODES)
  private nodeMags = new Float32Array(MAX_NODES)
  private nodeTemps = new Float32Array(MAX_NODES)
  private nodeDepthNorms = new Float32Array(MAX_NODES)

  private linePositionsBuffer = new Float32Array(MAX_LINES * 2 * 3)
  private lineColorsBuffer = new Float32Array(MAX_LINES * 2 * 4)
  private lineMetaBuffer = new Float32Array(MAX_LINES * 2 * 2) // [t (0..1), phase]

  private seedAttr: THREE.InstancedBufferAttribute | null = null
  private depthAttr: THREE.InstancedBufferAttribute | null = null
  private magAttr: THREE.InstancedBufferAttribute | null = null
  private tempAttr: THREE.InstancedBufferAttribute | null = null

  private edges: ConstellationEdge[] = []
  private heroStarCount = 0

  private dummy = new THREE.Object3D()
  private nodeColorObj = new THREE.Color('#00f0ff')
  private lineColorObj = new THREE.Color('#38bdf8')
  private pulseColorObj = new THREE.Color('#ffffff')

  private activeNodeCount = 210
  private activeBgLineLimit = 44
  private rotationAngle = 0

  constructor(id: string, props: LineConstellationProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene
    this.quality = context.quality

    this.configureCountsForQuality()

    if (props.nodeColor) this.nodeColorObj.set(props.nodeColor)
    if (props.lineColor) this.lineColorObj.set(props.lineColor)
    if (props.pulseColor) this.pulseColorObj.set(props.pulseColor)

    this.buildSkyCatalog()
    this.initMeshes(context)
  }

  private configureCountsForQuality(): void {
    const isMobile = typeof window !== 'undefined' && window.innerWidth < 768
    const density = Math.min(2.5, Math.max(0.4, this.props.density ?? 1.0))

    if (isMobile || this.quality === 'LOW') {
      this.activeNodeCount = Math.min(MAX_NODES, Math.max(32, Math.floor(72 * density)))
      this.activeBgLineLimit = 14
    } else if (this.quality === 'MEDIUM') {
      this.activeNodeCount = Math.min(MAX_NODES, Math.max(60, Math.floor(135 * density)))
      this.activeBgLineLimit = 28
    } else {
      this.activeNodeCount = Math.min(MAX_NODES, Math.max(90, Math.floor(210 * density)))
      this.activeBgLineLimit = 48
    }
  }

  /**
   * Génère la voûte étoilée : préréglage reconnaissable + champ profond à distribution
   * réaliste de magnitudes (beaucoup de faibles, peu de brillantes) et températures spectrales,
   * puis calcule les liaisons fines clairsemées.
   */
  private buildSkyCatalog(): void {
    const preset: ConstellationPreset = this.props.preset ?? 'ursa_major'
    const depthAmp = this.props.depth ?? 0.4
    const randomness = this.props.randomness ?? 0.35
    const rng = createSeededRng(20261209 + Math.floor(randomness * 1000))

    this.edges.length = 0
    let cursor = 0

    // 1. Étoiles du préréglage reconnaissable (si actif)
    if (preset !== 'free') {
      const def = CONSTELLATION_PRESETS[preset]
      for (let i = 0; i < def.stars.length && cursor < MAX_NODES; i++) {
        const st = def.stars[i]
        const idx = cursor * 3
        this.localPositions[idx] = st.x
        this.localPositions[idx + 1] = st.y
        // Les étoiles de la constellation principale sont légèrement à l'avant-plan de la voûte
        const hz = (rng() - 0.35) * 1.4 * depthAmp - 0.35
        this.localPositions[idx + 2] = hz
        this.nodeSeeds[cursor] = rng() * 100.0
        this.nodeMags[cursor] = st.mag
        this.nodeTemps[cursor] = st.temp
        this.nodeDepthNorms[cursor] = 0.78 + 0.22 * st.mag
        cursor++
      }
      this.heroStarCount = cursor

      for (let e = 0; e < def.edges.length && this.edges.length < MAX_LINES; e++) {
        const [a, b] = def.edges[e]
        if (a < this.heroStarCount && b < this.heroStarCount) {
          this.edges.push({
            a,
            b,
            isHero: true,
            weight: 1.0,
            phase: (e * 0.27) % 1.0,
          })
        }
      }
    } else {
      this.heroStarCount = 0
    }

    // 2. Étoiles de la voûte profonde en disque polaire large (couvre tout l'écran pendant 360° de rotation)
    const maxRadius = 7.8
    for (let i = cursor; i < MAX_NODES; i++) {
      const idx = i * 3
      // Distribution uniforme en surface sur le disque polaire (r = sqrt(u) * R)
      const r = Math.sqrt(0.015 + rng() * 0.985) * maxRadius
      const theta = rng() * Math.PI * 2.0

      const lx = Math.cos(theta) * r
      const ly = Math.sin(theta) * r
      const lz = (rng() - 0.5) * 4.8 * depthAmp - 0.9

      this.localPositions[idx] = lx
      this.localPositions[idx + 1] = ly
      this.localPositions[idx + 2] = lz

      this.nodeSeeds[i] = rng() * 100.0

      // Loi de puissance astronomique réaliste : très peu d'étoiles brillantes, grande majorité de faibles
      const uMag = rng()
      let mag: number
      if (uMag > 0.945) {
        // ~5.5 % : étoiles brillantes (2e magnitude)
        mag = 0.66 + rng() * 0.28
      } else if (uMag > 0.76) {
        // ~18.5 % : étoiles intermédiaires (3e-4e magnitude)
        mag = 0.3 + rng() * 0.34
      } else {
        // ~76 % : étoiles faibles ponctuelles (5e-6e magnitude)
        mag = 0.05 + Math.pow(rng(), 1.7) * 0.24
      }
      this.nodeMags[i] = mag

      // Répartition spectrale réaliste (O/B bleu-blanc, A blanc, F/G crème, K/M or-orange)
      const tRoll = rng()
      let temp: number
      if (tRoll < 0.2) {
        temp = rng() * 0.2 // O/B bleu-blanc
      } else if (tRoll < 0.5) {
        temp = 0.2 + rng() * 0.26 // A blanc pur
      } else if (tRoll < 0.76) {
        temp = 0.46 + rng() * 0.26 // F/G blanc-jaune
      } else {
        temp = 0.72 + rng() * 0.28 // K/M doré à orange
      }
      this.nodeTemps[i] = temp
      this.nodeDepthNorms[i] = Math.min(1.0, Math.max(0.0, (lz + 3.2) / 5.4))
    }

    // 3. Liaisons fines et discrètes entre étoiles proches (astérismes clairsemés, degré max 2)
    this.rebuildBackgroundEdges()

    if (this.seedAttr) this.seedAttr.needsUpdate = true
    if (this.magAttr) this.magAttr.needsUpdate = true
    if (this.tempAttr) this.tempAttr.needsUpdate = true
    if (this.depthAttr) this.depthAttr.needsUpdate = true
  }

  private rebuildBackgroundEdges(): void {
    // Conserve uniquement les arêtes de la constellation préréglée
    const heroEdges = this.edges.filter((e) => e.isHero)
    this.edges = heroEdges

    const preset: ConstellationPreset = this.props.preset ?? 'ursa_major'
    const connectDist = Math.max(0.8, (this.props.connectDistance ?? 2.8) * 0.62)
    const maxDistSq = connectDist * connectDist
    const minDistSq = 0.28 * 0.28
    const count = this.activeNodeCount

    // Sélectionne uniquement les étoiles assez brillantes pour tracer des lignes discrètes
    const magThreshold = preset === 'free' ? 0.32 : 0.4
    const degree = new Uint8Array(count)

    const candidates: CandidateEdge[] = []

    for (let i = this.heroStarCount; i < count; i++) {
      if (this.nodeMags[i] < magThreshold) continue
      const i3 = i * 3
      const xi = this.localPositions[i3]
      const yi = this.localPositions[i3 + 1]

      for (let j = i + 1; j < count; j++) {
        if (this.nodeMags[j] < magThreshold) continue
        const j3 = j * 3
        const dx = xi - this.localPositions[j3]
        const dy = yi - this.localPositions[j3 + 1]
        const dSq = dx * dx + dy * dy
        if (dSq < minDistSq || dSq > maxDistSq) continue

        // Évite de relier des étoiles directement par-dessus la constellation principale
        if (this.heroStarCount > 0) {
          const midX = (xi + this.localPositions[j3]) * 0.5
          const midY = (yi + this.localPositions[j3 + 1]) * 0.5
          let tooCloseToHero = false
          for (let h = 1; h < this.heroStarCount; h++) {
            const h3 = h * 3
            const hx = midX - this.localPositions[h3]
            const hy = midY - this.localPositions[h3 + 1]
            if (hx * hx + hy * hy < 0.72) {
              tooCloseToHero = true
              break
            }
          }
          if (tooCloseToHero) continue
        }

        const dist = Math.sqrt(dSq)
        const brightBonus = (this.nodeMags[i] + this.nodeMags[j]) * 0.5
        candidates.push({
          a: i,
          b: j,
          dist,
          score: dist / (0.45 + brightBonus),
        })
      }
    }

    candidates.sort((u, v) => u.score - v.score)

    let added = 0
    const bgLimit =
      preset === 'free' ? Math.min(MAX_LINES, this.activeBgLineLimit + 18) : this.activeBgLineLimit
    for (
      let k = 0;
      k < candidates.length && added < bgLimit && this.edges.length < MAX_LINES;
      k++
    ) {
      const c = candidates[k]
      if (degree[c.a] >= 2 || degree[c.b] >= 2) continue
      degree[c.a]++
      degree[c.b]++
      const proximity = Math.max(0.0, 1.0 - c.dist / connectDist)
      this.edges.push({
        a: c.a,
        b: c.b,
        isHero: false,
        weight: 0.35 + 0.65 * Math.pow(proximity, 1.2),
        phase: ((c.a * 11 + c.b * 17) % 97) / 97.0,
      })
      added++
    }
  }

  private initMeshes(context: BrickContext): void {
    const nodeGeo = new THREE.PlaneGeometry(0.46, 0.46)
    this.seedAttr = new THREE.InstancedBufferAttribute(this.nodeSeeds, 1)
    this.depthAttr = new THREE.InstancedBufferAttribute(this.nodeDepthNorms, 1)
    this.magAttr = new THREE.InstancedBufferAttribute(this.nodeMags, 1)
    this.tempAttr = new THREE.InstancedBufferAttribute(this.nodeTemps, 1)

    nodeGeo.setAttribute('aSeed', this.seedAttr)
    nodeGeo.setAttribute('aDepthNorm', this.depthAttr)
    nodeGeo.setAttribute('aMag', this.magAttr)
    nodeGeo.setAttribute('aTemp', this.tempAttr)

    const qualityInt = this.quality === 'HIGH' ? 2 : this.quality === 'MEDIUM' ? 1 : 0

    this.nodeMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uColor: { value: this.nodeColorObj },
        uPulseColor: { value: this.pulseColorObj },
        uIntensity: { value: this.props.intensity ?? 1.0 },
        uTwinkleSpeed: { value: this.props.twinkleSpeed ?? 1.2 },
        uHaloStrength: { value: this.props.haloStrength ?? 1.0 },
        uStarTempMix: { value: this.props.starTemperatureMix ?? 0.86 },
        uQualityLevel: { value: qualityInt },
      },
      vertexShader: /* glsl */ `
        attribute float aSeed;
        attribute float aDepthNorm;
        attribute float aMag;
        attribute float aTemp;
        varying vec2 vUv;
        varying float vSeed;
        varying float vDepthNorm;
        varying float vMag;
        varying float vTemp;

        void main() {
          vUv = uv;
          vSeed = aSeed;
          vDepthNorm = aDepthNorm;
          vMag = aMag;
          vTemp = aTemp;

          float sx = length(vec3(instanceMatrix[0][0], instanceMatrix[0][1], instanceMatrix[0][2]));
          vec4 mvCenter = modelViewMatrix * instanceMatrix * vec4(0.0, 0.0, 0.0, 1.0);
          mvCenter.xy += position.xy * sx;
          gl_Position = projectionMatrix * mvCenter;
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec3 uColor;
        uniform vec3 uPulseColor;
        uniform float uIntensity;
        uniform float uTwinkleSpeed;
        uniform float uHaloStrength;
        uniform float uStarTempMix;
        uniform int uQualityLevel;
        varying vec2 vUv;
        varying float vSeed;
        varying float vDepthNorm;
        varying float vMag;
        varying float vTemp;

        // Couleur de corps noir stellaire réaliste (O/B blanc-bleu -> A blanc -> F/G crème -> K/M orange)
        vec3 blackbodyStarColor(float temp) {
          vec3 cOB = vec3(0.64, 0.80, 1.00); // ~18 000 K bleu-blanc
          vec3 cA  = vec3(0.95, 0.97, 1.00); // ~9 500 K blanc pur
          vec3 cFG = vec3(1.00, 0.94, 0.80); // ~6 000 K blanc-crème
          vec3 cKM = vec3(1.00, 0.64, 0.34); // ~3 800 K orange chaleureux
          if (temp < 0.33) {
            return mix(cOB, cA, temp / 0.33);
          } else if (temp < 0.66) {
            return mix(cA, cFG, (temp - 0.33) / 0.33);
          }
          return mix(cFG, cKM, (temp - 0.66) / 0.34);
        }

        void main() {
          vec2 centered = (vUv - 0.5) * 2.0;
          float d = length(centered);
          if (d >= 1.0) discard;

          float edgeMask = smoothstep(1.0, 0.68, d);
          float mag = clamp(vMag, 0.04, 1.0);

          // Scintillement atmosphérique irrégulier (fréquences incommensurables + micro-éclats)
          float tw = 1.0;
          float chromaShift = 0.0;
          if (uTwinkleSpeed > 0.001) {
            float t = uTime * uTwinkleSpeed;
            // Les étoiles faibles scintillent proportionnellement un peu plus que les brillantes
            float twAmp = mix(0.32, 0.14, mag);
            if (uQualityLevel >= 1) {
              float f1 = 1.07 + fract(vSeed * 0.317) * 1.65;
              float f2 = 2.718 + fract(vSeed * 0.619) * 1.85;
              float f3 = 4.669 + fract(vSeed * 0.883) * 2.10;
              float wave = 0.52 * sin(t * f1 + vSeed * 6.2831)
                + 0.31 * sin(t * f2 + vSeed * 13.37)
                + 0.17 * sin(t * f3 + vSeed * 29.11);
              // Bref sursaut de scintillation irrégulier
              float glint = pow(max(0.0, sin(t * (f1 * 0.63) + vSeed * 17.1) * sin(t * (f2 * 0.47) + vSeed * 5.3)), 6.0);
              tw = clamp(1.0 + wave * twAmp + glint * 0.28, 0.45, 1.45);
              if (uQualityLevel >= 2) {
                chromaShift = wave * 0.16 * mag;
              }
            } else {
              tw = 0.84 + 0.16 * sin(t * (1.2 + fract(vSeed * 0.43) * 1.4) + vSeed * 6.2831);
            }
          }

          // Profil optique ponctuel (PSF réaliste : cœur très net, halo uniquement sur les étoiles brillantes)
          float coreSharp = mix(68.0, 26.0, mag);
          float core = exp(-d * d * coreSharp) * mix(0.75, 1.55, mag);
          float innerGlow = exp(-d * mix(9.5, 5.2, mag)) * mix(0.18, 0.62, mag);
          float outerHalo = exp(-d * 2.4) * 0.26 * pow(mag, 1.8) * max(0.0, uHaloStrength);

          // Aigrettes de diffraction très fines et discrètes uniquement sur les plus brillantes en HIGH
          float spikes = 0.0;
          if (uQualityLevel >= 2 && mag > 0.78) {
            float spikeGain = smoothstep(0.78, 1.0, mag);
            float sx = exp(-abs(centered.y) * 34.0) * exp(-abs(centered.x) * 4.8);
            float sy = exp(-abs(centered.x) * 34.0) * exp(-abs(centered.y) * 4.8);
            spikes = (sx + sy) * 0.32 * spikeGain * max(0.25, uHaloStrength);
          }

          // Luminosité réaliste selon la magnitude (les étoiles faibles restent vraiment subtiles)
          float magFlux = mix(0.24, 1.18, pow(mag, 1.25));
          float depthAtten = 0.62 + 0.38 * clamp(vDepthNorm, 0.0, 1.0);
          float lum = (core + innerGlow + outerHalo + spikes) * edgeMask * tw * magFlux * depthAtten;

          vec3 spectralCol = blackbodyStarColor(clamp(vTemp + chromaShift, 0.0, 1.0));
          vec3 tintedBase = mix(uColor, spectralCol, clamp(uStarTempMix, 0.0, 1.0));
          // Le cœur le plus intense blanchit naturellement (saturation photonique)
          vec3 col = mix(tintedBase, vec3(1.0, 0.99, 0.97), clamp(core * 0.58, 0.0, 0.85)) * (lum * uIntensity);

          gl_FragColor = vec4(col, clamp(lum * 0.95, 0.0, 1.0));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.nodesMesh = new THREE.InstancedMesh(nodeGeo, this.nodeMaterial, MAX_NODES)
    this.nodesMesh.instanceMatrix.setUsage(THREE.DynamicDrawUsage)
    this.nodesMesh.frustumCulled = false
    this.nodesMesh.renderOrder = -4
    this.scene.add(this.nodesMesh)

    this.linesGeometry = new THREE.BufferGeometry()
    const posAttr = new THREE.BufferAttribute(this.linePositionsBuffer, 3)
    posAttr.setUsage(THREE.DynamicDrawUsage)
    this.linesGeometry.setAttribute('position', posAttr)

    const colAttr = new THREE.BufferAttribute(this.lineColorsBuffer, 4)
    colAttr.setUsage(THREE.DynamicDrawUsage)
    this.linesGeometry.setAttribute('color', colAttr)

    const metaAttr = new THREE.BufferAttribute(this.lineMetaBuffer, 2)
    metaAttr.setUsage(THREE.DynamicDrawUsage)
    this.linesGeometry.setAttribute('aLineMeta', metaAttr)

    this.linesMaterial = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uIntensity: { value: this.props.intensity ?? 1.0 },
        uPulseSpeed: { value: this.props.pulseSpeed ?? 1.5 },
        uPulseColor: { value: this.pulseColorObj },
        uQualityLevel: { value: qualityInt },
      },
      vertexShader: /* glsl */ `
        attribute vec4 color;
        attribute vec2 aLineMeta;
        varying vec4 vColor;
        varying vec2 vLineMeta;
        void main() {
          vColor = color;
          vLineMeta = aLineMeta;
          gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform float uIntensity;
        uniform float uPulseSpeed;
        uniform vec3 uPulseColor;
        uniform int uQualityLevel;
        varying vec4 vColor;
        varying vec2 vLineMeta;

        void main() {
          // Effilement doux aux extrémités : les lignes s'arrêtent élégamment avant le cœur des étoiles
          float endFade = smoothstep(0.05, 0.16, vLineMeta.x) * smoothstep(0.95, 0.84, vLineMeta.x);
          vec3 rgb = vColor.rgb;
          float alpha = vColor.a * endFade;

          if (uQualityLevel >= 2 && alpha > 0.004) {
            // Reflet céleste très discret glissant lentement le long des segments
            float shimmerPos = fract(uTime * uPulseSpeed * 0.085 + vLineMeta.y);
            float distToShimmer = abs(vLineMeta.x - shimmerPos);
            float shimmer = exp(-distToShimmer * distToShimmer * 22.0) * 0.28;
            rgb = mix(rgb, uPulseColor, shimmer * 0.65);
            alpha = min(0.65, alpha * (1.0 + shimmer * 0.85));
          }

          if (alpha <= 0.003) discard;
          gl_FragColor = vec4(rgb * uIntensity, alpha);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.linesSegments = new THREE.LineSegments(this.linesGeometry, this.linesMaterial)
    this.linesSegments.frustumCulled = false
    this.linesSegments.renderOrder = -5
    this.scene.add(this.linesSegments)
  }

  public init(): void {}

  public update(delta: number, _time: number, interaction: InteractionState): void {
    if (!this.nodesMesh || !this.linesGeometry) return

    const dt = Math.min(delta, 0.05)
    const speed = this.props.speed ?? 0.25
    const nodeSize = this.props.nodeSize ?? 1.0
    const depthFactor = this.props.depth ?? 0.4
    const parallaxStrength = this.props.parallaxStrength ?? 1.0
    const intensity = this.props.intensity ?? 1.0

    // Rotation céleste lente et rigide autour du pôle (arcs de cercle réguliers, sens antihoraire boréal)
    this.rotationAngle += dt * speed * 0.14
    const cosA = Math.cos(this.rotationAngle)
    const sinA = Math.sin(this.rotationAngle)

    // Position du pôle céleste dans le frustum (z=0 -> ~[-4.1, 4.1] x [-2.3, 2.3])
    const poleX = (this.props.poleOffsetX ?? -0.22) * 8.0
    const poleY = (this.props.poleOffsetY ?? 0.08) * 4.6

    // Fond fixe par défaut : zéro décalage souris lorsque interaction.mouse == 0
    const hasMouse = Math.abs(interaction.mouseX) > 1e-4 || Math.abs(interaction.mouseY) > 1e-4
    const mx = hasMouse ? interaction.mouseX : 0.0
    const my = hasMouse ? interaction.mouseY : 0.0

    const count = this.activeNodeCount

    // 1. Rotation rigide des étoiles autour du pôle céleste + parallaxe Z optionnelle
    for (let i = 0; i < count; i++) {
      const idx = i * 3
      const lx = this.localPositions[idx]
      const ly = this.localPositions[idx + 1]
      const lz = this.localPositions[idx + 2]

      const wx = poleX + lx * cosA - ly * sinA
      const wy = poleY + lx * sinA + ly * cosA
      const wz = lz

      const zNorm = this.nodeDepthNorms[i]
      const parallaxOffset = (zNorm - 0.4) * depthFactor * parallaxStrength
      const rx = wx - mx * parallaxOffset * 1.1
      const ry = wy - my * parallaxOffset * 0.8 + interaction.scrollY * 0.0012 * parallaxOffset

      this.renderPositions[idx] = rx
      this.renderPositions[idx + 1] = ry
      this.renderPositions[idx + 2] = wz

      // Taille réaliste pilotée par la magnitude (étoiles faibles très fines, brillantes plus marquées)
      const mag = this.nodeMags[i]
      const scale = (0.16 + Math.pow(mag, 1.55) * 1.05) * (0.78 + zNorm * 0.34) * nodeSize

      this.dummy.position.set(rx, ry, wz)
      this.dummy.scale.set(scale, scale, 1.0)
      this.dummy.updateMatrix()
      this.nodesMesh.setMatrixAt(i, this.dummy.matrix)
    }

    for (let i = count; i < MAX_NODES; i++) {
      this.dummy.position.set(999, 999, 999)
      this.dummy.scale.set(0.001, 0.001, 0.001)
      this.dummy.updateMatrix()
      this.nodesMesh.setMatrixAt(i, this.dummy.matrix)
    }
    this.nodesMesh.instanceMatrix.needsUpdate = true

    // 2. Mise à jour des lignes fines et discrètes reliant les étoiles de la constellation
    let lineIdx = 0
    const edgeCount = this.edges.length
    const clampedInt = Math.min(1.4, intensity)

    // Teinte subtile légèrement désaturée vers le blanc-bleu céleste pour les tracés astronomiques
    const lineR = this.lineColorObj.r * 0.72 + 0.24
    const lineG = this.lineColorObj.g * 0.74 + 0.24
    const lineB = this.lineColorObj.b * 0.78 + 0.22

    for (let e = 0; e < edgeCount && lineIdx < MAX_LINES; e++) {
      const edge = this.edges[e]
      if (edge.a >= count || edge.b >= count) continue

      const a3 = edge.a * 3
      const b3 = edge.b * 3

      const ax = this.renderPositions[a3]
      const ay = this.renderPositions[a3 + 1]
      const az = this.renderPositions[a3 + 2]
      const bx = this.renderPositions[b3]
      const by = this.renderPositions[b3 + 1]
      const bz = this.renderPositions[b3 + 2]

      // Opacité fine et discrète : légèrement plus lisible pour la constellation héroïque, très légère pour les astérismes
      const baseAlpha = edge.isHero
        ? Math.min(0.52, 0.38 * clampedInt)
        : Math.min(0.24, 0.16 * edge.weight * clampedInt)

      const vertexOffset = lineIdx * 6
      const colorOffset = lineIdx * 8
      const metaOffset = lineIdx * 4

      this.linePositionsBuffer[vertexOffset] = ax
      this.linePositionsBuffer[vertexOffset + 1] = ay
      this.linePositionsBuffer[vertexOffset + 2] = az

      this.linePositionsBuffer[vertexOffset + 3] = bx
      this.linePositionsBuffer[vertexOffset + 4] = by
      this.linePositionsBuffer[vertexOffset + 5] = bz

      this.lineColorsBuffer[colorOffset] = lineR
      this.lineColorsBuffer[colorOffset + 1] = lineG
      this.lineColorsBuffer[colorOffset + 2] = lineB
      this.lineColorsBuffer[colorOffset + 3] = baseAlpha

      this.lineColorsBuffer[colorOffset + 4] = lineR
      this.lineColorsBuffer[colorOffset + 5] = lineG
      this.lineColorsBuffer[colorOffset + 6] = lineB
      this.lineColorsBuffer[colorOffset + 7] = baseAlpha

      this.lineMetaBuffer[metaOffset] = 0.0
      this.lineMetaBuffer[metaOffset + 1] = edge.phase
      this.lineMetaBuffer[metaOffset + 2] = 1.0
      this.lineMetaBuffer[metaOffset + 3] = edge.phase

      lineIdx++
    }

    const posAttr = this.linesGeometry.getAttribute('position') as THREE.BufferAttribute
    const colAttr = this.linesGeometry.getAttribute('color') as THREE.BufferAttribute
    const metaAttr = this.linesGeometry.getAttribute('aLineMeta') as THREE.BufferAttribute
    posAttr.needsUpdate = true
    colAttr.needsUpdate = true
    metaAttr.needsUpdate = true
    this.linesGeometry.setDrawRange(0, lineIdx * 2)
  }

  public updateProps(newProps: Partial<LineConstellationProps>): void {
    const needsCatalogRebuild =
      newProps.preset !== undefined ||
      newProps.randomness !== undefined ||
      newProps.depth !== undefined
    const needsEdgeRebuild =
      newProps.connectDistance !== undefined || newProps.density !== undefined

    this.props = { ...this.props, ...newProps }

    if (newProps.nodeColor) {
      this.nodeColorObj.set(newProps.nodeColor)
      if (this.nodeMaterial) this.nodeMaterial.uniforms.uColor.value = this.nodeColorObj
    }
    if (newProps.lineColor) {
      this.lineColorObj.set(newProps.lineColor)
    }
    if (newProps.pulseColor) {
      this.pulseColorObj.set(newProps.pulseColor)
      if (this.nodeMaterial) this.nodeMaterial.uniforms.uPulseColor.value = this.pulseColorObj
      if (this.linesMaterial) this.linesMaterial.uniforms.uPulseColor.value = this.pulseColorObj
    }
    if (newProps.intensity !== undefined) {
      if (this.nodeMaterial) this.nodeMaterial.uniforms.uIntensity.value = newProps.intensity
      if (this.linesMaterial) this.linesMaterial.uniforms.uIntensity.value = newProps.intensity
    }
    if (newProps.pulseSpeed !== undefined && this.linesMaterial) {
      this.linesMaterial.uniforms.uPulseSpeed.value = newProps.pulseSpeed
    }
    if (newProps.twinkleSpeed !== undefined && this.nodeMaterial) {
      this.nodeMaterial.uniforms.uTwinkleSpeed.value = newProps.twinkleSpeed
    }
    if (newProps.haloStrength !== undefined && this.nodeMaterial) {
      this.nodeMaterial.uniforms.uHaloStrength.value = newProps.haloStrength
    }
    if (newProps.starTemperatureMix !== undefined && this.nodeMaterial) {
      this.nodeMaterial.uniforms.uStarTempMix.value = newProps.starTemperatureMix
    }
    if (newProps.density !== undefined) {
      this.configureCountsForQuality()
    }
    if (needsCatalogRebuild) {
      this.buildSkyCatalog()
    } else if (needsEdgeRebuild) {
      this.rebuildBackgroundEdges()
    }
  }

  public onQualityChange(quality: QualityTier): void {
    this.quality = quality
    this.configureCountsForQuality()
    this.rebuildBackgroundEdges()
    const qualityInt = quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    if (this.nodeMaterial) this.nodeMaterial.uniforms.uQualityLevel.value = qualityInt
    if (this.linesMaterial) this.linesMaterial.uniforms.uQualityLevel.value = qualityInt
  }

  public dispose(): void {
    if (this.nodesMesh) {
      this.scene.remove(this.nodesMesh)
      if (this.nodesMesh.geometry) this.nodesMesh.geometry.dispose()
      if (this.nodeMaterial) this.nodeMaterial.dispose()
      this.nodesMesh = null
      this.nodeMaterial = null
      this.seedAttr = null
      this.depthAttr = null
      this.magAttr = null
      this.tempAttr = null
    }
    if (this.linesSegments) {
      this.scene.remove(this.linesSegments)
      if (this.linesGeometry) this.linesGeometry.dispose()
      if (this.linesMaterial) this.linesMaterial.dispose()
      this.linesSegments = null
      this.linesGeometry = null
      this.linesMaterial = null
    }
  }
}

export const LineConstellationDefinition: IBrickDefinition<LineConstellationProps> = {
  type: 'line_constellation',
  category: 'special',
  create: (id, props, context) => new LineConstellationInstance(id, props, context),
}

BrickRegistry.register(LineConstellationDefinition)
