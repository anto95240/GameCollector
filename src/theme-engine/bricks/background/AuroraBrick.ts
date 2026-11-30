/**
 * src/theme-engine/bricks/background/AuroraBrick.ts
 *
 * Brique de fond Aurore Boréale / Polaire (Couche 1 : Background).
 * Rideaux de plasma plissés et ondulants composés de rayons verticaux de hauteurs inégales,
 * dégradé spectral continu (vert oxygène à la base vers rouge/violet en haute altitude sans palier),
 * pulsations lumineuses organiques et ciel étoilé visible par transparence à travers les voiles.
 * Adaptation aux paliers HIGH (3 rideaux + rayons fins + 2 couches d'étoiles), MEDIUM (2 rideaux) et LOW (1 rideau).
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour l'Aurore Boréale.
 */
export interface AuroraProps {
  /** Couleur au sommet des rideaux d'aurore (défaut #a855f7 ou uPaletteAccent). */
  topColor?: string
  /** Couleur à la base ionisée des rideaux (défaut #10b981 ou uPalettePrimary). */
  bottomColor?: string
  /** Densité et nombre de draperies célestes (0.2 à 1.5, défaut 0.65). */
  density?: number
  /** Vitesse de propagation des ondes plasmatiques (défaut 0.22). */
  speed?: number
  /** Altitude et décalage parallaxe avec la souris (défaut 0.25). */
  depth?: number
  /** Émission lumineuse et radiance globale (défaut 1.2). */
  intensity?: number
  /** Irrégularité et turbulence du vent solaire (défaut 0.45). */
  randomness?: number
  /** Fréquence spatiale des plis de rideau (défaut 2.5). */
  waveFrequency?: number
}

