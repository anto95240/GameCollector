/**
 * src/theme-engine/bricks/parallax/ParallaxFleetBrick.ts
 *
 * Brique de silhouettes de Vaisseaux Lointains en Parallaxe (Couche 2 : Intermediate).
 * Flotte spatiale modulaire réaliste étagée sur 3 profondeurs avec :
 * - Silhouettes modulaires détaillées (coque étagée, nacelles/blocs moteurs, pylônes, antennes & mâts capteurs)
 * - Paramètre optionnel `style` ('mixed' par défaut, 'wedge', 'explorer', 'cargo', 'organic')
 *   adaptant les architectures de vaisseaux au type de thème sans copier de design protégé :
 *     • 'mixed'    : flotte hétérogène (croiseur en coin, vaisseau d'exploration, cargo long, chasseurs anguleux)
 *     • 'wedge'    : croiseurs lourds en coin et escadrilles de chasseurs anguleux
 *     • 'explorer' : vaisseaux d'exploration à section avant profilée, pylônes et doubles nacelles ioniques
 *     • 'cargo'    : longs cargos modulaires, arches coloniales à conteneurs et panneaux radiateurs
 *     • 'organic'  : vaisseaux bio-organiques à carapace nervurée, ailerons fluides et noyaux bioluminescents
 * - Lueur de tuyères réaliste (cœur incandescent par tuyère + panache ionique courbe)
 * - Feux de navigation ponctuels et nets (marqueurs bâbord/proue + stroboscope double flash sur mât dorsal)
 * - Dérive lente sur trajectoires courbes, profondeurs variées, flou optique et voile atmosphérique
 * - Fond fixe par défaut (uMouse == 0) et adaptation aux 3 paliers de qualité (HIGH, MEDIUM, LOW)
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type FleetStyle = 'mixed' | 'wedge' | 'explorer' | 'cargo' | 'organic'

const FLEET_STYLE_MAP: Record<FleetStyle, number> = {
  mixed: 0,
  wedge: 1,
  explorer: 2,
  cargo: 3,
  organic: 4,
}

/**
 * Paramètres typés et documentés pour la brique Vaisseaux Lointains.
 */
export interface ParallaxFleetProps {
  /** Teinte de la coque des vaisseaux (défaut #0a1120 ou uPaletteSecondary * 0.35). */
  hullColor?: string
  /** Teinte de la flamme de propulsion plasmique / ionique (défaut #38bdf8 ou uPaletteAccent). */
  engineColor?: string
  /** Densité et nombre de vaisseaux dans la flottille (défaut 1.0). */
  density?: number
  /** Vitesse de croisière sub-luminique différentielle (défaut 0.2). */
  speed?: number
  /** Échelonnement en profondeur et sensibilité à la parallaxe spatiale (défaut 0.4). */
  depth?: number
  /** Radiance des tuyères de réacteurs et lumières de bord (défaut 1.2). */
  intensity?: number
  /** Dispersion des trajectoires, variété de modèles et décalages (défaut 0.4). */
  randomness?: number
  /** Longueur relative des traînées de propulsion plasmique (défaut 0.8). */
  trailLength?: number
  /** Intensité du voile atmosphérique et du flou de distance sur les plans lointains (0.0 à 1.2, défaut 0.55). */
  atmosphericHaze?: number
  /** Courbure des trajectoires lentes en arc (0.0 à 1.0, défaut 0.45). */
  curveAmount?: number
  /** Style architectural de la flotte selon l'univers du thème (défaut 'mixed'). */
  style?: FleetStyle
}

