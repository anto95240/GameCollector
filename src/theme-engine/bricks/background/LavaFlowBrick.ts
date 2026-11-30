/**
 * src/theme-engine/bricks/background/LavaFlowBrick.ts
 *
 * Brique de fond Coulée de Lave Magmatique (Couche 1 : Background).
 * Simulation réaliste d'une coulée visqueuse descendant une pente (haut vers bas avec légère
 * diagonale configurable via flowAngle et flowSpeed) : la croûte de basalte sombre dérive
 * plus lentement que les veines et fissures incandescentes qui pulsent thermiquement.
 * Adaptation aux paliers HIGH (croûte basaltique texturée + veines magmatiques rapides), MEDIUM et LOW.
 */

import * as THREE from 'three'

import { GLSL_NOISE_2D, GLSL_VORONOI_2D } from '../../shaders/noise.glsl'
import type { BrickContext, IBrickDefinition, IBrickInstance, QualityTier } from '../../types'
import { BrickRegistry } from '../registry'

/**
 * Paramètres typés et documentés pour Coulée de Lave.
 */
export interface LavaFlowProps {
  /** Couleur de la croûte de basalte / obsidienne refroidie (défaut #0f1117). */
  crustColor?: string
  /** Couleur du magma en fusion dans les failles (défaut #f97316 ou uPalettePrimary). */
  magmaColor?: string
  /** Couleur du coeur incandescent ultra chaud (défaut #fef08a ou uPaletteAccent). */
  coreColor?: string
  /** Densité des plaques rocheuses et des fissures (défaut 1.0). */
  density?: number
  /** Vitesse d'écoulement visqueux (défaut 0.18). */
  speed?: number
  /** Relief et parallaxe avec la souris (défaut 0.2). */
  depth?: number
  /** Rayonnement thermique et lueur incandescente (défaut 1.25). */
  intensity?: number
  /** Irrégularité et déchirement des plaques (défaut 0.45). */
  randomness?: number
  /** Fréquence de pulsation thermique (défaut 1.2). */
  heatPulseSpeed?: number
  /** Angle de la pente en radians par rapport à la verticale descendante (0 = vertical haut->bas, défaut 0.26 ≈ 15°). */
  flowAngle?: number
  /** Vitesse relative du défilement de la coulée le long de la pente (défaut 0.32, très lent). */
  flowSpeed?: number
}

