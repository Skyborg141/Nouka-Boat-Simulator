# Nouka: Boat Simulator

Run contraband down an endless Bengal river in a wooden engine *nouka*: past villages, paddy fields, bamboo forest and sandbars, out to the open mohona where the land disappears. Outrun police and coast guard boats with sirens blaring, dodge rival gangs, crocodiles and tornadoes, earn coins, and buy faster, tougher boats. Or just cruise in free roam and change the weather. Day and night pass on their own, at a speed that drifts at random. Everything is drawn in real time in the browser with **Three.js**, and every texture, sound and model is generated in code.

**Live demo:** https://nouka-boat-simulator.vercel.app

| Dusk on the river | Storm | Village at night |
|---|---|---|
| ![Dusk on the river](docs/sunny-dusk.jpg) | ![Storm](docs/storm.jpg) | ![Village at night](docs/village-night.jpg) |
| **Main menu** | **Boatyard** | **Tornado in a storm** |
| ![Menu](docs/menu.jpg) | ![Boatyard](docs/boatyard.jpg) | ![Tornado](docs/tornado.jpg) |
| **Police on your tail** | **Grenade incoming** | **Crocodile charging** |
| ![Police chase](docs/police.jpg) | ![Grenade](docs/grenade.jpg) | ![Crocodile](docs/crocodile.jpg) |
| **Mohona: open water** | **Char sandbars** | **Bamboo forest in fog** |
| ![Open water](docs/open-water.jpg) | ![Char sandbars](docs/char.jpg) | ![Bamboo forest](docs/forest.jpg) |
| **Monsoon** | **The homestead** | **Long-tail engine** |
| ![Monsoon](docs/monsoon.jpg) | ![Village](docs/village.jpg) | ![Engine](docs/engine.jpg) |
| **First person** | **Cattle and goats** | **At the ghat** |
| ![First person](docs/first-person.jpg) | ![Animals](docs/animals.jpg) | ![Villagers at the ghat](docs/ghat.jpg) |

---

## The game

**Menu:** Play (continue your campaign), New game, Free roam, Boatyard, Load game, Save game, Quit game. `Esc` or ⏸ opens the pause menu during play (resume, save, load, restart level, main menu, quit).

**The story.** You're a smuggler working for the gangs upstream. Each level loads contraband onto your boat (hash, pills, hemp, guns, bootleg liquor, powder) and sends you to a buyer at a ghat further downstream: stop inside the golden ring to hand over the goods. Each run starts where the last one ended, so the campaign is one long journey down the river. Levels get longer and more dangerous, and the weather is set by the level (it can turn half-way). Pay depends on the level and your boat's cargo capacity, plus a bonus for hull left intact and for beating the par time. Coins floating on the river are yours to grab.

**Dangers** (each one is telegraphed so a careful skipper can dodge it):
- **Crocodiles** lurk half-submerged. When you get close one lifts its head, then charges. Outrun it or turn away.
- **Police and coast guard patrol boats** (police on the river, coast guard on the wide water) spot you, switch on their sirens and flashing lights, and chase you, riding alongside while a marksman tracks you with a red aiming line. When it flashes the aim is locked: change speed or course. Faster boats can outrun them.
- **Rival gang grenadiers** (red headbands) on the banks, or on boats out in open water, lob grenades; a red ring marks where each will land. Get out of the ring.
- **Tornadoes** touch down during storms, pulling boats in and spinning them around. Full throttle away.

**Crashes:** boats can't pass through each other. Ramming a bank, a sandbar, a patrol boat, a gang boat, a moored fishing boat or the ghat bounces you off and damages the hull, more the faster you hit (free roam bounces you but does no damage).

Hits damage the hull (armour soaks some). At zero the boat sinks: retry the level, keeping the coins you picked up.

**Boatyard.** Six boats with their own stats (speed, handling, hull, armour, cargo pay): Dingi Nouka (free), Sampan, Panshi, Balam, River Trawler and Speedboat. Each boat has three upgrade tracks (engine, hull, armour), three levels each.

