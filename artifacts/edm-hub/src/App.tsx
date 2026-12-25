import { createPortal } from 'react-dom';
import { type FormEvent, type ReactNode, Suspense, lazy, useEffect, useMemo, useRef, useState } from 'react';
import { MutationCache, QueryCache, QueryClient, QueryClientProvider, useQueryClient } from '@tanstack/react-query';
import { ErrorBoundary } from '@/components/error-boundary';
import { Toaster } from '@/components/ui/toaster';
import { TooltipProvider } from '@/components/ui/tooltip';
import {
  getGetArtistQueryKey,
  getGetCurrentUserQueryKey,
  getGetDashboardQueryKey,
  getGetGameSessionQueryKey,
  getGetLeaderboardQueryKey,
  getGetRecommendationsQueryKey,
  getListRecentListensQueryKey,
  getListArtistsQueryKey,
  getListActivityQueryKey,
  getListGameArtistsQueryKey,
  getListGenresQueryKey,
  getListPlaylistsQueryKey,
  getGetPlaylistQueryKey,
  getSearchCatalogQueryKey,
  GameStartInputDifficulty,
  GameStartInputRounds,
  useAnswerGameQuestion,
  useGetArtist,
  useGetCurrentUser,
  useLogin,
  useLogout,
  useSignup,
  useGetDashboard,
  useGetGameSession,
  useGetLeaderboard,
  useGetRecommendations,
  useHealthCheck,
  useListActivity,
  useListArtists,
  useListRecentListens,
  useListGameArtists,
  useListGenres,
  useListPlaylists,
  useGetPlaylist,
  useCreatePlaylist,
  useRenamePlaylist,
  useDeletePlaylist,
  useAddPlaylistTrack,
  useRemovePlaylistTrack,
  useSearchCatalog,
  useStartGame,
  useToggleArtistFavorite,
  type Artist,
  type Track,
  type GameQuestion,
  type GameSession,
  type LeaderboardEntry,
  type User,
} from '@workspace/api-client-react';
import {
  Activity,
  ArrowUpRight,
  BarChart3,
  ChevronDown,
  ChevronRight,
  CircleHelp,
  Disc3,
  Headphones,
  Heart,
  Library as LibraryIcon,
  ListMusic,
  ListPlus,
  Menu,
  Music2,
  Pause,
  Pencil,
  Play,
  Plus,
  Search,
  SkipBack,
  SkipForward,
  SlidersHorizontal,
  Sparkles,
  Trash2,
  Trophy,
  UserRound,
  X,
  Zap,
} from 'lucide-react';
import { ThemeToggle } from '@/components/theme-toggle';
import { Link, Route, Switch, useLocation } from 'wouter';
import NotFound from '@/pages/not-found';
import { PlayerProvider, usePlayer } from '@/lib/player';
import { useClip } from '@/lib/clip';

// The mixer pulls in the audio engine, beat detector and time-stretch worklet, so it loads on demand.
const MixerPage = lazy(() => import('@/pages/mixer/mixer-page'));
import { toast } from '@/hooks/use-toast';

function httpStatus(error: unknown): number | undefined {
  return (error as { status?: number } | null)?.status;
}

function errorMessage(error: unknown, fallback: string): string {
  const data = (error as { data?: { error?: unknown } } | null)?.data;
  return typeof data?.error === 'string' ? data.error : fallback;
}

// A 401 from any request other than the session check means the session ended: re-check it,
// which sends the user back to the sign-in screen.
const meKey = getGetCurrentUserQueryKey();
const recheckSession = () => queryClient.invalidateQueries({ queryKey: meKey });
const queryClient: QueryClient = new QueryClient({
  queryCache: new QueryCache({
    onError: (error, query) => {
      if (httpStatus(error) === 401 && query.queryKey[0] !== meKey[0]) recheckSession();
    },
  }),
  mutationCache: new MutationCache({
    onError: error => {
      // Only when already signed in; a wrong password on the sign-in form is not a lost session.
      if (httpStatus(error) === 401 && queryClient.getQueryData(meKey)) recheckSession();
    },
  }),
});
const colors = ['#c7ff23', '#ff3b9d', '#16d9d2', '#ff793f', '#a78bfa'];

function LoadingBlock({ label = 'Tuning the signal...' }: { label?: string }) {
  return <div className="ink-border bg-card p-6" data-testid="status-loading"><div className="h-3 w-28 animate-pulse bg-muted" /><div className="mt-4 h-8 w-3/4 animate-pulse bg-muted" /><p className="zine-label mt-5 text-muted-foreground">{label}</p></div>;
}

function QueryError({ onRetry }: { onRetry: () => void }) {
  return <div className="ink-border bg-[#ff793f] p-6 text-foreground" data-testid="status-error"><p className="zine-label">Signal lost / 404</p><h3 className="display mt-3 text-3xl">The booth went quiet.</h3><p className="mt-3 text-sm">We couldn’t load this crate. Try the connection again.</p><button onClick={onRetry} className="ink-border mt-5 bg-background px-4 py-2 text-sm font-bold hover:bg-primary" data-testid="button-retry">RECONNECT</button></div>;
}

function EmptyState({ title, detail }: { title: string; detail: string }) {
  return <div className="ink-border bg-card p-8 text-center" data-testid="status-empty"><Disc3 className="mx-auto mb-4 h-9 w-9" /><p className="zine-label">Nothing in the pile yet</p><h3 className="display mt-3 text-3xl">{title}</h3><p className="mx-auto mt-3 max-w-md text-sm text-muted-foreground">{detail}</p></div>;
}

function AuthPage() {
  const qc = useQueryClient();
  const [mode, setMode] = useState<'login' | 'signup'>('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [password, setPassword] = useState('');
  const [error, setError] = useState<string | null>(null);
  const signup = useSignup();
  const login = useLogin();
  const pending = signup.isPending || login.isPending;
  const finish = (user: User) => { qc.removeQueries({ predicate: q => q.queryKey[0] !== meKey[0] }); qc.setQueryData(meKey, user); };
  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (pending) return;
    setError(null);
    if (mode === 'signup') {
      signup.mutate({ data: { username, email, password } }, { onSuccess: finish, onError: err => setError(errorMessage(err, 'Could not create your account.')) });
    } else {
      login.mutate({ data: { username, password } }, { onSuccess: finish, onError: err => setError(httpStatus(err) === 401 ? 'Wrong username or password.' : errorMessage(err, 'Could not sign you in.')) });
    }
  };
  const field = 'ink-border mt-2 w-full bg-card px-3 py-3 text-sm font-bold outline-none focus:bg-primary/20';
  return <div className="paper-grain grid min-h-[100dvh] place-items-center bg-background px-5 py-10">
    <div className="w-full max-w-md">
      <div className="mb-8 flex items-center gap-3"><span className="grid h-12 w-12 place-items-center border-2 border-foreground bg-primary text-xl font-black"><Music2 /></span><span className="display text-3xl tracking-[-.08em]">EDM HUB<span className="text-primary">.</span></span></div>
      <form onSubmit={submit} className="ink-border hard-shadow animate-rise bg-card p-6 md:p-8" data-testid="form-auth">
        <p className="zine-label">{mode === 'login' ? 'Back to the booth' : 'New crate digger'}</p>
        <h1 className="display mt-3 text-5xl">{mode === 'login' ? 'Sign in.' : 'Join up.'}</h1>
        <label className="mt-6 block"><span className="zine-label">Username</span><input value={username} onChange={e => setUsername(e.target.value)} required minLength={mode === 'signup' ? 3 : undefined} maxLength={30} autoComplete="username" className={field} data-testid="input-username" /></label>
        {mode === 'signup' && <label className="mt-5 block"><span className="zine-label">Email</span><input type="email" value={email} onChange={e => setEmail(e.target.value)} required autoComplete="email" className={field} data-testid="input-email" /></label>}
        <label className="mt-5 block"><span className="zine-label">Password{mode === 'signup' ? ' (8+ characters)' : ''}</span><span className="relative block"><input type={showPassword ? 'text' : 'password'} value={password} onChange={e => setPassword(e.target.value)} required minLength={mode === 'signup' ? 8 : undefined} maxLength={128} autoComplete={mode === 'signup' ? 'new-password' : 'current-password'} className={`${field} pr-20`} data-testid="input-password" /><button type="button" onClick={() => setShowPassword(v => !v)} aria-pressed={showPassword} className="zine-label absolute right-3 top-1/2 -translate-y-1/2 underline" data-testid="button-toggle-password">{showPassword ? 'HIDE' : 'SHOW'}</button></span></label>
        {error && <p className="ink-border mt-5 bg-[#ff793f] px-3 py-2 text-sm font-bold" role="alert" data-testid="text-auth-error">{error}</p>}
        <button type="submit" disabled={pending} className="ink-border mt-6 w-full bg-primary px-4 py-3 text-sm font-bold hover:bg-card disabled:opacity-60" data-testid="button-auth-submit">{pending ? 'ONE MOMENT...' : mode === 'login' ? 'SIGN IN' : 'CREATE ACCOUNT'}</button>
        <button type="button" onClick={() => { setMode(mode === 'login' ? 'signup' : 'login'); setError(null); }} className="zine-label mt-5 block w-full text-center underline" data-testid="button-auth-switch">{mode === 'login' ? 'No account? Create one' : 'Have an account? Sign in'}</button>
      </form>
    </div>
  </div>;
}

function AuthGate({ children }: { children: ReactNode }) {
  const me = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey(), retry: false, staleTime: Infinity } });
  if (me.isLoading) return <div className="grid min-h-[100dvh] place-items-center bg-background px-5"><div className="w-full max-w-sm"><LoadingBlock /></div></div>;
  if (me.isError && httpStatus(me.error) === 401) return <AuthPage />;
  if (me.isError || !me.data) return <div className="grid min-h-[100dvh] place-items-center bg-background px-5"><div className="w-full max-w-sm"><QueryError onRetry={() => me.refetch()} /></div></div>;
  return <>{children}</>;
}

