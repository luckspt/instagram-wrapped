import type { ArchetypeProfile, StoryMeta, WrappedReport } from '../types/wrapped'

const utf8Decoder = new TextDecoder('utf-8', { fatal: true })

/**
 * Meta exports UTF-8 strings encoded as Latin-1 bytes in JSON (classic mojibake:
 * "ð\x9f\x91\x8d" instead of "👍"). Decode safely while leaving normal Unicode untouched.
 */
export function fixMetaEncoding(value: unknown): string {
  if (typeof value !== 'string') return ''
  if (!value) return ''
  // Fast path: pure ASCII
  let hasHighByte = false
  let exceedsByte = false
  for (let i = 0; i < value.length; i++) {
    const code = value.charCodeAt(i)
    if (code > 255) {
      exceedsByte = true
      break
    }
    if (code >= 128) hasHighByte = true
  }
  if (!hasHighByte || exceedsByte) return value

  try {
    const bytes = new Uint8Array(value.length)
    for (let i = 0; i < value.length; i++) {
      bytes[i] = value.charCodeAt(i)
    }
    return utf8Decoder.decode(bytes)
  } catch {
    return value
  }
}

export function normalizeIgUrl(raw: string): string {
  if (!raw) return ''
  const trimmed = raw.trim()
  const qIdx = trimmed.indexOf('?')
  const base = qIdx === -1 ? trimmed : trimmed.slice(0, qIdx)
  return base.replace(/\/+$/, '')
}

export function classifyIgUrl(url: string): 'reel' | 'post' | 'story' | 'other' {
  if (!url) return 'other'
  if (url.includes('/reel/') || url.includes('/reels/')) return 'reel'
  if (url.includes('/stories/')) return 'story'
  if (url.includes('/p/')) return 'post'
  return 'other'
}

export interface LabelValueEntry {
  label?: string
  title?: string
  value?: string
  href?: string
  timestamp_value?: number
  vec?: unknown[]
  dict?: Array<{ dict?: LabelValueEntry[], label?: string, title?: string, value?: string }>
}

export interface ParsedMediaItem {
  timestamp: number
  url: string
  urlType: 'reel' | 'post' | 'story' | 'other'
  ownerUsername: string
  ownerName: string
  caption: string
  hashtags: string[]
  adLibraryUrl: string
}

function readNestedDictValue(entries: LabelValueEntry[] | undefined, key: string): string {
  if (!entries) return ''
  for (const d of entries) {
    if (Array.isArray(d.dict)) {
      for (const slv of d.dict) {
        const lbl = slv.label || slv.title
        if (lbl === key && typeof slv.value === 'string') {
          return fixMetaEncoding(slv.value)
        }
      }
    } else if ((d.label || d.title) === key && typeof d.value === 'string') {
      return fixMetaEncoding(d.value)
    }
  }
  return ''
}

function readNestedDictList(entries: LabelValueEntry[] | undefined, key: string): string[] {
  const out: string[] = []
  if (!entries) return out
  for (const d of entries) {
    if (Array.isArray(d.dict)) {
      for (const slv of d.dict) {
        const lbl = slv.label || slv.title
        if (lbl === key && typeof slv.value === 'string' && slv.value.trim()) {
          out.push(fixMetaEncoding(slv.value).trim())
        }
      }
    } else if ((d.label || d.title) === key && typeof d.value === 'string' && d.value.trim()) {
      out.push(fixMetaEncoding(d.value).trim())
    }
  }
  return out
}

