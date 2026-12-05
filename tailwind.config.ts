import type { Config } from 'tailwindcss';

const config: Config = {
  darkMode: 'class',
  content: [
    './src/pages/**/*.{js,ts,jsx,tsx,mdx}',
    './src/components/**/*.{js,ts,jsx,tsx,mdx}',
    './src/app/**/*.{js,ts,jsx,tsx,mdx}',
  ],
  theme: {
    extend: {
      colors: {
        washi: {
          50: '#FAF9F5',
          100: '#F7F5F0',
          200: '#EEEAE0',
          300: '#DFD9CA',
        },
        sage: {
          50: '#F2F6F3',
          100: '#E2ECE5',
          200: '#C5D9CB',
          300: '#9BB9A4',
          400: '#7C9E87',
          500: '#64836E',
          600: '#4F6B58',
          700: '#3D5344',
        },
        sumi: {
          50: '#F4F4F3',
          100: '#E4E5E3',
          200: '#C9CBC8',
          400: '#7D827E',
          500: '#5C615D',
          600: '#434744',
          700: '#2E312F',
          800: '#202321',
          900: '#161816',
        },
        clay: {
          400: '#C48B6E',
          500: '#AE7457',
        },
        indigojp: {
          500: '#52687A',
        },
      },
      fontFamily: {
        sans: [
          '"Noto Sans TC"',
          '"Noto Sans JP"',
          '"Hiragino Sans"',
          '"Yu Gothic UI"',
          'system-ui',
          'sans-serif',
        ],
        jp: [
          '"Noto Sans JP"',
          '"Hiragino Sans"',
          '"Yu Gothic"',
          'sans-serif',
        ],
      },
      boxShadow: {
        soft: '0 2px 14px -3px rgba(32, 35, 33, 0.06), 0 1px 4px -1px rgba(32, 35, 33, 0.04)',
      },
    },
  },
  plugins: [],
};

export default config;
