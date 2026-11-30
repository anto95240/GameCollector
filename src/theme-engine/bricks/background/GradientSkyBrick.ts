/**
 * src/theme-engine/bricks/background/GradientSkyBrick.ts
 *
 * Brique de fond plein écran (Couche 1 : Background).
 * Ciel dégradé atmosphérique réaliste inspiré de la diffusion Rayleigh/Mie :
 * zénith plus sombre et bleuté, horizon plus clair et légèrement plus chaud,
 * halo discret de soleil ou de lune, étoiles fines s'effaçant près de l'horizon
 * et tramage IGN anti-banding sur tous les paliers (HIGH, MEDIUM, LOW).
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Ciel Dégradé.
 */
export interface GradientSkyProps {
  /** Couleur au zénith (haut du ciel). Si absent, utilise uPaletteSecondary. */
  topColor?: string
  /** Couleur au nadir/sol (bas du ciel). Si absent, utilise uPalettePrimary. */
  bottomColor?: string
  /** Couleur de la lueur d'horizon. Si absent, utilise uPaletteAccent. */
  horizonColor?: string
  /** Courbure et densité du dégradé (0.5 à 2.5, défaut 1.0). */
  density?: number
  /** Vitesse de dérive et de pulsation atmosphérique (défaut 0.2). */
  speed?: number
  /** Profondeur et réactivité à la parallaxe de la caméra (défaut 0.1). */
  depth?: number
  /** Intensité lumineuse et contraste général (défaut 1.0). */
  intensity?: number
  /** Facteur d'aléatoire et de turbulence organique (0.0 à 1.0, défaut 0.15). */
  randomness?: number
  /** Échelle du bruit de fond (défaut 1.2). */
  noiseScale?: number
  /** Intensité du halo atmosphérique discret de soleil ou de lune (0.0 à 1.5, défaut 0.55). */
  celestialIntensity?: number
  /** Visibilité des étoiles dans le haut du ciel sombre (0.0 à 1.5, défaut 0.65). */
  starIntensity?: number
}

