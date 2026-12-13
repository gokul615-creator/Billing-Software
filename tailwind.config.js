/** @type {import('tailwindcss').Config} */
module.exports = {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      fontFamily: {
        sans: ['"Manrope"', '"Segoe UI"', 'system-ui', '-apple-system', 'sans-serif'],
        mono: ['"Cascadia Code"', 'Consolas', 'ui-monospace', 'monospace'],
      },
      colors: {
        brand: {
          50: '#F3F6EC',
          100: '#E9EEDC',
          200: '#D6DFC0',
          300: '#BCC99A',
          400: '#788B4A',
          500: '#556B2F',
          600: '#556B2F',
          700: '#3F5125',
          800: '#34452A',
          900: '#283226',
        },
        olive: {
          sidebar: '#34452A',
          sidebarHover: '#3F5125',
          primary: '#556B2F',
          deep: '#3F5125',
          dark: '#34452A',
          secondary: '#788B4A',
          light: '#E9EEDC',
          pale: '#F3F6EC',
          bg: '#F8F9F4',
          card: '#FFFFFF',
          ink: '#283226',
          muted: '#5F665A',
          border: '#E4E8DC',
          brass: '#A98B4F',
          success: '#3D6B2F',
          warning: '#8A5A00',
          warningBg: '#FFF4D6',
          danger: '#A63D32',
          error: '#A63D32',
        },
      },
    },
  },
  plugins: [],
};
