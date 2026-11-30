/**
 * src/theme-engine/bricks/parallax/ParallaxCastleBrick.ts
 *
 * Brique de silhouettes de Château & Forteresse en Ruines en Parallaxe (Couche 2 : Intermediate).
 * Architecture strictement statique et nette juchée sur un piton rocheux alpin entouré de vraies montagnes :
 * - Paramètre optionnel `side` ('left' par défaut, 'right' ou 'center') pour excentrer la forteresse
 *   sur un côté et ouvrir la scène sur un véritable panorama montagneux
 * - Paramètre optionnel `style` ('medieval' par défaut, 'gothic', 'fortress', 'ruins', 'palace', 'pagoda')
 *   adaptant l'architecture aux différents univers de thèmes
 * - Décor montagneux réaliste multi-plans (bruit multifractal à crêtes érodées, versants éclairés vs ombre,
 *   éperons rocheux 2.5D, brume d'altitude dans les vallées) + piton/falaise rocheuse escarpée sous le château
 * - Architecture statique nette (tours, créneaux, mâchicoulis, flèches, dômes ou toits pagodes, ruines en escalier)
 * - Fenêtres rectangulaires (ou ogivales) alignées sur les étages, dont quelques-unes allumées avec
 *   scintillement irrégulier et asynchrone
 * - Brume vaporeuse dérivant au pied de la falaise et des remparts + oiseaux lointains
 * - Fond fixe par défaut (uMouse == 0) et adaptation aux 3 paliers de qualité (HIGH, MEDIUM, LOW)
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type CastleSide = 'left' | 'right' | 'center'
export type CastleStyle = 'medieval' | 'gothic' | 'fortress' | 'ruins' | 'palace' | 'pagoda'

const CASTLE_SIDE_MAP: Record<CastleSide, number> = {
  left: 0,
  right: 1,
  center: 2,
}

const CASTLE_STYLE_MAP: Record<CastleStyle, number> = {
  medieval: 0,
  gothic: 1,
  fortress: 2,
  ruins: 3,
  palace: 4,
  pagoda: 5,
}

/**
 * Paramètres typés et documentés pour la brique Silhouette Château / Ruines.
 */
export interface ParallaxCastleProps {
  /** Teinte de la maçonnerie médiévale et des murailles (défaut #080d1a ou uPaletteSecondary * 0.28). */
  castleColor?: string
  /** Teinte des torches chaleureuses vacillant dans les fenêtres (défaut #f97316 ou uPaletteAccent). */
  torchColor?: string
  /** Teinte du promontoire rocheux et des montagnes (défaut #0f172a ou uPaletteSecondary * 0.38). */
  rockColor?: string
  /** Densité et richesse architecturale (nombre de tours et contreforts, défaut 1.0). */
  density?: number
  /** Vitesse de vacillement des fenêtres, dérive de la brume et vol des oiseaux (défaut 0.3). */
  speed?: number
  /** Étalement en profondeur et sensibilité à la parallaxe souris/scroll (défaut 0.3). */
  depth?: number
  /** Contraste d'ombre et opacité globale (défaut 1.0). */
  intensity?: number
  /** Asymétrie architecturale des hauteurs de tours (défaut 0.4). */
  randomness?: number
  /** Degré de délabrement en ruines (0.0 = forteresse intacte, 1.0 = ruines effondrées, défaut 0.25). */
  ruinDecay?: number
  /** Éclat et halo de diffusion des fenêtres éclairées (défaut 1.0). */
  torchGlow?: number
  /** Densité de la brume atmosphérique passant devant le château (0.0 à 1.2, défaut 0.55). */
  mistDensity?: number
  /** Teinte optionnelle de la brume atmosphérique (défaut dérivé du ciel / roche). */
  mistColor?: string
  /** Positionnement latéral du château sur le piton rocheux ('left', 'right' ou 'center', défaut 'left'). */
  side?: CastleSide
  /** Style architectural adapté au type de thème (défaut 'medieval'). */
  style?: CastleStyle
}

