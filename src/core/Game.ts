import * as THREE from 'three/webgpu';
import { Physics } from './Physics';
import { PhysicsChunks } from './PhysicsChunks';
import { Input, detectTouch } from './Input';
import type { System } from './System';
import { Renderer, type Quality } from '../render/Renderer';
import { pregenerateWorld, type GenStats } from '../world/GenWorker';
import { Terrain, heightAt, biomeWeights, surfaceAt, snowAt, type Surface, WORLD_SIZE } from '../world/Terrain';
import { SHADOW_HALF, SHADOW_HALF_LOW } from '../world/config';
import { createSky, skyFog, skyU, skyDirs, dayU, glintU, SKY_CLASSIC } from '../world/Sky';
import { TimeOfDay } from '../world/TimeOfDay';
import { Weather } from '../world/Weather';
import { Rainbow } from '../world/Rainbow';
import { waterTod, waterRain } from '../world/Water';
import { gradeU } from '../render/Renderer';
import { theme, themeEvents, applyThemeCss, setTheme, themeForDate, resolveTheme, themeSource } from '../theme/theme';
import { Dress } from '../theme/Dress';
import { createWater } from '../world/Water';
import { Loader, nextPaint } from '../ui/Loader';
import { Flora, fadeCam, fadeTarget, sunDirU } from '../world/Flora';
import { Particles } from '../world/Particles';
import { Fauna } from '../world/Fauna';
import { Reef } from '../world/Reef';
import { Cave } from '../world/Cave';
import { Lighthouse } from '../world/Lighthouse';
import { Shipwreck } from '../world/Shipwreck';
import { Docks, DECK_Y } from '../world/Docks';
import { Islets, isletWaterTexture } from '../world/Islet';
import { ISLETS } from '../world/config';
import { Atmosphere } from '../world/Atmosphere';
import { offshore, atOffshore, shoreRadius, nearestLand } from '../world/Shore';
import { ATMOS, BIOME_COUNT, BIOME_NAMES, Biome } from '../world/Biomes';
import { Player } from '../player/Player';
import { CameraRig } from '../player/CameraRig';
import { Mount } from '../player/Mount';
import { loadMountArt } from '../player/MountArt';
import { loadWearables } from '../player/Wearables';
import type { Fishing } from '../game/Fishing';
import type { BuildMode } from '../build/BuildMode';
import { MountPicker } from '../ui/MountPicker';
import { isMountUnlocked, mountById, unlockedMounts } from '../player/MountDefs';
import { Hud } from '../ui/Hud';
import { TouchControls } from '../ui/TouchControls';
import { AudioEngine } from '../audio/Audio';
import { Gameplay } from '../game/Gameplay';
import { beginLoadTiming, type LoadTiming } from './LoadTiming';

const SPAWN = new THREE.Vector2(0, 6);
/** Order 49 palettes layered over the theme: deep blue night, warm golden hour */
const NIGHT = { zenith: '#050b22', mid: '#0f1c44', low: '#1b2a58', horizon: '#2a3a68', fog: '#16203c', sun: '#a9bcff', hemiSky: '#46578f', hemiGround: '#151a2a', moonI: 0.75, water: '#5a6aa0', grade: '#c4cdf0' };
const TWILIGHT = { zenith: '#3a4482', mid: '#c28aa0', low: '#f4a37a', horizon: '#ffb46c', fog: '#e0a488', sun: '#ff9850', hemiSky: '#e0a8b0', water: '#ffd0b0', grade: '#fff0e0' };

/** Order 50 overcast sky tints (scaled down at night) */
const OVERCAST = { rain: '#8e98a4', snow: '#c8d0da', halloween: '#6c5f88' };
/** Order 50e: rain streak colour (Halloween gets a violet drizzle) */
const RAIN_TINT = { plain: '#cbd6e6', halloween: '#c2a8ee' };

const CAVE_FOG = new THREE.Color('#0b0912'), CAVE_SUN = new THREE.Color('#ffd9a8'), CAVE_SKY = new THREE.Color('#6a5a9a'), CAVE_GR = new THREE.Color('#1a2a30');

export class Game {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(50, window.innerWidth / window.innerHeight, 0.1, 2000);
  renderer!: Renderer;
  physics = new Physics();
  /** streamed terrain colliders (null with ?trimesh / ?fullphys) */
  physChunks: PhysicsChunks | null = null;
  input!: Input;
  systems: System[] = [];
  sun!: THREE.DirectionalLight;
  hemi!: THREE.HemisphereLight;
  sky!: THREE.Mesh;
  player!: Player;
  rig!: CameraRig;
  mount!: Mount;
  fishing: Fishing | null = null;
  private fishingP: Promise<Fishing> | null = null;
  build: BuildMode | null = null;
  private buildP: Promise<BuildMode> | null = null;
  private buildWait: ((b: BuildMode) => void)[] = [];
  mountPicker!: MountPicker;
  flora!: Flora;
  particles!: Particles;
  fauna!: Fauna;
  reef!: Reef;
  cave!: Cave;
  lighthouse!: Lighthouse;
  wreck!: Shipwreck;
  /** Order 51b: jetties on the main island and every islet; the rowboat ties up at one */
  docks!: Docks;
  /** archipelago islets (Order 42): generated + streamed in near the camera */
  islets!: Islets;
  /** height fog + aerial perspective (TSL fog node driven by `fog`) */
  atmos!: Atmosphere;
  get fogState() { return this.fog; }
  /** 0..1 eased blend toward the cave atmosphere */
  caveK = 0;
  private hiddenForCave: THREE.Object3D[] = [];
  hud!: Hud;
  terrain!: Terrain;
  audio = new AudioEngine();
  touch: TouchControls | null = null;
  play!: Gameplay;
  readonly isTouch = detectTouch();
  /** debug/test helper */
  heightAt = heightAt;
  coast = { offshore, atOffshore, shoreRadius, nearestLand };
  ready = false;
  loadTiming!: LoadTiming;
  /** how the world grids were generated (Order 39a) */
  genStats: GenStats | null = null;
  /** blended biome weights around the player (smoothed) */
  biome = new Float32Array(BIOME_COUNT);
  private timer = new THREE.Timer();
  elapsed = 0;
  private fog = new THREE.Fog('#cfe3ea', 70, 330);
  private shore = { dist: 30, pan: 0, t: 0 };
  private forest = { v: 0, t: 0 };
  private tmpW = new Float32Array(BIOME_COUNT);
  private water!: THREE.Mesh;
  /** day/night clock (Order 49); ?time= freezes it for tests */
  time = new TimeOfDay();
  /** Order 50 weather (showers come and go; winter snows); ?weather= pins it for tests */
  weather = new Weather();
  rainbow = new Rainbow();

