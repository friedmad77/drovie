import React, { useState, useEffect } from 'react';
import { Settings, X } from '../../../shared/components/ui/icons';
import { SettingsSection } from './SettingsSection';
import { SettingField } from './SettingField';
import { SettingsSectionProps } from '../../../shared/types/settings';
import { Button } from '../../../shared/components/ui/Button';
import { SizeRangeVisualizer } from './SizeRangeVisualizer';
import { Input } from '../../../shared/components/ui/Input';
import { useUI } from '../../../shared/contexts/UIContext';

// Preset configurations
const PRESETS = {
  'quality-focus': {
    name: 'Quality Focus',
    description: 'Prioritizes resolution and encode quality for best picture',
    weights: { quality: 35, seeders: 15, size: 10, source: 10, encode: 30 },
    isCustom: false
  },
  'speed-focus': {
    name: 'Speed Focus',
    description: 'Prioritizes well-seeded torrents for fast downloads',
    weights: { quality: 20, seeders: 40, size: 10, source: 10, encode: 20 },
    isCustom: false
  },
  'balanced': {
    name: 'Balanced',
    description: 'Equal consideration of all factors',
    weights: { quality: 20, seeders: 20, size: 20, source: 20, encode: 20 },
    isCustom: false
  },
  'storage-conscious': {
    name: 'Storage Conscious',
    description: 'Prioritizes smaller file sizes to save space',
    weights: { quality: 15, seeders: 25, size: 35, source: 10, encode: 15 },
    isCustom: false
  }
};

interface CustomPreset {
  name: string;
  description: string;
  weights: { quality: number; seeders: number; size: number; source: number; encode: number };
  isCustom: true;
}

const CUSTOM_PRESETS_KEY = 'torrent_scoring_custom_presets';

// Sample torrents for live testing
const SAMPLE_TORRENTS = [
  {
    title: 'Movie.Name.2024.2160p.BluRay.REMUX.HEVC.10bit.HDR.TrueHD.7.1.Atmos-GROUP',
    quality: '4K',
    source: 'BluRay',
    size: 45.2,
    seeders: 47,
    encodeScore: 100
  },
  {
    title: 'Movie.Name.2024.2160p.BluRay.x265.10bit.HDR.DTS-HD.MA.5.1-GROUP',
    quality: '4K',
    source: 'BluRay',
    size: 15.2,
    seeders: 147,
    encodeScore: 88
  },
  {
    title: 'Movie.Name.2024.1080p.BluRay.x264.DTS-HD.MA.5.1-GROUP',
    quality: '1080p',
    source: 'BluRay',
    size: 12.1,
    seeders: 89,
    encodeScore: 65
  },
  {
    title: 'Movie.Name.2024.1080p.WEB-DL.DD5.1.H.264-GROUP',
    quality: '1080p',
    source: 'WEB-DL',
    size: 8.4,
    seeders: 523,
    encodeScore: 52
  },
  {
    title: 'Movie.Name.2024.1080p.WEB-DL.DDP5.1.Atmos.H.265-GROUP',
    quality: '1080p',
    source: 'WEB-DL',
    size: 6.2,
    seeders: 312,
    encodeScore: 68
  },
  {
    title: 'Movie.Name.2024.720p.WEBRip.x264.AAC-GROUP',
    quality: '720p',
    source: 'WEBRip',
    size: 2.8,
    seeders: 312,
    encodeScore: 38
  }
];

