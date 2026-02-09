/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx,ts,tsx}'],
  darkMode: 'class',
  theme: {
    extend: {
      colors: {
        primary: '#197fe6',
        'background-light': '#f8fafc',
        'background-dark': '#111921',
        'surface-dark': '#1a2632',
        'surface-light': '#ffffff',
        'border-light': '#e2e8f0',
        'viewer-bg': '#000000',
        'viewer-border': '#334155',
        'surface-border': '#344d65',
        'text-secondary': '#93adc8',
      },
      fontFamily: {
        display: ['"Space Grotesk"', 'sans-serif'],
        body: ['"Noto Sans"', 'sans-serif'],
      },
      borderRadius: {
        DEFAULT: '0.25rem',
        lg: '0.5rem',
        xl: '0.75rem',
        full: '9999px',
      },
    },
  },
  plugins: [],
};
