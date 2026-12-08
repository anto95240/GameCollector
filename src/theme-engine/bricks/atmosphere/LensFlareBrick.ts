/**
 * src/theme-engine/bricks/atmosphere/LensFlareBrick.ts
 *
 * Brique d'ambiance Atmosphérique (Couche 4 : Atmosphere / Effet Optique).
 * Éblouissement optique cinématique de lentille de caméra (Lens Flare anamorphique) :
 * - Reflets fantômes (ghosts) alignés sur l'axe optique passant par le centre de l'écran
 * - Traînée anamorphique horizontale cinéma multi-échelle avec dispersion
 * - Bokeh polygonal calé sur les lamelles d'ouverture (avec vignettage optique œil-de-chat)
 * - Dispersion chromatique RVB radiale et spectrale
 * - Poussière et micro-imperfections sur la lentille révélées par la lumière
 * - Intensité atténuée de façon réaliste lorsque la source est masquée ou hors champ
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Lens Flare.
 */
export interface LensFlareProps {
  /** Teinte dominante de l'éblouissement optique (défaut #fde047 ou uPalettePrimary). */
  flareColor?: string
  /** Teinte secondaire / éclat anamorphique cinéma (défaut #06b6d4 ou uPaletteAccent). */
  accentColor?: string
  /** Échelle et épaisseur des artefacts et fantômes (0.3 à 2.0, défaut 1.0). */
  density?: number
  /** Vitesse de micro-scintillement des aigrettes (0.0 à 1.0, défaut 0.2). */
  speed?: number
  /** Sensibilité du pivotement de l'axe optique à la souris (0.0 à 1.0, défaut 0.5). */
  depth?: number
  /** Brillance et radiance globale de l'éblouissement (0.2 à 2.5, défaut 1.3). */
  intensity?: number
  /** Asymétrie et turbulence des aigrettes de diffraction (0.0 à 1.0, défaut 0.35). */
  randomness?: number
  /** Position horizontale X de la source de lumière (-1.0 à 1.0, défaut 0.4). */
  sourceX?: number
  /** Position verticale Y de la source de lumière (-1.0 à 1.0, défaut 0.5). */
  sourceY?: number
  /** Longueur de l'éclat anamorphique horizontal (0.2 à 2.5, défaut 1.2). */
  streakLength?: number
  /** Intensité de la dispersion chromatique RVB sur les fantômes et l'anneau (0.0 à 1.5, défaut 0.65). */
  chromaticDispersion?: number
  /** Facteur d'anamorphose des reflets fantômes (0.25 à 1.0, défaut 0.65 ; < 1.0 = bokeh ovale cinéma). */
  anamorphicRatio?: number
  /** Nombre de lamelles du diaphragme pour le bokeh polygonal et les aigrettes (5 à 8, défaut 6). */
  apertureBlades?: number
  /** Intensité des poussières et micro-imperfections éclairées sur la lentille (0.0 à 1.5, défaut 0.65). */
  lensDust?: number
  /** Taux d'occultation simulée de la source lumineuse (0.0 = dégagée, 1.0 = masquée, défaut 0.0). */
  occlusion?: number
}

