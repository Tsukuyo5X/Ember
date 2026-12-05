import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import type { ReactNode, RefObject } from 'react'
import { findLink, formatTime, formatTotal } from '../../shared/music'
import type { Track } from '../../shared/music'
import { FixDialog, NameDialog, PlaylistPicker } from './Dialogs'
import {
  ClockIcon,
  DiscIcon,
  FolderIcon,
  GripIcon,
  HeartIcon,
  LinkIcon,
  ListIcon,
  LyricsIcon,
  NoteIcon,
  PersonIcon,
  PlayIcon,
  PlusIcon,
  QueueIcon,
  SearchIcon,
  ShuffleIcon,
} from './icons'
import { LinkBox, LinkJobs } from './Links'
import { NowPlaying } from './NowPlaying'
import { SearchView } from './Search'
import { ContextMenu, Cover, EqualizerBars, Notice, Pill, useCoverTheme } from './parts'
import type { MenuItem, MenuState } from './parts'
import { albumKey, music, useMusic } from './store'
import type { MusicScreen } from './store'
import { TrackList } from './TrackList'

type SortKey = 'title' | 'artist' | 'album' | 'added'

interface Album {
  key: string
  title: string
  artist: string
  year: number | null
  tracks: Track[]
  duration: number
}

interface Artist {
  key: string
  name: string
  tracks: Track[]
  albums: Album[]
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' })

function byAlbumOrder(a: Track, b: Track): number {
  return (a.disc ?? 1) - (b.disc ?? 1) || (a.track ?? 9999) - (b.track ?? 9999) || collator.compare(a.title, b.title)
}

function sortTracks(tracks: Track[], key: SortKey): Track[] {
  const list = [...tracks]
  if (key === 'title') list.sort((a, b) => collator.compare(a.title, b.title))
  if (key === 'artist') list.sort((a, b) => collator.compare(a.artist, b.artist) || collator.compare(a.album, b.album) || byAlbumOrder(a, b))
  if (key === 'album') list.sort((a, b) => collator.compare(a.album, b.album) || byAlbumOrder(a, b))
  if (key === 'added') list.sort((a, b) => b.added - a.added)
  return list
}

function matches(track: Track, needle: string): boolean {
  if (!needle) return true
  return (
    track.title.toLowerCase().includes(needle) ||
    track.artist.toLowerCase().includes(needle) ||
    track.album.toLowerCase().includes(needle) ||
    track.genre.toLowerCase().includes(needle)
  )
}

function groupAlbums(tracks: Track[]): Album[] {
  const map = new Map<string, Album>()
  for (const track of tracks) {
    const key = albumKey(track)
    let album = map.get(key)
    if (!album) {
      album = { key, title: track.album, artist: track.albumArtist, year: track.year, tracks: [], duration: 0 }
      map.set(key, album)
    }
    album.tracks.push(track)
    album.duration += track.duration
    if (!album.year && track.year) album.year = track.year
  }
  const albums = [...map.values()]
  for (const album of albums) album.tracks.sort(byAlbumOrder)
  return albums.sort((a, b) => collator.compare(a.title, b.title))
}

function groupArtists(tracks: Track[]): Artist[] {
  const map = new Map<string, Track[]>()
  for (const track of tracks) {
    const key = track.artist.toLowerCase()
    const list = map.get(key)
    if (list) list.push(track)
    else map.set(key, [track])
  }
  return [...map.entries()]
    .map(([key, list]) => ({
      key,
      name: list[0]?.artist ?? 'Unknown artist',
      tracks: sortTracks(list, 'album'),
      albums: groupAlbums(list),
    }))
    .sort((a, b) => collator.compare(a.name, b.name))
}

function songCount(count: number): string {
  return count === 1 ? '1 song' : `${count.toLocaleString()} songs`
}

export function MusicPage({ panelOpen, panelWidth }: { panelOpen: boolean; panelWidth: number }) {
  const state = useMusic()
  const { tracks, screen, detail, base, queue, index, playing } = state
  const [query, setQuery] = useState('')
  const [sort, setSort] = useState<SortKey>('title')
  const [menu, setMenu] = useState<MenuState | null>(null)
  const [dropping, setDropping] = useState(false)
  const [naming, setNaming] = useState<{ mode: 'new' | 'rename'; id?: string } | null>(null)
  const theme = useCoverTheme()
  const dragDepth = useRef(0)
  const scrollRef = useRef<HTMLDivElement>(null)
  const needle = query.trim().toLowerCase()

  const filtered = useMemo(() => tracks.filter((track) => matches(track, needle)), [tracks, needle])
  const songs = useMemo(() => sortTracks(filtered, sort), [filtered, sort])
  const albums = useMemo(() => groupAlbums(filtered), [filtered])
  const artists = useMemo(() => groupArtists(filtered), [filtered])
  const allAlbums = useMemo(() => groupAlbums(tracks), [tracks])
  const allArtists = useMemo(() => groupArtists(tracks), [tracks])
  const current = queue[index] ? state.byId.get(queue[index]!) ?? null : null
  const totalDuration = useMemo(() => tracks.reduce((sum, track) => sum + track.duration, 0), [tracks])

  useEffect(() => {
    scrollRef.current?.scrollTo({ top: 0 })
  }, [screen, detail])

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      if (event.code !== 'Space' || event.repeat || event.ctrlKey || event.altKey || event.metaKey) return
      const target = event.target as HTMLElement | null
      if (target && (target.closest('input, textarea, select, button, [role="slider"]') || target.isContentEditable)) return
      event.preventDefault()
      music.toggle()
    }
    const onPaste = (event: ClipboardEvent) => {
      const target = event.target as HTMLElement | null
      if (target && (target.closest('input, textarea') || target.isContentEditable)) return
      const link = findLink(event.clipboardData?.getData('text') ?? '')
      if (!link) return
      event.preventDefault()
      void music.addLink(link)
    }
    window.addEventListener('keydown', onKey)
    window.addEventListener('paste', onPaste)
    return () => {
      window.removeEventListener('keydown', onKey)
      window.removeEventListener('paste', onPaste)
    }
  }, [])

  const closeMenu = useCallback(() => setMenu(null), [])

  function trackMenu(track: Track, list: string[], at: number, extra: MenuItem[] = []): MenuItem[] {
    const favorite = state.collections.favorites.includes(track.id)
    return [
      { label: 'Play', onSelect: () => music.playList(list, at) },
      { label: 'Play next', onSelect: () => music.playNext([track.id]) },
      { label: 'Add to queue', onSelect: () => music.addToQueue([track.id]) },
      { label: favorite ? 'Remove from favorites' : 'Add to favorites', onSelect: () => music.toggleFavorite(track.id) },
      { label: 'Add to playlist', onSelect: () => music.openPicker([track.id]) },
      ...extra,
      { label: 'Go to album', onSelect: () => music.show('albums', { kind: 'album', key: albumKey(track) }) },
      { label: 'Go to artist', onSelect: () => music.show('artists', { kind: 'artist', key: track.artist.toLowerCase() }) },
      ...(track.source
        ? [
            { label: 'Wrong song? Pick another version', onSelect: () => music.openFix(track.id) },
            { label: 'Open original link', onSelect: () => void window.ember?.createTab(track.source!) },
          ]
        : []),
      { label: 'Show in folder', onSelect: () => music.reveal(track.id) },
      { label: 'Remove from library', danger: true, onSelect: () => music.remove([track.id]) },
    ]
  }

  function listProps(list: Track[], extra?: (track: Track) => MenuItem[]) {
    const ids = list.map((track) => track.id)
    return {
      tracks: list,
      scrollRef,
      onPlay: (at: number) => music.playList(ids, at),
      onMenu: (track: Track, at: number, x: number, y: number) => setMenu({ x, y, items: trackMenu(track, ids, at, extra?.(track)) }),
    }
  }

  function pickTracks(ids: string[]): Track[] {
    return ids.map((id) => state.byId.get(id)).filter((track): track is Track => !!track)
  }

  function navigate(next: MusicScreen) {
    music.show(next)
  }

  let body: ReactNode
  if (screen === 'playing') {
    body = <NowPlaying onBrowse={() => navigate('songs')} />
  } else if (screen === 'search') {
    body = (
      <Scroller scrollRef={scrollRef}>
        <SearchView />
      </Scroller>
    )
  } else if (state.ready && tracks.length === 0) {
    body = <EmptyLibrary />
  } else if (screen === 'favorites' || screen === 'recent') {
    const ids = screen === 'favorites' ? state.collections.favorites : state.collections.recent
    const list = pickTracks(ids)
    body = (
      <Scroller scrollRef={scrollRef}>
        <Hero
          base={base}
          coverTrack={list.find((track) => track.cover) ?? null}
          seed={screen}
          kicker={screen === 'favorites' ? 'Collection' : 'History'}
          title={screen === 'favorites' ? 'Favorites' : 'Recently played'}
          subtitle={screen === 'favorites' ? 'Songs you marked with a heart.' : 'The last songs you listened to.'}
          meta={[songCount(list.length), formatTotal(list.reduce((sum, track) => sum + track.duration, 0))]}
          ids={list.map((track) => track.id)}
        />
        {list.length === 0 ? (
          <p className="px-8 py-10 text-sm text-[var(--muted)]">
            {screen === 'favorites' ? 'Tap the heart on any song and it shows up here.' : 'Songs you play show up here.'}
          </p>
        ) : (
          <div className="music-panel">
            <TrackList {...listProps(list)} />
          </div>
        )}
      </Scroller>
    )
  } else if (screen === 'playlists' && detail?.kind === 'playlist') {
    const playlist = state.collections.playlists.find((item) => item.id === detail.key)
    const list = playlist ? pickTracks(playlist.ids) : []
    body = playlist ? (
      <Scroller scrollRef={scrollRef}>
        <Hero
          base={base}
          coverTrack={list.find((track) => track.cover) ?? null}
          seed={playlist.name}
          kicker="Playlist"
          title={playlist.name}
          meta={[songCount(list.length), formatTotal(list.reduce((sum, track) => sum + track.duration, 0))]}
          ids={list.map((track) => track.id)}
          onBack={() => music.show('playlists')}
          tools={
            <div className="flex items-center gap-2">
              <button type="button" className="music-secondary" onClick={() => setNaming({ mode: 'rename', id: playlist.id })}>
                Rename
              </button>
              <button
                type="button"
                className="music-secondary"
                onClick={() => {
                  music.deletePlaylist(playlist.id)
                  music.show('playlists')
                }}
              >
                Delete
              </button>
            </div>
          }
        />
        {list.length === 0 ? (
          <p className="px-8 py-10 text-sm text-[var(--muted)]">This playlist is empty. Right-click a song and choose Add to playlist.</p>
        ) : (
          <div className="music-panel">
            <TrackList
              {...listProps(list, (track) => [{ label: 'Remove from this playlist', danger: true, onSelect: () => music.removeFromPlaylist(playlist.id, track.id) }])}
              numbered
            />
          </div>
        )}
      </Scroller>
    ) : (
      <Missing label="That playlist no longer exists." onBack={() => music.show('playlists')} />
    )
  } else if (screen === 'playlists') {
    const lists = state.collections.playlists
    body = (
      <Scroller scrollRef={scrollRef}>
        <header className="flex flex-wrap items-end gap-4 px-8 pb-6 pt-8">
          <div className="mr-auto">
            <h1 className="text-[30px] font-semibold leading-tight">Playlists</h1>
            <p className="mt-1 text-sm text-[var(--muted)]">{lists.length === 1 ? '1 playlist' : `${lists.length} playlists`}</p>
          </div>
          <button type="button" className="music-primary" onClick={() => setNaming({ mode: 'new' })}>
            <PlusIcon className="h-4 w-4" />
            New playlist
          </button>
        </header>
        {lists.length === 0 ? (
          <p className="px-8 pb-10 text-sm text-[var(--muted)]">Make a playlist, or paste a Spotify, Apple Music, or YouTube playlist link and Ember saves it here.</p>
        ) : (
          <div className="album-grid px-8 pb-10">
            {lists.map((item) => {
              const songs = pickTracks(item.ids)
              return (
                <div key={item.id} className="album-card group">
                  <button type="button" className="block w-full text-left" onClick={() => music.show('playlists', { kind: 'playlist', key: item.id })}>
                    <Cover base={base} track={songs.find((track) => track.cover) ?? null} seed={item.name} className="aspect-square w-full rounded-md" />
                    <span className="mt-3 block truncate text-sm font-semibold">{item.name}</span>
                    <span className="block truncate text-xs text-[var(--muted)]">{songCount(songs.length)}</span>
                  </button>
                  <button
                    type="button"
                    className="album-play"
                    aria-label={`Play ${item.name}`}
                    disabled={songs.length === 0}
                    onClick={() => music.playList(songs.map((track) => track.id), 0)}
                  >
                    <PlayIcon className="h-5 w-5" />
                  </button>
                </div>
              )
            })}
          </div>
        )}
      </Scroller>
    )
  } else if (screen === 'albums' && detail?.kind === 'album') {
    const album = allAlbums.find((item) => item.key === detail.key)
    body = album ? (
      <Scroller scrollRef={scrollRef}>
        <Hero
          base={base}
          coverTrack={album.tracks.find((track) => track.cover) ?? album.tracks[0] ?? null}
          seed={album.title}
          kicker="Album"
          title={album.title}
          subtitle={
            <button type="button" className="hover:underline" onClick={() => music.show('artists', { kind: 'artist', key: album.artist.toLowerCase() })}>
              {album.artist}
            </button>
          }
          meta={[album.year ? String(album.year) : null, songCount(album.tracks.length), formatTotal(album.duration)]}
          ids={album.tracks.map((track) => track.id)}
          onBack={() => music.show('albums')}
        />
        <div className="music-panel">
          <TrackList {...listProps(album.tracks)} numbered showAlbum={false} />
        </div>
      </Scroller>
    ) : (
      <Missing label="That album is no longer in your library." onBack={() => music.show('albums')} />
    )
  } else if (screen === 'artists' && detail?.kind === 'artist') {
    const artist = allArtists.find((item) => item.key === detail.key)
    body = artist ? (
      <Scroller scrollRef={scrollRef}>
        <Hero
          base={base}
          coverTrack={artist.tracks.find((track) => track.cover) ?? null}
          seed={artist.name}
          round
          kicker="Artist"
          title={artist.name}
          meta={[songCount(artist.tracks.length), artist.albums.length === 1 ? '1 album' : `${artist.albums.length} albums`]}
          ids={artist.tracks.map((track) => track.id)}
          onBack={() => music.show('artists')}
        />
        {artist.albums.length > 1 && (
          <div className="album-grid mb-6 px-8">
            {artist.albums.map((album) => (
              <AlbumCard key={album.key} album={album} base={base} />
            ))}
          </div>
        )}
        <div className="music-panel">
          <TrackList {...listProps(artist.tracks)} />
        </div>
      </Scroller>
    ) : (
      <Missing label="That artist is no longer in your library." onBack={() => music.show('artists')} />
    )
  } else if (screen === 'albums') {
    body = (
      <Scroller scrollRef={scrollRef}>
        <Toolbar title="Albums" count={`${albums.length.toLocaleString()} ${albums.length === 1 ? 'album' : 'albums'}`} query={query} onQuery={setQuery} />
        {albums.length === 0 ? (
          <NoMatches query={query} />
        ) : (
          <div className="album-grid px-8 pb-10">
            {albums.map((album) => (
              <AlbumCard key={album.key} album={album} base={base} />
            ))}
          </div>
        )}
      </Scroller>
    )
  } else if (screen === 'artists') {
    body = (
      <Scroller scrollRef={scrollRef}>
        <Toolbar title="Artists" count={`${artists.length.toLocaleString()} ${artists.length === 1 ? 'artist' : 'artists'}`} query={query} onQuery={setQuery} />
        {artists.length === 0 ? (
          <NoMatches query={query} />
        ) : (
          <div className="album-grid px-8 pb-10">
            {artists.map((artist) => (
              <button
                key={artist.key}
                type="button"
                className="album-card text-center"
                onClick={() => music.show('artists', { kind: 'artist', key: artist.key })}
              >
                <Cover base={base} track={artist.tracks.find((track) => track.cover) ?? null} seed={artist.name} round className="aspect-square w-full" />
                <span className="mt-3 block truncate text-sm font-semibold">{artist.name}</span>
                <span className="block truncate text-xs text-[var(--muted)]">{songCount(artist.tracks.length)}</span>
              </button>
            ))}
          </div>
        )}
      </Scroller>
    )
  } else if (screen === 'queue') {
    body = (
      <Scroller scrollRef={scrollRef}>
        <QueueView onMenu={setMenu} trackMenu={trackMenu} />
      </Scroller>
    )
  } else {
    body = (
      <Scroller scrollRef={scrollRef}>
        <Hero
          base={base}
          coverTrack={null}
          seed="on this device"
          kicker="Library"
          title="Your music"
          subtitle="Songs from your computer and from links you add."
          meta={[songCount(tracks.length), formatTotal(totalDuration)]}
          ids={songs.map((track) => track.id)}
          tools={
            <div className="flex items-center gap-2">
              <SearchField query={query} onQuery={setQuery} />
              <select className="music-select" value={sort} aria-label="Sort songs" onChange={(event) => setSort(event.target.value as SortKey)}>
                <option value="title">Title</option>
                <option value="artist">Artist</option>
                <option value="album">Album</option>
                <option value="added">Recently added</option>
              </select>
            </div>
          }
        />
        <div className="px-8 pb-6">
          <LinkBox wide />
        </div>
        {songs.length === 0 ? (
          <NoMatches query={query} />
        ) : (
          <div className="music-panel">
            <TrackList {...listProps(songs)} />
          </div>
        )}
      </Scroller>
    )
  }

  const navItems: Array<{ id: MusicScreen; label: string; icon: ReactNode; count?: string }> = [
    { id: 'search', label: 'Search', icon: <SearchIcon className="h-[18px] w-[18px]" /> },
    { id: 'playing', label: 'Now playing', icon: <LyricsIcon className="h-[18px] w-[18px]" /> },
    { id: 'songs', label: 'Songs', icon: <NoteIcon className="h-[18px] w-[18px]" />, count: tracks.length ? tracks.length.toLocaleString() : undefined },
    { id: 'albums', label: 'Albums', icon: <DiscIcon className="h-[18px] w-[18px]" />, count: allAlbums.length ? allAlbums.length.toLocaleString() : undefined },
    { id: 'artists', label: 'Artists', icon: <PersonIcon className="h-[18px] w-[18px]" />, count: allArtists.length ? allArtists.length.toLocaleString() : undefined },
    { id: 'queue', label: 'Queue', icon: <QueueIcon className="h-[18px] w-[18px]" />, count: queue.length > 1 ? (queue.length - index - 1).toLocaleString() : undefined },
    {
      id: 'playlists',
      label: 'Playlists',
      icon: <ListIcon className="h-[18px] w-[18px]" />,
      count: state.collections.playlists.length ? state.collections.playlists.length.toLocaleString() : undefined,
    },
    {
      id: 'favorites',
      label: 'Favorites',
      icon: <HeartIcon className="h-[18px] w-[18px]" />,
      count: state.collections.favorites.length ? state.collections.favorites.length.toLocaleString() : undefined,
    },
    { id: 'recent', label: 'Recently played', icon: <ClockIcon className="h-[18px] w-[18px]" /> },
  ]

  return (
    <div
      className="music-page"
      style={{ paddingRight: panelOpen ? panelWidth : 0, ...theme }}
      onDragEnter={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        dragDepth.current += 1
        setDropping(true)
      }}
      onDragOver={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        event.dataTransfer.dropEffect = 'copy'
      }}
      onDragLeave={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        dragDepth.current = Math.max(0, dragDepth.current - 1)
        if (dragDepth.current === 0) setDropping(false)
      }}
      onDrop={(event) => {
        if (!event.dataTransfer.types.includes('Files')) return
        event.preventDefault()
        dragDepth.current = 0
        setDropping(false)
        void music.importFiles([...event.dataTransfer.files])
      }}
    >
      <nav className="music-nav" aria-label="Music">
        <p className="px-3 pb-2 pt-1 font-serif text-xl">Music</p>
        {navItems.map((item) => (
          <button
            key={item.id}
            type="button"
            className="music-nav-item"
            data-on={screen === item.id}
            aria-current={screen === item.id ? 'page' : undefined}
            onClick={() => navigate(item.id)}
          >
            {item.id === 'playing' && current ? <Cover base={base} track={current} className="h-[18px] w-[18px] rounded" /> : item.icon}
            <span className="flex-1 truncate text-left">{item.label}</span>
            {item.id === 'playing' && current ? <EqualizerBars playing={playing} /> : item.count && <span className="text-xs tabular-nums text-[var(--muted)]">{item.count}</span>}
          </button>
        ))}
        <div className="mt-auto flex flex-col gap-1 pt-4">
          <button
            type="button"
            className="music-nav-item"
            onClick={() => {
              music.show('songs')
              window.setTimeout(() => document.querySelector<HTMLInputElement>('.link-box input')?.focus(), 30)
            }}
          >
            <LinkIcon className="h-[18px] w-[18px]" />
            <span>Add from a link</span>
          </button>
          <button type="button" className="music-nav-item" onClick={() => void music.pick('files')}>
            <PlusIcon className="h-[18px] w-[18px]" />
            <span>Add songs</span>
          </button>
          <button type="button" className="music-nav-item" onClick={() => void music.pick('folder')}>
            <FolderIcon className="h-[18px] w-[18px]" />
            <span>Add a folder</span>
          </button>
          <p className="px-3 pt-2 text-[11px] leading-snug text-[var(--muted)]">Drop files or paste a link anywhere on this page.</p>
        </div>
      </nav>
      <div className="music-content">{body}</div>
      <ContextMenu menu={menu} onClose={closeMenu} />
      <LinkJobs />
      <PlaylistPicker />
      <FixDialog />
      {naming && (
        <NameDialog
          title={naming.mode === 'new' ? 'New playlist' : 'Rename playlist'}
          initial={naming.mode === 'rename' ? (state.collections.playlists.find((item) => item.id === naming.id)?.name ?? '') : ''}
          action={naming.mode === 'new' ? 'Create' : 'Save'}
          onClose={() => setNaming(null)}
          onSubmit={(name) => {
            if (naming.mode === 'new') {
              const id = music.createPlaylist(name)
              music.show('playlists', { kind: 'playlist', key: id })
            } else if (naming.id) music.renamePlaylist(naming.id, name)
          }}
        />
      )}
      <Notice />
      {dropping && (
        <div className="drop-frost" aria-hidden="true">
          <div className="drop-ring" />
          <div className="drop-card">
            <Cover base={base} track={null} seed="on this device" className="h-28 w-28 rounded-2xl" />
            <p className="mt-5 text-[22px] font-semibold text-white">Drop to add to your library</p>
            <p className="mt-1 text-[13.5px] text-white/60">Folders are searched for songs too.</p>
          </div>
        </div>
      )}
    </div>
  )
}

