# Charte Visuelle & Système de Logos — Série `san_*`

> **Écosystème :** Suite d'outils open-source Cloud & IA par **Alexsan.pro** (`san_ai_harness`, `san_wa_gateway`, et futurs modules `san_*`).  
> **Direction artistique :** **Swiss Precision Modulaire** — un châssis géométrique commun (« l'usine SAN ») associé à un cœur métier et une couleur signal propres à chaque outil.

## 1. Principe d'Unification : Châssis Commun + Cœur Métier

Pour que chaque nouveau dépôt `san_*` soit immédiatement reconnaissable comme appartenant à la même famille technique tout en gardant son identité propre, tous les logos reposent sur une architecture en **2 couches** tracée sur une **grille stricte de `8 px`** (angles chanfreinés à 45° de `8 px` sur le châssis, `4 px` sur le cœur) :

1. **Le Châssis SAN (invariant sur toute la série) :**
   - **Épine dorsale S** : deux équerres pleines opposées (haut-gauche + bas-droite) en encre monochrome principale (`#FAFAFA` en sombre, `#09090B` en clair).
   - **Rails d'architecture** : deux blocs d'ancrage secondaires (haut-droite + bas-gauche) en acier neutre (`#52525B` en sombre, `#A1A1AA` en clair).
   - **Zéro contour fin, zéro dégradé IA générique** : uniquement des aplats géométriques nets qui restent lisibles de `16×16 px` (favicon) à `512×512 px`.
2. **Le Cœur Métier (unique par outil) :**
   - Logé au centre exact du châssis dans la **zone de sécurité `64×56 px`** (`x: 48..112`, `y: 52..108`, centre optique `(80, 80)` sur le repère `160×160`).
   - Utilise **1 seule couleur d'accent** correspondant à la famille Cloud/IA de l'outil, avec un ou plusieurs **pions carrés évidés de `8×8 px`** en encre de fond (`#09090B` / `#0D1117` / `#FFFFFF`) pour assurer la cohérence optique entre outils.

## 2. Spécifications Géométriques (Source de Vérité SVG)

### Châssis `160×160` (identique dans tous les fichiers)

```xml
<!-- Épine S (Encre principale : #FAFAFA dark / #09090B light) -->
<path d="M24 16H108V40H40V92H16V24L24 16Z" />
<path d="M120 68H144V136L136 144H52V120H120V68Z" />

<!-- Rails secondaires (Acier : #52525B dark / #A1A1AA light) -->
<path d="M120 16H136L144 24V56H120V16Z" />
<path d="M16 104H40V144H24L16 136V104Z" />
```

### Formats Standards Obligatoires

| Asset | `viewBox` / Taille | Placement du Monogramme | Usage |
| :--- | :--- | :--- | :--- |
| `san_<slug>_icon.svg` | `0 0 512 512` | Badge `#09090B` (`rx="96"`), filet intérieur `#27272A` (`x=8 y=8 w=496 h=496 rx=88`), châssis `translate(76 76) scale(2.25)` | Favicon, icône CLI/plugin, avatar GitHub, Docker Hub, npm |
| `san_<slug>_logo_dark.svg` | `0 0 900 220` | Châssis `translate(28 30)` (`160×160`), sans fond (transparent pour `#0D1117`) | README GitHub (mode sombre), docs sombres |
| `san_<slug>_logo_light.svg` | `0 0 900 220` | Châssis `translate(28 30)` (`160×160`), sans fond (transparent pour `#FFFFFF`) | README GitHub (mode clair), docs claires |

## 3. Typographie, Nommage & Mise en Page Horizontale (`900×220`)

La cohérence « sortie de la même usine » repose autant sur la typographie et les alignements que sur le pictogramme :

- **Convention de wordmark :** toujours en minuscules `snake_case`, au format `san_<domaine>_<outil>` (12 à 16 caractères recommandés pour garder la même emprise optique sur `900 px`).
  - Les underscores `_` sont systématiquement colorés dans la **couleur d'accent de l'outil** (`<tspan fill="...">_</tspan>`).
- **Wordmark (`<text>`) :** `x="220" y="114"`, `font-size="74"`, `font-weight="800"`, `letter-spacing="-2.4"`, police `ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif`.
- **Filet technique Swiss Precision :**
  - Segment d'accent : `x="222" y="134" width="64" height="4"` (couleur d'accent).
  - Filet neutre : `x="294" y="135.5" width="548" height="1"` (`#27272A` sombre / `#E4E4E7` clair).
