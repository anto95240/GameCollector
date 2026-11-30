/**
 * src/theme-engine/bricks/parallax/ParallaxMountainsBrick.ts
 *
 * Brique de silhouettes de Montagnes en Parallaxe (Couche 2 : Intermediate).
 * Massif alpin réaliste étagé sur 3 à 5 plans selon le palier de qualité :
 * - Crêtes générées par bruit multifractal à crêtes (Ridged Multifractal) avec érosion,
 *   versants raides asymétriques et vallées en V naturelles
 * - Relief 2.5D véritablement sculpté (arêtes descendantes obliques, contreforts et couloirs
 *   érodés sans aucune bande verticale artificielle) : face éclairée vs face dans l'ombre
 * - Sommets enneigés, névés dans les couloirs et parois rocheuses sombres émergeant de la neige
 * - Nappes de brume d'altitude dérivant dans les vallées entre chaque plan
 * - Perspective atmosphérique progressive (désaturation et éclaircissement avec la distance)
 * - Fond fixe par défaut (uMouse == 0) et adaptation aux 3 paliers (HIGH: 5 plans, MEDIUM: 4, LOW: 3)
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Silhouette Montagnes.
 */
export interface ParallaxMountainsProps {
  /** Teinte de la roche à l'ombre (défaut #0b1329 ou uPaletteSecondary * 0.35). */
  rockColor?: string
  /** Teinte des crêtes illuminées au soleil rasant (défaut #475569 ou uPalettePrimary * 0.55). */
  sunColor?: string
  /** Teinte de la brume d'altitude et de vallée (défaut #1e293b ou uPaletteSecondary * 0.6). */
  mistColor?: string
  /** Densité et fréquence des sommets / pics (défaut 1.0). */
  density?: number
  /** Vitesse de dérive lente des brumes d'altitude (défaut 0.15). */
  speed?: number
  /** Écartement en profondeur et parallaxe souris/scroll (défaut 0.35). */
  depth?: number
  /** Contraste d'éclairage rasant et opacité globale (défaut 1.0). */
  intensity?: number
  /** Variabilité géologique et asymétrie des pics (défaut 0.45). */
  randomness?: number
  /** Seuil d'apparition des sommets enneigés et névés (0.0 = aucun, 1.0 = forte neige, défaut 0.6). */
  snowLevel?: number
  /** Angle d'incidence de la lumière solaire en radians (défaut 0.75). */
  sunAngle?: number
  /** Intensité de la brume d'altitude entre les plans et de la désaturation lointaine (0.0 à 1.3, défaut 0.65). */
  hazeStrength?: number
  /** Teinte de la neige au soleil (défaut #eef4ff). */
  snowColor?: string
}