function Scroller({ scrollRef, children }: { scrollRef: RefObject<HTMLDivElement | null>; children: ReactNode }) {
  return (
    <div ref={scrollRef} className="scroll h-full overflow-y-auto">
      {children}
    </div>
  )
}

function Hero({
  base,
  coverTrack,
  seed,
  round = false,
  kicker,
  title,
  subtitle,
  meta,
  ids,
  tools,
  onBack,
}: {
  base: string
  coverTrack: Track | null
  seed: string
  round?: boolean
  kicker: string
  title: string
  subtitle?: ReactNode
  meta: Array<string | null>
  ids: string[]
  tools?: ReactNode
  onBack?: () => void
}) {
  return (
    <header className="music-hero">
      {onBack && (
        <button type="button" className="linkish mb-4 block" onClick={onBack}>
          ← Back
        </button>
      )}
      <div className="flex flex-wrap items-end gap-6">
        <Cover base={base} track={coverTrack} seed={seed} round={round} className="h-[168px] w-[168px] shrink-0 rounded-[10px] shadow-2xl" />
        <div className="min-w-0 flex-1">
          <p className="kicker">{kicker}</p>
          <h1 className="mt-2 truncate text-[30px] font-semibold leading-tight" title={title}>
            {title}
          </h1>
          {subtitle && <p className="mt-1 truncate text-[16px] text-[var(--muted)]">{subtitle}</p>}
          <div className="mt-3 flex flex-wrap gap-1.5">
            {meta.filter(Boolean).map((item) => (
              <Pill key={item}>{item}</Pill>
            ))}
          </div>
          <div className="mt-5 flex flex-wrap items-center gap-2">
            <button type="button" className="music-primary" disabled={ids.length === 0} onClick={() => music.playList(ids, 0)}>
              <PlayIcon className="h-4 w-4" />
              Play
            </button>
            <button type="button" className="music-secondary" disabled={ids.length === 0} onClick={() => music.playList(ids, 0, true)}>
              <ShuffleIcon className="h-4 w-4" />
              Shuffle
            </button>
            <div className="ml-auto">{tools}</div>
          </div>
        </div>
      </div>
    </header>
  )
}

