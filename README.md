# Dynamic Weather in Countryside

A real-time 2D countryside scene simulation built with **Python** and **OpenGL (PyOpenGL)**. The scene features dynamic weather transitions, day/night cycles, animated elements, and interactive controls — all rendered using fundamental computer graphics algorithms like Midpoint Line Drawing and Midpoint Circle Drawing.

---

## Demo Screenshots

| Day | Night | Rain |
|-----|-------|------|
| ![Day](Day-time.png) | ![Night](Night-time.png) | ![Monsoon](Monsoon.png) |

---

## Features

### Scene Elements
- **Sky** — gradient background that changes color for day, night, and rain
- **Ground & River** — green countryside terrain with a blue river on the right
- **House** — multi-colored house with windows that glow at night
- **Trees** — rendered with trunk lines and overlapping circular leaf clusters
- **Flowers** — garden of animated blooming flowers with petal open/close cycle
- **Fruits** — red fruits drawn on the ground using the Midpoint Circle algorithm
- **Boat** — automatically sails across the river with a reflection during daytime
- **Birds** — V-shaped birds that animate across the screen
- **Stars** — randomly placed stars visible at night
- **Sun / Moon** — sun (gold) rendered during the day; moon (white) at night
- **Clouds** — drift across the sky during the day; turn dark during rain
- **Raindrops** — 2000 animated raindrops falling during the monsoon

### Dynamic Behaviors
- **Auto-blooming flowers** — petals smoothly grow and shrink in a continuous loop
- **Moving boat** — sails from left to right across the river and resets automatically
- **Drifting clouds** — move horizontally and wrap around the screen
- **Rain trigger** — clicking the screen activates a timed rain sequence
- **Day/Night toggle** — switches sky, lighting, and house window colors

---

## Controls

| Input | Action |
|-------|--------|
| `Left Click` | Toggle rain on/off |
| `d` | Toggle day / night |
| `b` | Toggle bird animation |
| `m` | Move boat right (manual) |
| `n` | Move boat left (manual) |
| `s` / `S` | Toggle sun scale |
| `e` / `E` | Rotate flower angle +1° |
| `q` / `Q` | Rotate flower angle -5° |

---

## Algorithms Used

This project is built using **core computer graphics algorithms from scratch** rather than relying on high-level drawing APIs:

- **Midpoint Line Drawing Algorithm** — used for drawing tree trunks and structural lines
- **Midpoint Circle Drawing Algorithm** — used for drawing the sun, moon, fruits, and filled circles with scan-line fill
- **OpenGL Polygon Primitives** (`GL_POLYGON`, `GL_QUADS`, `GL_LINES`, `GL_POINTS`) — used for all other shapes

---

## Project Structure

```
├── Dynamic Weather in Countryside.py   # Main source file (612 lines)
├── Day-time.png                        # Screenshot — daytime scene
├── Night-time.png                      # Screenshot — nighttime scene
├── Monsoon.png                         # Screenshot — rain scene
├── README.md
└── LICENSE
```

---

## Requirements

- Python 3.x
- PyOpenGL
- PyOpenGL-accelerate *(optional but recommended)*

Install dependencies:

```bash
pip install PyOpenGL PyOpenGL-accelerate
```

---

## How to Run

```bash
git clone https://github.com/Skyborg141/Dynamic-Weather-in-Countryside.git
cd Dynamic-Weather-in-Countryside
python "Dynamic Weather in Countryside.py"
```

An 800×600 OpenGL window will open showing the animated countryside scene.

---

## License

This project is licensed under the [MIT License](LICENSE).
