/**
 * src/theme-engine/bricks/events/ShootingStarBrick.ts
 *
 * Brique d'Événement Organique : Étoile Filante & Météore Traversant.
 * Météores sur trajectoire rectiligne inclinée entre 20° et 60°, issus d'une
 * région radiante cohérente du ciel, avec durée de traversée réaliste (0,3 à 1,5 s),
 * tête brillante, traînée effilée vers une pointe fine, légère rémanence ionisée
 * (afterglow), apparition rare et bolide occasionnel à bref éclat terminal.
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

export interface ShootingStarProps {
  /** Teinte de la tête incandescente du météore (défaut #ffffff). */
  starColor?: string
  /** Teinte de la traînée de plasma ionisé (défaut #38bdf8). */
  trailColor?: string
  /** Densité et fréquence relative des météores (0.2 à 2.5, défaut 1.0). */
  density?: number
  /** Vélocité moyenne de traversée (0.2 à 3.0, défaut 1.4). */
  speed?: number
  /** Profondeur Z et réactivité à la parallaxe (0.0 à 1.0, défaut 0.4). */
  depth?: number
  /** Radiance et émission lumineuse de la traînée (0.2 à 3.0, défaut 1.25). */
  intensity?: number
  /** Variabilité des positions, durées et micro-dispersion autour du radiant (0.0 à 1.0, défaut 0.45). */
  randomness?: number
  /** Angle d'incidence nominal en radians (-2.0 à 2.0, défaut -0.65). */
  angle?: number
  /** Longueur d'étirement de la traînée de plasma (0.3 à 2.5, défaut 1.2). */
  trailLength?: number
  /** Intervalle moyen en secondes entre apparitions rares (1.0 à 15.0, défaut 3.0). */
  starInterval?: number
  /** Intensité de la fragmentation légère en fin de course (0.0 à 1.5, défaut 0.65). */
  fragmentation?: number
  /** Richesse de la teinte spectrale colorée le long de la traînée (0.0 à 1.0, défaut 0.6). */
  colorShift?: number
  /** Persistance lumineuse (rémanence) du sillage ionisé après passage (0.0 à 1.5, défaut 0.55). */
  afterglow?: number
  /** Probabilité qu'un météore soit un bolide avec bref éclat lumineux (0.0 à 1.0, défaut 0.22). */
  bolideChance?: number
  /** Dispersion angulaire autour de la région radiante commune (0.0 à 1.0, défaut 0.18). */
  radiantSpread?: number
}

export class ShootingStarInstance implements IBrickInstance {
  readonly id: string
  readonly type = 'shooting_star'

  private mesh: THREE.Mesh | null = null
  private material: THREE.ShaderMaterial | null = null
  private scene: THREE.Scene
  private props: ShootingStarProps
  private starColorVec: THREE.Color
  private trailColorVec: THREE.Color

  private startTime: number | null = null
  private nextSpawnTime = 1.25
  private isActive = false
  private starStartTime = 0
  private activeDuration = 1.05
  private pendingManualTrigger = false

