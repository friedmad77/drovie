# Static assets (`public/static/`)

This directory contains all organized static assets for Drovie.

## Directory Structure

```
public/static/
├── images/
│   ├── backgrounds/        # Background images and videos
│   │   ├── plex-request-bg.png
│   ├── icons/             # Application icons and favicons
│   │   └── plex-request-icon.png
│   ├── logos/             # Brand logos and banners
│   │   ├── email-banner.png    # header/footer image in every email
│   │   └── logo.png
│   └── placeholders/      # Placeholder images
│       └── placeholder-person.svg
└── README.md             # This file
```

## Usage

Vite copies `public/` into the build as-is, so everything here is served at `static/...`:
- **Development**: `/static/images/logos/logo.png` (under `VITE_BASE_PATH` when one is set)
- **Production**: the same path, from the built `dist/`

## Asset Optimization

- **Images**: Optimized for web delivery with appropriate compression
- **Videos**: Compressed for streaming background content
- **Icons**: Multiple sizes available for different use cases
- **SVGs**: Optimized vector graphics for scalability

## Adding New Assets

1. Place assets in the appropriate subdirectory
2. Update references in code to use `appUrl('static/...')` (see `src/shared/utils/basePath.ts`)
3. Consider optimization for web delivery
4. Update this README if adding new categories

## History

This folder used to live at the repo root as `assets/`, with a `public/static` symlink pointing at it. PLX-360 moved it here and dropped the symlink; the served URLs did not change.

## Icon Specifications

- **App Icon**: 512x512px PNG for high resolution displays
- **Favicon**: 32x32px ICO for browser tabs
- **Touch Icons**: 180x180px PNG for mobile home screens
- **Notification Icons**: 192x192px PNG for push notifications

## Performance Notes

- Images are lazy-loaded where appropriate
- SVGs are preferred for scalable graphics
- Background videos include fallback images
- Icons include multiple sizes for optimal display