export const TorrentScoringSettings: React.FC<SettingsSectionProps> = ({
  settings,
  onSettingChange,
  loading,
  error,
  success,
  formData = {}
}) => {
  const { toast } = useUI();
  const [selectedPreset, setSelectedPreset] = useState<string>('');
  const [customPresets, setCustomPresets] = useState<Record<string, CustomPreset>>({});
  const [showSaveModal, setShowSaveModal] = useState(false);
  const [presetName, setPresetName] = useState('');
  const [presetDescription, setPresetDescription] = useState('');
  const [saveError, setSaveError] = useState('');

  // Load custom presets from localStorage
  useEffect(() => {
    const stored = localStorage.getItem(CUSTOM_PRESETS_KEY);
    if (stored) {
      try {
        setCustomPresets(JSON.parse(stored));
      } catch (e) {
        console.error('Failed to load custom presets:', e);
      }
    }
  }, []);

  // Get current weight values
  const qualityWeight = parseInt(formData['torrent_scoring_quality_weight'] ||
    settings.find(s => s.key === 'torrent_scoring_quality_weight')?.value || '30');
  const seedersWeight = parseInt(formData['torrent_scoring_seeders_weight'] ||
    settings.find(s => s.key === 'torrent_scoring_seeders_weight')?.value || '25');
  const sizeWeight = parseInt(formData['torrent_scoring_size_weight'] ||
    settings.find(s => s.key === 'torrent_scoring_size_weight')?.value || '10');
  const sourceWeight = parseInt(formData['torrent_scoring_source_weight'] ||
    settings.find(s => s.key === 'torrent_scoring_source_weight')?.value || '10');
  const encodeWeight = parseInt(formData['torrent_scoring_encode_weight'] ||
    settings.find(s => s.key === 'torrent_scoring_encode_weight')?.value || '25');

  const totalWeight = qualityWeight + seedersWeight + sizeWeight + sourceWeight + encodeWeight;
  const isValidTotal = totalWeight === 100;

  // Auto-adjust weights to sum to 100
  const handleAutoAdjust = () => {
    const currentTotal = qualityWeight + seedersWeight + sizeWeight + sourceWeight + encodeWeight;
    if (currentTotal === 0) return;

    const factor = 100 / currentTotal;
    const adjusted = {
      quality: Math.round(qualityWeight * factor),
      seeders: Math.round(seedersWeight * factor),
      size: Math.round(sizeWeight * factor),
      source: Math.round(sourceWeight * factor),
      encode: Math.round(encodeWeight * factor)
    };

    const adjustedTotal = adjusted.quality + adjusted.seeders + adjusted.size + adjusted.source + adjusted.encode;
    const difference = 100 - adjustedTotal;
    if (difference !== 0) {
      const maxKey = Object.entries(adjusted).reduce((a, b) => a[1] > b[1] ? a : b)[0] as keyof typeof adjusted;
      adjusted[maxKey] += difference;
    }

    onSettingChange('torrent_scoring_quality_weight', adjusted.quality.toString());
    onSettingChange('torrent_scoring_seeders_weight', adjusted.seeders.toString());
    onSettingChange('torrent_scoring_size_weight', adjusted.size.toString());
    onSettingChange('torrent_scoring_source_weight', adjusted.source.toString());
    onSettingChange('torrent_scoring_encode_weight', adjusted.encode.toString());

    toast.showToast('Weights automatically adjusted to sum to 100%', 'success', 2000);
  };

  // Apply preset configuration
  const handleApplyPreset = (presetKey: string) => {
    const preset = PRESETS[presetKey as keyof typeof PRESETS] || customPresets[presetKey];
    if (!preset) return;

    setSelectedPreset(presetKey);
    onSettingChange('torrent_scoring_quality_weight', preset.weights.quality.toString());
    onSettingChange('torrent_scoring_seeders_weight', preset.weights.seeders.toString());
    onSettingChange('torrent_scoring_size_weight', preset.weights.size.toString());
    onSettingChange('torrent_scoring_source_weight', preset.weights.source.toString());
    onSettingChange('torrent_scoring_encode_weight', preset.weights.encode.toString());

    toast.showToast(`Applied preset: ${preset.name}`, 'info', 2000);
  };

  // Save current weights as custom preset
  const handleSavePreset = () => {
    setSaveError('');

    // Validate preset name
    if (!presetName.trim()) {
      setSaveError('Please enter a preset name');
      return;
    }

    // Check if name conflicts with built-in presets
    if (PRESETS[presetName.toLowerCase().replace(/\s+/g, '-') as keyof typeof PRESETS]) {
      setSaveError('This name conflicts with a built-in preset');
      return;
    }

    // Create preset key from name
    const presetKey = presetName.toLowerCase().replace(/\s+/g, '-');

    // Check if preset already exists
    if (customPresets[presetKey]) {
      setSaveError('A preset with this name already exists');
      return;
    }

    // Create new preset
    const newPreset: CustomPreset = {
      name: presetName.trim(),
      description: presetDescription.trim() || `Custom preset: ${presetName}`,
      weights: {
        quality: qualityWeight,
        seeders: seedersWeight,
        size: sizeWeight,
        source: sourceWeight,
        encode: encodeWeight
      },
      isCustom: true
    };

    // Save to localStorage
    const updated = { ...customPresets, [presetKey]: newPreset };
    setCustomPresets(updated);
    localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));

    // Reset form and close modal
    setPresetName('');
    setPresetDescription('');
    setShowSaveModal(false);

    toast.showToast(`Custom preset "${presetName}" saved successfully`, 'success');
  };

  // Delete custom preset
  const handleDeletePreset = (presetKey: string) => {
    const presetToDelete = customPresets[presetKey];
    const updated = { ...customPresets };
    delete updated[presetKey];
    setCustomPresets(updated);
    localStorage.setItem(CUSTOM_PRESETS_KEY, JSON.stringify(updated));

    // Clear selection if deleted preset was selected
    if (selectedPreset === presetKey) {
      setSelectedPreset('');
    }

    toast.showToast(`Deleted preset "${presetToDelete?.name}"`, 'info', 2000);
  };

  // Combine built-in and custom presets
  const allPresets = { ...PRESETS, ...customPresets };

  const calculateSampleScore = (torrent: typeof SAMPLE_TORRENTS[0]) => {
    const qualityScores: Record<string, number> = {
      '4K': 100,
      '1080p': 75,
      '720p': 50,
      '480p': 25
    };
    const qualityScore = qualityScores[torrent.quality] || 0;

    const seedersScore = Math.min(100, Math.log10(torrent.seeders + 1) * 33);

    const optimalSize = 8;
    const sizeDiff = Math.abs(torrent.size - optimalSize);
    const sizeScore = Math.max(0, 100 - (sizeDiff / optimalSize) * 50);

    const sourceScores: Record<string, number> = {
      'BluRay': 100,
      'WEB-DL': 80,
      'WEBRip': 60,
      'HDTV': 40
    };
    const sourceScore = sourceScores[torrent.source] || 0;

    const encodeScore = torrent.encodeScore || 0;

    const total = (
      (qualityScore * qualityWeight / 100) +
      (seedersScore * seedersWeight / 100) +
      (sizeScore * sizeWeight / 100) +
      (sourceScore * sourceWeight / 100) +
      (encodeScore * encodeWeight / 100)
    );

    return {
      total: Math.round(total),
      breakdown: {
        quality: Math.round(qualityScore * qualityWeight / 100),
        seeders: Math.round(seedersScore * seedersWeight / 100),
        size: Math.round(sizeScore * sizeWeight / 100),
        source: Math.round(sourceScore * sourceWeight / 100),
        encode: Math.round(encodeScore * encodeWeight / 100)
      }
    };
  };

  // Score all sample torrents and sort by score
  const scoredSamples = SAMPLE_TORRENTS.map(torrent => ({
    ...torrent,
    score: calculateSampleScore(torrent)
  })).sort((a, b) => b.score.total - a.score.total);

  // Filter settings by category
  const weightSettings = settings.filter(s => s.key.includes('torrent_scoring') && s.key.includes('weight'));
  const movieSizeSettings = settings.filter(s => s.key.includes('torrent_movie') && s.key.includes('size'));
  const episodeSizeSettings = settings.filter(s => s.key.includes('torrent_episode') && s.key.includes('size'));
  const seasonSizeSettings = settings.filter(s => s.key.includes('torrent_season') && s.key.includes('size'));
  const bulkSettings = settings.filter(s => s.key.includes('torrent_bulk'));
  const filterSettings = settings.filter(s => s.key.includes('torrent_size_filter') || s.key.includes('torrent_size_penalty'));
  const tvSettings = settings.filter(s => s.key.includes('torrent_tv'));

  return (
    <SettingsSection
      id="torrents"
      title="Torrent Scoring & Bulk Search"
      icon={<Settings className="h-6 w-6 text-blue-400" />}
      description="Configure intelligent torrent scoring algorithm and bulk search behavior"
      error={error}
      success={success}
      loading={loading}
    >
      <div className="space-y-8">
        {/* Scoring Weights Section */}
        <div>
          <div className="flex items-center justify-between mb-4">
            <div>
              <h4 className="text-sm font-medium text-white">Scoring Weights</h4>
              <p className="text-xs text-gray-400 mt-1">
                Adjust how different factors contribute to torrent scoring. Weights must total 100.
              </p>
            </div>
          </div>

          {/* Presets Dropdown */}
          <div className="mb-4">
            <div className="flex items-center justify-between mb-2">
              <label className="block text-xs font-medium text-gray-400">
                Quick Presets
              </label>
              <Button
                onClick={() => setShowSaveModal(true)}
                disabled={loading || !isValidTotal}
                variant="secondary"
                size="sm"
              >
                Save as Custom Preset
              </Button>
            </div>
            <div className="grid grid-cols-2 gap-2">
              {Object.entries(allPresets).map(([key, preset]) => (
                <div key={key} className="relative group">
                  <button
                    onClick={() => handleApplyPreset(key)}
                    disabled={loading}
                    className={`w-full p-3 rounded-lg border text-left transition-colors ${
                      selectedPreset === key
                        ? 'bg-blue-900/30 border-blue-500/50'
                        : 'bg-gray-800/50 border-gray-700 hover:border-gray-600'
                    } disabled:opacity-50 disabled:cursor-not-allowed`}
                  >
                    <div className="text-sm font-medium text-white">{preset.name}</div>
                    <div className="text-xs text-gray-400 mt-1">{preset.description}</div>
                  </button>
                  {preset.isCustom && (
                    <button
                      onClick={(e) => {
                        e.stopPropagation();
                        handleDeletePreset(key);
                      }}
                      className="absolute top-2 right-2 opacity-0 group-hover:opacity-100 transition-opacity p-1 rounded bg-red-600/80 hover:bg-red-600 text-white"
                      title="Delete custom preset"
                    >
                      <X className="h-3 w-3" />
                    </button>
                  )}
                </div>
              ))}
            </div>
          </div>

          {/* Save Preset Modal */}
          {showSaveModal && (
            <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/70 backdrop-blur-sm">
              <div className="bg-gray-900 border border-gray-700 rounded-lg p-6 w-full max-w-md shadow-2xl">
                <h3 className="text-lg font-semibold text-white mb-4">Save Custom Preset</h3>

                <div className="space-y-4">
                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Preset Name *
                    </label>
                    <Input
                      type="text"
                      value={presetName}
                      onChange={(e) => setPresetName(e.target.value)}
                      placeholder="e.g., My Custom Config"
                      className="bg-gray-800 border-gray-600 text-white"
                      autoFocus
                    />
                  </div>

                  <div>
                    <label className="block text-sm font-medium text-gray-300 mb-2">
                      Description (optional)
                    </label>
                    <Input
                      type="text"
                      value={presetDescription}
                      onChange={(e) => setPresetDescription(e.target.value)}
                      placeholder="Brief description of this configuration"
                      className="bg-gray-800 border-gray-600 text-white"
                    />
                  </div>

                  {/* Current weights preview */}
                  <div className="p-3 bg-gray-800/50 rounded border border-gray-700">
                    <div className="text-xs font-medium text-gray-400 mb-2">Current Weights</div>
                    <div className="grid grid-cols-2 gap-2 text-xs text-gray-300">
                      <div>Quality: {qualityWeight}%</div>
                      <div>Encode: {encodeWeight}%</div>
                      <div>Seeders: {seedersWeight}%</div>
                      <div>Size: {sizeWeight}%</div>
                      <div>Source: {sourceWeight}%</div>
                    </div>
                  </div>

                  {saveError && (
                    <div className="p-3 bg-red-900/20 border border-red-500/30 rounded text-sm text-red-300">
                      {saveError}
                    </div>
                  )}

                  <div className="flex justify-end gap-3 pt-2">
                    <Button
                      onClick={() => {
                        setShowSaveModal(false);
                        setPresetName('');
                        setPresetDescription('');
                        setSaveError('');
                      }}
                      variant="secondary"
                    >
                      Cancel
                    </Button>
                    <Button
                      onClick={handleSavePreset}
                      variant="primary"
                    >
                      Save Preset
                    </Button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* Weight Total Indicator with Progress Bar */}
          <div className={`mb-4 p-4 rounded-lg border ${
            isValidTotal
              ? 'bg-green-900/20 border-green-500/30'
              : 'bg-red-900/20 border-red-500/30'
          }`}>
            <div className="flex items-center justify-between mb-3">
              <span className="text-sm font-medium text-white">Total Weight:</span>
              <div className="flex items-center gap-3">
                <span className={`text-lg font-bold ${
                  isValidTotal ? 'text-green-400' : 'text-red-400'
                }`}>
                  {totalWeight} / 100
                </span>
                {!isValidTotal && (
                  <Button
                    onClick={handleAutoAdjust}
                    disabled={loading}
                    variant="secondary"
                    size="sm"
                  >
                    Auto-Adjust
                  </Button>
                )}
              </div>
            </div>

            {/* Visual Progress Bar */}
            <div className="relative h-3 bg-gray-700 rounded-full overflow-hidden">
              <div
                className={`absolute left-0 top-0 h-full transition-all duration-300 ${
                  totalWeight > 100 ? 'bg-red-500' : totalWeight < 100 ? 'bg-yellow-500' : 'bg-green-500'
                }`}
                style={{ width: `${Math.min(totalWeight, 100)}%` }}
              />
              {totalWeight > 100 && (
                <div
                  className="absolute left-0 top-0 h-full bg-red-600 animate-pulse"
                  style={{ width: '100%' }}
                />
              )}
            </div>

            {!isValidTotal && (
              <p className="text-xs text-red-300 mt-2">
                ⚠️ Weights must total exactly 100 for accurate scoring. Click "Auto-Adjust" to normalize.
              </p>
            )}
          </div>

          {/* Weight Distribution Visualization */}
          <div className="mb-4 p-4 bg-gray-800/30 rounded-lg border border-gray-700">
            <div className="text-xs font-medium text-gray-400 mb-2">Current Weight Distribution</div>
            <div className="flex h-8 rounded-lg overflow-hidden">
              <div
                className="bg-purple-500 flex items-center justify-center text-white text-xs font-medium transition-all duration-300"
                style={{ width: `${(qualityWeight / 100) * 100}%` }}
                title={`Quality: ${qualityWeight}%`}
              >
                {qualityWeight > 5 && `${qualityWeight}%`}
              </div>
              <div
                className="bg-orange-500 flex items-center justify-center text-white text-xs font-medium transition-all duration-300"
                style={{ width: `${(encodeWeight / 100) * 100}%` }}
                title={`Encode: ${encodeWeight}%`}
              >
                {encodeWeight > 5 && `${encodeWeight}%`}
              </div>
              <div
                className="bg-green-500 flex items-center justify-center text-white text-xs font-medium transition-all duration-300"
                style={{ width: `${(seedersWeight / 100) * 100}%` }}
                title={`Seeders: ${seedersWeight}%`}
              >
                {seedersWeight > 5 && `${seedersWeight}%`}
              </div>
              <div
                className="bg-blue-500 flex items-center justify-center text-white text-xs font-medium transition-all duration-300"
                style={{ width: `${(sizeWeight / 100) * 100}%` }}
                title={`Size: ${sizeWeight}%`}
              >
                {sizeWeight > 5 && `${sizeWeight}%`}
              </div>
              <div
                className="bg-yellow-500 flex items-center justify-center text-white text-xs font-medium transition-all duration-300"
                style={{ width: `${(sourceWeight / 100) * 100}%` }}
                title={`Source: ${sourceWeight}%`}
              >
                {sourceWeight > 5 && `${sourceWeight}%`}
              </div>
            </div>
            <div className="flex justify-between mt-2 text-xs">
              <span className="text-purple-400">Quality</span>
              <span className="text-orange-400">Encode</span>
              <span className="text-green-400">Seeders</span>
              <span className="text-blue-400">Size</span>
              <span className="text-yellow-400">Source</span>
            </div>
          </div>

          <div className="space-y-4">
            {weightSettings.map(setting => (
              <SettingField
                key={setting.key}
                setting={setting}
                value={formData[setting.key] || setting.value || ''}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
          </div>
        </div>

        {/* Bulk Search Configuration */}
        <div>
          <h4 className="text-sm font-medium text-white mb-4">Bulk Search Configuration</h4>
          <div className="space-y-4">
            {bulkSettings.map(setting => (
              <SettingField
                key={setting.key}
                setting={setting}
                value={formData[setting.key] || setting.value || ''}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
          </div>
        </div>

        {/* Movie File Size Ranges */}
        <div>
          <h4 className="text-sm font-medium text-white mb-4">Movie File Size Ranges (GB)</h4>
          <p className="text-xs text-gray-400 mb-4">
            Define acceptable file size ranges for movie torrents. Optimal size receives highest score.
          </p>

          {/* Size Range Visualizer */}
          <div className="mb-6">
            <SizeRangeVisualizer
              minSize={parseFloat(formData['torrent_movie_min_size_gb'] || settings.find(s => s.key === 'torrent_movie_min_size_gb')?.value || '1.5')}
              optimalSize={parseFloat(formData['torrent_movie_optimal_size_gb'] || settings.find(s => s.key === 'torrent_movie_optimal_size_gb')?.value || '8')}
              maxSize={parseFloat(formData['torrent_movie_max_size_gb'] || settings.find(s => s.key === 'torrent_movie_max_size_gb')?.value || '25')}
              title="Movies"
            />
          </div>

          <div className="space-y-4">
            {movieSizeSettings.map(setting => (
              <SettingField
                key={setting.key}
                setting={setting}
                value={formData[setting.key] || setting.value || ''}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
          </div>
        </div>

        {/* TV Episode File Size Ranges */}
        <div>
          <h4 className="text-sm font-medium text-white mb-4">TV Episode File Size Ranges (GB)</h4>
          <p className="text-xs text-gray-400 mb-4">
            Define acceptable file size ranges for individual TV episode torrents.
          </p>

          {/* Size Range Visualizer */}
          <div className="mb-6">
            <SizeRangeVisualizer
              minSize={parseFloat(formData['torrent_episode_min_size_gb'] || settings.find(s => s.key === 'torrent_episode_min_size_gb')?.value || '0.3')}
              optimalSize={parseFloat(formData['torrent_episode_optimal_size_gb'] || settings.find(s => s.key === 'torrent_episode_optimal_size_gb')?.value || '1.5')}
              maxSize={parseFloat(formData['torrent_episode_max_size_gb'] || settings.find(s => s.key === 'torrent_episode_max_size_gb')?.value || '5')}
              title="TV Episodes"
            />
          </div>

          <div className="space-y-4">
            {episodeSizeSettings.map(setting => (
              <SettingField
                key={setting.key}
                setting={setting}
                value={formData[setting.key] || setting.value || ''}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
          </div>
        </div>

        {/* Season Pack File Size Ranges */}
        <div>
          <h4 className="text-sm font-medium text-white mb-4">Season Pack File Size Ranges (GB)</h4>
          <p className="text-xs text-gray-400 mb-4">
            Define acceptable file size ranges for TV season pack torrents.
          </p>

          {/* Size Range Visualizer */}
          <div className="mb-6">
            <SizeRangeVisualizer
              minSize={parseFloat(formData['torrent_season_min_size_gb'] || settings.find(s => s.key === 'torrent_season_min_size_gb')?.value || '5')}
              optimalSize={parseFloat(formData['torrent_season_optimal_size_gb'] || settings.find(s => s.key === 'torrent_season_optimal_size_gb')?.value || '15')}
              maxSize={parseFloat(formData['torrent_season_max_size_gb'] || settings.find(s => s.key === 'torrent_season_max_size_gb')?.value || '60')}
              title="Season Packs"
            />
          </div>

          <div className="space-y-4">
            {seasonSizeSettings.map(setting => (
              <SettingField
                key={setting.key}
                setting={setting}
                value={formData[setting.key] || setting.value || ''}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
          </div>
        </div>

        {/* Size Filtering Behavior */}
        <div>
          <h4 className="text-sm font-medium text-white mb-4">Size Filtering Behavior</h4>
          <p className="text-xs text-gray-400 mb-4">
            Control how torrents outside size ranges are handled.
          </p>
          <div className="space-y-4">
            {filterSettings.map(setting => {
              // Get current filter mode to conditionally show penalty factor
              const filterMode = formData['torrent_size_filter_mode'] ||
                settings.find(s => s.key === 'torrent_size_filter_mode')?.value || 'soft';

              // Only show penalty factor when in soft mode
              if (setting.key === 'torrent_size_penalty_factor' && filterMode === 'strict') {
                return null;
              }

              return (
                <SettingField
                  key={setting.key}
                  setting={setting}
                  value={formData[setting.key] || setting.value || ''}
                  onChange={(value) => onSettingChange(setting.key, value)}
                  disabled={loading}
                />
              );
            })}
          </div>
        </div>

        {/* TV Show Grouping Settings */}
        <div>
          <h4 className="text-sm font-medium text-white mb-4">TV Show Grouping</h4>
          <p className="text-xs text-gray-400 mb-4">
            Configure when to search for season packs vs individual episodes.
          </p>
          <div className="space-y-4">
            {tvSettings.map(setting => (
              <SettingField
                key={setting.key}
                setting={setting}
                value={formData[setting.key] || setting.value || ''}
                onChange={(value) => onSettingChange(setting.key, value)}
                disabled={loading}
              />
            ))}
          </div>
        </div>

        {/* Live Testing Section */}
        <div>
          <h4 className="text-sm font-medium text-white mb-2">Live Scoring Test</h4>
          <p className="text-xs text-gray-400 mb-4">
            See how your current weight configuration affects torrent selection. These sample torrents update in real-time as you adjust weights.
          </p>

          <div className="space-y-2">
            {scoredSamples.map((torrent, index) => (
              <div
                key={torrent.title}
                className={`p-4 rounded-lg border transition-all ${
                  index === 0
                    ? 'bg-green-900/20 border-green-500/40'
                    : 'bg-gray-800/50 border-gray-700'
                }`}
              >
                <div className="flex items-start justify-between gap-3 mb-3">
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center gap-2 mb-1">
                      {index === 0 && (
                        <span className="px-2 py-0.5 bg-green-600 text-white text-xs font-semibold rounded">
                          Best Match
                        </span>
                      )}
                      <span className="text-xs font-medium text-gray-400">#{index + 1}</span>
                    </div>
                    <div className="text-xs text-gray-300 font-mono truncate" title={torrent.title}>
                      {torrent.title}
                    </div>
                    <div className="flex items-center gap-3 mt-2 text-xs text-gray-400">
                      <span>{torrent.quality}</span>
                      <span>•</span>
                      <span>{torrent.source}</span>
                      <span>•</span>
                      <span>{torrent.size} GB</span>
                      <span>•</span>
                      <span>{torrent.seeders} seeders</span>
                    </div>
                  </div>

                  <div className="text-right flex-shrink-0">
                    <div className="text-2xl font-bold text-white">
                      {torrent.score.total}
                    </div>
                    <div className="text-xs text-gray-400">total score</div>
                  </div>
                </div>

                {/* Score Breakdown */}
                <div className="grid grid-cols-5 gap-2 text-xs">
                  <div className="p-2 bg-purple-900/30 rounded border border-purple-700/30">
                    <div className="text-purple-300 font-medium">Quality</div>
                    <div className="text-white font-semibold">{torrent.score.breakdown.quality}</div>
                  </div>
                  <div className="p-2 bg-orange-900/30 rounded border border-orange-700/30">
                    <div className="text-orange-300 font-medium">Encode</div>
                    <div className="text-white font-semibold">{torrent.score.breakdown.encode}</div>
                  </div>
                  <div className="p-2 bg-green-900/30 rounded border border-green-700/30">
                    <div className="text-green-300 font-medium">Seeders</div>
                    <div className="text-white font-semibold">{torrent.score.breakdown.seeders}</div>
                  </div>
                  <div className="p-2 bg-blue-900/30 rounded border border-blue-700/30">
                    <div className="text-blue-300 font-medium">Size</div>
                    <div className="text-white font-semibold">{torrent.score.breakdown.size}</div>
                  </div>
                  <div className="p-2 bg-yellow-900/30 rounded border border-yellow-700/30">
                    <div className="text-yellow-300 font-medium">Source</div>
                    <div className="text-white font-semibold">{torrent.score.breakdown.source}</div>
                  </div>
                </div>
              </div>
            ))}
          </div>

          <div className="mt-4 p-3 bg-gray-800/30 rounded border border-gray-700 text-xs text-gray-400">
            💡 <strong>Tip:</strong> Try adjusting the weights above or selecting a different preset to see how it changes which torrent ranks highest.
          </div>
        </div>

        {/* Info Box */}
        <div className="p-4 bg-blue-900/20 border border-blue-500/30 rounded-lg">
          <h4 className="text-sm font-medium text-blue-300 mb-2">💡 How Scoring Works</h4>
          <ul className="text-xs text-blue-200 space-y-1">
            <li>• <strong>Quality (default 30%):</strong> 4K &gt; 1080p &gt; 720p &gt; 480p</li>
            <li>• <strong>Encode (default 25%):</strong> Differentiates torrents by video codec (x265 &gt; x264), audio (TrueHD Atmos &gt; DTS-HD MA &gt; DD), HDR format, bit depth, and REMUX status</li>
            <li>• <strong>Seeders (default 25%):</strong> Logarithmic scoring favors well-seeded torrents</li>
            <li>• <strong>Size (default 10%):</strong> Distance from optimal size (closer = higher score)</li>
            <li>• <strong>Source (default 10%):</strong> BluRay &gt; WEB-DL &gt; WEBRip &gt; HDTV &gt; Other</li>
            <li>• <strong>Soft mode:</strong> Penalizes score for out-of-range sizes</li>
            <li>• <strong>Strict mode:</strong> Completely excludes out-of-range torrents</li>
          </ul>
        </div>
      </div>
    </SettingsSection>
  );
};