**Saving.** Three save slots plus an autosave after every delivery and purchase, stored in your browser. Saves can be downloaded as a file and loaded on another device. Ranks go from Errand Runner to Courier, Smuggler, River Boss and Kingpin of the Padma.

## What you control

| Input | Action |
|---|---|
| `W` / `S` or ↑ / ↓ | Throttle / reverse |
| `A` / `D` or ← / → | Steer |
| `1`–`5` or the buttons | Sunny · Cloudy · Fog · Monsoon · Storm (free roam) |
| `Esc` / `P` or ⏸ | Pause menu: save, load, restart, quit |
| `C` | Cycle cameras: chase · first person from the bow (drag to look, double-click to face ahead) · free orbit (drag to look, scroll to zoom) |
| `M` · `H` | Sound on/off · help |
| Phone | Joystick to steer, buttons for weather |

Time is not yours to control: the clock runs through dawn, day, dusk and night, and every 15–45 seconds it picks a new random speed (from lingering at 0.15× to racing at 5×).

## What's in the scene

- **Made in Blender:** every model and material in the game is built by Python scripts that drive Blender (`blender/`), so they can be rebuilt and changed in code:
  - **Baked PBR materials** (albedo, normal map, ambient occlusion and roughness) for grass, river mud, sand, tarred boat planks, light planks, bark, mud plaster, corrugated tin, thatch, woven bamboo matting, cotton cloth, skin, crocodile hide and animal coats. They are procedural Blender node trees baked with Cycles and tile seamlessly.
  - **Models:**
    - a clinker-built nouka with ribs, thwarts, floorboards and a woven *chhoi* canopy;
    - a detailed long-tail diesel engine with flywheel, fuel tank, exhaust and shaft;
    - a hurricane lantern;
    - rigged villagers on one shared skeleton, with outfits: lungi, saree, kurta, police and coast guard uniforms, gamchha, bamboo hats, caps;
    - their rifles, fishing rods and brooms;
    - mango trees, coconut palms, bamboo clumps and banana plants;
    - mud houses with tin or thatch roofs, verandas, barred windows and shutters;
    - a crocodile with keeled scutes and a hinged jaw;
    - zebu cattle, goats, ducks and egrets.
- **Sky:** volumetric clouds ray-marched through a 3D noise texture. Light scatters through them (silver linings, dark bases, storm towers) and they drift with the wind. Their cover and darkness follow the weather. Sunrise and sunset glow, sun and moon, stars, lightning and horizon haze matched to the fog.
- **Night sky:** smooth, round stars in warm and cool colours (a few bright, many faint) that twinkle more near the horizon, a faint Milky Way, and a moon with darker seas. Rain, storms and full overcast hide the moon and stars completely, and the moonlight goes with them.
- **Wind pressure:** storms blow in uneven gusts, and a tornado's spiralling wind is felt from about 300 m away, reaching over 150 km/h near the funnel. The wind pushes the boat sideways, swings the bow downwind, slows it against a headwind, heels it over in a side wind and tears the spray away. It also bends the trees toward the gust, heaps the water into a steep chop, slants the rain and howls louder. The HUD shows the wind speed, in amber then red as it gets dangerous. Bigger, heavier boats drift less; canopies and cabins catch more wind.
- **River colour from real depth:** the river bed around the boat is sampled into a depth map. Water is dark green-brown where it's deep, silty and lighter in the shallows, with a broken foam line and little waves washing in at the shore.
- **Graphics:** the river mirrors the banks, trees, houses and boats (rippled by the waves and stronger at low angles, like real water); boats leave a V-shaped foam wake that spreads and fades; cloud shadows drift across the land and water; rain drops run down the camera lens in the rain; sun shafts when you look toward a low sun; a soft vignette and colour grade that changes with the weather and time of day. **Graphics: Low / Medium / High** in the menu (phones start on Low: no reflections, lower resolution).

