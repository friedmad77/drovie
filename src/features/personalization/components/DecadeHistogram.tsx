import React from 'react';
import { Card } from '../../../shared/components/ui/Card';
import type { ProfileDecadeBucket } from '../types';

interface Props {
  buckets: ProfileDecadeBucket[];
}

export const DecadeHistogram: React.FC<Props> = ({ buckets }) => {
  if (buckets.length === 0) return null;

  // Fill any gaps between min and max decades so the chart reads chronologically.
  const min = Math.min(...buckets.map(b => b.decade));
  const max = Math.max(...buckets.map(b => b.decade));
  const filled: ProfileDecadeBucket[] = [];
  for (let d = min; d <= max; d += 10) {
    const found = buckets.find(b => b.decade === d);
    filled.push(found ?? { decade: d, count: 0 });
  }
  const peak = Math.max(...filled.map(b => b.count));
  if (peak === 0) return null;

  return (
    <Card className="p-6 space-y-4">
      <div>
        <h2 className="text-lg font-semibold">By Decade</h2>
        <p className="text-gray-400 text-sm mt-1">
          When the titles you love came out.
        </p>
      </div>
      <div className="flex items-end gap-2 h-32">
        {filled.map(b => {
          const height = peak > 0 ? Math.max(4, Math.round((b.count / peak) * 100)) : 4;
          return (
            <div
              key={b.decade}
              className="flex-1 flex flex-col items-center gap-2 min-w-0"
            >
              <div className="text-xs text-gray-400 tabular-nums">{b.count || ''}</div>
              <div
                className="w-full bg-plex-orange/80 rounded-t transition-all"
                style={{ height: `${height}%`, minHeight: '2px' }}
                title={`${b.count} title${b.count === 1 ? '' : 's'} from the ${b.decade}s`}
              />
              <div className="text-xs text-gray-500 tabular-nums">
                {b.decade.toString().slice(2)}s
              </div>
            </div>
          );
        })}
      </div>
    </Card>
  );
};
