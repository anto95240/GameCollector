/**
 * src/theme-engine/bricks/special/HexGridBrick.ts
 *
 * Brique Spéciale : Grille Hexagonale & Bouclier d'Énergie Adaptatif (Couche : Spéciaux).
 * Maillage alvéolaire en coordonnées axiales avec courbure de dôme et profondeur 3D :
 * - Ondulations d'énergie réalistes qui se propagent de cellule en cellule (impacts radiaux
 *   à foyers mobiles non périodiques + allumage capacitif décalé de chaque alvéole)
 * - Bordures émissives anti-aliasées (fwidth) à bloom multi-niveaux et nœuds de jonction
 * - Paramètre optionnel `style` ('shield' défaut neutre, 'nanotech', 'hologram', 'cyber', 'organic')
 *   adaptant la géométrie, la matière et les ondes au type de thème
 * - Fond fixe par défaut (zéro réaction souris lorsque uMouse == 0)
 * - 3 paliers de qualité stricts (HIGH, MEDIUM, LOW)
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type HexGridStyle = 'shield' | 'nanotech' | 'hologram' | 'cyber' | 'organic'

const HEX_GRID_STYLE_MAP: Record<HexGridStyle, number> = {
  shield: 0,
  nanotech: 1,
  hologram: 2,
  cyber: 3,
  organic: 4,
}

/**
 * Paramètres typés et documentés pour la brique Grille Hexagonale.
 */
export interface HexGridProps {
  /** Couleur principale des arêtes de la grille (défaut #00f0ff ou uPaletteAccent). */
  borderColor?: string
  /** Couleur de fond interne des cellules alvéolaires (défaut #001224 ou uPaletteSecondary). */
  fillColor?: string
  /** Couleur des ondes et cœurs d'énergie (défaut #ff007f ou uPalettePrimary). */
  pulseColor?: string
  /** Échelle et finesse des hexagones (0.4 à 3.0, défaut 1.0). */
  density?: number
  /** Vitesse de pulsation et de propagation des ondes (0.1 à 2.0, défaut 0.3). */
  speed?: number
  /** Sensibilité à la parallaxe souris et profondeur perspective (0.0 à 1.0, défaut 0.35). */
  depth?: number
  /** Radiance et contraste général des contours (0.2 à 2.5, défaut 1.0). */
  intensity?: number
  /** Variabilité et asynchronisme de pulsation des cellules (0.0 à 1.0, défaut 0.35). */
  randomness?: number
  /** Épaisseur relative des arêtes néon (0.02 à 0.15, défaut 0.06). */
  borderWidth?: number
  /** Intensité du halo interne au centre des cellules (0.0 à 1.0, défaut 0.45). */
  innerGlow?: number
  /** Vitesse et rayon d'étalement des ondes réactives (0.4 à 2.5, défaut 1.2). */
  waveSpread?: number
  /** Inclinaison perspective 3D de la grille (0.0 à 0.7, défaut 0.28). */
  perspectiveTilt?: number
  /** Intensité des ondes d'énergie autonomes traversant la grille (0.0 à 2.0, défaut 0.85). */
  energyWaveIntensity?: number
  /** Ampleur du bloom émissif autour des arêtes (0.0 à 2.0, défaut 1.0). */
  bloomStrength?: number
  /** Variante visuelle adaptée au type de thème ('shield' défaut neutre, 'nanotech', 'hologram', 'cyber', 'organic'). */
  style?: HexGridStyle
}

