import type { PlatformState } from '../domain/entities.ts';
import { LocalStorageRepository } from '../infrastructure/repository.ts';

export const platformRepository = new LocalStorageRepository();

export function loadPlatformState(): PlatformState {
  return platformRepository.load();
}

export function savePlatformState(state: PlatformState): void {
  platformRepository.save(state);
}

export function resetPlatformState(): PlatformState {
  return platformRepository.reset();
}

export function downloadTextFile(filename: string, content: string, mimeType = 'text/csv;charset=utf-8'): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  document.body.removeChild(a);
  URL.revokeObjectURL(url);
}
