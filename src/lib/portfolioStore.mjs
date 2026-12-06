import fs from "node:fs";
import path from "node:path";
import crypto from "node:crypto";

const DATA_DIR = path.join(process.cwd(), "src", "data");
const EVENTS_PATH = path.join(DATA_DIR, "events.json");
const SONGS_PATH = path.join(DATA_DIR, "songs.json");
const MUSIC_BASE_DIR = path.join(process.cwd(), "public", "music");

const SONG_FOLDERS = [
  { folder: "Tracks", category: "Tracks", playlistKey: "previews" },
  { folder: "Beats", category: "Beats", playlistKey: "beats" },
];

const VALID_EVENT_TYPES = new Set(["main", "support", "b2b"]);

function ensureDataDir() {
  if (!fs.existsSync(DATA_DIR)) {
    fs.mkdirSync(DATA_DIR, { recursive: true });
  }
}

function slugify(value) {
  return String(value || "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "")
    .slice(0, 40);
}

export function normalizeEvent(input, fallbackId) {
  const date = String(input?.date || "").trim();
  const venue = String(input?.venue || "").trim();
  const city = String(input?.city || "").trim();
  const time = String(input?.time || "").trim();
  const rawType = String(input?.type || "main").trim().toLowerCase();
  const type = VALID_EVENT_TYPES.has(rawType) ? rawType : "main";

  if (!/^\d{4}-\d{2}-\d{2}$/.test(date)) {
    throw new Error("Invalid date format (expected YYYY-MM-DD)");
  }
  if (!venue) {
    throw new Error("Venue is required");
  }
  if (!city) {
    throw new Error("City is required");
  }
  if (!time) {
    throw new Error("Time is required");
  }

  const rawId = String(input?.id || fallbackId || "").trim();
  const id =
    rawId ||
    `${date}-${slugify(venue) || "event"}-${crypto.randomBytes(3).toString("hex")}`;

  return {
    id,
    date,
    venue,
    city,
    time,
    type,
    address: String(input?.address || "").trim(),
    websiteUrl: String(input?.websiteUrl || "").trim(),
    mapsUrl: String(input?.mapsUrl || "").trim(),
    ticketUrl: String(input?.ticketUrl || "").trim(),
  };
}

export function getEvents() {
  if (!fs.existsSync(EVENTS_PATH)) {
    return [];
  }
  try {
    const raw = fs.readFileSync(EVENTS_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    if (!Array.isArray(parsed)) return [];
    return parsed
      .map((item, idx) => normalizeEvent(item, `event-${idx + 1}`))
      .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  } catch (err) {
    console.error("Failed to read events.json:", err);
    return [];
  }
}

export function saveEvents(events) {
  ensureDataDir();
  const normalized = events
    .map((ev) => normalizeEvent(ev))
    .sort((a, b) => a.date.localeCompare(b.date) || a.time.localeCompare(b.time));
  fs.writeFileSync(EVENTS_PATH, JSON.stringify(normalized, null, 2) + "\n", "utf-8");
  return normalized;
}

export function upsertEvent(eventInput) {
  const existing = getEvents();
  const normalized = normalizeEvent(eventInput);
  const index = existing.findIndex((ev) => ev.id === normalized.id);
  if (index >= 0) {
    existing[index] = normalized;
  } else {
    existing.push(normalized);
  }
  return saveEvents(existing);
}

export function deleteEvent(id) {
  const existing = getEvents();
  const filtered = existing.filter((ev) => ev.id !== id);
  if (filtered.length === existing.length) {
    throw new Error("Event not found");
  }
  return saveEvents(filtered);
}

function scanMusicDisk() {
  const discovered = [];
  for (const { folder, category, playlistKey } of SONG_FOLDERS) {
    const folderPath = path.join(MUSIC_BASE_DIR, folder);
    if (!fs.existsSync(folderPath)) continue;
    try {
      const files = fs
        .readdirSync(folderPath)
        .filter((file) => file.toLowerCase().endsWith(".mp3"))
        .sort((a, b) => a.localeCompare(b));

      for (const file of files) {
        const title = path.parse(file).name;
        discovered.push({
          src: `/music/${folder}/${file}`,
          category,
          playlistKey,
          filename: file,
          defaultTitle: title,
        });
      }
    } catch (err) {
      console.error(`Failed to read music folder ${folderPath}:`, err);
    }
  }
  return discovered;
}

function readSavedSongsMap() {
  const map = new Map();
  if (!fs.existsSync(SONGS_PATH)) {
    return map;
  }
  try {
    const raw = fs.readFileSync(SONGS_PATH, "utf-8");
    const parsed = JSON.parse(raw);
    const list = Array.isArray(parsed?.songs) ? parsed.songs : [];
    for (const item of list) {
      if (item && typeof item.src === "string") {
        map.set(item.src, item);
      }
    }
  } catch (err) {
    console.error("Failed to read songs.json:", err);
  }
  return map;
}

export function getSongs() {
  const diskTracks = scanMusicDisk();
  const savedMap = readSavedSongsMap();

  return diskTracks.map((disk, index) => {
    const saved = savedMap.get(disk.src);
    return {
      id: `${disk.category}-${index + 1}`,
      src: disk.src,
      category: disk.category,
      filename: disk.filename,
      title: String(saved?.title || disk.defaultTitle).trim() || disk.defaultTitle,
      artist: String(saved?.artist || "Shhte").trim() || "Shhte",
      enabled: typeof saved?.enabled === "boolean" ? saved.enabled : true,
    };
  });
}

export function saveSongs(songsInput) {
  ensureDataDir();
  const diskTracks = scanMusicDisk();
  const incomingMap = new Map();
  if (Array.isArray(songsInput)) {
    for (const item of songsInput) {
      if (item && typeof item.src === "string") {
        incomingMap.set(item.src, item);
      }
    }
  }

  const savedMap = readSavedSongsMap();
  const normalized = diskTracks.map((disk) => {
    const incoming = incomingMap.get(disk.src) || savedMap.get(disk.src);
    return {
      src: disk.src,
      category: disk.category,
      title:
        String(incoming?.title || disk.defaultTitle).trim() || disk.defaultTitle,
      artist: String(incoming?.artist || "Shhte").trim() || "Shhte",
      enabled:
        typeof incoming?.enabled === "boolean" ? incoming.enabled : true,
    };
  });

  fs.writeFileSync(
    SONGS_PATH,
    JSON.stringify({ songs: normalized }, null, 2) + "\n",
    "utf-8",
  );
  return getSongs();
}

export function getEnabledPlaylists() {
  const allSongs = getSongs().filter((song) => song.enabled);
  const previews = allSongs
    .filter((song) => song.category === "Tracks")
    .map((song, idx) => ({
      id: `Tracks-${idx + 1}`,
      title: song.title,
      artist: song.artist,
      src: song.src,
    }));

  const beats = allSongs
    .filter((song) => song.category === "Beats")
    .map((song, idx) => ({
      id: `Beats-${idx + 1}`,
      title: song.title,
      artist: song.artist,
      src: song.src,
    }));

  return { previews, beats };
}

