/**
 * src/theme-engine/bricks/parallax/ParallaxFloraBrick.ts
 *
 * Brique de silhouettes végétales & organiques en parallaxe (Couche 2 : Intermediate).
 * Silhouettes botaniques réalistes multi-strates à correction de ratio d'aspect :
 * - 'tall_grass' (défaut) : prairie naturelle variée mêlant touffes d'herbes fines courbées,
 *   roseaux à épis/massettes et fougères de sous-bois de hauteurs et densités différentes par plan
 * - 'giant_leaves' : feuilles monumentales nervurées et pétioles élancés (Sarsaparilla)
 * - 'palm_trees' : palmiers filiformes courbes à palmes pennées finement découpées (Los Santos)
 * - 'coral' : récifs coralliens à ramifications organiques multiples (Coral Reef)
 * - 'giant_mushrooms' : champignons géants galbés à chapeaux organiques et satellites (Wonderland)
 * - 'fantasy_ferns' : fougères arquées à folioles (pinnules) distinctes et pointes lumineuses (Glade of Dreams)
 * - 'reeds' : roselière dense de tiges élancées, massettes et plumeaux (optionnel)
 * - 'mixed' : composition végétale variée mêlant herbes, fougères, roseaux et palmes basses (optionnel)
 *
 * Balancement doux dû au vent concentré uniquement sur les pointes (tiges/bases ancrées),
 * rétroéclairage fin sur les bords des silhouettes, perspective atmosphérique et paliers HIGH / MEDIUM / LOW.
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type FloraSilhouetteType =
  | 'giant_leaves'
  | 'tall_grass'
  | 'palm_trees'
  | 'coral'
  | 'giant_mushrooms'
  | 'fantasy_ferns'
  | 'reeds'
  | 'mixed'

export interface ParallaxFloraProps {
  /** Teinte dominante du premier plan végétal (défaut #15803d ou uPaletteSecondary). */
  primaryColor?: string
  /** Teinte secondaire / rétroéclairage sur les bords et pointes (défaut #86efac ou uPaletteAccent). */
  secondaryColor?: string
  /** Teinte de la brume atmosphérique d'horizon (défaut #0f172a ou uPalettePrimary). */
  fogColor?: string
  /** Morphologie de la flore en silhouette (défaut 'tall_grass'). */
  floraType?: FloraSilhouetteType
  /** Nombre de strates de profondeur (1 à 3, défaut 3). */
  layers?: number
  /** Amplitude du balancement organique sur les pointes sous le vent (0.0 à 1.2, défaut 0.5). */
  swayStrength?: number
  /** Multiplicateur de hauteur/échelle monumentale (0.5 à 1.8, défaut 1.0). */
  scaleMultiplier?: number
  /** Intensité de bioluminescence sur les pointes (0.0 à 1.0, défaut 0.0). */
  glowTips?: number
  /** Densité et compacité des silhouettes (0.4 à 2.2, défaut 1.0). */
  density?: number
  /** Vitesse d'ondulation du vent (0.0 à 1.2, défaut 0.3). */
  speed?: number
  /** Profondeur et sensibilité à la parallaxe souris/scroll (0.0 à 1.0, défaut 0.4). */
  depth?: number
  /** Contraste et opacité globale (0.2 à 2.0, défaut 1.0). */
  intensity?: number
  /** Variabilité des hauteurs et courbures (0.0 à 1.0, défaut 0.45). */
  randomness?: number
  /** Intensité du rétroéclairage fin sur les bords des silhouettes végétales (0.0 à 1.5, défaut 0.75). */
  backlightStrength?: number
}

const FLORA_TYPE_MAP: Record<FloraSilhouetteType, number> = {
  giant_leaves: 0,
  tall_grass: 1,
  palm_trees: 2,
  coral: 3,
  giant_mushrooms: 4,
  fantasy_ferns: 5,
  reeds: 6,
  mixed: 7,
}

