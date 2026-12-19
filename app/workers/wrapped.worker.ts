import { listZipEntries, readZipEntryText, type ZipEntry } from '../utils/zipReader'
import {
  buildArchetype,
  buildStoryIds,
  cleanHashtag,
  computeChronotype,
  extractHashtagsFromCaption,
  extractMediaItem,
  fixMetaEncoding,
  isMeaningfulHashtag,
  MONTH_NAMES,
  normalizeEmoji,
  normalizeIgUrl,
  toDateKey
} from '../utils/igParser'
import type {
  CollectionStat,
  CreatorStat,
  DayStat,
  DailyActivityPoint,
  DomainStat,
  FriendShareStat,
  MonthlyPoint,
  ParseProgress,
  SessionInfo,
  UrlHighlight,
  WrappedReport
} from '../types/wrapped'

type WorkerRequest
  = | { type: 'zip', file: File, targetYear?: number }
    | { type: 'files', entries: Array<{ path: string, file: File }>, targetYear?: number }

type WorkerResponse
  = | { type: 'progress', payload: ParseProgress }
    | { type: 'done', payload: WrappedReport }
    | { type: 'error', message: string }

interface RawFileRef {
  path: string // normalized lowercase relative path
  readText: () => Promise<string>
  size: number
}

const PROGRESS_QUIPS = [
  'Counting every "just one more reel"…',
  'Decoding Meta’s mystery emoji encoding…',
  'Measuring the damage done at 2 AM…',
  'Checking who carries the DM reels economy…',
  'Separating real laughs from sympathy likes…',
  'Investigating your comment-section archaeology…',
  'Auditing how many ads you ignored…',
  'Building your psychological FYP profile…',
  'Cross-referencing reels you watched vs liked…',
  'Forging your shareable Wrapped receipts…'
]

function postProgress(stage: string, progress: number, processedFiles: number, totalFiles: number, message?: string) {
  const quip = message || PROGRESS_QUIPS[Math.floor((progress / 100) * (PROGRESS_QUIPS.length - 1))] || PROGRESS_QUIPS[0]!
  self.postMessage({
    type: 'progress',
    payload: { stage, message: quip, progress: Math.min(99, Math.max(0, Math.round(progress))), processedFiles, totalFiles }
  } satisfies WorkerResponse)
}

