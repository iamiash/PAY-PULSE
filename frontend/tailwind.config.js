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
        sans: ['"Raleway"', "ui-sans-serif", "system-ui", "-apple-system", "BlinkMacSystemFont", '"Segoe UI"', "Roboto", '"Helvetica Neue"', "Arial", "sans-serif"],
        mono: ['"JetBrains Mono"', "ui-monospace", "SFMono-Regular", "Menlo", "Consolas", "monospace"],
      },
      colors: {
        // ------------------------------------------------------------------
        // PAY-PULSE brand tokens (single source of truth).
        // Deep ink surfaces + teal accent gradient (reference palette),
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
          DEFAULT: "#3EB5A9",
          soft: "#8AEADB",
          deep: "#0B6E63",
          cyan: "#69DDC9",
          teal: "#4FC1B7",
        },
        // Legacy palette tokens (kept until every page migrates).
        palette: {
          cream: "#F1F5F9",
          platinum: "#B8B8AC",
          bronze: "#4FC1B7",
          terracotta: "#0D8F81",
          slate: "#334155",
          charcoal: "#1E293B",
        },
        zenta: {
          bg: "#1E293B",
          card: "#1E293B",
          "card-light": "rgba(44, 41, 39, 0.92)",
          gold: "#4FC1B7",
          "gold-hover": "#F1F5F9",
          amber: "#0D8F81",
          border: "rgba(79, 193, 183, 0.35)"
        },
        jupiter: {
          peach: "#F1F5F9",
          blue: "#334155",
          "blue-hover": "#1E293B"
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
          DEFAULT: "#5FD1C1",
          soft: "rgba(95, 209, 193, 0.15)",
          border: "rgba(95, 209, 193, 0.40)",
        },
      },
      boxShadow: {
        '3d-bronze': '0 4px 0 #0B6E63, 0 6px 15px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.5)',
        '3d-terracotta': '0 4px 0 #0B6E63, 0 6px 15px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.4)',
        '3d-slate': '0 4px 0 #1A3041, 0 6px 15px rgba(0, 0, 0, 0.45), inset 0 1px 0 rgba(255, 255, 255, 0.3)',
        'glow-bronze': '0 0 25px rgba(79, 193, 183, 0.75)',
        'glow-terracotta': '0 0 25px rgba(13, 143, 129, 0.75)',
        'glow-cream': '0 0 25px rgba(241, 245, 249, 0.85)',
        'glow-slate': '0 0 25px rgba(46, 76, 99, 0.85)',
        'gloss-card': '0 25px 60px rgba(0, 0, 0, 0.75), inset 0 1px 1px rgba(241, 245, 249, 0.4)',
      }
    },
  },
  plugins: [animate],
}