function Shell({ children }: { children: ReactNode }) {
  const [location] = useLocation();
  const [mobileOpen, setMobileOpen] = useState(false);
  const { data: user } = useGetCurrentUser({ query: { queryKey: getGetCurrentUserQueryKey(), retry: false, staleTime: Infinity } });
  const logout = useLogout();
  const { spotify } = usePlayer();
  useEffect(() => {
    // Spotify sends the browser back here with ?spotify=connected|error.
    const result = new URLSearchParams(window.location.search).get('spotify');
    if (!result) return;
    window.history.replaceState(null, '', window.location.pathname);
    if (result === 'connected') toast({ title: 'Spotify connected', description: 'Full tracks will play when your account allows it.' });
    else toast({ title: 'Spotify connection failed', description: 'Try connecting again.', variant: 'destructive' });
  }, []);
  const nav = [
    { href: '/', label: 'Overview', icon: BarChart3 },
    { href: '/discover', label: 'Discover', icon: Search },
    { href: '/game', label: 'Guess the Track', icon: CircleHelp },
    { href: '/leaderboard', label: 'Leaderboard', icon: Trophy },
    { href: '/library', label: 'My Library', icon: LibraryIcon },
    { href: '/mixer', label: 'Mixer', icon: SlidersHorizontal },
    { href: '/profile', label: 'Profile', icon: UserRound },
  ];
  return <div className="paper-grain min-h-[100dvh] bg-background pb-24">
    <aside className={`fixed inset-y-0 left-0 z-40 flex w-[252px] flex-col bg-sidebar px-5 py-6 text-sidebar-foreground transition-transform md:translate-x-0 ${mobileOpen ? 'translate-x-0' : '-translate-x-full'}`}>
      <div className="mb-12 flex items-center justify-between"><Link href="/" className="flex items-center gap-3" data-testid="link-logo"><span className="grid h-10 w-10 place-items-center border-2 border-primary bg-primary text-xl font-black text-sidebar"><Music2 /></span><span className="display text-2xl tracking-[-.08em]">EDM<br />HUB<span className="text-primary">.</span></span></Link><button className="md:hidden" onClick={() => setMobileOpen(false)} data-testid="button-close-menu"><X /></button></div>
      <div className="zine-label mb-3 text-primary">Your frequency</div>
      <nav className="space-y-1" aria-label="Main navigation">{nav.map(({ href, label, icon: Icon }) => <Link key={href} href={href} onClick={() => setMobileOpen(false)} className={`flex items-center gap-3 border-2 border-transparent px-3 py-3 text-sm font-bold transition hover:border-primary hover:bg-primary/10 ${location === href ? 'border-primary bg-primary text-sidebar' : ''}`} data-testid={`link-nav-${label.toLowerCase().replaceAll(' ', '-')}`}><Icon size={18} strokeWidth={2.3} /><span>{label}</span>{location === href && <ChevronRight className="ml-auto" size={16} />}</Link>)}</nav>
      <div className="mt-auto border-t border-sidebar-foreground/30 pt-5"><div className="zine-label text-sidebar-foreground/60">Session status</div><div className="mt-3 flex items-center gap-2 text-sm"><span className="h-2 w-2 rounded-full bg-primary" /> Live crate active</div>{user && <div className="mt-4 flex items-center justify-between gap-2 border border-sidebar-foreground/40 px-2 py-2"><span className="truncate text-xs font-bold" data-testid="text-current-user">{user.username}</span><button onClick={() => logout.mutate(undefined, { onSettled: () => window.location.assign('/') })} disabled={logout.isPending} className="zine-label shrink-0 text-primary underline" data-testid="button-logout">Sign out</button></div>}<div className="mt-3 flex items-center justify-between gap-2 border border-sidebar-foreground/40 px-2 py-2"><span className="zine-label text-sidebar-foreground/70" data-testid="text-spotify-status">{spotify.connected ? (spotify.ready ? 'Spotify live' : 'Spotify linking') : 'Spotify'}</span><button onClick={spotify.connected ? spotify.disconnect : spotify.connect} disabled={spotify.busy} className="zine-label shrink-0 text-primary underline disabled:opacity-60" data-testid="button-spotify-toggle">{spotify.connected ? 'Disconnect' : 'Connect'}</button></div><div className="mt-5 flex gap-2"><span className="border border-sidebar-foreground/40 px-2 py-1 text-[10px]">V. 02</span><span className="border border-sidebar-foreground/40 px-2 py-1 text-[10px]">SF / 2024</span></div></div>
    </aside>
    {mobileOpen && <button className="fixed inset-0 z-30 bg-black/40 md:hidden" onClick={() => setMobileOpen(false)} aria-label="Close navigation" data-testid="button-overlay-close" />}
    <main className="md:pl-[252px]"><header className="sticky top-0 z-20 flex h-[72px] items-center justify-between border-b-2 border-foreground bg-background/95 px-5 backdrop-blur md:px-9"><button className="md:hidden" onClick={() => setMobileOpen(true)} data-testid="button-open-menu"><Menu /></button><div className="hidden items-center gap-2 md:flex"><span className="zine-label">EDM HUB /</span><span className="text-sm font-bold capitalize">{location === '/' ? 'overview' : location.slice(1)}</span></div><div className="ml-auto flex items-center gap-3"><div className="hidden items-center gap-2 border-2 border-foreground bg-card px-3 py-2 sm:flex"><span className="h-2 w-2 rounded-full bg-[#ff3b9d]" /><span className="zine-label">Broadcasting now</span></div><ThemeToggle /><Link href="/profile" className="grid h-9 w-9 place-items-center border-2 border-foreground bg-primary font-bold" data-testid="link-header-profile">AJ</Link></div></header>{children}</main>
    <Player />
  </div>;
}

function formatTime(seconds: number) {
  if (!Number.isFinite(seconds) || seconds < 0) return '00:00';
  const m = Math.floor(seconds / 60);
  const sec = Math.floor(seconds % 60);
  return `${String(m).padStart(2, '0')}:${String(sec).padStart(2, '0')}`;
}

function Cover({ track, className = '' }: { track: Track; className?: string }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [track.coverUrl]);
  if (track.coverUrl && !failed) return <img src={track.coverUrl} alt="" loading="lazy" onError={() => setFailed(true)} className={`object-cover ${className}`} />;
  return <div className={className} style={{ background: track.color }} />;
}

function QueueMenu({ track, size = 16, className = '' }: { track: Track; size?: number; className?: string }) {
  const player = usePlayer();
  const [open, setOpen] = useState(false);
  const ref = useRef<HTMLDivElement>(null);
  const menuRef = useRef<HTMLDivElement>(null);
  const [pos, setPos] = useState<{ top?: number; bottom?: number; right: number } | null>(null);
  const toggleMenu = () => {
    if (open) { setOpen(false); return; }
    const r = ref.current?.getBoundingClientRect();
    if (!r) return;
    const right = window.innerWidth - r.right;
    // Open upwards when there is no room below (e.g. the last row of a scrolling list).
    setPos(window.innerHeight - r.bottom < 110 ? { bottom: window.innerHeight - r.top + 4, right } : { top: r.bottom + 4, right });
    setOpen(true);
  };
  useEffect(() => {
    if (!open) return;
    const close = () => setOpen(false);
    window.addEventListener('resize', close);
    window.addEventListener('scroll', close, true);
    return () => { window.removeEventListener('resize', close); window.removeEventListener('scroll', close, true); };
  }, [open]);
  useEffect(() => {
    if (!open) return;
    const onDown = (e: MouseEvent) => { const t = e.target as Node; if (!ref.current?.contains(t) && !menuRef.current?.contains(t)) setOpen(false); };
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); setOpen(false); } };
    document.addEventListener('mousedown', onDown);
    document.addEventListener('keydown', onKey, true);
    return () => { document.removeEventListener('mousedown', onDown); document.removeEventListener('keydown', onKey, true); };
  }, [open]);
  const pick = (e: React.MouseEvent, fn: (t: Track) => void, title: string) => {
    e.stopPropagation();
    fn(track);
    setOpen(false);
    toast({ title, description: track.title });
  };
  const itemCls = 'block w-full px-3 py-2 text-left text-xs font-bold hover:bg-primary';
  return <div ref={ref} className="relative shrink-0" onClick={e => e.stopPropagation()}>
    <button type="button" onClick={toggleMenu} className={`grid place-items-center border-2 border-foreground bg-background hover:bg-primary ${className}`} aria-label={`Queue options for ${track.title}`} aria-haspopup="menu" aria-expanded={open} data-testid={`button-queue-menu-${track.id}`}><ListPlus size={size} /></button>
    {open && pos && createPortal(<div ref={menuRef} role="menu" style={pos} onClick={e => e.stopPropagation()} className="fixed z-[70] w-40 border-2 border-foreground bg-background hard-shadow">
      <button role="menuitem" type="button" className={itemCls} onClick={e => pick(e, player.playNext, 'Playing next')} data-testid={`button-play-next-${track.id}`}>PLAY NEXT</button>
      <button role="menuitem" type="button" className={`${itemCls} border-t-2 border-foreground`} onClick={e => pick(e, player.addToQueue, 'Added to queue')} data-testid={`button-add-queue-${track.id}`}>ADD TO QUEUE</button>
    </div>, document.body)}
  </div>;
}

function QueuePanel({ onClose }: { onClose: () => void }) {
  const player = usePlayer();
  const { userQueue, current } = player;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    return () => document.removeEventListener('keydown', onKey);
  }, [onClose]);
  return <section role="dialog" aria-label="Queue" className="absolute bottom-full right-4 mb-2 flex max-h-[60vh] w-[22rem] max-w-[calc(100vw-2rem)] flex-col border-2 border-foreground bg-background hard-shadow" data-testid="panel-queue">
    <div className="flex items-center justify-between border-b-2 border-foreground px-3 py-2"><p className="zine-label">Up next / {userQueue.length}</p><div className="flex items-center gap-2">{userQueue.length > 0 && <button onClick={player.clearQueue} className="text-xs font-bold underline" data-testid="button-clear-queue">CLEAR</button>}<button onClick={onClose} aria-label="Close queue"><X size={16} /></button></div></div>
    {current && <div className="border-b-2 border-foreground bg-card px-3 py-2"><p className="zine-label opacity-70">Now playing</p><p className="truncate text-sm font-bold">{current.title}</p><p className="truncate text-xs text-muted-foreground">{current.artistName}</p></div>}
    <div className="min-h-0 flex-1 overflow-y-auto">{userQueue.length ? userQueue.map((t, i) => <div key={`${t.id}-${i}`} className="flex items-center gap-2 border-b border-foreground/30 px-3 py-2" data-testid={`row-queue-${i}`}><Cover track={t} className="h-8 w-8 shrink-0 border-2 border-foreground" /><div className="min-w-0 flex-1"><p className="truncate text-sm font-bold">{t.title}</p><p className="truncate text-xs text-muted-foreground">{t.artistName}</p></div><button onClick={() => player.playFromQueue(i)} className="grid h-7 w-7 place-items-center border-2 border-foreground bg-primary" aria-label={`Play ${t.title} now`}><Play size={12} fill="currentColor" /></button><button onClick={() => player.removeFromQueue(i)} className="grid h-7 w-7 place-items-center border-2 border-foreground bg-background hover:bg-[#ff793f]" aria-label={`Remove ${t.title} from queue`}><X size={12} /></button></div>) : <p className="px-3 py-6 text-center text-xs text-muted-foreground">Nothing queued. Use the list-plus button on any track to play it next or add it here.</p>}</div>
    <p className="border-t-2 border-foreground px-3 py-2 text-[11px] text-muted-foreground">After your queue, playback continues with the list you started from.</p>
  </section>;
}

