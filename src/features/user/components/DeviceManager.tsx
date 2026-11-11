// Component for managing user's push notification devices

import { useState, useEffect } from 'react';
import { Card } from '../../../shared/components/ui/Card';
import { Button } from '../../../shared/components/ui/Button';
import { useUserDevices, UserDevice } from '../../user/hooks/useUserDevices';
import { Smartphone, AlertCircle, RefreshCw, Trash2, CheckCircle } from '../../../shared/components/ui/icons';

// Device platform icons
const DeviceIcon = ({ platform, className }: { platform: string; className?: string }) => {
  if (platform.includes('Windows') || platform.includes('Linux')) {
    return (
      <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
        <line x1="8" y1="21" x2="16" y2="21"/>
        <line x1="12" y1="17" x2="12" y2="21"/>
      </svg>
    );
  }
  
  if (platform.includes('Mac')) {
    return (
      <svg className={className} fill="none" stroke="currentColor" viewBox="0 0 24 24">
        <rect x="2" y="3" width="20" height="14" rx="2" ry="2"/>
        <line x1="8" y1="21" x2="16" y2="21"/>
        <line x1="12" y1="17" x2="12" y2="21"/>
      </svg>
    );
  }
  
  if (platform.includes('Android') || platform.includes('iOS')) {
    return <Smartphone className={className} />;
  }
  
  return <Smartphone className={className} />;
};

const DeviceCard = ({ 
  device, 
  onRemove, 
  onTest,
  isRemoving,
  isTesting 
}: { 
  device: UserDevice;
  onRemove: (deviceId: string) => Promise<void>;
  onTest: (deviceId: string) => Promise<void>;
  isRemoving: boolean;
  isTesting: boolean;
}) => {
  const formatDate = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);
    
    if (diffInHours < 1) {
      return 'Just now';
    } else if (diffInHours < 24) {
      return `${Math.floor(diffInHours)} hours ago`;
    } else if (diffInHours < 24 * 7) {
      return `${Math.floor(diffInHours / 24)} days ago`;
    } else {
      return date.toLocaleDateString();
    }
  };

  // Shorter date format for mobile
  const formatDateShort = (dateString: string) => {
    const date = new Date(dateString);
    const now = new Date();
    const diffInHours = (now.getTime() - date.getTime()) / (1000 * 60 * 60);
    
    if (diffInHours < 1) {
      return 'Just now';
    } else if (diffInHours < 24) {
      return `${Math.floor(diffInHours)}h ago`;
    } else if (diffInHours < 24 * 7) {
      return `${Math.floor(diffInHours / 24)}d ago`;
    } else {
      return date.toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
    }
  };

  return (
    <Card className={`p-3 sm:p-4 ${device.isCurrentDevice ? 'ring-2 ring-green-500 bg-green-50/5' : ''}`}>
      {/* Mobile: Stack vertically, Desktop: Side by side */}
      <div className="flex flex-col sm:flex-row sm:items-start sm:justify-between gap-3">
        {/* Device info section */}
        <div className="flex items-start gap-3 min-w-0 flex-1">
          <div className="relative flex-shrink-0">
            <DeviceIcon platform={device.platform} className={`w-6 h-6 sm:w-6 sm:h-6 mt-0.5 ${device.isCurrentDevice ? 'text-green-600' : 'text-indigo-600'}`} />
            {device.isCurrentDevice && (
              <CheckCircle className="w-3.5 h-3.5 sm:w-4 sm:h-4 text-green-600 absolute -top-1 -right-1 bg-white rounded-full" />
            )}
          </div>
          <div className="flex-1 min-w-0">
            <div className="flex flex-wrap items-center gap-1.5 sm:gap-2">
              <h4 className="font-medium text-white text-sm sm:text-base truncate">{device.deviceName}</h4>
              {device.isCurrentDevice && (
                <span className="inline-flex items-center px-1.5 py-0.5 rounded text-[10px] sm:text-xs font-medium bg-green-100 text-green-800 whitespace-nowrap">
                  Current
                </span>
              )}
            </div>
            <p className="text-xs sm:text-sm text-gray-400 truncate">{device.platform}</p>
            {/* Mobile: Compact date format */}
            <p className="text-[11px] sm:text-xs text-gray-500 mt-1">
              <span className="hidden sm:inline">Added {formatDate(device.createdAt)} • Last used {formatDate(device.lastUsed)}</span>
              <span className="sm:hidden">Added {formatDateShort(device.createdAt)} • Used {formatDateShort(device.lastUsed)}</span>
            </p>
          </div>
        </div>
        
        {/* Action buttons - full width on mobile */}
        <div className="flex gap-2 sm:flex-shrink-0">
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onTest(device.id)}
            disabled={isTesting}
            className="flex-1 sm:flex-none text-xs min-h-[36px] sm:min-h-0"
          >
            {isTesting ? 'Sending...' : 'Test'}
          </Button>
          <Button
            size="sm"
            variant="secondary"
            onClick={() => onRemove(device.id)}
            disabled={isRemoving || device.isCurrentDevice}
            className={`min-h-[36px] sm:min-h-0 min-w-[36px] sm:min-w-0 flex items-center justify-center ${device.isCurrentDevice ? 'opacity-50 cursor-not-allowed' : 'text-red-600 hover:text-red-700 hover:bg-red-50'}`}
            title={device.isCurrentDevice ? 'Cannot remove current device' : 'Remove device'}
          >
            <Trash2 className="w-4 h-4" />
          </Button>
        </div>
      </div>
    </Card>
  );
};