  constructor(id: string, props: ShootingStarProps = {}, context: BrickContext) {
    this.id = id
    this.props = { ...props }
    this.scene = context.scene

    this.starColorVec = new THREE.Color(props.starColor ?? '#ffffff')
    this.trailColorVec = new THREE.Color(props.trailColor ?? '#38bdf8')

    const density = props.density ?? 1.0
    const speed = props.speed ?? 1.4
    const depth = props.depth ?? 0.4
    const intensity = props.intensity ?? 1.25
    const randomness = props.randomness ?? 0.45
    const angle = props.angle ?? -0.65
    const trailLength = props.trailLength ?? 1.2
    const starInterval = props.starInterval ?? 3.0
    const fragmentation = props.fragmentation ?? 0.65
    const colorShift = props.colorShift ?? 0.6
    const afterglow = props.afterglow ?? 0.55
    const radiantSpread = props.radiantSpread ?? 0.18

    const geometry = new THREE.PlaneGeometry(2, 2)

    this.material = new THREE.ShaderMaterial({
      uniforms: {
        uTime: context.sharedUniforms.uTime,
        uResolution: context.sharedUniforms.uResolution,
        uMouse: context.sharedUniforms.uMouse,
        uPaletteAccent: context.sharedUniforms.uPaletteAccent,
        uStarColor: { value: this.starColorVec },
        uTrailColor: { value: this.trailColorVec },
        uUseCustomColor: { value: Boolean(props.trailColor) },
        uDensity: { value: density },
        uSpeed: { value: speed },
        uDepth: { value: depth },
        uIntensity: { value: intensity },
        uRandomness: { value: randomness },
        uAngle: { value: angle },
        uTrailLength: { value: trailLength },
        uStarInterval: { value: starInterval },
        uFragmentation: { value: fragmentation },
        uColorShift: { value: colorShift },
        uAfterglow: { value: afterglow },
        uRadiantSpread: { value: radiantSpread },
        uStarSeed: { value: 7.3 },
        uStarProgress: { value: 1.0 },
        uTransitRatio: { value: 0.72 },
        uIsBolide: { value: 0.0 },
        uBolidePeak: { value: 0.68 },
        uQualityLevel: {
          value: context.quality === 'HIGH' ? 2 : context.quality === 'MEDIUM' ? 1 : 0,
        },
      },
      vertexShader: /* glsl */ `
        varying vec2 vUv;
        void main() {
          vUv = uv;
          gl_Position = vec4(position.xy, -0.98, 1.0);
        }
      `,
      fragmentShader: /* glsl */ `
        uniform float uTime;
        uniform vec2 uResolution;
        uniform vec2 uMouse;
        uniform vec3 uPaletteAccent;
        uniform vec3 uStarColor;
        uniform vec3 uTrailColor;
        uniform bool uUseCustomColor;
        uniform float uDensity;
        uniform float uSpeed;
        uniform float uDepth;
        uniform float uIntensity;
        uniform float uRandomness;
        uniform float uAngle;
        uniform float uTrailLength;
        uniform float uStarInterval;
        uniform float uFragmentation;
        uniform float uColorShift;
        uniform float uAfterglow;
        uniform float uRadiantSpread;
        uniform float uStarSeed;
        uniform float uStarProgress;
        uniform float uTransitRatio;
        uniform float uIsBolide;
        uniform float uBolidePeak;
        uniform int uQualityLevel;
        varying vec2 vUv;

        ${GLSL_NOISE_2D}
        ${GLSL_HASH}

        void main() {
          float progress = uStarProgress;
          if (progress >= 1.0 || progress < 0.0) {
            discard;
          }

          vec2 uv = vUv;
          float aspect = uResolution.x / max(1.0, uResolution.y);
          vec2 p = (uv - 0.5) * vec2(aspect, 1.0);

          // Parallaxe perspective (nulle par défaut lorsque uMouse = 0)
          p += uMouse * (uDepth * 0.15);

          float seed = uStarSeed;
          float r1 = hash12(vec2(seed, 2.3));
          float r2 = hash12(vec2(seed, 5.9));
          float r3 = hash12(vec2(seed, 8.7));
          float r4 = hash12(vec2(seed, 14.1));

          // 1. Direction cohérente issue d'une même région radiante du ciel,
          //    trajectoire strictement rectiligne inclinée entre 20° et 60° (0.349 à 1.047 rad)
          float horizSign = cos(uAngle) >= 0.0 ? 1.0 : -1.0;
          float nominalPitch = clamp(asin(clamp(abs(sin(uAngle)), 0.0, 1.0)), 0.349066, 1.047198);
          vec2 nominalDir = vec2(horizSign * cos(nominalPitch), -sin(nominalPitch));

          // Région radiante commune haute dans le ciel (en amont de nominalDir)
          vec2 radiantPos = vec2(-horizSign * aspect * 0.36, 0.68) - nominalDir * 1.95;

          // Point d'apparition dans la moitié haute / médiane du ciel
          float startX = (r3 - 0.5) * aspect * 0.85 - nominalDir.x * 0.24;
          float startY = 0.08 + r4 * 0.36;
          vec2 startPos = vec2(startX, startY);

          // Direction rectiligne depuis le radiant, sans retournement miroir
          vec2 radDir = normalize(startPos - radiantPos);
          float spreadWeight = clamp(0.25 + uRadiantSpread * 0.75, 0.0, 1.0);
          vec2 rawDir = normalize(mix(nominalDir, radDir, spreadWeight));
          float microJitter = (r1 - 0.5) * (0.04 + uRandomness * 0.12) * (0.35 + uRadiantSpread * 0.75);
          float finalPitch = clamp(
            atan(max(0.05, -rawDir.y), max(0.05, abs(rawDir.x))) + microJitter,
            0.349066,
            1.047198
          );
          vec2 dir = vec2(horizSign * cos(finalPitch), -sin(finalPitch));
          vec2 perp = vec2(-dir.y, dir.x);

          // Longueur de traversée réaliste (un bolide survit légèrement plus loin)
          float bolideScale = mix(1.0, 1.52, uIsBolide);
          float travelDist = (0.58 + 0.42 * r2) * mix(1.0, 1.18, uIsBolide);

          // Phases de traversée (0.3–1.5 s) et de rémanence (afterglow)
          float transitRatio = clamp(uTransitRatio, 0.25, 1.0);
          bool inTransit = progress < transitRatio;
          float transitP = clamp(progress / transitRatio, 0.0, 1.0);
          float afterglowP = progress >= transitRatio
            ? clamp((progress - transitRatio) / max(0.001, 1.0 - transitRatio), 0.0, 1.0)
            : 0.0;

          // Mouvement rectiligne avec très légère décélération atmosphérique
          float easedTransit = 1.0 - pow(1.0 - transitP, 1.18);
          float headDistFromStart = travelDist * easedTransit;
          vec2 headPos = startPos + dir * headDistFromStart;

          // Enveloppe d'éclat de la tête : allumage rapide puis extinction complète avant endPos
          float headLife = inTransit
            ? smoothstep(0.0, 0.10, transitP) * pow(1.0 - smoothstep(0.68, 1.0, transitP), 1.55)
            : 0.0;

          // Bolide occasionnel : bref éclat intense vers uBolidePeak
          float flashDistToPeak = (transitP - uBolidePeak) / 0.052;
          float bolideBurst = uIsBolide * exp(-flashDistToPeak * flashDistToPeak);
          float flareBoost = 1.0 + bolideBurst * 1.45;

          // Projection orthogonale sur la droite de trajectoire
          vec2 fromStart = p - startPos;
          float sAlong = dot(fromStart, dir);
          float sAcross = abs(dot(fromStart, perp));
          float distBehind = headDistFromStart - sAlong;

          // 2. Tête brillante (noyau ponctuel incandescent + coma allongée)
          vec2 dHead = p - headPos;
          float headRadius = 0.0034 * (0.7 + 0.3 * clamp(uIntensity, 0.3, 2.5)) * mix(1.0, 1.32, uIsBolide);
          vec2 headLocal = vec2(dot(dHead, dir) * 0.78, dot(dHead, perp) * 1.35);
          float headDist = length(headLocal);
          float headCore = (exp(-headDist / (headRadius * 0.52)) * 2.6 + exp(-headDist / (headRadius * 2.4)) * 0.72) * headLife;

          // Halo d'éclat bref spécifique au bolide
          float burstHalo = 0.0;
          if (uIsBolide > 0.5 && inTransit && bolideBurst > 0.02) {
            burstHalo = exp(-headDist / (headRadius * 11.0)) * bolideBurst * 1.35;
          }

          // 3. Traînée effilée qui ne dépasse jamais derrière startPos et s'affine vers la pointe
          float maxTrailLen = min(
            headDistFromStart,
            (0.36 + 0.20 * r2) * uTrailLength * mix(1.0, 1.38, uIsBolide)
          );
          float trailLight = 0.0;
          float trailCore = 0.0;
          float tailU = 0.0;

          if (inTransit && sAlong >= 0.0 && distBehind >= 0.0 && distBehind < maxTrailLen) {
            tailU = distBehind / max(0.001, maxTrailLen);
            float longitudinalDecay = pow(1.0 - tailU, 2.35);

            // Profil effilé : fin près de la tête, rétrécissant vers une pointe nette en queue
            float coreWidth = mix(0.00165 * bolideScale, 0.00028, pow(tailU, 0.65));
            float haloWidth = mix(0.0032 * bolideScale, 0.0007, pow(tailU, 0.75));

            float coreProfile = exp(-sAcross / coreWidth);
            float haloProfile = exp(-sAcross / haloWidth);

            // Micro-turbulence de sillage sur HIGH uniquement
            float sillage = 1.0;
            if (uQualityLevel >= 2) {
              float sn = snoise(vec2(distBehind * 28.0 - uTime * 3.0, sAcross * 120.0 + seed));
              sillage = 0.88 + sn * 0.20 * uRandomness;
            }

            trailCore = coreProfile * pow(1.0 - tailU, 3.1) * 1.35 * headLife;
            trailLight = (haloProfile * 0.78 + coreProfile * 0.72) * longitudinalDecay * sillage * headLife;
          }

          // 4. Légère rémanence ionisée (afterglow) le long du sillage déjà parcouru [0, headDistFromStart]
          float afterglowLight = 0.0;
          float pathU = clamp(sAlong / max(0.001, travelDist), 0.0, 1.0);
          if (uAfterglow > 0.01 && sAlong >= 0.0 && sAlong <= headDistFromStart) {
            float passProgress = (1.0 - pow(max(0.0, 1.0 - pathU), 0.847)) * transitRatio;
            float elapsedSincePass = max(0.0, progress - passProgress);
            float wakeAge = elapsedSincePass / max(0.08, 1.0 - passProgress);

            // L'ablation atmosphérique rémanente est plus visible au cœur de la traversée
            float ablationZone = smoothstep(0.05, 0.25, pathU) * smoothstep(1.0, 0.65, pathU);
            float wakeFade = exp(-wakeAge * mix(4.6, 2.6, uIsBolide)) * (1.0 - smoothstep(0.55, 1.0, afterglowP));
            float wakeWidth = mix(0.0014, 0.0028, min(1.0, wakeAge)) * mix(1.0, 1.35, uIsBolide);
            float wakeStreak = exp(-sAcross / wakeWidth) * ablationZone * wakeFade;

            afterglowLight = wakeStreak * 0.28 * uAfterglow * mix(1.0, 1.65, uIsBolide);

            // Nœud lumineux résiduel à l'endroit du bref éclat du bolide
            if (uIsBolide > 0.5) {
              float peakEased = 1.0 - pow(1.0 - uBolidePeak, 1.18);
              vec2 burstPos = startPos + dir * (travelDist * peakEased);
              float burstAge = max(0.0, progress - uBolidePeak * transitRatio);
              float burstRem = exp(-burstAge * 5.2) * (1.0 - afterglowP);
              float burstDist = length(p - burstPos);
              afterglowLight += exp(-burstDist / 0.0075) * burstRem * 0.55 * uAfterglow;
            }
          }

          // 5. Fragmentation légère en fin de course (HIGH & MEDIUM, plus marquée sur bolide)
          float fragLight = 0.0;
          float fragWarmth = 0.0;
          if (uQualityLevel >= 1 && uFragmentation > 0.02 && inTransit && transitP > 0.48) {
            int fragCount = uQualityLevel >= 2 ? 3 : 2;
            for (int i = 0; i < 3; i++) {
              if (i >= fragCount) break;
              float fi = float(i);
              float splitAt = 0.48 + 0.07 * fi;
              if (transitP > splitAt) {
                float fp = (transitP - splitAt) / (1.0 - splitAt);
                float side = (mod(fi, 2.0) < 0.5 ? 1.0 : -1.0) * (0.009 + 0.009 * hash12(vec2(seed, 30.0 + fi)));
                // Chaque fragment décélère derrière la tête tout en gardant une trajectoire rectiligne
                float lag = (0.042 + 0.036 * fi) * pow(fp, 1.3);
                vec2 fragPos = headPos - dir * lag + perp * (side * fp * 1.4);

                vec2 fd = p - fragPos;
                float fAlong = -dot(fd, dir);
                float fAcross = abs(dot(fd, perp));
                float fFade = smoothstep(0.0, 0.12, fp) * pow(1.0 - fp, 1.9);

                float fPoint = exp(-length(fd) / 0.0021) * 1.0;
                float fStreak = (fAlong > 0.0 && fAlong < 0.048)
                  ? exp(-fAcross / 0.0012) * pow(1.0 - fAlong / 0.048, 2.2) * 0.65
                  : 0.0;

                float contrib = (fPoint + fStreak) * fFade * uFragmentation * mix(0.75, 1.4, uIsBolide);
                fragLight += contrib;
                fragWarmth += contrib;
              }
            }
          }

          float headTotal = headCore * flareBoost + burstHalo;
          float totalLight = (headTotal + trailLight * 1.15 + trailCore * 0.55 + afterglowLight + fragLight) * uIntensity;

          if (totalLight <= 0.004) {
            discard;
          }

          // Teinte spectrale réaliste : cœur incandescent blanc, traînée ionisée cyan/accent,
          // refroidissement doux ambré sur la queue et la rémanence
          vec3 baseTrail = uUseCustomColor ? uTrailColor : uPaletteAccent;
          vec3 coolTail = vec3(0.95, 0.66, 0.40);
          float effectiveTailU = max(tailU, afterglowLight > 0.01 ? pathU * 0.6 : 0.0);
          vec3 ionizedColor = mix(baseTrail, coolTail, smoothstep(0.32, 0.95, effectiveTailU) * uColorShift * 0.45);
          vec3 trailMixColor = mix(uStarColor, ionizedColor, clamp(uColorShift * (0.35 + effectiveTailU * 0.75), 0.0, 0.95));

          float headDominance = clamp((headTotal + trailCore) / max(0.001, headTotal + trailLight + trailCore + afterglowLight), 0.0, 1.0);
          vec3 finalRgb = mix(trailMixColor, uStarColor, headDominance * 0.92);
          finalRgb = mix(finalRgb, vec3(1.0, 0.78, 0.48), clamp(fragWarmth * 0.65, 0.0, 0.85));
          // Légère teinte chaude/émeraude-or sur l'éclat d'un bolide
          finalRgb = mix(finalRgb, vec3(1.0, 0.96, 0.84), clamp(bolideBurst * 0.45, 0.0, 0.6));

          float alpha = clamp(totalLight * 0.88, 0.0, 0.96);
          gl_FragColor = vec4(finalRgb, alpha);
        }
      `,
      transparent: true,
      depthWrite: false,
      depthTest: false,
    })

    this.mesh = new THREE.Mesh(geometry, this.material)
    this.mesh.frustumCulled = false
    this.mesh.visible = false
    this.mesh.renderOrder = -8
    this.scene.add(this.mesh)
  }

