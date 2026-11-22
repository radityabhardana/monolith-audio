import { Capacitor, registerPlugin } from '@capacitor/core';
import { App as CapApp } from '@capacitor/app';
import { StatusBar, Style } from '@capacitor/status-bar';
import { AudioFormat, Playlist, Track } from '../types/music';

export interface NativeAudioItem {
  id: string;
  title: string;
  artist: string;
  album: string;
  durationSec: number;
  path: string;
  folderName: string;
  coverDataUrl?: string | null;
  bitrateLabel?: string;
}

interface DeviceAudioPlugin {
  scanMusic(options: { requestPermission: boolean }): Promise<{
    granted: boolean;
    items: NativeAudioItem[];
  }>;
  setPlaybackState(options: {
    playing: boolean;
    title?: string;
    artist?: string;
  }): Promise<void>;
}

const DeviceAudio = registerPlugin<DeviceAudioPlugin>('DeviceAudio');

export function isNativeAndroid(): boolean {
  try {
    return Capacitor.isNativePlatform() && Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
}

function detectAudioFormat(filePath: string): AudioFormat {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.flac')) return 'FLAC';
  if (lower.endsWith('.wav')) return 'WAV';
  if (lower.endsWith('.ogg')) return 'OGG';
  if (lower.endsWith('.m4a')) return 'M4A';
  if (lower.endsWith('.aac')) return 'AAC';
  if (lower.endsWith('.opus')) return 'OPUS';
  return 'MP3';
}

export async function scanDeviceAudio(requestIfNeeded: boolean): Promise<{
  granted: boolean;
  tracks: Track[];
  folderPlaylists: Playlist[];
}> {
  if (!isNativeAndroid()) {
    return { granted: false, tracks: [], folderPlaylists: [] };
  }
  try {
    const res = await DeviceAudio.scanMusic({ requestPermission: requestIfNeeded });
    const items = Array.isArray(res?.items) ? res.items : [];
    const now = Date.now();
    const byFolder = new Map<string, string[]>();

    const tracks: Track[] = items.map((item, idx) => {
      const key = `android::${item.id}`;
      const folder = (item.folderName || 'Music').trim();
      const existingKeys = byFolder.get(folder) ?? [];
      existingKeys.push(key);
      byFolder.set(folder, existingKeys);

      return {
        id: `android-${item.id}`,
        key,
        title: item.title || 'Unknown Track',
        artist: item.artist || 'Unknown Artist',
        album: item.album || 'Device Audio',
        duration: Math.max(0, Number(item.durationSec) || 0),
        fileUrl: Capacitor.convertFileSrc(item.path),
        coverUrl: item.coverDataUrl || null,
        accentColor: [212, 212, 216],
        format: detectAudioFormat(item.path),
        bitrate: item.bitrateLabel || 'LOCAL',
        lyrics: [],
        liked: false,
        addedAt: now - idx,
        fileName: item.path.split(/[/\\]/).pop() || item.title,
      };
    });

    const folderPlaylists: Playlist[] = Array.from(byFolder.entries())
      .filter(([, keys]) => keys.length > 0)
      .map(([name, trackKeys], idx) => ({
        id: `pl-android-folder-${name.toLowerCase().replace(/[^a-z0-9]+/g, '-')}`,
        name,
        trackKeys,
        createdAt: now + idx,
      }));

    return {
      granted: Boolean(res?.granted),
      tracks,
      folderPlaylists,
    };
  } catch {
    return { granted: false, tracks: [], folderPlaylists: [] };
  }
}

export async function initAndroidSystemUI(): Promise<void> {
  if (!isNativeAndroid()) return;
  try {
    await StatusBar.setStyle({ style: Style.Dark });
    await StatusBar.setBackgroundColor({ color: '#09090b' });
    await StatusBar.setOverlaysWebView({ overlay: false });
  } catch {
    // Ignore on emulators/devices without StatusBar support
  }
}

export function updateNativeAudioState(
  playing: boolean,
  title?: string,
  artist?: string
): void {
  if (!isNativeAndroid()) return;
  void DeviceAudio.setPlaybackState({ playing, title, artist }).catch(() => {});
}

export function registerAndroidBackButton(handler: () => boolean): () => void {
  if (!isNativeAndroid()) return () => {};
  let removed = false;
  const listenerPromise = CapApp.addListener('backButton', () => {
    const handled = handler();
    if (!handled) {
      void CapApp.minimizeApp();
    }
  });
  return () => {
    if (removed) return;
    removed = true;
    void listenerPromise.then((handle) => handle.remove()).catch(() => {});
  };
}
