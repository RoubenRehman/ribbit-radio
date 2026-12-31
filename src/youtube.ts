export type Track = {id: string; title: string}

const MAX_TITLE = 100

/** Finds every video in a text with one or more YouTube links. */
export function findVideoIds(text: string): string[] {
  const links = text.matchAll(/(?:youtu\.be\/|[?&]v=|\/(?:shorts|embed|live)\/)([\w-]{11})/g)
  return [...new Set([...links].map(link => link[1]!))]
}

export function isTrack(value: unknown): value is Track {
  const track = value as Track | null
  return /^[\w-]{11}$/.test(track?.id ?? '') && typeof track?.title === 'string' && track.title.length <= MAX_TITLE
}

export const thumbnailOf = (id: string) => `https://i.ytimg.com/vi/${id}/mqdefault.jpg`

export async function lookUp(id: string): Promise<Track> {
  const link = encodeURIComponent(`https://www.youtube.com/watch?v=${id}`)
  const response = await fetch(`https://www.youtube.com/oembed?format=json&url=${link}`).catch(() => null)
  if (!response) throw new Error('YouTube can’t be reached. An ad or tracking blocker may be stopping it.')
  if (response.status === 401 || response.status === 403) {
    throw new Error(`YouTube doesn’t allow the video ${id} to be played on other sites.`)
  }
  if (!response.ok) throw new Error(`YouTube doesn’t know the video ${id}. Check the link.`)
  const {title} = (await response.json()) as {title?: unknown}
  return {id, title: String(title || id).slice(0, MAX_TITLE)}
}

let api: Promise<typeof YT> | null = null

/** Loaded on first use, so YouTube isn't contacted in sessions without music. */
function loadApi(): Promise<typeof YT> {
  api ??= new Promise((resolve, reject) => {
    window.onYouTubeIframeAPIReady = () => resolve(YT)
    const script = document.createElement('script')
    script.src = 'https://www.youtube.com/iframe_api'
    script.onerror = () => {
      api = null
      script.remove()
      reject(new Error('YouTube can’t be loaded, so you won’t hear the music. An ad or tracking blocker may be stopping it.'))
    }
    document.head.append(script)
  })
  return api
}

declare global {
  interface Window {
    onYouTubeIframeAPIReady?: () => void
  }
}

export type PlayerEvents = {
  onStateChange(state: YT.PlayerState): void
  onBlocked(): void
  onError(): void
}

export async function createPlayer(container: HTMLElement, events: PlayerEvents): Promise<YT.Player> {
  const {Player} = await loadApi()
  const target = document.createElement('div')
  container.replaceChildren(target)
  return new Promise(resolve => {
    const player = new Player(target, {
      width: 320,
      height: 200,
      host: 'https://www.youtube-nocookie.com',
      playerVars: {controls: 0, disablekb: 1, playsinline: 1, rel: 0},
      events: {
        onReady: () => resolve(player),
        onStateChange: ({data}) => events.onStateChange(data),
        onAutoplayBlocked: () => events.onBlocked(),
        onError: () => events.onError()
      }
    })
  })
}