export class HexGridInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'hex_grid'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: HexGridProps
  private borderColorVec: THREE.Color
  private fillColorVec: THREE.Color
  private pulseColorVec: THREE.Color

  constructor(id: string, props: HexGridProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.borderColorVec = new THREE.Color(props.borderColor ?? '#00f0ff')
    this.fillColorVec = new THREE.Color(props.fillColor ?? '#001224')
    this.pulseColorVec = new THREE.Color(props.pulseColor ?? '#ff007f')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.3
    const depth = props.depth ?? 0.35
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.35
    const borderWidth = props.borderWidth ?? 0.06
    const innerGlow = props.innerGlow ?? 0.45
    const waveSpread = props.waveSpread ?? 1.2
    const perspectiveTilt = props.perspectiveTilt ?? 0.28
    const energyWaveIntensity = props.energyWaveIntensity ?? 0.85
    const bloomStrength = props.bloomStrength ?? 1.0
    const styleIdx = HEX_GRID_STYLE_MAP[props.style ?? 'shield'] ?? 0

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uScroll: context.sharedUniforms.uScroll,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteSecondary: context.sharedUniforms.uPaletteSecondary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uBorderColor: { value: this.borderColorVec },
        uFillColor: { value: this.fillColorVec },
        uPulseColor: { value: this.pulseColorVec },
        uUseCustomColors: {
          value: Boolean(props.borderColor || props.fillColor || props.pulseColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uBorderWidth: { value: borderWidth },
        uInnerGlow: { value: innerGlow },
        uWaveSpread: { value: waveSpread },
        uPerspectiveTilt: { value: perspectiveTilt },
        uEnergyWaveIntensity: { value: energyWaveIntensity },
        uBloomStrength: { value: bloomStrength },
        uStyle: { value: styleIdx },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9993, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform float uScroll;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteSecondary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uBorderColor;
        uniform vec3 uFillColor;
        uniform vec3 uPulseColor;
        uniform bool uUseCustomColors;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uBorderWidth;
        uniform float uInnerGlow;
        uniform float uWaveSpread;
        uniform float uPerspectiveTilt;
        uniform float uEnergyWaveIntensity;
        uniform float uBloomStrength;
        uniform int uStyle;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_HASH}
        ${GLSL_NOISE_2D}

        vec4 hexGridCoords(vec2 p) {
          const vec2 r = vec2(1.0, 1.7320508075688772);
          vec2 h = r * 0.5;
          vec2 a = mod(p, r) - h;
          vec2 b = mod(p - h, r) - h;
          vec2 gv = dot(a, a) < dot(b, b) ? a : b;
          vec2 id = p - gv;
          return vec4(gv, id);
        }

        // Distance exacte à l'arête hexagonale (0 sur l'arête, 0.5 au centre)
        float hexDistToEdge(vec2 p) {
          vec2 q = abs(p);
          float d = dot(q, vec2(0.5, 0.86602540378));
          d = max(d, q.x);
          return 0.5 - d;
        }

        // Distance au sommet (jonction de 3 arêtes) pour les nœuds lumineux
        float hexVertexDist(vec2 p) {
          vec2 q = abs(p);
          // Sommets d'un hexagone pointy-top de largeur 1 : (0, 1/sqrt(3)) et (0.5, 1/(2*sqrt(3)))
          float dTop = length(q - vec2(0.0, 0.57735027));
          float dSide = length(q - vec2(0.5, 0.28867513));
          return min(dTop, dSide);
        }

        // Onde d'impact / d'énergie se propageant de cellule en cellule depuis un foyer mobile
        // Retourne vec2(borderFront, staggeredCellIgnition)
        vec2 cellToCellRipple(
          vec2 p,
          vec2 cellId,
          float cellSeed,
          float cellSeed2,
          float t,
          float period,
          float phaseShift,
          float gridScale,
          float spread,
          float randAmt,
          float seedOffset
        ) {
          float raw = t / max(2.5, period) + phaseShift;
          float epoch = floor(raw);
          float fracT = fract(raw);

          // Enveloppe douce début/fin de cycle pour zéro coupure lors du changement d'origine
          float lifeEnv = smoothstep(0.0, 0.08, fracT) * smoothstep(1.0, 0.72, fracT);
          if (lifeEnv <= 0.001) return vec2(0.0);

          // Foyer d'impact variant à chaque cycle (couvre toute la scène de manière imprévisible)
          vec2 rndOrig = hash22(vec2(epoch * 1.37 + seedOffset, epoch * 2.91 + seedOffset * 0.7)) - 0.5;
          vec2 origin = rndOrig * vec2(1.15, 0.78) * gridScale;

          // Distance cellule-à-cellule (discrète par pas hexagonal) + distance continue sur les arêtes
          float cDist = length(cellId - origin);
          float pDist = length(p - origin);

          // Légère déformation organique du front d'onde (anisotropie du bouclier)
          float warp = 0.0;
          if (uQualityLevel >= 1) {
            warp = snoise(cellId * 0.12 + vec2(epoch * 3.1, seedOffset)) * (0.65 + 0.55 * randAmt);
          } else {
            warp = sin(cellId.x * 0.4 + cellId.y * 0.3 + epoch) * 0.35;
          }

          // Quantification par anneaux de cellules pour un vrai saut de cellule en cellule
          float hopDist = floor((cDist + warp) * 1.15 + 0.5) / 1.15;
          float maxReach = gridScale * (1.28 + 0.35 * spread);
          // Décélération réaliste du front d'onde (r ~ t^0.86)
          float waveRadius = pow(fracT, 0.86) * maxReach;

          // Front lumineux sur les arêtes (avance juste devant l'allumage des cellules)
          float edgeDelta = (pDist + warp * 0.65) - waveRadius;
          float borderFront = exp(-pow(edgeDelta / max(0.55, 0.92 * spread), 2.0));
          // Légère sous-onde de résonance derrière le front principal
          float trailFront = exp(-pow((edgeDelta + 1.15 * spread) / max(0.7, 1.2 * spread), 2.0)) * 0.36;

          // Allumage capacitif décalé de chaque cellule au passage de l'onde
          float cellDelay = 0.18 + cellSeed * (0.65 + 0.85 * randAmt) + cellSeed2 * 0.25;
          float afterWave = waveRadius - hopDist - cellDelay;
          float cellIgnite = 0.0;
          if (afterWave > 0.0) {
            float rise = smoothstep(0.0, 0.42, afterWave);
            float decay = exp(-max(0.0, afterWave - 0.32) * (0.58 + 0.22 * cellSeed2));
            cellIgnite = rise * decay;
          }

          // Atténuation douce avec la distance au point d'impact
          float radialAtten = exp(-cDist / max(3.5, maxReach * 0.82));
          float env = lifeEnv * (0.42 + 0.58 * radialAtten);

          return vec2((borderFront + trailFront) * env, cellIgnite * env);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 centerUv = vec2((uv.x - 0.5) * aspect, uv.y - 0.5);
          float r2 = dot(centerUv, centerUv);
          float radialNorm = clamp(length(centerUv) / max(0.5, 0.5 * aspect), 0.0, 1.35);

          // Courbure de dôme subtile & perspective 3D différenciée par style
          float tilt = clamp(uPerspectiveTilt * (0.35 + 0.65 * uDepth), 0.0, 0.65);
          float domeStrength = (uStyle == 0) ? 0.34 : (uStyle == 4 ? 0.26 : (uStyle == 1 ? 0.16 : 0.12));
          float domeZ = 1.0 + r2 * domeStrength * (0.55 + tilt);
          float zPersp = max(0.48, domeZ + (centerUv.y + uMouse.y * 0.14 * uDepth) * tilt * 0.95);
          float depthFade = clamp(1.16 - zPersp * 0.24, 0.42, 1.12);

          // Effet Fresnel de bouclier courbe (un peu plus visible aux angles rasants, centre plus calme pour l'UI)
          float shieldFresnel = pow(clamp(radialNorm * 0.92, 0.0, 1.0), 2.0);
          float fresnelBoost = (uStyle == 0)
            ? mix(0.68, 1.24, shieldFresnel)
            : (uStyle == 2 ? mix(0.76, 1.14, shieldFresnel) : mix(0.84, 1.08, shieldFresnel));

          float gridScale = 7.4 * clamp(uDensity, 0.4, 3.0);
          vec2 scrollOffset = vec2(0.0, uScroll * 0.00035 * uDepth);
          vec2 mouseOffset = uMouse * (uDepth * 0.24 / zPersp);
          vec2 p = (centerUv / zPersp + mouseOffset + scrollOffset) * gridScale;

          // Légère ondulation organique des coordonnées pour le style 'organic'
          float t = uTime * max(0.05, uSpeed) * 1.85;
          if (uStyle == 4 && uQualityLevel >= 1) {
            p += vec2(
              snoise(p * 0.22 + vec2(t * 0.08, 0.0)),
              snoise(p * 0.22 + vec2(4.2, -t * 0.07))
            ) * (0.07 + 0.06 * uRandomness);
          }

          vec4 hex = hexGridCoords(p);
          vec2 localP = hex.xy;
          vec2 cellId = hex.zw;
          float rawDistToEdge = hexDistToEdge(localP);
          float localDistFromCenter = length(localP);

          // Coins adoucis en style 'organic' (membrane cellulaire)
          float distToEdge = (uStyle == 4)
            ? mix(rawDistToEdge, 0.5 - localDistFromCenter * 0.92, 0.34)
            : rawDistToEdge;

          float cellSeed = hash12(cellId + 31.415);
          float cellSeed2 = hash12(cellId + 87.654);
          float cellSeed3 = hash12(cellId * 1.37 + 19.73);

          // 1. Ondes d'énergie se propageant de cellule en cellule (2 foyers décalés sans boucle visible)
          float waveInt = max(0.0, uEnergyWaveIntensity);
          float spread = clamp(uWaveSpread, 0.4, 2.5);
          float waveSpeedFactor = (uStyle == 4) ? 0.72 : (uStyle == 3 ? 1.18 : 1.0);
          float tw = t * waveSpeedFactor;

          vec2 ripple1 = cellToCellRipple(
            p, cellId, cellSeed, cellSeed2, tw, 9.4, 0.15, gridScale, spread, uRandomness, 5.2
          );
          vec2 ripple2 = vec2(0.0);
          if (uQualityLevel >= 1) {
            // Seconde onde à période incommensurable (évite toute répétition mécanique)
            ripple2 = cellToCellRipple(
              p, cellId, cellSeed, cellSeed2, tw, 13.7, 0.63, gridScale, spread * 1.08, uRandomness, 29.8
            ) * 0.82;
          }

          // Balayage directionnel discret en HIGH pour les styles hologram / cyber
          float scanWave = 0.0;
          if (uQualityLevel >= 2 && (uStyle == 2 || uStyle == 3)) {
            float scanCoord = (uStyle == 2) ? (cellId.y * 0.28 + cellId.x * 0.14) : (cellId.x * 0.32 - cellId.y * 0.12);
            float scanCycle = mod(tw * 0.85 - scanCoord, 16.5);
            scanWave = exp(-pow((scanCycle - 0.6) * 1.45, 2.0)) * 0.55;
          }

          float borderWave = (ripple1.x + ripple2.x + scanWave) * waveInt;
          float staggeredWave = (ripple1.y + ripple2.y + scanWave * 0.55) * waveInt;

          // Respiration organique très douce de quelques grappes (jamais uniforme)
          float cellAmbient = 0.0;
          if (uQualityLevel >= 2) {
            float cluster = snoise(cellId * 0.16 + vec2(tw * 0.14, -tw * 0.11));
            cellAmbient = smoothstep(0.28, 0.82, cluster) * 0.28;
            if (uStyle == 3) {
              // Micro-surtensions électriques asynchrones en style cyber
              float spark = pow(max(0.0, sin(tw * (1.4 + cellSeed * 1.8) + cellSeed2 * 19.0)), 18.0);
              cellAmbient += spark * (0.45 + 0.45 * uRandomness);
            }
          } else if (uQualityLevel == 1) {
            cellAmbient = pow(max(0.0, sin(tw * (0.55 + cellSeed * 0.5) + cellSeed2 * 6.2831)), 10.0) * 0.24;
          } else {
            cellAmbient = pow(max(0.0, sin(tw * 0.45 + cellSeed * 6.2831)), 6.0) * 0.22;
          }

          float totalCellEnergy = clamp(cellAmbient + staggeredWave, 0.0, 1.55);

          // 2. Interaction souris STRICTEMENT désactivée quand uMouse == (0,0) (fond fixe par défaut)
          float mouseActive = smoothstep(0.001, 0.025, length(uMouse));
          float mouseRipple = 0.0;
          float mouseProximity = 0.0;
          if (mouseActive > 0.001) {
            vec2 mouseCenter = vec2(uMouse.x * aspect * 0.5, uMouse.y * 0.5);
            float mouseDome = 1.0 + dot(mouseCenter, mouseCenter) * domeStrength * (0.55 + tilt);
            float mouseZ = max(0.48, mouseDome + (mouseCenter.y + uMouse.y * 0.14 * uDepth) * tilt * 0.95);
            vec2 mouseWorld = (mouseCenter / mouseZ + uMouse * (uDepth * 0.24 / mouseZ)) * gridScale;
            float mouseDist = length(cellId - mouseWorld);
            if (mouseDist < 4.5 * spread) {
              float wavePhase = mouseDist * 1.75 - t * 1.65;
              mouseRipple = max(0.0, sin(wavePhase)) * exp(-mouseDist * 0.48) * mouseActive;
            }
            mouseProximity = smoothstep(2.4, 0.0, mouseDist) * mouseActive;
          }

          // 3. Bordures émissives anti-aliasées (fwidth) + bloom multi-niveaux selon le style
          float styleWidthMul = (uStyle == 2) ? 0.58 : (uStyle == 1 ? 1.15 : (uStyle == 4 ? 0.92 : 0.85));
          float lineThick = uBorderWidth * 0.45 * styleWidthMul;
          float ad = abs(distToEdge);
          float fw = max(0.0018, fwidth(distToEdge));
          float edgeCore = 1.0 - smoothstep(lineThick * 0.52, lineThick * 0.52 + fw * 1.25, ad);

          float bloomAmt = max(0.0, uBloomStrength) * (uStyle == 2 ? 0.72 : (uStyle == 1 ? 0.78 : 1.0));
          // Bloom serré (halo proche des filaments) + bloom large (diffusion atmosphérique)
          float tightBloom = exp(-ad * (22.0 / max(0.35, bloomAmt))) * 0.72 * bloomAmt;
          float midBloom = (uQualityLevel >= 1)
            ? exp(-ad * (7.2 / max(0.35, bloomAmt))) * 0.30 * bloomAmt
            : 0.0;
          float wideBloom = (uQualityLevel >= 2)
            ? exp(-ad * (2.8 / max(0.35, bloomAmt))) * 0.14 * bloomAmt * (0.45 + 0.55 * clamp(borderWave + totalCellEnergy, 0.0, 1.4))
            : 0.0;

          // Détails géométriques propres à chaque style
          float styleLines = 0.0;
          float vertexGlow = 0.0;
          if (uQualityLevel >= 1) {
            float vDist = hexVertexDist(localP);
            if (uStyle == 0) {
              // Shield : nœuds de jonction subtils aux sommets quand l'onde passe
              vertexGlow = exp(-vDist * 26.0) * (0.28 + 0.95 * clamp(borderWave + staggeredWave, 0.0, 1.3));
              if (uQualityLevel >= 2) {
                // Fine arête interne secondaire d'épaisseur de champ
                float innerLine = abs(distToEdge - lineThick * 2.5);
                styleLines = exp(-innerLine * 46.0) * (0.20 + 0.35 * clamp(borderWave, 0.0, 1.0));
              }
            } else if (uStyle == 1) {
              // Nanotech : biseau d'armure encastré + nervures internes sur cellules chargées
              float chamfer = abs(distToEdge - lineThick * 2.1);
              styleLines = (1.0 - smoothstep(lineThick * 0.3, lineThick * 0.3 + fw * 1.4, chamfer)) * (0.22 + 0.55 * totalCellEnergy);
              vertexGlow = exp(-vDist * 32.0) * (0.22 + 0.75 * borderWave);
            } else if (uStyle == 2) {
              // Hologram : réticules fins aux sommets + hexagone concentrique interne très fin
              vertexGlow = (1.0 - smoothstep(0.032, 0.032 + fw * 1.5, vDist)) * (0.55 + 0.75 * borderWave);
              if (uQualityLevel >= 2) {
                float innerHex = abs(distToEdge - 0.145);
                styleLines = (1.0 - smoothstep(0.004, 0.004 + fw * 1.4, innerHex)) * (0.14 + 0.38 * totalCellEnergy);
              }
            } else if (uStyle == 3) {
              // Cyber : double piste parallèle + micro-scanline sur les cellules actives
              float track2 = abs(distToEdge - lineThick * 2.6);
              styleLines = exp(-track2 * 40.0) * (0.32 + 0.45 * borderWave);
              if (uQualityLevel >= 2) {
                float scan = 0.5 + 0.5 * sin(uv.y * uResolution.y * 0.65);
                styleLines += scan * smoothstep(0.08, 0.42, distToEdge) * totalCellEnergy * 0.22;
              }
              vertexGlow = exp(-vDist * 28.0) * (0.35 + 0.8 * borderWave);
            } else {
              // Organic : membrane douce à double paroi cellulaire
              float membrane = abs(distToEdge - 0.075);
              styleLines = exp(-membrane * 26.0) * (0.22 + 0.45 * totalCellEnergy);
            }
          }

          float borderEnergyBoost = 0.72 + borderWave * 1.35 + staggeredWave * 0.42 + mouseProximity * 0.95 + mouseRipple * 0.75;
          float totalBorder = (max(edgeCore, tightBloom) + midBloom + wideBloom + styleLines) * borderEnergyBoost;

          // 4. Relief directionnel & facettes subtiles (source lumineuse cohérente haut-gauche)
          vec2 lightDir = normalize(vec2(-0.62, 0.78));
          float facetShade = 1.0;
          float facetSpec = 0.0;
          if (uQualityLevel >= 1) {
            // Chaque alvéole a une micro-inclinaison propre (donne la sensation de plaques / facettes 3D)
            vec2 cellTilt = (vec2(cellSeed, cellSeed3) - 0.5) * (uStyle == 1 ? 0.55 : 0.28);
            vec2 bevelNormal = normalize(localP * 1.4 + cellTilt + 1e-4);
            float ndl = dot(bevelNormal, lightDir);
            float bevelAmp = (uStyle == 1) ? 0.42 : (uStyle == 2 ? 0.12 : 0.24);
            facetShade = 1.0 + ndl * smoothstep(0.08, 0.46, localDistFromCenter) * bevelAmp;
            // Reflet spéculaire directionnel discret sur les facettes éclairées
            float specBase = max(0.0, dot(normalize(vec2(cellTilt.x, cellTilt.y) + centerUv * 0.45 + 1e-4), lightDir));
            facetSpec = pow(specBase, (uStyle == 1) ? 8.0 : 5.0) * (uStyle == 1 ? 0.26 : (uStyle == 0 ? 0.16 : 0.08));
          }

          // Strate fantôme profonde en arrière-plan (HIGH uniquement) pour la sensation d'épaisseur 3D
          float ghostBorder = 0.0;
          if (uQualityLevel >= 2 && uStyle != 1) {
            vec2 deepP = (centerUv / (zPersp * 1.18) + mouseOffset * 0.5 + scrollOffset * 0.55) * (gridScale * 0.62) + vec2(1.73, -0.91);
            vec4 deepHex = hexGridCoords(deepP);
            float deepEdge = abs(hexDistToEdge(deepHex.xy));
            float ghostStrength = (uStyle == 0 || uStyle == 2) ? 0.22 : 0.14;
            ghostBorder = exp(-deepEdge * 18.0) * ghostStrength * depthFade;
          }

          // Remplissage alvéolaire réaliste : calme au repos, s'illumine depuis les bords vers le cœur
          // lorsqu'une onde traverse la cellule (allumage capacitif)
          float interiorMask = smoothstep(0.0, 0.08 + lineThick, distToEdge);
          float edgeToCenter = mix(smoothstep(0.46, 0.04, distToEdge), smoothstep(0.5, 0.0, localDistFromCenter), uStyle == 4 ? 0.85 : 0.35);
          float restingFill = (uStyle == 1) ? 0.42 : (uStyle == 2 ? 0.04 : (uStyle == 0 ? 0.10 : 0.14));
          float activeFill = (uStyle == 2) ? 0.48 : (uStyle == 1 ? 0.65 : 0.82);
          float fillGlow = interiorMask * (0.45 + 0.55 * edgeToCenter) * uInnerGlow * facetShade;
          fillGlow *= (restingFill + activeFill * totalCellEnergy + 0.72 * mouseProximity + 0.52 * mouseRipple);

          // Palette
          vec3 borderCol = uUseCustomColors ? uBorderColor : uPaletteAccent;
          vec3 fillCol = uUseCustomColors ? uFillColor : uPaletteSecondary;
          vec3 pulseCol = uUseCustomColors ? uPulseColor : uPalettePrimary;

          vec3 hotCoreCol = mix(borderCol, vec3(1.0), 0.62);
          vec3 hotPulseCol = mix(pulseCol, vec3(1.0), 0.45);

          // Couleur des bordures et du bloom
          vec3 finalColor = borderCol * ((tightBloom + midBloom + wideBloom + styleLines) * borderEnergyBoost * uIntensity);
          finalColor += hotCoreCol * (edgeCore * (0.78 + borderWave * 1.15 + mouseProximity * 0.65) * uIntensity);
          finalColor += mix(borderCol, hotPulseCol, clamp(borderWave * 0.7, 0.0, 1.0)) * (vertexGlow * uIntensity * 0.95);
          finalColor += borderCol * (ghostBorder * uIntensity);

          // Couleur de l'intérieur des alvéoles + reflet de facette
          finalColor += fillCol * (fillGlow * (uStyle == 1 ? 1.15 : 0.88));
          finalColor += mix(borderCol, vec3(0.95, 0.98, 1.0), 0.45) * (facetSpec * interiorMask * (0.35 + 0.65 * totalCellEnergy) * uIntensity);

          // Ondes d'énergie colorées (décalées par cellule)
          float pulseEnergy = staggeredWave * 0.82 + borderWave * 0.58 + cellAmbient * 0.35 + mouseProximity * 0.95 + mouseRipple * 0.75;
          finalColor += pulseCol * (pulseEnergy * (fillGlow * 0.72 + (tightBloom + midBloom) * 0.48) * uIntensity);

          // Légère dispersion irisée sur les membranes en style 'organic' (HIGH)
          if (uStyle == 4 && uQualityLevel >= 2) {
            float iris = exp(-abs(distToEdge - 0.04) * 32.0) * (0.25 + 0.65 * totalCellEnergy);
            finalColor += mix(borderCol, pulseCol, 0.5 + 0.5 * sin(cellSeed * 6.2831 + localP.x * 4.0)) * iris * 0.45 * uIntensity;
          }

          finalColor *= depthFade * fresnelBoost;

          // Vignetage périphérique doux pour préserver l'équilibre et la lisibilité UI
          float vignette = 1.0 - smoothstep(0.46, 0.98, length(uv - 0.5));
          finalColor *= vignette;

          float alpha = clamp(
            (totalBorder * 0.72 + fillGlow * (uStyle == 1 ? 0.72 : 0.52) + vertexGlow * 0.55 + ghostBorder * 0.48 + facetSpec * 0.25)
              * depthFade * fresnelBoost * vignette,
            0.0,
            0.96
          );

          gl_FragColor = vec4(finalColor, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -58
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<HexGridProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.borderColor !== undefined) {
      this.borderColorVec.set(newProps.borderColor)
      this.material.uniforms.uBorderColor.value = this.borderColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.fillColor !== undefined) {
      this.fillColorVec.set(newProps.fillColor)
      this.material.uniforms.uFillColor.value = this.fillColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.pulseColor !== undefined) {
      this.pulseColorVec.set(newProps.pulseColor)
      this.material.uniforms.uPulseColor.value = this.pulseColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.borderWidth !== undefined)
      this.material.uniforms.uBorderWidth.value = newProps.borderWidth
    if (newProps.innerGlow !== undefined)
      this.material.uniforms.uInnerGlow.value = newProps.innerGlow
    if (newProps.waveSpread !== undefined)
      this.material.uniforms.uWaveSpread.value = newProps.waveSpread
    if (newProps.perspectiveTilt !== undefined)
      this.material.uniforms.uPerspectiveTilt.value = newProps.perspectiveTilt
    if (newProps.energyWaveIntensity !== undefined)
      this.material.uniforms.uEnergyWaveIntensity.value = newProps.energyWaveIntensity
    if (newProps.bloomStrength !== undefined)
      this.material.uniforms.uBloomStrength.value = newProps.bloomStrength
    if (newProps.style !== undefined) {
      this.material.uniforms.uStyle.value = HEX_GRID_STYLE_MAP[newProps.style] ?? 0
    }
  }

  public onQualityChange(quality: QualityTier): void {
    if (!this.material) return
    const tierVal = quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    this.material.uniforms.uQualityLevel.value = tierVal
  }

  public dispose(): void {
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.material) this.material.dispose()
      this.mesh = null
      this.material = null
    }
  }
}

export const HexGridDefinition: IBrickDefinition<HexGridProps> = {
  type: 'hex_grid',
  category: 'special',
  create: (id, props, context) => new HexGridInstance(id, props, context),
}

BrickRegistry.register(HexGridDefinition)
