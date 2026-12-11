/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        ink: { DEFAULT: '#17191c', 2: '#3a3e44', 3: '#6b7078', 4: '#9ca1a8' },
        paper: { DEFAULT: '#f5f4ef', 2: '#ecebe4', 3: '#dedcd2' },
        brand: { 50: '#eaf4f1', 100: '#cfe6df', 300: '#6fb3a1', 500: '#1f7a66', 600: '#176352', 700: '#114c3f' },
        warn: { 50: '#fbf3e3', 500: '#b7791f', 700: '#8a5a12' },
        bad: { 50: '#fbeceb', 500: '#c0392b', 700: '#922b21' },
      },
      fontFamily: {
        sans: ['"Inter Variable"', 'Inter', 'ui-sans-serif', 'system-ui', '-apple-system', '"Segoe UI"', 'Roboto', 'sans-serif'],
      },
    },
  },
  plugins: [],
};