  async start(container: HTMLElement) {
    const params = new URLSearchParams(location.search);
    this.loadTiming = beginLoadTiming();
    const loader = new Loader();
    loader.set(0.03, 'start');
    const P: Record<string, number> = { physics: 0.1, terrain: 0.18, water: 0.24, flora: 0.33, cave: 0.38, fauna: 0.42, reef: 0.48, renderer: 0.55, gameplay: 0.59, dress: 0.63, compile: 0.98, settle: 0.99 };
    /** mark + advance the loading bar; `paint` yields so the bar visibly moves (only at a few heavy points). */
    const lap = async (n: string, paint = false) => { this.loadTiming.mark(n); loader.set(P[n] ?? 0, n); if (paint) await nextPaint(); };
    // world grids generate in Web Workers while the renderer + physics start up (Order 39a)
    const gen = pregenerateWorld();
    const q0 = params.get('q');
    const startQuality: Quality = q0 === 'low' || q0 === 'high' ? q0 : this.isTouch ? 'low' : 'high';
    this.renderer = new Renderer(container, params.has('webgl'), startQuality);
    this.input = new Input(this.renderer.renderer.domElement);
    await this.physics.init();
    this.genStats = await gen;
    this.loadTiming.mark('gen');

    // --- World ---
    this.scene.fog = this.fog;
    this.atmos = new Atmosphere(this.fog);
    (this.scene as unknown as { fogNode: THREE.Node }).fogNode = this.atmos.node;
    this.atmos.setTheme(theme.id); this.atmos.snap();
    themeEvents.on(() => this.atmos.setTheme(theme.id));
    this.sky = createSky();
    this.scene.add(this.sky);
    this.scene.add(this.rainbow.mesh);
    this.hemi = new THREE.HemisphereLight('#cfe9ff', '#e9c995', 1.5);
    this.scene.add(this.hemi);
    this.sun = new THREE.DirectionalLight('#fff0d8', 3.0);
    this.sun.castShadow = true;
    this.sun.shadow.mapSize.set(2048, 2048);
    const sc = this.sun.shadow.camera;
    sc.left = -SHADOW_HALF; sc.right = SHADOW_HALF; sc.top = SHADOW_HALF; sc.bottom = -SHADOW_HALF; sc.near = 1; sc.far = 180;
    // layer 1 = shadow-only stand-ins (Flora.shadowProxies): the sun's shadow camera sees layers 0 + 1, the main camera only 0
    sc.layers.enable(1);
    this.sun.shadow.bias = -0.0004;
    this.sun.shadow.normalBias = 0.03;
    this.sun.shadow.radius = 3;
    this.scene.add(this.sun, this.sun.target);

    await lap('physics', true);
    this.terrain = new Terrain();
    // streaming knobs for tests: ?stream=<m> radius, ?tilecap=<n> memory cap (Orders 39b/39c)
    { const r = Number(params.get('stream')), c = Number(params.get('tilecap')); if (r > 0) this.terrain.streamRadius = r; if (c > 0) this.terrain.tileCap = c; }
    this.terrain.stream(SPAWN.x, SPAWN.y, Infinity);
    await lap('terrain');
    this.scene.add(this.terrain.mesh);
    if (params.has('trimesh')) this.physics.addTrimesh(this.terrain.vertices, this.terrain.indices);
    else if (params.has('fullphys')) this.physics.addHeightfield(this.terrain.heights, this.terrain.segments, WORLD_SIZE);
    else { this.physChunks = new PhysicsChunks(this.physics, this.terrain.heights, this.terrain.segments, WORLD_SIZE); this.physChunks.update(SPAWN.x, SPAWN.y); }
    const isletTex = ISLETS.map(() => isletWaterTexture());
    this.water = createWater(this.terrain.heightTexture, isletTex);
    this.islets = new Islets(this.terrain.material, this.physics, isletTex);
    if (params.get('islet') === 'off') this.islets.radius = -1;
    this.scene.add(this.islets.group);
    this.scene.add(this.water);
    await lap('water');
    this.flora = new Flora(this.physics, SPAWN);
    this.terrain.bakeAO(this.flora.aoPoints);
    await lap('flora', true);
    this.cave = new Cave(this.physics);
    this.scene.add(this.cave.outside, this.cave.interior);
    this.lighthouse = new Lighthouse(this.physics, this.flora);
    this.scene.add(this.lighthouse.group);
    this.wreck = new Shipwreck(this.physics);
    this.scene.add(this.wreck.group);
    this.docks = new Docks(this.physics, [this.lighthouse.pos, this.wreck.pos, this.cave.outsideSpot]);
    this.scene.add(this.docks.group);
    await lap('cave');
    this.scene.add(this.flora.group);
    this.particles = new Particles();
    this.scene.add(this.particles.group);
    this.fauna = new Fauna(this.flora.flowerSpots, this.flora.spots.filter((q) => q.name === 'lily').map((q) => ({ x: q.x, z: q.z, r: 0.42 * q.sc * 0.92 })));
    this.fauna.setTheme(theme.id);
    themeEvents.on(() => this.fauna.setTheme(theme.id));
    const croakR = new THREE.Vector3();
    this.fauna.onCroak = (x, z) => {
      const p = this.player?.position; if (!p) return;
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz) || 1;
      croakR.setFromMatrixColumn(this.camera.matrixWorld, 0);
      this.audio.croak(d, (dx * croakR.x + dz * croakR.z) / d);
    };
    await lap('fauna');
    this.scene.add(this.fauna.group);
    this.reef = new Reef();
    this.scene.add(this.reef.group);
    await lap('reef', true);

