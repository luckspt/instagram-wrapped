export interface MonthPoint {
  month: string    // 'YYYY-MM'
  year: number
  reelLikes: number
  postLikes: number
  commentsWritten: number
  storiesPosted: number
  postsPublished: number
  newFollowers: number
  newFollowing: number
  messagesSent: number
  messagesReceived: number
  reelsSharedInDms: number
}

export interface YearSummary {
  year: number
  reelLikes: number
  postLikes: number
  totalLikes: number
  reelPct: number
  commentsWritten: number
  storiesPosted: number
  postsPublished: number
  newFollowers: number
  newFollowing: number
  messagesSent: number
  messagesReceived: number
  topTags: string[]  // top 5 meaningful hashtags that year
}

export interface ConversationStat {
  name: string
  isGroup: boolean
  totalMessages: number
  sentMessages: number
  receivedMessages: number
  reelsExchanged: number
  reelsSent: number
  reelsReceived: number
  photosExchanged: number
  audioMessages: number
  reactions: number
  reactionsGiven: number   // reactions I dropped on their messages
  reactionsReceived: number // reactions they dropped on my messages
  initiationsMe: number
  initiationsThem: number
  doubleTextsMe: number    // messages sent in a row without reply
  doubleTextsThem: number
  medianReplyMeMin: number
  medianReplyThemMin: number
  longestSilenceDays: number
  daysSinceLastMessage: number
  firstMessageTs: number
  lastMessageTs: number
  monthlyMessages: Record<string, number>  // 'YYYY-MM' -> count
  yearlyMessages: Record<number, number>   // year -> count
  activeDays: number
}

export interface DayConvBreakdown {
  name: string
  convFolder: string   // folder name used to find the files
  sent: number
  received: number
  reels: number
  totalMessages: number
}

export interface InsightCreatorStat {
  username: string
  totalLikes: number
  reelLikes: number
  postLikes: number
}

export interface AllDataReport {
  username: string
  signupTs: number
  totalMessages: number
  totalMessagesSent: number
  totalMessagesReceived: number
  totalReelLikes: number
  totalPostLikes: number
  totalCommentsWritten: number
  totalStoriesPosted: number
  totalPostsPublished: number
  totalFollowers: number
  totalFollowing: number
  totalConversations: number
  longestMessagingStreakDays: number
  totalActiveDaysMessaging: number
  totalWordsTyped: number
  // 24-hour messaging heatmap
  hourlyMessages: number[]
  // day of week (0=Mon..6=Sun)
  weekdayMessages: number[]
  // 7x24 grid: [hour][dow] message counts
  hourDowGrid: number[][]
  monthly: MonthPoint[]
  yearly: YearSummary[]
  cumulativeReelLikes: Array<{ month: string, value: number }>
  dailyMessages: Array<{ date: string, total: number }>
  // Per-day conversation breakdown for the day-click panel
  dailyConvBreakdown: Record<string, DayConvBreakdown[]>  // date -> sorted list
  conversations: ConversationStat[]
  // Top creators all time
  topCreators: InsightCreatorStat[]
  // Message length distribution
  msgLengthMe: Record<string, number>    // '1 word', '2-5', '6-15', '16-50', '51+'
  msgLengthThem: Record<string, number>
}

export interface AllDataProgress {
  stage: string
  progress: number
}