function normalizePath(p: string): string {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

function isInterestingJson(normPath: string): boolean {
  if (!normPath.endsWith('.json')) return false
  if (normPath.includes('__macosx/')) return false

  return (
    normPath.includes('/likes/liked_posts')
    || normPath.includes('/likes/liked_comments')
    || normPath.includes('/story_interactions/stories_viewed')
    || normPath.includes('/story_interactions/story_likes')
    || normPath.includes('/ads_and_topics/videos_watched')
    || normPath.includes('/ads_and_topics/posts_viewed')
    || normPath.includes('/ads_and_topics/ads_viewed')
    || normPath.includes('/ads_and_topics/ads_clicked')
    || /\/messages\/inbox\/[^/]+\/message_\d+\.json$/.test(normPath)
    || normPath.includes('/saved/saved_posts')
    || normPath.includes('/saved/saved_collections')
    || normPath.includes('/comments/post_comments_')
    || normPath.includes('/comments/reels_comments')
    || normPath.includes('/personal_information/personal_information.json')
    || normPath.includes('/personal_information/note_and_repost_interactions')
    || normPath.includes('/login_and_profile_creation/signup_details')
    || normPath.includes('/followers_and_following/followers_')
    || normPath.includes('/followers_and_following/following.json')
    || normPath.includes('/followers_and_following/close_friends')
    || normPath.includes('/followers_and_following/recently_unfollowed_profiles')
    || normPath.includes('/link_history/link_history')
    || normPath.includes('/recent_searches/profile_searches')
    || normPath.includes('/recent_searches/word_or_phrase_searches')
    || normPath.includes('/threads/liked_threads')
    || normPath.includes('/threads/threads_viewed')
  )
}

function bumpCreator(map: Map<string, CreatorStat>, username: string, name?: string, amount = 1) {
  const key = username.toLowerCase().trim()
  if (!key || key === 'instagram user') return
  const existing = map.get(key)
  if (existing) {
    existing.count += amount
    if (!existing.name && name) existing.name = name
  } else {
    map.set(key, {
      username: username.trim(),
      name: (name || username).trim(),
      count: amount
    })
  }
}

function topCreators(map: Map<string, CreatorStat>, limit = 8): CreatorStat[] {
  return [...map.values()].sort((a, b) => b.count - a.count).slice(0, limit)
}

function bumpCount(map: Map<string, number>, key: string, amount = 1) {
  if (!key) return
  map.set(key, (map.get(key) || 0) + amount)
}

function readStringMapField(smd: Record<string, { value?: string, timestamp?: number }> | undefined, key: string): string {
  const val = smd?.[key]?.value
  return typeof val === 'string' ? fixMetaEncoding(val).trim() : ''
}

function readStringMapTs(smd: Record<string, { value?: string, timestamp?: number }> | undefined, key: string): number {
  const ts = smd?.[key]?.timestamp
  return typeof ts === 'number' && ts > 0 ? ts : 0
}

function extractDomain(rawUrl: string): string {
  try {
    const u = new URL(rawUrl)
    return u.hostname.replace(/^www\./, '').toLowerCase()
  } catch {
    return ''
  }
}

async function readJsonSafe(ref: RawFileRef): Promise<unknown> {
  try {
    const txt = await ref.readText()
    return JSON.parse(txt)
  } catch {
    return null
  }
}

async function runAnalysis(req: WorkerRequest) {
  postProgress('Indexing archive', 4, 0, 1, 'Peeking inside your Instagram archive…')

  let allRefs: RawFileRef[]
  if (req.type === 'zip') {
    const entries: ZipEntry[] = await listZipEntries(req.file)
    const filtered = entries.filter(e => isInterestingJson(normalizePath(e.name)))
    if (filtered.length === 0) {
      throw new Error('No Instagram JSON files found inside this ZIP. Make sure you exported in JSON format (not HTML).')
    }
    allRefs = filtered.map(entry => ({
      path: normalizePath(entry.name),
      size: entry.uncompressedSize,
      readText: () => readZipEntryText(req.file, entry)
    }))
  } else {
    const filtered = req.entries.filter(e => isInterestingJson(normalizePath(e.path)))
    if (filtered.length === 0) {
      throw new Error('No Instagram JSON files found in that folder. Make sure you exported in JSON format (not HTML).')
    }
    allRefs = filtered.map(item => ({
      path: normalizePath(item.path),
      size: item.file.size,
      readText: () => item.file.text()
    }))
  }

  // Sort small files first so profile identity (username/name) is known before DMs!
  allRefs.sort((a, b) => {
    const aProfile = a.path.includes('personal_information.json') ? 0 : 1
    const bProfile = b.path.includes('personal_information.json') ? 0 : 1
    if (aProfile !== bProfile) return aProfile - bProfile
    return a.size - b.size
  })

  const totalFiles = allRefs.length
  let processedFiles = 0

  // Profile identity
  let username = ''
  let displayName = ''
  let signupTs: number | null = null
  let privateAccount: boolean | null = null
  let emojiPongHighScore: number | null = null

  // Raw parsed collections for year-aware aggregation
  const likedItems: Array<{ ts: number, url: string, type: 'reel' | 'post' | 'story' | 'other', owner: string, ownerName: string, tags: string[], caption: string }> = []
  const likedCommentItems: Array<{ ts: number, url: string, type: 'reel' | 'post' | 'other', owner: string }> = []
  const viewedReelItems: Array<{ ts: number, url: string, owner: string, ownerName: string, tags: string[], caption: string }> = []
  const videosWatchedItems: Array<{ ts: number, url: string, type: 'reel' | 'post' | 'other', owner: string, ownerName: string, tags: string[], caption: string }> = []
  const storyLikeItems: Array<{ ts: number, owner: string, ownerName: string }> = []
  const adsViewedItems: Array<{ ts: number, owner: string, ownerName: string }> = []
  const adsClickedTs: number[] = []
  const linkItems: Array<{ ts: number, domain: string }> = []

  // Simple counters
  let postsViewed = 0
  let commentsWritten = 0
  let savedPostsTotal = 0
  let savedReelsTotal = 0
  let noteAndRepostInteractions = 0
  let recentlyUnfollowed = 0
  let closeFriends = 0
  let followersCount = 0
  let followingCount = 0
  let profileSearches = 0
  let keywordSearches = 0
  const recentSearchWords: string[] = []
  let threadsLiked = 0
  let threadsViewed = 0
  const savedCollections: CollectionStat[] = []

  // DM raw staging (no private message content kept!)
  interface StagedMessage {
    tsSec: number
    sender: string
    isReelShare: boolean
    isAnyShare: boolean
    shareOwner: string
    hasPhoto: boolean
    hasVideo: boolean
    hasAudio: boolean
    reactions: Array<{ actor: string, emoji: string }>
  }
  const conversations: Array<{ id: string, title: string, participants: string[], messages: StagedMessage[] }> = []

  const knownYears = new Map<number, number>()
  function noteYear(tsSec: number, weight = 1) {
    if (tsSec < 1262304000 || tsSec > 2051222400) return // sanity: 2010..2035
    const y = new Date(tsSec * 1000).getFullYear()
    knownYears.set(y, (knownYears.get(y) || 0) + weight)
  }

  // Parse every relevant JSON file
  for (const ref of allRefs) {
    processedFiles++
    const pct = 8 + (processedFiles / totalFiles) * 68
    const shortName = ref.path.split('/').slice(-1)[0] || ref.path
    if (processedFiles === 1 || processedFiles % 3 === 0 || ref.size > 1_000_000 || processedFiles === totalFiles) {
      const stageLabel = ref.path.includes('/messages/')
        ? 'Scanning DM reel shares'
        : ref.path.includes('liked_posts')
          ? 'Counting your likes'
          : ref.path.includes('liked_comments')
            ? 'Reading comment archaeology'
            : ref.path.includes('stories_viewed')
              ? 'Tracing recent reels watched'
              : ref.path.includes('videos_watched')
                ? 'Finding infinite replay loops'
                : 'Parsing Instagram data'
      postProgress(stageLabel, pct, processedFiles, totalFiles)
    }

    const data = await readJsonSafe(ref)
    if (!data) continue

    const p = ref.path

    if (p.includes('/personal_information/personal_information.json')) {
      const obj = data as { profile_user?: Array<{ string_map_data?: Record<string, { value?: string }> }> }
      const smd = obj.profile_user?.[0]?.string_map_data
      if (smd) {
        username = readStringMapField(smd, 'Username') || username
        displayName = readStringMapField(smd, 'Name') || displayName
        const priv = readStringMapField(smd, 'Private Account').toLowerCase()
        if (priv === 'true') privateAccount = true
        if (priv === 'false') privateAccount = false
        const pong = Number(readStringMapField(smd, 'Emoji Pong High Score'))
        if (Number.isFinite(pong) && pong > 0) emojiPongHighScore = pong
      }
      continue
    }

    if (p.includes('/login_and_profile_creation/signup_details')) {
      const obj = data as { account_history_registration_info?: Array<{ string_map_data?: Record<string, { value?: string, timestamp?: number }> }> }
      const smd = obj.account_history_registration_info?.[0]?.string_map_data
      if (smd) {
        const ts = readStringMapTs(smd, 'Time')
        if (ts > 0) signupTs = ts
        if (!displayName) {
          const maybeUser = readStringMapField(smd, 'Username')
          if (maybeUser) displayName = maybeUser
        }
      }
      continue
    }

    if (p.includes('/likes/liked_posts')) {
      const list = Array.isArray(data) ? data : ((data as { likes_media_likes?: unknown[] }).likes_media_likes || [])
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const item = extractMediaItem(raw as Record<string, unknown>)
        if (!item) continue
        if (item.timestamp > 0) noteYear(item.timestamp, 2)
        const tags = item.hashtags.map(cleanHashtag).filter(isMeaningfulHashtag)
        if (tags.length === 0 && item.caption) {
          tags.push(...extractHashtagsFromCaption(item.caption).slice(0, 6))
        }
        likedItems.push({
          ts: item.timestamp,
          url: item.url,
          type: item.urlType,
          owner: item.ownerUsername,
          ownerName: item.ownerName,
          tags: tags.slice(0, 8),
          caption: item.caption.slice(0, 140)
        })
      }
      continue
    }

    if (p.includes('/likes/liked_comments')) {
      const list = Array.isArray(data) ? data : ((data as { likes_comment_likes?: unknown[] }).likes_comment_likes || [])
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const obj = raw as { title?: string, string_list_data?: Array<{ href?: string, timestamp?: number }> }
        const owner = fixMetaEncoding(obj.title || '').trim()
        const first = obj.string_list_data?.[0]
        if (!first) continue
        const url = normalizeIgUrl(first.href || '')
        const ts = typeof first.timestamp === 'number' ? first.timestamp : 0
        if (ts > 0) noteYear(ts, 1)
        const type = url.includes('/reel/') ? 'reel' : url.includes('/p/') ? 'post' : 'other'
        likedCommentItems.push({ ts, url, type, owner })
      }
      continue
    }

    if (p.includes('/story_interactions/stories_viewed')) {
      const list = Array.isArray(data) ? data : []
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const item = extractMediaItem(raw as Record<string, unknown>)
        if (!item) continue
        const tags = item.hashtags.map(cleanHashtag).filter(isMeaningfulHashtag)
        if (tags.length === 0 && item.caption) {
          tags.push(...extractHashtagsFromCaption(item.caption).slice(0, 6))
        }
        viewedReelItems.push({
          ts: item.timestamp,
          url: item.url,
          owner: item.ownerUsername,
          ownerName: item.ownerName,
          tags: tags.slice(0, 8),
          caption: item.caption.slice(0, 140)
        })
      }
      continue
    }

    if (p.includes('/ads_and_topics/videos_watched')) {
      const list = Array.isArray(data) ? data : ((data as { impressions_history_videos_watched?: unknown[] }).impressions_history_videos_watched || [])
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const item = extractMediaItem(raw as Record<string, unknown>)
        if (!item) continue
        const tags = item.hashtags.map(cleanHashtag).filter(isMeaningfulHashtag)
        if (tags.length === 0 && item.caption) {
          tags.push(...extractHashtagsFromCaption(item.caption).slice(0, 6))
        }
        videosWatchedItems.push({
          ts: item.timestamp,
          url: item.url,
          type: item.urlType === 'reel' ? 'reel' : item.urlType === 'post' ? 'post' : 'other',
          owner: item.ownerUsername,
          ownerName: item.ownerName,
          tags: tags.slice(0, 8),
          caption: item.caption.slice(0, 140)
        })
      }
      continue
    }

    if (p.includes('/ads_and_topics/posts_viewed')) {
      const list = Array.isArray(data) ? data : ((data as { impressions_history_posts_seen?: unknown[] }).impressions_history_posts_seen || [])
      postsViewed += list.length
      continue
    }

    if (p.includes('/ads_and_topics/ads_viewed')) {
      const list = Array.isArray(data) ? data : ((data as { impressions_history_ads_seen?: unknown[] }).impressions_history_ads_seen || [])
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const item = extractMediaItem(raw as Record<string, unknown>)
        if (!item) continue
        adsViewedItems.push({ ts: item.timestamp, owner: item.ownerUsername, ownerName: item.ownerName })
      }
      continue
    }

    if (p.includes('/ads_and_topics/ads_clicked')) {
      const list = Array.isArray(data) ? data : []
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const ts = (raw as { timestamp?: number }).timestamp
        if (typeof ts === 'number' && ts > 0) adsClickedTs.push(ts)
      }
      continue
    }

    if (p.includes('/story_interactions/story_likes')) {
      const list = Array.isArray(data) ? data : []
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const item = extractMediaItem(raw as Record<string, unknown>)
        if (!item) continue
        if (item.timestamp > 0) noteYear(item.timestamp, 1)
        storyLikeItems.push({ ts: item.timestamp, owner: item.ownerUsername, ownerName: item.ownerName })
      }
      continue
    }

    if (p.includes('/saved/saved_posts')) {
      const list = Array.isArray(data) ? data : ((data as { saved_saved_media?: unknown[] }).saved_saved_media || [])
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        savedPostsTotal++
        const item = extractMediaItem(raw as Record<string, unknown>)
        if (item?.urlType === 'reel') savedReelsTotal++
      }
      continue
    }

    if (p.includes('/saved/saved_collections')) {
      const list = Array.isArray(data) ? data : []
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const lvs = (raw as { label_values?: Array<{ label?: string, value?: string, timestamp_value?: number }> }).label_values
        if (!Array.isArray(lvs)) continue
        let name = ''
        let privacy = 'Private'
        let updatedTs = 0
        for (const lv of lvs) {
          if (lv.label === 'Name' && lv.value) name = fixMetaEncoding(lv.value)
          if (lv.label === 'Privacy' && lv.value) privacy = fixMetaEncoding(lv.value)
          if (lv.label === 'Update time' && typeof lv.timestamp_value === 'number') updatedTs = lv.timestamp_value
        }
        if (name) savedCollections.push({ name, privacy, updatedTs })
      }
      continue
    }

    if (p.includes('/comments/post_comments_') || p.includes('/comments/reels_comments')) {
      if (Array.isArray(data)) {
        commentsWritten += data.length
      } else {
        const obj = data as { comments_reels_comments?: unknown[] }
        commentsWritten += obj.comments_reels_comments?.length || 0
      }
      continue
    }

    if (p.includes('/personal_information/note_and_repost_interactions')) {
      noteAndRepostInteractions += Array.isArray(data) ? data.length : 0
      continue
    }

    if (p.includes('/followers_and_following/followers_')) {
      followersCount += Array.isArray(data) ? data.length : 0
      continue
    }

    if (p.includes('/followers_and_following/following.json')) {
      const obj = data as { relationships_following?: unknown[] }
      followingCount = obj.relationships_following?.length || (Array.isArray(data) ? data.length : 0)
      continue
    }

    if (p.includes('/followers_and_following/close_friends')) {
      closeFriends += Array.isArray(data) ? data.length : ((data as { relationships_close_friends?: unknown[] }).relationships_close_friends?.length || 0)
      continue
    }

    if (p.includes('/followers_and_following/recently_unfollowed_profiles')) {
      recentlyUnfollowed += Array.isArray(data) ? data.length : ((data as { relationships_unfollowed_users?: unknown[] }).relationships_unfollowed_users?.length || 0)
      continue
    }

    if (p.includes('/link_history/link_history')) {
      const list = Array.isArray(data) ? data : []
      for (const raw of list) {
        if (!raw || typeof raw !== 'object') continue
        const ts = (raw as { timestamp?: number }).timestamp || 0
        const lvs = (raw as { label_values?: Array<{ label?: string, value?: string }> }).label_values
        const urlVal = lvs?.find(lv => lv.label === 'Website link you visited')?.value || ''
        const domain = extractDomain(urlVal)
        if (domain) linkItems.push({ ts, domain })
      }
      continue
    }

    if (p.includes('/recent_searches/profile_searches')) {
      const obj = data as { searches_user?: unknown[] }
      profileSearches += obj.searches_user?.length || (Array.isArray(data) ? data.length : 0)
      continue
    }

    if (p.includes('/recent_searches/word_or_phrase_searches')) {
      const obj = data as { searches_keyword?: Array<{ string_map_data?: Record<string, { value?: string }> }> }
      const arr = obj.searches_keyword || []
      keywordSearches += arr.length
      for (const item of arr) {
        const w = readStringMapField(item.string_map_data, 'Search')
        if (w && recentSearchWords.length < 8) recentSearchWords.push(w)
      }
      continue
    }

    if (p.includes('/threads/liked_threads')) {
      const obj = data as { text_post_app_media_likes?: unknown[] }
      threadsLiked += obj.text_post_app_media_likes?.length || 0
      continue
    }

    if (p.includes('/threads/threads_viewed')) {
      const obj = data as { text_post_app_text_post_app_posts_seen?: unknown[] }
      threadsViewed += obj.text_post_app_text_post_app_posts_seen?.length || 0
      continue
    }

    if (/\/messages\/inbox\/[^/]+\/message_\d+\.json$/.test(p)) {
      const obj = data as {
        participants?: Array<{ name?: string }>
        title?: string
        messages?: Array<{
          sender_name?: string
          timestamp_ms?: number
          share?: { link?: string, original_content_owner?: string }
          photos?: unknown[]
          videos?: unknown[]
          audio_files?: unknown[]
          reactions?: Array<{ actor?: string, reaction?: string }>
        }>
      }
      const convFolder = p.split('/').slice(-2, -1)[0] || shortName
      const title = fixMetaEncoding(obj.title || convFolder)
      const participants = (obj.participants || []).map(x => fixMetaEncoding(x.name || '')).filter(Boolean)
      const msgs: StagedMessage[] = []
      for (const m of obj.messages || []) {
        const tsSec = m.timestamp_ms ? Math.floor(m.timestamp_ms / 1000) : 0
        if (tsSec > 0) noteYear(tsSec, 1)
        const shareLink = m.share?.link || ''
        msgs.push({
          tsSec,
          sender: fixMetaEncoding(m.sender_name || ''),
          isReelShare: shareLink.includes('/reel/') || shareLink.includes('/reels/'),
          isAnyShare: Boolean(m.share),
          shareOwner: fixMetaEncoding(m.share?.original_content_owner || ''),
          hasPhoto: Array.isArray(m.photos) && m.photos.length > 0,
          hasVideo: Array.isArray(m.videos) && m.videos.length > 0,
          hasAudio: Array.isArray(m.audio_files) && m.audio_files.length > 0,
          reactions: Array.isArray(m.reactions)
            ? m.reactions.map(r => ({ actor: fixMetaEncoding(r.actor || ''), emoji: normalizeEmoji(r.reaction || '') })).filter(r => r.emoji)
            : []
        })
      }
      if (msgs.length > 0) {
        conversations.push({ id: convFolder, title, participants, messages: msgs })
      }
    }
  }

  postProgress('Connecting the dots', 82, totalFiles, totalFiles, 'Determining who you actually are on Instagram…')

  // Pick target year (most active recent year)
  const availableYears = [...knownYears.entries()]
    .filter(([, count]) => count >= 20)
    .sort((a, b) => b[0] - a[0])
    .map(([y]) => y)
  const fallbackYear = knownYears.size > 0
    ? [...knownYears.entries()].sort((a, b) => b[1] - a[1])[0]![0]
    : new Date().getFullYear()
  const year = req.targetYear && availableYears.includes(req.targetYear)
    ? req.targetYear
    : (availableYears[0] || fallbackYear)

  const inTargetYear = (tsSec: number) => {
    if (tsSec <= 0) return false
    return new Date(tsSec * 1000).getFullYear() === year
  }

  // Detect the user's DM sender_name robustly (matches displayName OR most frequent sender across distinct 1:1 chats)
  let selfSenderName = displayName
  if (!selfSenderName && conversations.length > 0) {
    const senderConvPresence = new Map<string, number>()
    for (const c of conversations) {
      const seen = new Set<string>()
      for (const m of c.messages) {
        if (m.sender) seen.add(m.sender)
      }
      for (const s of seen) {
        bumpCount(senderConvPresence, s, 1)
      }
    }
    const topSender = [...senderConvPresence.entries()].sort((a, b) => b[1] - a[1])[0]
    if (topSender) selfSenderName = topSender[0]
  }
  const selfLower = selfSenderName.toLowerCase().trim()
  const isSelf = (name: string) => Boolean(selfLower && name.toLowerCase().trim() === selfLower)

  // --- Aggregate Likes ---
  const yearLikes = likedItems.filter(i => inTargetYear(i.ts))
  const activeLikes = yearLikes.length > 0 ? yearLikes : likedItems
  let reelsLiked = 0
  let postsLiked = 0
  const likedUrlSet = new Set<string>()
  const likedCreatorsMap = new Map<string, CreatorStat>()
  const hashtagMap = new Map<string, number>()
  const hourly = Array<number>(24).fill(0)
  const weekday = Array<number>(7).fill(0)
  const monthly: MonthlyPoint[] = MONTH_NAMES.map((month, index) => ({
    month,
    index,
    likedReels: 0,
    likedPosts: 0,
    sharedReels: 0,
    commentsLiked: 0
  }))
  const dayMap = new Map<string, DayStat>()
  const sessionTimestamps: number[] = []
  let firstReelLikeTs: number | null = null
  let firstReelLike: { ts: number, url: string, owner: string, caption: string } | null = null
  let lastReelLikeTs: number | null = null

  function getDay(dateKey: string): DayStat {
    let d = dayMap.get(dateKey)
    if (!d) {
      d = { date: dateKey, likedReels: 0, sharedReels: 0, commentsLiked: 0, total: 0 }
      dayMap.set(dateKey, d)
    }
    return d
  }

  for (const item of activeLikes) {
    if (item.url) likedUrlSet.add(item.url)
    if (item.type === 'reel') {
      reelsLiked++
      if (item.ts > 0) {
        if (firstReelLikeTs === null || item.ts < firstReelLikeTs) {
          firstReelLikeTs = item.ts
          firstReelLike = { ts: item.ts, url: item.url, owner: item.ownerUsername, caption: item.caption }
        }
        if (lastReelLikeTs === null || item.ts > lastReelLikeTs) lastReelLikeTs = item.ts
      }
    } else if (item.type === 'post') {
      postsLiked++
    }
    if (item.owner) bumpCreator(likedCreatorsMap, item.owner, item.ownerName)
    for (const tag of item.tags) bumpCount(hashtagMap, tag, 1)
    if (item.ts > 0) {
      const d = new Date(item.ts * 1000)
      hourly[d.getHours()] = (hourly[d.getHours()] || 0) + 1
      weekday[d.getDay()] = (weekday[d.getDay()] || 0) + 1
      const mo = monthly[d.getMonth()]!
      if (item.type === 'reel') mo.likedReels++
      else mo.likedPosts++
      const ds = getDay(toDateKey(item.ts))
      if (item.type === 'reel') ds.likedReels++
      ds.total++
      sessionTimestamps.push(item.ts)
    }
  }

  // --- Aggregate Liked Comments ---
  const yearComments = likedCommentItems.filter(i => inTargetYear(i.ts))
  const activeComments = yearComments.length > 0 ? yearComments : likedCommentItems
  let reelCommentsLiked = 0
  let postCommentsLiked = 0
  const commentCreatorsMap = new Map<string, CreatorStat>()
  const commentReelCounts = new Map<string, number>()

  for (const item of activeComments) {
    if (item.type === 'reel') reelCommentsLiked++
    else if (item.type === 'post') postCommentsLiked++
    if (item.owner) bumpCreator(commentCreatorsMap, item.owner, item.owner)
    if (item.url) bumpCount(commentReelCounts, item.url, 1)
    if (item.ts > 0) {
      const d = new Date(item.ts * 1000)
      hourly[d.getHours()] = (hourly[d.getHours()] || 0) + 0.35 // lighter weight for rhythm
      monthly[d.getMonth()]!.commentsLiked++
      const ds = getDay(toDateKey(item.ts))
      ds.commentsLiked++
      ds.total++
      sessionTimestamps.push(item.ts)
    }
  }

  // --- Build URL metadata lookup for drama reels & repeat videos ---
  const urlMetaMap = new Map<string, { owner: string, caption: string, ts: number }>()
  for (const item of likedItems) {
    if (item.url && !urlMetaMap.has(item.url)) urlMetaMap.set(item.url, { owner: item.owner, caption: item.caption, ts: item.ts })
  }
  for (const item of viewedReelItems) {
    if (item.url && !urlMetaMap.has(item.url)) urlMetaMap.set(item.url, { owner: item.owner, caption: item.caption, ts: item.ts })
  }
  for (const item of videosWatchedItems) {
    if (item.url && !urlMetaMap.has(item.url)) urlMetaMap.set(item.url, { owner: item.owner, caption: item.caption, ts: item.ts })
  }

  const topCommentDramaReels: UrlHighlight[] = [...commentReelCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 3)
    .map(([url, count]) => {
      const meta = urlMetaMap.get(url)
      return {
        url,
        owner: meta?.owner || '',
        caption: meta?.caption || '',
        count,
        timestamp: meta?.ts
      }
    })

  // --- Aggregate stories_viewed (actually Reels viewed in last ~30d!) ---
  let reelsViewedMatchedLikes = 0
  const viewedCreatorsMap = new Map<string, CreatorStat>()
  const viewedDates: number[] = []
  for (const item of viewedReelItems) {
    if (item.url && likedUrlSet.has(item.url)) reelsViewedMatchedLikes++
    if (item.owner) bumpCreator(viewedCreatorsMap, item.owner, item.ownerName)
    for (const tag of item.tags) bumpCount(hashtagMap, tag, 0.5)
    if (item.ts > 0) viewedDates.push(item.ts)
  }

  let windowLabel = 'Recent viewing window'
  if (viewedDates.length > 0) {
    viewedDates.sort((a, b) => a - b)
    const d0 = new Date(viewedDates[0]! * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    const d1 = new Date(viewedDates[viewedDates.length - 1]! * 1000).toLocaleDateString('en-US', { month: 'short', day: 'numeric' })
    windowLabel = `${d0} – ${d1}`
  }

  // Secret obsession / no-like creator: watched most in stories_viewed with 0 likes
  let topNoLikeCreator: CreatorStat | null = null
  for (const c of [...viewedCreatorsMap.values()].sort((a, b) => b.count - a.count)) {
    const likedCount = likedCreatorsMap.get(c.username.toLowerCase())?.count || 0
    if (likedCount === 0 && c.count >= 5) {
      topNoLikeCreator = c
      break
    }
  }

  // --- Aggregate videos_watched (repeat impressions / loops!) ---
  const videoUrlCounts = new Map<string, number>()
  const videoMeta = new Map<string, { owner: string, caption: string, ts: number }>()
  for (const item of videosWatchedItems) {
    if (item.url) {
      bumpCount(videoUrlCounts, item.url, 1)
      if (!videoMeta.has(item.url)) videoMeta.set(item.url, { owner: item.owner, caption: item.caption, ts: item.ts })
    }
    for (const tag of item.tags) bumpCount(hashtagMap, tag, 0.5)
  }
  const topRepeatVideos: UrlHighlight[] = [...videoUrlCounts.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 4)
    .map(([url, count]) => {
      const m = videoMeta.get(url)
      return { url, owner: m?.owner || '', caption: m?.caption || '', count, timestamp: m?.ts }
    })

  // --- Aggregate DMs (merged by conversation id) ---
  const convMap = new Map<string, { title: string, participants: string[], messages: StagedMessage[] }>()
  for (const c of conversations) {
    const existing = convMap.get(c.id)
    if (existing) {
      existing.messages.push(...c.messages)
    } else {
      convMap.set(c.id, { title: c.title, participants: c.participants, messages: [...c.messages] })
    }
  }

  let reelsSharedSent = 0
  let reelsSharedReceived = 0
  let totalSharesInDms = 0
  let totalDmMessages = 0
  let dmReactionsDropped = 0
  let dmReactionsReceived = 0
  let audioFilesSent = 0
  let photosSent = 0
  let videosSent = 0
  let selfChatReels = 0
  const friendMap = new Map<string, FriendShareStat>()
  const reactionAllMap = new Map<string, number>()
  const reactionSentMap = new Map<string, number>()
  const reactionRecvMap = new Map<string, number>()
  const dmSharedCreatorMap = new Map<string, CreatorStat>()
  let biggestDmDumpDay: WrappedReport['biggestDmDumpDay'] = null
  const dumpTracker = new Map<string, number>() // key = friend|dir|date

  for (const conv of convMap.values()) {
    const isGroup = conv.participants.length > 2
    const isSelfChat = conv.participants.length === 1
    let sentR = 0
    let recvR = 0
    let msgCount = 0

    // Twin stats accumulators (1:1 chats only)
    let myMsgCount = 0
    let theirMsgCount = 0
    const myHours = new Array(24).fill(0) as number[]
    const theirHours = new Array(24).fill(0) as number[]
    const activeDaysSet = new Set<string>()
    const dayMsgCount = new Map<string, number>()
    // For reply gap: store sorted message sequence [tsSec, fromMe]
    const msgSeq: Array<{ ts: number, fromMe: boolean }> = []

    for (const m of conv.messages) {
      if (year && m.tsSec > 0 && !inTargetYear(m.tsSec)) continue
      msgCount++
      totalDmMessages++
      const fromMe = isSelf(m.sender) || isSelfChat

      if (m.hasAudio && fromMe) audioFilesSent++
      if (m.hasPhoto && fromMe) photosSent++
      if (m.hasVideo && fromMe) videosSent++
      if (m.isAnyShare) totalSharesInDms++

      // Twin per-message stats for 1:1 chats
      if (!isGroup && !isSelfChat && m.tsSec > 0) {
        const d = new Date(m.tsSec * 1000)
        const h = d.getHours()
        const dk = toDateKey(m.tsSec)
        activeDaysSet.add(dk)
        dayMsgCount.set(dk, (dayMsgCount.get(dk) || 0) + 1)
        if (fromMe) { myMsgCount++; myHours[h] = (myHours[h] || 0) + 1 }
        else { theirMsgCount++; theirHours[h] = (theirHours[h] || 0) + 1 }
        msgSeq.push({ ts: m.tsSec, fromMe })
      }

      if (m.isReelShare) {
        if (isSelfChat) {
          selfChatReels++
          sentR++
          reelsSharedSent++
        } else if (fromMe) {
          sentR++
          reelsSharedSent++
        } else {
          recvR++
          reelsSharedReceived++
        }
        if (m.shareOwner) bumpCreator(dmSharedCreatorMap, m.shareOwner, m.shareOwner)
        if (m.tsSec > 0) {
          const d = new Date(m.tsSec * 1000)
          monthly[d.getMonth()]!.sharedReels++
          const dateKey = toDateKey(m.tsSec)
          const ds = getDay(dateKey)
          ds.sharedReels++
          ds.total++
          if (fromMe) {
            hourly[d.getHours()] = (hourly[d.getHours()] || 0) + 0.6
            weekday[d.getDay()] = (weekday[d.getDay()] || 0) + 0.6
            sessionTimestamps.push(m.tsSec)
          }
          if (!isSelfChat) {
            const dir = fromMe ? 'sent' : 'received'
            const k = `${conv.title}|||${dir}|||${dateKey}`
            bumpCount(dumpTracker, k, 1)
          }
        }
      }

      for (const r of m.reactions) {
        bumpCount(reactionAllMap, r.emoji, 1)
        if (isSelf(r.actor)) {
          dmReactionsDropped++
          bumpCount(reactionSentMap, r.emoji, 1)
        } else {
          dmReactionsReceived++
          bumpCount(reactionRecvMap, r.emoji, 1)
        }
      }
    }

    if (!isSelfChat && (sentR + recvR > 0 || msgCount > 0)) {
      const friendName = conv.title
      const prev = friendMap.get(friendName)
      if (prev) {
        prev.sentReels += sentR
        prev.receivedReels += recvR
        prev.totalReels += sentR + recvR
        prev.totalMessages += msgCount
        // Merge twin accumulators if already exists (multi-file conv)
        if (!isGroup) {
          prev.myMessages = (prev.myMessages || 0) + myMsgCount
          prev.theirMessages = (prev.theirMessages || 0) + theirMsgCount
        }
      } else {
        const stat: FriendShareStat = {
          name: friendName,
          isGroup,
          sentReels: sentR,
          receivedReels: recvR,
          totalReels: sentR + recvR,
          totalMessages: msgCount
        }
        // Compute twin stats for 1:1 chats
        if (!isGroup && msgSeq.length > 0) {
          stat.myMessages = myMsgCount
          stat.theirMessages = theirMsgCount

          // Active days + longest streak
          const sortedDays = [...activeDaysSet].sort()
          stat.activeDaysTogether = sortedDays.length
          let longestStreak = 1, curStreak = 1
          for (let i = 1; i < sortedDays.length; i++) {
            const prev = sortedDays[i - 1]!, cur = sortedDays[i]!
            const gap = (new Date(cur).getTime() - new Date(prev).getTime()) / 86400000
            if (gap === 1) { curStreak++; if (curStreak > longestStreak) longestStreak = curStreak }
            else curStreak = 1
          }
          stat.longestStreakDays = longestStreak

          // Busiest day
          let busiestDay = '', busiestCount = 0
          for (const [dk, cnt] of dayMsgCount.entries()) {
            if (cnt > busiestCount) { busiestCount = cnt; busiestDay = dk }
          }
          stat.busiestDay = busiestDay
          stat.busiestDayCount = busiestCount

          // Peak hours
          stat.myPeakHour = myHours.indexOf(Math.max(...myHours))
          stat.theirPeakHour = theirHours.indexOf(Math.max(...theirHours))

          // Late night % (00–04h)
          const myTotal = myHours.reduce((a, b) => a + b, 0) || 1
          const theirTotal = theirHours.reduce((a, b) => a + b, 0) || 1
          stat.myLateNightPct = Math.round(((myHours[0]||0)+(myHours[1]||0)+(myHours[2]||0)+(myHours[3]||0)+(myHours[4]||0)) / myTotal * 100)
          stat.theirLateNightPct = Math.round(((theirHours[0]||0)+(theirHours[1]||0)+(theirHours[2]||0)+(theirHours[3]||0)+(theirHours[4]||0)) / theirTotal * 100)
          // Work hours % (09–17h)
          const myWork = (myHours[9]||0)+(myHours[10]||0)+(myHours[11]||0)+(myHours[12]||0)+(myHours[13]||0)+(myHours[14]||0)+(myHours[15]||0)+(myHours[16]||0)+(myHours[17]||0)
          const theirWork = (theirHours[9]||0)+(theirHours[10]||0)+(theirHours[11]||0)+(theirHours[12]||0)+(theirHours[13]||0)+(theirHours[14]||0)+(theirHours[15]||0)+(theirHours[16]||0)+(theirHours[17]||0)
          stat.myWorkHoursPct = Math.round(myWork / myTotal * 100)
          stat.theirWorkHoursPct = Math.round(theirWork / theirTotal * 100)

          // Faster replier — median reply gap (exchanges under 1h only)
          const myGaps: number[] = [], theirGaps: number[] = []
          const sorted = [...msgSeq].sort((a, b) => a.ts - b.ts)
          for (let i = 1; i < sorted.length; i++) {
            const prev = sorted[i - 1]!, cur = sorted[i]!
            if (cur.fromMe !== prev.fromMe) {
              const gapMin = (cur.ts - prev.ts) / 60
              if (gapMin > 0 && gapMin < 60) {
                if (cur.fromMe) myGaps.push(gapMin)
                else theirGaps.push(gapMin)
              }
            }
          }
          function median(arr: number[]) {
            if (arr.length === 0) return 999
            const s = [...arr].sort((a, b) => a - b)
            return s[Math.floor(s.length / 2)]!
          }
          const myMed = median(myGaps)
          const theirMed = median(theirGaps)
          stat.myMedianReplyMin = Math.round(myMed * 10) / 10
          stat.theirMedianReplyMin = Math.round(theirMed * 10) / 10
          const diff = myMed - theirMed
          stat.fasterReplier = Math.abs(diff) < 0.5 ? 'tied' : diff < 0 ? 'me' : 'them'
        }
        friendMap.set(friendName, stat)
      }
    }
  }

  for (const [key, count] of dumpTracker.entries()) {
    if (!biggestDmDumpDay || count > biggestDmDumpDay.count) {
      const [friendName, dir, date] = key.split('|||')
      biggestDmDumpDay = {
        friendName: friendName || 'Unknown',
        direction: dir === 'sent' ? 'sent' : 'received',
        date: date || '',
        count
      }
    }
  }

  const topReelBuddies = [...friendMap.values()]
    .filter(f => f.totalReels > 0)
    .sort((a, b) => b.totalReels - a.totalReels)
    .slice(0, 6)

  // --- Story Likes ---
  const storyFriendMap = new Map<string, CreatorStat>()
  for (const s of storyLikeItems) {
    if (s.owner) bumpCreator(storyFriendMap, s.owner, s.ownerName)
  }

  // --- Ads & Links ---
  const advMap = new Map<string, CreatorStat>()
  for (const a of adsViewedItems) {
    if (a.owner) bumpCreator(advMap, a.owner, a.ownerName)
  }
  const domainMap = new Map<string, number>()
  for (const l of linkItems) bumpCount(domainMap, l.domain, 1)
  const topDomains: DomainStat[] = [...domainMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 6)
    .map(([domain, count]) => ({ domain, count }))

  // --- Scroll Sessions & Streaks ---
  postProgress('Calculating marathons', 92, totalFiles, totalFiles, 'Reconstructing your longest scrolling binges…')

  sessionTimestamps.sort((a, b) => a - b)
  const GAP_SECONDS = 25 * 60 // 25 min idle gap breaks a scrolling session
  let sessionsCount = 0
  let sessionsOver60m = 0
  let totalSessionMin = 0
  let longestSession: SessionInfo | null = null
  const allSessions: SessionInfo[] = []

  if (sessionTimestamps.length > 0) {
    let start = sessionTimestamps[0]!
    let prev = start
    let actions = 1
    const closeSession = () => {
      if (actions < 3) return
      const durationMinutes = Math.max(2, Math.round((prev - start) / 60))
      sessionsCount++
      totalSessionMin += durationMinutes
      if (durationMinutes >= 60) sessionsOver60m++
      const session: SessionInfo = { startTs: start, endTs: prev, durationMinutes, actions }
      allSessions.push(session)
      if (!longestSession || durationMinutes > longestSession.durationMinutes) {
        longestSession = session
      }
    }
    for (let i = 1; i < sessionTimestamps.length; i++) {
      const cur = sessionTimestamps[i]!
      if (cur - prev > GAP_SECONDS) {
        closeSession()
        start = cur
        actions = 1
      } else {
        actions++
      }
      prev = cur
    }
    closeSession()
  }

  const topSessions = [...allSessions]
    .sort((a, b) => b.durationMinutes - a.durationMinutes)
    .slice(0, 5)

  // Daily streak & busiest day
  const sortedDays = [...dayMap.values()].sort((a, b) => a.date.localeCompare(b.date))
  let longestStreakDays = 0
  let currentStreak = 0
  let prevDayMs = -1
  let busiestDay: DayStat | null = null
  for (const ds of sortedDays) {
    if (!busiestDay || (ds.likedReels + ds.sharedReels) > (busiestDay.likedReels + busiestDay.sharedReels)) {
      busiestDay = ds
    }
    const [yy, mm, dd] = ds.date.split('-').map(Number)
    const ms = Date.UTC(yy || 2026, (mm || 1) - 1, dd || 1)
    if (prevDayMs !== -1 && Math.round((ms - prevDayMs) / 86400000) === 1) {
      currentStreak++
    } else {
      currentStreak = 1
    }
    if (currentStreak > longestStreakDays) longestStreakDays = currentStreak
    prevDayMs = ms
  }

  const chrono = computeChronotype(hourly)
  const totalWeekday = weekday.reduce((a, b) => a + b, 0) || 1
  const weekendPct = (((weekday[0] || 0) + (weekday[6] || 0)) / totalWeekday) * 100
  const peakWeekday = weekday.indexOf(Math.max(...weekday))

  const totalLikes = reelsLiked + postsLiked
  const reelLikeSharePct = totalLikes > 0 ? (reelsLiked / totalLikes) * 100 : 0
  const commentsLikedTotal = activeComments.length
  const reelCommentSharePct = commentsLikedTotal > 0 ? (reelCommentsLiked / commentsLikedTotal) * 100 : 0

  // Like rate from stories_viewed (which contains Reels viewed!)
  const viewedCount = viewedReelItems.length
  const likeRatePct = viewedCount > 0 ? (reelsViewedMatchedLikes / viewedCount) * 100 : 0
  let verdict = 'Balanced Scroller'
  let verdictSub = 'Selective, yet respectful to the creators.'
  if (likeRatePct >= 28) {
    verdict = 'Generous Double-Tapper'
    verdictSub = 'You hand out likes like candy. Creators adore you.'
  } else if (likeRatePct >= 14) {
    verdict = 'Certified Reel Appreciator'
    verdictSub = `You double-tap roughly 1 in every ${Math.max(2, Math.round(100 / Math.max(likeRatePct, 1)))} reels.`
  } else if (likeRatePct >= 5) {
    verdict = 'Tough Crowd'
    verdictSub = 'You make creators EARN that double-tap.'
  } else if (viewedCount > 0) {
    verdict = 'Stealth Lurker'
    verdictSub = 'Silent watcher. Leaving zero digital fingerprints.'
  }

  const adsViewed = adsViewedItems.length
  const adsClicked = adsClickedTs.length
  const adResistancePct = adsViewed > 0 ? Math.max(0, (1 - adsClicked / adsViewed) * 100) : 100

  const topHashtags = [...hashtagMap.entries()]
    .sort((a, b) => b[1] - a[1])
    .slice(0, 12)
    .map(([tag, count]) => ({ tag, count: Math.round(count) }))

  const mapEmojiList = (map: Map<string, number>) =>
    [...map.entries()].sort((a, b) => b[1] - a[1]).slice(0, 6).map(([emoji, count]) => ({ emoji, count }))

  // Estimate watch time playfully (~22s avg per liked/viewed reel assuming many viewed aren't liked)
  const effectiveReels = Math.max(reelsLiked * 2.4, viewedCount * 12)
  const estimatedWatchMinutes = Math.round((effectiveReels * 18) / 60)

  const accountAgeYears = signupTs
    ? Math.max(1, Math.round(((Date.now() / 1000 - signupTs) / (365.25 * 86400)) * 10) / 10)
    : null

  const coverageNote: string[] = []
  if (viewedCount > 0) coverageNote.push(`Reels viewed (stories_viewed.json) covers ${windowLabel}`)
  if (videosWatchedItems.length > 0) coverageNote.push(`Videos watched covers ${videosWatchedItems.length.toLocaleString('en-US')} impressions`)
  coverageNote.push(`Likes, comment likes & DMs span ${year}`)

  const baseReport: Omit<WrappedReport, 'archetype' | 'storyIds'> = {
    isSample: false,
    year,
    availableYears: availableYears.length > 0 ? availableYears : [year],
    generatedAt: Date.now(),
    username: username || (displayName ? displayName.toLowerCase().replace(/\s+/g, '.') : 'you'),
    displayName: displayName || username || 'You',
    accountAgeYears,
    signupTs,
    privateAccount,
    emojiPongHighScore,
    coverageNote,
    firstReelLike,
    counts: {
      reelsLiked,
      postsLiked,
      totalLikes,
      reelLikeSharePct,
      commentsLikedTotal,
      reelCommentsLiked,
      postCommentsLiked,
      reelCommentSharePct,
      commentsWritten,
      reelsViewed: viewedCount,
      reelsViewedMatchedLikes,
      videosWatchedTotal: videosWatchedItems.length,
      videosWatchedUnique: videoUrlCounts.size,
      postsViewed,
      reelsSharedSent,
      reelsSharedReceived,
      reelsSharedTotal: reelsSharedSent + reelsSharedReceived,
      totalSharesInDms,
      totalDmMessages,
      totalDmConversations: convMap.size,
      dmReactionsDropped,
      dmReactionsReceived,
      savedPostsTotal,
      savedReelsTotal,
      savedCollectionsCount: savedCollections.length,
      storyLikes: storyLikeItems.length,
      adsViewed,
      adsClicked,
      linksVisited: linkItems.length,
      noteAndRepostInteractions,
      recentlyUnfollowed,
      closeFriends,
      followersCount,
      followingCount,
      profileSearches,
      keywordSearches,
      threadsLiked,
      threadsViewed,
      audioFilesSent,
      photosSent,
      videosSent,
      estimatedWatchMinutes
    },
    rhythm: {
      hourly: hourly.map((count, hour) => ({ hour, count: Math.round(count) })),
      weekday: weekday.map(n => Math.round(n)),
      monthly,
      peakHour: chrono.peakHour,
      peakWeekday,
      lateNightPct: chrono.lateNightPct,
      morningPct: chrono.morningPct,
      weekendPct,
      chronotype: chrono.label,
      chronotypeEmoji: chrono.emoji,
      chronotypeBlurb: chrono.blurb,
      busiestDay,
      longestStreakDays,
      longestSession,
      topSessions,
      sessionsCount,
      sessionsOver60m,
      avgSessionMinutes: sessionsCount > 0 ? Math.round(totalSessionMin / sessionsCount) : 0,
      activeDays: sortedDays.length,
      firstReelLikeTs,
      lastReelLikeTs
    },
    dailyActivity: [...dayMap.entries()]
      .filter(([, ds]) => ds.total > 0)
      .map(([date, ds]) => ({ date, total: ds.total }))
      .sort((a, b) => a.date.localeCompare(b.date)),
    likeBehavior: {
      viewedCount,
      likedFromViewedCount: reelsViewedMatchedLikes,
      likeRatePct,
      verdict,
      verdictSub,
      windowLabel
    },
    topLikedCreators: topCreators(likedCreatorsMap, 8),
    topViewedCreators: topCreators(viewedCreatorsMap, 8),
    topNoLikeCreator,
    topCommentSectionCreators: topCreators(commentCreatorsMap, 6),
    topHashtags,
    topTopics: topHashtags.slice(0, 5).map(t => t.tag),
    topRepeatVideo: topRepeatVideos[0] || null,
    topRepeatVideos,
    topCommentDramaReel: topCommentDramaReels[0] || null,
    topCommentDramaReels,
    topStoryLikedFriends: topCreators(storyFriendMap, 5),
    mostSharedCreatorsInDms: topCreators(dmSharedCreatorMap, 5),
    topReelBuddies,
    biggestDmDumpDay,
    topReactions: mapEmojiList(reactionAllMap),
    topReactionsSent: mapEmojiList(reactionSentMap),
    topReactionsReceived: mapEmojiList(reactionRecvMap),
    selfChatReels,
    topAdvertisers: topCreators(advMap, 6),
    adResistancePct,
    topDomains,
    savedCollections: savedCollections.sort((a, b) => b.updatedTs - a.updatedTs).slice(0, 12),
    recentSearchWords
  }

  const report: WrappedReport = {
    ...baseReport,
    archetype: buildArchetype(baseReport),
    storyIds: buildStoryIds(baseReport)
  }

  postProgress('Done', 100, totalFiles, totalFiles, 'Your Reels Wrapped is ready!')
  self.postMessage({ type: 'done', payload: report } satisfies WorkerResponse)
}

self.onmessage = (event: MessageEvent<WorkerRequest>) => {
  runAnalysis(event.data).catch((err: unknown) => {
    const message = err instanceof Error ? err.message : 'Something went wrong while reading your Instagram data.'
    self.postMessage({ type: 'error', message } satisfies WorkerResponse)
  })
}
