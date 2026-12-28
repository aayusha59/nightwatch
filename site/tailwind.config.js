/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ["./components/**/*.tsx", "./app/**/*.tsx"],
  theme: {
    container: { center: true, padding: "clamp(1.5rem, 4vw, 3rem)", screens: { "2xl": "1400px" } },
    extend: {
      fontFamily: { sans: ["var(--font-sans)", "sans-serif"] },
      colors: {
        border: "hsl(var(--border))",
        ring: "hsl(var(--primary))",
        background: "hsl(var(--background))",
        foreground: "hsl(var(--foreground))",
        soft: "hsl(var(--soft))",
        muted: { DEFAULT: "hsl(var(--muted))", foreground: "hsl(var(--muted-foreground))" },
        primary: { DEFAULT: "hsl(var(--primary))", foreground: "hsl(var(--primary-foreground))" },
        watch: "hsl(var(--watch))",
        // Only for the target and the moment the alarm rings.
        alarm: "hsl(var(--alarm))",
      },
      keyframes: {
        shake: { "0%, 100%": { transform: "translateX(-2px)" }, "50%": { transform: "translateX(2px)" } },
      },
      animation: {
        shake: "shake 0.16s linear 22",
      },
    },
  },
}