![Reflections and wake](docs/reflections.jpg)

- **An endless river:** the world is built in 200 m slices ahead of the boat (a little each frame, so it never stutters) and cleared away behind it. Every 800 m the river changes character, blending smoothly from one reach to the next:
  - **Villages:** homesteads on both banks, ghats, palms, cattle, people at work, someone fishing from the bank.
  - **Paddy fields:** rice to the horizon, farmers bent over the rows, egrets, lone palms and far tree lines.
  - **Bamboo forest:** a narrow, shaded river between dense trees and bamboo groves.
  - **Char sandbars:** a wide river full of sand islands covered in white *kash* grass, with a winding channel always left open, fishing stakes and fishermen on the sand.
  - **Mohona:** the banks fall away and there is nothing but water to the horizon, with a bigger swell, fishing stakes and moored fishing boats.
  The order is fixed near home and random beyond, so every trip is different but each place stays the same when you come back. The HUD shows which reach you're in and how far you've travelled.

- **River:** Gerstner waves computed on the GPU that grow with the wind, flowing ripples, rain rings on the surface, muddy shallows, foam along the banks and on storm crests, and sky reflections.
- **Weather:** five presets that blend smoothly over a few seconds: rain intensity and slant, wind, wave height, cloud cover, fog density, lightning bolts with delayed thunder, and ground that darkens as it gets wet and dries slowly.
- **Land:** a carved river valley with mud banks and sandy beaches, rice paddies in rows with earthen ridges (*ails*), thousands of grass tufts and rice clumps swaying in the wind, mango trees with red fruit, coconut palms, bamboo and kash grass.
- **Homesteads:** the home village (a main courtyard plus ten homesteads) and, further along, new homesteads in every village reach: mud-walled houses with corrugated tin roofs, windows and lanterns that glow at night, haystacks, a bamboo-fenced flower garden whose flowers open by day and close at night, and a wooden ghat (jetty).
- **Villagers:** 31 people going about their day. Farmers in bamboo hats plant rice in the paddies; people fish from the banks and the end of the jetty; a woman washes clothes at the ghat; others sweep their yards, sit and chat, carry water pots and bundles along the bank path or straw from the haystack, a herder walks with the cattle, and children play football. They wave when your boat passes close, go home at nightfall or when heavy rain starts, and come back out afterwards.
- **Boat:** a plank-built hull with a raised bow, a woven bamboo canopy (*chhoi*), a night lantern, and rolling and pitching on the same waves the water shader draws. The river current and the wind push it along, and it runs aground gently on banks and sandbars.
- **Engine:** a long-tail diesel at the stern with a boatman at the tiller. The long shaft swings as you steer, the propeller spins and churns foam, exhaust smoke puffs harder with the throttle, and the engine putt-putts faster as you speed up.
- **Water in the boat:** the river never shows through the open hull (an invisible lid masks it). Instead, rain and spray collect as bilge water that sloshes as the boat rocks and slowly drains in calm weather. In rough water, spray flies off the bow, with big bursts when it slams into a wave.
- **Animals:** village cattle and goats that wander, graze with heads down, and swish their tails; a duck family on the river (mother in front, ducklings in a line) that paddles away when your boat comes close; white egrets feeding in the paddies.
- **Birds and insects:** crows circling the village and a flock of egrets over the fields on calm days, fireflies on dry nights.
- **Sound** (Web Audio, synthesized): the engine, rain, wind gusts, thunder delayed by distance, water lapping, birdsong by day and crickets at night.
- **Rendering:** HDR with ACES tone mapping, 4× multisampling, bloom (sun, windows, lanterns, lightning), soft shadows that follow the boat, and image-based lighting regenerated from the sky every 1.5 s.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