function TrackPlayButton({ track, queue, className = '', size = 16 }: { track: Track; queue?: Track[]; className?: string; size?: number }) {
  const player = usePlayer();
  const active = player.current?.id === track.id;
  const isPlaying = active && player.playing;
  if (!player.canPlay(track)) return null;
  return <><button onClick={e => { e.stopPropagation(); player.playTrack(track, queue); }} className={`grid shrink-0 place-items-center border-2 border-foreground bg-primary hover:bg-card ${className}`} aria-label={`${isPlaying ? 'Pause' : 'Play'} ${track.title}`} data-testid={`button-play-${track.id}`}>{isPlaying ? <Pause size={size} fill="currentColor" /> : <Play size={size} fill="currentColor" />}</button><QueueMenu track={track} size={size} className={className} /></>;
}

function Player() {
  const player = usePlayer();
  const radioParams = { limit: 50 };
  const radio = useListArtists(radioParams, { query: { queryKey: getListArtistsQueryKey(radioParams) } });
  const radioQueue = useMemo(() => (radio.data ?? []).map(a => a.topTrack).filter(player.canPlay), [radio.data, player.canPlay]);
  const [queueOpen, setQueueOpen] = useState(false);
  const { current, playing, loading, error, currentTime, duration, volume } = player;
  const onToggle = () => {
    if (current) player.toggle();
    else if (radioQueue.length) player.playTrack(radioQueue[0], radioQueue);
  };
  const totalLabel = duration > 0 ? formatTime(duration) : current?.duration ?? '00:00';
  const shownTime = duration > 0 ? Math.min(currentTime, duration) : currentTime;
  const progress = duration > 0 ? (shownTime / duration) * 100 : 0;
  const btn = 'grid shrink-0 place-items-center border-2 border-foreground bg-background hover:bg-card disabled:opacity-40';
  return <div className="fixed bottom-0 left-0 right-0 z-30 border-t-2 border-foreground bg-[#ff3b9d] px-4 py-3 md:left-[252px]"><div className="mx-auto grid max-w-[1400px] grid-cols-[1fr_auto] items-center gap-4 sm:grid-cols-[minmax(0,1fr)_auto_minmax(0,1fr)]">
    <div className="flex min-w-0 items-center gap-3">{current && <Cover track={current} className="h-12 w-12 shrink-0 border-2 border-foreground" />}<div className="min-w-0"><div className="flex items-center gap-2"><p className="truncate text-sm font-bold" data-testid="text-player-title">{current ? current.title : 'Night Shift Radio'}</p>{playing && <span className="music-eq text-foreground"><i /><i /><i /><i /></span>}</div><p className="zine-label truncate opacity-70" data-testid="text-player-subtitle">{error ?? (loading ? 'TUNING IN...' : current ? `${current.artistName} / ${current.genre}` : 'EDM HUB SELECTS / SIGNAL 004')}</p></div></div>
    <div className="flex flex-col items-center gap-2">
      <div className="flex items-center gap-3"><button onClick={player.previous} disabled={!current} className={`${btn} h-9 w-9`} aria-label="Previous track" data-testid="button-player-previous"><SkipBack size={16} fill="currentColor" /></button><button onClick={onToggle} disabled={!current && !radioQueue.length} className="grid h-11 w-11 shrink-0 place-items-center border-2 border-foreground bg-primary hover:bg-card disabled:opacity-50" aria-label={playing ? 'Pause' : 'Play'} data-testid="button-player-toggle">{playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />}</button><button onClick={player.next} disabled={!current} className={`${btn} h-9 w-9`} aria-label="Next track" data-testid="button-player-next"><SkipForward size={16} fill="currentColor" /></button></div>
      <div className="hidden items-center gap-2 sm:flex"><span className="zine-label w-10 text-right tabular-nums" data-testid="text-player-time">{formatTime(shownTime)}</span><div className="h-1.5 w-48 shrink-0 cursor-pointer bg-foreground/30 lg:w-80" role="slider" aria-label="Seek" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress)} onClick={e => { const r = e.currentTarget.getBoundingClientRect(); player.seek((e.clientX - r.left) / r.width); }}><div className="h-full bg-foreground" style={{ width: `${progress}%` }} /></div><span className="zine-label w-10 tabular-nums">{totalLabel}</span></div>
    </div>
    <div className="flex items-center justify-end gap-4"><div className="hidden items-center gap-1 lg:flex"><button onClick={() => player.setAutoDj(!player.autoDj)} className={`${btn} h-8 gap-1 px-2 text-[10px] font-bold ${player.autoDj ? 'bg-primary' : ''}`} aria-pressed={player.autoDj} aria-label="Auto-DJ: fade between tracks" title="Auto-DJ: fade out and in between tracks" data-testid="button-player-autodj"><Disc3 size={14} className={player.autoDj && playing ? 'animate-spin' : ''} />DJ</button>{player.autoDj && <select value={player.fadeSeconds} onChange={e => player.setFadeSeconds(Number(e.target.value))} className="h-8 border-2 border-foreground bg-background px-1 text-[10px] font-bold" aria-label="Fade length" data-testid="select-player-fade">{[3, 6, 9, 12].map(n => <option key={n} value={n}>{n}s</option>)}</select>}</div><input type="range" min={0} max={1} step={0.05} value={volume} onChange={e => player.setVolume(Number(e.target.value))} className="hidden w-20 shrink-0 accent-black md:block" aria-label="Volume" data-testid="input-player-volume" /><div className="relative hidden shrink-0 items-center border-l-2 border-foreground pl-4 pr-2 sm:flex">{queueOpen && <QueuePanel onClose={() => setQueueOpen(false)} />}<button onClick={() => setQueueOpen(o => !o)} className="relative p-1" aria-label="Queue" aria-expanded={queueOpen} data-testid="button-player-queue"><ListMusic size={19} />{player.userQueue.length > 0 && <span className="absolute -right-2 -top-2 z-10 grid h-4 min-w-4 place-items-center border border-foreground bg-primary px-1 text-[10px] font-bold">{player.userQueue.length}</span>}</button></div></div>
  </div></div>;
}

function PageFrame({ eyebrow, title, intro, children, accent = '#c7ff23' }: { eyebrow: string; title: string; intro?: string; children: ReactNode; accent?: string }) {
  return <div className="mx-auto max-w-[1400px] px-5 py-8 md:px-9 md:py-12"><div className="animate-rise mb-10 flex flex-col justify-between gap-5 border-b-2 border-foreground pb-8 md:flex-row md:items-end"><div><p className="zine-label mb-4 flex items-center gap-2"><span className="inline-block h-2 w-2" style={{ backgroundColor: accent }} />{eyebrow}</p><h1 className="display max-w-4xl text-6xl md:text-8xl">{title}</h1>{intro && <p className="mt-5 max-w-xl text-base text-muted-foreground">{intro}</p>}</div><div className="hidden rotate-[-4deg] border-2 border-foreground bg-[#ff793f] px-4 py-3 text-center md:block"><span className="zine-label block">Printed matter</span><span className="display text-xl">NO. 0024</span></div></div>{children}</div>;
}

function StatTile({ label, value, detail, color = '#c7ff23' }: { label: string; value: string | number; detail?: string; color?: string }) {
  return <div className="ink-border hover-lift bg-card p-5" style={{ borderTop: `9px solid ${color}` }} data-testid={`stat-${label.toLowerCase().replaceAll(' ', '-')}`}><p className="zine-label text-muted-foreground">{label}</p><div className="mt-3 flex items-end justify-between gap-2"><strong className="display text-4xl">{value}</strong>{detail && <span className="text-xs font-bold text-muted-foreground">{detail}</span>}</div></div>;
}

function ArtistCard({ artist, onFavorite, onOpen }: { artist: Artist; onFavorite: (artist: Artist) => void; onOpen: (artist: Artist) => void }) {
  return <article className="group ink-border hover-lift relative overflow-hidden bg-card" data-testid={`card-artist-${artist.id}`}><button onClick={() => onFavorite(artist)} className="absolute right-3 top-3 z-10 grid h-9 w-9 place-items-center border-2 border-foreground bg-background hover:bg-primary" aria-label={`${artist.isFavorite ? 'Remove' : 'Save'} ${artist.name}`} data-testid={`button-favorite-${artist.id}`}><Heart size={17} fill={artist.isFavorite ? 'currentColor' : 'none'} /></button><TrackPlayButton track={artist.topTrack} className="absolute right-3 top-[188px] z-10 h-9 w-9" size={15} /><button onClick={() => onOpen(artist)} className="block w-full text-left" data-testid={`button-open-artist-${artist.id}`}><div className="relative h-56 overflow-hidden" style={{ backgroundColor: artist.accent || '#c7ff23' }}><img src={artist.imageUrl} alt={artist.name} className="h-full w-full object-cover mix-blend-multiply grayscale-[.2] transition duration-500 group-hover:scale-105 group-hover:mix-blend-normal" /><span className="absolute bottom-3 left-3 border-2 border-foreground bg-primary px-2 py-1 text-[10px] font-bold uppercase">{artist.genres?.[0] || 'Electronic'}</span></div><div className="p-4"><h3 className="display text-2xl">{artist.name}</h3><p className="mt-2 line-clamp-2 text-sm text-muted-foreground">{artist.bio}</p><div className="mt-4 flex items-center justify-between border-t border-foreground/20 pt-3"><span className="zine-label">{artist.followers} fans</span><ChevronRight size={16} /></div></div></button></article>;
}

