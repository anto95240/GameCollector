/**
 * src/theme-engine/bricks/special/GravitationalLensingBrick.ts
 *
 * Brique Spéciale : Lentille Gravitationnelle, Trou Noir & Vortex (Couche : Spéciaux).
 * Simulation optique relativiste hybride (distorsion réelle du fond via FramebufferTexture
 * en HIGH/MEDIUM + rendu analytique autonome ultra-léger en LOW, 1 seul draw call GPU) :
 * - Trou noir : ombre d'horizon nette, anneau de photons fin, disque d'accrétion continu
 *   (avant + arches gravitationnelles supérieure et inférieure courbées), cisaillement
 *   képlérien lent, effet Doppler relativiste (côté en approche sur-lumineux/chaud, côté
 *   fuyant redshifté) et étoiles du fond étirées en arcs d'Einstein ('black_hole')
 * - Portail énergétique circulaire à caustiques Cherenkov ondulantes ('portal')
 * - Vortex spatio-temporel en spirale lumineuse ('wormhole')
 * - Multiples lentilles dimensionnelles à dispersion chromatique ('multilens')
 * - Lentille gravitationnelle faible en arcs d'Einstein réactifs à la souris ('weak_lensing')
 * - Flux centripète de superamas convergeant vers un attracteur ('attractor')
 *
 * Adaptation stricte aux 3 paliers de qualité (HIGH, MEDIUM, LOW).
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D, GLSL_VORONOI_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

export type GravitationalLensMode =
  | 'black_hole'
  | 'portal'
  | 'wormhole'
  | 'multilens'
  | 'weak_lensing'
  | 'attractor'

export interface GravitationalLensingProps {
  /** Teinte principale du disque d'accrétion, portail ou arcs (défaut #fb923c ou uPaletteAccent). */
  diskColor?: string
  /** Teinte secondaire de dispersion / spirale / couronne (défaut #38bdf8 ou uPalettePrimary). */
  secondaryColor?: string
  /** Teinte du cœur / horizon des événements (défaut #020308). */
  coreColor?: string
  /** Topologie de l'effet gravitationnel (défaut 'black_hole'). */
  lensMode?: GravitationalLensMode
  /** Rayon de l'horizon des événements ou du portail (0.0 à 0.35, défaut 0.14). */
  coreRadius?: number
  /** Inclinaison du disque d'accrétion en mode black_hole (0.05 à 0.55, défaut 0.22). */
  diskTilt?: number
  /** Brillance de l'anneau d'Einstein / sphère de photons (0.0 à 1.5, défaut 0.9). */
  einsteinRing?: number
  /** Torsion de la spirale en mode wormhole / attractor (0.2 à 2.5, défaut 1.2). */
  spiralTwist?: number
  /** Force des ondulations liquides en mode portal (0.0 à 1.2, défaut 0.7). */
  rippleStrength?: number
  /** Décalage spectral rouge/Doppler (0.0 à 1.0, défaut 0.25). */
  redshift?: number
  /** Nombre d'arcs / flux gravitationnels en modes weak_lensing et attractor (4 à 24, défaut 12). */
  arcCount?: number
  /** Vitesse d'aspiration centripète en mode attractor (0.1 à 1.5, défaut 0.6). */
  inflowSpeed?: number
  /** Dispersion chromatique RVB sur la couronne (0.0 à 1.0, défaut 0.35). */
  chromaticSplit?: number
  /** Échelle spatiale de l'effet (0.5 à 2.0, défaut 1.0). */
  density?: number
  /** Vitesse d'animation globale (0.0 à 2.0, défaut 0.35). */
  speed?: number
  /** Réactivité à la souris et parallaxe (0.0 à 1.0, défaut 0.4). */
  depth?: number
  /** Radiance lumineuse globale (0.2 à 2.5, défaut 1.1). */
  intensity?: number
  /** Turbulence organique FBM (0.0 à 1.0, défaut 0.45). */
  randomness?: number
  /** Intensité de l'asymétrie lumineuse Doppler relativiste (0.0 à 1.8, défaut 1.0). */
  dopplerStrength?: number
  /** Puissance de la distorsion gravitationnelle du fond et des arcs d'Einstein (0.0 à 2.0, défaut 1.0). */
  lensingStrength?: number
  /** Acuité de l'anneau de photons autour de l'horizon des événements (0.4 à 2.0, défaut 1.0). */
  photonRingSharpness?: number
}

const LENS_MODE_MAP: Record<GravitationalLensMode, number> = {
  black_hole: 0,
  portal: 1,
  wormhole: 2,
  multilens: 3,
  weak_lensing: 4,
  attractor: 5,
}

