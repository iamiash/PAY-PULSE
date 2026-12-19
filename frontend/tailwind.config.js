import animate from 'tailwindcss-animate';

/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Plus Jakarta Sans"', "ui-sans-serif", "system-ui", "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "Roboto", '"Helvetica Neue"', "Arial", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      colors: {
        // ------------------------------------------------------------------
        // PAY-PULSE brand tokens (single source of truth).
        // Deep ink surfaces + blue→cyan accent gradient, used across the
        // app. Applied in the auth module first; remaining pages migrate
        // to these tokens module by module.
        // ------------------------------------------------------------------
        ink: {
          950: "#060A14",
          900: "#0A1020",
          850: "#0C1322",
          800: "#0E1628",
          700: "#141E33",
          600: "#1B2740",
        },
        brand: {
          DEFAULT: "#3B82F6",
          soft: "#60A5FA",
          deep: "#1D4ED8",
          cyan: "#22D3EE",
          teal: "#2DD4BF",
        },
        // Legacy palette tokens (kept until every page migrates).
        palette: {
          cream: "#EFE6D6",
          platinum: "#B8B8AC",
          bronze: "#CBA378",
          terracotta: "#C86D39",
          slate: "#2E4C63",
          charcoal: "#2C2927",
        },
        zenta: {
          bg: "#2C2927",
          card: "#1F2231",
          "card-light": "rgba(44, 41, 39, 0.92)",
          gold: "#CBA378",
          "gold-hover": "#EFE6D6",
          amber: "#C86D39",
          border: "rgba(203, 163, 120, 0.35)"
        },
        jupiter: {
          peach: "#EFE6D6",
          blue: "#2E4C63",
          "blue-hover": "#1E364A"
        },
        // Semantic status tokens (single source of truth for state colors)
        success: {
          DEFAULT: "#34D399",
          soft: "rgba(52, 211, 153, 0.15)",
          border: "rgba(52, 211, 153, 0.40)",
        },
        warning: {
          DEFAULT: "#FBBF24",
          soft: "rgba(251, 191, 36, 0.15)",
          border: "rgba(251, 191, 36, 0.40)",
        },
        danger: {
          DEFAULT: "#FB7185",
          soft: "rgba(251, 113, 133, 0.15)",
          border: "rgba(251, 113, 133, 0.40)",
        },
        info: {
          DEFAULT: "#38BDF8",
          soft: "rgba(56, 189, 248, 0.15)",
          border: "rgba(56, 189, 248, 0.40)",
        },
      },
      boxShadow: {
        '3d-bronze': '0 4px 0 #9E7B4F, 0 6px 15px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.5)',
        '3d-terracotta': '0 4px 0 #934C24, 0 6px 15px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.4)',
        '3d-slate': '0 4px 0 #1A3041, 0 6px 15px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.3)',
        'glow-bronze': '0 0 25px rgba(203, 163, 120, 0.75)',
        'glow-terracotta': '0 0 25px rgba(200, 109, 57, 0.75)',
        'glow-cream': '0 0 25px rgba(239, 230, 214, 0.85)',
        'glow-slate': '0 0 25px rgba(46, 76, 99, 0.85)',
        'gloss-card': '0 25px 60px rgba(0, 0, 0, 0.75), inset 0 1px 1px rgba(239, 230, 214, 0.4)',
      }
    },
  },
  plugins: [animate],
}