export class LensFlareInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'lens_flare'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: LensFlareProps
  private flareColorVec: THREE.Color
  private accentColorVec: THREE.Color

  constructor(id: string, props: LensFlareProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.flareColorVec = new THREE.Color(props.flareColor ?? '#fde047')
    this.accentColorVec = new THREE.Color(props.accentColor ?? '#06b6d4')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.2
    const depth = props.depth ?? 0.5
    const intensity = props.intensity ?? 1.3
    const randomness = props.randomness ?? 0.35
    const sourceX = props.sourceX ?? 0.4
    const sourceY = props.sourceY ?? 0.5
    const streakLength = props.streakLength ?? 1.2
    const chromaticDispersion = props.chromaticDispersion ?? 0.65
    const anamorphicRatio = props.anamorphicRatio ?? 0.65
    const apertureBlades = Math.min(8, Math.max(5, Math.round(props.apertureBlades ?? 6)))
    const lensDust = props.lensDust ?? 0.65
    const occlusion = props.occlusion ?? 0.0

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
        uFlareColor: { value: this.flareColorVec },
        uAccentColor: { value: this.accentColorVec },
        uUseCustomColors: {
          value: Boolean(props.flareColor || props.accentColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uSourceX: { value: sourceX },
        uSourceY: { value: sourceY },
        uStreakLength: { value: streakLength },
        uChromaticDispersion: { value: chromaticDispersion },
        uAnamorphicRatio: { value: anamorphicRatio },
        uApertureBlades: { value: apertureBlades },
        uLensDust: { value: lensDust },
        uOcclusion: { value: occlusion },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.970, 1.0);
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
        uniform vec3 uFlareColor;
        uniform vec3 uAccentColor;
        uniform bool uUseCustomColors;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uSourceX;
        uniform float uSourceY;
        uniform float uStreakLength;
        uniform float uChromaticDispersion;
        uniform float uAnamorphicRatio;
        uniform float uApertureBlades;
        uniform float uLensDust;
        uniform float uOcclusion;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // SDF d'un diaphragme réel à N lamelles légèrement incurvées (bokeh d'ouverture)
        float polygonDist(vec2 q, float r, float blades, float rot) {
          float ca = cos(rot);
          float sa = sin(rot);
          q = vec2(ca * q.x - sa * q.y, sa * q.x + ca * q.y);
          float a = atan(q.y, q.x) + 3.14159265;
          float sector = 6.28318530 / blades;
          float poly = cos(floor(0.5 + a / sector) * sector - a) * length(q);
          // Mélange léger avec un cercle pour adoucir les angles des lamelles d'iris
          float d = mix(poly, length(q), 0.14);
          return d - r;
        }

        // Profil d'un bokeh d'ouverture avec vignettage optique œil-de-chat et anneau caustique
        float irisBokehScalar(
          vec2 q,
          float radius,
          float blades,
          float squeeze,
          float ringMix,
          float rot,
          vec2 catsEyeShift
        ) {
          q.x /= max(0.28, squeeze);
          float dMain = polygonDist(q, radius, blades, rot);
          // Vignettage optique hors axe (intersection avec pupille d'entrée décalée)
          float dClip = polygonDist(q - catsEyeShift * radius, radius * 1.12, blades, rot);
          float d = max(dMain, dClip);

          float soft = max(0.004, radius * 0.20);
          float fill = 1.0 - smoothstep(-soft, soft, d);
          float rim = exp(-abs(d) / max(0.003, radius * 0.13)) * 0.85;
          // Subtil anneau concentrique d'aberration sphérique interne
          float innerRing = exp(-abs(d + radius * 0.28) / max(0.004, radius * 0.12)) * 0.25;
          return mix(fill * 0.68 + rim * 0.36 + innerRing, rim * 1.18 + fill * 0.12, ringMix);
        }

        // Reflet fantôme aligné sur l'axe optique passant par (0,0) avec dispersion chromatique RVB
        vec3 evalGhostRGB(
          vec2 p,
          vec2 sourcePos,
          vec2 opticalAxis,
          vec2 axisDir,
          float tAxis,
          float radius,
          float blades,
          float squeeze,
          float ringMix,
          float disp,
          float rot,
          float ecc
        ) {
          // sourcePos + (-sourcePos) * tAxis garantit l'alignement exact sur l'axe passant par le centre
          vec2 center = sourcePos + opticalAxis * tAxis;
          float maxR = radius * (1.50 / max(0.28, squeeze)) + 0.05;
          if (length(p - center) > maxR) return vec3(0.0);

          vec2 catsEyeShift = axisDir * (smoothstep(0.35, 1.10, ecc) * 0.38);

          if (disp <= 0.01) {
            float v = irisBokehScalar(p - center, radius, blades, squeeze, ringMix, rot, catsEyeShift);
            return vec3(v);
          }

          vec2 shift = axisDir * (disp * (0.011 + 0.022 * abs(tAxis - 1.0)));
          float rVal = irisBokehScalar(p - (center + shift), radius * (1.0 + disp * 0.055), blades, squeeze, ringMix, rot, catsEyeShift);
          float gVal = irisBokehScalar(p - center, radius, blades, squeeze, ringMix, rot, catsEyeShift);
          float bVal = irisBokehScalar(p - (center - shift), radius * (1.0 - disp * 0.055), blades, squeeze, ringMix, rot, catsEyeShift);
          return vec3(rVal, gVal, bVal);
        }

        // Poussière et micro-bokeh fixés sur la lentille (espace écran), éclairés par la source
        float lensDustLayer(vec2 p, float scale, float blades, float rot, float seedOffset) {
          vec2 grid = p * scale;
          vec2 cell = floor(grid);
          vec2 local = fract(grid) - 0.5;
          vec2 rnd = hash22(cell + seedOffset);
          float visible = step(0.62, rnd.x);
          if (visible < 0.5) return 0.0;

          vec2 offset = (rnd - 0.5) * 0.55;
          float speckR = mix(0.035, 0.11, rnd.y);
          float d = polygonDist(local - offset, speckR, blades, rot + rnd.x * 1.5);
          float soft = speckR * 0.55;
          float bokeh = (1.0 - smoothstep(-soft, soft, d)) * 0.55 + exp(-abs(d) / max(0.006, soft)) * 0.45;
          // Variation naturelle de taille / transparence par grain
          return bokeh * mix(0.25, 0.95, hash12(cell + seedOffset * 1.7));
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          float t = uTime * uSpeed;

          // Position de la source lumineuse avec parallaxe dynamique souris et scroll
          vec2 sourcePos = vec2(uSourceX * aspect * 0.5, uSourceY * 0.5);
          sourcePos += uMouse * (uDepth * 0.25);
          sourcePos.y -= uScroll * (uDepth * 0.10);

          // Atténuation et réponse optique selon la position à l'écran et le masquage (occlusion)
          float halfW = max(0.1, aspect * 0.5);
          vec2 normSource = vec2(sourcePos.x / halfW, sourcePos.y / 0.5);
          float ecc = length(normSource);

          // Masquage explicite (uOcclusion) + sortie progressive du champ de l'objectif
          float occVis = 1.0 - clamp(uOcclusion, 0.0, 1.0);
          float bezelVis = 1.0 - smoothstep(0.86, 1.42, ecc);
          float vis = occVis * bezelVis;

          float directCoreVis = pow(vis, 2.0);
          float streakVis = pow(vis, 1.45) * (0.85 + 0.28 * smoothstep(0.15, 0.85, ecc));
          float offAxisGain = pow(vis, 2.2)
            * (0.46 + 0.54 * smoothstep(0.0, 0.35, ecc))
            * (1.0 + 0.30 * smoothstep(0.25, 0.88, ecc));
          float coronaLeakVis = pow(vis, 0.85);

          vec2 toSource = p - sourcePos;
          float distToSource = length(toSource);
          float scale = max(0.25, uDensity);

          // Axe optique passant strictement par le centre de l'écran (0, 0)
          vec2 opticalAxis = -sourcePos;
          float axisLen = length(opticalAxis);
          vec2 axisDir = axisLen > 0.0001 ? (opticalAxis / axisLen) : vec2(1.0, 0.0);

          vec3 baseFlare = uUseCustomColors ? uFlareColor : uPalettePrimary;
          vec3 streakTint = uUseCustomColors ? uAccentColor : uPaletteAccent;

          // 1. Cœur spéculaire & bloom atmosphérique (lueur résiduelle douce si partiellement masqué)
          float coreBloom = exp(-distToSource * 7.8 / scale) * 1.25 * directCoreVis;
          float wideBloom = exp(-distToSource * 2.3 / scale) * 0.42 * coronaLeakVis;
          float superCore = exp(-distToSource * 26.0 / sqrt(scale)) * 1.55 * directCoreVis;

          // 2. Traînée anamorphique horizontale multi-échelle
          float dY = abs(toSource.y);
          float dX = abs(toSource.x);
          float streakLen = max(0.15, uStreakLength);
          float streakCore = exp(-dY / max(0.0010, 0.0034 * scale)) * exp(-dX * 1.10 / streakLen);
          float streakGlow = exp(-dY / max(0.003, 0.022 * scale)) * exp(-dX * 0.68 / streakLen) * 0.56;

          vec3 streakColor = streakTint * (streakCore * 1.50 + streakGlow);
          if (uQualityLevel >= 1) {
            // Dispersion chromatique verticale sur les bords de la traînée anamorphique
            float dispY = 0.0038 * uChromaticDispersion * scale;
            float sR = exp(-abs(toSource.y - dispY) / max(0.002, 0.010 * scale)) * exp(-dX * 0.90 / streakLen);
            float sB = exp(-abs(toSource.y + dispY) / max(0.002, 0.010 * scale)) * exp(-dX * 0.90 / streakLen);
            streakColor += vec3(sR * 0.40, 0.0, sB * 0.52) * mix(streakTint, vec3(1.0), 0.35);
          }
          if (uQualityLevel >= 2 && uRandomness > 0.01) {
            // Micro-interférences optiques horizontales le long de la traînée
            float beading = 1.0 + snoise(vec2(toSource.x * 18.0, t * 0.35)) * (0.24 * uRandomness);
            streakColor *= max(0.55, beading);
          }
          streakColor *= streakVis;

          vec3 finalColor = baseFlare * (coreBloom + wideBloom)
            + vec3(1.0, 0.98, 0.94) * superCore
            + streakColor;

          float blades = clamp(uApertureBlades, 5.0, 8.0);
          float irisRot = 0.24 + uMouse.x * uDepth * 0.05;

          // 3. Aigrettes fines de diffraction du diaphragme (Starburst à N lamelles)
          if (uQualityLevel >= 1 && directCoreVis > 0.005) {
            float freq = mod(blades, 2.0) < 0.5 ? blades * 0.5 : blades;
            float angle = atan(toSource.y, toSource.x) + irisRot;
            float spike = pow(abs(cos(angle * freq)), 84.0);
            float shimmer = 1.0;
            if (uQualityLevel >= 2) {
              shimmer = 1.0 + snoise(vec2(angle * 4.0, t * 1.4)) * (uRandomness * 0.28);
            }
            float starburst = spike * exp(-distToSource * 3.6 / scale) * shimmer * 0.88 * directCoreVis;
            vec3 spikeTint = mix(baseFlare, vec3(1.0, 0.97, 0.90), 0.42);
            finalColor += spikeTint * starburst;
          }

          // 4. Anneau de diffraction spectral avec dispersion chromatique RVB
          if (uQualityLevel >= 1 && offAxisGain > 0.005) {
            float ringRadius = 0.36 * scale;
            float dispR = 0.036 * uChromaticDispersion * ringRadius;
            float azMod = 1.0;
            if (uQualityLevel >= 2) {
              float aRing = atan(toSource.y, toSource.x);
              azMod = 0.72 + 0.28 * snoise(vec2(cos(aRing) * 2.2, sin(aRing) * 2.2 + t * 0.25));
            }
            float ringR = exp(-abs(distToSource - (ringRadius + dispR)) * 19.0);
            float ringG = exp(-abs(distToSource - ringRadius) * 19.0);
            float ringB = exp(-abs(distToSource - (ringRadius - dispR)) * 19.0);
            vec3 spectralRing = vec3(ringR * 1.08, ringG * 0.95, ringB * 1.18) * mix(streakTint, vec3(0.85, 0.92, 1.0), 0.45);
            finalColor += spectralRing * (0.22 * azMod * offAxisGain);
          }

          // 5. Reflets fantômes polygonaux (bokeh d'ouverture) sur l'axe optique passant par le centre
          if (uQualityLevel >= 1 && offAxisGain > 0.005) {
            float squeeze = clamp(uAnamorphicRatio, 0.28, 1.0);
            float disp = clamp(uChromaticDispersion, 0.0, 1.5);
            vec3 ghostAccum = vec3(0.0);

            if (uQualityLevel >= 2) {
              // HIGH : 6 fantômes avec traitements antireflets optiques variés (or, émeraude, cyan, magenta)
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 0.34, 0.070 * scale, blades, squeeze, 0.15, disp * 0.8, irisRot, ecc)
                * mix(baseFlare, vec3(0.45, 0.95, 0.75), 0.35) * 0.36;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 0.62, 0.130 * scale, blades, squeeze, 0.76, disp * 1.05, irisRot, ecc)
                * streakTint * 0.34;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 0.88, 0.045 * scale, blades, squeeze, 0.08, disp * 0.7, irisRot, ecc)
                * mix(baseFlare, vec3(1.0, 0.95, 0.85), 0.40) * 0.50;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 1.24, 0.165 * scale, blades, squeeze, 0.88, disp * 1.25, irisRot, ecc)
                * mix(streakTint, vec3(0.75, 0.55, 1.0), 0.35) * 0.30;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 1.56, 0.090 * scale, blades, squeeze, 0.32, disp * 0.95, irisRot, ecc)
                * mix(streakTint, baseFlare, 0.28) * 0.36;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 1.92, 0.220 * scale, blades, squeeze, 0.92, disp * 1.35, irisRot, ecc)
                * mix(streakTint, vec3(0.35, 0.88, 0.95), 0.40) * 0.24;
            } else {
              // MEDIUM : 3 fantômes polygonaux avec dispersion chromatique
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 0.52, 0.105 * scale, blades, squeeze, 0.35, disp * 0.85, irisRot, ecc)
                * mix(baseFlare, streakTint, 0.55) * 0.36;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 1.18, 0.145 * scale, blades, squeeze, 0.75, disp * 1.05, irisRot, ecc)
                * streakTint * 0.32;
              ghostAccum += evalGhostRGB(p, sourcePos, opticalAxis, axisDir, 1.68, 0.068 * scale, blades, squeeze, 0.15, disp * 0.75, irisRot, ecc)
                * mix(baseFlare, vec3(1.0, 0.95, 0.85), 0.30) * 0.38;
            }

            finalColor += ghostAccum * offAxisGain;
          }

          // 6. Poussières et micro-imperfections sur la lentille (fixes sur le verre, éclairées par le flare)
          if (uQualityLevel >= 1 && uLensDust > 0.01 && vis > 0.02) {
            float dustField = exp(-distToSource * 1.75 / scale) * 0.85
              + exp(-dY * 6.5 / scale) * exp(-dX * 0.9 / streakLen) * 0.40;
            float dustEnergy = dustField * vis;
            if (dustEnergy > 0.01) {
              float d1 = lensDustLayer(p, 7.5, blades, irisRot, 11.3);
              float d2 = uQualityLevel >= 2 ? lensDustLayer(p + vec2(0.17, 0.31), 15.0, blades, irisRot, 47.9) : 0.0;
              // Légères micro-rayures circulaires sur la lentille (HIGH)
              float scratch = 0.0;
              if (uQualityLevel >= 2) {
                float rLens = length(p);
                float arcNoise = snoise(vec2(atan(p.y, p.x) * 3.0, rLens * 18.0));
                scratch = smoothstep(0.76, 0.94, arcNoise) * exp(-abs(rLens - 0.38) * 10.0) * 0.22;
              }
              vec3 dustTint = mix(baseFlare, streakTint, 0.35);
              finalColor += dustTint * ((d1 * 0.55 + d2 * 0.45 + scratch) * dustEnergy * uLensDust * 0.55);
            }
          }

          finalColor *= uIntensity;

          // Compression douce HDR pour préserver les teintes chromatiques sans écrêtage brutal
          finalColor = finalColor / (1.0 + finalColor * 0.24);

          float maxLum = max(finalColor.r, max(finalColor.g, finalColor.b));
          if (maxLum <= 0.002) {
            discard;
          }

          gl_FragColor = vec4(finalColor, 1.0);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = 5 // Couche atmosphère / optique de premier plan
    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<LensFlareProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.flareColor !== undefined) {
      this.flareColorVec.set(newProps.flareColor)
      this.material.uniforms.uFlareColor.value = this.flareColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.accentColor !== undefined) {
      this.accentColorVec.set(newProps.accentColor)
      this.material.uniforms.uAccentColor.value = this.accentColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.sourceX !== undefined) this.material.uniforms.uSourceX.value = newProps.sourceX
    if (newProps.sourceY !== undefined) this.material.uniforms.uSourceY.value = newProps.sourceY
    if (newProps.streakLength !== undefined)
      this.material.uniforms.uStreakLength.value = newProps.streakLength
    if (newProps.chromaticDispersion !== undefined)
      this.material.uniforms.uChromaticDispersion.value = newProps.chromaticDispersion
    if (newProps.anamorphicRatio !== undefined)
      this.material.uniforms.uAnamorphicRatio.value = newProps.anamorphicRatio
    if (newProps.apertureBlades !== undefined)
      this.material.uniforms.uApertureBlades.value = Math.min(
        8,
        Math.max(5, Math.round(newProps.apertureBlades))
      )
    if (newProps.lensDust !== undefined) this.material.uniforms.uLensDust.value = newProps.lensDust
    if (newProps.occlusion !== undefined)
      this.material.uniforms.uOcclusion.value = newProps.occlusion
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

export const LensFlareDefinition: IBrickDefinition<LensFlareProps> = {
  type: 'lens_flare',
  category: 'atmosphere',
  create: (id, props, context) => new LensFlareInstance(id, props, context),
}

BrickRegistry.register(LensFlareDefinition)
