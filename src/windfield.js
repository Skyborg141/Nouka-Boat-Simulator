// Gusts on top of the weather's steady breeze, felt at the player's boat (metres per second, world x/z).
// Storms blow in uneven gusts; a tornado adds its own spiralling wind that grows as it closes in.
export const gust = {
  x: 0, z: 0, speed: 0,          // total gust at the boat
  tx: 0, tz: 0, tornado: 0,      // the tornado's share (written by the hazards each frame)
};

// Smooth, uneven storm gusts: 0 in calm weather, up to ~14 m/s in a storm
export function stormGust(t, wind) {
  const n = 0.5 + 0.25 * Math.sin(t * 0.43) + 0.15 * Math.sin(t * 1.27 + 1.3) + 0.1 * Math.sin(t * 2.9 + 0.4);
  return Math.max(0, wind - 0.25) * 18 * Math.max(0, n);
}

// Wind of a tornado at distance d (m), on top of the pull of its core: a Rankine-like vortex with a
// wide skirt, so it's felt from ~300 m and reaches ~55 m/s at the funnel wall.
export function tornadoWind(dx, dz, fade) {
  const d = Math.max(1, Math.hypot(dx, dz));
  const rc = 18, vmax = 55;
  const v = (d < rc ? vmax * (d / rc) : vmax * Math.pow(rc / d, 0.62)) * fade * Math.max(0, Math.min(1, (360 - d) / 120));
  const rx = dx / d, rz = dz / d;               // unit vector from the tornado to the boat
  // Counter-clockwise swirl plus an inflow toward the funnel
  return { x: (-rz * 0.9 - rx * 0.45) * v, z: (rx * 0.9 - rz * 0.45) * v, v };
}