export class ParallaxFloraInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'parallax_flora'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: ParallaxFloraProps
  private primaryColorVec: THREE.Color
  private secondaryColorVec: THREE.Color
  private fogColorVec: THREE.Color

  constructor(id: string, props: ParallaxFloraProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.primaryColorVec = new THREE.Color(props.primaryColor ?? '#15803d')
    this.secondaryColorVec = new THREE.Color(props.secondaryColor ?? '#86efac')
    this.fogColorVec = new THREE.Color(props.fogColor ?? '#0f172a')

    const floraIdx = FLORA_TYPE_MAP[props.floraType ?? 'tall_grass'] ?? 1
    const layers = Math.min(3, Math.max(1, Math.round(props.layers ?? 3)))
    const swayStrength = props.swayStrength ?? 0.5
    const scaleMultiplier = props.scaleMultiplier ?? 1.0
    const glowTips = props.glowTips ?? 0.0
    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.3
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.45
    const backlightStrength = props.backlightStrength ?? 0.75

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
        uSecondaryColor: { value: this.secondaryColorVec },
        uFogColor: { value: this.fogColorVec },
        uUseCustomColors: {
          value: Boolean(props.primaryColor || props.secondaryColor || props.fogColor),
        },
        uFloraType: { value: floraIdx },
        uLayers: { value: layers },
        uSwayStrength: { value: swayStrength },
        uScaleMultiplier: { value: scaleMultiplier },
        uGlowTips: { value: glowTips },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uBacklightStrength: { value: backlightStrength },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.991, 1.0);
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
        uniform vec3 uSecondaryColor;
        uniform vec3 uFogColor;
        uniform bool uUseCustomColors;
        uniform int uFloraType;
        uniform int uLayers;
        uniform float uSwayStrength;
        uniform float uScaleMultiplier;
        uniform float uGlowTips;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uBacklightStrength;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Convertit une distance SDF en vec2(couverture anti-aliasée, fin liseré de rétroéclairage sur le bord)
        vec2 covAndRim(float sd, float aa, float rimWidth) {
          float cov = 1.0 - smoothstep(-aa * 0.45, aa * 0.85, sd);
          float effRim = min(rimWidth, aa * 2.15);
          float rim = smoothstep(-effRim, -aa * 0.10, sd) * cov;
          return vec2(cov, rim);
        }

        // Fusionne deux résultats botaniques vec3(cov, rim, tipFactor)
        vec3 mergeFlora(vec3 a, vec3 b) {
          if (b.x > a.x) {
            return vec3(b.x, max(b.y, a.y * 0.45), b.z);
          }
          return vec3(a.x, max(a.y, b.y * 0.45), a.z);
        }

        // Lame d'herbe fine et arquée (balancement uniquement sur la pointe)
        vec3 evalGrassBlade(vec2 p, float h, float baseW, float lean, float sway, float aa) {
          if (p.y < -0.015 || p.y > h * 1.12) return vec3(0.0);
          float yRel = clamp(p.y / max(0.005, h), 0.0, 1.0);
          // Tige basse ancrée : flexion concentrée sur la moitié supérieure et la pointe (puissance 2.8)
          float tipSway = sway * pow(yRel, 2.8);
          float archX = lean * pow(yRel, 1.65) + tipSway;
          float dx = p.x - archX;
          float halfW = baseW * pow(max(0.0, 1.0 - yRel), 0.85) * (1.0 - 0.12 * yRel);
          float sd = abs(dx) - halfW;
          if (p.y > h) sd = max(sd, p.y - h);
          vec2 cr = covAndRim(sd, aa, max(aa * 2.6, halfW * 0.72));
          // Rétroéclairage accentué sur le bord supérieur/exposé et vers la pointe fine
          float rim = cr.y * (0.45 + 0.55 * yRel);
          return vec3(cr.x, rim, pow(yRel, 1.4));
        }

        // Roseau élancé avec massette (quenouille) ou plumeau fin au sommet
        vec3 evalReedStalk(vec2 p, float h, float stemW, float lean, float sway, float seed, float aa) {
          if (p.y < -0.015 || p.y > h * 1.18) return vec3(0.0);
          float yRel = clamp(p.y / max(0.005, h), 0.0, 1.15);
          // Balancement concentré sur le haut de la tige et le plumeau
          float tipSway = sway * pow(clamp(yRel, 0.0, 1.0), 2.7);
          float cx = lean * pow(clamp(yRel, 0.0, 1.0), 1.5) + tipSway;
          float dx = p.x - cx;

          // Tige cylindrique fine
          float rStem = stemW * mix(1.0, 0.52, clamp(yRel, 0.0, 1.0));
          float sdStem = max(abs(dx) - rStem, p.y - h * 0.98);

          // Épi / massette ou panicule souple naturelle au sommet (sans zigzag géométrique)
          float sdHead = 1e5;
          if (seed > 0.46) {
            // Massette élancée de roseau (Typha) + fine pointe apicale
            float hy = (p.y - h * 0.80) / max(0.004, h * 0.115);
            float hx = dx / max(0.001, stemW * 2.05);
            sdHead = (length(vec2(hx, hy)) - 1.0) * stemW * 1.9;
            float tipNeedle = max(abs(dx) - stemW * 0.38, max(h * 0.88 - p.y, p.y - h * 1.02));
            sdHead = min(sdHead, tipNeedle);
          } else {
            // Panicule naturelle souple (épi retombant légèrement d'un côté, profil organique)
            float pyRel = clamp((yRel - 0.66) / 0.36, 0.0, 1.0);
            float droopSide = (seed > 0.23) ? 1.0 : -1.0;
            float plumeCx = cx + (droopSide * h * 0.075 + sway * 0.42) * pyRel * pyRel;
            float plumeDx = p.x - plumeCx;
            // Enveloppe effilée en larme + fines barbes asymétriques
            float taper = sin(pow(pyRel, 0.72) * 3.14159);
            float grain = 0.82 + 0.18 * sin(pyRel * 22.0 + seed * 11.0);
            float plumeW = stemW * 2.45 * taper * grain;
            sdHead = max(abs(plumeDx) - plumeW, max(h * 0.66 - p.y, p.y - h * 1.03));
          }

          // 1 feuille rubanée fine naissant à mi-hauteur de la tige
          float sdLeaf = 1e5;
          if (yRel > 0.18 && yRel < 0.78) {
            float ly = (yRel - 0.18) / 0.60;
            float side = (seed > 0.5) ? 1.0 : -1.0;
            float lCx = cx + side * h * 0.14 * pow(ly, 1.35);
            float lW = stemW * 1.45 * pow(max(0.0, 1.0 - ly), 0.8);
            sdLeaf = abs(p.x - lCx) - lW;
          }

          float sd = min(min(sdStem, sdHead), sdLeaf);
          vec2 cr = covAndRim(sd, aa, max(aa * 2.8, stemW * 1.8));
          float rim = cr.y * (0.4 + 0.6 * clamp(yRel, 0.0, 1.0));
          return vec3(cr.x, rim, smoothstep(0.55, 1.0, yRel));
        }

        // Fougère arquée réaliste à folioles (pinnules) distinctes et pointes souples
        vec3 evalFernFrond(vec2 p, float h, float frondW, float lean, float sway, float seed, float aa) {
          if (p.y < -0.015 || p.y > h * 1.12) return vec3(0.0);
          float yRel = clamp(p.y / max(0.005, h), 0.0, 1.0);
          // Base rigide, pointe arquée balancée doucement par le vent
          float tipSway = sway * pow(yRel, 2.75);
          float archDir = (seed > 0.5) ? 1.0 : -1.0;
          float spineX = (lean + archDir * frondW * 0.75) * pow(yRel, 1.85) + tipSway;
          float dx = p.x - spineX;

          // Rachis (nervure centrale fine)
          float rachisW = frondW * 0.055 * (1.0 - 0.72 * yRel);
          float sdRachis = max(abs(dx) - rachisW, p.y - h);

          // Folioles appariées obliques (pinnae) : vraies dents de fougère découpées
          float envelope = sin(pow(clamp((yRel - 0.08) / 0.92, 0.0, 1.0), 0.85) * 3.14159);
          float maxSpan = frondW * envelope * step(0.08, yRel);
          float sdPinna = 1e5;
          if (maxSpan > aa * 0.5 && abs(dx) < maxSpan + aa * 2.0) {
            float pairCount = (uQualityLevel >= 1) ? 14.0 : 9.0;
            // Inclinaison des folioles vers le haut (+|dx| * 0.52)
            float shiftedY = yRel - abs(dx) * 0.55 / max(0.02, h);
            float cell = fract(shiftedY * pairCount);
            float distToMid = abs(cell - 0.5) * (h / pairCount);
            float uOut = clamp(abs(dx) / max(0.001, maxSpan), 0.0, 1.0);
            float pinnaHalfH = (h / pairCount) * 0.34 * pow(max(0.0, 1.0 - uOut), 0.65);
            sdPinna = max(distToMid - pinnaHalfH, abs(dx) - maxSpan);
          }

          float sd = min(sdRachis, sdPinna);
          vec2 cr = covAndRim(sd, aa, max(aa * 2.8, frondW * 0.14));
          float rim = cr.y * (0.50 + 0.50 * yRel);
          float tipGlow = clamp(pow(yRel, 1.5) * 0.65 + cr.y * 0.65, 0.0, 1.0);
          return vec3(cr.x, rim, tipGlow);
        }

        // Palmier filiforme réaliste à couronne de palmes pennées (folioles fines pendantes)
        vec3 evalPalmSilhouette(vec2 p, float h, float w, float sway, float seed, float aa) {
          if (p.y < -0.02 || p.y > h * 1.38) return vec3(0.0);
          float yRel = clamp(p.y / max(0.01, h), 0.0, 1.0);
          float curveDir = (seed > 0.5) ? 1.0 : -1.0;
          // Tronc fin élancé : base quasi fixe, légère flexion seulement tout en haut
          float trunkSway = sway * 0.45 * pow(yRel, 2.8);
          float trunkCurve = sin(yRel * 1.48) * w * 0.82 * curveDir + trunkSway;
          float tx = p.x - trunkCurve;
          // Légères annelures d'écorce sur le tronc (HIGH)
          float barkRing = (uQualityLevel >= 2) ? (sin(yRel * 44.0) * w * 0.006) : 0.0;
          float trunkW = w * (0.072 - 0.036 * yRel) + barkRing;
          float sdTrunk = max(abs(tx) - trunkW, p.y - h * 0.87);
          vec2 tCR = covAndRim(sdTrunk, aa, max(aa * 2.4, trunkW * 0.55));
          vec3 res = vec3(tCR.x, tCR.y * 0.55, 0.0);

          // Origine de la couronne exactement raccordée au sommet du tronc
          vec2 crownOrigin = vec2(
            sin(0.87 * 1.48) * w * 0.82 * curveDir + sway * 0.45 * pow(0.87, 2.8),
            h * 0.86
          );
          vec2 cp = p - crownOrigin;
          float palmReach = w * 2.15;
          if (length(cp) < palmReach * 1.15) {
            int frondCount = (uQualityLevel >= 2) ? 10 : (uQualityLevel == 1 ? 8 : 6);
            for (int f = 0; f < 10; f++) {
              if (f >= frondCount) break;
              float ff = float(f);
              float side = (mod(ff, 2.0) < 0.5) ? -1.0 : 1.0;
              float tier = floor(ff * 0.5) / max(1.0, float(frondCount / 2 - 1));
              float fLen = palmReach * (0.64 + 0.34 * hash12(vec2(ff, seed * 13.7)));
              float u = (cp.x * side) / max(0.001, fLen);
              if (u < -0.02 || u > 1.04) continue;

              float uc = clamp(u, 0.0, 1.0);
              // Vent concentré sur la pointe des palmes (uc^2.4)
              float frondTipFlutter = sway * 1.65 * pow(uc, 2.4) * (0.7 + 0.4 * sin(ff * 2.3));
              float lift = (-0.08 + tier * 0.62) + frondTipFlutter * side * 0.4;
              float droop = 0.52 - tier * 0.10;
              float spineY = fLen * (lift * uc - droop * uc * uc) + frondTipFlutter * 0.35;
              float dy = cp.y - spineY;

              // Folioles fines pendantes (découpe nette en peigne de palme)
              float taper = smoothstep(0.0, 0.12, uc) * pow(max(0.0, 1.0 - uc), 0.72);
              float leafletPhase = fract(uc * (uQualityLevel >= 1 ? 18.0 : 11.0) + ff * 0.37);
              float leafletTooth = smoothstep(0.08, 0.45, abs(leafletPhase - 0.5)) * 0.55 + 0.45;
              float upperW = w * 0.035 * taper;
              float lowerW = w * 0.27 * taper * leafletTooth;

              float sdF = (dy >= 0.0) ? (dy - upperW) : (-dy - lowerW);
              sdF = max(sdF, (u - 1.0) * fLen);
              vec2 fCR = covAndRim(sdF, aa, max(aa * 2.6, w * 0.045));
              res = mergeFlora(res, vec3(fCR.x, fCR.y * (0.55 + 0.45 * uc), uc * 0.9));
            }
          }
          return res;
        }

        // Grande feuille tropicale nervurée sur pétiole souple
        vec3 evalGiantLeaf(vec2 p, float h, float w, float lean, float sway, float seed, float aa) {
          if (p.y < -0.015 || p.y > h * 1.15) return vec3(0.0);
          float yRel = clamp(p.y / max(0.005, h), 0.0, 1.0);
          float tipSway = sway * pow(yRel, 2.65);
          float dir = (seed > 0.5) ? 1.0 : -1.0;
          float arch = (lean + dir * w * 0.45) * pow(yRel, 1.6) + tipSway;
          float lx = p.x - arch;

          float stemW = w * 0.065 * (1.0 - 0.5 * yRel);
          float sdStem = max(abs(lx) - stemW, p.y - h * 0.35);

          float leafU = clamp((yRel - 0.14) / 0.86, 0.0, 1.0);
          float bladeProfile = sin(pow(leafU, 0.72) * 3.14159) * w * 0.92;
          // Légères découpures lobées naturelles en bordure de feuille (MEDIUM & HIGH)
          if (uQualityLevel >= 1 && leafU > 0.1 && leafU < 0.9) {
            float lobe = 0.88 + 0.12 * sin(leafU * 22.0 + seed * 6.0);
            bladeProfile *= lobe;
          }
          float sdBlade = max(abs(lx) - bladeProfile, max(h * 0.14 - p.y, p.y - h));
          float sd = min(sdStem, sdBlade);
          vec2 cr = covAndRim(sd, aa, max(aa * 3.0, w * 0.16));
          float vein = exp(-abs(lx) / max(0.001, w * 0.06)) * smoothstep(0.95, 0.16, yRel) * cr.x * 0.35;
          return vec3(cr.x, max(cr.y, vein * 0.5), clamp(yRel * 0.7 + vein * 0.4, 0.0, 1.0));
        }

        // Corail marin ramifié (branches multiples à extrémités arrondies)
        vec3 evalCoral(vec2 p, float h, float w, float sway, float seed, float aa) {
          if (p.y < -0.015 || p.y > h * 1.12) return vec3(0.0);
          float yRel = clamp(p.y / max(0.005, h), 0.0, 1.0);
          float px = p.x - sway * pow(yRel, 2.5);
          float mainW = w * 0.14 * (1.08 - 0.55 * yRel);
          float trunkX = px - sin(yRel * 4.5 + seed * 5.0) * w * 0.14;
          float sd = max(abs(trunkX) - mainW, p.y - h * 0.92);

          // 3 ramifications organiques
          for (int b = 0; b < 3; b++) {
            float fb = float(b);
            float startY = 0.24 + fb * 0.18;
            float by = yRel - startY;
            if (by > 0.0 && by < 0.56) {
              float side = (mod(fb, 2.0) < 0.5) ? 1.0 : -1.0;
              float bx = px - side * by * w * (1.15 - fb * 0.14) - sin(by * 7.5 + fb) * w * 0.08;
              float bw = w * (0.10 - fb * 0.012) * (1.05 - by * 1.15);
              float bLen = 0.54 - fb * 0.08;
              sd = min(sd, max(abs(bx) - max(0.001, bw), by - bLen));
            }
          }
          vec2 cr = covAndRim(sd, aa, max(aa * 2.8, w * 0.10));
          return vec3(cr.x, cr.y * (0.5 + 0.5 * yRel), yRel);
        }

        // Champignon géant féerique + petit champignon satellite
        vec3 evalMushroom(vec2 p, float h, float w, float sway, float seed, float aa) {
          if (p.y < -0.015 || p.y > h * 1.15) return vec3(0.0);
          float yRel = clamp(p.y / max(0.005, h), 0.0, 1.0);
          float dir = (seed > 0.5) ? 1.0 : -1.0;
          float tipSway = sway * 0.45 * pow(yRel, 2.5);
          float stemCurve = sin(yRel * 2.1) * w * 0.16 * dir + tipSway;
          float stemW = w * (0.18 - 0.06 * sin(yRel * 3.14159));
          float sdStem = max(abs(p.x - stemCurve) - stemW, p.y - h * 0.72);

          vec2 capCenter = vec2(sin(0.70 * 2.1) * w * 0.16 * dir + sway * 0.45 * pow(0.70, 2.5), h * 0.69);
          vec2 capP = (p - capCenter) / vec2(w * 1.12, h * 0.30);
          float capRimWave = 0.04 * sin(capP.x * 9.0 + seed * 7.0);
          float sdCap = max((length(capP) - 1.0) * w * 0.55, (-0.22 + capRimWave - capP.y) * h * 0.30);
          float sd = min(sdStem, sdCap);
          vec2 cr = covAndRim(sd, aa, max(aa * 3.0, w * 0.12));
          float gillGlow = exp(-abs(capP.y + 0.16) * 14.0) * (1.0 - smoothstep(-aa, aa, sdCap));
          return vec3(cr.x, max(cr.y, gillGlow * 0.7), clamp(gillGlow * 0.7 + cr.y * 0.5, 0.0, 1.0));
        }

        // Évalue une strate de profondeur végétale avec espèces variées, hauteurs/densités par plan et rétroéclairage
        vec4 evaluateFloraLayer(
          vec2 uv,
          float aspect,
          float baseLineY,
          float layerScale,
          float densityMult,
          float heightMult,
          float parallaxRatio,
          float distFactor,
          vec3 layerCol,
          vec3 rimCol,
          vec3 fogCol,
          float t,
          float baseAA
        ) {
          float shiftX = uMouse.x * uDepth * parallaxRatio * 1.25 * aspect;
          float shiftY = uMouse.y * uDepth * parallaxRatio * 0.30 + uScroll * parallaxRatio * 0.18;
          vec2 p = vec2(uv.x * aspect + shiftX, uv.y + shiftY);

          // Flou optique léger sur les plans éloignés pour accentuer la profondeur
          float aa = baseAA * (1.0 + distFactor * 1.5);

          // Sol naturel doucement vallonné (anti-aliasé proprement)
          float groundY = baseLineY
            + snoise(vec2(p.x * 1.45, layerScale * 4.7)) * 0.032
            + snoise(vec2(p.x * 3.8 + 2.1, layerScale * 9.1)) * 0.010;
          float localY = p.y - groundY;

          // Espacement adapté au type de flore et à la densité propre à chaque plan
          float baseCell = (uFloraType == 1 || uFloraType == 6 || uFloraType == 7) ? 0.082
                         : ((uFloraType == 2) ? 0.32 : 0.185);
          float cellW = baseCell / max(0.35, densityMult * uDensity);
          float idx = floor(p.x / cellW);

          vec3 best = vec3(0.0);
          float layerSeed = layerScale * 23.7 + float(uFloraType) * 5.3;

          for (int k = -1; k <= 1; k++) {
            float cIdx = idx + float(k);
            float h1 = hash12(vec2(cIdx, layerSeed + 1.3));
            float h2 = hash12(vec2(cIdx + 17.1, layerSeed + 7.9));
            float h3 = hash12(vec2(cIdx + 43.7, layerSeed + 13.1));

            // Probabilité de présence irrégulière (évite un rideau uniforme, aère surtout le premier plan)
            float skipThresh = (uFloraType == 2) ? 0.34 : (distFactor < 0.15 ? 0.22 : 0.08);
            if (h1 < skipThresh) continue;

            float centerX = (cIdx + 0.5 + (h2 - 0.5) * 0.58) * cellW;
            // Rafale de vent progressive non-linéaire (Simplex + onde lente)
            float windWave = snoise(vec2(centerX * 1.35 - t * 0.58, layerScale * 2.1 + t * 0.10)) * 0.036
                           + sin(t * 1.55 + cIdx * 0.83 + h3 * 6.28) * 0.014;
            float sway = windWave * uSwayStrength * (0.75 + 0.45 * layerScale);

            vec2 localP = vec2(p.x - centerX, localY);
            float randH = 0.66 + h3 * (0.48 + 0.44 * uRandomness);

            if (uFloraType == 1 || uFloraType == 7) {
              // === TALL_GRASS & MIXED : variété botanique naturelle (touffes d'herbes, roseaux, fougères, palmes basses) ===
              // 1. Touffe d'herbes fines courbées (2 à 3 brins de hauteurs et courbures variées par cellule)
              int bladeCount = (uQualityLevel >= 2) ? 3 : (uQualityLevel == 1 ? 2 : 1);
              for (int b = 0; b < 3; b++) {
                if (b >= bladeCount) break;
                float fb = float(b);
                float hb = hash12(vec2(cIdx * 3.1 + fb * 7.3, layerSeed + 31.0));
                float bOff = (fb - 1.0) * cellW * 0.24 + (hb - 0.5) * cellW * 0.18;
                float bH = 0.175 * heightMult * randH * (0.68 + hb * 0.62) * uScaleMultiplier;
                float bW = cellW * (0.085 + hb * 0.045);
                float bLean = (hb - 0.5) * cellW * 1.55;
                vec3 bladeRes = evalGrassBlade(vec2(localP.x - bOff, localP.y), bH, bW, bLean, sway * (0.85 + hb * 0.35), aa);
                best = mergeFlora(best, bladeRes);
              }

              // 2. Élément signature varié selon le tirage aléatoire de la cellule :
              //    fougère arquée, roseau à massette/plumeau ou palme basse (mode mixed)
              if (h2 > 0.56) {
                float reedH = 0.285 * heightMult * randH * uScaleMultiplier;
                float reedW = cellW * 0.048;
                float reedLean = (h1 - 0.5) * cellW * 1.1;
                vec3 reedRes = evalReedStalk(localP, reedH, reedW, reedLean, sway * 0.95, h3, aa);
                best = mergeFlora(best, reedRes);
              } else if (h2 > 0.24) {
                float fernH = 0.235 * heightMult * randH * uScaleMultiplier;
                float fernW = cellW * 0.58;
                float fernLean = (h3 - 0.5) * cellW * 0.85;
                vec3 fernRes = evalFernFrond(localP, fernH, fernW, fernLean, sway * 0.78, h1, aa);
                best = mergeFlora(best, fernRes);
              } else if (uFloraType == 7 && h1 > 0.55) {
                // Touche de palme basse / éventail tropical dans le mode mixed
                float pH = 0.34 * heightMult * randH * uScaleMultiplier;
                vec3 palmRes = evalPalmSilhouette(localP, pH, cellW * 0.95, sway * 0.65, h3, aa);
                best = mergeFlora(best, palmRes);
              }

            } else if (uFloraType == 6) {
              // === REEDS : roselière dense mêlant roseaux hauts et herbes riveraines ===
              float rH = 0.31 * heightMult * randH * uScaleMultiplier;
              best = mergeFlora(best, evalReedStalk(localP, rH, cellW * 0.052, (h2 - 0.5) * cellW * 1.2, sway, h3, aa));
              if (uQualityLevel >= 1) {
                best = mergeFlora(best, evalGrassBlade(vec2(localP.x + cellW * 0.18, localP.y), rH * 0.62, cellW * 0.09, (h1 - 0.5) * cellW * 1.4, sway * 1.1, aa));
              }

            } else if (uFloraType == 5) {
              // === FANTASY_FERNS : fougères arquées détaillées à folioles découpées ===
              float fH = 0.27 * heightMult * randH * uScaleMultiplier;
              best = mergeFlora(best, evalFernFrond(localP, fH, cellW * 0.42, (h2 - 0.5) * cellW * 0.7, sway * 0.85, h3, aa));
              if (uQualityLevel >= 1 && h1 > 0.42) {
                best = mergeFlora(best, evalFernFrond(vec2(localP.x - cellW * 0.16, localP.y), fH * 0.72, cellW * 0.32, (h3 - 0.5) * cellW * 0.9, sway * 0.95, 1.0 - h3, aa));
              }

            } else if (uFloraType == 2) {
              // === PALM_TREES : palmiers filiformes à palmes pennées + herbes basses au pied ===
              float pH = 0.44 * heightMult * randH * uScaleMultiplier;
              best = mergeFlora(best, evalPalmSilhouette(localP, pH, cellW * 0.46, sway * 0.75, h3, aa));

            } else if (uFloraType == 0) {
              // === GIANT_LEAVES : feuilles monumentales nervurées ===
              float lH = 0.30 * heightMult * randH * uScaleMultiplier;
              best = mergeFlora(best, evalGiantLeaf(localP, lH, cellW * 0.42, (h2 - 0.5) * cellW * 0.65, sway * 0.8, h3, aa));

            } else if (uFloraType == 3) {
              // === CORAL : récifs coralliens ramifiés ===
              float cH = 0.28 * heightMult * randH * uScaleMultiplier;
              best = mergeFlora(best, evalCoral(localP, cH, cellW * 0.45, sway * 0.55, h3, aa));

            } else {
              // === GIANT_MUSHROOMS : champignons géants féeriques + satellite ===
              float mH = 0.29 * heightMult * randH * uScaleMultiplier;
              best = mergeFlora(best, evalMushroom(localP, mH, cellW * 0.42, sway * 0.45, h3, aa));
              if (uQualityLevel >= 1 && h2 > 0.45) {
                best = mergeFlora(best, evalMushroom(vec2(localP.x + cellW * 0.24, localP.y), mH * 0.48, cellW * 0.22, sway * 0.35, 1.0 - h3, aa));
              }
            }
          }

          float inGround = 1.0 - smoothstep(groundY - aa, groundY + aa, p.y);
          float coverage = max(best.x, inGround);
          if (coverage <= 0.005) return vec4(0.0);

          // Corps sombre en contre-jour + rétroéclairage délicat concentré sur les bords supérieurs
          float verticalGrad = smoothstep(-0.02, 0.30 * heightMult, localY);
          vec3 bodyCol = mix(layerCol * 0.52, layerCol * 0.92, verticalGrad);
          // Fin rétroéclairage naturel sur le contour des silhouettes (jamais un contour néon épais)
          float backStr = clamp(uBacklightStrength, 0.0, 1.5) * (1.0 - distFactor * 0.48);
          float edgeBacklight = best.y * (1.0 - inGround * 0.90) * backStr;
          vec3 litEdgeCol = mix(layerCol * 1.35, rimCol, 0.68);
          vec3 col = mix(bodyCol, litEdgeCol, clamp(edgeBacklight * 0.62, 0.0, 0.72));
          col += rimCol * edgeBacklight * 0.22;

          // Bioluminescence optionnelle sur les pointes (glowTips)
          if (uGlowTips > 0.01 && best.z > 0.05) {
            float pulse = 0.72 + 0.28 * sin(t * 2.1 + p.x * 6.5);
            col += rimCol * pow(best.z, 2.0) * uGlowTips * 0.92 * pulse * (1.0 - inGround);
          }

          // Voile de brume douce au ras du sol séparant les plans
          float mistFade = smoothstep(0.0, 0.095 * max(0.5, heightMult), max(0.0, localY));
          col = mix(mix(fogCol, layerCol, 0.48), col, mistFade * 0.78 + 0.22);

          return vec4(col, coverage * uIntensity);
        }

        void main() {
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float baseAA = 1.35 / max(1.0, uResolution.y);
          vec2 uv = vUv;
          float t = uTime * max(0.02, uSpeed);

          vec3 colPrim = uUseCustomColors ? uPrimaryColor : (uPaletteSecondary * 0.36);
          vec3 colRim = uUseCustomColors ? uSecondaryColor : uPaletteAccent;
          vec3 colFog = uUseCustomColors ? uFogColor : (uPalettePrimary * 0.30);

          vec4 result = vec4(0.0);
          int activeLayers = (uQualityLevel == 0) ? min(uLayers, 2) : ((uQualityLevel == 1) ? min(uLayers, 2) : uLayers);

          // Strate 3 (Lointaine) : végétation plus dense et plus basse, voilée dans la brume d'horizon
          if (activeLayers >= 3) {
            vec3 farCol = mix(colPrim * 0.85, colFog * 1.18, 0.64);
            vec4 l3 = evaluateFloraLayer(
              uv, aspect, 0.145, 0.72, 1.35, 0.66, 0.12, 0.82,
              farCol, mix(colRim, colFog * 1.3, 0.45), colFog, t * 0.68, baseAA
            );
            if (l3.a > 0.004) result = l3;
          }

          // Strate 2 (Médiane) : densité moyenne, silhouettes variées plus hautes, bon rétroéclairage
          if (activeLayers >= 2) {
            vec3 midCol = mix(colPrim * 0.92, colFog * 1.08, 0.34);
            vec4 l2 = evaluateFloraLayer(
              uv, aspect, 0.072, 0.96, 1.05, 0.96, 0.28, 0.42,
              midCol, colRim * 0.88, colFog, t * 0.86, baseAA
            );
            if (l2.a > 0.004) {
              result.rgb = mix(result.rgb, l2.rgb, l2.a);
              result.a = max(result.a, l2.a);
            }
          }

          // Strate 1 (Premier plan) : plus aérée, silhouettes élancées nettes en contre-jour avec bords lumineux
          {
            vec4 l1 = evaluateFloraLayer(
              uv, aspect, 0.008, 1.24, 0.78, 1.26, 0.50, 0.0,
              colPrim * 0.82, colRim * 1.08, colFog * 0.72, t, baseAA
            );
            if (l1.a > 0.004) {
              result.rgb = mix(result.rgb, l1.rgb, l1.a);
              result.a = max(result.a, l1.a);
            }
          }

          if (result.a <= 0.005) {
            discard;
          }

          gl_FragColor = vec4(result.rgb, clamp(result.a, 0.0, 1.0));
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -38
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<ParallaxFloraProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.primaryColor !== undefined) {
      this.primaryColorVec.set(newProps.primaryColor)
      this.material.uniforms.uPrimaryColor.value = this.primaryColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.secondaryColor !== undefined) {
      this.secondaryColorVec.set(newProps.secondaryColor)
      this.material.uniforms.uSecondaryColor.value = this.secondaryColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.fogColor !== undefined) {
      this.fogColorVec.set(newProps.fogColor)
      this.material.uniforms.uFogColor.value = this.fogColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.floraType !== undefined) {
      this.material.uniforms.uFloraType.value = FLORA_TYPE_MAP[newProps.floraType] ?? 1
    }
    if (newProps.layers !== undefined) {
      this.material.uniforms.uLayers.value = Math.min(3, Math.max(1, Math.round(newProps.layers)))
    }
    if (newProps.swayStrength !== undefined)
      this.material.uniforms.uSwayStrength.value = newProps.swayStrength
    if (newProps.scaleMultiplier !== undefined)
      this.material.uniforms.uScaleMultiplier.value = newProps.scaleMultiplier
    if (newProps.glowTips !== undefined) this.material.uniforms.uGlowTips.value = newProps.glowTips
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.backlightStrength !== undefined)
      this.material.uniforms.uBacklightStrength.value = newProps.backlightStrength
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

export const ParallaxFloraDefinition: IBrickDefinition<ParallaxFloraProps> = {
  type: 'parallax_flora',
  category: 'intermediate',
  create: (id, props, context) => new ParallaxFloraInstance(id, props, context),
}

BrickRegistry.register(ParallaxFloraDefinition)
