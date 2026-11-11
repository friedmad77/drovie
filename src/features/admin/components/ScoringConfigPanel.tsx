import React, { useState, useEffect } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { apiClient } from '../../../shared/utils/apiClient';
import { Settings, RefreshCw, Check, X } from '../../../shared/components/ui/icons';

interface ScoringWeights {
  ratingWeight: number;
  watchWeight: number;
  qualityWeight: number;
  listWeight: number;
  requestDecayDays: number;
}

export const ScoringConfigPanel: React.FC = () => {
  const [weights, setWeights] = useState<ScoringWeights>({
    ratingWeight: 0.45,
    watchWeight: 0.30,
    qualityWeight: 0.20,
    listWeight: 0.05,
    requestDecayDays: 730
  });
  const [originalWeights, setOriginalWeights] = useState<ScoringWeights>(weights);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState(false);
  const [showPanel, setShowPanel] = useState(false);

  useEffect(() => {
    fetchConfig();
  }, []);

  const fetchConfig = async () => {
    try {
      setLoading(true);
      const config = await apiClient.getScoringConfig();
      setWeights(config);
      setOriginalWeights(config);
    } catch (err) {
      console.error('Error fetching scoring config:', err);
      setError(err instanceof Error ? err.message : 'Failed to load configuration');
    } finally {
      setLoading(false);
    }
  };

  const handleSave = async () => {
    // Validate weights sum to 1.0
    const totalWeight = weights.ratingWeight + weights.watchWeight + 
                       weights.qualityWeight + weights.listWeight;
    
    if (Math.abs(totalWeight - 1.0) > 0.01) {
      setError(`Weights must sum to 1.0 (current: ${totalWeight.toFixed(2)})`);
      return;
    }

    try {
      setSaving(true);
      setError(null);
      await apiClient.updateScoringConfig(weights);
      setOriginalWeights(weights);
      setSuccess(true);
      setTimeout(() => setSuccess(false), 3000);
    } catch (err) {
      console.error('Error saving scoring config:', err);
      setError(err instanceof Error ? err.message : 'Failed to save configuration');
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    setWeights(originalWeights);
    setError(null);
  };

  const handleWeightChange = (field: keyof ScoringWeights, value: number) => {
    setWeights(prev => ({ ...prev, [field]: value }));
    setError(null);
    setSuccess(false);
  };

  const totalWeight = weights.ratingWeight + weights.watchWeight + 
                     weights.qualityWeight + weights.listWeight;
  const hasChanges = JSON.stringify(weights) !== JSON.stringify(originalWeights);
  const isValid = Math.abs(totalWeight - 1.0) <= 0.01;

  if (loading) {
    return (
      <Card className="p-4 mb-4 bg-plex-gray">
        <div className="animate-spin rounded-full h-6 w-6 border-b-2 border-plex-orange mx-auto"></div>
      </Card>
    );
  }

  return (
    <div className="mb-4">
      <Button
        onClick={() => setShowPanel(!showPanel)}
        variant="ghost"
        className="flex items-center space-x-2 mb-2"
      >
        <Settings className="h-4 w-4" />
        <span>{showPanel ? 'Hide' : 'Show'} Scoring Configuration</span>
      </Button>

      {showPanel && (
        <Card className="p-6 bg-plex-gray">
          <div className="flex items-center justify-between mb-4">
            <div>
              <h4 className="text-lg font-semibold text-white">Scoring Algorithm Weights</h4>
              <p className="text-sm text-gray-400 mt-1">
                Configure how different factors contribute to the deletion score (0-10 scale)
              </p>
            </div>
            <div className="flex items-center space-x-2">
              <Button
                onClick={fetchConfig}
                variant="ghost"
                className="text-gray-400 hover:text-white"
                disabled={saving}
              >
                <RefreshCw className="h-4 w-4" />
              </Button>
            </div>
          </div>

          {error && (
            <div className="mb-4 p-3 bg-red-900/20 border border-red-600 rounded-lg">
              <p className="text-red-400 text-sm">{error}</p>
            </div>
          )}

          {success && (
            <div className="mb-4 p-3 bg-green-900/20 border border-green-600 rounded-lg">
              <div className="flex items-center space-x-2">
                <Check className="h-5 w-5 text-green-400" />
                <p className="text-green-400 text-sm">Configuration saved successfully</p>
              </div>
            </div>
          )}

          <div className="space-y-4">
            {/* Rating Weight */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-gray-300">
                  Rating Weight (RT/TMDB)
                </label>
                <span className="text-sm text-gray-400">
                  {(weights.ratingWeight * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={weights.ratingWeight}
                onChange={(e) => handleWeightChange('ratingWeight', parseFloat(e.target.value))}
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-plex-orange"
              />
              <p className="text-xs text-gray-500 mt-1">
                Heavily weighted - RT ≥ 70% or TMDB ≥ 7.0 = highly rated
              </p>
            </div>

            {/* Watch Weight */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-gray-300">
                  Watch History Weight
                </label>
                <span className="text-sm text-gray-400">
                  {(weights.watchWeight * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={weights.watchWeight}
                onChange={(e) => handleWeightChange('watchWeight', parseFloat(e.target.value))}
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-plex-orange"
              />
              <p className="text-xs text-gray-500 mt-1">
                Based on view count - more views = higher score
              </p>
            </div>

            {/* Quality Weight */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-gray-300">
                  Video Quality Weight
                </label>
                <span className="text-sm text-gray-400">
                  {(weights.qualityWeight * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={weights.qualityWeight}
                onChange={(e) => handleWeightChange('qualityWeight', parseFloat(e.target.value))}
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-plex-orange"
              />
              <p className="text-xs text-gray-500 mt-1">
                High quality (4K/1080p) gets protection bonus
              </p>
            </div>

            {/* List Weight */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-gray-300">
                  Curated Lists Weight
                </label>
                <span className="text-sm text-gray-400">
                  {(weights.listWeight * 100).toFixed(0)}%
                </span>
              </div>
              <input
                type="range"
                min="0"
                max="1"
                step="0.01"
                value={weights.listWeight}
                onChange={(e) => handleWeightChange('listWeight', parseFloat(e.target.value))}
                className="w-full h-2 bg-gray-700 rounded-lg appearance-none cursor-pointer accent-plex-orange"
              />
              <p className="text-xs text-gray-500 mt-1">
                Equal weight boost for all curated lists
              </p>
            </div>

            {/* Request Decay Days */}
            <div>
              <div className="flex items-center justify-between mb-2">
                <label className="text-sm font-medium text-gray-300">
                  Request Protection Decay (days)
                </label>
                <span className="text-sm text-gray-400">
                  {weights.requestDecayDays} days
                </span>
              </div>
              <input
                type="number"
                min="180"
                max="1825"
                step="30"
                value={weights.requestDecayDays}
                onChange={(e) => handleWeightChange('requestDecayDays', parseInt(e.target.value, 10) || 730)}
                className="w-full bg-plex-dark border border-gray-600 text-white rounded-lg px-3 py-2 text-sm"
              />
              <p className="text-xs text-gray-500 mt-1">
                Days for request protection to fully decay (default: 730 = 2 years)
              </p>
            </div>

            {/* Total Weight Indicator */}
            <div className="pt-4 border-t border-gray-700">
              <div className="flex items-center justify-between">
                <span className="text-sm font-medium text-gray-300">Total Weight:</span>
                <span className={`text-sm font-semibold ${
                  isValid ? 'text-green-400' : 'text-red-400'
                }`}>
                  {totalWeight.toFixed(2)} / 1.00
                </span>
              </div>
              {!isValid && (
                <p className="text-xs text-red-400 mt-1">
                  Weights must sum to 1.0 to save
                </p>
              )}
            </div>

            {/* Actions */}
            <div className="flex items-center justify-end space-x-3 pt-4 border-t border-gray-700">
              <Button
                onClick={handleReset}
                variant="ghost"
                disabled={!hasChanges || saving}
              >
                <X className="h-4 w-4 mr-2" />
                Reset
              </Button>
              <Button
                onClick={handleSave}
                variant="secondary"
                disabled={!hasChanges || !isValid || saving}
              >
                {saving ? (
                  <>
                    <div className="animate-spin rounded-full h-4 w-4 border-b-2 border-white mr-2"></div>
                    Saving...
                  </>
                ) : (
                  <>
                    <Check className="h-4 w-4 mr-2" />
                    Save Configuration
                  </>
                )}
              </Button>
            </div>
          </div>
        </Card>
      )}
    </div>
  );
};
