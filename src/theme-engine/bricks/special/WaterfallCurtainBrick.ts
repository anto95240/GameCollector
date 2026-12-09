/**
 * src/theme-engine/bricks/special/WaterfallCurtainBrick.ts
 *
 * Brique Spéciale : Rideau de Cascade Naturelle, Rochers & Embruns (Couche Spéciale).
 * Shader procédural 1 draw call simulant une vraie chute d'eau réaliste :
 * - Parois rocheuses sombres et humides encadrant la gorge sur les côtés (cliffRocks,
 *   s'effaçant automatiquement en mode monde plat courbé arcCurvature > 0.15)
 * - Eau blanche aérée à fines stries verticales fibreuses étirées par la gravité (tau ~ sqrt(y)),
 *   découpée en veines de largeur et de translucidité irrégulières laissant entrevoir la roche
 * - Écume bouillonnante turbulente à la base d'impact
 * - Embruns qui montent depuis la zone d'impact et s'étalent latéralement en brume vaporeuse
 *   devant le pied de la chute et des rochers
 * - Gouttelettes d'eau projetées sur trajectoires balistiques autour de l'impact et des flancs
 * - Fond fixe par défaut (uMouse == 0) et 3 paliers de qualité stricts (HIGH, MEDIUM, LOW).
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export interface WaterfallCurtainProps {
  /** Teinte de la masse d'eau vive en profondeur / ombre (défaut #14b8a6 ou uPalettePrimary). */
  waterColor?: string
  /** Teinte des filets d'eau blanche aérée et de l'écume (défaut #ecfeff ou uPaletteAccent). */
  foamColor?: string
  /** Teinte du halo d'embruns volumétriques à la base (défaut #cffafe ou uPaletteSecondary). */
  mistColor?: string
  /** Courbure de la ligne de crête : 0.0 = falaise droite, 0.35 = bord d'un monde plat (0.0 à 0.5, défaut 0.0). */
  arcCurvature?: number
  /** Vitesse de chute gravitaire de l'eau (0.3 à 1.5, défaut 0.80). */
  flowSpeed?: number
  /** Hauteur et volume de la nappe d'embruns à la base (0.15 à 0.55, défaut 0.35). */
  mistHeight?: number
  /** Largeur relative du rideau d'eau à l'écran (0.3 à 1.0, défaut 0.78). */
  curtainWidth?: number
  /** Finesse et densité des filets d'écume (0.4 à 2.2, défaut 1.0). */
  density?: number
  /** Multiplicateur global de cadence temporelle (0.0 à 1.5, défaut 0.50). */
  speed?: number
  /** Étagement en profondeur et parallaxe souris/scroll (0.0 à 1.0, défaut 0.35). */
  depth?: number
  /** Radiance lumineuse et opacité globale (0.2 à 2.0, défaut 1.05). */
  intensity?: number
  /** Turbulence des filets, irrégularité des bords et embruns (0.0 à 1.0, défaut 0.45). */
  randomness?: number
  /** Degré de translucidité du voile d'eau entre les filets d'écume (0.0 à 1.0, défaut 0.55). */
  translucency?: number
  /** Intensité de l'écume bouillonnante à l'impact en bas de cascade (0.0 à 1.5, défaut 0.85). */
  baseFoamIntensity?: number
  /** Amplitude des variations de vitesse entre les colonnes de chute (0.0 à 1.0, défaut 0.55). */
  speedVariation?: number
  /** Présence des parois rocheuses sombres et humides sur les côtés (0.0 à 1.5, défaut 0.85). */
  cliffRocks?: number
  /** Teinte des rochers sombres humides encadrant la cascade (défaut #0d1519). */
  rockColor?: string
  /** Intensité et densité des gouttelettes d'eau projetées (0.0 à 1.5, défaut 0.90). */
  sprayIntensity?: number
  /** Degré d'aération blanchissant les fines stries verticales de l'eau (0.0 à 1.0, défaut 0.78). */
  aeration?: number
}

