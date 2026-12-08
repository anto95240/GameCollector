/**
 * src/theme-engine/bricks/atmosphere/GodRaysBrick.ts
 *
 * Brique d'ambiance Atmosphérique (Couche 4 : Atmosphere).
 * Rayons de lumière crépusculaires (God Rays) volumétriques divergeant en perspective
 * depuis une source ponctuelle, à largeurs irrégulières (faisceaux larges, moyens et filets),
 * coupés par des silhouettes (nuages, cimes d'arbres) le long du trajet radial,
 * poussière visible sans saut dans les faisceaux, décroissance réaliste avec la distance
 * et teinte chaude crépusculaire.
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Rayons de Lumière.
 */
export interface GodRaysProps {
  /** Teinte des faisceaux de lumière. Si absent, utilise uPaletteAccent. */
  rayColor?: string
  /** Densité et nombre de faisceaux de lumière (0.3 à 2.5, défaut 1.0). */
  density?: number
  /** Vitesse d'oscillation et de dérive des poussières atmosphériques (0.0 à 1.0, défaut 0.25). */
  speed?: number
  /** Profondeur et sensibilité de la source à la parallaxe souris (0.0 à 1.0, défaut 0.4). */
  depth?: number
  /** Radiance et brillance au cœur des rayons (0.2 à 2.5, défaut 1.2). */
  intensity?: number
  /** Asymétrie angulaire et turbulence de diffusion (0.0 à 1.0, défaut 0.4). */
  randomness?: number
  /** Origine horizontale X de la source lumineuse normalisée (-1.0 à 1.0, défaut 0.35). */
  lightSourceX?: number
  /** Origine verticale Y de la source lumineuse normalisée (0.0 à 1.5, défaut 0.85). */
  lightSourceY?: number
  /** Facteur d'atténuation radiale le long du faisceau (0.7 à 0.99, défaut 0.92). */
  decay?: number
  /** Densité des poussières visibles en suspension dans les faisceaux (0.0 à 2.0, défaut 0.7). */
  dustDensity?: number
  /** Intensité du scintillement organique léger (0.0 à 1.0, défaut 0.3). */
  shimmer?: number
  /** Force des silhouettes / nuages qui coupent les rayons (0.0 à 1.0, défaut 0.6). */
  occlusion?: number
  /** Étendue et variabilité de largeur des faisceaux (0.3 à 2.0, défaut 1.0). */
  beamSpread?: number
  /** Chaleur dorée crépusculaire de la diffusion le long du faisceau (0.0 à 1.5, défaut 0.75). */
  warmth?: number
  /** Contraste entre faisceaux éclairés et couloirs d'ombre (0.3 à 2.0, défaut 1.0). */
  shaftContrast?: number
}

