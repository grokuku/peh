import { useState } from 'react';
import { 
  Plus, 
  Edit2, 
  Trash2, 
  Minimize2, 
  Clock, 
  Monitor, 
  HardDrive,
  Save,
  X,
  ChevronDown,
  ChevronUp
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Badge } from '@/components/ui/badge';
import { Dialog, DialogContent, DialogHeader, DialogTitle, DialogFooter } from '@/components/ui/dialog';
import { Switch } from '@/components/ui/switch';
import type { CompressionProfile } from '@/types';
import { emptyDefault } from '@/hooks/useAppState';

interface ProfilesProps {
  profiles: CompressionProfile[];
  onAdd: (profile: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'>) => Promise<void>;
  onUpdate: (id: string, updates: Partial<CompressionProfile>) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

type ProfileFormData = Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'>;

const encoderOptions = [
  { value: 'h264', label: 'H.264 (AVC)' },
  { value: 'hevc', label: 'H.265 (HEVC)' },
  { value: 'h265', label: 'H.265 (CPU)' },
];

const containerOptions = [
  { value: 'mkv', label: 'MKV' },
  { value: 'mp4', label: 'MP4' },
  { value: 'avi', label: 'AVI' },
  { value: 'mov', label: 'MOV' },
];

export function Profiles({ profiles, onAdd, onUpdate, onDelete }: ProfilesProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<CompressionProfile | null>(null);
  const [formData, setFormData] = useState<ProfileFormData>({ ...emptyDefault });
  const [expandedProfile, setExpandedProfile] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);

  const handleAdd = () => {
    setEditingProfile(null);
    setFormData({ ...emptyDefault });
    setSaveError(null);
    setIsDialogOpen(true);
  };

  const handleEdit = (profile: CompressionProfile) => {
    setEditingProfile(profile);
    const { id, createdAt, updatedAt, ...rest } = profile;
    setFormData(rest);
    setSaveError(null);
    setIsDialogOpen(true);
  };

  const handleSave = async () => {
    if (!formData.name.trim()) return;
    setSaving(true);
    setSaveError(null);
    try {
      if (editingProfile) {
        await onUpdate(editingProfile.id, formData);
      } else {
        await onAdd(formData);
      }
      setIsDialogOpen(false);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Failed to save profile';
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Voulez-vous vraiment supprimer ce profil ?')) return;
    try {
      await onDelete(id);
    } catch (err) {
      // Error will be shown in the global banner
    }
  };

  const formatDuration = (seconds?: number | null) => {
    if (!seconds) return '-';
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hours}h${mins}m`;
  };

  // Format MB values for profile criteria display
  const formatProfileSize = (mb?: number | null) => {
    if (!mb) return '-';
    if (mb >= 1000) return `${(mb / 1024).toFixed(1)} Go`;
    return `${mb} Mo`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Profils de compression</h2>
          <p className="text-slate-400 mt-1">
            Définir les règles de compression selon les caractéristiques des vidéos
          </p>
        </div>
        <Button onClick={handleAdd} className="gap-2">
          <Plus className="w-4 h-4" />
          Nouveau profil
        </Button>
      </div>

      {/* Profiles Grid */}
      {profiles.length === 0 ? (
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="py-12 text-center">
            <Minimize2 className="w-12 h-12 text-slate-600 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-slate-300 mb-2">Aucun profil</h3>
            <p className="text-sm text-slate-500">Créez un profil de compression pour commencer.</p>
          </CardContent>
        </Card>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-2 gap-4">
          {profiles.map((profile) => (
            <Card key={profile.id} className="bg-slate-900 border-slate-800">
              <CardHeader className="pb-3">
                <div className="flex items-start justify-between">
                  <div className="flex items-center gap-3">
                    <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-purple-600 rounded-lg flex items-center justify-center">
                      <Minimize2 className="w-5 h-5 text-white" />
                    </div>
                    <div>
                      <CardTitle className="text-white text-lg">{profile.name}</CardTitle>
                      {profile.description && (
                        <p className="text-sm text-slate-400">{profile.description}</p>
                      )}
                      <span className={"mt-1 inline-block text-xs px-2 py-0.5 rounded font-medium " + (profile.type === 'REMUX' ? 'bg-amber-500/20 text-amber-400' : 'bg-blue-500/20 text-blue-400')}>
                        {profile.type === 'REMUX' ? 'REMUX' : 'ENCODE'}
                      </span>
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={() => handleEdit(profile)}
                      className="text-slate-400 hover:text-white"
                      title="Modifier"
                    >
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={() => handleDelete(profile.id)}
                      className="text-slate-400 hover:text-red-400"
                      title="Supprimer"
                    >
                      <Trash2 className="w-4 h-4" />
                    </Button>
                  </div>
                </div>
              </CardHeader>
              <CardContent>
                {/* Matching criteria */}
                <div className="space-y-3">
                  <div className="flex items-center gap-2 text-sm">
                    <span className="text-slate-500">Critères de correspondance :</span>
                  </div>
                  <div className="flex flex-wrap gap-2">
                    {profile.minDuration && (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <Clock className="w-3 h-3 mr-1" />
                        Min: {formatDuration(profile.minDuration)}
                      </Badge>
                    )}
                    {profile.maxDuration && (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <Clock className="w-3 h-3 mr-1" />
                        Max: {formatDuration(profile.maxDuration)}
                      </Badge>
                    )}
                    {profile.minResolution && (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <Monitor className="w-3 h-3 mr-1" />
                        Min: {profile.minResolution}p
                      </Badge>
                    )}
                    {profile.maxResolution && (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <Monitor className="w-3 h-3 mr-1" />
                        Max: {profile.maxResolution}p
                      </Badge>
                    )}
                    {profile.minSize && (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <HardDrive className="w-3 h-3 mr-1" />
                        Min: {formatProfileSize(profile.minSize)}
                      </Badge>
                    )}
                    {profile.maxSize && (
                      <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                        <HardDrive className="w-3 h-3 mr-1" />
                        Max: {formatProfileSize(profile.maxSize)}
                      </Badge>
                    )}
                    {!profile.minDuration && !profile.maxDuration && !profile.minResolution && !profile.maxResolution && !profile.minSize && !profile.maxSize && (
                      <span className="text-sm text-slate-500 italic">Aucun critère (correspond à toutes les vidéos)</span>
                    )}
                  </div>

                  {/* Encoder settings */}
                  <div className="pt-3 border-t border-slate-800">
                    <button
                      onClick={() => setExpandedProfile(expandedProfile === profile.id ? null : profile.id)}
                      className="flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors"
                    >
                      {expandedProfile === profile.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      Paramètres de l'encodeur
                    </button>
                    
                    {expandedProfile === profile.id && (
                      <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                        {profile.encoder && (
                          <div className="bg-slate-800/50 rounded p-2">
                            <span className="text-slate-500">Encoder:</span>
                            <span className="text-white ml-2">{profile.encoder}</span>
                          </div>
                        )}
                        {profile.container && (
                          <div className="bg-slate-800/50 rounded p-2">
                            <span className="text-slate-500">Container:</span>
                            <span className="text-white ml-2">{profile.container}</span>
                          </div>
                        )}
                        {profile.videoCQ != null && (
                          <div className="bg-slate-800/50 rounded p-2">
                            <span className="text-slate-500">CQ:</span>
                            <span className="text-white ml-2">{profile.videoCQ}</span>
                          </div>
                        )}
                        {profile.videoMaxRate != null && (
                          <div className="bg-slate-800/50 rounded p-2">
                            <span className="text-slate-500">Max bitrate:</span>
                            <span className="text-white ml-2">{profile.videoMaxRate} bps</span>
                          </div>
                        )}
                        {profile.threads != null && (
                          <div className="bg-slate-800/50 rounded p-2">
                            <span className="text-slate-500">Threads:</span>
                            <span className="text-white ml-2">{profile.threads}</span>
                          </div>
                        )}
                        <div className="bg-slate-800/50 rounded p-2">
                          <span className="text-slate-500">No crop :</span>
                          <span className="text-white ml-2">{profile.noCrop ? 'Oui' : 'Non'}</span>
                        </div>
                        <div className="bg-slate-800/50 rounded p-2">
                          <span className="text-slate-500">Force encode :</span>
                          <span className="text-white ml-2">{profile.forceEncode ? 'Oui' : 'Non'}</span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              </CardContent>
            </Card>
          ))}
        </div>
      )}

      {/* Add/Edit Profile Dialog */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-900 border-slate-800">
          <DialogHeader>
            <DialogTitle className="text-white">
              {editingProfile ? 'Modifier le profil' : 'Nouveau profil'}
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-6 py-4">
            {/* General info */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Général
              </h3>
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <Label htmlFor="profile-name">Nom</Label>
                  <Input
                    id="profile-name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="ex : Films HD"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label htmlFor="profile-desc">Description</Label>
                  <Input
                    id="profile-desc"
                    value={formData.description || ''}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Description optionnelle..."
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Matching criteria */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Critères de correspondance (optionnels)
              </h3>
              <p className="text-xs text-slate-500">
                Les vidéos correspondant à ces critères seront automatiquement assignées à ce profil
              </p>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Durée min (secondes)</Label>
                  <Input
                    type="number"
                    value={formData.minDuration ?? ''}
                    onChange={(e) => setFormData({ ...formData, minDuration: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 300"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Durée max (secondes)</Label>
                  <Input
                    type="number"
                    value={formData.maxDuration ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxDuration: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 7200"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Résolution min (hauteur en px)</Label>
                  <Input
                    type="number"
                    value={formData.minResolution ?? ''}
                    onChange={(e) => setFormData({ ...formData, minResolution: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 720"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Résolution max (hauteur en px)</Label>
                  <Input
                    type="number"
                    value={formData.maxResolution ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxResolution: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 1080"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Taille min (Mo)</Label>
                  <Input
                    type="number"
                    value={formData.minSize ?? ''}
                    onChange={(e) => setFormData({ ...formData, minSize: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 1000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Taille max (Mo)</Label>
                  <Input
                    type="number"
                    value={formData.maxSize ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxSize: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 10000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              {/* Bitrate bracket & tag filter */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Plage de bitrate (min:max kbps)</Label>
                  <Input
                    value={formData.brBracket ?? ''}
                    onChange={(e) => setFormData({ ...formData, brBracket: e.target.value || undefined })}
                    placeholder="ex : :16000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Filtre de tags</Label>
                  <Input
                    value={formData.tagFilter ?? ''}
                    onChange={(e) => setFormData({ ...formData, tagFilter: e.target.value || undefined })}
                    placeholder="ex : +sdr-10,-hdr"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Mode d'exécution */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Mode d'exécution
              </h3>
              <p className="text-xs text-slate-500">
                ENCODE = ré-encodage vidéo (utilise l'encodeur). REMUX = copie des streams sans ré-encodage (conserve la qualité d'origine).
              </p>
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Type</Label>
                  <select
                    className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-white"
                    value={formData.type}
                    onChange={(e) => setFormData({ ...formData, type: e.target.value })}
                  >
                    <option value="ENCODE">ENCODE — Ré-encodage vidéo</option>
                    <option value="REMUX">REMUX — Copie des streams</option>
                  </select>
                </div>
              </div>
            </div>

            {/* Encoder settings */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Paramètres de l'encodeur
              </h3>
              
              <div className="grid grid-cols-2 gap-4">
                {formData.type === 'ENCODE' && (
                  <>
                <div>
                  <Label>Encodeur</Label>
                  <select
                    className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-white"
                    value={formData.encoder ?? ''}
                    onChange={(e) => setFormData({ ...formData, encoder: e.target.value || undefined })}
                  >
                    <option value="">Auto (identique à la source)</option>
                    {encoderOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>Conteneur</Label>
                  <select
                    className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-white"
                    value={formData.container ?? ''}
                    onChange={(e) => setFormData({ ...formData, container: e.target.value || undefined })}
                  >
                    <option value="">Auto (identique à la source)</option>
                    {containerOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>CQ (facteur qualité, 10-30)</Label>
                  <Input
                    type="number"
                    min={10}
                    max={30}
                    value={formData.videoCQ ?? ''}
                    onChange={(e) => setFormData({ ...formData, videoCQ: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 25"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Débit max (bps)</Label>
                  <Input
                    type="number"
                    value={formData.videoMaxRate ?? ''}
                    onChange={(e) => setFormData({ ...formData, videoMaxRate: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 40000000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                  </>
                )}
                <div>
                  <Label>Threads</Label>
                  <Input
                    type="number"
                    min={1}
                    max={32}
                    value={formData.threads ?? ''}
                    onChange={(e) => setFormData({ ...formData, threads: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 8"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Ratio de croissance max (%)</Label>
                  <Input
                    type="number"
                    value={formData.maxGrowthRatio ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxGrowthRatio: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex : 100"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              {/* Language settings */}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label>Langue par défaut</Label>
                  <Input
                    value={formData.defaultLanguage ?? ''}
                    onChange={(e) => setFormData({ ...formData, defaultLanguage: e.target.value || undefined })}
                    placeholder="ex : fre"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Langue inconnue</Label>
                  <Input
                    value={formData.unknownLanguage ?? ''}
                    onChange={(e) => setFormData({ ...formData, unknownLanguage: e.target.value || undefined })}
                    placeholder="ex : und"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Langue originale</Label>
                  <Input
                    value={formData.originalLanguage ?? ''}
                    onChange={(e) => setFormData({ ...formData, originalLanguage: e.target.value || undefined })}
                    placeholder="ex : eng"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Filtre audio (langues)</Label>
                  <Input
                    value={formData.audioFilter ?? ''}
                    onChange={(e) => setFormData({ ...formData, audioFilter: e.target.value || undefined })}
                    placeholder="ex : fre,eng"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Filtre textes (langues)</Label>
                  <Input
                    value={formData.textFilter ?? ''}
                    onChange={(e) => setFormData({ ...formData, textFilter: e.target.value || undefined })}
                    placeholder="ex : fre,eng,jpn"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 pt-2">
                {formData.type === 'ENCODE' && (
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noCrop"
                    checked={formData.noCrop}
                    onCheckedChange={(checked) => setFormData({ ...formData, noCrop: checked })}
                  />
                  <Label htmlFor="profile-noCrop" className="cursor-pointer">No crop</Label>
                </div>
                )}
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-forceEncode"
                    checked={formData.forceEncode}
                    onCheckedChange={(checked) => setFormData({ ...formData, forceEncode: checked })}
                  />
                  <Label htmlFor="profile-forceEncode" className="cursor-pointer">Forcer l'encodage</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noStreamsRename"
                    checked={formData.noStreamsRename}
                    onCheckedChange={(checked) => setFormData({ ...formData, noStreamsRename: checked })}
                  />
                  <Label htmlFor="profile-noStreamsRename" className="cursor-pointer">Ne pas renommer les streams</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-cleanForceFlag"
                    checked={formData.cleanForceFlag}
                    onCheckedChange={(checked) => setFormData({ ...formData, cleanForceFlag: checked })}
                  />
                  <Label htmlFor="profile-cleanForceFlag" className="cursor-pointer">Effacer le flag force</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noFilterRemux"
                    checked={formData.noFilterRemux}
                    onCheckedChange={(checked) => setFormData({ ...formData, noFilterRemux: checked })}
                  />
                  <Label htmlFor="profile-noFilterRemux" className="cursor-pointer">Pas de filtre remux</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noGrowthRemux"
                    checked={formData.noGrowthRemux}
                    onCheckedChange={(checked) => setFormData({ ...formData, noGrowthRemux: checked })}
                  />
                  <Label htmlFor="profile-noGrowthRemux" className="cursor-pointer">Pas de remux si croissance</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noBackup"
                    checked={formData.noBackup}
                    onCheckedChange={(checked) => setFormData({ ...formData, noBackup: checked })}
                  />
                  <Label htmlFor="profile-noBackup" className="cursor-pointer">Pas de sauvegarde</Label>
                </div>
              </div>

              {/* Paths */}
              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <Label>Répertoire de sauvegarde</Label>
                  <Input
                    value={formData.backupDir ?? ''}
                    onChange={(e) => setFormData({ ...formData, backupDir: e.target.value || undefined })}
                    placeholder="/mnt/sauvegarde"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Répertoire temporaire</Label>
                  <Input
                    value={formData.tmpDir ?? ''}
                    onChange={(e) => setFormData({ ...formData, tmpDir: e.target.value || undefined })}
                    placeholder="/tmp/encode"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            {saveError && (
              <p className="text-sm text-red-400 mr-auto">{saveError}</p>
            )}
            <Button variant="outline" onClick={() => setIsDialogOpen(false)} className="border-slate-700 hover:bg-slate-800">
              <X className="w-4 h-4 mr-2" />
              Annuler
            </Button>
            <Button onClick={handleSave} disabled={saving || !formData.name.trim()} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Save className="w-4 h-4 mr-2" />
              {editingProfile ? 'Mettre à jour' : 'Créer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}