function ArtistDrawer({ artistId, onClose }: { artistId: string; onClose: () => void }) {
  const { data, isLoading, isError, refetch } = useGetArtist(artistId, { query: { queryKey: getGetArtistQueryKey(artistId) } });
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    document.addEventListener('keydown', onKey);
    const prevOverflow = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => { document.removeEventListener('keydown', onKey); document.body.style.overflow = prevOverflow; };
  }, [onClose]);
  return <div className="fixed inset-0 z-50 grid place-items-center bg-foreground/50 p-4" onClick={onClose}><section role="dialog" aria-modal="true" className="relative flex max-h-[88vh] w-full max-w-2xl flex-col overflow-hidden border-2 border-foreground bg-background hard-shadow" onClick={e => e.stopPropagation()}><button onClick={onClose} className="absolute right-3 top-3 z-10 grid h-10 w-10 place-items-center border-2 border-foreground bg-primary" aria-label="Close" data-testid="button-close-artist"><X /></button>{isLoading && <div className="p-8"><LoadingBlock label="Pulling the artist file..." /></div>}{isError && <div className="p-8"><QueryError onRetry={() => refetch()} /></div>}{data && <><div className="shrink-0 border-b-2 border-foreground p-5 pr-16 md:p-6 md:pr-16"><div className="flex items-center gap-5"><img src={data.imageUrl} alt={data.name} className="h-24 w-24 shrink-0 border-2 border-foreground object-cover md:h-32 md:w-32" /><div className="min-w-0"><p className="zine-label">Artist file / {data.genres?.join(' · ')}</p><h2 className="display mt-2 break-words text-3xl md:text-4xl">{data.name}</h2><div className="mt-3 flex items-center gap-3"><span className="border-2 border-foreground bg-[#16d9d2] px-2 py-1 text-sm font-bold">{data.followers}</span><span className="zine-label">listeners in the wild</span></div></div></div><p className="mt-4 line-clamp-2 text-sm leading-6">{data.bio}</p></div><div className="min-h-0 flex-1 overflow-y-auto overscroll-contain p-5 md:p-6"><h3 className="display text-2xl">Top tracks</h3><div className="mt-3 divide-y-2 divide-foreground border-y-2 border-foreground">{data.topTracks?.map((track, i) => <div key={track.id} className="flex items-center gap-3 py-3"><span className="zine-label w-6">0{i + 1}</span><Cover track={track} className="h-10 w-10 shrink-0" /><div className="min-w-0 flex-1"><p className="truncate font-bold">{track.title}</p><p className="zine-label text-muted-foreground">{track.genre} / {track.releaseYear}</p></div><span className="zine-label">{track.duration}</span><TrackPlayButton track={track} queue={data.topTracks} className="h-9 w-9" size={14} /></div>)}</div></div></>}</section></div>;
}

function timeAgo(iso: string) {
  const mins = Math.max(0, Math.round((Date.now() - new Date(iso).getTime()) / 60_000));
  if (mins < 1) return 'just now';
  if (mins < 60) return `${mins}m ago`;
  const hours = Math.round(mins / 60);
  if (hours < 24) return `${hours}h ago`;
  const days = Math.round(hours / 24);
  return days < 7 ? `${days}d ago` : new Date(iso).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
}

