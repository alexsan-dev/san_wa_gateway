/**
 * EXTENSION DE THÈME TAILWIND CSS (san_*)
 * SOURCE : .agents/rules/BRAND.md
 * USAGE dans tailwind.config.js :
 *   import { tailwindThemeExtend } from './src/styles/tokens/tailwind.tokens.js';
 *   module.exports = { theme: { extend: tailwindThemeExtend } };
 */

export const tailwindThemeExtend = {
  "colors": {
    "primary": "var(--color-primary, #10B981)",
    "primary-hover": "var(--color-primary-hover, #059669)",
    "on-primary": "var(--color-on-primary, #030712)",
    "surface": "var(--color-surface, #0B0F19)",
    "surface-subtle": "var(--color-surface-subtle, #111827)",
    "background": "var(--color-background, #030712)",
    "on-surface": "var(--color-on-surface, #F9FAFB)",
    "on-surface-muted": "var(--color-on-surface-muted, #9CA3AF)",
    "border": "var(--color-border, #1F2937)",
    "border-focus": "var(--color-border-focus, #0EA5E9)",
    "accent": "var(--color-accent, #0EA5E9)",
    "success": "var(--color-success, #10B981)",
    "warning": "var(--color-warning, #F59E0B)",
    "error": "var(--color-error, #EF4444)",
    "info": "var(--color-info, #3B82F6)"
  },
  "spacing": {
    "1": "4px",
    "2": "8px",
    "3": "12px",
    "4": "16px",
    "5": "20px",
    "6": "24px",
    "8": "32px",
    "10": "40px",
    "12": "48px",
    "16": "64px"
  },
  "borderRadius": {
    "none": "0px",
    "sm": "4px",
    "md": "8px",
    "lg": "12px",
    "xl": "16px",
    "full": "9999px"
  },
  "boxShadow": {
    "none": "none",
    "sm": "0 1px 2px 0 rgba(0, 0, 0, 0.05)",
    "md": "0 4px 6px -1px rgba(0, 0, 0, 0.1), 0 2px 4px -2px rgba(0, 0, 0, 0.1)",
    "lg": "0 10px 15px -3px rgba(0, 0, 0, 0.1), 0 4px 6px -4px rgba(0, 0, 0, 0.1)",
    "xl": "0 20px 25px -5px rgba(0, 0, 0, 0.1), 0 8px 10px -6px rgba(0, 0, 0, 0.1)"
  },
  "transitionDuration": {
    "fast": "150ms",
    "normal": "250ms",
    "slow": "400ms"
  },
  "transitionTimingFunction": {
    "standard": "cubic-bezier(0.2, 0.0, 0.0, 1.0)",
    "spring": "cubic-bezier(0.175, 0.885, 0.32, 1.275)",
    "decelerate": "cubic-bezier(0.0, 0.0, 0.2, 1.0)",
    "ease-in": "cubic-bezier(0.4, 0.0, 1.0, 1.0)",
    "ease-out": "cubic-bezier(0.0, 0.0, 0.2, 1.0)",
    "ease-in-out": "cubic-bezier(0.16, 1.0, 0.3, 1.0)"
  },
  "fontFamily": {
    "sans": "Inter, -apple-system, BlinkMacSystemFont, \"Segoe UI\", Roboto, sans-serif",
    "display": "Inter, -apple-system, sans-serif",
    "mono": "JetBrains Mono, ui-monospace, SFMono-Regular, Menlo, monospace"
  }
};

export default tailwindThemeExtend;
