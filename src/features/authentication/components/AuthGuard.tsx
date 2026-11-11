import { ReactNode } from 'react';
import { useAuth } from '../AuthContext';
import { Card } from '../../../shared/components/ui/Card';

interface AuthGuardProps {
  children: ReactNode;
  requireAdmin?: boolean;
}

export const AuthGuard: React.FC<AuthGuardProps> = ({ children, requireAdmin = false }) => {
  const { user, loading } = useAuth();

  // Show loading while auth is initializing
  if (loading) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Card className="p-8 text-center">
            <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-plex-gold mx-auto mb-4"></div>
            <p className="text-gray-300">Loading...</p>
          </Card>
        </div>
      </div>
    );
  }

  // Check admin requirement
  if (requireAdmin && !user?.isAdmin) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Card className="p-8 text-center">
            <h1 className="text-2xl font-bold text-red-400 mb-4">Access Denied</h1>
            <p className="text-gray-300">You need admin privileges to access this page.</p>
          </Card>
        </div>
      </div>
    );
  }

  // Check if user is authenticated
  if (!user) {
    return (
      <div className="min-h-screen bg-plex-black">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
          <Card className="p-8 text-center">
            <h1 className="text-2xl font-bold text-red-400 mb-4">Authentication Required</h1>
            <p className="text-gray-300">Please log in to access this page.</p>
          </Card>
        </div>
      </div>
    );
  }

  // All checks passed, render children
  return <>{children}</>;
};