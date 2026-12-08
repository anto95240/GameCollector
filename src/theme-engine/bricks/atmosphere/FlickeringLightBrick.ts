/**
 * src/theme-engine/bricks/atmosphere/FlickeringLightBrick.ts
 *
 * Brique d'ambiance Atmosphérique (Couche 4 : Atmosphere).
 * Lumière vacillante organique et réaliste :
 * - Spectre multi-fréquences incommensurables avec baisses occasionnelles imprévisibles
 * - Signatures distinctes par type de source : 0 = torche vivante, 1 = néon qui grésille, 2 = bougie calme
 * - Variation physique de température de couleur couplée à l'intensité instantanée
 * - Convection thermique ascendante et déformation douce du halo
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Lumière Vacillante.
 */
export interface FlickeringLightProps {
  /** Teinte principale du foyer lumineux (défaut #f97316 orange feu ou uPalettePrimary). */
  lightColor?: string
  /** Teinte secondaire / halo diffus (défaut #ea580c ambre ou uPaletteAccent). */
  secondaryColor?: string
  /** Rayon d'action et portée du halo lumineux (0.3 à 2.0, défaut 1.0). */
  density?: number
  /** Vitesse / fréquence moyenne de vacillement (0.0 à 1.0, défaut 0.35). */
  speed?: number
  /** Profondeur et sensibilité de la lumière à la parallaxe souris (0.0 à 1.0, défaut 0.3). */
  depth?: number
  /** Radiance et éclat lumineux maximal (0.2 à 2.5, défaut 1.1). */
  intensity?: number
  /** Instabilité, micro-souffles de vent et sauts stochastiques (0.0 à 1.0, défaut 0.5). */
  randomness?: number
  /** Position horizontale X du foyer normalisée (-1.0 à 1.0, défaut 0.0). */
  lightX?: number
  /** Position verticale Y du foyer normalisée (-1.0 à 1.0, défaut -0.1). */
  lightY?: number
  /** Type de vacillement : 0 = torche/feu vivant, 1 = néon qui grésille, 2 = flamme de bougie (défaut 0). */
  flickerType?: number
  /** Amplitude de variation de température de couleur selon le vacillement (0.0 à 1.5, défaut 0.75). */
  colorTempShift?: number
}