export function extractMediaItem(raw: Record<string, unknown>): ParsedMediaItem | null {
  const labelValues = raw.label_values as LabelValueEntry[] | undefined
  if (Array.isArray(labelValues)) {
    let url = ''
    let ownerUsername = ''
    let ownerName = ''
    let caption = ''
    let adLibraryUrl = ''
    const hashtags: string[] = []

    for (const lv of labelValues) {
      const lbl = lv.label || lv.title
      if (lbl === 'URL') {
        url = normalizeIgUrl((lv.value || lv.href || '') as string)
      } else if (lbl === 'Ad library public URL') {
        adLibraryUrl = (lv.value || lv.href || '') as string
      } else if (lbl === 'Caption' && typeof lv.value === 'string') {
        caption = fixMetaEncoding(lv.value)
      } else if (lbl === 'Owner') {
        ownerUsername = readNestedDictValue(lv.dict, 'Username').trim()
        ownerName = readNestedDictValue(lv.dict, 'Name').trim()
      } else if (lbl === 'Hashtags') {
        for (const tag of readNestedDictList(lv.dict, 'Name')) {
          hashtags.push(tag)
        }
      }
    }

    const timestamp = typeof raw.timestamp === 'number' ? raw.timestamp : 0
    if (!url && !ownerUsername && !timestamp) return null
    return {
      timestamp,
      url,
      urlType: classifyIgUrl(url),
      ownerUsername,
      ownerName: ownerName || ownerUsername,
      caption,
      hashtags,
      adLibraryUrl
    }
  }

  // Legacy Instagram format fallback: { title, string_list_data: [{ href, timestamp }] }
  const sld = raw.string_list_data as Array<{ href?: string, timestamp?: number, value?: string }> | undefined
  if (Array.isArray(sld) && sld.length > 0 && sld[0]) {
    const first = sld[0]
    const url = normalizeIgUrl(first.href || '')
    const ownerUsername = fixMetaEncoding((raw.title as string) || '').trim()
    return {
      timestamp: typeof first.timestamp === 'number' ? first.timestamp : 0,
      url,
      urlType: classifyIgUrl(url),
      ownerUsername,
      ownerName: ownerUsername,
      caption: '',
      hashtags: [],
      adLibraryUrl: ''
    }
  }

  return null
}

// Generic spam/filler hashtags stripped from Algorithm DNA so real interests shine
const GENERIC_HASHTAGS = new Set([
  'fyp', 'fy', 'foryou', 'foryoupage', 'fypage', 'viral', 'viralvideo', 'viralshorts', 'viralreels',
  'reels', 'reel', 'reelsinstagram', 'reelitfeelit', 'reelsvideo', 'reelviral', 'instagram', 'ig',
  'instagood', 'instareels', 'insta', 'explore', 'explorepage', 'trending', 'trendingreels', 'trend',
  'video', 'videos', 'short', 'shorts', 'paravoce', 'paratodos', 'humorviral', 'fypシ', 'fyppppppppppppppppppppppp',
  'reelsviral', 'viralpost', 'newreel', 'like', 'follow', 'share', 'love', 'instadaily', 'daily',
  'creator', 'content', 'contentcreator', 'pov', 'edits', 'edit', 'clip', 'clips', 'post', 'photo',
  // Sentiment/engagement bait — too generic to reflect real interests
  'funny', 'fun', 'funnyvideos', 'funnymemes', 'funnycats', 'funnyanimals',
  'relatable', 'comedy', 'humor', 'humour', 'meme', 'memes', 'memesdaily',
  'lol', 'lmao', 'omg', 'wtf', 'fail', 'fails', 'epic', 'amazing', 'wow',
  'cute', 'beautiful', 'awesome', 'cool', 'best', 'top', 'new',
  'motivation', 'motivational', 'inspirational', 'quotes', 'lifestyle',
  'music', 'dance', 'art', 'photography', 'nature', 'food',
])