URL options, handy for testing and screenshots: `?level=5` (start that level), `?free=1` (free roam), `?weather=storm`, `?hour=18.5`, `?cam=first` or `?cam=orbit`, `?view=village`, `?z=2500` (start that many metres downstream; negative is upstream), `?low` (lower resolution for older laptops).

## Deploy on Vercel

Import the repo on vercel.com. Vercel detects Vite automatically (build `npm run build`, output `dist`). No environment variables are needed.

## Rebuilding the Blender assets

The built models (`public/models/*.glb`) and textures (`public/tex/*.jpg`) are committed, so you only need Blender to change them. The scripts use Blender as a Python module:

```bash
pip install bpy                     # Blender 4.x/5.x as a Python module (Python 3.11+ to match the wheel)
python3 blender/textures.py         # bake every texture set (or name some: textures.py grass mud)
python3 blender/human.py            # villagers + props
python3 blender/boat.py             # boat, canopy, engine, lantern
python3 blender/trees.py            # trees + leaf texture
python3 blender/buildings.py        # houses + crocodile
python3 blender/animals.py          # cattle, goats, ducks, egrets
python3 blender/preview.py public/models/boat.glb boat.png   # quick Cycles preview of a model
```

## Project structure

```
blender/         Blender scripts that model, texture and export every asset (see above)
public/models/   the exported glTF models
public/tex/      the baked texture sets (_albedo, _normal, _arm = AO/roughness/metal)
src/
  main.js        renderer, post-processing, cameras, input, HUD, main loop
  world.js       river path, reaches, houses, fields, sandbars, terrain height and land chunks
  chunks.js      streams the endless river: builds and clears 200 m chunks around the boat
  hamlets.js     homesteads for the other villages, merged into a few meshes per chunk
  water.js       wave shader on a surface that travels with the boat (+ the same waves on the CPU)
  wake.js        V-shaped foam wakes behind boats
  fx.js          river reflections, cloud shadows, lens rain, sun shafts and colour grading
  sky.js         sky dome shader and the scene used for reflections
  atmosphere.js  weather presets, random-speed clock, lights, fog, rain, lightning
  nature.js      grass, rice, kash, trees, palms, bamboo, flowers, bird flocks, fireflies, wind
  animals.js     cows, goats, ducks and egrets with simple walking and grazing behaviour
  people.js      villagers with jointed bodies, daily activities, waving and going home
  village.js     the home village: houses, haystacks, fence, ghat, lanterns
  boat.js        the six boats, engines and boatman, steering, damage and sinking, bilge water, spray, smoke, wake
  audio.js       synthesized ambient sound and sound effects
  windfield.js   storm gusts and the tornado's wind field felt by the boat
  game/
    game.js      menus, levels, drop-offs, crash physics, HUD, boatyard, save and load screens
    hazards.js   police and coast guard boats, gang grenadiers, crocodiles, tornadoes, coins and the drop-off ghat
    data.js      boats and upgrades, level generator, save files
  assets.js      loads the Blender models and baked textures, hands out PBR materials
  human3d.js     clones the rigged villager, dresses them, and turns the game's joint poses into bone rotations
  houses3d.js    houses from the Blender models, stretched to each house's size
  textures.js    small textures still painted in code (water normals, clouds, lens drops…)
  noise.js       seeded random numbers and fractal noise
legacy-2d/       the original 2D PyOpenGL version (midpoint line and circle algorithms)
```

## History

Nouka: Boat Simulator began as *Dynamic Weather in Countryside*, a 2D PyOpenGL scene built from midpoint line and circle drawing algorithms. It's kept in [`legacy-2d/`](legacy-2d). Version 2 rebuilds the same countryside (river, boat, house, fruit tree, flower garden, birds, stars, rain, day and night) as a real-time 3D world and fills it with homesteads, villagers and animals. Version 3 makes the river endless and gives the boat an engine. Version 4 turns it into a game: a smuggling story with police chases, crashes, coins, boats to buy and save files.

## License

[MIT](LICENSE)
