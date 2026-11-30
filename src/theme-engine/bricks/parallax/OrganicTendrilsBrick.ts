/**
 * src/theme-engine/bricks/parallax/OrganicTendrilsBrick.ts
 *
 * Brique de silhouettes organiques & vrilles animées (Couche 2 : Intermediate).
 * Vrilles ramifiées procédurales réalistes et rapides (WebGL / ANGLE D3D11 60 FPS) avec :
 * - Ramification récursive exactement raccordée (tige principale → fourches secondaires → vrilles tertiaires fines)
 *   à épaisseur décroissante organique et jonctions fondues
 * - Mouvement de fouet lent et sinueux avec retard de phase progressif racine → pointe (harmoniques irrationnelles)
 * - Veines bioluminescentes fines et sinueuses pulsant de façon irrégulière et asynchrone
 * - Brume sombre rampante multi-octaves au pied des racines ou autour de la brèche
 * - Modes 'edges' (bordures irrégulières, centre libre pour l'UI) et 'vertical_rift' (faille déchirée aux bords irréguliers)
 * - Rendu charnu/humide (normale tubulaire + fibres organiques + spéculaire humide maîtrisé)
 * - Fond fixe par défaut (aucune réaction souris lorsque uMouse == 0)
 * - Adaptation stricte aux 3 paliers de qualité (HIGH, MEDIUM, LOW)
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type TendrilAnchorMode = 'edges' | 'vertical_rift'

export interface OrganicTendrilsProps {
  /** Couleur de la matière sombre des vrilles (défaut #09090b ou uPaletteSecondary). */
  primaryColor?: string
  /** Couleur bioluminescente des veines et du cœur de faille (défaut #ef4444 ou uPaletteAccent). */
  veinColor?: string
  /** Couleur des reflets spéculaires visqueux / ferrofluide (défaut #f8fafc). */
  specularColor?: string
  /** Mode d'ancrage spatial des vrilles (défaut 'edges'). */
  anchorMode?: TendrilAnchorMode
  /** Emprise spatiale vers l'intérieur, bridée en mode edges (0.15 à 0.45, défaut 0.30). */
  reach?: number
  /** Intensité lumineuse des veines bioluminescentes (0.0 à 1.0, défaut 0.55). */
  veinGlow?: number
  /** Brillance spéculaire humide / ferrofluide (0.0 à 1.0, défaut 0.55). */
  specularStrength?: number
  /** Cadence de battement organique des veines (0.0 à 1.5, défaut 0.50). */
  pulseSpeed?: number
  /** Densité et nombre de vrilles principales (0.4 à 2.2, défaut 1.0). */
  density?: number
  /** Vitesse d'ondulation et de mouvement de fouet (0.0 à 1.5, défaut 0.35). */
  speed?: number
  /** Profondeur et sensibilité à la souris/scroll (0.0 à 1.0, défaut 0.40). */
  depth?: number
  /** Contraste et opacité globale (0.2 à 2.0, défaut 1.0). */
  intensity?: number
  /** Variabilité organique des courbures et ramifications (0.0 à 1.0, défaut 0.50). */
  randomness?: number
  /** Densité de la brume sombre rampante au pied des vrilles (0.0 à 1.5, défaut 0.55). */
  baseMist?: number
  /** Richesse et envergure des ramifications secondaires/tertiaires (0.3 à 1.8, défaut 1.0). */
  branching?: number
}

const ANCHOR_MODE_MAP: Record<TendrilAnchorMode, number> = {
  edges: 0,
  vertical_rift: 1,
}