    // --- Actors ---
    this.player = new Player(this.physics, this.input, new THREE.Vector3(SPAWN.x, 0, SPAWN.y));
    this.player.solidNear = (x, z) => this.wreck.nearHull(x, z) || this.docks.onDeck(x, z);
    this.scene.add(this.player.object);
    this.rig = new CameraRig(this.camera, this.input, this.player);
    this.fauna.blockers = (x, z) => this.build?.occupiedAt(x, z) ?? false;

    // --- Audio hooks ---
    this.player.onStep = (p, run) => {
      const surf = this.surfaceUnder(p);
      this.audio.footstep(surf, run ? 1.25 : 1);
      this.play?.puzzles?.footstep(p, this.player.facingYaw, surf, run);
    };
    this.player.onJump = () => this.audio.jump();
    this.player.onLand = (p, impact) => this.audio.land(this.surfaceUnder(p), impact);
    this.player.onSwimStart = (p) => { this.audio.splash(0, 0.55, true); this.reef.ring(p.x, p.z, 1.1, 1.3); this.reef.ring(p.x, p.z, 0.6, 0.9); };
    this.player.onSwimEnd = (p) => { this.audio.splash(0, 0.25, false); this.reef.ring(p.x, p.z, 0.7, 1); };
    this.player.onStroke = (p, mov) => { this.audio.stroke(mov); if (mov > 0.2) this.reef.ring(p.x, p.z, 0.55 + mov * 0.2, 1.1); };
    this.reef.onSplash = (x, z, big) => {
      const p = this.player.position, d = Math.hypot(x - p.x, z - p.z);
      this.audio.splash(this.panOf(x, z), Math.max(0, 1 - d / 40) * (big ? 0.55 : 0.3), big);
    };
    // build SFX / onChange wired in ensureBuild()
    this.fauna.school.onSplash = (x, z, big) => {
      const p = this.player.position, d = Math.hypot(x - p.x, z - p.z);
      this.audio.splash(this.panOf(x, z), Math.max(0, 1 - d / 30) * (big ? 0.5 : 0.3), big);
    };

    await this.renderer.init(this.scene, this.camera);
    await lap('renderer', true);
    this.hud = new Hud(this.renderer.backendName);
    this.hud.bindAudio(this.audio);
    this.hud.bindHand(this.input);

    this.hud.onQuality = (q) => this.setQuality(q);
    this.hud.onSelect = (i) => { void this.ensureBuild().then((b) => { if (!b.active) b.toggle(true); b.select(i); }); };
    if (this.isTouch) {
      this.touch = new TouchControls(this.input, () => this.build);
      this.rig.sensitivity = 1.4;
    }
    this.play = new Gameplay(this, SPAWN);
    await lap('gameplay');
    // eagle mount (Call Mount): after Gameplay so toasts / save / walk cancel are ready
    const sd = () => this.play.save.data;
    this.mountPicker = new MountPicker(sd, {
      pick: (id) => { sd().mountId = id; this.play.save.touch(); this.mount.call(id); },
      ui: () => this.audio.ui(), deny: () => this.audio.ui(),
    });
    this.mount = new Mount(this.player, this.input, this.rig, {
      blocked: () => !!this.play.friend?.open || !!this.play.journal?.open || !!this.build?.active || this.play.previewing || this.play.lockMoving || this.mountPicker.open || (!!this.fishing && (this.fishing.state !== 'idle' || this.fishing.settle)),
      mustLand: () => !!this.build?.active || this.cave.inside,
      toast: (h, ms) => this.play.toast(h, ms),
      sfx: (k) => this.audio.mount(k),
      cancelWalk: () => this.play.walk.cancel(false),
      onRide: () => { this.play.save.data.mountRides = (this.play.save.data.mountRides ?? 0) + 1; this.play.save.touch(); },
      openPicker: () => { if (unlockedMounts(sd()).length < 2) return false; this.mountPicker.show(); return true; },
      tourStops: () => {
        const out: { x: number; z: number }[] = [this.cave.outsideSpot, this.lighthouse.tourSpot, this.wreck.tourSpot];
        const pp = this.dress?.patch; if (pp && (pp.x || pp.z)) out.push({ x: pp.x, z: pp.z });
        return out;
      },
      padSpot: (x, z) => {
        let best: { x: number; z: number } | null = null, bd = Infinity;
        for (const p of this.build?.pieces ?? []) {
          if (p.def.id !== 'balloonpad') continue;
          const d = Math.hypot(p.obj.position.x - x, p.obj.position.z - z);
          if (d < bd) { bd = d; best = { x: p.obj.position.x, z: p.obj.position.z }; }
        }
        return best;
      },
      dockNear: (x, z) => { const d = this.docks.nearMoor(x, z, 6); return d ? { i: d.i, name: d.name, step: d.step, moor: d.moor, deckY: DECK_Y } : null; },
      onDock: (i) => { this.docks.moorAt(i); sd().boatDock = i; this.play.save.touch(); },
    });
    // Order 51b: the rowboat is tied up where you last moored it (the Home Dock at first)
    this.docks.moorAt(sd().boatDock ?? 0);
    // Order 51a: ?boat=1 hands you the rowboat for testing (51b: found at the dock)
    if (new URLSearchParams(location.search).get('boat') === '1' && !sd().boat) { sd().boat = true; this.play.save.touch(); }
    // last picked mount (if still unlocked) is the one Call Mount / V brings
    { const m = mountById(sd().mountId); if (isMountUnlocked(m, sd())) this.mount.select(m.id); }
    for (const o of this.mount.groups) this.scene.add(o);
    this.touch?.bindMount(() => this.mount.press(), () => this.mount.buttonState, () => this.mount.def.icon);
    this.play.bindMount(this.mount);
    if (!this.isTouch) {
      const btn = document.createElement('button');
      btn.className = 'mount-btn desktop'; btn.type = 'button';
      btn.innerHTML = '<span class="mi">🦅</span><span class="ml">Call Mount <kbd>V</kbd></span>';
      let lastIcon = '';
      btn.addEventListener('click', (e) => { e.stopPropagation(); this.audio.unlock(); this.mount.press(); });
      document.body.appendChild(btn);
      const tick = () => {
        const st = this.mount.buttonState;
        btn.classList.toggle('busy', st === 'busy'); btn.classList.toggle('blocked', st === 'blocked');
        btn.classList.toggle('on', st === 'hop' || st === 'land'); btn.classList.toggle('hide', !!this.build?.active);
        const ml = btn.querySelector('.ml')!, mi = btn.querySelector('.mi')!;
        const ic = st === 'land' ? '🛬' : this.mount.def.icon;
        if (ic !== lastIcon) { mi.innerHTML = ic; lastIcon = ic; }
        const lbl = st === 'land' ? 'Land <kbd>V</kbd>' : st === 'hop' ? 'Hop on <kbd>V</kbd>' : st === 'busy' ? '…' : 'Call Mount <kbd>V</kbd>';
        if (ml.innerHTML !== lbl) ml.innerHTML = lbl;
        requestAnimationFrame(tick);
      };
      requestAnimationFrame(tick);
    }

