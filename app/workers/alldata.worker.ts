import { fixMetaEncoding, normalizeEmoji } from '../utils/igParser'
import type {
  AllDataProgress, AllDataReport, ConversationStat, MonthPoint, YearSummary
} from '../types/alldata'

type WorkerRequest = { type: 'files', entries: Array<{ path: string, file: File }> }
type WorkerResponse =
  | { type: 'progress', payload: AllDataProgress }
  | { type: 'done', payload: AllDataReport }
  | { type: 'error', message: string }

function post(msg: WorkerResponse) { self.postMessage(msg) }
function progress(stage: string, pct: number) {
  post({ type: 'progress', payload: { stage, progress: Math.round(pct) } })
}

function normPath(p: string) {
  return p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase()
}

function isInteresting(p: string) {
  if (!p.endsWith('.json')) return false
  if (p.includes('__macosx/')) return false
  return (
    p.includes('/likes/liked_posts') ||
    p.includes('/comments/reels_comments') ||
    p.includes('/comments/post_comments') ||
    p.includes('/media/stories') ||
    p.includes('/media/posts_1') ||
    p.includes('/media/posts.json') ||
    p.includes('/followers_and_following/followers_') ||
    p.includes('/followers_and_following/following.json') ||
    p.includes('/login_and_profile_creation/signup_details') ||
    p.includes('/personal_information/instagram_profile_information') ||
    p.includes('/personal_information/personal_information.json') ||
    /\/messages\/inbox\/[^/]+\/message_\d+\.json$/.test(p)
  )
}