export class AuroraInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'aurora'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: AuroraProps
  private topColorVec: THREE.Color
  private bottomColorVec: THREE.Color

  constructor(id: string, props: AuroraProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.topColorVec = new THREE.Color(props.topColor ?? '#a855f7')
    this.bottomColorVec = new THREE.Color(props.bottomColor ?? '#10b981')

    const speed = props.speed ?? 0.22
    const density = props.density ?? 0.65
    const depth = props.depth ?? 0.25
    const intensity = props.intensity ?? 1.2
    const randomness = props.randomness ?? 0.45
    const waveFrequency = props.waveFrequency ?? 2.5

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
        uUseCustomColors: {
          value: Boolean(props.topColor || props.bottomColor),
        },
        uSpeed: { value: speed },
        uDensity: { value: density },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uWaveFreq: { value: waveFrequency },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9996, 1.0);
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
        uniform bool uUseCustomColors;
        uniform float uSpeed;
        uniform float uDensity;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uWaveFreq;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Tramage IGN anti-banding pour des transitions spectrales sans palier visible
        float ignDither(vec2 fragCoord) {
          vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
          return fract(magic.z * fract(dot(fragCoord, magic.xy))) - 0.5;
        }

        // Champ d'étoiles fines visibles par transparence à travers l'aurore
        vec3 starLayer(vec2 coord, float scale, float densityCut, float time) {
          vec2 gv = coord * scale;
          vec2 id = floor(gv);
          vec2 f = fract(gv) - 0.5;

          vec2 rnd = hash22(id);
          float presence = step(densityCut, rnd.x);
          if (presence < 0.5) return vec3(0.0);

          // Décalage organique dans la cellule pour éviter tout alignement en grille
          vec2 offset = (hash22(id + vec2(17.3, 41.9)) - 0.5) * 0.72;
          float d = length(f - offset);

          float radius = mix(0.035, 0.095, rnd.y * rnd.y);
          float core = exp(-(d * d) / max(radius * radius * 0.38, 0.0002));

          // Scintillement lent asynchrone
          float twinkleFreq = 0.8 + rnd.y * 2.4;
          float twinkle = 0.72 + 0.28 * sin(time * twinkleFreq + rnd.x * 62.83);
          float brightness = mix(0.28, 1.0, pow(rnd.y, 2.2)) * twinkle;

          // Température stellaire naturelle (bleu-blanc froid à blanc crème)
          vec3 tint = mix(vec3(0.76, 0.86, 1.0), vec3(1.0, 0.94, 0.84), hash12(id + vec2(3.1, 9.7)));
          return tint * (core * brightness);
        }

        // Évalue un rideau auroral plissé : retourne vec2(intensité, altitudeNormalisée)
        vec2 evaluateCurtain(
          vec2 p,
          float aspect,
          float time,
          float yBase,
          float layerIdx,
          int quality
        ) {
          // Légère convergence perspective des lignes de champ magnétique vers le zénith
          float centerX = aspect * 0.5;
          float zenithTilt = 1.0 / (1.0 + max(p.y - 0.15, 0.0) * 0.36);
          float rayX = (p.x - centerX) * zenithTilt + centerX;

          // Ondulation lente et plis organiques du rideau (jamais une simple sinusoïde rigide)
          float slowDrift = time * (0.28 + layerIdx * 0.07);
          float macroWarp = snoise(vec2(rayX * 0.55 + slowDrift * 0.25, layerIdx * 5.1 + time * 0.04));
          float midFold = snoise(vec2(rayX * (0.48 * uWaveFreq) - slowDrift * 0.32 + macroWarp * 0.7, layerIdx * 9.3));

          // Arche douce au-dessus de l'horizon + plis lents
          float arch = -0.08 * pow((p.x - centerX) / max(aspect * 0.55, 0.5), 2.0);
          float foldWave = sin(rayX * uWaveFreq * 0.72 + slowDrift + macroWarp * 2.1 + layerIdx * 2.4) * 0.075
                         + midFold * (0.095 + uRandomness * 0.085)
                         + arch;

          float ribbonY = yBase + foldWave;
          float h = p.y - ribbonY;

          // Base lumineuse adoucie (jamais de coupure franche horizontale)
          float lowerFade = smoothstep(-0.055, 0.022, h);
          if (lowerFade <= 0.001) return vec2(0.0);

          // Hauteurs inégales des colonnes de rayons verticaux
          float colMacro = snoise(vec2(rayX * 3.8 + time * 0.09 + macroWarp * 0.5, layerIdx * 7.7)) * 0.5 + 0.5;
          float colMed = snoise(vec2(rayX * 10.5 - time * 0.13, layerIdx * 13.1 + h * 0.35)) * 0.5 + 0.5;
          float densityClamped = clamp(uDensity, 0.25, 1.5);
          float rayReach = (0.16 + 0.30 * pow(colMacro, 1.3) + 0.14 * colMed) * densityClamped;

          // Altitude normalisée le long du rayon courant (pilote le dégradé continu vert -> rouge/violet)
          float alt = max(h, 0.0) / max(rayReach, 0.04);

          // Profil vertical doux : pic lumineux près de la base, puis colonnes étirées vers le haut
          float verticalProfile = exp(-alt * 1.95) * (1.0 - smoothstep(1.3, 2.35, alt));
          float lowerCore = exp(-pow((h - 0.028) / 0.042, 2.0)) * 0.38;
          verticalProfile = (verticalProfile + lowerCore) * lowerFade;

          // Striations verticales (rayons ionisés le long des lignes magnétiques)
          float rays = 0.58 + 0.42 * pow(colMed, 1.25);
          if (quality >= 1) {
            float rayFine = snoise(vec2(rayX * 26.0 + time * 0.18 + midFold * 1.4, h * 0.85 + layerIdx * 3.1)) * 0.5 + 0.5;
            rays *= (0.55 + 0.65 * pow(rayFine, 1.4));

            if (quality >= 2) {
              float rayMicro = snoise(vec2(rayX * 58.0 - time * 0.22, h * 1.2 + layerIdx * 6.4)) * 0.5 + 0.5;
              rays *= (0.76 + 0.40 * rayMicro);
            }
          }

          // Renforcement lumineux aux plis (effet de tangence du rideau) + ouverture en draperies
          float foldEnvelope = smoothstep(-0.35, 0.65, midFold * 0.65 + macroWarp * 0.45 + 0.30);
          float creaseBoost = 0.72 + 0.55 * pow(clamp(1.0 - abs(midFold - 0.15) * 1.6, 0.0, 1.0), 2.0);

          // Pulsation lumineuse lente et organique se propageant le long du rideau
          float pulseWave = 0.74 + 0.26 * sin(time * 0.85 + rayX * 1.35 + macroWarp * 2.0 + layerIdx * 2.1);
          float pulseSurge = 0.80 + 0.30 * (snoise(vec2(rayX * 0.85 - time * 0.22, time * 0.16 + layerIdx * 4.3)) * 0.5 + 0.5);

          float emission = verticalProfile * rays * foldEnvelope * creaseBoost * pulseWave * pulseSurge;
          return vec2(emission, alt);
        }

        // Dégradé spectral continu selon l'altitude locale du rayon (sans aucun palier)
        vec3 spectralAuroraColor(float alt, vec3 baseGreen, vec3 upperViolet, vec3 highCrimson) {
          // Transition continue : vert oxygène brillant à la base -> émeraude -> violet/rouge en haut
          float tMid = 1.0 - exp(-alt * 1.45);
          float tHigh = 1.0 - exp(-max(alt - 0.32, 0.0) * 1.65);

          // Légère teinte verte lumineuse concentrée au bord inférieur
          vec3 coreGreen = mix(baseGreen, vec3(0.45, 0.98, 0.74), 0.22 * exp(-alt * 5.0));
          vec3 midCol = mix(coreGreen, upperViolet, pow(clamp(tMid, 0.0, 1.0), 1.35));
          return mix(midCol, highCrimson, clamp(tHigh * 0.62, 0.0, 0.70));
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = vec2(uv.x * aspect, uv.y);

          // Parallaxe souris (nulle par défaut via ThemeEngine)
          p += uMouse * (uDepth * 0.2);

          float t = uTime * uSpeed;

          // Ciel nocturne polaire en dégradé continu (zénith profond, horizon légèrement éclairci)
          vec3 skyDeep = mix(uPaletteSecondary * 0.26, vec3(0.012, 0.022, 0.055), 0.55);
          vec3 skyHorizon = mix(uPaletteSecondary * 0.52, vec3(0.045, 0.085, 0.145), 0.45);
          float horizonCurve = exp(-uv.y * 2.9);
          vec3 bgSky = mix(skyDeep, skyHorizon, horizonCurve);

          // Étoiles fines qui s'estompent près de l'horizon et restent visibles à travers l'aurore
          float starHorizonFade = smoothstep(0.08, 0.45, uv.y);
          vec3 stars = starLayer(p, 78.0, 0.875, uTime) * 0.95;
          if (uQualityLevel >= 1) {
            stars += starLayer(p + vec2(3.7, 1.9), 155.0, 0.895, uTime * 0.85) * 0.55;
          }
          stars *= starHorizonFade;

          // Teintes spectrales respectant les props/palette : vert base -> violet/rouge sommet
          vec3 baseGreen = uUseCustomColors ? uBottomColor : uPalettePrimary;
          vec3 upperViolet = uUseCustomColors ? uTopColor : uPaletteAccent;
          vec3 highCrimson = mix(upperViolet, vec3(0.82, 0.17, 0.34), 0.52);

          vec3 auroraCol = vec3(0.0);

          // Rideau 1 (draperie principale au premier plan)
          vec2 c1 = evaluateCurtain(p, aspect, t, 0.32, 0.0, uQualityLevel);
          auroraCol += spectralAuroraColor(c1.y, baseGreen, upperViolet, highCrimson) * c1.x;

          // Rideau 2 (MEDIUM et HIGH : rideau médian déphasé en profondeur)
          if (uQualityLevel >= 1) {
            vec2 c2 = evaluateCurtain(p + vec2(0.45, 0.0), aspect, t * 0.86 + 1.4, 0.44, 1.0, uQualityLevel);
            vec3 col2 = spectralAuroraColor(c2.y + 0.12, mix(baseGreen, upperViolet, 0.14), upperViolet, highCrimson);
            auroraCol += col2 * (c2.x * 0.72);
          }

          // Rideau 3 (HIGH : voile lointain de haute altitude à dominance rouge/violet)
          if (uQualityLevel >= 2) {
            vec2 c3 = evaluateCurtain(p - vec2(0.38, 0.0), aspect, t * 0.68 + 3.1, 0.53, 2.0, uQualityLevel);
            vec3 col3 = spectralAuroraColor(c3.y + 0.28, mix(baseGreen, upperViolet, 0.30), upperViolet, highCrimson);
            auroraCol += col3 * (c3.x * 0.48);
          }

          auroraCol *= (uIntensity * 0.88);

          // Légère diffusion atmosphérique globale du vert/violet dans la haute atmosphère
          float auroraLuma = dot(auroraCol, vec3(0.299, 0.587, 0.114));

          // Les étoiles restent visibles par transparence à travers l'aurore (légèrement voilées au coeur le plus dense)
          float starTransmittance = 1.0 - clamp(auroraLuma * 0.42, 0.0, 0.52);
          vec3 finalColor = bgSky + stars * starTransmittance + auroraCol;

          // Compression douce des hautes lumières pour éviter tout écrêtage brutal
          finalColor = finalColor / (1.0 + finalColor * 0.24);

          // Tramage IGN anti-banding sur tous les paliers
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

  public updateProps(newProps: Partial<AuroraProps>): void {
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
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.waveFrequency !== undefined)
      this.material.uniforms.uWaveFreq.value = newProps.waveFrequency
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

export const AuroraDefinition: IBrickDefinition<AuroraProps> = {
  type: 'aurora',
  category: 'background',
  create: (id, props, context) => new AuroraInstance(id, props, context),
}

BrickRegistry.register(AuroraDefinition)
