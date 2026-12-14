#!/usr/bin/env python3
"""Construit site/icons/icons.json à partir de Lucide et Tabler Icons (contour).

Usage :
  python3 scripts/build-icons.py <lucide-static/package> <lucide-repo/icons> <@tabler/icons/package>

- Lucide (ISC) : icon-nodes.json + tags.json (npm lucide-static), catégories dans le dépôt GitHub (icons/*.json).
- Tabler (MIT) : tabler-nodes-outline.json + icons.json. Les logos de marques (catégorie Brand) sont exclus.
Format de sortie : {"cats": [[clé, libellé FR]], "icons": [[jeu, nom, n° catégorie, "tags", "<path …/>…"]]}
jeu : 0 = Lucide, 1 = Tabler.
"""
import json, os, sys
from html import escape

CATS = [
    ("interface", "Interface"), ("fleches", "Flèches"), ("formes", "Formes & symboles"),
    ("texte", "Lettres & chiffres"), ("communication", "Communication"), ("appareils", "Appareils"),
    ("fichiers", "Fichiers"), ("media", "Musique & médias"), ("temps", "Temps & agenda"),
    ("meteo", "Météo & nature"), ("animaux", "Animaux"), ("personnes", "Personnes & émotions"),
    ("batiments", "Maison & bâtiments"), ("carte", "Cartes & lieux"), ("transport", "Transports & voyage"),
    ("nourriture", "Nourriture"), ("jeux", "Jeux & sport"), ("sante", "Santé & science"),
    ("argent", "Argent & achats"), ("securite", "Sécurité"), ("graphiques", "Graphiques"),
    ("design", "Dessin & outils"), ("dev", "Code & données"), ("maths", "Maths"),
]
IDX = {k: i for i, (k, _) in enumerate(CATS)}

LUCIDE = {
    "accessibility": "personnes", "account": "personnes", "animals": "animaux", "arrows": "fleches",
    "brands": "formes", "buildings": "batiments", "charts": "graphiques", "communication": "communication",
    "connectivity": "appareils", "cursors": "interface", "design": "design", "development": "dev",
    "devices": "appareils", "emoji": "personnes", "files": "fichiers", "finance": "argent",
    "food-beverage": "nourriture", "gaming": "jeux", "home": "batiments", "layout": "interface",
    "mail": "communication", "math": "maths", "medical": "sante", "multimedia": "media",
    "nature": "meteo", "navigation": "carte", "notifications": "interface", "people": "personnes",
    "photography": "media", "science": "sante", "seasons": "meteo", "security": "securite",
    "shapes": "formes", "shopping": "argent", "social": "communication", "sports": "jeux",
    "sustainability": "meteo", "text": "texte", "time": "temps", "tools": "design",
    "transportation": "transport", "travel": "transport", "weather": "meteo",
}
TABLER = {
    "System": "interface", "Devices": "appareils", "Design": "design", "Arrows": "fleches",
    "Map": "carte", "Document": "fichiers", "E-commerce": "argent", "Text": "texte", "Letters": "texte",
    "Numbers": "texte", "Shapes": "formes", "Media": "media", "Communication": "communication",
    "Buildings": "batiments", "Math": "maths", "Vehicles": "transport", "Food": "nourriture",
    "Health": "sante", "Sport": "jeux", "Currencies": "argent", "Development": "dev", "Weather": "meteo",
    "Database": "dev", "Mood": "personnes", "Games": "jeux", "Photography": "media", "Nature": "meteo",
    "Computers": "appareils", "Laundry": "batiments", "Charts": "graphiques", "Symbols": "formes",
    "Badges": "formes", "Electrical": "appareils", "Zodiac": "formes", "Gender": "personnes",
    "Version control": "dev", "Animals": "animaux", "Gestures": "personnes", "Extensions": "fichiers",
    "Logic": "maths",
}


def markup(nodes):
    out = []
    for tag, attrs in nodes:
        a = " ".join(f'{k}="{escape(str(v), quote=True)}"' for k, v in attrs.items() if k != "key")
        out.append(f"<{tag} {a}/>")
    return "".join(out)


def main(lucide_pkg, lucide_icons_dir, tabler_pkg, out_path):
    icons = []
    nodes = json.load(open(os.path.join(lucide_pkg, "icon-nodes.json")))
    tags = json.load(open(os.path.join(lucide_pkg, "tags.json")))
    for name, n in sorted(nodes.items()):
        meta_path = os.path.join(lucide_icons_dir, name + ".json")
        cats = json.load(open(meta_path)).get("categories", []) if os.path.exists(meta_path) else []
        cat = next((LUCIDE[c] for c in cats if c in LUCIDE), "interface")
        icons.append([0, name, IDX[cat], " ".join(str(t) for t in tags.get(name, [])), markup(n)])
    tnodes = json.load(open(os.path.join(tabler_pkg, "tabler-nodes-outline.json")))
    tmeta = json.load(open(os.path.join(tabler_pkg, "icons.json")))
    for name, n in sorted(tnodes.items()):
        m = tmeta.get(name, {})
        if m.get("category") == "Brand":
            continue  # logos de marques : exclus
        cat = TABLER.get(m.get("category", ""), "interface")
        icons.append([1, name, IDX[cat], " ".join(str(t) for t in m.get("tags", [])), markup(n)])
    data = {"cats": CATS, "icons": icons}
    with open(out_path, "w") as f:
        json.dump(data, f, ensure_ascii=False, separators=(",", ":"))
    print(f"{len(icons)} icônes → {out_path} ({os.path.getsize(out_path) // 1024} Ko)")


if __name__ == "__main__":
    here = os.path.dirname(os.path.abspath(__file__))
    out = os.path.join(here, "..", "site", "icons", "icons.json")
    os.makedirs(os.path.dirname(out), exist_ok=True)
    main(sys.argv[1], sys.argv[2], sys.argv[3], out)