function toMonthKey(ts: number): string {
  const d = new Date(ts * 1000)
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
}
function toDayKey(ts: number): string {
  const d = new Date(ts * 1000)
  return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}`
}
function toYear(ts: number): number { return new Date(ts * 1000).getFullYear() }

function median(arr: number[]): number {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { entries } = e.data
  try {
    progress('Indexing files', 2)

    const interesting = entries.filter(en => isInteresting(normPath(en.path)))
    const total = interesting.length
    let done = 0

    // Monthly accumulators
    const monthly = new Map<string, MonthPoint>()
    function getMonth(key: string): MonthPoint {
      if (!monthly.has(key)) {
        const [y, m] = key.split('-').map(Number)
        monthly.set(key, {
          month: key, year: y!, reelLikes: 0, postLikes: 0, commentsWritten: 0,
          storiesPosted: 0, postsPublished: 0, newFollowers: 0, newFollowing: 0,
          messagesSent: 0, messagesReceived: 0, reelsSharedInDms: 0
        })
      }
      return monthly.get(key)!
    }

    // Daily message counts
    const dailyMessages = new Map<string, number>()

    // Global hourly / weekday (Mon=0)
    const hourlyMessages = new Array(24).fill(0) as number[]
    const weekdayMessages = new Array(7).fill(0) as number[]

    let signupTs = 0
    let username = ''
    let currentFollowers = 0
    let currentFollowing = 0
    let me = ''

    // Detect "me" from messages — most frequent sender across 1:1 convos
    const senderConvCount = new Map<string, number>()

    // Staged message data per conversation
    interface StagedConv {
      name: string
      participants: string[]
      messages: Array<{
        ts: number
        sender: string
        isReel: boolean
        isPhoto: boolean
        isAudio: boolean
        isReaction: boolean
        isText: boolean
        reactions: string[]
      }>
    }
    const stagedConvs = new Map<string, StagedConv>()

    // ── Pass 1: read all files ────────────────────────────────────────────
    for (const entry of interesting) {
      const p = normPath(entry.path)
      let raw: unknown
      try {
        const text = await entry.file.text()
        raw = JSON.parse(text)
      } catch { done++; continue }

      // liked_posts
      if (p.includes('/likes/liked_posts')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        for (const item of (items as Array<Record<string, unknown>>)) {
          const ts = (item.timestamp as number) || 0
          if (!ts) continue
          let url = ''
          for (const lv of (item.label_values as Array<Record<string,unknown>> || [])) {
            const lbl = (lv.label as string) || (lv.title as string)
            if (lbl === 'URL') { url = (lv.href as string) || (lv.value as string) || ''; break }
          }
          const mo = getMonth(toMonthKey(ts))
          if (url.includes('/reel/') || url.includes('/reels/')) mo.reelLikes++
          else mo.postLikes++
        }
      }

      // comments written
      else if (p.includes('/comments/reels_comments') || p.includes('/comments/post_comments')) {
        const items = Array.isArray(raw) ? raw : (Object.values(raw as object)[0] as unknown[])
        for (const item of (items as Array<Record<string, unknown>>)) {
          const sld = item.string_list_data as Array<{timestamp?: number}> || []
          for (const s of sld) {
            if (s.timestamp) getMonth(toMonthKey(s.timestamp)).commentsWritten++
          }
        }
      }

      // stories posted
      else if (p.includes('/media/stories')) {
        const items = Array.isArray(raw)
          ? raw
          : (raw as Record<string,unknown>).ig_stories as unknown[] || Object.values(raw as object)[0] as unknown[]
        for (const item of (items as Array<Record<string, unknown>>)) {
          const ts = item.creation_timestamp as number
          if (ts) getMonth(toMonthKey(ts)).storiesPosted++
        }
      }

      // posts published
      else if (p.includes('/media/posts')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        for (const item of (items as Array<Record<string, unknown>>)) {
          let ts = item.creation_timestamp as number
          if (!ts) {
            for (const m of (item.media as Array<Record<string,unknown>> || [])) {
              ts = m.creation_timestamp as number; if (ts) break
            }
          }
          if (ts) getMonth(toMonthKey(ts)).postsPublished++
        }
      }

      // followers
      else if (p.includes('/followers_and_following/followers_')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        currentFollowers += (items as unknown[]).length
        for (const item of (items as Array<Record<string, unknown>>)) {
          const sld = item.string_list_data as Array<{timestamp?: number}> || []
          for (const s of sld) {
            if (s.timestamp) getMonth(toMonthKey(s.timestamp)).newFollowers++
          }
        }
      }

      // following
      else if (p.includes('/followers_and_following/following.json')) {
        const items = Array.isArray(raw)
          ? raw
          : (raw as Record<string,unknown>).relationships_following as unknown[] || Object.values(raw as object)[0] as unknown[]
        currentFollowing = (items as unknown[]).length
        for (const item of (items as Array<Record<string, unknown>>)) {
          const sld = item.string_list_data as Array<{timestamp?: number}> || []
          for (const s of sld) {
            if (s.timestamp) getMonth(toMonthKey(s.timestamp)).newFollowing++
          }
        }
      }

      // signup
      else if (p.includes('/signup_details')) {
        const items = Array.isArray(raw)
          ? raw
          : (raw as Record<string,unknown>).account_history_registration_info as unknown[] || []
        for (const item of (items as Array<Record<string, unknown>>)) {
          const smd = item.string_map_data as Record<string, {value?: string, timestamp?: number}> || {}
          if (smd['Time']?.timestamp) signupTs = smd['Time'].timestamp
          if (smd['Username']?.value) username = fixMetaEncoding(smd['Username'].value)
        }
      }

      // profile info
      else if (p.includes('/personal_information')) {
        const lv = (raw as Record<string,unknown>).label_values as Array<{label?:string,value?:string}> || []
        for (const entry2 of lv) {
          if ((entry2.label === 'Username' || entry2.label === 'Name') && entry2.value && !username) {
            username = fixMetaEncoding(entry2.value)
          }
        }
      }

      // messages
      else if (/\/messages\/inbox\/[^/]+\/message_\d+\.json$/.test(p)) {
        const obj = raw as {
          participants?: Array<{ name?: string }>
          title?: string
          messages?: Array<{
            sender_name?: string
            timestamp_ms?: number
            content?: string
            share?: { link?: string }
            photos?: unknown[]
            videos?: unknown[]
            audio_files?: unknown[]
            reactions?: Array<{ actor?: string, reaction?: string }>
          }>
        }
        const convFolder = p.split('/').slice(-2, -1)[0] || p
        const participants = (obj.participants || []).map(x => fixMetaEncoding(x.name || '')).filter(Boolean)
        const title = fixMetaEncoding(obj.title || convFolder)

        // Track sender frequency for "me" detection
        if (participants.length === 2) {
          const seen = new Set<string>()
          for (const m of obj.messages || []) {
            const s = fixMetaEncoding(m.sender_name || '')
            if (s) seen.add(s)
          }
          for (const s of seen) senderConvCount.set(s, (senderConvCount.get(s) || 0) + 1)
        }

        if (!stagedConvs.has(convFolder)) {
          stagedConvs.set(convFolder, { name: title, participants, messages: [] })
        }
        const conv = stagedConvs.get(convFolder)!

        for (const m of obj.messages || []) {
          const tsSec = m.timestamp_ms ? m.timestamp_ms / 1000 : 0
          if (!tsSec) continue
          const sender = fixMetaEncoding(m.sender_name || '')
          const content = m.content || ''
          const shareLink = m.share?.link || ''
          const isReel = shareLink.includes('/reel/') || shareLink.includes('/reels/') || shareLink.includes('/p/')
          const isPhoto = Array.isArray(m.photos) && m.photos.length > 0
          const isAudio = Array.isArray(m.audio_files) && m.audio_files.length > 0
          const isReaction = content.startsWith('Reacted') || content.startsWith('Liked')
          const isText = !isReel && !isPhoto && !isAudio && !isReaction && Boolean(content.trim())
          const reactions = Array.isArray(m.reactions)
            ? m.reactions.map(r => normalizeEmoji(r.reaction || '')).filter(Boolean)
            : []

          conv.messages.push({ ts: tsSec, sender, isReel, isPhoto, isAudio, isReaction, isText, reactions })
        }
      }

      done++
      if (done % 20 === 0) progress('Processing files', 5 + Math.round((done / total) * 55))
    }

    progress('Detecting identity', 62)

    // Detect "me"
    const topSender = [...senderConvCount.entries()].sort((a, b) => b[1] - a[1])[0]
    me = topSender?.[0] || username

    progress('Analysing conversations', 65)

    // ── Pass 2: analyse staged conversations ──────────────────────────────
    const convStats: ConversationStat[] = []

    for (const conv of stagedConvs.values()) {
      const isGroup = conv.participants.length > 2
      const isSelf = conv.participants.length <= 1

      // Sort chronologically
      const msgs = [...conv.messages].sort((a, b) => a.ts - b.ts)
      if (!msgs.length) continue

      let sentMessages = 0, receivedMessages = 0
      let reelsSent = 0, reelsReceived = 0
      let photosExchanged = 0, audioMessages = 0, totalReactions = 0
      let initiationsMe = 0, initiationsThem = 0
      const myGaps: number[] = [], theirGaps: number[] = []
      const monthlyMsgs: Record<string, number> = {}
      const activeDaySet = new Set<string>()
      let longestSilenceDays = 0
      let prevTs = 0

      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i]!
        const fromMe = m.sender === me || isSelf
        const tsSec = m.ts

        // Monthly / daily
        const mk = toMonthKey(tsSec)
        monthlyMsgs[mk] = (monthlyMsgs[mk] || 0) + 1
        activeDaySet.add(toDayKey(tsSec))

        // Global accumulators (non-group only to avoid double counting)
        if (!isGroup) {
          const h = new Date(tsSec * 1000).getHours()
          const dow = (new Date(tsSec * 1000).getDay() + 6) % 7 // Mon=0
          if (fromMe) {
            hourlyMessages[h]!++
            weekdayMessages[dow]!++
            getMonth(mk).messagesSent++
            const dk = toDayKey(tsSec)
            dailyMessages.set(dk, (dailyMessages.get(dk) || 0) + 1)
          } else {
            getMonth(mk).messagesReceived++
          }
        }

        if (fromMe) sentMessages++; else receivedMessages++

        if (m.isReel) {
          if (fromMe) reelsSent++; else reelsReceived++
          if (!isGroup) getMonth(toMonthKey(tsSec)).reelsSharedInDms++
        }
        if (m.isPhoto) photosExchanged++
        if (m.isAudio) audioMessages++
        if (m.isReaction) totalReactions++

        // Initiations (after 2h gap)
        if (prevTs > 0) {
          const gapSec = tsSec - prevTs
          if (gapSec > 7200) {
            if (fromMe) initiationsMe++; else initiationsThem++
          }
          // Reply time (under 2h, different sender)
          if (i > 0 && msgs[i-1]!.sender !== m.sender && gapSec > 0 && gapSec < 7200) {
            const gapMin = gapSec / 60
            if (fromMe) myGaps.push(gapMin); else theirGaps.push(gapMin)
          }
          // Silence
          const silenceDays = gapSec / 86400
          if (silenceDays > longestSilenceDays) longestSilenceDays = silenceDays
        }

        prevTs = tsSec
      }

      convStats.push({
        name: conv.name,
        isGroup,
        totalMessages: msgs.length,
        sentMessages,
        receivedMessages,
        reelsExchanged: reelsSent + reelsReceived,
        reelsSent,
        reelsReceived,
        photosExchanged,
        audioMessages,
        reactions: totalReactions,
        initiationsMe,
        initiationsThem,
        medianReplyMeMin: Math.round(median(myGaps) * 10) / 10,
        medianReplyThemMin: Math.round(median(theirGaps) * 10) / 10,
        longestSilenceDays: Math.round(longestSilenceDays),
        firstMessageTs: msgs[0]!.ts,
        lastMessageTs: msgs[msgs.length - 1]!.ts,
        monthlyMessages: monthlyMsgs,
        activeDays: activeDaySet.size,
      })
    }

    progress('Building summaries', 88)

    // Sort convs by total messages
    convStats.sort((a, b) => b.totalMessages - a.totalMessages)

    const sortedMonths = [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month))

    // Yearly summaries
    const yearMap = new Map<number, YearSummary>()
    for (const mo of sortedMonths) {
      const y = mo.year
      if (!yearMap.has(y)) yearMap.set(y, { year: y, reelLikes: 0, postLikes: 0, totalLikes: 0, reelPct: 0, commentsWritten: 0, storiesPosted: 0, postsPublished: 0, newFollowers: 0, newFollowing: 0, messagesSent: 0, messagesReceived: 0 })
      const yr = yearMap.get(y)!
      yr.reelLikes += mo.reelLikes; yr.postLikes += mo.postLikes; yr.totalLikes += mo.reelLikes + mo.postLikes
      yr.commentsWritten += mo.commentsWritten; yr.storiesPosted += mo.storiesPosted; yr.postsPublished += mo.postsPublished
      yr.newFollowers += mo.newFollowers; yr.newFollowing += mo.newFollowing
      yr.messagesSent += mo.messagesSent; yr.messagesReceived += mo.messagesReceived
    }
    const yearly = [...yearMap.values()].sort((a, b) => a.year - b.year)
    for (const yr of yearly) yr.reelPct = yr.totalLikes > 0 ? Math.round((yr.reelLikes / yr.totalLikes) * 100) : 0

    // Cumulative reel likes
    let cum = 0
    const cumulativeReelLikes = sortedMonths.map(mo => ({ month: mo.month, value: (cum += mo.reelLikes) }))

    // Global messaging streak
    const allDays = new Set<string>()
    for (const [dk] of dailyMessages) allDays.add(dk)
    const daysSorted = [...allDays].sort()
    let longestStreak = 1, curStreak = 1
    for (let i = 1; i < daysSorted.length; i++) {
      const gap = (new Date(daysSorted[i]!).getTime() - new Date(daysSorted[i-1]!).getTime()) / 86400000
      if (gap === 1) { curStreak++; longestStreak = Math.max(longestStreak, curStreak) }
      else curStreak = 1
    }

    const totalMessagesSent = convStats.reduce((s, c) => s + c.sentMessages, 0)
    const totalMessagesReceived = convStats.reduce((s, c) => s + c.receivedMessages, 0)

    const report: AllDataReport = {
      username,
      signupTs,
      totalMessages: totalMessagesSent + totalMessagesReceived,
      totalMessagesSent,
      totalMessagesReceived,
      totalReelLikes: sortedMonths.reduce((s, m) => s + m.reelLikes, 0),
      totalPostLikes: sortedMonths.reduce((s, m) => s + m.postLikes, 0),
      totalCommentsWritten: sortedMonths.reduce((s, m) => s + m.commentsWritten, 0),
      totalStoriesPosted: sortedMonths.reduce((s, m) => s + m.storiesPosted, 0),
      totalPostsPublished: sortedMonths.reduce((s, m) => s + m.postsPublished, 0),
      totalFollowers: currentFollowers,
      totalFollowing: currentFollowing,
      totalConversations: convStats.length,
      longestMessagingStreakDays: longestStreak,
      totalActiveDaysMessaging: allDays.size,
      hourlyMessages,
      weekdayMessages,
      monthly: sortedMonths,
      yearly,
      cumulativeReelLikes,
      dailyMessages: [...dailyMessages.entries()].map(([date, total]) => ({ date, total })).sort((a, b) => a.date.localeCompare(b.date)),
      conversations: convStats.slice(0, 30), // top 30
    }

    progress('Done', 100)
    post({ type: 'done', payload: report })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : 'Unknown error' })
  }
}