export class LavaFlowInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'lava_flow'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: LavaFlowProps
  private crustColorVec: THREE.Color
  private magmaColorVec: THREE.Color
  private coreColorVec: THREE.Color

  constructor(id: string, props: LavaFlowProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.crustColorVec = new THREE.Color(props.crustColor ?? '#0f1117')
    this.magmaColorVec = new THREE.Color(props.magmaColor ?? '#ea580c')
    this.coreColorVec = new THREE.Color(props.coreColor ?? '#fef08a')

    const speed = props.speed ?? 0.18
    const density = props.density ?? 1.0
    const depth = props.depth ?? 0.2
    const intensity = props.intensity ?? 1.25
    const randomness = props.randomness ?? 0.45
    const heatPulseSpeed = props.heatPulseSpeed ?? 1.2
    const flowAngle = props.flowAngle ?? 0.26
    const flowSpeed = props.flowSpeed ?? 0.32

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uPalettePrimary: context.sharedUniforms.uPalettePrimary,
        uPaletteSecondary: context.sharedUniforms.uPaletteSecondary,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uCrustColor: { value: this.crustColorVec },
        uMagmaColor: { value: this.magmaColorVec },
        uCoreColor: { value: this.coreColorVec },
        uUseCustomColors: {
          value: Boolean(props.crustColor || props.magmaColor || props.coreColor),
        },
        uSpeed: { value: speed },
        uDensity: { value: density },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uHeatPulseSpeed: { value: heatPulseSpeed },
        uFlowAngle: { value: flowAngle },
        uFlowSpeed: { value: flowSpeed },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, 0.9993, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform vec3 uPalettePrimary;
        uniform vec3 uPaletteSecondary;
        uniform vec3 uPaletteAccent;
        uniform vec3 uCrustColor;
        uniform vec3 uMagmaColor;
        uniform vec3 uCoreColor;
        uniform bool uUseCustomColors;
        uniform float uSpeed;
        uniform float uDensity;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uHeatPulseSpeed;
        uniform float uFlowAngle;
        uniform float uFlowSpeed;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_VORONOI_2D}

        // Tramage IGN anti-banding
        float ignDither(vec2 fragCoord) {
          vec3 magic = vec3(0.06711056, 0.00583715, 52.9829189);
          return fract(magic.z * fract(dot(fragCoord, magic.xy))) - 0.5;
        }

        void main() {
          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 baseP = vec2(uv.x * aspect, uv.y) * (2.7 * uDensity);

          // Parallaxe souris (nulle par défaut via ThemeEngine)
          baseP += uMouse * (uDepth * 0.2);

          // Vecteur de pente : haut vers bas (0, -1) incliné par uFlowAngle (~15° par défaut)
          vec2 flowDir = vec2(sin(uFlowAngle), -cos(uFlowAngle));
          vec2 crossDir = vec2(cos(uFlowAngle), sin(uFlowAngle));

          // Écoulement lent et visqueux : soustraire flowDir déplace le motif vers le bas de la pente
          float flowUnit = uTime * uSpeed * max(uFlowSpeed, 0.0);
          float crustDrift = flowUnit * 0.52;  // Croûte sombre plus lente et lourde
          float magmaDrift = flowUnit * 1.18;  // Veines incandescentes plus fluides et rapides

          // Repère aligné sur la pente pour la croûte de basalte (légèrement étirée dans le sens de l'écoulement)
          vec2 pCrustWorld = baseP - flowDir * crustDrift;
          float crustAlong = dot(pCrustWorld, flowDir);
          float crustAcross = dot(pCrustWorld, crossDir);
          // Méandre organique lent perpendiculaire à la coulée
          float meander = snoise(vec2(crustAcross * 0.42, crustAlong * 0.38)) * (uRandomness * 0.58);
          vec2 pCrust = vec2(crustAcross * 1.12 + meander, crustAlong * 0.86);

          // Repère du magma fluide sous-jacent qui s'écoule plus vite le long de la pente
          vec2 pMagmaWorld = baseP - flowDir * magmaDrift;
          float magmaAlong = dot(pMagmaWorld, flowDir);
          float magmaAcross = dot(pMagmaWorld, crossDir);
          float magmaTwist = snoise(vec2(magmaAcross * 0.52, magmaAlong * 0.45 + 3.1)) * (uRandomness * 0.65);
          vec2 pMagma = vec2(magmaAcross * 1.15 + magmaTwist, magmaAlong * 0.82);

          // Plaques de croûte basaltique (Voronoi lentement déformé)
          vec2 pCrustWarped = pCrust;
          if (uQualityLevel >= 1) {
            pCrustWarped += vec2(
              snoise(pCrust * 1.45 + vec2(2.3, 1.1)),
              snoise(pCrust * 1.45 + vec2(7.1, 4.9))
            ) * (0.28 * uRandomness);
          }
          vec2 vCrust = voronoi2D(pCrustWarped, flowUnit * 0.16);
          float crackDist = vCrust.y - vCrust.x;

          // Courant thermique plus rapide qui élargit et anime les fissures au passage
          float magmaSurge = 0.5;
          float fineVeins = 0.0;

          if (uQualityLevel >= 1) {
            // Déchirement sinueux des bords de plaques + poussée magmatique plus rapide
            float crackWarp = snoise(pCrust * 3.1 + vec2(0.0, crustAlong * 0.25)) * 0.55
                            + snoise(pMagma * 2.4 + vec2(4.7, 1.9)) * 0.45;
            crackDist += crackWarp * (0.14 * uRandomness);

            float surgeRaw = snoise(pMagma * 1.15 + vec2(1.7, 5.3)) * 0.6
                           + snoise(pMagma * 2.4 - vec2(3.2, 2.1)) * 0.4;
            magmaSurge = clamp(surgeRaw * 0.5 + 0.5, 0.0, 1.0);

            if (uQualityLevel >= 2) {
              // Veines incandescentes fines dérivant plus vite au sein des fissures
              float veinField = abs(snoise(pMagma * 4.2 + vec2(magmaTwist * 1.4, 0.0)));
              fineVeins = pow(clamp(1.0 - veinField * 2.4, 0.0, 1.0), 2.2);
            }
          } else {
            // Palier LOW : modulation légère du magma rapide dans les fissures
            magmaSurge = snoise(pMagma * 1.1) * 0.5 + 0.5;
          }

          // Largeur de fissure modulée par le flux magmatique sous-jacent
          float crackWidth = mix(0.095, 0.20, magmaSurge);
          float magmaGlow = smoothstep(crackWidth, 0.008, crackDist);
          float coreMask = smoothstep(crackWidth * 0.42, 0.003, crackDist);

          // Pulsation thermique organique asynchrone par poches (jamais une onde linéaire rigide)
          float pulsePhase = snoise(pMagma * 0.65 + vec2(0.0, uTime * uHeatPulseSpeed * 0.08));
          float heatWave = sin(uTime * (uHeatPulseSpeed * 0.72) + pulsePhase * 4.6 + magmaAlong * 0.75);
          float pulse = 0.76 + 0.34 * (heatWave * 0.5 + 0.5);
          // Les poches où le magma afflue pulsent plus intensément
          float thermalEnergy = clamp(
            magmaGlow * (0.72 + 0.48 * magmaSurge) * pulse + fineVeins * magmaGlow * 0.38,
            0.0,
            1.45
          );

          // Couleurs respectant les props / palette
          vec3 crust = uUseCustomColors ? uCrustColor : (uPaletteSecondary * 0.38);
          vec3 magma = uUseCustomColors ? uMagmaColor : uPalettePrimary;
          vec3 core = uUseCustomColors ? uCoreColor : uPaletteAccent;
          vec3 deepEmber = mix(crust, magma * vec3(0.78, 0.16, 0.05), 0.78);

          // Relief et grain volcanique de la croûte sombre (dérive lentement avec pCrust)
          float rockRelief = 0.5;
          if (uQualityLevel >= 1) {
            // Plis cordés (lave pāhoehoe) orientés transversalement à la pente
            float ropyFolds = sin(pCrust.y * 12.0 + snoise(pCrust * 3.2) * 3.4) * 0.5 + 0.5;
            float rockBump = snoise(pCrust * 5.8 + vec2(5.1, 2.3)) * 0.5 + 0.5;
            rockRelief = ropyFolds * 0.55 + rockBump * 0.45;
            if (uQualityLevel >= 2) {
              float grain = snoise(pCrust * 15.5) * 0.5 + 0.5;
              rockRelief = rockRelief * 0.72 + grain * 0.28;
            }
          }
          // Croûte de basalte volcanique texturée (évite les aplats purement noirs)
          float plateCenterCool = smoothstep(0.08, 0.42, crackDist);
          vec3 basaltBase = crust + vec3(0.045, 0.038, 0.042) * pow(rockRelief, 1.35);
          vec3 basaltRidgeHighlight = vec3(0.095, 0.072, 0.068) * pow(rockRelief, 3.0) * (1.0 - plateCenterCool * 0.45);
          vec3 rockColor = basaltBase * mix(1.15, 0.80, plateCenterCool) + basaltRidgeHighlight;

          // Gradient thermique corps noir 4 points : basalte -> braise rouge sombre -> magma orange -> coeur jaune-blanc
          vec3 emberToMagma = mix(deepEmber, magma, smoothstep(0.12, 0.65, thermalEnergy));
          vec3 moltenCol = mix(emberToMagma, core, smoothstep(0.58, 1.15, thermalEnergy) * (0.55 + 0.45 * coreMask));

          // Assemblage croûte sombre et fissures incandescentes
          vec3 finalColor = mix(rockColor, moltenCol, smoothstep(0.04, 0.55, magmaGlow));

          // Lueur de rayonnement thermique sur les rebords de croûte bordant les fissures
          float edgeRadiant = smoothstep(crackWidth * 2.1, crackWidth * 0.55, crackDist) * (1.0 - magmaGlow);
          finalColor += deepEmber * (edgeRadiant * 0.58 * pulse) + magma * (edgeRadiant * 0.22 * magmaSurge * pulse);

          // Intensité globale avec compression douce pour éviter la saturation artificielle
          finalColor *= clamp(uIntensity, 0.3, 2.5);
          finalColor = finalColor / (1.0 + max(finalColor - 0.85, 0.0) * 0.32);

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

  public updateProps(newProps: Partial<LavaFlowProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.crustColor !== undefined) {
      this.crustColorVec.set(newProps.crustColor)
      this.material.uniforms.uCrustColor.value = this.crustColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.magmaColor !== undefined) {
      this.magmaColorVec.set(newProps.magmaColor)
      this.material.uniforms.uMagmaColor.value = this.magmaColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.coreColor !== undefined) {
      this.coreColorVec.set(newProps.coreColor)
      this.material.uniforms.uCoreColor.value = this.coreColorVec
      this.material.uniforms.uUseCustomColors.value = true
    }
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.heatPulseSpeed !== undefined)
      this.material.uniforms.uHeatPulseSpeed.value = newProps.heatPulseSpeed
    if (newProps.flowAngle !== undefined)
      this.material.uniforms.uFlowAngle.value = newProps.flowAngle
    if (newProps.flowSpeed !== undefined)
      this.material.uniforms.uFlowSpeed.value = newProps.flowSpeed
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

export const LavaFlowDefinition: IBrickDefinition<LavaFlowProps> = {
  type: 'lava_flow',
  category: 'background',
  create: (id, props, context) => new LavaFlowInstance(id, props, context),
}

BrickRegistry.register(LavaFlowDefinition)
