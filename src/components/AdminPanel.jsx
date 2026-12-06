import React, { useState, useEffect, useRef, useMemo } from "react";

const EMPTY_EVENT = {
  id: "",
  date: "",
  venue: "",
  city: "",
  time: "23:00",
  type: "main",
  address: "",
  websiteUrl: "",
  mapsUrl: "",
  ticketUrl: "",
};

const TYPE_OPTIONS = [
  { value: "main", label: "Main", color: "#8f00ff" },
  { value: "b2b", label: "B2B", color: "#a855f7" },
  { value: "support", label: "Support", color: "#f5a623" },
];

function getTodayIso() {
  const now = new Date();
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

function formatEventDate(dateStr) {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(dateStr)) return { day: "--", month: "---", weekday: "---", year: "" };
  const [y, m, d] = dateStr.split("-").map(Number);
  const dt = new Date(y, m - 1, d);
  return {
    day: String(d).padStart(2, "0"),
    month: dt.toLocaleDateString("it-IT", { month: "short" }).toUpperCase(),
    weekday: dt.toLocaleDateString("it-IT", { weekday: "short" }).toUpperCase(),
    year: String(y),
  };
}

export default function AdminPanel({ initialEvents = [], initialSongs = [] }) {
  const [activeSection, setActiveSection] = useState("events");
  const [events, setEvents] = useState(initialEvents);
  const [songs, setSongs] = useState(initialSongs);
  const [apiWritable, setApiWritable] = useState(null); // null = checking, true = writable, false = read-only
  const [statusBanner, setStatusBanner] = useState(null);
  const [isSaving, setIsSaving] = useState(false);

  // Events state
  const [eventFilter, setEventFilter] = useState("all"); // all | upcoming | past
  const [eventTypeFilter, setEventTypeFilter] = useState("all"); // all | main | b2b | support
  const [eventCityFilter, setEventCityFilter] = useState("all");
  const [eventMonthFilter, setEventMonthFilter] = useState("all");
  const [eventSortOrder, setEventSortOrder] = useState("newest"); // newest (più recenti) | oldest (meno recenti)
  const [eventSearch, setEventSearch] = useState("");
  const [editingEvent, setEditingEvent] = useState(null); // null = form closed, object = form open
  const [confirmDeleteId, setConfirmDeleteId] = useState(null);

  // Songs state
  const [songFilter, setSongFilter] = useState("all"); // all | Tracks | Beats
  const [songSearch, setSongSearch] = useState("");
  const [playingSrc, setPlayingSrc] = useState(null);
  const [editingSongSrc, setEditingSongSrc] = useState(null);
  const [songDraft, setSongDraft] = useState({ title: "", artist: "" });

  const audioRef = useRef(null);
  const todayIso = useMemo(() => getTodayIso(), []);

  const notify = (type, text) => {
    setStatusBanner({ type, text, id: Date.now() });
  };

  useEffect(() => {
    if (!statusBanner) return;
    const timer = setTimeout(() => setStatusBanner(null), 4000);
    return () => clearTimeout(timer);
  }, [statusBanner]);

  // Check local dev API availability & load latest disk state
  useEffect(() => {
    let active = true;
    fetch("/api/admin/state")
      .then(async (res) => {
        if (!res.ok) throw new Error("API unavailable");
        const contentType = res.headers.get("content-type") || "";
        if (!contentType.includes("application/json")) {
          throw new Error("Non-JSON response");
        }
        return res.json();
      })
      .then((data) => {
        if (!active) return;
        setApiWritable(Boolean(data?.writable));
        if (Array.isArray(data?.events)) setEvents(data.events);
        if (Array.isArray(data?.songs)) setSongs(data.songs);
      })
      .catch(() => {
        if (!active) return;
        setApiWritable(false);
      });

    return () => {
      active = false;
    };
  }, []);

  // Audio preview cleanup
  useEffect(() => {
    audioRef.current = new Audio();
    const onEnded = () => setPlayingSrc(null);
    audioRef.current.addEventListener("ended", onEnded);
    return () => {
      if (audioRef.current) {
        audioRef.current.pause();
        audioRef.current.removeEventListener("ended", onEnded);
      }
    };
  }, []);

  const toggleAudioPreview = (src) => {
    if (!audioRef.current) return;
    if (playingSrc === src) {
      audioRef.current.pause();
      setPlayingSrc(null);
    } else {
      audioRef.current.src = src;
      audioRef.current.play().catch(() => setPlayingSrc(null));
      setPlayingSrc(src);
    }
  };

  // ── Song Actions ──
  const persistSongs = async (nextSongs, successMsg) => {
    if (apiWritable === false) {
      notify("error", "Modalità sola lettura: avvia 'npm run dev' per salvare le modifiche.");
      return false;
    }
    const previous = songs;
    setSongs(nextSongs);
    setIsSaving(true);
    try {
      const res = await fetch("/api/admin/songs", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ songs: nextSongs }),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Errore salvataggio canzoni");
      if (Array.isArray(data?.songs)) setSongs(data.songs);
      if (successMsg) notify("success", successMsg);
      return true;
    } catch (err) {
      setSongs(previous);
      notify("error", err instanceof Error ? err.message : "Errore di rete");
      return false;
    } finally {
      setIsSaving(false);
    }
  };

  const handleToggleSong = (src) => {
    const target = songs.find((s) => s.src === src);
    if (!target) return;
    const nextEnabled = !target.enabled;
    const nextSongs = songs.map((s) =>
      s.src === src ? { ...s, enabled: nextEnabled } : s,
    );
    persistSongs(
      nextSongs,
      `${target.title} ${nextEnabled ? "abilitata" : "disabilitata"}`,
    );
  };

  const handleBulkToggleSongs = (enableAll) => {
    const visibleSrcs = new Set(filteredSongs.map((s) => s.src));
    if (visibleSrcs.size === 0) return;
    const nextSongs = songs.map((s) =>
      visibleSrcs.has(s.src) ? { ...s, enabled: enableAll } : s,
    );
    persistSongs(
      nextSongs,
      enableAll
        ? `Abilitate ${visibleSrcs.size} tracce`
        : `Disabilitate ${visibleSrcs.size} tracce`,
    );
  };

  const startEditSong = (song) => {
    setEditingSongSrc(song.src);
    setSongDraft({ title: song.title, artist: song.artist });
  };

  const saveSongMetadata = async (src) => {
    const nextSongs = songs.map((s) =>
      s.src === src
        ? {
            ...s,
            title: songDraft.title.trim() || s.title,
            artist: songDraft.artist.trim() || "Shhte",
          }
        : s,
    );
    const ok = await persistSongs(nextSongs, "Dettagli traccia aggiornati");
    if (ok) setEditingSongSrc(null);
  };

  // ── Event Actions ──
  const openNewEventForm = () => {
    setEditingEvent({ ...EMPTY_EVENT, date: todayIso });
    setConfirmDeleteId(null);
  };

  const openEditEventForm = (ev) => {
    setEditingEvent({ ...ev });
    setConfirmDeleteId(null);
  };

  const openDuplicateEventForm = (ev) => {
    setEditingEvent({ ...ev, id: "", date: todayIso });
    setConfirmDeleteId(null);
  };

  const handleSaveEvent = async (e) => {
    e.preventDefault();
    if (!editingEvent) return;
    if (apiWritable === false) {
      notify("error", "Modalità sola lettura: avvia 'npm run dev' per salvare le modifiche.");
      return;
    }

    setIsSaving(true);
    const isEdit = Boolean(editingEvent.id);
    try {
      const res = await fetch("/api/admin/events", {
        method: isEdit ? "PUT" : "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(editingEvent),
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Errore salvataggio evento");
      if (Array.isArray(data?.events)) setEvents(data.events);
      setEditingEvent(null);
      notify("success", isEdit ? "Evento aggiornato" : "Nuovo evento aggiunto");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Errore di rete");
    } finally {
      setIsSaving(false);
    }
  };

  const handleDeleteEvent = async (id) => {
    if (apiWritable === false) {
      notify("error", "Modalità sola lettura: avvia 'npm run dev' per salvare le modifiche.");
      return;
    }
    setIsSaving(true);
    try {
      const res = await fetch(`/api/admin/events?id=${encodeURIComponent(id)}`, {
        method: "DELETE",
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data?.error || "Errore eliminazione evento");
      if (Array.isArray(data?.events)) setEvents(data.events);
      setConfirmDeleteId(null);
      if (editingEvent?.id === id) setEditingEvent(null);
      notify("success", "Evento rimosso");
    } catch (err) {
      notify("error", err instanceof Error ? err.message : "Errore di rete");
    } finally {
      setIsSaving(false);
    }
  };

  // Filtered lists
  const filteredSongs = useMemo(() => {
    const q = songSearch.trim().toLowerCase();
    return songs.filter((song) => {
      if (songFilter !== "all" && song.category !== songFilter) return false;
      if (!q) return true;
      return (
        song.title.toLowerCase().includes(q) ||
        song.filename.toLowerCase().includes(q) ||
        song.artist.toLowerCase().includes(q)
      );
    });
  }, [songs, songFilter, songSearch]);

  const eventCities = useMemo(() => {
    const unique = new Set(
      events.map((ev) => ev.city?.trim()).filter(Boolean),
    );
    return Array.from(unique).sort((a, b) => a.localeCompare(b, "it"));
  }, [events]);

  const eventMonths = useMemo(() => {
    const map = new Map();
    for (const ev of events) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(ev.date)) continue;
      const ym = ev.date.slice(0, 7);
      if (!map.has(ym)) {
        const [y, m] = ym.split("-").map(Number);
        const label = new Date(y, m - 1, 1).toLocaleDateString("it-IT", {
          month: "long",
          year: "numeric",
        });
        map.set(ym, label.charAt(0).toUpperCase() + label.slice(1));
      }
    }
    return Array.from(map.entries())
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([value, label]) => ({ value, label }));
  }, [events]);

  const hasActiveEventFilters =
    eventFilter !== "all" ||
    eventTypeFilter !== "all" ||
    eventCityFilter !== "all" ||
    eventMonthFilter !== "all" ||
    eventSearch.trim() !== "";

  const resetEventFilters = () => {
    setEventFilter("all");
    setEventTypeFilter("all");
    setEventCityFilter("all");
    setEventMonthFilter("all");
    setEventSearch("");
  };

  const filteredEvents = useMemo(() => {
    const q = eventSearch.trim().toLowerCase();
    const list = events.filter((ev) => {
      if (eventFilter === "upcoming" && ev.date < todayIso) return false;
      if (eventFilter === "past" && ev.date >= todayIso) return false;
      if (eventTypeFilter !== "all" && ev.type !== eventTypeFilter) return false;
      if (eventCityFilter !== "all" && ev.city !== eventCityFilter) return false;
      if (
        eventMonthFilter !== "all" &&
        !ev.date.startsWith(eventMonthFilter)
      ) {
        return false;
      }
      if (!q) return true;
      return (
        ev.venue.toLowerCase().includes(q) ||
        ev.city.toLowerCase().includes(q) ||
        (ev.address || "").toLowerCase().includes(q) ||
        ev.date.includes(q)
      );
    });

    return [...list].sort((a, b) => {
      const cmp = a.date.localeCompare(b.date) || a.time.localeCompare(b.time);
      return eventSortOrder === "newest" ? -cmp : cmp;
    });
  }, [
    events,
    eventFilter,
    eventTypeFilter,
    eventCityFilter,
    eventMonthFilter,
    eventSortOrder,
    eventSearch,
    todayIso,
  ]);

  const enabledSongsCount = songs.filter((s) => s.enabled).length;
  const upcomingCount = events.filter((ev) => ev.date >= todayIso).length;
  const pastCount = events.length - upcomingCount;

  return (
    <div className="min-h-screen bg-[#050505] text-zinc-100 pb-24">
      {/* Top Bar */}
      <header className="sticky top-0 z-40 border-b border-zinc-800/80 bg-[#050505]/90 backdrop-blur-md">
        <div className="max-w-6xl mx-auto px-4 sm:px-6 h-20 flex items-center justify-between gap-4">
          <div className="flex items-center gap-4">
            <a
              href="/"
              className="inline-flex items-center gap-2 text-xs font-mono uppercase tracking-widest text-zinc-400 hover:text-white border border-zinc-800 hover:border-zinc-700 bg-zinc-900/70 px-3 py-2 rounded-lg transition-colors"
            >
              <span>&larr;</span>
              <span>Sito</span>
            </a>
            <div>
              <h1 className="text-lg sm:text-xl font-black uppercase tracking-wider text-white">
                SHHTE <span className="text-[#8f00ff]">ADMIN</span>
              </h1>
              <p className="text-[11px] font-mono text-zinc-500 hidden sm:block">
                Gestione tracce player &amp; calendario eventi
              </p>
            </div>
          </div>

          <div className="flex items-center gap-3">
            {apiWritable === true && (
              <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider px-3 py-1.5 rounded-full bg-emerald-500/10 text-emerald-400 border border-emerald-500/30">
                <span className="w-2 h-2 rounded-full bg-emerald-400 animate-pulse" />
                Locale Attivo
              </span>
            )}
            {apiWritable === false && (
              <span className="inline-flex items-center gap-2 text-[11px] font-mono uppercase tracking-wider px-3 py-1.5 rounded-full bg-amber-500/10 text-amber-300 border border-amber-500/30">
                Sola Lettura
              </span>
            )}
          </div>
        </div>
      </header>

      <main className="max-w-6xl mx-auto px-4 sm:px-6 pt-8 space-y-8">
        {/* Read-only notice when not running local dev server */}
        {apiWritable === false && (
          <div className="rounded-xl border border-amber-500/30 bg-amber-500/10 p-4 text-sm text-amber-200 flex flex-col sm:flex-row sm:items-center justify-between gap-3">
            <div>
              <p className="font-semibold">API locale non disponibile (build statica)</p>
              <p className="text-xs text-amber-200/80 mt-0.5">
                Per modificare i file <code className="font-mono">src/data/events.json</code> e{" "}
                <code className="font-mono">src/data/songs.json</code>, apri <code className="font-mono">/admin</code>{" "}
                dal server locale (<code className="font-mono">npm run dev</code>), poi committa e pusha le modifiche.
              </p>
            </div>
          </div>
        )}

        {/* Toast Notification */}
        {statusBanner && (
          <div
            role="status"
            className={`fixed bottom-6 right-6 z-50 px-4 py-3 rounded-xl border shadow-2xl text-sm font-medium backdrop-blur-md transition-all ${
              statusBanner.type === "error"
                ? "bg-red-950/90 border-red-500/40 text-red-200"
                : "bg-zinc-900/95 border-[#8f00ff]/50 text-zinc-100"
            }`}
          >
            {statusBanner.text}
          </div>
        )}

        {/* Overview Cards + Main Section Switcher */}
        <div className="grid grid-cols-2 lg:grid-cols-4 gap-4">
          <button
            type="button"
            onClick={() => setActiveSection("events")}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              activeSection === "events"
                ? "bg-[#8f00ff]/10 border-[#8f00ff]/50"
                : "bg-zinc-900/50 border-zinc-800/80 hover:border-zinc-700"
            }`}
          >
            <p className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
              Eventi Totali
            </p>
            <p className="text-2xl font-black text-white mt-1">{events.length}</p>
            <p className="text-xs text-zinc-500 mt-1">
              {upcomingCount} prossimi &middot; {pastCount} passati
            </p>
          </button>

          <button
            type="button"
            onClick={() => setActiveSection("songs")}
            className={`text-left p-4 rounded-2xl border transition-all cursor-pointer ${
              activeSection === "songs"
                ? "bg-[#8f00ff]/10 border-[#8f00ff]/50"
                : "bg-zinc-900/50 border-zinc-800/80 hover:border-zinc-700"
            }`}
          >
            <p className="text-[11px] font-mono uppercase tracking-widest text-zinc-400">
              Canzoni Abilitate
            </p>
            <p className="text-2xl font-black text-white mt-1">
              {enabledSongsCount}{" "}
              <span className="text-sm font-normal text-zinc-500">/ {songs.length}</span>
            </p>
            <p className="text-xs text-zinc-500 mt-1">
              {songs.filter((s) => s.category === "Tracks" && s.enabled).length} Tracks &middot;{" "}
              {songs.filter((s) => s.category === "Beats" && s.enabled).length} Beats
            </p>
          </button>

          <div className="col-span-2 bg-zinc-900/40 border border-zinc-800/80 rounded-2xl p-2 flex items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveSection("events")}
              className={`flex-1 h-full py-3 px-4 rounded-xl text-xs font-black uppercase tracking-widest transition-all cursor-pointer ${
                activeSection === "events"
                  ? "bg-[#8f00ff] text-white shadow-lg shadow-purple-900/30"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800/60"
              }`}
            >
              Calendario Eventi
            </button>
            <button
              type="button"
              onClick={() => setActiveSection("songs")}
              className={`flex-1 h-full py-3 px-4 rounded-xl text-xs font-black uppercase tracking-widest transition-all cursor-pointer ${
                activeSection === "songs"
                  ? "bg-[#8f00ff] text-white shadow-lg shadow-purple-900/30"
                  : "text-zinc-400 hover:text-white hover:bg-zinc-800/60"
              }`}
            >
              Player Canzoni
            </button>
          </div>
        </div>

        {/* ═══════════════════ EVENTS SECTION ═══════════════════ */}
        {activeSection === "events" && (
          <section className="space-y-6">
            {/* Toolbar */}
            <div className="bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4 space-y-4">
              <div className="flex flex-col md:flex-row md:items-center justify-between gap-4">
                <div className="flex flex-wrap items-center gap-2">
                  {[
                    { id: "all", label: `Tutti (${events.length})` },
                    { id: "upcoming", label: `Prossimi (${upcomingCount})` },
                    { id: "past", label: `Passati (${pastCount})` },
                  ].map((tab) => (
                    <button
                      key={tab.id}
                      type="button"
                      onClick={() => setEventFilter(tab.id)}
                      className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                        eventFilter === tab.id
                          ? "bg-zinc-100 text-zinc-900"
                          : "bg-zinc-800/70 text-zinc-400 hover:text-white"
                      }`}
                    >
                      {tab.label}
                    </button>
                  ))}
                </div>

                <div className="flex flex-col sm:flex-row items-stretch sm:items-center gap-3">
                  <input
                    type="search"
                    value={eventSearch}
                    onChange={(e) => setEventSearch(e.target.value)}
                    placeholder="Cerca venue, città, data..."
                    className="bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none min-w-[220px]"
                  />
                  <button
                    type="button"
                    onClick={openNewEventForm}
                    disabled={apiWritable === false}
                    className="px-4 py-2 rounded-xl bg-[#8f00ff] hover:bg-[#7b00db] disabled:opacity-40 disabled:cursor-not-allowed text-white text-xs font-black uppercase tracking-wider transition-colors cursor-pointer whitespace-nowrap"
                  >
                    + Nuovo Evento
                  </button>
                </div>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-3 pt-3 border-t border-zinc-800/80">
                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Tipo Set
                  </span>
                  <select
                    value={eventTypeFilter}
                    onChange={(e) => setEventTypeFilter(e.target.value)}
                    className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="all">Tutti i tipi</option>
                    {TYPE_OPTIONS.map((opt) => (
                      <option key={opt.value} value={opt.value}>
                        {opt.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Città / Località
                  </span>
                  <select
                    value={eventCityFilter}
                    onChange={(e) => setEventCityFilter(e.target.value)}
                    className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="all">Tutte le città</option>
                    {eventCities.map((city) => (
                      <option key={city} value={city}>
                        {city}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Mese
                  </span>
                  <select
                    value={eventMonthFilter}
                    onChange={(e) => setEventMonthFilter(e.target.value)}
                    className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="all">Tutti i mesi</option>
                    {eventMonths.map((m) => (
                      <option key={m.value} value={m.value}>
                        {m.label}
                      </option>
                    ))}
                  </select>
                </label>

                <label className="block space-y-1">
                  <span className="text-[10px] font-mono uppercase tracking-wider text-zinc-500">
                    Ordina per data
                  </span>
                  <select
                    value={eventSortOrder}
                    onChange={(e) => setEventSortOrder(e.target.value)}
                    className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2 text-xs text-zinc-100 outline-none cursor-pointer"
                  >
                    <option value="newest">Più recenti prima</option>
                    <option value="oldest">Meno recenti prima</option>
                  </select>
                </label>
              </div>

              <div className="flex flex-wrap items-center justify-between gap-2 text-[11px] font-mono text-zinc-500">
                <span>
                  Mostrati {filteredEvents.length} di {events.length} eventi
                </span>
                {hasActiveEventFilters && (
                  <button
                    type="button"
                    onClick={resetEventFilters}
                    className="text-purple-400 hover:text-purple-300 underline cursor-pointer"
                  >
                    Reimposta filtri
                  </button>
                )}
              </div>
            </div>

            {/* Event Editor Form */}
            {editingEvent && (
              <form
                onSubmit={handleSaveEvent}
                className="bg-zinc-900/80 border border-[#8f00ff]/40 rounded-2xl p-6 space-y-5 shadow-2xl"
              >
                <div className="flex items-center justify-between border-b border-zinc-800 pb-4">
                  <div>
                    <h2 className="text-base font-black uppercase tracking-wider text-white">
                      {editingEvent.id ? "Modifica Evento" : "Nuovo Evento"}
                    </h2>
                    <p className="text-xs text-zinc-400 mt-0.5">
                      Compila data, location e link opzionali del locale.
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="text-xs font-mono uppercase text-zinc-400 hover:text-white px-2.5 py-1 rounded-lg border border-zinc-800 cursor-pointer"
                  >
                    Chiudi
                  </button>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Data *
                    </span>
                    <input
                      type="date"
                      required
                      value={editingEvent.date}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, date: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Orario *
                    </span>
                    <input
                      type="time"
                      required
                      value={editingEvent.time}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, time: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Venue / Locale *
                    </span>
                    <input
                      type="text"
                      required
                      placeholder="es. Pata Pata"
                      value={editingEvent.venue}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, venue: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Città / Località *
                    </span>
                    <input
                      type="text"
                      required
                      placeholder="es. Sampieri"
                      value={editingEvent.city}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, city: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-4">
                  <div className="space-y-1.5">
                    <span className="block text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Tipo Set *
                    </span>
                    <div className="grid grid-cols-3 gap-2">
                      {TYPE_OPTIONS.map((opt) => (
                        <button
                          key={opt.value}
                          type="button"
                          onClick={() =>
                            setEditingEvent({ ...editingEvent, type: opt.value })
                          }
                          className={`py-2.5 px-3 rounded-xl text-xs font-bold uppercase tracking-wider border transition-all cursor-pointer ${
                            editingEvent.type === opt.value
                              ? "text-white bg-[#27272a]"
                              : "text-zinc-400 bg-[#09090d] border-zinc-800 hover:border-zinc-700"
                          }`}
                          style={
                            editingEvent.type === opt.value
                              ? { borderColor: opt.color, color: opt.color }
                              : undefined
                          }
                        >
                          {opt.label}
                        </button>
                      ))}
                    </div>
                  </div>

                  <label className="block space-y-1.5 sm:col-span-1 lg:col-span-2">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Indirizzo
                    </span>
                    <input
                      type="text"
                      placeholder="es. Lungomare Sampieri"
                      value={editingEvent.address || ""}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, address: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Link Google Maps
                    </span>
                    <input
                      type="url"
                      placeholder="https://maps.app.goo.gl/..."
                      value={editingEvent.mapsUrl || ""}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, mapsUrl: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Sito / Instagram Locale
                    </span>
                    <input
                      type="url"
                      placeholder="https://www.instagram.com/..."
                      value={editingEvent.websiteUrl || ""}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, websiteUrl: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                  </label>

                  <label className="block space-y-1.5">
                    <span className="text-[11px] font-mono uppercase tracking-wider text-zinc-400">
                      Link Tickets (vuoto = FREE)
                    </span>
                    <input
                      type="url"
                      placeholder="https://..."
                      value={editingEvent.ticketUrl || ""}
                      onChange={(e) =>
                        setEditingEvent({ ...editingEvent, ticketUrl: e.target.value })
                      }
                      className="w-full bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3 py-2.5 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none"
                    />
                  </label>
                </div>

                <div className="flex items-center justify-end gap-3 pt-2">
                  <button
                    type="button"
                    onClick={() => setEditingEvent(null)}
                    className="px-4 py-2.5 rounded-xl border border-zinc-700 text-zinc-300 hover:text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
                  >
                    Annulla
                  </button>
                  <button
                    type="submit"
                    disabled={isSaving || apiWritable === false}
                    className="px-5 py-2.5 rounded-xl bg-[#8f00ff] hover:bg-[#7b00db] disabled:opacity-50 text-white text-xs font-black uppercase tracking-wider cursor-pointer"
                  >
                    {isSaving
                      ? "Salvataggio..."
                      : editingEvent.id
                      ? "Salva Modifiche"
                      : "Crea Evento"}
                  </button>
                </div>
              </form>
            )}

            {/* Events List */}
            {filteredEvents.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-12 text-center text-zinc-500 text-sm">
                Nessun evento trovato con i filtri attuali.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredEvents.map((ev) => {
                  const dateInfo = formatEventDate(ev.date);
                  const isPast = ev.date < todayIso;
                  const typeCfg =
                    TYPE_OPTIONS.find((t) => t.value === ev.type) || TYPE_OPTIONS[0];
                  const isConfirming = confirmDeleteId === ev.id;

                  return (
                    <div
                      key={ev.id}
                      className={`rounded-2xl border p-4 sm:p-5 transition-colors flex flex-col lg:flex-row lg:items-center justify-between gap-4 ${
                        isPast
                          ? "bg-zinc-900/25 border-zinc-800/60 opacity-75"
                          : "bg-zinc-900/60 border-zinc-800/90 hover:border-zinc-700"
                      }`}
                    >
                      <div className="flex items-start sm:items-center gap-4 min-w-0">
                        <div className="w-16 shrink-0 text-center rounded-xl bg-[#09090d] border border-zinc-800 py-2 px-1">
                          <div className="text-xl font-black leading-none text-[#8f00ff]">
                            {dateInfo.day}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-300 mt-1">
                            {dateInfo.month} {dateInfo.year}
                          </div>
                          <div className="text-[10px] font-mono text-zinc-500">
                            {dateInfo.weekday}
                          </div>
                        </div>

                        <div className="min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-2">
                            <h3 className="text-base font-black uppercase tracking-wide text-white">
                              {ev.venue}
                            </h3>
                            <span
                              className="text-[10px] font-bold uppercase tracking-widest px-2 py-0.5 rounded border"
                              style={{
                                color: typeCfg.color,
                                borderColor: typeCfg.color,
                              }}
                            >
                              {typeCfg.label}
                            </span>
                            <span
                              className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded ${
                                isPast
                                  ? "bg-zinc-800 text-zinc-400"
                                  : "bg-purple-500/15 text-purple-300"
                              }`}
                            >
                              {isPast ? "Passato" : "Prossimo"}
                            </span>
                          </div>

                          <p className="text-sm text-zinc-300">
                            {ev.city} &mdash; <span className="font-mono">{ev.time}</span>
                            {ev.address ? (
                              <span className="text-zinc-500"> &middot; {ev.address}</span>
                            ) : null}
                          </p>

                          <div className="flex flex-wrap items-center gap-3 text-[11px] font-mono">
                            {ev.mapsUrl && (
                              <a
                                href={ev.mapsUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-zinc-400 hover:text-[#8f00ff] underline"
                              >
                                Maps
                              </a>
                            )}
                            {ev.websiteUrl && (
                              <a
                                href={ev.websiteUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-zinc-400 hover:text-[#8f00ff] underline"
                              >
                                Website
                              </a>
                            )}
                            {ev.ticketUrl ? (
                              <a
                                href={ev.ticketUrl}
                                target="_blank"
                                rel="noopener noreferrer"
                                className="text-purple-400 hover:text-purple-300 underline"
                              >
                                Tickets
                              </a>
                            ) : (
                              <span className="text-zinc-500">FREE</span>
                            )}
                          </div>
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-2 shrink-0">
                        <button
                          type="button"
                          onClick={() => openEditEventForm(ev)}
                          disabled={apiWritable === false}
                          className="px-3 py-2 rounded-xl border border-zinc-700 hover:border-zinc-500 text-xs font-bold uppercase tracking-wider text-zinc-200 hover:text-white disabled:opacity-40 cursor-pointer"
                        >
                          Modifica
                        </button>
                        <button
                          type="button"
                          onClick={() => openDuplicateEventForm(ev)}
                          disabled={apiWritable === false}
                          className="px-3 py-2 rounded-xl border border-zinc-800 hover:border-zinc-600 text-xs font-bold uppercase tracking-wider text-zinc-400 hover:text-zinc-200 disabled:opacity-40 cursor-pointer"
                        >
                          Duplica
                        </button>
                        {isConfirming ? (
                          <div className="flex items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => handleDeleteEvent(ev.id)}
                              disabled={isSaving}
                              className="px-3 py-2 rounded-xl bg-red-600 hover:bg-red-500 text-white text-xs font-bold uppercase tracking-wider cursor-pointer"
                            >
                              Conferma
                            </button>
                            <button
                              type="button"
                              onClick={() => setConfirmDeleteId(null)}
                              className="px-2.5 py-2 rounded-xl border border-zinc-700 text-zinc-400 hover:text-white text-xs cursor-pointer"
                            >
                              No
                            </button>
                          </div>
                        ) : (
                          <button
                            type="button"
                            onClick={() => setConfirmDeleteId(ev.id)}
                            disabled={apiWritable === false}
                            className="px-3 py-2 rounded-xl border border-red-900/50 hover:border-red-500/60 text-xs font-bold uppercase tracking-wider text-red-400 hover:bg-red-950/40 disabled:opacity-40 cursor-pointer"
                          >
                            Elimina
                          </button>
                        )}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}

        {/* ═══════════════════ SONGS SECTION ═══════════════════ */}
        {activeSection === "songs" && (
          <section className="space-y-6">
            {/* Toolbar */}
            <div className="flex flex-col md:flex-row md:items-center justify-between gap-4 bg-zinc-900/50 border border-zinc-800/80 rounded-2xl p-4">
              <div className="flex flex-wrap items-center gap-2">
                {[
                  { id: "all", label: `Tutte (${songs.length})` },
                  {
                    id: "Tracks",
                    label: `Tracks (${songs.filter((s) => s.category === "Tracks").length})`,
                  },
                  {
                    id: "Beats",
                    label: `Beats (${songs.filter((s) => s.category === "Beats").length})`,
                  },
                ].map((tab) => (
                  <button
                    key={tab.id}
                    type="button"
                    onClick={() => setSongFilter(tab.id)}
                    className={`px-3.5 py-1.5 rounded-lg text-xs font-bold uppercase tracking-wider transition-colors cursor-pointer ${
                      songFilter === tab.id
                        ? "bg-zinc-100 text-zinc-900"
                        : "bg-zinc-800/70 text-zinc-400 hover:text-white"
                    }`}
                  >
                    {tab.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-2.5">
                <input
                  type="search"
                  value={songSearch}
                  onChange={(e) => setSongSearch(e.target.value)}
                  placeholder="Cerca traccia o file..."
                  className="bg-[#09090d] border border-zinc-800 focus:border-[#8f00ff] rounded-xl px-3.5 py-2 text-sm text-zinc-100 placeholder:text-zinc-600 outline-none min-w-[200px]"
                />
                <button
                  type="button"
                  onClick={() => handleBulkToggleSongs(true)}
                  disabled={apiWritable === false || isSaving || filteredSongs.length === 0}
                  className="px-3 py-2 rounded-xl border border-zinc-700 hover:border-emerald-500/50 text-xs font-bold uppercase tracking-wider text-zinc-300 hover:text-emerald-300 disabled:opacity-40 cursor-pointer"
                >
                  Abilita tutte
                </button>
                <button
                  type="button"
                  onClick={() => handleBulkToggleSongs(false)}
                  disabled={apiWritable === false || isSaving || filteredSongs.length === 0}
                  className="px-3 py-2 rounded-xl border border-zinc-700 hover:border-red-500/50 text-xs font-bold uppercase tracking-wider text-zinc-300 hover:text-red-300 disabled:opacity-40 cursor-pointer"
                >
                  Disabilita tutte
                </button>
              </div>
            </div>

            <p className="text-xs font-mono text-zinc-500 px-1">
              Le tracce vengono lette automaticamente da{" "}
              <code className="text-zinc-300">public/music/Tracks</code> e{" "}
              <code className="text-zinc-300">public/music/Beats</code>. Solo le tracce abilitate
              compaiono nel player sulla home.
            </p>

            {/* Songs List */}
            {filteredSongs.length === 0 ? (
              <div className="rounded-2xl border border-zinc-800/80 bg-zinc-900/30 p-12 text-center text-zinc-500 text-sm">
                Nessuna traccia trovata.
              </div>
            ) : (
              <div className="space-y-3">
                {filteredSongs.map((song) => {
                  const isPlaying = playingSrc === song.src;
                  const isEditingMeta = editingSongSrc === song.src;

                  return (
                    <div
                      key={song.src}
                      className={`rounded-2xl border p-4 transition-all flex flex-col sm:flex-row sm:items-center justify-between gap-4 ${
                        song.enabled
                          ? "bg-zinc-900/60 border-zinc-800/90"
                          : "bg-zinc-900/20 border-zinc-800/50 opacity-65"
                      }`}
                    >
                      <div className="flex items-center gap-4 min-w-0 flex-1">
                        {/* Play/Pause Preview */}
                        <button
                          type="button"
                          onClick={() => toggleAudioPreview(song.src)}
                          aria-label={isPlaying ? `Pausa ${song.title}` : `Ascolta ${song.title}`}
                          className={`w-10 h-10 shrink-0 rounded-full flex items-center justify-center border transition-colors cursor-pointer ${
                            isPlaying
                              ? "bg-[#8f00ff] border-[#8f00ff] text-white"
                              : "bg-[#09090d] border-zinc-700 text-zinc-300 hover:border-zinc-500 hover:text-white"
                          }`}
                        >
                          {isPlaying ? (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M6 19h4V5H6v14zm8-14v14h4V5h-4z" />
                            </svg>
                          ) : (
                            <svg width="14" height="14" viewBox="0 0 24 24" fill="currentColor">
                              <path d="M8 5v14l11-7z" />
                            </svg>
                          )}
                        </button>

                        <div className="min-w-0 flex-1">
                          {isEditingMeta ? (
                            <div className="flex flex-col sm:flex-row gap-2">
                              <input
                                type="text"
                                value={songDraft.title}
                                onChange={(e) =>
                                  setSongDraft({ ...songDraft, title: e.target.value })
                                }
                                placeholder="Titolo"
                                className="flex-1 bg-[#09090d] border border-zinc-700 focus:border-[#8f00ff] rounded-lg px-2.5 py-1.5 text-sm text-white outline-none"
                              />
                              <input
                                type="text"
                                value={songDraft.artist}
                                onChange={(e) =>
                                  setSongDraft({ ...songDraft, artist: e.target.value })
                                }
                                placeholder="Artista"
                                className="w-full sm:w-40 bg-[#09090d] border border-zinc-700 focus:border-[#8f00ff] rounded-lg px-2.5 py-1.5 text-sm text-white outline-none"
                              />
                              <div className="flex items-center gap-1.5">
                                <button
                                  type="button"
                                  onClick={() => saveSongMetadata(song.src)}
                                  className="px-3 py-1.5 rounded-lg bg-[#8f00ff] text-white text-xs font-bold uppercase cursor-pointer"
                                >
                                  Salva
                                </button>
                                <button
                                  type="button"
                                  onClick={() => setEditingSongSrc(null)}
                                  className="px-2.5 py-1.5 rounded-lg border border-zinc-700 text-zinc-400 text-xs cursor-pointer"
                                >
                                  Annulla
                                </button>
                              </div>
                            </div>
                          ) : (
                            <>
                              <div className="flex flex-wrap items-center gap-2">
                                <span className="font-bold text-sm text-white truncate">
                                  {song.title}
                                </span>
                                <span
                                  className={`text-[10px] font-mono uppercase px-2 py-0.5 rounded border ${
                                    song.category === "Tracks"
                                      ? "text-purple-300 border-purple-500/40 bg-purple-500/10"
                                      : "text-amber-300 border-amber-500/40 bg-amber-500/10"
                                  }`}
                                >
                                  {song.category}
                                </span>
                              </div>
                              <p className="text-xs text-zinc-400 truncate mt-0.5">
                                {song.artist} &middot;{" "}
                                <span className="font-mono text-zinc-500">{song.filename}</span>
                              </p>
                            </>
                          )}
                        </div>
                      </div>

                      <div className="flex items-center justify-end gap-3 shrink-0">
                        {!isEditingMeta && (
                          <button
                            type="button"
                            onClick={() => startEditSong(song)}
                            disabled={apiWritable === false}
                            className="px-3 py-1.5 rounded-lg border border-zinc-800 hover:border-zinc-600 text-xs text-zinc-400 hover:text-white disabled:opacity-40 cursor-pointer"
                          >
                            Rinomina
                          </button>
                        )}

                        <button
                          type="button"
                          role="switch"
                          aria-checked={song.enabled}
                          onClick={() => handleToggleSong(song.src)}
                          disabled={apiWritable === false || isSaving}
                          className={`inline-flex items-center gap-2.5 px-3 py-1.5 rounded-full border text-xs font-bold uppercase tracking-wider transition-all cursor-pointer disabled:opacity-40 ${
                            song.enabled
                              ? "bg-emerald-500/15 border-emerald-500/40 text-emerald-300"
                              : "bg-[#09090d] border-zinc-700 text-zinc-500"
                          }`}
                        >
                          <span
                            className={`w-7 h-4 rounded-full p-0.5 transition-colors flex items-center ${
                              song.enabled ? "bg-emerald-500 justify-end" : "bg-zinc-700 justify-start"
                            }`}
                          >
                            <span className="w-3 h-3 rounded-full bg-white block" />
                          </span>
                          <span>{song.enabled ? "Attiva" : "Disattiva"}</span>
                        </button>
                      </div>
                    </div>
                  );
                })}
              </div>
            )}
          </section>
        )}
      </main>
    </div>
  );
}