function Toolbar({ title, count, query, onQuery }: { title: string; count: string; query: string; onQuery: (value: string) => void }) {
  return (
    <header className="flex flex-wrap items-end gap-4 px-8 pb-6 pt-8">
      <div className="mr-auto">
        <h1 className="text-[30px] font-semibold leading-tight">{title}</h1>
        <p className="mt-1 text-sm text-[var(--muted)]">{count}</p>
      </div>
      <SearchField query={query} onQuery={onQuery} />
    </header>
  )
}

function SearchField({ query, onQuery }: { query: string; onQuery: (value: string) => void }) {
  return (
    <label className="music-search">
      <SearchIcon className="h-4 w-4 text-[var(--muted)]" />
      <input
        value={query}
        placeholder="Search your music"
        aria-label="Search your music"
        spellCheck={false}
        onChange={(event) => onQuery(event.target.value)}
        onKeyDown={(event) => {
          if (event.key === 'Escape' && query) {
            event.stopPropagation()
            onQuery('')
          }
        }}
      />
    </label>
  )
}

function AlbumCard({ album, base }: { album: Album; base: string }) {
  return (
    <div className="album-card group">
      <button type="button" className="block w-full text-left" onClick={() => music.show('albums', { kind: 'album', key: album.key })}>
        <Cover base={base} track={album.tracks.find((track) => track.cover) ?? album.tracks[0] ?? null} seed={album.title} className="aspect-square w-full rounded-md" />
        <span className="mt-3 block truncate text-sm font-semibold">{album.title}</span>
        <span className="block truncate text-xs text-[var(--muted)]">
          {album.artist}
          {album.year ? ` · ${album.year}` : ''}
        </span>
      </button>
      <button
        type="button"
        className="album-play"
        aria-label={`Play ${album.title}`}
        onClick={() => music.playList(album.tracks.map((track) => track.id), 0)}
      >
        <PlayIcon className="h-5 w-5" />
      </button>
    </div>
  )
}

