/**
 * src/theme-engine/bricks/events/WindGustBrick.ts
 *
 * Brique d'Événement Organique : Rafale de Vent & Bourrasque Aérienne.
 * Bourrasque dont le front irrégulier progresse en langues courbes le long de
 * lignes de courant sinueuses et turbulentes (plutôt qu'une barre droite),
 * entraînant rubans d'air filamenteux, poussières et débris alignés sur la
 * tangente locale du flux, avec légère distorsion réfractive (HIGH/MEDIUM).
 */

import * as THREE from 'three'

import { GLSL_HASH, GLSL_NOISE_2D } from '../../shaders/noise.glsl'
import type {
  BrickContext,
  IBrickDefinition,
  IBrickInstance,
  QualityTier,
  RareEventTrigger,
} from '../../types'
import { BrickRegistry } from '../registry'

export interface WindGustProps {
  /** Teinte des poussières et volutes portées par la rafale (défaut #e2e8f0). */
  windColor?: string
  /** Densité globale des particules poussées et lignes de courant (0.2 à 2.5, défaut 1.0). */
  density?: number
  /** Vélocité du flux d'air de la rafale (0.2 à 3.0, défaut 1.3). */
  speed?: number
  /** Profondeur Z et étagement parallaxe (0.0 à 1.0, défaut 0.35). */
  depth?: number
  /** Visibilité et contraste des particules et volutes (0.2 à 2.5, défaut 1.1). */
  intensity?: number
  /** Turbulence tourbillonnaire et ondulation (0.0 à 1.0, défaut 0.45). */
  randomness?: number
  /** Angle de direction du vent en radians (-3.14 à 3.14, défaut 0.15). */
  gustAngle?: number
  /** Intervalle moyen en secondes entre rafales (1.0 à 15.0, défaut 4.0). */
  gustInterval?: number
  /** Échelle des vortex et tourbillons d'air (0.3 à 2.0, défaut 1.0). */
  swirlScale?: number
  /** Quantité de poussière et débris poussés par le vent (0.0 à 2.0, défaut 1.0). */
  debrisAmount?: number
  /** Amplitude de la distorsion optique légère au passage de l'onde (0.0 à 0.05, défaut 0.012). */
  distortionStrength?: number
  /** Courbure et sinuosité des lignes de courant et du front de rafale (0.0 à 2.0, défaut 1.0). */
  streamCurvature?: number
  /** Si true, s'aligne sur le vecteur de vent partagé de la scène lorsqu'il est disponible (défaut true). */
  followSceneWind?: boolean
}

interface OptionalWindSharedUniforms {
  uWind?: { value: THREE.Vector4 }
}