    applyThemeCss();
    this.hud.bindDock(() => !!this.play.save.data.panelsOpen, (o) => { this.play.save.data.panelsOpen = o; this.play.save.touch(); });
    this.hud.bindWeather(this.weather);
    this.hud.bindTime(this.time);
    const syncBuild = () => {
      const b = this.build; if (!b) return;
      this.hud.syncBuildables((i) => b.available(i));
      if (!b.available(b.selected)) b.select(0);
    };
    themeEvents.on(syncBuild);
    this.dress = new Dress(this);
    this.scene.add(this.dress.group);
    themeEvents.on(() => this.dress.rebuild());
    await lap('dress', true);
    this.setQuality(startQuality);

    // Order 52a: fishing lazy-loaded (ensureFishing) so the initial index chunk stays smaller
    this.systems.push(this.player, this.rig, this.mount, { update: (dt, t) => this.build?.update(dt) }, {
      update: (dt, t) => {
        this.flora.update(dt);
        this.fauna.update(dt, t, this.play.followCtx);
        this.particles.update(dt, t, this.player.position);
        this.reef.update(dt, t, this.player.position, this.player.swimming, Math.min(1, this.player.speed / 2.5));
    this.cave.update(dt, t, this.player.position);
        this.lighthouse.update(dt);
        this.wreck.update(dt, t, this.player.position);
        this.docks.away = this.mount.id === 'rowboat' && this.mount.phase !== 'off';
        this.docks.update(dt, t, this.camera.position);
        this.dress.update(dt, t);
      },
    }, this.play, { update: (dt, t) => this.fishing?.update(dt, t) });
    window.addEventListener('resize', () => {
      this.camera.aspect = window.innerWidth / window.innerHeight;
      this.camera.updateProjectionMatrix();
      this.renderer.resize();
    });

