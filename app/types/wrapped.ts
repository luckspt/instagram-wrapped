export interface CreatorStat {
  username: string
  name: string
  count: number
  secondaryCount?: number
}

export interface TagStat {
  tag: string
  count: number
}

export interface FriendShareStat {
  name: string
  isGroup: boolean
  sentReels: number
  receivedReels: number
  totalReels: number
  totalMessages: number
  // Extended twin stats (only populated for top 1:1 buddy)
  theirMessages?: number        // messages the other person sent
  myMessages?: number           // messages you sent
  longestStreakDays?: number    // consecutive days with at least 1 message
  activeDaysTogether?: number
  busiestDay?: string           // 'YYYY-MM-DD'
  busiestDayCount?: number
  myPeakHour?: number
  theirPeakHour?: number
  myLateNightPct?: number       // % of your messages sent 00–04h
  theirLateNightPct?: number
  myWorkHoursPct?: number       // % of your messages sent 09–17h
  theirWorkHoursPct?: number
  fasterReplier?: 'me' | 'them' | 'tied'
  myMedianReplyMin?: number     // median reply gap in minutes
  theirMedianReplyMin?: number
}

export interface EmojiStat {
  emoji: string
  count: number
}

export interface UrlHighlight {
  url: string
  owner: string
  caption: string
  count: number
  timestamp?: number
}

export interface MonthlyPoint {
  month: string // 'Jan'..'Dec'
  index: number
  likedReels: number
  likedPosts: number
  sharedReels: number
  commentsLiked: number
}

export interface HourlyPoint {
  hour: number
  count: number
}

export interface SessionInfo {
  startTs: number
  endTs: number
  durationMinutes: number
  actions: number
}

export interface DayStat {
  date: string // 'YYYY-MM-DD'
  likedReels: number
  sharedReels: number
  commentsLiked: number
  total: number
}

export interface DailyActivityPoint {
  date: string   // 'YYYY-MM-DD'
  total: number  // combined actions that day
}

export interface DomainStat {
  domain: string
  count: number
}

export interface CollectionStat {
  name: string
  privacy: string
  updatedTs: number
}

export interface ParseProgress {
  stage: string
  message: string
  progress: number // 0..100
  processedFiles: number
  totalFiles: number
}

export interface ArchetypeProfile {
  title: string
  subtitle: string
  emoji: string
  vibeTags: string[]
  palette: [string, string, string]
}

export interface WrappedReport {
  isSample: boolean
  year: number
  availableYears: number[]
  generatedAt: number
  username: string
  displayName: string
  accountAgeYears: number | null
  signupTs: number | null
  privateAccount: boolean | null
  emojiPongHighScore: number | null
  coverageNote: string[]

  // First reel liked — the very first one in the dataset
  firstReelLike: {
    ts: number
    url: string
    owner: string
    caption: string
  } | null

  // Core counts
  counts: {
    reelsLiked: number
    postsLiked: number
    totalLikes: number
    reelLikeSharePct: number
    commentsLikedTotal: number
    reelCommentsLiked: number
    postCommentsLiked: number
    reelCommentSharePct: number
    commentsWritten: number
    reelsViewed: number // from stories_viewed (last ~30d)
    reelsViewedMatchedLikes: number
    videosWatchedTotal: number // from videos_watched
    videosWatchedUnique: number
    postsViewed: number
    reelsSharedSent: number
    reelsSharedReceived: number
    reelsSharedTotal: number
    totalSharesInDms: number
    totalDmMessages: number
    totalDmConversations: number
    dmReactionsDropped: number
    dmReactionsReceived: number
    savedPostsTotal: number
    savedReelsTotal: number
    savedCollectionsCount: number
    storyLikes: number
    adsViewed: number
    adsClicked: number
    linksVisited: number
    noteAndRepostInteractions: number
    recentlyUnfollowed: number
    closeFriends: number
    followersCount: number
    followingCount: number
    profileSearches: number
    keywordSearches: number
    threadsLiked: number
    threadsViewed: number
    audioFilesSent: number
    photosSent: number
    videosSent: number
    estimatedWatchMinutes: number
  }

  // Time & Rhythm
  rhythm: {
    hourly: HourlyPoint[] // 24 items
    weekday: number[] // 7 items (0=Sun..6=Sat)
    monthly: MonthlyPoint[] // 12 items
    peakHour: number
    peakWeekday: number
    lateNightPct: number // 00:00..04:59
    morningPct: number // 06:00..11:59
    weekendPct: number
    chronotype: string
    chronotypeEmoji: string
    chronotypeBlurb: string
    busiestDay: DayStat | null
    longestStreakDays: number
    longestSession: SessionInfo | null
    topSessions?: SessionInfo[]
    sessionsCount: number
    sessionsOver60m: number
    avgSessionMinutes: number
    activeDays: number
    firstReelLikeTs: number | null
    lastReelLikeTs: number | null
  }

  // Daily activity heatmap (all days in target year with any activity)
  dailyActivity: DailyActivityPoint[]

  // Ratio / Like behavior
  likeBehavior: {
    viewedCount: number
    likedFromViewedCount: number
    likeRatePct: number
    verdict: string
    verdictSub: string
    windowLabel: string
  }

  // Creators & Content
  topLikedCreators: CreatorStat[]
  topViewedCreators: CreatorStat[]
  topNoLikeCreator: CreatorStat | null
  topCommentSectionCreators: CreatorStat[]
  topHashtags: TagStat[]
  topTopics: string[]
  topRepeatVideo: UrlHighlight | null
  topRepeatVideos: UrlHighlight[]
  topCommentDramaReel: UrlHighlight | null
  topCommentDramaReels: UrlHighlight[]
  topStoryLikedFriends: CreatorStat[]
  mostSharedCreatorsInDms: CreatorStat[]

  // DMs & Social
  topReelBuddies: FriendShareStat[]
  biggestDmDumpDay: {
    date: string
    count: number
    friendName: string
    direction: 'sent' | 'received'
  } | null
  topReactions: EmojiStat[]
  topReactionsSent: EmojiStat[]
  topReactionsReceived: EmojiStat[]
  selfChatReels: number

  // Ads & Links
  topAdvertisers: CreatorStat[]
  adResistancePct: number
  topDomains: DomainStat[]

  // Side quests
  savedCollections: CollectionStat[]
  recentSearchWords: string[]

  // Persona
  archetype: ArchetypeProfile
  storyIds: string[]
}

export interface StoryMeta {
  id: string
  kicker: string
  title: string
  shortLabel: string
  gradient: string
  accent: string
  exportTheme: {
    bg1: string
    bg2: string
    bg3: string
    accent: string
    accent2: string
    ink: string
    muted: string
  }
}