export class GradientSkyInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'gradient_sky'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: GradientSkyProps
  private topColorVec: THREE.Color
  private bottomColorVec: THREE.Color
  private horizonColorVec: THREE.Color

  constructor(id: string, props: GradientSkyProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.topColorVec = new THREE.Color(props.topColor ?? '#0f172a')
    this.bottomColorVec = new THREE.Color(props.bottomColor ?? '#001428')
    this.horizonColorVec = new THREE.Color(props.horizonColor ?? '#00f0ff')

    const speed = props.speed ?? 0.2
    const density = props.density ?? 1.0
    const depth = props.depth ?? 0.1
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.15
    const noiseScale = props.noiseScale ?? 1.2
    const celestialIntensity = props.celestialIntensity ?? 0.55
    const starIntensity = props.starIntensity ?? 0.65

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteSecondary: context.sharedUniforms.uPaletteSecondary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uTopColor: { value: this.topColorVec },
        uBottomColor: { value: this.bottomColorVec },
        uHorizonColor: { value: this.horizonColorVec },
        uUseCustomColors: {
          value: Boolean(props.topColor || props.bottomColor || props.horizonColor),
        },
        uSpeed: { value: speed },
        uDensity: { value: density },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uNoiseScale: { value: noiseScale },
        uCelestialIntensity: { value: celestialIntensity },
        uStarIntensity: { value: starIntensity },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9999, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteSecondary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uTopColor;
        uniform vec3 uBottomColor;
        uniform vec3 uHorizonColor;
        uniform bool uUseCustomColors;
        uniform float uSpeed;
        uniform float uDensity;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uNoiseScale;
        uniform float uCelestialIntensity;
        uniform float uStarIntensity;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Tramage triangulaire IGN (Interleaved Gradient Noise) anti-banding haute qualité
        float triangularDither(vec2 fragCoord) {
          vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
          float n1 = fract(magic.z * fract(dot(fragCoord, magic.xy)));
          float n2 = fract(magic.z * fract(dot(fragCoord + vec2(5.588238, 13.7191), magic.xy)));
          return (n1 + n2 - 1.0);
        }

        // Étoiles fines de haute altitude
        vec3 skyStarLayer(vec2 coord, float scale, float cut, float time) {
          vec2 gv = coord * scale;
          vec2 id = floor(gv);
          vec2 f = fract(gv) - 0.5;

          vec2 rnd = hash22(id);
          if (rnd.x < cut) return vec3(0.0);

          vec2 offset = (hash22(id + vec2(23.1, 51.7)) - 0.5) * 0.72;
          float d = length(f - offset);

          float radius = mix(0.032, 0.088, rnd.y * rnd.y);
          float core = exp(-(d * d) / max(radius * radius * 0.36, 0.0002));

          float twinkle = 0.76 + 0.24 * sin(time * (0.7 + rnd.y * 2.1) + rnd.x * 62.83);
          float mag = mix(0.24, 1.0, pow(rnd.y, 2.3)) * twinkle;

          vec3 tint = mix(vec3(0.78, 0.87, 1.0), vec3(1.0, 0.93, 0.82), hash12(id + vec2(7.3, 19.1)));
          return tint * (core * mag);
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float t = uTime * uSpeed;

          // Influence amortie de la souris (nulle par défaut via ThemeEngine)
          vec2 mouseOffset = uMouse * (uDepth * 0.12);
          vec2 p = vec2(uv.x * aspect, uv.y) + mouseOffset;

          // Voile atmosphérique subtil en altitude (aucune vague néon artificielle)
          float airglowNoise = 0.0;
          if (uQualityLevel >= 1) {
            float n1 = snoise(p * (uNoiseScale * 0.85) + vec2(t * 0.025, t * 0.012));
            airglowNoise = n1 * (uRandomness * 0.06);

            if (uQualityLevel >= 2) {
              float n2 = snoise(p * (uNoiseScale * 1.9) - vec2(t * 0.02, t * 0.035));
              airglowNoise += n2 * (uRandomness * 0.025);
            }
          }

          float elev = clamp(uv.y, 0.0, 1.0);
          float densityClamped = clamp(uDensity, 0.4, 2.5);

          vec3 colTop = uUseCustomColors ? uTopColor : uPaletteSecondary;
          vec3 colBottom = uUseCustomColors ? uBottomColor : uPalettePrimary;
          vec3 colHorizon = uUseCustomColors ? uHorizonColor : uPaletteAccent;

          // Physique du ciel réel :
          // 1) Zénith plus sombre et plus bleu
          vec3 zenithCol = colTop * vec3(0.68, 0.80, 1.08);
          // 2) Bande intermédiaire naturelle entre bas du ciel et zénith
          vec3 midSkyCol = mix(colBottom * 1.15 + vec3(0.02, 0.04, 0.07), colTop * vec3(0.92, 0.98, 1.08), 0.55);

          // 3) Horizon plus clair et plus chaud (adoucissement des teintes trop saturées)
          float horLuma = dot(colHorizon, vec3(0.299, 0.587, 0.114));
          vec3 mutedHorizon = mix(colHorizon, vec3(horLuma), 0.36);
          vec3 warmHorizonBase = mix(
            midSkyCol * 1.25 + vec3(0.11, 0.12, 0.14),
            mutedHorizon * 0.52 + vec3(0.28, 0.23, 0.18),
            0.52
          );
          vec3 warmGlowEdge = mix(warmHorizonBase, vec3(0.62, 0.56, 0.49), 0.24);

          // Courbe verticale Rayleigh continue (du bas vers le zénith)
          float zenithCurve = pow(clamp(elev + airglowNoise * 0.35, 0.0, 1.0), 0.68 * densityClamped);
          vec3 col = mix(midSkyCol, zenithCol, smoothstep(0.0, 1.0, zenithCurve));

          // Diffusion atmosphérique continue à l'horizon (exponentielle douce depuis uv.y = 0)
          float scatterBroad = exp(-elev * (2.2 + 1.0 * densityClamped));
          float scatterLow = exp(-elev * (5.6 + 1.8 * densityClamped));
          col = mix(col, warmHorizonBase, clamp(scatterBroad * 0.64, 0.0, 0.78));
          col = mix(col, warmGlowEdge, clamp(scatterLow * 0.42, 0.0, 0.52));

          // Légère respiration atmosphérique en haute altitude
          col += col * (airglowNoise * 0.35);

          // Halo discret de soleil ou de lune (diffusion Mie réaliste)
          vec2 celestialPos = vec2(aspect * 0.73, 0.69) + mouseOffset * 0.6;
          float dCel = length(p - celestialPos);

          float skyBright = dot(colTop, vec3(0.299, 0.587, 0.114));
          // Lune crème-argentée sur ciel nocturne/crépusculaire, soleil doré doux sur ciel clair
          vec3 moonTint = vec3(0.84, 0.89, 0.98);
          vec3 sunTint = vec3(1.0, 0.92, 0.78);
          vec3 celestialTint = mix(moonTint, sunTint, smoothstep(0.18, 0.55, skyBright));

          float breathe = 0.96 + 0.04 * sin(t * 0.6);
          float mieWide = exp(-dCel * 2.3) * 0.11;
          float mieCorona = exp(-dCel * 8.2) * 0.18;
          float softDisc = smoothstep(0.032, 0.008, dCel) * 0.26 + exp(-dCel * 36.0) * 0.18;
          float celStrength = clamp(uCelestialIntensity, 0.0, 1.5) * breathe;

          col += celestialTint * ((mieWide + mieCorona + softDisc) * celStrength);

          // Légère lueur d'azimut à l'horizon sous l'astre
          float azimuthGlow = exp(-abs(p.x - celestialPos.x) * 1.15) * scatterLow;
          col += mix(celestialTint, vec3(0.95, 0.78, 0.60), 0.45) * (azimuthGlow * 0.14 * celStrength);

          // Étoiles fines dans le haut du ciel sombre, disparaissant progressivement près de l'horizon
          float nightFactor = smoothstep(0.56, 0.14, skyBright);
          float starAmt = clamp(uStarIntensity, 0.0, 1.5) * nightFactor;
          if (starAmt > 0.01) {
            float horizonExtinction = smoothstep(0.18, 0.68, elev);
            float haloMask = smoothstep(0.05, 0.26, dCel);
            vec3 stars = skyStarLayer(p, 82.0, 0.89, uTime) * 0.88;
            if (uQualityLevel >= 2) {
              stars += skyStarLayer(p + vec2(4.3, 2.1), 165.0, 0.905, uTime * 0.82) * 0.48;
            }
            col += stars * (horizonExtinction * haloMask * starAmt);
          }

          // Modulation d'intensité globale avec protection contre la surexposition
          col *= clamp(uIntensity, 0.2, 2.0);
          col = col / (1.0 + max(col - 0.82, 0.0) * 0.35);

          // Tramage triangulaire anti-banding actif sur HIGH, MEDIUM et LOW
          col += triangularDither(gl_FragCoord.xy) / 255.0;

          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
        }
      `,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.renderOrder = -100
    this.scene.add(this.mesh)
  }

  public init(): void {}

  public update(): void {}

  public updateProps(newProps: Partial<GradientSkyProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.topColor !== undefined) {
      this.topColorVec.set(newProps.topColor)
      this.material.uniforms.uTopColor.value = this.topColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.bottomColor !== undefined) {
      this.bottomColorVec.set(newProps.bottomColor)
      this.material.uniforms.uBottomColor.value = this.bottomColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.horizonColor !== undefined) {
      this.horizonColorVec.set(newProps.horizonColor)
      this.material.uniforms.uHorizonColor.value = this.horizonColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.noiseScale !== undefined)
      this.material.uniforms.uNoiseScale.value = newProps.noiseScale
    if (newProps.celestialIntensity !== undefined)
      this.material.uniforms.uCelestialIntensity.value = newProps.celestialIntensity
    if (newProps.starIntensity !== undefined)
      this.material.uniforms.uStarIntensity.value = newProps.starIntensity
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

export const GradientSkyDefinition: IBrickDefinition<GradientSkyProps> = {
  type: 'gradient_sky',
  category: 'background',
  create: (id, props, context) => new GradientSkyInstance(id, props, context),
}

BrickRegistry.register(GradientSkyDefinition)