export function cleanHashtag(raw: string): string {
  return raw
    .toLowerCase()
    .replace(/^#+/, '')
    .replace(/[^\p{L}\p{N}_]/gu, '')
    .trim()
}

export function isMeaningfulHashtag(tag: string): boolean {
  if (!tag || tag.length < 2 || tag.length > 28) return false
  if (GENERIC_HASHTAGS.has(tag)) return false
  if (/^fy+p/.test(tag)) return false
  if (/^\d+$/.test(tag)) return false
  return true
}

export function extractHashtagsFromCaption(caption: string): string[] {
  if (!caption || !caption.includes('#')) return []
  const matches = caption.match(/#[\p{L}\p{N}_]{2,28}/gu)
  if (!matches) return []
  return matches.map(m => cleanHashtag(m)).filter(isMeaningfulHashtag)
}

export function normalizeEmoji(raw: string): string {
  const fixed = fixMetaEncoding(raw).trim()
  if (fixed === '❤') return '❤️'
  return fixed
}

export function toDateKey(unixSeconds: number): string {
  const d = new Date(unixSeconds * 1000)
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}

export function formatShortDate(dateKey: string): string {
  const parts = dateKey.split('-').map(Number)
  if (parts.length !== 3) return dateKey
  const d = new Date(parts[0]!, (parts[1] || 1) - 1, parts[2] || 1)
  return d.toLocaleDateString('en-US', { month: 'short', day: 'numeric', year: 'numeric' })
}

export function formatHour(hour: number): string {
  const h = ((hour % 24) + 24) % 24
  if (h === 0) return '12 AM'
  if (h === 12) return '12 PM'
  return h < 12 ? `${h} AM` : `${h - 12} PM`
}

export function formatNumber(n: number): string {
  return Math.round(n).toLocaleString('en-US')
}

export function formatDuration(minutes: number): string {
  if (minutes < 60) return `${Math.round(minutes)}m`
  const h = Math.floor(minutes / 60)
  const m = Math.round(minutes % 60)
  return m === 0 ? `${h}h` : `${h}h ${m}m`
}

export const WEEKDAY_NAMES = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat']
export const MONTH_NAMES = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec']

export function computeChronotype(hourly: number[]): {
  label: string
  emoji: string
  blurb: string
  peakHour: number
  lateNightPct: number
  morningPct: number
} {
  const total = hourly.reduce((a, b) => a + b, 0) || 1
  let peakHour = 0
  for (let h = 1; h < 24; h++) {
    if ((hourly[h] || 0) > (hourly[peakHour] || 0)) peakHour = h
  }
  const lateNight = (hourly[0] || 0) + (hourly[1] || 0) + (hourly[2] || 0) + (hourly[3] || 0) + (hourly[4] || 0)
  const morning = (hourly[6] || 0) + (hourly[7] || 0) + (hourly[8] || 0) + (hourly[9] || 0) + (hourly[10] || 0) + (hourly[11] || 0)
  const lateNightPct = (lateNight / total) * 100
  const morningPct = (morning / total) * 100

  if (lateNightPct >= 18 || (peakHour >= 0 && peakHour <= 3)) {
    return {
      label: 'Certified Night Owl',
      emoji: '🦉',
      blurb: 'Your sleep schedule called. It left a voicemail at 2:47 AM.',
      peakHour,
      lateNightPct,
      morningPct
    }
  }
  if (peakHour >= 21 || peakHour === 23) {
    return {
      label: 'Bedtime Doomscroller',
      emoji: '🛏️',
      blurb: '"Putting my phone down right after this one" — a nightly work of fiction.',
      peakHour,
      lateNightPct,
      morningPct
    }
  }
  if (morningPct >= 30 || (peakHour >= 6 && peakHour <= 10)) {
    return {
      label: 'Morning Scroll Gremlin',
      emoji: '☕',
      blurb: 'Reels before breakfast. Dopamine first, responsibilities second.',
      peakHour,
      lateNightPct,
      morningPct
    }
  }
  if (peakHour >= 12 && peakHour <= 14) {
    return {
      label: 'Lunch-Break Binger',
      emoji: '🥪',
      blurb: 'A 30-minute lunch turned into 45 minutes of pure reel research.',
      peakHour,
      lateNightPct,
      morningPct
    }
  }
  return {
    label: 'Golden-Hour Scroller',
    emoji: '🌇',
    blurb: 'Clocking out of life and straight into the algorithm every afternoon.',
    peakHour,
    lateNightPct,
    morningPct
  }
}

export function buildArchetype(report: Omit<WrappedReport, 'archetype' | 'storyIds'>): ArchetypeProfile {
  const { counts, rhythm, topHashtags, topReelBuddies, likeBehavior } = report
  const topTag = topHashtags[0]?.tag || 'memes'
  const secondTag = topHashtags[1]?.tag || 'chaos'
  const sentRatio = counts.reelsSharedTotal > 0 ? counts.reelsSharedSent / counts.reelsSharedTotal : 0
  const commentRatio = counts.reelsLiked > 0 ? counts.reelCommentsLiked / counts.reelsLiked : 0
  const topBuddy = topReelBuddies[0]

  if (counts.reelsSharedSent >= 3000 && sentRatio >= 0.45) {
    return {
      title: 'The Reel Dealer',
      subtitle: `Supplying the group chat with #${topTag} and #${secondTag} at industrial scale.`,
      emoji: '📦',
      vibeTags: ['DM Carrier', `#${topTag}`, rhythm.chronotype],
      palette: ['#ff2e63', '#ff8c2b', '#1a0616']
    }
  }
  if (counts.reelsSharedReceived >= 1500 && sentRatio <= 0.30) {
    return {
      title: 'The Silent Receiver',
      subtitle: `You rarely send first, yet your inbox is a nonstop #${topTag} delivery service.`,
      emoji: '📬',
      vibeTags: ['Inbox Heavy', `#${topTag}`, 'Reactor'],
      palette: ['#1b45f5', '#00d4ff', '#070e26']
    }
  }
  if (topBuddy && !topBuddy.isGroup && (topBuddy.longestStreakDays ?? 0) >= 45) {
    return {
      title: 'Certified Reels Twin',
      subtitle: `${topBuddy.longestStreakDays} straight days of #${topTag} with ${topBuddy.name}. Practically telepathic.`,
      emoji: '🫶',
      vibeTags: [`${topBuddy.longestStreakDays}D Streak`, `#${topTag}`, 'DM Duo'],
      palette: ['#ff1f7a', '#ffe600', '#1a0410']
    }
  }
  if (topBuddy && (topBuddy.myWorkHoursPct ?? 0) >= 45) {
    return {
      title: 'The 9-to-5 Scroller',
      subtitle: `Getting paid to share #${topTag} between Slack messages and calendar invites.`,
      emoji: '💼',
      vibeTags: ['Company Time', `#${topTag}`, 'Clocked Out'],
      palette: ['#00c9a7', '#ffe600', '#041f1a']
    }
  }
  if (commentRatio >= 1.5 && counts.reelCommentsLiked >= 1000) {
    return {
      title: 'Comment-Section Detective',
      subtitle: `Half the fun is the reel. The other half is reading 400 replies about #${topTag}.`,
      emoji: '🕵️',
      vibeTags: ['Thread Reader', `#${topTag}`, 'Drama Spotter'],
      palette: ['#7b2cff', '#00f0ff', '#0b0422']
    }
  }
  if (rhythm.longestSession && rhythm.longestSession.durationMinutes >= 120) {
    return {
      title: 'The Binge Architect',
      subtitle: `Built a ${Math.round(rhythm.longestSession.durationMinutes / 60)}h+ nonstop #${topTag} marathon without blinking.`,
      emoji: '🛋️',
      vibeTags: ['Marathon Mode', `#${topTag}`, 'No Brakes'],
      palette: ['#ff6b00', '#ffe600', '#1f0d02']
    }
  }
  if (rhythm.lateNightPct >= 18) {
    return {
      title: 'Midnight Scroll Wizard',
      subtitle: `Fueled by blue light, #${topTag}, and "just one more before sleep."`,
      emoji: '🌙',
      vibeTags: ['After Hours', `#${topTag}`, 'No Sleep'],
      palette: ['#3b1cff', '#ff3b8d', '#060318']
    }
  }
  if (rhythm.longestStreakDays >= 100) {
    return {
      title: 'The Streak Machine',
      subtitle: `${rhythm.longestStreakDays} days in a row. You treat #${topTag} like a daily multivitamin.`,
      emoji: '🔥',
      vibeTags: [`${rhythm.longestStreakDays}D Run`, `#${topTag}`, 'Unbroken'],
      palette: ['#ff3b1f', '#c8f700', '#1c0603']
    }
  }
  if (likeBehavior.viewedCount >= 100 && likeBehavior.likeRatePct < 5) {
    return {
      title: 'The Tough Crowd',
      subtitle: `Watching everything, double-tapping almost nothing. A true #${topTag} gatekeeper.`,
      emoji: '🧐',
      vibeTags: ['High Standards', `#${topTag}`, 'Silent Judge'],
      palette: ['#161616', '#ffe600', '#0b0b0b']
    }
  }
  if (counts.reelLikeSharePct >= 75) {
    return {
      title: 'Pure Reels Purist',
      subtitle: `Static photos? Barely heard of them. You lived on #${topTag} reels all year.`,
      emoji: '🎬',
      vibeTags: ['9:16 Native', `#${topTag}`, 'Double-Tap Pro'],
      palette: ['#d4ff00', '#00d98b', '#041a10']
    }
  }
  return {
    title: 'Algorithm Main Character',
    subtitle: `Carefully training Instagram to serve #${topTag} and #${secondTag} on command.`,
    emoji: '✨',
    vibeTags: [`#${topTag}`, `#${secondTag}`, rhythm.chronotype],
    palette: ['#ff4d00', '#ffd000', '#1c0902']
  }
}

export const STORY_CATALOG: Record<string, StoryMeta> = {
  firstlikes: {
    id: 'firstlikes',
    kicker: 'FIG. 00 // ORIGIN',
    title: 'Where It All Started',
    shortLabel: 'First Reel',
    gradient: '#0B0B0B',
    accent: '#C8F700',
    exportTheme: { bg1: '#0B0B0B', bg2: '#C8F700', bg3: '#FF3B1F', accent: '#C8F700', accent2: '#FFE600', ink: '#F6F2E8', muted: '#C8C5BC' }
  },
  intro: {
    id: 'intro',
    kicker: 'FIG. 01 // RECAP',
    title: 'Your Reels Wrapped',
    shortLabel: 'Intro',
    gradient: '#C8F700',
    accent: '#0B0B0B',
    exportTheme: { bg1: '#C8F700', bg2: '#FF3B1F', bg3: '#0B0B0B', accent: '#FF3B1F', accent2: '#FFFFFF', ink: '#0B0B0B', muted: '#262626' }
  },
  tally: {
    id: 'tally',
    kicker: 'FIG. 02 // RECEIPT',
    title: 'You Were Busy',
    shortLabel: 'Totals',
    gradient: '#1B45F5',
    accent: '#FFE600',
    exportTheme: { bg1: '#1B45F5', bg2: '#FFE600', bg3: '#0B0B0B', accent: '#FFE600', accent2: '#FF4FD8', ink: '#FFFFFF', muted: '#DDE4FF' }
  },
  rhythm: {
    id: 'rhythm',
    kicker: 'FIG. 03 // CLOCK',
    title: 'When Doomscroll Hits',
    shortLabel: 'Clock',
    gradient: '#0B0B0B',
    accent: '#FF3B1F',
    exportTheme: { bg1: '#0B0B0B', bg2: '#FF3B1F', bg3: '#C8F700', accent: '#C8F700', accent2: '#FF3B1F', ink: '#F6F2E8', muted: '#D1CCC0' }
  },
  calendar: {
    id: 'calendar',
    kicker: 'FIG. 04 // PEAK',
    title: 'Biggest Months',
    shortLabel: 'Calendar',
    gradient: '#FF3B1F',
    accent: '#FFE600',
    exportTheme: { bg1: '#FF3B1F', bg2: '#FFE600', bg3: '#0B0B0B', accent: '#FFE600', accent2: '#F6F2E8', ink: '#FFFFFF', muted: '#FFE4DC' }
  },
  session: {
    id: 'session',
    kicker: 'FIG. 05 // BINGE',
    title: 'One More Reel',
    shortLabel: 'Binge',
    gradient: '#F5F0E6',
    accent: '#FF1F7A',
    exportTheme: { bg1: '#F5F0E6', bg2: '#FF1F7A', bg3: '#0B0B0B', accent: '#FF1F7A', accent2: '#1B45F5', ink: '#0B0B0B', muted: '#3B3732' }
  },
  dna: {
    id: 'dna',
    kicker: 'FIG. 06 // DNA',
    title: 'What Your FYP Knows',
    shortLabel: 'DNA',
    gradient: '#FF1F7A',
    accent: '#FFE600',
    exportTheme: { bg1: '#FF1F7A', bg2: '#0B0B0B', bg3: '#FFE600', accent: '#FFE600', accent2: '#00D4FF', ink: '#FFFFFF', muted: '#FFD6E8' }
  },
  ratio: {
    id: 'ratio',
    kicker: 'FIG. 07 // RATIO',
    title: 'Easy To Please?',
    shortLabel: 'Ratio',
    gradient: '#FFE600',
    accent: '#0B0B0B',
    exportTheme: { bg1: '#FFE600', bg2: '#1B45F5', bg3: '#0B0B0B', accent: '#1B45F5', accent2: '#FF3B1F', ink: '#0B0B0B', muted: '#2C2A14' }
  },
  creators: {
    id: 'creators',
    kicker: 'FIG. 08 // FEED',
    title: 'Living Rent-Free',
    shortLabel: 'Creators',
    gradient: '#00C9A7',
    accent: '#0B0B0B',
    exportTheme: { bg1: '#00C9A7', bg2: '#0B0B0B', bg3: '#FFE600', accent: '#FFE600', accent2: '#FF1F7A', ink: '#0B0B0B', muted: '#093830' }
  },
  replay: {
    id: 'replay',
    kicker: 'FIG. 09 // LOOP',
    title: 'On Infinite Loop',
    shortLabel: 'Replay',
    gradient: '#6A2BFF',
    accent: '#C8F700',
    exportTheme: { bg1: '#6A2BFF', bg2: '#C8F700', bg3: '#0B0B0B', accent: '#C8F700', accent2: '#FFFFFF', ink: '#FFFFFF', muted: '#E6DAFF' }
  },
  comments: {
    id: 'comments',
    kicker: 'FIG. 10 // DRAMA',
    title: 'You Read Every Reply',
    shortLabel: 'Comments',
    gradient: '#FF6B00',
    accent: '#0B0B0B',
    exportTheme: { bg1: '#FF6B00', bg2: '#0B0B0B', bg3: '#F5F0E6', accent: '#F5F0E6', accent2: '#0B0B0B', ink: '#0B0B0B', muted: '#2B1504' }
  },
  dms: {
    id: 'dms',
    kicker: 'FIG. 11 // DMS',
    title: 'Who Sends Chaos?',
    shortLabel: 'DMs',
    gradient: '#0E0E0E',
    accent: '#C8F700',
    exportTheme: { bg1: '#0E0E0E', bg2: '#1B45F5', bg3: '#C8F700', accent: '#C8F700', accent2: '#FF1F7A', ink: '#F6F2E8', muted: '#C8C5BC' }
  },
  emojis: {
    id: 'emojis',
    kicker: 'FIG. 12 // TONE',
    title: 'Reaction Forensics',
    shortLabel: 'Reactions',
    gradient: '#F5F0E6',
    accent: '#1B45F5',
    exportTheme: { bg1: '#F5F0E6', bg2: '#1B45F5', bg3: '#FF6B00', accent: '#1B45F5', accent2: '#FF6B00', ink: '#0B0B0B', muted: '#403C34' }
  },
  ads: {
    id: 'ads',
    kicker: 'FIG. 13 // SHIELD',
    title: 'Ad Resistance',
    shortLabel: 'Ads',
    gradient: '#00D4FF',
    accent: '#0B0B0B',
    exportTheme: { bg1: '#00D4FF', bg2: '#0B0B0B', bg3: '#C8F700', accent: '#C8F700', accent2: '#FF3B1F', ink: '#0B0B0B', muted: '#063744' }
  },
  sidequests: {
    id: 'sidequests',
    kicker: 'FIG. 14 // EXTRAS',
    title: 'Plots We Found',
    shortLabel: 'Extras',
    gradient: '#161616',
    accent: '#FFE600',
    exportTheme: { bg1: '#161616', bg2: '#FF1F7A', bg3: '#FFE600', accent: '#FFE600', accent2: '#00D4FF', ink: '#F6F2E8', muted: '#CAC6BE' }
  },
  persona: {
    id: 'persona',
    kicker: 'FIG. 15 // VERDICT',
    title: 'Your Reel Persona',
    shortLabel: 'Persona',
    gradient: '#FF3B1F',
    accent: '#C8F700',
    exportTheme: { bg1: '#FF3B1F', bg2: '#0B0B0B', bg3: '#C8F700', accent: '#C8F700', accent2: '#FFE600', ink: '#FFFFFF', muted: '#FFE4DC' }
  },
  twin: {
    id: 'twin',
    kicker: 'FIG. 16 // TWIN',
    title: 'Your Reels Twin',
    shortLabel: 'Twin',
    gradient: '#0B0B0B',
    accent: '#FF1F7A',
    exportTheme: { bg1: '#0B0B0B', bg2: '#FF1F7A', bg3: '#FFE600', accent: '#FF1F7A', accent2: '#C8F700', ink: '#F6F2E8', muted: '#C8C5BC' }
  }
}

export function buildStoryIds(report: Omit<WrappedReport, 'archetype' | 'storyIds'>): string[] {
  const ids: string[] = []
  if (report.firstReelLike) {
    ids.push('firstlikes')
  }
  ids.push('intro', 'tally', 'rhythm', 'calendar')
  if (report.rhythm.longestSession && report.rhythm.longestSession.durationMinutes >= 5) {
    ids.push('session')
  }
  if (report.topHashtags.length >= 3) {
    ids.push('dna')
  }
  if (report.likeBehavior.viewedCount >= 20) {
    ids.push('ratio')
  }
  if (report.topLikedCreators.length >= 3 || report.topViewedCreators.length >= 3) {
    ids.push('creators')
  }
  if (report.topRepeatVideo && report.counts.videosWatchedTotal >= 10) {
    ids.push('replay')
  }
  if (report.counts.commentsLikedTotal >= 10) {
    ids.push('comments')
  }
  if (report.counts.reelsSharedTotal >= 5 && report.topReelBuddies.length >= 1) {
    ids.push('dms')
  }
  // Twin card: right after dms, needs a 1:1 buddy with meaningful twin data
  if (report.topReelBuddies.length >= 1 && !report.topReelBuddies[0]!.isGroup && (report.topReelBuddies[0]!.longestStreakDays ?? 0) > 0) {
    ids.push('twin')
  }
  if (report.topReactions.length >= 2) {
    ids.push('emojis')
  }
  ids.push('persona')
  // twin now lives right after dms — remove from here
  return ids
}
