import { useState, useEffect } from 'react';
import { Folder, File, ChevronLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';

interface FileBrowserProps {
  onSelect: (path: string) => void;
  initialPath?: string;
}

interface FsItem {
  name: string;
  isDirectory: boolean;
  path: string;
}

export function FileBrowser({ onSelect, initialPath = '/' }: FileBrowserProps) {
  const [currentPath, setCurrentPath] = useState(initialPath || '/');
  const [items, setItems] = useState<FsItem[]>([]);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const fetchPath = async (targetPath: string) => {
    setLoading(true);
    setError(null);
    try {
      const res = await fetch(`/api/fs/list?path=${encodeURIComponent(targetPath)}`);
      if (!res.ok) throw new Error('Failed to read directory');
      const data = await res.json();
      // Sort items: directories first, then alphabetically
      const sortedData = data.sort((a: FsItem, b: FsItem) => {
        if (a.isDirectory === b.isDirectory) return a.name.localeCompare(b.name);
        return a.isDirectory ? -1 : 1;
      });
      setItems(sortedData);
      setCurrentPath(targetPath);
    } catch (err) {
      setError('Impossible d\'accéder à ce dossier. Vérifiez les permissions.');
    } finally {
      setLoading(false);
    }
  };

  useEffect(() => {
    fetchPath(currentPath);
  },[]);

  // Utility function to get parent directory path since Node's `path` module isn't available in browser
  const getParentPath = (p: string) => {
    if (p === '/' || p === '') return '/';
    const parts = p.replace(/\/$/, '').split('/');
    parts.pop();
    return parts.join('/') || '/';
  };

  return (
    <div className="space-y-4">
      <div className="flex items-center gap-2 p-2 bg-slate-800 rounded-md border border-slate-700">
        <Button 
          variant="ghost" 
          size="sm" 
          onClick={() => fetchPath(getParentPath(currentPath))}
          disabled={currentPath === '/'}
          className="h-8 w-8 p-0 text-slate-300 hover:text-white"
        >
          <ChevronLeft className="w-4 h-4" />
        </Button>
        <span className="text-sm font-mono text-slate-300 truncate flex-1" title={currentPath}>
          {currentPath}
        </span>
      </div>
      
      <div className="border border-slate-700 rounded-md h-[400px] overflow-y-auto bg-slate-950">
        {loading ? (
          <div className="p-4 text-center text-slate-500 text-sm">Chargement...</div>
        ) : error ? (
          <div className="p-4 text-center text-red-400 text-sm">{error}</div>
        ) : items.length === 0 ? (
          <div className="p-4 text-center text-slate-500 text-sm">Dossier vide</div>
        ) : (
          <div className="py-1">
            {items.map((item) => (
              <div 
                key={item.path}
                className="flex items-center px-3 py-2 cursor-pointer hover:bg-slate-800 transition-colors"
                onClick={() => {
                  if (item.isDirectory) {
                    fetchPath(item.path);
                  }
                }}
              >
                {item.isDirectory ? (
                  <Folder className="w-4 h-4 mr-3 flex-shrink-0 text-blue-400 fill-blue-400/20" />
                ) : (
                  <File className="w-4 h-4 mr-3 flex-shrink-0 text-slate-500" />
                )}
                <span className="text-sm text-slate-300 truncate select-none">{item.name}</span>
              </div>
            ))}
          </div>
        )}
      </div>
      
      <div className="flex justify-end gap-2 pt-2 border-t border-slate-800">
        <Button 
          onClick={() => onSelect(currentPath)}
          className="w-full sm:w-auto"
        >
          Sélectionner le dossier courant
        </Button>
      </div>
    </div>
  );
}