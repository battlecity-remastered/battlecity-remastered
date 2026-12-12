from pathlib import Path

source = Path(__file__).with_name("build_demo_assets.py")
exec(compile(source.read_text().split("\nbuild_tank()\n")[0], str(source), "exec"), globals())
b = Building("BattleCityResidentialHabitat")
p = b.plate
warm = material("Habitat warm window glow", (0.20, 0.095, 0.028), 0.18, 0.23, (0.36, 0.16, 0.045))
warm.node_tree.nodes.get("Principled BSDF").inputs["Emission Strength"].default_value = 0.8
CONCRETE = material("Habitat satin chrome", (0.20, 0.26, 0.27), 0.68, 0.53)
GLASS = material("Habitat cyan window glow", (0.045, 0.16, 0.20), 0.25, 0.35, (0.015, 0.11, 0.16))
paint = material("Habitat blue grey armour", (0.035, 0.068, 0.075), 0.66, 0.31)

p("Courtyard", (0, 0, 0.085), (1.44, 1.44, 0.085), PANELS, 0.23, 0.045)
p("Promenade", (0, 0, 0.186), (1.34, 1.35, 0.041), STEEL, 0.18, 0.035)
for side in (-1, 1):
    x = side * 0.756
    p("Residential wing", (x, 0, 0.89), (0.506, 1.15, 0.68), paint, 0.14, 0.055)
    for level in range(3):
        z = 0.43 + level * 0.38
        p("Balcony", (x, 0, z - 0.136), (0.55, 1.24, 0.048), CONCRETE, 0.145, 0.035)
        for end in (-1, 1):
            for bay in range(4):
                pane = warm if (level + bay + side) % 3 else GLASS
                p("Apartment", (x - 0.30 + 0.2 * bay, end * 1.155, z), (0.079, 0.011, 0.091), pane)
            p("Balcony lip", (x, end * 1.227, z - 0.079), (0.406, 0.013, 0.03), CERAMIC)
        p("Side glazing", (x + side * 0.51, 0, z), (0.01, 0.955, 0.071), warm)
    for y in (-0.94, -0.47, 0, 0.47, 0.94):
        p("Buttress", (x + side * 0.53, y, 0.89), (0.04, 0.038, 0.69), CERAMIC)
    p("Roof eaves", (x, 0, 1.55), (0.59, 1.25, 0.09), CERAMIC, 0.155, 0.054)
    p("Inset roof", (x, 0, 1.65), (0.506, 1.145, 0.069), ENAMEL, 0.126, 0.052)
    p("Atrium", (x, 0.17, 1.725), (0.368, 0.804, 0.042), PANELS, 0.077, 0.03)
    for i in range(5):
        y = -0.432 + i * 0.30
        for edge in (-1, 1):
            pane = warm if i == 3 else GLASS
            p("Skylight", (x + edge * 0.15, y, 1.78), (0.137, 0.123, 0.034), pane, 0.026, 0.019)
        p("Glazing bar", (x, y - 0.15, 1.78), (0.385, 0.018, 0.041), CONCRETE)
    b.vent(x, -0.88, 1.727, 0.334, 0.165, CONCRETE, 4)
    p("Portico", (x, 1.06, 1.76), (0.344, 0.072, 0.05), CERAMIC, 0.038, 0.026)
p("Skybridge", (0, -0.22, 1.08), (0.28, 0.39, 0.155), CERAMIC, 0.05, 0.035)
p("Gallery roof", (0, -0.22, 1.25), (0.22, 0.317, 0.031), GLASS)
p("Lobby", (0, 0.87, 0.54), (0.27, 0.36, 0.32), ENAMEL, 0.063, 0.05)
p("Front doors", (0, 1.24, 0.49), (0.19, 0.015, 0.225), warm)
p("Canopy", (0, 1.17, 0.85), (0.36, 0.204, 0.048), CERAMIC, 0.06, 0.035)
for i in range(3):
    p("Step", (0, 1.25 + 0.064 * i, 0.274 - 0.022 * i), (0.26, 0.036, 0.018), CONCRETE)
export("battlecity-housing.glb")
