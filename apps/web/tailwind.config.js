/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      colors: {
        // Rudralife brand — deep spiritual saffron + ink
        brand: {
          50: '#fdf6ee',
          100: '#f9e6cf',
          200: '#f2c99c',
          300: '#eaa863',
          400: '#e3893a',
          500: '#d96f1e',
          600: '#c25716',
          700: '#a14117',
          800: '#823619',
          900: '#6b2e18',
        },
        ink: {
          50: '#f6f7f9',
          100: '#eceef2',
          200: '#d4d9e3',
          300: '#aeb7c9',
          400: '#8290aa',
          500: '#61708d',
          600: '#4c5a74',
          700: '#3f4a5e',
          800: '#374050',
          900: '#0f172a',
          950: '#080d18',
        },
      },
      fontFamily: {
        sans: ['ui-sans-serif', 'system-ui', '-apple-system', 'Segoe UI', 'Roboto', 'Helvetica', 'Arial', 'sans-serif'],
      },
      boxShadow: {
        card: '0 1px 2px rgba(15,23,42,0.06), 0 1px 3px rgba(15,23,42,0.10)',
        lift: '0 10px 30px -12px rgba(15,23,42,0.25)',
      },
    },
  },
  plugins: [],
}
