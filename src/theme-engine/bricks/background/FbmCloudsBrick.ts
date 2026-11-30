/**
 * src/theme-engine/bricks/background/FbmCloudsBrick.ts
 *
 * Brique de fond Couverture Nuageuse FBM (Couche 1 : Background).
 * Nuages doux de type cumulus étagés sur plusieurs couches à échelles et vitesses
 * de dérive différentes, avec bases plus plates, dômes cotonneux sans bruit dur,
 * bords éclairés par la lumière zénithale et teintes intégralement tirées de la palette.
 * Adaptation aux paliers HIGH (3 couches + éclairage directionnel), MEDIUM (2 couches) et LOW (2 couches allégées).
 */

import * as THREE from 'three'

import { GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour la brique Nuages FBM.
 */
export interface FbmCloudsProps {
  /** Couleur principale des masses nuageuses. Si absent, utilise uPaletteAccent ou blanc cassé. */
  cloudColor?: string
  /** Couleur du ciel en arrière-plan. Si absent, utilise uPaletteSecondary. */
  skyColor?: string
  /** Densité et couverture du ciel (0.1 = ciel dégagé, 0.9 = couverture orageuse, défaut 0.55). */
  density?: number
  /** Vitesse de dérive du vent (défaut 0.15). */
  speed?: number
  /** Altitude apparente et sensibilité à la parallaxe souris (défaut 0.3). */
  depth?: number
  /** Intensité du contraste ombre / crête ensoleillée (défaut 1.0). */
  intensity?: number
  /** Facteur de turbulence interne et distorsion organique (0.0 à 1.0, défaut 0.4). */
  randomness?: number
  /** Angle du vent en radians (défaut 0.15). */
  windAngle?: number
}

export class FbmCloudsInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'fbm_clouds'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: FbmCloudsProps
  private cloudColorVec: THREE.Color
  private skyColorVec: THREE.Color

  constructor(id: string, props: FbmCloudsProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.cloudColorVec = new THREE.Color(props.cloudColor ?? '#f1f5f9')
    this.skyColorVec = new THREE.Color(props.skyColor ?? '#0f172a')

    const speed = props.speed ?? 0.15
    const density = props.density ?? 0.55
    const depth = props.depth ?? 0.3
    const intensity = props.intensity ?? 1.0
    const randomness = props.randomness ?? 0.4
    const windAngle = props.windAngle ?? 0.15

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteSecondary: context.sharedUniforms.uPaletteSecondary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uCloudColor: { value: this.cloudColorVec },
        uSkyColor: { value: this.skyColorVec },
        uUseCustomColors: {
          value: Boolean(props.cloudColor || props.skyColor),
        },
        uSpeed: { value: speed },
        uDensity: { value: density },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uWindDir: { value: new THREE.Vector2(Math.cos(windAngle), Math.sin(windAngle)) },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9998, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteSecondary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uCloudColor;
        uniform vec3 uSkyColor;
        uniform bool uUseCustomColors;
        uniform float uSpeed;
        uniform float uDensity;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform vec2 uWindDir;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}

        // Tramage IGN anti-banding
        float ignDither(vec2 fragCoord) {
          vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
          return fract(magic.z * fract(dot(fragCoord, magic.xy))) - 0.5;
        }

        // FBM cotonneux à échelle constante : lobes ronds et doux sans aucun bruit dur ni étirement
        float softCumulusFbm(vec2 p, int octaves) {
          float v = 0.0;
          float a = 0.56;
          float total = 0.0;
          mat2 rot = mat2(0.80, 0.60, -0.60, 0.80);

          for (int i = 0; i < 4; ++i) {
            if (i >= octaves) break;
            float n = snoise(p) * 0.5 + 0.5;
            // Adoucissement doux pour un rendu cotonneux (aucun pli vif)
            float puff = n * n * (3.0 - 2.0 * n);
            v += a * puff;
            total += a;
            p = rot * p * 1.94 + vec2(19.3, 37.1);
            a *= 0.44;
          }
          return v / max(total, 0.001);
        }

        // Champ de densité de cumulus : échelles variées (combinaison d'échelles constantes),
        // bases naturellement plus plates et sommets bourgeonnants
        float sampleCumulusField(
          vec2 worldP,
          float dy,
          float scale,
          float seed,
          int octaves
        ) {
          // Légère dérive organique très basse fréquence (sans aucune distorsion dure)
          vec2 baseP = vec2(worldP.x * 0.72, worldP.y * 1.08) * scale + vec2(seed * 7.3, seed * 3.1);
          if (uRandomness > 0.01 && octaves >= 3) {
            vec2 gentleWarp = vec2(
              snoise(baseP * 0.36 + vec2(seed, 2.1)),
              snoise(baseP * 0.36 + vec2(5.4, seed + 1.3))
            ) * (uRandomness * 0.16);
            baseP += gentleWarp;
          }

          // Combinaison de 2 échelles constantes pour obtenir des cumulus de tailles variées
          float largeMass = softCumulusFbm(baseP, octaves);
          float mediumPuff = softCumulusFbm(baseP * 1.72 + vec2(11.4, 6.2), max(octaves - 1, 2));
          float puffs = largeMass * 0.66 + mediumPuff * 0.34;

          // Enveloppe verticale douce : base plus plate (chute plus rapide sous dy = 0) et sommets doux
          float baseWobble = snoise(vec2(baseP.x * 0.45 + seed, seed * 1.7)) * 0.12;
          float yLocal = dy + baseWobble;
          float flatBaseAtten = smoothstep(-0.32, 0.18, yLocal);
          float topDomeAtten = 1.0 - smoothstep(0.32, 1.12, yLocal);
          // Laisse les plus gros sommets bourgeonner plus haut tout en aplatissant le dessous
          float verticalShape = flatBaseAtten * mix(topDomeAtten, 1.0, 0.25 * largeMass);

          return puffs * verticalShape;
        }

        // Compose une couche de cumulus (masque doux + ombrage base plate + bords éclairés)
        vec4 renderCumulusLayer(
          vec2 uv,
          float aspect,
          float t,
          float layerBaseY,
          float layerHeight,
          float scale,
          float speedMult,
          float seed,
          float aerialMix,
          int octaves,
          vec3 skyCol,
          vec3 cloudLit,
          vec3 cloudMid,
          vec3 cloudShadow,
          vec3 rimTint
        ) {
          vec2 drift = uWindDir * (t * speedMult);
          vec2 parallax = uMouse * (uDepth * 0.14 * speedMult);
          vec2 worldP = vec2(uv.x * aspect, uv.y) + drift + parallax;

          float dy = (uv.y - layerBaseY) / max(layerHeight, 0.15);
          if (dy < -0.45 || dy > 1.35) return vec4(0.0);

          float dens = sampleCumulusField(worldP, dy, scale, seed, octaves);

          // Seuil soyeux piloté par uDensity
          float threshold = mix(0.64, 0.22, clamp(uDensity, 0.1, 0.95));
          float alpha = smoothstep(threshold - 0.16, threshold + 0.22, dens);
          alpha = alpha * alpha * (3.0 - 2.0 * alpha);
          if (alpha <= 0.002) return vec4(0.0);

          // Direction lumineuse cohérente (soleil haut-droite)
          vec2 lightDir = normalize(vec2(0.35, 0.94));
          float topLit = 0.5;
          float underShade = 1.0 - smoothstep(-0.08, 0.42, dy);

          if (uQualityLevel >= 1) {
            float sampleStep = 0.09 / max(scale * 0.65, 0.5);
            vec2 litWorldP = worldP + lightDir * sampleStep;
            float dyLit = dy + (lightDir.y * sampleStep) / max(layerHeight, 0.15);
            float densAbove = sampleCumulusField(litWorldP, dyLit, scale, seed, 2);

            float slopeLit = clamp((dens - densAbove) * 3.4, -0.5, 1.0);
            topLit = clamp(0.45 + slopeLit * 0.55 + smoothstep(0.22, 0.82, dy) * 0.30, 0.0, 1.0);
            float selfShadow = clamp((densAbove - dens) * 2.5, 0.0, 1.0);
            underShade = clamp(underShade * 0.68 + selfShadow * 0.48, 0.0, 1.0);
          } else {
            // Palier LOW : ombrage volumétrique analytique doux (base plate ombrée, dôme éclairé)
            topLit = clamp(smoothstep(0.08, 0.78, dy) * 0.75 + (dens - threshold) * 0.45, 0.0, 1.0);
            underShade *= 0.75;
          }

          // Dégradé interne doux : base ombrée -> corps cotonneux -> crête lumineuse
          float contrast = clamp(uIntensity, 0.3, 1.6);
          vec3 col = mix(cloudMid, cloudLit, clamp(topLit * contrast, 0.0, 1.0));
          col = mix(col, cloudShadow, clamp(underShade * 0.72 * contrast, 0.0, 0.85));

          // Bords éclairés (silver lining sur les lisières fines exposées au soleil)
          float rimBand = smoothstep(0.03, 0.38, alpha) * (1.0 - smoothstep(0.42, 0.90, alpha));
          float sunFacing = smoothstep(-0.05, 0.55, dy) * (0.35 + 0.65 * topLit);
          col = mix(col, rimTint, clamp(rimBand * sunFacing * 0.68 * contrast, 0.0, 0.78));

          // Perspective aérienne : plus la couche est lointaine, plus elle se fond dans le ciel
          col = mix(col, skyCol, aerialMix);
          return vec4(col, alpha * (1.0 - aerialMix * 0.30));
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          float t = uTime * (uSpeed * 0.25);

          // Couleurs intégralement tirées de la palette (ou des props custom si fournies)
          vec3 baseSky = uUseCustomColors ? uSkyColor : uPaletteSecondary;
          vec3 baseCloud = uUseCustomColors ? uCloudColor : mix(uPaletteAccent, vec3(0.95), 0.72);

          // Ciel atmosphérique en dégradé naturel (jamais noir plat)
          vec3 skyZenith = baseSky * vec3(0.88, 0.95, 1.12) + vec3(0.015, 0.030, 0.065);
          vec3 skyHorizon = mix(
            baseSky * 1.45 + vec3(0.08, 0.12, 0.18),
            mix(baseCloud, uPalettePrimary, 0.22),
            0.34
          );
          float elev = clamp(uv.y, 0.0, 1.0);
          vec3 skyCol = mix(skyHorizon, skyZenith, smoothstep(0.0, 1.0, pow(elev, 0.72)));

          // Palette nuageuse harmonieuse : ombres teintées par le ciel, corps doux, bords éclairés
          vec3 cloudShadow = mix(skyHorizon * 0.88 + vec3(0.03, 0.04, 0.06), baseCloud, 0.34);
          vec3 cloudMid = mix(cloudShadow, baseCloud, 0.62);
          vec3 cloudLit = mix(baseCloud, mix(vec3(1.0), uPaletteAccent, 0.12), 0.28);
          vec3 rimTint = mix(cloudLit, vec3(1.0, 0.99, 0.97), 0.45);

          vec3 col = skyCol;
          float layerOpacity = clamp(uIntensity, 0.35, 1.0);

          // Couche 1 : cumulus lointains en haute altitude (petite échelle, dérive lente, contraste adouci)
          int farOct = uQualityLevel >= 2 ? 3 : 2;
          vec4 farClouds = renderCumulusLayer(
            uv, aspect, t,
            0.52, 0.58, 2.35, 0.38, 1.7, 0.38, farOct,
            skyCol, cloudLit, cloudMid, cloudShadow, rimTint
          );
          col = mix(col, farClouds.rgb, farClouds.a * layerOpacity);

          // Couche 2 : cumulus principaux à mi-hauteur (échelle moyenne, dérive normale)
          int midOct = uQualityLevel >= 2 ? 4 : (uQualityLevel == 1 ? 3 : 2);
          vec4 midClouds = renderCumulusLayer(
            uv, aspect, t,
            0.26, 0.62, 1.55, 0.92, 5.3, 0.16, midOct,
            skyCol, cloudLit, cloudMid, cloudShadow, rimTint
          );
          col = mix(col, midClouds.rgb, midClouds.a * layerOpacity);

          // Couche 3 (HIGH) : grands cumulus proches au premier plan (grande échelle, dérive plus rapide)
          if (uQualityLevel >= 2) {
            vec4 nearClouds = renderCumulusLayer(
              uv, aspect, t,
              0.04, 0.56, 1.05, 1.48, 9.1, 0.04, 4,
              skyCol, cloudLit, cloudMid, cloudShadow, rimTint
            );
            col = mix(col, nearClouds.rgb, nearClouds.a * layerOpacity);
          }

          // Tramage IGN anti-banding sur tous les paliers
          col += ignDither(gl_FragCoord.xy) / 255.0;

          gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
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

  public updateProps(newProps: Partial<FbmCloudsProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.cloudColor !== undefined) {
      this.cloudColorVec.set(newProps.cloudColor)
      this.material.uniforms.uCloudColor.value = this.cloudColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.skyColor !== undefined) {
      this.skyColorVec.set(newProps.skyColor)
      this.material.uniforms.uSkyColor.value = this.skyColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.windAngle !== undefined) {
      this.material.uniforms.uWindDir.value.set(
        Math.cos(newProps.windAngle),
        Math.sin(newProps.windAngle)
      )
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

export const FbmCloudsDefinition: IBrickDefinition<FbmCloudsProps> = {
  type: 'fbm_clouds',
  category: 'background',
  create: (id, props, context) => new FbmCloudsInstance(id, props, context),
}

BrickRegistry.register(FbmCloudsDefinition)