  public init(): void {}

  private spawnStar(now: number, seed?: number): void {
    const speed = Math.max(0.25, this.props.speed ?? 1.4)
    const randomness = THREE.MathUtils.clamp(this.props.randomness ?? 0.45, 0.0, 1.0)
    const afterglow = THREE.MathUtils.clamp(this.props.afterglow ?? 0.55, 0.0, 1.5)
    const bolideChance = THREE.MathUtils.clamp(this.props.bolideChance ?? 0.22, 0.0, 1.0)

    const isBolide = Math.random() < bolideChance
    // Durée de traversée réelle strictement bornée entre 0,3 s et 1,5 s
    const speedVariation = 1.0 + (Math.random() - 0.5) * (0.28 + randomness * 0.45)
    const baseTransit = (isBolide ? 1.05 : 0.78) / speed / Math.max(0.55, speedVariation)
    const transitDuration = THREE.MathUtils.clamp(baseTransit, 0.3, 1.5)

    // Légère rémanence ionisée après la fin de la traversée
    const afterglowDuration = afterglow > 0.01 ? (isBolide ? 0.82 : 0.42) * afterglow : 0.0

    this.isActive = true
    this.starStartTime = now
    this.activeDuration = transitDuration + afterglowDuration

    if (this.material) {
      this.material.uniforms.uStarSeed.value = seed ?? Math.random() * 888.0 + 1.0
      this.material.uniforms.uTransitRatio.value = transitDuration / this.activeDuration
      this.material.uniforms.uIsBolide.value = isBolide ? 1.0 : 0.0
      this.material.uniforms.uBolidePeak.value = 0.56 + Math.random() * 0.24
    }
  }

