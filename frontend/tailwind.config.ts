import type { Config } from 'tailwindcss';

const config: Config = {
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        arctic: {
          main: '#FAFCF9',
          app: '#F5F8F4',
          sage: '#EDF3E8',
          card: '#FFFFFF',
          border: '#DCE5D8',
          hover: '#E8F0E3',
          active: '#DDEECF',
        },
        nvidia: {
          green: '#76B900',
          lime: '#B4EF45',
          forest: '#356B32',
          graphite: '#17231C',
          slate: '#66756C',
          muted: '#7B887E',
        },
        semantic: {
          success: '#15803D',
          info: '#2563EB',
          warning: '#B45309',
          error: '#DC2626',
          ai: '#7C3AED',
        },
      },
      fontFamily: {
        sans: ['var(--font-sans)', 'Inter', 'Segoe UI', 'sans-serif'],
        display: ['var(--font-display)', 'Space Grotesk', 'sans-serif'],
        mono: ['var(--font-mono)', 'JetBrains Mono', 'monospace'],
      },
    },
  },
  plugins: [],
};

export default config;