export class WindGustInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'wind_gust'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private frameTex: THREE.FramebufferTexture | null = null
  private dbSize = new THREE.Vector2()
  private scene: THREE.Scene
  private props: WindGustProps
  private windColorVec: THREE.Color
  private currentQuality: QualityTier
  private sharedWindUniform: { value: THREE.Vector4 } | null = null

  private startTime: number | null = null
  private nextGustTime = 1.1
  private isActive = false
  private gustStartTime = 0
  private activeDuration = 1.6
  private pendingManualTrigger = false

  constructor(id: string, props: WindGustProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene
    this.currentQuality = context.quality
    this.sharedWindUniform =
      (context.sharedUniforms as unknown as OptionalWindSharedUniforms).uWind ?? null

    this.windColorVec = new THREE.Color(props.windColor ?? '#e2e8f0')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 1.3
    const depth = props.depth ?? 0.35
    const intensity = props.intensity ?? 1.1
    const randomness = props.randomness ?? 0.45
    const gustAngle = props.gustAngle ?? 0.15
    const gustInterval = props.gustInterval ?? 4.0
    const swirlScale = props.swirlScale ?? 1.0
    const debrisAmount = props.debrisAmount ?? 1.0
    const distortionStrength = props.distortionStrength ?? 0.012
    const streamCurvature = props.streamCurvature ?? 1.0

    const geometry = new THREE.PlaneGeometry(2, 2)
    const qualityTier = context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uWindColor: { value: this.windColorVec },
        uUseCustomColor: { value: Boolean(props.windColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uGustAngle: { value: gustAngle },
        uGustInterval: { value: gustInterval },
        uSwirlScale: { value: swirlScale },
        uDebrisAmount: { value: debrisAmount },
        uDistortionStrength: { value: distortionStrength },
        uStreamCurvature: { value: streamCurvature },
        uGustSeed: { value: 5.2 },
        uGustProgress: { value: 1.0 },
        uScreenTex: { value: null },
        uHasScreenTex: { value: false },
        uQualityLevel: { value: qualityTier },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, -0.982, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform vec3 uPaletteAccent;
        uniform vec3 uWindColor;
        uniform bool uUseCustomColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uGustAngle;
        uniform float uGustInterval;
        uniform float uSwirlScale;
        uniform float uDebrisAmount;
        uniform float uDistortionStrength;
        uniform float uStreamCurvature;
        uniform float uGustSeed;
        uniform float uGustProgress;
        uniform sampler2D uScreenTex;
        uniform bool uHasScreenTex;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        // Déflexion transversale continue formant des lignes de courant courbes et turbulentes
        float flowDeflect(float xAlong, float yAcross, float t) {
          float macroWave = sin(xAlong * 1.45 * uSwirlScale + uGustSeed * 0.7) * 0.16
                          + sin(xAlong * 0.82 - yAcross * 1.25 + uGustSeed * 1.3) * 0.11;
          if (uQualityLevel >= 2) {
            float n1 = snoise(vec2(xAlong * 1.55 * uSwirlScale - t * 1.15, yAcross * 1.95 * uSwirlScale + uGustSeed));
            float n2 = snoise(vec2(xAlong * 3.25 * uSwirlScale - t * 1.95, yAcross * 3.45 * uSwirlScale - uGustSeed * 0.5));
            return macroWave + n1 * 0.14 + n2 * 0.055;
          } else if (uQualityLevel >= 1) {
            float n1 = snoise(vec2(xAlong * 1.55 * uSwirlScale - t * 1.15, yAcross * 1.95 * uSwirlScale + uGustSeed));
            return macroWave + n1 * 0.13;
          }
          return macroWave + sin(xAlong * 2.85 * uSwirlScale - t * 1.6 + yAcross * 2.35) * 0.085;
        }

        // Rotation 2D alignée sur la tangente locale de la ligne de courant
        vec2 alignToSlope(vec2 v, float slope) {
          float len = inversesqrt(1.0 + slope * slope);
          float c = len;
          float s = slope * len;
          return vec2(c * v.x + s * v.y, -s * v.x + c * v.y);
        }

        // Rubans filamenteux suivant fidèlement les lignes de courant courbes
        float streamlineRibbons(vec2 streamCoord, float advect, float dens, float seedOffset) {
          float laneScale = 6.2 * dens;
          float laneY = streamCoord.y * laneScale + seedOffset * 13.7;
          float laneId = floor(laneY);
          float fY = fract(laneY) - 0.5;

          float r1 = hash12(vec2(laneId, uGustSeed + seedOffset));
          float r2 = hash12(vec2(laneId * 2.3 + 4.1, uGustSeed + seedOffset * 1.7));
          if (r1 < 0.36) return 0.0;

          // Chaque filament a sa propre vitesse, longueur et phase longitudinale
          float laneSpeed = 0.78 + 0.52 * r2;
          float segScale = 0.55 + 0.45 * r1;
          float segCoord = (streamCoord.x - advect * laneSpeed) * segScale + r2 * 9.0;
          float segId = floor(segCoord);
          float fX = fract(segCoord);

          float segRand = hash12(vec2(laneId + segId * 7.3, uGustSeed + seedOffset));
          if (segRand < 0.38) return 0.0;

          // Effilement longitudinal aux deux extrémités du ruban d'air
          float alongEnv = sin(fX * 3.14159265);
          alongEnv = pow(max(0.0, alongEnv), 1.35);

          // Légère ondulation propre au filament autour de sa ligne de courant
          float centerOffset = (r2 - 0.5) * 0.36 + sin(segCoord * 4.2 + r1 * 6.2831) * 0.11 * (0.4 + uRandomness);
          float distY = abs(fY - centerOffset);
          float ribbonHalfWidth = mix(0.032, 0.088, segRand) * (0.55 + 0.45 * alongEnv);

          float core = exp(-pow(distY / max(0.008, ribbonHalfWidth), 2.0));
          return core * alongEnv * (0.45 + 0.55 * segRand);
        }

        // Particules de poussière poussées le long des lignes de courant courbes
        float dustLayer(vec2 streamCoord, float slope, float scaleX, float scaleY, float advect, float seedOffset) {
          vec2 uvGrid = vec2(streamCoord.x * scaleX - advect, streamCoord.y * scaleY);
          vec2 cell = floor(uvGrid);
          vec2 f = fract(uvGrid);

          vec2 rnd = hash22(cell + vec2(seedOffset, uGustSeed));
          if (rnd.x < 0.42) return 0.0;

          float speedVar = (rnd.y - 0.5) * 0.28;
          vec2 center = vec2(clamp(0.2 + rnd.x * 0.6 + speedVar, 0.12, 0.88), 0.2 + rnd.y * 0.6);
          vec2 delta = alignToSlope(f - center, slope);

          // Étirement aérodynamique le long de la tangente de la ligne de courant
          delta.x *= 0.34;
          delta.y *= 1.85;
          float d = length(delta);
          float size = 0.08 + 0.12 * hash12(cell * 1.7 + seedOffset);
          return smoothstep(size, size * 0.15, d) * (0.45 + 0.55 * rnd.y);
        }

        // Débris / brindilles / feuilles emportées en arc courbe par les tourbillons
        float debrisLayer(vec2 streamCoord, float slope, float advect, float t) {
          vec2 uvGrid = vec2(streamCoord.x * 3.6 - advect * 0.88, streamCoord.y * 4.8);
          vec2 cell = floor(uvGrid);
          vec2 f = fract(uvGrid);

          vec2 rnd = hash22(cell + vec2(17.3, uGustSeed * 1.3));
          if (rnd.x < 0.70) return 0.0;

          float arcY = sin(t * 4.2 + rnd.y * 6.2831 + streamCoord.x * 2.6) * 0.22;
          vec2 center = vec2(0.25 + rnd.x * 0.5, clamp(0.25 + rnd.y * 0.5 + arcY, 0.14, 0.86));
          vec2 delta = alignToSlope(f - center, slope);

          float rot = rnd.x * 6.2831 + t * (3.8 + rnd.y * 5.2) * (rnd.y > 0.5 ? 1.0 : -1.0);
          float c = cos(rot);
          float s = sin(rot);
          vec2 rDelta = vec2(c * delta.x - s * delta.y, s * delta.x + c * delta.y);

          float ell = length(vec2(rDelta.x * 0.52, rDelta.y * 2.35));
          float size = 0.072 + 0.055 * rnd.y;
          return smoothstep(size, size * 0.25, ell);
        }

        void main() {
          float progress = uGustProgress;
          if (progress >= 1.0 || progress < 0.0) {
            discard;
          }

          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);
          // Parallaxe de profondeur uniquement si uMouse != 0 (fond fixe par défaut)
          p += uMouse * (uDepth * 0.18);

          // Direction du vent : alignée sur uGustAngle (ou vent partagé si fourni) + légère variation par rafale
          float angleJitter = (hash12(vec2(uGustSeed, 1.7)) - 0.5) * 0.22 * uRandomness;
          float angle = uGustAngle + angleJitter;
          vec2 windDir = vec2(cos(angle), sin(angle));
          vec2 windPerp = vec2(-windDir.y, windDir.x);

          float coordAlong = dot(p, windDir);
          float coordAcross = dot(p, windPerp);

          // Enveloppe temporelle de la rafale : montée organique, pic pulsé, dissipation douce
          float rise = smoothstep(0.0, 0.30, progress);
          float fall = pow(1.0 - smoothstep(0.30, 1.0, progress), 1.45);
          float surge = 0.80 + 0.20 * sin(progress * 8.5 + uGustSeed);
          float lifeEnvelope = rise * fall * surge;

          float t = uTime * uSpeed;
          float curv = clamp(uStreamCurvature, 0.0, 2.0) * (0.45 + 0.75 * uRandomness);

          // Lignes de courant courbes et tangente locale (différence finie légère)
          float d0 = flowDeflect(coordAlong, coordAcross, t);
          float d1 = flowDeflect(coordAlong + 0.06, coordAcross, t);
          float localSlope = ((d1 - d0) / 0.06) * curv;
          vec2 streamCoord = vec2(coordAlong, coordAcross - d0 * curv);

          // Front de rafale irrégulier à lobes courbes (évite l'aspect "barre droite")
          float span = 1.45 * max(1.0, aspect * 0.72);
          float frontCenter = mix(-span, span, progress);
          float laneLead = sin(streamCoord.y * 2.55 + uGustSeed * 1.4) * 0.26
                         + sin(streamCoord.y * 4.85 - uGustSeed * 0.9) * 0.12;
          if (uQualityLevel >= 1) {
            laneLead += snoise(vec2(streamCoord.y * 1.75 + uGustSeed, progress * 1.4)) * 0.28;
          }
          float frontAdvance = laneLead * (0.45 + 0.85 * uRandomness) * clamp(uStreamCurvature, 0.2, 2.0);
          float distToFront = (streamCoord.x - frontAdvance) - frontCenter;

          // Profil asymétrique modulé par couloir de vent (langues allongées et étirées)
          float widthJitter = 0.85 + 0.35 * sin(streamCoord.y * 3.4 + uGustSeed);
          float waveWidth = (distToFront > 0.0 ? 0.28 : 0.68) * widthJitter;
          float waveEnvelope = exp(-pow(distToFront / waveWidth, 2.0));

          // Atténuation douce des bords d'écran pour éviter les coupures nettes
          float localStrength = waveEnvelope * lifeEnvelope * uIntensity;
          if (localStrength <= 0.004) {
            discard;
          }

          // 1. Distorsion optique légère orientée le long de la tangente courbe (HIGH & MEDIUM)
          vec4 baseScene = vec4(0.0);
          if (uHasScreenTex) {
            vec2 flowTangent = normalize(windDir + windPerp * clamp(localSlope, -1.2, 1.2));
            vec2 flowNormal = vec2(-flowTangent.y, flowTangent.x);
            float refractAmp = uDistortionStrength * waveEnvelope * lifeEnvelope * uIntensity;
            vec2 refractShift = (flowTangent * (0.55 + 0.45 * d0) + flowNormal * localSlope * 0.35) * refractAmp;
            vec2 distortedUv = clamp(uv - refractShift, vec2(0.001), vec2(0.999));
            vec4 orig = texture2D(uScreenTex, uv);
            vec4 dist = texture2D(uScreenTex, distortedUv);
            baseScene = mix(orig, dist, clamp(waveEnvelope * lifeEnvelope * 1.05, 0.0, 1.0));
          }

          // 2. Rubans d'air filamenteux et poussières / débris suivant les lignes de courant
          float advect = progress * 3.6 * (0.72 + 0.28 * uSpeed);
          float dens = clamp(uDensity, 0.25, 2.5);
          float dust = 0.0;
          float debris = 0.0;
          float ribbons = 0.0;

          if (uQualityLevel >= 2) {
            ribbons += streamlineRibbons(streamCoord, advect * 1.15, dens, 1.3) * 0.62;
            ribbons += streamlineRibbons(streamCoord, advect * 1.48, dens * 1.35, 5.7) * 0.46;
            ribbons += streamlineRibbons(streamCoord, advect * 0.88, dens * 0.78, 9.4) * 0.34;
            dust += dustLayer(streamCoord, localSlope, 4.4 * dens, 9.2 * dens, advect * 1.18, 1.1) * 0.75;
            dust += dustLayer(streamCoord, localSlope, 7.0 * dens, 13.5 * dens, advect * 1.48, 7.9) * 0.55;
            debris += debrisLayer(streamCoord, localSlope, advect * 0.96, t) * 0.85;
          } else if (uQualityLevel >= 1) {
            ribbons += streamlineRibbons(streamCoord, advect * 1.18, dens, 1.3) * 0.65;
            ribbons += streamlineRibbons(streamCoord, advect * 1.45, dens * 1.25, 5.7) * 0.42;
            dust += dustLayer(streamCoord, localSlope, 5.0 * dens, 10.5 * dens, advect * 1.25, 1.1) * 0.78;
            debris += debrisLayer(streamCoord, localSlope, advect * 0.92, t) * 0.65;
          } else {
            ribbons += streamlineRibbons(streamCoord, advect * 1.15, dens, 1.3) * 0.62;
            dust += dustLayer(streamCoord, localSlope, 4.0 * dens, 8.2 * dens, advect * 1.2, 1.1) * 0.72;
          }

          // Légère brume diffuse uniquement modulée par les lignes de courant (jamais une barre opaque)
          float mistGlow = 0.0;
          if (uQualityLevel >= 2) {
            float mNoise = fbm2D(vec2(streamCoord.x * 1.35 - advect * 0.75, streamCoord.y * 3.4) * uSwirlScale + uGustSeed * 0.1, 3);
            mistGlow = smoothstep(0.18, 0.78, mNoise) * 0.13;
          } else if (uQualityLevel >= 1) {
            float mNoise = snoise(vec2(streamCoord.x * 1.45 - advect * 0.75, streamCoord.y * 3.2) * uSwirlScale + uGustSeed * 0.1);
            mistGlow = smoothstep(0.16, 0.78, mNoise) * 0.11;
          } else {
            mistGlow = 0.06 * (0.5 + 0.5 * sin(streamCoord.y * 6.5 + uGustSeed));
          }

          float particlesAlpha = (dust * 0.56 + debris * 0.66) * uDebrisAmount * localStrength;
          float ribbonsAlpha = (ribbons * 0.34 + mistGlow) * localStrength;
          float totalOverlayAlpha = clamp(particlesAlpha + ribbonsAlpha, 0.0, 0.70);

          vec3 baseWindCol = uUseCustomColor ? uWindColor : mix(uPaletteAccent, vec3(0.92, 0.95, 1.0), 0.65);
          vec3 debrisCol = mix(baseWindCol, vec3(0.72, 0.68, 0.60), 0.35);
          vec3 overlayCol = mix(baseWindCol, debrisCol, clamp(debris * 1.2, 0.0, 0.7));

          if (uHasScreenTex) {
            vec3 outRgb = baseScene.rgb * (1.0 - totalOverlayAlpha) + overlayCol * totalOverlayAlpha;
            float outA = clamp(max(baseScene.a, totalOverlayAlpha), 0.0, 1.0);
            gl_FragColor = vec4(outRgb, outA);
          } else {
            if (totalOverlayAlpha <= 0.004) {
              discard;
            }
            gl_FragColor = vec4(overlayCol, totalOverlayAlpha);
          }
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = -7

    this.mesh.onBeforeRender = (renderer) => {
      if (!this.material) return
      if (this.currentQuality === 'LOW') {
        this.material.uniforms.uHasScreenTex.value = false
        this.material.blending = THREE.NormalBlending
        return
      }

      renderer.getDrawingBufferSize(this.dbSize)
      const w = Math.floor(this.dbSize.x)
      const h = Math.floor(this.dbSize.y)
      if (w <= 0 || h <= 0) return

      if (!this.frameTex || this.frameTex.image.width !== w || this.frameTex.image.height !== h) {
        if (this.frameTex) this.frameTex.dispose()
        this.frameTex = new THREE.FramebufferTexture(w, h)
        this.frameTex.magFilter = THREE.LinearFilter
        this.frameTex.minFilter = THREE.LinearFilter
        this.frameTex.wrapS = THREE.ClampToEdgeWrapping
        this.frameTex.wrapT = THREE.ClampToEdgeWrapping
      }

      renderer.copyFramebufferToTexture(this.frameTex)
      this.material.uniforms.uScreenTex.value = this.frameTex
      this.material.uniforms.uHasScreenTex.value = true
      this.material.blending = THREE.CustomBlending
      this.material.blendSrc = THREE.OneFactor
      this.material.blendDst = THREE.ZeroFactor
      this.material.blendEquation = THREE.AddEquation
    }

    this.scene.add(this.mesh)
  }

  public init(): void {}

  private startGust(now: number, seed?: number): void {
    const speed = Math.max(0.3, this.props.speed ?? 1.3)
    const randomness = this.props.randomness ?? 0.45
    const speedJitter = 1.0 + (Math.random() - 0.5) * 0.35 * randomness
    this.isActive = true
    this.gustStartTime = now
    this.activeDuration = Math.max(0.75, 1.65 / speed / Math.max(0.6, speedJitter))

    if (this.material) {
      this.material.uniforms.uGustSeed.value = seed ?? Math.random() * 777.0 + 1.0
    }
  }

  public update(_delta: number, time: number): void {
    if (!this.material || !this.mesh) return

    // Lecture seule du vecteur de vent partagé de la scène s'il existe et est suivi
    if ((this.props.followSceneWind ?? true) && this.sharedWindUniform) {
      const wv = this.sharedWindUniform.value
      const magSq = wv.x * wv.x + wv.y * wv.y
      if (magSq > 1e-6) {
        this.material.uniforms.uGustAngle.value = Math.atan2(wv.y, wv.x)
      }
    }

    if (this.startTime === null) {
      this.startTime = time
      const interval = Math.max(1.0, this.props.gustInterval ?? 4.0)
      this.nextGustTime = time + Math.min(1.15, interval * 0.35)
    }

    if (this.pendingManualTrigger) {
      this.pendingManualTrigger = false
      this.startGust(time)
    } else if (!this.isActive && time >= this.nextGustTime) {
      this.startGust(time)
    }

    let progress = 1.0
    if (this.isActive) {
      const elapsed = time - this.gustStartTime
      if (elapsed >= this.activeDuration) {
        this.isActive = false
        const interval = Math.max(1.0, this.props.gustInterval ?? 4.0)
        this.nextGustTime = time + interval * (0.7 + Math.random() * 0.85)
      } else {
        progress = elapsed / this.activeDuration
      }
    }

    this.mesh.visible = progress < 1.0
    this.material.uniforms.uGustProgress.value = progress
  }

  public triggerEvent(event: RareEventTrigger): void {
    if (event.type === 'wind_gust') {
      this.pendingManualTrigger = true
    }
  }

  public updateProps(newProps: Partial<WindGustProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.windColor !== undefined) {
      this.windColorVec.set(newProps.windColor)
      this.material.uniforms.uWindColor.value = this.windColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.gustAngle !== undefined)
      this.material.uniforms.uGustAngle.value = newProps.gustAngle
    if (newProps.gustInterval !== undefined)
      this.material.uniforms.uGustInterval.value = newProps.gustInterval
    if (newProps.swirlScale !== undefined)
      this.material.uniforms.uSwirlScale.value = newProps.swirlScale
    if (newProps.debrisAmount !== undefined)
      this.material.uniforms.uDebrisAmount.value = newProps.debrisAmount
    if (newProps.distortionStrength !== undefined)
      this.material.uniforms.uDistortionStrength.value = newProps.distortionStrength
    if (newProps.streamCurvature !== undefined)
      this.material.uniforms.uStreamCurvature.value = newProps.streamCurvature
  }

  public onQualityChange(quality: QualityTier): void {
    this.currentQuality = quality
    if (!this.material) return
    const tierVal = quality === 'HIGH' ? 2 : quality === 'MEDIUM' ? 1 : 0
    this.material.uniforms.uQualityLevel.value = tierVal

    if (quality === 'LOW') {
      this.material.uniforms.uHasScreenTex.value = false
      this.material.uniforms.uScreenTex.value = null
      this.material.blending = THREE.NormalBlending
      if (this.frameTex) {
        this.frameTex.dispose()
        this.frameTex = null
      }
    }
  }

  public dispose(): void {
    if (this.frameTex) {
      this.frameTex.dispose()
      this.frameTex = null
    }
    if (this.mesh) {
      this.scene.remove(this.mesh)
      if (this.mesh.geometry) this.mesh.geometry.dispose()
      if (this.material) this.material.dispose()
      this.mesh = null
      this.material = null
    }
  }
}

export const WindGustDefinition: IBrickDefinition<WindGustProps> = {
  type: 'wind_gust',
  category: 'events',
  create: (id, props, context) => new WindGustInstance(id, props, context),
}

BrickRegistry.register(WindGustDefinition)