  public update(_delta: number, time: number): void {
    if (!this.material || !this.mesh) return

    if (this.startTime === null) {
      this.startTime = time
      const interval = Math.max(1.0, this.props.starInterval ?? 3.0)
      this.nextSpawnTime = time + Math.min(1.2, interval * 0.4)
    }

    if (this.pendingManualTrigger) {
      this.pendingManualTrigger = false
      this.spawnStar(time)
    } else if (!this.isActive && time >= this.nextSpawnTime) {
      this.spawnStar(time)
    }

    let progress = 1.0
    if (this.isActive) {
      const elapsed = time - this.starStartTime
      if (elapsed >= this.activeDuration) {
        this.isActive = false
        const interval = Math.max(1.0, this.props.starInterval ?? 3.0)
        const densityFactor = 1.0 / Math.max(0.35, Math.min(2.2, this.props.density ?? 1.0))
        // Apparition rare et non-périodique
        this.nextSpawnTime = time + interval * densityFactor * (0.65 + Math.random() * 1.35)
      } else {
        progress = elapsed / this.activeDuration
      }
    }

    this.mesh.visible = progress < 1.0
    this.material.uniforms.uStarProgress.value = progress
  }

  public triggerEvent(event: RareEventTrigger): void {
    if (event.type === 'shooting_star') {
      this.pendingManualTrigger = true
    }
  }

