# Nouka: Boat Simulator

Steer a wooden *nouka* down a winding Bengal river, past villages, farmers and grazing cattle, while you change the weather. Day and night pass on their own, at a speed that drifts at random. Everything is drawn in real time in the browser with **Three.js**, and every texture, sound and model is generated in code.

**Live demo:** https://nouka-boat-simulator.vercel.app

| Sunny morning | Storm | Village at night |
|---|---|---|
| ![Sunny morning](docs/sunny-dusk.jpg) | ![Storm](docs/storm.jpg) | ![Village at night](docs/village-night.jpg) |
| **Monsoon** | **Fog** | **The homestead** |
| ![Monsoon](docs/monsoon.jpg) | ![Fog](docs/fog.jpg) | ![Village](docs/village.jpg) |
| **First person** | **Cattle and goats** | **At the ghat** |
| ![First person](docs/first-person.jpg) | ![Animals](docs/animals.jpg) | ![Villagers at the ghat](docs/ghat.jpg) |

---

## What you control

| Input | Action |
|---|---|
| `W` / `S` or ↑ / ↓ | Row forward / backward |
| `A` / `D` or ← / → | Steer |
| `1`–`5` or the buttons | Sunny · Cloudy · Fog · Monsoon · Storm |
| `C` | Cycle cameras: chase · first person from the bow (drag to look, double-click to face ahead) · free orbit (drag to look, scroll to zoom) |
| `M` · `H` | Sound on/off · help |
| Phone | Joystick to steer, buttons for weather |

Time is not yours to control: the clock runs through dawn, day, dusk and night, and every 15–45 seconds it picks a new random speed (from lingering at 0.15× to racing at 5×).

## What's in the scene

- **River:** Gerstner waves computed on the GPU that grow with the wind, flowing ripples, rain rings on the surface, muddy shallows, foam along the banks and on storm crests, and sky reflections.
- **Sky:** one shader for day and night colours, sunrise and sunset glow, sun and moon, twinkling stars, clouds whose cover and darkness follow the weather, overcast grey, lightning flashes and horizon haze matched to the fog.
- **Weather:** five presets that blend smoothly over a few seconds: rain intensity and slant, wind, wave height, cloud cover, fog density, lightning bolts with delayed thunder, and ground that darkens as it gets wet and dries slowly.
- **Land:** a carved river valley with mud banks, rice paddies in rows with earthen ridges (*ails*), 40,000+ grass tufts and 30,000 rice clumps swaying in the wind, mango trees with red fruit, coconut palms and a distant tree line.
- **Homesteads:** a main courtyard village plus ten smaller homesteads along both banks: mud-walled houses with corrugated tin roofs, windows and lanterns that glow at night, haystacks, a bamboo-fenced flower garden whose flowers open by day and close at night, and a wooden ghat (jetty).
- **Villagers:** 31 people going about their day. Farmers in bamboo hats plant rice in the paddies; people fish from the banks and the end of the jetty; a woman washes clothes at the ghat; others sweep their yards, sit and chat, carry water pots and bundles along the bank path or straw from the haystack, a herder walks with the cattle, and children play football. They wave when your boat passes close, go home at nightfall or when heavy rain starts, and come back out afterwards.
- **Boat:** a hull built from code with raised bow and stern, a woven bamboo canopy (*chhoi*), a night lantern, a foam wake, and rolling and pitching on the same waves the water shader draws. The river current and the wind push it along, and the banks keep it inside the river.
- **Animals:** village cattle and goats that wander, graze with heads down, and swish their tails; a duck family on the river (mother in front, ducklings in a line) that paddles away when your boat comes close; white egrets feeding in the paddies.
- **Birds and insects:** crows circling the village and a flock of egrets over the fields on calm days, fireflies on dry nights.
- **Sound** (Web Audio, synthesized): rain, wind gusts, thunder delayed by distance, water lapping, birdsong by day and crickets at night.
- **Rendering:** HDR with ACES tone mapping, 4× multisampling, bloom (sun, windows, lanterns, lightning), soft shadows that follow the boat, and image-based lighting regenerated from the sky every 1.5 s.

## Run it

```bash
npm install
npm run dev        # http://localhost:5173
npm run build      # production build in dist/
```

URL options, handy for screenshots: `?weather=storm`, `?hour=18.5`, `?cam=first` or `?cam=orbit`, `?view=village`, `?low` (lower resolution for older laptops).

## Deploy on Vercel

Import the repo on vercel.com. Vercel detects Vite automatically (build `npm run build`, output `dist`). No environment variables are needed.

## Project structure

```
src/
  main.js        renderer, post-processing, cameras, input, HUD, main loop
  world.js       river path, terrain height and the textured land mesh
  water.js       wave shader (+ the same waves on the CPU for the boat)
  sky.js         sky dome shader and the scene used for reflections
  atmosphere.js  weather presets, random-speed clock, lights, fog, rain, lightning
  nature.js      grass, rice, trees, palms, flowers, bird flocks, fireflies, wind
  animals.js     cows, goats, ducks and egrets with simple walking and grazing behaviour
  people.js      villagers with jointed bodies, daily activities, waving and going home
  village.js     houses, haystacks, fence, ghat, lanterns
  boat.js        boat model, steering, wave riding, wake
  audio.js       synthesized ambient sound
  textures.js    every texture, painted in code
  noise.js       seeded random numbers and fractal noise
legacy-2d/       the original 2D PyOpenGL version (midpoint line and circle algorithms)
```

## History

Nouka: Boat Simulator began as *Dynamic Weather in Countryside*, a 2D PyOpenGL scene built from midpoint line and circle drawing algorithms. It's kept in [`legacy-2d/`](legacy-2d). Version 2 rebuilds the same countryside (river, boat, house, fruit tree, flower garden, birds, stars, rain, day and night) as a real-time 3D world and fills it with homesteads, villagers and animals.

## License

[MIT](LICENSE)
