import React from 'react';
import { Button } from '../../../shared/components/ui/Button';
import { RefreshCw } from '../../../shared/components/ui/icons';

interface Props {
  regenerating: boolean;
  regenError: string | null;
  disabled?: boolean;
  onClick: () => void;
  title?: string;
}

export const RegenerateHeaderAction: React.FC<Props> = ({
  regenerating,
  regenError,
  disabled,
  onClick,
  title,
}) => (
  <div className="flex items-center gap-3">
    {regenError && (
      <span className="text-xs text-red-400 max-w-xs text-right">{regenError}</span>
    )}
    <Button
      onClick={onClick}
      disabled={regenerating || disabled}
      variant="secondary"
      className="inline-flex items-center gap-2"
      title={title}
    >
      <RefreshCw className={`h-4 w-4 ${regenerating ? 'animate-spin' : ''}`} />
      {regenerating ? 'Regenerating…' : 'Regenerate'}
    </Button>
  </div>
);
