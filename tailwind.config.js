// ⚠️ LOAD-BEARING — this file must stay at the repo root.
//
// Unlike Vite/ESLint/Vitest, Tailwind v3 is not passed a --config path. It is
// auto-discovered by the tailwindcss PostCSS plugin starting from the process
// cwd, which is the repo root for every npm script. Moving or deleting this
// file fails the build outright:
//   "npm run build" -> exit 1, PostCSS error, no CSS emitted.
//
// It is therefore an exception to the "authoritative configs live under
// configs/build/" rule in configs/CLAUDE.md. There is no copy under
// configs/build/ — the stale one that lived there was deleted because nothing
// loaded it and it had drifted 52 lines behind this file.
/** @type {import('tailwindcss').Config} */
export default {
  content: ['./index.html', './src/**/*.{js,ts,jsx,tsx}'],
  theme: {
    extend: {
      // The phone/desktop layout switch. `lg` is where the sidebar replaces the bottom bar,
      // and it must match LAYOUT_BREAKPOINT in src/shared/hooks/useViewportDetection.ts.
      // It was Tailwind's default 1024px; tablets and narrow windows now get the desktop layout.
      screens: {
        lg: '768px',
      },
      colors: {
        plex: {
          black: '#000000',
          dark: '#1a1a1a',
          gray: '#2d2d2d',
          'gray-light': '#3d3d3d',
          'gray-lighter': '#4d4d4d',
          orange: '#e5a00d',
          'orange-dark': '#cc8f00',
          'orange-light': '#f2b724',
          'orange-hover': '#d4940b',
          yellow: '#f9c23c',
        },
      },
      fontFamily: {
        'plex': ['Open Sans', 'system-ui', 'sans-serif'],
      },
      backgroundImage: {
        'plex-gradient': 'linear-gradient(135deg, #1a1a1a 0%, #2d2d2d 100%)',
      },
      keyframes: {
        'slide-up': {
          '0%': { transform: 'translateY(100%)' },
          '100%': { transform: 'translateY(0)' },
        },
        'fade-in': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        // Detail hero title block, revealed in tiers like the iOS Discover hero
        'hero-reveal': {
          '0%': { opacity: '0', transform: 'translateY(18px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'hero-fade': {
          '0%': { opacity: '0' },
          '100%': { opacity: '1' },
        },
        'fadeInUp': {
          '0%': { opacity: '0', transform: 'translateY(20px)' },
          '100%': { opacity: '1', transform: 'translateY(0)' },
        },
        'slideInRight': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(0)' },
        },
        'slide-in-right': {
          '0%': { opacity: '0', transform: 'translateX(100%)' },
          '100%': { opacity: '1', transform: 'translateX(0)' },
        },
        'shimmer': {
          '0%': { transform: 'translateX(-100%)' },
          '100%': { transform: 'translateX(100%)' },
        },
        'rainbow-flow': {
          '0%': { 'background-position': '0% 50%' },
          '50%': { 'background-position': '100% 50%' },
          '100%': { 'background-position': '0% 50%' },
        },
        'kenburns': {
          '0%': { transform: 'scale(1.05)' },
          '100%': { transform: 'scale(1.18)' },
        },
        // "Sharpen your picks" thank-you banner (PLX-337)
        'celebrate-in': {
          '0%': { opacity: '0', transform: 'translateY(14px) scale(0.97)' },
          '100%': { opacity: '1', transform: 'translateY(0) scale(1)' },
        },
        'celebrate-sweep': {
          '0%': { transform: 'translateX(0)' },
          '100%': { transform: 'translateX(450%)' },
        },
        'check-pop': {
          '0%': { opacity: '0', transform: 'scale(0.3)' },
          '60%': { opacity: '1', transform: 'scale(1.18)' },
          '100%': { transform: 'scale(1)' },
        },
        'celebrate-poster': {
          '0%': { opacity: '0', translate: '0 18px' },
          '100%': { opacity: '1', translate: '0 0' },
        },
        'thumb-wiggle': {
          '0%, 100%': { transform: 'rotate(0deg) scale(1)' },
          '20%': { transform: 'rotate(-18deg) scale(1.15)' },
          '40%': { transform: 'rotate(15deg) scale(1.15)' },
          '60%': { transform: 'rotate(-10deg) scale(1.1)' },
          '80%': { transform: 'rotate(6deg) scale(1.05)' },
        },
      },
      animation: {
        'slide-up': 'slide-up 0.3s ease-out',
        'fade-in': 'fade-in 0.2s ease-out',
        'fadeInUp': 'fadeInUp 0.6s ease-out forwards',
        'hero-reveal': 'hero-reveal 0.65s cubic-bezier(0.22, 1, 0.36, 1) both',
        'hero-fade': 'hero-fade 0.6s ease-in both',
        'slideInRight': 'slideInRight 1s ease-out forwards',
        'slide-in-right': 'slide-in-right 0.3s ease-out forwards',
        'shimmer': 'shimmer 2s infinite',
        'kenburns': 'kenburns 18s ease-out forwards',
        'thumb-wiggle': 'thumb-wiggle 0.55s ease-in-out',
        'celebrate-in': 'celebrate-in 0.5s cubic-bezier(0.22, 1, 0.36, 1) both',
        'celebrate-sweep': 'celebrate-sweep 1.1s ease-out 0.25s both',
        'check-pop': 'check-pop 0.5s cubic-bezier(0.34, 1.56, 0.64, 1) 0.1s both',
        'celebrate-poster': 'celebrate-poster 0.45s cubic-bezier(0.22, 1, 0.36, 1) both',
      },
      zIndex: {
        'card-badge': '5',
        'card-overlay': '25',
        'card-indicator': '30',
        'header': '200',
        'dropdown': '250',
      },
      transitionDuration: {
        '250': '250ms',
      },
    },
  },
  plugins: [],
};