export class ParallaxMountainsInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'parallax_mountains'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: ParallaxMountainsProps
  private rockColorVec: THREE.Color
  private sunColorVec: THREE.Color
  private mistColorVec: THREE.Color
  private snowColorVec: THREE.Color

  constructor(id: string, props: ParallaxMountainsProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.rockColorVec = new THREE.Color(props.rockColor ?? '#0b1329')
    this.sunColorVec = new THREE.Color(props.sunColor ?? '#475569')
    this.mistColorVec = new THREE.Color(props.mistColor ?? '#1e293b')
    this.snowColorVec = new THREE.Color(props.snowColor ?? '#eef4ff')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.15
    const depth = props.depth ?? 0.35
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.45
    const snowLevel = props.snowLevel ?? 0.6
    const sunAngle = props.sunAngle ?? 0.75
    const hazeStrength = props.hazeStrength ?? 0.65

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
        uRockColor: { value: this.rockColorVec },
        uSunColor: { value: this.sunColorVec },
        uMistColor: { value: this.mistColorVec },
        uSnowColor: { value: this.snowColorVec },
        uUseCustomColors: {
          value: Boolean(props.rockColor || props.sunColor || props.mistColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uSnowLevel: { value: snowLevel },
        uSunAngle: { value: sunAngle },
        uHazeStrength: { value: hazeStrength },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.993, 1.0);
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
        uniform vec3 uRockColor;
        uniform vec3 uSunColor;
        uniform vec3 uMistColor;
        uniform vec3 uSnowColor;
        uniform bool uUseCustomColors;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uSnowLevel;
        uniform float uSunAngle;
        uniform float uHazeStrength;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Désaturation perceptive (perspective atmosphérique sur les chaînes lointaines)
        vec3 desaturate(vec3 col, float amount) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          return mix(col, vec3(lum), clamp(amount, 0.0, 1.0));
        }

        // Bruit multifractal à crêtes érodées : combine massifs pyramidaux asymétriques,
        // vallées en V profondes et arêtes secondaires ciselées par l'érosion
        float erodedAlpineRidge(float x, float freq, float seed, int octaves) {
          // Distorsion géologique asymétrique (pente raide d'un côté, longue arête de l'autre)
          float macroWarp = snoise(vec2(x * freq * 0.36 + seed, seed * 0.71)) * (0.18 + 0.24 * uRandomness);
          float wx = x + macroWarp / max(0.35, freq);

          // Enveloppe macro de massifs et vallées larges (évite une ligne de dents de scie uniformes)
          float massifN = snoise(vec2(wx * freq * 0.44 + seed * 1.3, seed * 0.5 + 2.7)) * 0.5 + 0.5;
          float valleyCarve = smoothstep(0.08, 0.92, massifN);
          float macroHeight = 0.24 + 0.76 * pow(valleyCarve, 0.85);

          float value = 0.0;
          float amplitude = 0.52;
          float f = freq;
          float weight = 1.0;

          for (int i = 0; i < 6; i++) {
            if (i >= octaves) break;
            float n = snoise(vec2(wx * f + seed + float(i) * 11.3, float(i) * 4.7 + seed * 0.37));
            // Profil pyramidal anguleux (crête nette en toit + flancs rectilignes érodés, sans U arrondis)
            float ridge = 1.0 - abs(n);
            // Adoucissement microscopique uniquement au sommet exact pour un profil rocheux naturel
            ridge = clamp(ridge, 0.0, 1.0);
            ridge = mix(ridge, ridge * ridge, i == 0 ? 0.22 : 0.42);
            // Pondération multifractale : l'érosion cisèle davantage les crêtes que les fonds de vallée
            ridge *= weight;
            value += ridge * amplitude;
            weight = clamp(ridge * 1.55 + 0.22, 0.24, 1.0);
            f *= 2.08;
            amplitude *= 0.47;
          }

          return clamp(value * macroHeight, 0.0, 1.25);
        }

        // Champ 2D sculpté des arêtes descendantes, éperons et couloirs d'érosion
        // Ancré sur la profondeur sous la crête afin que les arêtes divergent obliquement des sommets
        float mountainFaceRelief(vec2 p, float depthBelow, float freq, float seed, int detailLevel) {
          // Déviation sinueuse d'une arête principale descendant vers le spectateur
          float snake = snoise(vec2(p.x * freq * 1.35 + seed * 0.9, p.y * freq * 2.25 + seed * 0.4));
          float xA = p.x + snake * (0.04 + depthBelow * 0.48) / max(0.45, freq);

          // Deux familles d'éperons obliques (versant gauche et versant droit) créant de vraies facettes 3D
          vec2 qL = vec2((xA + depthBelow * 0.52) * freq * 1.85 + seed, p.y * freq * 1.65 + seed * 0.3);
          vec2 qR = vec2((xA - depthBelow * 0.52) * freq * 1.85 + seed + 7.1, p.y * freq * 1.65 - seed * 0.4);
          float rL = 1.0 - abs(snoise(qL));
          float rR = 1.0 - abs(snoise(qR));
          float mainSpur = max(rL, rR);

          if (detailLevel <= 0) {
            return mainSpur;
          }

          // Second niveau d'érosion : ravines et couloirs secondaires perpendiculaires aux crêtes
          vec2 q2 = vec2(xA * freq * 3.9 + depthBelow * freq * 1.3 + seed * 1.7, p.y * freq * 4.4 - seed);
          float gully = 1.0 - abs(snoise(q2));
          float res = mainSpur * 0.64 + gully * 0.36;

          if (detailLevel >= 2) {
            // Micro-reliefs de roches fracturées et strates géologiques inclinées
            vec2 q3 = vec2(p.x * freq * 9.5 + p.y * freq * 3.8 + seed, p.y * freq * 11.5);
            float crag = 1.0 - abs(snoise(q3));
            res = res * 0.84 + crag * 0.16;
          }
          return res;
        }

        // Évalue un plan de chaîne montagneuse (crête érodée + facettes 2.5D éclairées/ombre + neige + perspective)
        vec4 evaluateMountainPlane(
          vec2 uv,
          float aspect,
          float baseAltitude,
          float ridgeHeight,
          float freq,
          float seed,
          float parallaxRatio,
          float distanceFactor,   // 0 = avant-plan proche, 1 = horizon très lointain
          vec3 rockCol,
          vec3 litCol,
          vec3 mistCol,
          vec3 snowColBase,
          vec2 mouse,
          float aa
        ) {
          float shiftX = mouse.x * uDepth * parallaxRatio * 1.35;
          float shiftY = mouse.y * uDepth * parallaxRatio * 0.28 + uScroll * parallaxRatio * 0.16;
          float px = (uv.x - 0.5) * aspect + shiftX;
          float py = uv.y + shiftY;

          int octs = (uQualityLevel >= 2) ? 6 : (uQualityLevel == 1 ? 4 : 3);
          float effFreq = freq * clamp(uDensity, 0.4, 2.2);
          float ridgeShape = erodedAlpineRidge(px, effFreq, seed, octs);
          float ridgeY = baseAltitude + ridgeShape * ridgeHeight;

          float mask = 1.0 - smoothstep(ridgeY - aa, ridgeY + aa, py);
          if (mask <= 0.004) {
            return vec4(0.0);
          }

          float depthBelow = max(0.0, ridgeY - py);
          float depthRatio = clamp(depthBelow / max(0.01, ridgeHeight), 0.0, 1.0);

          // Direction du soleil depuis uSunAngle (cos = gauche/droite, sin = élévation)
          float sunDirX = cos(uSunAngle);
          float sunElev = sin(uSunAngle);
          vec3 lightDir = normalize(vec3(sunDirX, max(0.22, sunElev), 0.34));

          // 1. Orientation de la crête au sommet (ancrée sur une coordonnée sinueuse qui serpente en descendant
          //    pour ne JAMAIS créer de bandes verticales rectilignes)
          float ridgeSnake = snoise(vec2(px * effFreq * 1.45 + seed, py * effFreq * 2.4 + seed * 0.6))
                           * (0.06 + depthBelow * 0.62) / max(0.5, effFreq);
          float ridgeSampleX = px + ridgeSnake;
          float epsX = 0.0065 / max(0.6, effFreq);
          int slopeOcts = min(octs, 4);
          float rL = erodedAlpineRidge(ridgeSampleX - epsX, effFreq, seed, slopeOcts) * ridgeHeight;
          float rR = erodedAlpineRidge(ridgeSampleX + epsX, effFreq, seed, slopeOcts) * ridgeHeight;
          float crestSlope = (rR - rL) / (2.0 * epsX);

          // 2. Gradient 2D véritable du relief d'arêtes descendantes et de couloirs
          float e2 = 0.009 / max(0.65, effFreq);
          int detailLvl = (uQualityLevel >= 2 && distanceFactor < 0.72) ? 2 : (uQualityLevel >= 1 ? 1 : 0);
          float fC = mountainFaceRelief(vec2(px, py), depthBelow, effFreq, seed + 17.3, detailLvl);
          float fX = mountainFaceRelief(vec2(px + e2, py), depthBelow, effFreq, seed + 17.3, detailLvl);
          float fY = mountainFaceRelief(vec2(px, py + e2), depthBelow, effFreq, seed + 17.3, detailLvl);
          float gradX = clamp((fX - fC) / e2, -3.2, 3.2);
          float gradY = clamp((fY - fC) / e2, -3.2, 3.2);

          // Couloirs d'érosion encaissés (creux entre deux arêtes rocheuses)
          float gullyMask = smoothstep(0.64, 0.24, fC);
          // Transition fluide : près de la crête le versant suit la silhouette ; plus bas les arêtes 2D sculptent la face
          float crestWeight = exp(-depthRatio * 2.1);
          float faceSlopeX = crestSlope * (0.50 + 0.50 * crestWeight) + gradX * (0.24 + 0.34 * (1.0 - crestWeight)) * 0.30;
          float faceSlopeY = 0.68 + clamp(gradY * 0.12, -0.30, 0.30);

          vec3 normal = normalize(vec3(-faceSlopeX * 1.42, faceSlopeY, 0.52));
          float ndl = dot(normal, lightDir);

          // Arête lumineuse franche entre face au soleil et face dans l'ombre
          float litFactor = smoothstep(-0.08, 0.42, ndl);

          // Grain rocheux et strates inclinées (plus nets au premier plan, effacés au loin)
          float rockTex = 0.0;
          if (uQualityLevel >= 1) {
            float detailFade = 1.0 - distanceFactor * 0.78;
            float strata = snoise(vec2(px * effFreq * 12.0 + py * 9.0, py * 28.0 + seed));
            float scree = (uQualityLevel >= 2) ? snoise(vec2(px * effFreq * 28.0, py * 44.0 + seed)) * 0.45 : 0.0;
            rockTex = (strata * 0.65 + scree) * 0.16 * detailFade;
          }

          // Face à l'ombre teintée de rebond atmosphérique froid vs face éclairée plus chaude et lumineuse
          vec3 shadowRock = mix(rockCol * 0.68, mix(rockCol, mistCol, 0.32), 0.38) * (1.0 + rockTex * 0.55);
          vec3 sunlitRock = mix(rockCol * 1.15, litCol * 1.48, 0.86) * (1.0 + rockTex);
          // Légère occlusion dans le fond des couloirs ombragés
          shadowRock *= mix(1.0, 0.76, gullyMask * (1.0 - litFactor));
          vec3 surfaceCol = mix(shadowRock, sunlitRock, litFactor);

          // Fin liseré de lumière rasante sur les crêtes directement exposées au soleil
          float crestRim = exp(-depthBelow * 55.0) * smoothstep(0.22, 0.78, litFactor) * (1.0 - distanceFactor * 0.45);
          surfaceCol += mix(litCol, snowColBase, 0.35) * crestRim * 0.42;

          // Sommets enneigés & couloirs (névés nets, parois rocheuses sombres visibles sur les pentes raides)
          if (uSnowLevel > 0.04) {
            // Altitude relative sur ce plan + légère élévation sur les plus hauts sommets
            float snowBaseLine = baseAltitude + ridgeHeight * (0.90 - uSnowLevel * 0.50);
            float snowNoise = snoise(vec2(px * effFreq * 5.2 + seed, py * 10.5)) * 0.036;
            // La neige descend nettement plus bas dans les couloirs d'érosion et s'accroche près des crêtes
            float localSnowLine = snowBaseLine - gullyMask * 0.075 * uSnowLevel + snowNoise;
            float altSnow = smoothstep(localSnowLine - 0.014, localSnowLine + 0.028, py);
            // Sur les parois rocheuses très abruptes (arêtes vives), la roche sombre perce la neige
            float steepness = abs(faceSlopeX) + (1.0 - gullyMask) * 0.45;
            float snowHold = 1.0 - smoothstep(1.35, 2.75, steepness);
            // Accumulation supplémentaire sur le manteau sommital juste sous la crête
            float crestCap = smoothstep(0.14, 0.0, depthRatio) * smoothstep(localSnowLine - 0.04, localSnowLine + 0.01, ridgeY);
            float snowMask = clamp(altSnow * max(snowHold, gullyMask * 0.82) + crestCap * 0.55, 0.0, 1.0);
            // Transition plus nette et réaliste (évite l'aspect aérographe flou)
            snowMask = smoothstep(0.18, 0.68, snowMask);

            if (snowMask > 0.01) {
              vec3 snowLit = mix(litCol * 1.35, snowColBase, 0.88);
              vec3 snowShadow = mix(mistCol * 0.95, snowColBase * vec3(0.55, 0.68, 0.88), 0.58);
              vec3 snowCol = mix(snowShadow, snowLit, smoothstep(0.14, 0.58, litFactor));
              surfaceCol = mix(surfaceCol, snowCol, snowMask * 0.94);
            }
          }

          // Profondeur verticale subtile vers le pied des versants
          surfaceCol *= mix(1.0, 0.80, depthRatio * depthRatio * (1.0 - distanceFactor * 0.65));

          // Perspective atmosphérique réaliste : désaturation progressive et voile de distance
          float desatAmt = distanceFactor * (0.52 + 0.34 * clamp(uHazeStrength, 0.0, 1.3));
          surfaceCol = desaturate(surfaceCol, desatAmt);
          float aerialFade = clamp(pow(distanceFactor, 1.05) * (0.62 * clamp(uHazeStrength, 0.0, 1.3) + 0.16), 0.0, 0.86);
          surfaceCol = mix(surfaceCol, mistCol, aerialFade);

          // Brume douce accumulée au fond de la vallée au pied de chaque massif
          float valleyMist = smoothstep(0.42, 1.0, depthRatio) * (0.26 + 0.32 * distanceFactor) * clamp(uHazeStrength, 0.0, 1.3);
          surfaceCol = mix(surfaceCol, mistCol * 1.08, clamp(valleyMist, 0.0, 0.72));

          return vec4(surfaceCol, mask);
        }

        // Nappe de brume d'altitude dérivant entre deux plans de montagnes
        float evalAltitudeMist(vec2 uv, float aspect, float centerY, float bandH, float speedMult, float seed, float time) {
          float yEnv = exp(-pow((uv.y - centerY) / max(0.02, bandH), 2.0));
          if (yEnv < 0.02) return 0.0;
          float drift = time * max(0.025, uSpeed) * speedMult;
          vec2 p = vec2(uv.x * aspect * 1.75 - drift + seed, uv.y * 5.0 + seed * 0.3);
          float n = snoise(p) * 0.5 + 0.5;
          if (uQualityLevel >= 2) {
            float n2 = snoise(p * 2.15 + vec2(n * 0.75 - drift * 0.55, 2.4)) * 0.5 + 0.5;
            n = n * 0.60 + n2 * 0.40;
          }
          return yEnv * (0.34 + 0.66 * n);
        }

        void main() {
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float aa = 1.35 / max(1.0, uResolution.y);
          vec2 uv = vUv;
          float t = uTime;

          vec3 baseRock = uUseCustomColors ? uRockColor : (uPaletteSecondary * 0.34);
          vec3 baseLit = uUseCustomColors ? uSunColor : (uPalettePrimary * 0.62);
          vec3 baseMist = uUseCustomColors ? uMistColor : (uPaletteSecondary * 0.62);
          // Brume d'altitude lumineuse et désaturée pour détacher nettement les 3 à 5 plans
          vec3 aerialMist = mix(baseMist * 1.55, desaturate(baseLit * 1.25 + vec3(0.24, 0.31, 0.40), 0.38), 0.52);
          vec3 snowCol = uSnowColor;
          float haze = clamp(uHazeStrength, 0.0, 1.3);

          vec4 result = vec4(0.0);

          // =========================================================================
          // Plan 5 : Haute Chaîne Horizon Très Lointaine (HIGH uniquement)
          // =========================================================================
          if (uQualityLevel >= 2) {
            vec4 r5 = evaluateMountainPlane(
              uv, aspect, 0.40, 0.34, 0.48, 3.7, 0.04, 0.92,
              baseRock, baseLit, aerialMist, snowCol, uMouse, aa * 1.7
            );
            if (r5.a > 0.004) {
              result = r5;
            }
          }

          // =========================================================================
          // Plan 4 : Chaîne Alpine Lointaine (MEDIUM & HIGH)
          // =========================================================================
          if (uQualityLevel >= 1) {
            vec4 r4 = evaluateMountainPlane(
              uv, aspect, 0.29, 0.34, 0.70, 17.4, 0.11, 0.68,
              baseRock, baseLit, aerialMist, snowCol, uMouse, aa * 1.35
            );
            if (r4.a > 0.004) {
              result.rgb = mix(result.rgb, r4.rgb, r4.a);
              result.a = max(result.a, r4.a);
            }
            // Brume d'altitude entre Plan 4 et Plan 3
            if (haze > 0.02 && result.a > 0.02) {
              float m4 = evalAltitudeMist(uv, aspect, 0.36, 0.095, 0.11, 2.1, t) * haze * 0.56;
              result.rgb = mix(result.rgb, aerialMist * 1.16, clamp(m4, 0.0, 0.72));
            }
          }

          // =========================================================================
          // Plan 3 : Massif Supérieur Médian (Tous paliers : plan lointain en LOW)
          // =========================================================================
          {
            float dist3 = (uQualityLevel == 0) ? 0.65 : 0.44;
            vec4 r3 = evaluateMountainPlane(
              uv, aspect, 0.19, 0.33, 0.95, 38.9, 0.20, dist3,
              baseRock, baseLit, aerialMist, snowCol, uMouse, aa * 1.15
            );
            if (r3.a > 0.004) {
              result.rgb = mix(result.rgb, r3.rgb, r3.a);
              result.a = max(result.a, r3.a);
            }
            // Brume d'altitude entre Plan 3 et Plan 2
            if (haze > 0.02 && result.a > 0.02) {
              float m3 = (uQualityLevel >= 1)
                ? (evalAltitudeMist(uv, aspect, 0.25, 0.09, 0.17, 9.3, t) * haze * 0.52)
                : (exp(-pow((uv.y - 0.25) / 0.10, 2.0)) * haze * 0.34);
              result.rgb = mix(result.rgb, aerialMist * 1.08, clamp(m3, 0.0, 0.68));
            }
          }

          // =========================================================================
          // Plan 2 : Massif Médian Sculpté (Tous paliers) — arêtes nettes & névés
          // =========================================================================
          {
            vec4 r2 = evaluateMountainPlane(
              uv, aspect, 0.09, 0.30, 1.24, 67.2, 0.33, 0.22,
              baseRock, baseLit, aerialMist, snowCol, uMouse, aa
            );
            if (r2.a > 0.004) {
              result.rgb = mix(result.rgb, r2.rgb, r2.a);
              result.a = max(result.a, r2.a);
            }
            // Brume d'altitude entre Plan 2 et Plan 1 (MEDIUM & HIGH)
            if (uQualityLevel >= 1 && haze > 0.02 && result.a > 0.02) {
              float m2 = evalAltitudeMist(uv, aspect, 0.14, 0.085, 0.24, 18.7, t) * haze * 0.46;
              vec3 midMistCol = mix(aerialMist, baseLit * 0.95, 0.16);
              result.rgb = mix(result.rgb, midMistCol, clamp(m2, 0.0, 0.62));
            }
          }

          // =========================================================================
          // Plan 1 : Contreforts Rocheux d'Avant-Plan (Tous paliers) — sombres & nets
          // =========================================================================
          {
            vec4 r1 = evaluateMountainPlane(
              uv, aspect, -0.05, 0.27, 1.56, 103.5, 0.50, 0.0,
              baseRock * 0.80, baseLit * 0.90, baseMist * 0.92, snowCol, uMouse, aa
            );
            if (r1.a > 0.004) {
              result.rgb = mix(result.rgb, r1.rgb, r1.a);
              result.a = max(result.a, r1.a);
            }
          }

          // Voile de brume basse rasante au pied de la vallée (HIGH uniquement)
          if (uQualityLevel >= 2 && haze > 0.02) {
            float lowMist = evalAltitudeMist(uv, aspect, 0.04, 0.085, 0.30, 29.4, t) * haze * 0.38;
            if (lowMist > 0.005) {
              result.rgb = mix(result.rgb, aerialMist * 0.90, clamp(lowMist, 0.0, 0.52));
              result.a = max(result.a, lowMist * 0.62);
            }
          }

          if (result.a <= 0.005) {
            discard;
          }

          gl_FragColor = vec4(result.rgb, clamp(result.a * uIntensity, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -40
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<ParallaxMountainsProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.rockColor !== undefined) {
      this.rockColorVec.set(newProps.rockColor)
      this.material.uniforms.uRockColor.value = this.rockColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.sunColor !== undefined) {
      this.sunColorVec.set(newProps.sunColor)
      this.material.uniforms.uSunColor.value = this.sunColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.mistColor !== undefined) {
      this.mistColorVec.set(newProps.mistColor)
      this.material.uniforms.uMistColor.value = this.mistColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.snowColor !== undefined) {
      this.snowColorVec.set(newProps.snowColor)
      this.material.uniforms.uSnowColor.value = this.snowColorVec
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.snowLevel !== undefined)
      this.material.uniforms.uSnowLevel.value = newProps.snowLevel
    if (newProps.sunAngle !== undefined) this.material.uniforms.uSunAngle.value = newProps.sunAngle
    if (newProps.hazeStrength !== undefined)
      this.material.uniforms.uHazeStrength.value = newProps.hazeStrength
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

export const ParallaxMountainsDefinition: IBrickDefinition<ParallaxMountainsProps> = {
  type: 'parallax_mountains',
  category: 'intermediate',
  create: (id, props, context) => new ParallaxMountainsInstance(id, props, context),
}

BrickRegistry.register(ParallaxMountainsDefinition)