function QueueView({ onMenu, trackMenu }: { onMenu: (menu: MenuState) => void; trackMenu: (track: Track, list: string[], at: number) => MenuItem[] }) {
  const { queue, index, byId, base, playing } = useMusic()
  const [dragFrom, setDragFrom] = useState<number | null>(null)
  const [dragOver, setDragOver] = useState<number | null>(null)
  const current = queue[index] ? byId.get(queue[index]!) ?? null : null
  const upcoming = queue.slice(index + 1, index + 1 + 500)
  const upcomingDuration = queue.slice(index + 1).reduce((sum, id) => sum + (byId.get(id)?.duration ?? 0), 0)

  return (
    <div className="px-8 pb-12 pt-8">
      <div className="flex flex-wrap items-end gap-4">
        <div className="mr-auto">
          <h1 className="text-[30px] font-semibold leading-tight">Queue</h1>
          <p className="mt-1 text-sm text-[var(--muted)]">Drag songs to change the order.</p>
        </div>
        <button type="button" className="music-secondary" disabled={upcoming.length === 0} onClick={() => music.clearUpcoming()}>
          Clear up next
        </button>
      </div>
      <p className="kicker mt-8">Now playing</p>
      {current ? (
        <div className="queue-row mt-2" data-current="true">
          <EqualizerBars playing={playing} />
          <Cover base={base} track={current} className="h-10 w-10 rounded-md" />
          <span className="min-w-0 flex-1">
            <span className="block truncate font-medium text-[var(--accent)]">{current.title}</span>
            <span className="block truncate text-xs text-[var(--muted)]">{current.artist}</span>
          </span>
          <span className="text-xs tabular-nums text-[var(--muted)]">{formatTime(current.duration)}</span>
        </div>
      ) : (
        <p className="mt-2 text-sm text-[var(--muted)]">Nothing is playing.</p>
      )}
      <div className="mt-8 flex items-baseline justify-between">
        <p className="kicker">Up next</p>
        {upcoming.length > 0 && (
          <p className="text-xs text-[var(--muted)]">
            {songCount(queue.length - index - 1)} · {formatTotal(upcomingDuration)}
          </p>
        )}
      </div>
      {upcoming.length === 0 ? (
        <p className="mt-2 text-sm text-[var(--muted)]">The queue ends after this song.</p>
      ) : (
        <div className="mt-2 flex flex-col">
          {upcoming.map((id, offset) => {
            const at = index + 1 + offset
            const track = byId.get(id)
            if (!track) return null
            return (
              <div
                key={`${id}-${at}`}
                className="queue-row"
                data-over={dragOver === at && dragFrom !== at}
                draggable
                onDragStart={(event) => {
                  event.dataTransfer.effectAllowed = 'move'
                  event.dataTransfer.setData('text/plain', String(at))
                  setDragFrom(at)
                }}
                onDragOver={(event) => {
                  if (dragFrom === null) return
                  event.preventDefault()
                  event.stopPropagation()
                  setDragOver(at)
                }}
                onDrop={(event) => {
                  if (dragFrom === null) return
                  event.preventDefault()
                  event.stopPropagation()
                  music.move(dragFrom, at)
                  setDragFrom(null)
                  setDragOver(null)
                }}
                onDragEnd={() => {
                  setDragFrom(null)
                  setDragOver(null)
                }}
                onDoubleClick={() => music.playAt(at)}
                onContextMenu={(event) => {
                  event.preventDefault()
                  onMenu({
                    x: event.clientX,
                    y: event.clientY,
                    items: [
                      { label: 'Play now', onSelect: () => music.playAt(at) },
                      { label: 'Remove from queue', onSelect: () => music.removeAt(at) },
                      ...trackMenu(track, [track.id], 0).filter((item) =>
                        ['Add to favorites', 'Remove from favorites', 'Add to playlist', 'Go to album', 'Go to artist'].includes(item.label),
                      ),
                    ],
                  })
                }}
              >
                <span className="queue-grip">
                  <GripIcon className="h-4 w-4" />
                </span>
                <Cover base={base} track={track} className="h-10 w-10 rounded-md" />
                <button type="button" className="min-w-0 flex-1 text-left" onClick={() => music.playAt(at)}>
                  <span className="block truncate font-medium">{track.title}</span>
                  <span className="block truncate text-xs text-[var(--muted)]">{track.artist}</span>
                </button>
                <span className="text-xs tabular-nums text-[var(--muted)]">{formatTime(track.duration)}</span>
                <button type="button" className="linkish px-2" aria-label={`Remove ${track.title} from the queue`} onClick={() => music.removeAt(at)}>
                  Remove
                </button>
              </div>
            )
          })}
          {queue.length - index - 1 > upcoming.length && (
            <p className="mt-3 text-xs text-[var(--muted)]">
              {(queue.length - index - 1 - upcoming.length).toLocaleString()} more songs after these.
            </p>
          )}
        </div>
      )}
    </div>
  )
}