export class WaterfallCurtainInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'waterfall_curtain'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: WaterfallCurtainProps
  private waterColorVec: THREE.Color
  private foamColorVec: THREE.Color
  private mistColorVec: THREE.Color
  private rockColorVec: THREE.Color

  constructor(id: string, props: WaterfallCurtainProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.waterColorVec = new THREE.Color(props.waterColor ?? '#14b8a6')
    this.foamColorVec = new THREE.Color(props.foamColor ?? '#ecfeff')
    this.mistColorVec = new THREE.Color(props.mistColor ?? '#cffafe')
    this.rockColorVec = new THREE.Color(props.rockColor ?? '#0d1519')

    const arcCurvature = props.arcCurvature ?? 0.0
    const flowSpeed = props.flowSpeed ?? 0.8
    const mistHeight = props.mistHeight ?? 0.35
    const curtainWidth = props.curtainWidth ?? 0.78
    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.5
    const depth = props.depth ?? 0.35
    const intensity = props.intensity ?? 1.05
    const randomness = props.randomness ?? 0.45
    const translucency = props.translucency ?? 0.55
    const baseFoamIntensity = props.baseFoamIntensity ?? 0.85
    const speedVariation = props.speedVariation ?? 0.55
    const cliffRocks = props.cliffRocks ?? 0.85
    const sprayIntensity = props.sprayIntensity ?? 0.9
    const aeration = props.aeration ?? 0.78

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
        uWaterColor: { value: this.waterColorVec },
        uFoamColor: { value: this.foamColorVec },
        uMistColor: { value: this.mistColorVec },
        uRockColor: { value: this.rockColorVec },
        uUseCustomColors: {
          value: Boolean(props.waterColor || props.foamColor || props.mistColor),
        },
        uArcCurvature: { value: arcCurvature },
        uFlowSpeed: { value: flowSpeed },
        uMistHeight: { value: mistHeight },
        uCurtainWidth: { value: curtainWidth },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uTranslucency: { value: translucency },
        uBaseFoamIntensity: { value: baseFoamIntensity },
        uSpeedVariation: { value: speedVariation },
        uCliffRocks: { value: cliffRocks },
        uSprayIntensity: { value: sprayIntensity },
        uAeration: { value: aeration },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.992, 1.0);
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
        uniform vec3 uWaterColor;
        uniform vec3 uFoamColor;
        uniform vec3 uMistColor;
        uniform vec3 uRockColor;
        uniform bool uUseCustomColors;
        uniform float uArcCurvature;
        uniform float uFlowSpeed;
        uniform float uMistHeight;
        uniform float uCurtainWidth;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uTranslucency;
        uniform float uBaseFoamIntensity;
        uniform float uSpeedVariation;
        uniform float uCliffRocks;
        uniform float uSprayIntensity;
        uniform float uAeration;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Nappe d'eau descendante soyeuse à fines stries verticales blanches (sans effet rayures zébrées)
        // Temps de chute physique tau ~ sqrt(y) : les filets s'étirent réellement en accélérant.
        vec2 waterSheet(float x, float fallTau, float fallDist, float t, float freqX, float freqY, float colSpeed, float seed) {
          float localT = t * colSpeed;
          // Méandre très léger pour garder des stries verticales naturelles de chute d'eau
          float sway = sin(fallTau * 3.1 - localT * 0.45 + x * 2.2 + seed) * (0.003 + fallDist * (0.006 + uRandomness * 0.008));
          float sx = x + sway;

          vec2 st = vec2(sx * freqX, fallTau * freqY - localT);
          float n = snoise(st + vec2(seed, 0.0));
          // Voile doux (0..1) + stries lumineuses progressives (jamais de vallées noires dures)
          float body = smoothstep(-0.85, 0.85, n);
          // Micro-fibres verticales douces modulées par la nappe principale
          float micro = 0.5 + 0.5 * sin(sx * (freqX * 2.75) + n * 1.45 + seed * 3.1);
          float streak = clamp(smoothstep(0.24, 0.92, body) * (0.68 + 0.32 * micro), 0.0, 1.15);
          return vec2(body, streak);
        }

        // Gouttelettes d'eau projetées sur trajectoires balistiques depuis l'impact et les bords
        float ballisticSpray(vec2 p, float uvY, float halfW, float t, float scale, float seed) {
          float sideSign = p.x >= 0.0 ? 1.0 : -1.0;
          vec2 cellSpace = vec2(
            (p.x - sideSign * t * 0.14) * scale,
            (uvY - t * 0.22) * scale * 0.85
          );
          vec2 cell = floor(cellSpace);
          vec2 f = fract(cellSpace);

          float h = hash12(cell + seed);
          if (h < 0.76) return 0.0;

          vec2 rnd = hash22(cell * 1.37 + seed + 9.2);
          float life = fract(t * (0.52 + rnd.x * 0.60) + h * 7.3);
          vec2 dropPos = vec2(
            0.18 + rnd.x * 0.64 + sideSign * (life - 0.5) * 0.20,
            0.18 + rnd.y * 0.64 + (life * 0.42 - life * life * 0.56)
          );
          vec2 d = f - dropPos;
          d.y *= 0.80;
          float r2 = dot(d, d);
          float drop = exp(-r2 * mix(260.0, 120.0, rnd.y));
          float lifeFade = sin(life * 3.14159265);

          float zone = smoothstep(0.68, 0.05, uvY) * smoothstep(halfW * 1.72, halfW * 0.18, abs(p.x));
          float flankZone = smoothstep(0.88, 0.22, uvY)
            * exp(-pow((abs(p.x) - halfW * 0.94) / max(0.08, halfW * 0.34), 2.0))
            * 0.65;

          return drop * lifeFade * clamp(zone + flankZone, 0.0, 1.0) * (0.55 + 0.60 * h);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float curv = clamp(uArcCurvature, 0.0, 0.5);
          float curvedMode = smoothstep(0.12, 0.35, curv);
          float t = uTime * max(0.05, uFlowSpeed) * (0.55 + uSpeed * 1.15);
          float transAmt = clamp(uTranslucency, 0.0, 1.0);
          float foamBaseAmt = clamp(uBaseFoamIntensity, 0.0, 1.5);
          float spdVar = clamp(uSpeedVariation, 0.0, 1.0);
          float rockAmt = clamp(uCliffRocks, 0.0, 1.5) * (1.0 - curvedMode);
          float sprayAmt = clamp(uSprayIntensity, 0.0, 1.5);
          float aerAmt = clamp(uAeration, 0.0, 1.0);

          // Parallaxe globale douce (strictement nulle lorsque uMouse == 0)
          vec2 parallax = uMouse * (uDepth * 0.06) + vec2(0.0, uScroll * uDepth * 0.04);
          vec2 p = vec2((uv.x - 0.5 - parallax.x) * aspect, uv.y - parallax.y);

          // Ligne de crête naturelle (escarpement organique ou arc de monde plat)
          float halfW = clamp(uCurtainWidth, 0.3, 1.0) * 0.38 * aspect;
          float normX = p.x / max(0.15, halfW);
          float crestBase = mix(0.88, 0.78, curv * 2.0);
          float arcDrop = curv * 0.52 * normX * normX;
          float ledgeNoise = snoise(vec2(p.x * 2.2, 1.3)) * 0.026 * (0.55 + uRandomness * 0.6)
            + sin(p.x * 6.4 + 0.9) * 0.007;
          float crestY = crestBase - arcDrop + ledgeNoise;

          // =========================================================================
          // 1. PAROIS ROCHEUSES SOMBRES ET HUMIDES SUR LES CÔTÉS (encadrement falaise)
          // =========================================================================
          float rockMask = 0.0;
          vec3 rockColShaded = uRockColor;
          // Profil de gorge asymétrique gauche/droite (escarpements en gradins naturels, 0 snoise redondant)
          float gorgeL = 0.92 + 0.14 * sin(uv.y * 4.5 + 0.6) + 0.07 * sin(uv.y * 11.2 - 1.3);
          float gorgeR = 0.86 + 0.16 * sin(uv.y * 3.9 - 1.4) + 0.08 * cos(uv.y * 9.8 + 0.7);
          float gorgeFan = 1.0 + (1.0 - uv.y) * 0.12;
          float leftCliffEdge = -halfW * gorgeL * gorgeFan;
          float rightCliffEdge = halfW * gorgeR * gorgeFan;

          if (rockAmt > 0.02) {
            float fwX = max(0.002, fwidth(p.x));
            float distIntoLeftRock = leftCliffEdge - p.x;
            float distIntoRightRock = p.x - rightCliffEdge;
            float distIntoRock = max(distIntoLeftRock, distIntoRightRock);

            float upperCliffTop = crestBase + 0.09 + sin(p.x * 4.5 + 0.6) * 0.032 + cos(p.x * 9.2) * 0.014;
            float belowUpperRim = smoothstep(upperCliffTop + 0.015, upperCliffTop - 0.025, uv.y);

            // Éperon rocheux sombre affleurant en crête qui scinde la chute en 2 veines inégales
            float outcropX = halfW * 0.26;
            float outcropW = halfW * 0.12;
            float outcropShape = (1.0 - smoothstep(outcropW * 0.50, outcropW * 1.12, abs(p.x - outcropX + sin(uv.y * 10.0) * 0.012)))
              * smoothstep(crestY - 0.16, crestY - 0.01, uv.y)
              * smoothstep(crestY + 0.06, crestY + 0.005, uv.y);

            float sideWall = smoothstep(-0.012 - fwX, 0.020 + fwX, distIntoRock) * belowUpperRim;
            rockMask = clamp(max(sideWall, outcropShape * 0.94) * clamp(rockAmt, 0.0, 1.0), 0.0, 1.0);

            if (rockMask > 0.004) {
              // Relief rocheux stratifié 2.5D (1 seul snoise pour tenir 60 FPS)
              vec2 rCoord = vec2(p.x * 3.2, uv.y * 6.2);
              float rN = snoise(rCoord);
              float strata = sin(uv.y * 26.0 + rN * 2.2) * 0.5 + 0.5;
              float fracture = abs(sin(p.x * 11.0 + uv.y * 4.5 + rN * 1.8));
              float facet = clamp(0.45 + rN * 0.42 + (strata - 0.5) * 0.28 + fracture * 0.18, 0.16, 1.35);
              float faceSide = p.x > 0.0 ? 1.18 : 0.90;
              float rockWetEdge = exp(-max(0.0, distIntoRock) * 6.5);
              // Reflet spéculaire humide net sur les arêtes proches de l'eau (rend les rochers bien lisibles)
              float rimGlow = exp(-max(0.0, distIntoRock) * 14.0) * (0.24 + 0.22 * strata);
              float wetSpec = pow(clamp(facet * 0.85, 0.0, 1.0), 3.2) * rockWetEdge * 0.40;
              vec3 baseRock = mix(uRockColor * 1.35, vec3(0.11, 0.16, 0.18), 0.35) * facet * faceSide;
              baseRock *= mix(1.0, 0.72, rockWetEdge * 0.7);
              if (uQualityLevel >= 2) {
                float moss = smoothstep(0.48, 0.82, rN * 0.5 + 0.5) * smoothstep(0.32, 0.82, uv.y) * (1.0 - rockWetEdge * 0.55);
                baseRock = mix(baseRock, vec3(0.06, 0.15, 0.10), moss * 0.45);
              }
              rockColShaded = baseRock + vec3(0.48, 0.64, 0.70) * (wetSpec + rimGlow * 0.35);
              rockColShaded *= mix(0.68, 1.08, smoothstep(0.0, 0.78, uv.y));
            }
          }

          if (uv.y > crestY + 0.08 && rockMask <= 0.004) {
            discard;
          }

          float fallDist = max(0.0, crestY - uv.y);
          float fallTau = (sqrt(0.12 + fallDist * 2.55) - sqrt(0.12)) * 0.94;
          float radialFan = curv * 0.28 * fallDist;
          float sampleX = p.x / (1.0 + radialFan);

          // =========================================================================
          // 2. LARGEUR & TRANSLUCIDITÉ IRRÉGULIÈRES DU RIDEAU
          // =========================================================================
          float edgeIrreg = sin(uv.y * 7.5 - t * 1.05 + sign(p.x) * 2.1) * 0.020
            + sin(uv.y * 15.0 - t * 1.8) * 0.008 * (0.4 + uRandomness);
          float leftEdge = leftCliffEdge - 0.015 + edgeIrreg;
          float rightEdge = rightCliffEdge + 0.015 + edgeIrreg;
          float edgeMaskL = smoothstep(leftEdge - halfW * 0.08, leftEdge + halfW * 0.15, sampleX);
          float edgeMaskR = 1.0 - smoothstep(rightEdge - halfW * 0.15, rightEdge + halfW * 0.08, sampleX);
          float edgeMask = edgeMaskL * edgeMaskR;

          // Veines de chute asymétriques (torrent principal gauche-centre + chute secondaire à droite + voiles fins)
          float dScale = clamp(uDensity, 0.4, 2.2);
          float rockSplit = 1.0 - exp(-pow((sampleX - halfW * 0.26) / max(0.032, halfW * 0.115), 2.0)) * (0.72 * clamp(rockAmt, 0.0, 1.0));
          float splitMacro = snoise(vec2(sampleX * 2.6 * dScale, 1.9)) * 0.5 + 0.5;
          float splitFine = 0.5 + 0.5 * sin(sampleX * 13.5 * dScale + splitMacro * 2.2);
          float columnProfile = clamp((splitMacro * 0.68 + splitFine * 0.32) * rockSplit, 0.0, 1.0);
          // Vraies zones translucides entre les colonnes denses
          float columnMod = mix(0.22, 1.0, smoothstep(0.14, 0.72, columnProfile + (1.0 - uRandomness) * 0.16));

          float centerVelBias = mix(0.78, 1.18, 1.0 - clamp(abs(normX), 0.0, 1.0));
          float colSpeed = mix(1.0, (0.68 + 0.64 * columnProfile) * centerVelBias, spdVar);

          float belowCrest = smoothstep(crestY + 0.020, crestY - 0.042, uv.y);
          float abyssDissolve = mix(1.0, smoothstep(0.0, 0.24, uv.y), curvedMode);
          float curtainEnv = edgeMask * belowCrest * columnMod * abyssDissolve;

          // =========================================================================
          // 3. EAU BLANCHE SOYEUSE À FINES STRIES VERTICALES (optimisée 60 FPS)
          // =========================================================================
          float waterBody = 0.0;
          float foamRibbons = 0.0;
          float fineStreaks = 0.0;
          float fallingSurges = 0.0;
          float sparkleSpray = 0.0;

          // Ne calcule les strates d'eau que sur les pixels hors roche opaque (gros gain GPU en HIGH)
          if (curtainEnv > 0.004 && rockMask < 0.96) {
            if (uQualityLevel == 0) {
              vec2 s1 = waterSheet(sampleX, fallTau, fallDist, t * 1.48, 11.5 * dScale, 2.0, colSpeed, 1.2);
              waterBody = 0.34 + 0.66 * s1.x;
              foamRibbons = smoothstep(0.26, 0.88, s1.y);
              fineStreaks = s1.y * 0.58;
            } else {
              // Strate 1 (voile d'eau large + paquets blancs tombants)
              float backX = sampleX + uMouse.x * uDepth * 0.018;
              vec2 back = waterSheet(backX, fallTau, fallDist, t * 1.02, 6.8 * dScale, 1.75, colSpeed * 0.86, 2.4);

              // Strate 2 (fines stries verticales fibreuses blanches)
              vec2 mid = waterSheet(sampleX, fallTau, fallDist, t * 1.66, 15.5 * dScale, 2.35, colSpeed, 13.7);
              waterBody = clamp(0.22 + back.x * 0.44 + mid.x * 0.46, 0.0, 1.0);
              foamRibbons = clamp(back.y * 0.44 + mid.y * 0.72, 0.0, 1.18);
              fineStreaks = mid.y * 0.68;
              fallingSurges = smoothstep(0.40, 0.86, back.x) * (0.45 + 0.55 * mid.x);

              if (uQualityLevel >= 2) {
                // Strate 3 (très fines fibres d'écume aérées + scintillements, 1 seul snoise léger)
                float frontX = sampleX - uMouse.x * uDepth * 0.026;
                vec2 front = waterSheet(frontX, fallTau, fallDist, t * 2.28, 25.0 * dScale, 2.95, colSpeed * 1.15, 31.1);
                float aerationGrow = smoothstep(0.05, 0.52, fallDist);
                foamRibbons = clamp(foamRibbons + front.y * (0.34 + 0.28 * aerationGrow), 0.0, 1.32);
                fineStreaks = clamp(fineStreaks + front.y * 0.52, 0.0, 1.25);

                float glint = front.x * mid.y * (0.5 + 0.5 * sin(frontX * 48.0 - t * 5.2));
                sparkleSpray = pow(clamp(glint, 0.0, 1.0), 5.0) * 0.75;
              }
            }
          }

          // Lèvre d'écume blanche au basculement de la crête
          float lipBand = exp(-pow((uv.y - (crestY - 0.014)) / 0.028, 2.0)) * edgeMask * columnMod;
          float lipBreak = 0.48 + 0.52 * (0.5 + 0.5 * sin(sampleX * 13.0 + t * 1.7) * cos(sampleX * 6.8 - t * 1.1));
          float lipFoam = lipBand * lipBreak * 0.88;

          // =========================================================================
          // 4. ÉCUME BOUILLONNANTE À LA BASE D'IMPACT (plunge pool boil)
          // =========================================================================
          float impactFootprint = smoothstep(halfW * 1.28, halfW * 0.25, abs(p.x));
          float baseFoam = 0.0;
          float baseFoamDepth = 0.5;
          if (foamBaseAmt > 0.02 && uv.y < 0.38 && impactFootprint > 0.005) {
            float surgeH = 0.16 + 0.10 * columnProfile + 0.028 * sin(p.x * 6.5 + t * 1.7);
            float boilEnv = smoothstep(surgeH + 0.11, 0.015, uv.y) * impactFootprint;
            float spreadX = p.x * (5.2 * dScale) - sign(p.x + 1e-4) * t * 0.65;
            vec2 foamUv = vec2(spreadX, uv.y * 8.5 - t * 1.35);
            float f1 = snoise(foamUv) * 0.5 + 0.5;
            float f2 = (uQualityLevel >= 2)
              ? (snoise(foamUv * 2.05 + vec2(-sign(p.x + 1e-4) * t * 0.55, -t * 1.75)) * 0.5 + 0.5)
              : (0.5 + 0.5 * sin(foamUv.x * 3.1 + foamUv.y * 2.4));
            float froth = smoothstep(0.18, 0.80, f1 * 0.62 + f2 * 0.38);
            float baseCore = smoothstep(0.16, 0.0, uv.y) * 0.72;
            baseFoam = boilEnv * clamp(froth * 0.94 + baseCore, 0.0, 1.22) * foamBaseAmt * (1.0 - curvedMode * 0.72);
            baseFoamDepth = f1 * 0.6 + f2 * 0.4;
          }

          // =========================================================================
          // 5. EMBRUNS QUI MONTENT ET S'ÉTALENT EN BRUME + GOUTTELETTES PROJETÉES
          // =========================================================================
          float mistH = clamp(uMistHeight, 0.15, 0.55);
          // La brume monte assez haut et s'étale largement sur les côtés (devant les rochers sombres)
          float mistSpreadWidth = halfW * (1.55 + uv.y * 1.85);
          float mistEnv = smoothstep(mistH + 0.40, 0.0, uv.y) * smoothstep(mistSpreadWidth, halfW * 0.10, abs(p.x));
          float risingMist = 0.0;
          if (mistEnv > 0.005) {
            float windDrift = uMouse.x * uDepth * 0.36 + sin(uTime * 0.26) * 0.05;
            float outwardSpread = sign(p.x + 1e-4) * t * 0.24 * smoothstep(0.0, 0.38, uv.y);
            float riseExpand = 1.0 - uv.y * 0.38;
            vec2 plumeUv = vec2(p.x * 1.8 * riseExpand - outwardSpread - windDrift * (0.4 + uv.y * 1.5), uv.y * 2.5 - t * 0.45);
            float m1 = snoise(plumeUv) * 0.5 + 0.5;

            float billow = m1;
            if (uQualityLevel >= 1) {
              vec2 plumeUv2 = vec2(
                p.x * 3.5 * riseExpand - outwardSpread * 1.3 - windDrift * (0.7 + uv.y * 1.9) + sin(uv.y * 4.4 - t * 0.6) * 0.14,
                uv.y * 4.3 - t * 0.74
              );
              float m2 = snoise(plumeUv2) * 0.5 + 0.5;
              billow = m1 * 0.56 + m2 * 0.44;
            }

            float mistStrength = mix(0.92, 0.56, curvedMode);
            float heightSoft = mix(1.0, 0.28, smoothstep(0.08, mistH + 0.34, uv.y));
            risingMist = mistEnv * smoothstep(0.16, 0.80, billow) * mistStrength * heightSoft;
          }

          // Gouttelettes projetées balistiquement (HIGH : 2 échelles, MEDIUM : 1 échelle, LOW : 0)
          float sprayDrops = 0.0;
          if (sprayAmt > 0.02 && uQualityLevel >= 1) {
            sprayDrops += ballisticSpray(p, uv.y, halfW, t, 14.0 * dScale, 11.3);
            if (uQualityLevel >= 2) {
              sprayDrops += ballisticSpray(p, uv.y, halfW, t * 1.20, 22.0 * dScale, 41.7) * 0.72;
            }
            sprayDrops = clamp(sprayDrops * sprayAmt, 0.0, 1.15);
          }

          // =========================================================================
          // 6. COULEURS NATURELLES (EAU BLANCHE SOYEUSE + TRANSLUCIDITÉ + ROCHERS)
          // =========================================================================
          vec3 colWater = uUseCustomColors ? uWaterColor : uPalettePrimary;
          vec3 colFoam = uUseCustomColors ? uFoamColor : uPaletteAccent;
          vec3 colMist = uUseCustomColors ? uMistColor : mix(colFoam, uPaletteSecondary, 0.24);

          // Blanc naturel d'eau aérée lumineuse + teinte d'eau douce (jamais de rayures noires)
          vec3 aeratedWhite = mix(vec3(0.92, 0.96, 0.98), colFoam, 0.42);
          vec3 shadedWaterCol = mix(mix(colWater * 0.55, vec3(0.28, 0.44, 0.48), 0.55), aeratedWhite * 0.72, 0.42);

          float sunSheen = exp(-pow((p.x - uMouse.x * uDepth * 0.40 + halfW * 0.16) * 1.35, 2.0)) * 0.22;
          float fallAeration = mix(0.35, 1.0, smoothstep(0.02, 0.42, fallDist)) * aerAmt;
          float whiteMix = clamp(
            0.22 * fallAeration
            + foamRibbons * (0.58 + 0.30 * fallAeration)
            + fineStreaks * (0.28 + 0.22 * fallAeration)
            + fallingSurges * 0.24
            + lipFoam * 0.80,
            0.0,
            0.97
          );
          float shadeGrad = mix(0.82, 1.06, waterBody) * mix(0.88, 1.05, smoothstep(0.0, 0.72, uv.y));
          vec3 waterCol = mix(shadedWaterCol * (shadeGrad + sunSheen), aeratedWhite * (0.90 + 0.14 * sunSheen), whiteMix);
          waterCol += vec3(0.97, 0.99, 1.0) * sparkleSpray;

          // Translucidité irrégulière : les colonnes denses sont bien blanches, les voiles fins laissent voir le fond/roche
          float baseVeilAlpha = mix(0.34, 0.08, transAmt);
          float bodyAlpha = mix(0.32, 0.18, transAmt) * waterBody;
          float waterAlpha = clamp(
            curtainEnv * (baseVeilAlpha + bodyAlpha + whiteMix * 0.58 + lipFoam * 0.44),
            0.0,
            0.92
          );

          float backdropCliffAlpha = (rockAmt > 0.02)
            ? edgeMask * belowCrest * smoothstep(0.0, 0.16, uv.y) * 0.34 * clamp(rockAmt, 0.0, 1.0)
            : 0.0;
          vec3 backdropCliffCol = uRockColor * 0.65;

          float foamAlpha = clamp(baseFoam * 0.94, 0.0, 0.95);
          float mistAlpha = clamp(risingMist * 0.70, 0.0, 0.76);
          float dropAlpha = clamp(sprayDrops * 0.88, 0.0, 0.90);

          vec3 foamCol = mix(mix(colMist, aeratedWhite, 0.75) * 0.88, aeratedWhite * 1.04, baseFoamDepth);
          vec3 mistLit = mix(colMist, aeratedWhite, 0.52) * (0.88 + 0.16 * sunSheen);
          vec3 dropCol = mix(aeratedWhite, vec3(1.0), 0.55);

          vec3 compCol = backdropCliffCol;
          float compAlpha = backdropCliffAlpha;

          float rockCompA = rockMask + compAlpha * (1.0 - rockMask);
          compCol = mix(compCol, rockColShaded, clamp(rockMask / max(0.001, rockCompA), 0.0, 1.0));
          compAlpha = rockCompA;

          float wAlphaEff = waterAlpha * (1.0 - rockMask * 0.75);
          float afterWaterA = wAlphaEff + compAlpha * (1.0 - wAlphaEff);
          compCol = mix(compCol, waterCol, clamp(wAlphaEff / max(0.001, afterWaterA), 0.0, 1.0));
          compAlpha = afterWaterA;

          float afterFoamA = foamAlpha + compAlpha * (1.0 - foamAlpha * 0.84);
          compCol = mix(compCol, foamCol, clamp(foamAlpha / max(0.001, afterFoamA), 0.0, 0.96));
          compAlpha = afterFoamA;

          float afterMistA = mistAlpha + compAlpha * (1.0 - mistAlpha * 0.60);
          compCol = mix(compCol, mistLit, clamp((mistAlpha * 0.88) / max(0.001, afterMistA), 0.0, 0.86));
          compAlpha = afterMistA;

          float afterDropA = dropAlpha + compAlpha * (1.0 - dropAlpha * 0.75);
          compCol = mix(compCol, dropCol, clamp(dropAlpha / max(0.001, afterDropA), 0.0, 0.92));
          compAlpha = afterDropA;

          float outAlpha = clamp(compAlpha * clamp(uIntensity, 0.2, 2.0), 0.0, 0.97);
          if (outAlpha <= 0.004) {
            discard;
          }

          gl_FragColor = vec4(compCol, outAlpha);
        }
      `,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -36
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<WaterfallCurtainProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.waterColor !== undefined) {
      this.waterColorVec.set(newProps.waterColor)
      this.material.uniforms.uWaterColor.value = this.waterColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.foamColor !== undefined) {
      this.foamColorVec.set(newProps.foamColor)
      this.material.uniforms.uFoamColor.value = this.foamColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.mistColor !== undefined) {
      this.mistColorVec.set(newProps.mistColor)
      this.material.uniforms.uMistColor.value = this.mistColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.rockColor !== undefined) {
      this.rockColorVec.set(newProps.rockColor)
      this.material.uniforms.uRockColor.value = this.rockColorVec
    }
    if (newProps.arcCurvature !== undefined)
      this.material.uniforms.uArcCurvature.value = newProps.arcCurvature
    if (newProps.flowSpeed !== undefined)
      this.material.uniforms.uFlowSpeed.value = newProps.flowSpeed
    if (newProps.mistHeight !== undefined)
      this.material.uniforms.uMistHeight.value = newProps.mistHeight
    if (newProps.curtainWidth !== undefined)
      this.material.uniforms.uCurtainWidth.value = newProps.curtainWidth
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.translucency !== undefined)
      this.material.uniforms.uTranslucency.value = newProps.translucency
    if (newProps.baseFoamIntensity !== undefined)
      this.material.uniforms.uBaseFoamIntensity.value = newProps.baseFoamIntensity
    if (newProps.speedVariation !== undefined)
      this.material.uniforms.uSpeedVariation.value = newProps.speedVariation
    if (newProps.cliffRocks !== undefined)
      this.material.uniforms.uCliffRocks.value = newProps.cliffRocks
    if (newProps.sprayIntensity !== undefined)
      this.material.uniforms.uSprayIntensity.value = newProps.sprayIntensity
    if (newProps.aeration !== undefined) this.material.uniforms.uAeration.value = newProps.aeration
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

export const WaterfallCurtainDefinition: IBrickDefinition<WaterfallCurtainProps> = {
  type: 'waterfall_curtain',
  category: 'special',
  create: (id, props, context) => new WaterfallCurtainInstance(id, props, context),
}

BrickRegistry.register(WaterfallCurtainDefinition)