export class ParallaxCastleInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'parallax_castle'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: ParallaxCastleProps
  private castleColorVec: THREE.Color
  private torchColorVec: THREE.Color
  private rockColorVec: THREE.Color
  private mistColorVec: THREE.Color

  constructor(id: string, props: ParallaxCastleProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.castleColorVec = new THREE.Color(props.castleColor ?? '#080d1a')
    this.torchColorVec = new THREE.Color(props.torchColor ?? '#f97316')
    this.rockColorVec = new THREE.Color(props.rockColor ?? '#0f172a')
    this.mistColorVec = new THREE.Color(props.mistColor ?? '#334155')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.3
    const depth = props.depth ?? 0.3
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.4
    const ruinDecay = props.ruinDecay ?? 0.25
    const torchGlow = props.torchGlow ?? 1.0
    const mistDensity = props.mistDensity ?? 0.55
    const sideIdx = CASTLE_SIDE_MAP[props.side ?? 'left'] ?? 0
    const styleIdx = CASTLE_STYLE_MAP[props.style ?? 'medieval'] ?? 0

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
        uCastleColor: { value: this.castleColorVec },
        uTorchColor: { value: this.torchColorVec },
        uRockColor: { value: this.rockColorVec },
        uMistColor: { value: this.mistColorVec },
        uUseCustomColors: {
          value: Boolean(props.castleColor || props.torchColor || props.rockColor),
        },
        uUseCustomMistColor: {
          value: Boolean(props.mistColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uRuinDecay: { value: ruinDecay },
        uTorchGlow: { value: torchGlow },
        uMistDensity: { value: mistDensity },
        uSide: { value: sideIdx },
        uStyle: { value: styleIdx },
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
        uniform vec3 uCastleColor;
        uniform vec3 uTorchColor;
        uniform vec3 uRockColor;
        uniform vec3 uMistColor;
        uniform bool uUseCustomColors;
        uniform bool uUseCustomMistColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uRuinDecay;
        uniform float uTorchGlow;
        uniform float uMistDensity;
        uniform int uSide;
        uniform int uStyle;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        vec3 desaturate(vec3 col, float amount) {
          float lum = dot(col, vec3(0.299, 0.587, 0.114));
          return mix(col, vec3(lum), clamp(amount, 0.0, 1.0));
        }

        // Crête alpine multifractale érodée (identique à la géologie réaliste des chaînes de montagnes)
        float alpineMountainRidge(float x, float freq, float seed, int octaves) {
          float warp = snoise(vec2(x * freq * 0.38 + seed, seed * 0.7)) * 0.24 / max(0.4, freq);
          float wx = x + warp;
          float massif = 0.25 + 0.75 * smoothstep(0.08, 0.92, snoise(vec2(wx * freq * 0.45 + seed * 1.4, 2.3)) * 0.5 + 0.5);
          float val = 0.0;
          float amp = 0.52;
          float f = freq;
          float w = 1.0;
          for (int i = 0; i < 5; i++) {
            if (i >= octaves) break;
            float n = snoise(vec2(wx * f + seed + float(i) * 11.1, float(i) * 4.3 + seed * 0.3));
            float r = 1.0 - abs(n);
            r = mix(r, r * r, i == 0 ? 0.24 : 0.40);
            r *= w;
            val += r * amp;
            w = clamp(r * 1.55 + 0.22, 0.24, 1.0);
            f *= 2.08;
            amp *= 0.47;
          }
          return clamp(val * massif, 0.0, 1.25);
        }

        // Évalue une chaîne de montagnes réaliste en arrière-plan (arêtes 2.5D éclairées/ombre + brume)
        vec4 evalBackdropMountain(
          vec2 q,
          float baseAlt,
          float ridgeH,
          float freq,
          float seed,
          float distF,
          vec3 rockCol,
          vec3 mistCol,
          float lightDirX,
          float aa
        ) {
          int octs = (uQualityLevel >= 2) ? 5 : (uQualityLevel == 1 ? 4 : 3);
          float rShape = alpineMountainRidge(q.x, freq, seed, octs);
          float rY = baseAlt + rShape * ridgeH;
          float mask = 1.0 - smoothstep(rY - aa, rY + aa, q.y);
          if (mask <= 0.004) return vec4(0.0);

          float depthBelow = max(0.0, rY - q.y);
          float depthRatio = clamp(depthBelow / max(0.01, ridgeH), 0.0, 1.0);

          // Arête descendante sinueuse (jamais de bande verticale rigide)
          float snake = snoise(vec2(q.x * freq * 1.5 + seed, q.y * freq * 2.5)) * (0.05 + depthBelow * 0.55) / max(0.5, freq);
          float eps = 0.007 / max(0.5, freq);
          float rL = alpineMountainRidge(q.x + snake - eps, freq, seed, min(octs, 4)) * ridgeH;
          float rR = alpineMountainRidge(q.x + snake + eps, freq, seed, min(octs, 4)) * ridgeH;
          float slope = (rR - rL) / (2.0 * eps);

          // Relief 2D d'éperons obliques doux (évite tout motif zébré)
          float spurGrad = 0.0;
          if (uQualityLevel >= 1) {
            vec2 spL = vec2((q.x + depthBelow * 0.50) * freq * 1.9 + seed, q.y * freq * 1.7);
            vec2 spR = vec2((q.x - depthBelow * 0.50) * freq * 1.9 + seed + 6.3, q.y * freq * 1.7);
            float s0 = max(1.0 - abs(snoise(spL)), 1.0 - abs(snoise(spR)));
            float s1 = max(1.0 - abs(snoise(spL + vec2(0.03, 0.0))), 1.0 - abs(snoise(spR + vec2(0.03, 0.0))));
            spurGrad = clamp((s1 - s0) / 0.03, -3.0, 3.0);
          }

          float combSlope = slope * (0.55 + 0.45 * exp(-depthRatio * 2.0)) + spurGrad * 0.30;
          vec3 norm = normalize(vec3(-combSlope * 1.38, 0.72, 0.52));
          vec3 lDir = normalize(vec3(lightDirX, 0.52, 0.36));
          float lit = smoothstep(-0.08, 0.44, dot(norm, lDir));

          vec3 shadowR = mix(rockCol * 0.65, mistCol * 0.68, 0.28);
          vec3 litR = mix(rockCol * 1.35, mistCol * 1.48, 0.48);
          vec3 col = mix(shadowR, litR, lit);

          // Neige / givre net sur les plus hautes arêtes alpines lointaines
          float crestFrost = smoothstep(baseAlt + ridgeH * 0.62, baseAlt + ridgeH * 0.88, q.y)
                           * (1.0 - smoothstep(1.5, 2.9, abs(combSlope)));
          crestFrost = smoothstep(0.18, 0.68, crestFrost) * 0.62;
          vec3 frostLit = mix(mistCol * 1.55, vec3(0.88, 0.92, 0.98), 0.52);
          vec3 frostShad = mix(mistCol * 0.95, vec3(0.58, 0.68, 0.82), 0.45);
          col = mix(col, mix(frostShad, frostLit, lit), crestFrost);

          // Perspective atmosphérique et brume de vallée
          col = desaturate(col, distF * 0.52);
          col = mix(col, mistCol, clamp(distF * (0.46 + uMistDensity * 0.34), 0.0, 0.82));
          col = mix(col, mistCol * 1.05, smoothstep(0.45, 1.0, depthRatio) * (0.28 + 0.30 * distF) * clamp(uMistDensity, 0.2, 1.2));
          return vec4(col, mask);
        }

        // Brèche de ruine en escalier de pierres nettes (jamais d'ondulation molle)
        float steppedRuinDrop(float x, float blockW, float decay, float seed) {
          if (decay <= 0.02) return 0.0;
          float col = floor(x / max(0.004, blockW));
          float r1 = hash12(vec2(col, seed));
          float r2 = hash12(vec2(floor(col * 0.5), seed + 17.3));
          float notch = step(1.0 - decay * 0.88, r1) * (0.35 + 0.65 * r2);
          float tiers = floor(notch * 5.0 + 0.25) * 0.017 * decay;
          return tiers;
        }

        // Tour architecturale strictement statique et nette adaptée au style
        // roofType:
        //   0 = parapet crénelé plat (médiéval / forteresse / ruines)
        //   1 = toit conique médiéval élancé et proportionné
        //   2 = flèche gothique aiguë + gâble / mansarde
        //   3 = coupole / dôme oriental en bulbe avec fin épi
        //   4 = toiture impériale pagode à avant-toits recourbés (2 niveaux)
        // Retourne vec2(couverture [0..1], facteur bord éclairé [0..1])
        vec2 evalStaticTower(
          vec2 q,
          float cx,
          float baseY,
          float width,
          float height,
          int roofType,
          float merlonCount,
          float decay,
          float seed,
          float aa,
          float litSign
        ) {
          float halfW = width * 0.5;
          float dx = abs(q.x - cx);
          float topY = baseY + height;

          if (dx > halfW * 1.65 || q.y < baseY - 0.02 || q.y > topY + width * 2.6) {
            return vec2(0.0);
          }

          bool intactRoof = (roofType > 0 && decay < 0.58);
          float ruinCut = intactRoof ? 0.0 : steppedRuinDrop(q.x - cx, width / max(4.0, merlonCount * 2.0), decay, seed);
          float effTop = topY - ruinCut;

          // Légère base évasée (talus défensif) en style forteresse
          float batter = (uStyle == 2) ? (smoothstep(baseY + height * 0.28, baseY, q.y) * width * 0.12) : 0.0;
          // Mâchicoulis / encorbellement sous le parapet
          float corbelZone = smoothstep(topY - 0.032, topY - 0.024, q.y) * step(q.y, effTop + 0.002);
          float corbelW = (roofType == 4) ? 0.0 : (corbelZone * 0.005 * step(decay, 0.72));
          float bodyHalfW = halfW + batter + corbelW;

          float inBodyX = 1.0 - smoothstep(bodyHalfW - aa, bodyHalfW + aa, dx);
          float inBodyY = smoothstep(baseY - aa, baseY + aa, q.y) * (1.0 - smoothstep(effTop - aa, effTop + aa, q.y));
          float body = inBodyX * inBodyY;

          // Contreforts latéraux discrets en style gothique / forteresse
          if ((uStyle == 1 || uStyle == 2) && height > 0.20) {
            float buttH = height * 0.52;
            float buttW = bodyHalfW + width * 0.13 * smoothstep(baseY + buttH, baseY, q.y);
            float inButt = (1.0 - smoothstep(buttW - aa, buttW + aa, dx))
                         * smoothstep(baseY - aa, baseY + aa, q.y)
                         * (1.0 - smoothstep(baseY + buttH - aa, baseY + buttH + aa, q.y));
            body = max(body, inButt);
          }

          // Créneaux horizontaux francs (sur tours sans toit fermé ou ruinées)
          float crenelH = (uStyle == 2) ? 0.019 : 0.015;
          float crenel = 0.0;
          if (!intactRoof && q.y >= effTop - aa && q.y <= effTop + crenelH + aa && dx <= bodyHalfW + aa) {
            float u = (q.x - (cx - bodyHalfW)) / max(0.001, 2.0 * bodyHalfW);
            float cell = u * merlonCount;
            float cellIdx = floor(cell);
            float f = fract(cell);
            float merlonPresent = step(decay * 0.65, hash12(vec2(cellIdx, seed + 5.1)));
            float mMaskX = (1.0 - smoothstep(0.56 - aa * 8.0, 0.56 + aa * 8.0, f)) * smoothstep(0.0, aa * 6.0, f);
            if (cellIdx < 0.5 || cellIdx >= merlonCount - 1.5) mMaskX = max(mMaskX, 1.0 - smoothstep(0.60, 0.64, f));
            float mMaskY = 1.0 - smoothstep(effTop + crenelH - aa, effTop + crenelH + aa, q.y);
            crenel = mMaskX * mMaskY * inBodyX * merlonPresent;
          }

          // Coiffe / Toiture selon roofType
          float roof = 0.0;
          if (intactRoof) {
            float roofBase = effTop - 0.005;
            if (roofType == 1) {
              // Toit conique médiéval sobre et élancé (proportions réalistes)
              float spireH = width * (0.98 + 0.22 * fract(seed * 3.7));
              float relY = (q.y - roofBase) / max(0.001, spireH);
              if (relY >= -0.02 && relY <= 1.04) {
                float spireHalfW = max(0.0, 1.0 - relY) * (bodyHalfW * 1.12);
                float sX = 1.0 - smoothstep(spireHalfW - aa, spireHalfW + aa, dx);
                float sY = smoothstep(roofBase - aa, roofBase + aa, q.y) * (1.0 - smoothstep(roofBase + spireH - aa, roofBase + spireH + aa, q.y));
                roof = sX * sY;
                float finialH = 0.024;
                if (q.y >= roofBase + spireH - aa && q.y <= roofBase + spireH + finialH) {
                  roof = max(roof, 1.0 - smoothstep(0.0015, 0.0015 + aa, dx));
                }
              }
            } else if (roofType == 2) {
              // Flèche gothique très aiguë et élancée avec épaulement mansardé
              float spireH = width * (1.75 + 0.35 * fract(seed * 5.1));
              float relY = (q.y - roofBase) / max(0.001, spireH);
              if (relY >= -0.02 && relY <= 1.05) {
                float concave = pow(max(0.0, 1.0 - relY), 1.38);
                float spireHalfW = concave * (bodyHalfW * 1.18);
                float sX = 1.0 - smoothstep(spireHalfW - aa, spireHalfW + aa, dx);
                float sY = smoothstep(roofBase - aa, roofBase + aa, q.y) * (1.0 - smoothstep(roofBase + spireH - aa, roofBase + spireH + aa, q.y));
                roof = sX * sY;
                float finialH = 0.036;
                if (q.y >= roofBase + spireH - aa && q.y <= roofBase + spireH + finialH) {
                  roof = max(roof, 1.0 - smoothstep(0.0014, 0.0014 + aa, dx));
                }
              }
            } else if (roofType == 3) {
              // Coupole / dôme oriental en bulbe (ogive douce) + flèche fine
              float domeH = width * 0.92;
              float relY = (q.y - roofBase) / max(0.001, domeH);
              if (relY >= -0.02 && relY <= 1.05) {
                float u = clamp(relY, 0.0, 1.0);
                // Profil bulbe élégant (léger renflement à u=0.28 puis pointe en ogive)
                float domeProfile = sin(u * 3.14159 * 0.86 + 0.25) * pow(max(0.0, 1.0 - u), 0.42);
                float domeHalfW = domeProfile * (bodyHalfW * 1.18);
                float sX = 1.0 - smoothstep(domeHalfW - aa, domeHalfW + aa, dx);
                float sY = smoothstep(roofBase - aa, roofBase + aa, q.y) * (1.0 - smoothstep(roofBase + domeH - aa, roofBase + domeH + aa, q.y));
                roof = sX * sY;
                float finialH = 0.038;
                if (q.y >= roofBase + domeH - aa && q.y <= roofBase + domeH + finialH) {
                  roof = max(roof, 1.0 - smoothstep(0.0015, 0.0015 + aa, dx));
                }
              }
            } else {
              // Toiture impériale pagode à 2 avant-toits recourbés vers le ciel
              for (int tier = 0; tier < 2; tier++) {
                float ft = float(tier);
                float tBase = roofBase + ft * (width * 0.44);
                float tH = width * (0.34 - ft * 0.06);
                float tSpan = bodyHalfW * (1.58 - ft * 0.34);
                float relX = clamp(dx / max(0.001, tSpan), 0.0, 1.0);
                // Courbe concave relevée aux pointes (toit pagode reconnaissable)
                float eaveTop = tBase + tH * (1.0 - pow(relX, 0.72) * 0.85) + pow(relX, 3.0) * tH * 0.32;
                float eaveBot = tBase + pow(relX, 2.2) * tH * 0.26;
                float inX = 1.0 - smoothstep(tSpan - aa, tSpan + aa, dx);
                float inY = smoothstep(eaveBot - aa, eaveBot + aa, q.y) * (1.0 - smoothstep(eaveTop - aa, eaveTop + aa, q.y));
                roof = max(roof, inX * inY);
                // Corps intermédiaire entre le 1er et 2e toit
                if (tier == 0) {
                  float midW = bodyHalfW * 0.72;
                  float midBox = (1.0 - smoothstep(midW - aa, midW + aa, dx))
                               * smoothstep(tBase - aa, tBase + aa, q.y)
                               * (1.0 - smoothstep(tBase + width * 0.46 - aa, tBase + width * 0.46 + aa, q.y));
                  roof = max(roof, midBox);
                }
              }
              float topPin = roofBase + width * 0.72;
              if (q.y >= topPin - aa && q.y <= topPin + 0.032) {
                roof = max(roof, 1.0 - smoothstep(0.0016, 0.0016 + aa, dx));
              }
            }
          }

          float cov = max(max(body, crenel), roof);
          // Arête rasante sur le flanc tourné vers la lumière
          float edgeCoord = (q.x - cx) * litSign;
          float litEdge = smoothstep(halfW * 0.35, halfW * 0.96, edgeCoord) * cov;
          return vec2(cov, litEdge);
        }

        // Courtine (mur horizontal net avec créneaux réguliers, arches ou brèches en ruine)
        vec2 evalCurtainWall(
          vec2 q,
          float xMin,
          float xMax,
          float baseY,
          float wallH,
          float merlonStep,
          float decay,
          float seed,
          float aa
        ) {
          if (q.x < xMin - aa || q.x > xMax + aa || q.y < baseY - 0.02 || q.y > baseY + wallH + 0.03) {
            return vec2(0.0);
          }

          float ruinCut = steppedRuinDrop(q.x, merlonStep * 1.1, decay * 1.25, seed);
          float midX = 0.5 * (xMin + xMax);
          float breachW = (xMax - xMin) * 0.24 * smoothstep(0.42, 0.92, decay);
          if (breachW > 0.005 && abs(q.x - midX) < breachW) {
            ruinCut += (1.0 - abs(q.x - midX) / breachW) * wallH * 0.62;
          }

          float topY = baseY + wallH - ruinCut;
          float inX = smoothstep(xMin - aa, xMin + aa, q.x) * (1.0 - smoothstep(xMax - aa, xMax + aa, q.x));
          float inY = smoothstep(baseY - aa, baseY + aa, q.y) * (1.0 - smoothstep(topY - aa, topY + aa, q.y));
          float wall = inX * inY;

          // Arches ouvertes dans les courtines en style ruines ou palais (ajoure délicatement la silhouette)
          if ((uStyle == 3 || uStyle == 4) && wallH > 0.09) {
            float archStep = 0.042;
            float aCell = fract((q.x - xMin) / archStep) - 0.5;
            float ax = aCell * archStep;
            float ay = q.y - (baseY + wallH * 0.36);
            float archR = 0.0115;
            float inArchRect = (1.0 - smoothstep(archR - aa, archR + aa, abs(ax)))
                             * smoothstep(baseY + 0.01, baseY + 0.015, q.y)
                             * (1.0 - smoothstep(0.0 - aa, 0.0 + aa, ay));
            float inArchTop = 1.0 - smoothstep(archR - aa, archR + aa, length(vec2(ax, ay * 0.85)));
            float archHole = max(inArchRect, inArchTop * step(0.0, ay));
            // Garde les extrémités pleines
            float margin = smoothstep(xMin + 0.02, xMin + 0.045, q.x) * smoothstep(xMax - 0.02, xMax - 0.045, q.x);
            wall *= (1.0 - archHole * margin * 0.88);
          }

          float crenelH = (uStyle == 2) ? 0.016 : 0.013;
          float crenel = 0.0;
          if (ruinCut < 0.006 && uStyle != 5 && q.y >= topY - aa && q.y <= topY + crenelH + aa) {
            float cell = (q.x - xMin) / max(0.008, merlonStep);
            float f = fract(cell);
            float merlonOk = step(decay * 0.55, hash12(vec2(floor(cell), seed + 9.3)));
            float mx = (1.0 - smoothstep(0.55 - aa * 10.0, 0.55 + aa * 10.0, f)) * smoothstep(0.0, aa * 8.0, f);
            float my = 1.0 - smoothstep(topY + crenelH - aa, topY + crenelH + aa, q.y);
            crenel = inX * mx * my * merlonOk;
          }

          float cov = max(wall, crenel);
          float topRim = smoothstep(topY - 0.008, topY, q.y) * cov * 0.45;
          return vec2(cov, topRim);
        }

        // Fenêtres rectangulaires alignées sur des étages horizontaux (scintillement irrégulier)
        vec2 evalCastleWindows(vec2 q, float baseY, float maxY, float t, float seed, float aa) {
          if (q.y < baseY + 0.032 || q.y > maxY - 0.022) return vec2(0.0);

          float spX = 0.022;
          float spY = 0.034;
          vec2 cell = vec2(floor(q.x / spX), floor((q.y - baseY) / spY));
          vec2 center = vec2((cell.x + 0.5) * spX, baseY + (cell.y + 0.5) * spY);

          float rExist = hash12(cell + vec2(seed, 19.3));
          float rLit = hash12(cell + vec2(seed + 41.7, 7.1));
          if (rExist < 0.60) return vec2(0.0);

          // Fenêtres rectangulaires nettes (plus élancées en gothique, plus larges en palais/pagode)
          float halfW = (uStyle == 1) ? 0.0028 : ((rExist > 0.84) ? 0.0042 : 0.0031);
          float halfH = (uStyle == 1) ? 0.0098 : ((rExist > 0.84) ? 0.0088 : 0.0070);
          vec2 d = abs(q - center);

          float winMask = (1.0 - smoothstep(halfW - aa, halfW + aa, d.x))
                        * (1.0 - smoothstep(halfH - aa, halfH + aa, d.y));
          float halo = exp(-length((q - center) / vec2(halfW * 2.8, halfH * 2.4)) * 1.9) * 0.28;

          // Seule une minorité crédible est allumée (encore plus rare en ruines)
          float litThresh = (uStyle == 3) ? 0.78 : 0.60;
          if (rLit < litThresh) {
            return vec2(winMask, 0.0);
          }

          float phase = rLit * 47.3 + rExist * 19.1;
          float nFast = snoise(vec2(t * max(0.08, uSpeed) * 4.2 + phase, rExist * 11.0));
          float nSlow = snoise(vec2(t * max(0.05, uSpeed) * 1.15 + phase * 0.5, rLit * 23.0));
          float dip = smoothstep(-0.78, -0.35, snoise(vec2(t * 0.30 + phase, 5.7)));
          float flicker = clamp((0.68 + 0.24 * nFast + 0.16 * nSlow) * (0.25 + 0.75 * dip), 0.0, 1.15);

          float glow = max(winMask, halo * (uQualityLevel >= 2 ? 1.0 : 0.0)) * flicker;
          return vec2(winMask, glow);
        }

        // Oiseau / corbeau fin en vol avec battement d'ailes organique
        float evalBird(vec2 q, vec2 pos, float scale, float flapPhase, float aa) {
          vec2 b = (q - pos) / max(0.002, scale);
          if (abs(b.x) > 1.35 || abs(b.y) > 0.95) return 0.0;
          float flap = sin(flapPhase) * 0.42 + sin(flapPhase * 2.0) * 0.08;
          float ax = abs(b.x);
          float wingY = sin(clamp(ax, 0.0, 1.0) * 2.55) * (0.26 + flap) - ax * ax * 0.18;
          float thickness = mix(0.11, 0.025, clamp(ax, 0.0, 1.0));
          float dWing = abs(b.y - wingY) - thickness;
          float wingCov = (1.0 - smoothstep(0.0, aa / scale + 0.05, dWing)) * step(ax, 1.08);
          float bodyCov = 1.0 - smoothstep(0.12, 0.18, length(b * vec2(1.0, 1.8)));
          return max(wingCov, bodyCov);
        }

        // Profil rocheux escarpé du piton / falaise alpine qui porte le château
        float evalCastleCragY(float localX, float outerBaseY, float anchorX, float flipX) {
          // Piton massif asymétrique : paroi abrupte côté extérieur, longue pente montagneuse vers la vallée
          float plateau = smoothstep(0.44, 0.16, abs(localX));
          // Crête d'épaulement descendant du château vers la vallée opposée (+localX)
          float valleySpur = smoothstep(0.92, 0.06, localX) * smoothstep(-0.28, 0.10, localX) * 0.11;
          // Contrefort rocheux bas de l'autre côté de la vallée
          float farSlope = smoothstep(0.62, 1.35, localX) * 0.065;

          float worldX = localX * flipX + anchorX;
          // Érosion rocheuse anguleuse (atténuée exactement sous les fondations pour ne pas masquer les remparts)
          float r1 = (1.0 - abs(snoise(vec2(worldX * 1.95 + 2.1, 3.4)))) * 0.052;
          float r2 = (1.0 - abs(snoise(vec2(worldX * 4.8 + 5.7, 8.1)))) * 0.020;
          float r3 = snoise(vec2(worldX * 11.5 + 1.3, 4.9)) * 0.008;
          float underCastle = smoothstep(0.32, 0.18, abs(localX));
          float cragNoise = (r1 + r2 + r3) * (0.35 + 0.65 * max(plateau, valleySpur * 4.0)) * (1.0 - underCastle * 0.62);

          float cliffY = 0.055 + plateau * 0.145 + valleySpur + farSlope + cragNoise;
          // Assise rocheuse nette juste AU PIED des remparts (laisse la courtine et ses fenêtres bien dégagées)
          cliffY = mix(cliffY, outerBaseY + 0.004 + r3 * 0.6, underCastle);
          return cliffY;
        }

        void main() {
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float aa = 1.35 / max(1.0, uResolution.y);
          vec2 uv = vUv;
          float t = uTime;

          vec3 baseCastle = uUseCustomColors ? uCastleColor : (uPaletteSecondary * 0.25);
          vec3 baseRock = uUseCustomColors ? uRockColor : (uPaletteSecondary * 0.35);
          vec3 baseTorch = uUseCustomColors ? uTorchColor : uPaletteAccent;
          vec3 mistCol = uUseCustomMistColor
            ? uMistColor
            : mix(baseRock * 1.55, mix(uPalettePrimary * 0.48, vec3(0.46, 0.54, 0.66), 0.52), 0.58);

          // Position latérale du château (défaut left = côté gauche, dégageant le centre et la vallée)
          float anchorX = (uSide == 0) ? (-aspect * 0.25) : ((uSide == 1) ? (aspect * 0.25) : 0.0);
          float flipX = (uSide == 1) ? -1.0 : 1.0;
          // Lumière venant du côté vallée / ciel ouvert pour découper nettement le château et les montagnes
          float lightDirX = (uSide == 1) ? -0.78 : 0.78;
          float litSign = 1.0; // Dans le repère local flipX, +localX pointe toujours vers la vallée éclairée

          vec2 qBase = vec2((uv.x - 0.5) * aspect, uv.y);

          // Parallaxe différenciée par plan (uMouse == 0 par défaut -> fond strictement fixe)
          vec2 shiftFar = vec2(uMouse.x * uDepth * 0.05 * aspect, uMouse.y * uDepth * 0.02 + uScroll * 0.03);
          vec2 shiftMidMtn = vec2(uMouse.x * uDepth * 0.10 * aspect, uMouse.y * uDepth * 0.035 + uScroll * 0.06);
          vec2 shiftBack = vec2(uMouse.x * uDepth * 0.17 * aspect, uMouse.y * uDepth * 0.055 + uScroll * 0.09);
          vec2 shiftFront = vec2(uMouse.x * uDepth * 0.26 * aspect, uMouse.y * uDepth * 0.08 + uScroll * 0.13);

          vec3 finalCol = vec3(0.0);
          float finalAlpha = 0.0;

          // =========================================================================
          // 0. Chaînes de vraies montagnes alpines en arrière-plan (2 plans HIGH, 1 plan MEDIUM/LOW)
          // =========================================================================
          if (uQualityLevel >= 2) {
            vec2 qFar = qBase + shiftFar;
            vec4 farMtn = evalBackdropMountain(qFar, 0.25, 0.44, 0.68, 4.2, 0.78, baseRock, mistCol, lightDirX, aa * 1.5);
            if (farMtn.a > 0.004) {
              finalCol = farMtn.rgb;
              finalAlpha = farMtn.a * 0.94;
            }
          }

          {
            vec2 qMidMtn = qBase + shiftMidMtn;
            float midDist = (uQualityLevel == 0) ? 0.60 : 0.48;
            vec4 midMtn = evalBackdropMountain(qMidMtn, 0.14, 0.36, 1.04, 29.7, midDist, baseRock, mistCol, lightDirX, aa * 1.2);
            if (midMtn.a > 0.004) {
              finalCol = mix(finalCol, midMtn.rgb, midMtn.a);
              finalAlpha = max(finalAlpha, midMtn.a * 0.96);
            }
            // Brume d'altitude entre les montagnes lointaines et le piton du château
            if (uMistDensity > 0.02 && finalAlpha > 0.02) {
              float valleyEnv = exp(-pow((uv.y - 0.24) / 0.10, 2.0));
              float mNoise = (uQualityLevel >= 1)
                ? (snoise(vec2(qMidMtn.x * 1.8 - t * max(0.03, uSpeed) * 0.08, uv.y * 4.5)) * 0.5 + 0.5)
                : 0.6;
              float valleyHaze = clamp(valleyEnv * (0.35 + 0.65 * mNoise) * uMistDensity * 0.60, 0.0, 0.70);
              finalCol = mix(finalCol, mistCol * 1.18, valleyHaze);
            }
          }

          // =========================================================================
          // 1. Oiseaux lointains planant autour des flèches du château (MEDIUM & HIGH)
          // =========================================================================
          if (uQualityLevel >= 1) {
            vec2 qSky = qBase + shiftBack;
            int birdCount = (uQualityLevel >= 2) ? 5 : 2;
            float birds = 0.0;
            for (int b = 0; b < 5; b++) {
              if (b >= birdCount) break;
              float fb = float(b);
              float bt = t * max(0.08, uSpeed) * (0.45 + fb * 0.07) + fb * 1.85;
              vec2 bPos = vec2(
                anchorX + sin(bt * 0.52 + fb * 1.3) * (0.24 + fb * 0.045) + (fb - 2.0) * 0.035,
                0.64 + cos(bt * 0.40 + fb) * 0.06 + fb * 0.026
              );
              float bScale = 0.0105 + fract(fb * 0.37) * 0.0045;
              birds = max(birds, evalBird(qSky, bPos, bScale, t * (4.6 + fb * 0.7) + fb * 2.3, aa));
            }
            if (birds > 0.01) {
              vec3 birdCol = mix(baseCastle * 0.85, mistCol, 0.25);
              finalCol = mix(finalCol, birdCol, birds);
              finalAlpha = max(finalAlpha, birds * 0.88);
            }
          }

          // =========================================================================
          // 2. Plan Arrière du Château : Donjon / Citadelle intérieure (strictement statique)
          // =========================================================================
          vec2 qBack = qBase + shiftBack;
          vec2 cBack = vec2((qBack.x - anchorX) * flipX, qBack.y);
          float castleFoundationY = 0.25;
          float asym = (uRandomness - 0.4) * 0.055;
          float dens = clamp(uDensity, 0.5, 2.0);
          float effDecay = (uStyle == 3) ? max(uRuinDecay, 0.64) : uRuinDecay;

          // Choix des toitures selon le style architectural
          int keepRoof = (uStyle == 0) ? 1 : ((uStyle == 1) ? 2 : ((uStyle == 4) ? 3 : ((uStyle == 5) ? 4 : 0)));
          int spireRoof = (uStyle == 0) ? 1 : ((uStyle == 1) ? 2 : ((uStyle == 4) ? 3 : ((uStyle == 5) ? 4 : 0)));
          int flankRoof = (uStyle == 1) ? 2 : ((uStyle == 4) ? 3 : ((uStyle == 5) ? 4 : 0));

          float keepH = (uStyle == 1) ? 0.37 : ((uStyle == 2) ? 0.29 : ((uStyle == 4) ? 0.31 : 0.33));
          float keepW = (uStyle == 2) ? 0.165 : ((uStyle == 1) ? 0.115 : ((uStyle == 4) ? 0.140 : 0.132));

          vec2 backArch = vec2(0.0);
          // Grand donjon / pavillon principal (légèrement vers l'extérieur du piton)
          backArch = max(backArch, evalStaticTower(cBack, -0.025, castleFoundationY, keepW, keepH + asym, keepRoof, 7.0, effDecay * 0.82, 1.1, aa, litSign));
          // Haute tourelle / minaret / flèche accolée au donjon
          float tallW = (uStyle == 4) ? 0.044 : ((uStyle == 1) ? 0.056 : 0.064);
          float tallH = (uStyle == 1 || uStyle == 4) ? 0.40 : 0.35;
          backArch = max(backArch, evalStaticTower(cBack, -0.115, castleFoundationY, tallW, tallH - asym * 0.5, spireRoof, 4.0, effDecay * 0.95, 2.7, aa, litSign));
          // Tour de guet côté vallée
          backArch = max(backArch, evalStaticTower(cBack, 0.105, castleFoundationY, 0.078, 0.27 + asym * 0.4, flankRoof, 5.0, effDecay * 1.12, 3.9, aa, litSign));
          // Muraille intérieure haute reliant le donjon
          backArch = max(backArch, evalCurtainWall(cBack, -0.175, 0.155, castleFoundationY, 0.19, 0.021, effDecay * 0.90, 5.3, aa));
          if (dens > 0.85) {
            backArch = max(backArch, evalStaticTower(cBack, -0.205, castleFoundationY - 0.015, 0.062, 0.24, spireRoof, 4.0, effDecay * 1.18, 6.4, aa, litSign));
          }

          if (backArch.x > 0.004) {
            vec3 backStone = mix(baseCastle, mistCol, 0.22 + uMistDensity * 0.12);
            if (uQualityLevel >= 1) {
              float ashlar = snoise(vec2(cBack.x * 40.0, floor(cBack.y * 92.0))) * 0.08;
              backStone *= (0.96 + ashlar);
            }
            backStone += mistCol * backArch.y * 0.34;

            if (uQualityLevel >= 1) {
              vec2 winBack = evalCastleWindows(cBack, castleFoundationY + 0.045, castleFoundationY + keepH - 0.02, t, 11.2, aa);
              if (winBack.x > 0.05) {
                backStone = mix(backStone, baseCastle * 0.42, winBack.x * 0.78);
              }
              if (winBack.y > 0.01) {
                vec3 warm = mix(baseTorch, vec3(1.0, 0.92, 0.62), clamp(winBack.y * 0.45, 0.0, 0.65));
                backStone += warm * winBack.y * uTorchGlow * 1.15;
              }
            }

            finalCol = mix(finalCol, backStone, backArch.x);
            finalAlpha = max(finalAlpha, backArch.x);
          }

          // =========================================================================
          // 3. Plan Avant : Remparts d'avant-plan + Piton Rocheux Alpin Escarpé
          // =========================================================================
          vec2 qFront = qBase + shiftFront;
          vec2 cFront = vec2((qFront.x - anchorX) * flipX, qFront.y);
          float outerBaseY = 0.21;

          vec2 frontArch = vec2(0.0);
          // Tour d'angle extérieure (crénelée ou pagode)
          frontArch = max(frontArch, evalStaticTower(cFront, -0.185, outerBaseY, 0.088, 0.23 - asym * 0.4, (uStyle == 5) ? 4 : 0, 5.0, effDecay * 1.05, 8.2, aa, litSign));
          // Tour / bastion avancé côté vallée
          frontArch = max(frontArch, evalStaticTower(cFront, 0.175, outerBaseY - 0.01, 0.086, 0.21 + asym * 0.35, flankRoof, 5.0, effDecay * 0.88, 9.7, aa, litSign));
          // Châtelet / porte fortifiée centrale
          frontArch = max(frontArch, evalStaticTower(cFront, -0.005, outerBaseY, 0.105, 0.165, (uStyle == 4) ? 3 : 0, 6.0, effDecay * 0.78, 10.5, aa, litSign));
          // Courtine avant continue avec créneaux francs
          frontArch = max(frontArch, evalCurtainWall(cFront, -0.255, 0.245, outerBaseY, 0.12, 0.019, effDecay * 0.98, 12.1, aa));
          // Avant-poste / mur descendant le long de l'éperon rocheux côté vallée
          if (dens > 0.75) {
            frontArch = max(frontArch, evalCurtainWall(cFront, 0.22, 0.355, outerBaseY - 0.045, 0.098, 0.020, min(1.0, effDecay * 1.38 + 0.16), 14.8, aa));
          }

          if (frontArch.x > 0.004) {
            vec3 frontStone = baseCastle;
            if (uQualityLevel >= 1) {
              float row = floor(cFront.y * 88.0);
              float colB = floor(cFront.x * 44.0 + mod(row, 2.0) * 0.5);
              float blockVar = hash12(vec2(colB, row)) * 0.14 - 0.07;
              frontStone *= (1.0 + blockVar);
            }
            frontStone += mistCol * frontArch.y * 0.28;

            vec2 winFront = evalCastleWindows(cFront, outerBaseY + 0.022, outerBaseY + 0.21, t, 27.4, aa);
            if (winFront.x > 0.05) {
              frontStone = mix(frontStone, baseCastle * 0.35, winFront.x * 0.82);
            }
            if (winFront.y > 0.01) {
              vec3 warm = mix(baseTorch, vec3(1.0, 0.90, 0.55), clamp(winFront.y * 0.48, 0.0, 0.70));
              frontStone += warm * winFront.y * uTorchGlow * 1.35;
            }

            finalCol = mix(finalCol, frontStone, frontArch.x);
            finalAlpha = max(finalAlpha, frontArch.x);
          }

          // Piton rocheux / falaise escarpée devant la base des murs (vrai relief montagneux 2.5D)
          float cliffY = evalCastleCragY(cFront.x, outerBaseY, anchorX, flipX);
          float rockMask = 1.0 - smoothstep(cliffY - aa, cliffY + aa, cFront.y);

          if (rockMask > 0.004) {
            float depthBelow = max(0.0, cliffY - cFront.y);
            float epsR = 0.008;
            float cL = evalCastleCragY(cFront.x - epsR, outerBaseY, anchorX, flipX);
            float cR = evalCastleCragY(cFront.x + epsR, outerBaseY, anchorX, flipX);
            float cragSlope = (cR - cL) / (2.0 * epsR);

            // Facettes obliques de falaise rocheuse (propres, cohérentes avec le massif alpin, sans taches zébrées)
            float rockLit = 0.35;
            float strata = 0.0;
            if (uQualityLevel >= 1) {
              vec2 rPL = vec2((qFront.x + depthBelow * 0.48) * 2.6 + 1.7, qFront.y * 2.9);
              vec2 rPR = vec2((qFront.x - depthBelow * 0.48) * 2.6 + 7.4, qFront.y * 2.9);
              float f0 = max(1.0 - abs(snoise(rPL)), 1.0 - abs(snoise(rPR)));
              float f1 = max(1.0 - abs(snoise(rPL + vec2(0.035, 0.0))), 1.0 - abs(snoise(rPR + vec2(0.035, 0.0))));
              float facetGrad = clamp((f1 - f0) / 0.035, -2.6, 2.6);
              float slopeTotal = cragSlope * 0.78 + facetGrad * 0.32;
              vec3 rNorm = normalize(vec3(-slopeTotal * 1.25, 0.72, 0.56));
              vec3 lDir = normalize(vec3(lightDirX, 0.54, 0.38));
              rockLit = smoothstep(-0.14, 0.54, dot(rNorm, lDir));
              strata = snoise(vec2(qFront.x * 16.0 + qFront.y * 6.0, qFront.y * 28.0)) * 0.11;
            } else {
              rockLit = smoothstep(-0.35, 0.55, -cragSlope * lightDirX * 0.8 + 0.2);
            }

            vec3 rockShadow = baseRock * 0.64;
            vec3 rockSun = mix(baseRock * 1.26, mistCol * 1.02, 0.30);
            vec3 rockSurface = mix(rockShadow, rockSun, rockLit) * (1.0 + strata);
            float ledgeRim = exp(-depthBelow * 48.0) * rockLit * 0.26;
            rockSurface += mistCol * ledgeRim;
            rockSurface *= mix(0.56, 1.0, smoothstep(0.0, max(0.08, cliffY), cFront.y));

            finalCol = mix(finalCol, rockSurface, rockMask);
            finalAlpha = max(finalAlpha, rockMask);
          }

          // =========================================================================
          // 4. Brume vaporeuse dérivant au pied de la falaise et devant la base des remparts
          // =========================================================================
          if (uMistDensity > 0.01) {
            float drift = t * max(0.04, uSpeed) * 0.15;
            float mistBandLow = smoothstep(0.32, 0.01, uv.y);
            float mistBandMid = exp(-pow((uv.y - 0.21) / 0.095, 2.0));

            float fogVal = 0.52;
            if (uQualityLevel >= 2) {
              vec2 mP1 = vec2(qFront.x * 1.95 - drift, uv.y * 3.8);
              vec2 mP2 = vec2(qFront.x * 4.2 - drift * 1.65 + 5.2, uv.y * 6.4 - 1.3);
              float f1 = snoise(mP1) * 0.5 + 0.5;
              float f2 = snoise(mP2 + vec2(f1 * 0.8, 0.0)) * 0.5 + 0.5;
              fogVal = f1 * 0.60 + f2 * 0.40;
            } else if (uQualityLevel == 1) {
              fogVal = snoise(vec2(qFront.x * 2.1 - drift, uv.y * 4.0)) * 0.5 + 0.5;
            }

            float frontMist = clamp((mistBandLow * 0.50 + mistBandMid * 0.52) * (0.36 + 0.84 * fogVal) * uMistDensity * 0.68, 0.0, 0.76);
            if (frontMist > 0.004) {
              vec3 mistTint = mix(mistCol * 1.12, mistCol * 1.36 + vec3(0.07, 0.08, 0.11), mistBandMid * fogVal);
              finalCol = mix(finalCol, mistTint, frontMist);
              finalAlpha = max(finalAlpha, frontMist * 0.82);
            }
          }

          if (finalAlpha <= 0.005) {
            discard;
          }

          gl_FragColor = vec4(finalCol, clamp(finalAlpha * uIntensity, 0.0, 1.0));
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

  public updateProps(newProps: Partial<ParallaxCastleProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.castleColor !== undefined) {
      this.castleColorVec.set(newProps.castleColor)
      this.material.uniforms.uCastleColor.value = this.castleColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.torchColor !== undefined) {
      this.torchColorVec.set(newProps.torchColor)
      this.material.uniforms.uTorchColor.value = this.torchColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.rockColor !== undefined) {
      this.rockColorVec.set(newProps.rockColor)
      this.material.uniforms.uRockColor.value = this.rockColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.mistColor !== undefined) {
      this.mistColorVec.set(newProps.mistColor)
      this.material.uniforms.uMistColor.value = this.mistColorVec
      this.material.uniforms.uUseCustomMistColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.ruinDecay !== undefined)
      this.material.uniforms.uRuinDecay.value = newProps.ruinDecay
    if (newProps.torchGlow !== undefined)
      this.material.uniforms.uTorchGlow.value = newProps.torchGlow
    if (newProps.mistDensity !== undefined)
      this.material.uniforms.uMistDensity.value = newProps.mistDensity
    if (newProps.side !== undefined) {
      this.material.uniforms.uSide.value = CASTLE_SIDE_MAP[newProps.side] ?? 0
    }
    if (newProps.style !== undefined) {
      this.material.uniforms.uStyle.value = CASTLE_STYLE_MAP[newProps.style] ?? 0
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

export const ParallaxCastleDefinition: IBrickDefinition<ParallaxCastleProps> = {
  type: 'parallax_castle',
  category: 'intermediate',
  create: (id, props, context) => new ParallaxCastleInstance(id, props, context),
}

BrickRegistry.register(ParallaxCastleDefinition)
