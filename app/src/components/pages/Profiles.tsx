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
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select';
import type { CompressionProfile } from '@/types';

interface ProfilesProps {
  profiles: CompressionProfile[];
  onAdd: (profile: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'>) => void;
  onUpdate: (id: string, updates: Partial<CompressionProfile>) => void;
  onDelete: (id: string) => void;
}

const codecOptions = [
  { value: 'h264', label: 'H.264 (AVC)' },
  { value: 'h265', label: 'H.265 (HEVC)' },
  { value: 'vp9', label: 'VP9' },
  { value: 'av1', label: 'AV1' },
];

const presetOptions = [
  'ultrafast', 'superfast', 'veryfast', 'faster', 'fast', 
  'medium', 'slow', 'slower', 'veryslow'
];

const emptyProfile: Omit<CompressionProfile, 'id' | 'createdAt' | 'updatedAt'> = {
  name: '',
  description: '',
  targetCodec: 'h265',
  targetResolution: 720,
  targetBitrate: 2000,
  crf: 23,
  preset: 'medium',
  audioBitrate: 128,
};

export function Profiles({ profiles, onAdd, onUpdate, onDelete }: ProfilesProps) {
  const [isDialogOpen, setIsDialogOpen] = useState(false);
  const [editingProfile, setEditingProfile] = useState<CompressionProfile | null>(null);
  const [formData, setFormData] = useState(emptyProfile);
  const [expandedProfile, setExpandedProfile] = useState<string | null>(null);

  const handleAdd = () => {
    setEditingProfile(null);
    setFormData(emptyProfile);
    setIsDialogOpen(true);
  };

  const handleEdit = (profile: CompressionProfile) => {
    setEditingProfile(profile);
    setFormData({
      name: profile.name,
      description: profile.description,
      minDuration: profile.minDuration,
      maxDuration: profile.maxDuration,
      minResolution: profile.minResolution,
      maxResolution: profile.maxResolution,
      minSize: profile.minSize,
      maxSize: profile.maxSize,
      targetResolution: profile.targetResolution,
      targetBitrate: profile.targetBitrate,
      targetCodec: profile.targetCodec,
      crf: profile.crf,
      preset: profile.preset,
      audioBitrate: profile.audioBitrate,
    });
    setIsDialogOpen(true);
  };

  const handleSave = () => {
    if (editingProfile) {
      onUpdate(editingProfile.id, formData);
    } else {
      onAdd(formData);
    }
    setIsDialogOpen(false);
  };

  const formatDuration = (seconds?: number) => {
    if (!seconds) return '-';
    const hours = Math.floor(seconds / 3600);
    const mins = Math.floor((seconds % 3600) / 60);
    return `${hours}h${mins}m`;
  };

  const formatSize = (mb?: number) => {
    if (!mb) return '-';
    if (mb >= 1000) return `${(mb / 1024).toFixed(1)} GB`;
    return `${mb} MB`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Profils de compression</h2>
          <p className="text-slate-400 mt-1">
            Définissez les règles de compression selon les caractéristiques des vidéos
          </p>
        </div>
        <Button onClick={handleAdd} className="gap-2">
          <Plus className="w-4 h-4" />
          Nouveau profil
        </Button>
      </div>

      {/* Profiles Grid */}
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
                    <p className="text-sm text-slate-400">{profile.description}</p>
                  </div>
                </div>
                <div className="flex items-center gap-1">
                  <Button 
                    variant="ghost" 
                    size="icon"
                    onClick={() => handleEdit(profile)}
                    className="text-slate-400 hover:text-white"
                  >
                    <Edit2 className="w-4 h-4" />
                  </Button>
                  <Button 
                    variant="ghost" 
                    size="icon"
                    onClick={() => onDelete(profile.id)}
                    className="text-slate-400 hover:text-red-400"
                  >
                    <Trash2 className="w-4 h-4" />
                  </Button>
                </div>
              </div>
            </CardHeader>
            <CardContent>
              {/* Critères */}
              <div className="space-y-3">
                <div className="flex items-center gap-2 text-sm">
                  <span className="text-slate-500">Critères:</span>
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
                      Min: {formatSize(profile.minSize)}
                    </Badge>
                  )}
                  {profile.maxSize && (
                    <Badge variant="secondary" className="bg-slate-800 text-slate-300">
                      <HardDrive className="w-3 h-3 mr-1" />
                      Max: {formatSize(profile.maxSize)}
                    </Badge>
                  )}
                </div>

