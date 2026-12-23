import { useState, useEffect, useRef } from 'react';
import {
  Settings,
  Cpu,
  Clock,
  Moon,
  Save,
  RotateCcw,
  Info,
  Trash2,
} from '@/components/icons';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
import { api, getErrorMessage } from '@/lib/api';
import { toast } from '@/lib/toast';
import { confirmAction } from '@/lib/modal';
import type { GlobalSettings, ScheduleWindow } from '@/types';

interface SettingsProps {
  settings: GlobalSettings | null;
  onUpdate: (updates: Partial<GlobalSettings>) => Promise<GlobalSettings>;
}

const DEFAULT_SCHEDULE_WINDOW: ScheduleWindow = {
  enabled: false,
  startTime: '22:00',
  endTime: '08:00',
};

/** Utility: safely parse a numeric string, returning null if invalid/NaN */
function parseNumericInput(value: string, min: number, max: number): number | null {
  const num = parseInt(value, 10);
  if (isNaN(num) || num < min || num > max) return null;
  return num;
}

export function SettingsPage({ settings, onUpdate }: SettingsProps) {
  const [maxConcurrentJobs, setMaxConcurrentJobs] = useState<string>('1');
  const [maxJobsPerHour, setMaxJobsPerHour] = useState<string>('0');
  const [scheduleWindow, setScheduleWindow] = useState<ScheduleWindow>({ ...DEFAULT_SCHEDULE_WINDOW });
  const [saving, setSaving] = useState(false);
  const [saveError, setSaveError] = useState<string | null>(null);
  const [saveSuccess, setSaveSuccess] = useState(false);
  const [hasChanges, setHasChanges] = useState(false);
  const [resetting, setResetting] = useState(false);
  const [clearingBackup, setClearingBackup] = useState(false);
  const saveSuccessTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);

  // Sync local state from props
  useEffect(() => {
    if (settings) {
      setMaxConcurrentJobs(String(settings.maxConcurrentJobs));
      setMaxJobsPerHour(String(settings.maxJobsPerHour));
      setScheduleWindow(settings.scheduleWindow || { ...DEFAULT_SCHEDULE_WINDOW });
      setHasChanges(false);
    }
  }, [settings]);

  // Clean up timer on unmount
  useEffect(() => {
    return () => {
      if (saveSuccessTimerRef.current) clearTimeout(saveSuccessTimerRef.current);
    };
  }, []);

  const markChanged = () => {
    if (!hasChanges) setHasChanges(true);
    setSaveSuccess(false);
    setSaveError(null);
  };

  const handleSave = async () => {
    const jobs = parseNumericInput(maxConcurrentJobs, 1, 16);
    const rate = parseNumericInput(maxJobsPerHour, 0, 99999);
    if (jobs === null) {
      setSaveError('Le nombre de jobs simultanés doit être entre 1 et 16');
      return;
    }
    if (rate === null) {
      setSaveError('Le nombre de jobs par heure doit être 0 ou plus');
      return;
    }
    if (scheduleWindow.enabled && scheduleWindow.startTime === scheduleWindow.endTime) {
      setSaveError('L\'heure de début et de fin ne peuvent pas être identiques');
      return;
    }
    setSaving(true);
    setSaveError(null);
    setSaveSuccess(false);
    try {
      await onUpdate({
        maxConcurrentJobs: jobs,
        maxJobsPerHour: rate,
        scheduleWindow,
      });
      setHasChanges(false);
      setSaveSuccess(true);
      if (saveSuccessTimerRef.current) clearTimeout(saveSuccessTimerRef.current);
      saveSuccessTimerRef.current = setTimeout(() => setSaveSuccess(false), 3000);
    } catch (err) {
      const message = err instanceof Error ? err.message : 'Échec de la sauvegarde des paramètres';
      setSaveError(message);
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    if (settings) {
      setMaxConcurrentJobs(String(settings.maxConcurrentJobs));
      setMaxJobsPerHour(String(settings.maxJobsPerHour));
      setScheduleWindow(settings.scheduleWindow || { ...DEFAULT_SCHEDULE_WINDOW });
      setHasChanges(false);
      setSaveError(null);
      setSaveSuccess(false);
    }
  };

  const isLoading = !settings;

  return (
    <div className="space-y-6 max-w-3xl">
      {/* Header */}
      <div className="flex items-center justify-between">
        <div>
          <h2 className="text-2xl font-bold text-app-text">Paramètres généraux</h2>
          <p className="text-app-text-muted mt-1">
            Configurer le comportement du moteur de compression et la planification
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasChanges && (
            <Button variant="outline" onClick={handleReset} className="gap-2 border-app-border-light hover:bg-muted">
              <RotateCcw className="w-4 h-4" />
              Réinitialiser
            </Button>
          )}
          <Button
            onClick={handleSave}
            disabled={saving || isLoading || !hasChanges}
            className="gap-2 bg-primary hover:bg-primary text-app-text"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Enregistrement...' : 'Enregistrer'}
          </Button>
        </div>
      </div>

      {/* Status bar */}
      {saveSuccess && (
        <div className="flex items-center gap-2 bg-app-success/10 border border-app-success/20 text-app-success px-4 py-3 rounded-lg">
          <Settings className="w-5 h-5 shrink-0" />
          <span className="text-sm">Paramètres enregistrés avec succès</span>
        </div>
      )}
      {saveError && (
        <div className="flex items-center gap-2 bg-app-error/10 border border-app-error/20 text-app-error px-4 py-3 rounded-lg">
          <Info className="w-5 h-5 shrink-0" />
          <span className="text-sm">{saveError}</span>
        </div>
      )}

      {/* Concurrency Card */}
      <Card className="bg-app-surface border-app-border">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-primary to-primary/70 rounded-lg flex items-center justify-center">
              <Cpu className="w-5 h-5 text-app-text" />
            </div>
            <div>
              <CardTitle className="text-app-text text-lg">Concurrence</CardTitle>
              <CardDescription className="text-app-text-muted">
                Contrôler le nombre de jobs d'encodage exécutés en parallèle
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="maxConcurrentJobs" className="text-app-text-secondary">
              Jobs simultanés maximum
            </Label>
            <div className="flex items-center gap-3">
              <Input
                id="maxConcurrentJobs"
                type="number"
                min={1}
                max={16}
                value={maxConcurrentJobs}
                onChange={(e) => {
                  setMaxConcurrentJobs(e.target.value);
                  markChanged();
                }}
                className="bg-muted border-app-border-light w-32"
              />
              <span className="text-sm text-app-text-muted/80">
                processus d'encodage simultanés
              </span>
            </div>
            <p className="text-xs text-app-text-muted/80 mt-1">
              Des valeurs plus élevées consomment plus de ressources GPU/CPU. Recommandé : 1 pour un GPU unique, 2-3 pour une configuration multi-GPU.
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-app-border">
            <Label htmlFor="maxJobsPerHour" className="text-app-text-secondary">
              Jobs maximum par heure
            </Label>
            <div className="flex items-center gap-3">
              <Input
                id="maxJobsPerHour"
                type="number"
                min={0}
                max={1000}
                value={maxJobsPerHour}
                onChange={(e) => {
                  setMaxJobsPerHour(e.target.value);
                  markChanged();
                }}
                className="bg-muted border-app-border-light w-32"
              />
              <Badge variant="secondary" className="bg-muted text-app-text-muted">
                {maxJobsPerHour === '0' ? 'Illimité' : `${maxJobsPerHour}/h`}
              </Badge>
            </div>
            <p className="text-xs text-app-text-muted/80 mt-1">
              Limitation du débit d'encodage. Mettre à 0 pour illimité.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Schedule Window Card */}
      <Card className="bg-app-surface border-app-border">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-app-purple to-app-purple/70 rounded-lg flex items-center justify-center">
              <Moon className="w-5 h-5 text-app-text" />
            </div>
            <div>
              <CardTitle className="text-app-text text-lg">Fenêtre de planification</CardTitle>
              <CardDescription className="text-app-text-muted">
                Restreindre l'encodage à une plage horaire (ex : la nuit)
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="flex items-center gap-3">
            <Switch
              id="schedule-enabled"
              checked={scheduleWindow.enabled}
              onCheckedChange={(checked) => {
                setScheduleWindow({ ...scheduleWindow, enabled: checked });
                markChanged();
              }}
            />
            <Label htmlFor="schedule-enabled" className="cursor-pointer text-app-text-secondary">
              Activer la fenêtre d'encodage planifiée
            </Label>
          </div>

          {scheduleWindow.enabled && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="startTime" className="text-app-text-secondary">
                    Heure de début
                  </Label>
                  <Input
                    id="startTime"
                    type="time"
                    value={scheduleWindow.startTime}
                    onChange={(e) => {
                      setScheduleWindow({ ...scheduleWindow, startTime: e.target.value });
                      markChanged();
                    }}
                    className="bg-muted border-app-border-light"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="endTime" className="text-app-text-secondary">
                    Heure de fin
                  </Label>
                  <Input
                    id="endTime"
                    type="time"
                    value={scheduleWindow.endTime}
                    onChange={(e) => {
                      setScheduleWindow({ ...scheduleWindow, endTime: e.target.value });
                      markChanged();
                    }}
                    className="bg-muted border-app-border-light"
                  />
                </div>
              </div>

              <div className="bg-muted/50 rounded-lg p-3 flex items-start gap-2">
                <Clock className="w-4 h-4 text-app-purple mt-0.5 shrink-0" />
                <p className="text-xs text-app-text-muted">
                  Les jobs d'encodage ne seront traités qu'entre <span className="text-app-purple/80 font-medium">{scheduleWindow.startTime}</span> et <span className="text-app-purple/80 font-medium">{scheduleWindow.endTime}</span>.
                  Les jobs en file hors de cette fenêtre attendront la prochaine période active.
                  {scheduleWindow.startTime > scheduleWindow.endTime && (
                    <span className="block mt-1 text-app-purple">
                      ↳ Fenêtre nocturne détectée (chevauche minuit)
                    </span>
                  )}
                </p>
              </div>
            </div>
          )}

          {!scheduleWindow.enabled && (
            <div className="bg-muted/50 rounded-lg p-3 flex items-start gap-2">
              <Clock className="w-4 h-4 text-app-text-muted/80 mt-0.5 shrink-0" />
              <p className="text-xs text-app-text-muted/80">
                L'encodage s'exécutera à tout moment lorsque des jobs sont en file. Activez la fenêtre de planification pour restreindre le traitement à des heures spécifiques.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Maintenance / Reset Card */}
      <Card className="bg-app-surface border-app-error/40">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-app-error to-app-error/70 rounded-lg flex items-center justify-center">
              <Trash2 className="w-5 h-5 text-app-text" />
            </div>
            <div>
              <CardTitle className="text-app-text text-lg">Maintenance</CardTitle>
              <CardDescription className="text-app-text-muted">
                Repartir sur des données propres après des essais
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-3">
          <p className="text-xs text-app-text-muted">
            Supprime <strong className="text-app-text-secondary">toutes les vidéos scannées</strong>, l’historique des compressions et des erreurs,
            et vide les files de jobs (scan + encodage). Les bibliothèques, les profils et les paramètres sont conservés.
            Refusé si un encodage ou un scan est en cours.
          </p>
          <Button
            variant="outline"
            disabled={resetting}
            onClick={async () => {
              const ok = await confirmAction({
                title: 'Réinitialiser les données vidéos',
                description: 'Vidéos, historiques et files de jobs seront supprimés. Bibliothèques, profils et paramètres sont conservés. Continuer ?',
                confirmLabel: 'Réinitialiser',
                danger: true,
              });
              if (!ok) return;
              setResetting(true);
              try {
                const res = await api.post<{ deleted: { videos: number; compressions: number; errors: number } }>('/api/admin/reset');
                toast.success(`Réinitialisé : ${res.deleted.videos} vidéo(s), ${res.deleted.compressions} compression(s), ${res.deleted.errors} erreur(s) supprimées`);
              } catch (err) {
                toast.error(getErrorMessage(err, 'Échec de la réinitialisation'));
              } finally {
                setResetting(false);
              }
            }}
            className="gap-2 border-app-error/50 text-app-error hover:bg-app-error/10"
          >
            <RotateCcw className="w-4 h-4" />
            {resetting ? 'Réinitialisation…' : 'Réinitialiser les données vidéos'}
          </Button>

          <div className="pt-2 border-t border-app-border/60">
            <p className="text-xs text-app-text-muted mb-2">
              Supprime le contenu du dossier de backup de Pouille (<code className="text-app-text-secondary">/mnt/backup</code> et d'éventuels <code className="text-app-text-secondary">backupDir</code> sous <code className="text-app-text-secondary">/mnt/</code>) : sauvegardes des originaux et logs.
              Les originaux sauvegardés ne seront plus restaurables. Refusé si un encodage est en cours.
            </p>
            <Button
              variant="outline"
              disabled={clearingBackup}
              onClick={async () => {
                const ok = await confirmAction({
                  title: 'Vider le backup Pouille ?',
                  description: 'Supprime définitivement tout le contenu de /mnt/backup dans le conteneur Pouille (originaux sauvegardés + logs). Continuer ?',
                  confirmLabel: 'Vider le backup',
                  danger: true,
                });
                if (!ok) return;
                setClearingBackup(true);
                try {
                  const res = await api.post<{ deleted: number; dirs: string[] }>('/api/admin/clear-backup');
                  toast.success(`Backup vidé : ${res.deleted} élément(s) supprimé(s) (${res.dirs.join(', ')})`);
                } catch (err) {
                  toast.error(getErrorMessage(err, 'Échec du vidage du backup'));
                } finally {
                  setClearingBackup(false);
                }
              }}
              className="gap-2 border-app-border-light"
            >
              <Trash2 className="w-4 h-4" />
              {clearingBackup ? 'Vidage du backup…' : 'Vider le backup Pouille'}
            </Button>
          </div>
        </CardContent>
      </Card>

      {/* Info Card */}
      <Card className="bg-app-surface/50 border-app-border/50">
        <CardContent className="py-4 flex items-start gap-3">
          <Info className="w-5 h-5 text-app-text-muted/80 mt-0.5 shrink-0" />
          <p className="text-sm text-app-text-muted/80">
            Les paramètres sont appliqués en temps réel. Les changements de concurrence prennent effet au prochain job d'encodage.
            La fenêtre de planification est appliquée par le worker — les jobs en attente seront mis en pause en dehors de la fenêtre active.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}