- **Sous-titre technique :**
  - Pion carré : `x="222" y="155" width="8" height="8"` (couleur d'accent).
  - Libellé : `x="242" y="164"`, `font-size="16"`, `font-weight="600"`, `letter-spacing="2.4"`, monospace majuscules, toujours terminé par `· ALEXSAN.PRO` (environ 36 à 42 caractères).

## 4. Matrice des Couleurs par Domaine Cloud & IA

Chaque domaine fonctionnel de la série `san_*` reçoit une paire d'accents calibrée pour le contraste WCAG sur fond sombre (`#0D1117` / `#09090B`) et fond clair (`#FFFFFF`).

| Domaine / Famille | Outil Actuel ou Futur | Accent Mode Sombre | Accent Mode Clair | Cœur Métier (Zone `64×56`) |
| :--- | :--- | :--- | :--- | :--- |
| **IA & Orchestration** | `san_ai_harness` | `#F97316` *(Signal Orange)* | `#EA580C` *(Signal Burnt)* | Barre de verrou mécanique + 1 pion `8×8` |
| **Messagerie & Gateways** | `san_wa_gateway` (`san_whatsapp_api`) | `#10B981` *(Signal Emerald)* | `#059669` *(Emerald Deep)* | Bulle relais chanfreinée à 45° + 3 pions `8×8` |
| **Cloud, Infra & Déploiement** | `san_cloud_*` *(gabarit prêt)* | `#06B6D4` *(Signal Cyan)* | `#0891B2` *(Cyan Deep)* | Nœud / conteneur chanfreiné + pions `8×8` |
| **Données, Queues & Stockage** | `san_data_*` / `san_db_*` | `#3B82F6` *(Signal Blue)* | `#2563EB` *(Cobalt Deep)* | Strates / cylindre angulaire + pions `8×8` |
| **Sécurité, Auth & Vault** | `san_sec_*` / `san_auth_*` | `#EF4444` *(Signal Crimson)* | `#DC2626` *(Crimson Deep)* | Bouclier / clé géométrique + pion `8×8` |
| **Observabilité & Benchmarks** | `san_obs_*` / `san_bench_*` | `#EAB308` *(Signal Amber)* | `#CA8A04` *(Amber Deep)* | Barres métriques / curseur + pion `8×8` |

### Palette Neutre Partagée (invariante)

| Rôle | Mode Sombre (`_dark.svg`) | Mode Clair (`_light.svg`) | Icône (`_icon.svg`) |
| :--- | :--- | :--- | :--- |
| **Fond / Badge** | Transparent *(cible `#0D1117`)* | Transparent *(cible `#FFFFFF`)* | `#09090B` + bordure `#27272A` |
| **Épine S & Wordmark** | `#FAFAFA` *(Pure Snow)* | `#09090B` *(Carbon Black)* | `#FAFAFA` |
| **Rails Secondaires** | `#52525B` *(Zinc Steel)* | `#A1A1AA` *(Brushed Aluminium)* | `#52525B` |
| **Évidements (Pions `8×8`)** | `#0D1117` | `#FFFFFF` | `#09090B` |
| **Filet & Sous-titre** | `#27272A` / `#A1A1AA` | `#E4E4E7` / `#52525B` | — |

## 5. Intégration Standard dans les Dépôts GitHub

### Arborescence Recommandée (identique dans chaque dépôt)

```txt
logos/
├── san_<slug>_icon.svg          # 512×512 (icône universelle)
├── san_<slug>_logo_dark.svg     # 900×220 (thème sombre GitHub)
└── san_<slug>_logo_light.svg    # 900×220 (thème clair GitHub)
```

### Balise `<picture>` Adaptative pour `README.md`

Pour **`san_whatsapp_api` (`san_wa_gateway`)** :

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./logos/san_wa_logo_dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./logos/san_wa_logo_light.svg" />
    <img src="./logos/san_wa_logo_dark.svg" alt="san_wa_gateway — Sovereign WhatsApp Gateway" width="560" />
  </picture>
</p>
```

Pour **`san_ai_harness`** :

```html
<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="./logos/san_harness_logo_dark.svg" />
    <source media="(prefers-color-scheme: light)" srcset="./logos/san_harness_logo_light.svg" />
    <img src="./logos/san_harness_logo_dark.svg" alt="san_ai_harness — Dual-Harness Orchestration" width="560" />
  </picture>
</p>
```

> **Astuce cohérence README :** Utiliser exactement `width="560"` dans tous les dépôts `san_*` garantit une hauteur et une taille de wordmark rigoureusement identiques quand un utilisateur passe d'un dépôt GitHub à un autre.

## 6. Checklist pour Créer le Logo d'un Nouvel Outil `san_*`

1. Partir des fichiers du dossier `template/` (`san_template_icon.svg`, `_logo_dark.svg`, `_logo_light.svg`).
2. Choisir la **paire de couleurs d'accent** correspondant au domaine dans le tableau de la section 4 (ne jamais mélanger 2 couleurs d'accent dans un même logo).
3. Remplacer le nœud neutre dans la zone `x: 48..112, y: 52..108` par un **cœur métier plein** respectant la grille `8 px`, les chanfreins à 45° (`4 px`) et au moins un **pion évidé `8×8 px`**, puis supprimer le rectangle pointillé de gabarit.
4. Mettre à jour le wordmark en `snake_case` (`san_<domaine>_<outil>`) avec les underscores `_` colorés dans l'accent, et le sous-titre monospace majuscule se terminant par `· ALEXSAN.PRO`.
5. Vérifier le rendu sur fond `#0D1117` (GitHub Dark) et `#FFFFFF` (GitHub Light) ainsi que la lisibilité de l'icône réduite à `24×24 px`.
