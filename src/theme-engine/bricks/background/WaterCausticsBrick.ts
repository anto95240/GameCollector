/**
 * src/theme-engine/bricks/background/WaterCausticsBrick.ts
 *
 * Brique de fond Eau & Caustiques Sous-Marines (Couche 1 : Background).
 * Simulation réaliste du réseau de filaments lumineux réfractés par interférence lente
 * de vagues de surface, avec atténuation et adoucissement en profondeur, teintes bleu-vert
 * naturelles (jamais néon), lueur zénithale diffuse et dispersion optique subtile en HIGH.
 * Adaptation aux paliers HIGH (double interférence + dispersion optique), MEDIUM et LOW.
 */

import * as THREE from 'three'

import { GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour Eau & Caustiques.
 */
export interface WaterCausticsProps {
  /** Teinte de l'eau profonde (défaut #021a2f ou uPaletteSecondary). */
  waterColor?: string
  /** Teinte des filaments de lumière réfractée (défaut #38bdf8 ou uPalettePrimary). */
  causticColor?: string
  /** Finesse de la maille et compacité (défaut 1.0). */
  density?: number
  /** Vitesse de clapotis et d'ondulation aquatique (défaut 0.25). */
  speed?: number
  /** Profondeur d'immersion et sensibilité à la parallaxe (défaut 0.2). */
  depth?: number
  /** Netteté et contraste des arcs caustiques (défaut 1.2). */
  intensity?: number
  /** Facteur de turbulence liquide (défaut 0.35). */
  randomness?: number
  /** Échelle spatiale du maillage caustique (défaut 3.5). */
  causticScale?: number
}

export class WaterCausticsInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'water_caustics'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: WaterCausticsProps
  private waterColorVec: THREE.Color
  private causticColorVec: THREE.Color

  constructor(id: string, props: WaterCausticsProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.waterColorVec = new THREE.Color(props.waterColor ?? '#021a2f')
    this.causticColorVec = new THREE.Color(props.causticColor ?? '#38bdf8')

    const speed = props.speed ?? 0.25
    const density = props.density ?? 1.0
    const depth = props.depth ?? 0.2
    const intensity = props.intensity ?? 1.2
    const randomness = props.randomness ?? 0.35
    const causticScale = props.causticScale ?? 3.5

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteSecondary: context.sharedUniforms.uPaletteSecondary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uWaterColor: { value: this.waterColorVec },
        uCausticColor: { value: this.causticColorVec },
        uUseCustomColors: {
          value: Boolean(props.waterColor || props.causticColor),
        },
        uSpeed: { value: speed },
        uDensity: { value: density },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uCausticScale: { value: causticScale },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9995, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteSecondary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uWaterColor;
        uniform vec3 uCausticColor;
        uniform bool uUseCustomColors;
        uniform float uSpeed;
        uniform float uDensity;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uCausticScale;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}

        // Tramage IGN (Interleaved Gradient Noise) anti-banding
        float ignDither(vec2 fragCoord) {
          vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
          return fract(magic.z * fract(dot(fragCoord, magic.xy))) - 0.5;
        }

        // Réseau de filaments caustiques par interférence lente d'ondes de surface
        // (aucun polygone Voronoi rigide, aucune singularité / division par zéro)
        float waveCausticField(vec2 p, float t, int iterations) {
          vec2 i = p;
          float accum = 0.0;
          const float k = 1.28;

          for (int n = 0; n < 5; n++) {
            if (n >= iterations) break;
            float fn = float(n + 1);
            // Déphasages non-commensurables pour une ondulation organique sans boucle visible
            float tt = t * (1.0 - (2.35 / (fn + 0.35)));
            i = p + vec2(
              cos(tt - i.x) + sin(tt + i.y),
              sin(tt - i.y) + cos(tt + i.x)
            );
            float sx = abs(sin(i.x + tt));
            float cy = abs(cos(i.y + tt));
            float term = (sx * cy) / (k * sqrt(sx * sx + cy * cy + 0.0001));
            accum += term;
          }

          float c = accum / float(iterations) + 0.19;
          return clamp(1.16 - pow(max(c, 0.0001), 1.38), 0.0, 1.35);
        }

        // Convertit le champ d'interférence en filaments fins et doux selon la profondeur
        float shapeFilaments(float ridge, float depthFactor) {
          float sharp = pow(smoothstep(0.54, 1.06, ridge), 2.5);
          float softHalo = pow(smoothstep(0.42, 1.02, ridge), 1.8) * 0.32;
          // Plus net près de la surface, plus diffus dans les profondeurs
          float sharpnessMix = mix(0.35, 1.0, depthFactor);
          return sharp * sharpnessMix + softHalo * (1.0 - 0.35 * depthFactor);
        }

        // Échantillonnage double-couche d'interférence de vagues croisées
        float sampleCaustics(vec2 p, float t, float depthFactor, int quality) {
          // Houle lente qui déforme doucement le réseau lumineux
          vec2 swell = vec2(
            snoise(p * 0.24 + vec2(t * 0.09, -t * 0.06)),
            snoise(p * 0.24 + vec2(-t * 0.07, t * 0.08) + vec2(11.3, 4.7))
          ) * (0.45 + uRandomness * 0.75);

          // Rotation légère pour casser toute symétrie orthogonale
          mat2 rotA = mat2(0.955, 0.295, -0.295, 0.955);
          vec2 pA = rotA * (p + swell) + vec2(t * 0.14, -t * 0.08);

          int primaryIter = quality >= 2 ? 5 : (quality == 1 ? 4 : 3);
          float rA = waveCausticField(pA, t * 0.48, primaryIter);
          float fA = shapeFilaments(rA, depthFactor);

          if (quality == 0) {
            return fA * 0.92;
          }

          // Second train d'ondes croisé à échelle plus fine et vitesse distincte
          mat2 rotB = mat2(0.79, -0.61, 0.61, 0.79);
          vec2 pB = rotB * (p * 1.38 - swell * 0.65) + vec2(-t * 0.11, t * 0.13) + vec2(3.7, 8.1);
          float rB = waveCausticField(pB, t * 0.36 + 1.9, 3);
          float fB = shapeFilaments(rB, depthFactor);

          // Interférence constructive douce : filaments fins et noeuds lumineux fluides
          float combined = fA * 0.64 + fB * 0.38 + (fA * fB) * 0.65;
          return clamp(combined, 0.0, 1.35);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);

          // Légère perspective aquatique : maillage un peu plus serré vers la surface
          float depthFactor = clamp(uv.y, 0.0, 1.0);
          float perspY = uv.y * (1.0 + 0.28 * depthFactor);
          vec2 p = vec2(uv.x * aspect, perspY) * (uCausticScale * 1.45 * uDensity);

          // Parallaxe sous-marine (nulle par défaut car uMouse = 0 lorsque mouseParallaxStrength = 0)
          p += uMouse * (uDepth * 0.25);

          float t = uTime * uSpeed;

          // Couleurs de base issues des props ou de la palette, tirées vers un bleu-vert marin naturel
          vec3 rawWater = uUseCustomColors ? uWaterColor : uPaletteSecondary;
          vec3 rawCaust = uUseCustomColors ? uCausticColor : uPalettePrimary;

          // Neutralisation de toute saturation néon : teintes bleu-vert aquatiques réalistes
          vec3 naturalDeepTeal = vec3(0.015, 0.095, 0.145);
          vec3 naturalShallowTeal = vec3(0.065, 0.265, 0.315);
          vec3 naturalCausticAqua = vec3(0.40, 0.80, 0.78);

          vec3 waterBase = mix(rawWater, naturalDeepTeal, 0.32);
          float caustLuma = dot(rawCaust, vec3(0.299, 0.587, 0.114));
          vec3 softCaust = mix(rawCaust, vec3(caustLuma), 0.18);
          vec3 caustTint = mix(softCaust, naturalCausticAqua, 0.45);

          // Dégradé vertical d'absorption optique sous-marine (rouge absorbé vite -> bleu-vert profond)
          float lightDecay = pow(depthFactor, 1.72);
          float surfaceGlow = pow(depthFactor, 3.2);

          vec3 abyssCol = waterBase * vec3(0.42, 0.50, 0.56);
          vec3 midCol = mix(waterBase * vec3(0.85, 1.08, 1.10), naturalShallowTeal, 0.35);
          vec3 shallowCol = mix(midCol, caustTint * 0.48, 0.34);

          vec3 baseWater = mix(abyssCol, midCol, smoothstep(0.0, 0.62, depthFactor));
          baseWater = mix(baseWater, shallowCol, smoothstep(0.45, 1.0, depthFactor));

          // Doux rais de lumière zénithale diffusant depuis la surface (MEDIUM & HIGH)
          if (uQualityLevel >= 1) {
            float rayCoord = uv.x * aspect * 2.1 - uv.y * 0.55;
            float rayWave = snoise(vec2(rayCoord, t * 0.12)) * 0.5 + 0.5;
            float rayFine = snoise(vec2(rayCoord * 2.3 + 4.1, -t * 0.09)) * 0.5 + 0.5;
            float shafts = pow(clamp(rayWave * 0.65 + rayFine * 0.35, 0.0, 1.0), 2.2);
            baseWater += caustTint * (shafts * surfaceGlow * 0.16 * uIntensity);
          }

          // Échantillonnage des filaments caustiques (dispersion optique discrète en HIGH)
          vec3 causticRgb = vec3(0.0);
          if (uQualityLevel >= 2) {
            float disp = 0.022 * (0.4 + 0.6 * depthFactor);
            float cMain = sampleCaustics(p, t, depthFactor, uQualityLevel);
            float cCool = sampleCaustics(p + vec2(disp, -disp * 0.4), t, depthFactor, 1);
            float cWarm = sampleCaustics(p - vec2(disp, disp * 0.4), t, depthFactor, 1);
            // Légère séparation chromatique réaliste (jamais arc-en-ciel ni néon)
            vec3 spectral = vec3(
              mix(cMain, cWarm, 0.22),
              cMain,
              mix(cMain, cCool, 0.28)
            );
            causticRgb = spectral * caustTint;
          } else {
            float val = sampleCaustics(p, t, depthFactor, uQualityLevel);
            causticRgb = caustTint * val;
          }

          // Forte présence près de la surface, estompement progressif avec la profondeur
          float depthEnvelope = mix(0.015, 0.58, lightDecay);
          causticRgb *= (uIntensity * depthEnvelope);

          // Reflet solaire naturel très doux sur les noeuds de focalisation proches de la surface
          float causticEnergy = dot(causticRgb, vec3(0.3, 0.5, 0.2));
          vec3 specularPeak = vec3(0.84, 0.96, 0.95) * (pow(clamp(causticEnergy, 0.0, 1.0), 1.7) * 0.26 * lightDecay);

          // Composition finale naturelle avec léger tone-mapping anti-saturation néon
          vec3 finalColor = baseWater + causticRgb + specularPeak;
          finalColor = finalColor / (1.0 + finalColor * 0.22);

          // Tramage anti-banding sur tous les paliers
          finalColor += ignDither(gl_FragCoord.xy) / 255.0;

          gl_FragColor = vec4(clamp(finalColor, 0.0, 1.0), 1.0);
        }
      `,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -95
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<WaterCausticsProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.waterColor !== undefined) {
      this.waterColorVec.set(newProps.waterColor)
      this.material.uniforms.uWaterColor.value = this.waterColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.causticColor !== undefined) {
      this.causticColorVec.set(newProps.causticColor)
      this.material.uniforms.uCausticColor.value = this.causticColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.causticScale !== undefined)
      this.material.uniforms.uCausticScale.value = newProps.causticScale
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

export const WaterCausticsDefinition: IBrickDefinition<WaterCausticsProps> = {
  type: 'water_caustics',
  category: 'background',
  create: (id, props, context) => new WaterCausticsInstance(id, props, context),
}

BrickRegistry.register(WaterCausticsDefinition)