function EmptyLibrary() {
  return (
    <div className="flex h-full flex-col items-center justify-center p-10 text-center">
      <Cover base="" track={null} seed="on this device" className="h-32 w-32 rounded-2xl shadow-2xl" />
      <h1 className="mt-6 text-[26px] font-semibold">Bring your music</h1>
      <p className="mt-2 max-w-md text-[15px] text-[var(--muted)]">
        Search for any song, paste a Spotify, Apple Music, or YouTube link, or add files from your computer. Songs play with no ads and stay available
        offline.
      </p>
      <div className="mt-6 w-full max-w-xl">
        <LinkBox wide autoFocus />
      </div>
      <div className="mt-4 flex gap-2">
        <button type="button" className="music-primary" onClick={() => void music.pick('folder')}>
          <FolderIcon className="h-4 w-4" />
          Add a folder
        </button>
        <button type="button" className="music-secondary" onClick={() => void music.pick('files')}>
          <PlusIcon className="h-4 w-4" />
          Add songs
        </button>
      </div>
      <p className="mt-4 text-xs text-[var(--muted)]">Or drop files here. MP3, FLAC, M4A, OGG, Opus, WAV, and WebM work.</p>
    </div>
  )
}

function NoMatches({ query }: { query: string }) {
  return <p className="px-8 py-10 text-sm text-[var(--muted)]">{query ? `Nothing in your library matches "${query}".` : 'Nothing here yet.'}</p>
}

function Missing({ label, onBack }: { label: string; onBack: () => void }) {
  return (
    <div className="flex h-full flex-col items-center justify-center gap-3 p-10 text-center">
      <p className="text-sm text-[var(--muted)]">{label}</p>
      <button type="button" className="music-secondary" onClick={onBack}>
        Go back
      </button>
    </div>
  )
}