interface DeviceManagerProps {
  refreshKey?: number; // When this changes, it will trigger a refresh
}

export function DeviceManager({ refreshKey }: DeviceManagerProps = {}) {
  const { devices, loading, error, loadDevices, removeDevice, testDevice, clearError } = useUserDevices();
  const [removingDeviceId, setRemovingDeviceId] = useState<string | null>(null);
  const [testingDeviceId, setTestingDeviceId] = useState<string | null>(null);

  // Refresh devices when refreshKey changes
  useEffect(() => {
    if (refreshKey !== undefined) {
      loadDevices();
    }
  }, [refreshKey, loadDevices]);

  const handleRemoveDevice = async (deviceId: string) => {
    setRemovingDeviceId(deviceId);
    try {
      await removeDevice(deviceId);
    } finally {
      setRemovingDeviceId(null);
    }
  };

  const handleTestDevice = async (deviceId: string) => {
    setTestingDeviceId(deviceId);
    try {
      await testDevice(deviceId);
    } finally {
      setTestingDeviceId(null);
    }
  };

  if (loading) {
    return (
      <Card className="p-4 sm:p-6">
        <div className="flex items-center gap-3 mb-4">
          <Smartphone className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600" />
          <h3 className="text-base sm:text-lg font-semibold text-white">Your Devices</h3>
        </div>
        <p className="text-sm sm:text-base text-gray-400">Loading your devices...</p>
      </Card>
    );
  }

  return (
    <Card className="p-4 sm:p-6">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3 sm:gap-0 mb-4">
        <div className="flex items-center gap-3">
          <Smartphone className="w-5 h-5 sm:w-6 sm:h-6 text-indigo-600" />
          <h3 className="text-base sm:text-lg font-semibold text-white">Your Devices</h3>
        </div>
        <Button
          size="sm"
          variant="secondary"
          onClick={loadDevices}
          disabled={loading}
          className="self-start sm:self-auto min-h-[36px] sm:min-h-0"
        >
          <RefreshCw className="w-4 h-4 mr-2" />
          Refresh
        </Button>
      </div>

      {error && (
        <div className="mb-4 p-3 bg-red-50 border border-red-200 rounded-md">
          <div className="flex flex-col sm:flex-row sm:items-center gap-2">
            <div className="flex items-center gap-2 flex-1 min-w-0">
              <AlertCircle className="w-4 h-4 text-red-600 flex-shrink-0" />
              <p className="text-xs sm:text-sm text-red-700">{error}</p>
            </div>
            <Button
              size="sm"
              variant="secondary"
              onClick={clearError}
              className="self-start sm:self-auto text-xs min-h-[32px]"
            >
              Dismiss
            </Button>
          </div>
        </div>
      )}

      {devices.length === 0 ? (
        <div className="text-center py-6 sm:py-8">
          <Smartphone className="w-10 h-10 sm:w-12 sm:h-12 text-gray-400 mx-auto mb-3" />
          <p className="text-sm sm:text-base text-gray-400">No devices found</p>
          <p className="text-xs sm:text-sm text-gray-500 mt-1 px-4">
            Enable push notifications on a device to see it here
          </p>
        </div>
      ) : (
        <div className="space-y-3">
          <div className="text-xs sm:text-sm text-gray-400 mb-4 space-y-1">
            <p>
              You have {devices.length} device{devices.length !== 1 ? 's' : ''} subscribed to push notifications. 
              <span className="hidden sm:inline"> You can test notifications or remove devices you no longer use.</span>
            </p>
            {devices.some(d => d.isCurrentDevice) && (
              <p className="text-[11px] sm:text-xs text-green-600">
                Your current device is protected and cannot be removed.
              </p>
            )}
          </div>
          
          {/* Sort devices: current device first, then by last used */}
          {devices
            .sort((a, b) => {
              if (a.isCurrentDevice && !b.isCurrentDevice) return -1;
              if (!a.isCurrentDevice && b.isCurrentDevice) return 1;
              return new Date(b.lastUsed).getTime() - new Date(a.lastUsed).getTime();
            })
            .map((device) => (
              <DeviceCard
                key={device.id}
                device={device}
                onRemove={handleRemoveDevice}
                onTest={handleTestDevice}
                isRemoving={removingDeviceId === device.id}
                isTesting={testingDeviceId === device.id}
              />
            ))}
        </div>
      )}
    </Card>
  );
}