# Assets Directory

This directory contains all organized static assets for the Plex Request application.

## Directory Structure

```
assets/
├── images/
│   ├── backgrounds/        # Background images and videos
│   │   ├── plex-request-bg.png
│   │   └── welcome_movie.mp4
│   ├── icons/             # Application icons and favicons
│   │   ├── favicon-dev.ico
│   │   └── plex-request-icon.png
│   ├── logos/             # Brand logos and banners
│   │   ├── daves-plex-banner.png
│   │   ├── daves-plex-banner.png.old.png
│   │   ├── daves-plex-logo.png
│   │   ├── logo.png
│   │   └── plex-logo.svg
│   └── placeholders/      # Placeholder images
│       └── placeholder-person.svg
├── fonts/                 # Custom fonts (currently empty)
├── static/               # Static assets for build
└── README.md             # This file
```

## Usage

Assets are accessible in the application via the public symlink:
- **Development**: `/plex/static/images/logos/logo.png`
- **Production**: Same path through Docker volume mounting

## Asset Optimization

- **Images**: Optimized for web delivery with appropriate compression
- **Videos**: Compressed for streaming background content
- **Icons**: Multiple sizes available for different use cases
- **SVGs**: Optimized vector graphics for scalability

## Adding New Assets

1. Place assets in the appropriate subdirectory
2. Update references in code to use `/plex/static/...` paths
3. Consider optimization for web delivery
4. Update this README if adding new categories

## Build Integration

The `/public/static` symlink points to this directory, enabling:
- Direct asset serving in development
- Proper asset bundling in production builds
- Consistent paths across environments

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