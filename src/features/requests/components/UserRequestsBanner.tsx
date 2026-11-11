import React from 'react';
import { Link } from 'react-router-dom';
import { ChevronRight, Hourglass, PersonRaisedHand } from '../../../shared/components/ui/icons';
import { useUserRequests } from '../../user/hooks/useUserRequests';
import { useAuth } from '../../authentication/AuthContext';
import { useRequests } from '../../../shared/contexts/RequestContext';

export const UserRequestsBanner: React.FC = () => {
  const { activeRequestCount } = useUserRequests();
  const { isAuthenticated, user } = useAuth();
  const { requests } = useRequests();

  // Calculate pending requests for admin review
  const pendingRequests = requests.filter(req => req.status === 'wanted');
  const pendingRequestCount = pendingRequests.length;
  
  // Show banner if user has active requests OR if admin has pending requests to review
  const shouldShowBanner = isAuthenticated && (activeRequestCount > 0 || (user?.isAdmin && pendingRequestCount > 0));
  
  if (!shouldShowBanner) {
    return null;
  }

  return (
    <div className="fixed top-[var(--app-header-offset)] left-0 right-0 bg-plex-orange/5 border-b border-plex-orange/10 z-30 backdrop-blur-sm">
      <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
        <div className="flex items-center justify-center py-1.5">
          <div className="flex items-center space-x-4 text-xs text-plex-orange/90">
            {/* User's active requests */}
            {activeRequestCount > 0 && (
              <Link
                to="/my-requests"
                className="flex items-center space-x-1.5 hover:text-plex-orange transition-colors duration-200 group"
              >
                <PersonRaisedHand className="h-3 w-3" />
                <span>
                  <span className="font-medium">{activeRequestCount}</span> pending request{activeRequestCount === 1 ? '' : 's'}
                </span>
                <ChevronRight className="h-2.5 w-2.5 opacity-60 group-hover:opacity-100 transition-opacity" />
              </Link>
            )}
            
            {/* Separator */}
            {activeRequestCount > 0 && user?.isAdmin && pendingRequestCount > 0 && (
              <div className="h-3 w-px bg-plex-orange/30"></div>
            )}
            
            {/* Admin pending reviews */}
            {user?.isAdmin && pendingRequestCount > 0 && (
              <Link
                to="/settings"
                className="flex items-center space-x-1.5 hover:text-plex-orange transition-colors duration-200 group"
              >
                <Hourglass className="h-3 w-3" />
                <span>
                  <span className="font-medium">{pendingRequestCount}</span> need{pendingRequestCount === 1 ? 's' : ''} approval
                </span>
                <ChevronRight className="h-2.5 w-2.5 opacity-60 group-hover:opacity-100 transition-opacity" />
              </Link>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};