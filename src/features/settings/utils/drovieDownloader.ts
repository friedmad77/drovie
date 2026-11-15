/**
 * Drovie Downloader's settings share put.io's `putio_config` category but
 * live on their own card (DrovieDownloaderSettings).
 */
export const isDownloaderSetting = (key: string) => key.startsWith('processor_');