export class FlickeringLightInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'flickering_light'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: FlickeringLightProps
  private lightColorVec: THREE.Color
  private secondaryColorVec: THREE.Color

  constructor(id: string, props: FlickeringLightProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.lightColorVec = new THREE.Color(props.lightColor ?? '#f97316')
    this.secondaryColorVec = new THREE.Color(props.secondaryColor ?? '#ea580c')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 0.35
    const depth = props.depth ?? 0.3
    const intensity = props.intensity ?? 1.1
    const randomness = props.randomness ?? 0.5
    const lightX = props.lightX ?? 0.0
    const lightY = props.lightY ?? 0.05
    const flickerType = props.flickerType ?? 0
    const colorTempShift = props.colorTempShift ?? 0.75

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
        uLightColor: { value: this.lightColorVec },
        uSecondaryColor: { value: this.secondaryColorVec },
        uUseCustomColors: {
          value: Boolean(props.lightColor || props.secondaryColor),
        },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uLightX: { value: lightX },
        uLightY: { value: lightY },
        uFlickerType: { value: flickerType },
        uColorTempShift: { value: colorTempShift },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.980, 1.0);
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
        uniform vec3 uLightColor;
        uniform vec3 uSecondaryColor;
        uniform bool uUseCustomColors;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uLightX;
        uniform float uLightY;
        uniform int uFlickerType;
        uniform float uColorTempShift;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Calcule le vacillement multi-fréquences avec baisses occasionnelles selon la source
        float computeFlicker(float t) {
          float baseFlicker = 1.0;

          if (uFlickerType == 1) {
            // Type 1 : Néon qui grésille (ballast 50/60 Hz + rafales de ratés groupés)
            float ballastHum = snoise(vec2(t * 28.0, 2.1)) * 0.045 + snoise(vec2(t * 53.0, 6.7)) * 0.025;
            // Fenêtres irrégulières où le néon hésite et grésille en rafale
            float sputterGate = smoothstep(0.28, 0.62, snoise(vec2(t * 0.72, 19.4)));
            float rapidDrop = smoothstep(0.18, 0.68, snoise(vec2(t * 17.5, 4.3)));
            float arcSpike = smoothstep(0.66, 0.90, snoise(vec2(t * 24.0, 31.1)));
            float dropAmount = sputterGate * rapidDrop * (0.45 + 0.42 * uRandomness);
            float spikeAmount = sputterGate * arcSpike * (0.28 + 0.25 * uRandomness);
            baseFlicker = 0.96 + ballastHum - dropAmount + spikeAmount;

          } else if (uFlickerType == 2) {
            // Type 2 : Flamme de bougie (lente, calme, légers frémissements + rares courants d'air)
            float slowSwell = snoise(vec2(t * 0.95, 1.3)) * 0.065;
            float gentleLick = snoise(vec2(t * 2.65, 7.9)) * 0.045;
            float microFlutter = snoise(vec2(t * 6.4, 15.2)) * (0.025 + 0.045 * uRandomness);
            // Baisse occasionnelle quand un léger courant d'air fait plier la flamme
            float draftGate = smoothstep(0.52, 0.86, snoise(vec2(t * 0.48, 31.7)));
            float draftDip = draftGate * (0.20 + 0.24 * uRandomness)
              * (0.65 + 0.35 * snoise(vec2(t * 7.8, 3.1)));
            baseFlicker = 1.0 + slowSwell + gentleLick + microFlutter - draftDip;

          } else {
            // Type 0 : Torche / foyer vivant (4 fréquences incommensurables + rafales avec baisses)
            float f1 = snoise(vec2(t * 1.9, 0.7)) * 0.14;
            float f2 = snoise(vec2(t * 4.7, 5.2)) * 0.11;
            float f3 = snoise(vec2(t * 11.3, 12.8)) * (0.06 + 0.10 * uRandomness);
            float f4 = snoise(vec2(t * 22.9, 24.4)) * (0.03 + 0.06 * uRandomness);
            // Sursauts et baisses occasionnelles par rafale de vent
            float windGate = smoothstep(0.38, 0.78, snoise(vec2(t * 0.62, 7.1)));
            float windDrop = windGate * (0.26 + 0.30 * uRandomness)
              * (0.55 + 0.45 * snoise(vec2(t * 6.5, 18.3)));
            float flareSurge = pow(max(0.0, snoise(vec2(t * 3.1, 41.2))), 2.2) * (0.18 + 0.16 * uRandomness);
            baseFlicker = 1.0 + f1 + f2 + f3 + f4 - windDrop + flareSurge;
          }

          return clamp(baseFlicker, 0.14, 1.55);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          float t = uTime * uSpeed;

          // Position du foyer lumineux avec parallaxe dynamique
          vec2 lightCenter = vec2(uLightX * aspect * 0.5, uLightY * 0.5);
          lightCenter += uMouse * (uDepth * 0.16);
          lightCenter.y += uScroll * 0.08 * uDepth;

          float flicker = computeFlicker(t);

          // Balancement latéral subtil de la flamme (torche / bougie) lors des courants d'air
          if (uFlickerType != 1) {
            float swayAmt = (uFlickerType == 2 ? 0.014 : 0.022) * uRandomness;
            lightCenter.x += snoise(vec2(t * 1.45, 9.8)) * swayAmt;
          }

          vec2 dP = p - lightCenter;

          // Déformation par convection thermique ascendante (plus marquée sur torche et bougie)
          float convFactor = uFlickerType == 1 ? 0.08 : (uFlickerType == 2 ? 0.28 : 0.40);
          float upwardConvection = max(0.0, dP.y) * convFactor;
          dP.x += snoise(vec2(dP.y * 3.2, t * 1.6)) * (upwardConvection * (0.35 + 0.45 * uRandomness));
          if (uFlickerType != 1) {
            // Léger étirement vertical en goutte de flamme vers le haut
            dP.y *= dP.y > 0.0 ? 0.80 : 1.12;
          }

          float dist = length(dP);

          // La portée spatiale respire doucement sans s'effondrer lors des baisses ponctuelles
          float radius = max(0.14, 0.55 * uDensity * mix(0.86, 1.08, clamp(flicker * 0.72, 0.0, 1.2)));
          float halo = 0.0;

          if (uQualityLevel >= 2) {
            // === PALIER HIGH : Halo avec volutes de convection et profil inverse-carré doux ===
            float smokeNoise = snoise(vec2(p * 3.8 - vec2(0.0, t * 0.75))) * (uRandomness * 0.11);
            float distMod = max(0.0, dist + smokeNoise * smoothstep(0.08, 0.55, dist));

            float core = exp(-distMod * 7.2 / radius) * 1.65;
            float outer = exp(-distMod * 2.5 / radius) * 0.62;
            halo = core + outer;

          } else if (uQualityLevel >= 1) {
            // === PALIER MEDIUM : Double profil exponentiel doux ===
            float core = exp(-dist * 6.4 / radius) * 1.48;
            float outer = exp(-dist * 2.4 / radius) * 0.54;
            halo = core + outer;

          } else {
            // === PALIER LOW : Profil exponentiel direct (0 bruit spatial) ===
            halo = exp(-dist * 3.2 / radius) * 1.32;
          }

          float finalGlow = clamp(halo * uIntensity * flicker, 0.0, 2.0);

          if (finalGlow <= 0.004) {
            discard;
          }

          vec3 colCore = uUseCustomColors ? uLightColor : uPalettePrimary;
          vec3 colOuter = uUseCustomColors ? uSecondaryColor : uPaletteAccent;

          float coreMix = smoothstep(0.55, 0.0, dist / radius);
          vec3 col = mix(colOuter, colCore, coreMix);

          // Variation physique de température de couleur liée au vacillement
          float tempDelta = (flicker - 1.0) * uColorTempShift;
          if (uFlickerType == 1) {
            // Néon : creux de tension -> plus froid/pâle ; arc électrique -> blanc-bleu vif
            vec3 coldDischarge = col * vec3(0.74, 0.86, 1.18);
            vec3 hotArc = mix(col, vec3(0.92, 0.97, 1.0), 0.72);
            col = mix(col, coldDischarge, clamp(-tempDelta * 1.4, 0.0, 0.85));
            col = mix(col, hotArc, clamp(coreMix * 0.42 + max(0.0, tempDelta) * 1.1, 0.0, 0.90));
          } else {
            // Flamme (torche / bougie) : baisse -> braise rouge-orangée ; sursaut -> blanc-or incandescent
            vec3 cooledEmber = mix(colOuter, vec3(0.88, 0.20, 0.04), 0.55);
            vec3 whiteHot = vec3(1.0, 0.95, 0.82);
            col = mix(col, cooledEmber, clamp(-tempDelta * 1.35, 0.0, 0.82));
            col = mix(col, whiteHot, clamp(coreMix * (0.48 + max(0.0, tempDelta) * 0.75) * flicker, 0.0, 0.92));
          }

          vec3 finalRgb = col * finalGlow;

          gl_FragColor = vec4(finalRgb, clamp(finalGlow * 0.82, 0.0, 1.0));
        }
      `,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -10 // Au-dessus de la brume (-15) et des god rays (-12)
    this.scene.add(this.mesh)
  }

  public init(): void {}
  public update(): void {}

  public updateProps(newProps: Partial<FlickeringLightProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.lightColor !== undefined) {
      this.lightColorVec.set(newProps.lightColor)
      this.material.uniforms.uLightColor.value = this.lightColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.secondaryColor !== undefined) {
      this.secondaryColorVec.set(newProps.secondaryColor)
      this.material.uniforms.uSecondaryColor.value = this.secondaryColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.lightX !== undefined) this.material.uniforms.uLightX.value = newProps.lightX
    if (newProps.lightY !== undefined) this.material.uniforms.uLightY.value = newProps.lightY
    if (newProps.flickerType !== undefined)
      this.material.uniforms.uFlickerType.value = newProps.flickerType
    if (newProps.colorTempShift !== undefined)
      this.material.uniforms.uColorTempShift.value = newProps.colorTempShift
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

export const FlickeringLightDefinition: IBrickDefinition<FlickeringLightProps> = {
  type: 'flickering_light',
  category: 'atmosphere',
  create: (id, props, context) => new FlickeringLightInstance(id, props, context),
}

BrickRegistry.register(FlickeringLightDefinition)
