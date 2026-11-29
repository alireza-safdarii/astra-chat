/** @type {import('tailwindcss').Config} */
export default {
  content: [
    "./index.html",
    "./src/**/*.{js,ts,jsx,tsx}",
  ],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        tg: {
          blue: '#2481cc',
          'blue-hover': '#1d6fae',
          'blue-light': '#eff7ff',
          dark: '#0e1621',
          'dark-sidebar': '#17212b',
          'dark-panel': '#242f3d',
          'dark-bubble-in': '#182533',
          'dark-bubble-out': '#2b5278',
          'dark-border': '#10171f',
          'light-bubble-in': '#ffffff',
          'light-bubble-out': '#effdde',
          'light-bg': '#f4f4f5',
          'light-sidebar': '#ffffff',
        }
      },
      fontFamily: {
        sans: ['Vazirmatn', 'Segoe UI', 'Tahoma', 'Arial', 'sans-serif'],
      }
    },
  },
  plugins: [],
};
