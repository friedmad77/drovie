import React from 'react';
import { BottomDrawer } from '../ui/BottomDrawer';
import { useUI } from '../../contexts/UIContext';
import { UserRequestHistoryContent } from '../../../features/user/pages/UserRequestHistoryPage';

/**
 * RequestHistoryDrawer - Bottom drawer for request history on mobile/tablet
 */
export const RequestHistoryDrawer: React.FC = () => {
  const { state: { modals }, modals: { closeRequestHistoryDrawer } } = useUI();

  return (
    <BottomDrawer
      isOpen={modals.requestHistoryDrawer.isOpen}
      onClose={closeRequestHistoryDrawer}
      title="Request History"
      zIndex={460}
      backdropZIndex={450}
    >
      <div className="h-[calc(100vh-200px)] overflow-y-auto -mx-4 pb-4">
        <UserRequestHistoryContent inDrawer />
      </div>
    </BottomDrawer>
  );
};
