import { 
  Film, 
  Settings, 
  FolderOpen, 
  Minimize2,
  Menu,
  X,
  Wrench,
  Activity,
  ListOrdered,
  CheckCircle,
  AlertCircle,
  AlertTriangle,
  Search
} from '@/components/icons';
import { Button } from '@/components/ui/button';
import { useState, type FormEvent } from 'react';
import { Link, useLocation, useNavigate } from 'react-router-dom';
import { useHealthCheck } from '@/hooks/useHealthCheck';
import { ThemeSwitcher } from '@/components/ThemeSwitcher';
import { AmbientBackground } from '@/components/AmbientBackground';
import { PauseToggle } from '@/components/PauseToggle';

interface LayoutProps {
  children: React.ReactNode;
}

const navItems = [
  { path: '/', label: 'Tableau de bord', icon: Film },
  { path: '/libraries', label: 'Bibliothèques', icon: FolderOpen },
  { path: '/queue', label: 'À compresser', icon: ListOrdered },
  { path: '/encoding', label: 'Encodage', icon: Activity },
  { path: '/history', label: 'Historique', icon: CheckCircle },
  { path: '/errors', label: 'Erreurs', icon: AlertCircle },
  { path: '/problems', label: 'Problèmes', icon: AlertTriangle },
  { path: '/profiles', label: 'Profils de compression', icon: Minimize2 },
  { path: '/settings', label: 'Paramètres', icon: Wrench },
] as const;

/** Determine the active nav item from the current pathname */
function getActivePath(pathname: string): string {
  // Special case: /libraries/:id should highlight "Bibliothèques"
  if (pathname.startsWith('/libraries')) return '/libraries';
  // Exact match or fallback
  const match = navItems.find(item => item.path === pathname);
  return match?.path || '/';
}

/** Get the page title from the path, with special handling for sub-routes */
function getPageTitle(pathname: string): string {
  if (pathname === '/search') return 'Recherche';
  if (pathname.startsWith('/libraries/') && pathname !== '/libraries') {
    return 'Détail bibliothèque';
  }
  const item = navItems.find(item => item.path === pathname);
  return item?.label || 'Pouille Encoder Helper';
}

export function Layout({ children }: LayoutProps) {
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const healthStatus = useHealthCheck();
  const location = useLocation();
  const navigate = useNavigate();
  const activePath = getActivePath(location.pathname);

  const submitSearch = (e: FormEvent) => {
    e.preventDefault();
    const q = searchTerm.trim();
    if (!q) return;
    navigate(`/search?q=${encodeURIComponent(q)}`);
  };

  const healthDotClass = healthStatus === 'online'
    ? 'bg-app-success animate-pulse'
    : healthStatus === 'offline'
      ? 'bg-app-error'
      : 'bg-app-warning animate-pulse';

  const healthTextClass = healthStatus === 'online'
    ? 'text-app-success'
    : healthStatus === 'offline'
      ? 'text-app-error'
      : 'text-app-warning';

  const healthLabel = healthStatus === 'online' ? 'En ligne' : healthStatus === 'offline' ? 'Hors ligne' : 'Vérification...';

  return (
    <div className="h-screen bg-app-base flex">
      {/* Sidebar */}
      <aside 
        className={`${sidebarOpen ? 'w-64' : 'w-16'} 
          bg-app-surface border-r border-app-border 
          transition-all duration-300 flex flex-col`}
      >
        {/* Header */}
        <div className="h-16 flex items-center justify-between px-4 border-b border-app-border">
          {sidebarOpen && (
            <Link to="/" className="flex items-center gap-2">
              <div className="w-8 h-8 bg-gradient-to-br from-primary to-app-purple rounded-lg flex items-center justify-center">
                <Minimize2 className="w-4 h-4 text-app-text" />
              </div>
              <span className="font-semibold text-app-text">Pouille Encoder Helper</span>
            </Link>
          )}
          <Button
            variant="ghost"
            size="icon"
            onClick={() => setSidebarOpen(!sidebarOpen)}
            className="text-app-text-muted hover:text-app-text hover:bg-muted"
            aria-label={sidebarOpen ? 'Réduire la barre latérale' : 'Agrandir la barre latérale'}
          >
            {sidebarOpen ? <X className="w-4 h-4" /> : <Menu className="w-4 h-4" />}
          </Button>
        </div>

        {/* Navigation */}
        <nav className="flex-1 py-4 px-2 space-y-1 min-h-0">
          {navItems.map((item) => {
            const Icon = item.icon;
            const isActive = activePath === item.path;
            return (
              <Link
                key={item.path}
                to={item.path}
                aria-label={item.label}
                aria-current={isActive ? 'page' : undefined}
                className={`w-full flex items-center gap-3 px-3 py-2.5 rounded-lg transition-colors
                  ${isActive 
                    ? 'bg-primary/20 text-primary border border-primary/30' 
                    : 'text-app-text-muted hover:bg-muted hover:text-app-text-secondary'
                  }
                  ${!sidebarOpen && 'justify-center'}
                `}
              >
                <Icon className={`w-5 h-5 ${isActive ? 'text-primary' : ''}`} />
                {sidebarOpen && <span className="text-sm font-medium">{item.label}</span>}
              </Link>
            );
          })}
        </nav>

        {/* Footer */}
        {sidebarOpen && (
          <div className="p-4 border-t border-app-border space-y-2">
            <div className="bg-muted/50 rounded-lg p-3">
              <div className="flex items-center gap-2 text-xs text-app-text-muted mb-2">
                <Settings className="w-3 h-3" />
                <span>Statut du serveur</span>
              </div>
              <div className="flex items-center gap-2">
                <div className={`w-2 h-2 rounded-full ${healthDotClass}`} />
                <span className={`text-sm ${healthTextClass}`}>{healthLabel}</span>
              </div>
            </div>
            <ThemeSwitcher />
          </div>
        )}
      </aside>

      {/* Main Content */}
      <main className="flex-1 flex flex-col min-w-0 min-h-0 relative overflow-hidden">
        <AmbientBackground />
        {/* Top Bar */}
        <header className="relative z-10 h-16 bg-app-surface/50 border-b border-app-border flex items-center justify-between px-6">
          <h1 className="text-xl font-semibold text-app-text">
            {getPageTitle(location.pathname)}
          </h1>
          <div className="flex items-center gap-3">
            <form onSubmit={submitSearch} className="relative">
              <Search className="absolute left-2 top-1/2 -translate-y-1/2 w-3.5 h-3.5 text-app-text-muted/80 pointer-events-none" />
              <input
                value={searchTerm}
                onChange={(e) => setSearchTerm(e.target.value)}
                placeholder="Rechercher un média…"
                aria-label="Rechercher dans toutes les bibliothèques"
                className="pl-7 pr-2 w-56 bg-muted border border-app-border-light rounded h-7 text-xs text-app-text placeholder:text-app-text-faint focus:outline-none focus:ring-1 focus:ring-primary/50"
              />
            </form>
            <PauseToggle />
            <div className="text-sm text-app-text-muted">
              {new Date().toLocaleDateString('fr-FR', { 
                weekday: 'long', 
                year: 'numeric', 
                month: 'long', 
                day: 'numeric' 
              })}
            </div>
          </div>
        </header>

        {/* Page Content */}
        <div className="relative z-10 flex-1 overflow-auto p-6">
          {children}
        </div>
      </main>
    </div>
  );
}