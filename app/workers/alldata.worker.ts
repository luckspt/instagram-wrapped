import { fixMetaEncoding, normalizeEmoji, cleanHashtag, isMeaningfulHashtag } from '../utils/igParser'
import type {
  AllDataProgress, AllDataReport, ConversationStat, DayConvBreakdown, InsightCreatorStat, MonthPoint, YearSummary
} from '../types/alldata'

type WorkerRequest = { type: 'files', entries: Array<{ path: string, file: File }> }
type WorkerResponse =
  | { type: 'progress', payload: AllDataProgress }
  | { type: 'done', payload: AllDataReport }
  | { type: 'error', message: string }

function post(msg: WorkerResponse) { self.postMessage(msg) }
function prog(stage: string, pct: number) { post({ type: 'progress', payload: { stage, progress: Math.round(pct) } }) }

function normPath(p: string) { return p.replace(/\\/g, '/').replace(/^\.\//, '').toLowerCase() }

function isInteresting(p: string) {
  if (!p.endsWith('.json') || p.includes('__macosx/')) return false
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

const toMonthKey = (ts: number) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}` }
const toDayKey = (ts: number) => { const d = new Date(ts * 1000); return `${d.getFullYear()}-${String(d.getMonth()+1).padStart(2,'0')}-${String(d.getDate()).padStart(2,'0')}` }
const toYear = (ts: number) => new Date(ts * 1000).getFullYear()

function median(arr: number[]): number {
  if (!arr.length) return 0
  const s = [...arr].sort((a, b) => a - b)
  return s[Math.floor(s.length / 2)]!
}

self.onmessage = async (e: MessageEvent<WorkerRequest>) => {
  const { entries } = e.data
  try {
    prog('Indexing files', 2)
    const interesting = entries.filter(en => isInteresting(normPath(en.path)))
    const total = interesting.length
    let done = 0

    const monthly = new Map<string, MonthPoint>()
    function getMonth(key: string): MonthPoint {
      if (!monthly.has(key)) {
        const [y] = key.split('-').map(Number)
        monthly.set(key, { month: key, year: y!, reelLikes: 0, postLikes: 0, commentsWritten: 0, storiesPosted: 0, postsPublished: 0, newFollowers: 0, newFollowing: 0, messagesSent: 0, messagesReceived: 0, reelsSharedInDms: 0 })
      }
      return monthly.get(key)!
    }

    const dailyMessages = new Map<string, number>()
    const hourlyMessages = new Array(24).fill(0) as number[]
    const weekdayMessages = new Array(7).fill(0) as number[]
    // 24×7 grid [hour][dow]
    const hourDowGrid: number[][] = Array.from({ length: 24 }, () => new Array(7).fill(0) as number[])

    // Top creators
    const creatorTotal = new Map<string, number>()
    const creatorReels = new Map<string, number>()
    const creatorPosts = new Map<string, number>()

    // Tags by year
    const tagsByYear = new Map<number, Map<string, number>>()

    // Message length
    const msgLengthMe: Record<string, number> = { '1 word': 0, '2–5': 0, '6–15': 0, '16–50': 0, '51+': 0 }
    const msgLengthThem: Record<string, number> = { '1 word': 0, '2–5': 0, '6–15': 0, '16–50': 0, '51+': 0 }
    let totalWordsTyped = 0

    let signupTs = 0, username = '', currentFollowers = 0, currentFollowing = 0, me = ''
    const senderConvCount = new Map<string, number>()

    interface StagedConv {
      name: string; participants: string[]; folder: string
      messages: Array<{ ts: number; sender: string; isReel: boolean; isPhoto: boolean; isAudio: boolean; isReaction: boolean; isText: boolean; content: string; reactionsOnThis: Array<{ actor: string; emoji: string }> }>
    }
    const stagedConvs = new Map<string, StagedConv>()

    // ── Pass 1: read files ────────────────────────────────────────────────
    for (const entry of interesting) {
      const p = normPath(entry.path)
      let raw: unknown
      try { raw = JSON.parse(await entry.file.text()) } catch { done++; continue }

      if (p.includes('/likes/liked_posts')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        for (const item of items as Array<Record<string, unknown>>) {
          const ts = (item.timestamp as number) || 0
          if (!ts) continue
          let url = '', owner = ''
          for (const lv of (item.label_values as Array<Record<string,unknown>> || [])) {
            const lbl = (lv.label as string) || (lv.title as string)
            if (lbl === 'URL') { url = (lv.href as string) || (lv.value as string) || '' }
            if (lbl === 'Owner') {
              for (const d of (lv.dict as Array<Record<string,unknown>> || [])) {
                for (const s of (d.dict as Array<Record<string,unknown>> || [])) {
                  if ((s.label as string) === 'Username') owner = fixMetaEncoding(s.value as string || '')
                }
              }
            }
            if (lbl === 'Hashtags') {
              const yr = toYear(ts)
              if (!tagsByYear.has(yr)) tagsByYear.set(yr, new Map())
              const ym = tagsByYear.get(yr)!
              for (const d of (lv.dict as Array<Record<string,unknown>> || [])) {
                for (const s of (d.dict as Array<Record<string,unknown>> || [])) {
                  if ((s.label as string) === 'Name') {
                    const tag = cleanHashtag(s.value as string || '')
                    if (isMeaningfulHashtag(tag)) ym.set(tag, (ym.get(tag) || 0) + 1)
                  }
                }
              }
            }
          }
          const isReel = url.includes('/reel/') || url.includes('/reels/')
          const mo = getMonth(toMonthKey(ts))
          if (isReel) mo.reelLikes++; else mo.postLikes++
          if (owner) {
            creatorTotal.set(owner, (creatorTotal.get(owner) || 0) + 1)
            if (isReel) creatorReels.set(owner, (creatorReels.get(owner) || 0) + 1)
            else creatorPosts.set(owner, (creatorPosts.get(owner) || 0) + 1)
          }
        }
      }

      else if (p.includes('/comments/reels_comments') || p.includes('/comments/post_comments')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        for (const item of items as Array<Record<string, unknown>>) {
          const sld = item.string_list_data as Array<{timestamp?: number}> || []
          for (const s of sld) { if (s.timestamp) getMonth(toMonthKey(s.timestamp)).commentsWritten++ }
        }
      }

      else if (p.includes('/media/stories')) {
        const items = Array.isArray(raw) ? raw : (raw as Record<string,unknown>).ig_stories as unknown[] || Object.values(raw as object)[0] as unknown[]
        for (const item of items as Array<Record<string, unknown>>) {
          const ts = item.creation_timestamp as number; if (ts) getMonth(toMonthKey(ts)).storiesPosted++
        }
      }

      else if (p.includes('/media/posts')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        for (const item of items as Array<Record<string, unknown>>) {
          let ts = item.creation_timestamp as number
          if (!ts) { for (const m of (item.media as Array<Record<string,unknown>> || [])) { ts = m.creation_timestamp as number; if (ts) break } }
          if (ts) getMonth(toMonthKey(ts)).postsPublished++
        }
      }

      else if (p.includes('/followers_and_following/followers_')) {
        const items = Array.isArray(raw) ? raw : Object.values(raw as object)[0] as unknown[]
        currentFollowers += (items as unknown[]).length
        for (const item of items as Array<Record<string, unknown>>) {
          const sld = item.string_list_data as Array<{timestamp?: number}> || []
          for (const s of sld) { if (s.timestamp) getMonth(toMonthKey(s.timestamp)).newFollowers++ }
        }
      }

      else if (p.includes('/followers_and_following/following.json')) {
        const items = Array.isArray(raw) ? raw : (raw as Record<string,unknown>).relationships_following as unknown[] || Object.values(raw as object)[0] as unknown[]
        currentFollowing = (items as unknown[]).length
        for (const item of items as Array<Record<string, unknown>>) {
          const sld = item.string_list_data as Array<{timestamp?: number}> || []
          for (const s of sld) { if (s.timestamp) getMonth(toMonthKey(s.timestamp)).newFollowing++ }
        }
      }

      else if (p.includes('/signup_details')) {
        const items = Array.isArray(raw) ? raw : (raw as Record<string,unknown>).account_history_registration_info as unknown[] || []
        for (const item of items as Array<Record<string, unknown>>) {
          const smd = item.string_map_data as Record<string, {value?: string, timestamp?: number}> || {}
          if (smd['Time']?.timestamp) signupTs = smd['Time'].timestamp
          if (smd['Username']?.value) username = fixMetaEncoding(smd['Username'].value)
        }
      }

      else if (p.includes('/personal_information')) {
        const lv = (raw as Record<string,unknown>).label_values as Array<{label?:string,value?:string}> || []
        for (const ent of lv) {
          if ((ent.label === 'Username' || ent.label === 'Name') && ent.value && !username) username = fixMetaEncoding(ent.value)
        }
      }

      else if (/\/messages\/inbox\/[^/]+\/message_\d+\.json$/.test(p)) {
        const obj = raw as { participants?: Array<{name?:string}>; title?: string; messages?: Array<{ sender_name?: string; timestamp_ms?: number; content?: string; share?: {link?:string}; photos?: unknown[]; videos?: unknown[]; audio_files?: unknown[]; reactions?: Array<{actor?:string,reaction?:string}> }> }
        const convFolder = p.split('/').slice(-2,-1)[0] || p
        const participants = (obj.participants || []).map(x => fixMetaEncoding(x.name || '')).filter(Boolean)
        const title = fixMetaEncoding(obj.title || convFolder)
        if (participants.length === 2) {
          const seen = new Set<string>()
          for (const m of obj.messages || []) { const s = fixMetaEncoding(m.sender_name || ''); if (s) seen.add(s) }
          for (const s of seen) senderConvCount.set(s, (senderConvCount.get(s) || 0) + 1)
        }
        if (!stagedConvs.has(convFolder)) stagedConvs.set(convFolder, { name: title, participants, folder: convFolder, messages: [] })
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
          conv.messages.push({
            ts: tsSec, sender, isReel, isPhoto, isAudio, isReaction, isText, content,
            reactionsOnThis: Array.isArray(m.reactions) ? m.reactions.map(r => ({ actor: fixMetaEncoding(r.actor || ''), emoji: normalizeEmoji(r.reaction || '') })).filter(r => r.emoji) : []
          })
        }
      }

      done++
      if (done % 15 === 0) prog('Processing files', 5 + Math.round((done / total) * 55))
    }

    prog('Detecting identity', 62)
    me = [...senderConvCount.entries()].sort((a, b) => b[1] - a[1])[0]?.[0] || username

    prog('Analysing conversations', 65)
    const convStats: ConversationStat[] = []

    for (const conv of stagedConvs.values()) {
      const isGroup = conv.participants.length > 2
      const isSelf = conv.participants.length <= 1
      const msgs = [...conv.messages].sort((a, b) => a.ts - b.ts)
      if (!msgs.length) continue

      let sentMessages = 0, receivedMessages = 0
      let reelsSent = 0, reelsReceived = 0
      let photosExchanged = 0, audioMessages = 0
      let reactionsGiven = 0, reactionsReceived = 0
      let initiationsMe = 0, initiationsThem = 0
      let doubleTextsMe = 0, doubleTextsThem = 0
      let streakMe = 0, streakThem = 0
      const myGaps: number[] = [], theirGaps: number[] = []
      const monthlyMsgs: Record<string, number> = {}
      const yearlyMsgs: Record<number, number> = {}
      const activeDaySet = new Set<string>()
      let longestSilenceDays = 0, prevTs = 0

      for (let i = 0; i < msgs.length; i++) {
        const m = msgs[i]!
        const fromMe = m.sender === me || isSelf
        const tsSec = m.ts
        const mk = toMonthKey(tsSec)
        const yr = toYear(tsSec)
        monthlyMsgs[mk] = (monthlyMsgs[mk] || 0) + 1
        yearlyMsgs[yr] = (yearlyMsgs[yr] || 0) + 1
        activeDaySet.add(toDayKey(tsSec))

        // Reactions
        for (const r of m.reactionsOnThis) {
          if (r.actor === me) reactionsGiven++
          else reactionsReceived++
        }

        // Global hourly / dow (1:1 only)
        if (!isGroup) {
          const h = new Date(tsSec * 1000).getHours()
          const dow = (new Date(tsSec * 1000).getDay() + 6) % 7
          if (fromMe) {
            hourlyMessages[h]!++
            weekdayMessages[dow]!++
            hourDowGrid[h]![dow]!++
            getMonth(mk).messagesSent++
            const dk = toDayKey(tsSec)
            dailyMessages.set(dk, (dailyMessages.get(dk) || 0) + 1)
          } else {
            getMonth(mk).messagesReceived++
          }
        }

        if (fromMe) sentMessages++; else receivedMessages++

        // Double texting
        if (!m.isReaction) {
          if (fromMe) {
            streakMe++; if (streakMe > 1) doubleTextsMe++; streakThem = 0
          } else {
            streakThem++; if (streakThem > 1) doubleTextsThem++; streakMe = 0
          }
        }

        if (m.isReel) {
          if (fromMe) reelsSent++; else reelsReceived++
          if (!isGroup) getMonth(mk).reelsSharedInDms++
        }
        if (m.isPhoto) photosExchanged++
        if (m.isAudio) audioMessages++

        // Message length (text only, 1:1)
        if (!isGroup && m.isText && m.content) {
          const words = m.content.trim().split(/\s+/).length
          const bucket = words === 1 ? '1 word' : words <= 5 ? '2–5' : words <= 15 ? '6–15' : words <= 50 ? '16–50' : '51+'
          if (fromMe) { msgLengthMe[bucket]!++; totalWordsTyped += words }
          else msgLengthThem[bucket]!++
        }

        // Initiations and reply gaps
        if (prevTs > 0) {
          const gapSec = tsSec - prevTs
          if (gapSec > 7200) { if (fromMe) initiationsMe++; else initiationsThem++ }
          if (i > 0 && msgs[i-1]!.sender !== m.sender && gapSec > 0 && gapSec < 7200) {
            const gapMin = gapSec / 60
            if (fromMe) myGaps.push(gapMin); else theirGaps.push(gapMin)
          }
          if (gapSec / 86400 > longestSilenceDays) longestSilenceDays = gapSec / 86400
        }
        prevTs = tsSec
      }

      const lastTs = msgs[msgs.length - 1]!.ts
      convStats.push({
        name: conv.name, isGroup,
        totalMessages: msgs.length, sentMessages, receivedMessages,
        reelsExchanged: reelsSent + reelsReceived, reelsSent, reelsReceived,
        photosExchanged, audioMessages, reactions: reactionsGiven + reactionsReceived,
        reactionsGiven, reactionsReceived,
        initiationsMe, initiationsThem,
        doubleTextsMe, doubleTextsThem,
        medianReplyMeMin: Math.round(median(myGaps) * 10) / 10,
        medianReplyThemMin: Math.round(median(theirGaps) * 10) / 10,
        longestSilenceDays: Math.round(longestSilenceDays),
        daysSinceLastMessage: Math.round((Date.now() / 1000 - lastTs) / 86400),
        firstMessageTs: msgs[0]!.ts, lastMessageTs: lastTs,
        monthlyMessages: monthlyMsgs, yearlyMessages: yearlyMsgs, activeDays: activeDaySet.size,
      })
    }

    prog('Building summaries', 90)
    convStats.sort((a, b) => b.totalMessages - a.totalMessages)

    // Build per-day conversation breakdown
    const dailyConvBreakdown: Record<string, DayConvBreakdown[]> = {}
    for (const conv of stagedConvs.values()) {
      if (conv.participants.length > 2 || conv.participants.length <= 1) continue
      // Accumulate per-day counts for this conv
      const dayMap = new Map<string, { sent: number; received: number; reels: number }>()
      for (const m of conv.messages) {
        const dk = toDayKey(m.ts)
        if (!dayMap.has(dk)) dayMap.set(dk, { sent: 0, received: 0, reels: 0 })
        const day = dayMap.get(dk)!
        const fromMe = m.sender === me
        if (fromMe) day.sent++; else day.received++
        if (m.isReel) day.reels++
      }
      for (const [dk, counts] of dayMap.entries()) {
        if (!dailyConvBreakdown[dk]) dailyConvBreakdown[dk] = []
        dailyConvBreakdown[dk].push({
          name: conv.name,
          convFolder: conv.folder,
          sent: counts.sent,
          received: counts.received,
          reels: counts.reels,
          totalMessages: counts.sent + counts.received,
        })
      }
    }
    // Sort each day's list by total messages descending
    for (const list of Object.values(dailyConvBreakdown)) {
      list.sort((a, b) => b.totalMessages - a.totalMessages)
    }

    const sortedMonths = [...monthly.values()].sort((a, b) => a.month.localeCompare(b.month))

    // Top tags per year
    const yearTopTags = new Map<number, string[]>()
    for (const [yr, tags] of tagsByYear.entries()) {
      yearTopTags.set(yr, [...tags.entries()].sort((a,b) => b[1]-a[1]).slice(0,5).map(([t]) => t))
    }

    const yearMap = new Map<number, YearSummary>()
    for (const mo of sortedMonths) {
      const y = mo.year
      if (!yearMap.has(y)) yearMap.set(y, { year: y, reelLikes: 0, postLikes: 0, totalLikes: 0, reelPct: 0, commentsWritten: 0, storiesPosted: 0, postsPublished: 0, newFollowers: 0, newFollowing: 0, messagesSent: 0, messagesReceived: 0, topTags: yearTopTags.get(y) || [] })
      const yr = yearMap.get(y)!
      yr.reelLikes += mo.reelLikes; yr.postLikes += mo.postLikes; yr.totalLikes += mo.reelLikes + mo.postLikes
      yr.commentsWritten += mo.commentsWritten; yr.storiesPosted += mo.storiesPosted; yr.postsPublished += mo.postsPublished
      yr.newFollowers += mo.newFollowers; yr.newFollowing += mo.newFollowing
      yr.messagesSent += mo.messagesSent; yr.messagesReceived += mo.messagesReceived
    }
    const yearly = [...yearMap.values()].sort((a, b) => a.year - b.year)
    for (const yr of yearly) {
      yr.reelPct = yr.totalLikes > 0 ? Math.round((yr.reelLikes / yr.totalLikes) * 100) : 0
      yr.topTags = yearTopTags.get(yr.year) || []
    }

    let cum = 0
    const cumulativeReelLikes = sortedMonths.map(mo => ({ month: mo.month, value: (cum += mo.reelLikes) }))

    const allDays = [...dailyMessages.keys()]
    const daysSorted = [...allDays].sort()
    let longestStreak = 1, curStreak = 1
    for (let i = 1; i < daysSorted.length; i++) {
      const gap = (new Date(daysSorted[i]!).getTime() - new Date(daysSorted[i-1]!).getTime()) / 86400000
      if (gap === 1) { curStreak++; longestStreak = Math.max(longestStreak, curStreak) } else curStreak = 1
    }

    const topCreators: InsightCreatorStat[] = [...creatorTotal.entries()]
      .sort((a, b) => b[1] - a[1]).slice(0, 20)
      .map(([username, totalLikes]) => ({ username, totalLikes, reelLikes: creatorReels.get(username) || 0, postLikes: creatorPosts.get(username) || 0 }))

    const report: AllDataReport = {
      username, signupTs,
      totalMessages: convStats.reduce((s, c) => s + c.totalMessages, 0),
      totalMessagesSent: convStats.reduce((s, c) => s + c.sentMessages, 0),
      totalMessagesReceived: convStats.reduce((s, c) => s + c.receivedMessages, 0),
      totalReelLikes: sortedMonths.reduce((s, m) => s + m.reelLikes, 0),
      totalPostLikes: sortedMonths.reduce((s, m) => s + m.postLikes, 0),
      totalCommentsWritten: sortedMonths.reduce((s, m) => s + m.commentsWritten, 0),
      totalStoriesPosted: sortedMonths.reduce((s, m) => s + m.storiesPosted, 0),
      totalPostsPublished: sortedMonths.reduce((s, m) => s + m.postsPublished, 0),
      totalFollowers: currentFollowers, totalFollowing: currentFollowing,
      totalConversations: convStats.length,
      longestMessagingStreakDays: longestStreak,
      totalActiveDaysMessaging: allDays.length,
      totalWordsTyped,
      hourlyMessages, weekdayMessages, hourDowGrid,
      monthly: sortedMonths, yearly,
      cumulativeReelLikes,
      dailyMessages: [...dailyMessages.entries()].map(([date, total]) => ({ date, total })).sort((a, b) => a.date.localeCompare(b.date)),
      dailyConvBreakdown,
      conversations: convStats.slice(0, 30),
      topCreators, msgLengthMe, msgLengthThem,
    }

    prog('Done', 100)
    post({ type: 'done', payload: report })
  } catch (err) {
    post({ type: 'error', message: err instanceof Error ? err.message : 'Unknown error' })
  }
}
