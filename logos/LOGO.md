# Visual Identity & Logo System — `san_wa_gateway`

> **Ecosystem:** Alexsan.pro SAN Series (`san_*`) Open-Source Tools under the MIT License.  
> **Art Direction:** **Swiss Precision Modular** — invariant `160x160` SAN chassis combined with a domain-specific core (`Messaging & Gateways`).

---

## 1. Two-Layer Geometry (`8 px` Grid)

1. **Invariant SAN Chassis (`160x160`):**
   - **Primary S-Spine:** opposing L-brackets (`#FAFAFA` dark/icon, `#09090B` light).
   - **Secondary Rails:** opposing structural anchor blocks (`#52525B` dark/icon, `#A1A1AA` light).
2. **Domain Core (`64x56` safe zone, `x: 48..112`, `y: 52..108`):**
   - 45-degree chamfered relay packet with three 8x8 cut-out nodes.

```xml
<!-- Invariant SAN Chassis (160x160 on 8px grid) -->
<path d="M24 16H108V40H40V92H16V24L24 16Z" />
<path d="M120 68H144V136L136 144H52V120H120V68Z" />
<path d="M120 16H136L144 24V56H120V16Z" />
<path d="M16 104H40V144H24L16 136V104Z" />
```

---

## 2. Standard Repository Assets (`logos/`)

| File | `viewBox` | Placement | Usage |
| :--- | :--- | :--- | :--- |
| `logo_icon.svg` | `0 0 512 512` | Obsidian badge `#09090B` (`rx="96"`), stroke `#27272A`, chassis `translate(76 76) scale(2.25)` | README header (GitHub, npm, Docker, PyPI), favicon, CLI avatar |
| `logo_dark.svg` | `0 0 900 220` | Chassis `translate(28 30)`, transparent background | Dark docs, social OG cards, presentations |
| `logo_light.svg` | `0 0 900 220` | Chassis `translate(28 30)`, transparent background | Light docs, printable sheets, light slides |

---

## 3. Domain Color & Typography Specification

| Role | Icon (`logo_icon.svg`) | Dark (`logo_dark.svg`) | Light (`logo_light.svg`) |
| :--- | :--- | :--- | :--- |
| **Domain Accent (Messaging & Gateways)** | `#10B981` | `#10B981` | `#059669` |
| **Background / Badge** | `#09090B` + `#27272A` stroke | Transparent (`#0D1117`) | Transparent (`#FFFFFF`) |
| **Spine & Wordmark** | `#FAFAFA` | `#FAFAFA` | `#09090B` |
| **Secondary Rails** | `#52525B` | `#52525B` | `#A1A1AA` |
| **Cut-out Nodes (`8x8`)** | `#09090B` | `#0D1117` | `#FFFFFF` |
| **Divider & Subtitle** | `—` | `#27272A` / `#A1A1AA` | `#E4E4E7` / `#52525B` |

* **Wordmark:** `san_wa_gateway` (`x="220" y="114"`, `font-size="74"`, `font-weight="800"`, `letter-spacing="-2.4"`, accent `<tspan>_</tspan>`).
* **Subtitle:** `WHATSAPP GATEWAY · ALEXSAN.PRO` (`x="242" y="164"`, uppercase monospace, `letter-spacing="2.4"`, ending with `· ALEXSAN.PRO`).

---

## 4. Official README Header Snippet (GitHub + npm Safe)

```html
<p align="center">
  <img src="https://raw.githubusercontent.com/alexsan-dev/san_wa_gateway/main/logos/logo_icon.svg" alt="san_wa_gateway Icon" width="96" height="96" />
</p>
```