function RecentlyListened() {
  const { data, isLoading, isError, refetch } = useListRecentListens({ limit: 6 }, { query: { queryKey: getListRecentListensQueryKey({ limit: 6 }) } });
  const queue = useMemo(() => (data ?? []).map(l => l.track), [data]);
  return <section className="mt-7" data-testid="section-recently-listened"><div className="mb-4"><p className="zine-label">On repeat, lately</p><h2 className="display mt-2 text-4xl">Recently listened</h2></div>
    {isLoading ? <LoadingBlock /> : isError ? <QueryError onRetry={() => refetch()} /> : data?.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-3">{data.map(l => <div key={l.track.id} className="ink-border hover-lift flex items-center gap-4 bg-card p-3" data-testid={`row-recent-${l.track.id}`}><img src={l.artistImageUrl} alt="" className="h-16 w-16 shrink-0 border-2 border-foreground object-cover" /><div className="min-w-0 flex-1"><p className="truncate font-bold">{l.track.title}</p><p className="truncate text-sm text-muted-foreground">{l.track.artistName}</p><p className="zine-label mt-1">{timeAgo(l.playedAt)}</p></div><TrackPlayButton track={l.track} queue={queue} className="h-10 w-10" /></div>)}</div> : <EmptyState title="Nothing spinning yet." detail="Play a track from Discover or your Library and it will show up here." />}</section>;
}

function Overview() {
  const { data, isLoading, isError, refetch } = useGetDashboard({ query: { queryKey: getGetDashboardQueryKey() } });
  const { data: activity } = useListActivity({ query: { queryKey: getListActivityQueryKey() } });
  const { data: health } = useHealthCheck();
  const [drawer, setDrawer] = useState<string | null>(null);
  if (isLoading) return <PageFrame eyebrow="Your desk / loading" title="A new crate is arriving."><LoadingBlock /></PageFrame>;
  if (isError || !data) return <PageFrame eyebrow="Your desk / offline" title="The desk is waiting."><QueryError onRetry={() => refetch()} /></PageFrame>;
  return <PageFrame eyebrow={`Good afternoon, ${data.profile.username}`} title="Keep digging." intro="A quick read on your listening brain, your current obsessions, and the next track worth knowing.">{data.stats.artistOfDayId && <button type="button" onClick={() => setDrawer(data.stats.artistOfDayId!)} className="animate-rise ink-border hard-shadow hover-lift mb-5 flex w-full items-center gap-5 p-5 text-left md:p-7" style={{ background: data.stats.artistOfDayAccent || '#c7ff23' }} data-testid="button-artist-of-day"><img src={data.stats.artistOfDayImageUrl || ''} alt="" className="h-24 w-24 shrink-0 border-2 border-foreground object-cover md:h-32 md:w-32" /><div className="min-w-0 flex-1"><p className="zine-label">Artist of the day</p><h2 className="display mt-3 break-words text-3xl md:text-5xl">{data.stats.artistOfDay}</h2></div><span className="hidden shrink-0 border-2 border-foreground bg-primary px-3 py-2 text-xs font-bold sm:inline">DISCOVER SONGS <ArrowUpRight className="inline" size={14} /></span></button>}<div className="animate-rise delay-1 ink-border hard-shadow flex w-full items-center gap-5 bg-[#ff3b9d] p-5 md:p-7" data-testid="card-artist-of-week">{data.stats.artistOfWeekImageUrl ? <img src={data.stats.artistOfWeekImageUrl} alt="" className="h-24 w-24 shrink-0 border-2 border-foreground object-cover md:h-32 md:w-32" /> : <div className="grid h-24 w-24 shrink-0 place-items-center border-2 border-foreground bg-background md:h-32 md:w-32"><Sparkles /></div>}<div className="min-w-0 flex-1"><p className="zine-label">Your artist of the week</p><h2 className="display mt-3 break-words text-3xl md:text-5xl">{data.stats.artistOfWeek}</h2>{!data.stats.artistOfWeekId && <p className="zine-label mt-2">Play some tracks to find out</p>}</div>{data.stats.artistOfWeekId && <button type="button" onClick={() => setDrawer(data.stats.artistOfWeekId!)} className="hidden shrink-0 border-2 border-foreground bg-primary px-3 py-2 text-xs font-bold sm:inline" data-testid="link-discover-week">DISCOVER SONGS <ArrowUpRight className="inline" size={14} /></button>}</div><div className="mt-7 grid gap-5 lg:grid-cols-[1.15fr_.85fr]"><section className="ink-border bg-card p-5 md:p-7"><div className="flex items-center justify-between"><div><p className="zine-label">Knowledge map</p><h2 className="display mt-2 text-3xl">Your genres in rotation</h2></div><span className="border-2 border-foreground bg-primary px-2 py-1 text-[10px] font-bold">LIVE DATA</span></div><div className="mt-7 space-y-5">{data.genreBreakdown?.map((genre, i) => <div key={genre.genre} data-testid={`row-genre-${i}`}><div className="mb-2 flex justify-between text-sm font-bold"><span>{genre.genre}</span><span>{genre.value}%</span></div><div className="h-4 border-2 border-foreground bg-muted"><div className="h-full" style={{ width: `${Math.min(100, genre.value)}%`, background: genre.color || colors[i % colors.length] }} /></div></div>)}</div></section><section className="ink-border bg-[#16d9d2] p-5 md:p-7"><div className="flex items-center justify-between"><div><p className="zine-label">Signal / {health?.status || 'online'}</p><h2 className="display mt-2 text-3xl">Recent activity</h2></div><Activity size={25} /></div><div className="mt-5 divide-y-2 divide-foreground">{activity?.slice(0, 4).map(item => <div className="py-3" key={item.id} data-testid={`activity-${item.id}`}><p className="text-sm font-bold">{item.title}</p><p className="mt-1 text-xs">{item.detail}</p></div>) || <p className="py-6 text-sm">Your next move will appear here.</p>}</div><Link href="/profile" className="mt-5 inline-flex items-center gap-2 border-2 border-foreground bg-background px-3 py-2 text-xs font-bold" data-testid="link-view-activity">VIEW ALL <ChevronRight size={14} /></Link></section></div>{drawer && <ArtistDrawer artistId={drawer} onClose={() => setDrawer(null)} />}<RecentlyListened /><section className="mt-7"><div className="mb-4 flex items-end justify-between"><div><p className="zine-label">Saved frequency</p><h2 className="display mt-2 text-4xl">Your favorites</h2></div><Link href="/library" className="text-sm font-bold underline" data-testid="link-view-library">OPEN LIBRARY <ArrowUpRight className="inline" size={14} /></Link></div>{data.favoriteArtists?.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{data.favoriteArtists.slice(0, 4).map(artist => <ArtistCard key={artist.id} artist={artist} onFavorite={() => {}} onOpen={() => {}} />)}</div> : <EmptyState title="No repeat offenders." detail="Save an artist from Discover and they’ll land here, ready for another listen." />}</section></PageFrame>;
}

function Discover() {
  const [search, setSearch] = useState('');
  const [genre, setGenre] = useState('');
  const [drawer, setDrawer] = useState<string | null>(null);
  const genres = useListGenres({ query: { queryKey: getListGenresQueryKey() } });
  const params = useMemo(() => ({ search: search || undefined, genre: genre || undefined, limit: 24 }), [search, genre]);
  const songQuery = useDebounced(search.trim());
  const songParams = { q: songQuery, limit: 10 };
  const songs = useSearchCatalog(songParams, { query: { queryKey: getSearchCatalogQueryKey(songParams), enabled: songQuery.length > 0 } });
  const songResults = songQuery ? songs.data?.tracks ?? [] : [];
  const artists = useListArtists(params, { query: { queryKey: getListArtistsQueryKey(params) } });
  const recs = useGetRecommendations({ genres: genre || undefined }, { query: { queryKey: getGetRecommendationsQueryKey({ genres: genre || undefined }) } });
  const favorite = useToggleArtistFavorite();
  const queryClient = useQueryClient();
  const onFavorite = (artist: Artist) => favorite.mutate({ artistId: artist.id }, { onSuccess: state => { queryClient.invalidateQueries({ queryKey: getListArtistsQueryKey(params) }); queryClient.invalidateQueries({ queryKey: getGetRecommendationsQueryKey({ genres: genre || undefined }) }); queryClient.invalidateQueries({ queryKey: getGetDashboardQueryKey() }); void state; } });
  return <PageFrame eyebrow="Field notes / discovery" title="Find your next obsession." intro="Browse the artists shaping the edges of electronic music. Search by name, pull a genre thread, and follow it until the floor disappears."><div className="mb-8 grid gap-3 md:grid-cols-[1fr_auto]"><label className="flex items-center gap-3 border-2 border-foreground bg-card px-4 py-3"><Search size={20} /><input value={search} onChange={e => setSearch(e.target.value)} className="w-full bg-transparent outline-none placeholder:text-muted-foreground" placeholder="Search artists, songs, scenes..." data-testid="input-search-artists" /></label><label className="relative flex items-center border-2 border-foreground bg-[#c7ff23] px-4 py-3"><select value={genre} onChange={e => setGenre(e.target.value)} className="appearance-none bg-transparent pr-8 text-sm font-bold outline-none" data-testid="select-genre"><option value="">ALL GENRES</option>{genres.data?.map(g => <option value={g.name} key={g.id}>{g.name.toUpperCase()} / {g.count}</option>)}</select><ChevronDown className="pointer-events-none absolute right-3" size={16} /></label></div><div className="mb-10 flex gap-3 overflow-x-auto pb-2">{genres.data?.slice(0, 7).map((g, i) => <button onClick={() => setGenre(genre === g.name ? '' : g.name)} key={g.id} className={`shrink-0 border-2 border-foreground px-3 py-2 text-xs font-bold ${genre === g.name ? 'bg-[#ff3b9d]' : 'bg-card hover:bg-primary'}`} data-testid={`button-filter-${g.id}`}>{g.name}</button>)}</div>{songResults.length > 0 && <section className="mb-10" data-testid="section-song-results"><div className="mb-4"><p className="zine-label">Songs matching “{songQuery}”</p><h2 className="display mt-2 text-4xl">Tracks.</h2></div><div className="divide-y-2 divide-foreground border-2 border-foreground bg-card">{songResults.map(t => <div key={t.id} className="flex items-center gap-3 p-3" data-testid={`row-song-result-${t.id}`}><Cover track={t} className="h-14 w-14 shrink-0 border-2 border-foreground" /><div className="min-w-0 flex-1"><p className="truncate font-bold">{t.title}</p><p className="truncate text-sm text-muted-foreground">{t.artistName} · {t.genre} · {t.releaseYear}</p></div><span className="zine-label hidden sm:inline">{t.duration}</span><TrackPlayButton track={t} queue={songResults} className="h-9 w-9" size={15} /></div>)}</div></section>}{search === '' && !genre && recs.data?.length ? <section className="mb-12"><div className="mb-4 flex items-end justify-between"><div><p className="zine-label">Curated for your ears</p><h2 className="display mt-2 text-4xl">The recommendation stack</h2></div><span className="zine-label">{recs.data.length} dispatches</span></div><div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{recs.data.slice(0, 4).map(a => <ArtistCard key={a.id} artist={a} onFavorite={onFavorite} onOpen={a => setDrawer(a.id)} />)}</div></section> : null}<section><div className="mb-4 flex items-end justify-between border-t-2 border-foreground pt-7"><div><p className="zine-label">{search || genre ? 'Filtered artists' : 'All signal'}</p><h2 className="display mt-2 text-4xl">{search || genre ? 'Your results.' : 'The wider scene.'}</h2></div><span className="zine-label">{artists.data?.length || 0} artists</span></div>{artists.isLoading ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4"><LoadingBlock /><LoadingBlock /><LoadingBlock /><LoadingBlock /></div> : artists.isError ? <QueryError onRetry={() => artists.refetch()} /> : artists.data?.length ? <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{artists.data.map(a => <ArtistCard key={a.id} artist={a} onFavorite={onFavorite} onOpen={a => setDrawer(a.id)} />)}</div> : <EmptyState title="No artists on this wavelength." detail="Try a broader search or peel back the genre filter." />}</section>{drawer && <ArtistDrawer artistId={drawer} onClose={() => setDrawer(null)} />}</PageFrame>;
}

function Game() {
  const [difficulty, setDifficulty] = useState<'easy' | 'medium' | 'hard'>('medium');
  const [rounds, setRounds] = useState<5 | 10 | 20>(10);
  const [genre, setGenre] = useState('');
  const [era, setEra] = useState('');
  const [artistId, setArtistId] = useState('');
  const [sessionId, setSessionId] = useState('');
  const [current, setCurrent] = useState<GameSession | null>(null);
  const [question, setQuestion] = useState<GameQuestion | null>(null);
  const [hint, setHint] = useState(false);
  const [results, setResults] = useState<{ round: number; answer: string; title: string; picked: string; correct: boolean; points: number }[]>([]);
  const [finished, setFinished] = useState(false);
  const [answered, setAnswered] = useState<{ correct: boolean; correctId: string; points: number } | null>(null);
  const clip = useClip(12);
  const player = usePlayer();
  const shownAt = useRef(Date.now());
  const genres = useListGenres({ query: { queryKey: getListGenresQueryKey() } });
  const gameArtists = useListGameArtists({ query: { queryKey: getListGameArtistsQueryKey() } });
  const sessionQuery = useGetGameSession(sessionId, { query: { enabled: !!sessionId, queryKey: getGetGameSessionQueryKey(sessionId) } });
  const start = useStartGame();
  const answer = useAnswerGameQuestion();
  useEffect(() => { clip.stop(); shownAt.current = Date.now(); }, [question?.id]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (answered) clip.stop(); }, [answered]); // eslint-disable-line react-hooks/exhaustive-deps
  const playClip = () => {
    if (!question) return;
    if (clip.playing) { clip.stop(); return; }
    if (player.playing) player.toggle(); // silence the footer player while a clip plays
    clip.play(question.clipUrl);
  };
  const begin = () => start.mutate({ data: { difficulty, rounds, genre: artistId ? null : genre || null, era: artistId ? null : era || null, artistId: artistId || null } }, { onSuccess: data => { setSessionId(data.id); setCurrent(data); setQuestion(data.question); setAnswered(null); setHint(false); setResults([]); setFinished(false); } });
  const backToSetup = () => { clip.stop(); setSessionId(''); setCurrent(null); setQuestion(null); setAnswered(null); setHint(false); setResults([]); setFinished(false); };
  const submit = (optionId: string) => { if (!sessionId || !question || answered || answer.isPending) return; answer.mutate({ sessionId, data: { questionId: question.id, optionId, responseTimeMs: Math.max(0, Date.now() - shownAt.current), hintsUsed: hint ? 1 : 0 } }, { onSuccess: result => { const q = question; const right = q.options.find(o => o.id === result.correctOptionId); const chosen = q.options.find(o => o.id === optionId); setResults(prev => [...prev, { round: prev.length + 1, answer: right?.artistName ?? 'Unknown', title: right?.title ?? '', picked: chosen?.artistName ?? '', correct: result.correct, points: result.pointsEarned }]); if (result.completed) setTimeout(() => { clip.stop(); setFinished(true); }, 1400); setAnswered({ correct: result.correct, correctId: result.correctOptionId, points: result.pointsEarned }); setCurrent(prev => prev ? { ...prev, score: result.totalScore, streak: result.streak, completed: result.completed } : prev); if (result.nextQuestion && !result.completed) { setTimeout(() => { setQuestion(result.nextQuestion as GameQuestion); setAnswered(null); setHint(false); }, 900); } } }); };
  if (current && finished) { const right = results.filter(r => r.correct).length; return <PageFrame eyebrow={`Guess the track / ${current.difficulty} mode`} title="Scorecard." intro={`You got ${right} of ${results.length} right for ${current.score} points. Best streak lives on your profile.`} accent="#ff3b9d"><section className="ink-border hard-shadow bg-card p-4 md:p-8" data-testid="scorecard"><div className="mb-6 grid grid-cols-3 gap-3 text-center"><div className="ink-border bg-primary p-4"><p className="zine-label">Score</p><p className="display text-4xl" data-testid="text-scorecard-score">{current.score}</p></div><div className="ink-border bg-background p-4"><p className="zine-label">Correct</p><p className="display text-4xl">{right}/{results.length}</p></div><div className="ink-border bg-background p-4"><p className="zine-label">Accuracy</p><p className="display text-4xl">{results.length ? Math.round((right / results.length) * 100) : 0}%</p></div></div><div className="space-y-2">{results.map(r => <div key={r.round} className={`grid grid-cols-[36px_1fr_auto] items-center gap-3 border-2 border-foreground p-3 ${r.correct ? 'bg-[#c7ff23]' : 'bg-background'}`} data-testid={`row-scorecard-${r.round}`}><span className="display text-xl">{String(r.round).padStart(2, '0')}</span><span className="min-w-0"><strong className="block truncate">{r.answer} — {r.title}</strong><span className="text-xs">{r.correct ? 'You got it' : `You picked ${r.picked}`}</span></span><span className="text-sm font-bold">{r.correct ? `✓ +${r.points}` : '✗ 0'}</span></div>)}</div><div className="mt-8 flex flex-wrap gap-3"><button onClick={begin} disabled={start.isPending} className="ink-border bg-primary px-6 py-4 font-bold hover:bg-background disabled:opacity-60" data-testid="button-play-again">{start.isPending ? 'SHUFFLING THE CRATE...' : 'PLAY AGAIN (NEW RANDOM CLIPS)'}</button><button onClick={backToSetup} className="ink-border bg-background px-6 py-4 font-bold hover:bg-primary" data-testid="button-change-settings">CHANGE SETTINGS</button></div></section></PageFrame>; }
  if (current && question) return <PageFrame eyebrow={`Guess the track / ${current.difficulty} mode`} title={current.completed ? 'Set complete.' : `Round ${current.currentRound} of ${current.rounds}.`} intro={current.completed ? `You scored ${current.score} points with a ${current.streak} track streak. The crate remembers.` : 'Listen closely. Every detail is a clue, but only one answer belongs to this clip.'} accent="#ff3b9d"><div className="grid gap-6 lg:grid-cols-[1fr_380px]"><section className="ink-border hard-shadow bg-[#ff3b9d] p-6 md:p-10"><div className="flex items-center justify-between"><span className="zine-label">Clip / {question.clipLabel}</span><span className="border-2 border-foreground bg-primary px-2 py-1 text-xs font-bold">+{current.streak} STREAK</span></div><div className="my-16 text-center"><div className="mx-auto mb-6 flex h-24 w-24 items-center justify-center rounded-full border-2 border-foreground bg-primary"><Headphones size={38} /></div><p className="zine-label">Press play, trust the feeling</p><h2 className="display mt-4 text-5xl md:text-7xl">{answered ? (answered.correct ? 'That’s the one.' : 'Not this time.') : 'Who made this?'}</h2><button onClick={playClip} className="mt-7 inline-flex items-center gap-3 border-2 border-foreground bg-background px-6 py-3 font-bold" data-testid="button-play-clip">{clip.playing ? <Pause size={18} fill="currentColor" /> : <Play size={18} fill="currentColor" />} {clip.playing ? 'STOP CLIP' : 'PLAY 12 SEC CLIP'}</button></div>{!answered && <button onClick={() => setHint(true)} disabled={hint} className="flex items-center gap-2 border-t-2 border-foreground pt-4 text-xs font-bold disabled:opacity-50" data-testid="button-use-hint"><Zap size={15} /> {hint ? `HINT: ${question.genre} / ${question.releaseYear}` : 'USE A HINT (-5 PTS)'}</button>}{answered && <div className="border-t-2 border-foreground pt-4 text-sm font-bold">{answered.correct ? `Correct. +${answered.points} points.` : (() => { const o = question.options.find(o => o.id === answered.correctId); return o ? `The answer was ${o.title} by ${o.artistName}.` : 'The answer was in the crate.'; })()}</div>}</section><aside className="ink-border bg-card p-5 md:p-7"><div className="mb-5 flex justify-between"><p className="zine-label">Pick one</p><span className="zine-label">Score {current.score}</span></div><div className="space-y-3">{question.options.map((option, i) => <button key={option.id} onClick={() => submit(option.id)} disabled={!!answered || answer.isPending} className={`group flex w-full items-center gap-3 border-2 border-foreground p-4 text-left transition hover:-translate-x-1 hover:bg-primary disabled:cursor-default ${answered && option.id === answered.correctId ? 'bg-[#c7ff23]' : answered && option.id !== answered.correctId ? 'opacity-50' : 'bg-background'}`} data-testid={`button-answer-${option.id}`}><span className="grid h-7 w-7 place-items-center border-2 border-foreground text-xs font-bold">{String.fromCharCode(65 + i)}</span><span><strong className="block">{option.title}</strong><span className="text-xs text-muted-foreground">{option.artistName}</span></span></button>)}</div>{sessionQuery.isError && <p className="mt-4 text-xs text-[#d8471b]">Live sync is delayed, but your answer is queued.</p>}</aside></div></PageFrame>;
  return <PageFrame eyebrow="The listening game / daily edition" title="Name that track." intro="A twelve-second clip. Four plausible answers. One chance to prove you really listen."><div className="grid gap-6 lg:grid-cols-[1.2fr_.8fr]"><section className="ink-border hard-shadow bg-[#16d9d2] p-6 md:p-10"><div className="flex justify-between"><span className="zine-label">Session setup / 01</span><span className="display text-2xl">QUIZ</span></div><h2 className="display mt-12 max-w-xl text-6xl md:text-8xl">How deep is your crate?</h2><p className="mt-7 max-w-md">Choose the pressure, then let the first kick drum tell you everything.</p><button disabled={start.isPending} onClick={begin} className="mt-12 inline-flex items-center gap-3 border-2 border-foreground bg-primary px-6 py-4 font-bold hover:bg-background disabled:opacity-60" data-testid="button-start-game">{start.isPending ? 'LOADING THE ROOM...' : 'START SESSION'} <ArrowUpRight size={18} /></button></section><section className="ink-border bg-card p-6 md:p-8"><p className="zine-label">Tune the rules</p><div className="mt-7"><label className="zine-label block">Difficulty</label><div className="mt-3 grid grid-cols-3 gap-2">{(['easy', 'medium', 'hard'] as const).map(level => <button key={level} onClick={() => setDifficulty(level)} className={`border-2 border-foreground px-2 py-3 text-xs font-bold uppercase ${difficulty === level ? 'bg-[#ff3b9d]' : 'bg-background'}`} data-testid={`button-difficulty-${level}`}>{level}</button>)}</div></div><div className="mt-7"><label className="zine-label block">Rounds</label><div className="mt-3 grid grid-cols-3 gap-2">{([5, 10, 20] as const).map(num => <button key={num} onClick={() => setRounds(num)} className={`border-2 border-foreground px-2 py-3 text-xs font-bold ${rounds === num ? 'bg-primary' : 'bg-background'}`} data-testid={`button-rounds-${num}`}>{num} TRACKS</button>)}</div></div><div className="mt-7"><label className="zine-label block" htmlFor="game-artist">Artist filter</label><select id="game-artist" value={artistId} onChange={e => setArtistId(e.target.value)} className="mt-3 w-full border-2 border-foreground bg-background p-3 text-sm font-bold" data-testid="select-game-artist"><option value="">ANY ARTIST</option>{gameArtists.data?.map(a => <option value={a.id} key={a.id}>{a.name} ({a.trackCount})</option>)}</select>{artistId && <p className="mt-2 text-xs text-muted-foreground">Every clip is by this artist. Genre and era filters are off.</p>}</div><div className="mt-7"><label className="zine-label block" htmlFor="game-genre">Genre filter</label><select id="game-genre" disabled={!!artistId} value={genre} onChange={e => setGenre(e.target.value)} className="mt-3 w-full border-2 border-foreground bg-background p-3 text-sm font-bold" data-testid="select-game-genre"><option value="">ANY GENRE</option>{genres.data?.map(g => <option value={g.name} key={g.id}>{g.name}</option>)}</select></div><div className="mt-7"><label className="zine-label block" htmlFor="game-era">Era filter</label><select id="game-era" disabled={!!artistId} value={era} onChange={e => setEra(e.target.value)} className="mt-3 w-full border-2 border-foreground bg-background p-3 text-sm font-bold" data-testid="select-game-era"><option value="">ANY ERA</option><option value="2000s">2000s</option><option value="2010s">2010s</option><option value="2020s">2020s</option></select></div></section></div></PageFrame>;
}

function Leaderboard() {
  const { data, isLoading, isError, refetch } = useGetLeaderboard({ query: { queryKey: getGetLeaderboardQueryKey() } });
  return <PageFrame eyebrow="The scoreboard / all time" title="Who knows the most?" intro="A running list of sharp ears, deep memories, and suspiciously good guesses. Your rank is waiting somewhere in the noise." accent="#ff793f"><div className="grid gap-6 lg:grid-cols-[.75fr_1.25fr]"><div className="ink-border hard-shadow bg-[#ff793f] p-7"><p className="zine-label">Your current position</p><div className="mt-5 flex items-baseline gap-3"><span className="display text-8xl">{data?.currentUserRank ? `#${data.currentUserRank}` : '—'}</span><span className="text-sm font-bold">/ {data?.totalPlayers || '—'} players</span></div><div className="mt-12 border-t-2 border-foreground pt-4 text-sm">Keep playing to climb. The leaderboard updates after each finished session.</div><Link href="/game" className="mt-7 inline-flex items-center gap-2 border-2 border-foreground bg-primary px-4 py-3 text-sm font-bold" data-testid="link-leaderboard-game">PLAY FOR POINTS <ArrowUpRight size={16} /></Link></div><section className="ink-border bg-card p-4 md:p-7">{isLoading && <LoadingBlock label="Counting the crowd..." />}{isError && <QueryError onRetry={() => refetch()} />}{data?.entries?.length ? <div className="overflow-x-auto"><div className="mb-4 grid min-w-[600px] grid-cols-[70px_1fr_120px_100px] border-b-2 border-foreground px-4 pb-3"><span className="zine-label">Rank</span><span className="zine-label">Player</span><span className="zine-label">Score</span><span className="zine-label">Accuracy</span></div><div className="min-w-[600px]">{data.entries.map((entry, index) => <LeaderboardRow key={entry.username + index} entry={entry} index={index} />)}</div></div> : !isLoading && <EmptyState title="The board is blank." detail="Play your first session and be the name everyone has to beat." />}</section></div></PageFrame>;
}

function LeaderboardRow({ entry, index }: { entry: LeaderboardEntry; index: number }) {
  return <div className={`grid grid-cols-[70px_1fr_120px_100px] items-center border-b border-foreground/20 px-4 py-4 ${entry.isCurrentUser ? 'bg-primary' : ''}`} data-testid={`row-leaderboard-${index}`}><span className="display text-3xl">{entry.rank < 4 ? ['01', '02', '03'][entry.rank - 1] : entry.rank}</span><div className="flex items-center gap-3"><span className="grid h-9 w-9 place-items-center border-2 border-foreground text-xs font-bold" style={{ background: entry.accent }}>{entry.initials}</span><div><strong className="block">{entry.username}{entry.isCurrentUser && <span className="ml-2 text-[10px]">YOU</span>}</strong><span className="zine-label text-muted-foreground">{entry.games} sessions</span></div></div><strong>{entry.score.toLocaleString()}</strong><span className="text-sm font-bold">{entry.accuracy}%</span></div>;
}

function useDebounced<T>(value: T, ms = 250): T {
  const [debounced, setDebounced] = useState(value);
  useEffect(() => { const id = setTimeout(() => setDebounced(value), ms); return () => clearTimeout(id); }, [value, ms]);
  return debounced;
}

function SongRow({ track, queue, inPlaylist, canAdd, adding, onAdd }: { track: Track; queue?: Track[]; inPlaylist: boolean; canAdd: boolean; adding: boolean; onAdd: (track: Track) => void }) {
  return (
    <div className="flex items-center gap-3 px-3 py-2" data-testid={`row-song-${track.id}`}>
      <Cover track={track} className="h-9 w-9 shrink-0 border-2 border-foreground" />
      <div className="min-w-0 flex-1">
        <p className="truncate text-sm font-bold">{track.title}</p>
        <p className="truncate text-xs text-muted-foreground">{track.artistName}</p>
      </div>
      <TrackPlayButton track={track} queue={queue} className="h-8 w-8" size={14} />
      <button type="button" onClick={() => onAdd(track)} disabled={!canAdd || inPlaylist || adding} className="ink-border flex h-8 shrink-0 items-center gap-1 bg-background px-2 text-xs font-bold hover:bg-primary disabled:cursor-default disabled:opacity-60" title={canAdd ? undefined : 'Create or pick a playlist first'} data-testid={`button-add-song-${track.id}`}>
        {inPlaylist ? 'ADDED' : <><Plus size={14} /> ADD</>}
      </button>
    </div>
  );
}

function ArtistSongs({ artistId, onBack, inPlaylist, canAdd, adding, onAdd }: { artistId: string; onBack: () => void; inPlaylist: Set<string>; canAdd: boolean; adding: boolean; onAdd: (track: Track) => void }) {
  const { data, isLoading, isError } = useGetArtist(artistId, { query: { queryKey: getGetArtistQueryKey(artistId) } });
  return (
    <div>
      <button type="button" onClick={onBack} className="zine-label flex w-full items-center gap-2 border-b-2 border-foreground px-3 py-2 text-left hover:bg-primary" data-testid="button-search-back">← BACK TO RESULTS</button>
      {isLoading && <p className="p-4 text-sm text-muted-foreground">Loading songs...</p>}
      {isError && <p className="p-4 text-sm">Couldn’t load this artist.</p>}
      {data && <>
        <p className="px-3 pt-3 text-sm font-bold">{data.name} <span className="font-normal text-muted-foreground">· {data.topTracks.length} songs</span></p>
        <div className="divide-y divide-foreground/15">
          {data.topTracks.map(t => <SongRow key={t.id} track={t} queue={data.topTracks} inPlaylist={inPlaylist.has(t.id)} canAdd={canAdd} adding={adding} onAdd={onAdd} />)}
        </div>
      </>}
    </div>
  );
}

function CatalogSearch({ inPlaylist, canAdd, adding, onAdd }: { inPlaylist: Set<string>; canAdd: boolean; adding: boolean; onAdd: (track: Track) => void }) {
  const [text, setText] = useState('');
  const [open, setOpen] = useState(false);
  const [artistId, setArtistId] = useState<string | null>(null);
  const box = useRef<HTMLDivElement>(null);
  const q = useDebounced(text.trim());
  const results = useSearchCatalog({ q, limit: 8 }, { query: { queryKey: getSearchCatalogQueryKey({ q, limit: 8 }), enabled: q.length > 0 } });
  useEffect(() => {
    const away = (e: MouseEvent) => { if (box.current && !box.current.contains(e.target as Node)) setOpen(false); };
    document.addEventListener('mousedown', away);
    return () => document.removeEventListener('mousedown', away);
  }, []);
  const data = results.data;
  const empty = q.length > 0 && !results.isFetching && data && !data.artists.length && !data.tracks.length;
  return (
    <div ref={box} className="relative">
      <label className="ink-border flex items-center gap-3 bg-card px-4 py-3">
        <Search size={18} />
        <input value={text} onChange={e => { setText(e.target.value); setOpen(true); setArtistId(null); }} onFocus={() => setOpen(true)} onKeyDown={e => { if (e.key === 'Escape') setOpen(false); }} placeholder="Search any artist or song..." className="w-full bg-transparent text-sm font-bold outline-none" maxLength={100} data-testid="input-library-search" aria-label="Search any artist or song" />
        {text && <button type="button" onClick={() => { setText(''); setArtistId(null); }} aria-label="Clear search"><X size={16} /></button>}
      </label>
      {open && text.trim() && (
        <div className="ink-border hard-shadow absolute inset-x-0 top-full z-30 mt-2 max-h-[28rem] overflow-y-auto bg-background" data-testid="dropdown-library-search">
          {artistId ? (
            <ArtistSongs artistId={artistId} onBack={() => setArtistId(null)} inPlaylist={inPlaylist} canAdd={canAdd} adding={adding} onAdd={onAdd} />
          ) : (
            <>
              {(results.isFetching || text.trim() !== q) && !data && <p className="p-4 text-sm text-muted-foreground">Searching...</p>}
              {results.isError && <p className="p-4 text-sm">Search failed. Try again.</p>}
              {empty && <p className="p-4 text-sm">No artists or songs match “{q}”.</p>}
              {!!data?.artists.length && <>
                <p className="zine-label border-b border-foreground/20 px-3 py-2">Artists</p>
                {data.artists.map(a => (
                  <button key={a.id} type="button" onClick={() => setArtistId(a.id)} className="flex w-full items-center gap-3 px-3 py-2 text-left hover:bg-primary" data-testid={`result-artist-${a.id}`}>
                    <img src={a.imageUrl} alt="" className="h-9 w-9 border-2 border-foreground object-cover" />
                    <span className="min-w-0 flex-1"><strong className="block truncate text-sm">{a.name}</strong><span className="block truncate text-xs text-muted-foreground">{a.genres.join(' · ')}</span></span>
                    <span className="zine-label flex items-center gap-1">SONGS <ChevronRight size={14} /></span>
                  </button>
                ))}
              </>}
              {!!data?.tracks.length && <>
                <p className="zine-label border-y border-foreground/20 px-3 py-2">Songs</p>
                <div className="divide-y divide-foreground/15">
                  {data.tracks.map(t => <SongRow key={t.id} track={t} inPlaylist={inPlaylist.has(t.id)} canAdd={canAdd} adding={adding} onAdd={onAdd} />)}
                </div>
              </>}
            </>
          )}
        </div>
      )}
    </div>
  );
}

function PlaylistPanel({ playlistId, onDeleted }: { playlistId: string; onDeleted: () => void }) {
  const qc = useQueryClient();
  const detail = useGetPlaylist(playlistId, { query: { queryKey: getGetPlaylistQueryKey(playlistId) } });
  const rename = useRenamePlaylist();
  const remove = useDeletePlaylist();
  const removeTrack = useRemovePlaylistTrack();
  const [editing, setEditing] = useState(false);
  const [name, setName] = useState('');
  const refresh = () => { qc.invalidateQueries({ queryKey: getGetPlaylistQueryKey(playlistId) }); qc.invalidateQueries({ queryKey: getListPlaylistsQueryKey() }); };
  const save = () => {
    const next = name.trim();
    if (!next || next === detail.data?.name) { setEditing(false); return; }
    rename.mutate({ playlistId, data: { name: next } }, { onSuccess: () => { setEditing(false); refresh(); }, onError: () => toast({ title: 'Could not rename the playlist' }) });
  };
  const del = () => {
    if (!window.confirm(`Delete “${detail.data?.name}”? This can’t be undone.`)) return;
    remove.mutate({ playlistId }, { onSuccess: () => { qc.removeQueries({ queryKey: getGetPlaylistQueryKey(playlistId) }); qc.invalidateQueries({ queryKey: getListPlaylistsQueryKey() }); onDeleted(); }, onError: () => toast({ title: 'Could not delete the playlist' }) });
  };
  if (detail.isLoading) return <LoadingBlock label="Opening the crate..." />;
  if (detail.isError || !detail.data) return <QueryError onRetry={() => detail.refetch()} />;
  const pl = detail.data;
  return (
    <section className="ink-border hard-shadow bg-card p-5 md:p-7" data-testid="panel-playlist">
      <div className="flex flex-wrap items-center gap-3">
        {editing ? (
          <form onSubmit={e => { e.preventDefault(); save(); }} className="flex flex-1 gap-2">
            <input autoFocus value={name} onChange={e => setName(e.target.value)} maxLength={60} className="ink-border min-w-0 flex-1 bg-background px-3 py-2 font-bold" aria-label="Playlist name" data-testid="input-rename-playlist" />
            <button type="submit" className="ink-border bg-primary px-3 text-xs font-bold">SAVE</button>
            <button type="button" onClick={() => setEditing(false)} className="ink-border bg-background px-3 text-xs font-bold">CANCEL</button>
          </form>
        ) : (
          <>
            <h2 className="display min-w-0 flex-1 truncate text-4xl" data-testid="text-playlist-name">{pl.name}</h2>
            <button type="button" onClick={() => { setName(pl.name); setEditing(true); }} className="ink-border flex items-center gap-1 bg-background px-3 py-2 text-xs font-bold hover:bg-primary" data-testid="button-rename-playlist"><Pencil size={14} /> RENAME</button>
            <button type="button" onClick={del} className="ink-border flex items-center gap-1 bg-background px-3 py-2 text-xs font-bold hover:bg-[#ff793f]" data-testid="button-delete-playlist"><Trash2 size={14} /> DELETE</button>
          </>
        )}
      </div>
      <p className="zine-label mt-3">{pl.tracks.length} {pl.tracks.length === 1 ? 'song' : 'songs'}</p>
      {pl.tracks.length ? (
        <div className="mt-5 divide-y-2 divide-foreground border-y-2 border-foreground">
          {pl.tracks.map((t, i) => (
            <div key={t.id} className="flex items-center gap-3 py-3" data-testid={`row-playlist-track-${t.id}`}>
              <span className="zine-label w-7">{String(i + 1).padStart(2, '0')}</span>
              <Cover track={t} className="h-10 w-10 shrink-0 border-2 border-foreground" />
              <div className="min-w-0 flex-1"><p className="truncate font-bold">{t.title}</p><p className="truncate text-xs text-muted-foreground">{t.artistName} · {t.genre} · {t.duration}</p></div>
              <TrackPlayButton track={t} queue={pl.tracks} className="h-9 w-9" size={15} />
              <button type="button" onClick={() => removeTrack.mutate({ playlistId, trackId: t.id }, { onSuccess: refresh, onError: () => toast({ title: 'Could not remove that song' }) })} disabled={removeTrack.isPending} className="grid h-9 w-9 shrink-0 place-items-center border-2 border-foreground bg-background hover:bg-[#ff793f]" aria-label={`Remove ${t.title}`} data-testid={`button-remove-track-${t.id}`}><X size={15} /></button>
            </div>
          ))}
        </div>
      ) : (
        <div className="mt-5"><EmptyState title="No songs yet." detail="Search for an artist or a song above and hit ADD to put it in this playlist." /></div>
      )}
    </section>
  );
}

function Library() {
  const qc = useQueryClient();
  const dash = useGetDashboard({ query: { queryKey: getGetDashboardQueryKey() } });
  const playlists = useListPlaylists({ query: { queryKey: getListPlaylistsQueryKey() } });
  const create = useCreatePlaylist();
  const addTrack = useAddPlaylistTrack();
  const favorite = useToggleArtistFavorite();
  const [tab, setTab] = useState<'playlists' | 'artists'>('playlists');
  const [selected, setSelected] = useState<string | null>(null);
  const [newName, setNewName] = useState('');
  const [drawer, setDrawer] = useState<string | null>(null);
  const list = playlists.data ?? [];
  const activeId = selected && list.some(p => p.id === selected) ? selected : list[0]?.id ?? null;
  const active = useGetPlaylist(activeId ?? '', { query: { queryKey: getGetPlaylistQueryKey(activeId ?? ''), enabled: !!activeId } });
  const inPlaylist = useMemo(() => new Set((active.data?.tracks ?? []).map(t => t.id)), [active.data]);
  const onCreate = (e: FormEvent) => {
    e.preventDefault();
    const name = newName.trim();
    if (!name || create.isPending) return;
    create.mutate({ data: { name } }, { onSuccess: p => { setNewName(''); setSelected(p.id); setTab('playlists'); qc.invalidateQueries({ queryKey: getListPlaylistsQueryKey() }); }, onError: () => toast({ title: 'Could not create the playlist' }) });
  };
  const onAdd = (track: Track) => {
    if (!activeId) return;
    addTrack.mutate({ playlistId: activeId, data: { trackId: track.id } }, {
      onSuccess: () => { qc.invalidateQueries({ queryKey: getGetPlaylistQueryKey(activeId) }); qc.invalidateQueries({ queryKey: getListPlaylistsQueryKey() }); toast({ title: `Added “${track.title}”`, description: `to ${list.find(p => p.id === activeId)?.name ?? 'your playlist'}` }); },
      onError: () => toast({ title: 'Could not add that song' }),
    });
  };
  const onFavorite = (a: Artist) => favorite.mutate({ artistId: a.id }, { onSuccess: () => { qc.invalidateQueries({ queryKey: getGetDashboardQueryKey() }); } });
  const favs = dash.data?.favoriteArtists ?? [];
  return (
    <PageFrame eyebrow="The private shelf / saved" title="Your library." intro="Build playlists, search the whole catalog, and keep the artists you love close.">
      <div className="mb-3 flex flex-wrap items-center gap-3">
        <span className="zine-label">Adding to:</span>
        <select value={activeId ?? ''} onChange={e => { setSelected(e.target.value); setTab('playlists'); }} disabled={!list.length} className="ink-border bg-background px-3 py-2 text-sm font-bold" aria-label="Playlist to add songs to" data-testid="select-target-playlist">
          {!list.length && <option value="">No playlists yet</option>}
          {list.map(p => <option key={p.id} value={p.id}>{p.name} ({p.trackCount})</option>)}
        </select>
      </div>
      <div className="mb-8"><CatalogSearch inPlaylist={inPlaylist} canAdd={!!activeId} adding={addTrack.isPending} onAdd={onAdd} /></div>
      <div className="mb-7 flex items-center gap-3">
        <button type="button" onClick={() => setTab('playlists')} className={`border-2 border-foreground px-3 py-2 text-xs font-bold ${tab === 'playlists' ? 'bg-primary' : 'bg-card'}`} data-testid="tab-playlists">PLAYLISTS {list.length}</button>
        <button type="button" onClick={() => setTab('artists')} className={`border-2 border-foreground px-3 py-2 text-xs font-bold ${tab === 'artists' ? 'bg-primary' : 'bg-card'}`} data-testid="tab-artists">FAVORITE ARTISTS {favs.length}</button>
      </div>
      {tab === 'playlists' ? (
        <div className="grid gap-6 lg:grid-cols-[320px_1fr]">
          <aside className="space-y-4">
            <form onSubmit={onCreate} className="ink-border bg-card p-4">
              <label className="zine-label block" htmlFor="new-playlist">New playlist</label>
              <div className="mt-3 flex gap-2">
                <input id="new-playlist" value={newName} onChange={e => setNewName(e.target.value)} maxLength={60} placeholder="Name it..." className="ink-border min-w-0 flex-1 bg-background px-3 py-2 text-sm font-bold" data-testid="input-new-playlist" />
                <button type="submit" disabled={!newName.trim() || create.isPending} className="ink-border flex items-center gap-1 bg-primary px-3 text-xs font-bold disabled:opacity-50" data-testid="button-create-playlist"><Plus size={14} /> CREATE</button>
              </div>
            </form>
            {playlists.isLoading ? <LoadingBlock /> : playlists.isError ? <QueryError onRetry={() => playlists.refetch()} /> : (
              <div className="space-y-2">
                {list.map(p => (
                  <button key={p.id} type="button" onClick={() => setSelected(p.id)} className={`ink-border flex w-full items-center gap-3 p-3 text-left hover:bg-primary ${p.id === activeId ? 'bg-primary' : 'bg-card'}`} data-testid={`button-select-playlist-${p.id}`}>
                    <ListMusic size={18} /><span className="min-w-0 flex-1 truncate font-bold">{p.name}</span><span className="zine-label">{p.trackCount}</span>
                  </button>
                ))}
              </div>
            )}
          </aside>
          <div>
            {activeId ? <PlaylistPanel key={activeId} playlistId={activeId} onDeleted={() => setSelected(null)} /> : !playlists.isLoading && <EmptyState title="Start your first playlist." detail="Name a playlist on the left, then search for any artist or song and add it." />}
          </div>
        </div>
      ) : dash.isLoading ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4"><LoadingBlock /><LoadingBlock /><LoadingBlock /><LoadingBlock /></div>
      ) : dash.isError ? <QueryError onRetry={() => dash.refetch()} /> : favs.length ? (
        <div className="grid gap-5 sm:grid-cols-2 lg:grid-cols-4">{favs.map(a => <ArtistCard key={a.id} artist={a} onFavorite={onFavorite} onOpen={a => setDrawer(a.id)} />)}</div>
      ) : <EmptyState title="Your shelf is empty." detail="Favorite an artist while you’re digging through Discover. We’ll keep the lights on." />}
      {drawer && <ArtistDrawer artistId={drawer} onClose={() => setDrawer(null)} />}
    </PageFrame>
  );
}