export class ParallaxFleetInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'parallax_fleet'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: ParallaxFleetProps
  private hullColorVec: THREE.Color
  private engineColorVec: THREE.Color

  constructor(id: string, props: ParallaxFleetProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.hullColorVec = new THREE.Color(props.hullColor ?? '#0a1120')
    this.engineColorVec = new THREE.Color(props.engineColor ?? '#38bdf8')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.2
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 1.2
    const randomness = props.randomness ?? 0.4
    const trailLength = props.trailLength ?? 0.8
    const atmosphericHaze = props.atmosphericHaze ?? 0.55
    const curveAmount = props.curveAmount ?? 0.45
    const styleIdx = FLEET_STYLE_MAP[props.style ?? 'mixed'] ?? 0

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
        uHullColor: { value: this.hullColorVec },
        uEngineColor: { value: this.engineColorVec },
        uUseCustomColors: {
          value: Boolean(props.hullColor || props.engineColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uTrailLength: { value: trailLength },
        uAtmosphericHaze: { value: atmosphericHaze },
        uCurveAmount: { value: curveAmount },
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
        uniform vec3 uHullColor;
        uniform vec3 uEngineColor;
        uniform bool uUseCustomColors;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uTrailLength;
        uniform float uAtmosphericHaze;
        uniform float uCurveAmount;
        uniform int uStyle;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // SDF primitives modulaires pour coques, pylônes, nacelles et antennes
        float sdBox(vec2 p, vec2 b) {
          vec2 d = abs(p) - b;
          return length(max(d, 0.0)) + min(max(d.x, d.y), 0.0);
        }

        float sdSeg(vec2 p, vec2 a, vec2 b, float r) {
          vec2 pa = p - a;
          vec2 ba = b - a;
          float h = clamp(dot(pa, ba) / max(0.00001, dot(ba, ba)), 0.0, 1.0);
          return length(pa - ba * h) - r;
        }

        float sdEllipse(vec2 p, vec2 r) {
          vec2 q = p / max(vec2(0.0002), r);
          return (length(q) - 1.0) * min(r.x, r.y);
        }

        // Trapèze horizontal exact (coques cunéiformes biseautées)
        float sdWedge(vec2 p, float halfLen, float rearHalfH, float noseHalfH) {
          float u = clamp((p.x + halfLen) / max(0.0001, 2.0 * halfLen), 0.0, 1.0);
          float h = mix(rearHalfH, noseHalfH, u);
          float dx = abs(p.x) - halfLen;
          float dy = abs(p.y) - h;
          return max(dx, dy);
        }

        // Coque asymétrique (haut et bas indépendants)
        float sdAsymWedge(vec2 p, float x0, float x1, float top0, float top1, float bot0, float bot1) {
          float u = clamp((p.x - x0) / max(0.0001, x1 - x0), 0.0, 1.0);
          float topY = mix(top0, top1, u);
          float botY = mix(bot0, bot1, u);
          float dx = max(x0 - p.x, p.x - x1);
          float dy = max(p.y - topY, botY - p.y);
          return max(dx, dy);
        }

        float smin(float a, float b, float k) {
          float h = clamp(0.5 + 0.5 * (b - a) / max(0.0001, k), 0.0, 1.0);
          return mix(b, a, h) - k * h * (1.0 - h);
        }

        // Stroboscope aéronautique/spatial réaliste (double flash bref + longue pause)
        float navStrobe(float t, float period, float phase) {
          float cyc = fract((t + phase) / max(0.3, period));
          float f1 = exp(-pow((cyc - 0.07) * 38.0, 2.0));
          float f2 = exp(-pow((cyc - 0.19) * 38.0, 2.0)) * 0.85;
          return clamp(f1 + f2, 0.0, 1.0);
        }

        // Distance SDF modulaire du vaisseau + antennes fines séparées (pour netteté anti-aliasée)
        // Retourne vec2(dHull, dAntenna)
        // modelType:
        //   0 = Croiseur lourd en coin (coque biseautée, pont étagé, quille, 3 moteurs, antennes)
        //   1 = Chasseur anguleux (fuselage dard, cockpit, ailes balayées, nacelles, aiguilles capteurs)
        //   2 = Vaisseau d'exploration (proue discoïde/profilée, col, coque technique, pylônes & double nacelle)
        //   3 = Cargo long / Arche coloniale (épine dorsale, modules conteneurs, panneaux radiateurs, tour arrière)
        //   4 = Vaisseau bio-organique (carapace nervurée courbe, ailerons fluides, vrilles arrière)
        vec2 shipModularSDF(vec2 q, float len, float h, int modelType, float thinR) {
          float hl = len * 0.5;
          float dAnt = 1e5;

          if (modelType == 0) {
            // --- 0 : CROISEUR EN COIN ---
            // Coque principale en coin effilé (proue acérée, poupe haute)
            float mainWedge = sdAsymWedge(q, -hl * 0.88, hl * 0.96, h * 0.42, h * 0.03, -h * 0.36, -h * 0.04);
            // Terrasse blindée dorsale étagée
            float terrace1 = sdAsymWedge(q, -hl * 0.72, hl * 0.32, h * 0.62, h * 0.24, h * 0.15, h * 0.08);
            float terrace2 = sdAsymWedge(q, -hl * 0.64, -hl * 0.08, h * 0.78, h * 0.52, h * 0.42, h * 0.30);
            // Passerelle de commandement sur pylône
            float bridgeNeck = sdBox(q - vec2(-hl * 0.48, h * 0.86), vec2(hl * 0.06, h * 0.16));
            float bridgeHead = sdBox(q - vec2(-hl * 0.46, h * 1.04), vec2(hl * 0.14, h * 0.10));
            // Quille ventrale blindée avec encoche hangar
            float keel = sdAsymWedge(q, -hl * 0.66, hl * 0.25, -h * 0.18, -h * 0.12, -h * 0.60, -h * 0.24);
            float hangarCut = sdBox(q - vec2(hl * 0.04, -h * 0.36), vec2(hl * 0.14, h * 0.14));
            keel = max(keel, -hangarCut);
            // Bloc moteurs arrière à 3 tuyères distinctes
            float engCowling = sdBox(q - vec2(-hl * 0.90, 0.0), vec2(hl * 0.09, h * 0.34));
            float bell1 = sdBox(q - vec2(-hl * 0.99, h * 0.22), vec2(hl * 0.05, h * 0.10));
            float bell2 = sdBox(q - vec2(-hl * 1.01, 0.0), vec2(hl * 0.06, h * 0.11));
            float bell3 = sdBox(q - vec2(-hl * 0.99, -h * 0.22), vec2(hl * 0.05, h * 0.10));

            float dHull = min(min(mainWedge, min(terrace1, terrace2)), min(min(bridgeNeck, bridgeHead), keel));
            dHull = min(dHull, min(engCowling, min(bell1, min(bell2, bell3))));

            // Antennes fines : mât dorsal de passerelle + aiguille capteur de proue
            float ant1 = sdSeg(q, vec2(-hl * 0.52, h * 1.12), vec2(-hl * 0.56, h * 1.48), thinR);
            float ant2 = sdSeg(q, vec2(-hl * 0.40, h * 1.12), vec2(-hl * 0.42, h * 1.34), thinR * 0.85);
            float prowSpike = sdSeg(q, vec2(hl * 0.92, 0.0), vec2(hl * 1.12, 0.0), thinR * 0.9);
            dAnt = min(min(ant1, ant2), prowSpike);
            return vec2(dHull, dAnt);

          } else if (modelType == 1) {
            // --- 1 : CHASSEUR ANGULEUX ---
            // Fuselage en dard + verrière anguleuse
            float fuselage = sdAsymWedge(q, -hl * 0.82, hl * 0.98, h * 0.22, h * 0.02, -h * 0.18, -h * 0.02);
            float canopy = sdAsymWedge(q, -hl * 0.22, hl * 0.34, h * 0.42, h * 0.14, h * 0.08, h * 0.04);
            // Ailes anguleuses balayées vers l'arrière (haute et basse)
            float wingTop = sdAsymWedge(q, -hl * 0.86, hl * 0.02, h * 0.86, h * 0.16, h * 0.34, h * 0.08);
            float wingBot = sdAsymWedge(q, -hl * 0.78, -hl * 0.06, -h * 0.08, -h * 0.06, -h * 0.68, -h * 0.14);
            // Double nacelle moteur arrière
            float podTop = sdBox(q - vec2(-hl * 0.74, h * 0.28), vec2(hl * 0.22, h * 0.11));
            float podBot = sdBox(q - vec2(-hl * 0.74, -h * 0.24), vec2(hl * 0.22, h * 0.11));

            float dHull = min(min(fuselage, canopy), min(min(wingTop, wingBot), min(podTop, podBot)));
            // Aiguilles canon/capteur en bout d'ailes et nez
            float gunTop = sdSeg(q, vec2(-hl * 0.78, h * 0.84), vec2(-hl * 0.18, h * 0.84), thinR);
            float gunNose = sdSeg(q, vec2(hl * 0.92, 0.0), vec2(hl * 1.14, 0.0), thinR * 0.85);
            dAnt = min(gunTop, gunNose);
            return vec2(dHull, dAnt);

          } else if (modelType == 2) {
            // --- 2 : VAISSEAU D'EXPLORATION ---
            // Section avant profilée (soucoupe vue de profil + dôme passerelle)
            float saucer = sdEllipse(q - vec2(hl * 0.44, h * 0.18), vec2(hl * 0.54, h * 0.22));
            float bridgeDome = sdEllipse(q - vec2(hl * 0.42, h * 0.40), vec2(hl * 0.18, h * 0.10));
            // Col de liaison incliné
            float neck = sdSeg(q, vec2(hl * 0.22, h * 0.12), vec2(-hl * 0.05, -h * 0.22), h * 0.11);
            // Coque technique ventrale fuselée + déflecteur avant
            float secHull = sdAsymWedge(q, -hl * 0.72, hl * 0.16, -h * 0.06, -h * 0.08, -h * 0.44, -h * 0.34);
            // Pylônes inclinés reliant la coque aux deux nacelles de propulsion
            float pylonTop = sdSeg(q, vec2(-hl * 0.34, -h * 0.14), vec2(-hl * 0.56, h * 0.62), h * 0.065);
            float pylonBot = sdSeg(q, vec2(-hl * 0.36, -h * 0.36), vec2(-hl * 0.58, -h * 0.70), h * 0.055);
            // Double nacelle cylindrique allongée (signature exploration)
            float nacTop = sdBox(q - vec2(-hl * 0.66, h * 0.64), vec2(hl * 0.34, h * 0.12));
            float nacBot = sdBox(q - vec2(-hl * 0.64, -h * 0.70), vec2(hl * 0.30, h * 0.10));

            float dHull = min(min(min(saucer, bridgeDome), min(neck, secHull)), min(min(pylonTop, pylonBot), min(nacTop, nacBot)));
            // Antenne capteur dorsale + sonde avant
            float mast = sdSeg(q, vec2(hl * 0.42, h * 0.48), vec2(hl * 0.40, h * 0.78), thinR);
            float probe = sdSeg(q, vec2(hl * 0.16, -h * 0.22), vec2(hl * 0.34, -h * 0.22), thinR);
            dAnt = min(mast, probe);
            return vec2(dHull, dAnt);

          } else if (modelType == 3) {
            // --- 3 : CARGO LONG / ARCHE COLONIALE ---
            // Longue épine dorsale structurelle
            float spine = sdBox(q - vec2(-hl * 0.02, 0.0), vec2(hl * 0.88, h * 0.14));
            // Proue blindée carénée (habitat / pont avant)
            float prow = sdAsymWedge(q, hl * 0.58, hl * 0.96, h * 0.42, h * 0.24, -h * 0.36, -h * 0.22);
            // 3 modules conteneurs espacés (laisse voir la structure modulaire)
            float mod1 = sdBox(q - vec2(hl * 0.32, h * 0.26), vec2(hl * 0.13, h * 0.18));
            float mod2 = sdBox(q - vec2(-hl * 0.02, h * 0.26), vec2(hl * 0.15, h * 0.20));
            float mod3 = sdBox(q - vec2(-hl * 0.38, h * 0.24), vec2(hl * 0.14, h * 0.18));
            float podBot1 = sdBox(q - vec2(hl * 0.18, -h * 0.26), vec2(hl * 0.18, h * 0.18));
            float podBot2 = sdBox(q - vec2(-hl * 0.24, -h * 0.26), vec2(hl * 0.18, h * 0.18));
            // Tour de commandement arrière + massif bloc propulseur
            float aftTower = sdBox(q - vec2(-hl * 0.68, h * 0.52), vec2(hl * 0.10, h * 0.30));
            float driveBlock = sdBox(q - vec2(-hl * 0.86, 0.0), vec2(hl * 0.15, h * 0.42));

            float dHull = min(min(spine, prow), min(min(mod1, mod2), min(mod3, min(podBot1, podBot2))));
            dHull = min(dHull, min(aftTower, driveBlock));

            // Panneaux radiateurs / solaires et antennes de télémesure
            float radTop = sdSeg(q, vec2(-hl * 0.56, h * 0.42), vec2(-hl * 0.56, h * 0.96), thinR * 1.6);
            float radBot = sdSeg(q, vec2(-hl * 0.56, -h * 0.42), vec2(-hl * 0.56, -h * 0.88), thinR * 1.6);
            float commMast = sdSeg(q, vec2(-hl * 0.68, h * 0.80), vec2(-hl * 0.72, h * 1.24), thinR);
            float bowBoom = sdSeg(q, vec2(hl * 0.94, h * 0.08), vec2(hl * 1.14, h * 0.08), thinR);
            dAnt = min(min(radTop, radBot), min(commMast, bowBoom));
            return vec2(dHull, dAnt);

          } else {
            // --- 4 : VAISSEAU BIO-ORGANIQUE ---
            // Carapace principale fuselée + crête dorsale courbe + bulbe avant
            float body = sdEllipse(q - vec2(hl * 0.05, 0.0), vec2(hl * 0.78, h * 0.34));
            float prowBulb = sdEllipse(q - vec2(hl * 0.58, -h * 0.04), vec2(hl * 0.36, h * 0.24));
            float dorsalCrest = sdEllipse(q - vec2(-hl * 0.12, h * 0.28), vec2(hl * 0.52, h * 0.22));
            // Ailerons organiques courbes balayés vers l'arrière
            float finTop = sdSeg(q, vec2(hl * 0.08, h * 0.24), vec2(-hl * 0.74, h * 0.88), h * 0.10);
            float finBot = sdSeg(q, vec2(-hl * 0.04, -h * 0.22), vec2(-hl * 0.68, -h * 0.76), h * 0.09);
            float dHull = smin(smin(body, prowBulb, h * 0.24), dorsalCrest, h * 0.20);
            dHull = smin(dHull, min(finTop, finBot), h * 0.14);

            // Vrilles / filaments organiques arrière et antennes sensorielles
            float tail1 = sdSeg(q, vec2(-hl * 0.66, h * 0.14), vec2(-hl * 1.16, h * 0.30), thinR * 1.5);
            float tail2 = sdSeg(q, vec2(-hl * 0.68, -h * 0.12), vec2(-hl * 1.12, -h * 0.28), thinR * 1.4);
            float feeler = sdSeg(q, vec2(hl * 0.84, h * 0.06), vec2(hl * 1.08, h * 0.18), thinR * 1.1);
            dAnt = min(min(tail1, tail2), feeler);
            return vec2(dHull, dAnt);
          }
        }

        // Choisit le type de vaisseau en fonction du style et du rôle (strate)
        // slot: 0=capital lointain, 1=escorte lointaine, 2=croiseur médian A, 3=croiseur médian B, 4=chasseur proche
        int pickShipModel(int style, int slot) {
          if (style == 1) {
            // wedge
            if (slot == 4) return 1;
            if (slot == 3) return 1;
            return 0;
          } else if (style == 2) {
            // explorer
            if (slot == 4) return 1;
            return 2;
          } else if (style == 3) {
            // cargo
            if (slot == 4) return 1;
            return 3;
          } else if (style == 4) {
            // organic
            return 4;
          }
          // mixed (défaut neutre) : variété réaliste des 4 classes mécaniques
          if (slot == 0) return 0; // Croiseur en coin amiral
          if (slot == 1) return 3; // Cargo long en fond
          if (slot == 2) return 2; // Vaisseau d'exploration médian
          if (slot == 3) return 3; // Cargo / transporteur médian
          return 1;                // Chasseurs anguleux d'avant-plan
        }

        // Évalue un vaisseau individuel avec coque modulaire, antennes, moteurs, feux de navigation et traînée
        vec4 evaluateStarship(
          vec2 p,
          vec2 shipPos,
          float pitchAngle,
          float curveK,
          float shipLen,
          float shipH,
          float heading,
          int modelType,
          float distFactor,       // 0 = proche, 1 = très lointain
          vec3 hullCol,
          vec3 engCol,
          vec3 hazeCol,
          float time,
          float seed,
          float baseAA
        ) {
          vec2 d = p - shipPos;
          float maxReach = shipLen * (0.85 + uTrailLength * 1.9);
          if (abs(d.x) > maxReach || abs(d.y) > shipLen * 0.85) {
            return vec4(0.0);
          }

          float c = cos(-pitchAngle);
          float s = sin(-pitchAngle);
          vec2 local = vec2(d.x * c - d.y * s, d.x * s + d.y * c);
          local.x *= heading;

          float hl = shipLen * 0.5;
          float distBlur = baseAA * (1.0 + distFactor * 2.4 * (0.35 + uAtmosphericHaze));
          float thinR = max(baseAA * 0.55, shipH * 0.028);

          vec3 col = vec3(0.0);
          float alpha = 0.0;

          // Position X de sortie des tuyères selon le modèle
          float nozzleX = (modelType == 0) ? (-hl * 1.03)
                        : (modelType == 1) ? (-hl * 0.94)
                        : (modelType == 2) ? (-hl * 0.98)
                        : (modelType == 3) ? (-hl * 1.00)
                        : (-hl * 0.72);

          // 1. Traînée de propulsion ionique / plasma suivant la courbure de la trajectoire
          if (local.x < nozzleX + shipH * 0.35) {
            float trailX = nozzleX - local.x;
            float maxTrailLen = shipLen * (0.50 + uTrailLength * 1.40);
            if (trailX > -shipH * 0.25 && trailX < maxTrailLen) {
              float uT = clamp(trailX / max(0.001, maxTrailLen), 0.0, 1.0);
              float wakeCurveY = curveK * trailX * trailX * 1.85;
              float wy = local.y - wakeCurveY;
              float spread = 1.0 + uT * (1.05 + distFactor * 0.85);

              float plumeMask = 0.0;
              float coreMask = 0.0;

              if (modelType == 0 || modelType == 3) {
                // Triple bloc tuyères (croiseur en coin / cargo lourd)
                float sep = shipH * (modelType == 0 ? 0.22 : 0.24);
                float hw = shipH * 0.115 * spread;
                float dMin = min(abs(wy), min(abs(wy - sep), abs(wy + sep)));
                plumeMask = exp(-pow(dMin / max(0.0004, hw), 1.7));
                coreMask = exp(-pow(dMin / max(0.0003, hw * 0.34), 2.0));
              } else if (modelType == 2) {
                // Double nacelle haute/basse (vaisseau d'exploration)
                float hw = shipH * 0.105 * spread;
                float dMin = min(abs(wy - shipH * 0.64), abs(wy + shipH * 0.70));
                plumeMask = exp(-pow(dMin / max(0.0004, hw), 1.65));
                coreMask = exp(-pow(dMin / max(0.0003, hw * 0.36), 2.0));
              } else if (modelType == 1) {
                // Double tuyère rapprochée (chasseur anguleux)
                float hw = shipH * 0.105 * spread;
                float dMin = min(abs(wy - shipH * 0.28), abs(wy + shipH * 0.24));
                plumeMask = exp(-pow(dMin / max(0.0004, hw), 1.65));
                coreMask = exp(-pow(dMin / max(0.0003, hw * 0.36), 2.0));
              } else {
                // Panache bio-plasma ondulant (vaisseau organique)
                float bioWave = sin(trailX * 52.0 - time * 4.5 + seed * 7.0) * shipH * 0.09 * uT;
                float hw = shipH * 0.19 * spread;
                plumeMask = exp(-pow(abs(wy - bioWave) / max(0.0005, hw), 1.55));
                coreMask = exp(-pow(abs(wy - bioWave) / max(0.0004, hw * 0.40), 2.0));
              }

              float longitudinal = pow(max(0.0, 1.0 - uT), 1.85) * smoothstep(-shipH * 0.18, shipH * 0.06, trailX);
              float turb = 1.0;
              if (uQualityLevel >= 1) {
                float machWave = 0.88 + 0.12 * sin(trailX * 155.0 - time * 13.0 + seed * 9.0);
                float wakeNoise = 0.80 + 0.20 * snoise(vec2(trailX * 30.0 - time * 5.5, wy * 75.0 + seed * 5.0));
                turb = machWave * wakeNoise;
              }

              float trailAlpha = clamp(plumeMask * longitudinal * turb * (0.95 - distFactor * 0.32), 0.0, 1.0);
              if (trailAlpha > 0.005) {
                vec3 hotCore = mix(engCol, vec3(0.96, 0.99, 1.0), clamp(coreMask * (1.0 - uT * 0.82), 0.0, 0.94));
                vec3 trailCol = mix(engCol * 0.72, hotCore * 1.48, coreMask * 0.72 + (1.0 - uT) * 0.28);
                trailCol = mix(trailCol, hazeCol, distFactor * uAtmosphericHaze * 0.42);
                col = trailCol;
                alpha = trailAlpha * 0.88;
              }
            }
          }

          // 2. Coque modulaire + antennes fines (SDF anti-aliasée + flou optique de distance)
          vec2 sdfRes = shipModularSDF(local, shipLen, shipH, modelType, thinR);
          float dHull = sdfRes.x;
          float dAnt = sdfRes.y;
          float hullMask = 1.0 - smoothstep(-distBlur * 0.45, distBlur * 0.82, dHull);
          float antMask = (uQualityLevel >= 1)
            ? (1.0 - smoothstep(-distBlur * 0.3, distBlur * 0.95, dAnt)) * (1.0 - distFactor * 0.45)
            : 0.0;
          float bodyMask = max(hullMask, antMask * 0.85);

          if (bodyMask > 0.004) {
            // Éclairage directionnel réaliste de la coque (arêtes dorsales éclairées, ventre dans l'ombre)
            float yNorm = clamp(local.y / max(0.0005, shipH), -1.0, 1.0);
            float dorsalLight = smoothstep(-0.40, 0.72, yNorm);
            vec3 litRim = mix(hullCol * 1.95, vec3(0.76, 0.83, 0.94), 0.26);
            vec3 shadowHull = hullCol * 0.46;
            vec3 shipCol = mix(shadowHull, litRim, dorsalLight);

            // Panneaux de blindage / côtes organiques et liseré spéculaire dorsal (HIGH)
            if (uQualityLevel >= 2) {
              if (modelType == 4) {
                // Côtes bio-organiques et veines internes légèrement bioluminescentes
                float ribs = 0.5 + 0.5 * sin(local.x / max(0.002, shipLen) * 34.0 + local.y / max(0.001, shipH) * 2.5);
                shipCol *= (0.86 + 0.24 * ribs);
                float bioPulse = 0.45 + 0.55 * sin(time * 1.8 + seed * 5.0 - local.x * 16.0);
                float bioVent = smoothstep(0.76, 0.96, ribs) * smoothstep(shipH * 0.22, 0.0, abs(local.y)) * bioPulse;
                shipCol += engCol * bioVent * 0.65 * (1.0 - distFactor * 0.45);
              } else {
                // Panneaux de blindage et nervures structurelles
                float pxGrid = floor((local.x + hl) / max(0.002, shipLen * 0.095));
                float pyGrid = floor((local.y + shipH) / max(0.001, shipH * 0.35));
                float panelShade = hash12(vec2(pxGrid, pyGrid + seed * 7.0)) * 0.18 - 0.09;
                shipCol *= (1.0 + panelShade);
              }
              // Fin reflet métallique rasant sur le contour dorsal
              float rimEdge = smoothstep(-distBlur * 2.2, 0.0, dHull) * smoothstep(0.08, 0.65, yNorm) * hullMask;
              shipCol += vec3(0.78, 0.86, 0.98) * rimEdge * (0.34 * (1.0 - distFactor * 0.55));
            }

            // Hublots / rangées de ponts fins et réalistes (capitaux, exploration, cargos — MEDIUM/HIGH)
            if (uQualityLevel >= 1 && (modelType == 0 || modelType == 2 || modelType == 3)) {
              float deckY = (modelType == 2) ? (shipH * 0.18) : (modelType == 3 ? (shipH * 0.24) : (shipH * 0.14));
              float deckBand = smoothstep(shipH * 0.085, shipH * 0.015, abs(local.y - deckY));
              float xMinWin = (modelType == 2) ? (hl * 0.04) : (-hl * 0.58);
              float xMaxWin = (modelType == 2) ? (hl * 0.82) : (hl * 0.62);
              if (deckBand > 0.05 && local.x > xMinWin && local.x < xMaxWin) {
                float pitchWin = max(0.0012, shipLen * 0.026);
                float winCell = floor((local.x + hl) / pitchWin);
                float winPhase = fract((local.x + hl) / pitchWin);
                float winOn = step(0.52, hash12(vec2(winCell, seed * 11.3)));
                float winDot = smoothstep(0.28, 0.10, abs(winPhase - 0.5)) * deckBand * winOn;
                vec3 deckWarm = mix(vec3(1.0, 0.90, 0.68), engCol, modelType == 2 ? 0.38 : 0.20);
                shipCol += deckWarm * winDot * (0.95 - distFactor * 0.35);
              }
            }

            // Collecteur avant lumineux des nacelles sur le vaisseau d'exploration
            if (modelType == 2 && uQualityLevel >= 1) {
              float dIntake1 = length((local - vec2(-hl * 0.33, shipH * 0.64)) / vec2(hl * 0.05, shipH * 0.10));
              float dIntake2 = length((local - vec2(-hl * 0.35, -shipH * 0.70)) / vec2(hl * 0.05, shipH * 0.09));
              float intake = exp(-pow(min(dIntake1, dIntake2), 2.0));
              shipCol += mix(engCol, vec3(1.0, 0.85, 0.55), 0.35) * intake * 0.85;
            }

            // Lueur directe des bouches de tuyères sur la poupe
            float aftGlow = exp(-max(0.0, local.x - nozzleX) / max(0.001, shipLen * 0.065))
                          * smoothstep(shipH * 0.85, 0.0, abs(local.y));
            vec3 nozzleBright = mix(engCol, vec3(0.96, 0.99, 1.0), 0.60);
            shipCol += nozzleBright * aftGlow * 0.85;

            // Perspective atmosphérique (désaturation + voile avec la distance)
            float lum = dot(shipCol, vec3(0.299, 0.587, 0.114));
            shipCol = mix(shipCol, vec3(lum), distFactor * 0.44);
            float veil = clamp(distFactor * uAtmosphericHaze * 0.76, 0.0, 0.82);
            shipCol = mix(shipCol, hazeCol, veil);

            float finalBodyAlpha = bodyMask * (1.0 - distFactor * uAtmosphericHaze * 0.26);
            col = mix(col, shipCol, finalBodyAlpha);
            alpha = max(alpha, finalBodyAlpha);
          }

          // 3. Points lumineux directs de tuyères (cœur incandescent net sur chaque moteur)
          {
            float portR = max(baseAA * 1.4, shipH * 0.11);
            float portGlow = 0.0;
            if (modelType == 0 || modelType == 3) {
              float sep = shipH * (modelType == 0 ? 0.22 : 0.24);
              float g0 = exp(-pow(length((local - vec2(nozzleX, 0.0)) / vec2(portR * 0.85, portR)), 2.0));
              float g1 = exp(-pow(length((local - vec2(nozzleX, sep)) / vec2(portR * 0.85, portR)), 2.0));
              float g2 = exp(-pow(length((local - vec2(nozzleX, -sep)) / vec2(portR * 0.85, portR)), 2.0));
              portGlow = max(g0, max(g1, g2));
            } else if (modelType == 2) {
              float g1 = exp(-pow(length((local - vec2(nozzleX, shipH * 0.64)) / vec2(portR * 0.85, portR)), 2.0));
              float g2 = exp(-pow(length((local - vec2(nozzleX, -shipH * 0.70)) / vec2(portR * 0.85, portR)), 2.0));
              portGlow = max(g1, g2);
            } else if (modelType == 1) {
              float g1 = exp(-pow(length((local - vec2(nozzleX, shipH * 0.28)) / vec2(portR * 0.8, portR)), 2.0));
              float g2 = exp(-pow(length((local - vec2(nozzleX, -shipH * 0.24)) / vec2(portR * 0.8, portR)), 2.0));
              portGlow = max(g1, g2);
            } else {
              portGlow = exp(-pow(length((local - vec2(nozzleX, 0.0)) / vec2(portR * 1.2, portR * 1.3)), 2.0));
            }
            if (portGlow > 0.02) {
              vec3 hotPort = mix(engCol, vec3(0.98, 1.0, 1.0), 0.72) * (1.0 - distFactor * 0.25);
              col += hotPort * portGlow * 1.25;
              alpha = max(alpha, portGlow * 0.92);
            }
          }

          // 4. Feux de navigation ponctuels et nets (cœur minuscule + halo serré, jamais de tache floue)
          if (uQualityLevel >= 1 || modelType == 0 || modelType == 3) {
            float strobeR = 0.30 + 0.85 * navStrobe(time, 2.35 + fract(seed * 3.1) * 1.1, seed * 7.3);
            float strobeW = 0.16 + 1.05 * navStrobe(time, 2.95 + fract(seed * 5.7) * 1.3, seed * 13.1 + 1.4);

            vec2 noseLightPos = (modelType == 2)
              ? vec2(hl * 0.92, shipH * 0.18)
              : vec2(hl * 0.88, shipH * 0.04);
            vec2 mastLightPos = (modelType == 0)
              ? vec2(-hl * 0.56, shipH * 1.44)
              : (modelType == 3) ? vec2(-hl * 0.72, shipH * 1.20)
              : (modelType == 2) ? vec2(hl * 0.40, shipH * 0.76)
              : vec2(-hl * 0.52, shipH * 0.68);

            // Cœur ponctuel fin + halo maîtrisé
            float coreR = max(baseAA * 1.05, shipH * 0.052);
            float haloR = max(baseAA * 2.4, shipH * (0.145 + distFactor * 0.08));

            float dNose = length(local - noseLightPos);
            float dMast = length(local - mastLightPos);

            float nCore = exp(-pow(dNose / coreR, 2.0));
            float nHalo = exp(-pow(dNose / haloR, 1.75)) * 0.32;
            float mCore = exp(-pow(dMast / coreR, 2.0));
            float mHalo = exp(-pow(dMast / (haloR * 1.15), 1.75)) * 0.34;

            vec3 beaconRed = vec3(1.0, 0.28, 0.20);
            vec3 beaconWhite = mix(vec3(0.96, 0.99, 1.0), engCol, 0.26);
            float navFade = 1.0 - distFactor * 0.32;

            vec3 navAdd = (
              (beaconRed * nHalo + vec3(1.0, 0.78, 0.70) * nCore) * strobeR
              + (beaconWhite * mHalo + vec3(1.0) * mCore) * strobeW
            ) * navFade * 1.35;

            float navAlpha = clamp(((nCore + nHalo) * strobeR + (mCore + mHalo) * strobeW) * navFade, 0.0, 1.0);
            col += navAdd;
            alpha = max(alpha, navAlpha);
          }

          return vec4(col, alpha);
        }

        // Calcule position, tangente d'assiette et courbure locale d'une trajectoire courbe lente
        void evalCurvedFlight(
          float progress,
          float baseY,
          float heading,
          float aspect,
          float curveAmp,
          float curveFreq,
          float phase,
          out vec2 pos,
          out float pitchAngle,
          out float curveK
        ) {
          float span = aspect + 0.95;
          float x = (heading > 0.0)
            ? (-0.475 + progress * span)
            : (aspect + 0.475 - progress * span);
          float arg = x * curveFreq + phase;
          float y = baseY + sin(arg) * curveAmp;
          float dydx = cos(arg) * curveAmp * curveFreq;
          float d2ydx2 = -sin(arg) * curveAmp * curveFreq * curveFreq;

          pos = vec2(x, y);
          pitchAngle = atan(dydx, 1.0);
          curveK = d2ydx2 * 0.5;
        }

        void main() {
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float baseAA = 1.3 / max(1.0, uResolution.y);
          vec2 uv = vUv;
          vec2 pBase = vec2(uv.x * aspect, uv.y);
          float t = uTime;

          vec3 baseHull = uUseCustomColors ? uHullColor : (uPaletteSecondary * 0.34);
          vec3 baseEngine = uUseCustomColors ? uEngineColor : uPaletteAccent;
          vec3 hazeCol = mix(uPalettePrimary * 0.42, mix(baseHull * 1.45, vec3(0.32, 0.42, 0.58), 0.45), 0.55);

          float densityFactor = clamp(uDensity, 0.4, 2.0);
          float randVar = clamp(uRandomness, 0.0, 1.0);
          float curveBase = clamp(uCurveAmount, 0.0, 1.0) * (0.062 + 0.036 * randVar);

          vec4 result = vec4(0.0);

          // =========================================================================
          // STRATE 3 : Plan Lointain (Vaisseau amiral colossal + escorte lointaine)
          // =========================================================================
          {
            float shiftX = uMouse.x * uDepth * 0.08 * aspect;
            float shiftY = uMouse.y * uDepth * 0.045 + uScroll * 0.045;
            vec2 pFar = pBase + vec2(shiftX, shiftY);

            float prog0 = fract(t * uSpeed * 0.020 + 0.27);
            vec2 pos0;
            float ang0;
            float k0;
            evalCurvedFlight(prog0, 0.72 + (randVar - 0.5) * 0.07, 1.0, aspect, curveBase * 0.80, 1.38, 0.6, pos0, ang0, k0);
            int model0 = pickShipModel(uStyle, 0);
            vec4 dread = evaluateStarship(
              pFar, pos0, ang0, k0,
              0.38, 0.062, 1.0, model0, 0.78,
              baseHull, baseEngine * 0.88, hazeCol, t, 1.3, baseAA
            );
            if (dread.a > 0.004) {
              result = dread;
            }

            if (uQualityLevel >= 2 && densityFactor >= 0.75) {
              float prog1 = fract(t * uSpeed * 0.017 + 0.74);
              vec2 pos1;
              float ang1;
              float k1;
              evalCurvedFlight(prog1, 0.81 - randVar * 0.05, 1.0, aspect, curveBase * 0.60, 1.22, 2.4, pos1, ang1, k1);
              int model1 = pickShipModel(uStyle, 1);
              vec4 escortFar = evaluateStarship(
                pFar, pos1, ang1, k1,
                0.21, 0.034, 1.0, model1, 0.88,
                baseHull, baseEngine * 0.78, hazeCol, t, 4.7, baseAA
              );
              if (escortFar.a > 0.004) {
                result.rgb = mix(result.rgb, escortFar.rgb, escortFar.a);
                result.a = max(result.a, escortFar.a);
              }
            }
          }

          // =========================================================================
          // STRATE 2 : Plan Intermédiaire (Croiseurs, Explorateurs & Cargos en formation)
          // =========================================================================
          {
            float shiftX = uMouse.x * uDepth * 0.22 * aspect;
            float shiftY = uMouse.y * uDepth * 0.12 + uScroll * 0.10;
            vec2 pMid = pBase + vec2(shiftX, shiftY);

            int midCount = (uQualityLevel == 0) ? 1 : (uQualityLevel == 1 ? 3 : 4);
            int activeMid = int(clamp(floor(float(midCount) * densityFactor + 0.45), 1.0, 4.0));

            for (int i = 0; i < 4; i++) {
              if (i >= activeMid) break;
              float fi = float(i);
              float hA = hash12(vec2(fi + 1.0, 17.3));
              float hB = hash12(vec2(fi + 5.0, 41.9));

              float spd = uSpeed * (0.044 + hA * 0.025);
              float prog = fract(t * spd + fi * 0.26 + 0.16 + hB * 0.22 * randVar);
              float baseY = 0.43 + (fi - 1.5) * 0.09 + (hA - 0.5) * 0.13 * randVar;
              float dir = (i == 2) ? -1.0 : 1.0;
              int model = pickShipModel(uStyle, (i == 1 || i == 3) ? 3 : 2);
              float scaleS = 0.88 + hB * 0.36;
              float distF = 0.36 + hA * 0.24;

              vec2 posM;
              float angM;
              float kM;
              evalCurvedFlight(
                prog, baseY, dir, aspect,
                curveBase * (0.75 + hB * 0.55),
                1.55 + hA * 0.85,
                fi * 1.9 + hB * 3.0,
                posM, angM, kM
              );

              vec4 cruiser = evaluateStarship(
                pMid, posM, angM, kM,
                0.175 * scaleS, 0.029 * scaleS, dir, model, distF,
                baseHull, baseEngine, hazeCol, t, fi * 7.3 + 11.1, baseAA
              );
              if (cruiser.a > 0.004) {
                result.rgb = mix(result.rgb, cruiser.rgb, cruiser.a);
                result.a = max(result.a, cruiser.a);
              }
            }
          }

          // =========================================================================
          // STRATE 1 : Avant-Plan (Chasseurs anguleux & Escorteurs agiles, nets)
          // =========================================================================
          if (uQualityLevel >= 2) {
            float shiftX = uMouse.x * uDepth * 0.44 * aspect;
            float shiftY = uMouse.y * uDepth * 0.24 + uScroll * 0.19;
            vec2 pNear = pBase + vec2(shiftX, shiftY);

            int activeNear = int(clamp(floor(2.2 * densityFactor + 0.35), 1.0, 3.0));
            for (int j = 0; j < 3; j++) {
              if (j >= activeNear) break;
              float fj = float(j);
              float hA = hash12(vec2(fj + 11.0, 29.7));
              float hB = hash12(vec2(fj + 19.0, 63.1));

              float spd = uSpeed * (0.095 + hA * 0.042);
              float prog = fract(t * spd + fj * 0.34 + 0.22);
              float dir = (j == 1) ? 1.0 : -1.0;
              float baseY = 0.22 + fj * 0.13 + (hB - 0.5) * 0.10 * randVar;
              int model = pickShipModel(uStyle, (j == 2) ? 2 : 4);
              float scaleN = 0.88 + hA * 0.34;

              vec2 posN;
              float angN;
              float kN;
              evalCurvedFlight(
                prog, baseY, dir, aspect,
                curveBase * (1.05 + hA * 0.65),
                1.90 + hB * 0.8,
                fj * 2.7 + 0.9,
                posN, angN, kN
              );

              vec4 fighter = evaluateStarship(
                pNear, posN, angN, kN,
                0.105 * scaleN, 0.020 * scaleN, dir, model, 0.08 + fj * 0.05,
                baseHull * 1.16, baseEngine * 1.18, hazeCol, t, fj * 13.7 + 31.4, baseAA
              );
              if (fighter.a > 0.004) {
                result.rgb = mix(result.rgb, fighter.rgb, fighter.a);
                result.a = max(result.a, fighter.a);
              }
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

  public updateProps(newProps: Partial<ParallaxFleetProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.hullColor !== undefined) {
      this.hullColorVec.set(newProps.hullColor)
      this.material.uniforms.uHullColor.value = this.hullColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.engineColor !== undefined) {
      this.engineColorVec.set(newProps.engineColor)
      this.material.uniforms.uEngineColor.value = this.engineColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.trailLength !== undefined)
      this.material.uniforms.uTrailLength.value = newProps.trailLength
    if (newProps.atmosphericHaze !== undefined)
      this.material.uniforms.uAtmosphericHaze.value = newProps.atmosphericHaze
    if (newProps.curveAmount !== undefined)
      this.material.uniforms.uCurveAmount.value = newProps.curveAmount
    if (newProps.style !== undefined) {
      this.material.uniforms.uStyle.value = FLEET_STYLE_MAP[newProps.style] ?? 0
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

export const ParallaxFleetDefinition: IBrickDefinition<ParallaxFleetProps> = {
  type: 'parallax_fleet',
  category: 'intermediate',
  create: (id, props, context) => new ParallaxFleetInstance(id, props, context),
}

BrickRegistry.register(ParallaxFleetDefinition)
