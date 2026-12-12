# Visual Identity & Logo System - `san_*` Series

> **Ecosystem:** Open-source Cloud & Gateway tools (`san_wa_gateway` and modular utilities under the MIT License).  
> **Art Direction:** **Swiss Precision Modular** — a shared geometric chassis combined with a tool-specific signal core and accent palette.

## 1. Unification Principle: Shared Chassis + Domain Core

All brand assets follow a **2-layer geometry** built on an **`8 px` grid** (`8 px` 45-degree chamfers on the outer chassis, `4 px` chamfers on the inner module):

1. **Shared SAN Chassis (invariant across assets):**
   - **Primary S-spine:** two opposing L-brackets (top-left + bottom-right) in primary monochrome ink (`#FAFAFA` on dark, `#09090B` on light).
   - **Architecture rails:** two secondary anchor blocks (top-right + bottom-left) in neutral steel (`#52525B` on dark, `#A1A1AA` on light).
   - **Zero thin outlines or AI gradients:** crisp solid geometry legible from `16x16 px` favicons up to `512x512 px` icons.
2. **Domain Core:**
   - Centered inside the chassis safe zone (`64x56 px`, `x: 48..112`, `y: 52..108`, optical center `(80, 80)` inside the `160x160` view).
   - Uses one domain accent color with cut-out `8x8 px` square nodes in background ink (`#09090B` / `#0D1117` / `#FFFFFF`).

## 2. Geometric Specifications (SVG Source of Truth)

### Chassis `160x160`

```xml
<!-- Primary Spine (Main Ink: #FAFAFA dark / #09090B light) -->
<path d="M24 16H108V40H40V92H16V24L24 16Z" />
<path d="M120 68H144V136L136 144H52V120H120V68Z" />

<!-- Secondary Rails (Steel: #52525B dark / #A1A1AA light) -->
<path d="M120 16H136L144 24V56H120V16Z" />
<path d="M16 104H40V144H24L16 136V104Z" />
```

### Standard Asset Formats

| Asset | `viewBox` / Size | Placement | Usage |
| :--- | :--- | :--- | :--- |
| `logo_icon.svg` | `0 0 512 512` | Badge `#09090B` (`rx="96"`), inner stroke `#27272A`, chassis `translate(76 76) scale(2.25)` | Favicon, CLI/plugin icon, container registry avatar |
| `logo_dark.svg` | `0 0 900 220` | Chassis `translate(28 30)` (`160x160`), transparent background (`#0D1117`) | GitHub dark theme README, dark docs |
| `logo_light.svg` | `0 0 900 220` | Chassis `translate(28 30)` (`160x160`), transparent background (`#FFFFFF`) | GitHub light theme README, light docs |

## 3. Typography, Naming & Horizontal Layout (`900x220`)

- **Wordmark convention:** lowercase `snake_case` (`san_wa_gateway`) with `_` colored in the primary accent (`<tspan fill="...">_</tspan>`).
- **Wordmark (`<text>`):** `x="220" y="114"`, `font-size="74"`, `font-weight="800"`, `letter-spacing="-2.4"`, font stack `ui-sans-serif, -apple-system, BlinkMacSystemFont, 'Segoe UI', Inter, Roboto, sans-serif`.
- **Swiss Precision divider:** accent segment `x="222" y="134" width="64" height="4"` plus neutral line `x="294" y="135.5" width="548" height="1"`.
- **Subtitle:** `8x8` accent square at `x="222" y="155"` + uppercase monospace label at `x="242" y="164"`, ending with `· MIT`.

## 4. Messaging Accent Palette (`san_wa_gateway`)

| Role | Dark Theme (`logo_dark.svg`) | Light Theme (`logo_light.svg`) | Icon (`logo_icon.svg`) |
| :--- | :--- | :--- | :--- |
| **Accent** | `#10B981` *(Signal Emerald)* | `#059669` *(Emerald Deep)* | `#10B981` |
| **Background / Badge** | Transparent *(for `#0D1117`)* | Transparent *(for `#FFFFFF`)* | `#09090B` + `#27272A` border |
| **Spine & Wordmark** | `#FAFAFA` | `#09090B` | `#FAFAFA` |
| **Secondary Rails** | `#52525B` | `#A1A1AA` | `#52525B` |
| **Cut-out Nodes (`8x8`)** | `#0D1117` | `#FFFFFF` | `#09090B` |
| **Divider & Subtitle** | `#27272A` / `#A1A1AA` | `#E4E4E7` / `#52525B` | - |

## 5. Responsive `<picture>` Snippet in `README.md`

```html
<picture>
  <source media="(prefers-color-scheme: dark)" srcset="./logos/logo_dark.svg">
  <img alt="SAN WhatsApp Gateway" src="./logos/logo_light.svg" width="340">
</picture>
```
