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
  initiationsMe: number      // times I sent first after 2h gap
  initiationsThem: number
  medianReplyMeMin: number   // my median reply time (minutes), exchanges <2h
  medianReplyThemMin: number
  longestSilenceDays: number
  firstMessageTs: number
  lastMessageTs: number
  monthlyMessages: Record<string, number>  // 'YYYY-MM' -> count
  activeDays: number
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
  // hourly messaging pattern (index = hour 0..23)
  hourlyMessages: number[]
  // day of week (0=Mon..6=Sun)
  weekdayMessages: number[]
  monthly: MonthPoint[]
  yearly: YearSummary[]
  cumulativeReelLikes: Array<{ month: string, value: number }>
  // daily message count for heatmap (all time)
  dailyMessages: Array<{ date: string, total: number }>
  // top conversations
  conversations: ConversationStat[]
}

export interface AllDataProgress {
  stage: string
  progress: number
}
