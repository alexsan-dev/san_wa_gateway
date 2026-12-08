/**
 * DESIGN TOKENS IMMUABLES TYPESCRIPT (san_*)
 * SOURCE : .agents/rules/BRAND.md
 * COMPATIBILITÉ : React, Next.js, React Native / Expo
 */

export const tokens = {
  "colors": {
    "dark": {
      "primary": "#10B981",
      "primary-hover": "#059669",
      "on-primary": "#030712",
      "surface": "#0B0F19",
      "surface-subtle": "#111827",
      "background": "#030712",
      "on-surface": "#F9FAFB",
      "on-surface-muted": "#9CA3AF",
      "border": "#1F2937",
      "border-focus": "#0EA5E9",
      "accent": "#0EA5E9",
      "success": "#10B981",
      "warning": "#F59E0B",
      "error": "#EF4444",
      "info": "#3B82F6"
    },
    "light": {
      "primary": "#047857",
      "primary-hover": "#065F46",
      "on-primary": "#FFFFFF",
      "surface": "#FFFFFF",
      "surface-subtle": "#F8FAFC",
      "background": "#F1F5F9",
      "on-surface": "#0F172A",
      "on-surface-muted": "#475569",
      "border": "#E2E8F0",
      "border-focus": "#0284C7",
      "accent": "#0284C7",
      "success": "#059669",
      "warning": "#D97706",
      "error": "#DC2626",
      "info": "#2563EB"
    },
    "raw": {
      "primary": "#10B981",
      "primary-hover": "#059669",
      "on-primary": "#030712",
      "surface": "#0B0F19",
      "surface-subtle": "#111827",
      "background": "#030712",
      "on-surface": "#F9FAFB",
      "on-surface-muted": "#9CA3AF",
      "border": "#1F2937",
      "border-focus": "#0EA5E9",
      "accent": "#0EA5E9",
      "success": "#10B981",
      "warning": "#F59E0B",
      "error": "#EF4444",
      "info": "#3B82F6"
    }
  },
  "spacing": {
    "1": 4,
    "2": 8,
    "3": 12,
    "4": 16,
    "5": 20,
    "6": 24,
    "8": 32,
    "10": 40,
    "12": 48,
    "16": 64
  },
  "radii": {
    "none": 0,
    "sm": 4,
    "md": 8,
    "lg": 12,
    "xl": 16,
    "full": 9999
  },
  "shadows": {
    "none": "none",
    "sm": "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
    "md": "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)",
    "lg": "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)",
    "xl": "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)"
  },
  "motion": {
    "duration": {
      "fast": 150,
      "normal": 250,
      "slow": 400
    },
    "easing": {
      "standard": "cubic-bezier(0.2, 0.0, 0.0, 1.0)",
      "spring": "cubic-bezier(0.175, 0.885, 0.32, 1.275)",
      "decelerate": "cubic-bezier(0.0, 0.0, 0.2, 1.0)",
      "ease-in": "cubic-bezier(0.4, 0.0, 1.0, 1.0)",
      "ease-out": "cubic-bezier(0.0, 0.0, 0.2, 1.0)",
      "ease-in-out": "cubic-bezier(0.16, 1.0, 0.3, 1.0)"
    }
  },
  "typography": {
    "fontFamily": {
      "sans": "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif",
      "display": "Inter, -apple-system, sans-serif",
      "mono": "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
    }
  }
} as const;

export type DesignTokens = typeof tokens;
export type ColorTokenName = keyof typeof tokens.colors.dark;
export type SpacingScale = keyof typeof tokens.spacing;
export type RadiusScale = keyof typeof tokens.radii;
export type MotionEasing = keyof typeof tokens.motion.easing;
export type MotionDuration = keyof typeof tokens.motion.duration;

// Exports raccourcis pour une utilisation ergonomique
export const colors = tokens.colors;
export const spacing = tokens.spacing;
export const radii = tokens.radii;
export const shadows = tokens.shadows;
export const motion = tokens.motion;
export default tokens;
