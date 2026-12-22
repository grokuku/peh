import { HolafIcon } from '@/components/HolafIcon';

/**
 * Catalogue d'icônes PEH → noms de la brique holaf `icons`
 * (vendor/holaf/holaf-icons.js, 143 tracés).
 *
 * Les composants gardent les noms utilisés dans PEH (ex. `Film`, `CheckIcon`)
 * pour ne changer que le chemin d'import dans les écrans (`@/components/icons`
 * au lieu de `lucide-react`).
 */

type IconProps = { className?: string };

function icon(name: string) {
  const Cmp = ({ className }: IconProps) => <HolafIcon name={name} className={className} />;
  Cmp.displayName = `Icon(${name})`;
  return Cmp;
}

export const Activity = icon('activity');
export const AlertCircle = icon('alert-circle');
export const AlertTriangle = icon('alert-triangle');
export const ArrowDown = icon('arrow-down');
export const ArrowLeft = icon('arrow-left');
export const ArrowUp = icon('arrow-up');
export const ArrowUpDown = icon('arrow-up-down');
export const Ban = icon('ban');
export const Check = icon('check');
export const CheckCircle = icon('check-circle');
export const CheckIcon = icon('check');
export const ChevronDown = icon('chevron-down');
export const ChevronDownIcon = icon('chevron-down');
export const ChevronLeft = icon('chevron-left');
export const ChevronRight = icon('chevron-right');
export const ChevronRightIcon = icon('chevron-right');
export const ChevronUp = icon('chevron-up');
export const ChevronUpIcon = icon('chevron-up');
export const CircleIcon = icon('circle');
export const Clock = icon('clock');
export const Cpu = icon('cpu');
export const Copy = icon('copy');
export const Edit2 = icon('edit');
export const File = icon('file');
export const FileText = icon('file-text');
export const Film = icon('film');
export const Filter = icon('filter');
export const Folder = icon('folder');
export const FolderOpen = icon('folder-open');
export const HardDrive = icon('hard-drive');
export const Home = icon('house');
export const Info = icon('info');
export const ListOrdered = icon('list-ordered');
export const Loader2 = icon('loader');
export const Menu = icon('menu');
export const Minimize2 = icon('minimize');
export const Monitor = icon('monitor');
export const Moon = icon('moon');
export const MoreHorizontal = icon('ellipsis');
export const Palette = icon('palette');
export const Pause = icon('pause');
export const Play = icon('play');
export const Plus = icon('plus');
export const RefreshCw = icon('refresh-cw');
export const RotateCcw = icon('rotate-ccw');
export const Save = icon('save');
export const Search = icon('search');
export const Settings = icon('gear');
export const Trash2 = icon('trash-2');
export const TrendingDown = icon('trending-down');
export const Undo2 = icon('undo-2');
export const Wrench = icon('wrench');
export const X = icon('x');
export const XCircle = icon('x-circle');
export const XIcon = icon('x');
export const Zap = icon('zap');
