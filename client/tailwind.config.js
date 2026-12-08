/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,jsx}'],
  theme: {
    extend: {
      colors: {
        walnut: '#5B4632',
        champagne: '#F4D9A0',
        amberburn: '#C8792C',
        ivory: '#FFF9ED',
        espresso: '#241C15',
      },
      fontFamily: {
        display: ['"Playfair Display"', 'Georgia', 'serif'],
        sans: ['Manrope', 'system-ui', '-apple-system', 'sans-serif'],
      },
      boxShadow: {
        editorial: '0 14px 40px -14px rgba(36, 28, 21, 0.16)',
        card: '0 6px 24px -8px rgba(91, 70, 50, 0.14)',
      },
    },
  },
  plugins: [],
};
