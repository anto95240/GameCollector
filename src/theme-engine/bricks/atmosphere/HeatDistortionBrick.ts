/**
 * src/theme-engine/bricks/atmosphere/HeatDistortionBrick.ts
 *
 * Brique d'ambiance Atmosphérique (Couche 4 : Atmosphere).
 * Distorsion et brume de chaleur réalistes au-dessus d'une surface chaude :
 * - Amplitude volontairement faible (miroitement optique subtil sans nappe opaque)
 * - Réfraction verticale ondulante ancrée au-dessus de la surface chaude (sourceY)
 * - Fréquence plus élevée près de la source chaude, s'élargissant en montant
 * - Effet s'effaçant progressivement avec la hauteur
 * - Léger flou optique (lissage multi-échantillons + voile miragé diffus)
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Distorsion de Chaleur.
 */
export interface HeatDistortionProps {
  /** Teinte subtile du miroitement thermique (défaut #fb923c ou uPaletteAccent). */
  tintColor?: string
  /** Fréquence spatiale et finesse des ondes thermiques (0.2 à 2.5, défaut 1.0). */
  density?: number
  /** Vitesse d'ascension verticale de la colonne thermique (0.0 à 1.0, défaut 0.3). */
  speed?: number
  /** Profondeur et réactivité à la parallaxe caméra (0.0 à 1.0, défaut 0.25). */
  depth?: number
  /** Amplitude subtile du miroitement et de la distorsion (0.1 à 2.5, défaut 1.0). */
  intensity?: number
  /** Turbulence chaotique et dispersion des foyers secondaires (0.0 à 1.0, défaut 0.4). */
  randomness?: number
  /** Hauteur d'élévation de la colonne de chaleur au-dessus de la source (0.2 à 1.0, défaut 0.65). */
  heatHeight?: number
  /** Séparation spectrale chromatique RVB sur les filaments (0.0 à 0.05, défaut 0.015). */
  chromaticAberration?: number
  /** Position horizontale X normalisée de la source principale de chaleur (-1.0 à 1.0, défaut 0.0). */
  sourceX?: number
  /** Altitude verticale Y de la source de chaleur en UV (0.0 à 0.8, défaut 0.12). */
  sourceY?: number
  /** Largeur horizontale des panaches localisés (0.15 à 1.5, défaut 0.55). */
  plumeWidth?: number
  /** Douceur et léger flou optique de la brume de chaleur (0.0 à 1.5, défaut 0.65). */
  blurSoftness?: number
  /** Étalement horizontal le long de la surface chaude (0.2 à 1.5, défaut 0.75). */
  surfaceSpread?: number
}

