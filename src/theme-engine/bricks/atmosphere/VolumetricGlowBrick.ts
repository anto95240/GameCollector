/**
 * src/theme-engine/bricks/atmosphere/VolumetricGlowBrick.ts
 *
 * Brique d'ambiance Atmosphérique (Couche 4 : Atmosphere).
 * Lueur volumétrique atmosphérique réaliste dans l'air et la brume :
 * - Décroissance physique en inverse du carré de la distance avec extinction/diffusion dans la brume
 * - Cœur nettement plus chaud et incandescent que le halo (jamais de disque plat)
 * - Bloom multi-échelle progressif avec compression filmic douce
 * - Léger scintillement adapté au type de source ('lamp' vs 'flame')
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Lueur Volumétrique.
 */
export interface VolumetricGlowProps {
  /** Teinte du cœur incandescent de la lueur (défaut #fef08a ou uPalettePrimary). */
  coreColor?: string
  /** Teinte intermédiaire de diffusion atmosphérique (défaut #38bdf8 ou uPaletteSecondary). */
  glowColor?: string
  /** Teinte de la frange périphérique lointaine (défaut #1e1b4b ou uPaletteAccent). */
  outerColor?: string
  /** Rayon d'action et étalement spatial du dôme (0.3 à 2.0, défaut 1.0). */
  density?: number
  /** Vitesse de pulsation et respiration organique (0.0 à 0.8, défaut 0.15). */
  speed?: number
  /** Profondeur et décalage de parallaxe avec la caméra (0.0 à 1.0, défaut 0.35). */
  depth?: number
  /** Radiance et émission lumineuse centrale (0.2 à 2.5, défaut 1.2). */
  intensity?: number
  /** Perturbation atmosphérique et irrégularité de la brume (0.0 à 1.0, défaut 0.3). */
  randomness?: number
  /** Position horizontale X du centre normalisée (-1.0 à 1.0, défaut 0.0). */
  glowX?: number
  /** Position verticale Y du centre normalisée (-1.0 à 1.0, défaut 0.15). */
  glowY?: number
  /** Intensité du halo de bloom doux multi-échelle (0.0 à 2.0, défaut 0.85). */
  bloomStrength?: number
  /** Interaction volumétrique avec la brume dérivante (0.0 à 1.5, défaut 0.65). */
  fogInteraction?: number
  /** Température et incandescence du cœur par rapport au halo plus froid (0.0 à 1.5, défaut 0.85). */
  coreWarmth?: number
  /** Type de source lumineuse modulant le léger scintillement ('lamp' = lampe stable, 'flame' = flamme vivante, défaut 'lamp'). */
  sourceType?: 'lamp' | 'flame'
  /** Amplitude du léger scintillement selon le type de source (0.0 à 1.0, défaut 0.25). */
  flickerAmount?: number
}

