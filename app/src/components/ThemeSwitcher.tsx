import { Palette, Check } from 'lucide-react';
import { Button } from '@/components/ui/button';
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu';
import { useTheme } from '@/hooks/useTheme';

export function ThemeSwitcher() {
  const { theme, themes, setTheme } = useTheme();

  return (
    <DropdownMenu>
      <DropdownMenuTrigger asChild>
        <Button
          variant="ghost"
          size="sm"
          className="w-full justify-start gap-2 text-xs text-app-text-muted hover:text-app-text"
          aria-label="Changer le thème"
        >
          <Palette className="w-3.5 h-3.5" />
          <span className="truncate">{theme.label}</span>
        </Button>
      </DropdownMenuTrigger>
      <DropdownMenuContent align="start" className="w-56 bg-app-surface border-app-border">
        <DropdownMenuLabel className="text-app-text-muted text-xs uppercase tracking-wide">
          Thème de l'interface
        </DropdownMenuLabel>
        <DropdownMenuSeparator className="bg-app-border" />
        {themes.map((t) => (
          <DropdownMenuItem
            key={t.name}
            onClick={() => setTheme(t.name)}
            className="flex items-center justify-between cursor-pointer text-app-text-secondary hover:text-app-text hover:bg-app-surface-hover"
          >
            <div className="flex flex-col">
              <span className="text-sm font-medium">{t.label}</span>
              <span className="text-xs text-app-text-faint">{t.description}</span>
            </div>
            {theme.name === t.name && (
              <Check className="w-4 h-4 text-primary shrink-0" />
            )}
          </DropdownMenuItem>
        ))}
      </DropdownMenuContent>
    </DropdownMenu>
  );
}