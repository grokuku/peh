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
    if (!confirm('Are you sure you want to delete this profile?')) return;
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

  const formatSize = (mb?: number | null) => {
    if (!mb) return '-';
    if (mb >= 1000) return `${(mb / 1024).toFixed(1)} GB`;
    return `${mb} MB`;
  };

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-white">Compression Profiles</h2>
          <p className="text-slate-400 mt-1">
            Define compression rules based on video characteristics
          </p>
        </div>
        <Button onClick={handleAdd} className="gap-2">
          <Plus className="w-4 h-4" />
          New Profile
        </Button>
      </div>

      {/* Profiles Grid */}
      {profiles.length === 0 ? (
        <Card className="bg-slate-900 border-slate-800">
          <CardContent className="py-12 text-center">
            <Minimize2 className="w-12 h-12 text-slate-600 mx-auto mb-4" />
            <h3 className="text-lg font-medium text-slate-300 mb-2">No profiles yet</h3>
            <p className="text-sm text-slate-500">Create a compression profile to get started.</p>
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
                    </div>
                  </div>
                  <div className="flex items-center gap-1">
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={() => handleEdit(profile)}
                      className="text-slate-400 hover:text-white"
                      title="Edit"
                    >
                      <Edit2 className="w-4 h-4" />
                    </Button>
                    <Button 
                      variant="ghost" 
                      size="icon"
                      onClick={() => handleDelete(profile.id)}
                      className="text-slate-400 hover:text-red-400"
                      title="Delete"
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
                    <span className="text-slate-500">Matching criteria:</span>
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
                    {!profile.minDuration && !profile.maxDuration && !profile.minResolution && !profile.maxResolution && !profile.minSize && !profile.maxSize && (
                      <span className="text-sm text-slate-500 italic">No criteria (matches all videos)</span>
                    )}
                  </div>

                  {/* Encoder settings */}
                  <div className="pt-3 border-t border-slate-800">
                    <button
                      onClick={() => setExpandedProfile(expandedProfile === profile.id ? null : profile.id)}
                      className="flex items-center gap-2 text-sm text-slate-400 hover:text-white transition-colors"
                    >
                      {expandedProfile === profile.id ? <ChevronUp className="w-4 h-4" /> : <ChevronDown className="w-4 h-4" />}
                      Encoder settings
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
                          <span className="text-slate-500">No crop:</span>
                          <span className="text-white ml-2">{profile.noCrop ? 'Yes' : 'No'}</span>
                        </div>
                        <div className="bg-slate-800/50 rounded p-2">
                          <span className="text-slate-500">Force encode:</span>
                          <span className="text-white ml-2">{profile.forceEncode ? 'Yes' : 'No'}</span>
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
              {editingProfile ? 'Edit Profile' : 'New Profile'}
            </DialogTitle>
          </DialogHeader>
          
          <div className="space-y-6 py-4">
            {/* General info */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                General
              </h3>
              <div className="grid grid-cols-1 gap-4">
                <div>
                  <Label htmlFor="profile-name">Name</Label>
                  <Input
                    id="profile-name"
                    value={formData.name}
                    onChange={(e) => setFormData({ ...formData, name: e.target.value })}
                    placeholder="e.g. HD Movies"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label htmlFor="profile-desc">Description</Label>
                  <Input
                    id="profile-desc"
                    value={formData.description || ''}
                    onChange={(e) => setFormData({ ...formData, description: e.target.value })}
                    placeholder="Optional description..."
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Matching criteria */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Matching criteria (optional)
              </h3>
              <p className="text-xs text-slate-500">
                Videos matching these criteria will be automatically assigned to this profile
              </p>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Min duration (seconds)</Label>
                  <Input
                    type="number"
                    value={formData.minDuration ?? ''}
                    onChange={(e) => setFormData({ ...formData, minDuration: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 300"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Max duration (seconds)</Label>
                  <Input
                    type="number"
                    value={formData.maxDuration ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxDuration: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 7200"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Min resolution (px height)</Label>
                  <Input
                    type="number"
                    value={formData.minResolution ?? ''}
                    onChange={(e) => setFormData({ ...formData, minResolution: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 720"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Max resolution (px height)</Label>
                  <Input
                    type="number"
                    value={formData.maxResolution ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxResolution: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 1080"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Min size (MB)</Label>
                  <Input
                    type="number"
                    value={formData.minSize ?? ''}
                    onChange={(e) => setFormData({ ...formData, minSize: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 1000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Max size (MB)</Label>
                  <Input
                    type="number"
                    value={formData.maxSize ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxSize: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 10000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              {/* Bitrate bracket & tag filter */}
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Bitrate bracket (min:max kbps)</Label>
                  <Input
                    value={formData.brBracket ?? ''}
                    onChange={(e) => setFormData({ ...formData, brBracket: e.target.value || undefined })}
                    placeholder="e.g. :16000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Tag filter</Label>
                  <Input
                    value={formData.tagFilter ?? ''}
                    onChange={(e) => setFormData({ ...formData, tagFilter: e.target.value || undefined })}
                    placeholder="e.g. +sdr-10,-hdr"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>
            </div>

            {/* Encoder settings */}
            <div className="space-y-4">
              <h3 className="text-sm font-medium text-slate-400 uppercase tracking-wide">
                Encoder settings
              </h3>
              
              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Encoder</Label>
                  <select
                    className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-white"
                    value={formData.encoder ?? ''}
                    onChange={(e) => setFormData({ ...formData, encoder: e.target.value || undefined })}
                  >
                    <option value="">Auto (same as source)</option>
                    {encoderOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>Container</Label>
                  <select
                    className="w-full bg-slate-800 border border-slate-700 rounded-md px-3 py-2 text-white"
                    value={formData.container ?? ''}
                    onChange={(e) => setFormData({ ...formData, container: e.target.value || undefined })}
                  >
                    <option value="">Auto (same as source)</option>
                    {containerOptions.map(opt => (
                      <option key={opt.value} value={opt.value}>{opt.label}</option>
                    ))}
                  </select>
                </div>
                <div>
                  <Label>CQ (quality factor, 10-30)</Label>
                  <Input
                    type="number"
                    min={10}
                    max={30}
                    value={formData.videoCQ ?? ''}
                    onChange={(e) => setFormData({ ...formData, videoCQ: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 25"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Max bitrate (bps)</Label>
                  <Input
                    type="number"
                    value={formData.videoMaxRate ?? ''}
                    onChange={(e) => setFormData({ ...formData, videoMaxRate: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 40000000"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Threads</Label>
                  <Input
                    type="number"
                    min={1}
                    max={32}
                    value={formData.threads ?? ''}
                    onChange={(e) => setFormData({ ...formData, threads: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 8"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Max growth ratio (%)</Label>
                  <Input
                    type="number"
                    value={formData.maxGrowthRatio ?? ''}
                    onChange={(e) => setFormData({ ...formData, maxGrowthRatio: e.target.value ? parseInt(e.target.value) : undefined })}
                    placeholder="e.g. 100"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              {/* Language settings */}
              <div className="grid grid-cols-3 gap-4">
                <div>
                  <Label>Default language</Label>
                  <Input
                    value={formData.defaultLanguage ?? ''}
                    onChange={(e) => setFormData({ ...formData, defaultLanguage: e.target.value || undefined })}
                    placeholder="e.g. fre"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Unknown language</Label>
                  <Input
                    value={formData.unknownLanguage ?? ''}
                    onChange={(e) => setFormData({ ...formData, unknownLanguage: e.target.value || undefined })}
                    placeholder="e.g. und"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Original language</Label>
                  <Input
                    value={formData.originalLanguage ?? ''}
                    onChange={(e) => setFormData({ ...formData, originalLanguage: e.target.value || undefined })}
                    placeholder="e.g. eng"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              <div className="grid grid-cols-2 gap-4">
                <div>
                  <Label>Audio language filter</Label>
                  <Input
                    value={formData.audioFilter ?? ''}
                    onChange={(e) => setFormData({ ...formData, audioFilter: e.target.value || undefined })}
                    placeholder="e.g. fre,eng"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Text language filter</Label>
                  <Input
                    value={formData.textFilter ?? ''}
                    onChange={(e) => setFormData({ ...formData, textFilter: e.target.value || undefined })}
                    placeholder="e.g. fre,eng,jpn"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              {/* Toggles */}
              <div className="grid grid-cols-2 gap-x-6 gap-y-3 pt-2">
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noCrop"
                    checked={formData.noCrop}
                    onCheckedChange={(checked) => setFormData({ ...formData, noCrop: checked })}
                  />
                  <Label htmlFor="profile-noCrop" className="cursor-pointer">No crop</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-forceEncode"
                    checked={formData.forceEncode}
                    onCheckedChange={(checked) => setFormData({ ...formData, forceEncode: checked })}
                  />
                  <Label htmlFor="profile-forceEncode" className="cursor-pointer">Force encode</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noStreamsRename"
                    checked={formData.noStreamsRename}
                    onCheckedChange={(checked) => setFormData({ ...formData, noStreamsRename: checked })}
                  />
                  <Label htmlFor="profile-noStreamsRename" className="cursor-pointer">No streams rename</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-cleanForceFlag"
                    checked={formData.cleanForceFlag}
                    onCheckedChange={(checked) => setFormData({ ...formData, cleanForceFlag: checked })}
                  />
                  <Label htmlFor="profile-cleanForceFlag" className="cursor-pointer">Clean force flag</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noFilterRemux"
                    checked={formData.noFilterRemux}
                    onCheckedChange={(checked) => setFormData({ ...formData, noFilterRemux: checked })}
                  />
                  <Label htmlFor="profile-noFilterRemux" className="cursor-pointer">No filter remux</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noGrowthRemux"
                    checked={formData.noGrowthRemux}
                    onCheckedChange={(checked) => setFormData({ ...formData, noGrowthRemux: checked })}
                  />
                  <Label htmlFor="profile-noGrowthRemux" className="cursor-pointer">No growth remux</Label>
                </div>
                <div className="flex items-center gap-2">
                  <Switch
                    id="profile-noBackup"
                    checked={formData.noBackup}
                    onCheckedChange={(checked) => setFormData({ ...formData, noBackup: checked })}
                  />
                  <Label htmlFor="profile-noBackup" className="cursor-pointer">No backup</Label>
                </div>
              </div>

              {/* Paths */}
              <div className="grid grid-cols-2 gap-4 pt-2">
                <div>
                  <Label>Backup directory</Label>
                  <Input
                    value={formData.backupDir ?? ''}
                    onChange={(e) => setFormData({ ...formData, backupDir: e.target.value || undefined })}
                    placeholder="/mnt/backup"
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div>
                  <Label>Temp directory</Label>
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
              Cancel
            </Button>
            <Button onClick={handleSave} disabled={saving || !formData.name.trim()} className="bg-blue-600 hover:bg-blue-700 text-white">
              <Save className="w-4 h-4 mr-2" />
              {editingProfile ? 'Update' : 'Create'}
            </Button>
          </DialogFooter>
        </DialogContent>
      </Dialog>
    </div>
  );
}