export class GravitationalLensingInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'gravitational_lensing'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private frameTex: THREE.FramebufferTexture | null = null
  private dbSize = new THREE.Vector2()
  private scene: THREE.Scene
  private props: GravitationalLensingProps
  private diskColorVec: THREE.Color
  private secondaryColorVec: THREE.Color
  private coreColorVec: THREE.Color
  private currentQuality: QualityTier

  constructor(id: string, props: GravitationalLensingProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene
    this.currentQuality = context.quality

    this.diskColorVec = new THREE.Color(props.diskColor ?? '#fb923c')
    this.secondaryColorVec = new THREE.Color(props.secondaryColor ?? '#38bdf8')
    this.coreColorVec = new THREE.Color(props.coreColor ?? '#020308')

    const lensModeIdx = LENS_MODE_MAP[props.lensMode ?? 'black_hole'] ?? 0
    const coreRadius = props.coreRadius ?? 0.14
    const diskTilt = props.diskTilt ?? 0.22
    const einsteinRing = props.einsteinRing ?? 0.9
    const spiralTwist = props.spiralTwist ?? 1.2
    const rippleStrength = props.rippleStrength ?? 0.7
    const redshift = props.redshift ?? 0.25
    const arcCount = props.arcCount ?? 12
    const inflowSpeed = props.inflowSpeed ?? 0.6
    const chromaticSplit = props.chromaticSplit ?? 0.35
    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.35
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 1.1
    const randomness = props.randomness ?? 0.45
    const dopplerStrength = props.dopplerStrength ?? 1.0
    const lensingStrength = props.lensingStrength ?? 1.0
    const photonRingSharpness = props.photonRingSharpness ?? 1.0

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uScroll: context.sharedUniforms.uScroll,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uDiskColor: { value: this.diskColorVec },
        uSecondaryColor: { value: this.secondaryColorVec },
        uCoreColor: { value: this.coreColorVec },
        uUseCustomColors: { value: Boolean(props.diskColor || props.secondaryColor) },
        uLensMode: { value: lensModeIdx },
        uCoreRadius: { value: coreRadius },
        uDiskTilt: { value: diskTilt },
        uEinsteinRing: { value: einsteinRing },
        uSpiralTwist: { value: spiralTwist },
        uRippleStrength: { value: rippleStrength },
        uRedshift: { value: redshift },
        uArcCount: { value: arcCount },
        uInflowSpeed: { value: inflowSpeed },
        uChromaticSplit: { value: chromaticSplit },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uDopplerStrength: { value: dopplerStrength },
        uLensingStrength: { value: lensingStrength },
        uPhotonRingSharpness: { value: photonRingSharpness },
        uScreenTex: { value: null },
        uHasScreenTex: { value: false },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9965, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform float uScroll;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uDiskColor;
        uniform vec3 uSecondaryColor;
        uniform vec3 uCoreColor;
        uniform bool uUseCustomColors;
        uniform int uLensMode;
        uniform float uCoreRadius;
        uniform float uDiskTilt;
        uniform float uEinsteinRing;
        uniform float uSpiralTwist;
        uniform float uRippleStrength;
        uniform float uRedshift;
        uniform float uArcCount;
        uniform float uInflowSpeed;
        uniform float uChromaticSplit;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uDopplerStrength;
        uniform float uLensingStrength;
        uniform float uPhotonRingSharpness;
        uniform sampler2D uScreenTex;
        uniform bool uHasScreenTex;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}
        ${GLSL_VORONOI_2D}

        const float PI = 3.14159265;
        const float TAU = 6.28318530;

        mat2 rot2(float a) {
          float c = cos(a), s = sin(a);
          return mat2(c, -s, s, c);
        }

        // Évalue une strate d'étoiles de fond dans le plan source (déformé par lentille gravitationnelle)
        // Retourne rgb = couleur stellaire (températures variées bleu-blanc / blanc / or-orange)
        vec3 sampleStarField(vec2 srcP, float scale, float threshold, float t, float seed) {
          vec2 g = srcP * scale;
          vec2 cell = floor(g);
          vec2 f = fract(g);
          float h = hash12(cell + seed);
          if (h < threshold) return vec3(0.0);

          vec2 j = hash22(cell + seed * 1.9 + 7.1) * 0.68 + 0.16;
          vec2 d = f - j;
          float dist2 = dot(d, d);
          float mag = pow(clamp((h - threshold) / max(0.01, 1.0 - threshold), 0.0, 1.0), 1.65);
          float core = exp(-dist2 * mix(520.0, 180.0, mag));
          float halo = exp(-dist2 * 52.0) * 0.24 * mag;
          float twinkle = 0.84 + 0.16 * sin(t * (1.1 + h * 1.8) + h * 37.0);

          // Température stellaire réaliste (bleu-blanc chaud, blanc pur, crème, doré pâle)
          float temp = hash12(cell * 1.7 + seed + 31.4);
          vec3 starCol = mix(
            vec3(0.68, 0.84, 1.0),
            mix(vec3(1.0, 0.98, 0.94), vec3(1.0, 0.78, 0.56), smoothstep(0.55, 1.0, temp)),
            smoothstep(0.0, 0.55, temp)
          );
          return starCol * (core + halo) * (0.38 + 0.95 * mag) * twinkle;
        }

        // Champ stellaire échantillonné dans la direction déviée par la géodésique 3D :
        // les étoiles situées derrière le trou noir s'étirent naturellement en arcs d'Einstein courbes.
        vec3 sampleDeflectedSky(vec3 escDir, vec3 camRight, vec3 camUp, vec3 camForward, float t) {
          // Projection stéréographique régulière sans singularité même pour les rayons déviés > 90°
          float dz = dot(escDir, camForward);
          vec2 plane = vec2(dot(escDir, camRight), dot(escDir, camUp));
          vec2 skyUv = plane / (1.0 + max(-0.82, dz));
          vec2 drift = vec2(t * 0.0025, -t * 0.0012);

          vec3 col = sampleStarField(skyUv + drift, 26.0, 0.86, t, 17.3);
          if (uQualityLevel >= 1) {
            col += sampleStarField(skyUv * 1.48 - drift * 0.5, 38.0, 0.89, t, 53.1) * 0.72;
          }
          if (uQualityLevel >= 2) {
            // Fine strate lointaine + quelques étoiles/galaxies proches de l'axe optique
            // qui se courbent physiquement en arcs d'Einstein nets autour de l'anneau critique
            col += sampleStarField(skyUv * 2.15 + drift * 0.3, 52.0, 0.91, t, 91.7) * 0.52;
            vec2 axisD1 = skyUv - vec2(0.032, 0.018);
            vec2 axisD2 = skyUv - vec2(-0.026, -0.029);
            float eArc1 = exp(-dot(axisD1, axisD1) * 5200.0) * 0.85;
            float eArc2 = exp(-dot(axisD2, axisD2) * 6800.0) * 0.65;
            col += vec3(0.82, 0.91, 1.0) * eArc1 + vec3(1.0, 0.88, 0.72) * eArc2;
          }
          return col;
        }

        // Champ d'étoiles du fond courbé analytiquement (utilisé en LOW et dans wormhole / weak_lensing)
        vec3 lensedBackgroundStars(vec2 p, float r, float massR, float einsteinR, float lensPow, float t) {
          if (r < massR * 0.97) return vec3(0.0);
          float r2 = max(0.0008, r * r);
          float defl = clamp((einsteinR * einsteinR * lensPow) / r2, 0.0, 0.96);
          vec2 betaPrimary = p * (1.0 - defl);
          vec2 drift = vec2(t * 0.004, -t * 0.002);

          vec3 col = sampleStarField(betaPrimary + drift, 18.0, 0.85, t, 13.7);
          if (uQualityLevel >= 2) {
            col += sampleStarField(betaPrimary * 1.42 - drift * 0.6, 28.0, 0.88, t, 47.3) * 0.68;
          }

          // Amplification gravitationnelle proche de la courbe critique
          float einsteinBoost = 1.0 + exp(-abs(r - einsteinR) * (11.0 / max(0.08, massR * 2.2))) * 0.95 * lensPow;
          float horizonFade = smoothstep(massR * 0.99, massR * 1.12, r);
          return col * einsteinBoost * horizonFade;
        }

        // Filaments képlériens fins et serrés dans le disque d'accrétion (rotation très lente)
        // rNorm : rayon en unités r_s (ISCO ~ 2.65 .. bord ~ 10.2)
        float keplerDiskPlasma(float rUnits, float angle, float tSlow, float randAmt) {
          float rNorm = max(1.0, rUnits / 2.65);
          float logR = log(rNorm);
          // Rotation képlérienne différentielle très lente : plus vive près de l'ISCO, lente en périphérie
          float omega = 0.44 / pow(rNorm, 1.35);
          float sheared = angle - tSlow * omega + logR * (4.6 + randAmt * 2.2);

          // Sillons concentriques fins (bandes chaudes et sillons sombres de plasma/poussière)
          float bands = 0.52
            + 0.24 * sin(logR * 22.0 - tSlow * 0.16)
            + 0.14 * sin(logR * 43.0 + 1.9)
            + 0.10 * sin(logR * 71.0 - 0.7);

          if (uQualityLevel == 0) {
            float f1 = 0.5 + 0.5 * sin(sheared * 2.0 + logR * 7.0);
            float f2 = 0.5 + 0.5 * sin(sheared * 3.0 - logR * 12.0 + tSlow * 0.12);
            return clamp(bands * (0.48 + 0.62 * (f1 * 0.62 + f2 * 0.38)), 0.14, 1.45);
          }

          vec2 circ = vec2(cos(sheared), sin(sheared));
          vec2 p1 = circ * (1.85 + logR * 2.4) + vec2(logR * 3.8, tSlow * 0.06);
          int octs = (uQualityLevel >= 2) ? 3 : 2;
          float n1 = fbm2D(p1, octs) * 0.5 + 0.5;

          float streaks = 0.5;
          if (uQualityLevel >= 2) {
            vec2 p2 = vec2(cos(sheared * 2.0), sin(sheared * 2.0)) * (3.2 + logR * 3.4) + vec2(-tSlow * 0.08, logR * 7.2);
            streaks = smoothstep(0.24, 0.86, snoise(p2) * 0.5 + 0.5);
          }

          float plasma = mix(0.50, 0.18 + n1 * 0.92 + streaks * 0.48, 0.58 + randAmt * 0.42);
          return clamp(plasma * bands, 0.10, 1.65);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 centerShift = uMouse * (uDepth * 0.16) + vec2(0.0, -uScroll * uDepth * 0.08);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0) - centerShift;
          p /= max(0.4, uDensity);

          float r = length(p);
          float a = atan(p.y, p.x);
          // Cadence lente pour les modes vortex/portail, très lente pour le trou noir
          float t = uTime * max(0.01, uSpeed);
          float tSlow = uTime * max(0.005, uSpeed) * 0.28;
          float lensPow = clamp(uLensingStrength, 0.0, 2.0);
          float doppPow = clamp(uDopplerStrength, 0.0, 1.8);
          float ringSharp = clamp(uPhotonRingSharpness, 0.4, 2.0);

          vec3 colDisk = uUseCustomColors ? uDiskColor : uPaletteAccent;
          vec3 colSec = uUseCustomColors ? uSecondaryColor : uPalettePrimary;
          vec3 hotWhite = vec3(1.0, 0.97, 0.91);
          vec3 hotBlueWhite = vec3(0.88, 0.95, 1.0);
          vec3 deepRedshift = vec3(0.56, 0.09, 0.03);

          // Échantillonnage du fond réel (FramebufferTexture en HIGH/MEDIUM)
          vec4 warpedBg = vec4(0.0);
          bool useBgFbo = uHasScreenTex && uQualityLevel >= 1;
          if (useBgFbo && uLensMode != 0) {
            float massR = max(0.06, uCoreRadius);
            float eRad = massR * 1.35;
            vec2 lensUv = uv;
            if (lensPow > 0.005 && uLensMode != 1) {
              float rSafe = max(massR * 0.88, r);
              float pull = clamp((eRad * eRad * 0.42 * lensPow) / (rSafe * rSafe + massR * massR * 0.18), 0.0, 0.82);
              vec2 screenDir = p * max(0.4, uDensity) / vec2(aspect, 1.0);
              lensUv = uv - screenDir * pull;
              if (uQualityLevel >= 2 && uLensMode == 2) {
                float drag = exp(-r / max(0.12, massR * 2.4)) * 0.12 * lensPow;
                vec2 tang = vec2(-screenDir.y * aspect, screenDir.x / aspect);
                lensUv += tang * drag;
              }
            }
            if (uQualityLevel >= 2 && uChromaticSplit > 0.02 && lensPow > 0.05 && uLensMode != 1) {
              vec2 dUv = (lensUv - uv) * (0.09 * uChromaticSplit);
              vec4 sR = texture2D(uScreenTex, clamp(lensUv + dUv, vec2(0.001), vec2(0.999)));
              vec4 sG = texture2D(uScreenTex, clamp(lensUv, vec2(0.001), vec2(0.999)));
              vec4 sB = texture2D(uScreenTex, clamp(lensUv - dUv, vec2(0.001), vec2(0.999)));
              warpedBg = vec4(sR.r, sG.g, sB.b, max(sG.a, max(sR.a, sB.a)));
            } else {
              warpedBg = texture2D(uScreenTex, clamp(lensUv, vec2(0.001), vec2(0.999)));
            }
          }

          vec3 finalCol = vec3(0.0);
          float finalAlpha = 0.0;

          if (uLensMode == 0) {
            // === BLACK HOLE : Géodésiques nulles de Schwarzschild 3D (HIGH/MEDIUM) + analytique (LOW) ===
            float R = max(0.06, uCoreRadius);
            // Légère inclinaison cinématique de l'axe (fixe quand uMouse == 0)
            float rollAngle = -0.11 + uMouse.x * uDepth * 0.12;
            vec2 rp = rot2(rollAngle) * p;
            float rr = length(rp);
            float fw = max(0.001, fwidth(rr));

            // Inclinaison quasi de profil (~8°-11° par défaut pour diskTilt = 0.22)
            float inc = mix(0.06, 0.44, clamp((uDiskTilt - 0.05) / 0.50, 0.0, 1.0));
            float sinI = sin(inc);
            float cosI = cos(inc);

            // Géométrie du disque d'accrétion fin en unités r_s (r_s = 1.0, sphère de photons = 1.5, ombre = 2.598)
            float camDist = 14.0;
            float diskInner = 2.55;
            float diskOuter = 10.6;
            vec3 camPos = vec3(0.0, sinI * camDist, -cosI * camDist);
            vec3 camForward = vec3(0.0, -sinI, cosI);
            vec3 camRight = vec3(1.0, 0.0, 0.0);
            vec3 camUp = vec3(0.0, cosI, sinI);

            // Échelle exacte : à rr == R, h = D * sin(alpha) = b_c = 2.598076 r_s (rayon exact de l'ombre)
            vec2 rayPlane = (rp / R) * 0.18886;
            vec3 rd = normalize(camRight * rayPlane.x + camUp * rayPlane.y + camForward);

            vec3 diskAccum = vec3(0.0);
            float trans = 1.0;
            bool hitHorizon = false;
            vec3 escDir = rd;

            if (uQualityLevel >= 1) {
              // Fast-path hors zone de lentillage fort & hors disque (évite la boucle pour ~65% des pixels)
              if (rr > R * 5.0) {
                float b = max(3.5, (rr / R) * 2.598);
                float weakDefl = (2.0 * lensPow) / b;
                vec2 radDir = rp / max(1e-5, rr);
                escDir = normalize(rd - (camRight * radDir.x + camUp * radDir.y) * weakDefl);
              } else {
                // Intégrateur symplectique Velocity Verlet pour d²x/ds² = -1.5 * h² * x / |x|⁵
                // (équation géodésique nulle exacte de la métrique de Schwarzschild)
                vec3 pos = camPos;
                vec3 vel = rd;
                vec3 L = cross(pos, vel);
                float h2 = dot(L, L) * mix(0.55, 1.0, clamp(lensPow, 0.0, 1.25));
                float r2 = dot(pos, pos);
                float invR = inversesqrt(r2);
                float invR5 = invR * invR * invR * invR * invR;
                vec3 acc = -1.5 * h2 * pos * invR5;

                int maxSteps = (uQualityLevel >= 2) ? 54 : 34;
                int crossings = 0;

                for (int i = 0; i < 54; i++) {
                  if (i >= maxSteps) break;
                  float curR = 1.0 / invR;

                  float ds = clamp(curR * (uQualityLevel >= 2 ? 0.105 : 0.155), 0.045, 1.35);
                  vec3 prevPos = pos;
                  pos += vel * ds + 0.5 * acc * (ds * ds);

                  // Traversée du plan équatorial fin y = 0 -> disque d'accrétion (face avant, arche supérieure & arche inférieure)
                  if ((prevPos.y * pos.y <= 0.0) && (prevPos.y != pos.y)) {
                    float frac = abs(prevPos.y) / max(1e-5, abs(prevPos.y - pos.y));
                    vec3 hitPos = mix(prevPos, pos, frac);
                    float hitR = length(hitPos.xz);

                    if (hitR > diskInner && hitR < diskOuter && trans > 0.02) {
                      float hitAng = atan(hitPos.z, hitPos.x);
                      float plasma = keplerDiskPlasma(hitR, hitAng, tSlow, uRandomness);

                      // Profil radial physique : bord interne net à l'ISCO, pic chaud puis décroissance douce
                      float innerEdge = smoothstep(diskInner, diskInner + 0.52, hitR);
                      float outerFade = pow(clamp(1.0 - (hitR - diskInner) / (diskOuter - diskInner), 0.0, 1.0), 1.65);
                      float radialProfile = innerEdge * outerFade;

                      // Effet Doppler relativiste physique (le côté gauche s'approche de la caméra -> plus lumineux & chaud)
                      vec3 orbitDir = normalize(vec3(-hitPos.z, 0.0, hitPos.x));
                      vec3 rayDirNorm = normalize(vel);
                      float cosTheta = dot(orbitDir, -rayDirNorm);
                      float beta = clamp(sqrt(0.48 / max(0.85, hitR - 0.95)), 0.08, 0.56) * min(1.25, doppPow);
                      float gammaInv = sqrt(max(0.15, 1.0 - beta * beta));
                      float dopplerFactor = gammaInv / max(0.32, 1.0 - beta * cosTheta);
                      // Amplification relativiste ~ delta^3 (calibrée HDR pour contraste naturel sans brûler)
                      float dopplerBeam = clamp(pow(dopplerFactor, 2.75), 0.16, 2.65);

                      // Gradient thermique corps noir modulé par le rayon et l'effet Doppler
                      float tempGrad = smoothstep(diskOuter * 0.72, diskInner + 0.35, hitR);
                      float shiftUp = smoothstep(1.02, 1.68, dopplerFactor);
                      float shiftDown = smoothstep(0.98, 0.56, dopplerFactor) * (0.45 + 0.75 * uRedshift);

                      vec3 localCol = mix(colDisk * 0.78, colDisk * 1.15, tempGrad);
                      localCol = mix(localCol, mix(hotWhite, hotBlueWhite, 0.24), clamp(tempGrad * 0.38 + shiftUp * 0.62, 0.0, 0.85));
                      localCol = mix(localCol, deepRedshift, clamp(shiftDown * 0.84, 0.0, 0.90));

                      // Légère atténuation des images d'ordre supérieur (n >= 1) tout en gardant un halo lisible
                      float orderWeight = (crossings == 0) ? 1.0 : 0.78;
                      float emission = radialProfile * plasma * dopplerBeam * orderWeight * 1.38;
                      float localAlpha = clamp(radialProfile * (0.42 + 0.56 * plasma) * orderWeight, 0.0, 0.92);

                      diskAccum += trans * localCol * emission;
                      trans *= (1.0 - localAlpha * 0.78);
                      crossings++;
                    }
                  }

                  r2 = dot(pos, pos);
                  if (r2 < 1.04) {
                    hitHorizon = true;
                    break;
                  }
                  if (r2 > 240.0 && dot(pos, vel) > 0.0) {
                    break;
                  }

                  invR = inversesqrt(r2);
                  invR5 = invR * invR * invR * invR * invR;
                  vec3 nextAcc = -1.5 * h2 * pos * invR5;
                  vel += 0.5 * (acc + nextAcc) * ds;
                  acc = nextAcc;
                }
                escDir = normalize(vel);
              }
            } else {
              // === PALIER LOW : Approximation analytique fidèle (0 boucle géodésique, budget mobile préservé) ===
              float tiltLow = max(0.11, sinI * 1.25);
              vec2 dp = vec2(rp.x, rp.y / tiltLow);
              float dr = length(dp);
              float da = atan(dp.y, dp.x);
              float diskRUnits = (dr / R) * 2.598;
              float envEq = smoothstep(diskInner * 0.95, diskInner + 0.55, diskRUnits)
                * pow(clamp(1.0 - (diskRUnits - diskInner) / (diskOuter - diskInner), 0.0, 1.0), 1.35);
              float frontMask = smoothstep(R * 0.06, -R * 0.12, rp.y);
              float outsideShadow = smoothstep(R * 0.99, R * 1.05, rr);
              float eqMask = envEq * max(frontMask, outsideShadow);

              // Arches supérieure et inférieure courbées entourant l'ombre noire (même silhouette qu'en HIGH)
              float upperArc = exp(-pow((rr - R * 1.28) / max(0.016, R * 0.34), 2.0))
                * smoothstep(-0.08, 0.22, rp.y / max(0.01, rr))
                * outsideShadow;
              float lowerArc = exp(-pow((rr - R * 1.12) / max(0.012, R * 0.18), 2.0))
                * smoothstep(0.06, -0.20, rp.y / max(0.01, rr))
                * outsideShadow
                * 0.78;
              float archMask = max(upperArc, lowerArc);

              float plasmaEq = keplerDiskPlasma(max(diskInner, diskRUnits), da, tSlow, uRandomness);
              float archRUnits = diskInner + max(0.0, (rr - R) / max(0.04, R)) * 4.2;
              float plasmaArch = keplerDiskPlasma(archRUnits, atan(rp.y, rp.x), tSlow, uRandomness);

              float xProj = clamp(-rp.x / max(R * 0.95, rr), -1.0, 1.0);
              float doppLow = clamp(pow(max(0.32, 1.0 + xProj * 0.46 * doppPow), 2.6), 0.22, 2.55);

              vec3 lowCol = mix(colDisk, mix(hotWhite, hotBlueWhite, 0.22), smoothstep(0.0, 0.85, xProj) * 0.62);
              lowCol = mix(lowCol, deepRedshift, smoothstep(0.0, 0.92, -xProj) * (0.45 + 0.65 * uRedshift));

              float totalLow = (eqMask * plasmaEq * 1.35 + archMask * plasmaArch * 1.05) * doppLow;
              diskAccum = lowCol * totalLow;
              float diskCov = clamp(eqMask * (0.58 + 0.38 * plasmaEq) + archMask * (0.52 + 0.36 * plasmaArch), 0.0, 0.94);
              trans = 1.0 - diskCov;
              hitHorizon = rr < R * 1.002;
            }

            // Anneau de photons ultra-fin à la frontière exacte de l'ombre (n >= 2 sous-pixel anti-aliasé fwidth)
            float sharpFactor = 1.0 / max(0.45, ringSharp);
            float xDoppler = clamp(-rp.x / max(R * 0.95, rr), -1.0, 1.0);
            float ringDoppler = mix(0.62, 1.48, smoothstep(-0.85, 0.85, xDoppler * min(1.2, doppPow)));
            float photonHairline = exp(-pow((rr - R * 1.008) / max(fw * 1.35, R * 0.013 * sharpFactor), 2.0));
            float photonSubHalo = exp(-pow((rr - R * 1.028) / max(fw * 2.4, R * 0.036 * sharpFactor), 2.0)) * 0.36;
            float photonRing = (photonHairline * 1.55 + photonSubHalo) * uEinsteinRing * ringDoppler;

            // Légère couronne diffusée très douce autour du disque
            float corona = exp(-max(0.0, rr - R) * (5.2 / max(0.10, R * 5.6))) * 0.16 * uEinsteinRing;

            // Subtile dispersion chromatique sur l'anneau de photons en HIGH
            vec3 chromaRing = vec3(0.0);
            if (uQualityLevel >= 2 && uChromaticSplit > 0.01) {
              float cShift = R * 0.016 * uChromaticSplit;
              float rR = exp(-pow((rr - (R * 1.01 + cShift)) / max(fw * 1.8, R * 0.022), 2.0));
              float rB = exp(-pow((rr - (R * 1.01 - cShift)) / max(fw * 1.8, R * 0.022), 2.0));
              chromaRing = vec3(rR * 0.32, 0.0, rB * 0.38) * uChromaticSplit * uEinsteinRing;
            }

            // Étoiles du fond réellement déviées en arcs d'Einstein autour de l'ombre
            vec3 lensedStars = vec3(0.0);
            if (!hitHorizon) {
              if (uQualityLevel >= 1) {
                lensedStars = sampleDeflectedSky(escDir, camRight, camUp, camForward, tSlow);
                // Amplification gravitationnelle physique près de l'anneau critique
                float magBoost = 1.0 + exp(-abs(rr - R * 1.48) / max(0.04, R * 0.45)) * 0.65 * lensPow;
                lensedStars *= magBoost * smoothstep(R * 0.995, R * 1.06, rr);
              } else {
                lensedStars = lensedBackgroundStars(rp, rr, R, R * 1.50, lensPow, tSlow);
              }
            }

            // Ombre noire franche de l'horizon des événements (occultée uniquement par la tranche avant du disque)
            float shadowEdge = hitHorizon ? 1.0 : (1.0 - smoothstep(R * 0.985, R * 1.012 + fw, rr));
            float shadowOcc = shadowEdge * trans;

            // Somme lumineuse avec léger tone-mapping doux pour préserver les détails des filaments brillants
            vec3 photonCol = mix(mix(colDisk, hotWhite, 0.78), hotBlueWhite, smoothstep(0.1, 0.9, xDoppler) * 0.32);
            vec3 diskLit = diskAccum + photonCol * (photonRing * trans) + mix(colDisk, colSec, 0.25) * (corona * trans) + chromaRing * trans;
            // Compression douce des hautes lumières (évite les aplats blancs brûlés)
            diskLit = diskLit / (1.0 + diskLit * 0.24);
            vec3 lightSum = (diskLit + lensedStars * trans * 0.95) * uIntensity;

            if (useBgFbo) {
              // Échantillonnage du fond réel (FramebufferTexture) avec la vraie déflexion géodésique 3D
              vec2 deflectScreen = vec2(dot(escDir - rd, camRight), dot(escDir - rd, camUp));
              // Inverse la rotation rollAngle pour revenir en espace écran
              deflectScreen = rot2(-rollAngle) * deflectScreen;
              vec2 lensUv = uv + deflectScreen * (0.72 * lensPow) / vec2(aspect, 1.0);
              if (uQualityLevel >= 2 && uChromaticSplit > 0.02 && lensPow > 0.05) {
                vec2 dUv = (lensUv - uv) * (0.07 * uChromaticSplit);
                vec4 sR = texture2D(uScreenTex, clamp(lensUv + dUv, vec2(0.001), vec2(0.999)));
                vec4 sG = texture2D(uScreenTex, clamp(lensUv, vec2(0.001), vec2(0.999)));
                vec4 sB = texture2D(uScreenTex, clamp(lensUv - dUv, vec2(0.001), vec2(0.999)));
                warpedBg = vec4(sR.r, sG.g, sB.b, max(sG.a, max(sR.a, sB.a)));
              } else {
                warpedBg = texture2D(uScreenTex, clamp(lensUv, vec2(0.001), vec2(0.999)));
              }

              float bgVisible = (1.0 - shadowEdge) * trans;
              vec3 bgRgb = warpedBg.rgb * bgVisible;
              float bgA = warpedBg.a * bgVisible;

              float fgAlpha = clamp(
                max(
                  shadowOcc * 0.995,
                  clamp((1.0 - trans) * 0.94 + photonRing * 0.85 + corona * 0.6 + length(lensedStars * trans) * 0.5, 0.0, 0.98)
                ),
                0.0,
                0.995
              );
              vec3 fgCol = mix(lightSum, uCoreColor, shadowOcc);
              vec3 compRgb = bgRgb + fgCol;
              float outA = clamp(max(fgAlpha, bgA), 0.0, 0.995);
              gl_FragColor = vec4(compRgb, outA);
              return;
            }

            float fgAlpha = clamp(
              max(
                shadowOcc * 0.995,
                clamp((1.0 - trans) * 0.94 + photonRing * 0.85 + corona * 0.6 + length(lensedStars * trans) * 0.5, 0.0, 0.98)
              ),
              0.0,
              0.995
            );
            finalCol = mix(lightSum, uCoreColor, shadowOcc);
            finalAlpha = fgAlpha;

          } else if (uLensMode == 1) {
            // === PORTAL : Rideau aquatique Cherenkov circulaire (Stargate) ===
            float R = max(0.14, uCoreRadius);
            float inside = 1.0 - smoothstep(R - 0.014, R + 0.01, r);

            vec2 portalWarp = p + vec2(
              snoise(p * 7.5 + vec2(t * 0.4, 1.3)),
              snoise(p * 7.5 + vec2(-t * 0.35, 5.7))
            ) * (0.018 * uRippleStrength);
            float wr = length(portalWarp);
            float wave = sin(wr * 36.0 - t * 4.2) * 0.5 + 0.5;
            float caustic = wave * 0.38;
            if (uQualityLevel >= 1) {
              vec2 v = voronoi2D(portalWarp * 10.5 + vec2(0.0, t * 0.32), t * 1.3);
              float edge = smoothstep(0.02, 0.28, v.y - v.x);
              caustic = mix(1.0 - edge, wave, 0.32) * (0.55 + uRippleStrength * 0.55);
            }
            float radialDepth = smoothstep(0.0, R, r);
            float clampedCaustic = clamp(caustic, 0.0, 1.0);
            float rim = exp(-abs(r - R) * 44.0) * (0.95 + uEinsteinRing * 0.45);
            float outerAura = exp(-max(0.0, r - R) * 10.0) * 0.38;

            vec3 deepTone = colSec * 0.22;
            vec3 poolCol = mix(deepTone, colDisk * 0.85, clampedCaustic * (0.55 + 0.45 * radialDepth));
            poolCol = mix(poolCol, mix(colSec, hotWhite, 0.65), pow(clampedCaustic, 3.8) * 0.52);

            finalCol = (poolCol * inside * 0.90 + mix(colDisk, hotWhite, 0.42) * rim + colDisk * outerAura) * min(1.35, uIntensity);
            finalAlpha = clamp((inside * 0.86 + rim + outerAura) * uIntensity, 0.0, 0.94);

          } else if (uLensMode == 2) {
            // === WORMHOLE : Vortex spatio-temporel en spirale (TARDIS) ===
            float invR = 1.0 / max(0.06, r + 0.04);
            float spiralAngle = a + invR * (0.55 * uSpiralTwist) - t * 1.1;
            float arms = sin(spiralAngle * 4.0) * 0.5 + 0.5;
            float n = 0.5;
            if (uQualityLevel >= 1) {
              n = fbm2D(vec2(spiralAngle * 1.6, invR * 0.7 - t * 1.3), uQualityLevel >= 2 ? 3 : 2) * 0.5 + 0.5;
            }
            float tunnel = (arms * 0.55 + n * 0.75) * smoothstep(0.02, 0.14, r) * exp(-r * 1.45);
            float coreBeacon = exp(-r * 14.0) * (0.75 + 0.25 * sin(t * 3.2));
            vec3 stars = (uQualityLevel >= 1) ? lensedBackgroundStars(p, r, 0.08, 0.22, lensPow, t) * 0.75 : vec3(0.0);

            vec3 vortexCol = mix(colDisk, colSec, clamp(n * 1.15 - 0.15, 0.0, 1.0));
            finalCol = (vortexCol * tunnel * 1.15 + hotWhite * coreBeacon + stars) * uIntensity;
            finalAlpha = clamp((tunnel * 0.82 + coreBeacon + length(stars) * 0.4) * uIntensity, 0.0, 0.92);

          } else if (uLensMode == 3) {
            // === MULTILENS : Carrousel de lentilles dimensionnelles (Multiverse) ===
            vec3 acc = vec3(0.0);
            float aSum = 0.0;
            int lenses = (uQualityLevel == 0) ? 2 : 3;
            for (int i = 0; i < 3; i++) {
              if (i >= lenses) break;
              float fi = float(i);
              float orbitA = t * (0.35 + fi * 0.17) + fi * 2.094;
              float orbitR = 0.18 + fi * 0.06;
              vec2 lc = vec2(cos(orbitA) * orbitR * 1.3, sin(orbitA) * orbitR * 0.85);
              float lr = length(p - lc);
              float lRad = 0.11 + 0.025 * sin(t * 0.9 + fi * 2.0);

              float ring = exp(-abs(lr - lRad) * 44.0) * (0.85 + uEinsteinRing * 0.35);
              float splitR = exp(-abs(lr - (lRad + 0.008 * uChromaticSplit)) * 42.0) * uChromaticSplit * 0.55;
              float splitB = exp(-abs(lr - (lRad - 0.008 * uChromaticSplit)) * 42.0) * uChromaticSplit * 0.55;
              float glass = (1.0 - smoothstep(lRad - 0.01, lRad + 0.01, lr)) * 0.22;

              vec3 lCol = (mod(fi, 2.0) < 0.5) ? colDisk : colSec;
              acc += lCol * (ring + glass) + vec3(splitR, 0.0, splitB);
              aSum += ring * 0.78 + glass;
            }
            float centerVortex = exp(-r * 6.5) * 0.45;
            acc += mix(colDisk, colSec, 0.5) * centerVortex;
            aSum += centerVortex * 0.6;
            finalCol = acc * uIntensity;
            finalAlpha = clamp(aSum * uIntensity, 0.0, 0.9);

          } else if (uLensMode == 4) {
            // === WEAK_LENSING : Arcs d'Einstein & filaments sombres (Dark Matter) ===
            float arcs = 0.0;
            float count = max(4.0, uArcCount);
            for (int i = 0; i < 16; i++) {
              if (float(i) >= count) break;
              float fi = float(i);
              float h1 = hash12(vec2(fi, 3.7));
              float h2 = hash12(vec2(fi + 11.1, 8.3));
              float ringRad = 0.10 + h1 * 0.42;
              float startA = h2 * TAU + t * (0.14 + h1 * 0.14) * (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0);
              float angDiff = atan(sin(a - startA), cos(a - startA));
              float arcSpan = 0.28 + h2 * 0.45;
              float inSpan = 1.0 - smoothstep(arcSpan * 0.5, arcSpan, abs(angDiff));
              float inRad = exp(-abs(r - ringRad) * 65.0);
              arcs += inSpan * inRad * (0.6 + 0.4 * sin(t * 1.4 + fi * 2.1));
            }
            float web = 0.0;
            if (uQualityLevel >= 1) {
              float n = abs(snoise(p * 4.5 + vec2(t * 0.12, -t * 0.09)));
              web = exp(-n * 11.0) * exp(-r * 1.5) * 0.65;
            }
            vec3 stars = (uQualityLevel >= 1) ? lensedBackgroundStars(p, r, 0.08, 0.24, lensPow, t) * 0.9 : vec3(0.0);
            finalCol = (colDisk * (arcs * 0.9 + web) + mix(colSec, hotWhite, 0.4) * (arcs * 0.35) + stars) * uIntensity;
            finalAlpha = clamp((arcs * 0.72 + web * 0.55 + length(stars) * 0.4) * uIntensity, 0.0, 0.88);

          } else {
            // === ATTRACTOR : Flux centripète de superamas (The Great Attractor) ===
            float streamCount = max(6.0, uArcCount);
            float twistA = a + log(max(0.03, r)) * (0.85 * uSpiralTwist);
            float lanes = pow(0.5 + 0.5 * sin(twistA * streamCount * 0.5), 4.0);
            float inflow = fract(r * 3.2 + t * uInflowSpeed);
            float packets = pow(smoothstep(0.0, 0.5, inflow) * smoothstep(1.0, 0.45, inflow), 1.6);
            float fbmMod = 1.0;
            if (uQualityLevel >= 1) {
              fbmMod = 0.55 + 0.75 * (snoise(vec2(twistA * 2.0, r * 5.0 + t * uInflowSpeed * 2.0)) * 0.5 + 0.5);
            }
            float flow = lanes * (0.35 + 0.85 * packets) * fbmMod * smoothstep(0.02, 0.12, r) * exp(-r * 1.15);
            float coreGlow = exp(-r * 9.5) * 0.95;

            vec3 streamCol = mix(colDisk, colSec, clamp(r * 1.2, 0.0, 0.75));
            finalCol = (streamCol * flow * 1.25 + mix(colDisk, hotWhite, 0.55) * coreGlow) * uIntensity;
            finalAlpha = clamp((flow * 0.78 + coreGlow * 0.8) * uIntensity, 0.0, 0.92);
          }

          if (useBgFbo) {
            vec3 compRgb = warpedBg.rgb * (1.0 - finalAlpha) + finalCol * finalAlpha;
            float compA = clamp(finalAlpha + warpedBg.a * (1.0 - finalAlpha), 0.0, 1.0);
            gl_FragColor = vec4(compRgb, compA);
            return;
          }

          if (finalAlpha <= 0.004) {
            discard;
          }

          gl_FragColor = vec4(finalCol, finalAlpha);
        }
      `,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -35

    this.mesh.onBeforeRender = (renderer) => {
      if (!this.material) return
      if (this.currentQuality === 'LOW') {
        this.material.uniforms.uHasScreenTex.value = false
        this.material.blending = THREE.NormalBlending
        return
      }

      renderer.getDrawingBufferSize(this.dbSize)
      const w = Math.floor(this.dbSize.x)
      const h = Math.floor(this.dbSize.y)
      if (w <= 0 || h <= 0) return

      if (!this.frameTex || this.frameTex.image.width !== w || this.frameTex.image.height !== h) {
        if (this.frameTex) this.frameTex.dispose()
        this.frameTex = new THREE.FramebufferTexture(w, h)
        this.frameTex.magFilter = THREE.LinearFilter
        this.frameTex.minFilter = THREE.LinearFilter
        this.frameTex.wrapS = THREE.ClampToEdgeWrapping
        this.frameTex.wrapT = THREE.ClampToEdgeWrapping
      }

      renderer.copyFramebufferToTexture(this.frameTex)
      this.material.uniforms.uScreenTex.value = this.frameTex
      this.material.uniforms.uHasScreenTex.value = true
      this.material.blending = THREE.CustomBlending
      this.material.blendSrc = THREE.OneFactor
      this.material.blendDst = THREE.ZeroFactor
      this.material.blendEquation = THREE.AddEquation
    }

    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<GravitationalLensingProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.diskColor !== undefined) {
      this.diskColorVec.set(newProps.diskColor)
      this.material.uniforms.uDiskColor.value = this.diskColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.secondaryColor !== undefined) {
      this.secondaryColorVec.set(newProps.secondaryColor)
      this.material.uniforms.uSecondaryColor.value = this.secondaryColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.coreColor !== undefined) {
      this.coreColorVec.set(newProps.coreColor)
      this.material.uniforms.uCoreColor.value = this.coreColorVec
    }
    if (newProps.lensMode !== undefined) {
      this.material.uniforms.uLensMode.value = LENS_MODE_MAP[newProps.lensMode] ?? 0
    }
    if (newProps.coreRadius !== undefined)
      this.material.uniforms.uCoreRadius.value = newProps.coreRadius
    if (newProps.diskTilt !== undefined) this.material.uniforms.uDiskTilt.value = newProps.diskTilt
    if (newProps.einsteinRing !== undefined)
      this.material.uniforms.uEinsteinRing.value = newProps.einsteinRing
    if (newProps.spiralTwist !== undefined)
      this.material.uniforms.uSpiralTwist.value = newProps.spiralTwist
    if (newProps.rippleStrength !== undefined)
      this.material.uniforms.uRippleStrength.value = newProps.rippleStrength
    if (newProps.redshift !== undefined) this.material.uniforms.uRedshift.value = newProps.redshift
    if (newProps.arcCount !== undefined) this.material.uniforms.uArcCount.value = newProps.arcCount
    if (newProps.inflowSpeed !== undefined)
      this.material.uniforms.uInflowSpeed.value = newProps.inflowSpeed
    if (newProps.chromaticSplit !== undefined)
      this.material.uniforms.uChromaticSplit.value = newProps.chromaticSplit
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.dopplerStrength !== undefined)
      this.material.uniforms.uDopplerStrength.value = newProps.dopplerStrength
    if (newProps.lensingStrength !== undefined)
      this.material.uniforms.uLensingStrength.value = newProps.lensingStrength
    if (newProps.photonRingSharpness !== undefined)
      this.material.uniforms.uPhotonRingSharpness.value = newProps.photonRingSharpness
  }

  public onQualityChange(quality: QualityTier): void {
    this.currentQuality = quality
    if (!this.material) return
    this.material.uniforms.uQualityLevel.value =
      quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    if (quality === 'LOW' && this.frameTex) {
      this.frameTex.dispose()
      this.frameTex = null
      this.material.uniforms.uScreenTex.value = null
      this.material.uniforms.uHasScreenTex.value = false
      this.material.blending = THREE.NormalBlending
    }
  }

  public dispose(): void {
    if (this.frameTex) {
      this.frameTex.dispose()
      this.frameTex = null
    }
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.material) this.material.dispose()
      this.mesh = null
      this.material = null
    }
  }
}

export const GravitationalLensingDefinition: IBrickDefinition<GravitationalLensingProps> = {
  type: 'gravitational_lensing',
  category: 'special',
  create: (id, props, context) => new GravitationalLensingInstance(id, props, context),
}

BrickRegistry.register(GravitationalLensingDefinition)