  public updateProps(newProps: Partial<ShootingStarProps>): void {
    if (!this.material) return
    this.props = { ...this.props, ...newProps }

    if (newProps.starColor !== undefined) {
      this.starColorVec.set(newProps.starColor)
      this.material.uniforms.uStarColor.value = this.starColorVec
    }
    if (newProps.trailColor !== undefined) {
      this.trailColorVec.set(newProps.trailColor)
      this.material.uniforms.uTrailColor.value = this.trailColorVec
      this.material.uniforms.uUseCustomColor.value = true
    }
    if (newProps.density !== undefined) this.material.uniforms.uDensity.value = newProps.density
    if (newProps.speed !== undefined) this.material.uniforms.uSpeed.value = newProps.speed
    if (newProps.depth !== undefined) this.material.uniforms.uDepth.value = newProps.depth
    if (newProps.intensity !== undefined)
      this.material.uniforms.uIntensity.value = newProps.intensity
    if (newProps.randomness !== undefined)
      this.material.uniforms.uRandomness.value = newProps.randomness
    if (newProps.angle !== undefined) this.material.uniforms.uAngle.value = newProps.angle
    if (newProps.trailLength !== undefined)
      this.material.uniforms.uTrailLength.value = newProps.trailLength
    if (newProps.starInterval !== undefined)
      this.material.uniforms.uStarInterval.value = newProps.starInterval
    if (newProps.fragmentation !== undefined)
      this.material.uniforms.uFragmentation.value = newProps.fragmentation
    if (newProps.colorShift !== undefined)
      this.material.uniforms.uColorShift.value = newProps.colorShift
    if (newProps.afterglow !== undefined)
      this.material.uniforms.uAfterglow.value = newProps.afterglow
    if (newProps.radiantSpread !== undefined)
      this.material.uniforms.uRadiantSpread.value = newProps.radiantSpread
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

export const ShootingStarDefinition: IBrickDefinition<ShootingStarProps> = {
  type: 'shooting_star',
  category: 'events',
  create: (id, props, context) => new ShootingStarInstance(id, props, context),
}

BrickRegistry.register(ShootingStarDefinition)