                {/* Paramètres de compression */}
                <div className="pt-3 border-t border-slate-800">
                  <button
                    onClick={() => setExpandedProfile(expandedProfile === profile.id ? null : profile.id)}
                    className="flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors"
                  >
                    {expandedProfile === profile.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                    Paramètres de compression
                  </button>
                  
                  {expandedProfile === profile.id && (
                    <div className="mt-3 grid grid-cols-2 gap-3 text-sm">
                      <div className="bg-slate-800/50 rounded p-2">
                        <span className="text-slate-500">Codec:</span>
                        <span className="text-white ml-2">{profile.targetCodec.toUpperCase()}</span>
                      </div>
                      <div className="bg-slate-800/50 rounded p-2">
                        <span className="text-slate-500">Résolution:</span>
                        <span className="text-white ml-2">{profile.targetResolution}p</span>
                      </div>
                      <div className="bg-slate-800/50 rounded p-2">
                        <span className="text-slate-500">Bitrate vidéo:</span>
                        <span className="text-white ml-2">{profile.targetBitrate} kbps</span>
                      </div>
                      <div className="bg-slate-800/50 rounded p-2">
                        <span className="text-slate-500">Bitrate audio:</span>
                        <span className="text-white ml-2">{profile.audioBitrate} kbps</span>
                      </div>
                      <div className="bg-slate-800/50 rounded p-2">
                        <span className="text-slate-500">CRF:</span>
                        <span className="text-white ml-2">{profile.crf}</span>
                      </div>
                      <div className="bg-slate-800/50 rounded p-2">
                        <span className="text-slate-500">Preset:</span>
                        <span className="text-white ml-2">{profile.preset}</span>
                      </div>
                    </div>
                  )}
                </div>
              </div>
            </CardContent>
          </Card>
        ))}
      </div>

      {/* Dialog d'ajout/édition */}
      <Dialog open={isDialogOpen} onOpenChange={setIsDialogOpen}>
        <DialogContent className="max-w-2xl max-h-[90vh] overflow-y-auto bg-slate-900 border-slate-800">
          <DialogHeader>
            <DialogTitle className="text-white">
              {editingProfile ? 'Modifier le profil' : 'Nouveau profil'}
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-6 py-4">
            {/* Informations générales */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Informations générales
              </h3>
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <Label htmlFor="name">Nom</Label>
                  <Input
                    id="name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="ex: Films HD"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label htmlFor="description">Description</Label>
                  <Input
                    id="description"
                    value={formData.description}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Description du profil..."
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Critères */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Critères de sélection (optionnel)
              </h3>
              <p className="text-xs text-slate-500">
                Les vidéos correspondant à ces critères seront automatiquement associées à ce profil
              </p>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Durée minimum (secondes)</Label>
                  <Input
                    type="number"
                    value={formData.minDuration || ''}
                    onChange={(e) => setFormData({ ...formData, minDuration: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex: 300"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Durée maximum (secondes)</Label>
                  <Input
                    type="number"
                    value={formData.maxDuration || ''}
                    onChange={(e) => setFormData({ ...formData, maxDuration: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex: 7200"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Résolution minimum (px)</Label>
                  <Input
                    type="number"
                    value={formData.minResolution || ''}
                    onChange={(e) => setFormData({ ...formData, minResolution: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex: 720"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Résolution maximum (px)</Label>
                  <Input
                    type="number"
                    value={formData.maxResolution || ''}
                    onChange={(e) => setFormData({ ...formData, maxResolution: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex: 1080"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Taille minimum (MB)</Label>
                  <Input
                    type="number"
                    value={formData.minSize || ''}
                    onChange={(e) => setFormData({ ...formData, minSize: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex: 1000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Taille maximum (MB)</Label>
                  <Input
                    type="number"
                    value={formData.maxSize || ''}
                    onChange={(e) => setFormData({ ...formData, maxSize: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="ex: 10000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Paramètres de compression */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Paramètres de compression
              </h3>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Codec</Label>
                  <Select 
                    value={formData.targetCodec} 
                    onValueChange={(v) => setFormData({ ...formData, targetCodec: v as any })}
                  >
                    <SelectTrigger className="bg-slate-800 border-slate-700">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {codecOptions.map(opt => (
                        <SelectItem key={opt.value} value={opt.value}>{opt.label}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
                <div>
                  <Label>Résolution cible (px)</Label>
                  <Input
                    type="number"
                    value={formData.targetResolution}
                    onChange={(e) => setFormData({ ...formData, targetResolution: parseInt(e.target.value) })}
                    placeholder="ex: 720"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Bitrate vidéo (kbps)</Label>
                  <Input
                    type="number"
                    value={formData.targetBitrate}
                    onChange={(e) => setFormData({ ...formData, targetBitrate: parseInt(e.target.value) })}
                    placeholder="ex: 2000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Bitrate audio (kbps)</Label>
                  <Input
                    type="number"
                    value={formData.audioBitrate}
                    onChange={(e) => setFormData({ ...formData, audioBitrate: parseInt(e.target.value) })}
                    placeholder="ex: 128"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>CRF (qualité)</Label>
                  <Input
                    type="number"
                    min={0}
                    max={51}
                    value={formData.crf}
                    onChange={(e) => setFormData({ ...formData, crf: parseInt(e.target.value) })}
                    placeholder="ex: 23"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Preset</Label>
                  <Select 
                    value={formData.preset} 
                    onValueChange={(v) => setFormData({ ...formData, preset: v as any })}
                  >
                    <SelectTrigger className="bg-slate-800 border-slate-700">
                      <SelectValue />
                    </SelectTrigger>
                    <SelectContent>
                      {presetOptions.map(opt => (
                        <SelectItem key={opt} value={opt}>{opt}</SelectItem>
                      ))}
                    </SelectContent>
                  </Select>
                </div>
              </div>
            </div>
          </div>

          <DialogFooter>
            <Button variant="outline" onClick={() => setIsDialogOpen(false)}>
              <X className="w-4 h-4 mr-2" />
              Annuler
            </Button>
            <Button onClick={handleSave}>
              <Save className="w-4 h-4 mr-2" />
              {editingProfile ? 'Mettre à jour' : 'Créer'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}
