# OpsAgent — Design System (MASTER)

> Généré le 11/12/2026 via le skill **ui-ux-pro-max** (datasets consultés manuellement —
> `search.py` requiert Python 3, non installé sur ce poste).
> Règle produit n°166 « Status Page / Incident Management » (confiance 0,94) × règle n°81
> « Developer Tool / IDE », styles **Dark Mode (OLED)** + **Data-Dense Dashboard**,
> typographie pairing n°9 **Developer Mono**.

## PATTERN

Real-Time / Operations — reconnaissance instantanée de l'état et chronologie d'incident fiable.
Must-have (règle 166) : severity-badges · incident-timeline · service-status-matrix · uptime-history.

## STYLE

- **Dark Mode (OLED)** : fond noir bleuté profond, accents vibrants réservés au statut, focus visible, contraste ≥ 7:1 pour le texte courant, jamais de fond blanc.
- **Data-Dense Dashboard** : grille dense, tables compactes, KPI en tête, hover de ligne, états de chargement stables (pas de saut de contenu).
- Motion : subtil uniquement (150-200 ms, pulse discret sur les éléments en attente), `prefers-reduced-motion` respecté.

## COLORS (tokens sémantiques)

| Token | Valeur | Rôle |
|---|---|---|
| `--bg` | `#0A0E27` | Fond OLED midnight |
| `--surface` | `#10152B` | Cartes |
| `--surface-2` | `#141B33` | Surfaces secondaires, hover |
| `--border` | `#232C4D` | Bordures fines |
| `--text` | `#E6EAF2` | Texte courant (≈ 15:1) |
| `--muted` | `#8A94AD` | Texte secondaire (≈ 5.5:1) |
| `--accent` | `#0080FF` | Liens, focus, nav active — Electric Blue |
| `--ok` | `#22C55E` | Statut : succès / exécuté / lecture |
| `--warn` | `#F59E0B` | Statut : en attente / maintenance |
| `--err` | `#EF4444` | Statut : incident / écriture / échec |

Couleurs de statut prescrites par la règle 166 (« status green + incident red + maintenance amber + neutral dark »), valeurs normalisées par le style Data-Dense.
**Interdit** : gradients violet/rose « IA », graphiques décoratifs, états d'erreur cachés (anti-patterns règles 166 + globales).

## TYPOGRAPHY — Developer Mono

- **JetBrains Mono** : titres, IDs de runs/actions, noms d'outils, timestamps, code — l'ADN dev-tool.
- **IBM Plex Sans** : prose, rationales, libellés.
- Import Google Fonts avec repli système (`Consolas`, `Segoe UI`) — la démo reste fonctionnelle hors ligne.

## KEY EFFECTS

Hover de ligne tableau · skeleton de chargement (hauteur stable) · pulse 2 s sur les actions en attente · anneaux de focus visibles partout · transitions 150 ms.

## PRE-DELIVERY CHECKLIST (web)

- [ ] Contraste ≥ 4.5:1 sur tout le texte (badges compris — texte coloré sur fond OLED, jamais gris pâle)
- [ ] `cursor-pointer` sur tout cliquable ; `focus-visible` stylé
- [ ] Badges : libellés courts `nowrap`, sémantique statique (état) vs interactive (action)
- [ ] Aucun emoji en icône ; ✓/✗ doublés d'un libellé sr-only
- [ ] `aria-live` sur les zones qui pollent
- [ ] Responsive 375 → 1440 px sans clipping ; `prefers-reduced-motion` respecté
- [ ] Aucune donnée décorative : chaque chiffre est réel

## Overrides pages

`pages/` — aucune dérive pour l'instant ; le Master suffit aux quatre écrans.