function Profile() {
  const { data: dash, isLoading, isError, refetch } = useGetDashboard({ query: { queryKey: getGetDashboardQueryKey() } });
  const { data: activity } = useListActivity({ query: { queryKey: getListActivityQueryKey() } });
  if (isLoading) return <PageFrame eyebrow="Player profile / loading" title="Reading your notes."><LoadingBlock /></PageFrame>;
  if (isError || !dash) return <PageFrame eyebrow="Player profile / offline" title="Profile unavailable."><QueryError onRetry={() => refetch()} /></PageFrame>;
  return <PageFrame eyebrow="Player profile / field notes" title={dash.profile.username} intro={dash.profile.bio} accent="#a78bfa"><div className="grid gap-6 lg:grid-cols-[.8fr_1.2fr]"><section className="ink-border hard-shadow bg-[#a78bfa] p-7"><div className="grid h-20 w-20 place-items-center border-2 border-foreground bg-primary text-3xl font-black">{dash.profile.initials}</div><p className="zine-label mt-8">Member since</p><p className="mt-2 font-bold">{dash.profile.memberSince}</p><div className="mt-10 border-t-2 border-foreground pt-4"><p className="zine-label">Favorite genre</p><p className="display mt-2 text-4xl">{dash.stats.favoriteGenre}</p></div></section><section className="grid gap-4 sm:grid-cols-2"><StatTile label="Total points" value={dash.stats.totalPoints.toLocaleString()} color="#c7ff23" /><StatTile label="Best streak" value={dash.stats.bestStreak} detail="tracks" color="#16d9d2" /><StatTile label="Current streak" value={dash.stats.currentStreak} detail="tracks" color="#ff3b9d" /><StatTile label="Hottest track" value={dash.stats.hottestTrack} color="#ff793f" /></section></div><div className="mt-10 grid gap-6 lg:grid-cols-[1fr_.8fr]"><section className="ink-border bg-card p-6 md:p-8"><p className="zine-label">Achievements / earned & pending</p><h2 className="display mt-2 text-4xl">Proof of listening.</h2><div className="mt-7 space-y-4">{dash.achievements?.map((achievement, i) => <div key={achievement.id} data-testid={`achievement-${achievement.id}`}><div className="flex items-start gap-3"><div className={`mt-1 grid h-8 w-8 shrink-0 place-items-center border-2 border-foreground ${achievement.unlocked ? 'bg-primary' : 'bg-muted'}`}><Trophy size={15} /></div><div className="min-w-0 flex-1"><div className="flex justify-between gap-3"><strong>{achievement.name}</strong><span className="zine-label">{achievement.progress}/{achievement.target}</span></div><p className="mt-1 text-xs text-muted-foreground">{achievement.description}</p><div className="mt-2 h-2 border border-foreground bg-muted"><div className="h-full" style={{ width: `${Math.min(100, achievement.progress / achievement.target * 100)}%`, background: colors[i % colors.length] }} /></div></div></div></div>)}</div></section><section className="ink-border bg-[#c7ff23] p-6 md:p-8"><p className="zine-label">Recent activity / archive</p><h2 className="display mt-2 text-4xl">You were here.</h2><div className="mt-5 divide-y-2 divide-foreground">{activity?.slice(0, 6).map(item => <div className="py-4" key={item.id}><div className="flex items-center justify-between gap-3"><span className="text-sm font-bold">{item.title}</span><span className="zine-label">{new Date(item.timestamp).toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}</span></div><p className="mt-1 text-xs">{item.detail}</p></div>) || <p className="py-5 text-sm">Your listening history will print here.</p>}</div></section></div></PageFrame>;
}

function Router() {
  return <ErrorBoundary resetKey={window.location.pathname}><Switch><Route path="/" component={Overview} /><Route path="/discover" component={Discover} /><Route path="/game" component={Game} /><Route path="/leaderboard" component={Leaderboard} /><Route path="/library" component={Library} /><Route path="/mixer"><Suspense fallback={<LoadingBlock label="Warming up the decks..." />}><MixerPage /></Suspense></Route><Route path="/profile" component={Profile} /><Route component={NotFound} /></Switch></ErrorBoundary>;
}

function App() {
  return <QueryClientProvider client={queryClient}><TooltipProvider><AuthGate><PlayerProvider><Shell><Router /></Shell></PlayerProvider></AuthGate><Toaster /></TooltipProvider></QueryClientProvider>;
}

export default App;