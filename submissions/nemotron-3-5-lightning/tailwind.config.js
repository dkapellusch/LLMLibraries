/** @type {import('tailwindcss').Config} */
export default {
  content: [
    './index.html',
    './src/**/*.{svelte,js,ts}',
  ],
  theme: {
    extend: {
      fontFamily: {
        display: ['"Georgia"', 'serif'],
        body: ['"Helvetica Neue"', 'Arial', 'sans-serif'],
      },
      colors: {
        library: {
          dark: '#1a1a24',
          light: '#f5f0eb',
          accent: '#c9a227',
          muted: '#6b6b80',
        }
      },
    },
  },
  plugins: [],
}
