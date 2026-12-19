export interface UpdateState {
  status: 'idle' | 'checking' | 'available' | 'waiting' | 'installing' | 'updated' | 'no_update' | 'throttled' | 'error';
  currentVersion: string;
  availableVersion?: string;
  checkedAt?: number;
  remoteCheckedAt?: number;
  source?: 'cws' | 'github';
  releaseUrl?: string;
  cwsInstall?: boolean;
  cwsUrl?: string;
  cwsPending?: boolean;
  cwsReady?: boolean;
  lastCheckStatus?: 'no_update' | 'throttled' | 'update_available' | 'error';
  dismissedVersion?: string;
  notes?: string;
  error?: string;
}

/** Chrome never updates an extension loaded from a folder: the player has to replace it. */
export const MANUAL_UPDATE_STEPS =
  'Télécharge le ZIP, remplace le contenu de ton dossier KyaraPal-extension, puis clique sur la flèche d’actualisation de KyaraPal dans chrome://extensions. Tes réglages sont conservés.';