export class GodRaysInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'god_rays'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: GodRaysProps
  private rayColorVec: THREE.Color

  constructor(id: string, props: GodRaysProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.rayColorVec = new THREE.Color(props.rayColor ?? '#fef08a')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.25
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 1.2
    const randomness = props.randomness ?? 0.4
    const lightSourceX = props.lightSourceX ?? 0.35
    const lightSourceY = props.lightSourceY ?? 0.85
    const decay = props.decay ?? 0.92
    const dustDensity = props.dustDensity ?? 0.7
    const shimmer = props.shimmer ?? 0.3
    const occlusion = props.occlusion ?? 0.6
    const beamSpread = props.beamSpread ?? 1.0
    const warmth = props.warmth ?? 0.75
    const shaftContrast = props.shaftContrast ?? 1.0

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
        uRayColor: { value: this.rayColorVec },
        uUseCustomColor: { value: Boolean(props.rayColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uLightSourceX: { value: lightSourceX },
        uLightSourceY: { value: lightSourceY },
        uDecay: { value: decay },
        uDustDensity: { value: dustDensity },
        uShimmer: { value: shimmer },
        uOcclusion: { value: occlusion },
        uBeamSpread: { value: beamSpread },
        uWarmth: { value: warmth },
        uShaftContrast: { value: shaftContrast },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.982, 1.0);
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
        uniform vec3 uRayColor;
        uniform bool uUseCustomColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uLightSourceX;
        uniform float uLightSourceY;
        uniform float uDecay;
        uniform float uDustDensity;
        uniform float uShimmer;
        uniform float uOcclusion;
        uniform float uBeamSpread;
        uniform float uWarmth;
        uniform float uShaftContrast;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Profil angulaire sans couture à largeurs réellement irrégulières (faisceaux larges + fins filets)
        float rayShaftProfile(vec2 rayDir, float dist, float t, float detailFactor) {
          // Atténue les hautes fréquences angulaires tout près du foyer pour éviter l'aliasing radial
          float apexFilter = smoothstep(0.02, 0.24, dist);
          float angWarp = snoise(rayDir * 3.1 + vec2(t * 0.04, -t * 0.03)) * (0.48 * uRandomness + 0.14);
          float c = cos(angWarp);
          float s = sin(angWarp);
          vec2 wDir = vec2(rayDir.x * c - rayDir.y * s, rayDir.x * s + rayDir.y * c);

          float freqScale = uDensity / max(0.35, uBeamSpread);
          // Faisceaux principaux (larges), secondaires (moyens) et fins filets (étroits)
          float broad = snoise(wDir * (4.2 * freqScale) + vec2(1.7, -t * 0.045));
          float medium = snoise(wDir * (10.2 * freqScale) + vec2(-3.2, t * 0.065)) * mix(0.25, 1.0, apexFilter);
          float narrow = detailFactor > 0.5
            ? snoise(wDir * (20.0 * freqScale) + vec2(6.4, -t * 0.085)) * apexFilter
            : 0.0;
          float sliver = detailFactor > 1.5
            ? max(0.0, snoise(wDir * (34.0 * freqScale) - vec2(4.1, t * 0.10))) * apexFilter
            : 0.0;

          float combined = broad * 0.48 + medium * 0.33 + narrow * 0.17 + sliver * 0.09;
          // Séparation franche mais pénombre atmosphérique douce
          float shaft = smoothstep(-0.10, 0.62, combined);
          return pow(shaft, 1.35 * max(0.35, uShaftContrast));
        }

        // Densité des silhouettes occultantes (nuages crépusculaires + cimes d'arbres) à un point curP
        float occluderSample(vec2 curP, vec2 lightCenter, float t) {
          vec2 rel = curP - lightCenter;
          float curDist = length(rel);

          // 1. Bancs de nuages découpés entre la source et le plan médian (1 snoise optimisé)
          float cloudBand = smoothstep(0.05, 0.18, curDist) * smoothstep(0.95, 0.25, curDist);
          float cloudNoise = snoise(curP * vec2(3.6, 4.8) + vec2(t * 0.035, 0.0));
          float cloudOcc = smoothstep(0.02, 0.38, cloudNoise) * cloudBand;

          // 2. Silhouettes de cimes d'arbres / crêtes en partie inférieure (analytique rapide)
          float canopyWave = sin(curP.x * 7.5 + 1.2) * 0.08 + sin(curP.x * 17.3 - 0.6) * 0.04;
          float treeLine = smoothstep(0.10, -0.22, curP.y + 0.06 + canopyWave);
          float canopyOcc = treeLine * smoothstep(0.08, 0.25, curDist) * 0.72;

          return clamp((cloudOcc * 0.85 + canopyOcc) * uOcclusion, 0.0, 0.94);
        }

        // Poussière atmosphérique scintillante sans saut temporel (dérive continue + fondu lisse)
        float dustMotesLayer(vec2 p, float scale, float t, float seedOffset) {
          vec2 grid = p * scale;
          vec2 cell = floor(grid);
          vec2 local = fract(grid) - 0.5;
          vec2 rnd = hash22(cell + seedOffset);

          // Dérive organique continue (Lissajous lent, aucune discontinuité fract)
          float phase = t * (0.42 + rnd.x * 0.35) + rnd.y * 6.2831;
          vec2 drift = vec2(
            sin(phase * 1.13 + rnd.x * 6.2831) * 0.22,
            cos(phase * 0.87 + rnd.y * 6.2831) * 0.22
          );
          vec2 motePos = (rnd - 0.5) * 0.52 + drift;
          float d = length(local - motePos);
          float moteSize = mix(0.024, 0.068, rnd.x);
          float shape = smoothstep(moteSize, 0.0, d);
          // Respiration lumineuse lisse (les grains apparaissent et s'effacent doucement en tournant)
          float twinkle = pow(0.5 + 0.5 * sin(t * (1.4 + rnd.y * 1.9) + rnd.x * 18.84), 2.0);
          float visibleMask = step(0.42, rnd.y);
          return shape * twinkle * visibleMask;
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          float t = uTime * uSpeed;

          // Position de la source lumineuse avec parallaxe souris et léger scroll
          vec2 lightCenter = vec2(uLightSourceX * aspect * 0.5, uLightSourceY - 0.5);
          lightCenter += uMouse * (uDepth * 0.15);
          lightCenter.y += uScroll * 0.05 * uDepth;

          vec2 dir = p - lightCenter;
          float dist = length(dir);
          vec2 rayDir = dist > 0.0005 ? dir / dist : vec2(0.0, -1.0);

          // Profil angulaire de base à largeurs irrégulières divergeant depuis la source
          float baseShaft = rayShaftProfile(
            rayDir,
            dist,
            t,
            uQualityLevel >= 2 ? 2.0 : uQualityLevel >= 1 ? 1.0 : 0.0
          );

          // Scintillement organique léger (air / feuillage devant la source)
          float shimmerNoise = snoise(rayDir * 8.5 + vec2(t * 0.55, -t * 0.42));
          float shimmerMod = 1.0 + shimmerNoise * (0.20 * uShimmer);

          float beamEnergy = 0.0;
          float dustAccum = 0.0;
          float radialShadow = 1.0;

          if (uQualityLevel >= 2) {
            // === PALIER HIGH : Raymarch d'occultation (8 pas optimisés) + poussières continues ===
            vec2 stepVec = (lightCenter - p) / 8.0;
            vec2 curP = p;
            float trans = 1.0;
            float rayWeight = 1.0;
            float accum = 0.0;
            float weightSum = 0.0;

            for (int i = 0; i < 8; i++) {
              curP += stepVec;
              float curDist = length(curP - lightCenter);
              float occ = occluderSample(curP, lightCenter, t);
              trans *= mix(1.0, 1.0 - occ, 0.56);

              float falloff = exp(-curDist * (2.65 - uDecay * 1.90)) / (1.0 + curDist * 1.45);
              accum += baseShaft * trans * falloff * rayWeight;
              weightSum += rayWeight;
              rayWeight *= uDecay;
            }
            radialShadow = trans;
            float mistPocket = 0.78 + 0.30 * snoise(p * 2.2 + vec2(t * 0.11, -t * 0.05));
            beamEnergy = (accum / max(weightSum, 0.001)) * 2.75 * mistPocket * shimmerMod;

            // Grains de poussière visibles exclusivement à l'intérieur des faisceaux éclairés
            float m1 = dustMotesLayer(p + vec2(t * 0.025, t * 0.035), 15.0, t, 1.0);
            float m2 = dustMotesLayer(p - vec2(t * 0.018, -t * 0.028), 27.0, t, 19.7);
            float beamMask = smoothstep(0.05, 0.38, beamEnergy) * exp(-dist * 0.85);
            dustAccum = (m1 * 0.72 + m2 * 0.58) * beamMask * uDustDensity;

          } else if (uQualityLevel >= 1) {
            // === PALIER MEDIUM : Raymarch 5 pas avec occultation + 1 couche de poussière ===
            vec2 stepVec = (lightCenter - p) / 5.0;
            vec2 curP = p;
            float trans = 1.0;
            float rayWeight = 1.0;
            float accum = 0.0;
            float weightSum = 0.0;

            for (int i = 0; i < 5; i++) {
              curP += stepVec;
              float curDist = length(curP - lightCenter);
              float occ = occluderSample(curP, lightCenter, t);
              trans *= mix(1.0, 1.0 - occ, 0.60);

              float falloff = exp(-curDist * (2.60 - uDecay * 1.80)) / (1.0 + curDist * 1.35);
              accum += baseShaft * trans * falloff * rayWeight;
              weightSum += rayWeight;
              rayWeight *= uDecay;
            }
            radialShadow = trans;
            float mistPocket = 0.82 + 0.24 * snoise(p * 2.0 + vec2(t * 0.08, 0.0));
            beamEnergy = (accum / max(weightSum, 0.001)) * 2.50 * mistPocket * shimmerMod;

            float m1 = dustMotesLayer(p + vec2(t * 0.02, t * 0.03), 18.0, t, 3.3);
            float beamMask = smoothstep(0.06, 0.40, beamEnergy) * exp(-dist * 0.90);
            dustAccum = m1 * 0.75 * beamMask * uDustDensity;

          } else {
            // === PALIER LOW : Occultation analytique duale + perspective (0 boucle, FPS max) ===
            float occ1 = occluderSample(mix(lightCenter, p, 0.35), lightCenter, t);
            float occ2 = occluderSample(mix(lightCenter, p, 0.65), lightCenter, t);
            float occTrans = (1.0 - occ1 * 0.75) * (1.0 - occ2 * 0.70);
            float falloff = exp(-dist * (2.60 - uDecay * 1.45)) / (1.0 + dist * 1.4);
            beamEnergy = baseShaft * occTrans * falloff * 1.85 * shimmerMod;
            radialShadow = occTrans;
          }

          // Cœur doux de la source avec décroissance inverse-distance naturelle
          float sourceGlow = exp(-dist * 5.2) * 0.85 + exp(-dist * 16.0) * 0.55;
          // Focalisation crépusculaire vers l'avant/bas (évite les rayons artificiels tirant vers le haut)
          float dirBias = smoothstep(0.45, -0.22, rayDir.y);
          float beamAndDust = (beamEnergy + dustAccum * 1.45) * mix(0.05, 1.0, dirBias);
          float totalEnergy = (beamAndDust + sourceGlow) * uIntensity;

          float clampedVal = clamp(totalEnergy, 0.0, 1.55);
          if (clampedVal <= 0.004) {
            discard;
          }

          // Teinte chaude crépusculaire : cœur blanc-or -> or ambré chaud le long du faisceau
          vec3 baseColor = uUseCustomColor ? uRayColor : uPaletteAccent;
          vec3 goldenWarm = mix(baseColor, vec3(1.0, 0.78, 0.38), clamp(uWarmth * 0.55, 0.0, 0.85));
          vec3 midWarm = mix(baseColor, goldenWarm, smoothstep(0.08, 0.75, dist));
          vec3 warmCore = mix(
            midWarm,
            vec3(1.0, 0.98, 0.90),
            clamp(sourceGlow * 0.60 + dustAccum * 0.55 + (1.0 - radialShadow) * 0.05, 0.0, 0.88)
          );
          vec3 finalColor = warmCore * clampedVal;

          gl_FragColor = vec4(finalColor, clamp(clampedVal * 0.74, 0.0, 0.92));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -12 // Devant la brume (-15), sous les particules (0)
    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<GodRaysProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.rayColor !== undefined) {
      this.rayColorVec.set(newProps.rayColor)
      this.material.uniforms.uRayColor.value = this.rayColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.lightSourceX !== undefined)
      this.material.uniforms.uLightSourceX.value = newProps.lightSourceX
    if (newProps.lightSourceY !== undefined)
      this.material.uniforms.uLightSourceY.value = newProps.lightSourceY
    if (newProps.decay !== undefined) this.material.uniforms.uDecay.value = newProps.decay
    if (newProps.dustDensity !== undefined)
      this.material.uniforms.uDustDensity.value = newProps.dustDensity
    if (newProps.shimmer !== undefined) this.material.uniforms.uShimmer.value = newProps.shimmer
    if (newProps.occlusion !== undefined)
      this.material.uniforms.uOcclusion.value = newProps.occlusion
    if (newProps.beamSpread !== undefined)
      this.material.uniforms.uBeamSpread.value = newProps.beamSpread
    if (newProps.warmth !== undefined) this.material.uniforms.uWarmth.value = newProps.warmth
    if (newProps.shaftContrast !== undefined)
      this.material.uniforms.uShaftContrast.value = newProps.shaftContrast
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

export const GodRaysDefinition: IBrickDefinition<GodRaysProps> = {
  type: 'god_rays',
  category: 'atmosphere',
  create: (id, props, context) => new GodRaysInstance(id, props, context),
}

BrickRegistry.register(GodRaysDefinition)