    biomeWeights(SPAWN.x, SPAWN.y, this.biome);
    this.step(1 / 60);
    this.rig.target.copy(this.player.position).add(new THREE.Vector3(0, 1.1, 0));
    this.rig.apply();
    // Feature chunks download while shaders warm up. Only BuildMode is awaited
    // before ready: saved cottages must be placed so settle() compiles them.
    // Fishing, map, friend, puzzles and journal prefetch in the background and
    // no longer gate first-playable (they construct as the chunks arrive).
    const buildReady = this.ensureBuild();
    void this.ensureFishing();
    void this.play.prefetchLazy();
    // treasure-mount rigs: a saved non-eagle pick waits for its chunk so warm-up compiles it; otherwise prefetch
    await this.mount.pending;
    void loadMountArt();
    // non-default wearables (lazy chunk): a saved outfit that needs them waits so warm-up compiles it; otherwise prefetch
    await this.player.outfit.pending;
    void loadWearables();
    await this.warmUp(loader);
    await lap('compile');
    await buildReady;
    await this.play.reactReady;
    if (!params.has('nosettle')) await this.settle();
    await lap('settle');
    loader.set(1, undefined, 'Ready!');
    loader.hide();
    this.ready = true;
    this.particles.armIdleHide();
    this.renderer.renderer.setAnimationLoop(() => this.frame());
    void this.warmCave();
  }

  /** true once hidden scenery (cave interior, rainbow, night beam…) is precompiled (tests/cave-warm.mjs) */
  caveWarm = false;
  /** how many hidden objects the background warm-up revealed for compiling */
  hiddenWarmed = 0;
  /**
   * Polish (Nov 10): anything hidden at load (the cave interior, the rainbow, the lighthouse's
   * night beams, streamed-out islet tiles…) is skipped by warmUp()/settle(), so its first
   * appearance used to stall on pipeline compiles (the cave's first frame took ~2.8 s on the
   * software test GPU). Compile them in the background shortly after first play. They are only
   * made visible for the synchronous projection inside compileAsync and restored before it
   * yields, so none of them ever shows up in a rendered frame. Lights are never toggled: that
   * would change the lighting setup and the compiled pipelines would not match.
   */
  private async warmCave() {
    await new Promise((r) => setTimeout(r, 1500));
    const r = this.renderer.renderer, hidden: THREE.Object3D[] = [];
    const frame = () => new Promise<void>((res) => requestAnimationFrame(() => res()));
    const noGeo = (o: THREE.Object3D) => { const g = (o as THREE.Mesh).geometry as THREE.BufferGeometry | undefined; return !!g && !g.getAttribute('position'); };
    try {
      this.scene.traverse((o) => { if (!o.visible && !(o as THREE.Light).isLight && !noGeo(o)) hidden.push(o); });
      // Polish (Nov 11): one hidden object per frame instead of the whole batch at once, so the warm-up
      // never lands as one long frame in the first seconds of play (tests/first-load.mjs early frames).
      for (const o of hidden) {
        if (o.visible) continue; // shown meanwhile: the normal render already compiled it
        // placeholders with no geometry yet (filled in later) are kept out: compiling them only warns
        const empty: THREE.Object3D[] = [];
        o.traverse((c) => { if (c !== o && c.visible && noGeo(c)) empty.push(c); });
        for (const c of empty) c.visible = false;
        o.visible = true;
        let p: Promise<unknown>;
        try { p = r.compileAsync(o, this.camera, this.scene); } finally { o.visible = false; for (const c of empty) c.visible = true; }
        this.hiddenWarmed++;
        await p;
        await frame();
      }
    } catch { /* compile is an optimisation only */ }
    this.caveWarm = true;
  }

  /**
   * Progressive shader warm-up (Phase 0, Order 17): reveal the world one group at a time,
   * compile its pipelines and render one hidden frame, yielding between steps so the
   * loading bar keeps moving instead of one long freeze on the first visible frame.
   */
  private async warmUp(loader: Loader) {
    const chunks = <T,>(a: T[], n: number) => Array.from({ length: n }, (_, i) => a.slice(Math.floor((i * a.length) / n), Math.floor(((i + 1) * a.length) / n)));
    const steps: [THREE.Object3D[], string][] = [
      [[this.terrain.mesh, this.water], 'Warming up the sunshine…'],
      // flora is the heaviest set of materials: split it so the bar keeps moving
      ...chunks(this.flora.group.children, 3).map((c, i) => [c, ['Brushing the leaves…', 'Combing the grass…', 'Opening the flowers…'][i]] as [THREE.Object3D[], string]),
      [[this.player.object, ...this.mount.groups], 'Fluffing your hair…'],
      [[this.fauna.group, this.particles.group], 'Waking the butterflies…'],
      [[this.reef.group, this.cave.outside, this.cave.interior], 'Polishing the shells…'],
      [[this.dress.group], 'Hanging the decorations…'],
    ];
    // Hide drawables only (never lights): toggling a light would change the lighting setup
    // and force every material to recompile again on the next step.
    const drawables = (roots: THREE.Object3D[]) => {
      const out: THREE.Object3D[] = [];
      for (const r of roots) r.traverse((o) => { if ((o as THREE.Mesh).isMesh || (o as THREE.Points).isPoints || (o as THREE.Line).isLine || (o as THREE.Sprite).isSprite) out.push(o); });
      return out;
    };
    const per = steps.map(([g]) => drawables(g));
    const all = per.flat();
    const vis = new Map(all.map((o) => [o, o.visible] as const));
    for (const o of all) o.visible = false;
    const r = this.renderer.renderer;
    const p0 = 0.64, p1 = 0.98;
    // Shader/pipeline compile doesn't depend on resolution, so warm up on a tiny target:
    // keeps the cost to compile time instead of filling full-res pixels six times.
    // (one drawing-buffer resize each way: setPixelRatio + setSize would reallocate it twice per switch)
    const pr = r.getPixelRatio();
    r.setDrawingBufferSize(96, 72, 1);
    try {
      for (let i = 0; i < steps.length; i++) {
        const [group, text] = steps[i];
        const items = per[i];
        loader.set(p0 + ((p1 - p0) * i) / steps.length, undefined, text);
        await nextPaint();
        for (const o of items) o.visible = vis.get(o)!;
        const t0 = performance.now();
        for (const o of group) await r.compileAsync(o, this.camera, this.scene);
        const t1 = performance.now();
        this.renderer.render(this.scene, this.camera); // hidden frame: shadow + post pipelines for what's visible so far
        if (this.loadTiming.enabled) console.log(`[warmup] ${i} compile ${(t1 - t0).toFixed(0)}ms render ${(performance.now() - t1).toFixed(0)}ms`);
      }
    } finally {
      for (const [o, v] of vis) o.visible = v;
      r.setDrawingBufferSize(window.innerWidth, window.innerHeight, pr);
      this.renderer.resize();
    }
    loader.set(p1, undefined, 'Almost there…');
    await nextPaint();
  }

  /**
   * First-load hitch smoothing (Order 30.5): anything added after the grouped warm-up
   * (restored builds, lazy feature chunks, guide/treasure markers) still needs its pipelines,
   * and the warm-up ran on a tiny target, so the first visible frame used to reallocate
   * full-size post/shadow targets. Compile the whole scene once (already-compiled materials
   * are a cache hit) and render one hidden full-resolution primer frame behind the loader.
   */
  private async settle() {
    const r = this.renderer.renderer;
    const t0 = performance.now();
    try { await r.compileAsync(this.scene, this.camera); } catch { /* compile is an optimisation only */ }
    const t1 = performance.now();
    await nextPaint();
    this.renderer.render(this.scene, this.camera);
    await nextPaint();
    if (this.loadTiming.enabled) console.log(`[warmup] settle compile ${(t1 - t0).toFixed(0)}ms primer ${(performance.now() - t1).toFixed(0)}ms`);
  }

  /** Load BuildMode chunk on demand (also called after ready to restore saves). */
  ensureBuild(): Promise<BuildMode> {
    if (this.build) return Promise.resolve(this.build);
    if (this.buildP) return this.buildP;
    this.buildP = import('../build/BuildMode').then(({ BuildMode, BUILDABLES }) => {
      const b = new BuildMode(this.scene, this.camera, this.terrain, this.physics, this.input, () => this.player.position);
      b.onPlace = (type) => {
        this.audio.place(type);
        // Order 47: the first Balloon Pad unlocks the hot-air balloon mount
        if (BUILDABLES[type]?.id === 'balloonpad' && !this.play.save.data.balloonPad) {
          this.play.save.data.balloonPad = true; this.play.save.touch();
          this.play.toast('🎈 <b>Hot-Air Balloon unlocked!</b> Tap Call Mount and pick it: it floats over from its pad.', 4500);
        }
      };
      b.onRemove = () => this.audio.remove();
      b.onChange = () => {
        this.hud.setBuild(b.active, b.selected, b.count, b.removeMode);
        this.touch?.sync();
      };
      this.build = b;
      this.hud.syncBuildables((i) => b.available(i));
      if (!b.available(b.selected)) b.select(0);
      for (const w of this.buildWait) w(b);
      this.buildWait.length = 0;
      return b;
    });
    return this.buildP;
  }

  /** Run once BuildMode is ready (Gameplay restore hooks). */
  whenBuild(fn: (b: BuildMode) => void) {
    if (this.build) fn(this.build);
    else this.buildWait.push(fn);
  }

  /** Load Fishing chunk on demand (prefetched in the background; does not gate ready). */
  ensureFishing(): Promise<Fishing> {
    if (this.fishing) return Promise.resolve(this.fishing);
    if (this.fishingP) return this.fishingP;
    this.fishingP = import('../game/Fishing').then(({ Fishing }) => {
      const f = new Fishing(this);
      this.scene.add(f.group);
      this.fishing = f;
      return f;
    });
    return this.fishingP;
  }

  setQuality(q: Quality) {
    this.renderer.setQuality(q);
    const high = q === 'high';
    const size = high ? 2048 : 1024;
    if (this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose(); this.sun.shadow.map = null;
    }
    const ext = high ? SHADOW_HALF : SHADOW_HALF_LOW, sc = this.sun.shadow.camera;
    sc.left = -ext; sc.right = ext; sc.top = ext; sc.bottom = -ext; sc.updateProjectionMatrix();
    this.flora.setQuality(high);
    this.fauna.setQuality(high);
    this.particles.setQuality(high);
    this.reef.setQuality(high);
    this.play?.forage.setQuality(high);
    this.cave?.setQuality(high);
    this.hud.setQuality(q);
  }

  surfaceUnder(p: THREE.Vector3): Surface {
    if (this.cave?.inside) return 'rock';
    if (p.y > heightAt(p.x, p.z) + 0.35) return 'wood'; // standing on a placed block
    return surfaceAt(p.x, p.z);
  }

  panOf(x: number, z: number) {
    const c = this.camera.position, yaw = this.rig.yaw;
    const dx = x - c.x, dz = z - c.z, l = Math.hypot(dx, dz) || 1;
    return Math.max(-1, Math.min(1, (dx * Math.cos(yaw) - dz * Math.sin(yaw)) / l));
  }

  /** nearest open water: 24 rays out to 36 m */
  private probeShore(p: THREE.Vector3) {
    let best = 36, bx = 0, bz = 0;
    for (let k = 0; k < 24; k++) {
      const a = (k / 24) * Math.PI * 2, ca = Math.cos(a), sa = Math.sin(a);
      for (let r = 1.5; r < best; r += 1.5) {
        if (heightAt(p.x + ca * r, p.z + sa * r) < -0.3) { if (r < best) { best = r; bx = ca; bz = sa; } break; }
      }
    }
    this.shore.dist = best;
    this.shore.pan = best < 36 ? this.panOf(this.camera.position.x + bx * 10, this.camera.position.z + bz * 10) : 0;
  }

  private probeForest(p: THREE.Vector3) {
    let n = 0;
    for (const t of this.flora.trees) { const d = Math.hypot(t.x - p.x, t.z - p.z); if (d < 14) n += 1 - d / 14; }
    this.forest.v = Math.min(1, n / 6);
  }

  /** go underground (or come back): only one side is drawn; the player/camera use the cave's floor and ceiling */
  setCave(on: boolean) {
    const c = this.cave;
    if (c.inside === on) return;
    c.inside = on;
    this.player.ground = on ? (x, z) => c.floorAt(x, z) : heightAt;
    this.player.inCave = on;
    this.rig.cave = on ? c : null;
    if (on) {
      const keep = new Set<THREE.Object3D>([c.interior, this.player.object, this.hemi, this.sun, this.sun.target, this.camera]);
      if (this.play) { keep.add(this.play.forage.group); keep.add(this.play.walk.marker); }
      this.hiddenForCave = this.scene.children.filter((o) => o.visible && !keep.has(o));
      for (const o of this.hiddenForCave) o.visible = false;
      c.interior.visible = true;
      this.caveK = Math.max(this.caveK, 0.85); // you arrive with eyes already adjusting
    } else {
      for (const o of this.hiddenForCave) o.visible = true;
      this.hiddenForCave = [];
      c.interior.visible = false;
      this.caveK = Math.min(this.caveK, 0.15);
    }
    this.scene.background = on ? new THREE.Color('#06050a') : null;
  }

  dress!: Dress;
  /** theme system handle (tests / console) */
  themes = { current: () => theme, source: () => themeSource, set: setTheme, forDate: (iso: string) => themeForDate(new Date(iso + 'T12:00:00')), resolve: () => resolveTheme() };
  /** eased 0..1 strength of the active theme's sky (so a live switch fades rather than pops) */
  themeK = 0;
  private skyTarget = { zenith: new THREE.Color(), mid: new THREE.Color(), low: new THREE.Color(), horizon: new THREE.Color() };
  private applyThemeSky(dt: number) {
    const ts = theme.sky;
    this.themeK += ((ts ? ts.blend : 0) - this.themeK) * Math.min(1, dt * 1.2);
    const k = this.themeK, T = this.skyTarget;
    for (const key of ['zenith', 'mid', 'low', 'horizon'] as const) {
      T[key].set(SKY_CLASSIC[key]); if (ts) T[key].lerp(new THREE.Color(ts[key]), k);
      skyU[key].value.copy(T[key]);
    }
    skyU.sunGlow.value = 1 + ((ts?.sunGlow ?? 1) - 1) * k; skyU.moon.value = (ts?.moon ?? 0) * k; skyU.stars.value = (ts?.stars ?? 0) * k;
    if (!ts || k < 0.001) return;
    this.fog.color.lerp(new THREE.Color(ts.fog), k); this.fog.near += (ts.fogNear - this.fog.near) * k; this.fog.far += (ts.fogFar - this.fog.far) * k;
    skyFog.value.copy(this.fog.color);
    this.sun.color.lerp(new THREE.Color(ts.sun), k); this.sun.intensity += (ts.sunI - this.sun.intensity) * k;
    this.hemi.color.lerp(new THREE.Color(ts.hemiSky), k); this.hemi.groundColor.lerp(new THREE.Color(ts.hemiGround), k); this.hemi.intensity += (ts.hemiI - this.hemi.intensity) * k;
  }

  private todC = new THREE.Color();
  /** Order 49 test/debug: what the clock is driving right now */
  get todDebug() {
    const L = this.lighthouse.debug, fh = this.fauna.herds.find((h) => h.k.name === 'frog');
    return { ...this.time.debug, stars: +skyU.stars.value.toFixed(3), moon: +skyU.moon.value.toFixed(3), sunGlow: +skyU.sunGlow.value.toFixed(3), day: +dayU.value.toFixed(3), cloud: +(this.flora.cloudMat?.emissiveIntensity ?? 0).toFixed(3), chorus: +(fh?.chorus ?? 0).toFixed(2), beam: L.beam, sweeping: L.sweeping, water: waterTod.value.getHexString(), grade: gradeU.tod.value.getHexString(), zenith: skyU.zenith.value.getHexString() };
  }
  /** Order 49: layer the time of day over the biome + theme look (sky, fog, haze, light, water, grade) */
  private applyTimeOfDay() {
    const T = this.time, n = T.night, tw = T.twilight * (1 - this.themeK * 0.25), c = this.todC;
    const NK = n * 0.86; // themes keep a little of their own colour at night
    for (const key of ['zenith', 'mid', 'low', 'horizon'] as const) {
      const u = skyU[key].value;
      if (tw > 0.001) u.lerp(c.set(TWILIGHT[key]), tw * (key === 'zenith' ? 0.45 : 0.75));
      if (NK > 0.001) u.lerp(c.set(NIGHT[key]), NK);
    }
    if (tw > 0.001) { this.fog.color.lerp(c.set(TWILIGHT.fog), tw * 0.6); this.sun.color.lerp(c.set(TWILIGHT.sun), tw * 0.8); this.hemi.color.lerp(c.set(TWILIGHT.hemiSky), tw * 0.5); }
    if (NK > 0.001) {
      this.fog.color.lerp(c.set(NIGHT.fog), NK); this.sun.color.lerp(c.set(NIGHT.sun), n);
      this.hemi.color.lerp(c.set(NIGHT.hemiSky), NK); this.hemi.groundColor.lerp(c.set(NIGHT.hemiGround), NK);
      this.fog.near *= 1 - n * 0.2; this.fog.far *= 1 - n * 0.12;
    }
    skyFog.value.copy(this.fog.color);
    // key light: the sun's strength by day, a soft blue moonlight by night (dims through the swap near the horizon)
    this.sun.intensity = this.sun.intensity * T.sunUp + NIGHT.moonI * T.moonUp;
    this.hemi.intensity *= 1 - n * 0.55;
    skyU.sunGlow.value *= T.sunUp * 0.85 + 0.15 * (1 - n);
    skyU.moon.value = Math.max(skyU.moon.value * (1 - n), T.moonUp);
    skyU.stars.value = Math.max(skyU.stars.value, n);
    skyDirs.sun.value.copy(T.sunDir); skyDirs.moon.value.copy(T.moonDir);
    // water: cooler and darker at night, warmer at golden hour
    waterTod.value.setRGB(1, 1, 1);
    if (tw > 0.001) waterTod.value.lerp(c.set(TWILIGHT.water), tw * 0.6);
    if (n > 0.001) waterTod.value.lerp(c.set(NIGHT.water), n);
    this.atmos.tod.copy(this.fog.color); this.atmos.todK = Math.max(n * 0.9, tw * 0.5);
    // fake glows (foliage translucency, cloud self-light) follow the daylight; SSS faces the actual key light
    dayU.value = 1 - n * 0.8; sunDirU.value.copy(T.lightDir);
    glintU.value = Math.min(1, T.sunUp + 0.05 * T.moonUp); // sun sparkle on snow / sand follows the key light (emissive: small values still read bright on dark snow after sRGB)
    const cm = this.flora.cloudMat;
    if (cm) { cm.emissiveIntensity = 0.45 * (1 - n * 0.85); cm.emissive.set('#fff4ea'); if (tw > 0.001) cm.emissive.lerp(c.set('#ffb48a'), tw * 0.7); }
    gradeU.tod.value.setRGB(1, 1, 1).lerp(c.set(NIGHT.grade), n);
    if (tw > 0.001) gradeU.tod.value.lerp(c.set(TWILIGHT.grade), tw * 0.5);
  }

  /** Order 50: a shower greys the sky, pulls the fog in and dims the sun (snow is brighter and softer than rain) */
  private applyWeather() {
    const W = this.weather, k = W.amount; if (k < 0.001) return;
    const n = this.time.night, c = this.todC, snow = W.isSnow;
    const grey = c.set(snow ? OVERCAST.snow : theme.id === 'halloween' ? OVERCAST.halloween : OVERCAST.rain).multiplyScalar(1 - n * 0.82);
    for (const key of ['zenith', 'mid', 'low', 'horizon'] as const) skyU[key].value.lerp(grey, k * (key === 'zenith' ? 0.55 : 0.7));
    this.fog.color.lerp(grey, k * 0.6); this.fog.near *= 1 - k * 0.35; this.fog.far *= 1 - k * (snow ? 0.42 : 0.35);
    skyFog.value.copy(this.fog.color);
    this.sun.intensity *= 1 - k * (snow ? 0.45 : 0.55); this.hemi.intensity *= 1 - k * 0.22;
    glintU.value *= 1 - k * 0.7; // no hard sparkle under cloud
    gradeU.tod.value.lerp(c.set(snow ? '#e4e8f0' : '#b8c0cc'), k * 0.55); // flatter, cooler light under cloud
    skyU.sunGlow.value *= 1 - k * 0.8; skyU.stars.value *= 1 - k * 0.92; skyU.moon.value *= 1 - k * 0.75;
    const cm = this.flora.cloudMat; if (cm) cm.emissiveIntensity *= 1 - k * 0.45;
    this.atmos.tod.lerp(this.fog.color, k * 0.5); this.atmos.todK = Math.max(this.atmos.todK, k * 0.45);
  }
  /** Order 50 test/debug */
  get weatherDebug() {
    const f = (n: string) => this.particles.fields.find((x) => x.cfg.name === n)!.mesh;
    return { ...this.weather.debug, rainVisible: f('rain').visible, snowVisible: f('snowfall').visible, sunI: +this.sun.intensity.toFixed(3), fogFar: +this.fog.far.toFixed(1), zenith: skyU.zenith.value.getHexString(), shelter: +this.particles.weather.shelter.toFixed(2), water: +waterRain.value.toFixed(3), bow: +this.rainbow.strength.value.toFixed(3), bowVisible: this.rainbow.mesh.visible, rainCol: this.particles.rainMat.color.getHexString() };
  }

  private updateAtmosphere(dt: number, p: THREE.Vector3) {
    biomeWeights(p.x, p.z, this.tmpW);
    const k = Math.min(1, dt * 1.5);
    for (let i = 0; i < BIOME_COUNT; i++) this.biome[i] += (this.tmpW[i] - this.biome[i]) * k;
    const fog = new THREE.Color(0, 0, 0), sun = new THREE.Color(0, 0, 0), sky = new THREE.Color(0, 0, 0), gr = new THREE.Color(0, 0, 0);
    let near = 0, far = 0, sunI = 0, hemiI = 0;
    for (let i = 0; i < BIOME_COUNT; i++) {
      const w = this.biome[i], a = ATMOS[i];
      fog.r += a.fog.r * w; fog.g += a.fog.g * w; fog.b += a.fog.b * w;
      sun.r += a.sun.r * w; sun.g += a.sun.g * w; sun.b += a.sun.b * w;
      sky.r += a.sky.r * w; sky.g += a.sky.g * w; sky.b += a.sky.b * w;
      gr.r += a.ground.r * w; gr.g += a.ground.g * w; gr.b += a.ground.b * w;
      near += a.near * w; far += a.far * w; sunI += a.sunI * w; hemiI += a.hemiI * w;
    }
    // high on the peak the air clears
    const alt = Math.min(1, Math.max(0, (p.y - 5) / 6));
    this.fog.color.copy(fog); this.fog.near = near + alt * 40; this.fog.far = far + alt * 60;
    skyFog.value.copy(fog);
    this.sun.color.copy(sun); this.sun.intensity = sunI;
    this.hemi.color.copy(sky); this.hemi.groundColor.copy(gr); this.hemi.intensity = hemiI;
    this.applyThemeSky(dt);
    this.applyTimeOfDay();
    this.applyWeather();
    // underground: deep violet fog, a dim cool fill and a faint warm key (the crystals' glow is baked into the rock)
    this.caveK += ((this.cave?.inside ? 1 : 0) - this.caveK) * Math.min(1, dt * 2.5);
    const ck = this.caveK;
    this.atmos.under = ck; this.atmos.update(dt);
    if (ck > 0.001) {
      this.fog.color.lerp(CAVE_FOG, ck); this.fog.near += (6 - this.fog.near) * ck; this.fog.far += (32 - this.fog.far) * ck;
      skyFog.value.copy(this.fog.color);
      this.sun.color.lerp(CAVE_SUN, ck); this.sun.intensity += (0.45 - this.sun.intensity) * ck;
      this.hemi.color.lerp(CAVE_SKY, ck); this.hemi.groundColor.lerp(CAVE_GR, ck); this.hemi.intensity += (0.55 - this.hemi.intensity) * ck;
    }
    if (this.cave?.inside) { this.hud.setBiome('Crystal Cave'); return; }
    let best = 0; for (let i = 1; i < BIOME_COUNT; i++) if (this.biome[i] > this.biome[best]) best = i;
    this.hud.setBiome(BIOME_NAMES[best]);
  }

  /** Advance simulation by dt (also used by tests to step deterministically). */
  step(dt: number) {
    this.elapsed += dt;
    // friend close-up: the world is paused; only the studio animates
    if (this.play?.friend?.open) { this.play.friend.update(dt); this.input.endFrame(); return; }
    if (this.input.pressed.has('b') && !this.cave.inside) void this.ensureBuild().then((b) => b.toggle());
    // terrain colliders follow the player (before the character controller and again before the step)
    { const pp = this.player.position; this.physChunks?.update(pp.x, pp.z); }
    { const cp = this.camera.position; this.terrain.stream(cp.x, cp.z); }
    { const cp = this.camera.position, pp = this.player.position; if (this.islets.radius >= 0 && this.elapsed > 4) this.islets.update(cp.x, cp.z, pp.x, pp.z); } // after the first-load settle (Order 42a)
    for (const s of this.systems) s.update(dt, this.elapsed);
    { const pp = this.player.position; this.physChunks?.update(pp.x, pp.z); this.islets.physUpdate(pp.x, pp.z); }
    this.physics.step(dt);
    this.sky.position.copy(this.camera.position);
    const p = this.player.position;
    this.sun.target.position.set(p.x, 0, p.z);
    this.time.update(dt);
    { const W = this.weather; W.snowy = theme.id === 'winter'; W.update(dt);
      const pw = this.particles.weather; pw.rain = W.rain; pw.snow = W.snow; pw.shelter = this.caveK;
      waterRain.value = W.rain * (1 - this.caveK);
      // rainbow only by daylight, never underground
      this.rainbow.update(W.bowK * this.time.sunUp * (1 - this.time.night) * (1 - this.caveK), this.camera.position, this.time.sunDir);
      this.particles.rainMat.color.set(theme.id === 'halloween' ? RAIN_TINT.halloween : RAIN_TINT.plain); }
    { const nk = this.time.night; this.lighthouse.night = nk; this.fauna.setNight(nk); }
    this.sun.position.copy(this.sun.target.position).addScaledVector(this.time.lightDir, 80);
    // vegetation between camera and player dithers out
    fadeCam.value.copy(this.camera.position);
    fadeTarget.value.set(p.x, p.y + 1.0, p.z);

    if (this.hud) this.updateAtmosphere(dt, p);
    this.shore.t -= dt; this.forest.t -= dt;
    if (this.shore.t <= 0) { this.probeShore(p); this.shore.t = 0.3; }
    if (this.forest.t <= 0) { this.probeForest(p); this.forest.t = 0.5; }
    const w = this.biome;
    this.audio.update({
      biome: w, shoreDist: this.shore.dist, shorePan: this.shore.pan, forest: this.forest.v,
      grass: (w[Biome.Meadow] + w[Biome.Autumn] * 0.7 + w[Biome.Marsh] * 0.8 + w[Biome.Tropical] * 0.5) * (1 - snowAt(p.x, p.z)),
      altitude: p.y,
      swim: this.player.swimBlend,
      cave: this.caveK,
      night: this.time.night,
      rain: this.weather.rain, snow: this.weather.snow,
      reef: Math.max(0, 1 - Math.abs(this.player.offshoreDist - 7) / 12) * (this.player.depth > 0.4 ? 1 : 0),
    });
    this.input.endFrame();
  }

  private frame() {
    this.timer.update();
    const dt = Math.min(this.timer.getDelta(), 0.1);
    this.step(dt);
    this.renderer.render(this.scene, this.camera);
    this.hud.tick();
    this.loadTiming?.firstFrame();
  }
}