export class VolumetricGlowInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'volumetric_glow'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: VolumetricGlowProps
  private coreColorVec: THREE.Color
  private glowColorVec: THREE.Color
  private outerColorVec: THREE.Color

  constructor(id: string, props: VolumetricGlowProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.coreColorVec = new THREE.Color(props.coreColor ?? '#fef08a')
    this.glowColorVec = new THREE.Color(props.glowColor ?? '#38bdf8')
    this.outerColorVec = new THREE.Color(props.outerColor ?? '#1e1b4b')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.15
    const depth = props.depth ?? 0.35
    const intensity = props.intensity ?? 1.2
    const randomness = props.randomness ?? 0.3
    const glowX = props.glowX ?? 0.0
    const glowY = props.glowY ?? 0.15
    const bloomStrength = props.bloomStrength ?? 0.85
    const fogInteraction = props.fogInteraction ?? 0.65
    const coreWarmth = props.coreWarmth ?? 0.85
    const sourceTypeVal = props.sourceType === 'flame' ? 1 : 0
    const flickerAmount = props.flickerAmount ?? 0.25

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
        uCoreColor: { value: this.coreColorVec },
        uGlowColor: { value: this.glowColorVec },
        uOuterColor: { value: this.outerColorVec },
        uUseCustomColors: {
          value: Boolean(props.coreColor || props.glowColor || props.outerColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uGlowX: { value: glowX },
        uGlowY: { value: glowY },
        uBloomStrength: { value: bloomStrength },
        uFogInteraction: { value: fogInteraction },
        uCoreWarmth: { value: coreWarmth },
        uSourceType: { value: sourceTypeVal },
        uFlickerAmount: { value: flickerAmount },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.981, 1.0);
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
        uniform vec3 uCoreColor;
        uniform vec3 uGlowColor;
        uniform vec3 uOuterColor;
        uniform bool uUseCustomColors;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uGlowX;
        uniform float uGlowY;
        uniform float uBloomStrength;
        uniform float uFogInteraction;
        uniform float uCoreWarmth;
        uniform int uSourceType;
        uniform float uFlickerAmount;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          float t = uTime * uSpeed;
          float realT = uTime * max(0.05, uSpeed * 4.5);

          // Centre de la lueur avec parallaxe souris et léger décalage scroll
          vec2 center = vec2(uGlowX * aspect * 0.5, uGlowY * 0.5);
          center += uMouse * (uDepth * 0.16);
          center.y += uScroll * 0.08 * uDepth;

          // Léger scintillement adapté au type de source ('lamp' vs 'flame')
          float flickerMod = 1.0;
          float warmthBoost = 0.0;
          if (uSourceType == 1) {
            // Flamme : multi-fréquences organiques + convection légère + micro-creux occasionnels
            float f1 = snoise(vec2(realT * 1.4, 2.3)) * 0.55;
            float f2 = snoise(vec2(realT * 4.1, 8.7)) * 0.30;
            float f3 = snoise(vec2(realT * 9.3, 14.1)) * 0.15;
            float draftDip = smoothstep(0.50, 0.85, snoise(vec2(realT * 0.45, 22.1))) * 0.38;
            float flameWave = (f1 + f2 + f3) - draftDip;
            flickerMod = 1.0 + flameWave * (0.28 * uFlickerAmount);
            warmthBoost = clamp(flameWave * 0.35 * uFlickerAmount, -0.15, 0.25);
            // Légère dérive convective de la flamme
            center.x += snoise(vec2(realT * 1.1, 5.4)) * (0.014 * uFlickerAmount);
            center.y += snoise(vec2(realT * 1.6, 9.1)) * (0.010 * uFlickerAmount);
          } else {
            // Lampe : respiration douce + micro-vibration électrique très subtile
            float breath = snoise(vec2(t * 0.9, 1.7)) * 0.65 + cos(t * 1.6 + 0.8) * 0.35;
            float ballastHum = snoise(vec2(realT * 11.0, 4.2)) * 0.12;
            flickerMod = 1.0 + (breath * 0.05 + ballastHum * 0.08) * uFlickerAmount;
          }
          flickerMod = max(0.45, flickerMod);

          vec2 toPixel = p - center;
          float baseDist = length(toPixel);

          float radius = max(0.14, 0.74 * uDensity * mix(0.95, 1.04, clamp(flickerMod, 0.5, 1.3)));
          float r = baseDist / radius;

          // Découpe lointaine très douce pour ne jamais couper le halo
          float farFade = smoothstep(2.6, 0.65, r);
          if (farFade <= 0.002) {
            discard;
          }

          // Décroissance physique en inverse du carré de la distance dans l'air brumeux (aucun rebord de sphère/disque)
          float invSqCore = (0.0044 / (r * r + 0.0034)) * exp(-r * 2.45);
          float coreProfile = invSqCore;

          // Halo de bloom multi-échelle (diffusion de Mie vers l'avant)
          float mieInner = (1.0 / (1.0 + r * r * 14.0)) * exp(-r * 1.7) * 0.68;
          float mieWide = (1.0 / (1.0 + r * r * 4.2)) * exp(-r * 1.25) * 0.44;
          float mieBloom = mieInner + mieWide;

          // Diffusion atmosphérique étendue (Rayleigh) dans la brume
          float rayleighHalo = (1.0 / (1.0 + r * r * 1.85)) * exp(-r * 1.35) * farFade * 0.52;

          // Interaction volumétrique avec la brume dérivante : volutes éclairées et léger masquage
          float fogScatter = 1.0;
          float fogVeil = 0.0;

          if (uQualityLevel >= 2) {
            // === PALIER HIGH : Brume 2 octaves avec léger décalage de diffusion ===
            vec2 fogCoord = p * 1.75 + vec2(t * 0.18, t * 0.04) + uMouse * (uDepth * 0.06);
            float f1 = snoise(fogCoord);
            float f2 = snoise(fogCoord * 2.45 - vec2(t * 0.24, -t * 0.09));
            float fogField = f1 * 0.62 + f2 * 0.38;

            // Air plus chargé vers le bas + volutes traversant le halo
            float mistZone = smoothstep(0.03, 0.42, r) * (0.72 + 0.28 * smoothstep(0.55, -0.35, p.y));
            float scatterBoost = smoothstep(-0.14, 0.58, fogField) * (0.48 + uRandomness * 0.30) * uFogInteraction * mistZone;
            float fogShadow = smoothstep(0.16, 0.80, -fogField) * (0.42 + uRandomness * 0.22) * uFogInteraction * mistZone;
            fogScatter = max(0.32, 1.0 + scatterBoost - fogShadow);
            fogVeil = max(0.0, scatterBoost) * 0.30;

          } else if (uQualityLevel >= 1) {
            // === PALIER MEDIUM : Brume 1 octave en interaction avec le halo ===
            vec2 fogCoord = p * 1.65 + vec2(t * 0.15, t * 0.035);
            float fogField = snoise(fogCoord);
            float mistZone = smoothstep(0.06, 0.48, r);
            float scatterBoost = fogField * (0.30 + uRandomness * 0.22) * uFogInteraction * mistZone;
            fogScatter = clamp(1.0 + scatterBoost, 0.46, 1.48);
          }

          vec3 cCore = uUseCustomColors ? uCoreColor : uPalettePrimary;
          vec3 cGlow = uUseCustomColors ? uGlowColor : uPaletteSecondary;
          vec3 cOuter = uUseCustomColors ? uOuterColor : uPaletteAccent;

          // Température continue : cœur blanc-chaud incandescent -> halo médian -> périphérie froide
          float warmth = clamp(uCoreWarmth + warmthBoost, 0.0, 1.6);
          vec3 incandescent = mix(cCore, vec3(1.0, 0.96, 0.86), clamp(0.45 * warmth, 0.0, 0.88));
          vec3 hotCoreTint = mix(cCore, incandescent, exp(-r * 5.2));
          vec3 bloomTint = mix(mix(cCore, incandescent, 0.35), cGlow, smoothstep(0.0, 0.52, r));
          vec3 outerTint = mix(cGlow, cOuter, smoothstep(0.18, 1.10, r));

          float intensityScale = uIntensity * flickerMod;
          vec3 coreRgb = hotCoreTint * coreProfile * (0.95 + 0.32 * warmth) * intensityScale;
          vec3 bloomRgb = bloomTint * mieBloom * (0.72 * uBloomStrength) * intensityScale * fogScatter;
          vec3 outerRgb = outerTint * rayleighHalo * (0.46 + fogVeil) * intensityScale * fogScatter;

          vec3 rawRgb = coreRgb + bloomRgb + outerRgb;
          // Tone-mapping filmic doux : préserve une pointe centrale lumineuse sans jamais former un disque plat
          vec3 finalRgb = rawRgb / (1.0 + rawRgb * 0.42);

          float luminance = max(finalRgb.r, max(finalRgb.g, finalRgb.b));
          if (luminance <= 0.003) {
            discard;
          }

          gl_FragColor = vec4(finalRgb, 1.0);
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -11 // Devant les rayons (-12), sous le vacillement (-10)
    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<VolumetricGlowProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.coreColor !== undefined) {
      this.coreColorVec.set(newProps.coreColor)
      this.material.uniforms.uCoreColor.value = this.coreColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.glowColor !== undefined) {
      this.glowColorVec.set(newProps.glowColor)
      this.material.uniforms.uGlowColor.value = this.glowColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.outerColor !== undefined) {
      this.outerColorVec.set(newProps.outerColor)
      this.material.uniforms.uOuterColor.value = this.outerColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.glowX !== undefined) this.material.uniforms.uGlowX.value = newProps.glowX
    if (newProps.glowY !== undefined) this.material.uniforms.uGlowY.value = newProps.glowY
    if (newProps.bloomStrength !== undefined)
      this.material.uniforms.uBloomStrength.value = newProps.bloomStrength
    if (newProps.fogInteraction !== undefined)
      this.material.uniforms.uFogInteraction.value = newProps.fogInteraction
    if (newProps.coreWarmth !== undefined)
      this.material.uniforms.uCoreWarmth.value = newProps.coreWarmth
    if (newProps.sourceType !== undefined)
      this.material.uniforms.uSourceType.value = newProps.sourceType === 'flame' ? 1 : 0
    if (newProps.flickerAmount !== undefined)
      this.material.uniforms.uFlickerAmount.value = newProps.flickerAmount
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

export const VolumetricGlowDefinition: IBrickDefinition<VolumetricGlowProps> = {
  type: 'volumetric_glow',
  category: 'atmosphere',
  create: (id, props, context) => new VolumetricGlowInstance(id, props, context),
}

BrickRegistry.register(VolumetricGlowDefinition)
