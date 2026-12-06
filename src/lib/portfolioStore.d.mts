export interface EventItem {
  id: string;
  date: string;
  venue: string;
  city: string;
  time: string;
  type: "main" | "support" | "b2b";
  address?: string;
  websiteUrl?: string;
  mapsUrl?: string;
  ticketUrl?: string;
}

export interface SongItem {
  id: string;
  src: string;
  category: "Tracks" | "Beats";
  filename: string;
  title: string;
  artist: string;
  enabled: boolean;
}

export interface PlayerTrack {
  id: string;
  title: string;
  artist: string;
  src: string;
}

export interface PlaylistsData {
  previews: PlayerTrack[];
  beats: PlayerTrack[];
}

export function normalizeEvent(
  input: Partial<EventItem>,
  fallbackId?: string,
): EventItem;
export function getEvents(): EventItem[];
export function saveEvents(events: Partial<EventItem>[]): EventItem[];
export function upsertEvent(eventInput: Partial<EventItem>): EventItem[];
export function deleteEvent(id: string): EventItem[];
export function getSongs(): SongItem[];
export function saveSongs(songsInput: Partial<SongItem>[]): SongItem[];
export function getEnabledPlaylists(): PlaylistsData;
