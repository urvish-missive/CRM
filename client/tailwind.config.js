/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{ts,tsx}'],
  theme: {
    extend: {
      colors: {
        // Red-orange ("vermilion"). 700 and darker keep white text at 4.5:1 or better.
        brand: {
          50: '#fff4ef',
          100: '#ffe4d9',
          200: '#ffc5ae',
          300: '#ff9b78',
          400: '#fb6a43',
          500: '#f2481f',
          600: '#dc3512',
          700: '#b8290e',
          800: '#962412',
          900: '#7a2113',
        },
      },
      fontFamily: {
        sans: ['Inter', 'ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'sans-serif'],
        mono: ['JetBrains Mono', 'ui-monospace', 'SFMono-Regular', 'Menlo', 'Consolas', 'monospace'],
      },
    },
  },
  plugins: [],
};
