import { useState, useEffect, useRef } from 'react';
import {
  Settings,
  Cpu,
  Clock,
  Moon,
  Save,
  RotateCcw,
  Info,
} from 'lucide-react';
import { Card, CardContent, CardHeader, CardTitle, CardDescription } from '@/components/ui/card';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Switch } from '@/components/ui/switch';
import { Badge } from '@/components/ui/badge';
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
          <h2 className="text-2xl font-bold text-white">Paramètres généraux</h2>
          <p className="text-slate-400 mt-1">
            Configurer le comportement du moteur de compression et la planification
          </p>
        </div>
        <div className="flex items-center gap-2">
          {hasChanges && (
            <Button variant="outline" onClick={handleReset} className="gap-2 border-slate-700 hover:bg-slate-800">
              <RotateCcw className="w-4 h-4" />
              Réinitialiser
            </Button>
          )}
          <Button
            onClick={handleSave}
            disabled={saving || isLoading || !hasChanges}
            className="gap-2 bg-blue-600 hover:bg-blue-700 text-white"
          >
            <Save className="w-4 h-4" />
            {saving ? 'Enregistrement...' : 'Enregistrer'}
          </Button>
        </div>
      </div>

      {/* Status bar */}
      {saveSuccess && (
        <div className="flex items-center gap-2 bg-green-500/10 border border-green-500/20 text-green-400 px-4 py-3 rounded-lg">
          <Settings className="w-5 h-5 shrink-0" />
          <span className="text-sm">Paramètres enregistrés avec succès</span>
        </div>
      )}
      {saveError && (
        <div className="flex items-center gap-2 bg-red-500/10 border border-red-500/20 text-red-400 px-4 py-3 rounded-lg">
          <Info className="w-5 h-5 shrink-0" />
          <span className="text-sm">{saveError}</span>
        </div>
      )}

      {/* Concurrency Card */}
      <Card className="bg-slate-900 border-slate-800">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-blue-500 to-cyan-600 rounded-lg flex items-center justify-center">
              <Cpu className="w-5 h-5 text-white" />
            </div>
            <div>
              <CardTitle className="text-white text-lg">Concurrence</CardTitle>
              <CardDescription className="text-slate-400">
                Contrôler le nombre de jobs d'encodage exécutés en parallèle
              </CardDescription>
            </div>
          </div>
        </CardHeader>
        <CardContent className="space-y-4">
          <div className="space-y-2">
            <Label htmlFor="maxConcurrentJobs" className="text-slate-300">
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
                className="bg-slate-800 border-slate-700 w-32"
              />
              <span className="text-sm text-slate-500">
                processus d'encodage simultanés
              </span>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Des valeurs plus élevées consomment plus de ressources GPU/CPU. Recommandé : 1 pour un GPU unique, 2-3 pour une configuration multi-GPU.
            </p>
          </div>

          <div className="space-y-2 pt-2 border-t border-slate-800">
            <Label htmlFor="maxJobsPerHour" className="text-slate-300">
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
                className="bg-slate-800 border-slate-700 w-32"
              />
              <Badge variant="secondary" className="bg-slate-800 text-slate-400">
                {maxJobsPerHour === '0' ? 'Illimité' : `${maxJobsPerHour}/h`}
              </Badge>
            </div>
            <p className="text-xs text-slate-500 mt-1">
              Limitation du débit d'encodage. Mettre à 0 pour illimité.
            </p>
          </div>
        </CardContent>
      </Card>

      {/* Schedule Window Card */}
      <Card className="bg-slate-900 border-slate-800">
        <CardHeader>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 bg-gradient-to-br from-purple-500 to-indigo-600 rounded-lg flex items-center justify-center">
              <Moon className="w-5 h-5 text-white" />
            </div>
            <div>
              <CardTitle className="text-white text-lg">Fenêtre de planification</CardTitle>
              <CardDescription className="text-slate-400">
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
            <Label htmlFor="schedule-enabled" className="cursor-pointer text-slate-300">
              Activer la fenêtre d'encodage planifiée
            </Label>
          </div>

          {scheduleWindow.enabled && (
            <div className="space-y-4 pt-2">
              <div className="grid grid-cols-2 gap-4">
                <div className="space-y-2">
                  <Label htmlFor="startTime" className="text-slate-300">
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
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
                <div className="space-y-2">
                  <Label htmlFor="endTime" className="text-slate-300">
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
                    className="bg-slate-800 border-slate-700"
                  />
                </div>
              </div>

              <div className="bg-slate-800/50 rounded-lg p-3 flex items-start gap-2">
                <Clock className="w-4 h-4 text-purple-400 mt-0.5 shrink-0" />
                <p className="text-xs text-slate-400">
                  Les jobs d'encodage ne seront traités qu'entre <span className="text-purple-300 font-medium">{scheduleWindow.startTime}</span> et <span className="text-purple-300 font-medium">{scheduleWindow.endTime}</span>.
                  Les jobs en file hors de cette fenêtre attendront la prochaine période active.
                  {scheduleWindow.startTime > scheduleWindow.endTime && (
                    <span className="block mt-1 text-purple-400">
                      ↳ Fenêtre nocturne détectée (chevauche minuit)
                    </span>
                  )}
                </p>
              </div>
            </div>
          )}

          {!scheduleWindow.enabled && (
            <div className="bg-slate-800/50 rounded-lg p-3 flex items-start gap-2">
              <Clock className="w-4 h-4 text-slate-500 mt-0.5 shrink-0" />
              <p className="text-xs text-slate-500">
                L'encodage s'exécutera à tout moment lorsque des jobs sont en file. Activez la fenêtre de planification pour restreindre le traitement à des heures spécifiques.
              </p>
            </div>
          )}
        </CardContent>
      </Card>

      {/* Info Card */}
      <Card className="bg-slate-900/50 border-slate-800/50">
        <CardContent className="py-4 flex items-start gap-3">
          <Info className="w-5 h-5 text-slate-500 mt-0.5 shrink-0" />
          <p className="text-sm text-slate-500">
            Les paramètres sont appliqués en temps réel. Les changements de concurrence prennent effet au prochain job d'encodage.
            La fenêtre de planification est appliquée par le worker — les jobs en attente seront mis en pause en dehors de la fenêtre active.
          </p>
        </CardContent>
      </Card>
    </div>
  );
}