export class HeatDistortionInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'heat_distortion'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: HeatDistortionProps
  private tintColorVec: THREE.Color

  constructor(id: string, props: HeatDistortionProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.tintColorVec = new THREE.Color(props.tintColor ?? '#fb923c')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.3
    const depth = props.depth ?? 0.25
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.4
    const heatHeight = props.heatHeight ?? 0.65
    const chromaticAberration = props.chromaticAberration ?? 0.015
    const sourceX = props.sourceX ?? 0.0
    const sourceY = props.sourceY ?? 0.12
    const plumeWidth = props.plumeWidth ?? 0.55
    const blurSoftness = props.blurSoftness ?? 0.65
    const surfaceSpread = props.surfaceSpread ?? 0.75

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
        uTintColor: { value: this.tintColorVec },
        uUseCustomColor: { value: Boolean(props.tintColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uHeatHeight: { value: heatHeight },
        uChromaticAberration: { value: chromaticAberration },
        uSourceX: { value: sourceX },
        uSourceY: { value: sourceY },
        uPlumeWidth: { value: plumeWidth },
        uBlurSoftness: { value: blurSoftness },
        uSurfaceSpread: { value: surfaceSpread },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.978, 1.0);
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
        uniform vec3 uTintColor;
        uniform bool uUseCustomColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uHeatHeight;
        uniform float uChromaticAberration;
        uniform float uSourceX;
        uniform float uSourceY;
        uniform float uPlumeWidth;
        uniform float uBlurSoftness;
        uniform float uSurfaceSpread;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Champ réfractif vertical ondulant : fréquence plus haute près du sol, s'élargissant en montant
        float thermalWaveField(vec2 coord, float h, float t) {
          // Près de la surface chaude (h -> 0), cellules plus serrées et rapides ; en hauteur, ondes plus larges
          float freqScale = mix(2.15, 0.62, pow(h, 0.62));
          float riseRate = t * mix(2.35, 1.25, h);

          float lowUndulation = snoise(vec2(coord.x * 2.6 * freqScale, coord.y * 1.4 - riseRate * 0.65));
          float sway = lowUndulation * (0.045 + 0.085 * h) * (0.6 + 0.6 * uRandomness);

          // Ondes verticales fines ondulantes de réfraction d'air chaud
          float ripple = snoise(vec2(
            (coord.x + sway) * 11.5 * uDensity * freqScale,
            coord.y * 3.8 * uDensity - riseRate
          ));
          return lowUndulation * 0.34 + ripple * 0.66;
        }

        // Enveloppe au-dessus d'une source chaude : forte juste au-dessus, s'efface avec la hauteur
        float surfaceHeatEnvelope(vec2 p, vec2 srcPos, float width, float heightSpan, float t) {
          float dy = p.y - srcPos.y;
          if (dy <= -0.02 || dy >= heightSpan) return 0.0;

          float h = clamp(dy / max(0.05, heightSpan), 0.0, 1.0);
          // Montée rapide juste au-dessus du sol chaud puis extinction progressive avec l'altitude
          float verticalFade = smoothstep(0.0, 0.07, h) * exp(-h * 2.65) * smoothstep(1.0, 0.28, h);

          float axisSway = sin(dy * 6.5 - t * 1.4 + srcPos.x * 4.0) * (0.015 + 0.045 * h) * (0.4 + uRandomness);
          float dx = p.x - (srcPos.x + axisSway);
          float localWidth = width * (0.65 + 0.85 * h);
          float radialMask = exp(-(dx * dx) / max(0.006, localWidth * localWidth));

          return verticalFade * radialMask;
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          float t = uTime * uSpeed;
          vec2 mouseOffset = uMouse * (uDepth * 0.10);
          p += mouseOffset;
          p.y += uScroll * 0.08 * uDepth;

          float srcYWorld = uSourceY - 0.5;
          vec2 mainSrc = vec2(uSourceX * aspect * 0.5, srcYWorld);
          float heightSpan = max(0.18, uHeatHeight * 0.85);

          float dyGlobal = p.y - srcYWorld;
          if (dyGlobal <= -0.02 || dyGlobal >= heightSpan) {
            discard;
          }
          float hNorm = clamp(dyGlobal / max(0.05, heightSpan), 0.0, 1.0);
          // Extinction continue avec la hauteur (l'effet s'efface en s'éloignant de la surface chaude)
          float heightDecay = smoothstep(0.0, 0.06, hNorm) * exp(-hNorm * 2.45) * smoothstep(1.0, 0.30, hNorm);

          // Nappe de surface chaude étendue + colonnes convectives localisées
          float horizonBand = exp(-(p.x - mainSrc.x) * (p.x - mainSrc.x) / max(0.04, 1.25 * uSurfaceSpread * uSurfaceSpread))
            * heightDecay * 0.52;
          float plumes = surfaceHeatEnvelope(p, mainSrc, uPlumeWidth * 0.45, heightSpan, t) * 0.72;

          if (uQualityLevel >= 1) {
            vec2 secA = vec2((uSourceX - 0.50) * aspect * 0.5, srcYWorld - 0.02);
            plumes += surfaceHeatEnvelope(p, secA, uPlumeWidth * 0.36, heightSpan * 0.85, t * 1.10) * (0.40 + 0.25 * uRandomness);
          }
          if (uQualityLevel >= 2) {
            vec2 secB = vec2((uSourceX + 0.54) * aspect * 0.5, srcYWorld + 0.015);
            plumes += surfaceHeatEnvelope(p, secB, uPlumeWidth * 0.34, heightSpan * 0.80, t * 0.94) * (0.38 + 0.25 * uRandomness);
          }

          float env = clamp(horizonBand + plumes, 0.0, 1.0);
          if (env <= 0.004) {
            discard;
          }

          float blurR = 0.010 * max(0.15, uBlurSoftness);
          vec3 baseTint = uUseCustomColor ? uTintColor : uPaletteAccent;
          // Couleur d'air miragé très désaturée (jamais de nappe orange vive artificielle)
          vec3 mirageLight = mix(vec3(0.97, 0.95, 0.91), baseTint, 0.16);
          vec3 mirageShadow = mix(vec3(0.18, 0.15, 0.13), baseTint * 0.35, 0.22);

          float refractionVal = 0.0;
          float blurHaze = 0.0;
          vec3 rgbShift = vec3(0.0);

          if (uQualityLevel >= 2) {
            // === PALIER HIGH : Gradient réfractif adouci (léger flou 3 taps) + dispersion RVB subtile ===
            float nL = thermalWaveField(p - vec2(blurR, 0.0), hNorm, t);
            float nC = thermalWaveField(p, hNorm, t);
            float nR = thermalWaveField(p + vec2(blurR, 0.0), hNorm, t);
            float nU = thermalWaveField(p + vec2(0.0, blurR * 0.8), hNorm, t);

            // Lissage multi-échantillons pour l'aspect légèrement flouté de la brume de chaleur
            float blurredField = (nL + nC * 2.0 + nR + nU) * 0.20;
            float slopeX = (nR - nL) / max(0.002, 2.0 * blurR);
            // Schlieren bipolaire doux : crêtes légèrement claires, creux subtilement ombrés
            refractionVal = clamp(slopeX * 0.11 + blurredField * 0.35, -1.0, 1.0);
            blurHaze = (0.45 + 0.35 * smoothstep(-0.2, 0.6, blurredField)) * uBlurSoftness;

            float chroma = uChromaticAberration * 0.45 * heightDecay * uIntensity;
            float rWave = thermalWaveField(p + vec2(chroma, 0.0), hNorm, t);
            float bWave = thermalWaveField(p - vec2(chroma, 0.0), hNorm, t);
            rgbShift = vec3(rWave - nC, 0.0, bWave - nC) * 0.35;

          } else if (uQualityLevel >= 1) {
            // === PALIER MEDIUM : Gradient réfractif adouci (2 taps) + léger flou ===
            float nC = thermalWaveField(p, hNorm, t);
            float nR = thermalWaveField(p + vec2(blurR, 0.0), hNorm, t);
            float blurredField = (nC + nR) * 0.5;
            float slopeX = (nR - nC) / max(0.002, blurR);
            refractionVal = clamp(slopeX * 0.10 + blurredField * 0.32, -1.0, 1.0);
            blurHaze = (0.42 + 0.30 * smoothstep(-0.2, 0.6, blurredField)) * uBlurSoftness;

          } else {
            // === PALIER LOW : Ondes trigonométriques verticales haute fréquence au sol s'effaçant en hauteur ===
            float freqScale = mix(2.0, 0.65, hNorm);
            float lowWave = sin(p.x * 6.5 * freqScale + p.y * 2.5 - t * 2.0);
            float sway = lowWave * (0.03 + 0.08 * hNorm);
            float highWave = sin((p.x + sway) * 24.0 * uDensity * freqScale + p.y * 5.0 * uDensity - t * 4.4);
            refractionVal = (highWave * 0.62 + lowWave * 0.38) * 0.72;
            blurHaze = 0.38 * uBlurSoftness;
          }

          // Réfraction bipolaire : positif -> reflet clair d'air miragé, négatif -> légère ombre de déviation
          float brightMask = smoothstep(0.05, 0.85, refractionVal);
          float darkMask = smoothstep(0.05, 0.85, -refractionVal);

          vec3 outColor = mix(mirageLight, mirageShadow, darkMask * 0.65);
          outColor += rgbShift * 0.25;
          // Légère teinte chaude diffusive du voile flouté près de la surface chaude
          outColor = mix(outColor, mirageLight, clamp(blurHaze * 0.45, 0.0, 0.75));

          // Amplitude volontairement faible pour un réalisme optique discret
          float signalStrength = (brightMask * 0.62 + darkMask * 0.38 + blurHaze * 0.32) * env * heightDecay;
          float alpha = clamp(signalStrength * (uIntensity * 0.18), 0.0, 0.20);
          if (alpha <= 0.003) {
            discard;
          }

          gl_FragColor = vec4(outColor, alpha);
        }
      `,
      transparent: true,
      blending: THREE.NormalBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -8 // Entre les lumières (-10) et les overlays
    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<HeatDistortionProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.tintColor !== undefined) {
      this.tintColorVec.set(newProps.tintColor)
      this.material.uniforms.uTintColor.value = this.tintColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.heatHeight !== undefined)
      this.material.uniforms.uHeatHeight.value = newProps.heatHeight
    if (newProps.chromaticAberration !== undefined)
      this.material.uniforms.uChromaticAberration.value = newProps.chromaticAberration
    if (newProps.sourceX !== undefined) this.material.uniforms.uSourceX.value = newProps.sourceX
    if (newProps.sourceY !== undefined) this.material.uniforms.uSourceY.value = newProps.sourceY
    if (newProps.plumeWidth !== undefined)
      this.material.uniforms.uPlumeWidth.value = newProps.plumeWidth
    if (newProps.blurSoftness !== undefined)
      this.material.uniforms.uBlurSoftness.value = newProps.blurSoftness
    if (newProps.surfaceSpread !== undefined)
      this.material.uniforms.uSurfaceSpread.value = newProps.surfaceSpread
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

export const HeatDistortionDefinition: IBrickDefinition<HeatDistortionProps> = {
  type: 'heat_distortion',
  category: 'atmosphere',
  create: (id, props, context) => new HeatDistortionInstance(id, props, context),
}

BrickRegistry.register(HeatDistortionDefinition)