export class OrganicTendrilsInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'organic_tendrils'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: OrganicTendrilsProps
  private primaryColorVec: THREE.Color
  private veinColorVec: THREE.Color
  private specularColorVec: THREE.Color

  constructor(id: string, props: OrganicTendrilsProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.primaryColorVec = new THREE.Color(props.primaryColor ?? '#09090b')
    this.veinColorVec = new THREE.Color(props.veinColor ?? '#ef4444')
    this.specularColorVec = new THREE.Color(props.specularColor ?? '#f8fafc')

    const anchorIdx = ANCHOR_MODE_MAP[props.anchorMode ?? 'edges'] ?? 0
    const reach = props.reach ?? 0.3
    const veinGlow = props.veinGlow ?? 0.55
    const specularStrength = props.specularStrength ?? 0.55
    const pulseSpeed = props.pulseSpeed ?? 0.5
    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.35
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.5
    const baseMist = props.baseMist ?? 0.55
    const branching = props.branching ?? 1.0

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
        uPrimaryColor: { value: this.primaryColorVec },
        uVeinColor: { value: this.veinColorVec },
        uSpecularColor: { value: this.specularColorVec },
        uUseCustomColors: {
          value: Boolean(props.primaryColor || props.veinColor || props.specularColor),
        },
        uAnchorMode: { value: anchorIdx },
        uReach: { value: reach },
        uVeinGlow: { value: veinGlow },
        uSpecularStrength: { value: specularStrength },
        uPulseSpeed: { value: pulseSpeed },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uBaseMist: { value: baseMist },
        uBranching: { value: branching },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.988, 1.0);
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
        uniform vec3 uPrimaryColor;
        uniform vec3 uVeinColor;
        uniform vec3 uSpecularColor;
        uniform bool uUseCustomColors;
        uniform int uAnchorMode;
        uniform float uReach;
        uniform float uVeinGlow;
        uniform float uSpecularStrength;
        uniform float uPulseSpeed;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uBaseMist;
        uniform float uBranching;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Pulsation organique irrégulière (sursauts sporadiques, creux sombres, propagation racine -> pointe)
        float irregularVeinPulse(float t, float s, float seed) {
          float rate = 0.72 + fract(seed * 4.13) * 0.56;
          float travel = t * rate - s * 4.2 + seed * 23.7;
          float env = snoise(vec2(t * 0.28 + seed * 3.7, seed * 11.3));
          float waveA = snoise(vec2(travel * 0.48, seed * 6.1));
          float surge = smoothstep(0.24, 0.88, waveA * 0.75 + env * 0.35);
          float spike = pow(max(0.0, sin(travel * 1.18 + waveA * 2.6)), 7.0) * smoothstep(-0.15, 0.55, env);
          float baseDim = 0.05 + 0.07 * (0.5 + 0.5 * sin(t * 0.41 + seed * 5.0 + s * 2.5));
          return clamp(baseDim + surge * 0.78 + spike * 0.72, 0.0, 1.35);
        }

        // Déplacement latéral en fouet lent avec retard de phase progressif (harmoniques irrationnelles rapides)
        float whipOffset(float s, float t, float seed, float amp) {
          float sc = clamp(s, 0.0, 1.0);
          float flex = pow(sc, 1.62);
          float fA = 3.1 + fract(seed * 2.71) * 2.3;
          float fB = 6.2 + fract(seed * 5.19) * 2.9;
          float organicCurve = sin(sc * fA + seed * 9.3) * 0.62 + cos(sc * fB + seed * 4.7) * 0.28;
          // Onde de fouet lente avec retard de phase racine -> pointe (3 fréquences incommensurables, sans boucle visible)
          float slowRate = 0.72 + fract(seed * 7.13) * 0.42;
          float w1 = sin(t * slowRate - sc * 3.65 + seed * 12.7);
          float w2 = sin(t * (slowRate * 1.618) - sc * 6.10 + seed * 21.3);
          float w3 = sin(t * (slowRate * 0.414) - sc * 2.15 + seed * 3.7);
          float whip = (w1 * 0.56 + w2 * 0.24 + w3 * 0.28) * 0.72;
          return (organicCurve + whip) * flex * amp;
        }

        // Ligne centrale unifiée d'une branche (raccord géométrique exact pour toutes les ramifications)
        float branchCenterX(float s, float len, float bendDir, float curveAmp, float t, float seed) {
          float sc = clamp(s, 0.0, 1.0);
          return bendDir * pow(sc, 1.28) * len * 0.66 + whipOffset(sc, t, seed, curveAmp);
        }

        // Évalue une branche organique (sans bruit Simplex dans la boucle interne -> ultra rapide)
        // Retourne vec4(couverture [0..1], normX [-1..1], veineFine [0..1], sAlong [0..1])
        vec4 evalBranchCurve(
          vec2 local,
          float len,
          float rootRadius,
          float bendDir,
          float curveAmp,
          float t,
          float seed,
          float aa,
          float veinStrength
        ) {
          if (local.y < -rootRadius * 1.8 || local.y > len + rootRadius * 1.4) {
            return vec4(0.0);
          }
          float s = clamp(local.y / max(0.001, len), 0.0, 1.0);
          float cx = branchCenterX(s, len, bendDir, curveAmp, t, seed);
          float dx = local.x - cx;

          // Épaisseur décroissante avec léger évasement charnu à la jonction racine (fillet organique)
          float rootFlare = 1.0 + 0.36 * exp(-s * 12.0);
          float taper = pow(max(0.0, 1.0 - s), 1.18);
          // Irrégularité charnue / noueuse le long du contour (trigo rapide multi-fréquence)
          float nodeSwell = 1.0 + (0.12 * sin(s * 11.5 + seed * 8.3) + 0.07 * sin(s * 25.3 + seed * 3.1)) * (1.0 - s);
          float effRadius = max(0.0004, rootRadius * rootFlare * taper * nodeSwell);

          float overY = max(0.0, -local.y) + max(0.0, local.y - len);
          float dist = length(vec2(dx, overY));

          float subpixelFade = smoothstep(aa * 0.28, aa * 1.25, effRadius);
          float cov = (1.0 - smoothstep(effRadius - aa, effRadius + aa, dist)) * subpixelFade;
          if (cov <= 0.002) return vec4(0.0);

          float normX = clamp(dx / max(0.0008, effRadius), -1.0, 1.0);

          // Veine interne fine et sinueuse (serpente naturellement dans la matière sombre)
          float veinWiggle = (sin(s * 9.5 + seed * 5.1) * 0.22 + cos(s * 17.3 + seed * 2.9) * 0.12);
          float dVein = abs(normX - veinWiggle);
          float veinWidth = mix(0.20, 0.12, s);
          float veinCore = exp(-pow(dVein / veinWidth, 2.0)) * smoothstep(0.92, 0.14, s) * cov * veinStrength;
          return vec4(cov, normX, veinCore, s);
        }

        vec4 mergeBranch(vec4 a, vec4 b) {
          if (b.x <= 0.001) return a;
          if (a.x <= 0.001) return b;
          float sum = max(0.001, a.x + b.x);
          float w = smoothstep(0.15, 0.85, b.x / sum);
          return vec4(max(a.x, b.x), mix(a.y, b.y, w), max(a.z, b.z * 0.94), mix(a.w, b.w, w));
        }

        vec2 rot2(vec2 v, float ang) {
          float c = cos(ang);
          float s = sin(ang);
          return vec2(v.x * c - v.y * s, v.x * s + v.y * c);
        }

        // Réseau de vrilles ancré sur une bordure ou lèvre de faille
        // maxDepth: 0 = tiges principales uniquement (plan arrière flouté), 1 = +secondaires, 2 = +tertiaires
        vec4 evalTendrilEdgeSystem(
          float uCoord,
          float vInward,
          float maxReach,
          float t,
          float layerSeed,
          float scaleMult,
          float aa,
          int maxDepth
        ) {
          float spacing = (0.195 / clamp(uDensity, 0.4, 2.2)) * scaleMult;
          float cellIdx = floor(uCoord / spacing);
          vec4 acc = vec4(0.0);

          for (int k = -1; k <= 1; k++) {
            float idx = cellIdx + float(k);
            float h1 = hash12(vec2(idx, layerSeed * 13.7 + 1.9));
            float h2 = hash12(vec2(idx + 31.4, layerSeed * 7.3 + 5.1));
            float h3 = hash12(vec2(idx + 73.1, layerSeed * 19.1 + 2.7));
            float h4 = hash12(vec2(idx + 119.7, layerSeed * 29.3 + 8.3));

            float clusterBias = sin(idx * 0.85 + layerSeed * 3.1) * 0.16;
            if (h1 + clusterBias < 0.20) continue;

            float rootU = (idx + 0.5 + (h2 - 0.5) * 0.74) * spacing;
            float stemLen = maxReach * (0.44 + h1 * 0.78) * (0.80 + 0.38 * uRandomness);
            float rootRad = (0.0115 + h3 * 0.0115) * scaleMult;
            float leanDir = (h4 - 0.5) * (1.05 + uRandomness * 0.95);
            float whipAmp = stemLen * (0.22 + uRandomness * 0.18);
            float mainSeed = h1 * 17.3 + layerSeed;

            // Angle d'émergence oblique irrégulier (casse l'aspect peigne perpendiculaire)
            float rootTilt = (h2 - 0.5) * (0.68 + 0.32 * uRandomness);
            vec2 localMain = rot2(vec2(uCoord - rootU, vInward + 0.008), rootTilt);

            vec4 mainRes = evalBranchCurve(localMain, stemLen, rootRad, leanDir, whipAmp, t, mainSeed, aa, 1.0);
            acc = mergeBranch(acc, mainRes);

            if (maxDepth >= 1) {
              float branchScale = clamp(uBranching, 0.3, 1.8);
              int secCount = (uQualityLevel == 0) ? 1 : 2;
              for (int b = 0; b < 2; b++) {
                if (b >= secCount) break;
                float fb = float(b);
                float sFork = (b == 0) ? (0.24 + h2 * 0.22) : (0.50 + h3 * 0.22);
                float forkY = sFork * stemLen;
                float forkX = branchCenterX(sFork, stemLen, leanDir, whipAmp, t, mainSeed);
                float parentSlope = atan(forkX, max(0.02, forkY)) * 0.75;

                float side = (b == 0) ? (h3 > 0.5 ? 1.0 : -1.0) : (h3 > 0.5 ? -1.0 : 1.0);
                float branchAngle = parentSlope + side * (0.48 + fract(h2 * 5.7 + fb * 0.37) * 0.36);

                vec2 localSec = rot2(localMain - vec2(forkX, forkY), branchAngle);
                float secLen = stemLen * (0.36 + fract(h1 * 3.1 + fb * 0.51) * 0.24) * branchScale;
                float parentLocalRad = rootRad * pow(max(0.05, 1.0 - sFork), 1.18);
                float secRad = parentLocalRad * 0.62;
                float secSeed = h2 * 29.1 + fb * 11.7 + layerSeed;
                float secBend = side * (0.34 + 0.22 * h4);
                float secTime = t * 1.12 - sFork * 0.75;
                float secWhip = secLen * 0.26;

                vec4 secRes = evalBranchCurve(localSec, secLen, secRad, secBend, secWhip, secTime, secSeed, aa, 0.78);
                secRes.w = clamp(sFork + secRes.w * (1.0 - sFork), 0.0, 1.0);
                acc = mergeBranch(acc, secRes);

                // Ramification tertiaire fine exactement raccordée (HIGH uniquement)
                if (maxDepth >= 2 && branchScale > 0.45) {
                  float sTert = 0.42 + fract(h3 * 4.3 + fb * 0.29) * 0.24;
                  float tForkY = sTert * secLen;
                  float tForkX = branchCenterX(sTert, secLen, secBend, secWhip, secTime, secSeed);
                  float secSlope = atan(tForkX, max(0.015, tForkY)) * 0.75;

                  float tSide = -side;
                  float tAng = secSlope + tSide * (0.48 + h1 * 0.32);
                  vec2 localTert = rot2(localSec - vec2(tForkX, tForkY), tAng);
                  float tertLen = secLen * 0.50 * min(1.25, branchScale);
                  float tertRad = secRad * pow(max(0.05, 1.0 - sTert), 1.15) * 0.58;
                  float tertTime = secTime * 1.15 - sTert * 0.55;

                  vec4 tertRes = evalBranchCurve(
                    localTert,
                    tertLen,
                    tertRad,
                    tSide * 0.34,
                    tertLen * 0.30,
                    tertTime,
                    secSeed + 41.3,
                    aa,
                    0.45
                  );
                  tertRes.w = clamp(sFork + sTert * 0.35 + tertRes.w * 0.35, 0.0, 1.0);
                  acc = mergeBranch(acc, tertRes);
                }
              }
            }
          }

          return acc;
        }

        // Profil déchiré asymétrique des lèvres d'une faille (mode vertical_rift)
        vec2 evalRiftLips(float y, float t, float reachClamped) {
          float vEnv = smoothstep(0.49, 0.11, abs(y));
          float meander = snoise(vec2(y * 2.1, t * 0.14)) * 0.072 * (0.55 + uRandomness)
                        + sin(y * 13.0 + t * 0.3) * 0.008;
          float jagL = snoise(vec2(y * 12.0 - t * 0.16, 2.3)) * 0.020
                     + abs(sin(y * 34.0 + 1.7)) * 0.009;
          float jagR = snoise(vec2(y * 13.2 + t * 0.14, 9.7)) * 0.020
                     + abs(sin(y * 31.5 - 3.4)) * 0.009;
          float pinch = 0.65 + 0.52 * (0.5 + 0.5 * sin(y * 9.5 + 2.1));
          float halfW = (0.016 + reachClamped * 0.086) * vEnv * pinch;
          return vec2(meander - max(0.002, halfW + jagL * vEnv), meander + max(0.002, halfW + jagR * vEnv));
        }

        // Évalue les bordures proches (edges) ou les 2 lèvres déchirées de la faille (vertical_rift)
        vec4 evalFullScene(vec2 p, float aspect, float reachClamped, float t, float layerSeed, float scaleMult, float aa, int maxDepth) {
          vec4 acc = vec4(0.0);
          if (uAnchorMode == 0) {
            float halfW = 0.5 * aspect;
            float halfH = 0.5;
            float vBot = p.y + halfH;
            if (vBot < reachClamped * 1.45) {
              acc = mergeBranch(acc, evalTendrilEdgeSystem(p.x, vBot, reachClamped * 1.15, t, layerSeed + 1.0, scaleMult, aa, maxDepth));
            }
            float vLeft = p.x + halfW;
            if (vLeft < reachClamped * 1.45) {
              acc = mergeBranch(acc, evalTendrilEdgeSystem(p.y + 1.7, vLeft, reachClamped * 1.06, t * 0.93, layerSeed + 5.0, scaleMult, aa, maxDepth));
            }
            float vRight = halfW - p.x;
            if (vRight < reachClamped * 1.45) {
              acc = mergeBranch(acc, evalTendrilEdgeSystem(-p.y + 3.1, vRight, reachClamped * 1.06, t * 1.04, layerSeed + 9.0, scaleMult, aa, maxDepth));
            }
            float vTop = halfH - p.y;
            if (vTop < reachClamped * 1.25) {
              acc = mergeBranch(acc, evalTendrilEdgeSystem(-p.x + 2.3, vTop, reachClamped * 0.84, t * 0.88, layerSeed + 13.0, scaleMult, aa, maxDepth));
            }
          } else {
            vec2 lips = evalRiftLips(p.y, t, reachClamped);
            float vEnv = smoothstep(0.49, 0.12, abs(p.y));
            float lateralReach = (0.14 + reachClamped * 0.70) * (0.34 + 0.66 * vEnv);
            float dRight = p.x - lips.y;
            float dLeft = lips.x - p.x;
            if (dRight > -0.025 && dRight < lateralReach * 1.45) {
              acc = mergeBranch(acc, evalTendrilEdgeSystem(p.y + 0.5, max(0.0, dRight), lateralReach, t, layerSeed + 21.0, scaleMult, aa, maxDepth));
            }
            if (dLeft > -0.025 && dLeft < lateralReach * 1.45) {
              acc = mergeBranch(acc, evalTendrilEdgeSystem(-p.y + 2.7, max(0.0, dLeft), lateralReach, t * 0.95, layerSeed + 37.0, scaleMult, aa, maxDepth));
            }
          }
          return acc;
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float aa = 1.45 / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          float t = uTime * max(0.02, uSpeed);
          // Fond fixe par défaut : aucune interaction souris tant que uMouse == vec2(0.0)
          float mouseActive = step(0.001, length(uMouse));
          vec2 activeMouse = uMouse * mouseActive;
          vec2 mousePos = activeMouse * 0.5 * vec2(aspect, 1.0);
          vec2 parallaxShift = activeMouse * (uDepth * 0.075) + vec2(0.0, uScroll * uDepth * 0.045);

          vec2 pReact = p - parallaxShift;
          if (mouseActive > 0.5 && uDepth > 0.01) {
            vec2 toMouse = pReact - mousePos;
            float dMouse = length(toMouse);
            if (dMouse < 0.36) {
              vec2 pushDir = toMouse / max(0.001, dMouse);
              float pushStr = exp(-dMouse * 8.0) * 0.055 * uDepth;
              pReact += pushDir * pushStr;
            }
          }

          float reachClamped = clamp(uReach, 0.15, 0.45);
          float halfW = 0.5 * aspect;
          float halfH = 0.5;

          float distToAnchor = 1.0;
          float riftInside = 0.0;
          float riftLipRim = 0.0;
          float riftOuterGlow = 0.0;
          float riftEdgeShadow = 0.0;
          float riftSpanStrand = 0.0;

          if (uAnchorMode == 0) {
            float dxBorder = halfW - abs(p.x);
            float dyBorder = halfH - abs(p.y);
            distToAnchor = min(dxBorder, dyBorder);
          } else {
            vec2 riftLips = evalRiftLips(pReact.y, t, reachClamped);
            float vEnv = smoothstep(0.49, 0.11, abs(pReact.y));
            float centerX = 0.5 * (riftLips.x + riftLips.y);
            float halfGap = max(0.002, 0.5 * (riftLips.y - riftLips.x));
            float dFromCenter = abs(pReact.x - centerX);
            float sdRift = dFromCenter - halfGap;
            distToAnchor = max(0.0, sdRift);

            riftInside = (1.0 - smoothstep(-aa * 1.5, aa * 1.5, sdRift)) * vEnv;
            riftLipRim = exp(-pow((sdRift - 0.004) / 0.011, 2.0)) * vEnv;
            riftOuterGlow = exp(-max(0.0, sdRift) * 24.0) * vEnv;
            riftEdgeShadow = exp(-max(0.0, sdRift) * 8.5) * vEnv;

            if (uQualityLevel >= 1 && riftInside > 0.05) {
              float sY = pReact.y * 22.0 + sin(pReact.x * 24.0 + pReact.y * 9.0 + t * 0.4) * 1.4;
              float strandThin = smoothstep(0.95, 0.995, 1.0 - abs(sin(sY)));
              float narrowness = smoothstep(0.075, 0.018, halfGap);
              riftSpanStrand = strandThin * narrowness * riftInside;
            }
          }

          float maxZone = (uAnchorMode == 0) ? (reachClamped * 1.48) : (0.18 + reachClamped * 0.96);
          if (distToAnchor > maxZone && riftOuterGlow <= 0.004) {
            discard;
          }

          vec3 colMatter = uUseCustomColors ? uPrimaryColor : (uPaletteSecondary * 0.28);
          vec3 colVein = uUseCustomColors ? uVeinColor : uPaletteAccent;
          vec3 colSpec = uUseCustomColors ? uSpecularColor : vec3(0.95, 0.96, 1.0);

          // 1. Brume sombre rampante au pied des vrilles (ou autour de la faille)
          float mistAlpha = 0.0;
          if (uBaseMist > 0.01) {
            float mistBand = (uAnchorMode == 0)
              ? (1.0 - smoothstep(0.0, reachClamped * 1.05, distToAnchor))
              : riftEdgeShadow;
            float mistNoise = 0.58;
            if (uQualityLevel >= 1) {
              vec2 mUv = p * 3.1 + vec2(t * 0.14, -t * 0.09);
              float m1 = snoise(mUv) * 0.5 + 0.5;
              if (uQualityLevel >= 2) {
                float m2 = snoise(mUv * 2.2 + vec2(m1 * 0.8 - t * 0.18, 3.1)) * 0.5 + 0.5;
                mistNoise = m1 * 0.56 + m2 * 0.44;
              } else {
                mistNoise = m1;
              }
            }
            float cornerBoost = (uAnchorMode == 0)
              ? (1.0 + 0.35 * smoothstep(0.28, 0.0, max(halfW - abs(p.x), halfH - abs(p.y))))
              : 1.0;
            mistAlpha = clamp(pow(mistBand, 1.28) * (0.38 + 0.82 * mistNoise) * uBaseMist * 0.78 * cornerBoost, 0.0, 0.90);
          }

          vec3 darkMistCol = mix(colMatter * 0.38, vec3(0.02, 0.015, 0.025), 0.55);
          vec3 finalCol = darkMistCol;
          float finalAlpha = mistAlpha;

          // 2. Cœur lumineux irrégulier de la faille déchirée (mode vertical_rift)
          if (uAnchorMode == 1 && (riftInside > 0.005 || riftOuterGlow > 0.008)) {
            float riftPulse = irregularVeinPulse(uTime * max(0.05, uPulseSpeed), abs(pReact.y) * 2.2, 9.4);
            float innerDepth = snoise(vec2(pReact.x * 16.0, pReact.y * 10.0 - t * 0.4)) * 0.5 + 0.5;
            vec3 abyssDark = colVein * 0.28;
            vec3 abyssHot = mix(colVein * 1.15, vec3(1.0, 0.88, 0.72), clamp(innerDepth * 0.65 * riftPulse, 0.0, 0.82));
            vec3 riftCol = mix(abyssDark, abyssHot, clamp(riftInside * (0.45 + 0.65 * innerDepth) * (0.55 + 0.55 * riftPulse), 0.0, 1.0));
            finalCol += colVein * riftOuterGlow * (0.28 + 0.32 * riftPulse) * uVeinGlow;
            finalAlpha = max(finalAlpha, riftOuterGlow * 0.55);
            if (riftInside > 0.005) {
              finalCol = mix(finalCol, riftCol, riftInside);
              finalAlpha = max(finalAlpha, riftInside * 0.96);
            }
            if (riftSpanStrand > 0.01) {
              finalCol = mix(finalCol, colMatter * 0.55, riftSpanStrand * 0.85);
            }
            if (riftLipRim > 0.01) {
              vec3 lipCol = colMatter * 0.62 + colVein * 0.14 * riftPulse;
              finalCol = mix(finalCol, lipCol, clamp(riftLipRim * 0.78, 0.0, 0.85));
              finalAlpha = max(finalAlpha, riftLipRim * 0.82);
            }
          }

          // 3. Plan arrière de vrilles floutées en parallaxe (HIGH uniquement, tiges principales rapides)
          if (uQualityLevel >= 2) {
            vec2 pBack = p - parallaxShift * 0.45;
            vec4 backT = evalFullScene(pBack, aspect, reachClamped * 0.86, t * 0.70, 47.0, 1.22, aa * 3.4, 0);
            if (backT.x > 0.004) {
              float backPulse = irregularVeinPulse(uTime * max(0.05, uPulseSpeed), backT.w, 13.7);
              vec3 backCol = colMatter * 0.62 + colVein * backT.z * uVeinGlow * backPulse * 0.36;
              backCol = mix(backCol, darkMistCol, 0.44);
              float ba = backT.x * 0.72;
              finalCol = mix(finalCol, backCol, ba);
              finalAlpha = max(finalAlpha, ba);
            }
          }

          // 4. Plan principal de vrilles organiques ramifiées (HIGH: 3 niveaux, MEDIUM/LOW: 2 niveaux)
          int fgDepth = (uQualityLevel >= 2) ? 2 : 1;
          vec4 fgT = evalFullScene(pReact, aspect, reachClamped, t, 3.0, 1.0, aa, fgDepth);
          if (fgT.x > 0.004) {
            float cov = fgT.x;
            float normX = fgT.y;
            float vein = fgT.z;
            float sAlong = fgT.w;

            float normZ = sqrt(max(0.04, 1.0 - normX * normX));
            float fiber = (uQualityLevel >= 1)
              ? (snoise(vec2(normX * 4.5 + pReact.x * 16.0, sAlong * 18.0 + pReact.y * 12.0)) * 0.16)
              : 0.0;
            vec3 norm = normalize(vec3(normX + fiber, fiber * 0.65, normZ));

            vec3 lightDir = normalize(vec3(activeMouse.x * uDepth * 0.85 + 0.42, activeMouse.y * uDepth * 0.85 + 0.56, 0.78));
            float diff = 0.28 + 0.72 * max(0.0, dot(norm, lightDir));
            float rootAO = mix(0.48, 1.0, smoothstep(0.0, 0.30, sAlong));
            float edgeDark = mix(0.65, 1.0, pow(normZ, 0.45));
            vec3 tendrilCol = colMatter * diff * rootAO * edgeDark;

            // Reflet humide maîtrisé (sans saturer toute la largeur en blanc)
            if (uQualityLevel >= 1 && uSpecularStrength > 0.01) {
              vec3 halfVec = normalize(lightDir + vec3(0.0, 0.0, 1.0));
              float spec = pow(max(0.0, dot(norm, halfVec)), 46.0) * uSpecularStrength * 0.82;
              float rim = pow(1.0 - max(norm.z, 0.0), 3.4) * uSpecularStrength * 0.26;
              vec3 rimTint = mix(colSpec, colVein, 0.35);
              tendrilCol += colSpec * spec + rimTint * rim;
            }

            // Veines fines sinueuses à pulsation irrégulière (racine -> pointe)
            if (uVeinGlow > 0.01 && vein > 0.005) {
              float seedLocal = floor((pReact.x * 2.6 + pReact.y * 2.6));
              float pulse = irregularVeinPulse(uTime * max(0.05, uPulseSpeed), sAlong, seedLocal * 0.41 + 1.7);
              vec3 hotVein = mix(colVein, vec3(1.0, 0.86, 0.70), clamp(vein * max(0.0, pulse - 0.55) * 0.65, 0.0, 0.58));
              tendrilCol += hotVein * vein * uVeinGlow * (0.20 + pulse * 1.15) * 1.05;
            }

            float rootMistBlend = (1.0 - smoothstep(0.0, 0.16, sAlong)) * mistAlpha * 0.55;
            tendrilCol = mix(tendrilCol, darkMistCol, rootMistBlend);

            finalCol = mix(finalCol, tendrilCol, cov);
            finalAlpha = max(finalAlpha, cov);
          }

          float outAlpha = clamp(finalAlpha * uIntensity, 0.0, 0.96);
          if (outAlpha <= 0.004) {
            discard;
          }

          gl_FragColor = vec4(finalCol, outAlpha);
        }
      `,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -22
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<OrganicTendrilsProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.primaryColor !== undefined) {
      this.primaryColorVec.set(newProps.primaryColor)
      this.material.uniforms.uPrimaryColor.value = this.primaryColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.veinColor !== undefined) {
      this.veinColorVec.set(newProps.veinColor)
      this.material.uniforms.uVeinColor.value = this.veinColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.specularColor !== undefined) {
      this.specularColorVec.set(newProps.specularColor)
      this.material.uniforms.uSpecularColor.value = this.specularColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.anchorMode !== undefined) {
      this.material.uniforms.uAnchorMode.value = ANCHOR_MODE_MAP[newProps.anchorMode] ?? 0
    }
    if (newProps.reach !== undefined) this.material.uniforms.uReach.value = newProps.reach
    if (newProps.veinGlow !== undefined) this.material.uniforms.uVeinGlow.value = newProps.veinGlow
    if (newProps.specularStrength !== undefined)
      this.material.uniforms.uSpecularStrength.value = newProps.specularStrength
    if (newProps.pulseSpeed !== undefined)
      this.material.uniforms.uPulseSpeed.value = newProps.pulseSpeed
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.baseMist !== undefined) this.material.uniforms.uBaseMist.value = newProps.baseMist
    if (newProps.branching !== undefined)
      this.material.uniforms.uBranching.value = newProps.branching
  }

  public onQualityChange(quality: QualityTier): void {
    if (!this.material) return
    this.material.uniforms.uQualityLevel.value =
      quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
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

export const OrganicTendrilsDefinition: IBrickDefinition<OrganicTendrilsProps> = {
  type: 'organic_tendrils',
  category: 'intermediate',
  create: (id, props, context) => new OrganicTendrilsInstance(id, props, context),
}

BrickRegistry.register(OrganicTendrilsDefinition)
